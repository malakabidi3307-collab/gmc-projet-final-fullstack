"use client";

import { useState } from "react";
import { useResource } from "@/hooks/use-resource";
import { students } from "@/lib/services";
import { PageHeader } from "./page-header";
import { DataBoundary } from "./state-views";
import { StudentTable } from "./student-table";

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Erreur inattendue");

export function StudentsView() {
  const { data, loading, error, reload, update } = useResource(students);
  const [actionError, setActionError] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Apprenants" description="Consultez les comptes des apprenants. Création et rôles dans « Utilisateurs »." />
      {actionError && <p role="alert" className="mb-4 rounded-lg bg-danger-soft p-3 text-sm text-destructive">{actionError}</p>}
      <DataBoundary loading={loading} error={error} onRetry={reload}>
        <StudentTable
          students={data}
          onDisable={(id) => void update(id, { status: "disabled" }).then(() => setActionError(null), (e) => setActionError(messageOf(e)))}
        />
      </DataBoundary>
    </>
  );
}