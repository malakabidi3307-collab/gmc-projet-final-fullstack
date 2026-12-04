import { z } from "zod";

const nameSchema = z.string().trim().min(2).max(100);
const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
// Une chaine vide ou null efface le telephone.
const phoneSchema = z
  .string()
  .trim()
  .max(30)
  .transform((value) => (value === "" ? null : value))
  .nullable();

// strictObject : role, statut, tokenVersion, passwordHash, id... sont refuses.
export const updateProfileSchema = z
  .strictObject({
    name: nameSchema.optional(),
    email: emailSchema.optional(),
    phone: phoneSchema.optional(),
    // Exige uniquement pour changer d'adresse e-mail (l'e-mail est l'identifiant de connexion).
    currentPassword: z.string().min(1).max(128).optional(),
  })
  .refine((value) => value.name !== undefined || value.email !== undefined || value.phone !== undefined, {
    message: "Au moins un champ du profil est requis.",
  });

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
