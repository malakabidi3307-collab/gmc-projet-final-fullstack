export type Role = "admin" | "trainer" | "learner";
export type CourseStatus = "published" | "draft" | "archived";

export interface Course {
  id: string;
  name: string;
  category: string;
  trainer: string | null;
  enrolled: number;
  durationHours: number;
  status: CourseStatus;
  updatedAt: string;
  description?: string;
  objectives?: string;
  prerequisites?: string;
  modules?: string;
  trainerId?: string | null;
}

export interface Stat {
  label: string;
  value: string;
  trend?: string;
  tone?: "positive" | "negative" | "neutral";
}

export interface UpcomingSession {
  id: string;
  course: string;
  trainer: string | null;
  startsAt: string;
  location: string;
  enrolled: number;
  capacity: number;
}

export interface CurrentUser {
  name: string;
  email: string;
  role: Role;
}

export type AccountStatus = "active" | "pending" | "disabled";
export interface Student {
  id: string; name: string; email: string; courses: number; status: AccountStatus; joinedAt: string;
}
export interface Trainer {
  id: string; name: string; specialty: string; courses: number; sessions: number; email: string;
}
export type SessionStatus = "open" | "full" | "no-trainer" | "ended";
export interface SessionRow {
  id: string; course: string; trainer: string | null; start: string; end: string;
  time: string; location: string; enrolled?: number; capacity: number; status: SessionStatus;
  courseId?: string; trainerId?: string | null; startsAtIso?: string; endsAtIso?: string;
}

export type AttendanceStatus = "present" | "absent" | "late";
export interface AttendanceRow { studentId: string; name: string; status: AttendanceStatus; recorded?: boolean }
export type EvaluationStatus = "validated" | "pending" | "failed";
export interface Evaluation { id: string; title: string; course: string; score: number | null; max: number; status: EvaluationStatus }
export interface EvaluationSummary { id: string; title: string; course: string; courseId: string; max: number; scored: number; average: number | null; validated: number }
export interface GradeRow { studentId: string; name: string; score: number | null; status: EvaluationStatus }
export type EnrollmentStatus = "confirmed" | "pending" | "cancelled";
export interface Enrollment { id: string; student: string; course: string; date: string; status: EnrollmentStatus; studentId?: string; courseId?: string; progress?: number }

export interface AppNotification { id: string; title: string; body: string; date: string; read: boolean }
export interface AppUser { id: string; name: string; email: string; role: Role; status?: AccountStatus; phone?: string; specialty?: string; password?: string }
/** Taux de presence d'une formation (GET /api/admin/reports/attendance) : `rate` est null sans presence enregistree. */
export interface AttendanceRate { id: string; course: string; status: CourseStatus; enrolled: number; sessions: number; recorded: number; rate: number | null }
/** Parametres de la plateforme (GET et PATCH /api/admin/settings). */
export interface PlatformSettings { organization: string; emailSessions: boolean; emailEnrollments: boolean; weeklyReport: boolean }
export interface DashboardAlert { id: string; tone: "warning" | "danger" | "info"; text: string }
export interface DashboardData {
  stats: Stat[]; sessions: UpcomingSession[]; alerts: DashboardAlert[]; months: string[]; enrollments: number[]; period?: string;
}
