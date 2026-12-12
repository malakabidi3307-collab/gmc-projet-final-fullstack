// SQUELETTE (phase RED) : fonctions pures de planification des notifications de session.
// Elles renvoient volontairement une liste vide ; l'implementation arrive en phase GREEN.

export type CourseStatusName = "DRAFT" | "PUBLISHED" | "ARCHIVED";

export interface SessionSnapshot {
  trainerId: string | null;
  startsAt: Date;
  endsAt: Date;
  location: string;
}

export type PlannedKind =
  | "TRAINER_ASSIGNED"
  | "TRAINER_REMOVED"
  | "SESSION_MODIFIED"
  | "TRAINER_CHANGED"
  | "SESSION_CANCELLED";

export interface PlannedNotification {
  userId: string;
  kind: PlannedKind;
  title: string;
  body: string;
}

interface PlanContext {
  now: Date;
  courseName: string;
  courseStatus: CourseStatusName;
  /** Identifiants des formateurs concernes qui sont ACTIVE (role TRAINER). */
  activeTrainerIds: ReadonlySet<string>;
}

export function planSessionCreated(_input: PlanContext & { session: SessionSnapshot }): PlannedNotification[] {
  return [];
}

export function planSessionUpdated(
  _input: PlanContext & {
    before: SessionSnapshot;
    after: SessionSnapshot;
    newTrainerName: string | null;
    /** Apprenants CONFIRMED et ACTIVE de la formation, deja resolus. */
    learnerIds: readonly string[];
  },
): PlannedNotification[] {
  return [];
}

export function planSessionDeleted(
  _input: PlanContext & { session: SessionSnapshot; learnerIds: readonly string[] },
): PlannedNotification[] {
  return [];
}
