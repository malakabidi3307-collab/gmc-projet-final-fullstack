import type { ReactNode } from "react";
import { CalendarDays, ClipboardCheck, TrendingUp } from "lucide-react";
import { Brand } from "@/components/ifag/brand";

const GRID = "linear-gradient(to right, rgb(255 255 255 / 0.045) 1px, transparent 1px), linear-gradient(to bottom, rgb(255 255 255 / 0.045) 1px, transparent 1px)";
const FADE = "radial-gradient(ellipse 80% 70% at 30% 45%, #000 20%, transparent 75%)";

const HIGHLIGHTS = [
  { icon: CalendarDays, title: "Formations et sessions", text: "Une planification claire, du catalogue au calendrier." },
  { icon: ClipboardCheck, title: "Présences", text: "Un suivi simple des présences, session après session." },
  { icon: TrendingUp, title: "Résultats", text: "Les évaluations et la progression de chaque apprenant." },
];

// Page d'authentification : panneau institutionnel (gauche) + carte de connexion (droite).
// Composant purement visuel : aucune logique d'authentification ici (le formulaire arrive en children).
export function AuthShell({ eyebrow, children }: { eyebrow: string; children: ReactNode }) {
  return (
    <main className="grid min-h-svh lg:grid-cols-[1.1fr_1fr]">
      <section className="relative isolate hidden overflow-hidden bg-sidebar text-sidebar-foreground lg:flex lg:flex-col">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute inset-0" style={{ backgroundImage: GRID, backgroundSize: "56px 56px", maskImage: FADE, WebkitMaskImage: FADE }} />
          <div className="absolute -right-40 -top-40 size-[30rem] rounded-full bg-primary/25 blur-3xl" />
          <div className="absolute -bottom-48 -left-32 size-[26rem] rounded-full bg-sidebar-accent blur-3xl" />
          <svg className="absolute -bottom-24 -right-24 size-[28rem] text-white/10" viewBox="0 0 400 400" fill="none" stroke="currentColor" strokeWidth="1">
            <circle cx="200" cy="200" r="60" />
            <circle cx="200" cy="200" r="110" />
            <circle cx="200" cy="200" r="160" />
            <circle cx="200" cy="200" r="198" />
          </svg>
        </div>

        <div className="flex flex-1 flex-col px-12 py-10 xl:px-16 xl:py-12">
          <Brand className="text-white" />

          <div className="flex flex-1 items-center">
            <div className="max-w-xl py-12">
              <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium uppercase tracking-[0.14em] text-sidebar-foreground/80">
                <span className="size-1.5 rounded-full bg-[color-mix(in_oklab,var(--primary)_55%,white)]" aria-hidden="true" />
                {eyebrow}
              </p>
              <h2 className="text-balance font-[family-name:var(--font-display)] text-4xl leading-[1.1] tracking-tight text-white xl:text-5xl">
                Piloter la formation,{" "}
                <span className="text-[color-mix(in_oklab,var(--primary)_55%,white)]">simplement.</span>
              </h2>
              <p className="mt-5 max-w-md text-pretty text-base leading-relaxed text-sidebar-foreground/80">
                Formations, sessions, présences et résultats réunis dans un espace unique pour l’administration, les formateurs et les apprenants.
              </p>
              <ul className="mt-10 grid gap-5 border-t border-white/10 pt-8">
                {HIGHLIGHTS.map(({ icon: Icon, title, text }) => (
                  <li key={title} className="flex items-start gap-4">
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-white/5 text-[color-mix(in_oklab,var(--primary)_55%,white)] ring-1 ring-white/10" aria-hidden="true">
                      <Icon className="size-5" />
                    </span>
                    <span className="grid gap-0.5">
                      <span className="text-sm font-semibold text-white">{title}</span>
                      <span className="text-sm text-sidebar-foreground/70">{text}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <p className="text-xs text-sidebar-foreground/60">IFAG Formation · Plateforme de gestion des formations</p>
        </div>
      </section>

      <section className="flex min-h-svh flex-col bg-background lg:min-h-0">
        <header className="px-6 pt-6 sm:px-10 lg:hidden">
          <Brand className="text-foreground" />
        </header>
        <div className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8 lg:p-12">
          <div className="w-full max-w-md">
            <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
              <div className="h-1 bg-gradient-to-r from-primary to-[color-mix(in_oklab,var(--primary)_55%,white)]" aria-hidden="true" />
              <div className="p-6 sm:p-10">
                <h1 className="text-2xl font-semibold tracking-tight">Bienvenue sur IFAG Formation</h1>
                <p className="mb-8 mt-2 text-sm text-muted-foreground">Connectez-vous avec votre compte institutionnel.</p>
                {children}
              </div>
            </div>
            <p className="mt-6 text-center text-xs text-muted-foreground">Accès réservé aux comptes institutionnels IFAG Formation.</p>
          </div>
        </div>
      </section>
    </main>
  );
}
