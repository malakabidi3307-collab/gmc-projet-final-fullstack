import type { ApiBinding } from "../resource";
import type { AccountStatus, AppUser, Role } from "@/types";

/** Contrat de GET /api/users (un element de { data }) et de { user }. */
export interface UserDto {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "TRAINER" | "LEARNER";
  status: "ACTIVE" | "PENDING" | "DISABLED";
  phone: string | null;
  specialty: string | null;
}

const ROLE_FROM_API: Record<UserDto["role"], Role> = { ADMIN: "admin", TRAINER: "trainer", LEARNER: "learner" };
const ROLE_TO_API: Record<Role, UserDto["role"]> = { admin: "ADMIN", trainer: "TRAINER", learner: "LEARNER" };
const STATUS_FROM_API: Record<UserDto["status"], AccountStatus> = { ACTIVE: "active", PENDING: "pending", DISABLED: "disabled" };
const STATUS_TO_API: Record<AccountStatus, UserDto["status"]> = { active: "ACTIVE", pending: "PENDING", disabled: "DISABLED" };

function text(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export const usersBinding: ApiBinding<AppUser, UserDto> = {
  path: "/users",
  itemKey: "user",
  fromApi: (dto) => ({
    id: dto.id,
    name: dto.name,
    email: dto.email,
    role: ROLE_FROM_API[dto.role],
    status: STATUS_FROM_API[dto.status],
    phone: dto.phone ?? "",
    specialty: dto.specialty ?? "",
  }),
  // Le mot de passe n'existe qu'a la creation et n'est jamais relu.
  toCreate: (input) => ({
    name: input.name.trim(),
    email: input.email.trim(),
    role: ROLE_TO_API[input.role],
    password: input.password,
    status: STATUS_TO_API[input.status ?? "active"],
    phone: text(input.phone),
    specialty: text(input.specialty),
  }),
  toUpdate: (patch) => ({
    ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
    ...(patch.email !== undefined ? { email: patch.email.trim() } : {}),
    ...(patch.role !== undefined ? { role: ROLE_TO_API[patch.role] } : {}),
    ...(patch.status !== undefined ? { status: STATUS_TO_API[patch.status] } : {}),
    ...(patch.phone !== undefined ? { phone: text(patch.phone) } : {}),
    ...(patch.specialty !== undefined ? { specialty: text(patch.specialty) } : {}),
  }),
};