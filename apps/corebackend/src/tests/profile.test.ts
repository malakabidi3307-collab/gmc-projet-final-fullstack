import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../lib/prisma.js";
import { ADMIN_ORIGIN, TEST_PASSWORD, WEB_ORIGIN, createUser, resetDatabase } from "./helpers.js";
import { app, loginCookie } from "./session-helpers.js";

type Method = "get" | "patch";
type Role = "ADMIN" | "TRAINER" | "LEARNER";
type Client = "admin" | "web";

const clientOf = (role: Role): Client => (role === "ADMIN" ? "admin" : "web");

function call(method: Method, path: string, options: { cookie?: string; client?: Client; origin?: string | null } = {}) {
  const origin = options.origin === undefined ? (options.client === "web" ? WEB_ORIGIN : ADMIN_ORIGIN) : options.origin;
  let req = request(app)[method](path);
  if (origin) req = req.set("Origin", origin);
  return options.cookie ? req.set("Cookie", options.cookie) : req;
}

async function session(role: Role = "LEARNER", email = `${role.toLowerCase()}@test.example`) {
  const user = await createUser({ role, email, name: "Nom Initial" });
  return { user, cookie: await loginCookie(clientOf(role), user.email), client: clientOf(role) };
}

const patchProfile = (s: { cookie: string; client: Client }, body: object) =>
  call("patch", "/api/auth/profile", { cookie: s.cookie, client: s.client }).send(body);

const stored = (id: string) => prisma.user.findUniqueOrThrow({ where: { id } });

beforeEach(resetDatabase);
afterAll(async () => {
  await resetDatabase();
  await prisma.$disconnect();
});

describe("GET /api/auth/profile", () => {
  it("refuse une requete sans session", async () => {
    const res = await call("get", "/api/auth/profile");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it.each(["ADMIN", "TRAINER", "LEARNER"] as const)("renvoie le profil complet d'un %s, sans champ sensible", async (role) => {
    const me = await session(role);
    await prisma.user.update({ where: { id: me.user.id }, data: { phone: "0555 12 34 56" } });
    const res = await call("get", "/api/auth/profile", { cookie: me.cookie, client: me.client });
    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({ id: me.user.id, name: "Nom Initial", email: me.user.email, role, phone: "0555 12 34 56" });
  });
});

describe("PATCH /api/auth/profile", () => {
  it("refuse une requete sans session", async () => {
    const res = await call("patch", "/api/auth/profile").send({ name: "Pirate Anonyme" });
    expect(res.status).toBe(401);
  });

  it("met a jour le nom et le telephone en retirant les espaces", async () => {
    const me = await session();
    const res = await patchProfile(me, { name: "  Nouveau Nom ", phone: " 0661 00 00 00 " });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ name: "Nouveau Nom", phone: "0661 00 00 00", email: me.user.email });
    expect(await stored(me.user.id)).toMatchObject({ name: "Nouveau Nom", phone: "0661 00 00 00" });
  });

  it("efface le telephone avec une chaine vide ou null", async () => {
    const me = await session();
    for (const empty of ["", null]) {
      await prisma.user.update({ where: { id: me.user.id }, data: { phone: "0555 00 00 00" } });
      const res = await patchProfile(me, { phone: empty });
      expect(res.status).toBe(200);
      expect(res.body.user.phone).toBeNull();
      expect((await stored(me.user.id)).phone).toBeNull();
    }
  });

  it("change l'adresse e-mail avec le bon mot de passe, normalisee, et permet de se reconnecter avec", async () => {
    const me = await session();
    const res = await patchProfile(me, { email: "  NOUVEAU@Test.Example ", currentPassword: TEST_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe("nouveau@test.example");
    expect((await stored(me.user.id)).email).toBe("nouveau@test.example");
    expect(await loginCookie(me.client, "nouveau@test.example")).toBeTruthy();
    await expect(loginCookie(me.client, me.user.email)).rejects.toThrow();
  });

  it("garde la session valide apres un changement d'e-mail", async () => {
    const me = await session();
    await patchProfile(me, { email: "nouveau@test.example", currentPassword: TEST_PASSWORD });
    const res = await call("get", "/api/auth/me", { cookie: me.cookie, client: me.client });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe("nouveau@test.example");
  });

  it("exige le mot de passe actuel pour changer d'e-mail", async () => {
    const me = await session();
    const res = await patchProfile(me, { email: "nouveau@test.example" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("CURRENT_PASSWORD_REQUIRED");
    expect((await stored(me.user.id)).email).toBe(me.user.email);
  });

  it("refuse un mauvais mot de passe actuel", async () => {
    const me = await session();
    const res = await patchProfile(me, { email: "nouveau@test.example", currentPassword: "mauvais-mot-de-passe" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_CURRENT_PASSWORD");
    expect((await stored(me.user.id)).email).toBe(me.user.email);
  });

  it("refuse une adresse deja utilisee, sans tenir compte de la casse", async () => {
    const me = await session();
    await createUser({ role: "LEARNER", email: "pris@test.example" });
    const res = await patchProfile(me, { email: "PRIS@test.example", currentPassword: TEST_PASSWORD });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("EMAIL_TAKEN");
    expect((await stored(me.user.id)).email).toBe(me.user.email);
  });

  it("accepte sans mot de passe une adresse identique a l'actuelle (autre casse)", async () => {
    const me = await session();
    const res = await patchProfile(me, { email: me.user.email.toUpperCase(), name: "Nom Modifie" });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email: me.user.email, name: "Nom Modifie" });
  });

  it("refuse les champs interdits (role, statut, jeton, identifiant)", async () => {
    const me = await session();
    const forbidden = [{ role: "ADMIN" }, { status: "DISABLED" }, { tokenVersion: 99 }, { passwordHash: "x" }, { id: "autre" }];
    for (const extra of forbidden) {
      const res = await patchProfile(me, { name: "Nom Modifie", ...extra });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(await stored(me.user.id)).toMatchObject({ role: "LEARNER", status: "ACTIVE", tokenVersion: 0, name: "Nom Initial" });
  });

  it("refuse un corps vide ou des valeurs invalides", async () => {
    const me = await session();
    const invalidBodies = [{}, { currentPassword: TEST_PASSWORD }, { name: "A" }, { email: "pas-un-email" }, { phone: "0".repeat(31) }];
    for (const body of invalidBodies) {
      const res = await patchProfile(me, body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("ne modifie que le profil de l'appelant", async () => {
    const me = await session();
    const other = await createUser({ role: "LEARNER", email: "autre@test.example", name: "Autre Personne" });
    await patchProfile(me, { name: "Nom Modifie", phone: "0555 11 22 33" });
    expect(await stored(other.id)).toMatchObject({ name: "Autre Personne", phone: null });
  });

  it("refuse une ecriture sans en-tete Origin", async () => {
    const me = await session();
    const res = await call("patch", "/api/auth/profile", { cookie: me.cookie, origin: null }).send({ name: "Nom Modifie" });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ORIGIN_NOT_ALLOWED");
    expect((await stored(me.user.id)).name).toBe("Nom Initial");
  });

  it.each(["TRAINER", "LEARNER"] as const)("un %s modifie son profil depuis l'application web", async (role) => {
    const me = await session(role);
    const res = await patchProfile(me, { name: "Nom Modifie" });
    expect(res.status).toBe(200);
    expect((await stored(me.user.id)).name).toBe("Nom Modifie");
  });
});
