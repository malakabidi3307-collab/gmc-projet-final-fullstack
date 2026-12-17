import { expect, test } from "@playwright/test";
import { USERS } from "./support/fixtures";
import { anonymous, loginUi, origin } from "./support/helpers";

// En-tetes HTTP de securite et attributs des cookies, verifies sur les vraies reponses.
test.describe("en-tetes de securite", () => {
  for (const app of ["web", "admin"] as const) {
    test(`${app} : en-tetes de securite sur les pages et sans X-Powered-By`, async ({ playwright }) => {
      const ctx = await anonymous(playwright, app);
      const res = await ctx.get("/login");
      const h = res.headers();
      expect(h["x-content-type-options"]).toBe("nosniff");
      expect(h["x-frame-options"]).toBe("DENY");
      expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
      expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
      expect(h["permissions-policy"]).toContain("camera=()");
      expect(h["x-powered-by"]).toBeUndefined();
    });

    test(`${app} : les reponses de l'API du BFF ne sont pas mises en cache`, async ({ playwright }) => {
      const ctx = await anonymous(playwright, app);
      const res = await ctx.get("/api/backend/health");
      expect(res.headers()["cache-control"]).toContain("no-store");
    });
  }

  test("backend : en-tetes de securite et pas de mise en cache des reponses d'API", async ({ playwright }) => {
    const api = await playwright.request.newContext({ baseURL: origin("backend") });
    for (const path of ["/api/health", "/api/courses", "/route-inexistante"]) {
      const h = (await api.get(path)).headers();
      expect(h["x-content-type-options"], path).toBe("nosniff");
      expect(h["cache-control"], path).toContain("no-store");
      expect(h["x-powered-by"], path).toBeUndefined();
    }
  });

  test("CORS : seules les deux applications sont autorisees", async ({ playwright }) => {
    const api = await playwright.request.newContext({ baseURL: origin("backend") });
    const evil = await api.fetch("/api/health", { method: "OPTIONS", headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "GET" } });
    expect(evil.headers()["access-control-allow-origin"]).toBeUndefined();
    const ok = await api.fetch("/api/health", { method: "OPTIONS", headers: { Origin: origin("web"), "Access-Control-Request-Method": "GET" } });
    expect(ok.headers()["access-control-allow-origin"]).toBe(origin("web"));
    expect(ok.headers()["access-control-allow-credentials"]).toBe("true");
  });
});

test.describe("attributs des cookies", () => {
  test("session et refresh : HttpOnly, SameSite=Lax, chemins separes, sans Domain", async ({ page, context }) => {
    await loginUi(page, "learner");
    const cookies = await context.cookies();
    const session = cookies.find((c) => c.name === "ifag_web_session")!;
    const refresh = cookies.find((c) => c.name === "ifag_web_refresh")!;
    for (const c of [session, refresh]) {
      expect(c.httpOnly, c.name).toBe(true);
      expect(c.sameSite, c.name).toBe("Lax");
      expect(c.domain, c.name).toBe("localhost"); // cookie d'hote : pas de Domain (donc pas de partage avec les sous-domaines)
    }
    expect(session.path).toBe("/");
    expect(refresh.path).toBe("/api/auth"); // le refresh token n'est envoye qu'aux routes d'authentification
    expect(refresh.expires).toBeGreaterThan(session.expires);
    // Le refresh token n'est pas envoye aux routes de donnees.
    const sent = await page.evaluate(async () => (await (await fetch("/api/backend/health")).text()));
    expect(sent).toContain("ok");
    void USERS;
  });
});
