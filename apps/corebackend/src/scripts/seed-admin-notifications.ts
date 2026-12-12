import "dotenv/config";
import { prisma } from "../lib/prisma.js";

// Donnees de TEST pour l'interface admin : cinq notifications (trois non lues, deux lues) pour UN compte ADMIN.
// Usage : IFAG_ADMIN_EMAIL=admin@exemple.com pnpm --filter @ifag/corebackend seed:admin-notifications
// Idempotent : une notification deja presente (meme titre) n'est ni recreee ni modifiee, son etat de lecture est conserve.
// Aucune suppression, aucun utilisateur modifie, aucune migration.

const ALLOWED_DATABASE = "ifag_db";
const TEST_PREFIX = "[TEST]";

export const testNotifications = [
  { title: `${TEST_PREFIX} Nouvelle inscription à valider`, body: "Donnée de test : une inscription est en attente de confirmation.", read: false, minutesAgo: 10 },
  { title: `${TEST_PREFIX} Session presque complète`, body: "Donnée de test : une session a atteint 90 % de sa capacité.", read: false, minutesAgo: 120 },
  { title: `${TEST_PREFIX} Évaluation à saisir`, body: "Donnée de test : des notes sont à renseigner pour une évaluation.", read: false, minutesAgo: 24 * 60 },
  { title: `${TEST_PREFIX} Rapport hebdomadaire disponible`, body: "Donnée de test : le rapport de présence de la semaine est prêt.", read: true, minutesAgo: 3 * 24 * 60 },
  { title: `${TEST_PREFIX} Bienvenue dans l'administration IFAG`, body: "Donnée de test : votre espace d'administration est opérationnel.", read: true, minutesAgo: 7 * 24 * 60 },
] as const;

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Seed de test interdit en production.");
  }

  const databaseUrl = process.env.DATABASE_URL ?? "";
  if (!databaseUrl) throw new Error("DATABASE_URL manquante.");
  const databaseName = new URL(databaseUrl).pathname.replace(/^\//, "");
  if (databaseName !== ALLOWED_DATABASE) {
    throw new Error(`Base non autorisée : ${databaseName}. Ce script est réservé à ${ALLOWED_DATABASE}.`);
  }

  const email = (process.env.IFAG_ADMIN_EMAIL ?? "").trim().toLowerCase();
  if (!email) throw new Error("IFAG_ADMIN_EMAIL est requis : indiquez l'adresse du compte administrateur destinataire.");

  const admin = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true, role: true } });
  if (!admin) throw new Error(`Aucun utilisateur avec l'adresse ${email}.`);
  if (admin.role !== "ADMIN") throw new Error(`${email} n'a pas le rôle ADMIN (rôle : ${admin.role}).`);

  let created = 0;
  for (const item of testNotifications) {
    const existing = await prisma.notification.findFirst({ where: { userId: admin.id, title: item.title }, select: { id: true } });
    if (existing) continue; // jamais de mise a jour : l'etat de lecture actuel est conserve
    await prisma.notification.create({
      data: {
        userId: admin.id,
        title: item.title,
        body: item.body,
        read: item.read,
        createdAt: new Date(Date.now() - item.minutesAgo * 60_000),
      },
    });
    created += 1;
  }

  const unread = await prisma.notification.count({ where: { userId: admin.id, read: false } });
  console.log(`${created} notification(s) de test créée(s), ${testNotifications.length - created} déjà présente(s) pour ${admin.email}. Non lues (total) : ${unread}.`);
}

main()
  .catch((error: unknown) => {
    console.error("Erreur pendant le seed des notifications admin :", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
