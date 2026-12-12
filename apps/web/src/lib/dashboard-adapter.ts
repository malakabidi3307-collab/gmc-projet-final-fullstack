import type { DashboardAlert, DashboardData, UpcomingSession } from "@/types";

interface SessionDto {
  id: string;
  startsAt: string;
  location: string;
  capacity: number;
  enrolled?: number;
  course: { id: string; name: string };
  trainer: { id: string; name: string } | null;
}

/** Contrat de GET /api/me/dashboard. */
export type MeDashboardDto =
  | {
      role: "TRAINER";
      totals: { weekSessions: number; learners: number; attendanceToRecord: number };
      alerts: { pendingGrades: number };
      upcomingSessions: SessionDto[];
    }
  | {
      role: "LEARNER";
      totals: { courses: number; attendanceRate: number | null; average: number | null };
      announcements: { id: string; title: string; body: string; createdAt: string }[];
      upcomingSessions: SessionDto[];
    };

const dateTime = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const formatDateTime = (iso: string): string => dateTime.format(new Date(iso));
export const formatDecimal = (value: number): string => String(value).replace(".", ",");

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

function toSession(dto: SessionDto): UpcomingSession {
  return {
    id: dto.id,
    course: dto.course.name,
    trainer: dto.trainer?.name ?? null,
    startsAt: formatDateTime(dto.startsAt),
    location: dto.location,
    capacity: dto.capacity,
    ...(dto.enrolled !== undefined ? { enrolled: dto.enrolled } : {}),
  };
}

export function toDashboardData(dto: MeDashboardDto): DashboardData {
  const sessions = dto.upcomingSessions.map(toSession);
  if (dto.role === "TRAINER") {
    const { weekSessions, learners, attendanceToRecord } = dto.totals;
    const { pendingGrades } = dto.alerts;
    const alerts: DashboardAlert[] = [];
    if (attendanceToRecord > 0) {
      alerts.push({ id: "attendance", tone: "warning", text: `${attendanceToRecord} ${plural(attendanceToRecord, "session terminée", "sessions terminées")} avec des présences à saisir` });
    }
    if (pendingGrades > 0) {
      alerts.push({ id: "grades", tone: "warning", text: `${pendingGrades} ${plural(pendingGrades, "évaluation", "évaluations")} avec des notes en attente` });
    }
    if (alerts.length === 0) alerts.push({ id: "ok", tone: "info", text: "Rien à traiter pour le moment." });
    return {
      stats: [
        { label: "Sessions cette semaine", value: String(weekSessions) },
        { label: "Apprenants suivis", value: String(learners) },
        { label: "Présences à saisir", value: String(attendanceToRecord) },
      ],
      sessions,
      alerts,
    };
  }
  const { courses, attendanceRate, average } = dto.totals;
  return {
    stats: [
      { label: "Formations en cours", value: String(courses) },
      { label: "Taux de présence", value: attendanceRate === null ? "—" : `${attendanceRate} %` },
      { label: "Moyenne générale", value: average === null ? "—" : `${formatDecimal(average)} / 20` },
    ],
    sessions,
    alerts: dto.announcements.map((a) => ({ id: a.id, tone: "info" as const, text: a.title, detail: a.body })),
  };
}
