import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import { getAttendanceRates, getSchedule, getSettings, saveSettings, sessions } from "@/lib/services";

// Appels reels des services vers le proxy /api/backend : aucune donnee de demonstration.
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let fetchMock: ReturnType<typeof vi.fn>;
const urls = () => fetchMock.mock.calls.map((c) => String((c as unknown as [string])[0]));
const init = (i: number) => fetchMock.mock.calls[i] as unknown as [string, RequestInit];

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const dto = (id: string, over: object = {}) => ({
  id, startsAt: "2026-10-14T09:00:00.000Z", endsAt: "2026-10-14T12:00:00.000Z", location: "Salle B2", capacity: 20,
  course: { id: "c1", name: "Gestion de projet" }, trainer: { id: "t1", name: "S. Benali" }, ...over,
});

describe("getSchedule", () => {
  it("interroge /training-sessions avec la periode ISO encodee, trie par debut", async () => {
    fetchMock.mockResolvedValue(json({ data: [dto("s1")], meta: { totalPages: 1 } }));
    const from = new Date("2026-10-11T22:00:00.000Z");
    const to = new Date("2026-10-18T22:00:00.000Z");
    const rows = await getSchedule(from, to);
    expect(urls()).toEqual([
      `/api/backend/training-sessions?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}&sort=startsAt&order=asc&pageSize=100&page=1`,
    ]);
    expect(init(0)[1].method ?? "GET").toBe("GET");
    expect(rows).toEqual([{
      id: "s1", course: "Gestion de projet", courseId: "c1", trainer: "S. Benali", trainerId: "t1", location: "Salle B2",
      startsAt: new Date("2026-10-14T09:00:00.000Z"), endsAt: new Date("2026-10-14T12:00:00.000Z"),
    }]);
  });

  it("une session sans formateur garde trainer et trainerId a null", async () => {
    fetchMock.mockResolvedValue(json({ data: [dto("s1", { trainer: null })], meta: { totalPages: 1 } }));
    const [row] = await getSchedule(new Date(0), new Date(86_400_000));
    expect(row.trainer).toBeNull();
    expect(row.trainerId).toBeNull();
  });

  it("parcourt toutes les pages", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ data: [dto("s1")], meta: { totalPages: 2 } }))
      .mockResolvedValueOnce(json({ data: [dto("s2")], meta: { totalPages: 2 } }));
    const rows = await getSchedule(new Date(0), new Date(86_400_000));
    expect(rows.map((r) => r.id)).toEqual(["s1", "s2"]);
    expect(urls()[1]).toContain("page=2");
  });

  it("propage l'erreur de l'API (403) sans donnee de remplacement", async () => {
    fetchMock.mockResolvedValue(json({ error: { code: "FORBIDDEN", message: "Acces refuse." } }, 403));
    await expect(getSchedule(new Date(0), new Date(1000))).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });
});

describe("getAttendanceRates", () => {
  it("convertit la reponse de /admin/reports/attendance", async () => {
    fetchMock.mockResolvedValue(json({ data: [
      { courseId: "c1", course: "Gestion de projet", status: "PUBLISHED", enrolled: 38, sessions: 4, recorded: 120, rate: 92 },
      { courseId: "c2", course: "Droit", status: "DRAFT", enrolled: 0, sessions: 0, recorded: 0, rate: null },
    ] }));
    const rows = await getAttendanceRates();
    expect(urls()).toEqual(["/api/backend/admin/reports/attendance"]);
    expect(rows).toEqual([
      { id: "c1", course: "Gestion de projet", status: "published", enrolled: 38, sessions: 4, recorded: 120, rate: 92 },
      { id: "c2", course: "Droit", status: "draft", enrolled: 0, sessions: 0, recorded: 0, rate: null },
    ]);
  });

  it("propage une erreur reseau", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(getAttendanceRates()).rejects.toBeInstanceOf(ApiError);
  });
});

describe("parametres", () => {
  const settings = { organization: "IFAG Formation", emailSessions: true, emailEnrollments: true, weeklyReport: false };

  it("getSettings lit /admin/settings", async () => {
    fetchMock.mockResolvedValue(json({ settings }));
    expect(await getSettings()).toEqual(settings);
    expect(urls()).toEqual(["/api/backend/admin/settings"]);
  });

  it("saveSettings envoie un PATCH JSON et renvoie les valeurs enregistrees par le serveur", async () => {
    fetchMock.mockResolvedValue(json({ settings: { ...settings, weeklyReport: true } }));
    const saved = await saveSettings({ weeklyReport: true });
    const [url, req] = init(0);
    expect(url).toBe("/api/backend/admin/settings");
    expect(req.method).toBe("PATCH");
    expect(req.body).toBe('{"weeklyReport":true}');
    expect(saved.weeklyReport).toBe(true);
  });

  it("saveSettings leve l'erreur de validation du serveur (400)", async () => {
    fetchMock.mockResolvedValue(json({ error: { code: "VALIDATION_ERROR", message: "Donnees invalides." } }, 400));
    await expect(saveSettings({ organization: "A" })).rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR" });
  });
});

describe("ressources existantes", () => {
  it("la ressource sessions passe toujours par l'API reelle", async () => {
    fetchMock.mockResolvedValue(json({ data: [dto("s1")], meta: { totalPages: 1 } }));
    const rows = await sessions.list();
    expect(urls()[0]).toBe("/api/backend/training-sessions?pageSize=100&page=1");
    expect(rows[0].course).toBe("Gestion de projet");
  });
});
