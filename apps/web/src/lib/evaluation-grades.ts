import { apiFetch } from "./api";
import type { EvaluationStatus, GradeRow } from "@/types";

type GradeStatusDto = "PENDING" | "VALIDATED" | "FAILED";
interface GradeDto { studentId: string; name: string; score: number | null; status: GradeStatusDto }

const FROM: Record<GradeStatusDto, EvaluationStatus> = { PENDING: "pending", VALIDATED: "validated", FAILED: "failed" };
const TO: Record<EvaluationStatus, GradeStatusDto> = { pending: "PENDING", validated: "VALIDATED", failed: "FAILED" };

/** GET /api/evaluations/:id : apprenants inscrits avec leur note (ou valeurs par defaut). */
export async function getGrades(evaluationId: string): Promise<GradeRow[]> {
  const body = await apiFetch<{ grades: GradeDto[] }>(`/evaluations/${encodeURIComponent(evaluationId)}`);
  return body.grades.map((g) => ({ studentId: g.studentId, name: g.name, score: g.score, status: FROM[g.status] }));
}

/** PUT /api/evaluations/:id/grades : n'envoie que les lignes fournies. */
export async function saveGrades(evaluationId: string, rows: Pick<GradeRow, "studentId" | "score" | "status">[]): Promise<void> {
  await apiFetch(`/evaluations/${encodeURIComponent(evaluationId)}/grades`, {
    method: "PUT",
    body: JSON.stringify({ records: rows.map((r) => ({ studentId: r.studentId, score: r.score, status: TO[r.status] })) }),
  });
}
