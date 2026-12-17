import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../lib/prisma.js";
import { createCourse, enroll } from "./course-helpers.js";
import { createEvaluation, createGrade } from "./evaluation-helpers.js";
import { ADMIN_ORIGIN, WEB_ORIGIN, createUser, resetDatabase } from "./helpers.js";
import { app, loginCookie } from "./session-helpers.js";

type Method = "get" | "post" | "put" | "patch" | "delete";
type Client = "admin" | "web";

const BASE = "/api/evaluations";

function call(method: Method, path: string, options: { cookie?: string; client?: Client } = {}) {
  const origin = options.client === "web" ? WEB_ORIGIN : ADMIN_ORIGIN;
  const req = request(app)[method](path).set("Origin", origin);
  return options.cookie ? req.set("Cookie", options.cookie) : req;
}

const ids = (res: { body: { data: { id: string }[] } }) => res.body.data.map((item) => item.id);

async function adminCookie() {
  const admin = await createUser({ role: "ADMIN", email: "zadmin@test.example" });
  return loginCookie("admin", admin.email);
}

/** Formation avec un formateur responsable, une evaluation (max 20) et deux apprenants inscrits. */
async function setup() {
  const trainer = await createUser({ role: "TRAINER", email: "trainer@test.example", name: "Sara Benali" });
  const course = await createCourse({ name: "Compta", trainerId: trainer.id });
  const evaluation = await createEvaluation(course.id, { title: "Examen final", maxScore: 20 });
  const amina = await createUser({ role: "LEARNER", email: "amina@test.example", name: "Amina Meziane" });
  const yacine = await createUser({ role: "LEARNER", email: "yacine@test.example", name: "Yacine Boudiaf" });
  await enroll(yacine.id, course.id, "PENDING");
  await enroll(amina.id, course.id, "CONFIRMED");
  return { trainer, course, evaluation, amina, yacine };
}

beforeEach(resetDatabase);
afterAll(async () => {
  await resetDatabase();
  await prisma.$disconnect();
});

describe("acces et visibilite des evaluations", () => {
  it("refuse une requete sans session", async () => {
    const res = await call("get", BASE);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("refuse un apprenant (liste, detail et saisie, 403)", async () => {
    const { evaluation, amina } = await setup();
    const cookie = await loginCookie("web", amina.email);
    expect((await call("get", BASE, { cookie, client: "web" })).status).toBe(403);
    expect((await call("get", `${BASE}/${evaluation.id}`, { cookie, client: "web" })).status).toBe(403);
    const put = await call("put", `${BASE}/${evaluation.id}/grades`, { cookie, client: "web" }).send({
      records: [{ studentId: amina.id, score: 20, status: "VALIDATED" }],
    });
    expect(put.status).toBe(403);
    expect(await prisma.grade.count()).toBe(0);
  });

  it("l'administrateur voit tout, avec les statistiques de notes", async () => {
    const { course, evaluation, amina, yacine } = await setup();
    const empty = await createEvaluation(course.id, { title: "Controle" });
    await createGrade(evaluation.id, amina.id, 16, "VALIDATED");
    await createGrade(evaluation.id, yacine.id, 8, "FAILED");
    const cookie = await adminCookie();
    const res = await call("get", BASE, { cookie });
    expect(res.status).toBe(200);
    const byId = new Map((res.body.data as { id: string }[]).map((e) => [e.id, e]));
    expect(byId.get(evaluation.id)).toMatchObject({
      title: "Examen final",
      maxScore: 20,
      course: { id: course.id, name: "Compta" },
      gradesCount: 2,
      average: 12,
      validatedCount: 1,
    });
    expect(byId.get(empty.id)).toMatchObject({ gradesCount: 0, average: null, validatedCount: 0 });
  });

  it("le formateur ne voit que le perimetre de ses formations, hors brouillons", async () => {
    const { trainer, evaluation } = await setup();
    const other = await createUser({ role: "TRAINER", email: "other@test.example" });
    const foreignCourse = await createCourse({ name: "Autre", trainerId: other.id });
    await createEvaluation(foreignCourse.id);
    const draftCourse = await createCourse({ name: "Brouillon", trainerId: trainer.id, status: "DRAFT" });
    await createEvaluation(draftCourse.id);
    const cookie = await loginCookie("web", trainer.email);
    const res = await call("get", BASE, { cookie, client: "web" });
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([evaluation.id]);
  });

  it("filtre par formation", async () => {
    const { evaluation } = await setup();
    const other = await createCourse({ name: "Autre" });
    await createEvaluation(other.id);
    const cookie = await adminCookie();
    const course = await prisma.evaluation.findUniqueOrThrow({ where: { id: evaluation.id } });
    const res = await call("get", `${BASE}?courseId=${course.courseId}`, { cookie });
    expect(ids(res)).toEqual([evaluation.id]);
  });

  it("refuse des parametres invalides", async () => {
    const cookie = await adminCookie();
    for (const query of ["pageSize=500", "sort=score", "page=0", "order=up"]) {
      const res = await call("get", `${BASE}?${query}`, { cookie });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
  });
});

describe("GET /api/evaluations/:id", () => {
  it("renvoie les apprenants inscrits (hors annules) avec leurs notes ou des valeurs par defaut", async () => {
    const { course, evaluation, amina, yacine } = await setup();
    const zoe = await createUser({ role: "LEARNER", email: "zoe@test.example", name: "Zoe Annulee" });
    await enroll(zoe.id, course.id, "CANCELLED");
    await createGrade(evaluation.id, amina.id, 15.5, "VALIDATED");
    const cookie = await adminCookie();
    const res = await call("get", `${BASE}/${evaluation.id}`, { cookie });
    expect(res.status).toBe(200);
    expect(res.body.evaluation).toEqual({ id: evaluation.id, title: "Examen final", maxScore: 20, course: { id: course.id, name: "Compta" } });
    expect(res.body.grades).toEqual([
      { studentId: amina.id, name: "Amina Meziane", score: 15.5, status: "VALIDATED" },
      { studentId: yacine.id, name: "Yacine Boudiaf", score: null, status: "PENDING" },
    ]);
  });

  it("le formateur lit son perimetre, pas celui d'un autre (404)", async () => {
    const { trainer, evaluation } = await setup();
    const own = await loginCookie("web", trainer.email);
    expect((await call("get", `${BASE}/${evaluation.id}`, { cookie: own, client: "web" })).status).toBe(200);
    const other = await createUser({ role: "TRAINER", email: "other@test.example" });
    const cookie = await loginCookie("web", other.email);
    const res = await call("get", `${BASE}/${evaluation.id}`, { cookie, client: "web" });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("EVALUATION_NOT_FOUND");
  });

  it("renvoie 404 pour un identifiant inconnu", async () => {
    const cookie = await adminCookie();
    const res = await call("get", `${BASE}/identifiant-inexistant`, { cookie });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("EVALUATION_NOT_FOUND");
  });
});

describe("POST /api/evaluations", () => {
  it("cree une evaluation (max 20 par defaut) et la persiste", async () => {
    const course = await createCourse({ name: "Compta" });
    const cookie = await adminCookie();
    const res = await call("post", BASE, { cookie }).send({ courseId: course.id, title: "  Examen  " });
    expect(res.status).toBe(201);
    expect(res.body.evaluation).toMatchObject({ title: "Examen", maxScore: 20, course: { id: course.id, name: "Compta" } });
    expect(await prisma.evaluation.count({ where: { courseId: course.id } })).toBe(1);
  });

  it.each(["TRAINER", "LEARNER"] as const)("refuse la creation a un %s (403)", async (role) => {
    const user = await createUser({ role, email: `${role.toLowerCase()}@test.example` });
    const course = await createCourse({ name: "Compta", trainerId: role === "TRAINER" ? user.id : null });
    const cookie = await loginCookie("web", user.email);
    const res = await call("post", BASE, { cookie, client: "web" }).send({ courseId: course.id, title: "Examen" });
    expect(res.status).toBe(403);
    expect(await prisma.evaluation.count()).toBe(0);
  });

  it("refuse des donnees invalides ou inconnues", async () => {
    const course = await createCourse({ name: "Compta" });
    const cookie = await adminCookie();
    const bodies = [
      { courseId: course.id, title: "A" },
      { courseId: course.id, title: "Examen", maxScore: 0 },
      { courseId: course.id, title: "Examen", maxScore: 12.5 },
      { courseId: course.id, title: "Examen", average: 10 },
      { title: "Examen" },
    ];
    for (const body of bodies) {
      const res = await call("post", BASE, { cookie }).send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(await prisma.evaluation.count()).toBe(0);
  });

  it("renvoie 404 si la formation n'existe pas", async () => {
    const cookie = await adminCookie();
    const res = await call("post", BASE, { cookie }).send({ courseId: "identifiant-inexistant", title: "Examen" });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("COURSE_NOT_FOUND");
  });
});

describe("PATCH /api/evaluations/:id", () => {
  it("met a jour le titre et le maximum", async () => {
    const { evaluation } = await setup();
    const cookie = await adminCookie();
    const res = await call("patch", `${BASE}/${evaluation.id}`, { cookie }).send({ title: "Rattrapage", maxScore: 40 });
    expect(res.status).toBe(200);
    expect(res.body.evaluation).toMatchObject({ id: evaluation.id, title: "Rattrapage", maxScore: 40 });
  });

  it("refuse un maximum inferieur a une note existante, accepte l'egalite", async () => {
    const { evaluation, amina } = await setup();
    await createGrade(evaluation.id, amina.id, 16, "VALIDATED");
    const cookie = await adminCookie();
    const refused = await call("patch", `${BASE}/${evaluation.id}`, { cookie }).send({ maxScore: 10 });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe("MAX_SCORE_TOO_LOW");
    const accepted = await call("patch", `${BASE}/${evaluation.id}`, { cookie }).send({ maxScore: 16 });
    expect(accepted.status).toBe(200);
  });

  it("refuse un corps vide ou un champ inconnu", async () => {
    const { evaluation } = await setup();
    const cookie = await adminCookie();
    for (const body of [{}, { courseId: "x" }]) {
      const res = await call("patch", `${BASE}/${evaluation.id}`, { cookie }).send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("refuse la modification a un formateur (403)", async () => {
    const { trainer, evaluation } = await setup();
    const cookie = await loginCookie("web", trainer.email);
    const res = await call("patch", `${BASE}/${evaluation.id}`, { cookie, client: "web" }).send({ title: "Piratee" });
    expect(res.status).toBe(403);
    const stored = await prisma.evaluation.findUniqueOrThrow({ where: { id: evaluation.id } });
    expect(stored.title).toBe("Examen final");
  });

  it("renvoie 404 pour un identifiant inconnu", async () => {
    const cookie = await adminCookie();
    const res = await call("patch", `${BASE}/identifiant-inexistant`, { cookie }).send({ title: "Fantome" });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("EVALUATION_NOT_FOUND");
  });
});

describe("DELETE /api/evaluations/:id", () => {
  it("supprime une evaluation sans note", async () => {
    const { evaluation } = await setup();
    const cookie = await adminCookie();
    const res = await call("delete", `${BASE}/${evaluation.id}`, { cookie });
    expect(res.status).toBe(204);
    expect(await prisma.evaluation.count({ where: { id: evaluation.id } })).toBe(0);
  });

  it("refuse de supprimer une evaluation qui a des notes (409)", async () => {
    const { evaluation, amina } = await setup();
    await createGrade(evaluation.id, amina.id, 12);
    const cookie = await adminCookie();
    const res = await call("delete", `${BASE}/${evaluation.id}`, { cookie });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("EVALUATION_IN_USE");
    expect(await prisma.evaluation.count({ where: { id: evaluation.id } })).toBe(1);
  });

  it("refuse la suppression a un formateur (403)", async () => {
    const { trainer, evaluation } = await setup();
    const cookie = await loginCookie("web", trainer.email);
    const res = await call("delete", `${BASE}/${evaluation.id}`, { cookie, client: "web" });
    expect(res.status).toBe(403);
    expect(await prisma.evaluation.count({ where: { id: evaluation.id } })).toBe(1);
  });

  it("renvoie 404 pour un identifiant inconnu", async () => {
    const cookie = await adminCookie();
    const res = await call("delete", `${BASE}/identifiant-inexistant`, { cookie });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("EVALUATION_NOT_FOUND");
  });
});

describe("PUT /api/evaluations/:id/grades", () => {
  it("enregistre les notes et renvoie la liste a jour", async () => {
    const { evaluation, amina, yacine } = await setup();
    const cookie = await adminCookie();
    const res = await call("put", `${BASE}/${evaluation.id}/grades`, { cookie }).send({
      records: [
        { studentId: amina.id, score: 16.5, status: "VALIDATED" },
        { studentId: yacine.id, score: null, status: "PENDING" },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.grades).toEqual([
      { studentId: amina.id, name: "Amina Meziane", score: 16.5, status: "VALIDATED" },
      { studentId: yacine.id, name: "Yacine Boudiaf", score: null, status: "PENDING" },
    ]);
    expect(await prisma.grade.count({ where: { evaluationId: evaluation.id } })).toBe(2);
  });

  it("met a jour une note existante sans toucher aux autres", async () => {
    const { evaluation, amina, yacine } = await setup();
    await createGrade(evaluation.id, amina.id, 10, "PENDING");
    await createGrade(evaluation.id, yacine.id, 12, "VALIDATED");
    const cookie = await adminCookie();
    const res = await call("put", `${BASE}/${evaluation.id}/grades`, { cookie }).send({
      records: [{ studentId: amina.id, score: 20, status: "VALIDATED" }],
    });
    expect(res.status).toBe(200);
    const stored = await prisma.grade.findMany({ where: { evaluationId: evaluation.id } });
    expect(stored).toHaveLength(2);
    expect(stored.find((g) => g.studentId === amina.id)).toMatchObject({ score: 20, status: "VALIDATED" });
    expect(stored.find((g) => g.studentId === yacine.id)).toMatchObject({ score: 12, status: "VALIDATED" });
  });

  it("le formateur de son perimetre peut saisir, un autre non (404)", async () => {
    const { trainer, evaluation, amina } = await setup();
    const body = { records: [{ studentId: amina.id, score: 14, status: "VALIDATED" }] };
    const own = await loginCookie("web", trainer.email);
    expect((await call("put", `${BASE}/${evaluation.id}/grades`, { cookie: own, client: "web" }).send(body)).status).toBe(200);
    await prisma.grade.deleteMany();
    const other = await createUser({ role: "TRAINER", email: "other@test.example" });
    const cookie = await loginCookie("web", other.email);
    const res = await call("put", `${BASE}/${evaluation.id}/grades`, { cookie, client: "web" }).send(body);
    expect(res.status).toBe(404);
    expect(await prisma.grade.count()).toBe(0);
  });

  it("refuse une note hors de 0 a maxScore", async () => {
    const { evaluation, amina } = await setup();
    const cookie = await adminCookie();
    const res = await call("put", `${BASE}/${evaluation.id}/grades`, { cookie }).send({
      records: [{ studentId: amina.id, score: 25, status: "VALIDATED" }],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_SCORE");
    expect(await prisma.grade.count()).toBe(0);
  });

  it("refuse un apprenant non inscrit, annule ou inconnu", async () => {
    const { course, evaluation } = await setup();
    const stranger = await createUser({ role: "LEARNER", email: "stranger@test.example" });
    const cancelled = await createUser({ role: "LEARNER", email: "cancelled@test.example" });
    await enroll(cancelled.id, course.id, "CANCELLED");
    const cookie = await adminCookie();
    for (const studentId of [stranger.id, cancelled.id, "identifiant-inexistant"]) {
      const res = await call("put", `${BASE}/${evaluation.id}/grades`, { cookie }).send({
        records: [{ studentId, score: 10, status: "PENDING" }],
      });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("INVALID_STUDENT");
    }
    expect(await prisma.grade.count()).toBe(0);
  });

  it("refuse des corps invalides", async () => {
    const { evaluation, amina } = await setup();
    const cookie = await adminCookie();
    const ok = { studentId: amina.id, score: 10, status: "PENDING" };
    const bodies = [
      {},
      { records: [] },
      { records: [{ ...ok, score: "abc" }] },
      { records: [{ ...ok, score: -1 }] },
      { records: [{ ...ok, status: "OK" }] },
      { records: [{ studentId: amina.id, score: 10 }] },
      { records: [{ ...ok, comment: "x" }] },
      { records: [ok], extra: true },
      { records: [ok, { ...ok, score: 12 }] },
    ];
    for (const body of bodies) {
      const res = await call("put", `${BASE}/${evaluation.id}/grades`, { cookie }).send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(await prisma.grade.count()).toBe(0);
  });

  it("renvoie 404 pour une evaluation inconnue", async () => {
    const { amina } = await setup();
    const cookie = await adminCookie();
    const res = await call("put", `${BASE}/identifiant-inexistant/grades`, { cookie }).send({
      records: [{ studentId: amina.id, score: 10, status: "PENDING" }],
    });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("EVALUATION_NOT_FOUND");
  });
});