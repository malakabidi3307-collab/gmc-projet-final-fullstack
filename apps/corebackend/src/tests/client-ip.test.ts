import type { Request } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { env } from "../config/env.js";
import { relayedClientIp } from "../lib/client-ip.js";

const SECRET = "bff-test-secret-0123456789abcdef0123456789"; // valeur de test, aleatoire
const fake = (headers: Record<string, string>, ip = "10.0.0.1") =>
  ({ ip, get: (name: string) => headers[name.toLowerCase()] }) as unknown as Request;

describe("adresse du client relayee par le BFF", () => {
  it("retombe sur req.ip sans secret configure", () => {
    expect(relayedClientIp(fake({ "x-bff-secret": SECRET, "x-client-ip": "203.0.113.9" }), undefined)).toBe("10.0.0.1");
  });
  it("retombe sur req.ip sans secret, avec un mauvais secret ou sans adresse", () => {
    expect(relayedClientIp(fake({ "x-client-ip": "203.0.113.9" }), SECRET)).toBe("10.0.0.1");
    expect(relayedClientIp(fake({ "x-bff-secret": "autre-secret-autre-secret-autre-secret-00", "x-client-ip": "203.0.113.9" }), SECRET)).toBe("10.0.0.1");
    expect(relayedClientIp(fake({ "x-bff-secret": SECRET }), SECRET)).toBe("10.0.0.1");
  });
  it("retombe sur req.ip si l'adresse relayee est invalide", () => {
    expect(relayedClientIp(fake({ "x-bff-secret": SECRET, "x-client-ip": "pas une ip; DROP" }), SECRET)).toBe("10.0.0.1");
  });
  it("retient l'adresse relayee quand le secret est correct (IPv4 et IPv6)", () => {
    expect(relayedClientIp(fake({ "x-bff-secret": SECRET, "x-client-ip": "203.0.113.9" }), SECRET)).toBe("203.0.113.9");
    expect(relayedClientIp(fake({ "x-bff-secret": SECRET, "x-client-ip": "2001:db8::1" }), SECRET)).toBe("2001:db8::1");
  });
});

describe("limitation des connexions derriere le BFF", () => {
  // Adresse de messagerie invalide : 400 sans acces a la base, seul le comptage est teste.
  const login = (app: ReturnType<typeof createApp>, headers: Record<string, string>) =>
    request(app).post("/api/auth/login").set("Origin", env.WEB_ORIGIN).set(headers).send({ email: "victime", password: "x", client: "web" });
  const limits = { windowMs: 60_000, max: 2, ipMax: 100 };

  it("compte separement deux clients distincts relayes par le BFF", async () => {
    const app = createApp({ authRateLimit: limits, bffSharedSecret: SECRET });
    const as = (ip: string) => ({ "X-BFF-Secret": SECRET, "X-Client-IP": ip });
    for (let i = 0; i < 2; i++) expect((await login(app, as("198.51.100.1"))).status).toBe(400);
    expect((await login(app, as("198.51.100.1"))).status).toBe(429);
    expect((await login(app, as("198.51.100.2"))).status).toBe(400);
  });

  it("ignore l'adresse annoncee sans le bon secret : un appel direct ne peut pas changer de compteur", async () => {
    const app = createApp({ authRateLimit: limits, bffSharedSecret: SECRET });
    for (let i = 0; i < 2; i++) expect((await login(app, { "X-Client-IP": `198.51.100.${i + 10}` })).status).toBe(400);
    expect((await login(app, { "X-Client-IP": "198.51.100.99" })).status).toBe(429);
    expect((await login(app, { "X-BFF-Secret": "faux-secret-faux-secret-faux-secret-0000", "X-Client-IP": "198.51.100.98" })).status).toBe(429);
  });

  it("limite aussi la sonde de base de donnees (protege le quota de calcul Neon)", async () => {
    const app = createApp({ authRateLimit: limits });
    const statuses: number[] = [];
    for (let i = 0; i < 32; i++) statuses.push((await request(app).get("/api/health/db")).status);
    expect(statuses.slice(0, 30).every((status) => status === 200)).toBe(true);
    expect(statuses.slice(30)).toEqual([429, 429]);
  });
});
