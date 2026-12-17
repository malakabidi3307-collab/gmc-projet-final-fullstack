import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { env } from "../config/env.js";
import { errorHandler } from "../middlewares/error-handler.js";
import { createRateLimiter } from "../lib/rate-limit.js";

function miniApp(limiter: express.RequestHandler) {
  const app = express();
  app.get("/ping", limiter, (_req, res) => void res.json({ ok: true }));
  app.use(errorHandler);
  return app;
}

describe("createRateLimiter", () => {
  it("accepte `max` requetes puis repond 429 avec Retry-After", async () => {
    const app = miniApp(createRateLimiter({ windowMs: 60_000, max: 3 }));
    for (let i = 0; i < 3; i++) expect((await request(app).get("/ping")).status).toBe(200);
    const blocked = await request(app).get("/ping");
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("RATE_LIMITED");
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThanOrEqual(1);
  });

  it("repart a zero apres la fenetre (horloge injectee)", async () => {
    let now = 1_000_000;
    const app = miniApp(createRateLimiter({ windowMs: 60_000, max: 1, now: () => now }));
    expect((await request(app).get("/ping")).status).toBe(200);
    expect((await request(app).get("/ping")).status).toBe(429);
    now += 60_001;
    expect((await request(app).get("/ping")).status).toBe(200);
  });

  it("compte chaque cle separement", async () => {
    const app = miniApp(createRateLimiter({ windowMs: 60_000, max: 1, keyOf: (req) => String(req.query.k) }));
    expect((await request(app).get("/ping?k=a")).status).toBe(200);
    expect((await request(app).get("/ping?k=b")).status).toBe(200);
    expect((await request(app).get("/ping?k=a")).status).toBe(429);
  });
});

describe("limitation des connexions dans l'application", () => {
  const login = (app: ReturnType<typeof createApp>, email: string) =>
    // Adresse volontairement invalide (400, sans acces a la base) : on ne teste que le comptage, pas les identifiants.
    request(app).post("/api/auth/login").set("Origin", env.WEB_ORIGIN).send({ email, password: "x", client: "web" });

  it("inactive par defaut en environnement de test", async () => {
    const app = createApp();
    for (let i = 0; i < 30; i++) expect((await login(app, "pas-un-email")).status).not.toBe(429);
  });

  it("bloque les tentatives repetees pour un meme e-mail, sans bloquer les autres", async () => {
    const app = createApp({ authRateLimit: { windowMs: 60_000, max: 3, ipMax: 100 } });
    for (let i = 0; i < 3; i++) expect((await login(app, "victime")).status).toBe(400);
    const blocked = await login(app, "Victime "); // meme e-mail normalise
    expect(blocked.status).toBe(429);
    expect(blocked.headers["retry-after"]).toBeDefined();
    expect((await login(app, "autre")).status).toBe(400);
  });

  it("limite aussi le volume par IP, toutes adresses e-mail confondues", async () => {
    const app = createApp({ authRateLimit: { windowMs: 60_000, max: 100, ipMax: 2 } });
    expect((await login(app, "a")).status).toBe(400);
    expect((await login(app, "b")).status).toBe(400);
    expect((await login(app, "c")).status).toBe(429);
  });

  it("protege aussi le renouvellement et le changement de mot de passe, sans toucher aux autres routes", async () => {
    const app = createApp({ authRateLimit: { windowMs: 60_000, max: 100, ipMax: 1 } });
    expect((await request(app).post("/api/auth/refresh").set("Origin", env.WEB_ORIGIN)).status).not.toBe(429);
    expect((await request(app).post("/api/auth/refresh").set("Origin", env.WEB_ORIGIN)).status).toBe(429);
    expect((await request(app).post("/api/auth/change-password").set("Origin", env.WEB_ORIGIN)).status).not.toBe(429);
    expect((await request(app).post("/api/auth/change-password").set("Origin", env.WEB_ORIGIN)).status).toBe(429);
    for (let i = 0; i < 5; i++) expect((await request(app).get("/api/health")).status).toBe(200);
  });
});
