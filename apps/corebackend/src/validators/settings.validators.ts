import { z } from "zod";

// strictObject : tout champ inconnu est refuse. Seules les cles de la liste blanche peuvent etre modifiees.
export const updateSettingsSchema = z
  .strictObject({
    organization: z.string().trim().min(2).max(120).optional(),
    emailSessions: z.boolean().optional(),
    emailEnrollments: z.boolean().optional(),
    weeklyReport: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), { message: "Au moins un champ est requis." });

export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;
