"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAsync } from "@/hooks/use-resource";
import { addDays, formatHour, placeInDay, startOfWeek, toSegments, visibleDayCount, visibleHours, weekRange } from "@/lib/schedule";
import { getSchedule } from "@/lib/services";
import { PageHeader } from "./page-header";
import { useCurrentUser } from "./role-context";
import { DataBoundary } from "./state-views";

const DAYS = ["Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam.", "Dim."];
const ROW = 56; // hauteur d'une heure (px)
const rangeFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" });
const yearFormat = new Intl.DateTimeFormat("fr-FR", { year: "numeric" });

// Formateur : « Mon emploi du temps » (ses sessions). Apprenant : « Mon planning » (sessions de ses formations).
// Le périmètre est appliqué par le backend ; le filtre « mes sessions » du formateur n'est qu'un affinage d'affichage.
export function WeekSchedule() {
  const { user } = useCurrentUser();
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const { data, loading, error, reload } = useAsync(() => {
    const { from, to } = weekRange(weekStart);
    return getSchedule(from, to);
  }, [weekStart.getTime()]);

  const sessions = useMemo(() => (data ?? []).filter((s) => user.role !== "trainer" || s.trainerId === user.id), [data, user.role, user.id]);
  const segments = useMemo(() => toSegments(sessions, weekStart), [sessions, weekStart]);
  const dayCount = visibleDayCount(segments);
  const { first, last } = visibleHours(segments);
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const lastDay = addDays(weekStart, dayCount - 1);

  return (
    <>
      <PageHeader
        title={user.role === "trainer" ? "Mon emploi du temps" : "Mon planning"}
        description={`Semaine du ${rangeFormat.format(weekStart)} au ${rangeFormat.format(lastDay)} ${yearFormat.format(lastDay)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="icon" aria-label="Semaine précédente" onClick={() => setWeekStart((w) => addDays(w, -7))}><ChevronLeft /></Button>
            <Button variant="outline" onClick={() => setWeekStart(startOfWeek(new Date()))}>Aujourd’hui</Button>
            <Button variant="outline" size="icon" aria-label="Semaine suivante" onClick={() => setWeekStart((w) => addDays(w, 7))}><ChevronRight /></Button>
          </div>
        }
      />
      <DataBoundary loading={loading} error={error} onRetry={reload}>
        <div className="overflow-x-auto rounded-xl border bg-card">
          <div className="min-w-[760px]">
            <div className="grid border-b text-sm font-semibold" style={{ gridTemplateColumns: `4rem repeat(${dayCount}, 1fr)` }}>
              <span />
              {Array.from({ length: dayCount }, (_, d) => <span key={d} className="border-l p-3">{DAYS[d]} {addDays(weekStart, d).getDate()}</span>)}
            </div>
            <div className="grid" style={{ gridTemplateColumns: `4rem repeat(${dayCount}, 1fr)` }}>
              <div>
                {hours.map((h) => <span key={h} className="block border-b p-2 text-xs text-muted-foreground" style={{ height: ROW }}>{formatHour(h * 60)}</span>)}
              </div>
              {Array.from({ length: dayCount }, (_, d) => {
                const daySegments = segments.filter((s) => s.day === d);
                const placement = placeInDay(daySegments);
                return (
                  <div key={d} className="relative border-l" data-testid={`day-${d}`}>
                    {hours.map((h) => <div key={h} className="border-b" style={{ height: ROW }} />)}
                    {daySegments.map((s) => {
                      const spot = placement.get(s.key) ?? { lane: 0, lanes: 1 };
                      return (
                        <article
                          key={s.key}
                          aria-label={`${s.course}, ${formatHour(s.startMin)} à ${formatHour(s.endMin)}`}
                          className="absolute z-10 overflow-hidden rounded-lg bg-secondary p-2 text-xs text-secondary-foreground"
                          style={{
                            top: ((s.startMin - first * 60) / 60) * ROW + 1,
                            height: Math.max(((s.endMin - s.startMin) / 60) * ROW - 2, 20),
                            left: `calc(${(spot.lane / spot.lanes) * 100}% + 2px)`,
                            width: `calc(${100 / spot.lanes}% - 4px)`,
                          }}
                        >
                          <p className="font-semibold">{s.course}</p>
                          <p>{s.continuesBefore ? "…" : formatHour(s.startMin)}–{s.continuesAfter ? "…" : formatHour(s.endMin)} · {s.location}</p>
                          <p>{s.trainer ?? "Sans formateur"}</p>
                        </article>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        {segments.length === 0 && <p className="mt-4 text-sm text-muted-foreground">Aucune session programmée cette semaine.</p>}
      </DataBoundary>
    </>
  );
}
