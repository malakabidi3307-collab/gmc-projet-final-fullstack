import { prisma } from "../lib/prisma.js";

export async function createNotification(
  userId: string,
  overrides: { title?: string; body?: string; read?: boolean; createdAt?: Date } = {},
) {
  return prisma.notification.create({
    data: {
      userId,
      title: overrides.title ?? "Notification test",
      body: overrides.body ?? "Contenu de test",
      read: overrides.read ?? false,
      ...(overrides.createdAt ? { createdAt: overrides.createdAt } : {}),
    },
  });
}
