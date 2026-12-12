import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as changePw } from "@/app/api/auth/change-password/route";
import { GET as getProfile, PATCH as patchProfile } from "@/app/api/auth/profile/route";
import { GET as proxyGet } from "@/app/api/backend/[...path]/route";

const ORIGIN = "http://localhost:3001";
let seen: { url: string; init: RequestInit }[] = [];
function backend(status: number, body: unknown, cookies: string[] = []) {
  seen = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    const h = new Headers({ "Content-Type": "application/json" }); cookies.forEach((c) => h.append("Set-Cookie", c));
    return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: h });
  }));
}
const req = (url: string, method: string, o: { origin?: string; cookie?: string; body?: unknown } = {}) =>
  new NextRequest(`http://localhost:3001${url}`, { method, headers: { ...(o.origin ? { origin: o.origin } : {}), cookie: o.cookie ?? "ifag_admin_session=S; ifag_admin_refresh=R; other=Z", "content-type": "application/json" }, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
afterEach(() => vi.unstubAllGlobals());

describe("BFF profil", () => {
  it("GET profil : seul le cookie de session part vers Express", async () => {
    backend(200, { user: { id: "1" } }); const r = await getProfile(req("/api/auth/profile", "GET"));
    expect(r.status).toBe(200); expect(seen[0].url).toBe("http://localhost:4000/api/auth/profile");
    const h = seen[0].init.headers as Record<string, string>; expect(h.Cookie).toBe("ifag_admin_session=S"); expect(h.Origin).toBe(ORIGIN);
  });
  it("PATCH profil : origine obligatoire", async () => {
    backend(200, {}); expect((await patchProfile(req("/api/auth/profile", "PATCH", { body: { name: "Ab" } }))).status).toBe(403);
    expect((await patchProfile(req("/api/auth/profile", "PATCH", { origin: "http://evil.test", body: {} }))).status).toBe(403);
    expect(seen).toHaveLength(0);
    expect((await patchProfile(req("/api/auth/profile", "PATCH", { origin: ORIGIN, body: { name: "Ab" } }))).status).toBe(200);
    expect(seen[0].init.body).toBe('{"name":"Ab"}');
  });
});
describe("BFF change-password", () => {
  const body = { currentPassword: "a", newPassword: "b".repeat(12) };
  const post = (o: { origin?: string; cookie?: string; body?: unknown } = {}) =>
    changePw(req("/api/auth/change-password", "POST", { origin: ORIGIN, body, ...o }));

  it("origine obligatoire : sans origine de confiance, Express n'est pas appele", async () => {
    backend(204, null);
    expect((await post({ origin: "" })).status).toBe(403);
    expect((await post({ origin: "http://evil.test" })).status).toBe(403);
    expect(seen).toHaveLength(0);
  });
  it("transmet uniquement le cookie de session et les deux champs attendus", async () => {
    backend(204, null);
    await post({ body: { ...body, role: "ADMIN" } });
    const h = seen[0].init.headers as Record<string, string>;
    expect(h.Cookie).toBe("ifag_admin_session=S");
    expect(h.Cookie).not.toContain("refresh");
    expect(seen[0].init.body).toBe(JSON.stringify(body));
  });
  it("204 : reponse sans corps, sans lecture de JSON", async () => {
    backend(204, null);
    const r = await post();
    expect(r.status).toBe(204);
    expect(await r.text()).toBe("");
  });
  it("retransmet chaque Set-Cookie separement avec ses attributs (session et refresh)", async () => {
    const access = "ifag_admin_session=NEWACCESS; Path=/; HttpOnly; SameSite=Lax; Max-Age=900";
    const refresh = "ifag_admin_refresh=NEWREFRESH; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=604800";
    backend(204, null, [access, refresh]);
    const set = (await post()).headers.getSetCookie();
    expect(set).toEqual([access, refresh]);
  });
  it("garde la session sur l'appareil : les nouveaux cookies remplacent les anciens sous les memes noms", async () => {
    backend(204, null, ["ifag_admin_session=NEW; Path=/; HttpOnly", "ifag_admin_refresh=NEWR; Path=/api/auth; HttpOnly"]);
    const set = (await post()).headers.getSetCookie();
    expect(set.map((c) => c.split("=")[0])).toEqual(["ifag_admin_session", "ifag_admin_refresh"]);
    expect(set.every((c) => !/Max-Age=0|Expires=Thu, 01 Jan 1970/.test(c))).toBe(true);
  });
  it("corps invalide -> 400 sans appel a Express", async () => {
    backend(204, null);
    expect((await post({ body: { currentPassword: 1 } })).status).toBe(400);
    expect(seen).toHaveLength(0);
  });
  it("400 INVALID_CURRENT_PASSWORD et PASSWORD_UNCHANGED sont repris tels quels", async () => {
    for (const code of ["INVALID_CURRENT_PASSWORD", "PASSWORD_UNCHANGED"]) {
      backend(400, { error: { code, message: "m" } });
      const r = await post();
      expect(r.status).toBe(400);
      expect((await r.json()).error.code).toBe(code);
    }
  });
  it("un vrai 401 (session expiree) reste un 401", async () => {
    backend(401, { error: { code: "UNAUTHENTICATED", message: "x" } });
    expect((await post()).status).toBe(401);
  });
  it("backend injoignable -> 502", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect((await post()).status).toBe(502);
  });
});
describe("proxy", () => {
  it("notifications autorise, auth toujours refuse", async () => {
    backend(200, {});
    const ctx = (p: string[]) => ({ params: Promise.resolve({ path: p }) });
    expect((await proxyGet(req("/api/backend/notifications", "GET"), ctx(["notifications"]))).status).toBe(200);
    expect((await proxyGet(req("/api/backend/auth/profile", "GET"), ctx(["auth", "profile"]))).status).toBe(404);
  });
});
