import type { ApiBinding } from "../resource";
import type { EvaluationSummary } from "@/types";

/** Contrat de GET /api/evaluations (un element de { data }) et de { evaluation } (sans statistiques). */
export interface EvaluationDto {
  id: string;
  title: string;
  maxScore: number;
  course: { id: string; name: string };
  gradesCount?: number;
  average?: number | null;
  validatedCount?: number;
}

export const evaluationsBinding: ApiBinding<EvaluationSummary, EvaluationDto> = {
  path: "/evaluations",
  itemKey: "evaluation",
  fromApi: (dto) => ({
    id: dto.id,
    title: dto.title,
    course: dto.course.name,
    courseId: dto.course.id,
    max: dto.maxScore,
    scored: dto.gradesCount ?? 0,
    average: dto.average ?? null,
    validated: dto.validatedCount ?? 0,
  }),
  toCreate: (input) => ({ courseId: input.courseId, title: input.title.trim(), maxScore: input.max }),
  // courseId n'est jamais envoye : une evaluation ne change pas de formation.
  toUpdate: (patch) => ({
    ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
    ...(patch.max !== undefined ? { maxScore: patch.max } : {}),
  }),
};