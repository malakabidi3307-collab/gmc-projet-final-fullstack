import type { ApiBinding } from "../resource";
import type { Course, CourseStatus } from "@/types";

/** Contrat de GET /api/courses (un element de { data }) et de { course } pour un formateur. */
export interface CourseDto {
  id: string;
  name: string;
  category: string;
  durationHours: number;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  updatedAt: string;
  trainer: { id: string; name: string } | null;
  enrolled?: number;
}

const STATUS: Record<CourseDto["status"], CourseStatus> = { DRAFT: "draft", PUBLISHED: "published", ARCHIVED: "archived" };
const dateFormat = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC" });

export const coursesBinding: ApiBinding<Course, CourseDto> = {
  path: "/courses",
  itemKey: "course",
  fromApi: (dto) => ({
    id: dto.id,
    name: dto.name,
    category: dto.category,
    trainer: dto.trainer?.name ?? null,
    enrolled: dto.enrolled ?? 0,
    durationHours: dto.durationHours,
    status: STATUS[dto.status],
    updatedAt: dateFormat.format(new Date(dto.updatedAt)),
  }),
};
