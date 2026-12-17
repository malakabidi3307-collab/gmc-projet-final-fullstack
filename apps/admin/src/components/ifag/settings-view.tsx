"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAsync } from "@/hooks/use-resource";
import { getSettings, saveSettings } from "@/lib/services";
import type { PlatformSettings } from "@/types";
import { PageHeader } from "./page-header";
import { DataBoundary } from "./state-views";

type Toggle = "emailSessions" | "emailEnrollments" | "weeklyReport";

export function SettingsView() {
  const q = useAsync(getSettings, []);
  return (
    <>
      <PageHeader title="Paramètres" description="Configuration de la plateforme." />
      <DataBoundary loading={q.loading} error={q.error} onRetry={q.reload}>
        {q.data && <SettingsForm initial={q.data} />}
      </DataBoundary>
    </>
  );
}

function SettingsForm({ initial }: { initial: PlatformSettings }) {
  const [saved, setSaved] = useState(initial);
  const [s, setS] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const organizationInvalid = s.organization.trim().length < 2 || s.organization.trim().length > 120;
  const dirty = (Object.keys(s) as (keyof PlatformSettings)[]).some((k) => s[k] !== saved[k]);

  const toggle = (k: Toggle, label: string) => (
    <Label htmlFor={k} className="font-normal"><Checkbox id={k} checked={s[k]} onCheckedChange={(c) => setS({ ...s, [k]: c === true })} />{label}</Label>
  );

  async function save() {
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      const patch: Partial<PlatformSettings> = {};
      if (s.organization.trim() !== saved.organization) patch.organization = s.organization.trim();
      for (const k of ["emailSessions", "emailEnrollments", "weeklyReport"] as const) if (s[k] !== saved[k]) patch[k] = s[k];
      const next = await saveSettings(patch);
      setSaved(next);
      setS(next);
      setMsg("Paramètres enregistrés.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "L’enregistrement a échoué.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="max-w-xl">
      <CardHeader><CardTitle>Général et notifications</CardTitle></CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="org">Nom de l’organisme</Label>
          <Input id="org" className="h-10" value={s.organization} aria-invalid={organizationInvalid} onChange={(e) => setS({ ...s, organization: e.target.value })} />
          {organizationInvalid && <p className="text-xs text-destructive">Le nom doit comporter entre 2 et 120 caractères.</p>}
        </div>
        {toggle("emailSessions", "E-mail lors d’un changement de session")}
        {toggle("emailEnrollments", "E-mail pour chaque nouvelle inscription")}
        {toggle("weeklyReport", "Rapport hebdomadaire")}
        <p className="text-xs text-muted-foreground">Ces préférences sont enregistrées ; l’envoi d’e-mails n’est pas encore activé.</p>
        {msg && <p role="status" className="text-sm text-success">{msg}</p>}
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        <div><Button disabled={saving || organizationInvalid || !dirty} onClick={save}>{saving ? "Enregistrement…" : "Enregistrer"}</Button></div>
      </CardContent>
    </Card>
  );
}
