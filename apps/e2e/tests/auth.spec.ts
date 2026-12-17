import { expect, test } from "@playwright/test";
import { USERS } from "./support/fixtures";
import { APP_OF, anonymous, apiAs, db, expiredAccessToken, idOf, loginUi, logoutUi, origin, visit } from "./support/helpers";

const cookieNames = async (context: import("@playwright/test").BrowserContext) => (await context.cookies()).map((c) => c.name);

test.describe("connexion et deconnexion", () => {
  for (const user of ["admin", "trainer", "learner"] as const) {
    test(`${user} : connexion puis deconnexion`, async ({ page, context }) => {
      await loginUi(page, user);
      await expect(page.getByText(USERS[user].name).first()).toBeVisible();
      const prefix = APP_OF[user] === "admin" ? "ifag_admin" : "ifag_web";
      expect(await cookieNames(context)).toContain(`${prefix}_session`);
      // Cookies HttpOnly : illisibles par le JavaScript de la page.
      expect(await page.evaluate(() => document.cookie)).not.toContain("ifag_");
      await logoutUi(page);
      expect(await cookieNames(context)).not.toContain(`${prefix}_session`);
      await page.goto(`${origin(APP_OF[user])}/dashboard`);
      await expect(page).toHaveURL(/\/login$/);
    });
  }

  test("identifiants incorrects refuses, sans session", async ({ page, context }) => {
    await page.goto(`${origin("web")}/login`);
    await page.locator("#email").fill(USERS.learner.email);
    await page.locator("#password").fill("mauvais-mot-de-passe-1");
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page.getByText(/incorrect/i)).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
    expect(await cookieNames(context)).not.toContain("ifag_web_session");
    // Compte inconnu : meme message (pas d'enumeration de comptes).
    await page.locator("#email").fill("inconnu.e2e@ifag.test");
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page.getByText(/incorrect/i)).toBeVisible();
  });

  test("un compte n'ouvre que l'application de son role", async ({ page }) => {
    await page.goto(`${origin("web")}/login`);
    await page.locator("#email").fill(USERS.admin.email);
    await page.locator("#password").fill(USERS.admin.password);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText(/acc[eè]s|application|autoris/i).first()).toBeVisible();

    await page.goto(`${origin("admin")}/login`);
    await page.locator("#email").fill(USERS.trainer.email);
    await page.locator("#password").fill(USERS.trainer.password);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test("verrouillage apres tentatives repetees, meme avec le bon mot de passe", async ({ playwright }) => {
    const ctx = await anonymous(playwright, "web");
    for (let i = 0; i < 5; i++) {
      const res = await ctx.post("/api/auth/login", { data: { email: USERS.learnerLock.email, password: `faux-mot-de-passe-${i}` } });
      expect(res.status()).toBe(401);
    }
    const locked = await ctx.post("/api/auth/login", { data: { email: USERS.learnerLock.email, password: USERS.learnerLock.password } });
    expect(locked.status()).toBe(401);
    expect(JSON.stringify(await locked.json())).not.toMatch(/verrouill|locked/i); // pas de fuite sur l'etat du compte
  });
});

test.describe("protection des pages privees", () => {
  const webPages = ["/dashboard", "/formations", "/notifications", "/profil", "/sessions", "/presences", "/evaluations", "/planning", "/resultats"];
  for (const path of webPages) {
    test(`Web ${path} sans session -> /login`, async ({ page }) => {
      await page.goto(`${origin("web")}${path}`);
      await expect(page).toHaveURL(/\/login$/);
    });
  }
  for (const path of ["/dashboard", "/formations", "/utilisateurs", "/parametres"]) {
    test(`Admin ${path} sans session -> /login`, async ({ page }) => {
      await page.goto(`${origin("admin")}${path}`);
      await expect(page).toHaveURL(/\/login$/);
    });
  }

  test("un apprenant n'ouvre pas les pages du formateur (et inversement)", async ({ page }) => {
    await loginUi(page, "learner");
    for (const path of ["/presences", "/sessions", "/evaluations", "/emploi-du-temps"]) {
      await page.goto(`${origin("web")}${path}`);
      await expect(page).toHaveURL(/\/dashboard$/);
    }
    await logoutUi(page);
    await loginUi(page, "trainer");
    for (const path of ["/planning", "/progression", "/resultats"]) {
      await page.goto(`${origin("web")}${path}`);
      await expect(page).toHaveURL(/\/dashboard$/);
    }
  });
});

test.describe("restauration et expiration des sessions", () => {
  test("access token absent : la session est restauree par le refresh token", async ({ page, context }) => {
    await loginUi(page, "learner");
    await context.clearCookies({ name: "ifag_web_session" });
    await visit(page, `${origin("web")}/dashboard`);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText(USERS.learner.name).first()).toBeVisible();
    expect(await cookieNames(context)).toContain("ifag_web_session");
  });

  test("access token expire : renouvellement automatique", async ({ page, context }) => {
    await loginUi(page, "trainer");
    const userId = await idOf("users", "email", USERS.trainer.email);
    const sid = await db(async (c) => (await c.query(`SELECT id FROM auth_sessions WHERE "userId"=$1 AND app='web' AND "revokedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 1`, [userId])).rows[0].id as string);
    const stale = await expiredAccessToken("web", userId, sid, "TRAINER");
    await context.addCookies([{ name: "ifag_web_session", value: stale, url: origin("web"), httpOnly: true, sameSite: "Lax" }]);
    await visit(page, `${origin("web")}/dashboard`);
    await expect(page).toHaveURL(/\/dashboard$/);
    const fresh = (await context.cookies()).find((c) => c.name === "ifag_web_session");
    expect(fresh?.value).not.toBe(stale);
  });

  test("session revoquee cote serveur : retour a /login", async ({ page, context }) => {
    await loginUi(page, "learner");
    await db((c) => c.query(`UPDATE auth_sessions SET "revokedAt"=(now() AT TIME ZONE 'UTC') WHERE "userId"=(SELECT id FROM users WHERE email=$1) AND "revokedAt" IS NULL`, [USERS.learner.email]));
    await context.clearCookies({ name: "ifag_web_session" });
    await visit(page, `${origin("web")}/dashboard`);
    await expect(page).toHaveURL(/\/login$/);
  });

  test("session expiree en base : retour a /login", async ({ page, context }) => {
    await loginUi(page, "trainer");
    await db((c) => c.query(`UPDATE auth_sessions SET "expiresAt"=(now() AT TIME ZONE 'UTC') - interval '1 minute' WHERE "userId"=(SELECT id FROM users WHERE email=$1) AND "revokedAt" IS NULL`, [USERS.trainer.email]));
    await context.clearCookies({ name: "ifag_web_session" });
    await visit(page, `${origin("web")}/dashboard`);
    await expect(page).toHaveURL(/\/login$/);
  });

  test("un refresh token rejoue apres rotation revoque la session (backend)", async ({ playwright }) => {
    // Directement sur l'API Express : le BFF mutualise volontairement les rotations simultanees pendant 3 s.
    const api = await playwright.request.newContext({ baseURL: origin("backend"), extraHTTPHeaders: { Origin: origin("web") } });
    const login = await api.post("/api/auth/login", { data: { email: USERS.learnerOther.email, password: USERS.learnerOther.password, client: "web" } });
    expect(login.status()).toBe(200);
    const oldRefresh = (await api.storageState()).cookies.find((c) => c.name === "ifag_web_refresh")!.value;
    expect((await api.post("/api/auth/refresh")).status()).toBe(200); // rotation : l'ancien jeton devient obsolete
    // Fin du delai de grace sans temporisation : on recule la date de rotation en base.
    await db((c) => c.query(`UPDATE auth_sessions SET "rotatedAt"=(now() AT TIME ZONE 'UTC') - interval '1 hour' WHERE "previousRefreshTokenHash" IS NOT NULL AND "userId"=(SELECT id FROM users WHERE email=$1)`, [USERS.learnerOther.email]));
    const thief = await playwright.request.newContext({ baseURL: origin("backend"), extraHTTPHeaders: { Origin: origin("web"), Cookie: `ifag_web_refresh=${oldRefresh}` } });
    expect((await thief.post("/api/auth/refresh")).status()).toBe(401);
    // Vol presume : la session entiere est revoquee, le jeton legitime le plus recent ne fonctionne plus.
    expect((await api.post("/api/auth/refresh")).status()).toBe(401);
  });
});

test.describe("isolation des sessions Admin et Web", () => {
  test("les cookies Admin n'ouvrent pas Web, et inversement ; les deconnexions sont independantes", async ({ page, context }) => {
    await loginUi(page, "admin");
    // Les cookies de localhost sont partages entre ports : seule la separation par application protege.
    await visit(page, `${origin("web")}/dashboard`);
    await expect(page).toHaveURL(/\/login$/);

    await loginUi(page, "learner");
    const names = await cookieNames(context);
    expect(names).toEqual(expect.arrayContaining(["ifag_admin_session", "ifag_web_session"]));
    await logoutUi(page); // deconnexion Web
    await page.goto(`${origin("admin")}/dashboard`);
    await expect(page).toHaveURL(/\/dashboard$/); // la session Admin est intacte
    await visit(page, `${origin("web")}/dashboard`);
    await expect(page).toHaveURL(/\/login$/);
  });

  test("le BFF Web ne relaie jamais le cookie Admin", async ({ playwright }) => {
    const admin = await apiAs(playwright, "admin");
    const adminCookies = (await admin.storageState()).cookies;
    const adminSession = adminCookies.find((c) => c.name === "ifag_admin_session")!.value;
    const ctx = await playwright.request.newContext({ baseURL: origin("web"), extraHTTPHeaders: { Cookie: `ifag_admin_session=${adminSession}` } });
    expect((await ctx.get("/api/backend/courses")).status()).toBe(401);
  });
});
