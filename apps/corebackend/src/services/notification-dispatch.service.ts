// Point d'entree unique de creation des notifications metier et du verrou de formation.
//
// STRATEGIE DE VERROUILLAGE (voir aussi LISEZMOI-GREEN.txt)
//  - Un seul verrou applicatif : la ligne de la formation (courses), via SELECT ... FOR UPDATE.
//  - Il est pris EN PREMIER dans chaque transaction metier, avant toute ecriture et tout autre verrou de ligne.
//  - Une transaction ne verrouille jamais deux formations : aucun cycle d'attente possible, donc aucun deadlock.
//  - Apres le verrou, l'etat est RELU, valide, ecrit et notifie avec le meme client transactionnel (tx).
import type { TransactionClient } from "../generated/prisma/internal/prismaNamespace.js";
import type { MessageContent } from "./notification-messages.js";

export type Tx = TransactionClient;

/** Options des transactions interactives : l'attente d'un verrou compte dans le delai. */
export const TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const;

/**
 * Verrouille la ligne de la formation (requete fixe et parametree, aucune table dynamique).
 * Sans effet si la formation n'existe pas : l'appelant renvoie alors sa propre erreur 404.
 */
export async function lockCourse(tx: Tx, courseId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM courses WHERE id = ${courseId} FOR UPDATE`;
}

/** Cree une notification par destinataire (une seule requete createMany) et renvoie leur nombre. */
export async function notifyUsers(tx: Tx, userIds: readonly string[], content: MessageContent): Promise<number> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return 0;
  const result = await tx.notification.createMany({
    data: unique.map((userId) => ({ userId, title: content.title, body: content.body })),
  });
  return result.count;
}

// ---- Resolveurs de destinataires (lecture seule, via tx) : seuls les comptes ACTIVE sont retenus ----

/** Administrateurs actifs, hors `excludeUserId` (l'auteur de l'action). */
export async function activeAdminIds(tx: Tx, excludeUserId?: string): Promise<string[]> {
  const rows = await tx.user.findMany({
    where: { role: "ADMIN", status: "ACTIVE", ...(excludeUserId ? { id: { not: excludeUserId } } : {}) },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  return rows.map((r) => r.id);
}

/** Apprenants actifs dont l'inscription a la formation est CONFIRMED. */
export async function confirmedLearnerIds(tx: Tx, courseId: string, onlyStudentIds?: readonly string[]): Promise<string[]> {
  const rows = await tx.enrollment.findMany({
    where: {
      courseId,
      status: "CONFIRMED",
      ...(onlyStudentIds ? { studentId: { in: [...onlyStudentIds] } } : {}),
      student: { is: { role: "LEARNER", status: "ACTIVE" } },
    },
    select: { studentId: true },
    orderBy: { studentId: "asc" },
  });
  return rows.map((r) => r.studentId);
}

/** Sous-ensemble des identifiants qui sont des comptes ACTIVE du role demande. */
export async function activeUserIds(tx: Tx, ids: readonly string[], role: "ADMIN" | "TRAINER" | "LEARNER"): Promise<Set<string>> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return new Set();
  const rows = await tx.user.findMany({ where: { id: { in: wanted }, role, status: "ACTIVE" }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}
