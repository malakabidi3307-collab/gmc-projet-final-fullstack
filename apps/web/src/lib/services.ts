import { apiFetch } from "./api";
import { loginViaBff } from "./auth-client";
import { coursesBinding } from "./adapters/courses";
import { evaluationsBinding } from "./adapters/evaluations";
import { toSessionRow, type SessionDto } from "./adapters/sessions";
import { formatDateTime, toDashboardData, type MeDashboardDto } from "./dashboard-adapter";
import { createResource, listAll } from "./resource";
import type { ScheduleSession } from "./schedule";
import type { AttendanceRow, AttendanceStatus, CourseStatus, DashboardData, EvaluationStatus, LearnerCourse, LearnerResult, SessionRow } from "@/types";

export const courses = createResource(coursesBinding);
export const evaluations = createResource(evaluationsBinding);

// Profil et mot de passe : routes BFF dediees /api/auth/profile et /api/auth/change-password.
export { changePassword, getProfile, updateProfile } from "./profile-resource";
export { getGrades, saveGrades } from "./evaluation-grades";

export const login = (creds: { email: string; password: string }) => loginViaBff(creds);

// GET /api/me/dashboard : formateur ou apprenant (le role vient de la session, pas de la requete).
export async function getDashboard(): Promise<DashboardData> {
  return toDashboardData(await apiFetch<MeDashboardDto>("/me/dashboard"));
}

interface ProgressDto {
  courseId: string;
  course: string;
  courseStatus: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  enrollmentId: string;
  enrollmentStatus: "PENDING" | "CONFIRMED";
  trainer: { id: string; name: string } | null;
  sessions: number;
  sessionsDone: number;
  progress: number;
  attendanceRate: number | null;
  average: number | null;
  nextSession: { id: string; startsAt: string; location: string } | null;
}
const COURSE_STATUS: Record<ProgressDto["courseStatus"], CourseStatus> = { DRAFT: "draft", PUBLISHED: "published", ARCHIVED: "archived" };

// GET /api/me/progress
export async function getProgress(): Promise<LearnerCourse[]> {
  const body = await apiFetch<{ data: ProgressDto[] }>("/me/progress");
  return body.data.map((r) => ({
    id: r.courseId,
    enrollmentId: r.enrollmentId,
    name: r.course,
    trainer: r.trainer?.name ?? null,
    status: COURSE_STATUS[r.courseStatus],
    enrollmentStatus: r.enrollmentStatus === "PENDING" ? "pending" : "confirmed",
    sessions: r.sessions,
    sessionsDone: r.sessionsDone,
    progress: r.progress,
    attendanceRate: r.attendanceRate,
    average: r.average,
    nextSession: r.nextSession ? `${formatDateTime(r.nextSession.startsAt)} · ${r.nextSession.location}` : null,
  }));
}

interface ResultDto {
  evaluationId: string;
  title: string;
  course: { id: string; name: string };
  maxScore: number;
  score: number | null;
  status: "PENDING" | "VALIDATED" | "FAILED";
}
const RESULT_STATUS: Record<ResultDto["status"], EvaluationStatus> = { PENDING: "pending", VALIDATED: "validated", FAILED: "failed" };

// GET /api/me/results
export async function getResults(): Promise<LearnerResult[]> {
  const body = await apiFetch<{ data: ResultDto[] }>("/me/results");
  return body.data.map((r) => ({ id: r.evaluationId, title: r.title, course: r.course.name, score: r.score, max: r.maxScore, status: RESULT_STATUS[r.status] }));
}

// POST /api/enrollments/:id/cancel : l'apprenant ne peut annuler que SES inscriptions (controle par le backend).
export async function cancelEnrollment(enrollmentId: string): Promise<void> {
  await apiFetch(`/enrollments/${encodeURIComponent(enrollmentId)}/cancel`, { method: "POST" });
}

// GET /api/training-sessions?trainerId= : les sessions animees par ce formateur.
export async function getMySessions(userId: string): Promise<SessionRow[]> {
  return (await listAll<SessionDto>("/training-sessions", { trainerId: userId, sort: "startsAt", order: "asc" })).map(toSessionRow);
}

const SCHEDULE_PAGE_SIZE = 100;
const SCHEDULE_MAX_PAGES = 10;

// GET /api/training-sessions?from=&to= : sessions qui chevauchent la periode [from, to[ (emploi du temps).
export async function getSchedule(from: Date, to: Date): Promise<ScheduleSession[]> {
  const query = `from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}&sort=startsAt&order=asc&pageSize=${SCHEDULE_PAGE_SIZE}`;
  const rows: SessionDto[] = [];
  for (let page = 1; page <= SCHEDULE_MAX_PAGES; page += 1) {
    const body = await apiFetch<{ data: SessionDto[]; meta: { totalPages: number } }>(`/training-sessions?${query}&page=${page}`);
    rows.push(...body.data);
    if (page >= body.meta.totalPages) break;
  }
  return rows.map((dto) => ({
    id: dto.id,
    course: dto.course.name,
    courseId: dto.course.id,
    trainer: dto.trainer?.name ?? null,
    trainerId: dto.trainer?.id ?? null,
    location: dto.location,
    startsAt: new Date(dto.startsAt),
    endsAt: new Date(dto.endsAt),
  }));
}

interface AttendanceDto { studentId: string; name: string; status: "PRESENT" | "ABSENT" | "LATE" | null }
const ATT_FROM: Record<"PRESENT" | "ABSENT" | "LATE", AttendanceStatus> = { PRESENT: "present", ABSENT: "absent", LATE: "late" };
const ATT_TO: Record<AttendanceStatus, "PRESENT" | "ABSENT" | "LATE"> = { present: "PRESENT", absent: "ABSENT", late: "LATE" };

// GET /api/training-sessions/:id/attendance : un apprenant sans presence enregistree s'affiche "present" (non enregistre).
export async function getAttendance(sessionId: string): Promise<AttendanceRow[]> {
  const body = await apiFetch<{ data: AttendanceDto[] }>(`/training-sessions/${encodeURIComponent(sessionId)}/attendance`);
  return body.data.map((r) => ({ studentId: r.studentId, name: r.name, status: r.status ? ATT_FROM[r.status] : "present", recorded: r.status !== null }));
}

// PUT /api/training-sessions/:id/attendance
export async function saveAttendance(sessionId: string, rows: AttendanceRow[]): Promise<void> {
  await apiFetch(`/training-sessions/${encodeURIComponent(sessionId)}/attendance`, {
    method: "PUT",
    body: JSON.stringify({ records: rows.map((r) => ({ studentId: r.studentId, status: ATT_TO[r.status] })) }),
  });
}
