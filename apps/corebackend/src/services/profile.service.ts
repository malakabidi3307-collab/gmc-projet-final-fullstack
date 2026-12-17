import { AppError } from "../errors/app-error.js";
import { verifyPassword } from "../lib/password.js";
import { prisma } from "../lib/prisma.js";
import type { AuthUser } from "../middlewares/authenticate.js";
import type { UpdateProfileInput } from "../validators/profile.validators.js";

// Liste blanche : jamais de hash, de version de jeton ni de compteur d'echecs.
const profileSelect = { id: true, name: true, email: true, role: true, phone: true } as const;

const emailTaken = () => new AppError(409, "EMAIL_TAKEN", "Cette adresse e-mail est deja utilisee.");

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "P2002";
}

export async function getProfile(actor: AuthUser) {
  return prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: profileSelect });
}

/** Un utilisateur ne modifie que SON profil (aucun identifiant dans l'URL, tout vient de la session). */
export async function updateProfile(actor: AuthUser, input: UpdateProfileInput) {
  const current = await prisma.user.findUniqueOrThrow({
    where: { id: actor.id },
    select: { email: true, passwordHash: true },
  });

  const newEmail = input.email !== undefined && input.email !== current.email ? input.email : undefined;
  if (newEmail !== undefined) {
    if (input.currentPassword === undefined) {
      throw new AppError(400, "CURRENT_PASSWORD_REQUIRED", "Le mot de passe actuel est requis pour changer d'adresse e-mail.");
    }
    if (!(await verifyPassword(current.passwordHash, input.currentPassword))) {
      throw new AppError(400, "INVALID_CURRENT_PASSWORD", "Mot de passe actuel incorrect.");
    }
    // Verifie apres le mot de passe : sans lui, on ne revele pas si une adresse existe deja.
    const taken = await prisma.user.findUnique({ where: { email: newEmail }, select: { id: true } });
    if (taken) throw emailTaken();
  }

  try {
    return await prisma.user.update({
      where: { id: actor.id },
      data: { name: input.name, phone: input.phone, email: newEmail },
      select: profileSelect,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw emailTaken();
    throw error;
  }
}
