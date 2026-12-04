import { prisma } from "../lib/prisma.js";

type GradeStatusName = "PENDING" | "VALIDATED" | "FAILED";

export function createEvaluation(courseId: string, overrides: { title?: string; maxScore?: number } = {}) {
  return prisma.evaluation.create({
    data: { courseId, title: overrides.title ?? "Evaluation Test", maxScore: overrides.maxScore ?? 20 },
  });
}

export function createGrade(evaluationId: string, studentId: string, score: number | null, status: GradeStatusName = "PENDING") {
  return prisma.grade.create({ data: { evaluationId, studentId, score, status } });
}