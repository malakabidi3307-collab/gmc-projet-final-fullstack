"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAsync } from "@/hooks/use-resource";
import { courses, students, trainers } from "@/lib/services";
import { enrollmentsBinding, type EnrollmentDto } from "@/lib/adapters/enrollments";
import { apiFetch } from "@/lib/api";
import { coursesBinding, type CourseDto } from "@/lib/adapters/courses";
import { sessionsBinding, type SessionDto } from "@/lib/adapters/sessions";
import { PageHeader } from "./page-header";
import { PersonCell } from "./person-cell";
import { DataBoundary, EmptyState } from "./state-views";
import { StatusBadge } from "./status-badge";
import { ToneBadge } from "./tone-badge";

const Info = ({ label, children }: { label: string; children: ReactNode }) => (
  <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt><dd className="text-sm font-medium">{children}</dd></div>
);
const Back = ({ href, label }: { href: string; label: string }) => <Button variant="outline" nativeButton={false} render={<Link href={href} />}>{label}</Button>;

export function CourseDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: c, loading, error, reload } = useAsync(() => courses.get(id), [id]);
  return (
    <>
      <PageHeader title={c?.name ?? "Formation"} description="Détail de la formation" actions={<><Back href={`/formations/${id}/modifier`} label="Modifier" /><Back href="/formations" label="Retour aux formations" /></>} />
      <DataBoundary loading={loading} error={error} onRetry={reload}>
        {!c ? <EmptyState title="Formation introuvable" /> : (
          <Card><CardContent className="grid gap-4 pt-6 sm:grid-cols-3">
            <dl className="contents">
              <Info label="Catégorie">{c.category}</Info><Info label="Responsable">{c.trainer ?? "Non assigné"}</Info>
              <Info label="Statut"><StatusBadge status={c.status} /></Info><Info label="Inscrits">{c.enrolled}</Info>
              <Info label="Durée">{c.durationHours} h</Info><Info label="Mise à jour">{c.updatedAt}</Info>
            </dl>
            {c.description && <p className="text-sm text-muted-foreground sm:col-span-3">{c.description}</p>}
          </CardContent></Card>
        )}
      </DataBoundary>
    </>
  );
}

export function StudentDetail() {
  const { id } = useParams<{ id: string }>();
  const s = useAsync(() => students.get(id), [id]);
  const en = useAsync(async () => (await apiFetch<{ data: EnrollmentDto[] }>(`/enrollments?studentId=${encodeURIComponent(id)}&pageSize=100`)).data.map((e) => enrollmentsBinding.fromApi(e)), [id]);
  const mine = en.data ?? [];
  return (
    <>
      <PageHeader title={s.data?.name ?? "Apprenant"} description="Profil de l’apprenant" actions={<Back href="/apprenants" label="Retour aux apprenants" />} />
      <DataBoundary loading={s.loading || en.loading} error={s.error ?? en.error} onRetry={() => { s.reload(); en.reload(); }}>
        {!s.data ? <EmptyState title="Apprenant introuvable" /> : (
          <div className="grid gap-4">
            <Card><CardContent className="grid gap-4 pt-6 sm:grid-cols-3"><PersonCell name={s.data.name} subtitle={s.data.email} /><Info label="Inscrit le">{s.data.joinedAt}</Info><Info label="Formations">{s.data.courses}</Info></CardContent></Card>
            <Card><CardHeader><CardTitle>Formations suivies</CardTitle></CardHeader><CardContent className="divide-y text-sm">
              {mine.length === 0 && <p className="text-muted-foreground">Aucune inscription.</p>}
              {mine.map((e) => <p key={e.id} className="flex justify-between py-2"><span>{e.course}</span><ToneBadge tone={e.status === "confirmed" ? "success" : e.status === "pending" ? "warning" : "neutral"}>{e.status === "confirmed" ? "Confirmée" : e.status === "pending" ? "En attente" : "Annulée"}</ToneBadge></p>)}
            </CardContent></Card>
            {/* TODO(API): GET /api/students/:id/attendance et /api/students/:id/results */}
            <EmptyState title="Historique de présence et résultats" description="Ces données apparaîtront une fois les routes /api/students/:id/attendance et /results disponibles." />
          </div>
        )}
      </DataBoundary>
    </>
  );
}

export function TrainerDetail() {
  const { id } = useParams<{ id: string }>();
  const t = useAsync(() => trainers.get(id), [id]);
  const rel = useAsync(async () => {
    const q = encodeURIComponent(id);
    const [cs, ss] = await Promise.all([
      apiFetch<{ data: CourseDto[] }>(`/courses?trainerId=${q}&pageSize=100`),
      apiFetch<{ data: SessionDto[] }>(`/training-sessions?trainerId=${q}&pageSize=100&sort=startsAt`),
    ]);
    return {
      courses: cs.data.map((c) => coursesBinding.fromApi(c)),
      sessions: ss.data.map((s) => sessionsBinding.fromApi(s)),
    };
  }, [id]);
  return (
    <>
      <PageHeader title={t.data?.name ?? "Formateur"} description="Profil du formateur" actions={<Back href="/formateurs" label="Retour aux formateurs" />} />
      <DataBoundary loading={t.loading || rel.loading} error={t.error ?? rel.error} onRetry={() => { t.reload(); rel.reload(); }}>
        {!t.data ? <EmptyState title="Formateur introuvable" /> : (
          <div className="grid gap-4">
            <Card><CardContent className="grid gap-4 pt-6 sm:grid-cols-3"><PersonCell name={t.data.name} subtitle={t.data.email} /><Info label="Spécialité">{t.data.specialty}</Info><Info label="Activité">{t.data.courses} formation(s) · {t.data.sessions} session(s)</Info></CardContent></Card>
            <Card><CardHeader><CardTitle>Formations</CardTitle></CardHeader><CardContent className="divide-y text-sm">
              {rel.data?.courses.length === 0 && <p className="text-muted-foreground">Aucune formation.</p>}
              {rel.data?.courses.map((c) => <p key={c.id} className="flex justify-between py-2"><span>{c.name}</span><StatusBadge status={c.status} /></p>)}
            </CardContent></Card>
            <Card><CardHeader><CardTitle>Sessions</CardTitle></CardHeader><CardContent className="divide-y text-sm">
              {rel.data?.sessions.length === 0 && <p className="text-muted-foreground">Aucune session.</p>}
              {rel.data?.sessions.map((s) => <p key={s.id} className="py-2">{s.course} · {s.start} → {s.end} · {s.location}</p>)}
            </CardContent></Card>
          </div>
        )}
      </DataBoundary>
    </>
  );
}