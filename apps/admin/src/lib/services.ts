
import * as demo from "@/data/demo";
import { toDashboardData, type DashboardDto } from "./dashboard-adapter";
import { apiFetch } from "./api";
import { loginViaBff } from "./auth-client";
import { USE_DEMO } from "./config";
import { createResource } from "./resource";
import { coursesBinding } from "./adapters/courses";
import { sessionsBinding } from "./adapters/sessions";
import { enrollmentsBinding } from "./adapters/enrollments";
import { usersBinding } from "./adapters/users";
import { trainersResource } from "./trainers-resource";
import { studentsResource } from "./students-resource";
import { evaluationsBinding } from "./adapters/evaluations";
import type { AttendanceRow, AttendanceStatus, DashboardData, Role } from "@/types";

export const courses = createResource("courses", [], coursesBinding);
export const students = studentsResource;
export const trainers = trainersResource;
export const sessions = createResource("sessions", [], sessionsBinding);
export const enrollments = createResource("enrollments", [], enrollmentsBinding);
export const evaluations = createResource("evaluations", [], evaluationsBinding);
export const schedule = createResource("schedule", demo.demoSchedule);
export const appUsers = createResource("users", [], usersBinding);
export const learnerCourses = createResource("me/courses", demo.demoLearnerCourses);
export const attendanceRates = createResource("reports/attendance", demo.demoAttendanceRates);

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

// PATCH /api/settings
export async function saveSettings(v: Record<string, unknown>): Promise<void> {
  if (!USE_DEMO) await apiFetch("/api/settings", { method: "PATCH", body: JSON.stringify(v) });
}
