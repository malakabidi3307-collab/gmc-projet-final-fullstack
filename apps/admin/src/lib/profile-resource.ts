// Profil de l'utilisateur connecte : GET/PATCH /api/auth/profile et POST /api/auth/change-password.
// Ces chemins passent par des routes BFF dediees (pas par le proxy generique, qui n'ouvre pas /auth).
import { apiFetch } from "./api";
import type { CurrentUser, Role } from "@/types";

interface ProfileDto {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "TRAINER" | "LEARNER";
  phone: string | null;
}

export interface Profile {
  id: string;
  name: string;
  email: string;
  role: Role;
  phone: string;
}

export interface ProfilePatch {
  name?: string;
  email?: string;
  phone?: string;
  /** Exige par le serveur uniquement pour changer d'adresse e-mail. */
  currentPassword?: string;
}

const ROLES: Record<ProfileDto["role"], Role> = { ADMIN: "admin", TRAINER: "trainer", LEARNER: "learner" };

export function toProfile(dto: ProfileDto): Profile {
  return { id: dto.id, name: dto.name, email: dto.email, role: ROLES[dto.role] ?? "learner", phone: dto.phone ?? "" };
}

// GET /api/auth/profile
export async function getProfile(): Promise<Profile> {
  return toProfile((await apiFetch<{ user: ProfileDto }>("/api/auth/profile")).user);
}

// PATCH /api/auth/profile : seuls les champs fournis sont envoyes.
export async function updateProfile(patch: ProfilePatch): Promise<Profile> {
  const body = await apiFetch<{ user: ProfileDto }>("/api/auth/profile", { method: "PATCH", body: JSON.stringify(patch) });
  return toProfile(body.user);
}

// POST /api/auth/change-password : le serveur ouvre une nouvelle session (cookies mis a jour par le BFF).
export async function changePassword(v: { current: string; next: string }): Promise<void> {
  await apiFetch<void>("/api/auth/change-password", {
    method: "POST",
    body: JSON.stringify({ currentPassword: v.current, newPassword: v.next }),
  });
}

export async function getCurrentUser(): Promise<CurrentUser> {
  const profile = await getProfile();
  return { name: profile.name, email: profile.email, role: profile.role };
}
