
import { toDashboardData, type DashboardDto } from "./dashboard-adapter";
import { apiFetch } from "./api";
import { loginViaBff } from "./auth-client";
import { createResource } from "./resource";
import { coursesBinding } from "./adapters/courses";
import { sessionsBinding, type SessionDto } from "./adapters/sessions";
import { enrollmentsBinding } from "./adapters/enrollments";
import { usersBinding } from "./adapters/users";
import { trainersResource } from "./trainers-resource";
import { studentsResource } from "./students-resource";
import { evaluationsBinding } from "./adapters/evaluations";
import type { ScheduleSession } from "./schedule";
import type { AttendanceRate, AttendanceRow, AttendanceStatus, DashboardData, PlatformSettings, Role } from "@/types";

export const courses = createResource(coursesBinding);
export const students = studentsResource;
export const trainers = trainersResource;
export const sessions = createResource(sessionsBinding);
export const enrollments = createResource(enrollmentsBinding);
export const evaluations = createResource(evaluationsBinding);
export const appUsers = createResource(usersBinding);

// Profil et mot de passe : routes BFF dediees /api/auth/profile et /api/auth/change-password.
export { changePassword, getCurrentUser, getProfile, updateProfile } from "./profile-resource";
// POST /api/auth/login
export async function login(creds: { email: string; password: string }): Promise<void> {
  await loginViaBff(creds);
}
// GET /api/admin/dashboard (via le proxy Next.js) : aucune donnee de demonstration.
export async function getDashboard(role: Role): Promise<DashboardData> {
  if (role !== "admin") throw new Error("Tableau de bord réservé à l'administration.");
  return toDashboardData(await apiFetch<DashboardDto>("/admin/dashboard"));
}

interface AttendanceDto { studentId: string; name: string; status: "PRESENT" | "ABSENT" | "LATE" | null }
const ATT_FROM: Record<"PRESENT" | "ABSENT" | "LATE", AttendanceStatus> = { PRESENT: "present", ABSENT: "absent", LATE: "late" };
const ATT_TO: Record<AttendanceStatus, "PRESENT" | "ABSENT" | "LATE"> = { present: "PRESENT", absent: "ABSENT", late: "LATE" };

// GET /api/training-sessions/:id/attendance : un apprenant sans presence enregistree s'affiche "present" (non enregistre).
export async function getAttendance(sessionId: string): Promise<AttendanceRow[]> {
  const body = await apiFetch<{ data: AttendanceDto[] }>(`/training-sessions/${encodeURIComponent(sessionId)}/attendance`);
  return body.data.map((r) => ({
    studentId: r.studentId,
    name: r.name,
    status: r.status ? ATT_FROM[r.status] : "present",
    recorded: r.status !== null,
  }));
}
// PUT /api/training-sessions/:id/attendance
export async function saveAttendance(sessionId: string, rows: AttendanceRow[]): Promise<void> {
  await apiFetch(`/training-sessions/${encodeURIComponent(sessionId)}/attendance`, {
    method: "PUT",
    body: JSON.stringify({ records: rows.map((r) => ({ studentId: r.studentId, status: ATT_TO[r.status] })) }),
  });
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

interface AttendanceRateDto {
  courseId: string;
  course: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  enrolled: number;
  sessions: number;
  recorded: number;
  rate: number | null;
}
const COURSE_STATUS = { DRAFT: "draft", PUBLISHED: "published", ARCHIVED: "archived" } as const;

// GET /api/admin/reports/attendance
export async function getAttendanceRates(): Promise<AttendanceRate[]> {
  const body = await apiFetch<{ data: AttendanceRateDto[] }>("/admin/reports/attendance");
  return body.data.map((r) => ({
    id: r.courseId,
    course: r.course,
    status: COURSE_STATUS[r.status],
    enrolled: r.enrolled,
    sessions: r.sessions,
    recorded: r.recorded,
    rate: r.rate,
  }));
}

// GET et PATCH /api/admin/settings (persistes dans PostgreSQL)
export async function getSettings(): Promise<PlatformSettings> {
  return (await apiFetch<{ settings: PlatformSettings }>("/admin/settings")).settings;
}
export async function saveSettings(patch: Partial<PlatformSettings>): Promise<PlatformSettings> {
  return (await apiFetch<{ settings: PlatformSettings }>("/admin/settings", { method: "PATCH", body: JSON.stringify(patch) })).settings;
}
