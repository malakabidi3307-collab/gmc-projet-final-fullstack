import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../lib/prisma.js";
import { createCourse, enroll } from "./course-helpers.js";
import { createSessionWith, markPresent } from "./enrollment-helpers.js";
import { ADMIN_ORIGIN, WEB_ORIGIN, createUser, resetDatabase } from "./helpers.js";
import { app, loginCookie } from "./session-helpers.js";

type Method = "get" | "put";
type Client = "admin" | "web";

const url = (id: string) => `/api/training-sessions/${id}/attendance`;

function call(method: Method, path: string, options: { cookie?: string; client?: Client } = {}) {
  const origin = options.client === "web" ? WEB_ORIGIN : ADMIN_ORIGIN;
  const req = request(app)[method](path).set("Origin", origin);
  return options.cookie ? req.set("Cookie", options.cookie) : req;
}

async function adminCookie() {
  const admin = await createUser({ role: "ADMIN", email: "zadmin@test.example" });
  return loginCookie("admin", admin.email);
}

async function trainerCookie(email: string, id?: { value?: string }) {
  const trainer = await createUser({ role: "TRAINER", email, name: "Formateur " + email });
  if (id) id.value = trainer.id;
  return loginCookie("web", trainer.email);
}

/** Formation avec un formateur responsable, une session animee par lui et deux apprenants inscrits. */
async function setup() {
  const trainer = await createUser({ role: "TRAINER", email: "trainer@test.example", name: "Sara Benali" });
  const course = await createCourse({ name: "Compta", trainerId: trainer.id });
  const session = await createSessionWith(course.id, { trainerId: trainer.id });
  const amina = await createUser({ role: "LEARNER", email: "amina@test.example", name: "Amina Meziane" });
  const yacine = await createUser({ role: "LEARNER", email: "yacine@test.example", name: "Yacine Boudiaf" });
  await enroll(yacine.id, course.id, "PENDING");
  await enroll(amina.id, course.id, "CONFIRMED");
  return { trainer, course, session, amina, yacine };
}

beforeEach(resetDatabase);
afterAll(async () => {
  await resetDatabase();
  await prisma.$disconnect();
});

describe("GET /api/training-sessions/:id/attendance", () => {
  it("refuse une requete sans session", async () => {
    const { session } = await setup();
    const res = await call("get", url(session.id));
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it.each(["get", "put"] as const)("refuse un apprenant (%s, 403)", async (method) => {
    const { session, amina } = await setup();
    const cookie = await loginCookie("web", amina.email);
    const req = call(method, url(session.id), { cookie, client: "web" });
    const res = method === "put" ? await req.send({ records: [{ studentId: amina.id, status: "PRESENT" }] }) : await req;
    expect(res.status).toBe(403);
  });

  it("liste les apprenants a inscription active, tries par nom, sans statut enregistre", async () => {
    const { session, course, amina, yacine } = await setup();
    const cancelled = await createUser({ role: "LEARNER", email: "zoe@test.example", name: "Zoe Annulee" });
    await enroll(cancelled.id, course.id, "CANCELLED");
    const cookie = await adminCookie();
    const res = await call("get", url(session.id), { cookie });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      { studentId: amina.id, name: "Amina Meziane", status: null },
      { studentId: yacine.id, name: "Yacine Boudiaf", status: null },
    ]);
  });

  it("renvoie les statuts deja enregistres", async () => {
    const { session, amina } = await setup();
    await markPresent(session.id, amina.id);
    const cookie = await adminCookie();
    const res = await call("get", url(session.id), { cookie });
    expect(res.body.data[0]).toMatchObject({ studentId: amina.id, status: "PRESENT" });
    expect(res.body.data[1].status).toBeNull();
  });

  it("le formateur de la session la lit", async () => {
    const { session, trainer } = await setup();
    const cookie = await loginCookie("web", trainer.email);
    const res = await call("get", url(session.id), { cookie, client: "web" });
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
  });

  it("le responsable de la formation lit une session sans formateur", async () => {
    const owner = await createUser({ role: "TRAINER", email: "owner@test.example" });
    const course = await createCourse({ name: "Compta", trainerId: owner.id });
    const session = await createSessionWith(course.id, { trainerId: null });
    const cookie = await loginCookie("web", owner.email);
    const res = await call("get", url(session.id), { cookie, client: "web" });
    expect(res.status).toBe(200);
  });

  it("un autre formateur ne la voit pas (404)", async () => {
    const { session } = await setup();
    const cookie = await trainerCookie("other@test.example");
    const res = await call("get", url(session.id), { cookie, client: "web" });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("SESSION_NOT_FOUND");
  });

  it("le formateur ne voit pas la session d'une formation brouillon (404)", async () => {
    const trainer = await createUser({ role: "TRAINER", email: "trainer@test.example" });
    const course = await createCourse({ name: "Brouillon", trainerId: trainer.id, status: "DRAFT" });
    const session = await createSessionWith(course.id, { trainerId: trainer.id });
    const cookie = await loginCookie("web", trainer.email);
    const res = await call("get", url(session.id), { cookie, client: "web" });
    expect(res.status).toBe(404);
  });

  it("renvoie 404 pour une session inconnue", async () => {
    const cookie = await adminCookie();
    const res = await call("get", url("identifiant-inexistant"), { cookie });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("SESSION_NOT_FOUND");
  });
});

describe("PUT /api/training-sessions/:id/attendance", () => {
  it("enregistre les presences, y compris pour une session a venir", async () => {
    const { session, amina, yacine } = await setup();
    const cookie = await adminCookie();
    const res = await call("put", url(session.id), { cookie }).send({
      records: [
        { studentId: amina.id, status: "PRESENT" },
        { studentId: yacine.id, status: "LATE" },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      { studentId: amina.id, name: "Amina Meziane", status: "PRESENT" },
      { studentId: yacine.id, name: "Yacine Boudiaf", status: "LATE" },
    ]);
    expect(await prisma.attendance.count({ where: { sessionId: session.id } })).toBe(2);
  });

  it("met a jour une presence existante sans toucher aux autres", async () => {
    const { session, amina, yacine } = await setup();
    await markPresent(session.id, amina.id);
    await markPresent(session.id, yacine.id);
    const cookie = await adminCookie();
    const res = await call("put", url(session.id), { cookie }).send({ records: [{ studentId: amina.id, status: "ABSENT" }] });
    expect(res.status).toBe(200);
    const stored = await prisma.attendance.findMany({ where: { sessionId: session.id }, orderBy: { studentId: "asc" } });
    expect(stored).toHaveLength(2);
    expect(stored.find((r) => r.studentId === amina.id)?.status).toBe("ABSENT");
    expect(stored.find((r) => r.studentId === yacine.id)?.status).toBe("PRESENT");
  });

  it("le formateur de la session peut saisir les presences", async () => {
    const { session, trainer, amina } = await setup();
    const cookie = await loginCookie("web", trainer.email);
    const res = await call("put", url(session.id), { cookie, client: "web" }).send({ records: [{ studentId: amina.id, status: "PRESENT" }] });
    expect(res.status).toBe(200);
  });

  it("un autre formateur ne peut rien enregistrer (404)", async () => {
    const { session, amina } = await setup();
    const cookie = await trainerCookie("other@test.example");
    const res = await call("put", url(session.id), { cookie, client: "web" }).send({ records: [{ studentId: amina.id, status: "PRESENT" }] });
    expect(res.status).toBe(404);
    expect(await prisma.attendance.count()).toBe(0);
  });

  it("refuse un apprenant non inscrit, annule ou inconnu", async () => {
    const { session, course } = await setup();
    const stranger = await createUser({ role: "LEARNER", email: "stranger@test.example" });
    const cancelled = await createUser({ role: "LEARNER", email: "cancelled@test.example" });
    await enroll(cancelled.id, course.id, "CANCELLED");
    const cookie = await adminCookie();
    for (const studentId of [stranger.id, cancelled.id, "identifiant-inexistant"]) {
      const res = await call("put", url(session.id), { cookie }).send({ records: [{ studentId, status: "PRESENT" }] });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("INVALID_STUDENT");
    }
    expect(await prisma.attendance.count()).toBe(0);
  });

  it("refuse des corps invalides", async () => {
    const { session, amina } = await setup();
    const cookie = await adminCookie();
    const ok = { studentId: amina.id, status: "PRESENT" };
    const bodies = [
      {},
      { records: [] },
      { records: [{ studentId: amina.id, status: "PRESQUE" }] },
      { records: [{ studentId: amina.id }] },
      { records: [{ ...ok, note: "x" }] },
      { records: [ok], extra: true },
      { records: [ok, { studentId: amina.id, status: "ABSENT" }] },
    ];
    for (const body of bodies) {
      const res = await call("put", url(session.id), { cookie }).send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(await prisma.attendance.count()).toBe(0);
  });

  it("renvoie 404 pour une session inconnue", async () => {
    const { amina } = await setup();
    const cookie = await adminCookie();
    const res = await call("put", url("identifiant-inexistant"), { cookie }).send({ records: [{ studentId: amina.id, status: "PRESENT" }] });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("SESSION_NOT_FOUND");
  });
});