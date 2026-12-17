import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../lib/prisma.js";
import { NOTIFICATION_TITLES as T } from "../services/notification-messages.js";
import { resetDatabase } from "./helpers.js";
import {
  loginAs, makeCourse, makeEnrollmentRow, makeEvaluationRow, makeGradeRow, makeUser, notificationsOf, send, titlesOf, totalNotifications,
} from "./notification-event-helpers.js";

// Evenements 7 et 8 : creation d'une evaluation (jamais presentee comme une "publication") et notes disponibles.
async function world(options: { courseStatus?: "DRAFT" | "PUBLISHED" | "ARCHIVED" } = {}) {
  const admin = await makeUser("ADMIN", 1);
  const trainer = await makeUser("TRAINER", 1);
  const otherTrainer = await makeUser("TRAINER", 2);
  const l1 = await makeUser("LEARNER", 1);
  const l2 = await makeUser("LEARNER", 2);
  const l3 = await makeUser("LEARNER", 3); // inscription PENDING
  const l4 = await makeUser("LEARNER", 4); // inscription CANCELLED
  const l5 = await makeUser("LEARNER", 5, { status: "DISABLED" });
  const course = await makeCourse({ status: options.courseStatus ?? "PUBLISHED", trainerId: trainer.id });
  await makeEnrollmentRow(l1.id, course.id, "CONFIRMED");
  await makeEnrollmentRow(l2.id, course.id, "CONFIRMED");
  await makeEnrollmentRow(l3.id, course.id, "PENDING");
  await makeEnrollmentRow(l4.id, course.id, "CANCELLED");
  await makeEnrollmentRow(l5.id, course.id, "CONFIRMED");
  return {
    admin, trainer, otherTrainer, l1, l2, l3, l4, l5, course,
    adminActor: await loginAs(admin), trainerActor: await loginAs(trainer),
    otherTrainerActor: await loginAs(otherTrainer), learnerActor: await loginAs(l1),
  };
}
type World = Awaited<ReturnType<typeof world>>;

async function expectNone(...userIds: string[]) {
  for (const id of userIds) expect(await notificationsOf(id)).toEqual([]);
}
const gradeOf = (evaluationId: string, studentId: string) =>
  prisma.grade.findUnique({ where: { evaluationId_studentId: { evaluationId, studentId } } });

describe("evenement : creation d'une evaluation (POST /api/evaluations)", () => {
  let w: World;
  beforeEach(async () => {
    await resetDatabase();
    w = await world();
  });
  const create = (courseId = w.course.id, title = "Controle Alpha") => send(w.adminActor, "post", "/api/evaluations", { courseId, title });

  it("notifie les apprenants CONFIRMED actifs, sans jamais parler de publication", async () => {
    expect((await create()).status).toBe(201);
    for (const l of [w.l1, w.l2]) {
      expect(await titlesOf(l.id)).toEqual([T.evaluationCreated]);
      const [n] = await notificationsOf(l.id);
      expect(n.body).toContain("Controle Alpha");
      expect(n.body).toContain("Formation Alpha");
      expect(`${n.title} ${n.body}`.toLowerCase()).not.toContain("publi");
    }
    await expectNone(w.l3.id, w.l4.id, w.l5.id, w.trainer.id, w.otherTrainer.id, w.admin.id);
  });

  it("formation sans apprenant CONFIRMED : creation reussie, aucune notification", async () => {
    const empty = await makeCourse({ name: "Vide" });
    expect((await create(empty.id)).status).toBe(201);
    expect(await totalNotifications()).toBe(0);
  });

  it("formation DRAFT : aucune notification", async () => {
    await resetDatabase();
    const draft = await world({ courseStatus: "DRAFT" });
    expect((await send(draft.adminActor, "post", "/api/evaluations", { courseId: draft.course.id, title: "Controle Alpha" })).status).toBe(201);
    expect(await totalNotifications()).toBe(0);
  });

  it("formation archivee : la creation reste permise et les apprenants sont prevenus", async () => {
    await prisma.course.update({ where: { id: w.course.id }, data: { status: "ARCHIVED" } });
    expect((await create()).status).toBe(201);
    expect(await titlesOf(w.l1.id)).toEqual([T.evaluationCreated]);
  });

  it("creations refusees (titre invalide, formation inconnue, formateur 403) : aucune notification", async () => {
    expect((await create(w.course.id, "x")).status).toBe(400);
    expect((await create("inconnue")).status).toBe(404);
    expect((await send(w.trainerActor, "post", "/api/evaluations", { courseId: w.course.id, title: "Controle Alpha" })).status).toBe(403);
    expect(await prisma.evaluation.count()).toBe(0);
    expect(await totalNotifications()).toBe(0);
  });
});

describe("evenement : notes (PUT /api/evaluations/:id/grades)", () => {
  let w: World;
  let evaluationId: string;
  beforeEach(async () => {
    await resetDatabase();
    w = await world();
    evaluationId = (await makeEvaluationRow(w.course.id, "Controle Alpha", 20)).id;
  });
  const save = (records: object[], actor = w.adminActor, id = evaluationId) =>
    send(actor, "put", `/api/evaluations/${id}/grades`, { records });
  const rec = (studentId: string, score: number | null, status: "PENDING" | "VALIDATED" | "FAILED") => ({ studentId, score, status });

  it("note validee : l'apprenant est prevenu sans voir la valeur de la note", async () => {
    expect((await save([rec(w.l1.id, 14.5, "VALIDATED")])).status).toBe(200);
    expect(await titlesOf(w.l1.id)).toEqual([T.gradeAvailable]);
    const [n] = await notificationsOf(w.l1.id);
    expect(n.body).toContain("Controle Alpha");
    expect(n.body).toContain("Formation Alpha");
    expect(`${n.title} ${n.body}`).not.toMatch(/14/);
    await expectNone(w.l2.id, w.trainer.id, w.admin.id);
  });

  it("note echouee : l'apprenant est prevenu", async () => {
    expect((await save([rec(w.l2.id, 6, "FAILED")])).status).toBe(200);
    expect(await titlesOf(w.l2.id)).toEqual([T.gradeAvailable]);
  });

  it("statut PENDING (avec ou sans note) : aucune notification", async () => {
    expect((await save([rec(w.l1.id, null, "PENDING"), rec(w.l2.id, 5, "PENDING")])).status).toBe(200);
    expect(await totalNotifications()).toBe(0);
  });

  it("renvoi de notes identiques : aucune notification supplementaire", async () => {
    await makeGradeRow(evaluationId, w.l1.id, 14, "VALIDATED");
    expect((await save([rec(w.l1.id, 14, "VALIDATED")])).status).toBe(200);
    expect((await save([rec(w.l1.id, 14, "VALIDATED")])).status).toBe(200);
    expect(await totalNotifications()).toBe(0);
  });

  it("note modifiee sur un statut final : 'Note mise a jour'", async () => {
    await makeGradeRow(evaluationId, w.l1.id, 14, "VALIDATED");
    expect((await save([rec(w.l1.id, 16, "VALIDATED")])).status).toBe(200);
    expect(await titlesOf(w.l1.id)).toEqual([T.gradeUpdated]);
  });

  it("statut final modifie sans changer la note : 'Note mise a jour'", async () => {
    await makeGradeRow(evaluationId, w.l1.id, 9, "VALIDATED");
    expect((await save([rec(w.l1.id, 9, "FAILED")])).status).toBe(200);
    expect(await titlesOf(w.l1.id)).toEqual([T.gradeUpdated]);
  });

  it("retour d'une note finale a PENDING : aucune notification", async () => {
    await makeGradeRow(evaluationId, w.l1.id, 14, "VALIDATED");
    expect((await save([rec(w.l1.id, 14, "PENDING")])).status).toBe(200);
    expect(await totalNotifications()).toBe(0);
  });

  it("note PENDING existante devenue finale : 'Note disponible'", async () => {
    await makeGradeRow(evaluationId, w.l1.id, null, "PENDING");
    expect((await save([rec(w.l1.id, 12, "VALIDATED")])).status).toBe(200);
    expect(await titlesOf(w.l1.id)).toEqual([T.gradeAvailable]);
  });

  it("lot mixte : seuls les changements reels notifient, et les inscriptions non CONFIRMED sont ignorees", async () => {
    await makeGradeRow(evaluationId, w.l2.id, 8, "FAILED");
    const res = await save([rec(w.l1.id, 15, "VALIDATED"), rec(w.l2.id, 8, "FAILED"), rec(w.l3.id, 11, "VALIDATED")]);
    expect(res.status).toBe(200);
    expect(await titlesOf(w.l1.id)).toEqual([T.gradeAvailable]);
    await expectNone(w.l2.id, w.l3.id);
    expect(await gradeOf(evaluationId, w.l3.id)).not.toBeNull(); // la note est enregistree, seule la notification est omise
  });

  it("apprenant desactive : note enregistree, aucune notification", async () => {
    expect((await save([rec(w.l5.id, 13, "VALIDATED")])).status).toBe(200);
    expect(await gradeOf(evaluationId, w.l5.id)).not.toBeNull();
    expect(await totalNotifications()).toBe(0);
  });

  it("formation DRAFT : note enregistree par un administrateur, aucune notification", async () => {
    await resetDatabase();
    const draft = await world({ courseStatus: "DRAFT" });
    const ev = await makeEvaluationRow(draft.course.id);
    expect((await save([rec(draft.l1.id, 14, "VALIDATED")], draft.adminActor, ev.id)).status).toBe(200);
    expect(await totalNotifications()).toBe(0);
  });

  it("saisies refusees (note hors plage, apprenant annule, evaluation inconnue) : rien n'est enregistre ni notifie", async () => {
    const outOfRange = await save([rec(w.l1.id, 25, "VALIDATED")]);
    expect(outOfRange.status).toBe(400);
    expect(outOfRange.body.error.code).toBe("INVALID_SCORE");
    const cancelled = await save([rec(w.l1.id, 14, "VALIDATED"), rec(w.l4.id, 12, "VALIDATED")]);
    expect(cancelled.status).toBe(400);
    expect(cancelled.body.error.code).toBe("INVALID_STUDENT");
    expect((await save([rec(w.l1.id, 14, "VALIDATED")], w.adminActor, "inconnue")).status).toBe(404);
    expect(await gradeOf(evaluationId, w.l1.id)).toBeNull(); // le lot valide n'est pas enregistre partiellement
    expect(await totalNotifications()).toBe(0);
  });

  it("formateur de la formation : la saisie notifie l'apprenant", async () => {
    expect((await save([rec(w.l1.id, 14, "VALIDATED")], w.trainerActor)).status).toBe(200);
    expect(await titlesOf(w.l1.id)).toEqual([T.gradeAvailable]);
  });

  it("formateur hors perimetre : 404, aucune note ni notification", async () => {
    expect((await save([rec(w.l1.id, 14, "VALIDATED")], w.otherTrainerActor)).status).toBe(404);
    expect(await gradeOf(evaluationId, w.l1.id)).toBeNull();
    expect(await totalNotifications()).toBe(0);
  });

  it("apprenant : 403, aucune note ni notification", async () => {
    expect((await save([rec(w.l1.id, 20, "VALIDATED")], w.learnerActor)).status).toBe(403);
    expect(await gradeOf(evaluationId, w.l1.id)).toBeNull();
    expect(await totalNotifications()).toBe(0);
  });
});
