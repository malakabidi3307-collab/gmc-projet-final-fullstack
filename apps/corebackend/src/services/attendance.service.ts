import { AppError } from "../errors/app-error.js";
import { prisma } from "../lib/prisma.js";
import type { AuthUser } from "../middlewares/authenticate.js";
import type { SaveAttendanceInput } from "../validators/attendance.validators.js";

const sessionNotFound = () => new AppError(404, "SESSION_NOT_FOUND", "Session introuvable.");

/** ADMIN : toute session. TRAINER : ses sessions ou celles de ses formations, hors brouillons. */
async function findSession(actor: AuthUser, id: string) {
  const session = await prisma.trainingSession.findFirst({
    where:
      actor.role === "ADMIN"
        ? { id }
        : {
            id,
            course: { is: { status: { not: "DRAFT" as const } } },
            OR: [{ trainerId: actor.id }, { course: { is: { trainerId: actor.id } } }],
          },
    select: { id: true, courseId: true },
  });
  if (!session) throw sessionNotFound();
  return session;
}

/** Apprenants a inscription active de la formation, avec leur presence enregistree (ou null). */
async function roster(sessionId: string, courseId: string) {
  const [enrollments, records] = await Promise.all([
    prisma.enrollment.findMany({
      where: { courseId, status: { not: "CANCELLED" } },
      select: { student: { select: { id: true, name: true } } },
    }),
    prisma.attendance.findMany({ where: { sessionId }, select: { studentId: true, status: true } }),
  ]);
  const byStudent = new Map(records.map((r) => [r.studentId, r.status]));
  return enrollments
    .map((e) => ({ studentId: e.student.id, name: e.student.name, status: byStudent.get(e.student.id) ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, "fr") || a.studentId.localeCompare(b.studentId));
}

export async function getAttendance(actor: AuthUser, sessionId: string) {
  const session = await findSession(actor, sessionId);
  return roster(session.id, session.courseId);
}

export async function saveAttendance(actor: AuthUser, sessionId: string, input: SaveAttendanceInput) {
  const session = await findSession(actor, sessionId);
  const enrolled = new Set((await roster(session.id, session.courseId)).map((r) => r.studentId));
  if (input.records.some((r) => !enrolled.has(r.studentId))) {
    throw new AppError(400, "INVALID_STUDENT", "Un apprenant indique n'est pas inscrit a cette formation.");
  }
  await prisma.$transaction(
    input.records.map((r) =>
      prisma.attendance.upsert({
        where: { sessionId_studentId: { sessionId: session.id, studentId: r.studentId } },
        create: { sessionId: session.id, studentId: r.studentId, status: r.status },
        update: { status: r.status },
      }),
    ),
  );
  return roster(session.id, session.courseId);
}