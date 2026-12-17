// Fixtures deterministes des E2E. Ce sont des valeurs de TEST : aucun identifiant ni secret reel.
export const USERS = {
  admin: { name: "Admin E2E", email: "admin.e2e@ifag.test", password: "E2e-Admin-Passw0rd-1", role: "ADMIN" },
  trainer: { name: "Formateur E2E", email: "formateur.e2e@ifag.test", password: "E2e-Trainer-Passw0rd-1", role: "TRAINER", specialty: "Tests E2E" },
  trainerOther: { name: "Formateur Autre E2E", email: "formateur.autre.e2e@ifag.test", password: "E2e-Trainer2-Passw0rd-1", role: "TRAINER", specialty: "Autre" },
  learner: { name: "Apprenant E2E", email: "apprenant.e2e@ifag.test", password: "E2e-Learner-Passw0rd-1", role: "LEARNER" },
  learnerOther: { name: "Apprenant Autre E2E", email: "apprenant.autre.e2e@ifag.test", password: "E2e-Learner2-Passw0rd-1", role: "LEARNER" },
  learnerProfile: { name: "Apprenant Profil E2E", email: "apprenant.profil.e2e@ifag.test", password: "E2e-Profile-Passw0rd-1", role: "LEARNER" },
  learnerLock: { name: "Apprenant Verrou E2E", email: "apprenant.verrou.e2e@ifag.test", password: "E2e-Lock-Passw0rd-1", role: "LEARNER" },
} as const;

export type UserKey = keyof typeof USERS;

// Donnees appartenant a un AUTRE formateur / AUTRE apprenant (tests d'isolation).
export const OTHER = {
  course: "Formation Autre Formateur E2E",
  evaluation: "Evaluation Autre E2E",
};
