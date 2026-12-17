"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  NOTIFICATIONS_PAGE_SIZE,
  fetchNotifications,
  markAllNotificationsRead,
  setNotificationRead,
  type NotificationsPage,
  type ReadFilter,
} from "@/lib/notifications-resource";
import { PageHeader } from "./page-header";
import { DataBoundary, EmptyState } from "./state-views";
import { ToneBadge } from "./tone-badge";

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Erreur inattendue");

export function NotificationsView() {
  const [unread, setUnread] = useState<number | null>(null);
  const adjustUnread = (delta: number) => setUnread((c) => Math.max(0, (c ?? 0) + delta));
  const [filter, setFilter] = useState<ReadFilter>("all");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{ key: string; page?: NotificationsPage; error: string | null }>({ key: "", error: null });
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [markingAll, setMarkingAll] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // Garde synchrone : deux clics dans le meme rendu ne peuvent pas lancer deux requetes.
  const inFlight = useRef(new Set<string>());

  const key = `${filter}:${page}:${version}`;
  useEffect(() => {
    let cancelled = false;
    fetchNotifications({ page, filter, pageSize: NOTIFICATIONS_PAGE_SIZE }).then(
      (result) => {
        if (cancelled) return;
        setUnread(result.meta.unread);
        // Derniere page devenue vide (ex. apres "Non lues") : on revient a la derniere page existante.
        if (result.items.length === 0 && page > 1 && result.meta.totalPages > 0 && page > result.meta.totalPages) {
          setPage(result.meta.totalPages);
          return;
        }
        setState({ key, page: result, error: null });
      },
      (e) => {
        if (!cancelled) setState({ key, error: messageOf(e) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key, page, filter]);

  const loading = state.key !== key;
  const error = state.key === key ? state.error : null;
  const current = state.page;
  const items = current?.items ?? [];
  const totalPages = Math.max(1, current?.meta.totalPages ?? 1);
  const globalUnread = unread ?? current?.meta.unread ?? 0;

  function changeFilter(next: ReadFilter) {
    if (next === filter) return;
    setActionError(null);
    setPage(1);
    setFilter(next);
  }

  function markBusy(id: string, on: boolean) {
    if (on) inFlight.current.add(id);
    else inFlight.current.delete(id);
    setBusyIds(new Set(inFlight.current));
  }

  async function markRead(id: string) {
    if (inFlight.current.has(id) || markingAll) return;
    setActionError(null);
    markBusy(id, true);
    try {
      const updated = await setNotificationRead(id, true);
      const wasUnread = items.find((n) => n.id === id)?.read === false;
      if (wasUnread) adjustUnread(-1);
      setState((s) => {
        if (!s.page) return s;
        const list = filter === "unread" ? s.page.items.filter((n) => n.id !== id) : s.page.items.map((n) => (n.id === id ? updated : n));
        return { ...s, page: { ...s.page, items: list } };
      });
      // Filtre "Non lues" : la page peut se vider, on recharge pour combler avec la suite.
      if (filter === "unread" && items.length <= 1) setVersion((v) => v + 1);
    } catch (e) {
      setActionError(`Impossible de marquer la notification comme lue : ${messageOf(e)}`);
    } finally {
      markBusy(id, false);
    }
  }

  async function markAll() {
    if (markingAll || globalUnread === 0) return;
    setActionError(null);
    setMarkingAll(true);
    try {
      await markAllNotificationsRead();
      setUnread(0);
      setVersion((v) => v + 1);
    } catch (e) {
      setActionError(`Impossible de tout marquer comme lu : ${messageOf(e)}`);
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Notifications"
        description={`${globalUnread} non lue(s)`}
        actions={
          <Button variant="outline" disabled={globalUnread === 0 || markingAll || loading} onClick={() => void markAll()}>
            {markingAll ? "Traitement…" : "Tout marquer comme lu"}
          </Button>
        }
      />
      <div className="mb-4 flex gap-2" role="group" aria-label="Filtrer les notifications">
        <Button size="sm" variant={filter === "all" ? "default" : "outline"} aria-pressed={filter === "all"} onClick={() => changeFilter("all")}>Toutes</Button>
        <Button size="sm" variant={filter === "unread" ? "default" : "outline"} aria-pressed={filter === "unread"} onClick={() => changeFilter("unread")}>Non lues</Button>
      </div>
      {actionError && <p role="alert" className="mb-4 rounded-lg border border-destructive p-3 text-sm text-destructive">{actionError}</p>}
      <DataBoundary loading={loading} error={error} onRetry={() => setVersion((v) => v + 1)}>
        {items.length === 0 ? (
          <EmptyState
            title={filter === "unread" ? "Aucune notification non lue" : "Aucune notification"}
            description={filter === "unread" ? "Vous êtes à jour." : "Les nouvelles notifications apparaîtront ici."}
          />
        ) : (
          <>
            <ul className="grid gap-3">
              {items.map((n) => (
                <li key={n.id} className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 ${n.read ? "" : "border-primary"}`}>
                  <div>
                    <p className="font-medium">{n.title} {!n.read && <ToneBadge tone="success">Non lue</ToneBadge>}</p>
                    <p className="text-sm text-muted-foreground">{n.body}{n.date ? ` · ${n.date}` : ""}</p>
                  </div>
                  {!n.read && (
                    <Button size="sm" variant="outline" disabled={busyIds.has(n.id) || markingAll} onClick={() => void markRead(n.id)}>
                      {busyIds.has(n.id) ? "…" : "Marquer comme lu"}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {totalPages > 1 && (
              <nav className="mt-4 flex items-center justify-between gap-3" aria-label="Pagination des notifications">
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Précédent</Button>
                <span className="text-sm text-muted-foreground">Page {page} sur {totalPages}</span>
                <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>Suivant</Button>
              </nav>
            )}
          </>
        )}
      </DataBoundary>
    </>
  );
}
