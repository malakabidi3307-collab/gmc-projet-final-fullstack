import { AppError } from "../errors/app-error.js";
import { prisma } from "../lib/prisma.js";
import type { AuthUser } from "../middlewares/authenticate.js";
import type {
  CreateEnrollmentInput,
  ListEnrollmentsQuery,
  UpdateEnrollmentInput,
} from "../validators/enrollments.validators.js";
import { visibleTo } from "./courses.service.js";
import { TX_OPTIONS, activeAdminIds, activeUserIds, lockCourse, notifyUsers, type Tx } from "./notification-dispatch.service.js";
import * as messages from "./notification-messages.js";

const enrollmentSelect = {
  id: true,
  status: true,
  progress: true,
  createdAt: true,
  student: { select: { id: true, name: true } },
  course: { select: { id: true, name: true } },
} as const;

const enrollmentNotFound = () => new AppError(404, "ENROLLMENT_NOT_FOUND", "Inscription introuvable.");
const alreadyEnrolled = () => new AppError(409, "ALREADY_ENROLLED", "Cet apprenant est deja inscrit a cette formation.");

/** ADMIN : tout. LEARNER : ses inscriptions. TRAINER : celles des formations de son perimetre. */
function scopeOf(actor: AuthUser) {
  if (actor.role === "ADMIN") {
    return {};
  }
  if (actor.role === "LEARNER") {
    return { studentId: actor.id };
  }
  return { course: { is: visibleTo(actor) } };
}

async function assertCourseOpen(courseId: string, client: Pick<Tx, "course"> = prisma): Promise<{ name: string }> {
  const course = await client.course.findUnique({ where: { id: courseId }, select: { status: true, name: true } });
  if (!course) throw new AppError(404, "COURSE_NOT_FOUND", "Formation introuvable.");
  if (course.status !== "PUBLISHED") {
    throw new AppError(409, "COURSE_NOT_OPEN", "Cette formation n'est pas ouverte aux inscriptions.");
  }
  return { name: course.name };
}

/** Limite = plus petite capacite parmi les sessions de la formation (aucune session : pas de limite). */
async function assertSeatAvailable(courseId: string, client: Pick<Tx, "trainingSession" | "enrollment"> = prisma): Promise<void> {
  const limit = await client.trainingSession.aggregate({ where: { courseId }, _min: { capacity: true } });
  const active = await client.enrollment.count({ where: { courseId, status: { not: "CANCELLED" } } });
  const minCapacity = limit._min.capacity;
  if (minCapacity !== null && active >= minCapacity) {
    throw new AppError(409, "SESSION_FULL", "La capacite maximale de cette formation est atteinte.");
  }
}

export async function listEnrollments(actor: AuthUser, query: ListEnrollmentsQuery) {
  const filters = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.courseId ? { courseId: query.courseId } : {}),
    ...(query.studentId ? { studentId: query.studentId } : {}),
  };
  const where = { AND: [scopeOf(actor), filters] };
  const orderBy = query.sort === "progress" ? { progress: query.order } : { createdAt: query.order };

  const [total, rows] = await prisma.$transaction([
    prisma.enrollment.count({ where }),
    prisma.enrollment.findMany({
      where,
      select: enrollmentSelect,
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

export async function getEnrollment(actor: AuthUser, id: string) {
  const row = await prisma.enrollment.findFirst({ where: { AND: [{ id }, scopeOf(actor)] }, select: enrollmentSelect });
  if (!row) throw enrollmentNotFound();
  return row;
}

export async function createEnrollment(input: CreateEnrollmentInput, actor?: AuthUser) {
  return prisma.$transaction(async (tx) => {
    await lockCourse(tx, input.courseId);
    const student = await tx.user.findUnique({ where: { id: input.studentId }, select: { id: true, name: true, role: true, status: true } });
    if (!student || student.role !== "LEARNER" || student.status !== "ACTIVE") {
      throw new AppError(400, "INVALID_STUDENT", "L'apprenant indique est introuvable, inactif ou n'a pas le role apprenant.");
    }
    const course = await assertCourseOpen(input.courseId, tx);
    const existing = await tx.enrollment.findUnique({
      where: { studentId_courseId: { studentId: input.studentId, courseId: input.courseId } },
      select: { id: true, status: true },
    });
    if (existing && existing.status !== "CANCELLED") { throw alreadyEnrolled(); }
    await assertSeatAvailable(input.courseId, tx);
    try {
      const row = existing
        ? await tx.enrollment.update({ where: { id: existing.id }, data: { status: input.status }, select: enrollmentSelect })
        : await tx.enrollment.create({ data: { studentId: input.studentId, courseId: input.courseId, status: input.status }, select: enrollmentSelect });
      await notifyEnrollmentTransition(tx, { previous: existing?.status ?? null, next: row.status, student, courseName: course.name, actorId: actor?.id });
      return row;
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") throw alreadyEnrolled();
      throw error;
    }
  }, TX_OPTIONS);
}

export async function updateEnrollment(id: string, input: UpdateEnrollmentInput, actor?: AuthUser) {
  return prisma.$transaction(async (tx) => {
    // courseId est immuable : on le lit d'abord pour pouvoir verrouiller la formation, puis on relit l'etat sous verrou.
    const first = await tx.enrollment.findUnique({ where: { id }, select: { courseId: true } });
    if (!first) throw enrollmentNotFound();
    await lockCourse(tx, first.courseId);
    const existing = await tx.enrollment.findUnique({ where: { id }, select: { courseId: true, status: true, student: { select: { id: true, name: true } }, course: { select: { name: true } } } });
    if (!existing) throw enrollmentNotFound();
    if (existing.status === "CANCELLED" && input.status && input.status !== "CANCELLED") {
      await assertCourseOpen(existing.courseId, tx);
      await assertSeatAvailable(existing.courseId, tx);
    }
    const row = await tx.enrollment.update({ where: { id }, data: { status: input.status, progress: input.progress }, select: enrollmentSelect });
    await notifyEnrollmentTransition(tx, { previous: existing.status, next: row.status, student: existing.student, courseName: existing.course.name, actorId: actor?.id });
    return row;
  }, TX_OPTIONS);
}

export async function cancelEnrollment(actor: AuthUser, id: string) {
  if (actor.role === "TRAINER") {
    throw new AppError(403, "FORBIDDEN", "Action reservee aux administrateurs et aux apprenants concernes.");
  }
  return prisma.$transaction(async (tx) => {
    const first = await tx.enrollment.findFirst({ where: { AND: [{ id }, scopeOf(actor)] }, select: { courseId: true } });
    if (!first) throw enrollmentNotFound();
    await lockCourse(tx, first.courseId);
    const row = await tx.enrollment.findFirst({ where: { AND: [{ id }, scopeOf(actor)] }, select: enrollmentSelect });
    if (!row) throw enrollmentNotFound();
    if (row.status === "CANCELLED") return row;
    const updated = await tx.enrollment.update({ where: { id }, data: { status: "CANCELLED" }, select: enrollmentSelect });
    if (actor.role === "LEARNER") {
      // Auto-annulation : l'apprenant n'est pas notifie, tous les administrateurs actifs le sont.
      await notifyUsers(tx, await activeAdminIds(tx), messages.enrollmentCancelledByLearner({ studentName: row.student.name, courseName: row.course.name }));
    } else {
      await notifyUsers(tx, [...(await activeUserIds(tx, [row.student.id], "LEARNER"))], messages.enrollmentCancelled({ courseName: row.course.name }));
    }
    return updated;
  }, TX_OPTIONS);
}

type EnrollmentStatusName = "PENDING" | "CONFIRMED" | "CANCELLED";

async function notifyEnrollmentTransition(
  tx: Tx,
  input: { previous: EnrollmentStatusName | null; next: EnrollmentStatusName; student: { id: string; name: string }; courseName: string; actorId?: string },
): Promise<void> {
  const { previous, next, student, courseName, actorId } = input;
  if (next === "PENDING" && (previous === null || previous === "CANCELLED")) {
    await notifyUsers(tx, await activeAdminIds(tx, actorId), messages.enrollmentRequested({ studentName: student.name, courseName }));
  } else if (next === "CONFIRMED" && previous !== "CONFIRMED") {
    await notifyUsers(tx, [...(await activeUserIds(tx, [student.id], "LEARNER"))], messages.enrollmentConfirmed({ courseName }));
  } else if (next === "CANCELLED" && previous !== null && previous !== "CANCELLED") {
    await notifyUsers(tx, [...(await activeUserIds(tx, [student.id], "LEARNER"))], messages.enrollmentCancelled({ courseName }));
  }
}
