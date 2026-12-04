import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../lib/prisma.js";
import { ADMIN_ORIGIN, WEB_ORIGIN, createUser, resetDatabase } from "./helpers.js";
import { createNotification } from "./notification-helpers.js";
import { app, loginCookie } from "./session-helpers.js";

type Method = "get" | "post" | "patch";
type Role = "ADMIN" | "TRAINER" | "LEARNER";
type Client = "admin" | "web";

const clientOf = (role: Role): Client => (role === "ADMIN" ? "admin" : "web");

function call(method: Method, path: string, options: { cookie?: string; client?: Client; origin?: string | null } = {}) {
  const origin = options.origin === undefined ? (options.client === "web" ? WEB_ORIGIN : ADMIN_ORIGIN) : options.origin;
  let req = request(app)[method](path);
  if (origin) req = req.set("Origin", origin);
  return options.cookie ? req.set("Cookie", options.cookie) : req;
}

const titles = (res: { body: { data: { title: string }[] } }) => res.body.data.map((n) => n.title);

async function session(role: Role = "LEARNER", email = `${role.toLowerCase()}@test.example`) {
  const user = await createUser({ role, email });
  return { user, cookie: await loginCookie(clientOf(role), user.email), client: clientOf(role) };
}

beforeEach(resetDatabase);
afterAll(async () => {
  await resetDatabase();
  await prisma.$disconnect();
});

describe("acces aux notifications", () => {
  it("refuse toute requete sans session", async () => {
    const list = await call("get", "/api/notifications");
    expect(list.status).toBe(401);
    expect(list.body.error.code).toBe("UNAUTHENTICATED");
    expect((await call("patch", "/api/notifications/identifiant").send({ read: true })).status).toBe(401);
    expect((await call("post", "/api/notifications/read-all")).status).toBe(401);
  });

  it.each(["ADMIN", "TRAINER", "LEARNER"] as const)("un %s ne voit que ses propres notifications", async (role) => {
    const me = await session(role);
    const other = await createUser({ role: "LEARNER", email: "autre@test.example" });
    await createNotification(me.user.id, { title: "Pour moi" });
    await createNotification(other.id, { title: "Pour un autre" });
    const res = await call("get", "/api/notifications", { cookie: me.cookie, client: me.client });
    expect(res.status).toBe(200);
    expect(titles(res)).toEqual(["Pour moi"]);
  });

  it("refuse une ecriture sans en-tete Origin", async () => {
    const me = await session();
    const notification = await createNotification(me.user.id);
    const res = await call("patch", `/api/notifications/${notification.id}`, { cookie: me.cookie, origin: null }).send({ read: true });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ORIGIN_NOT_ALLOWED");
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: notification.id } })).read).toBe(false);
  });
});

describe("GET /api/notifications", () => {
  it("renvoie les plus recentes d'abord, avec les seuls champs publics", async () => {
    const me = await session();
    await createNotification(me.user.id, { title: "Ancienne", createdAt: new Date("2026-01-01T10:00:00Z") });
    const recent = await createNotification(me.user.id, { title: "Recente", createdAt: new Date("2026-03-01T10:00:00Z") });
    const res = await call("get", "/api/notifications", { cookie: me.cookie, client: me.client });
    expect(res.status).toBe(200);
    expect(titles(res)).toEqual(["Recente", "Ancienne"]);
    expect(res.body.data[0].id).toBe(recent.id);
    expect(Object.keys(res.body.data[0]).sort()).toEqual(["body", "createdAt", "id", "read", "title"]);
  });

  it("indique le total et le nombre de non lues, independamment du filtre", async () => {
    const me = await session();
    await createNotification(me.user.id, { title: "Non lue 1" });
    await createNotification(me.user.id, { title: "Non lue 2" });
    await createNotification(me.user.id, { title: "Lue", read: true });
    const res = await call("get", "/api/notifications?read=true", { cookie: me.cookie, client: me.client });
    expect(res.status).toBe(200);
    expect(titles(res)).toEqual(["Lue"]);
    expect(res.body.meta).toMatchObject({ total: 1, unread: 2 });
  });

  it("filtre les non lues", async () => {
    const me = await session();
    await createNotification(me.user.id, { title: "Non lue" });
    await createNotification(me.user.id, { title: "Lue", read: true });
    const res = await call("get", "/api/notifications?read=false", { cookie: me.cookie, client: me.client });
    expect(titles(res)).toEqual(["Non lue"]);
  });

  it("pagine", async () => {
    const me = await session();
    for (let i = 1; i <= 5; i++) {
      await createNotification(me.user.id, { title: `N${i}`, createdAt: new Date(Date.UTC(2026, 0, i)) });
    }
    const res = await call("get", "/api/notifications?page=3&pageSize=2", { cookie: me.cookie, client: me.client });
    expect(res.status).toBe(200);
    expect(titles(res)).toEqual(["N1"]);
    expect(res.body.meta).toEqual({ page: 3, pageSize: 2, total: 5, totalPages: 3, unread: 5 });
  });

  it("refuse des parametres invalides", async () => {
    const me = await session();
    for (const query of ["pageSize=500", "read=peut-etre", "page=0"]) {
      const res = await call("get", `/api/notifications?${query}`, { cookie: me.cookie, client: me.client });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
  });
});

describe("PATCH /api/notifications/:id", () => {
  it("marque comme lue, puis de nouveau comme non lue", async () => {
    const me = await session();
    const notification = await createNotification(me.user.id);
    const read = await call("patch", `/api/notifications/${notification.id}`, { cookie: me.cookie, client: me.client }).send({ read: true });
    expect(read.status).toBe(200);
    expect(read.body.notification).toMatchObject({ id: notification.id, read: true });
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: notification.id } })).read).toBe(true);
    const unread = await call("patch", `/api/notifications/${notification.id}`, { cookie: me.cookie, client: me.client }).send({ read: false });
    expect(unread.body.notification.read).toBe(false);
  });

  it("ne modifie pas la notification d'un autre utilisateur (404)", async () => {
    const me = await session();
    const other = await createUser({ role: "LEARNER", email: "autre@test.example" });
    const theirs = await createNotification(other.id);
    const res = await call("patch", `/api/notifications/${theirs.id}`, { cookie: me.cookie, client: me.client }).send({ read: true });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOTIFICATION_NOT_FOUND");
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: theirs.id } })).read).toBe(false);
  });

  it("renvoie 404 pour un identifiant inconnu", async () => {
    const me = await session();
    const res = await call("patch", "/api/notifications/identifiant-inexistant", { cookie: me.cookie, client: me.client }).send({ read: true });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOTIFICATION_NOT_FOUND");
  });

  it("refuse un corps invalide ou des champs inconnus", async () => {
    const me = await session();
    const notification = await createNotification(me.user.id, { title: "Titre d'origine" });
    for (const body of [{}, { read: "oui" }, { read: true, title: "Pirate" }, { read: true, userId: "x" }]) {
      const res = await call("patch", `/api/notifications/${notification.id}`, { cookie: me.cookie, client: me.client }).send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    const stored = await prisma.notification.findUniqueOrThrow({ where: { id: notification.id } });
    expect(stored).toMatchObject({ title: "Titre d'origine", read: false, userId: me.user.id });
  });
});

describe("POST /api/notifications/read-all", () => {
  it("marque toutes mes notifications non lues, et uniquement les miennes", async () => {
    const me = await session();
    const other = await createUser({ role: "LEARNER", email: "autre@test.example" });
    for (let i = 0; i < 3; i++) await createNotification(me.user.id, { title: `Non lue ${i}` });
    await createNotification(me.user.id, { title: "Deja lue", read: true });
    await createNotification(other.id, { title: "Autre 1" });
    await createNotification(other.id, { title: "Autre 2" });
    const res = await call("post", "/api/notifications/read-all", { cookie: me.cookie, client: me.client });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ updated: 3 });
    expect(await prisma.notification.count({ where: { userId: me.user.id, read: false } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId: other.id, read: false } })).toBe(2);
  });

  it("est idempotent", async () => {
    const me = await session();
    await createNotification(me.user.id);
    await call("post", "/api/notifications/read-all", { cookie: me.cookie, client: me.client });
    const again = await call("post", "/api/notifications/read-all", { cookie: me.cookie, client: me.client });
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ updated: 0 });
  });
});
