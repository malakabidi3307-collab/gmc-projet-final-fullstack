"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAsync, useResource } from "@/hooks/use-resource";
import { formatDecimal } from "@/lib/dashboard-adapter";
import { cancelEnrollment, courses, getProgress } from "@/lib/services";
import { ConfirmDialog } from "./confirm-dialog";
import { PageHeader } from "./page-header";
import { useCurrentUser } from "./role-context";
import { DataBoundary, EmptyState } from "./state-views";
import { StatusBadge } from "./status-badge";
import type { LearnerCourse } from "@/types";

function Bar({ value, label }: { value: number; label: string }) {
  return <div role="progressbar" aria-label={`Progression ${label}`} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} className="h-2.5 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${value}%` }} /></div>;
}

// /formations : « Mes formations » pour le formateur (ses formations) et l'apprenant (ses inscriptions).
export function FormationsPage() {
  const { user } = useCurrentUser();
  return user.role === "trainer" ? <TrainerCourses /> : <LearnerCourses />;
}
export const MyCoursesView = FormationsPage;

function TrainerCourses() {
  const cs = useResource(courses);
  return (
    <>
      <PageHeader title="Mes formations" description="Formations dont vous êtes responsable." />
      <DataBoundary loading={cs.loading} error={cs.error} onRetry={cs.reload}>
        {cs.data.length === 0 ? <EmptyState title="Aucune formation" /> : (
          <div className="grid gap-4 sm:grid-cols-2">
            {cs.data.map((c) => (
              <Card key={c.id}><CardHeader><CardTitle>{c.name}</CardTitle></CardHeader><CardContent className="grid gap-2 text-sm"><p>{c.category} · {c.durationHours} h</p><p>{c.enrolled} inscrit(s)</p><div><StatusBadge status={c.status} /></div></CardContent></Card>
            ))}
          </div>
        )}
      </DataBoundary>
    </>
  );
}

function LearnerCourses() {
  const lc = useAsync(getProgress, []);
  const [target, setTarget] = useState<LearnerCourse | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function cancel(course: LearnerCourse) {
    setActionError(null);
    try {
      await cancelEnrollment(course.enrollmentId);
      lc.reload();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "L’annulation a échoué.");
    }
  }

  const rows = lc.data ?? [];
  return (
    <>
      <PageHeader title="Mes formations" description="Formations auxquelles vous êtes inscrit(e)." />
      {actionError && <p role="alert" className="mb-4 rounded-lg border border-destructive p-3 text-sm text-destructive">{actionError}</p>}
      <DataBoundary loading={lc.loading} error={lc.error} onRetry={lc.reload}>
        {rows.length === 0 ? <EmptyState title="Aucune formation" /> : (
          <div className="grid gap-4 sm:grid-cols-2">
            {rows.map((c) => (
              <Card key={c.id}>
                <CardHeader><CardTitle>{c.name}</CardTitle></CardHeader>
                <CardContent className="grid gap-2 text-sm">
                  <p>Formateur : {c.trainer ?? "Non assigné"}</p>
                  <Bar value={c.progress} label={c.name} />
                  <p>{c.progress} % · Prochaine session : {c.nextSession ?? "—"}</p>
                  {c.enrollmentStatus === "pending" && <p className="text-warning">Inscription en attente de confirmation</p>}
                  <div><Button variant="outline" size="sm" onClick={() => setTarget(c)}>Annuler mon inscription</Button></div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </DataBoundary>
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => { if (!open) setTarget(null); }}
        title="Annuler cette inscription ?"
        description={`Vous quitterez la formation « ${target?.name ?? ""} ». Pour vous réinscrire, il faudra contacter l’administration.`}
        confirmLabel="Annuler l’inscription"
        onConfirm={() => { if (target) void cancel(target); }}
      />
    </>
  );
}

export function ProgressView() {
  const lc = useAsync(getProgress, []);
  return (
    <>
      <PageHeader title="Ma progression" description="Avancement dans chacune de vos formations." />
      <DataBoundary loading={lc.loading} error={lc.error} onRetry={lc.reload}>
        {(lc.data ?? []).length === 0 ? <EmptyState title="Aucune formation" /> : (
          <Card><CardContent className="grid gap-6 pt-6">
            {(lc.data ?? []).map((c) => (
              <div key={c.id}>
                <div className="mb-1 flex justify-between text-sm"><strong>{c.name}</strong><span>{c.progress} %</span></div>
                <Bar value={c.progress} label={c.name} />
                <p className="mt-1 text-sm text-muted-foreground">
                  Présence : {c.attendanceRate === null ? "—" : `${c.attendanceRate} %`} · Moyenne : {c.average === null ? "—" : `${formatDecimal(c.average)} / 20`}
                </p>
              </div>
            ))}
          </CardContent></Card>
        )}
      </DataBoundary>
    </>
  );
}
