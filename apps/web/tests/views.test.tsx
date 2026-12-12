import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getDashboard: vi.fn(), getProgress: vi.fn(), getResults: vi.fn(), cancelEnrollment: vi.fn(), getMySessions: vi.fn(), getSchedule: vi.fn(),
  getAttendance: vi.fn(), saveAttendance: vi.fn(), getGrades: vi.fn(), saveGrades: vi.fn(), coursesList: vi.fn(), evaluationsList: vi.fn(),
  fetchNotifications: vi.fn(), setNotificationRead: vi.fn(), markAllNotificationsRead: vi.fn(), logout: vi.fn(), login: vi.fn(), push: vi.fn(),
}));
vi.mock("@/lib/services", () => ({
  getDashboard: m.getDashboard, getProgress: m.getProgress, getResults: m.getResults, cancelEnrollment: m.cancelEnrollment,
  getMySessions: m.getMySessions, getSchedule: m.getSchedule, getAttendance: m.getAttendance, saveAttendance: m.saveAttendance,
  getGrades: m.getGrades, saveGrades: m.saveGrades,
  courses: { list: m.coursesList }, evaluations: { list: m.evaluationsList },
}));
vi.mock("@/lib/notifications-resource", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/notifications-resource")>()),
  fetchNotifications: m.fetchNotifications, setNotificationRead: m.setNotificationRead, markAllNotificationsRead: m.markAllNotificationsRead,
}));
vi.mock("@/lib/auth-client", () => ({ logoutViaBff: m.logout, loginViaBff: m.login }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: m.push, refresh: vi.fn() }), usePathname: () => "/dashboard" }));

import { AppShell } from "@/components/ifag/app-shell";
import { AttendanceView } from "@/components/ifag/attendance-view";
import { DashboardView } from "@/components/ifag/dashboard-view";
import { EvaluationsView, ResultsView } from "@/components/ifag/evaluations-view";
import { FormationsPage, ProgressView } from "@/components/ifag/my-courses-view";
import { NotificationsView } from "@/components/ifag/notifications-view";
import { RoleProvider } from "@/components/ifag/role-context";
import { SessionsView } from "@/components/ifag/sessions-view";
import { WeekSchedule } from "@/components/ifag/week-schedule";
import LoginPage from "@/app/(auth)/login/page";
import { addDays, startOfWeek } from "@/lib/schedule";
import type { CurrentUser } from "@/types";

const TRAINER: CurrentUser = { id: "t1", name: "S. Benali", email: "s@b.co", role: "trainer" };
const LEARNER: CurrentUser = { id: "u1", name: "Amina Meziane", email: "a@b.co", role: "learner" };
const as = (user: CurrentUser, ui: ReactElement) => render(<RoleProvider user={user}>{ui}</RoleProvider>);
const hang = () => new Promise<never>(() => undefined);

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", { writable: true, value: (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, onchange: null, dispatchEvent: () => false }) });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const progressRow = (o: Partial<Record<string, unknown>> = {}) => ({
  id: "c1", enrollmentId: "e1", name: "Gestion de projet", trainer: "S. Benali", status: "published", enrollmentStatus: "confirmed",
  sessions: 4, sessionsDone: 2, progress: 50, attendanceRate: 50, average: 16, nextSession: "15 déc., 09:00 · Salle B2", ...o,
});

describe("tableau de bord", () => {
  it("formateur : indicateurs, a traiter et prochaines sessions avec inscrits ; la progression n'est pas chargee", async () => {
    m.getDashboard.mockResolvedValue({
      stats: [{ label: "Sessions cette semaine", value: "2" }, { label: "Apprenants suivis", value: "5" }, { label: "Présences à saisir", value: "3" }],
      alerts: [{ id: "attendance", tone: "warning", text: "3 sessions terminées avec des présences à saisir" }],
      sessions: [{ id: "s1", course: "Gestion de projet", trainer: "S. Benali", startsAt: "15 déc., 09:00", location: "Salle B2", capacity: 20, enrolled: 12 }],
    });
    as(TRAINER, <DashboardView />);
    expect(await screen.findByText("Bonjour S. Benali")).toBeTruthy();
    expect(screen.getByText("Espace formateur")).toBeTruthy();
    expect(screen.getByText("Apprenants suivis")).toBeTruthy();
    expect(screen.getByText("À traiter")).toBeTruthy();
    expect(screen.getByText(/3 sessions terminées/)).toBeTruthy();
    expect(screen.getByText("12 / 20 inscrits")).toBeTruthy();
    expect(m.getProgress).not.toHaveBeenCalled();
  });
  it("apprenant : progression, annonces et sessions sans nombre d'inscrits", async () => {
    m.getDashboard.mockResolvedValue({
      stats: [{ label: "Formations en cours", value: "1" }, { label: "Taux de présence", value: "94 %" }, { label: "Moyenne générale", value: "13,5 / 20" }],
      alerts: [{ id: "n1", tone: "info", text: "Session déplacée", detail: "Elle commence à 10 h." }],
      sessions: [{ id: "s1", course: "Marketing", trainer: null, startsAt: "15 déc., 09:00", location: "En ligne", capacity: 20 }],
    });
    m.getProgress.mockResolvedValue([progressRow()]);
    as(LEARNER, <DashboardView />);
    expect(await screen.findByText("Bonjour Amina Meziane")).toBeTruthy();
    expect(screen.getByText("Votre espace d’apprentissage")).toBeTruthy();
    expect(screen.getByText("13,5 / 20")).toBeTruthy();
    expect(screen.getByText("Annonces")).toBeTruthy();
    expect(screen.getByText("Session déplacée")).toBeTruthy();
    expect(screen.getByText(/Elle commence à 10 h\./)).toBeTruthy();
    expect((await screen.findByRole("progressbar", { name: "Progression Gestion de projet" })).getAttribute("aria-valuenow")).toBe("50");
    expect(screen.getByText("Non assigné")).toBeTruthy();
    expect(screen.queryByText(/inscrits$/)).toBeNull();
  });
  it("apprenant sans donnees : messages vides", async () => {
    m.getDashboard.mockResolvedValue({ stats: [{ label: "Formations en cours", value: "0" }], alerts: [], sessions: [] });
    m.getProgress.mockResolvedValue([]);
    as(LEARNER, <DashboardView />);
    expect(await screen.findByText("Aucune session à venir.")).toBeTruthy();
    expect(screen.getByText("Aucune annonce.")).toBeTruthy();
    expect(await screen.findByText("Aucune formation en cours.")).toBeTruthy();
  });
  it("chargement puis erreur avec nouvel essai", async () => {
    m.getDashboard.mockReturnValueOnce(hang());
    const { unmount } = as(TRAINER, <DashboardView />);
    expect(screen.getByRole("status", { name: "Chargement en cours" })).toBeTruthy();
    unmount();
    m.getDashboard.mockRejectedValueOnce(new Error("Le serveur est indisponible.")).mockResolvedValueOnce({ stats: [{ label: "Apprenants suivis", value: "5" }], alerts: [], sessions: [] });
    as(TRAINER, <DashboardView />);
    expect((await screen.findByRole("alert")).textContent).toContain("Le serveur est indisponible.");
    await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByText("Apprenants suivis")).toBeTruthy();
  });
});

describe("mes formations", () => {
  it("formateur : ses formations avec inscrits et statut ; liste vide", async () => {
    m.coursesList.mockResolvedValueOnce([{ id: "c1", name: "Gestion de projet", category: "Management", durationHours: 40, enrolled: 38, status: "published", trainer: "S. Benali", updatedAt: "" }]);
    const { unmount } = as(TRAINER, <FormationsPage />);
    expect(await screen.findByText("Gestion de projet")).toBeTruthy();
    expect(screen.getByText("Management · 40 h")).toBeTruthy();
    expect(screen.getByText("38 inscrit(s)")).toBeTruthy();
    expect(screen.getByText("Publiée")).toBeTruthy();
    unmount();
    m.coursesList.mockResolvedValueOnce([]);
    as(TRAINER, <FormationsPage />);
    expect(await screen.findByText("Aucune formation")).toBeTruthy();
  });
  it("apprenant : progression, prochaine session et statut d'inscription en attente", async () => {
    m.getProgress.mockResolvedValue([progressRow(), progressRow({ id: "c2", enrollmentId: "e2", name: "Compta", enrollmentStatus: "pending", nextSession: null, trainer: null })]);
    as(LEARNER, <FormationsPage />);
    expect(await screen.findByText("Formateur : S. Benali")).toBeTruthy();
    expect(screen.getByText(/50 % · Prochaine session : 15 déc\., 09:00/)).toBeTruthy();
    expect(screen.getByText("Inscription en attente de confirmation")).toBeTruthy();
    expect(screen.getByText(/Prochaine session : —/)).toBeTruthy();
    expect(m.coursesList).not.toHaveBeenCalled();
  });
  it("apprenant : annuler son inscription demande confirmation, appelle l'API puis recharge", async () => {
    m.getProgress.mockResolvedValueOnce([progressRow()]).mockResolvedValueOnce([]);
    m.cancelEnrollment.mockResolvedValue(undefined);
    as(LEARNER, <FormationsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Annuler mon inscription" }));
    expect(m.cancelEnrollment).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Annuler cette inscription ?")).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Annuler l’inscription" }));
    await waitFor(() => expect(m.cancelEnrollment).toHaveBeenCalledWith("e1"));
    expect(await screen.findByText("Aucune formation")).toBeTruthy();
    expect(m.getProgress).toHaveBeenCalledTimes(2);
  });
  it("apprenant : echec de l'annulation affiche l'erreur et garde la formation", async () => {
    m.getProgress.mockResolvedValue([progressRow()]);
    m.cancelEnrollment.mockRejectedValue(new Error("Action non autorisée."));
    as(LEARNER, <FormationsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Annuler mon inscription" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Annuler l’inscription" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Action non autorisée.");
    expect(screen.getByText("Gestion de projet")).toBeTruthy();
  });
  it("progression : barre, presence et moyenne par formation", async () => {
    m.getProgress.mockResolvedValue([progressRow(), progressRow({ id: "c2", name: "Compta", progress: 0, attendanceRate: null, average: null, enrollmentId: "e2" })]);
    as(LEARNER, <ProgressView />);
    expect(await screen.findByRole("progressbar", { name: "Progression Gestion de projet" })).toBeTruthy();
    expect(screen.getByText("Présence : 50 % · Moyenne : 16 / 20")).toBeTruthy();
    expect(screen.getByText("Présence : — · Moyenne : —")).toBeTruthy();
  });
});

describe("sessions du formateur", () => {
  const row = (o: Record<string, unknown>) => ({
    id: "s1", course: "Gestion de projet", courseId: "c1", trainer: "S. Benali", trainerId: "t1", start: "15/12/2026", end: "15/12/2026", time: "09:00–11:00",
    location: "Salle B2", capacity: 20, status: "open", startsAtIso: "2026-12-15T09:00:00Z", endsAtIso: "2026-12-15T11:00:00Z", ...o,
  });
  it("liste uniquement les sessions demandees pour ce formateur, filtre par recherche, sans action d'administration", async () => {
    m.getMySessions.mockResolvedValue([row({}), row({ id: "s2", course: "Marketing digital", status: "ended" })]);
    as(TRAINER, <SessionsView />);
    expect(await screen.findByText("Gestion de projet")).toBeTruthy();
    expect(m.getMySessions).toHaveBeenCalledWith("t1");
    expect(screen.getByText("Terminée")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Nouvelle session" })).toBeNull();
    await userEvent.type(screen.getByLabelText("Rechercher une session"), "zzz");
    expect(screen.getByText("Aucune session ne correspond à votre recherche.")).toBeTruthy();
  });
  it("erreur : message et nouvel essai", async () => {
    m.getMySessions.mockRejectedValueOnce(new Error("Le serveur est injoignable.")).mockResolvedValueOnce([]);
    as(TRAINER, <SessionsView />);
    expect((await screen.findByRole("alert")).textContent).toContain("Le serveur est injoignable.");
    await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByText("Aucune session ne correspond à votre recherche.")).toBeTruthy();
  });
});

describe("emploi du temps", () => {
  const monday = startOfWeek(new Date());
  const at = (day: number, hour: number) => { const d = addDays(monday, day); d.setHours(hour, 0, 0, 0); return d; };
  const session = (id: string, course: string, trainerId: string | null, hour: number) => ({
    id, course, courseId: "c", trainer: trainerId ? "Un formateur" : null, trainerId, location: "A1", startsAt: at(1, hour), endsAt: at(1, hour + 2),
  });
  it("formateur : « Mon emploi du temps », uniquement ses sessions", async () => {
    m.getSchedule.mockResolvedValue([session("s1", "Gestion", "t1", 9), session("s2", "Autre formateur", "t9", 14)]);
    as(TRAINER, <WeekSchedule />);
    expect(await screen.findByText("Mon emploi du temps")).toBeTruthy();
    expect(await screen.findByLabelText("Gestion, 09:00 à 11:00")).toBeTruthy();
    expect(screen.queryByLabelText(/Autre formateur/)).toBeNull();
    expect(screen.queryByLabelText("Filtrer par formateur")).toBeNull();
  });
  it("apprenant : « Mon planning », toutes les sessions de ses formations", async () => {
    m.getSchedule.mockResolvedValue([session("s1", "Gestion", "t1", 9), session("s2", "Compta", null, 14)]);
    as(LEARNER, <WeekSchedule />);
    expect(await screen.findByText("Mon planning")).toBeTruthy();
    expect(await screen.findByLabelText("Gestion, 09:00 à 11:00")).toBeTruthy();
    expect(screen.getByLabelText("Compta, 14:00 à 16:00")).toBeTruthy();
  });
  it("navigation : la semaine suivante recharge la periode, « Aujourd’hui » revient", async () => {
    m.getSchedule.mockResolvedValue([]);
    as(LEARNER, <WeekSchedule />);
    expect(await screen.findByText("Aucune session programmée cette semaine.")).toBeTruthy();
    const first = m.getSchedule.mock.calls[0][0] as Date;
    await userEvent.click(screen.getByRole("button", { name: "Semaine suivante" }));
    await waitFor(() => expect(m.getSchedule).toHaveBeenCalledTimes(2));
    expect((m.getSchedule.mock.calls[1][0] as Date).getTime()).toBe(addDays(first, 7).getTime());
    await userEvent.click(screen.getByRole("button", { name: "Aujourd’hui" }));
    await waitFor(() => expect(m.getSchedule).toHaveBeenCalledTimes(3));
    expect((m.getSchedule.mock.calls[2][0] as Date).getTime()).toBe(first.getTime());
  });
  it("erreur : message et nouvel essai", async () => {
    m.getSchedule.mockRejectedValueOnce(new Error("Le serveur est indisponible.")).mockResolvedValueOnce([]);
    as(LEARNER, <WeekSchedule />);
    expect((await screen.findByRole("alert")).textContent).toContain("indisponible");
    await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByText("Aucune session programmée cette semaine.")).toBeTruthy();
  });
});

describe("presences", () => {
  const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
  const sess = (id: string, course: string, startH: number) => ({ id, course, courseId: "c", trainer: "S. Benali", trainerId: "t1", start: "15/12/2026", end: "15/12/2026", time: "09:00–11:00", location: "A1", capacity: 20, status: "open", startsAtIso: hours(startH), endsAtIso: hours(startH + 2) });
  it("ne propose que les sessions deja commencees, la plus recente d'abord ; aucune session -> message", async () => {
    m.getMySessions.mockResolvedValue([sess("future", "Session future", 48), sess("old", "Session ancienne", -72), sess("recent", "Session recente", -1)]);
    m.getAttendance.mockResolvedValue([]);
    as(TRAINER, <AttendanceView />);
    await waitFor(() => expect(m.getAttendance).toHaveBeenCalledWith("recent"));
    expect(screen.getByLabelText("Session").textContent).toContain("Session recente");
    cleanup();
    m.getMySessions.mockResolvedValue([sess("future", "Session future", 48)]);
    as(TRAINER, <AttendanceView />);
    expect(await screen.findByText("Aucune session disponible")).toBeTruthy();
  });
  it("saisie : modification, confirmation, enregistrement des lignes, message de succes", async () => {
    m.getMySessions.mockResolvedValue([sess("recent", "Session recente", -1)]);
    m.getAttendance.mockResolvedValue([{ studentId: "u1", name: "Amina Meziane", status: "present", recorded: false }, { studentId: "u2", name: "Yacine Boudiaf", status: "present", recorded: true }]);
    m.saveAttendance.mockResolvedValue(undefined);
    as(TRAINER, <AttendanceView />);
    const group = await screen.findByRole("group", { name: "Présence de Yacine Boudiaf" });
    await userEvent.click(within(group).getByRole("button", { name: "Absent" }));
    expect(screen.getByText("2 modification(s) non validée(s)")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Valider les présences" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Valider" }));
    await waitFor(() => expect(m.saveAttendance).toHaveBeenCalledTimes(1));
    expect(m.saveAttendance.mock.calls[0][0]).toBe("recent");
    expect(m.saveAttendance.mock.calls[0][1].map((r: { studentId: string; status: string }) => [r.studentId, r.status])).toEqual([["u1", "present"], ["u2", "absent"]]);
    expect(await screen.findByText("Présences enregistrées.")).toBeTruthy();
  });
  it("echec de l'enregistrement : message d'erreur et modifications conservees", async () => {
    m.getMySessions.mockResolvedValue([sess("recent", "Session recente", -1)]);
    m.getAttendance.mockResolvedValue([{ studentId: "u1", name: "Amina Meziane", status: "present", recorded: true }]);
    m.saveAttendance.mockRejectedValue(new Error("Action non autorisée."));
    as(TRAINER, <AttendanceView />);
    await userEvent.click(within(await screen.findByRole("group", { name: "Présence de Amina Meziane" })).getByRole("button", { name: "En retard" }));
    await userEvent.click(screen.getByRole("button", { name: "Valider les présences" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Valider" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Action non autorisée.");
    expect(screen.getByText("1 modification(s) non validée(s)")).toBeTruthy();
  });
});

describe("evaluations et resultats", () => {
  it("formateur : evaluations de ses formations et saisie des notes", async () => {
    m.evaluationsList.mockResolvedValue([{ id: "e1", title: "Controle", course: "Gestion", courseId: "c1", max: 20, scored: 3, average: 12.5, validated: 2 }]);
    m.getGrades.mockResolvedValue([{ studentId: "u1", name: "Amina Meziane", score: null, status: "pending" }]);
    m.saveGrades.mockResolvedValue(undefined);
    as(TRAINER, <EvaluationsView />);
    expect(await screen.findByText("Controle")).toBeTruthy();
    expect(screen.getByText("12,5 / 20")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Saisir les notes" }));
    const dialog = await screen.findByRole("dialog");
    const input = await within(dialog).findByLabelText("Note de Amina Meziane");
    await userEvent.type(input, "15");
    await userEvent.click(within(dialog).getByRole("button", { name: "Enregistrer (1)" }));
    await waitFor(() => expect(m.saveGrades).toHaveBeenCalledWith("e1", [{ studentId: "u1", score: 15, status: "pending" }]));
    await waitFor(() => expect(m.evaluationsList).toHaveBeenCalledTimes(2));
  });
  it("formateur : note hors bareme refusee sans appel API", async () => {
    m.evaluationsList.mockResolvedValue([{ id: "e1", title: "Controle", course: "Gestion", courseId: "c1", max: 20, scored: 0, average: null, validated: 0 }]);
    m.getGrades.mockResolvedValue([{ studentId: "u1", name: "Amina Meziane", score: null, status: "pending" }]);
    as(TRAINER, <EvaluationsView />);
    await userEvent.click(await screen.findByRole("button", { name: "Saisir les notes" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(await within(dialog).findByLabelText("Note de Amina Meziane"), "25");
    await userEvent.click(within(dialog).getByRole("button", { name: "Enregistrer (1)" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("entre 0 et 20");
    expect(m.saveGrades).not.toHaveBeenCalled();
  });
  it("apprenant : resultats, moyenne sur 20 des notes finales, validees, recherche", async () => {
    m.getResults.mockResolvedValue([
      { id: "e1", title: "Controle", course: "Gestion", score: 14, max: 20, status: "validated" },
      { id: "e2", title: "Oral", course: "Gestion", score: null, max: 10, status: "pending" },
      { id: "e3", title: "Examen", course: "Compta", score: 5, max: 20, status: "failed" },
    ]);
    as(LEARNER, <ResultsView />);
    expect(await screen.findByText("Mes résultats")).toBeTruthy();
    expect(screen.getByText("9,5 / 20")).toBeTruthy();
    expect(screen.getByText("1 / 3")).toBeTruthy();
    expect(screen.getByText("14 / 20")).toBeTruthy();
    expect(screen.getByText("Non validée")).toBeTruthy();
    expect(screen.getByText("En attente")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Rechercher une évaluation"), "oral");
    expect(screen.queryByText("Examen")).toBeNull();
    expect(screen.getByText("Oral")).toBeTruthy();
  });
  it("apprenant sans resultat : etat vide, moyenne indisponible", async () => {
    m.getResults.mockResolvedValue([]);
    as(LEARNER, <ResultsView />);
    expect(await screen.findByText("Aucun résultat")).toBeTruthy();
    expect(screen.getByText("— / 20")).toBeTruthy();
  });
});

describe("notifications", () => {
  const page = (items: { id: string; title: string; body: string; read: boolean; date: string }[], unread: number, totalPages = 1) =>
    ({ items, meta: { page: 1, pageSize: 20, total: items.length, totalPages, unread } });
  const n = (id: string, read: boolean) => ({ id, title: `Titre ${id}`, body: `Corps ${id}`, read, date: "01 déc. 2026" });
  it("liste, compteur serveur, marquage individuel puis global", async () => {
    m.fetchNotifications.mockResolvedValue(page([n("n1", false), n("n2", true)], 1));
    m.setNotificationRead.mockResolvedValue(n("n1", true));
    m.markAllNotificationsRead.mockResolvedValue(1);
    as(LEARNER, <NotificationsView />);
    expect(await screen.findByText("1 non lue(s)")).toBeTruthy();
    expect(screen.getByText("Titre n2")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Marquer comme lu" }));
    await waitFor(() => expect(m.setNotificationRead).toHaveBeenCalledWith("n1", true));
    expect(await screen.findByText("0 non lue(s)")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Tout marquer comme lu" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("tout marquer comme lu : un seul appel", async () => {
    m.fetchNotifications.mockResolvedValue(page([n("n1", false), n("n3", false)], 2));
    m.markAllNotificationsRead.mockResolvedValue(2);
    as(TRAINER, <NotificationsView />);
    await userEvent.click(await screen.findByRole("button", { name: "Tout marquer comme lu" }));
    await waitFor(() => expect(m.markAllNotificationsRead).toHaveBeenCalledTimes(1));
    expect(m.setNotificationRead).not.toHaveBeenCalled();
  });
  it("filtre « Non lues », etat vide et erreur avec nouvel essai", async () => {
    m.fetchNotifications.mockResolvedValue(page([], 0));
    as(LEARNER, <NotificationsView />);
    expect(await screen.findByText("Aucune notification")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Non lues" }));
    expect(await screen.findByText("Aucune notification non lue")).toBeTruthy();
    expect(m.fetchNotifications).toHaveBeenLastCalledWith(expect.objectContaining({ filter: "unread" }));
    cleanup();
    m.fetchNotifications.mockRejectedValueOnce(new Error("Le serveur est indisponible.")).mockResolvedValueOnce(page([n("n1", true)], 0));
    as(LEARNER, <NotificationsView />);
    expect((await screen.findByRole("alert")).textContent).toContain("indisponible");
    await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByText("Titre n1")).toBeTruthy();
  });
});

describe("coque, connexion et absence de donnees de demonstration", () => {
  it("formateur : navigation formateur, nom, deconnexion ; aucun selecteur de role de demonstration", async () => {
    as(TRAINER, <AppShell><p>Contenu</p></AppShell>);
    expect(screen.getByText("Contenu")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Présences" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Mon emploi du temps" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Ma progression" })).toBeNull();
    expect(screen.queryByLabelText(/démonstration/i)).toBeNull();
    expect(screen.queryByText(/Démo/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Déconnexion/ }));
    expect(m.logout).toHaveBeenCalledTimes(1);
  });
  it("apprenant : navigation apprenant", () => {
    as(LEARNER, <AppShell><p>Contenu</p></AppShell>);
    expect(screen.getByRole("link", { name: "Ma progression" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Mon planning" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Présences" })).toBeNull();
    expect(screen.getByText("Amina Meziane")).toBeTruthy();
  });
  it("connexion : appelle le BFF puis ouvre le tableau de bord ; erreur du serveur affichee", async () => {
    m.login.mockResolvedValueOnce(undefined);
    render(<LoginPage />);
    await userEvent.type(screen.getByLabelText("Adresse e-mail"), "a@b.co");
    await userEvent.type(screen.getByLabelText("Mot de passe"), "secret");
    await userEvent.click(screen.getByRole("button", { name: "Se connecter" }));
    await waitFor(() => expect(m.login).toHaveBeenCalledWith({ email: "a@b.co", password: "secret" }));
    expect(m.push).toHaveBeenCalledWith("/dashboard");
    cleanup();
    m.login.mockRejectedValueOnce(new Error("Trop de tentatives. Réessayez dans quelques instants."));
    render(<LoginPage />);
    await userEvent.type(screen.getByLabelText("Adresse e-mail"), "a@b.co");
    await userEvent.type(screen.getByLabelText("Mot de passe"), "x");
    await userEvent.click(screen.getByRole("button", { name: "Se connecter" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Trop de tentatives");
  });
});
