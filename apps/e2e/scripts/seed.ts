// Fixtures deterministes. Execute par tsx dans le contexte du backend (env fourni par prepare-db.mjs).
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { USERS, OTHER } from "../tests/support/fixtures.ts";

const backend = process.env.E2E_BACKEND_DIR ?? join(process.cwd(), "..", "..", "corebackend");
const load = <T>(rel: string): Promise<T> => import(pathToFileURL(join(backend, "src", rel)).href) as Promise<T>;

const { prisma } = await load<{ prisma: any }>("lib/prisma.ts");
const { createUser } = await load<{ createUser: (input: any) => Promise<{ id: string }> }>("services/users.service.ts");

try {
  const ids: Record<string, string> = {};
  for (const [key, u] of Object.entries(USERS)) {
    const created = await createUser({ name: u.name, email: u.email, role: u.role, status: "ACTIVE", password: u.password, specialty: "specialty" in u ? u.specialty : undefined });
    ids[key] = created.id;
  }

  // Un cours d'un AUTRE formateur, avec session passee, inscription confirmee d'un AUTRE apprenant et evaluation.
  const day = 86_400_000;
  const course = await prisma.course.create({
    data: { name: OTHER.course, category: "Isolation", durationHours: 10, status: "PUBLISHED", trainerId: ids.trainerOther },
  });
  await prisma.trainingSession.create({
    data: { courseId: course.id, trainerId: ids.trainerOther, startsAt: new Date(Date.now() - day), endsAt: new Date(Date.now() - day + 2 * 3_600_000), location: "Salle Isolation", capacity: 10 },
  });
  await prisma.enrollment.create({ data: { studentId: ids.learnerOther, courseId: course.id, status: "CONFIRMED" } });
  await prisma.evaluation.create({ data: { title: OTHER.evaluation, courseId: course.id, maxScore: 20 } });
} finally {
  await prisma.$disconnect();
}
