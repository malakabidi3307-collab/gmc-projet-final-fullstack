import { AppError } from "../errors/app-error.js";
import { prisma } from "../lib/prisma.js";
import type { AuthUser } from "../middlewares/authenticate.js";
import type { CreateSessionInput, ListSessionsQuery, UpdateSessionInput } from "../validators/sessions.validators.js";
import { assertAssignableTrainer, visibleTo } from "./courses.service.js";
import { TX_OPTIONS, activeUserIds, confirmedLearnerIds, lockCourse, notifyUsers, type Tx } from "./notification-dispatch.service.js";
import { planSessionCreated, planSessionDeleted, planSessionUpdated, type PlannedNotification, type SessionSnapshot } from "./session-notification-plan.js";

const sessionSelect = {
  id: true,
  startsAt: true,
  endsAt: true,
  location: true,
  capacity: true,
  course: { select: { id: true, name: true } },
  trainer: { select: { id: true, name: true } },
} as const;

const sessionNotFound = () => new AppError(404, "SESSION_NOT_FOUND", "Session introuvable.");

/** Une session est visible quand sa formation l'est (meme perimetre que les formations). */
function scopeOf(actor: AuthUser) {
  return { course: { is: visibleTo(actor) } };
}

function assertDates(startsAt: Date, endsAt: Date): void {
  if (endsAt.getTime() <= startsAt.getTime()) {
    throw new AppError(400, "INVALID_DATES", "La date de fin doit etre posterieure a la date de debut.");
  }
}

/** La capacite d'une session ne peut pas passer sous le nombre d'inscriptions actives de sa formation. */
async function assertCapacityCoversEnrollments(courseId: string, capacity: number, client: Pick<Tx, "enrollment"> = prisma): Promise<void> {
  const active = await client.enrollment.count({ where: { courseId, status: { not: "CANCELLED" } } });
  if (active > capacity) {
    throw new AppError(409, "CAPACITY_TOO_LOW", `La capacite doit etre au moins egale au nombre d'inscriptions actives (${active}).`);
  }
}

export async function listSessions(actor: AuthUser, query: ListSessionsQuery) {
  const filters = {
    ...(query.courseId ? { courseId: query.courseId } : {}),
    ...(query.trainerId ? { trainerId: query.trainerId } : {}),
  };
  const period = {
    ...(query.to ? { startsAt: { lt: query.to } } : {}),
    ...(query.from ? { endsAt: { gt: query.from } } : {}),
  };
  const where = { AND: [scopeOf(actor), filters, period] };
  const orderBy = query.sort === "capacity" ? { capacity: query.order } : { startsAt: query.order };

  const [total, rows] = await prisma.$transaction([
    prisma.trainingSession.count({ where }),
    prisma.trainingSession.findMany({
      where,
      select: sessionSelect,
      orderBy: [orderBy, { id: "asc" as const }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return {
    data: rows,
    meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) },
  };
}

export async function getSession(actor: AuthUser, id: string) {
  const row = await prisma.trainingSession.findFirst({ where: { AND: [{ id }, scopeOf(actor)] }, select: sessionSelect });
  if (!row) throw sessionNotFound();
  return row;
}

export async function createSession(input: CreateSessionInput) {
  return prisma.$transaction(async (tx) => {
    await lockCourse(tx, input.courseId);
    const course = await tx.course.findUnique({ where: { id: input.courseId }, select: { status: true, name: true } });
    if (!course) throw new AppError(404, "COURSE_NOT_FOUND", "Formation introuvable.");
    if (course.status === "ARCHIVED") { throw new AppError(409, "COURSE_ARCHIVED", "Impossible d'ajouter une session a une formation archivee."); }
    assertDates(input.startsAt, input.endsAt);
    if (input.trainerId) { await assertAssignableTrainer(input.trainerId, tx); }
    await assertCapacityCoversEnrollments(input.courseId, input.capacity, tx);
    const row = await tx.trainingSession.create({ data: { courseId: input.courseId, startsAt: input.startsAt, endsAt: input.endsAt, location: input.location, capacity: input.capacity, trainerId: input.trainerId ?? null }, select: sessionSelect });
    const trainerId = row.trainer?.id ?? null;
    await deliverPlan(tx, planSessionCreated({
      now: new Date(), courseName: course.name, courseStatus: course.status,
      activeTrainerIds: trainerId ? await activeUserIds(tx, [trainerId], "TRAINER") : new Set(),
      session: snapshotOf({ trainerId, startsAt: row.startsAt, endsAt: row.endsAt, location: row.location }),
    }));
    return row;
  }, TX_OPTIONS);
}

export async function updateSession(id: string, input: UpdateSessionInput) {
  return prisma.$transaction(async (tx) => {
    // courseId est immuable : lecture simple, puis verrou de la formation, puis relecture de l'etat sous verrou.
    const first = await tx.trainingSession.findUnique({ where: { id }, select: { courseId: true } });
    if (!first) throw sessionNotFound();
    await lockCourse(tx, first.courseId);
    const existing = await tx.trainingSession.findUnique({
      where: { id },
      select: { courseId: true, trainerId: true, startsAt: true, endsAt: true, location: true, course: { select: { name: true, status: true } } },
    });
    if (!existing) throw sessionNotFound();
    assertDates(input.startsAt ?? existing.startsAt, input.endsAt ?? existing.endsAt);
    if (input.trainerId && input.trainerId !== existing.trainerId) { await assertAssignableTrainer(input.trainerId, tx); }
    if (input.capacity !== undefined) { await assertCapacityCoversEnrollments(existing.courseId, input.capacity, tx); }
    const row = await tx.trainingSession.update({ where: { id }, data: { startsAt: input.startsAt, endsAt: input.endsAt, location: input.location, capacity: input.capacity, trainerId: input.trainerId }, select: sessionSelect });
    const after = snapshotOf({ trainerId: row.trainer?.id ?? null, startsAt: row.startsAt, endsAt: row.endsAt, location: row.location });
    if (existing.course.status !== "DRAFT") {
      const trainerIds = [existing.trainerId, after.trainerId].filter((t): t is string => t !== null);
      await deliverPlan(tx, planSessionUpdated({
        now: new Date(), courseName: existing.course.name, courseStatus: existing.course.status,
        activeTrainerIds: await activeUserIds(tx, trainerIds, "TRAINER"),
        before: snapshotOf(existing), after, newTrainerName: row.trainer?.name ?? null,
        learnerIds: await confirmedLearnerIds(tx, existing.courseId),
      }));
    }
    return row;
  }, TX_OPTIONS);
}

export async function deleteSession(id: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const first = await tx.trainingSession.findUnique({ where: { id }, select: { courseId: true } });
    if (!first) throw sessionNotFound();
    await lockCourse(tx, first.courseId);
    const session = await tx.trainingSession.findUnique({
      where: { id },
      select: { courseId: true, trainerId: true, startsAt: true, endsAt: true, location: true, course: { select: { name: true, status: true } }, _count: { select: { attendances: true } } },
    });
    if (!session) throw sessionNotFound();
    if (session._count.attendances > 0) { throw new AppError(409, "SESSION_IN_USE", "Cette session a des presences enregistrees : elle ne peut pas etre supprimee."); }
    await tx.trainingSession.delete({ where: { id } });
    if (session.course.status !== "DRAFT") {
      await deliverPlan(tx, planSessionDeleted({
        now: new Date(), courseName: session.course.name, courseStatus: session.course.status,
        activeTrainerIds: session.trainerId ? await activeUserIds(tx, [session.trainerId], "TRAINER") : new Set(),
        session: snapshotOf(session), learnerIds: await confirmedLearnerIds(tx, session.courseId),
      }));
    }
  }, TX_OPTIONS);
}

async function deliverPlan(tx: Tx, plan: readonly PlannedNotification[]): Promise<void> {
  const groups = new Map<string, { title: string; body: string; userIds: string[] }>();
  for (const item of plan) {
    const key = `${item.title}\u0000${item.body}`;
    const group = groups.get(key) ?? { title: item.title, body: item.body, userIds: [] };
    group.userIds.push(item.userId);
    groups.set(key, group);
  }
  for (const group of groups.values()) await notifyUsers(tx, group.userIds, { title: group.title, body: group.body });
}

function snapshotOf(s: { trainerId: string | null; startsAt: Date; endsAt: Date; location: string }): SessionSnapshot {
  return { trainerId: s.trainerId, startsAt: s.startsAt, endsAt: s.endsAt, location: s.location };
}
