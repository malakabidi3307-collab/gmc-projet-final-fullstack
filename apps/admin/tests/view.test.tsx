import { render, screen, waitFor, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationsProvider } from "@/components/ifag/notifications-context";
import { NotificationBell } from "@/components/ifag/notification-bell";
import { NotificationsView } from "@/components/ifag/notifications-view";

vi.mock("next/link", () => ({ default: ({ children, ...p }: { children: React.ReactNode; href: string }) => <a {...p}>{children}</a> }));

type N = { id: string; title: string; body: string; read: boolean; createdAt: string };
let db: N[]; let calls: { method: string; url: string; body?: string }[]; let failNext: string | null;
const mk = (i: number, read = false): N => ({ id: `n${i}`, title: `T${i}`, body: `B${i}`, read, createdAt: "2026-12-01T10:00:00.000Z" });

function handler(url: string, init: RequestInit = {}) {
  const u = new URL(url, "http://x"); const method = init.method ?? "GET";
  calls.push({ method, url: u.pathname + u.search, body: init.body as string });
  const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
  if (failNext && method !== "GET") { const m = failNext; failNext = null; return json(500, { error: { code: "X", message: m } }); }
  if (u.pathname === "/api/backend/notifications" && method === "GET") {
    const page = +(u.searchParams.get("page") ?? 1), size = +(u.searchParams.get("pageSize") ?? 50), r = u.searchParams.get("read");
    const f = db.filter((n) => (r === null ? true : String(n.read) === r));
    return json(200, { data: f.slice((page - 1) * size, page * size), meta: { page, pageSize: size, total: f.length, totalPages: Math.ceil(f.length / size), unread: db.filter((n) => !n.read).length } });
  }
  if (u.pathname === "/api/backend/notifications/read-all") { const c = db.filter((n) => !n.read).length; db.forEach((n) => (n.read = true)); return json(200, { updated: c }); }
  const m = u.pathname.match(/notifications\/(.+)$/);
  if (m && method === "PATCH") { const n = db.find((x) => x.id === m[1])!; n.read = JSON.parse(init.body as string).read; return json(200, { notification: n }); }
  return json(404, {});
}
beforeEach(() => { calls = []; failNext = null; db = [mk(1), mk(2), mk(3, true)]; vi.stubGlobal("fetch", vi.fn(async (u: string, i?: RequestInit) => { await new Promise((r) => setTimeout(r, 10)); return handler(u, i); })); });
afterEach(cleanup);
const ui = () => render(<NotificationsProvider><NotificationBell /><NotificationsView /></NotificationsProvider>);

describe("NotificationsView", () => {
  it("charge depuis l'API, formate la date, affiche le compteur global et le badge", async () => {
    ui();
    expect(await screen.findByText("T1")).toBeTruthy();
    expect(screen.getByText("2 non lue(s)")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("notification-badge").textContent).toBe("2"));
    expect(screen.getAllByText(/2026/).length).toBeGreaterThan(0);
  });
  it("marque une notification : un seul PATCH meme en double clic, badge decremente", async () => {
    const user = userEvent.setup(); ui(); await screen.findByText("T1");
    const btn = screen.getAllByText("Marquer comme lu")[0];
    await Promise.all([user.click(btn), user.click(btn)]);
    await waitFor(() => expect(screen.getByText("1 non lue(s)")).toBeTruthy());
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1);
    expect(calls.find((c) => c.method === "PATCH")!.body).toBe('{"read":true}');
    expect(screen.getByTestId("notification-badge").textContent).toBe("1");
  });
  it("tout marquer comme lu : un seul POST read-all, aucun PATCH", async () => {
    const user = userEvent.setup(); ui(); await screen.findByText("T1");
    await user.click(screen.getByText("Tout marquer comme lu"));
    await waitFor(() => expect(screen.getByText("0 non lue(s)")).toBeTruthy());
    expect(calls.filter((c) => c.url.endsWith("/read-all"))).toHaveLength(1);
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    expect(screen.queryByTestId("notification-badge")).toBeNull();
  });
  it("affiche l'erreur d'une mutation et garde l'etat", async () => {
    const user = userEvent.setup(); ui(); await screen.findByText("T1"); failNext = "boom";
    await user.click(screen.getAllByText("Marquer comme lu")[0]);
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    expect(screen.getByText("2 non lue(s)")).toBeTruthy();
  });
  it("liste vide et erreur de chargement", async () => {
    db = []; ui(); expect(await screen.findByText("Aucune notification")).toBeTruthy(); cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "E", message: "KO serveur" } }), { status: 500 })));
    ui(); expect(await screen.findByText("KO serveur")).toBeTruthy();
  });
  it("pagine et filtre les non lues", async () => {
    const user = userEvent.setup(); db = Array.from({ length: 45 }, (_, i) => mk(i + 1, i % 2 === 0));
    ui(); await screen.findByText("T1");
    expect(screen.getByText("Page 1 sur 3")).toBeTruthy();
    await user.click(screen.getByText("Suivant"));
    await screen.findByText("Page 2 sur 3");
    expect(calls.some((c) => c.url.includes("page=2"))).toBe(true);
    await user.click(screen.getByText("Non lues"));
    await waitFor(() => expect(calls.some((c) => c.url.includes("read=false"))).toBe(true));
  });
});
