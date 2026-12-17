"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { AccountStatus, AppUser, Role } from "@/types";

type Errors = Partial<Record<"name" | "email" | "password", string>>;
const ROLES: Record<Role, string> = { admin: "Administrateur", trainer: "Formateur", learner: "Apprenant" };
const STATUSES: Record<AccountStatus, string> = { active: "Actif", pending: "En attente", disabled: "Désactivé" };

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>{children}
      {error && <p id={`${id}-err`} className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

/** Monte seulement quand le dialogue est ouvert : l'etat repart de zero a chaque ouverture. */
export function UserDialog({ onClose, onSubmit }: { onClose: () => void; onSubmit: (value: Omit<AppUser, "id">) => Promise<void> }) {
  const [v, setV] = useState({ name: "", email: "", role: "learner" as Role, status: "active" as AccountStatus, password: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: "name" | "email" | "password") => (e: { target: { value: string } }) => { setV((s) => ({ ...s, [k]: e.target.value })); setFormError(null); };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const err: Errors = {};
    if (v.name.trim().length < 2) err.name = "Le nom est obligatoire (2 caractères minimum).";
    if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) err.email = "Saisissez une adresse e-mail valide.";
    if (v.password.length < 12) err.password = "Le mot de passe doit contenir au moins 12 caractères.";
    setErrors(err); setFormError(null);
    if (Object.keys(err).length) return;
    setSaving(true);
    try {
      await onSubmit({ name: v.name.trim(), email: v.email.trim(), role: v.role, status: v.status, password: v.password });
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
            <DialogTitle>Nouvel utilisateur</DialogTitle>
            <DialogDescription>Communiquez le mot de passe initial à la personne par un canal sûr. Il n&apos;est jamais affiché ensuite.</DialogDescription>
          </DialogHeader>
          {formError && <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-destructive">{formError}</p>}
          <Field id="name" label="Nom complet" error={errors.name}><Input id="name" value={v.name} onChange={set("name")} maxLength={100} {...inv("name")} /></Field>
          <Field id="email" label="Adresse e-mail" error={errors.email}><Input id="email" type="email" autoComplete="off" value={v.email} onChange={set("email")} maxLength={254} {...inv("email")} /></Field>
          <Field id="password" label="Mot de passe initial" error={errors.password}><Input id="password" type="password" autoComplete="new-password" value={v.password} onChange={set("password")} maxLength={128} {...inv("password")} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="role" label="Rôle">
              <Select value={v.role} onValueChange={(r) => setV((s) => ({ ...s, role: (r as Role) ?? "learner" }))}>
                <SelectTrigger id="role" className="h-10 w-full"><SelectValue>{ROLES[v.role]}</SelectValue></SelectTrigger>
                <SelectContent>{Object.entries(ROLES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field id="status" label="Statut">
              <Select value={v.status} onValueChange={(s) => setV((x) => ({ ...x, status: (s as AccountStatus) ?? "active" }))}>
                <SelectTrigger id="status" className="h-10 w-full"><SelectValue>{STATUSES[v.status]}</SelectValue></SelectTrigger>
                <SelectContent>{Object.entries(STATUSES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
            <Button type="submit" disabled={saving}>{saving ? "Création…" : "Créer le compte"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}