import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { ADMIN_ORIGIN, resetDatabase } from "./helpers.js";
import { hoursFromNow, loginAs, makeCourse, makeEnrollmentRow, makeSessionRow, makeUser, send } from "./notification-event-helpers.js";
import { app } from "./session-helpers.js";

// Emploi du temps : GET /api/training-sessions?from=&to= (sessions qui chevauchent la periode), perimetre par role inchange.
const iso = (hours: number) => hoursFromNow(hours).toISOString();
const range = (fromH: number, toH: number) => `from=${encodeURIComponent(iso(fromH))}&to=${encodeURIComponent(iso(toH))}`;
const ids = (res: { body: { data: { id: string }[] } }) => res.body.data.map((s) => s.id).sort();

describe("emploi du temps : filtre de periode des sessions", () => {
  beforeEach(resetDatabase);

  async function world() {
    const admin = await makeUser("ADMIN", 1);
    const trainerA = await makeUser("TRAINER", 1);
    const trainerB = await makeUser("TRAINER", 2);
    const learner = await makeUser("LEARNER", 1);
    const courseA = await makeCourse({ name: "Formation Alpha", trainerId: trainerA.id });
    const courseB = await makeCourse({ name: "Formation Beta", trainerId: trainerB.id });
    await makeEnrollmentRow(learner.id, courseA.id, "CONFIRMED");
    return { admin, trainerA, trainerB, learner, courseA, courseB, actor: await loginAs(admin) };
  }

  it("renvoie uniquement les sessions qui chevauchent la periode", async () => {
    const w = await world();
    const inside = await makeSessionRow(w.courseA.id, { startsInHours: 24, durationHours: 2 });
    await makeSessionRow(w.courseA.id, { startsInHours: 200, durationHours: 2 }); // apres
    await makeSessionRow(w.courseA.id, { startsInHours: -100, durationHours: 2 }); // avant
    const res = await send(w.actor, "get", `/api/training-sessions?${range(0, 72)}`);
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([inside.id]);
    expect(res.body.meta.total).toBe(1);
  });

  it("une session commencee avant la periode et qui la traverse est incluse", async () => {
    const w = await world();
    const crossing = await makeSessionRow(w.courseA.id, { startsInHours: -2, durationHours: 6 });
    expect(ids(await send(w.actor, "get", `/api/training-sessions?${range(0, 24)}`))).toEqual([crossing.id]);
  });

  it("bornes : fin exactement a 'from' et debut exactement a 'to' sont exclus", async () => {
    const w = await world();
    const from = new Date(Date.UTC(2031, 0, 6, 8, 0, 0));
    const to = new Date(Date.UTC(2031, 0, 13, 8, 0, 0));
    const { prisma } = await import("../lib/prisma.js");
    const mk = (startsAt: Date, endsAt: Date) => prisma.trainingSession.create({ data: { courseId: w.courseA.id, startsAt, endsAt, location: "Salle A1", capacity: 20 } });
    const endsAtFrom = await mk(new Date(from.getTime() - 3_600_000), from);
    const startsAtTo = await mk(to, new Date(to.getTime() + 3_600_000));
    const firstMinute = await mk(from, new Date(from.getTime() + 3_600_000));
    const lastMinute = await mk(new Date(to.getTime() - 3_600_000), to);
    const res = await send(w.actor, "get", `/api/training-sessions?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`);
    expect(ids(res)).toEqual([firstMinute.id, lastMinute.id].sort());
    expect(ids(res)).not.toContain(endsAtFrom.id);
    expect(ids(res)).not.toContain(startsAtTo.id);
  });

  it("sans from ni to : comportement inchange (toutes les sessions)", async () => {
    const w = await world();
    await makeSessionRow(w.courseA.id, { startsInHours: -500 });
    await makeSessionRow(w.courseA.id, { startsInHours: 500 });
    expect((await send(w.actor, "get", "/api/training-sessions")).body.meta.total).toBe(2);
  });

  it("'from' seul et 'to' seul sont acceptes", async () => {
    const w = await world();
    const past = await makeSessionRow(w.courseA.id, { startsInHours: -100 });
    const future = await makeSessionRow(w.courseA.id, { startsInHours: 100 });
    expect(ids(await send(w.actor, "get", `/api/training-sessions?from=${encodeURIComponent(iso(0))}`))).toEqual([future.id]);
    expect(ids(await send(w.actor, "get", `/api/training-sessions?to=${encodeURIComponent(iso(0))}`))).toEqual([past.id]);
  });

  it("se combine avec trainerId et courseId", async () => {
    const w = await world();
    const mine = await makeSessionRow(w.courseA.id, { trainerId: w.trainerA.id, startsInHours: 10 });
    await makeSessionRow(w.courseA.id, { trainerId: w.trainerB.id, startsInHours: 11 });
    await makeSessionRow(w.courseB.id, { trainerId: w.trainerA.id, startsInHours: 12 });
    const res = await send(w.actor, "get", `/api/training-sessions?${range(0, 48)}&trainerId=${w.trainerA.id}&courseId=${w.courseA.id}`);
    expect(ids(res)).toEqual([mine.id]);
  });

  it("parametres invalides : 400 (date illisible, from >= to, periode superieure a 93 jours)", async () => {
    const w = await world();
    expect((await send(w.actor, "get", "/api/training-sessions?from=demain")).status).toBe(400);
    expect((await send(w.actor, "get", `/api/training-sessions?${range(48, 24)}`)).status).toBe(400);
    expect((await send(w.actor, "get", `/api/training-sessions?${range(24, 24)}`)).status).toBe(400);
    expect((await send(w.actor, "get", `/api/training-sessions?${range(0, 24 * 94)}`)).status).toBe(400);
    expect((await send(w.actor, "get", `/api/training-sessions?${range(0, 24 * 90)}`)).status).toBe(200);
  });

  it("le perimetre par role est conserve : formateur = ses formations, apprenant = ses inscriptions, hors brouillons", async () => {
    const w = await world();
    const sa = await makeSessionRow(w.courseA.id, { startsInHours: 10 });
    await makeSessionRow(w.courseB.id, { startsInHours: 11 });
    const draft = await makeCourse({ name: "Brouillon", status: "DRAFT", trainerId: w.trainerA.id });
    await makeSessionRow(draft.id, { startsInHours: 12 });
    const q = `/api/training-sessions?${range(0, 48)}`;
    expect(ids(await send(await loginAs(w.trainerA), "get", q))).toEqual([sa.id]);
    expect(ids(await send(await loginAs(w.learner), "get", q))).toEqual([sa.id]);
    expect((await send(w.actor, "get", q)).body.meta.total).toBe(3);
  });

  it("sans session : 401", async () => {
    expect((await request(app).get(`/api/training-sessions?${range(0, 24)}`).set("Origin", ADMIN_ORIGIN)).status).toBe(401);
  });

  it("pagination : le total tient compte de la periode", async () => {
    const w = await world();
    for (let i = 0; i < 5; i += 1) await makeSessionRow(w.courseA.id, { startsInHours: 10 + i });
    await makeSessionRow(w.courseA.id, { startsInHours: 900 });
    const res = await send(w.actor, "get", `/api/training-sessions?${range(0, 100)}&pageSize=2&page=3`);
    expect(res.body.meta).toMatchObject({ page: 3, pageSize: 2, total: 5, totalPages: 3 });
    expect(res.body.data).toHaveLength(1);
  });
});
