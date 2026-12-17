import type { ApiBinding } from "../resource";
import type { Enrollment, EnrollmentStatus } from "@/types";

/** Contrat de GET /api/enrollments (un element de { data }) et de { enrollment }. */
export interface EnrollmentDto {
  id: string;
  status: "PENDING" | "CONFIRMED" | "CANCELLED";
  progress: number;
  createdAt: string;
  student: { id: string; name: string };
  course: { id: string; name: string };
}

const FROM_API: Record<EnrollmentDto["status"], EnrollmentStatus> = {
  PENDING: "pending",
  CONFIRMED: "confirmed",
  CANCELLED: "cancelled",
};
const TO_API: Record<EnrollmentStatus, EnrollmentDto["status"]> = {
  pending: "PENDING",
  confirmed: "CONFIRMED",
  cancelled: "CANCELLED",
};

const dateFormat = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC" });

export const enrollmentsBinding: ApiBinding<Enrollment, EnrollmentDto> = {
  path: "/enrollments",
  itemKey: "enrollment",
  fromApi: (dto) => ({
    id: dto.id,
    student: dto.student.name,
    studentId: dto.student.id,
    course: dto.course.name,
    courseId: dto.course.id,
    date: dateFormat.format(new Date(dto.createdAt)),
    status: FROM_API[dto.status],
    progress: dto.progress,
  }),
  // Une inscription ne se cree jamais annulee : tout statut autre que "confirmed" part en PENDING.
  toCreate: (input) => ({
    studentId: input.studentId,
    courseId: input.courseId,
    status: input.status === "confirmed" ? "CONFIRMED" : "PENDING",
  }),
  // studentId et courseId ne sont jamais envoyes : l'API les refuse (annuler puis reinscrire).
  toUpdate: (patch) => ({
    ...(patch.status !== undefined ? { status: TO_API[patch.status] } : {}),
    ...(patch.progress !== undefined ? { progress: patch.progress } : {}),
  }),
};