import { afterEach, describe, expect, it, vi } from "vitest";
import { loginViaBff } from "@/lib/auth-client";
import {
  cancelEnrollment, courses, evaluations, getAttendance, getDashboard, getGrades, getMySessions, getProgress, getResults, getSchedule, saveAttendance, saveGrades,
} from "@/lib/services";
import { toNotification } from "@/lib/notifications-resource";
import { getProfile } from "@/lib/profile-resource";

type Call = { url: string; method: string; body?: string };
let calls: Call[] = [];
function api(routes: Record<string, unknown | ((call: Call) => unknown)>) {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const call = { url, method: init.method ?? "GET", body: init.body as string | undefined };
    calls.push(call);
    const key = Object.keys(routes).find((k) => url.startsWith(`/api/backend${k}`) || url === k);
    if (!key) return new Response(JSON.stringify({ error: { code: "NOT_FOUND", message: "?" } }), { status: 404 });
    const value = routes[key];
    const body = typeof value === "function" ? (value as (c: Call) => unknown)(call) : value;
    return body === null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(body), { status: 200 });
  }));
}
afterEach(() => vi.unstubAllGlobals());
const meta = { page: 1, pageSize: 100, total: 1, totalPages: 1 };

describe("tableau de bord", () => {
  it("formateur : trois indicateurs, a traiter, prochaines sessions avec inscrits", async () => {
    api({
      "/me/dashboard": {
        role: "TRAINER",
        totals: { weekSessions: 2, learners: 5, attendanceToRecord: 3 },
        alerts: { pendingGrades: 1 },
        upcomingSessions: [{ id: "s1", startsAt: "2026-12-15T09:00:00.000Z", location: "Salle B2", capacity: 20, enrolled: 12, course: { id: "c1", name: "Gestion de projet" }, trainer: { id: "t1", name: "S. Benali" } }],
      },
    });
    const d = await getDashboard();
    expect(d.stats).toEqual([
      { label: "Sessions cette semaine", value: "2" },
      { label: "Apprenants suivis", value: "5" },
      { label: "Présences à saisir", value: "3" },
    ]);
    expect(d.alerts.map((a) => a.text)).toEqual(["3 sessions terminées avec des présences à saisir", "1 évaluation avec des notes en attente"]);
    expect(d.sessions[0]).toMatchObject({ id: "s1", course: "Gestion de projet", trainer: "S. Benali", location: "Salle B2", capacity: 20, enrolled: 12 });
    expect(d.sessions[0].startsAt).toMatch(/\d{1,2}:\d{2}/);
  });
  it("formateur sans rien a traiter : message neutre", async () => {
    api({ "/me/dashboard": { role: "TRAINER", totals: { weekSessions: 0, learners: 0, attendanceToRecord: 0 }, alerts: { pendingGrades: 0 }, upcomingSessions: [] } });
    const d = await getDashboard();
    expect(d.alerts).toEqual([{ id: "ok", tone: "info", text: "Rien à traiter pour le moment." }]);
    expect(d.sessions).toEqual([]);
  });
  it("apprenant : indicateurs formates, tiret sans donnees, annonces, sessions sans inscrits", async () => {
    api({
      "/me/dashboard": {
        role: "LEARNER",
        totals: { courses: 2, attendanceRate: 94, average: 13.5 },
        announcements: [{ id: "n1", title: "Session déplacée", body: "Elle commence à 10 h.", createdAt: "2026-12-01T10:00:00Z" }],
        upcomingSessions: [{ id: "s1", startsAt: "2026-12-15T09:00:00.000Z", location: "Salle B2", capacity: 20, course: { id: "c1", name: "Marketing" }, trainer: null }],
      },
    });
    const d = await getDashboard();
    expect(d.stats).toEqual([
      { label: "Formations en cours", value: "2" },
      { label: "Taux de présence", value: "94 %" },
      { label: "Moyenne générale", value: "13,5 / 20" },
    ]);
    expect(d.alerts).toEqual([{ id: "n1", tone: "info", text: "Session déplacée", detail: "Elle commence à 10 h." }]);
    expect(d.sessions[0]).toMatchObject({ course: "Marketing", trainer: null });
    expect("enrolled" in d.sessions[0] && d.sessions[0].enrolled !== undefined).toBe(false);

    api({ "/me/dashboard": { role: "LEARNER", totals: { courses: 0, attendanceRate: null, average: null }, announcements: [], upcomingSessions: [] } });
    expect((await getDashboard()).stats.map((s) => s.value)).toEqual(["0", "—", "—"]);
  });
});

describe("espace apprenant", () => {
  it("progression : une ligne par formation avec la prochaine session formatee", async () => {
    api({
      "/me/progress": {
        data: [{
          courseId: "c1", course: "Gestion", courseStatus: "PUBLISHED", enrollmentId: "e1", enrollmentStatus: "CONFIRMED", trainer: { id: "t1", name: "S. Benali" },
          sessions: 4, sessionsDone: 2, progress: 50, recorded: 2, attendanceRate: 50, average: 16, nextSession: { id: "s9", startsAt: "2026-12-20T09:00:00.000Z", location: "Salle C3" },
        }, {
          courseId: "c2", course: "Compta", courseStatus: "ARCHIVED", enrollmentId: "e2", enrollmentStatus: "PENDING", trainer: null,
          sessions: 0, sessionsDone: 0, progress: 0, recorded: 0, attendanceRate: null, average: null, nextSession: null,
        }],
      },
    });
    const rows = await getProgress();
    expect(rows[0]).toMatchObject({ id: "c1", enrollmentId: "e1", name: "Gestion", trainer: "S. Benali", status: "published", enrollmentStatus: "confirmed", progress: 50, sessions: 4, sessionsDone: 2, attendanceRate: 50, average: 16 });
    expect(rows[0].nextSession).toMatch(/Salle C3/);
    expect(rows[1]).toMatchObject({ id: "c2", trainer: null, status: "archived", enrollmentStatus: "pending", nextSession: null, attendanceRate: null });
  });
  it("resultats : statuts API convertis, note nulle conservee", async () => {
    api({
      "/me/results": {
        data: [
          { evaluationId: "e1", title: "Controle", course: { id: "c1", name: "Gestion" }, maxScore: 20, score: 14, status: "VALIDATED" },
          { evaluationId: "e2", title: "Oral", course: { id: "c1", name: "Gestion" }, maxScore: 10, score: null, status: "PENDING" },
          { evaluationId: "e3", title: "Examen", course: { id: "c2", name: "Compta" }, maxScore: 20, score: 5, status: "FAILED" },
        ],
      },
    });
    expect(await getResults()).toEqual([
      { id: "e1", title: "Controle", course: "Gestion", score: 14, max: 20, status: "validated" },
      { id: "e2", title: "Oral", course: "Gestion", score: null, max: 10, status: "pending" },
      { id: "e3", title: "Examen", course: "Compta", score: 5, max: 20, status: "failed" },
    ]);
  });
  it("annulation d'inscription : POST /enrollments/:id/cancel", async () => {
    api({ "/enrollments/e1/cancel": { enrollment: { id: "e1" } } });
    await cancelEnrollment("e1");
    expect(calls).toEqual([{ url: "/api/backend/enrollments/e1/cancel", method: "POST", body: undefined }]);
  });
});

describe("formateur", () => {
  it("formations : formateur, inscrits et statut convertis ; pagination complete", async () => {
    const row = (id: string) => ({ id, name: `F${id}`, category: "Mgmt", description: null, objectives: null, prerequisites: null, modules: null, durationHours: 40, status: "PUBLISHED", updatedAt: "2026-10-02T00:00:00Z", trainer: { id: "t1", name: "S. Benali" }, enrolled: 7 });
    api({ "/courses": (c: Call) => (c.url.includes("page=2") ? { data: [row("2")], meta: { ...meta, totalPages: 2 } } : { data: [row("1")], meta: { ...meta, totalPages: 2 } }) });
    const list = await courses.list();
    expect(list.map((c) => c.id)).toEqual(["1", "2"]);
    expect(list[0]).toMatchObject({ trainer: "S. Benali", enrolled: 7, status: "published", durationHours: 40, category: "Mgmt" });
  });
  it("mes sessions : filtre trainerId envoye au serveur, dates et statut convertis", async () => {
    const past = new Date(Date.now() - 86_400_000);
    api({
      "/training-sessions": {
        data: [
          { id: "s1", startsAt: new Date(Date.now() + 86_400_000).toISOString(), endsAt: new Date(Date.now() + 90_000_000).toISOString(), location: "A1", capacity: 20, course: { id: "c1", name: "Gestion" }, trainer: { id: "t1", name: "S. Benali" } },
          { id: "s2", startsAt: past.toISOString(), endsAt: new Date(past.getTime() + 3_600_000).toISOString(), location: "A2", capacity: 10, course: { id: "c1", name: "Gestion" }, trainer: { id: "t1", name: "S. Benali" } },
        ],
        meta,
      },
    });
    const rows = await getMySessions("t1");
    expect(calls[0].url).toContain("trainerId=t1");
    expect(rows.map((r) => [r.id, r.status])).toEqual([["s1", "open"], ["s2", "ended"]]);
    expect(rows[0]).toMatchObject({ course: "Gestion", trainerId: "t1", capacity: 20, location: "A1" });
    expect(rows[0].time).toMatch(/\d{1,2}:\d{2}/);
  });
  it("emploi du temps : periode from/to envoyee, dates converties", async () => {
    api({ "/training-sessions": { data: [{ id: "s1", startsAt: "2026-12-14T09:00:00.000Z", endsAt: "2026-12-14T11:00:00.000Z", location: "A1", capacity: 5, course: { id: "c1", name: "Gestion" }, trainer: { id: "t1", name: "S. Benali" } }], meta } });
    const from = new Date("2026-12-14T00:00:00.000Z"); const to = new Date("2026-12-21T00:00:00.000Z");
    const rows = await getSchedule(from, to);
    expect(calls[0].url).toContain(`from=${encodeURIComponent(from.toISOString())}`);
    expect(calls[0].url).toContain(`to=${encodeURIComponent(to.toISOString())}`);
    expect(rows[0]).toMatchObject({ id: "s1", course: "Gestion", trainerId: "t1", location: "A1" });
    expect(rows[0].startsAt).toBeInstanceOf(Date);
  });
  it("presences : lecture (non enregistre = present non enregistre) et ecriture en majuscules", async () => {
    api({
      "/training-sessions/s1/attendance": (c: Call) => (c.method === "GET" ? { data: [{ studentId: "u1", name: "Amina", status: "LATE" }, { studentId: "u2", name: "Yacine", status: null }] } : { data: [] }),
    });
    const rows = await getAttendance("s1");
    expect(rows).toEqual([{ studentId: "u1", name: "Amina", status: "late", recorded: true }, { studentId: "u2", name: "Yacine", status: "present", recorded: false }]);
    await saveAttendance("s1", rows);
    expect(calls[1]).toMatchObject({ url: "/api/backend/training-sessions/s1/attendance", method: "PUT" });
    expect(JSON.parse(calls[1].body!)).toEqual({ records: [{ studentId: "u1", status: "LATE" }, { studentId: "u2", status: "PRESENT" }] });
  });
  it("evaluations et notes : resume, lecture des notes, ecriture des seules lignes fournies", async () => {
    api({
      "/evaluations/e1/grades": { data: [] },
      "/evaluations/e1": { evaluation: { id: "e1" }, grades: [{ studentId: "u1", name: "Amina", score: 12, status: "VALIDATED" }] },
      "/evaluations": { data: [{ id: "e1", title: "Controle", maxScore: 20, course: { id: "c1", name: "Gestion" }, gradesCount: 3, average: 12.5, validatedCount: 2 }], meta },
    });
    expect(await evaluations.list()).toEqual([{ id: "e1", title: "Controle", course: "Gestion", courseId: "c1", max: 20, scored: 3, average: 12.5, validated: 2 }]);
    expect(await getGrades("e1")).toEqual([{ studentId: "u1", name: "Amina", score: 12, status: "validated" }]);
    await saveGrades("e1", [{ studentId: "u1", score: 15, status: "failed" }]);
    const put = calls[calls.length - 1];
    expect(put.method).toBe("PUT");
    expect(JSON.parse(put.body!)).toEqual({ records: [{ studentId: "u1", score: 15, status: "FAILED" }] });
  });
});

describe("profil, notifications et connexion", () => {
  it("profil : roles convertis, telephone vide", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ user: { id: "1", name: "A", email: "a@b.c", role: "LEARNER", phone: null } }), { status: 200 })));
    expect(await getProfile()).toEqual({ id: "1", name: "A", email: "a@b.c", role: "learner", phone: "" });
  });
  it("notifications : date lisible, date invalide -> vide", () => {
    expect(toNotification({ id: "1", title: "t", body: "b", read: false, createdAt: "2026-12-01T10:00:00Z" }).date).toMatch(/2026/);
    expect(toNotification({ id: "1", title: "t", body: "b", read: false, createdAt: "zz" }).date).toBe("");
  });
  it("connexion : POST /api/auth/login sans client dans le corps ; messages d'erreur en francais", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })); vi.stubGlobal("fetch", f);
    await loginViaBff({ email: "a@b.co", password: "x" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/auth/login");
    expect(JSON.parse(init.body as string)).toEqual({ email: "a@b.co", password: "x" });
    const status = async (code: number, body: unknown = {}) => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status: code })));
      return loginViaBff({ email: "a@b.co", password: "x" }).catch((e: Error) => e.message);
    };
    expect(await status(401)).toBe("E-mail ou mot de passe incorrect.");
    expect(await status(403)).toBe("Ce compte n'a pas accès à l'espace formateur et apprenant.");
    expect(await status(403, { error: { code: "BFF_ORIGIN_NOT_ALLOWED" } })).toMatch(/WEB_ORIGIN/);
    expect(await status(429)).toBe("Trop de tentatives. Réessayez dans quelques instants.");
    expect(await status(502)).toBe("Le serveur est indisponible. Réessayez plus tard.");
  });
});
