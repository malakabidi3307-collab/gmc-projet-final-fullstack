import { AppError } from "../errors/app-error.js";
import { prisma } from "../lib/prisma.js";
import type { AuthUser } from "../middlewares/authenticate.js";
import type {
  CreateEvaluationInput,
  ListEvaluationsQuery,
  SaveGradesInput,
  UpdateEvaluationInput,
} from "../validators/evaluations.validators.js";
import { visibleTo } from "./courses.service.js";

const evaluationSelect = {
  id: true,
  title: true,
  maxScore: true,
  course: { select: { id: true, name: true } },
} as const;

const notFound = () => new AppError(404, "EVALUATION_NOT_FOUND", "Evaluation introuvable.");

/** Une evaluation est visible quand sa formation l'est (meme perimetre que les formations). */
function scopeOf(actor: AuthUser) {
  return { course: { is: visibleTo(actor) } };
}

async function findInScope(actor: AuthUser, id: string) {
  const row = await prisma.evaluation.findFirst({
    where: { AND: [{ id }, scopeOf(actor)] },
    select: { ...evaluationSelect, courseId: true },
  });
  if (!row) throw notFound();
  return row;
}

/** Apprenants a inscription active de la formation, avec leur note enregistree (ou des valeurs par defaut). */
async function roster(evaluationId: string, courseId: string) {
  const [enrollments, grades] = await Promise.all([
    prisma.enrollment.findMany({
      where: { courseId, status: { not: "CANCELLED" } },
      select: { student: { select: { id: true, name: true } } },
    }),
    prisma.grade.findMany({ where: { evaluationId }, select: { studentId: true, score: true, status: true } }),
  ]);
  const byStudent = new Map(grades.map((g) => [g.studentId, g]));
  return enrollments
    .map((e) => {
      const grade = byStudent.get(e.student.id);
      return {
        studentId: e.student.id,
        name: e.student.name,
        score: grade?.score ?? null,
        status: grade?.status ?? ("PENDING" as const),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "fr") || a.studentId.localeCompare(b.studentId));
}

export async function listEvaluations(actor: AuthUser, query: ListEvaluationsQuery) {
  const filters = query.courseId ? { courseId: query.courseId } : {};
  const where = { AND: [scopeOf(actor), filters] };
  const orderBy = query.sort === "maxScore" ? { maxScore: query.order } : { title: query.order };

  const [total, rows] = await prisma.$transaction([
    prisma.evaluation.count({ where }),
    prisma.evaluation.findMany({
      where,
      select: evaluationSelect,
      orderBy: [orderBy, { id: "asc" as const }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  const evaluationIds = rows.map((row) => row.id);
  const [scored, validated] = await Promise.all([
    prisma.grade.groupBy({
      by: ["evaluationId"],
      where: { evaluationId: { in: evaluationIds } },
      _count: { score: true },
      _avg: { score: true },
    }),
    prisma.grade.groupBy({
      by: ["evaluationId"],
      where: { evaluationId: { in: evaluationIds }, status: "VALIDATED" },
      _count: { _all: true },
    }),
  ]);
  const scoredBy = new Map(scored.map((g) => [g.evaluationId, g]));
  const validatedBy = new Map(validated.map((g) => [g.evaluationId, g._count._all]));

  return {
    data: rows.map((row) => {
      const stats = scoredBy.get(row.id);
      const average = stats?._avg.score;
      return {
        ...row,
        gradesCount: stats?._count.score ?? 0,
        average: average === null || average === undefined ? null : Math.round(average * 100) / 100,
        validatedCount: validatedBy.get(row.id) ?? 0,
      };
    }),
    meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) },
  };
}

export async function getEvaluation(actor: AuthUser, id: string) {
  const { courseId, ...evaluation } = await findInScope(actor, id);
  return { evaluation, grades: await roster(evaluation.id, courseId) };
}

export async function createEvaluation(input: CreateEvaluationInput) {
  const course = await prisma.course.findUnique({ where: { id: input.courseId }, select: { id: true } });
  if (!course) throw new AppError(404, "COURSE_NOT_FOUND", "Formation introuvable.");
  return prisma.evaluation.create({
    data: { courseId: input.courseId, title: input.title, maxScore: input.maxScore },
    select: evaluationSelect,
  });
}

export async function updateEvaluation(id: string, input: UpdateEvaluationInput) {
  const existing = await prisma.evaluation.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw notFound();
  if (input.maxScore !== undefined) {
    const top = await prisma.grade.aggregate({ where: { evaluationId: id }, _max: { score: true } });
    if (top._max.score !== null && top._max.score > input.maxScore) {
      throw new AppError(
        409,
        "MAX_SCORE_TOO_LOW",
        `Le maximum doit etre au moins egal a la meilleure note enregistree (${top._max.score}).`,
      );
    }
  }
  return prisma.evaluation.update({
    where: { id },
    data: { title: input.title, maxScore: input.maxScore },
    select: evaluationSelect,
  });
}

export async function deleteEvaluation(id: string): Promise<void> {
  const evaluation = await prisma.evaluation.findUnique({
    where: { id },
    select: { _count: { select: { grades: true } } },
  });
  if (!evaluation) throw notFound();
  if (evaluation._count.grades > 0) {
    throw new AppError(409, "EVALUATION_IN_USE", "Cette evaluation a des notes enregistrees : elle ne peut pas etre supprimee.");
  }
  await prisma.evaluation.delete({ where: { id } });
}

export async function saveGrades(actor: AuthUser, id: string, input: SaveGradesInput) {
  const evaluation = await findInScope(actor, id);
  const enrolled = new Set((await roster(evaluation.id, evaluation.courseId)).map((r) => r.studentId));
  if (input.records.some((r) => !enrolled.has(r.studentId))) {
    throw new AppError(400, "INVALID_STUDENT", "Un apprenant indique n'est pas inscrit a cette formation.");
  }
  if (input.records.some((r) => r.score !== null && r.score > evaluation.maxScore)) {
    throw new AppError(400, "INVALID_SCORE", `Chaque note doit etre comprise entre 0 et ${evaluation.maxScore}.`);
  }
  await prisma.$transaction(
    input.records.map((r) =>
      prisma.grade.upsert({
        where: { evaluationId_studentId: { evaluationId: evaluation.id, studentId: r.studentId } },
        create: { evaluationId: evaluation.id, studentId: r.studentId, score: r.score, status: r.status },
        update: { score: r.score, status: r.status },
      }),
    ),
  );
  return roster(evaluation.id, evaluation.courseId);
}