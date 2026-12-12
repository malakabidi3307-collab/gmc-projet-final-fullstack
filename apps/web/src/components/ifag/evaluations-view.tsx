"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAsync, useResource } from "@/hooks/use-resource";
import { formatDecimal } from "@/lib/dashboard-adapter";
import { evaluations, getResults } from "@/lib/services";
import { GradesDialog } from "./grades-dialog";
import { PageHeader } from "./page-header";
import { DataBoundary, EmptyState } from "./state-views";
import { ToneBadge, type Tone } from "./tone-badge";
import type { EvaluationStatus, EvaluationSummary } from "@/types";

const STATUS: Record<EvaluationStatus, { label: string; tone: Tone }> = {
  validated: { label: "Validée", tone: "success" }, pending: { label: "En attente", tone: "warning" }, failed: { label: "Non validée", tone: "danger" },
};

// Formateur : évaluations de ses formations et saisie des notes (le backend limite aux formations de son périmètre).
export function EvaluationsView() {
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<EvaluationSummary | null>(null);
  const { data, loading, error, reload } = useResource(evaluations);
  const list = useMemo(() => data.filter((e) => `${e.title} ${e.course}`.toLowerCase().includes(q.toLowerCase())), [q, data]);
  const scored = data.reduce((sum, e) => sum + e.scored, 0);
  const validated = data.reduce((sum, e) => sum + e.validated, 0);

  return (
    <>
      <PageHeader title="Évaluations" description="Évaluations de vos formations et saisie des notes." />
      <DataBoundary loading={loading} error={error} onRetry={reload}>
        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <Card><CardHeader><CardTitle className="text-sm font-medium text-muted-foreground">Évaluations suivies</CardTitle></CardHeader><CardContent><p className="text-3xl font-bold">{data.length}</p></CardContent></Card>
          <Card><CardHeader><CardTitle className="text-sm font-medium text-muted-foreground">Notes saisies / validées</CardTitle></CardHeader><CardContent><p className="text-3xl font-bold">{scored} / {validated}</p></CardContent></Card>
        </div>
        <Input aria-label="Rechercher une évaluation" placeholder="Rechercher une évaluation ou une formation" className="mb-4 h-10 max-w-sm" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader><TableRow><TableHead>Évaluation</TableHead><TableHead>Formation</TableHead><TableHead>Notes saisies</TableHead><TableHead>Moyenne</TableHead><TableHead>Validées</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
            <TableBody>
              {list.length === 0 ? <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground">Aucune évaluation ne correspond à votre recherche.</TableCell></TableRow>
                : list.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-medium">{e.title}</TableCell>
                    <TableCell>{e.course}</TableCell>
                    <TableCell>{e.scored}</TableCell>
                    <TableCell>{e.average === null ? "—" : `${formatDecimal(e.average)} / ${e.max}`}</TableCell>
                    <TableCell>{e.validated}</TableCell>
                    <TableCell><Button size="sm" variant="outline" onClick={() => setEditing(e)}>Saisir les notes</Button></TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </div>
      </DataBoundary>
      {editing && <GradesDialog evaluation={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </>
  );
}

// Apprenant : ses résultats (la note n'apparaît que lorsqu'elle est finale).
export function ResultsView() {
  const [q, setQ] = useState("");
  const { data, loading, error, reload } = useAsync(getResults, []);
  const all = useMemo(() => data ?? [], [data]);
  const list = useMemo(() => all.filter((e) => `${e.title} ${e.course}`.toLowerCase().includes(q.toLowerCase())), [q, all]);
  const graded = all.filter((e) => e.score !== null && e.max > 0);
  const average = graded.length === 0 ? null : Math.round((graded.reduce((s, e) => s + ((e.score as number) / e.max) * 20, 0) / graded.length) * 10) / 10;
  const validated = all.filter((e) => e.status === "validated").length;
  const pct = all.length === 0 ? 0 : Math.round((validated / all.length) * 100);

  return (
    <>
      <PageHeader title="Mes résultats" description="Résultats et progression par formation." />
      <DataBoundary loading={loading} error={error} onRetry={reload}>
        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <Card><CardHeader><CardTitle className="text-sm font-medium text-muted-foreground">Moyenne des notes</CardTitle></CardHeader><CardContent><p className="text-3xl font-bold">{average === null ? "—" : formatDecimal(average)} / 20</p></CardContent></Card>
          <Card>
            <CardHeader><CardTitle className="text-sm font-medium text-muted-foreground">Évaluations validées</CardTitle></CardHeader>
            <CardContent>
              <p className="mb-2 text-3xl font-bold">{validated} / {all.length}</p>
              <div role="progressbar" aria-label="Évaluations validées" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2.5 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div>
            </CardContent>
          </Card>
        </div>
        {all.length === 0 ? <EmptyState title="Aucun résultat" description="Vos évaluations apparaîtront ici dès qu’elles seront planifiées." /> : (
          <>
            <Input aria-label="Rechercher une évaluation" placeholder="Rechercher une évaluation ou une formation" className="mb-4 h-10 max-w-sm" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="overflow-x-auto rounded-xl border bg-card">
              <Table>
                <TableHeader><TableRow><TableHead>Évaluation</TableHead><TableHead>Formation</TableHead><TableHead>Note</TableHead><TableHead>Statut</TableHead></TableRow></TableHeader>
                <TableBody>
                  {list.length === 0 ? <TableRow><TableCell colSpan={4} className="py-10 text-center text-muted-foreground">Aucune évaluation ne correspond à votre recherche.</TableCell></TableRow>
                    : list.map((e) => (
                      <TableRow key={e.id}>
                        <TableCell className="font-medium">{e.title}</TableCell><TableCell>{e.course}</TableCell>
                        <TableCell>{e.score === null ? "—" : `${e.score} / ${e.max}`}</TableCell>
                        <TableCell><ToneBadge tone={STATUS[e.status].tone}>{STATUS[e.status].label}</ToneBadge></TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </DataBoundary>
    </>
  );
}
