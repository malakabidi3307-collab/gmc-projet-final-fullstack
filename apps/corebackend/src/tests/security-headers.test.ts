import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { env } from "../config/env.js";

describe("en-tetes de securite de l'API", () => {
  const app = createApp();

  it.each([
    ["route valide", () => request(app).get("/api/health")],
    ["route inexistante (404)", () => request(app).get("/api/inexistante")],
    ["route protegee (401)", () => request(app).get("/api/courses")],
    ["JSON invalide (400)", () => request(app).post("/api/auth/login").set("Origin", env.WEB_ORIGIN).set("Content-Type", "application/json").send("{pas du json")],
  ])("%s : en-tetes presents, sans X-Powered-By", async (_label, call) => {
    const res = await call();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("HSTS uniquement en production", async () => {
    const res = await request(app).get("/api/health");
    expect(res.headers["strict-transport-security"]).toBe(env.NODE_ENV === "production" ? "max-age=63072000; includeSubDomains" : undefined);
  });
});
