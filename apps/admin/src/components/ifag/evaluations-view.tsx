"use client";

import { useMemo, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useResource } from "@/hooks/use-resource";
import { evaluations } from "@/lib/services";
import { ConfirmDialog } from "./confirm-dialog";
import { EvaluationDialog } from "./evaluation-dialog";
import { GradesDialog } from "./grades-dialog";
import { PageHeader } from "./page-header";
import { DataBoundary } from "./state-views";
import type { EvaluationSummary } from "@/types";

type DialogState = { mode: "create" } | { mode: "edit"; evaluation: EvaluationSummary } | null;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Erreur inattendue");
const fmt = (n: number) => n.toFixed(1).replace(".", ",");

export function EvaluationsView({ title = "Évaluations" }: { title?: string }) {
  const [q, setQ] = useState("");
  const { data, loading, error, reload, create, update, remove } = useResource(evaluations);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [grading, setGrading] = useState<EvaluationSummary | null>(null);
  const [target, setTarget] = useState<EvaluationSummary | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const list = useMemo(() => data.filter((e) => `${e.title} ${e.course}`.toLowerCase().includes(q.toLowerCase())), [q, data]);

  const scored = data.reduce((s, e) => s + e.scored, 0);
  const weighted = data.reduce((s, e) => s + (e.average === null ? 0 : (e.average / e.max) * e.scored), 0);
  const avg20 = scored > 0 ? (weighted / scored) * 20 : null;
  const validated = data.reduce((s, e) => s + e.validated, 0);
  const pct = scored > 0 ? Math.min(100, Math.round((validated / scored) * 100)) : 0;

  async function save(value: Omit<EvaluationSummary, "id">) {
    if (dialog?.mode === "edit") await update(dialog.evaluation.id, { title: value.title, max: value.max });
    else await create(value);
    setActionError(null);
    reload();
  }

  return (
    <>
      <PageHeader title={title} description="Résultats et progression par formation." actions={<Button onClick={() => setDialog({ mode: "create" })}>Nouvelle évaluation</Button>} />
      {actionError && <p role="alert" className="mb-4 rounded-lg bg-danger-soft p-3 text-sm text-destructive">{actionError}</p>}
      <DataBoundary loading={loading} error={error} onRetry={reload}>
      <div className="mb-4 grid gap-4 sm:grid-cols-2">
        <Card><CardHeader><CardTitle className="text-sm font-medium text-muted-foreground">Moyenne des notes</CardTitle></CardHeader><CardContent><p className="text-3xl font-bold">{avg20 === null ? "—" : `${fmt(avg20)} / 20`}</p></CardContent></Card>
        <Card>
          <CardHeader><CardTitle className="text-sm font-medium text-muted-foreground">Notes validées</CardTitle></CardHeader>
          <CardContent>
            <p className="mb-2 text-3xl font-bold">{validated} / {scored}</p>
            <div role="progressbar" aria-label="Notes validées" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2.5 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div>
          </CardContent>
        </Card>
      </div>
      <Input aria-label="Rechercher une évaluation" placeholder="Rechercher une évaluation ou une formation" className="mb-4 h-10 max-w-sm" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Évaluation</TableHead><TableHead>Formation</TableHead><TableHead>Notes saisies</TableHead><TableHead>Moyenne</TableHead><TableHead>Validées</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {list.length === 0 ? <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground">Aucune évaluation ne correspond à votre recherche.</TableCell></TableRow>
              : list.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="font-medium">{e.title}</TableCell>
                  <TableCell>{e.course}</TableCell>
                  <TableCell>{e.scored}</TableCell>
                  <TableCell>{e.average === null ? "—" : `${fmt(e.average)} / ${e.max}`}</TableCell>
                  <TableCell>{e.validated}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" className="mr-2" onClick={() => setGrading(e)}>Notes</Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`Actions pour ${e.title}`} />}><MoreHorizontal /></DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setDialog({ mode: "edit", evaluation: e })}>Modifier</DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onClick={() => setTarget(e)}>Supprimer</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
      </div>
      </DataBoundary>
      {dialog && (
        <EvaluationDialog
          key={dialog.mode === "edit" ? dialog.evaluation.id : "new"}
          evaluation={dialog.mode === "edit" ? dialog.evaluation : null}
          onClose={() => setDialog(null)}
          onSubmit={save}
        />
      )}
      {grading && <GradesDialog key={grading.id} evaluation={grading} onClose={() => setGrading(null)} onSaved={() => { setActionError(null); reload(); }} />}
      <ConfirmDialog open={!!target} onOpenChange={(o) => !o && setTarget(null)} confirmLabel="Supprimer l'évaluation"
        title="Supprimer cette évaluation ?" description={`« ${target?.title ?? ""} » sera supprimée définitivement. Impossible si des notes y sont enregistrées.`}
        onConfirm={() => { if (target) void remove(target.id).then(() => setActionError(null), (e) => setActionError(messageOf(e))); }} />
    </>
  );
}