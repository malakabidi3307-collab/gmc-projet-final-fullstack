import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import { getProfile, changePassword } from "@/lib/profile-resource";
import { toNotification } from "@/lib/notifications-resource";
afterEach(() => vi.unstubAllGlobals());
it("chemins : proxy pour les ressources, route dediee pour /api/auth/", async () => {
  const f = vi.fn(async () => new Response(JSON.stringify({ user: { id: "1", name: "A", email: "a@b.c", role: "ADMIN", phone: null } }), { status: 200 })); vi.stubGlobal("fetch", f);
  await apiFetch("/notifications"); await apiFetch("/api/courses"); const p = await getProfile();
  expect(f.mock.calls.map((c) => (c as unknown as [string])[0])).toEqual(["/api/backend/notifications", "/api/backend/courses", "/api/auth/profile"]);
  expect(p).toEqual({ id: "1", name: "A", email: "a@b.c", role: "admin", phone: "" });
});
it("changePassword envoie currentPassword/newPassword", async () => {
  const f = vi.fn(async () => new Response(null, { status: 204 })); vi.stubGlobal("fetch", f);
  await changePassword({ current: "x", next: "y" });
  const c = f.mock.calls[0] as unknown as [string, RequestInit]; expect(c[0]).toBe("/api/auth/change-password"); expect(c[1].body).toBe('{"currentPassword":"x","newPassword":"y"}');
});
it("adaptateur : createdAt -> date, date invalide -> vide", () => {
  expect(toNotification({ id: "1", title: "t", body: "b", read: false, createdAt: "2026-12-01T10:00:00Z" }).date).toMatch(/2026/);
  expect(toNotification({ id: "1", title: "t", body: "b", read: false, createdAt: "zz" }).date).toBe("");
});
