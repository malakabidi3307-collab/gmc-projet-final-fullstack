"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { fetchUnreadCount } from "@/lib/notifications-resource";

/**
 * Compteur global de notifications non lues, partage entre l'en-tete (cloche) et la page Notifications.
 * La valeur vient du serveur (meta.unread) ; aucun stockage navigateur.
 */
interface NotificationsState {
  /** null tant que le premier chargement n'est pas termine ou s'il a echoue. */
  unread: number | null;
  setUnread(count: number): void;
  adjustUnread(delta: number): void;
  refreshUnread(): Promise<void>;
}

const Ctx = createContext<NotificationsState | null>(null);

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const [unread, setUnreadState] = useState<number | null>(null);

  const setUnread = useCallback((count: number) => setUnreadState(Math.max(0, count)), []);
  const adjustUnread = useCallback((delta: number) => setUnreadState((c) => Math.max(0, (c ?? 0) + delta)), []);
  const refreshUnread = useCallback(async () => {
    try {
      setUnread(await fetchUnreadCount());
    } catch {
      // Le badge garde sa derniere valeur : une erreur reseau ne doit pas casser l'en-tete.
    }
  }, [setUnread]);

  useEffect(() => {
    // Chargement initial : l'etat est mis a jour dans le rappel de la promesse (jamais de facon synchrone dans l'effet).
    let active = true;
    fetchUnreadCount()
      .then((count) => {
        if (active) setUnread(count);
      })
      .catch(() => {
        // Le badge reste a null : une erreur reseau ne doit pas casser l'en-tete.
      });
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshUnread();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [refreshUnread, setUnread]);

  const value = useMemo(
    () => ({ unread, setUnread, adjustUnread, refreshUnread }),
    [unread, setUnread, adjustUnread, refreshUnread],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useNotificationsState(): NotificationsState {
  const c = useContext(Ctx);
  if (!c) throw new Error("useNotificationsState doit être utilisé dans <NotificationsProvider>");
  return c;
}
