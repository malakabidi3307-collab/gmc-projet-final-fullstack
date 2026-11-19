"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useResource } from "@/hooks/use-resource";
import { appUsers } from "@/lib/services";
import { ConfirmDialog } from "./confirm-dialog";
import { PageHeader } from "./page-header";
import { PersonCell } from "./person-cell";
import { useCurrentUser } from "./role-context";
import { DataBoundary } from "./state-views";
import { TablePager } from "./table-pager";
import { UserDialog } from "./user-dialog";
import type { AccountStatus, AppUser, Role } from "@/types";

const ROLES: Record<Role, string> = { admin: "Administrateur", trainer: "Formateur", learner: "Apprenant" };
const STATUSES: Record<AccountStatus, string> = { active: "Actif", pending: "En attente", disabled: "Désactivé" };
const USERS_PAGE_SIZE = 10;

type Change = { user: AppUser; patch: { role: Role } | { status: AccountStatus } };
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Erreur inattendue");

export function UsersView() {
  const { user: me } = useCurrentUser();
  const { data, loading, error, reload, create, update } = useResource(appUsers);
  const [pending, setPending] = useState<Change | null>(null);
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [q, setQ] = useState(""); const [page, setPage] = useState(0);

  const filtered = useMemo(
    () => data.filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(q.toLowerCase())),
    [data, q],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / USERS_PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const rows = filtered.slice(current * USERS_PAGE_SIZE, (current + 1) * USERS_PAGE_SIZE);

  const isMe = (u: AppUser) => u.email.toLowerCase() === me.email.toLowerCase();
  const describe = (c: Change) =>
    "role" in c.patch
      ? `${c.user.name} passera de « ${ROLES[c.user.role]} » à « ${ROLES[c.patch.role]} ».`
      : `Le compte de ${c.user.name} passera de « ${STATUSES[c.user.status ?? "active"]} » à « ${STATUSES[c.patch.status]} ».`;

  async function createOne(value: Omit<AppUser, "id">) {
    await create(value);
    setActionError(null);
    reload();
  }

  return (
    <>
      <PageHeader title="Utilisateurs et rôles" description="Gérez les comptes, leurs rôles et leur statut." actions={<Button onClick={() => setCreating(true)}>Nouvel utilisateur</Button>} />
      {actionError && <p role="alert" className="mb-4 rounded-lg bg-danger-soft p-3 text-sm text-destructive">{actionError}</p>}
      <DataBoundary loading={loading} error={error} onRetry={reload}>
        <div className="mb-4">
          <Input aria-label="Rechercher un utilisateur" placeholder="Rechercher par nom ou e-mail" className="h-10 max-w-sm" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
        </div>
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader><TableRow><TableHead>Utilisateur</TableHead><TableHead>Rôle</TableHead><TableHead>Statut</TableHead></TableRow></TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow><TableCell colSpan={3} className="py-10 text-center text-muted-foreground">Aucun utilisateur ne correspond à votre recherche.</TableCell></TableRow>
              ) : rows.map((u) => (
                <TableRow key={u.id}>
                  <TableCell><PersonCell name={u.name} subtitle={u.email} /></TableCell>
                  <TableCell>
                    <Select value={u.role} disabled={isMe(u)} onValueChange={(r) => r && r !== u.role && setPending({ user: u, patch: { role: r as Role } })}>
                      <SelectTrigger aria-label={`Rôle de ${u.name}`} className="h-9 w-44"><SelectValue>{ROLES[u.role]}</SelectValue></SelectTrigger>
                      <SelectContent>{Object.entries(ROLES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <Select value={u.status ?? "active"} disabled={isMe(u)} onValueChange={(s) => s && s !== u.status && setPending({ user: u, patch: { status: s as AccountStatus } })}>
                      <SelectTrigger aria-label={`Statut de ${u.name}`} className="h-9 w-40"><SelectValue>{STATUSES[u.status ?? "active"]}</SelectValue></SelectTrigger>
                      <SelectContent>{Object.entries(STATUSES).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
                    </Select>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <div className="mt-4"><TablePagerSized total={filtered.length} page={current} pages={pages} onPage={setPage} /></div>
      </DataBoundary>
      {creating && <UserDialog onClose={() => setCreating(false)} onSubmit={createOne} />}
      <ConfirmDialog open={!!pending} onOpenChange={(o) => !o && setPending(null)} confirmLabel="Appliquer la modification"
        title="Modifier ce compte ?" description={pending ? `${describe(pending)} Toutes ses sessions ouvertes seront fermées et ses accès changeront immédiatement.` : ""}
        onConfirm={() => { if (pending) void update(pending.user.id, pending.patch).then(() => setActionError(null), (e) => setActionError(messageOf(e))); }} />
    </>
  );
}

// TablePager a une taille de page fixe (5) : on affiche ici la pagination de 10 lignes.
function TablePagerSized({ total, page, pages, onPage }: { total: number; page: number; pages: number; onPage: (p: number) => void }) {
  return (
    <div className="flex items-center justify-between text-sm text-muted-foreground">
      <span>{total} utilisateur(s) · page {page + 1} / {pages}</span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page === 0} onClick={() => onPage(page - 1)}>Précédent</Button>
        <Button variant="outline" size="sm" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>Suivant</Button>
      </div>
    </div>
  );
}