import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../lib/prisma.js";
import { NOTIFICATION_TITLES as T } from "../services/notification-messages.js";
import { resetDatabase } from "./helpers.js";
import {
  hoursFromNow, loginAs, makeCourse, makeEnrollmentRow, makeEvaluationRow, makeGradeRow, makeSessionRow, makeUser,
  notificationsOf, send, titlesOf, totalNotifications,
} from "./notification-event-helpers.js";

// Operations simultanees sur de vraies requetes HTTP et la vraie base de test.
// Les assertions portent sur des INVARIANTS valables pour tous les ordres d'execution possibles :
// aucun test ne depend de l'ordre dans lequel les requetes sont resolues.
async function world() {
  const admin = await makeUser("ADMIN", 1);
  const trainerA = await makeUser("TRAINER", 1);
  const trainerB = await makeUser("TRAINER", 2);
  const trainerC = await makeUser("TRAINER", 3);
  const l1 = await makeUser("LEARNER", 1);
  const l2 = await makeUser("LEARNER", 2);
  const course = await makeCourse();
  return { admin, trainerA, trainerB, trainerC, l1, l2, course, adminActor: await loginAs(admin), learnerActor: await loginAs(l1) };
}
type World = Awaited<ReturnType<typeof world>>;
const sorted = (values: string[]) => [...values].sort();
const activeCount = (courseId: string) => prisma.enrollment.count({ where: { courseId, status: { not: "CANCELLED" } } });
const iso = (hours: number) => hoursFromNow(hours).toISOString();

describe("concurrence : sessions", () => {
  let w: World;
  beforeEach(async () => {
    await resetDatabase();
    w = await world();
    await makeEnrollmentRow(w.l1.id, w.course.id, "CONFIRMED");
    await makeEnrollmentRow(w.l2.id, w.course.id, "CONFIRMED");
  });
  const patch = (id: string, body: object) => send(w.adminActor, "patch", `/api/training-sessions/${id}`, body);

  it("deux PATCH identiques simultanes : une seule notification par destinataire", async () => {
    const s = await makeSessionRow(w.course.id, { trainerId: w.trainerA.id, location: "Salle A1" });
    const results = await Promise.all([patch(s.id, { location: "Salle Atlas" }), patch(s.id, { location: "Salle Atlas" })]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    for (const id of [w.trainerA.id, w.l1.id, w.l2.id]) expect(await titlesOf(id)).toEqual([T.sessionModified]);
  });

  it("deux PATCH differents simultanes : chaque changement est notifie une fois, etat final coherent", async () => {
    const s = await makeSessionRow(w.course.id, { trainerId: w.trainerA.id, location: "Salle A1" });
    const results = await Promise.all([patch(s.id, { location: "Salle B" }), patch(s.id, { location: "Salle C" })]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    const finalLocation = (await prisma.trainingSession.findUniqueOrThrow({ where: { id: s.id } })).location;
    expect(["Salle B", "Salle C"]).toContain(finalLocation);
    for (const id of [w.trainerA.id, w.l1.id, w.l2.id]) {
      const list = await notificationsOf(id);
      expect(list.map((n) => n.title)).toEqual([T.sessionModified, T.sessionModified]);
      expect(list.some((n) => n.body.includes("Salle B"))).toBe(true);
      expect(list.some((n) => n.body.includes("Salle C"))).toBe(true);
    }
  });

  it("PATCH et DELETE simultanes : resultat coherent quel que soit l'ordre", async () => {
    const s = await makeSessionRow(w.course.id, { trainerId: w.trainerA.id, location: "Salle A1" });
    const [patched, deleted] = await Promise.all([patch(s.id, { location: "Salle Atlas" }), send(w.adminActor, "delete", `/api/training-sessions/${s.id}`)]);
    expect(deleted.status).toBe(204);
    expect([200, 404]).toContain(patched.status);
    expect(await prisma.trainingSession.count({ where: { id: s.id } })).toBe(0);
    const expected = patched.status === 200 ? sorted([T.sessionModified, T.sessionCancelled]) : [T.sessionCancelled];
    for (const id of [w.trainerA.id, w.l1.id, w.l2.id]) expect(sorted(await titlesOf(id))).toEqual(expected);
  });

  it("reaffectations simultanees A vers B et A vers C : chaque personne recoit le message de sa transition", async () => {
    const s = await makeSessionRow(w.course.id, { trainerId: w.trainerA.id });
    const results = await Promise.all([patch(s.id, { trainerId: w.trainerB.id }), patch(s.id, { trainerId: w.trainerC.id })]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    const finalId = (await prisma.trainingSession.findUniqueOrThrow({ where: { id: s.id } })).trainerId;
    expect([w.trainerB.id, w.trainerC.id]).toContain(finalId);
    const otherId = finalId === w.trainerB.id ? w.trainerC.id : w.trainerB.id;
    expect(await titlesOf(w.trainerA.id)).toEqual([T.trainerRemoved]);
    expect(await titlesOf(finalId as string)).toEqual([T.trainerAssigned]);
    expect(sorted(await titlesOf(otherId))).toEqual(sorted([T.trainerAssigned, T.trainerRemoved]));
    for (const l of [w.l1, w.l2]) expect(await titlesOf(l.id)).toEqual([T.trainerChanged, T.trainerChanged]);
  });
});

describe("concurrence : inscriptions et notes", () => {
  let w: World;
  beforeEach(async () => {
    await resetDatabase();
    w = await world();
  });

  it("annulation simultanee d'un administrateur : une seule notification a l'apprenant", async () => {
    const e = await makeEnrollmentRow(w.l1.id, w.course.id, "CONFIRMED");
    const results = await Promise.all([1, 2].map(() => send(w.adminActor, "post", `/api/enrollments/${e.id}/cancel`)));
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(await titlesOf(w.l1.id)).toEqual([T.enrollmentCancelled]);
  });

  it("auto-annulation simultanee : une seule notification par administrateur, aucune pour l'apprenant", async () => {
    const admin2 = await makeUser("ADMIN", 2);
    const e = await makeEnrollmentRow(w.l1.id, w.course.id, "CONFIRMED");
    const results = await Promise.all([1, 2].map(() => send(w.learnerActor, "post", `/api/enrollments/${e.id}/cancel`)));
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    for (const id of [w.admin.id, admin2.id]) expect(await titlesOf(id)).toEqual([T.enrollmentCancelledByLearner]);
    expect(await notificationsOf(w.l1.id)).toEqual([]);
  });

  it("deux sauvegardes de notes identiques simultanees : une seule notification", async () => {
    await makeEnrollmentRow(w.l1.id, w.course.id, "CONFIRMED");
    const ev = await makeEvaluationRow(w.course.id);
    const save = () => send(w.adminActor, "put", `/api/evaluations/${ev.id}/grades`, { records: [{ studentId: w.l1.id, score: 14, status: "VALIDATED" }] });
    const results = await Promise.all([save(), save()]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(await titlesOf(w.l1.id)).toEqual([T.gradeAvailable]);
  });

  it("deux mises a jour de notes simultanees vers la meme valeur : une seule 'Note mise a jour'", async () => {
    await makeEnrollmentRow(w.l1.id, w.course.id, "CONFIRMED");
    const ev = await makeEvaluationRow(w.course.id);
    await makeGradeRow(ev.id, w.l1.id, 10, "VALIDATED");
    const save = () => send(w.adminActor, "put", `/api/evaluations/${ev.id}/grades`, { records: [{ studentId: w.l1.id, score: 16, status: "VALIDATED" }] });
    const results = await Promise.all([save(), save()]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(await titlesOf(w.l1.id)).toEqual([T.gradeUpdated]);
  });
});

describe("concurrence : regle de capacite d'une meme formation", () => {
  beforeEach(resetDatabase);

  it("six inscriptions simultanees pour deux places : exactement deux reussissent, les autres sont refusees (SESSION_FULL)", async () => {
    const w = await world();
    await makeSessionRow(w.course.id, { capacity: 2 });
    const learners = await Promise.all([3, 4, 5, 6, 7, 8].map((n) => makeUser("LEARNER", n)));
    const results = await Promise.all(
      learners.map((l) => send(w.adminActor, "post", "/api/enrollments", { studentId: l.id, courseId: w.course.id, status: "CONFIRMED" })),
    );
    const ok = results.filter((r) => r.status === 201);
    const refused = results.filter((r) => r.status === 409);
    expect(ok).toHaveLength(2);
    expect(refused).toHaveLength(4);
    expect(refused.every((r) => r.body.error.code === "SESSION_FULL")).toBe(true);
    expect(await activeCount(w.course.id)).toBe(2);
    expect(await totalNotifications()).toBe(2); // uniquement les deux apprenants confirmes
  });

  it("deux reactivations simultanees pour une seule place : une reussit, l'autre est refusee", async () => {
    const w = await world();
    await makeSessionRow(w.course.id, { capacity: 1 });
    const e1 = await makeEnrollmentRow(w.l1.id, w.course.id, "CANCELLED");
    const e2 = await makeEnrollmentRow(w.l2.id, w.course.id, "CANCELLED");
    const results = await Promise.all([e1, e2].map((e) => send(w.adminActor, "patch", `/api/enrollments/${e.id}`, { status: "CONFIRMED" })));
    expect(sorted(results.map((r) => String(r.status)))).toEqual(["200", "409"]);
    expect(results.find((r) => r.status === 409)?.body.error.code).toBe("SESSION_FULL");
    expect(await activeCount(w.course.id)).toBe(1);
    expect(await totalNotifications()).toBe(1);
  });

  it("inscription et baisse de capacite d'une session simultanees : jamais plus d'inscrits que de places", async () => {
    const w = await world();
    const s = await makeSessionRow(w.course.id, { capacity: 2 });
    await makeEnrollmentRow(w.l1.id, w.course.id, "CONFIRMED");
    const [enrolled, resized] = await Promise.all([
      send(w.adminActor, "post", "/api/enrollments", { studentId: w.l2.id, courseId: w.course.id, status: "CONFIRMED" }),
      send(w.adminActor, "patch", `/api/training-sessions/${s.id}`, { capacity: 1 }),
    ]);
    const enrollFirst = enrolled.status === 201 && resized.status === 409 && resized.body.error.code === "CAPACITY_TOO_LOW";
    const resizeFirst = resized.status === 200 && enrolled.status === 409 && enrolled.body.error.code === "SESSION_FULL";
    expect(enrollFirst || resizeFirst).toBe(true);
    const capacity = (await prisma.trainingSession.findUniqueOrThrow({ where: { id: s.id } })).capacity;
    expect(await activeCount(w.course.id)).toBeLessThanOrEqual(capacity);
  });

  it("inscription et creation d'une session de capacite 1 simultanees : jamais plus d'inscrits que de places", async () => {
    const w = await world();
    await makeEnrollmentRow(w.l1.id, w.course.id, "CONFIRMED");
    const [enrolled, created] = await Promise.all([
      send(w.adminActor, "post", "/api/enrollments", { studentId: w.l2.id, courseId: w.course.id, status: "CONFIRMED" }),
      send(w.adminActor, "post", "/api/training-sessions", { courseId: w.course.id, startsAt: iso(48), endsAt: iso(50), location: "Salle Atlas", capacity: 1 }),
    ]);
    const enrollFirst = enrolled.status === 201 && created.status === 409 && created.body.error.code === "CAPACITY_TOO_LOW";
    const sessionFirst = created.status === 201 && enrolled.status === 409 && enrolled.body.error.code === "SESSION_FULL";
    expect(enrollFirst || sessionFirst).toBe(true);
    const sessions = await prisma.trainingSession.findMany({ where: { courseId: w.course.id }, select: { capacity: true } });
    for (const s of sessions) expect(await activeCount(w.course.id)).toBeLessThanOrEqual(s.capacity);
  });
});
