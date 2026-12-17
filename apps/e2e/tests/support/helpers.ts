import { expect, type APIRequestContext, type Locator, type Page, type PlaywrightWorkerArgs } from "@playwright/test";
import { SignJWT } from "jose";
import pg from "pg";
import { E2E_JWT_SECRET, ORIGINS, resolveDatabaseUrl } from "../../scripts/e2e-env.mjs";
import { USERS, type UserKey } from "./fixtures";

type Playwright = PlaywrightWorkerArgs["playwright"];
export type App = "web" | "admin";
export const APP_OF: Record<UserKey, App> = {
  admin: "admin", trainer: "web", trainerOther: "web", learner: "web", learnerOther: "web", learnerProfile: "web", learnerLock: "web",
};
export const origin = (app: App | "backend"): string => ORIGINS[app] as string;

/** Identifiant unique de l'execution : les noms crees par un test ne se heurtent jamais a ceux d'un autre. */
export const RUN = Date.now().toString(36);

export async function loginUi(page: Page, user: UserKey, password: string = USERS[user].password): Promise<void> {
  const app = APP_OF[user];
  await page.goto(`${origin(app)}/login`);
  await page.locator("#email").fill(USERS[user].email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(new RegExp(`${origin(app)}/dashboard`));
}

/**
 * Navigation vers une page susceptible de rediriger cote serveur (ex. /dashboard sans session -> /login).
 * Chromium peut annuler la navigation initiale (ERR_ABORTED) quand la redirection prend le relais : ce n'est pas
 * une erreur de l'application. On attend alors la fin de la navigation suivante ; le test verifie ensuite l'URL finale.
 */
export async function visit(page: Page, url: string): Promise<void> {
  try {
    await page.goto(url);
  } catch (error) {
    if (!String(error).includes("ERR_ABORTED")) throw error;
    await page.waitForLoadState("load");
  }
}

export async function logoutUi(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Déconnexion" }).click();
  await expect(page).toHaveURL(/\/login$/);
}

/** Choisit une option d'une liste deroulante (Base UI : declencheur puis role=option). */
export async function choose(page: Page, trigger: Locator, option: string | RegExp): Promise<void> {
  await trigger.click();
  await page.getByRole("option", typeof option === "string" ? { name: option, exact: true } : { name: option }).click();
}

/** Contexte HTTP authentifie par le BFF (memes cookies HttpOnly qu'un navigateur). */
export async function apiAs(playwright: Playwright, user: UserKey, password: string = USERS[user].password): Promise<APIRequestContext> {
  const app = APP_OF[user];
  const ctx = await playwright.request.newContext({ baseURL: origin(app), extraHTTPHeaders: { Origin: origin(app) } });
  const res = await ctx.post("/api/auth/login", { data: { email: USERS[user].email, password } });
  expect(res.status(), `connexion ${user}`).toBe(200);
  return ctx;
}

export async function anonymous(playwright: Playwright, app: App, withOrigin = true): Promise<APIRequestContext> {
  return playwright.request.newContext({ baseURL: origin(app), extraHTTPHeaders: withOrigin ? { Origin: origin(app) } : {} });
}

/** Acces direct a la base E2E (jamais une autre : resolveDatabaseUrl refuse tout sauf ifag_e2e). */
export async function db<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: resolveDatabaseUrl().toString() });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export async function idOf(table: "courses" | "evaluations" | "users", column: "name" | "title" | "email", value: string): Promise<string> {
  return db(async (c) => {
    const r = await c.query(`SELECT id FROM ${table} WHERE ${column} = $1`, [value]);
    expect(r.rowCount, `${table}.${column}=${value}`).toBe(1);
    return r.rows[0].id as string;
  });
}

/** Jeton d'acces signe avec le secret de TEST, deja expire (verifie le renouvellement automatique de la session). */
export async function expiredAccessToken(app: App, userId: string, sessionId: string, role: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ role, tv: 0, app, sid: sessionId })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer("ifag-api")
    .setAudience(app)
    .setIssuedAt(now - 7200)
    .setExpirationTime(now - 3600)
    .sign(new TextEncoder().encode(E2E_JWT_SECRET as string));
}

/** Date/heure locale (fuseau Africa/Lagos) au format d'un champ datetime-local, decalee de `offsetMinutes`. */
export function localDateTime(offsetMinutes: number): string {
  const d = new Date(Date.now() + offsetMinutes * 60_000);
  return d.toLocaleString("sv-SE", { timeZone: "Africa/Lagos" }).replace(" ", "T").slice(0, 16);
}
