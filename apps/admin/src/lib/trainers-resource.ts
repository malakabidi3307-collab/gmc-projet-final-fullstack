import { ApiError, apiFetch } from "./api";
import type { Resource } from "./resource";
import type { Trainer } from "@/types";

interface TrainerUserDto {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "TRAINER" | "LEARNER";
  specialty: string | null;
}
interface Page<T> { data: T[]; meta: { totalPages: number } }

const PAGE_SIZE = 100;
const MAX_PAGES = 50;

async function listAll<T>(path: string): Promise<T[]> {
  const sep = path.includes("?") ? "&" : "?";
  const url = (page: number) => `${path}${sep}pageSize=${PAGE_SIZE}&page=${page}`;
  const first = await apiFetch<Page<T>>(url(1));
  const rows = [...first.data];
  for (let page = 2; page <= Math.min(first.meta.totalPages, MAX_PAGES); page += 1) {
    rows.push(...(await apiFetch<Page<T>>(url(page))).data);
  }
  return rows;
}

const toTrainer = (dto: TrainerUserDto, courses = 0, sessions = 0): Trainer => ({
  id: dto.id,
  name: dto.name,
  email: dto.email,
  specialty: dto.specialty ?? "Non renseignée",
  courses,
  sessions,
});

function countBy(rows: { trainer: { id: string } | null }[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.trainer) counts.set(row.trainer.id, (counts.get(row.trainer.id) ?? 0) + 1);
  }
  return counts;
}

const readOnly = () => Promise.reject(new Error("Les formateurs se gèrent dans « Utilisateurs »."));

/** Formateurs = comptes TRAINER (PostgreSQL). Compteurs calcules par trainerId, jamais par nom. */
export const trainersResource: Resource<Trainer> = {
  async list() {
    const [users, courses, sessions] = await Promise.all([
      listAll<TrainerUserDto>("/users?role=TRAINER&sort=name&order=asc"),
      listAll<{ trainer: { id: string } | null }>("/courses"),
      listAll<{ trainer: { id: string } | null }>("/training-sessions"),
    ]);
    const byCourse = countBy(courses);
    const bySession = countBy(sessions);
    return users.map((u) => toTrainer(u, byCourse.get(u.id) ?? 0, bySession.get(u.id) ?? 0));
  },
  async get(id) {
    let user: TrainerUserDto;
    try {
      user = (await apiFetch<{ user: TrainerUserDto }>(`/users/${encodeURIComponent(id)}`)).user;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return undefined;
      throw error;
    }
    if (user.role !== "TRAINER") return undefined;
    const [courses, sessions] = await Promise.all([
      listAll<unknown>(`/courses?trainerId=${encodeURIComponent(id)}`),
      listAll<unknown>(`/training-sessions?trainerId=${encodeURIComponent(id)}`),
    ]);
    return toTrainer(user, courses.length, sessions.length);
  },
  create: readOnly,
  update: readOnly,
  remove: readOnly,
};