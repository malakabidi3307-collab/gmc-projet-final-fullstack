import { describe, expect, it } from "vitest";
import { NOTIFICATION_TITLES as T } from "../services/notification-messages.js";
import {
  planSessionCreated,
  planSessionDeleted,
  planSessionUpdated,
  type PlannedNotification,
  type SessionSnapshot,
} from "../services/session-notification-plan.js";

const HOUR = 3_600_000;
const now = new Date("2026-12-12T10:00:00.000Z");
const at = (hours: number) => new Date(now.getTime() + hours * HOUR);

const future: SessionSnapshot = { trainerId: "tA", startsAt: at(48), endsAt: at(50), location: "Salle A1" };
const base = { now, courseName: "Formation Alpha", courseStatus: "PUBLISHED" as const, activeTrainerIds: new Set(["tA", "tB"]) };
const learners = ["l1", "l2"] as const;

const byUser = (plan: PlannedNotification[], userId: string) => plan.filter((p) => p.userId === userId);
const kindsOf = (plan: PlannedNotification[], userId: string) => byUser(plan, userId).map((p) => p.kind);
/** Un destinataire ne recoit jamais deux messages pour une meme operation. */
const expectOneMessagePerUser = (plan: PlannedNotification[]) => {
  const ids = plan.map((p) => p.userId);
  expect(new Set(ids).size).toBe(ids.length);
};

describe("planSessionCreated", () => {
  it("notifie le formateur actif d'une session future", () => {
    const plan = planSessionCreated({ ...base, session: future });
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ userId: "tA", kind: "TRAINER_ASSIGNED", title: T.trainerAssigned });
    expect(plan[0].body).toContain("Formation Alpha");
  });

  it("ne notifie personne sans formateur", () => {
    expect(planSessionCreated({ ...base, session: { ...future, trainerId: null } })).toEqual([]);
  });

  it("ne notifie pas pour une formation DRAFT", () => {
    expect(planSessionCreated({ ...base, courseStatus: "DRAFT", session: future })).toEqual([]);
  });

  it("ne notifie pas pour une session deja terminee", () => {
    expect(planSessionCreated({ ...base, session: { ...future, startsAt: at(-5), endsAt: at(-3) } })).toEqual([]);
  });

  it("ne notifie pas un formateur qui n'est pas actif", () => {
    expect(planSessionCreated({ ...base, activeTrainerIds: new Set(), session: future })).toEqual([]);
  });
});

describe("planSessionUpdated", () => {
  const update = (after: Partial<SessionSnapshot>, extra: Partial<Parameters<typeof planSessionUpdated>[0]> = {}) =>
    planSessionUpdated({
      ...base,
      before: future,
      after: { ...future, ...after },
      newTrainerName: null,
      learnerIds: learners,
      ...extra,
    });

  it("changement de date : le formateur en place et les apprenants recoivent 'Session modifiee'", () => {
    const plan = update({ startsAt: at(72), endsAt: at(74) });
    expect(kindsOf(plan, "tA")).toEqual(["SESSION_MODIFIED"]);
    expect(kindsOf(plan, "l1")).toEqual(["SESSION_MODIFIED"]);
    expect(kindsOf(plan, "l2")).toEqual(["SESSION_MODIFIED"]);
    expect(plan.every((p) => p.title === T.sessionModified)).toBe(true);
    expect(plan).toHaveLength(3);
  });

  it("changement de lieu seul : meme destinataires, le nouveau lieu figure dans le message", () => {
    const plan = update({ location: "Salle Atlas" });
    expect(plan).toHaveLength(3);
    expect(plan.every((p) => p.kind === "SESSION_MODIFIED" && p.body.includes("Salle Atlas"))).toBe(true);
  });

  it("aucun changement significatif (valeurs identiques, dates equivalentes) : rien", () => {
    expect(update({})).toEqual([]);
    expect(update({ startsAt: new Date(future.startsAt.getTime()), location: future.location })).toEqual([]);
  });

  it("reaffectation A vers B : retrait, affectation, et un 'Changement de formateur' par apprenant", () => {
    const plan = update({ trainerId: "tB" }, { newTrainerName: "Karim Benali" });
    expect(kindsOf(plan, "tA")).toEqual(["TRAINER_REMOVED"]);
    expect(kindsOf(plan, "tB")).toEqual(["TRAINER_ASSIGNED"]);
    expect(kindsOf(plan, "l1")).toEqual(["TRAINER_CHANGED"]);
    expect(kindsOf(plan, "l2")).toEqual(["TRAINER_CHANGED"]);
    expect(byUser(plan, "l1")[0].body).toContain("Karim Benali");
    expect(plan).toHaveLength(4);
    expectOneMessagePerUser(plan);
  });

  it("reaffectation + nouvelle date + nouveau lieu : un seul message par personne, pas de message redondant", () => {
    const plan = update({ trainerId: "tB", startsAt: at(72), endsAt: at(74), location: "Salle Atlas" }, { newTrainerName: "Karim Benali" });
    expect(kindsOf(plan, "tA")).toEqual(["TRAINER_REMOVED"]);
    expect(kindsOf(plan, "tB")).toEqual(["TRAINER_ASSIGNED"]);
    expect(kindsOf(plan, "l1")).toEqual(["SESSION_MODIFIED"]);
    expect(kindsOf(plan, "l2")).toEqual(["SESSION_MODIFIED"]);
    expect(byUser(plan, "l1")[0].body).toContain("Karim Benali");
    expect(byUser(plan, "tB")[0].body).toContain("Salle Atlas"); // l'affectation porte deja la date et le lieu actuels
    expect(plan).toHaveLength(4);
    expectOneMessagePerUser(plan);
  });

  it("retrait du formateur (null) : l'ancien est prevenu, les apprenants aussi, personne n'est affecte", () => {
    const plan = update({ trainerId: null });
    expect(kindsOf(plan, "tA")).toEqual(["TRAINER_REMOVED"]);
    expect(kindsOf(plan, "l1")).toEqual(["TRAINER_CHANGED"]);
    expect(kindsOf(plan, "l2")).toEqual(["TRAINER_CHANGED"]);
    expect(plan.some((p) => p.kind === "TRAINER_ASSIGNED")).toBe(false);
    expect(plan).toHaveLength(3);
  });

  it("affectation depuis aucun formateur : le nouveau est prevenu, les apprenants aussi", () => {
    const plan = planSessionUpdated({
      ...base,
      before: { ...future, trainerId: null },
      after: { ...future, trainerId: "tB" },
      newTrainerName: "Karim Benali",
      learnerIds: learners,
    });
    expect(kindsOf(plan, "tB")).toEqual(["TRAINER_ASSIGNED"]);
    expect(kindsOf(plan, "l1")).toEqual(["TRAINER_CHANGED"]);
    expect(plan.some((p) => p.kind === "TRAINER_REMOVED")).toBe(false);
    expect(plan).toHaveLength(3);
  });

  it("ancien formateur desactive : aucun message de retrait pour lui", () => {
    const plan = update({ trainerId: "tB" }, { activeTrainerIds: new Set(["tB"]), newTrainerName: "Karim Benali" });
    expect(byUser(plan, "tA")).toEqual([]);
    expect(kindsOf(plan, "tB")).toEqual(["TRAINER_ASSIGNED"]);
  });

  it("formation DRAFT : aucune notification, meme en cas de reaffectation", () => {
    expect(update({ trainerId: "tB", location: "Salle Atlas" }, { courseStatus: "DRAFT", newTrainerName: "K" })).toEqual([]);
  });

  it("session passee qui reste passee : aucune notification", () => {
    const past = { ...future, startsAt: at(-10), endsAt: at(-8) };
    const plan = planSessionUpdated({
      ...base, before: past, after: { ...past, location: "Salle Atlas" }, newTrainerName: null, learnerIds: learners,
    });
    expect(plan).toEqual([]);
  });

  it("session passee replanifiee dans le futur : le formateur et les apprenants sont prevenus", () => {
    const past = { ...future, startsAt: at(-10), endsAt: at(-8) };
    const plan = planSessionUpdated({
      ...base, before: past, after: { ...past, startsAt: at(24), endsAt: at(26) }, newTrainerName: null, learnerIds: learners,
    });
    expect(kindsOf(plan, "tA")).toEqual(["SESSION_MODIFIED"]);
    expect(kindsOf(plan, "l1")).toEqual(["SESSION_MODIFIED"]);
  });

  it("session future deplacee dans le passe : les destinataires sont tout de meme prevenus", () => {
    const plan = update({ startsAt: at(-10), endsAt: at(-8) });
    expect(kindsOf(plan, "tA")).toEqual(["SESSION_MODIFIED"]);
    expect(kindsOf(plan, "l1")).toEqual(["SESSION_MODIFIED"]);
  });
});

describe("planSessionDeleted", () => {
  it("session future : le formateur et les apprenants recoivent 'Session annulee'", () => {
    const plan = planSessionDeleted({ ...base, session: future, learnerIds: learners });
    expect(plan).toHaveLength(3);
    expect(plan.every((p) => p.kind === "SESSION_CANCELLED" && p.title === T.sessionCancelled)).toBe(true);
    expectOneMessagePerUser(plan);
  });

  it("session en cours (commencee, pas terminee) : traitee comme une annulation", () => {
    const plan = planSessionDeleted({ ...base, session: { ...future, startsAt: at(-1), endsAt: at(1) }, learnerIds: learners });
    expect(plan).toHaveLength(3);
  });

  it("session passee : aucune notification", () => {
    expect(planSessionDeleted({ ...base, session: { ...future, startsAt: at(-5), endsAt: at(-3) }, learnerIds: learners })).toEqual([]);
  });

  it("formation DRAFT : aucune notification", () => {
    expect(planSessionDeleted({ ...base, courseStatus: "DRAFT", session: future, learnerIds: learners })).toEqual([]);
  });

  it("sans formateur : seuls les apprenants sont prevenus", () => {
    const plan = planSessionDeleted({ ...base, session: { ...future, trainerId: null }, learnerIds: learners });
    expect(plan.map((p) => p.userId).sort()).toEqual(["l1", "l2"]);
  });
});
