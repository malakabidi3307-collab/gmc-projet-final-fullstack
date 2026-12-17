import request from "supertest";
import { CLIENT_ROLES } from "../config/clients.js";
import { prisma } from "../lib/prisma.js";
import { createUser } from "./helpers.js";
import { app, loginCookie, originOf, type Client } from "./session-helpers.js";

type RoleName = "ADMIN" | "TRAINER" | "LEARNER";
type StatusName = "ACTIVE" | "PENDING" | "DISABLED";
type EnrollmentStatusName = "PENDING" | "CONFIRMED" | "CANCELLED";
type CourseStatusName = "DRAFT" | "PUBLISHED" | "ARCHIVED";
type GradeStatusName = "PENDING" | "VALIDATED" | "FAILED";

const HOUR = 3_600_000;
export const hoursFromNow = (hours: number): Date => new Date(Date.now() + hours * HOUR);

// ---- Utilisateurs et connexions ----

export function makeUser(role: RoleName, n: number, options: { name?: string; status?: StatusName } = {}) {
  return createUser({
    role,
    email: `${role.toLowerCase()}${n}@test.example`,
    name: options.name ?? `${role === "ADMIN" ? "Admin" : role === "TRAINER" ? "Formateur" : "Apprenant"} Numero${n}`,
    status: options.status ?? "ACTIVE",
  });
}

export interface Actor {
  id: string;
  client: Client;
  cookie: string;
}

/** Choisit l'application dont la liste de roles autorises contient ce role (admin avant web). */
function clientFor(role: RoleName): Client {
  const found = (["admin", "web"] as const).find((client) => (CLIENT_ROLES[client] as readonly string[]).includes(role));
  if (!found) throw new Error(`Aucune application ne autorise le role ${role}`);
  return found;
}

export async function loginAs(user: { id: string; email: string; role: RoleName }): Promise<Actor> {
  const client = clientFor(user.role);
  return { id: user.id, client, cookie: await loginCookie(client, user.email) };
}

export function send(actor: Actor, method: "get" | "post" | "patch" | "put" | "delete", url: string, body?: object) {
  const req = request(app)[method](url).set("Origin", originOf(actor.client)).set("Cookie", actor.cookie);
  return body === undefined ? req : req.send(body);
}

// ---- Donnees metier ----

export function makeCourse(options: { name?: string; status?: CourseStatusName; trainerId?: string | null } = {}) {
  return prisma.course.create({
    data: {
      name: options.name ?? "Formation Alpha",
      category: "Test",
      durationHours: 10,
      status: options.status ?? "PUBLISHED",
      trainerId: options.trainerId ?? null,
    },
  });
}

export function makeEnrollmentRow(studentId: string, courseId: string, status: EnrollmentStatusName) {
  return prisma.enrollment.create({ data: { studentId, courseId, status } });
}

export function makeSessionRow(
  courseId: string,
  options: { trainerId?: string | null; startsInHours?: number; durationHours?: number; capacity?: number; location?: string } = {},
) {
  const startsAt = hoursFromNow(options.startsInHours ?? 48);
  return prisma.trainingSession.create({
    data: {
      courseId,
      trainerId: options.trainerId ?? null,
      startsAt,
      endsAt: new Date(startsAt.getTime() + (options.durationHours ?? 2) * HOUR),
      location: options.location ?? "Salle A1",
      capacity: options.capacity ?? 20,
    },
  });
}

export function makeEvaluationRow(courseId: string, title = "Controle Alpha", maxScore = 20) {
  return prisma.evaluation.create({ data: { courseId, title, maxScore } });
}

export function makeGradeRow(evaluationId: string, studentId: string, score: number | null, status: GradeStatusName) {
  return prisma.grade.create({ data: { evaluationId, studentId, score, status } });
}

// ---- Lecture des notifications ----

export function notificationsOf(userId: string) {
  return prisma.notification.findMany({ where: { userId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
}

export async function titlesOf(userId: string): Promise<string[]> {
  return (await notificationsOf(userId)).map((n) => n.title);
}

export function totalNotifications(): Promise<number> {
  return prisma.notification.count();
}

export const textOf = (n: { title: string; body: string }) => `${n.title} ${n.body}`;
