import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../lib/prisma.js";
import { WEB_ORIGIN, resetDatabase } from "./helpers.js";
import {
  loginAs,
  makeCourse,
  makeEnrollmentRow,
  makeEvaluationRow,
  makeGradeRow,
  makeSessionRow,
  makeUser,
  send,
} from "./notification-event-helpers.js";
import { app } from "./session-helpers.js";

// Espace Web (formateur et apprenant) : GET /api/me/dashboard, /api/me/progress, /api/me/results.
// Chaque reponse est calculee a partir de la session : aucun identifiant n'est accepte dans l'URL.
const DASHBOARD = "/api/me/dashboard";
const PROGRESS = "/api/me/progress";
const RESULTS = "/api/me/results";

const record = (sessionId: string, studentId: string, status: "PRESENT" | "ABSENT" | "LATE") =>
  prisma.attendance.create({ data: { sessionId, studentId, status } });
const notify = (userId: string, title: string, read = false) =>
  prisma.notification.create({ data: { userId, title, body: `Corps de ${title}`, read } });

describe("espace web : /api/me", () => {
  beforeEach(resetDatabase);

  const trainer = async (n = 1) => {
    const user = await makeUser("TRAINER", n);
    return { user, actor: await loginAs(user) };
  };
  const learner = async (n = 1) => {
    const user = await makeUser("LEARNER", n);
    return { user, actor: await loginAs(user) };
  };

  describe("controle d'acces", () => {
    it("sans session : 401 sur les trois routes", async () => {
      for (const url of [DASHBOARD, PROGRESS, RESULTS]) {
        expect((await request(app).get(url).set("Origin", WEB_ORIGIN)).status).toBe(401);
      }
    });

    it("administrateur : 403 sur les trois routes", async () => {
      const admin = await loginAs(await makeUser("ADMIN", 1));
      for (const url of [DASHBOARD, PROGRESS, RESULTS]) expect((await send(admin, "get", url)).status).toBe(403);
    });

    it("formateur : tableau de bord autorise, progression et resultats refuses (403)", async () => {
      const { actor } = await trainer();
      expect((await send(actor, "get", DASHBOARD)).status).toBe(200);
      expect((await send(actor, "get", PROGRESS)).status).toBe(403);
      expect((await send(actor, "get", RESULTS)).status).toBe(403);
    });

    it("apprenant : les trois routes sont autorisees", async () => {
      const { actor } = await learner();
      for (const url of [DASHBOARD, PROGRESS, RESULTS]) expect((await send(actor, "get", url)).status).toBe(200);
    });
  });

  describe("tableau de bord formateur", () => {
    it("formateur sans donnees : zeros et liste vide", async () => {
      const { actor } = await trainer();
      const res = await send(actor, "get", DASHBOARD);
      expect(res.body).toEqual({
        role: "TRAINER",
        totals: { weekSessions: 0, learners: 0, attendanceToRecord: 0 },
        upcomingSessions: [],
        alerts: { pendingGrades: 0 },
      });
    });

    it("prochaines sessions : les siennes seulement, a venir, par date croissante, 5 au maximum, inscrits sans les annulations", async () => {
      const { user, actor } = await trainer(1);
      const other = await makeUser("TRAINER", 2);
      const mine = await makeCourse({ name: "Formation A", trainerId: user.id });
      const theirs = await makeCourse({ name: "Formation B", trainerId: other.id });
      const learners = [await makeUser("LEARNER", 1), await makeUser("LEARNER", 2), await makeUser("LEARNER", 3)];
      await makeEnrollmentRow(learners[0].id, mine.id, "CONFIRMED");
      await makeEnrollmentRow(learners[1].id, mine.id, "PENDING");
      await makeEnrollmentRow(learners[2].id, mine.id, "CANCELLED");
      await makeSessionRow(mine.id, { trainerId: user.id, startsInHours: -5 });
      for (const hours of [90, 30, 60, 120, 150, 180, 210]) await makeSessionRow(mine.id, { trainerId: user.id, startsInHours: hours });
      await makeSessionRow(theirs.id, { trainerId: other.id, startsInHours: 10 });

      const { upcomingSessions } = (await send(actor, "get", DASHBOARD)).body;
      expect(upcomingSessions).toHaveLength(5);
      const starts = upcomingSessions.map((s: { startsAt: string }) => new Date(s.startsAt).getTime());
      expect(starts).toEqual([...starts].sort((a, b) => a - b));
      expect(upcomingSessions.every((s: { course: { name: string } }) => s.course.name === "Formation A")).toBe(true);
      expect(upcomingSessions[0]).toMatchObject({ enrolled: 2, location: "Salle A1", capacity: 20, trainer: { id: user.id } });
    });

    it("sessions de la semaine : compte les siennes dans les 7 prochains jours", async () => {
      const { user, actor } = await trainer(1);
      const other = await makeUser("TRAINER", 2);
      const course = await makeCourse({ trainerId: user.id });
      for (const hours of [-24, 24, 100, 200]) await makeSessionRow(course.id, { trainerId: user.id, startsInHours: hours });
      await makeSessionRow(course.id, { trainerId: other.id, startsInHours: 30 });
      expect((await send(actor, "get", DASHBOARD)).body.totals.weekSessions).toBe(2);
    });

    it("apprenants suivis : distincts, hors annules, hors brouillons", async () => {
      const { user, actor } = await trainer(1);
      const [a, b, c, d] = [await makeUser("LEARNER", 1), await makeUser("LEARNER", 2), await makeUser("LEARNER", 3), await makeUser("LEARNER", 4)];
      const first = await makeCourse({ name: "Une", trainerId: user.id });
      const second = await makeCourse({ name: "Deux", trainerId: user.id });
      const draft = await makeCourse({ name: "Brouillon", trainerId: user.id, status: "DRAFT" });
      await makeEnrollmentRow(a.id, first.id, "CONFIRMED");
      await makeEnrollmentRow(a.id, second.id, "CONFIRMED");
      await makeEnrollmentRow(b.id, second.id, "PENDING");
      await makeEnrollmentRow(c.id, first.id, "CANCELLED");
      await makeEnrollmentRow(d.id, draft.id, "CONFIRMED");
      expect((await send(actor, "get", DASHBOARD)).body.totals.learners).toBe(2);
    });

    it("presences a saisir : sessions terminees (60 jours) dont des inscrits n'ont pas de presence", async () => {
      const { user, actor } = await trainer(1);
      const other = await makeUser("TRAINER", 2);
      const [a, b] = [await makeUser("LEARNER", 1), await makeUser("LEARNER", 2)];
      const course = await makeCourse({ trainerId: user.id });
      await makeEnrollmentRow(a.id, course.id, "CONFIRMED");
      await makeEnrollmentRow(b.id, course.id, "CONFIRMED");
      const partial = await makeSessionRow(course.id, { trainerId: user.id, startsInHours: -30 });
      await record(partial.id, a.id, "PRESENT");
      const complete = await makeSessionRow(course.id, { trainerId: user.id, startsInHours: -60 });
      await record(complete.id, a.id, "PRESENT");
      await record(complete.id, b.id, "ABSENT");
      await makeSessionRow(course.id, { trainerId: user.id, startsInHours: 24 }); // a venir
      await makeSessionRow(course.id, { trainerId: user.id, startsInHours: -24 * 70 }); // trop ancienne
      await makeSessionRow(course.id, { trainerId: other.id, startsInHours: -40 }); // d'un autre formateur
      const empty = await makeCourse({ name: "Sans inscrit", trainerId: user.id });
      await makeSessionRow(empty.id, { trainerId: user.id, startsInHours: -40 }); // rien a saisir
      expect((await send(actor, "get", DASHBOARD)).body.totals.attendanceToRecord).toBe(1);
    });

    it("notes en attente : evaluations dont des inscrits n'ont pas de note finale", async () => {
      const { user, actor } = await trainer(1);
      const [a, b, gone] = [await makeUser("LEARNER", 1), await makeUser("LEARNER", 2), await makeUser("LEARNER", 3)];
      const course = await makeCourse({ trainerId: user.id });
      await makeEnrollmentRow(a.id, course.id, "CONFIRMED");
      await makeEnrollmentRow(b.id, course.id, "CONFIRMED");
      await makeEnrollmentRow(gone.id, course.id, "CANCELLED");
      const partial = await makeEvaluationRow(course.id, "Partielle");
      await makeGradeRow(partial.id, a.id, 12, "VALIDATED");
      await makeGradeRow(partial.id, b.id, 9, "PENDING");
      const done = await makeEvaluationRow(course.id, "Terminee");
      await makeGradeRow(done.id, a.id, 14, "VALIDATED");
      await makeGradeRow(done.id, b.id, 6, "FAILED");
      expect((await send(actor, "get", DASHBOARD)).body.alerts.pendingGrades).toBe(1);
    });
  });

  describe("tableau de bord apprenant", () => {
    it("apprenant sans donnees : valeurs nulles et listes vides", async () => {
      const { actor } = await learner();
      expect((await send(actor, "get", DASHBOARD)).body).toEqual({
        role: "LEARNER",
        totals: { courses: 0, attendanceRate: null, average: null },
        upcomingSessions: [],
        announcements: [],
      });
    });

    it("formations en cours : publiees et non annulees seulement", async () => {
      const { user, actor } = await learner(1);
      const published = await makeCourse({ name: "Publiee" });
      const archived = await makeCourse({ name: "Archivee", status: "ARCHIVED" });
      const draft = await makeCourse({ name: "Brouillon", status: "DRAFT" });
      const cancelled = await makeCourse({ name: "Annulee" });
      await makeEnrollmentRow(user.id, published.id, "CONFIRMED");
      await makeEnrollmentRow(user.id, archived.id, "CONFIRMED");
      await makeEnrollmentRow(user.id, draft.id, "CONFIRMED");
      await makeEnrollmentRow(user.id, cancelled.id, "CANCELLED");
      expect((await send(actor, "get", DASHBOARD)).body.totals.courses).toBe(1);
    });

    it("taux de presence : (present + retard) / enregistrees, ses seules presences, hors inscription annulee", async () => {
      const { user, actor } = await learner(1);
      const other = await makeUser("LEARNER", 2);
      const course = await makeCourse();
      const cancelled = await makeCourse({ name: "Annulee" });
      await makeEnrollmentRow(user.id, course.id, "CONFIRMED");
      await makeEnrollmentRow(other.id, course.id, "CONFIRMED");
      await makeEnrollmentRow(user.id, cancelled.id, "CANCELLED");
      const sessions = [];
      for (const hours of [-70, -50, -30]) sessions.push(await makeSessionRow(course.id, { startsInHours: hours }));
      await record(sessions[0].id, user.id, "PRESENT");
      await record(sessions[1].id, user.id, "LATE");
      await record(sessions[2].id, user.id, "ABSENT");
      for (const s of sessions) await record(s.id, other.id, "ABSENT");
      const gone = await makeSessionRow(cancelled.id, { startsInHours: -20 });
      await record(gone.id, user.id, "ABSENT");
      expect((await send(actor, "get", DASHBOARD)).body.totals.attendanceRate).toBe(67);
    });

    it("moyenne generale sur 20 : notes finales seulement, ramenees au bareme", async () => {
      const { user, actor } = await learner(1);
      const course = await makeCourse();
      await makeEnrollmentRow(user.id, course.id, "CONFIRMED");
      const e1 = await makeEvaluationRow(course.id, "E1", 20);
      const e2 = await makeEvaluationRow(course.id, "E2", 10);
      const e3 = await makeEvaluationRow(course.id, "E3", 20);
      const e4 = await makeEvaluationRow(course.id, "E4", 20);
      await makeGradeRow(e1.id, user.id, 15, "VALIDATED");
      await makeGradeRow(e2.id, user.id, 6, "FAILED"); // 12 sur 20
      await makeGradeRow(e3.id, user.id, 2, "PENDING"); // ignoree
      await makeGradeRow(e4.id, user.id, null, "VALIDATED"); // sans note : ignoree
      expect((await send(actor, "get", DASHBOARD)).body.totals.average).toBe(13.5);
    });

    it("prochaines sessions : celles de ses formations, a venir, sans nombre d'inscrits", async () => {
      const { user, actor } = await learner(1);
      const mine = await makeCourse({ name: "Ma formation" });
      const notMine = await makeCourse({ name: "Autre formation" });
      await makeEnrollmentRow(user.id, mine.id, "CONFIRMED");
      await makeSessionRow(mine.id, { startsInHours: -10 });
      await makeSessionRow(mine.id, { startsInHours: 48 });
      await makeSessionRow(mine.id, { startsInHours: 24 });
      await makeSessionRow(notMine.id, { startsInHours: 12 });
      const { upcomingSessions } = (await send(actor, "get", DASHBOARD)).body;
      expect(upcomingSessions).toHaveLength(2);
      expect(new Date(upcomingSessions[0].startsAt).getTime()).toBeLessThan(new Date(upcomingSessions[1].startsAt).getTime());
      expect(upcomingSessions.every((s: Record<string, unknown>) => !("enrolled" in s))).toBe(true);
    });

    it("annonces : ses trois dernieres notifications non lues, jamais celles des autres", async () => {
      const { user, actor } = await learner(1);
      const other = await makeUser("LEARNER", 2);
      await notify(user.id, "Ancienne");
      await new Promise((r) => setTimeout(r, 5));
      await notify(user.id, "Lue", true);
      await notify(user.id, "Recente 1");
      await new Promise((r) => setTimeout(r, 5));
      await notify(user.id, "Recente 2");
      await new Promise((r) => setTimeout(r, 5));
      await notify(user.id, "Recente 3");
      await notify(other.id, "Pour un autre");
      const { announcements } = (await send(actor, "get", DASHBOARD)).body;
      expect(announcements.map((a: { title: string }) => a.title)).toEqual(["Recente 3", "Recente 2", "Recente 1"]);
      expect(Object.keys(announcements[0]).sort()).toEqual(["body", "createdAt", "id", "title"]);
    });
  });

  describe("progression de l'apprenant", () => {
    it("une ligne par formation suivie, triee par nom, avec les indicateurs calcules", async () => {
      const { user, actor } = await learner(1);
      const coach = await makeUser("TRAINER", 1, { name: "Formateur Dupont" });
      const beta = await makeCourse({ name: "Beta", trainerId: coach.id });
      const alpha = await makeCourse({ name: "Alpha" });
      const enrollmentBeta = await makeEnrollmentRow(user.id, beta.id, "CONFIRMED");
      await makeEnrollmentRow(user.id, alpha.id, "PENDING");
      const past1 = await makeSessionRow(beta.id, { startsInHours: -72 });
      const past2 = await makeSessionRow(beta.id, { startsInHours: -48 });
      const soon = await makeSessionRow(beta.id, { startsInHours: 24, location: "Salle C3" });
      await makeSessionRow(beta.id, { startsInHours: 96 });
      await record(past1.id, user.id, "PRESENT");
      await record(past2.id, user.id, "ABSENT");
      const ev = await makeEvaluationRow(beta.id, "Controle", 10);
      await makeGradeRow(ev.id, user.id, 8, "VALIDATED");

      const { data } = (await send(actor, "get", PROGRESS)).body;
      expect(data.map((r: { course: string }) => r.course)).toEqual(["Alpha", "Beta"]);
      expect(data[1]).toMatchObject({
        courseId: beta.id,
        enrollmentId: enrollmentBeta.id,
        enrollmentStatus: "CONFIRMED",
        trainer: { id: coach.id, name: "Formateur Dupont" },
        sessions: 4,
        sessionsDone: 2,
        progress: 50,
        recorded: 2,
        attendanceRate: 50,
        average: 16,
        nextSession: { id: soon.id, location: "Salle C3" },
      });
      expect(data[0]).toMatchObject({ enrollmentStatus: "PENDING", sessions: 0, sessionsDone: 0, progress: 0, attendanceRate: null, average: null, nextSession: null, trainer: null });
    });

    it("exclut les inscriptions annulees, les brouillons et tout ce qui appartient a un autre apprenant", async () => {
      const { user, actor } = await learner(1);
      const other = await makeUser("LEARNER", 2, { name: "Voisin Secret" });
      const visible = await makeCourse({ name: "Visible" });
      const cancelled = await makeCourse({ name: "Annulee" });
      const draft = await makeCourse({ name: "Brouillon", status: "DRAFT" });
      const foreign = await makeCourse({ name: "Etrangere" });
      await makeEnrollmentRow(user.id, visible.id, "CONFIRMED");
      await makeEnrollmentRow(user.id, cancelled.id, "CANCELLED");
      await makeEnrollmentRow(user.id, draft.id, "CONFIRMED");
      await makeEnrollmentRow(other.id, foreign.id, "CONFIRMED");
      const session = await makeSessionRow(visible.id, { startsInHours: -10 });
      await record(session.id, other.id, "ABSENT");
      const res = await send(actor, "get", PROGRESS);
      expect(res.body.data.map((r: { course: string }) => r.course)).toEqual(["Visible"]);
      expect(res.body.data[0].attendanceRate).toBeNull();
      expect(JSON.stringify(res.body)).not.toContain("Voisin Secret");
    });
  });

  describe("resultats de l'apprenant", () => {
    it("liste ses evaluations (note masquee tant qu'elle n'est pas finale), triees par formation puis titre", async () => {
      const { user, actor } = await learner(1);
      const other = await makeUser("LEARNER", 2);
      const course = await makeCourse({ name: "Gestion" });
      const second = await makeCourse({ name: "Compta" });
      await makeEnrollmentRow(user.id, course.id, "CONFIRMED");
      await makeEnrollmentRow(user.id, second.id, "CONFIRMED");
      await makeEnrollmentRow(other.id, course.id, "CONFIRMED");
      const e1 = await makeEvaluationRow(course.id, "B final", 20);
      const e2 = await makeEvaluationRow(course.id, "A partiel", 20);
      const e3 = await makeEvaluationRow(course.id, "C oral", 10);
      const e4 = await makeEvaluationRow(second.id, "Z compta", 20);
      await makeEvaluationRow((await makeCourse({ name: "Etrangere" })).id, "Hors perimetre", 20);
      await makeGradeRow(e1.id, user.id, 14, "VALIDATED");
      await makeGradeRow(e2.id, user.id, 7, "PENDING"); // brouillon du formateur : note non visible
      await makeGradeRow(e4.id, user.id, 5, "FAILED");
      await makeGradeRow(e1.id, other.id, 19, "VALIDATED"); // note d'un autre : jamais exposee
      void e3;

      const { data } = (await send(actor, "get", RESULTS)).body;
      expect(data.map((r: { title: string }) => r.title)).toEqual(["Z compta", "A partiel", "B final", "C oral"]);
      expect(data[0]).toMatchObject({ course: { name: "Compta" }, maxScore: 20, score: 5, status: "FAILED" });
      expect(data[1]).toMatchObject({ score: null, status: "PENDING" });
      expect(data[2]).toMatchObject({ score: 14, status: "VALIDATED" });
      expect(data[3]).toMatchObject({ score: null, status: "PENDING", maxScore: 10 });
      expect(data.some((r: { score: number | null }) => r.score === 19)).toBe(false);
    });

    it("ignore les formations annulees et les brouillons", async () => {
      const { user, actor } = await learner(1);
      const cancelled = await makeCourse({ name: "Annulee" });
      const draft = await makeCourse({ name: "Brouillon", status: "DRAFT" });
      await makeEnrollmentRow(user.id, cancelled.id, "CANCELLED");
      await makeEnrollmentRow(user.id, draft.id, "CONFIRMED");
      await makeEvaluationRow(cancelled.id);
      await makeEvaluationRow(draft.id);
      expect((await send(actor, "get", RESULTS)).body).toEqual({ data: [] });
    });
  });
});
