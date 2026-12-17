import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as changePw } from "@/app/api/auth/change-password/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET as getProfile, PATCH as patchProfile } from "@/app/api/auth/profile/route";
import { POST as refresh } from "@/app/api/auth/refresh/route";
import { GET as restore } from "@/app/api/auth/restore/route";
import { DELETE as proxyDelete, GET as proxyGet, PATCH as proxyPatch, POST as proxyPost, PUT as proxyPut } from "@/app/api/backend/[...path]/route";

// BFF de l'application Web : cookies ifag_web_*, client "web", origine http://localhost:3000.
const ORIGIN = "http://localhost:3000";
const COOKIES = "ifag_web_session=S; ifag_web_refresh=R; ifag_admin_session=ADMINSESSION; ifag_admin_refresh=ADMINREFRESH; other=Z";
let seen: { url: string; init: RequestInit }[] = [];

function backend(status: number, body: unknown, cookies: string[] = []) {
  seen = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    const headers = new Headers({ "Content-Type": "application/json" });
    cookies.forEach((c) => headers.append("Set-Cookie", c));
    return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
  }));
}
const req = (url: string, method: string, o: { origin?: string; cookie?: string; body?: unknown } = {}) =>
  new NextRequest(`${ORIGIN}${url}`, {
    method,
    headers: { ...(o.origin ? { origin: o.origin } : {}), cookie: o.cookie ?? COOKIES, "content-type": "application/json" },
    body: o.body === undefined ? undefined : JSON.stringify(o.body),
  });
const ctx = (path: string[]) => ({ params: Promise.resolve({ path }) });
const sentHeaders = () => seen[0].init.headers as Record<string, string>;
afterEach(() => vi.unstubAllGlobals());

describe("BFF connexion", () => {
  const post = (o: { origin?: string; body?: unknown } = {}) =>
    login(req("/api/auth/login", "POST", { origin: ORIGIN, body: { email: "a@b.co", password: "x", client: "admin" }, ...o, cookie: "" }));

  it("impose le client web, meme si le navigateur demande admin, et annonce l'origine Web", async () => {
    backend(200, { user: { id: "1" } });
    expect((await post()).status).toBe(200);
    expect(seen[0].url).toBe("http://localhost:4000/api/auth/login");
    expect(JSON.parse(seen[0].init.body as string)).toEqual({ email: "a@b.co", password: "x", client: "web" });
    expect(sentHeaders().Origin).toBe(ORIGIN);
    expect(sentHeaders().Cookie).toBeUndefined();
  });
  it("origine non fiable : 403 sans appel a Express", async () => {
    backend(200, {});
    expect((await post({ origin: "" })).status).toBe(403);
    expect((await post({ origin: "http://localhost:3001" })).status).toBe(403);
    expect(seen).toHaveLength(0);
  });
  it("corps illisible : 400 sans appel a Express", async () => {
    backend(200, {});
    const bad = new NextRequest(`${ORIGIN}/api/auth/login`, { method: "POST", headers: { origin: ORIGIN }, body: "{pas du json" });
    expect((await login(bad)).status).toBe(400);
    expect(seen).toHaveLength(0);
  });
  it("retransmet les cookies HttpOnly poses par Express, un en-tete par cookie", async () => {
    const access = "ifag_web_session=NEW; Path=/; HttpOnly; SameSite=Lax; Max-Age=900";
    const refreshCookie = "ifag_web_refresh=NEWR; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=604800";
    backend(200, { user: { id: "1" } }, [access, refreshCookie]);
    expect((await post()).headers.getSetCookie()).toEqual([access, refreshCookie]);
  });
  it("reprend le statut d'Express (401, 403, 429) et signale 502 si Express est injoignable", async () => {
    for (const status of [401, 403, 429]) {
      backend(status, { error: { code: "X", message: "m" } });
      expect((await post()).status).toBe(status);
    }
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect((await post()).status).toBe(502);
  });
});

describe("BFF deconnexion et renouvellement", () => {
  it("deconnexion : seuls les cookies Web partent vers Express", async () => {
    backend(204, null, ["ifag_web_session=; Path=/; Max-Age=0"]);
    const res = await logout(req("/api/auth/logout", "POST", { origin: ORIGIN }));
    expect(res.status).toBe(204);
    expect(sentHeaders().Cookie).toBe("ifag_web_session=S; ifag_web_refresh=R");
    expect(res.headers.getSetCookie()).toHaveLength(1);
  });
  it("deconnexion : origine obligatoire", async () => {
    backend(204, null);
    expect((await logout(req("/api/auth/logout", "POST", { origin: "http://evil.test" }))).status).toBe(403);
    expect(seen).toHaveLength(0);
  });
  it("deconnexion avec Express injoignable : 502 et cookies Web effaces localement", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    const res = await logout(req("/api/auth/logout", "POST", { origin: ORIGIN }));
    expect(res.status).toBe(502);
    const cleared = res.headers.getSetCookie();
    expect(cleared.some((c) => c.startsWith("ifag_web_session=") && /Max-Age=0/i.test(c))).toBe(true);
    expect(cleared.some((c) => c.startsWith("ifag_web_refresh=") && /Path=\/api\/auth/i.test(c))).toBe(true);
  });
  it("renouvellement : 401 sans cookie de refresh Web (le cookie Admin ne compte pas)", async () => {
    backend(200, {});
    const res = await refresh(req("/api/auth/refresh", "POST", { origin: ORIGIN, cookie: "ifag_admin_refresh=ADMINREFRESH" }));
    expect(res.status).toBe(401);
    expect(seen).toHaveLength(0);
  });
  it("renouvellement : transmet uniquement le refresh Web et relaie les nouveaux cookies", async () => {
    backend(200, { user: { id: "1" } }, ["ifag_web_session=N; Path=/; HttpOnly", "ifag_web_refresh=NR; Path=/api/auth; HttpOnly"]);
    const res = await refresh(req("/api/auth/refresh", "POST", { origin: ORIGIN, cookie: "ifag_web_refresh=R1; ifag_web_session=old" }));
    expect(res.status).toBe(200);
    expect(seen[0].url).toBe("http://localhost:4000/api/auth/refresh");
    expect(sentHeaders().Cookie).toBe("ifag_web_refresh=R1");
    expect(res.headers.getSetCookie()).toHaveLength(2);
  });
  it("renouvellement : origine obligatoire", async () => {
    backend(200, {});
    expect((await refresh(req("/api/auth/refresh", "POST", { origin: "", cookie: "ifag_web_refresh=R2" }))).status).toBe(403);
    expect(seen).toHaveLength(0);
  });
  it("restauration : redirige vers /dashboard et pose le cookie anti-boucle quand le refresh reussit", async () => {
    backend(200, { user: { id: "1" } }, ["ifag_web_session=N; Path=/; HttpOnly"]);
    const res = await restore(req("/api/auth/restore", "GET", { cookie: "ifag_web_refresh=R3" }));
    expect(new URL(res.headers.get("location") ?? "").pathname).toBe("/dashboard");
    const set = res.headers.getSetCookie();
    expect(set.some((c) => c.startsWith("ifag_web_session=N"))).toBe(true);
    expect(set.some((c) => c.startsWith("ifag_web_restored=1"))).toBe(true);
  });
  it("restauration : redirige vers /login sans refresh valide", async () => {
    backend(401, { error: { code: "INVALID_REFRESH_TOKEN", message: "m" } });
    const none = await restore(req("/api/auth/restore", "GET", { cookie: "ifag_admin_refresh=X" }));
    expect(new URL(none.headers.get("location") ?? "").pathname).toBe("/login");
    expect(seen).toHaveLength(0);
    const refused = await restore(req("/api/auth/restore", "GET", { cookie: "ifag_web_refresh=R4" }));
    expect(new URL(refused.headers.get("location") ?? "").pathname).toBe("/login");
  });
});

describe("BFF profil et mot de passe", () => {
  it("GET profil : seul le cookie de session Web part vers Express", async () => {
    backend(200, { user: { id: "1" } });
    expect((await getProfile(req("/api/auth/profile", "GET"))).status).toBe(200);
    expect(seen[0].url).toBe("http://localhost:4000/api/auth/profile");
    expect(sentHeaders().Cookie).toBe("ifag_web_session=S");
    expect(sentHeaders().Origin).toBe(ORIGIN);
  });
  it("PATCH profil : origine obligatoire puis transmission du corps", async () => {
    backend(200, {});
    expect((await patchProfile(req("/api/auth/profile", "PATCH", { body: { name: "Ab" } }))).status).toBe(403);
    expect(seen).toHaveLength(0);
    expect((await patchProfile(req("/api/auth/profile", "PATCH", { origin: ORIGIN, body: { name: "Ab" } }))).status).toBe(200);
    expect(seen[0].init.body).toBe('{"name":"Ab"}');
  });
  it("changement de mot de passe : session seule, deux champs, nouveaux cookies relayes", async () => {
    const set = ["ifag_web_session=NEW; Path=/; HttpOnly", "ifag_web_refresh=NEWR; Path=/api/auth; HttpOnly"];
    backend(204, null, set);
    const res = await changePw(req("/api/auth/change-password", "POST", { origin: ORIGIN, body: { currentPassword: "a", newPassword: "b".repeat(12), role: "ADMIN" } }));
    expect(res.status).toBe(204);
    expect(sentHeaders().Cookie).toBe("ifag_web_session=S");
    expect(seen[0].init.body).toBe(JSON.stringify({ currentPassword: "a", newPassword: "b".repeat(12) }));
    expect(res.headers.getSetCookie()).toEqual(set);
  });
  it("changement de mot de passe : origine obligatoire, corps invalide -> 400, 401 conserve", async () => {
    backend(204, null);
    expect((await changePw(req("/api/auth/change-password", "POST", { origin: "", body: {} }))).status).toBe(403);
    expect((await changePw(req("/api/auth/change-password", "POST", { origin: ORIGIN, body: { currentPassword: 1 } }))).status).toBe(400);
    expect(seen).toHaveLength(0);
    backend(401, { error: { code: "UNAUTHENTICATED", message: "x" } });
    expect((await changePw(req("/api/auth/change-password", "POST", { origin: ORIGIN, body: { currentPassword: "a", newPassword: "b" } }))).status).toBe(401);
  });
});

describe("proxy des donnees", () => {
  const ID = "c1d2e3f4-aaaa-bbbb-cccc-111122223333";
  const allowed: [string, string[], (r: NextRequest, c: ReturnType<typeof ctx>) => Promise<Response>, string][] = [
    ["GET", ["courses"], proxyGet, "/api/courses"],
    ["GET", ["courses", ID], proxyGet, `/api/courses/${ID}`],
    ["GET", ["training-sessions"], proxyGet, "/api/training-sessions"],
    ["GET", ["training-sessions", ID], proxyGet, `/api/training-sessions/${ID}`],
    ["GET", ["training-sessions", ID, "attendance"], proxyGet, `/api/training-sessions/${ID}/attendance`],
    ["PUT", ["training-sessions", ID, "attendance"], proxyPut, `/api/training-sessions/${ID}/attendance`],
    ["GET", ["enrollments"], proxyGet, "/api/enrollments"],
    ["POST", ["enrollments", ID, "cancel"], proxyPost, `/api/enrollments/${ID}/cancel`],
    ["GET", ["evaluations"], proxyGet, "/api/evaluations"],
    ["GET", ["evaluations", ID], proxyGet, `/api/evaluations/${ID}`],
    ["PUT", ["evaluations", ID, "grades"], proxyPut, `/api/evaluations/${ID}/grades`],
    ["GET", ["notifications"], proxyGet, "/api/notifications"],
    ["PATCH", ["notifications", ID], proxyPatch, `/api/notifications/${ID}`],
    ["POST", ["notifications", "read-all"], proxyPost, "/api/notifications/read-all"],
    ["GET", ["me", "dashboard"], proxyGet, "/api/me/dashboard"],
    ["GET", ["me", "progress"], proxyGet, "/api/me/progress"],
    ["GET", ["me", "results"], proxyGet, "/api/me/results"],
    ["GET", ["health"], proxyGet, "/api/health"],
  ];

  it.each(allowed)("autorise %s /%s", async (method, path, handler, expected) => {
    backend(200, { ok: true });
    const res = await handler(req(`/api/backend/${path.join("/")}`, method, { origin: ORIGIN, body: method === "GET" ? undefined : { x: 1 } }), ctx(path));
    expect(res.status).toBe(200);
    expect(seen[0].url).toBe(`http://localhost:4000${expected}`);
  });

  const refused: [string, string[], (r: NextRequest, c: ReturnType<typeof ctx>) => Promise<Response>][] = [
    ["GET", ["admin", "dashboard"], proxyGet],
    ["GET", ["admin", "settings"], proxyGet],
    ["GET", ["users"], proxyGet],
    ["GET", ["auth", "me"], proxyGet],
    ["GET", ["auth", "profile"], proxyGet],
    ["POST", ["courses"], proxyPost],
    ["PATCH", ["courses", ID], proxyPatch],
    ["DELETE", ["courses", ID], proxyDelete],
    ["POST", ["training-sessions"], proxyPost],
    ["DELETE", ["training-sessions", ID], proxyDelete],
    ["POST", ["enrollments"], proxyPost],
    ["PATCH", ["enrollments", ID], proxyPatch],
    ["POST", ["evaluations"], proxyPost],
    ["DELETE", ["evaluations", ID], proxyDelete],
    ["PUT", ["courses", ID], proxyPut],
    ["GET", [], proxyGet],
    ["GET", ["courses", ".."], proxyGet],
    ["GET", ["courses", "a/b"], proxyGet],
    ["GET", ["me", "dashboard", "extra"], proxyGet],
  ];

  it.each(refused)("refuse %s /%j sans appeler Express", async (method, path, handler) => {
    backend(200, {});
    const res = await handler(req(`/api/backend/${path.join("/")}`, method, { origin: ORIGIN, body: method === "GET" ? undefined : { x: 1 } }), ctx(path));
    expect(res.status).toBe(404);
    expect(seen).toHaveLength(0);
  });

  it("ecriture autorisee mais origine non fiable : 403 sans appel a Express", async () => {
    backend(200, {});
    for (const origin of ["", "http://evil.test", "http://localhost:3001"]) {
      const res = await proxyPut(req(`/api/backend/evaluations/${ID}/grades`, "PUT", { origin, body: { records: [] } }), ctx(["evaluations", ID, "grades"]));
      expect(res.status).toBe(403);
    }
    expect(seen).toHaveLength(0);
  });
  it("transmet uniquement le cookie de session Web, l'origine Web, la requete et le corps", async () => {
    backend(200, { ok: true });
    await proxyPut(req(`/api/backend/training-sessions/${ID}/attendance?x=1`, "PUT", { origin: ORIGIN, body: { records: [] } }), ctx(["training-sessions", ID, "attendance"]));
    expect(seen[0].url).toBe(`http://localhost:4000/api/training-sessions/${ID}/attendance?x=1`);
    expect(sentHeaders().Cookie).toBe("ifag_web_session=S");
    expect(sentHeaders().Origin).toBe(ORIGIN);
    expect(seen[0].init.body).toBe('{"records":[]}');
  });
  it("Express injoignable : 502 ; erreur Express reprise telle quelle", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect((await proxyGet(req("/api/backend/courses", "GET"), ctx(["courses"]))).status).toBe(502);
    backend(403, { error: { code: "FORBIDDEN", message: "Acces refuse." } });
    const res = await proxyGet(req("/api/backend/me/progress", "GET"), ctx(["me", "progress"]));
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("FORBIDDEN");
  });
});
