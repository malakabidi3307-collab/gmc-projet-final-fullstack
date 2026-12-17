# Securite des dependances - etat et risques residuels

## Ce qui a ete fait
- shadcn (outil CLI et feuille de style `shadcn/tailwind.css` importee a la compilation) est en devDependencies dans apps/web et apps/admin.
  Il n'est donc plus installe avec `pnpm install --prod` ni compte dans `pnpm audit --prod`. Il reste audite par `pnpm audit` (sans --prod).
  Le build doit toujours etre fait avec les devDependencies installees (c'est deja le cas : tailwind, typescript, eslint sont des devDependencies).
- Overrides pnpm cibles (pnpm-workspace.yaml) : chaque entree ne vise QUE la plage vulnerable et impose une version corrigee de la MEME version majeure.
  cross-spawn (critique, >= 7.1.1), lodash, mysql2, effect, fast-uri, ip-address, undici, systeminformation, hono, @hono/node-server, semver.
- Aucune alerte n'est masquee : pas d'ignore, pas de desactivation de l'audit.

## Reevaluation avant deploiement (2026-12-17)
Les deux exceptions temporaires du fichier `.github/audit-allowlist.json` ont ete reevaluees et LEVEES (la liste est maintenant vide) :

| Paquet | Avant | Correction | Verification executee |
|--------|-------|------------|-----------------------|
| deepmerge-ts 7.1.5 (GHSA-ggr8-5vv4-36mx, epuisement de pile sur graphes recursifs, corrige en 8.0.0) | exception `prod` : prisma > @prisma/config | Prisma 7.10.1 (correctif de la meme serie 7.10) : `@prisma/config@7.10.1` embarque deepmerge-ts 8.0.2. Aucun changement de version majeure de Prisma. | `pnpm why deepmerge-ts` = 8.0.2 seul ; `pnpm audit --prod` = aucune vulnerabilite ; `prisma generate`, `tsc`, tests backend OK |
| zod 3.25.x (GHSA-mrhx-c7xc-m3w5 / CVE-2023-54404, retire ensuite des bases CVE) | exception `all` : shadcn > zod-to-json-schema | shadcn 4.24.1 (devDependency) depend de zod ^4 : `pnpm why zod` = une seule version (4.x) | `pnpm audit` = aucune vulnerabilite ; builds Web et Admin et tests OK |

Preuve complementaire pour deepmerge-ts : le serveur Express compile (`node dist/server.js`, mode production) n'a charge, pendant une session de controle, AUCUN module `deepmerge-ts`, `@prisma/config` ni `prisma` (trace de la resolution des modules), c'est-a-dire que le CLI Prisma n'est jamais dans le chemin d'execution du serveur.

## Risques residuels
Aucune exception n'est en vigueur. Si `pnpm audit` signale a nouveau une vulnerabilite elevee ou critique :
1. mettre a jour la dependance parente (ou ajouter un override cible de la meme version majeure) ;
2. a defaut, ajouter une entree datee et justifiee dans `.github/audit-allowlist.json` (jamais pour une vulnerabilite critique).
Les alertes de gravite moyenne (par ex. minimatch via les outils ESLint de Next.js, devDependencies uniquement) n'entrent pas dans le deploiement : elles sont suivies par le workflow CI hebdomadaire.

## Verification
`pnpm install` puis `pnpm audit --prod` et `pnpm audit`. Relancer apres chaque mise a jour de Next.js, Prisma ou shadcn ; retirer un override des qu'une dependance parente embarque deja la version corrigee.
