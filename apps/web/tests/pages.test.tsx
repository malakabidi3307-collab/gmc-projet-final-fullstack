import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const guard = vi.hoisted(() => ({
  requireWebUser: vi.fn(async () => ({ id: "u1", name: "Nom", email: "n@b.co", role: "trainer" })),
  requireWebRole: vi.fn(async () => ({ id: "u1", name: "Nom", email: "n@b.co", role: "trainer" })),
}));
vi.mock("@/lib/server/session", () => guard);
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); }, useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/" }));

const SRC = path.resolve(import.meta.dirname, "../src");
beforeEach(() => vi.clearAllMocks());

// Chaque page privee verifie le role cote serveur AVANT le rendu (le backend reste l'autorite).
const PAGES: [string, string[]][] = [
  ["dashboard", ["trainer", "learner"]],
  ["formations", ["trainer", "learner"]],
  ["notifications", ["trainer", "learner"]],
  ["profil", ["trainer", "learner"]],
  ["sessions", ["trainer"]],
  ["emploi-du-temps", ["trainer"]],
  ["presences", ["trainer"]],
  ["evaluations", ["trainer"]],
  ["planning", ["learner"]],
  ["progression", ["learner"]],
  ["resultats", ["learner"]],
];

// Imports statiques (pas d'import dynamique a chemin variable : Vite ne peut pas les analyser).
const LOADERS: Record<string, () => Promise<{ default: () => Promise<unknown> }>> = {
  "dashboard": () => import("@/app/(app)/dashboard/page"),
  "formations": () => import("@/app/(app)/formations/page"),
  "notifications": () => import("@/app/(app)/notifications/page"),
  "profil": () => import("@/app/(app)/profil/page"),
  "sessions": () => import("@/app/(app)/sessions/page"),
  "emploi-du-temps": () => import("@/app/(app)/emploi-du-temps/page"),
  "presences": () => import("@/app/(app)/presences/page"),
  "evaluations": () => import("@/app/(app)/evaluations/page"),
  "planning": () => import("@/app/(app)/planning/page"),
  "progression": () => import("@/app/(app)/progression/page"),
  "resultats": () => import("@/app/(app)/resultats/page"),
};

describe("pages privees", () => {
  it.each(PAGES)("/%s exige les roles %j", async (page, roles) => {
    const mod = await LOADERS[page]();
    await mod.default();
    expect(guard.requireWebRole).toHaveBeenCalledWith(...roles);
  });

  it("la couche (app) exige une session valide avant tout rendu", async () => {
    const { default: AppLayout } = await import("@/app/(app)/layout");
    const element = await AppLayout({ children: null });
    expect(guard.requireWebUser).toHaveBeenCalledTimes(1);
    expect(element).toBeTruthy();
  });

  it("l'accueil renvoie vers /dashboard (la garde decide ensuite)", async () => {
    const { default: Home } = await import("@/app/page");
    expect(() => Home()).toThrow("REDIRECT:/dashboard");
  });
});

describe("plus aucune donnee de demonstration dans Web", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
  it("les modules de demonstration n'existent plus", () => {
    expect(() => statSync(path.join(SRC, "data/demo.ts"))).toThrow();
    expect(() => statSync(path.join(SRC, "lib/config.ts"))).toThrow();
  });
  it("aucun fichier source ne reference la demonstration, le changement de role ", () => {
    const offenders = files(SRC).filter((f) => /USE_DEMO|DemoNotice|data\/demo|@\/lib\/config|setRole|Rôle de démonstration|NEXT_PUBLIC_USE_DEMO|localStorage|sessionStorage/.test(readFileSync(f, "utf8")));
    expect(offenders.map((f) => path.relative(SRC, f))).toEqual([]);
  });
});
