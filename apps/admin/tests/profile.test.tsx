import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ProfileView } from "@/components/ifag/profile-view";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(cleanup);
const user = { id: "1", name: "Admin", email: "a@b.co", role: "ADMIN", phone: "0600" };
function stub(patchRes?: Response) {
  const calls: { m: string; u: string; b?: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, i: RequestInit = {}) => {
    calls.push({ m: i.method ?? "GET", u, b: i.body as string });
    if ((i.method ?? "GET") === "GET") return new Response(JSON.stringify({ user }), { status: 200 });
    return patchRes ?? new Response(JSON.stringify({ user: { ...user, phone: "0700" } }), { status: 200 });
  }));
  return calls;
}
it("precharge le telephone et n'envoie que le champ modifie", async () => {
  const calls = stub(); const u = userEvent.setup(); render(<ProfileView />);
  const phone = (await screen.findByLabelText("Téléphone")) as HTMLInputElement; expect(phone.value).toBe("0600");
  await u.clear(phone); await u.type(phone, "0700"); await u.click(screen.getByText("Enregistrer"));
  await screen.findByText("Profil enregistré.");
  expect(calls[1]).toEqual({ m: "PATCH", u: "/api/auth/profile", b: '{"phone":"0700"}' });
});
it("changer l'e-mail exige le mot de passe actuel et affiche EMAIL_TAKEN", async () => {
  const calls = stub(new Response(JSON.stringify({ error: { code: "EMAIL_TAKEN", message: "m" } }), { status: 409 }));
  const u = userEvent.setup(); render(<ProfileView />);
  const email = await screen.findByLabelText("Adresse e-mail"); await u.clear(email); await u.type(email, "n@b.co");
  await u.click(screen.getByText("Enregistrer")); await screen.findByText(/Saisissez votre mot de passe actuel/);
  expect(calls).toHaveLength(1);
  await u.type(screen.getByLabelText(/Mot de passe actuel \(requis/), "secret"); await u.click(screen.getByText("Enregistrer"));
  await screen.findByText("Cette adresse e-mail est déjà utilisée.");
  expect(JSON.parse(calls[1].b!)).toEqual({ email: "n@b.co", currentPassword: "secret" });
});
it("mot de passe : 12 caracteres minimum", async () => {
  const calls = stub(); const u = userEvent.setup(); render(<ProfileView />);
  await u.click(await screen.findByText("Changer le mot de passe"));
  await u.type(screen.getByLabelText("Mot de passe actuel"), "x"); await u.type(screen.getByLabelText("Nouveau mot de passe"), "court"); await u.type(screen.getByLabelText("Confirmation"), "court");
  await u.click(screen.getByText("Modifier")); expect((await screen.findByRole("alert")).textContent).toContain("au moins 12");
  expect(calls).toHaveLength(1);
});

it("changement de mot de passe reussi (204) : dialogue ferme, message affiche, aucune redirection vers /login", async () => {
  const assign = vi.fn(); vi.stubGlobal("location", { ...window.location, assign });
  const calls: { u: string; b?: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, i: RequestInit = {}) => {
    calls.push({ u, b: i.body as string });
    if ((i.method ?? "GET") === "GET") return new Response(JSON.stringify({ user }), { status: 200 });
    return new Response(null, { status: 204 });
  }));
  const u = userEvent.setup(); render(<ProfileView />);
  await u.click(await screen.findByText("Changer le mot de passe"));
  await u.type(screen.getByLabelText("Mot de passe actuel"), "ancien-mot-de-passe"); await u.type(screen.getByLabelText("Nouveau mot de passe"), "nouveau-mot-de-passe-1"); await u.type(screen.getByLabelText("Confirmation"), "nouveau-mot-de-passe-1");
  await u.click(screen.getByText("Modifier"));
  await screen.findByText("Mot de passe modifié.");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(calls.filter((c) => c.u === "/api/auth/change-password")).toHaveLength(1);
  expect(calls.some((c) => c.u === "/api/auth/refresh")).toBe(false);
  expect(assign).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
it("mot de passe actuel incorrect (400) : message affiche, l'utilisateur reste connecte", async () => {
  const assign = vi.fn(); vi.stubGlobal("location", { ...window.location, assign });
  vi.stubGlobal("fetch", vi.fn(async (_u: string, i: RequestInit = {}) =>
    (i.method ?? "GET") === "GET" ? new Response(JSON.stringify({ user }), { status: 200 }) : new Response(JSON.stringify({ error: { code: "INVALID_CURRENT_PASSWORD", message: "m" } }), { status: 400 })));
  const u = userEvent.setup(); render(<ProfileView />);
  await u.click(await screen.findByText("Changer le mot de passe"));
  await u.type(screen.getByLabelText("Mot de passe actuel"), "faux"); await u.type(screen.getByLabelText("Nouveau mot de passe"), "nouveau-mot-de-passe-1"); await u.type(screen.getByLabelText("Confirmation"), "nouveau-mot-de-passe-1");
  await u.click(screen.getByText("Modifier"));
  expect((await screen.findByRole("alert")).textContent).toBe("Mot de passe actuel incorrect.");
  expect(assign).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
