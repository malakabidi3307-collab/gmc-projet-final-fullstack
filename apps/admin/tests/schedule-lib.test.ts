import { describe, expect, it } from "vitest";
import {
  NO_TRAINER, addDays, filterByTrainer, formatHour, placeInDay, startOfWeek, toSegments, trainerOptions, visibleDayCount, visibleHours, weekRange,
  type ScheduleSession,
} from "@/lib/schedule";

// Dates construites en heure LOCALE : les tests ne dependent pas du fuseau de la machine.
const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);
const monday = local(2026, 10, 12); // lundi 12 octobre 2026

function session(over: Partial<ScheduleSession> & { startsAt: Date; endsAt: Date }): ScheduleSession {
  return { id: "s1", course: "Gestion de projet", courseId: "c1", trainer: "S. Benali", trainerId: "t1", location: "Salle B2", ...over };
}

describe("semaine", () => {
  it("startOfWeek renvoie le lundi 00:00 local, quel que soit le jour", () => {
    for (const d of [12, 13, 14, 15, 16, 17, 18]) {
      expect(startOfWeek(local(2026, 10, d, 15, 30)).getTime()).toBe(monday.getTime());
    }
    expect(startOfWeek(local(2026, 10, 19, 0, 0)).getTime()).toBe(local(2026, 10, 19).getTime());
  });

  it("weekRange couvre sept jours calendaires, meme au changement d'heure", () => {
    const { from, to } = weekRange(monday);
    expect(from.getTime()).toBe(monday.getTime());
    expect(to.getTime()).toBe(local(2026, 10, 19).getTime());
    const dst = startOfWeek(local(2026, 10, 26)); // semaine du changement d'heure en Europe
    expect(weekRange(dst).to.getTime()).toBe(addDays(dst, 7).getTime());
    expect(weekRange(dst).to.getDay()).toBe(1);
  });
});

describe("segments par jour", () => {
  it("une session d'un jour produit un segment aux bonnes heures", () => {
    const [seg] = toSegments([session({ startsAt: local(2026, 10, 14, 9), endsAt: local(2026, 10, 14, 12, 30) })], monday);
    expect(seg).toMatchObject({ day: 2, startMin: 540, endMin: 750, continuesBefore: false, continuesAfter: false });
  });

  it("une session sur plusieurs jours est decoupee et signale ses prolongements", () => {
    const segs = toSegments([session({ startsAt: local(2026, 10, 14, 16), endsAt: local(2026, 10, 16, 10) })], monday);
    expect(segs.map((s) => [s.day, s.startMin, s.endMin, s.continuesBefore, s.continuesAfter])).toEqual([
      [2, 960, 1440, false, true],
      [3, 0, 1440, true, true],
      [4, 0, 600, true, false],
    ]);
  });

  it("une session qui deborde de la semaine est tronquee, une session hors semaine est ignoree", () => {
    const over = session({ id: "a", startsAt: local(2026, 10, 18, 22), endsAt: local(2026, 10, 19, 2) });
    const before = session({ id: "b", startsAt: local(2026, 10, 10, 9), endsAt: local(2026, 10, 10, 11) });
    const after = session({ id: "c", startsAt: local(2026, 10, 19, 0), endsAt: local(2026, 10, 19, 2) });
    const segs = toSegments([over, before, after], monday);
    expect(segs).toHaveLength(1);
    expect(segs[0]).toMatchObject({ sessionId: "a", day: 6, startMin: 1320, endMin: 1440, continuesAfter: true });
  });

  it("les segments sont tries par jour puis par heure", () => {
    const segs = toSegments([
      session({ id: "b", startsAt: local(2026, 10, 13, 14), endsAt: local(2026, 10, 13, 15) }),
      session({ id: "a", startsAt: local(2026, 10, 13, 9), endsAt: local(2026, 10, 13, 10) }),
      session({ id: "c", startsAt: local(2026, 10, 12, 18), endsAt: local(2026, 10, 12, 19) }),
    ], monday);
    expect(segs.map((s) => s.sessionId)).toEqual(["c", "a", "b"]);
  });
});

describe("affichage", () => {
  it("cinq jours par defaut, sept si une session tombe le week-end", () => {
    const weekday = toSegments([session({ startsAt: local(2026, 10, 16, 9), endsAt: local(2026, 10, 16, 10) })], monday);
    const weekend = toSegments([session({ startsAt: local(2026, 10, 17, 9), endsAt: local(2026, 10, 17, 10) })], monday);
    expect(visibleDayCount(weekday)).toBe(5);
    expect(visibleDayCount(weekend)).toBe(7);
  });

  it("plage horaire : 8 h a 18 h, elargie pour ne jamais masquer une session", () => {
    expect(visibleHours([])).toEqual({ first: 8, last: 18 });
    const inside = toSegments([session({ startsAt: local(2026, 10, 12, 9), endsAt: local(2026, 10, 12, 12) })], monday);
    expect(visibleHours(inside)).toEqual({ first: 8, last: 18 });
    const wide = toSegments([session({ startsAt: local(2026, 10, 12, 6, 30), endsAt: local(2026, 10, 12, 20, 15) })], monday);
    expect(visibleHours(wide)).toEqual({ first: 6, last: 21 });
  });

  it("formatHour affiche HH:MM", () => {
    expect([formatHour(0), formatHour(540), formatHour(755), formatHour(1440)]).toEqual(["00:00", "09:00", "12:35", "00:00"]);
  });
});

describe("sessions simultanees", () => {
  const seg = (id: string, startMin: number, endMin: number) =>
    toSegments([session({ id, startsAt: local(2026, 10, 12, 0, startMin), endsAt: local(2026, 10, 12, 0, endMin) })], monday)[0];

  it("sans chevauchement : une seule colonne", () => {
    const p = placeInDay([seg("a", 540, 600), seg("b", 600, 660)]);
    expect([...p.values()]).toEqual([{ lane: 0, lanes: 1 }, { lane: 0, lanes: 1 }]);
  });

  it("deux sessions simultanees : deux colonnes", () => {
    const p = placeInDay([seg("a", 540, 660), seg("b", 600, 720)]);
    expect(p.get("a:0")).toEqual({ lane: 0, lanes: 2 });
    expect(p.get("b:0")).toEqual({ lane: 1, lanes: 2 });
  });

  it("une colonne liberee est reutilisee et les groupes independants restent separes", () => {
    const p = placeInDay([seg("a", 540, 600), seg("b", 560, 700), seg("c", 610, 660), seg("d", 900, 960)]);
    expect(p.get("a:0")).toEqual({ lane: 0, lanes: 2 });
    expect(p.get("b:0")).toEqual({ lane: 1, lanes: 2 });
    expect(p.get("c:0")).toEqual({ lane: 0, lanes: 2 });
    expect(p.get("d:0")).toEqual({ lane: 0, lanes: 1 });
  });
});

describe("filtre formateur", () => {
  const rows = [
    session({ id: "1", startsAt: monday, endsAt: addDays(monday, 0), trainer: "S. Benali", trainerId: "t1" }),
    session({ id: "2", startsAt: monday, endsAt: addDays(monday, 0), trainer: "K. Merabet", trainerId: "t2" }),
    session({ id: "3", startsAt: monday, endsAt: addDays(monday, 0), trainer: "S. Benali", trainerId: "t1" }),
    session({ id: "4", startsAt: monday, endsAt: addDays(monday, 0), trainer: null, trainerId: null }),
  ];

  it("liste les formateurs presents, sans doublon, tries par nom", () => {
    expect(trainerOptions(rows)).toEqual([{ id: "t2", name: "K. Merabet" }, { id: "t1", name: "S. Benali" }]);
  });

  it("filtre par formateur, sans formateur, ou tout", () => {
    expect(filterByTrainer(rows, "all")).toHaveLength(4);
    expect(filterByTrainer(rows, "t1").map((r) => r.id)).toEqual(["1", "3"]);
    expect(filterByTrainer(rows, NO_TRAINER).map((r) => r.id)).toEqual(["4"]);
    expect(filterByTrainer(rows, "inconnu")).toEqual([]);
  });
});
