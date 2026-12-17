// Planification PURE (sans base de donnees) des notifications de session.
// Regles : formation DRAFT = rien ; session terminee = rien ; au plus un message par destinataire et par operation ;
// seuls les comptes actifs (formateurs) et les apprenants deja resolus (CONFIRMED + ACTIVE) sont notifies.
import * as messages from "./notification-messages.js";
import type { SessionInfo } from "./notification-messages.js";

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

const infoOf = (ctx: PlanContext, s: SessionSnapshot): SessionInfo => ({
  courseName: ctx.courseName,
  startsAt: s.startsAt,
  endsAt: s.endsAt,
  location: s.location,
});

function push(plan: PlannedNotification[], userId: string, kind: PlannedKind, content: messages.MessageContent): void {
  if (plan.some((p) => p.userId === userId)) return; // un seul message par destinataire
  plan.push({ userId, kind, title: content.title, body: content.body });
}

export function planSessionCreated(input: PlanContext & { session: SessionSnapshot }): PlannedNotification[] {
  const { session } = input;
  if (input.courseStatus === "DRAFT") return [];
  if (session.endsAt.getTime() <= input.now.getTime()) return [];
  if (!session.trainerId || !input.activeTrainerIds.has(session.trainerId)) return [];
  const plan: PlannedNotification[] = [];
  push(plan, session.trainerId, "TRAINER_ASSIGNED", messages.trainerAssigned(infoOf(input, session)));
  return plan;
}

export function planSessionUpdated(
  input: PlanContext & {
    before: SessionSnapshot;
    after: SessionSnapshot;
    newTrainerName: string | null;
    /** Apprenants CONFIRMED et ACTIVE de la formation, deja resolus. */
    learnerIds: readonly string[];
  },
): PlannedNotification[] {
  const { before, after } = input;
  if (input.courseStatus === "DRAFT") return [];
  const now = input.now.getTime();
  if (before.endsAt.getTime() <= now && after.endsAt.getTime() <= now) return [];

  const trainerChanged = before.trainerId !== after.trainerId;
  const scheduleChanged =
    before.startsAt.getTime() !== after.startsAt.getTime() ||
    before.endsAt.getTime() !== after.endsAt.getTime() ||
    before.location !== after.location;
  if (!trainerChanged && !scheduleChanged) return [];

  const plan: PlannedNotification[] = [];
  const afterInfo = infoOf(input, after);

  if (trainerChanged) {
    if (before.trainerId && input.activeTrainerIds.has(before.trainerId)) {
      push(plan, before.trainerId, "TRAINER_REMOVED", messages.trainerRemoved(infoOf(input, before)));
    }
    if (after.trainerId && input.activeTrainerIds.has(after.trainerId)) {
      push(plan, after.trainerId, "TRAINER_ASSIGNED", messages.trainerAssigned(afterInfo));
    }
  } else if (before.trainerId && input.activeTrainerIds.has(before.trainerId)) {
    push(plan, before.trainerId, "SESSION_MODIFIED", messages.sessionModified({ ...afterInfo, trainerChanged: false, trainerName: null }));
  }

  for (const learnerId of input.learnerIds) {
    if (scheduleChanged) {
      push(plan, learnerId, "SESSION_MODIFIED", messages.sessionModified({ ...afterInfo, trainerChanged, trainerName: input.newTrainerName }));
    } else {
      push(plan, learnerId, "TRAINER_CHANGED", messages.trainerChanged({ ...afterInfo, trainerName: input.newTrainerName }));
    }
  }
  return plan;
}

export function planSessionDeleted(input: PlanContext & { session: SessionSnapshot; learnerIds: readonly string[] }): PlannedNotification[] {
  const { session } = input;
  if (input.courseStatus === "DRAFT") return [];
  if (session.endsAt.getTime() <= input.now.getTime()) return [];
  const plan: PlannedNotification[] = [];
  const content = messages.sessionCancelled(infoOf(input, session));
  if (session.trainerId && input.activeTrainerIds.has(session.trainerId)) push(plan, session.trainerId, "SESSION_CANCELLED", content);
  for (const learnerId of input.learnerIds) push(plan, learnerId, "SESSION_CANCELLED", content);
  return plan;
}
