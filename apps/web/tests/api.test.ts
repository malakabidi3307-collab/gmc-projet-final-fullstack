import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError, apiFetch } from "@/lib/api";

const assign = vi.fn();
beforeEach(() => { assign.mockReset(); vi.stubGlobal("location", { assign }); });
afterEach(() => vi.unstubAllGlobals());
const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });
const urls = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map((c) => (c as unknown as [string])[0]);

it("chemins : proxy pour les ressources, route dediee pour /api/auth/, prefixe /api accepte", async () => {
  const f = vi.fn(async () => json(200, {})); vi.stubGlobal("fetch", f);
  await apiFetch("/notifications"); await apiFetch("/api/courses"); await apiFetch("/me/dashboard"); await apiFetch("/api/auth/profile");
  expect(urls(f)).toEqual(["/api/backend/notifications", "/api/backend/courses", "/api/backend/me/dashboard", "/api/auth/profile"]);
});
it("envoie le cookie de meme origine et l'entete JSON seulement avec un corps", async () => {
  const f = vi.fn(async () => json(200, {})); vi.stubGlobal("fetch", f);
  await apiFetch("/courses"); await apiFetch("/notifications/x", { method: "PATCH", body: "{}" });
  const [a, b] = f.mock.calls.map((c) => (c as unknown as [string, RequestInit])[1]);
  expect(a.credentials).toBe("same-origin"); expect((a.headers as Record<string, string>)["Content-Type"]).toBeUndefined();
  expect((b.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
});
it("204 : resultat undefined", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json(204)));
  expect(await apiFetch("/notifications/read-all", { method: "POST" })).toBeUndefined();
});
it("401 : un renouvellement puis une seule nouvelle tentative", async () => {
  const f = vi.fn()
    .mockResolvedValueOnce(json(401, { error: { code: "UNAUTHENTICATED", message: "x" } }))
    .mockResolvedValueOnce(json(200, { user: {} }))
    .mockResolvedValueOnce(json(200, { data: [1] }));
  vi.stubGlobal("fetch", f);
  expect(await apiFetch("/courses")).toEqual({ data: [1] });
  expect(urls(f)).toEqual(["/api/backend/courses", "/api/auth/refresh", "/api/backend/courses"]);
  expect(assign).not.toHaveBeenCalled();
});
it("401 persistant : redirection vers /login et erreur ApiError", async () => {
  vi.stubGlobal("fetch", vi.fn(async (u: string) => (u === "/api/auth/refresh" ? json(401, {}) : json(401, { error: { code: "UNAUTHENTICATED", message: "Authentification requise." } }))));
  await expect(apiFetch("/courses")).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
  expect(assign).toHaveBeenCalledWith("/login");
});
it("401 apres un renouvellement reussi : pas de boucle (une seule relance)", async () => {
  const f = vi.fn(async (u: string) => (u === "/api/auth/refresh" ? json(200, {}) : json(401, {}))); vi.stubGlobal("fetch", f);
  await expect(apiFetch("/courses")).rejects.toBeInstanceOf(ApiError);
  expect(f).toHaveBeenCalledTimes(3);
});
it("requetes simultanees expirees : un seul renouvellement partage", async () => {
  let refreshed = 0; const seenOnce = new Set<string>();
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    if (u === "/api/auth/refresh") { refreshed += 1; await new Promise((r) => setTimeout(r, 5)); return json(200, {}); }
    if (!seenOnce.has(u)) { seenOnce.add(u); return json(401, {}); }
    return json(200, { ok: u });
  }));
  await Promise.all([apiFetch("/courses"), apiFetch("/notifications")]);
  expect(refreshed).toBe(1);
});
it("erreurs : code et message du serveur, repli en francais sinon", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json(409, { error: { code: "ALREADY_ENROLLED", message: "Deja inscrit." } })));
  await expect(apiFetch("/enrollments/x/cancel", { method: "POST" })).rejects.toMatchObject({ status: 409, code: "ALREADY_ENROLLED", message: "Deja inscrit." });
  vi.stubGlobal("fetch", vi.fn(async () => json(403)));
  await expect(apiFetch("/courses")).rejects.toMatchObject({ code: "HTTP_ERROR", message: "Action non autorisée." });
  vi.stubGlobal("fetch", vi.fn(async () => json(500)));
  await expect(apiFetch("/courses")).rejects.toMatchObject({ message: "Le serveur a rencontré une erreur. Réessayez plus tard." });
});
it("reseau coupe : ApiError NETWORK_ERROR", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fail"); }));
  await expect(apiFetch("/courses")).rejects.toMatchObject({ status: 0, code: "NETWORK_ERROR" });
});
