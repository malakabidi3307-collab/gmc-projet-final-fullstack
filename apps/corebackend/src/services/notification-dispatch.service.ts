// SQUELETTE (phase RED) : point d'entree unique de creation des notifications metier.
// Aucun comportement : l'implementation (verrou de formation, createMany, resolveurs de destinataires) arrive en phase GREEN.
import type { TransactionClient } from "../generated/prisma/internal/prismaNamespace.js";
import type { MessageContent } from "./notification-messages.js";

export type Tx = TransactionClient;

/** Verrouille la ligne de la formation (SELECT ... FOR UPDATE) pour serialiser les operations qui la concernent. */
export async function lockCourse(_tx: Tx, _courseId: string): Promise<void> {
  // phase GREEN
}

/** Cree une notification par destinataire (une seule requete createMany) et renvoie leur nombre. */
export async function notifyUsers(_tx: Tx, _userIds: readonly string[], _content: MessageContent): Promise<number> {
  return 0;
}
