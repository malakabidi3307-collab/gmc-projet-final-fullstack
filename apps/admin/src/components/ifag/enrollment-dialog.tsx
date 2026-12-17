"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAsync } from "@/hooks/use-resource";
import { listLearnerOptions } from "@/lib/learner-options";
import { courses } from "@/lib/services";
import type { Enrollment } from "@/types";

type Errors = Partial<Record<"student" | "course", string>>;
const STATUSES: Record<string, string> = { pending: "En attente", confirmed: "Confirmée" };

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>{children}
      {error && <p id={`${id}-err`} className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

/** Monte seulement quand le dialogue est ouvert : l'etat repart de zero a chaque ouverture. */
export function EnrollmentDialog({ onClose, onSubmit }: {
  onClose: () => void;
  onSubmit: (value: Omit<Enrollment, "id">) => Promise<void>;
}) {
  const learnersState = useAsync(listLearnerOptions, []);
  const coursesState = useAsync(() => courses.list(), []);
  const learners = learnersState.data ?? [];
  // L'API n'accepte les inscriptions que sur les formations publiees.
  const openCourses = (coursesState.data ?? []).filter((c) => c.status === "published");

  const [v, setV] = useState({ student: "none", course: "none", status: "pending" });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const learner = learners.find((l) => l.id === v.student);
  const course = openCourses.find((c) => c.id === v.course);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const err: Errors = {};
    if (!learner) err.student = "Choisissez un apprenant.";
    if (!course) err.course = "Choisissez une formation.";
    setErrors(err); setFormError(null);
    if (!learner || !course) return;
    setSaving(true);
    try {
      await onSubmit({
        studentId: learner.id,
        student: learner.name,
        courseId: course.id,
        course: course.name,
        date: "",
        status: v.status === "confirmed" ? "confirmed" : "pending",
      });
      onClose();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "L'enregistrement a échoué.");
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Nouvelle inscription</DialogTitle>
            <DialogDescription>Seules les formations publiées acceptent des inscriptions. Une inscription annulée est réactivée.</DialogDescription>
          </DialogHeader>
          {formError && <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-destructive">{formError}</p>}
          <Field id="student" label="Apprenant" error={errors.student}>
            <Select value={v.student} onValueChange={(s) => setV((x) => ({ ...x, student: s ?? "none" }))} disabled={learnersState.loading}>
              <SelectTrigger id="student" className="h-10 w-full" aria-invalid={!!errors.student}>
                <SelectValue>{learnersState.loading ? "Chargement…" : (learner ? `${learner.name} (${learner.email})` : "Choisir un apprenant")}</SelectValue>
              </SelectTrigger>
              <SelectContent>{learners.map((l) => <SelectItem key={l.id} value={l.id}>{l.name} ({l.email})</SelectItem>)}</SelectContent>
            </Select>
            {learnersState.error && <p className="text-sm text-destructive">Impossible de charger les apprenants. <button type="button" className="underline underline-offset-4" onClick={learnersState.reload}>Réessayer</button></p>}
          </Field>
          <Field id="course" label="Formation" error={errors.course}>
            <Select value={v.course} onValueChange={(c) => setV((x) => ({ ...x, course: c ?? "none" }))} disabled={coursesState.loading}>
              <SelectTrigger id="course" className="h-10 w-full" aria-invalid={!!errors.course}>
                <SelectValue>{coursesState.loading ? "Chargement…" : (course?.name ?? "Choisir une formation")}</SelectValue>
              </SelectTrigger>
              <SelectContent>{openCourses.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
            </Select>
            {coursesState.error && <p className="text-sm text-destructive">Impossible de charger les formations. <button type="button" className="underline underline-offset-4" onClick={coursesState.reload}>Réessayer</button></p>}
          </Field>
          <Field id="status" label="Statut initial">
            <Select value={v.status} onValueChange={(s) => setV((x) => ({ ...x, status: s ?? "pending" }))}>
              <SelectTrigger id="status" className="h-10 w-full"><SelectValue>{STATUSES[v.status]}</SelectValue></SelectTrigger>
              <SelectContent>{Object.entries(STATUSES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
            <Button type="submit" disabled={saving}>{saving ? "Enregistrement…" : "Inscrire"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}