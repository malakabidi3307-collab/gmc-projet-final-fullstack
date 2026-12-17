"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAsync } from "@/hooks/use-resource";
import { courses } from "@/lib/services";
import type { EvaluationSummary } from "@/types";

type Errors = Partial<Record<"title" | "course" | "max", string>>;

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>{children}
      {error && <p id={`${id}-err`} className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

/** Monte seulement quand le dialogue est ouvert : l'etat repart de zero a chaque ouverture. */
export function EvaluationDialog({ evaluation, onClose, onSubmit }: {
  evaluation: EvaluationSummary | null;
  onClose: () => void;
  onSubmit: (value: Omit<EvaluationSummary, "id">) => Promise<void>;
}) {
  const editing = evaluation !== null;
  const coursesState = useAsync(() => courses.list(), []);
  const options = (coursesState.data ?? []).filter((c) => c.status !== "archived");

  const [v, setV] = useState({
    title: evaluation?.title ?? "",
    course: evaluation?.courseId ?? "none",
    max: evaluation ? String(evaluation.max) : "20",
  });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const courseName = editing ? evaluation.course : (options.find((c) => c.id === v.course)?.name ?? "");
  const courseLabel = editing ? evaluation.course : coursesState.loading ? "Chargement…" : (courseName || "Choisir une formation");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const err: Errors = {};
    const max = Number(v.max);
    if (v.title.trim().length < 2) err.title = "Le titre est obligatoire (2 caractères minimum).";
    if (!editing && v.course === "none") err.course = "Choisissez une formation.";
    if (!Number.isInteger(max) || max < 1 || max > 1000) err.max = "Indiquez un maximum entier (1 à 1000).";
    setErrors(err); setFormError(null);
    if (Object.keys(err).length) return;
    setSaving(true);
    try {
      await onSubmit({
        title: v.title.trim(),
        course: courseName,
        courseId: editing ? evaluation.courseId : v.course,
        max,
        scored: 0, average: null, validated: 0,
      });
      onClose();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "L'enregistrement a échoué.");
      setSaving(false);
    }
  }

  const inv = (k: keyof Errors) => ({ "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `${k}-err` : undefined });

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? "Modifier l'évaluation" : "Nouvelle évaluation"}</DialogTitle>
            <DialogDescription>
              {editing ? "La formation d'une évaluation ne peut pas être changée. Le maximum ne peut pas passer sous une note existante." : "Les notes se saisissent ensuite, apprenant par apprenant."}
            </DialogDescription>
          </DialogHeader>
          {formError && <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-destructive">{formError}</p>}
          <Field id="title" label="Titre" error={errors.title}><Input id="title" value={v.title} onChange={(e) => { setV((s) => ({ ...s, title: e.target.value })); setFormError(null); }} maxLength={150} {...inv("title")} /></Field>
          <Field id="course" label="Formation" error={errors.course}>
            <Select value={editing ? evaluation.courseId : v.course} onValueChange={(c) => setV((s) => ({ ...s, course: c ?? "none" }))} disabled={editing || coursesState.loading}>
              <SelectTrigger id="course" className="h-10 w-full" {...inv("course")}><SelectValue>{courseLabel}</SelectValue></SelectTrigger>
              <SelectContent>{options.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
            </Select>
            {coursesState.error && <p className="text-sm text-destructive">Impossible de charger les formations. <button type="button" className="underline underline-offset-4" onClick={coursesState.reload}>Réessayer</button></p>}
          </Field>
          <Field id="max" label="Note maximale" error={errors.max}><Input id="max" type="number" min={1} max={1000} value={v.max} onChange={(e) => { setV((s) => ({ ...s, max: e.target.value })); setFormError(null); }} {...inv("max")} /></Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
            <Button type="submit" disabled={saving}>{saving ? "Enregistrement…" : editing ? "Enregistrer" : "Créer l'évaluation"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}