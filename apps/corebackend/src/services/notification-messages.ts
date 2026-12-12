// SQUELETTE (phase RED) : les titres sont le contrat, les gabarits restent a ecrire (phase GREEN).
// Les builders renvoient volontairement un contenu vide : les tests echouent sur leurs assertions, pas sur un import.

export interface MessageContent {
  title: string;
  body: string;
}

export const NOTIFICATION_TITLES = {
  enrollmentRequested: "Nouvelle demande d'inscription",
  enrollmentConfirmed: "Inscription confirmée",
  enrollmentCancelled: "Inscription annulée",
  enrollmentCancelledByLearner: "Inscription annulée par un apprenant",
  trainerAssigned: "Nouvelle affectation à une session",
  trainerRemoved: "Retrait d'une session",
  sessionModified: "Session modifiée",
  trainerChanged: "Changement de formateur",
  sessionCancelled: "Session annulée",
  evaluationCreated: "Nouvelle évaluation",
  gradeAvailable: "Note disponible",
  gradeUpdated: "Note mise à jour",
} as const;

export interface SessionInfo {
  courseName: string;
  startsAt: Date;
  endsAt: Date;
  location: string;
}

const EMPTY: MessageContent = { title: "", body: "" };

export function enrollmentRequested(_input: { studentName: string; courseName: string }): MessageContent {
  return EMPTY;
}
export function enrollmentConfirmed(_input: { courseName: string }): MessageContent {
  return EMPTY;
}
export function enrollmentCancelled(_input: { courseName: string }): MessageContent {
  return EMPTY;
}
export function enrollmentCancelledByLearner(_input: { studentName: string; courseName: string }): MessageContent {
  return EMPTY;
}
export function trainerAssigned(_input: SessionInfo): MessageContent {
  return EMPTY;
}
export function trainerRemoved(_input: SessionInfo): MessageContent {
  return EMPTY;
}
/** Destine au formateur en place et aux apprenants ; `trainerChanged` ajoute le changement de formateur au message. */
export function sessionModified(_input: SessionInfo & { trainerChanged: boolean; trainerName: string | null }): MessageContent {
  return EMPTY;
}
export function trainerChanged(_input: SessionInfo & { trainerName: string | null }): MessageContent {
  return EMPTY;
}
export function sessionCancelled(_input: SessionInfo): MessageContent {
  return EMPTY;
}
export function evaluationCreated(_input: { evaluationTitle: string; courseName: string }): MessageContent {
  return EMPTY;
}
export function gradeAvailable(_input: { evaluationTitle: string; courseName: string }): MessageContent {
  return EMPTY;
}
export function gradeUpdated(_input: { evaluationTitle: string; courseName: string }): MessageContent {
  return EMPTY;
}
