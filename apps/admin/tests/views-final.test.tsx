import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScheduleSession } from "@/lib/schedule";
import { addDays, startOfWeek } from "@/lib/schedule";

vi.mock("next/link", () => ({ default: ({ children, ...p }: { children: React.ReactNode; href: string }) => <a {...p}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/" }));

const services = vi.hoisted(() => ({
  getSchedule: vi.fn(),
  getAttendanceRates: vi.fn(),
  getDashboard: vi.fn(),
  getSettings: vi.fn(),
  saveSettings: vi.fn(),
}));
vi.mock("@/lib/services", () => services);

import { ReportsView } from "@/components/ifag/reports-view";
import { SettingsView } from "@/components/ifag/settings-view";
import { WeekSchedule } from "@/components/ifag/week-schedule";

afterEach(cleanup);

// Independant de l'implementation du bouton / de la case a cocher (attribut disabled ou aria-disabled ; role=checkbox).
const isDisabled = (el: HTMLElement) => (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true" || el.hasAttribute("data-disabled");
const checkboxOf = (label: RegExp) => within(screen.getByText(label).closest("label") as HTMLElement).getByRole("checkbox");
beforeEach(() => vi.clearAllMocks());

const thisMonday = () => startOfWeek(new Date());
const sess = (id: string, dayOffset: number, h: number, over: Partial<ScheduleSession> = {}): ScheduleSession => {
  const day = addDays(thisMonday(), dayOffset);
  return {
    id, course: `Formation ${id}`, courseId: `c-${id}`, trainer: "S. Benali", trainerId: "t1", location: "Salle B2",
    startsAt: new Date(day.getFullYear(), day.getMonth(), day.getDate(), h), endsAt: new Date(day.getFullYear(), day.getMonth(), day.getDate(), h + 2), ...over,
  };
};

describe("emploi du temps", () => {
  it("charge la semaine courante depuis l'API et affiche les sessions reelles", async () => {
    services.getSchedule.mockResolvedValue([sess("A", 1, 9), sess("B", 3, 14, { trainer: "K. Merabet", trainerId: "t2" })]);
    render(<WeekSchedule />);
    expect(await screen.findByLabelText(/Formation A, 09:00 à 11:00/)).toBeTruthy();
    expect(screen.getByLabelText(/Formation B, 14:00 à 16:00/)).toBeTruthy();
    const [from, to] = services.getSchedule.mock.calls[0] as [Date, Date];
    expect(from.getTime()).toBe(thisMonday().getTime());
    expect(to.getTime()).toBe(addDays(thisMonday(), 7).getTime());
    expect(screen.queryByText(/démonstration/i)).toBeNull();
  });

  it("la navigation recharge la semaine suivante, precedente, puis revient a aujourd'hui", async () => {
    services.getSchedule.mockResolvedValue([]);
    const user = userEvent.setup();
    render(<WeekSchedule />);
    await screen.findByText(/Aucune session programmée/);
    await user.click(screen.getByRole("button", { name: "Semaine suivante" }));
    await waitFor(() => expect(services.getSchedule).toHaveBeenCalledTimes(2));
    expect((services.getSchedule.mock.calls[1] as [Date])[0].getTime()).toBe(addDays(thisMonday(), 7).getTime());
    await user.click(screen.getByRole("button", { name: "Semaine précédente" }));
    await user.click(screen.getByRole("button", { name: "Semaine précédente" }));
    await waitFor(() => expect(services.getSchedule).toHaveBeenCalledTimes(4));
    expect((services.getSchedule.mock.calls[3] as [Date])[0].getTime()).toBe(addDays(thisMonday(), -7).getTime());
    await user.click(screen.getByRole("button", { name: "Aujourd’hui" }));
    await waitFor(() => expect(services.getSchedule).toHaveBeenCalledTimes(5));
    expect((services.getSchedule.mock.calls[4] as [Date])[0].getTime()).toBe(thisMonday().getTime());
  });

  it("aucune session : message explicite, pas de fausse donnee", async () => {
    services.getSchedule.mockResolvedValue([]);
    render(<WeekSchedule />);
    expect(await screen.findByText(/Aucune session programmée cette semaine/)).toBeTruthy();
    expect(screen.queryAllByRole("article")).toHaveLength(0);
  });

  it("erreur de l'API : message et bouton Réessayer qui relance la requete", async () => {
    services.getSchedule.mockRejectedValueOnce(new Error("Le serveur est injoignable.")).mockResolvedValue([sess("A", 0, 9)]);
    const user = userEvent.setup();
    render(<WeekSchedule />);
    expect(await screen.findByText("Le serveur est injoignable.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByLabelText(/Formation A/)).toBeTruthy();
  });

  it("une session le week-end fait apparaitre samedi et dimanche", async () => {
    services.getSchedule.mockResolvedValue([sess("W", 5, 10)]);
    render(<WeekSchedule />);
    await screen.findByLabelText(/Formation W/);
    expect(screen.getByText(/^Sam\./)).toBeTruthy();
    expect(screen.getByText(/^Dim\./)).toBeTruthy();
  });

  it("une session sans formateur l'indique", async () => {
    services.getSchedule.mockResolvedValue([sess("N", 2, 9, { trainer: null, trainerId: null })]);
    render(<WeekSchedule />);
    const card = await screen.findByLabelText(/Formation N/);
    expect(within(card).getByText("Sans formateur")).toBeTruthy();
  });

  it("deux sessions simultanees sont placees cote a cote dans le meme jour", async () => {
    services.getSchedule.mockResolvedValue([sess("A", 1, 9), sess("B", 1, 10)]);
    render(<WeekSchedule />);
    await screen.findByLabelText(/Formation A/);
    const day = screen.getByTestId("day-1");
    expect(within(day).getAllByRole("article")).toHaveLength(2);
    const [a, b] = within(day).getAllByRole("article");
    expect(a.style.width).toContain("50%");
    expect(b.style.left).toContain("50%");
  });
});

describe("rapports", () => {
  const dashboard = {
    stats: [{ label: "Apprenants", value: "12" }], sessions: [], alerts: [], months: ["oct."], enrollments: [3],
  };

  it("affiche les taux reels, avec un tiret quand aucune presence n'est enregistree", async () => {
    services.getDashboard.mockResolvedValue(dashboard);
    services.getAttendanceRates.mockResolvedValue([
      { id: "c1", course: "Gestion de projet", status: "published", enrolled: 38, sessions: 4, recorded: 120, rate: 92 },
      { id: "c2", course: "Droit du travail", status: "draft", enrolled: 0, sessions: 0, recorded: 0, rate: null },
    ]);
    render(<ReportsView />);
    const row1 = (await screen.findByText("Gestion de projet")).closest("tr") as HTMLElement;
    expect(within(row1).getByText("92 %")).toBeTruthy();
    expect(within(row1).getByText("38")).toBeTruthy();
    const row2 = screen.getByText("Droit du travail").closest("tr") as HTMLElement;
    expect(within(row2).getByText("—")).toBeTruthy();
  });

  it("aucune formation : ligne explicite", async () => {
    services.getDashboard.mockResolvedValue(dashboard);
    services.getAttendanceRates.mockResolvedValue([]);
    render(<ReportsView />);
    expect(await screen.findByText("Aucune formation.")).toBeTruthy();
  });

  it("erreur d'un des deux appels : message et reessai", async () => {
    services.getDashboard.mockResolvedValue(dashboard);
    services.getAttendanceRates.mockRejectedValueOnce(new Error("Action non autorisée.")).mockResolvedValue([]);
    const user = userEvent.setup();
    render(<ReportsView />);
    expect(await screen.findByText("Action non autorisée.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByText("Aucune formation.")).toBeTruthy();
  });
});

describe("parametres", () => {
  const base = { organization: "IFAG Formation", emailSessions: true, emailEnrollments: true, weeklyReport: false };

  it("charge les valeurs enregistrees (et non des valeurs codees en dur)", async () => {
    services.getSettings.mockResolvedValue({ ...base, organization: "Institut Alpha", weeklyReport: true });
    render(<SettingsView />);
    expect(((await screen.findByLabelText("Nom de l’organisme")) as HTMLInputElement).value).toBe("Institut Alpha");
    expect(checkboxOf(/Rapport hebdomadaire/).getAttribute("aria-checked")).toBe("true");
  });

  it("Enregistrer est desactive tant que rien n'a change, puis n'envoie que les champs modifies", async () => {
    services.getSettings.mockResolvedValue(base);
    services.saveSettings.mockResolvedValue({ ...base, organization: "Institut Alpha" });
    const user = userEvent.setup();
    render(<SettingsView />);
    const input = (await screen.findByLabelText("Nom de l’organisme")) as HTMLInputElement;
    const save = screen.getByRole("button", { name: "Enregistrer" });
    expect(isDisabled(save)).toBe(true);
    await user.clear(input);
    await user.type(input, "  Institut Alpha ");
    expect(isDisabled(save)).toBe(false);
    await user.click(save);
    await waitFor(() => expect(services.saveSettings).toHaveBeenCalledWith({ organization: "Institut Alpha" }));
    expect(await screen.findByText("Paramètres enregistrés.")).toBeTruthy();
    expect(input.value).toBe("Institut Alpha");
    expect(isDisabled(screen.getByRole("button", { name: "Enregistrer" }))).toBe(true);
  });

  it("une case cochee est envoyee sous son nom", async () => {
    services.getSettings.mockResolvedValue(base);
    services.saveSettings.mockResolvedValue({ ...base, weeklyReport: true });
    const user = userEvent.setup();
    render(<SettingsView />);
    await screen.findByText(/Rapport hebdomadaire/);
    await user.click(checkboxOf(/Rapport hebdomadaire/));
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(services.saveSettings).toHaveBeenCalledWith({ weeklyReport: true }));
  });

  it("nom trop court : message, bouton desactive, aucun appel", async () => {
    services.getSettings.mockResolvedValue(base);
    const user = userEvent.setup();
    render(<SettingsView />);
    const input = await screen.findByLabelText("Nom de l’organisme");
    await user.clear(input);
    await user.type(input, "A");
    expect(screen.getByText(/entre 2 et 120 caractères/)).toBeTruthy();
    expect(isDisabled(screen.getByRole("button", { name: "Enregistrer" }))).toBe(true);
    expect(services.saveSettings).not.toHaveBeenCalled();
  });

  it("echec de l'enregistrement : le message du serveur est affiche et la saisie est conservee", async () => {
    services.getSettings.mockResolvedValue(base);
    services.saveSettings.mockRejectedValue(new Error("Action non autorisée."));
    const user = userEvent.setup();
    render(<SettingsView />);
    await screen.findByText(/Rapport hebdomadaire/);
    await user.click(checkboxOf(/Rapport hebdomadaire/));
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("Action non autorisée.")).toBeTruthy();
    expect(screen.queryByText("Paramètres enregistrés.")).toBeNull();
    expect(checkboxOf(/Rapport hebdomadaire/).getAttribute("aria-checked")).toBe("true");
  });

  it("erreur de chargement : message et reessai, aucune valeur par defaut inventee", async () => {
    services.getSettings.mockRejectedValueOnce(new Error("Le serveur est injoignable.")).mockResolvedValue(base);
    const user = userEvent.setup();
    render(<SettingsView />);
    expect(await screen.findByText("Le serveur est injoignable.")).toBeTruthy();
    expect(screen.queryByLabelText("Nom de l’organisme")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByLabelText("Nom de l’organisme")).toBeTruthy();
  });

  it("precise que l'envoi d'e-mails n'est pas encore active", async () => {
    services.getSettings.mockResolvedValue(base);
    render(<SettingsView />);
    expect(await screen.findByText(/envoi d’e-mails n’est pas encore activé/)).toBeTruthy();
    fireEvent.click(document.body);
  });
});
