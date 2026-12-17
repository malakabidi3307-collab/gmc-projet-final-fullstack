import { describe, expect, it } from "vitest";
import { loadEnv } from "../config/env.js";

const SECRET = "k7Vq2mXr9LpZ4wTn8YbH3sJd6FgC1aEu0N5oRiQx"; // valeur de test, aleatoire
const production = (over: Record<string, string> = {}) => ({
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://utilisateur@localhost:5432/base",
  JWT_SECRET: SECRET,
  WEB_ORIGIN: "https://formation.example.org",
  ADMIN_ORIGIN: "https://admin.example.org",
  ...over,
});

describe("configuration de production", () => {
  it("accepte une configuration saine", () => {
    const env = loadEnv(production());
    expect(env.CORS_ORIGINS).toEqual(["https://formation.example.org", "https://admin.example.org"]);
  });

  it.each(["changeme-changeme-changeme-changeme-0000", "your-secret-here-your-secret-here-0000", "exemple-example-example-example-1234", "PLACEHOLDER-placeholder-0000000000000000"])(
    "refuse un secret JWT d'exemple (%s)",
    (secret) => {
      expect(() => loadEnv(production({ JWT_SECRET: secret }))).toThrow(/JWT_SECRET/);
    },
  );

  it("refuse des origines non chiffrees", () => {
    expect(() => loadEnv(production({ WEB_ORIGIN: "http://formation.example.org" }))).toThrow(/WEB_ORIGIN/);
    expect(() => loadEnv(production({ ADMIN_ORIGIN: "http://localhost:3001" }))).toThrow(/ADMIN_ORIGIN/);
  });

  it("n'affiche jamais la valeur des variables dans l'erreur", () => {
    try {
      loadEnv(production({ JWT_SECRET: "changeme-changeme-changeme-changeme-0000" }));
      expect.unreachable();
    } catch (error) {
      expect(String((error as Error).message)).not.toContain("changeme-changeme");
      expect(String((error as Error).message)).not.toContain("utilisateur@localhost");
    }
  });

  it("reste permissive hors production (developpement local en http)", () => {
    const dev = loadEnv({ ...production({ WEB_ORIGIN: "http://localhost:3000", ADMIN_ORIGIN: "http://localhost:3001", JWT_SECRET: "changeme-changeme-changeme-changeme-0000" }), NODE_ENV: "development" });
    expect(dev.WEB_ORIGIN).toBe("http://localhost:3000");
  });

  it("valeurs par defaut de la limitation et du proxy", () => {
    const env = loadEnv(production());
    expect(env.AUTH_RATE_LIMIT_MAX).toBe(10);
    expect(env.AUTH_RATE_LIMIT_IP_MAX).toBe(600);
    expect(env.AUTH_RATE_LIMIT_WINDOW_MINUTES).toBe(15);
    expect(env.TRUST_PROXY).toBeUndefined();
    expect(loadEnv(production({ TRUST_PROXY: "1" })).TRUST_PROXY).toBe(1);
    expect(() => loadEnv(production({ TRUST_PROXY: "-1" }))).toThrow(/TRUST_PROXY/);
  });
});
