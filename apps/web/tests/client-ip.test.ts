import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { clientIpOf } from "@/lib/server/backend";

const ORIGIN = "http://localhost:3000";
afterEach(() => vi.unstubAllGlobals());

const headersOf = (value?: string) => new Headers(value === undefined ? {} : { "x-forwarded-for": value });

describe("adresse du client relayee a Express", () => {
  it("retient la derniere entree de X-Forwarded-For (seule fiable)", () => {
    expect(clientIpOf({ headers: headersOf("6.6.6.6, 203.0.113.9") })).toBe("203.0.113.9");
    expect(clientIpOf({ headers: headersOf("2001:db8::1") })).toBe("2001:db8::1");
  });
  it("ignore une valeur absente ou invalide", () => {
    expect(clientIpOf({ headers: headersOf() })).toBeUndefined();
    expect(clientIpOf({ headers: headersOf("pas une ip; DROP") })).toBeUndefined();
    expect(clientIpOf({ headers: headersOf("") })).toBeUndefined();
  });
  it("la connexion transmet X-Forwarded-For a Express, sans cookie", async () => {
    const seen: RequestInit[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      seen.push(init);
      return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
    }));
    const request = new NextRequest(`${ORIGIN}/api/auth/login`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", "x-forwarded-for": "198.51.100.7" },
      body: JSON.stringify({ email: "a@b.co", password: "x" }),
    });
    expect((await login(request)).status).toBe(200);
    const sent = seen[0].headers as Record<string, string>;
    expect(sent["X-Forwarded-For"]).toBe("198.51.100.7");
    expect(sent.Cookie).toBeUndefined();
  });
});
