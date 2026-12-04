import { z } from "zod";

export const listNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  read: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});

// strictObject : seul "read" est modifiable (jamais title, body ou userId).
export const updateNotificationSchema = z.strictObject({ read: z.boolean() });

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;
export type UpdateNotificationInput = z.infer<typeof updateNotificationSchema>;
