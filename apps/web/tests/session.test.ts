import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Garde serveur du Web : getWebUser lit /api/auth/me avec le cookie Web ; requireWebUser et requireWebRole redirigent.
const state = vi.hoisted(() => ({ cookie: "" as string, restored: false }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: state.cookie }),
  cookies: async () => ({ get: (name: string) => (name === "ifag_web_restored" && state.restored ? { name, value: "1" } : undefined) }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));

import { requireWebRole, requireWebUser } from "@/lib/server/session";

function me(status: number, role: string) {
  vi.stubGlobal("fetch", vi.fn(async () =>
    new Response(JSON.stringify({ user: { id: "u1", name: "Nom", email: "n@b.co", role } }), { status, headers: { "Content-Type": "application/json" } })));
}
beforeEach(() => { state.cookie = "ifag_web_session=TOK; ifag_admin_session=ADM"; state.restored = false; });
afterEach(() => vi.unstubAllGlobals());

describe("garde serveur Web", () => {
  it("formateur et apprenant : utilisateur renvoye avec le role en minuscules", async () => {
    me(200, "TRAINER");
    expect(await requireWebUser()).toEqual({ id: "u1", name: "Nom", email: "n@b.co", role: "trainer" });
    me(200, "LEARNER");
    expect((await requireWebUser()).role).toBe("learner");
  });
  it("lit /api/auth/me avec le seul cookie de session Web", async () => {
    me(200, "TRAINER");
    await requireWebUser();
    const call = (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0];
    expect(call[0]).toBe("http://localhost:4000/api/auth/me");
    expect((call[1].headers as Record<string, string>).Cookie).toBe("ifag_web_session=TOK");
  });
  it("un administrateur n'entre jamais dans l'application Web", async () => {
    me(200, "ADMIN");
    await expect(requireWebUser()).rejects.toThrow("REDIRECT:/api/auth/restore");
  });
  it("sans cookie de session : tentative de restauration, sans appel a Express", async () => {
    state.cookie = "ifag_admin_session=ADM";
    vi.stubGlobal("fetch", vi.fn());
    await expect(requireWebUser()).rejects.toThrow("REDIRECT:/api/auth/restore");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("session expiree (401) : restauration ; deja tentee : /login", async () => {
    me(401, "TRAINER");
    await expect(requireWebUser()).rejects.toThrow("REDIRECT:/api/auth/restore");
    state.restored = true;
    await expect(requireWebUser()).rejects.toThrow("REDIRECT:/login");
  });
  it("Express injoignable : traite comme une session absente", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    await expect(requireWebUser()).rejects.toThrow("REDIRECT:/api/auth/restore");
  });
  it("requireWebRole : role autorise -> utilisateur ; autre role -> /dashboard", async () => {
    me(200, "TRAINER");
    expect((await requireWebRole("trainer")).role).toBe("trainer");
    me(200, "LEARNER");
    await expect(requireWebRole("trainer")).rejects.toThrow("REDIRECT:/dashboard");
    await expect(requireWebRole("learner", "trainer")).resolves.toMatchObject({ role: "learner" });
  });
});
