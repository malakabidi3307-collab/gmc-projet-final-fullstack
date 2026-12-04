"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAsync } from "@/hooks/use-resource";
import { getGrades, saveGrades } from "@/lib/evaluation-grades";
import { PersonCell } from "./person-cell";
import { DataBoundary } from "./state-views";
import type { EvaluationStatus, EvaluationSummary, GradeRow } from "@/types";

const STATUSES: Record<EvaluationStatus, string> = { pending: "En attente", validated: "Validée", failed: "Non validée" };
interface Edit { score: string; status: EvaluationStatus }

export function GradesDialog({ evaluation, onClose, onSaved }: {
  evaluation: EvaluationSummary;
  onClose: () => void;
  onSaved: () => void;
}) {
  const grades = useAsync(() => getGrades(evaluation.id), [evaluation.id]);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const rows = grades.data ?? [];

  const valueOf = (r: GradeRow): Edit => edits[r.studentId] ?? { score: r.score === null ? "" : String(r.score), status: r.status };
  const patch = (r: GradeRow, change: Partial<Edit>) => {
    setEdits((s) => ({ ...s, [r.studentId]: { ...valueOf(r), ...change } }));
    setFormError(null);
  };
  const changed = Object.keys(edits).length;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const records: Pick<GradeRow, "studentId" | "score" | "status">[] = [];
    for (const r of rows) {
      const edit = edits[r.studentId];
      if (!edit) continue;
      const text = edit.score.trim().replace(",", ".");
      const score = text === "" ? null : Number(text);
      if (score !== null && (Number.isNaN(score) || score < 0 || score > evaluation.max)) {
        setFormError(`La note de ${r.name} doit être comprise entre 0 et ${evaluation.max}.`);
        return;
      }
      records.push({ studentId: r.studentId, score, status: edit.status });
    }
    if (records.length === 0) return;
    setSaving(true); setFormError(null);
    try {
      await saveGrades(evaluation.id, records);
      onSaved();
      onClose();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "L'enregistrement a échoué.");
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Notes : {evaluation.title}</DialogTitle>
            <DialogDescription>{evaluation.course} · note maximale {evaluation.max}. Seules les lignes modifiées sont enregistrées.</DialogDescription>
          </DialogHeader>
          {formError && <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-destructive">{formError}</p>}
          <DataBoundary loading={grades.loading} error={grades.error} onRetry={grades.reload}>
            {rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucun apprenant inscrit à cette formation.</p>
            ) : (
              <div className="grid max-h-[55vh] gap-3 overflow-y-auto pr-1">
                {rows.map((r) => {
                  const value = valueOf(r);
                  return (
                    <div key={r.studentId} className="flex flex-wrap items-center justify-between gap-3 border-t pt-3 first:border-0 first:pt-0">
                      <PersonCell name={r.name} />
                      <div className="flex items-center gap-2">
                        <Input aria-label={`Note de ${r.name}`} type="number" step="any" min={0} max={evaluation.max} className="h-9 w-24" value={value.score} onChange={(e) => patch(r, { score: e.target.value })} />
                        <span className="text-sm text-muted-foreground">/ {evaluation.max}</span>
                        <Select value={value.status} onValueChange={(s) => s && patch(r, { status: s as EvaluationStatus })}>
                          <SelectTrigger aria-label={`Statut de ${r.name}`} className="h-9 w-36"><SelectValue>{STATUSES[value.status]}</SelectValue></SelectTrigger>
                          <SelectContent>{Object.entries(STATUSES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </DataBoundary>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
            <Button type="submit" disabled={saving || changed === 0}>{saving ? "Enregistrement…" : `Enregistrer${changed ? ` (${changed})` : ""}`}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}