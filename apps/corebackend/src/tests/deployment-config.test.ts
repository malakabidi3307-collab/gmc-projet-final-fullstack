import { describe, expect, it } from "vitest";
import { loadEnv } from "../config/env.js";
import { isSeedTargetAllowed } from "../lib/seed-guard.js";

const SECRET = "k7Vq2mXr9LpZ4wTn8YbH3sJd6FgC1aEu0N5oRiQx"; // valeur de test, aleatoire
const production = (over: Record<string, string> = {}) => ({
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://utilisateur@localhost:5432/base",
  JWT_SECRET: SECRET,
  WEB_ORIGIN: "https://formation.example.org",
  ADMIN_ORIGIN: "https://admin.example.org",
  ...over,
});

describe("secret partage avec le BFF", () => {
  it("est facultatif (absent ou vide)", () => {
    expect(loadEnv(production()).BFF_SHARED_SECRET).toBeUndefined();
    expect(loadEnv(production({ BFF_SHARED_SECRET: "" })).BFF_SHARED_SECRET).toBeUndefined();
  });
  it("exige 32 caracteres au minimum", () => {
    expect(() => loadEnv(production({ BFF_SHARED_SECRET: "trop-court" }))).toThrow(/BFF_SHARED_SECRET/);
    expect(loadEnv(production({ BFF_SHARED_SECRET: SECRET })).BFF_SHARED_SECRET).toBe(SECRET);
  });
  it("refuse un secret d'exemple en production, sans afficher sa valeur", () => {
    const bad = "changeme-changeme-changeme-changeme-0000";
    expect(() => loadEnv(production({ BFF_SHARED_SECRET: bad }))).toThrow(/BFF_SHARED_SECRET/);
    try {
      loadEnv(production({ BFF_SHARED_SECRET: bad }));
    } catch (error) {
      expect(String((error as Error).message)).not.toContain("changeme-changeme");
    }
  });
});

describe("cible autorisee du peuplement de demonstration", () => {
  const neon = "postgresql://u:p@ep-demo-123456.eu-central-1.aws.neon.tech/neondb?sslmode=verify-full";
  it("garde le comportement historique : ifag_db local", () => {
    expect(isSeedTargetAllowed("ifag_db", "postgresql://postgres@localhost:5432/ifag_db", undefined)).toBe(true);
  });
  it("refuse une base distante sans accord explicite", () => {
    expect(isSeedTargetAllowed("neondb", neon, undefined)).toBe(false);
    expect(isSeedTargetAllowed("neondb", neon, "true")).toBe(false);
  });
  it("accepte une base Neon avec l'accord explicite", () => {
    expect(isSeedTargetAllowed("neondb", neon, "yes")).toBe(true);
  });
  it("refuse toujours les bases locales, de test et E2E, meme avec l'accord", () => {
    expect(isSeedTargetAllowed("autre", "postgresql://postgres@localhost:5432/autre", "yes")).toBe(false);
    expect(isSeedTargetAllowed("ifag_test", neon, "yes")).toBe(false);
    expect(isSeedTargetAllowed("ifag_e2e", neon, "yes")).toBe(false);
    expect(isSeedTargetAllowed("neondb", "n'importe quoi", "yes")).toBe(false);
  });
});
