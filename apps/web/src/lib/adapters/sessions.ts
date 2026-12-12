import type { SessionRow, SessionStatus } from "@/types";

/** Contrat de GET /api/training-sessions (un element de { data }). */
export interface SessionDto {
  id: string;
  startsAt: string;
  endsAt: string;
  location: string;
  capacity: number;
  course: { id: string; name: string };
  trainer: { id: string; name: string } | null;
}

const dayFormat = new Intl.DateTimeFormat("fr-FR");
const hourFormat = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });

// Statut deduit de faits connus uniquement (l'API ne renvoie ni inscrits ni statut).
function statusOf(dto: SessionDto): SessionStatus {
  if (new Date(dto.endsAt).getTime() < Date.now()) return "ended";
  if (!dto.trainer) return "no-trainer";
  return "open";
}

export function toSessionRow(dto: SessionDto): SessionRow {
  const start = new Date(dto.startsAt);
  const end = new Date(dto.endsAt);
  return {
    id: dto.id,
    course: dto.course.name,
    courseId: dto.course.id,
    trainer: dto.trainer?.name ?? null,
    trainerId: dto.trainer?.id ?? null,
    start: dayFormat.format(start),
    end: dayFormat.format(end),
    time: `${hourFormat.format(start)}–${hourFormat.format(end)}`,
    startsAtIso: dto.startsAt,
    endsAtIso: dto.endsAt,
    location: dto.location,
    capacity: dto.capacity,
    status: statusOf(dto),
  };
}
