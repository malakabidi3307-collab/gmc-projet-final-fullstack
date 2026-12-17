import { prisma } from "../lib/prisma.js";
import type { AuthUser } from "../middlewares/authenticate.js";
import { visibleTo } from "./courses.service.js";

// Espace Web : tout est calcule a partir de la session (aucun identifiant n'est lu dans la requete).
// Les perimetres reutilisent visibleTo (le meme que les formations, sessions, inscriptions et evaluations).
const DAY = 86_400_000;
const UPCOMING_LIMIT = 5;
const WEEK_DAYS = 7;
const RECORD_WINDOW_DAYS = 60;
const ANNOUNCEMENTS_LIMIT = 3;
const FINAL_GRADES = ["VALIDATED", "FAILED"] as const;
const ACTIVE = { not: "CANCELLED" as const };

const percent = (part: number, total: number): number | null => (total === 0 ? null : Math.round((part / total) * 100));
const round1 = (value: number): number => Math.round(value * 10) / 10;

/** Moyenne des notes ramenees sur 20 (une note sans bareme valide est ignoree) ; null sans note. */
function averageOn20(grades: readonly { score: number | null; evaluation: { maxScore: number } }[]): number | null {
  const values = grades.flatMap((g) => (g.score !== null && g.evaluation.maxScore > 0 ? [(g.score / g.evaluation.maxScore) * 20] : []));
  return values.length === 0 ? null : round1(values.reduce((sum, v) => sum + v, 0) / values.length);
}

const attendanceRateOf = (statuses: readonly string[]): number | null =>
  percent(statuses.filter((s) => s === "PRESENT" || s === "LATE").length, statuses.length);

const sessionSelect = {
  id: true,
  startsAt: true,
  location: true,
  capacity: true,
  courseId: true,
  course: { select: { id: true, name: true } },
  trainer: { select: { id: true, name: true } },
} as const;

/** Apprenants a inscription active, par formation. */
async function activeStudentsByCourse(courseIds: string[]): Promise<Map<string, Set<string>>> {
  const map = new Map<string, Set<string>>();
  if (courseIds.length === 0) return map;
  const rows = await prisma.enrollment.findMany({ where: { courseId: { in: courseIds }, status: ACTIVE }, select: { courseId: true, studentId: true } });
  for (const row of rows) map.set(row.courseId, (map.get(row.courseId) ?? new Set()).add(row.studentId));
  return map;
}

async function trainerDashboard(actor: AuthUser, now: Date) {
  const mine = { trainerId: actor.id, course: { is: { status: { not: "DRAFT" as const } } } };
  const [upcoming, weekSessions, learnerRows, pastSessions, evaluations] = await Promise.all([
    prisma.trainingSession.findMany({
      where: { ...mine, startsAt: { gte: now } },
      select: sessionSelect,
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      take: UPCOMING_LIMIT,
    }),
    prisma.trainingSession.count({ where: { ...mine, startsAt: { gte: now, lt: new Date(now.getTime() + WEEK_DAYS * DAY) } } }),
    prisma.enrollment.findMany({ where: { status: ACTIVE, course: { is: visibleTo(actor) } }, distinct: ["studentId"], select: { studentId: true } }),
    prisma.trainingSession.findMany({
      where: { ...mine, endsAt: { lt: now, gte: new Date(now.getTime() - RECORD_WINDOW_DAYS * DAY) } },
      select: { id: true, courseId: true },
    }),
    prisma.evaluation.findMany({ where: { course: { is: visibleTo(actor) } }, select: { id: true, courseId: true } }),
  ]);

  const courseIds = [...new Set([...upcoming.map((s) => s.courseId), ...pastSessions.map((s) => s.courseId), ...evaluations.map((e) => e.courseId)])];
  const active = await activeStudentsByCourse(courseIds);

  // Presences a saisir : une session terminee dont au moins un inscrit n'a pas de presence enregistree.
  const recorded = pastSessions.length
    ? await prisma.attendance.findMany({ where: { sessionId: { in: pastSessions.map((s) => s.id) } }, select: { sessionId: true, studentId: true } })
    : [];
  const recordedBy = new Map<string, Set<string>>();
  for (const r of recorded) recordedBy.set(r.sessionId, (recordedBy.get(r.sessionId) ?? new Set()).add(r.studentId));
  const attendanceToRecord = pastSessions.filter((s) => [...(active.get(s.courseId) ?? [])].some((student) => !recordedBy.get(s.id)?.has(student))).length;

  // Notes en attente : une evaluation dont au moins un inscrit n'a pas de note finale.
  const finals = evaluations.length
    ? await prisma.grade.findMany({ where: { evaluationId: { in: evaluations.map((e) => e.id) }, status: { in: [...FINAL_GRADES] } }, select: { evaluationId: true, studentId: true } })
    : [];
  const gradedBy = new Map<string, Set<string>>();
  for (const g of finals) gradedBy.set(g.evaluationId, (gradedBy.get(g.evaluationId) ?? new Set()).add(g.studentId));
  const pendingGrades = evaluations.filter((e) => [...(active.get(e.courseId) ?? [])].some((student) => !gradedBy.get(e.id)?.has(student))).length;

  return {
    role: "TRAINER" as const,
    totals: { weekSessions, learners: learnerRows.length, attendanceToRecord },
    upcomingSessions: upcoming.map(({ courseId, ...session }) => ({ ...session, enrolled: active.get(courseId)?.size ?? 0 })),
    alerts: { pendingGrades },
  };
}

async function learnerDashboard(actor: AuthUser, now: Date) {
  const scope = visibleTo(actor);
  const [courses, attendance, grades, upcoming, announcements] = await Promise.all([
    prisma.enrollment.count({ where: { studentId: actor.id, status: ACTIVE, course: { is: { status: "PUBLISHED" } } } }),
    prisma.attendance.findMany({ where: { studentId: actor.id, session: { is: { course: { is: scope } } } }, select: { status: true } }),
    prisma.grade.findMany({
      where: { studentId: actor.id, status: { in: [...FINAL_GRADES] }, score: { not: null }, evaluation: { is: { course: { is: scope } } } },
      select: { score: true, evaluation: { select: { maxScore: true } } },
    }),
    prisma.trainingSession.findMany({
      where: { course: { is: scope }, startsAt: { gte: now } },
      select: sessionSelect,
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      take: UPCOMING_LIMIT,
    }),
    prisma.notification.findMany({
      where: { userId: actor.id, read: false },
      select: { id: true, title: true, body: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: ANNOUNCEMENTS_LIMIT,
    }),
  ]);
  return {
    role: "LEARNER" as const,
    totals: { courses, attendanceRate: attendanceRateOf(attendance.map((a) => a.status)), average: averageOn20(grades) },
    // Le nombre d'inscrits n'est pas expose aux apprenants (comme pour les formations).
    upcomingSessions: upcoming.map(({ courseId: _courseId, ...session }) => session),
    announcements,
  };
}

/** Tableau de bord personnalise : formateur ou apprenant (l'administration a le sien). */
export async function getMeDashboard(actor: AuthUser, now: Date = new Date()) {
  return actor.role === "TRAINER" ? trainerDashboard(actor, now) : learnerDashboard(actor, now);
}

/** Progression de l'apprenant : une ligne par formation suivie (inscription non annulee, formation non brouillon). */
export async function getLearnerProgress(actor: AuthUser, now: Date = new Date()) {
  const enrollments = await prisma.enrollment.findMany({
    where: { studentId: actor.id, status: ACTIVE, course: { is: { status: { not: "DRAFT" } } } },
    select: { id: true, status: true, course: { select: { id: true, name: true, status: true, trainer: { select: { id: true, name: true } } } } },
  });
  const courseIds = enrollments.map((e) => e.course.id);
  if (courseIds.length === 0) return [];
  const [sessions, attendance, grades] = await Promise.all([
    prisma.trainingSession.findMany({
      where: { courseId: { in: courseIds } },
      select: { id: true, courseId: true, startsAt: true, endsAt: true, location: true },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    }),
    prisma.attendance.findMany({ where: { studentId: actor.id, session: { is: { courseId: { in: courseIds } } } }, select: { status: true, session: { select: { courseId: true } } } }),
    prisma.grade.findMany({
      where: { studentId: actor.id, status: { in: [...FINAL_GRADES] }, score: { not: null }, evaluation: { is: { courseId: { in: courseIds } } } },
      select: { score: true, evaluation: { select: { maxScore: true, courseId: true } } },
    }),
  ]);
  return enrollments
    .map((e) => {
      const own = sessions.filter((s) => s.courseId === e.course.id);
      const done = own.filter((s) => s.endsAt.getTime() < now.getTime()).length;
      const next = own.find((s) => s.startsAt.getTime() >= now.getTime());
      const statuses = attendance.filter((a) => a.session.courseId === e.course.id).map((a) => a.status);
      return {
        courseId: e.course.id,
        course: e.course.name,
        courseStatus: e.course.status,
        enrollmentId: e.id,
        enrollmentStatus: e.status,
        trainer: e.course.trainer,
        sessions: own.length,
        sessionsDone: done,
        progress: own.length === 0 ? 0 : Math.round((done / own.length) * 100),
        recorded: statuses.length,
        attendanceRate: attendanceRateOf(statuses),
        average: averageOn20(grades.filter((g) => g.evaluation.courseId === e.course.id)),
        nextSession: next ? { id: next.id, startsAt: next.startsAt, location: next.location } : null,
      };
    })
    .sort((a, b) => a.course.localeCompare(b.course, "fr") || a.courseId.localeCompare(b.courseId));
}

/** Resultats de l'apprenant : ses evaluations, avec sa note uniquement quand elle est finale (validee ou non validee). */
export async function getLearnerResults(actor: AuthUser) {
  const evaluations = await prisma.evaluation.findMany({
    where: { course: { is: visibleTo(actor) } },
    select: { id: true, title: true, maxScore: true, course: { select: { id: true, name: true } } },
  });
  const grades = evaluations.length
    ? await prisma.grade.findMany({ where: { studentId: actor.id, evaluationId: { in: evaluations.map((e) => e.id) } }, select: { evaluationId: true, score: true, status: true } })
    : [];
  const byEvaluation = new Map(grades.map((g) => [g.evaluationId, g]));
  return evaluations
    .map((e) => {
      const grade = byEvaluation.get(e.id);
      const final = grade !== undefined && grade.status !== "PENDING";
      return {
        evaluationId: e.id,
        title: e.title,
        course: e.course,
        maxScore: e.maxScore,
        score: final ? grade.score : null,
        status: grade?.status ?? ("PENDING" as const),
      };
    })
    .sort((a, b) => a.course.name.localeCompare(b.course.name, "fr") || a.title.localeCompare(b.title, "fr") || a.evaluationId.localeCompare(b.evaluationId));
}
