import { z } from "zod";

const idSchema = z.string().trim().min(1).max(64);
const titleSchema = z.string().trim().min(2).max(150);
const maxScoreSchema = z.number().int().min(1).max(1000);

export const listEvaluationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  courseId: idSchema.optional(),
  sort: z.enum(["title", "maxScore"]).default("title"),
  order: z.enum(["asc", "desc"]).default("asc"),
});

// strictObject : tout champ inconnu est refuse.
export const createEvaluationSchema = z.strictObject({
  courseId: idSchema,
  title: titleSchema,
  maxScore: maxScoreSchema.default(20),
});

// courseId n'est pas modifiable : une evaluation ne change pas de formation.
export const updateEvaluationSchema = z
  .strictObject({ title: titleSchema.optional(), maxScore: maxScoreSchema.optional() })
  .refine((value) => Object.keys(value).length > 0, { message: "Au moins un champ est requis." });

// La plage 0..maxScore depend de l'evaluation : elle est verifiee par le service (INVALID_SCORE).
export const saveGradesSchema = z
  .strictObject({
    records: z
      .array(
        z.strictObject({
          studentId: idSchema,
          score: z.number().min(0).max(1000).nullable(),
          status: z.enum(["PENDING", "VALIDATED", "FAILED"]),
        }),
      )
      .min(1)
      .max(1000),
  })
  .refine((value) => new Set(value.records.map((r) => r.studentId)).size === value.records.length, {
    message: "Un apprenant ne peut apparaitre qu'une fois.",
  });

export type ListEvaluationsQuery = z.infer<typeof listEvaluationsQuerySchema>;
export type CreateEvaluationInput = z.infer<typeof createEvaluationSchema>;
export type UpdateEvaluationInput = z.infer<typeof updateEvaluationSchema>;
export type SaveGradesInput = z.infer<typeof saveGradesSchema>;