import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../lib/prisma.js";
import { ADMIN_ORIGIN } from "./helpers.js";
import { resetDatabase } from "./helpers.js";
import { loginAs, makeUser, send } from "./notification-event-helpers.js";
import { app } from "./session-helpers.js";

// Parametres de la plateforme : GET et PATCH /api/admin/settings, reserves aux administrateurs, persistes dans PostgreSQL.
const DEFAULTS = { organization: "IFAG Formation", emailSessions: true, emailEnrollments: true, weeklyReport: false };
const URL = "/api/admin/settings";

const clearSettings = () => prisma.setting.deleteMany();

describe("parametres : /api/admin/settings", () => {
  beforeEach(async () => {
    await resetDatabase();
    await clearSettings();
  });
  afterAll(clearSettings);

  async function admin() {
    return loginAs(await makeUser("ADMIN", 1));
  }

  it("sans session : 401 en lecture comme en ecriture", async () => {
    expect((await request(app).get(URL).set("Origin", ADMIN_ORIGIN)).status).toBe(401);
    expect((await request(app).patch(URL).set("Origin", ADMIN_ORIGIN).send({ weeklyReport: true })).status).toBe(401);
  });

  it("formateur et apprenant : 403 en lecture et en ecriture, rien n'est enregistre", async () => {
    for (const actor of [await loginAs(await makeUser("TRAINER", 1)), await loginAs(await makeUser("LEARNER", 1))]) {
      expect((await send(actor, "get", URL)).status).toBe(403);
      expect((await send(actor, "patch", URL, { organization: "Pirate" })).status).toBe(403);
    }
    expect(await prisma.setting.count()).toBe(0);
  });

  it("GET sans rien d'enregistre : renvoie les valeurs par defaut, sans ecrire en base", async () => {
    const res = await send(await admin(), "get", URL);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ settings: DEFAULTS });
    expect(await prisma.setting.count()).toBe(0);
  });

  it("PATCH partiel : enregistre uniquement les champs envoyes et renvoie l'ensemble", async () => {
    const actor = await admin();
    const res = await send(actor, "patch", URL, { weeklyReport: true });
    expect(res.status).toBe(200);
    expect(res.body.settings).toEqual({ ...DEFAULTS, weeklyReport: true });
    expect(await prisma.setting.count()).toBe(1);
    expect((await send(actor, "get", URL)).body.settings).toEqual({ ...DEFAULTS, weeklyReport: true });
  });

  it("PATCH complet : les valeurs sont persistees dans la table settings et relues apres coup", async () => {
    const actor = await admin();
    const body = { organization: "  Institut Alpha  ", emailSessions: false, emailEnrollments: false, weeklyReport: true };
    const res = await send(actor, "patch", URL, body);
    expect(res.status).toBe(200);
    expect(res.body.settings).toEqual({ organization: "Institut Alpha", emailSessions: false, emailEnrollments: false, weeklyReport: true });
    expect(await prisma.setting.count()).toBe(4);
    const row = await prisma.setting.findUniqueOrThrow({ where: { key: "organization.name" } });
    expect(row.value).toBe("Institut Alpha");
    expect((await send(actor, "get", URL)).body.settings.organization).toBe("Institut Alpha");
  });

  it("PATCH repete : idempotent, aucune ligne en double", async () => {
    const actor = await admin();
    for (let i = 0; i < 3; i += 1) expect((await send(actor, "patch", URL, { organization: "Institut Alpha" })).status).toBe(200);
    expect(await prisma.setting.count()).toBe(1);
  });

  it("PATCH successifs : chaque champ garde sa derniere valeur", async () => {
    const actor = await admin();
    await send(actor, "patch", URL, { emailSessions: false });
    await send(actor, "patch", URL, { emailEnrollments: false });
    await send(actor, "patch", URL, { emailSessions: true });
    expect((await send(actor, "get", URL)).body.settings).toEqual({ ...DEFAULTS, emailSessions: true, emailEnrollments: false });
  });

  it("PATCH simultanes sur des champs differents : les deux sont conserves", async () => {
    const actor = await admin();
    const [a, b] = await Promise.all([
      send(actor, "patch", URL, { organization: "Institut Alpha" }),
      send(actor, "patch", URL, { weeklyReport: true }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect((await send(actor, "get", URL)).body.settings).toEqual({ ...DEFAULTS, organization: "Institut Alpha", weeklyReport: true });
  });

  it("donnees invalides : 400 VALIDATION_ERROR et rien n'est enregistre", async () => {
    const actor = await admin();
    const invalid: object[] = [
      {},
      { organization: "A" },
      { organization: "   " },
      { organization: "x".repeat(121) },
      { organization: 12 },
      { emailSessions: "oui" },
      { weeklyReport: null },
      { inconnu: true },
      { organization: "Institut Alpha", inconnu: true },
    ];
    for (const body of invalid) {
      const res = await send(actor, "patch", URL, body);
      expect(res.status).toBe(400);
    }
    expect(await prisma.setting.count()).toBe(0);
  });

  it("valeur corrompue en base : la valeur par defaut est renvoyee, sans erreur", async () => {
    await prisma.setting.create({ data: { key: "organization.name", value: 123 } });
    await prisma.setting.create({ data: { key: "notifications.weeklyReport", value: "peut-etre" } });
    const res = await send(await admin(), "get", URL);
    expect(res.status).toBe(200);
    expect(res.body.settings).toEqual(DEFAULTS);
  });

  it("les cles etrangeres a la liste blanche ne sont jamais exposees", async () => {
    await prisma.setting.create({ data: { key: "secret.interne", value: "ne-pas-exposer" } });
    const res = await send(await admin(), "get", URL);
    expect(JSON.stringify(res.body)).not.toContain("ne-pas-exposer");
    expect(Object.keys(res.body.settings).sort()).toEqual(["emailEnrollments", "emailSessions", "organization", "weeklyReport"]);
  });
});
