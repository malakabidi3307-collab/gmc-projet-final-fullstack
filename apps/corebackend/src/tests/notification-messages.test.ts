import { describe, expect, it } from "vitest";
import * as messages from "../services/notification-messages.js";
import { NOTIFICATION_TITLES as T } from "../services/notification-messages.js";

const startsAt = new Date("2026-12-20T09:00:00.000Z");
const endsAt = new Date("2026-12-20T12:00:00.000Z");
const session = { courseName: "Formation Alpha", startsAt, endsAt, location: "Salle Atlas" };

describe("gabarits de notifications", () => {
  it("demande d'inscription : titre fixe, nom de l'apprenant et de la formation", () => {
    const m = messages.enrollmentRequested({ studentName: "Amel Brahimi", courseName: "Formation Alpha" });
    expect(m.title).toBe(T.enrollmentRequested);
    expect(m.body).toContain("Amel Brahimi");
    expect(m.body).toContain("Formation Alpha");
  });

  it("confirmation d'inscription : titre fixe et nom de la formation", () => {
    const m = messages.enrollmentConfirmed({ courseName: "Formation Alpha" });
    expect(m.title).toBe(T.enrollmentConfirmed);
    expect(m.body).toContain("Formation Alpha");
  });

  it("annulation d'inscription : titre fixe et nom de la formation", () => {
    const m = messages.enrollmentCancelled({ courseName: "Formation Alpha" });
    expect(m.title).toBe(T.enrollmentCancelled);
    expect(m.body).toContain("Formation Alpha");
  });

  it("annulation par l'apprenant (message aux administrateurs) : apprenant et formation", () => {
    const m = messages.enrollmentCancelledByLearner({ studentName: "Amel Brahimi", courseName: "Formation Alpha" });
    expect(m.title).toBe(T.enrollmentCancelledByLearner);
    expect(m.body).toContain("Amel Brahimi");
    expect(m.body).toContain("Formation Alpha");
  });

  it("affectation et retrait d'un formateur : titres distincts, formation et lieu", () => {
    const assigned = messages.trainerAssigned(session);
    const removed = messages.trainerRemoved(session);
    expect(assigned.title).toBe(T.trainerAssigned);
    expect(removed.title).toBe(T.trainerRemoved);
    expect(assigned.title).not.toBe(removed.title);
    for (const m of [assigned, removed]) {
      expect(m.body).toContain("Formation Alpha");
      expect(m.body).toContain("Salle Atlas");
    }
  });

  it("session modifiee : titre fixe, formation et nouveau lieu ; mentionne le formateur quand il change", () => {
    const m = messages.sessionModified({ ...session, trainerChanged: true, trainerName: "Karim Benali" });
    expect(m.title).toBe(T.sessionModified);
    expect(m.body).toContain("Formation Alpha");
    expect(m.body).toContain("Salle Atlas");
    expect(m.body).toContain("Karim Benali");
  });

  it("changement de formateur : titre fixe, formation, et nom du nouveau formateur s'il existe", () => {
    const named = messages.trainerChanged({ ...session, trainerName: "Karim Benali" });
    const unnamed = messages.trainerChanged({ ...session, trainerName: null });
    expect(named.title).toBe(T.trainerChanged);
    expect(named.body).toContain("Karim Benali");
    expect(unnamed.title).toBe(T.trainerChanged);
    expect(unnamed.body).toContain("Formation Alpha");
    expect(unnamed.body).not.toContain("null");
  });

  it("session annulee : titre fixe, formation et lieu", () => {
    const m = messages.sessionCancelled(session);
    expect(m.title).toBe(T.sessionCancelled);
    expect(m.body).toContain("Formation Alpha");
    expect(m.body).toContain("Salle Atlas");
  });

  it("nouvelle evaluation : ne parle jamais de publication", () => {
    const m = messages.evaluationCreated({ evaluationTitle: "Controle Alpha", courseName: "Formation Alpha" });
    expect(m.title).toBe(T.evaluationCreated);
    expect(m.body).toContain("Controle Alpha");
    expect(m.body).toContain("Formation Alpha");
    expect(`${m.title} ${m.body}`.toLowerCase()).not.toContain("publi");
  });

  it("notes : titres distincts, evaluation et formation, aucune valeur de note", () => {
    const available = messages.gradeAvailable({ evaluationTitle: "Controle Alpha", courseName: "Formation Alpha" });
    const updated = messages.gradeUpdated({ evaluationTitle: "Controle Alpha", courseName: "Formation Alpha" });
    expect(available.title).toBe(T.gradeAvailable);
    expect(updated.title).toBe(T.gradeUpdated);
    for (const m of [available, updated]) {
      expect(m.body).toContain("Controle Alpha");
      expect(m.body).toContain("Formation Alpha");
      expect(m.body).not.toMatch(/\d+\s*\/\s*\d+/); // pas de "14/20"
    }
  });

  it("tous les gabarits : contenu non vide, titre <= 150 caracteres, aucun e-mail", () => {
    const all = [
      messages.enrollmentRequested({ studentName: "A B", courseName: "F" }),
      messages.enrollmentConfirmed({ courseName: "F" }),
      messages.enrollmentCancelled({ courseName: "F" }),
      messages.enrollmentCancelledByLearner({ studentName: "A B", courseName: "F" }),
      messages.trainerAssigned(session),
      messages.trainerRemoved(session),
      messages.sessionModified({ ...session, trainerChanged: false, trainerName: null }),
      messages.trainerChanged({ ...session, trainerName: null }),
      messages.sessionCancelled(session),
      messages.evaluationCreated({ evaluationTitle: "E", courseName: "F" }),
      messages.gradeAvailable({ evaluationTitle: "E", courseName: "F" }),
      messages.gradeUpdated({ evaluationTitle: "E", courseName: "F" }),
    ];
    expect(all).toHaveLength(12);
    for (const m of all) {
      expect(m.title.length).toBeGreaterThan(0);
      expect(m.title.length).toBeLessThanOrEqual(150);
      expect(m.body.length).toBeGreaterThan(0);
      expect(`${m.title} ${m.body}`).not.toContain("@");
    }
  });
});
