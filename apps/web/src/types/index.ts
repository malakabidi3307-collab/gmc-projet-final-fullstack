// L'application Web ne connait que deux roles : formateur et apprenant (l'administration a sa propre application).
export type Role = "trainer" | "learner";
export type CourseStatus = "published" | "draft" | "archived";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface Course {
  id: string;
  name: string;
  category: string;
  trainer: string | null;
  enrolled: number;
  durationHours: number;
  status: CourseStatus;
  updatedAt: string;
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
  capacity: number;
  /** Absent pour l'apprenant : le nombre d'inscrits n'est pas expose. */
  enrolled?: number;
}

export interface DashboardAlert {
  id: string;
  tone: "warning" | "danger" | "info";
  text: string;
  detail?: string;
}

export interface DashboardData {
  stats: Stat[];
  sessions: UpcomingSession[];
  alerts: DashboardAlert[];
}

export type SessionStatus = "open" | "full" | "no-trainer" | "ended";
export interface SessionRow {
  id: string; course: string; trainer: string | null; start: string; end: string;
  time: string; location: string; capacity: number; status: SessionStatus;
  courseId?: string; trainerId?: string | null; startsAtIso?: string; endsAtIso?: string;
}

export type AttendanceStatus = "present" | "absent" | "late";
export interface AttendanceRow { studentId: string; name: string; status: AttendanceStatus; recorded?: boolean }

export type EvaluationStatus = "validated" | "pending" | "failed";
export interface EvaluationSummary { id: string; title: string; course: string; courseId: string; max: number; scored: number; average: number | null; validated: number }
export interface GradeRow { studentId: string; name: string; score: number | null; status: EvaluationStatus }

export type EnrollmentStatus = "confirmed" | "pending";
/** Une formation suivie par l'apprenant (GET /api/me/progress). */
export interface LearnerCourse {
  id: string;
  enrollmentId: string;
  name: string;
  trainer: string | null;
  status: CourseStatus;
  enrollmentStatus: EnrollmentStatus;
  sessions: number;
  sessionsDone: number;
  progress: number;
  attendanceRate: number | null;
  average: number | null;
  nextSession: string | null;
}
/** Un resultat de l'apprenant (GET /api/me/results) : `score` est null tant que la note n'est pas finale. */
export interface LearnerResult { id: string; title: string; course: string; score: number | null; max: number; status: EvaluationStatus }

export interface AppNotification { id: string; title: string; body: string; date: string; read: boolean }
