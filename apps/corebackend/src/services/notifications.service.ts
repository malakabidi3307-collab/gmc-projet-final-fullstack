import { AppError } from "../errors/app-error.js";
import { prisma } from "../lib/prisma.js";
import type { AuthUser } from "../middlewares/authenticate.js";
import type { ListNotificationsQuery } from "../validators/notifications.validators.js";

// Liste blanche des champs exposes : jamais userId.
const notificationSelect = { id: true, title: true, body: true, read: true, createdAt: true } as const;

const notFound = () => new AppError(404, "NOTIFICATION_NOT_FOUND", "Notification introuvable.");

/** Chaque utilisateur, quel que soit son role, ne voit et ne modifie que SES notifications. */
export async function listNotifications(actor: AuthUser, query: ListNotificationsQuery) {
  const where = { userId: actor.id, ...(query.read !== undefined ? { read: query.read } : {}) };

  const [total, unread, data] = await prisma.$transaction([
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId: actor.id, read: false } }),
    prisma.notification.findMany({
      where,
      select: notificationSelect,
      orderBy: [{ createdAt: "desc" as const }, { id: "asc" as const }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return {
    data,
    // "unread" ne depend pas du filtre : il alimente le compteur "N non lue(s)".
    meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize), unread },
  };
}

export async function setNotificationRead(actor: AuthUser, id: string, read: boolean) {
  // Le filtre userId est dans la requete : la notification d'un autre utilisateur est un 404, pas un 403.
  const result = await prisma.notification.updateMany({ where: { id, userId: actor.id }, data: { read } });
  if (result.count === 0) throw notFound();
  return prisma.notification.findFirstOrThrow({ where: { id, userId: actor.id }, select: notificationSelect });
}

export async function markAllNotificationsRead(actor: AuthUser): Promise<{ updated: number }> {
  const result = await prisma.notification.updateMany({ where: { userId: actor.id, read: false }, data: { read: true } });
  return { updated: result.count };
}
