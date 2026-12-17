import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { CurrentUser, Role } from "@/types";
import { RESTORED_COOKIE, SESSION_COOKIE, callBackend, rawCookie } from "./backend";

interface MeResponse {
  user?: { id: string; name: string; email: string; role: string };
}

const ROLES: Record<string, Role | undefined> = { TRAINER: "trainer", LEARNER: "learner" };

/** Formateur ou apprenant de la requete en cours, ou null (aucune session, session expiree, autre role). */
export const getWebUser = cache(async (): Promise<CurrentUser | null> => {
  const token = rawCookie((await headers()).get("cookie"), SESSION_COOKIE);
  if (!token) return null;
  try {
    const result = await callBackend("/api/auth/me", { method: "GET", cookie: `${SESSION_COOKIE}=${token}` });
    if (result.status !== 200) return null;
    const user = (JSON.parse(result.body) as MeResponse).user;
    const role = user ? ROLES[user.role] : undefined;
    if (!user || !role) return null;
    return { id: user.id, name: user.name, email: user.email, role };
  } catch {
    return null;
  }
});

/**
 * Sans session valide : tentative de renouvellement (une seule fois), sinon /login.
 * Un Server Component ne peut pas poser de cookie : le renouvellement passe par /api/auth/restore.
 */
export async function requireWebUser(): Promise<CurrentUser> {
  const user = await getWebUser();
  if (user) return user;
  const alreadyTried = (await cookies()).get(RESTORED_COOKIE) !== undefined;
  redirect(alreadyTried ? "/login" : "/api/auth/restore");
}

/** Garde de page : le role doit figurer dans la liste (le backend applique de toute facon ses propres controles). */
export async function requireWebRole(...roles: Role[]): Promise<CurrentUser> {
  const user = await requireWebUser();
  if (!roles.includes(user.role)) redirect("/dashboard");
  return user;
}
