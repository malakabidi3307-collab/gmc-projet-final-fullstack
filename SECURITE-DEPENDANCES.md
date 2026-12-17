# Securite des dependances - etat et risques residuels

## Ce qui a ete fait
- shadcn (outil CLI et feuille de style `shadcn/tailwind.css` importee a la compilation) passe en devDependencies dans apps/web et apps/admin.
  Il n'est donc plus installe avec `pnpm install --prod` ni compte dans `pnpm audit --prod`. Il reste audite par `pnpm audit` (sans --prod).
  Le build doit toujours etre fait avec les devDependencies installees (c'est deja le cas : tailwind, typescript, eslint sont des devDependencies).
- Overrides pnpm cibles (pnpm-workspace.yaml) : chaque entree ne vise QUE la plage vulnerable et impose une version corrigee de la MEME version majeure.
  cross-spawn (critique, >= 7.1.1), lodash, mysql2, effect, fast-uri, ip-address, undici, systeminformation, hono, @hono/node-server, semver.
- Aucune alerte n'est masquee : pas d'ignore, pas de desactivation de l'audit.

## Risques residuels (non corriges volontairement)
| Paquet | Gravite | Chemin | Pourquoi non corrige |
|--------|---------|--------|----------------------|
| deepmerge-ts 7.x (corrige en 8.0.0) | elevee | prisma > @prisma/config | Seule correction = version MAJEURE (8) imposee a Prisma, non validable sans execution complete de `prisma migrate`. Charge uniquement par le CLI Prisma (optionnel), jamais par le serveur Express. A lever avec la prochaine mise a jour de Prisma |
| zod 3.25.x (corrige en 4.6.6) | elevee | shadcn > ... (devDependency) | Correction = version majeure ; outil de developpement uniquement, hors `pnpm audit --prod` |
| minimatch 10.x (corrige en 11.0.x) | moyenne | shadcn > ts-morph (devDependency) | Idem : version majeure, outil de developpement uniquement |

## Verification
`pnpm install` puis `pnpm audit --prod` et `pnpm audit`. Relancer apres chaque mise a jour de Next.js, Prisma ou shadcn ; retirer un override des qu'une dependance parente embarque deja la version corrigee.
