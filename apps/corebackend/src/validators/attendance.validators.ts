import { z } from "zod";

const statusSchema = z.enum(["PRESENT", "ABSENT", "LATE"]);

// strictObject : tout champ inconnu est refuse. Un apprenant ne peut apparaitre qu'une fois.
export const saveAttendanceSchema = z
  .strictObject({
    records: z
      .array(z.strictObject({ studentId: z.string().trim().min(1).max(64), status: statusSchema }))
      .min(1)
      .max(1000),
  })
  .refine((value) => new Set(value.records.map((r) => r.studentId)).size === value.records.length, {
    message: "Un apprenant ne peut apparaitre qu'une fois.",
  });

export type SaveAttendanceInput = z.infer<typeof saveAttendanceSchema>;