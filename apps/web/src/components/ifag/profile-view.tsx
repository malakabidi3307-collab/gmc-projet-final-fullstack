"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api";
import { changePassword, getProfile, updateProfile, type Profile, type ProfilePatch } from "@/lib/profile-resource";
import { useAsync } from "@/hooks/use-resource";
import { PageHeader } from "./page-header";
import { DataBoundary } from "./state-views";

const MIN_PASSWORD = 12;

function errorText(e: unknown, fallback: string): string {
  if (e instanceof ApiError) {
    if (e.code === "EMAIL_TAKEN") return "Cette adresse e-mail est déjà utilisée.";
    if (e.code === "CURRENT_PASSWORD_REQUIRED") return "Saisissez votre mot de passe actuel pour changer d’adresse e-mail.";
    if (e.code === "INVALID_CURRENT_PASSWORD") return "Mot de passe actuel incorrect.";
    if (e.code === "PASSWORD_UNCHANGED") return "Le nouveau mot de passe doit être différent de l’ancien.";
    return e.message || fallback;
  }
  return fallback;
}

export function ProfileView() {
  const { data, loading, error, reload } = useAsync(getProfile, []);
  return (
    <>
      <PageHeader title="Profil" description="Vos informations personnelles." />
      <DataBoundary loading={loading} error={error} onRetry={reload}>
        {data && <ProfileForm initial={data} />}
      </DataBoundary>
    </>
  );
}

function ProfileForm({ initial }: { initial: Profile }) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [v, setV] = useState({ name: initial.name, email: initial.email, phone: initial.phone, currentPassword: "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [pw, setPw] = useState(false);
  const [p, setP] = useState({ current: "", next: "", confirm: "" });
  const [pwErr, setPwErr] = useState<string | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const emailChanged = v.email.trim().toLowerCase() !== saved.email.toLowerCase();

  async function save(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (v.name.trim().length < 2 || !/^\S+@\S+\.\S+$/.test(v.email.trim())) return setMsg({ ok: false, text: "Nom (2 caractères min.) et adresse e-mail valides requis." });
    if (emailChanged && !v.currentPassword) return setMsg({ ok: false, text: "Saisissez votre mot de passe actuel pour changer d’adresse e-mail." });
    const patch: ProfilePatch = {};
    if (v.name.trim() !== saved.name) patch.name = v.name.trim();
    if (emailChanged) {
      patch.email = v.email.trim();
      patch.currentPassword = v.currentPassword;
    }
    if (v.phone.trim() !== saved.phone) patch.phone = v.phone.trim();
    if (!patch.name && !patch.email && patch.phone === undefined) return setMsg({ ok: true, text: "Aucune modification à enregistrer." });

    setSaving(true);
    setMsg(null);
    try {
      const next = await updateProfile(patch);
      setSaved(next);
      setV({ name: next.name, email: next.email, phone: next.phone, currentPassword: "" });
      setMsg({ ok: true, text: "Profil enregistré." });
      router.refresh(); // met a jour le nom affiche dans l'en-tete (layout serveur)
    } catch (err) {
      setMsg({ ok: false, text: errorText(err, "L’enregistrement a échoué.") });
    } finally {
      setSaving(false);
    }
  }

  async function submitPw(e: FormEvent) {
    e.preventDefault();
    if (pwBusy) return;
    if (!p.current) return setPwErr("Saisissez votre mot de passe actuel.");
    if (p.next.length < MIN_PASSWORD) return setPwErr(`Le nouveau mot de passe doit contenir au moins ${MIN_PASSWORD} caractères.`);
    if (p.next !== p.confirm) return setPwErr("La confirmation ne correspond pas.");
    setPwBusy(true);
    try {
      await changePassword({ current: p.current, next: p.next });
      setPw(false);
      setP({ current: "", next: "", confirm: "" });
      setPwErr(null);
      setMsg({ ok: true, text: "Mot de passe modifié." });
    } catch (err) {
      setPwErr(errorText(err, "Impossible de modifier le mot de passe."));
    } finally {
      setPwBusy(false);
    }
  }

  const f = (id: string, label: string, val: string, on: (s: string) => void, type = "text", autoComplete?: string) => (
    <div className="grid gap-1.5"><Label htmlFor={id}>{label}</Label><Input id={id} type={type} value={val} autoComplete={autoComplete} onChange={(e) => on(e.target.value)} className="h-10" /></div>
  );
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Informations personnelles</CardTitle></CardHeader>
          <CardContent><form onSubmit={save} noValidate className="grid gap-4">
            {f("name", "Nom complet", v.name, (s) => setV({ ...v, name: s }), "text", "name")}
            {f("email", "Adresse e-mail", v.email, (s) => setV({ ...v, email: s }), "email", "email")}
            {f("phone", "Téléphone", v.phone, (s) => setV({ ...v, phone: s }), "tel", "tel")}
            {emailChanged && f("profile-current-password", "Mot de passe actuel (requis pour changer d’e-mail)", v.currentPassword, (s) => setV({ ...v, currentPassword: s }), "password", "current-password")}
            {msg && <p role="status" className={`text-sm ${msg.ok ? "text-success" : "text-destructive"}`}>{msg.text}</p>}
            <div><Button type="submit" disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer"}</Button></div>
          </form></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Sécurité</CardTitle></CardHeader>
          <CardContent><Button variant="outline" onClick={() => setPw(true)}>Changer le mot de passe</Button></CardContent>
        </Card>
      </div>
      <Dialog open={pw} onOpenChange={setPw}>
        <DialogContent><form onSubmit={submitPw} noValidate className="grid gap-4">
          <DialogHeader><DialogTitle>Changer le mot de passe</DialogTitle><DialogDescription>Action sensible : saisissez votre mot de passe actuel. Le nouveau doit contenir au moins {MIN_PASSWORD} caractères.</DialogDescription></DialogHeader>
          {f("cur", "Mot de passe actuel", p.current, (s) => setP({ ...p, current: s }), "password", "current-password")}
          {f("nxt", "Nouveau mot de passe", p.next, (s) => setP({ ...p, next: s }), "password", "new-password")}
          {f("cfm", "Confirmation", p.confirm, (s) => setP({ ...p, confirm: s }), "password", "new-password")}
          {pwErr && <p role="alert" className="text-sm text-destructive">{pwErr}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => setPw(false)}>Annuler</Button><Button type="submit" disabled={pwBusy}>{pwBusy ? "Modification…" : "Modifier"}</Button></DialogFooter>
        </form></DialogContent>
      </Dialog>
    </>
  );
}
