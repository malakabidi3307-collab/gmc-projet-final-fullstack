import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { callBackend } from "@/lib/server/backend";

const ORIGIN = "http://localhost:3001";
const SECRET = "bff-test-secret-0123456789abcdef0123456789"; // valeur de test, aleatoire
let seen: Record<string, string>[] = [];

function stubBackend() {
  seen = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    seen.push(init.headers as Record<string, string>);
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  }));
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("secret partage avec Express (BFF Admin)", () => {
  it("n'ajoute aucun en-tete sans secret configure", async () => {
    stubBackend();
    await callBackend("/api/health", { method: "GET", clientIp: "198.51.100.7" });
    expect(seen[0]["X-BFF-Secret"]).toBeUndefined();
    expect(seen[0]["X-Client-IP"]).toBeUndefined();
  });

  it("relaie l'adresse du client et le secret a la connexion", async () => {
    vi.stubEnv("BFF_SHARED_SECRET", SECRET);
    stubBackend();
    const request = new NextRequest(`${ORIGIN}/api/auth/login`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "x-forwarded-for": "198.51.100.7" },
      body: JSON.stringify({ email: "a@b.co", password: "x" }),
    });
    expect((await login(request)).status).toBe(200);
    expect(seen[0]["X-BFF-Secret"]).toBe(SECRET);
    expect(seen[0]["X-Client-IP"]).toBe("198.51.100.7");
  });

  it("ne fait pas echouer l'appel hors requete Next.js (pas d'adresse relayee)", async () => {
    vi.stubEnv("BFF_SHARED_SECRET", SECRET);
    stubBackend();
    const result = await callBackend("/api/health", { method: "GET" });
    expect(result.status).toBe(200);
    expect(seen[0]["X-BFF-Secret"]).toBe(SECRET);
    expect(seen[0]["X-Client-IP"]).toBeUndefined();
  });
});
