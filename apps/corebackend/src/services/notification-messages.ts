// Gabarits des notifications metier. Les titres sont le contrat ; les textes sont en francais, sans donnee sensible
// (jamais la valeur d'une note, aucune adresse e-mail).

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

const T = NOTIFICATION_TITLES;

/** Fuseau d'affichage des dates (modifiable par NOTIFICATION_TIME_ZONE, sans autre configuration). */
function timeZone(): string {
  const configured = process.env.NOTIFICATION_TIME_ZONE;
  if (configured) {
    try {
      new Intl.DateTimeFormat("fr-FR", { timeZone: configured });
      return configured;
    } catch {
      // fuseau invalide : valeur par defaut
    }
  }
  return "Africa/Lagos";
}

function formatPeriod(startsAt: Date, endsAt: Date): string {
  const tz = timeZone();
  const day = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: tz });
  const time = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: tz });
  const sameDay = day.format(startsAt) === day.format(endsAt);
  return sameDay
    ? `le ${day.format(startsAt)}, de ${time.format(startsAt)} à ${time.format(endsAt)}`
    : `du ${day.format(startsAt)} ${time.format(startsAt)} au ${day.format(endsAt)} ${time.format(endsAt)}`;
}

const describe = (s: SessionInfo) => `« ${s.courseName} », ${formatPeriod(s.startsAt, s.endsAt)}, lieu : ${s.location}`;

export function enrollmentRequested(input: { studentName: string; courseName: string }): MessageContent {
  return { title: T.enrollmentRequested, body: `${input.studentName} demande à s'inscrire à la formation « ${input.courseName} ».` };
}
export function enrollmentConfirmed(input: { courseName: string }): MessageContent {
  return { title: T.enrollmentConfirmed, body: `Votre inscription à la formation « ${input.courseName} » est confirmée.` };
}
export function enrollmentCancelled(input: { courseName: string }): MessageContent {
  return { title: T.enrollmentCancelled, body: `Votre inscription à la formation « ${input.courseName} » a été annulée.` };
}
export function enrollmentCancelledByLearner(input: { studentName: string; courseName: string }): MessageContent {
  return { title: T.enrollmentCancelledByLearner, body: `${input.studentName} a annulé son inscription à la formation « ${input.courseName} ».` };
}
export function trainerAssigned(input: SessionInfo): MessageContent {
  return { title: T.trainerAssigned, body: `Vous êtes affecté(e) à une session de ${describe(input)}.` };
}
export function trainerRemoved(input: SessionInfo): MessageContent {
  return { title: T.trainerRemoved, body: `Vous n'êtes plus affecté(e) à la session de ${describe(input)}.` };
}
/** Destine au formateur en place et aux apprenants ; `trainerChanged` ajoute le changement de formateur au message. */
export function sessionModified(input: SessionInfo & { trainerChanged: boolean; trainerName: string | null }): MessageContent {
  const base = `La session de ${describe(input)} a été modifiée.`;
  if (!input.trainerChanged) return { title: T.sessionModified, body: base };
  const trainer = input.trainerName ? `Nouveau formateur : ${input.trainerName}.` : "Aucun formateur n'est affecté pour le moment.";
  return { title: T.sessionModified, body: `${base} ${trainer}` };
}
export function trainerChanged(input: SessionInfo & { trainerName: string | null }): MessageContent {
  const trainer = input.trainerName ? `Le nouveau formateur est ${input.trainerName}.` : "Aucun formateur n'est affecté pour le moment.";
  return { title: T.trainerChanged, body: `Le formateur de la session de ${describe(input)} a changé. ${trainer}` };
}
export function sessionCancelled(input: SessionInfo): MessageContent {
  return { title: T.sessionCancelled, body: `La session de ${describe(input)} est annulée.` };
}
export function evaluationCreated(input: { evaluationTitle: string; courseName: string }): MessageContent {
  return { title: T.evaluationCreated, body: `Une nouvelle évaluation « ${input.evaluationTitle} » a été ajoutée à la formation « ${input.courseName} ».` };
}
export function gradeAvailable(input: { evaluationTitle: string; courseName: string }): MessageContent {
  return { title: T.gradeAvailable, body: `Votre résultat à l'évaluation « ${input.evaluationTitle} » de la formation « ${input.courseName} » est disponible.` };
}
export function gradeUpdated(input: { evaluationTitle: string; courseName: string }): MessageContent {
  return { title: T.gradeUpdated, body: `Votre résultat à l'évaluation « ${input.evaluationTitle} » de la formation « ${input.courseName} » a été mis à jour.` };
}
