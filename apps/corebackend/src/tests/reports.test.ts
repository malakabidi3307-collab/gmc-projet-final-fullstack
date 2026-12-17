import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../lib/prisma.js";
import { ADMIN_ORIGIN, resetDatabase } from "./helpers.js";
import { loginAs, makeCourse, makeEnrollmentRow, makeSessionRow, makeUser, send } from "./notification-event-helpers.js";
import { app } from "./session-helpers.js";

// Rapports : GET /api/admin/reports/attendance (taux de presence par formation), reserve aux administrateurs.
const URL = "/api/admin/reports/attendance";
type Row = { courseId: string; course: string; status: string; enrolled: number; sessions: number; recorded: number; rate: number | null };

const record = (sessionId: string, studentId: string, status: "PRESENT" | "ABSENT" | "LATE") =>
  prisma.attendance.create({ data: { sessionId, studentId, status } });

describe("rapports : taux de presence par formation", () => {
  beforeEach(resetDatabase);

  const admin = async () => loginAs(await makeUser("ADMIN", 1));
  const rows = async (): Promise<Row[]> => (await send(await admin(), "get", URL)).body.data;

  it("sans session : 401", async () => {
    expect((await request(app).get(URL).set("Origin", ADMIN_ORIGIN)).status).toBe(401);
  });

  it("formateur et apprenant : 403", async () => {
    for (const actor of [await loginAs(await makeUser("TRAINER", 1)), await loginAs(await makeUser("LEARNER", 1))]) {
      expect((await send(actor, "get", URL)).status).toBe(403);
    }
  });

  it("aucune formation : liste vide", async () => {
    const res = await send(await admin(), "get", URL);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [] });
  });

  it("formation sans presence enregistree : taux null, inscrits et sessions comptes (inscriptions annulees exclues)", async () => {
    const course = await makeCourse({ name: "Formation Alpha" });
    await makeSessionRow(course.id, {});
    await makeSessionRow(course.id, { startsInHours: 72 });
    await makeEnrollmentRow((await makeUser("LEARNER", 1)).id, course.id, "CONFIRMED");
    await makeEnrollmentRow((await makeUser("LEARNER", 2)).id, course.id, "PENDING");
    await makeEnrollmentRow((await makeUser("LEARNER", 3)).id, course.id, "CANCELLED");
    expect(await rows()).toEqual([
      { courseId: course.id, course: "Formation Alpha", status: "PUBLISHED", enrolled: 2, sessions: 2, recorded: 0, rate: null },
    ]);
  });

  it("taux = (presents + retards) / presences enregistrees, arrondi a l'entier", async () => {
    const course = await makeCourse({ name: "Formation Alpha" });
    const session = await makeSessionRow(course.id, {});
    const [l1, l2, l3] = [await makeUser("LEARNER", 1), await makeUser("LEARNER", 2), await makeUser("LEARNER", 3)];
    for (const l of [l1, l2, l3]) await makeEnrollmentRow(l.id, course.id, "CONFIRMED");
    await record(session.id, l1.id, "PRESENT");
    await record(session.id, l2.id, "LATE");
    await record(session.id, l3.id, "ABSENT");
    const [row] = await rows();
    expect(row.recorded).toBe(3);
    expect(row.rate).toBe(67);
  });

  it("100 % et 0 % sont renvoyes tels quels", async () => {
    const all = await makeCourse({ name: "Toujours la" });
    const none = await makeCourse({ name: "Jamais la" });
    const [l1, l2] = [await makeUser("LEARNER", 1), await makeUser("LEARNER", 2)];
    const s1 = await makeSessionRow(all.id, {});
    const s2 = await makeSessionRow(none.id, {});
    await makeEnrollmentRow(l1.id, all.id, "CONFIRMED");
    await makeEnrollmentRow(l2.id, none.id, "CONFIRMED");
    await record(s1.id, l1.id, "PRESENT");
    await record(s2.id, l2.id, "ABSENT");
    const byName = Object.fromEntries((await rows()).map((r) => [r.course, r.rate]));
    expect(byName).toEqual({ "Toujours la": 100, "Jamais la": 0 });
  });

  it("les presences d'un apprenant dont l'inscription est annulee ne comptent pas", async () => {
    const course = await makeCourse({ name: "Formation Alpha" });
    const session = await makeSessionRow(course.id, {});
    const [active, cancelled] = [await makeUser("LEARNER", 1), await makeUser("LEARNER", 2)];
    await makeEnrollmentRow(active.id, course.id, "CONFIRMED");
    await makeEnrollmentRow(cancelled.id, course.id, "CANCELLED");
    await record(session.id, active.id, "PRESENT");
    await record(session.id, cancelled.id, "ABSENT");
    const [row] = await rows();
    expect(row.recorded).toBe(1);
    expect(row.rate).toBe(100);
  });

  it("les formations sont independantes et triees par nom", async () => {
    const b = await makeCourse({ name: "Beta" });
    const a = await makeCourse({ name: "Alpha" });
    const learner = await makeUser("LEARNER", 1);
    const sb = await makeSessionRow(b.id, {});
    await makeEnrollmentRow(learner.id, b.id, "CONFIRMED");
    await record(sb.id, learner.id, "PRESENT");
    const result = await rows();
    expect(result.map((r) => r.course)).toEqual(["Alpha", "Beta"]);
    expect(result[0]).toMatchObject({ courseId: a.id, recorded: 0, rate: null, enrolled: 0, sessions: 0 });
    expect(result[1].rate).toBe(100);
  });

  it("une formation brouillon ou archivee est listee avec son statut", async () => {
    await makeCourse({ name: "Brouillon", status: "DRAFT" });
    await makeCourse({ name: "Archivee", status: "ARCHIVED" });
    expect((await rows()).map((r) => [r.course, r.status])).toEqual([["Archivee", "ARCHIVED"], ["Brouillon", "DRAFT"]]);
  });

  it("n'expose aucune donnee personnelle", async () => {
    const course = await makeCourse({ name: "Formation Alpha" });
    const learner = await makeUser("LEARNER", 1);
    const session = await makeSessionRow(course.id, {});
    await makeEnrollmentRow(learner.id, course.id, "CONFIRMED");
    await record(session.id, learner.id, "PRESENT");
    const text = JSON.stringify(await rows());
    expect(text).not.toContain(learner.email);
    expect(text).not.toContain(learner.name);
  });
});
