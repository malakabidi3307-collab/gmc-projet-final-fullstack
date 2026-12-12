// Logique pure de l'emploi du temps (aucun acces reseau) : semaine, decoupage par jour, mise en colonnes.
// Les dates de l'API sont en UTC ; l'affichage suit le fuseau du navigateur (jour et heure locaux).

export interface ScheduleSession {
  id: string;
  course: string;
  courseId: string;
  trainer: string | null;
  trainerId: string | null;
  location: string;
  startsAt: Date;
  endsAt: Date;
}

/** Un segment d'une session sur un jour (une session de plusieurs jours produit plusieurs segments). */
export interface DaySegment {
  key: string;
  sessionId: string;
  day: number; // 0 = lundi
  startMin: number; // minutes depuis 00:00 locale
  endMin: number;
  course: string;
  trainer: string | null;
  trainerId: string | null;
  location: string;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

export const DEFAULT_FIRST_HOUR = 8;
export const DEFAULT_LAST_HOUR = 18;

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days); // arithmetique de jours calendaires : sure au changement d'heure
  return d;
}

/** Lundi 00:00 (heure locale) de la semaine qui contient `date`. */
export function startOfWeek(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return addDays(d, -((d.getDay() + 6) % 7));
}

/** Periode [from, to[ envoyee a l'API pour une semaine. */
export function weekRange(weekStart: Date): { from: Date; to: Date } {
  return { from: weekStart, to: addDays(weekStart, 7) };
}

export function toSegments(sessions: readonly ScheduleSession[], weekStart: Date): DaySegment[] {
  const segments: DaySegment[] = [];
  for (const s of sessions) {
    for (let day = 0; day < 7; day += 1) {
      const dayStart = addDays(weekStart, day);
      const dayEnd = addDays(weekStart, day + 1);
      if (s.startsAt.getTime() >= dayEnd.getTime() || s.endsAt.getTime() <= dayStart.getTime()) continue;
      const from = s.startsAt.getTime() > dayStart.getTime() ? s.startsAt : dayStart;
      const to = s.endsAt.getTime() < dayEnd.getTime() ? s.endsAt : dayEnd;
      segments.push({
        key: `${s.id}:${day}`,
        sessionId: s.id,
        day,
        startMin: from.getHours() * 60 + from.getMinutes(),
        endMin: to.getTime() === dayEnd.getTime() ? 1440 : to.getHours() * 60 + to.getMinutes(),
        course: s.course,
        trainer: s.trainer,
        trainerId: s.trainerId,
        location: s.location,
        continuesBefore: s.startsAt.getTime() < dayStart.getTime(),
        continuesAfter: s.endsAt.getTime() > dayEnd.getTime(),
      });
    }
  }
  return segments.sort((a, b) => a.day - b.day || a.startMin - b.startMin || a.key.localeCompare(b.key));
}

/** Jours affiches : lundi a vendredi, etendus a dimanche si une session tombe le week-end. */
export function visibleDayCount(segments: readonly DaySegment[]): 5 | 7 {
  return segments.some((s) => s.day >= 5) ? 7 : 5;
}

/** Plage horaire affichee : 8 h a 18 h, elargie pour ne jamais masquer une session. */
export function visibleHours(segments: readonly DaySegment[]): { first: number; last: number } {
  if (segments.length === 0) return { first: DEFAULT_FIRST_HOUR, last: DEFAULT_LAST_HOUR };
  const first = Math.min(DEFAULT_FIRST_HOUR, Math.floor(Math.min(...segments.map((s) => s.startMin)) / 60));
  const last = Math.max(DEFAULT_LAST_HOUR, Math.ceil(Math.max(...segments.map((s) => s.endMin)) / 60));
  return { first, last };
}

export interface Placement {
  lane: number;
  lanes: number;
}

/** Colonnes cote a cote pour les segments qui se chevauchent dans une meme journee. */
export function placeInDay(segments: readonly DaySegment[]): Map<string, Placement> {
  const sorted = [...segments].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin || a.key.localeCompare(b.key));
  const result = new Map<string, Placement>();
  let cluster: { key: string; lane: number }[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const item of cluster) result.set(item.key, { lane: item.lane, lanes: laneEnds.length });
    cluster = [];
    laneEnds = [];
  };
  for (const s of sorted) {
    if (cluster.length > 0 && s.startMin >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= s.startMin);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(0);
    }
    laneEnds[lane] = s.endMin;
    clusterEnd = Math.max(clusterEnd, s.endMin);
    if (cluster.length === 0) clusterEnd = s.endMin;
    cluster.push({ key: s.key, lane });
  }
  flush();
  return result;
}

export const formatHour = (minutes: number): string =>
  `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export const NO_TRAINER = "none";

/** Formateurs presents dans les sessions chargees (liste du filtre), tries par nom. */
export function trainerOptions(sessions: readonly ScheduleSession[]): { id: string; name: string }[] {
  const byId = new Map<string, string>();
  for (const s of sessions) if (s.trainerId && s.trainer) byId.set(s.trainerId, s.trainer);
  return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "fr") || a.id.localeCompare(b.id));
}

export function filterByTrainer<T extends { trainerId: string | null }>(items: readonly T[], filter: string): T[] {
  if (filter === "all") return [...items];
  if (filter === NO_TRAINER) return items.filter((i) => i.trainerId === null);
  return items.filter((i) => i.trainerId === filter);
}
