import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../lib/prisma.js";
import { NOTIFICATION_TITLES as T } from "../services/notification-messages.js";
import { resetDatabase } from "./helpers.js";
import {
  hoursFromNow, loginAs, makeCourse, makeEnrollmentRow, makeSessionRow, makeUser, notificationsOf, send, titlesOf, totalNotifications,
} from "./notification-event-helpers.js";

// Evenements 4, 5 et 6 : affectation / reaffectation du formateur, modification et annulation (suppression) de session.
// Les inscriptions sont liees a la FORMATION : les apprenants concernes sont ceux de la formation de la session.
async function world(options: { courseStatus?: "DRAFT" | "PUBLISHED" | "ARCHIVED" } = {}) {
  const admin = await makeUser("ADMIN", 1);
  const trainerA = await makeUser("TRAINER", 1);
  const trainerB = await makeUser("TRAINER", 2);
  const l1 = await makeUser("LEARNER", 1);
  const l2 = await makeUser("LEARNER", 2);
  const l3 = await makeUser("LEARNER", 3); // inscription PENDING
  const l4 = await makeUser("LEARNER", 4); // inscription CANCELLED
  const l5 = await makeUser("LEARNER", 5, { status: "DISABLED" }); // inscription CONFIRMED mais compte desactive
  const course = await makeCourse({ status: options.courseStatus ?? "PUBLISHED" });
  await makeEnrollmentRow(l1.id, course.id, "CONFIRMED");
  await makeEnrollmentRow(l2.id, course.id, "CONFIRMED");
  await makeEnrollmentRow(l3.id, course.id, "PENDING");
  await makeEnrollmentRow(l4.id, course.id, "CANCELLED");
  await makeEnrollmentRow(l5.id, course.id, "CONFIRMED");
  return {
    admin, trainerA, trainerB, l1, l2, l3, l4, l5, course,
    adminActor: await loginAs(admin), trainerActor: await loginAs(trainerA), learnerActor: await loginAs(l1),
  };
}
type World = Awaited<ReturnType<typeof world>>;

async function expectNone(...userIds: string[]) {
  for (const id of userIds) expect(await notificationsOf(id)).toEqual([]);
}
async function expectTitles(userId: string, titles: string[]) {
  expect(await titlesOf(userId)).toEqual(titles);
}
const concerned = (w: World) => [w.l1, w.l2];
const notConcerned = (w: World) => [w.l3, w.l4, w.l5];
const iso = (hours: number) => hoursFromNow(hours).toISOString();

describe("evenements de session : creation (POST /api/training-sessions)", () => {
  let w: World;
  beforeEach(async () => {
    await resetDatabase();
    w = await world();
  });
  const create = (extra: object) =>
    send(w.adminActor, "post", "/api/training-sessions", {
      courseId: w.course.id, startsAt: iso(48), endsAt: iso(50), location: "Salle Atlas", capacity: 20, ...extra,
    });

  it("avec un formateur : seul le formateur est prevenu de son affectation", async () => {
    expect((await create({ trainerId: w.trainerA.id })).status).toBe(201);
    await expectTitles(w.trainerA.id, [T.trainerAssigned]);
    const [n] = await notificationsOf(w.trainerA.id);
    expect(n.body).toContain("Formation Alpha");
    expect(n.body).toContain("Salle Atlas");
    await expectNone(w.admin.id, w.trainerB.id, w.l1.id, w.l2.id, w.l3.id, w.l4.id, w.l5.id);
  });

  it("sans formateur : aucune notification", async () => {
    expect((await create({})).status).toBe(201);
    expect(await totalNotifications()).toBe(0);
  });

  it("formation DRAFT : le formateur n'est pas notifie", async () => {
    await resetDatabase();
    const draft = await world({ courseStatus: "DRAFT" });
    const res = await send(draft.adminActor, "post", "/api/training-sessions", {
      courseId: draft.course.id, startsAt: iso(48), endsAt: iso(50), location: "Salle Atlas", capacity: 20, trainerId: draft.trainerA.id,
    });
    expect(res.status).toBe(201);
    expect(await totalNotifications()).toBe(0);
  });

  it("session deja terminee : aucune notification", async () => {
    expect((await create({ startsAt: iso(-10), endsAt: iso(-8), trainerId: w.trainerA.id })).status).toBe(201);
    expect(await totalNotifications()).toBe(0);
  });

  it("creations refusees (dates, formateur invalide, capacite, formation archivee ou inconnue) : aucune notification", async () => {
    expect((await create({ startsAt: iso(50), endsAt: iso(48), trainerId: w.trainerA.id })).status).toBe(400);
    expect((await create({ trainerId: w.l1.id })).status).toBe(400);
    const tooSmall = await create({ capacity: 1, trainerId: w.trainerA.id });
    expect(tooSmall.status).toBe(409);
    expect(tooSmall.body.error.code).toBe("CAPACITY_TOO_LOW");
    const archived = await makeCourse({ name: "Archivee", status: "ARCHIVED" });
    expect((await create({ courseId: archived.id, trainerId: w.trainerA.id })).status).toBe(409);
    expect((await create({ courseId: "inconnue", trainerId: w.trainerA.id })).status).toBe(404);
    expect(await totalNotifications()).toBe(0);
  });
});

describe("evenements de session : modification (PATCH /api/training-sessions/:id)", () => {
  let w: World;
  beforeEach(async () => {
    await resetDatabase();
    w = await world();
  });
  const patch = (id: string, body: object) => send(w.adminActor, "patch", `/api/training-sessions/${id}`, body);
  const mine = (options: Parameters<typeof makeSessionRow>[1] = {}) =>
    makeSessionRow(w.course.id, { trainerId: w.trainerA.id, location: "Salle A1", ...options });

  it("nouvelle date : formateur et apprenants CONFIRMED actifs recoivent 'Session modifiee'", async () => {
    const s = await mine();
    expect((await patch(s.id, { startsAt: iso(72), endsAt: iso(74) })).status).toBe(200);
    await expectTitles(w.trainerA.id, [T.sessionModified]);
    for (const l of concerned(w)) await expectTitles(l.id, [T.sessionModified]);
    await expectNone(w.admin.id, w.trainerB.id, ...notConcerned(w).map((u) => u.id));
  });

  it("nouveau lieu seul : memes destinataires, le nouveau lieu figure dans le message", async () => {
    const s = await mine();
    expect((await patch(s.id, { location: "Salle Atlas" })).status).toBe(200);
    for (const id of [w.trainerA.id, w.l1.id, w.l2.id]) {
      const list = await notificationsOf(id);
      expect(list.map((n) => n.title)).toEqual([T.sessionModified]);
      expect(list[0].body).toContain("Salle Atlas");
    }
  });

  it("valeurs identiques renvoyees : aucune notification", async () => {
    const s = await mine();
    const res = await patch(s.id, { location: "Salle A1", trainerId: w.trainerA.id, startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString() });
    expect(res.status).toBe(200);
    expect(await totalNotifications()).toBe(0);
  });

  it("capacite seule : aucune notification", async () => {
    const s = await mine();
    expect((await patch(s.id, { capacity: 10 })).status).toBe(200);
    expect(await totalNotifications()).toBe(0);
  });

  it("reaffectation A vers B : retrait, affectation, et 'Changement de formateur' pour les apprenants", async () => {
    const s = await mine();
    expect((await patch(s.id, { trainerId: w.trainerB.id })).status).toBe(200);
    await expectTitles(w.trainerA.id, [T.trainerRemoved]);
    await expectTitles(w.trainerB.id, [T.trainerAssigned]);
    for (const l of concerned(w)) {
      await expectTitles(l.id, [T.trainerChanged]);
      expect((await notificationsOf(l.id))[0].body).toContain(w.trainerB.name);
    }
    await expectNone(w.admin.id, ...notConcerned(w).map((u) => u.id));
  });

  it("reaffectation + nouvelle date + nouveau lieu : un seul message par personne", async () => {
    const s = await mine();
    expect((await patch(s.id, { trainerId: w.trainerB.id, startsAt: iso(72), endsAt: iso(74), location: "Salle Atlas" })).status).toBe(200);
    await expectTitles(w.trainerA.id, [T.trainerRemoved]);
    await expectTitles(w.trainerB.id, [T.trainerAssigned]);
    for (const l of concerned(w)) {
      await expectTitles(l.id, [T.sessionModified]);
      const body = (await notificationsOf(l.id))[0].body;
      expect(body).toContain("Salle Atlas");
      expect(body).toContain(w.trainerB.name);
    }
  });

  it("retrait du formateur (null) : l'ancien formateur et les apprenants sont prevenus", async () => {
    const s = await mine();
    expect((await patch(s.id, { trainerId: null })).status).toBe(200);
    await expectTitles(w.trainerA.id, [T.trainerRemoved]);
    for (const l of concerned(w)) await expectTitles(l.id, [T.trainerChanged]);
    await expectNone(w.trainerB.id);
  });

  it("affectation depuis aucun formateur : le nouveau formateur et les apprenants sont prevenus", async () => {
    const s = await mine({ trainerId: null });
    expect((await patch(s.id, { trainerId: w.trainerB.id })).status).toBe(200);
    await expectTitles(w.trainerB.id, [T.trainerAssigned]);
    for (const l of concerned(w)) await expectTitles(l.id, [T.trainerChanged]);
    await expectNone(w.trainerA.id);
  });

  it("meme formateur renvoye avec une nouvelle date : un seul 'Session modifiee' pour lui", async () => {
    const s = await mine();
    expect((await patch(s.id, { trainerId: w.trainerA.id, startsAt: iso(72), endsAt: iso(74) })).status).toBe(200);
    await expectTitles(w.trainerA.id, [T.sessionModified]);
  });

  it("formation DRAFT : reaffectation sans aucune notification", async () => {
    await resetDatabase();
    const draft = await world({ courseStatus: "DRAFT" });
    const s = await makeSessionRow(draft.course.id, { trainerId: draft.trainerA.id });
    const res = await send(draft.adminActor, "patch", `/api/training-sessions/${s.id}`, { trainerId: draft.trainerB.id, location: "Salle Atlas" });
    expect(res.status).toBe(200);
    expect(await totalNotifications()).toBe(0);
  });

  it("session passee qui reste passee : aucune notification", async () => {
    const s = await mine({ startsInHours: -10, durationHours: 2 });
    expect((await patch(s.id, { location: "Salle Atlas", trainerId: w.trainerB.id })).status).toBe(200);
    expect(await totalNotifications()).toBe(0);
  });

  it("session passee replanifiee dans le futur : formateur et apprenants sont prevenus", async () => {
    const s = await mine({ startsInHours: -10, durationHours: 2 });
    expect((await patch(s.id, { startsAt: iso(24), endsAt: iso(26) })).status).toBe(200);
    await expectTitles(w.trainerA.id, [T.sessionModified]);
    await expectTitles(w.l1.id, [T.sessionModified]);
  });

  it("ancien formateur desactive : pas de retrait pour lui, le nouveau est affecte", async () => {
    const s = await mine();
    await prisma.user.update({ where: { id: w.trainerA.id }, data: { status: "DISABLED" } });
    expect((await patch(s.id, { trainerId: w.trainerB.id })).status).toBe(200);
    await expectNone(w.trainerA.id);
    await expectTitles(w.trainerB.id, [T.trainerAssigned]);
    await expectTitles(w.l1.id, [T.trainerChanged]);
  });

  it("modifications refusees (dates, capacite, formateur invalide, inconnue, corps vide) : aucune notification, session intacte", async () => {
    const s = await mine();
    expect((await patch(s.id, { startsAt: iso(50), endsAt: iso(48), location: "Salle Atlas" })).status).toBe(400);
    const low = await patch(s.id, { capacity: 1, location: "Salle Atlas" });
    expect(low.status).toBe(409);
    expect(low.body.error.code).toBe("CAPACITY_TOO_LOW");
    expect((await patch(s.id, { trainerId: w.l1.id })).status).toBe(400);
    expect((await patch("inconnue", { location: "Salle Atlas" })).status).toBe(404);
    expect((await patch(s.id, {})).status).toBe(400);
    expect(await totalNotifications()).toBe(0);
    const row = await prisma.trainingSession.findUniqueOrThrow({ where: { id: s.id } });
    expect(row.location).toBe("Salle A1");
    expect(row.trainerId).toBe(w.trainerA.id);
  });

  it("formation archivee : la modification reste permise et les destinataires sont prevenus", async () => {
    await prisma.course.update({ where: { id: w.course.id }, data: { status: "ARCHIVED" } });
    const s = await mine();
    expect((await patch(s.id, { location: "Salle Atlas" })).status).toBe(200);
    await expectTitles(w.trainerA.id, [T.sessionModified]);
    await expectTitles(w.l1.id, [T.sessionModified]);
  });
});

describe("evenements de session : suppression = annulation (DELETE /api/training-sessions/:id)", () => {
  let w: World;
  beforeEach(async () => {
    await resetDatabase();
    w = await world();
  });
  const remove = (id: string) => send(w.adminActor, "delete", `/api/training-sessions/${id}`);
  const exists = async (id: string) => (await prisma.trainingSession.count({ where: { id } })) === 1;

  it("session future : formateur et apprenants CONFIRMED actifs recoivent 'Session annulee'", async () => {
    const s = await makeSessionRow(w.course.id, { trainerId: w.trainerA.id });
    expect((await remove(s.id)).status).toBe(204);
    expect(await exists(s.id)).toBe(false);
    await expectTitles(w.trainerA.id, [T.sessionCancelled]);
    for (const l of concerned(w)) await expectTitles(l.id, [T.sessionCancelled]);
    expect((await notificationsOf(w.l1.id))[0].body).toContain("Formation Alpha");
    await expectNone(w.admin.id, w.trainerB.id, ...notConcerned(w).map((u) => u.id));
  });

  it("session en cours : traitee comme une annulation", async () => {
    const s = await makeSessionRow(w.course.id, { trainerId: w.trainerA.id, startsInHours: -1, durationHours: 3 });
    expect((await remove(s.id)).status).toBe(204);
    await expectTitles(w.trainerA.id, [T.sessionCancelled]);
    await expectTitles(w.l1.id, [T.sessionCancelled]);
  });

  it("session passee : suppression possible, aucune notification", async () => {
    const s = await makeSessionRow(w.course.id, { trainerId: w.trainerA.id, startsInHours: -10, durationHours: 2 });
    expect((await remove(s.id)).status).toBe(204);
    expect(await totalNotifications()).toBe(0);
  });

  it("session avec presences : SESSION_IN_USE conserve, session intacte, aucune notification", async () => {
    const s = await makeSessionRow(w.course.id, { trainerId: w.trainerA.id });
    await prisma.attendance.create({ data: { sessionId: s.id, studentId: w.l1.id, status: "PRESENT" } });
    const res = await remove(s.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("SESSION_IN_USE");
    expect(await exists(s.id)).toBe(true);
    expect(await totalNotifications()).toBe(0);
  });

  it("session inconnue : 404 sans notification", async () => {
    expect((await remove("inconnue")).status).toBe(404);
    expect(await totalNotifications()).toBe(0);
  });

  it("session sans formateur : seuls les apprenants sont prevenus", async () => {
    const s = await makeSessionRow(w.course.id, { trainerId: null });
    expect((await remove(s.id)).status).toBe(204);
    for (const l of concerned(w)) await expectTitles(l.id, [T.sessionCancelled]);
    await expectNone(w.trainerA.id, w.trainerB.id);
  });

  it("formation DRAFT : suppression sans notification", async () => {
    await resetDatabase();
    const draft = await world({ courseStatus: "DRAFT" });
    const s = await makeSessionRow(draft.course.id, { trainerId: draft.trainerA.id });
    expect((await send(draft.adminActor, "delete", `/api/training-sessions/${s.id}`)).status).toBe(204);
    expect(await totalNotifications()).toBe(0);
  });

  it("RBAC : un formateur et un apprenant ne peuvent ni modifier ni supprimer (403), sans notification", async () => {
    const s = await makeSessionRow(w.course.id, { trainerId: w.trainerA.id });
    for (const actor of [w.trainerActor, w.learnerActor]) {
      expect((await send(actor, "patch", `/api/training-sessions/${s.id}`, { location: "Salle Atlas" })).status).toBe(403);
      expect((await send(actor, "delete", `/api/training-sessions/${s.id}`)).status).toBe(403);
    }
    expect(await exists(s.id)).toBe(true);
    expect((await prisma.trainingSession.findUniqueOrThrow({ where: { id: s.id } })).location).toBe("Salle A1");
    expect(await totalNotifications()).toBe(0);
  });
});
