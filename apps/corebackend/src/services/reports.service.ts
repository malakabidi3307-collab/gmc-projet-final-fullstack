import { prisma } from "../lib/prisma.js";

export interface AttendanceReportRow {
  courseId: string;
  course: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  enrolled: number;
  sessions: number;
  recorded: number;
  rate: number | null;
}

/**
 * Taux de presence par formation : (PRESENT + LATE) / presences enregistrees, en pourcentage arrondi.
 * Seules comptent les presences d'apprenants dont l'inscription n'est pas annulee (meme regle que "inscrits").
 * Sans presence enregistree, le taux est null (et non 0 %). Aucune donnee personnelle n'est renvoyee.
 */
export async function attendanceReport(): Promise<AttendanceReportRow[]> {
  const [courses, enrolled, sessions, attendance] = await Promise.all([
    prisma.course.findMany({ select: { id: true, name: true, status: true }, orderBy: [{ name: "asc" }, { id: "asc" }] }),
    prisma.enrollment.groupBy({ by: ["courseId"], where: { status: { not: "CANCELLED" } }, _count: { _all: true } }),
    prisma.trainingSession.groupBy({ by: ["courseId"], _count: { _all: true } }),
    prisma.$queryRaw<{ courseId: string; presentLike: number; total: number }[]>`
      SELECT s."courseId" AS "courseId",
             COUNT(*) FILTER (WHERE a."status" IN ('PRESENT', 'LATE'))::int AS "presentLike",
             COUNT(*)::int AS "total"
      FROM "attendances" a
      JOIN "training_sessions" s ON s."id" = a."sessionId"
      JOIN "enrollments" e ON e."studentId" = a."studentId" AND e."courseId" = s."courseId" AND e."status" <> 'CANCELLED'
      GROUP BY s."courseId"
    `,
  ]);
  const enrolledBy = new Map(enrolled.map((r) => [r.courseId, r._count._all]));
  const sessionsBy = new Map(sessions.map((r) => [r.courseId, r._count._all]));
  const attendanceBy = new Map(attendance.map((r) => [r.courseId, r]));
  return courses.map((course) => {
    const stats = attendanceBy.get(course.id);
    return {
      courseId: course.id,
      course: course.name,
      status: course.status,
      enrolled: enrolledBy.get(course.id) ?? 0,
      sessions: sessionsBy.get(course.id) ?? 0,
      recorded: stats?.total ?? 0,
      rate: stats && stats.total > 0 ? Math.round((100 * stats.presentLike) / stats.total) : null,
    };
  });
}
