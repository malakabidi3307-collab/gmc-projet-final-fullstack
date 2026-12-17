import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../lib/prisma.js";
import { NOTIFICATION_TITLES as T } from "../services/notification-messages.js";
import { resetDatabase } from "./helpers.js";
import {
  loginAs, makeCourse, makeEnrollmentRow, makeSessionRow, makeUser, notificationsOf, send, titlesOf, totalNotifications,
} from "./notification-event-helpers.js";

// Evenements 1, 2 et 3 : demande, confirmation et annulation d'inscription.
async function world() {
  const admin = await makeUser("ADMIN", 1);
  const admin2 = await makeUser("ADMIN", 2);
  const adminOff = await makeUser("ADMIN", 3, { status: "DISABLED" });
  const learner = await makeUser("LEARNER", 1);
  const other = await makeUser("LEARNER", 2);
  const trainer = await makeUser("TRAINER", 1);
  const course = await makeCourse({ trainerId: trainer.id });
  return {
    admin, admin2, adminOff, learner, other, trainer, course,
    adminActor: await loginAs(admin), learnerActor: await loginAs(learner),
    otherActor: await loginAs(other), trainerActor: await loginAs(trainer),
  };
}
type World = Awaited<ReturnType<typeof world>>;

async function expectNone(...userIds: string[]) {
  for (const id of userIds) expect(await notificationsOf(id)).toEqual([]);
}
const statusOf = async (id: string) => (await prisma.enrollment.findUniqueOrThrow({ where: { id } })).status;

describe("evenements d'inscription : creation", () => {
  let w: World;
  beforeEach(async () => {
    await resetDatabase();
    w = await world();
  });

  it("demande en attente : notifie les autres administrateurs actifs, jamais l'auteur", async () => {
    const res = await send(w.adminActor, "post", "/api/enrollments", { studentId: w.learner.id, courseId: w.course.id });
    expect(res.status).toBe(201);
    expect(await titlesOf(w.admin2.id)).toEqual([T.enrollmentRequested]);
    const [n] = await notificationsOf(w.admin2.id);
    expect(n.body).toContain(w.learner.name);
    expect(n.body).toContain("Formation Alpha");
    await expectNone(w.admin.id, w.adminOff.id, w.learner.id, w.other.id, w.trainer.id);
  });

  it("creation directe en CONFIRMED : l'apprenant est prevenu, aucune demande aux administrateurs", async () => {
    const res = await send(w.adminActor, "post", "/api/enrollments", { studentId: w.learner.id, courseId: w.course.id, status: "CONFIRMED" });
    expect(res.status).toBe(201);
    expect(await titlesOf(w.learner.id)).toEqual([T.enrollmentConfirmed]);
    await expectNone(w.admin.id, w.admin2.id, w.adminOff.id, w.other.id, w.trainer.id);
  });

  it("reinscription d'une inscription annulee en PENDING : nouvelle demande aux administrateurs", async () => {
    await makeEnrollmentRow(w.learner.id, w.course.id, "CANCELLED");
    const res = await send(w.adminActor, "post", "/api/enrollments", { studentId: w.learner.id, courseId: w.course.id });
    expect(res.status).toBe(201);
    expect(await titlesOf(w.admin2.id)).toEqual([T.enrollmentRequested]);
    await expectNone(w.admin.id, w.learner.id);
  });

  it("reinscription d'une inscription annulee en CONFIRMED : l'apprenant est prevenu", async () => {
    await makeEnrollmentRow(w.learner.id, w.course.id, "CANCELLED");
    const res = await send(w.adminActor, "post", "/api/enrollments", { studentId: w.learner.id, courseId: w.course.id, status: "CONFIRMED" });
    expect(res.status).toBe(201);
    expect(await titlesOf(w.learner.id)).toEqual([T.enrollmentConfirmed]);
    await expectNone(w.admin2.id);
  });

  it("creations refusees (doublon, formation fermee, apprenant invalide, formation inconnue, complete) : aucune notification", async () => {
    await makeEnrollmentRow(w.learner.id, w.course.id, "PENDING");
    expect((await send(w.adminActor, "post", "/api/enrollments", { studentId: w.learner.id, courseId: w.course.id })).status).toBe(409);

    const draft = await makeCourse({ name: "Brouillon", status: "DRAFT" });
    expect((await send(w.adminActor, "post", "/api/enrollments", { studentId: w.other.id, courseId: draft.id })).status).toBe(409);
    expect((await send(w.adminActor, "post", "/api/enrollments", { studentId: w.trainer.id, courseId: w.course.id })).status).toBe(400);
    expect((await send(w.adminActor, "post", "/api/enrollments", { studentId: w.other.id, courseId: "inconnu" })).status).toBe(404);

    const full = await makeCourse({ name: "Complete" });
    await makeSessionRow(full.id, { capacity: 1 });
    await makeEnrollmentRow(w.learner.id, full.id, "CONFIRMED");
    const res = await send(w.adminActor, "post", "/api/enrollments", { studentId: w.other.id, courseId: full.id });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("SESSION_FULL");

    expect(await totalNotifications()).toBe(0);
  });
});

describe("evenements d'inscription : modification (PATCH)", () => {
  let w: World;
  beforeEach(async () => {
    await resetDatabase();
    w = await world();
  });
  const patch = (id: string, body: object) => send(w.adminActor, "patch", `/api/enrollments/${id}`, body);

  it("PENDING vers CONFIRMED : l'apprenant est prevenu", async () => {
    const e = await makeEnrollmentRow(w.learner.id, w.course.id, "PENDING");
    expect((await patch(e.id, { status: "CONFIRMED" })).status).toBe(200);
    expect(await titlesOf(w.learner.id)).toEqual([T.enrollmentConfirmed]);
    await expectNone(w.admin.id, w.admin2.id, w.other.id);
  });

  it("aucune transition (statut identique, progression seule) : aucune notification", async () => {
    const pending = await makeEnrollmentRow(w.learner.id, w.course.id, "PENDING");
    const confirmed = await makeEnrollmentRow(w.other.id, w.course.id, "CONFIRMED");
    expect((await patch(pending.id, { progress: 40 })).status).toBe(200);
    expect((await patch(pending.id, { status: "PENDING" })).status).toBe(200);
    expect((await patch(confirmed.id, { status: "CONFIRMED" })).status).toBe(200);
    expect((await patch(confirmed.id, { progress: 80 })).status).toBe(200);
    expect(await totalNotifications()).toBe(0);
  });

  it("CANCELLED vers CONFIRMED : l'apprenant est prevenu", async () => {
    const e = await makeEnrollmentRow(w.learner.id, w.course.id, "CANCELLED");
    expect((await patch(e.id, { status: "CONFIRMED" })).status).toBe(200);
    expect(await titlesOf(w.learner.id)).toEqual([T.enrollmentConfirmed]);
  });

  it("CANCELLED vers PENDING : nouvelle demande aux autres administrateurs", async () => {
    const e = await makeEnrollmentRow(w.learner.id, w.course.id, "CANCELLED");
    expect((await patch(e.id, { status: "PENDING" })).status).toBe(200);
    expect(await titlesOf(w.admin2.id)).toEqual([T.enrollmentRequested]);
    await expectNone(w.admin.id, w.learner.id, w.adminOff.id);
  });

  it("CONFIRMED vers CANCELLED par un administrateur : l'apprenant est prevenu", async () => {
    const e = await makeEnrollmentRow(w.learner.id, w.course.id, "CONFIRMED");
    expect((await patch(e.id, { status: "CANCELLED" })).status).toBe(200);
    expect(await titlesOf(w.learner.id)).toEqual([T.enrollmentCancelled]);
    await expectNone(w.admin.id, w.admin2.id, w.other.id);
  });

  it("CANCELLED vers CANCELLED : aucune notification", async () => {
    const e = await makeEnrollmentRow(w.learner.id, w.course.id, "CANCELLED");
    expect((await patch(e.id, { status: "CANCELLED" })).status).toBe(200);
    expect(await totalNotifications()).toBe(0);
  });

  it("modifications refusees (formation archivee, complete, inconnue, corps vide) : aucune notification", async () => {
    const archived = await makeCourse({ name: "Archivee", status: "ARCHIVED" });
    const old = await makeEnrollmentRow(w.learner.id, archived.id, "CANCELLED");
    expect((await patch(old.id, { status: "CONFIRMED" })).status).toBe(409);

    const full = await makeCourse({ name: "Complete" });
    await makeSessionRow(full.id, { capacity: 1 });
    await makeEnrollmentRow(w.other.id, full.id, "CONFIRMED");
    const cancelled = await makeEnrollmentRow(w.learner.id, full.id, "CANCELLED");
    const res = await patch(cancelled.id, { status: "CONFIRMED" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("SESSION_FULL");

    expect((await patch("inconnue", { status: "CONFIRMED" })).status).toBe(404);
    expect((await patch(old.id, {})).status).toBe(400);
    expect(await totalNotifications()).toBe(0);
  });
});

describe("evenements d'inscription : annulation (POST /:id/cancel)", () => {
  let w: World;
  beforeEach(async () => {
    await resetDatabase();
    w = await world();
  });

  it("annulation par un administrateur : l'apprenant est prevenu, personne d'autre", async () => {
    const e = await makeEnrollmentRow(w.learner.id, w.course.id, "CONFIRMED");
    expect((await send(w.adminActor, "post", `/api/enrollments/${e.id}/cancel`)).status).toBe(200);
    expect(await titlesOf(w.learner.id)).toEqual([T.enrollmentCancelled]);
    const [n] = await notificationsOf(w.learner.id);
    expect(n.body).toContain("Formation Alpha");
    await expectNone(w.admin.id, w.admin2.id, w.adminOff.id, w.other.id, w.trainer.id);
  });

  it("auto-annulation : l'apprenant n'est pas notifie, tous les administrateurs actifs le sont", async () => {
    const e = await makeEnrollmentRow(w.learner.id, w.course.id, "CONFIRMED");
    expect((await send(w.learnerActor, "post", `/api/enrollments/${e.id}/cancel`)).status).toBe(200);
    expect(await statusOf(e.id)).toBe("CANCELLED");
    for (const admin of [w.admin, w.admin2]) {
      expect(await titlesOf(admin.id)).toEqual([T.enrollmentCancelledByLearner]);
      const [n] = await notificationsOf(admin.id);
      expect(n.body).toContain(w.learner.name);
      expect(n.body).toContain("Formation Alpha");
    }
    await expectNone(w.learner.id, w.adminOff.id, w.other.id, w.trainer.id);
  });

  it("auto-annulation repetee : aucune notification supplementaire", async () => {
    const e = await makeEnrollmentRow(w.learner.id, w.course.id, "PENDING");
    expect((await send(w.learnerActor, "post", `/api/enrollments/${e.id}/cancel`)).status).toBe(200);
    expect((await send(w.learnerActor, "post", `/api/enrollments/${e.id}/cancel`)).status).toBe(200);
    expect((await send(w.adminActor, "post", `/api/enrollments/${e.id}/cancel`)).status).toBe(200);
    expect(await titlesOf(w.admin.id)).toEqual([T.enrollmentCancelledByLearner]);
    expect(await titlesOf(w.admin2.id)).toEqual([T.enrollmentCancelledByLearner]);
    await expectNone(w.learner.id);
  });

  it("annulation d'une inscription deja annulee par un administrateur : aucune notification", async () => {
    const e = await makeEnrollmentRow(w.learner.id, w.course.id, "CANCELLED");
    expect((await send(w.adminActor, "post", `/api/enrollments/${e.id}/cancel`)).status).toBe(200);
    expect(await totalNotifications()).toBe(0);
  });

  it("un formateur ne peut pas annuler (403) : inscription intacte, aucune notification", async () => {
    const e = await makeEnrollmentRow(w.learner.id, w.course.id, "CONFIRMED");
    expect((await send(w.trainerActor, "post", `/api/enrollments/${e.id}/cancel`)).status).toBe(403);
    expect(await statusOf(e.id)).toBe("CONFIRMED");
    expect(await totalNotifications()).toBe(0);
  });

  it("un apprenant ne peut pas annuler l'inscription d'un autre (404) : aucune notification", async () => {
    const e = await makeEnrollmentRow(w.learner.id, w.course.id, "CONFIRMED");
    expect((await send(w.otherActor, "post", `/api/enrollments/${e.id}/cancel`)).status).toBe(404);
    expect(await statusOf(e.id)).toBe("CONFIRMED");
    expect(await totalNotifications()).toBe(0);
  });

  it("apprenant desactive : l'annulation reussit mais il ne recoit rien", async () => {
    const e = await makeEnrollmentRow(w.learner.id, w.course.id, "CONFIRMED");
    await prisma.user.update({ where: { id: w.learner.id }, data: { status: "DISABLED" } });
    expect((await send(w.adminActor, "post", `/api/enrollments/${e.id}/cancel`)).status).toBe(200);
    expect(await statusOf(e.id)).toBe("CANCELLED");
    expect(await totalNotifications()).toBe(0);
  });
});
