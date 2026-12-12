import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../lib/prisma.js";
import { resetDatabase } from "./helpers.js";
import { makeCourse } from "./notification-event-helpers.js";

// PREUVE DU VERROUILLAGE : ces deux tests n'utilisent aucun code metier. Ils verifient, sur la vraie base de test
// (Prisma 7 + PrismaPg + PostgreSQL), que SELECT ... FOR UPDATE dans une transaction interactive
// bloque la transaction concurrente et que celle-ci relit l'etat valide (isolation par defaut READ COMMITTED).
// Ils doivent REUSSIR des la phase RED : s'ils echouent, la strategie de verrou doit etre revue avant le GREEN.

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("preuve du verrou de formation (SELECT ... FOR UPDATE)", () => {
  beforeEach(resetDatabase);

  it("bloque la seconde transaction tant que la premiere n'a pas termine", async () => {
    const course = await makeCourse();
    const events: string[] = [];
    const aHoldsLock = deferred();
    const releaseA = deferred();

    const a = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM courses WHERE id = ${course.id} FOR UPDATE`;
      events.push("A-verrou");
      aHoldsLock.resolve();
      await releaseA.promise;
      events.push("A-fin");
    });
    await aHoldsLock.promise;

    const b = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM courses WHERE id = ${course.id} FOR UPDATE`;
      events.push("B-verrou");
    });

    await pause(400);
    expect(events).toEqual(["A-verrou"]); // B attend toujours

    releaseA.resolve();
    await Promise.all([a, b]);
    expect(events).toEqual(["A-verrou", "A-fin", "B-verrou"]);
  });

  it("la seconde transaction relit la valeur validee par la premiere (pas de lecture perimee)", async () => {
    const course = await makeCourse({ name: "Avant" });
    const aHoldsLock = deferred();
    const releaseA = deferred();

    const a = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM courses WHERE id = ${course.id} FOR UPDATE`;
      await tx.course.update({ where: { id: course.id }, data: { name: "Apres" } });
      aHoldsLock.resolve();
      await releaseA.promise;
    });
    await aHoldsLock.promise;

    const b = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM courses WHERE id = ${course.id} FOR UPDATE`;
      return (await tx.course.findUniqueOrThrow({ where: { id: course.id }, select: { name: true } })).name;
    });

    await pause(300);
    releaseA.resolve();
    const [, seenByB] = await Promise.all([a, b]);
    expect(seenByB).toBe("Apres");
  });
});
