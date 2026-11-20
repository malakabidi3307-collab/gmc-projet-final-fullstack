import { ApiError, apiFetch } from "./api";
import type { Resource } from "./resource";
import type { AccountStatus, Student } from "@/types";

interface LearnerDto {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "TRAINER" | "LEARNER";
  status: "ACTIVE" | "PENDING" | "DISABLED";
  createdAt: string;
}
interface EnrollmentRow { student: { id: string }; status: "PENDING" | "CONFIRMED" | "CANCELLED" }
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

const STATUS_FROM_API: Record<LearnerDto["status"], AccountStatus> = { ACTIVE: "active", PENDING: "pending", DISABLED: "disabled" };
const STATUS_TO_API: Record<AccountStatus, LearnerDto["status"]> = { active: "ACTIVE", pending: "PENDING", disabled: "DISABLED" };
const dateFormat = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC" });

const toStudent = (dto: LearnerDto, courses: number): Student => ({
  id: dto.id,
  name: dto.name,
  email: dto.email,
  courses,
  status: STATUS_FROM_API[dto.status],
  joinedAt: dateFormat.format(new Date(dto.createdAt)),
});

const unsupported = () => Promise.reject(new Error("Les comptes se créent dans « Utilisateurs »."));

/** Apprenants = comptes LEARNER (PostgreSQL). Formations comptees par studentId, hors inscriptions annulees. */
export const studentsResource: Resource<Student> = {
  async list() {
    const [users, enrollments] = await Promise.all([
      listAll<LearnerDto>("/users?role=LEARNER&sort=name&order=asc"),
      listAll<EnrollmentRow>("/enrollments"),
    ]);
    const counts = new Map<string, number>();
    for (const e of enrollments) {
      if (e.status !== "CANCELLED") counts.set(e.student.id, (counts.get(e.student.id) ?? 0) + 1);
    }
    return users.map((u) => toStudent(u, counts.get(u.id) ?? 0));
  },
  async get(id) {
    let user: LearnerDto;
    try {
      user = (await apiFetch<{ user: LearnerDto }>(`/users/${encodeURIComponent(id)}`)).user;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return undefined;
      throw error;
    }
    if (user.role !== "LEARNER") return undefined;
    const enrollments = await listAll<EnrollmentRow>(`/enrollments?studentId=${encodeURIComponent(id)}`);
    return toStudent(user, enrollments.filter((e) => e.status !== "CANCELLED").length);
  },
  create: unsupported,
  // Seul le statut est modifiable ici (desactivation) ; le reste se gere dans "Utilisateurs".
  async update(id, patch) {
    if (patch.status === undefined) throw new Error("Modification non prise en charge ici.");
    const body = await apiFetch<{ user: LearnerDto }>(`/users/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ status: STATUS_TO_API[patch.status] }),
    });
    const count = (await listAll<EnrollmentRow>(`/enrollments?studentId=${encodeURIComponent(id)}`)).filter((e) => e.status !== "CANCELLED").length;
    return toStudent(body.user, count);
  },
  remove: unsupported,
};