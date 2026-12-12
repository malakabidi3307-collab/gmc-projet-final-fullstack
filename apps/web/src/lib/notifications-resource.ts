// Service des notifications : unique point d'acces a /api/notifications (via le proxy Next.js).
// Reutilise apiFetch : cookie de session, renouvellement automatique et gestion des erreurs.
import { apiFetch } from "./api";
import type { AppNotification } from "@/types";

/** Forme renvoyee par Express : seuls ces champs sont exposes (jamais userId). */
export interface NotificationDto {
  id: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

export interface NotificationsMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  /** Total de non lues de l'utilisateur, independant du filtre : alimente le compteur global. */
  unread: number;
}

export interface NotificationsPage {
  items: AppNotification[];
  meta: NotificationsMeta;
}

export type ReadFilter = "all" | "unread" | "read";

export const NOTIFICATIONS_PAGE_SIZE = 20;

export function formatNotificationDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** DTO Express -> type d'affichage : createdAt devient la date lisible. */
export function toNotification(dto: NotificationDto): AppNotification {
  return { id: dto.id, title: dto.title, body: dto.body, read: dto.read, date: formatNotificationDate(dto.createdAt) };
}

interface ListBody {
  data: NotificationDto[];
  meta: NotificationsMeta;
}

function parseList(body: ListBody | undefined): NotificationsPage {
  if (!body || !Array.isArray(body.data) || !body.meta) throw new Error("Réponse inattendue du serveur.");
  return { items: body.data.map(toNotification), meta: body.meta };
}

export function notificationsQuery(options: { page?: number; pageSize?: number; filter?: ReadFilter }): string {
  const params = new URLSearchParams({
    page: String(options.page ?? 1),
    pageSize: String(options.pageSize ?? NOTIFICATIONS_PAGE_SIZE),
  });
  if (options.filter === "unread") params.set("read", "false");
  if (options.filter === "read") params.set("read", "true");
  return params.toString();
}

// GET /api/notifications?page&pageSize&read
export async function fetchNotifications(
  options: { page?: number; pageSize?: number; filter?: ReadFilter } = {},
): Promise<NotificationsPage> {
  return parseList(await apiFetch<ListBody>(`/notifications?${notificationsQuery(options)}`));
}

// Compteur global : une page d'un seul element suffit, meta.unread est calcule par le serveur.
export async function fetchUnreadCount(): Promise<number> {
  const { meta } = parseList(await apiFetch<ListBody>(`/notifications?${notificationsQuery({ pageSize: 1 })}`));
  return meta.unread;
}

// PATCH /api/notifications/:id  { read }
export async function setNotificationRead(id: string, read: boolean): Promise<AppNotification> {
  const body = await apiFetch<{ notification: NotificationDto }>(`/notifications/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ read }),
  });
  return toNotification(body.notification);
}

// POST /api/notifications/read-all : un seul appel, jamais une boucle de PATCH.
export async function markAllNotificationsRead(): Promise<number> {
  const body = await apiFetch<{ updated: number }>("/notifications/read-all", { method: "POST" });
  return body.updated;
}

