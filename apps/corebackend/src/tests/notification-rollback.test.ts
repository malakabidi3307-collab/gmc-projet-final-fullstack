import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../lib/prisma.js";
import { resetDatabase } from "./helpers.js";
import {
  loginAs, makeCourse, makeEnrollmentRow, makeEvaluationRow, makeSessionRow, makeUser, send, totalNotifications,
} from "./notification-event-helpers.js";

// Atomicite : si la creation des notifications echoue, la mutation metier est annulee (D4).
// L'echec est simule en faisant lever une erreur au premier appel de notifyUsers. L'assertion
// `failNext === false` prouve que la route a bien appele le service de dispatch (donc la transaction).
const state = vi.hoisted(() => ({ failNext: false }));

vi.mock("../services/notification-dispatch.service.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../services/notification-dispatch.service.js")>();
  return {
    ...actual,
    notifyUsers: vi.fn(async (...args: Parameters<typeof actual.notifyUsers>) => {
      if (state.failNext) {
        state.failNext = false;
        throw new Error("panne simulee de notifyUsers");
      }
      return actual.notifyUsers(...args);
    }),
  };
});

async function world() {
  const admin = await makeUser("ADMIN", 1);
  const trainerA = await makeUser("TRAINER", 1);
  const trainerB = await makeUser("TRAINER", 2);
  const l1 = await makeUser("LEARNER", 1);
  const l2 = await makeUser("LEARNER", 2);
  const course = await makeCourse();
  return { admin, trainerA, trainerB, l1, l2, course, actor: await loginAs(admin) };
}
type World = Awaited<ReturnType<typeof world>>;

const iso = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

describe("rollback : un echec de notification annule l'operation metier", () => {
  let w: World;
  beforeEach(async () => {
    state.failNext = false;
    await resetDatabase();
    w = await world();
  });
  /** Execute la requete avec une panne de notification, verifie le 500 et que le dispatch a ete appele. */
  async function failing(run: () => Promise<{ status: number }>) {
    state.failNext = true;
    const res = await run();
    expect(res.status).toBe(500);
    expect(state.failNext).toBe(false);
    expect(await totalNotifications()).toBe(0);
  }

  it("creation d'inscription : aucune inscription creee, puis la nouvelle tentative reussit", async () => {
    const body = { studentId: w.l1.id, courseId: w.course.id, status: "CONFIRMED" };
    await failing(() => send(w.actor, "post", "/api/enrollments", body));
    expect(await prisma.enrollment.count()).toBe(0);
    expect((await send(w.actor, "post", "/api/enrollments", body)).status).toBe(201);
  });

  it("annulation d'inscription : le statut reste CONFIRMED, puis la nouvelle tentative reussit", async () => {
    const e = await makeEnrollmentRow(w.l1.id, w.course.id, "CONFIRMED");
    await failing(() => send(w.actor, "post", `/api/enrollments/${e.id}/cancel`));
    expect((await prisma.enrollment.findUniqueOrThrow({ where: { id: e.id } })).status).toBe("CONFIRMED");
    expect((await send(w.actor, "post", `/api/enrollments/${e.id}/cancel`)).status).toBe(200);
  });

  it("confirmation d'inscription (PATCH) : le statut reste PENDING, puis la nouvelle tentative reussit", async () => {
    const e = await makeEnrollmentRow(w.l1.id, w.course.id, "PENDING");
    await failing(() => send(w.actor, "patch", `/api/enrollments/${e.id}`, { status: "CONFIRMED" }));
    expect((await prisma.enrollment.findUniqueOrThrow({ where: { id: e.id } })).status).toBe("PENDING");
    expect((await send(w.actor, "patch", `/api/enrollments/${e.id}`, { status: "CONFIRMED" })).status).toBe(200);
  });

  it("creation de session : aucune session creee, puis la nouvelle tentative reussit", async () => {
    const body = { courseId: w.course.id, startsAt: iso(48), endsAt: iso(50), location: "Salle Atlas", capacity: 20, trainerId: w.trainerA.id };
    await failing(() => send(w.actor, "post", "/api/training-sessions", body));
    expect(await prisma.trainingSession.count()).toBe(0);
    expect((await send(w.actor, "post", "/api/training-sessions", body)).status).toBe(201);
  });

  it("modification de session : lieu et formateur inchanges, puis la nouvelle tentative reussit", async () => {
    await makeEnrollmentRow(w.l1.id, w.course.id, "CONFIRMED");
    const s = await makeSessionRow(w.course.id, { trainerId: w.trainerA.id, location: "Salle A1" });
    const body = { location: "Salle Atlas", trainerId: w.trainerB.id };
    await failing(() => send(w.actor, "patch", `/api/training-sessions/${s.id}`, body));
    const row = await prisma.trainingSession.findUniqueOrThrow({ where: { id: s.id } });
    expect(row.location).toBe("Salle A1");
    expect(row.trainerId).toBe(w.trainerA.id);
    expect((await send(w.actor, "patch", `/api/training-sessions/${s.id}`, body)).status).toBe(200);
  });

  it("suppression de session : la session existe toujours, puis la nouvelle tentative reussit", async () => {
    await makeEnrollmentRow(w.l1.id, w.course.id, "CONFIRMED");
    const s = await makeSessionRow(w.course.id, { trainerId: w.trainerA.id });
    await failing(() => send(w.actor, "delete", `/api/training-sessions/${s.id}`));
    expect(await prisma.trainingSession.count({ where: { id: s.id } })).toBe(1);
    expect((await send(w.actor, "delete", `/api/training-sessions/${s.id}`)).status).toBe(204);
  });

  it("creation d'evaluation : aucune evaluation creee, puis la nouvelle tentative reussit", async () => {
    await makeEnrollmentRow(w.l1.id, w.course.id, "CONFIRMED");
    const body = { courseId: w.course.id, title: "Controle Alpha" };
    await failing(() => send(w.actor, "post", "/api/evaluations", body));
    expect(await prisma.evaluation.count()).toBe(0);
    expect((await send(w.actor, "post", "/api/evaluations", body)).status).toBe(201);
  });

  it("saisie de notes : aucune note enregistree, puis la nouvelle tentative reussit", async () => {
    await makeEnrollmentRow(w.l1.id, w.course.id, "CONFIRMED");
    const ev = await makeEvaluationRow(w.course.id);
    const body = { records: [{ studentId: w.l1.id, score: 14, status: "VALIDATED" }] };
    await failing(() => send(w.actor, "put", `/api/evaluations/${ev.id}/grades`, body));
    expect(await prisma.grade.count()).toBe(0);
    expect((await send(w.actor, "put", `/api/evaluations/${ev.id}/grades`, body)).status).toBe(200);
    expect(await prisma.grade.count()).toBe(1);
  });
});
