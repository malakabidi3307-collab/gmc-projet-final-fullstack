"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAsync } from "@/hooks/use-resource";
import {
  NO_TRAINER, addDays, filterByTrainer, formatHour, placeInDay, startOfWeek, toSegments, trainerOptions, visibleDayCount, visibleHours, weekRange,
} from "@/lib/schedule";
import { getSchedule } from "@/lib/services";
import { PageHeader } from "./page-header";
import { DataBoundary } from "./state-views";

const DAYS = ["Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam.", "Dim."];
const ROW = 56; // hauteur d'une heure (px)
const rangeFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" });
const yearFormat = new Intl.DateTimeFormat("fr-FR", { year: "numeric" });

export function WeekSchedule() {
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [trainer, setTrainer] = useState("all");
  const { data, loading, error, reload } = useAsync(() => {
    const { from, to } = weekRange(weekStart);
    return getSchedule(from, to);
  }, [weekStart.getTime()]);

  const sessions = useMemo(() => data ?? [], [data]);
  const trainers = useMemo(() => trainerOptions(sessions), [sessions]);
  const segments = useMemo(() => filterByTrainer(toSegments(sessions, weekStart), trainer), [sessions, weekStart, trainer]);
  const dayCount = visibleDayCount(segments);
  const { first, last } = visibleHours(segments);
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const lastDay = addDays(weekStart, dayCount - 1);
  const filterLabel = trainer === "all" ? "Tous les formateurs" : trainer === NO_TRAINER ? "Sans formateur" : (trainers.find((t) => t.id === trainer)?.name ?? "Formateur");

  return (
    <>
      <PageHeader
        title="Emploi du temps"
        description={`Semaine du ${rangeFormat.format(weekStart)} au ${rangeFormat.format(lastDay)} ${yearFormat.format(lastDay)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select value={trainer} onValueChange={(v) => setTrainer(v ?? "all")}>
              <SelectTrigger aria-label="Filtrer par formateur" className="h-10 w-48"><SelectValue>{filterLabel}</SelectValue></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous les formateurs</SelectItem>
                <SelectItem value={NO_TRAINER}>Sans formateur</SelectItem>
                {trainers.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
              </SelectContent>
            </Select>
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
        {segments.length === 0 && <p className="mt-4 text-sm text-muted-foreground">Aucune session programmée cette semaine pour ce filtre.</p>}
      </DataBoundary>
    </>
  );
}
