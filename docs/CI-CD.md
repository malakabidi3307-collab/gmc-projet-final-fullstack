# CI/CD - organisation et exploitation

## Pipeline CI (`.github/workflows/ci.yml`)
Declenchement : PR vers `main`, push sur `main` et `release/**`, lancement manuel, et chaque lundi (derive d'environnement et nouvelles vulnerabilites).
Une execution plus recente sur la meme PR/branche annule l'ancienne (jamais sur `main`). Permissions : `contents: read` uniquement. Aucun secret n'est utilise.

```
lint-typecheck --+
test-backend   --+--> e2e ------------+
test-frontend  --+  (needs)           |
build (x3)  ---------------------------+--> ci-success   (controle unique exige par la protection de branche)
audit  --------------------------------+
```
| Job | Contenu | Base de donnees |
|---|---|---|
| lint-typecheck | ESLint Web/Admin, tsc Backend/Web/Admin/E2E | aucune |
| test-backend | `prisma migrate deploy` puis 493+ tests | service `postgres:18`, base `ifag_test` |
| test-frontend | tests Web (147) et Admin (75), en parallele | aucune |
| build | builds Backend (`tsc`), Web et Admin (`next build`, cache `.next/cache`) | aucune |
| audit | politique d'audit (voir ci-dessous), rapports JSON en artefact | aucune |
| e2e | Chromium + 56 tests Playwright, rapport HTML et traces | service `postgres:18`, base `ifag_e2e` creee par `prepare-db.mjs` |
| ci-success | echoue si un job n'est pas `success` | aucune |

Isolation des bases : chaque job a son propre conteneur PostgreSQL detruit en fin de job. `ifag_db` n'apparait nulle part ; un garde-fou refuse toute `DATABASE_URL` hors `ifag_test`, et les scripts E2E refusent toute base autre que `ifag_e2e` (hote local uniquement).
Fuseau : `TZ=Africa/Lagos` (celui de la validation locale) pour Node et PostgreSQL.

## Politique d'audit (`.github/scripts/audit-policy.mjs`, `.github/audit-allowlist.json`)
- Production (`pnpm audit --prod`) : **critique = echec, sans exception** ; **elevee = echec sauf entree documentee** dans `audit-allowlist.json` (raison + date d'expiration) ; moyenne/faible = signalees dans le resume du job.
- Complet (outils de developpement) : echec si critique ; le reste est signale.
- Une exception expiree fait echouer la CI : on reevalue ou on renouvelle avec justification (voir `SECURITE-DEPENDANCES.md`).
- Exceptions actuelles : `deepmerge-ts` (CLI Prisma), `zod` 3.25 (outil shadcn, dev). Elles expirent le 2027-03-31.

## Reproduire la CI en local
```powershell
pnpm install --frozen-lockfile
pnpm --filter @ifag/corebackend exec prisma generate
pnpm --filter @ifag/web lint ; pnpm --filter @ifag/admin lint
pnpm --filter @ifag/corebackend typecheck ; pnpm --filter @ifag/web exec tsc --noEmit ; pnpm --filter @ifag/admin exec tsc --noEmit
pnpm --filter @ifag/corebackend test ; pnpm --filter @ifag/web test ; pnpm --filter @ifag/admin test
pnpm e2e
```

## Livraison / deploiement (squelette : `.github/workflows/deploy.yml`)
Aucun fournisseur choisi, aucun deploiement reel. Les jobs de deploiement ne s'executent que si la variable de depot `DEPLOY_ENABLED` vaut `true`.
- `verify-ci` : refuse tout commit dont la CI complete n'est pas verte **sur `main`** (evenement `workflow_run`, ou verification par `gh run list` pour un lancement manuel).
- Environnements GitHub : `staging` (automatique apres CI verte sur `main`) et `production` (lancement manuel avec SHA, **approbation obligatoire**).
- Separation : secrets et variables **propres a chaque environnement** (Settings > Environments). Jamais de secret au niveau du depot pour la production.
- Variables a prevoir par environnement (voir `.env.example`) : `DATABASE_URL`, `JWT_SECRET` (aleatoire, 32+ caracteres, different par environnement), `WEB_ORIGIN`, `ADMIN_ORIGIN` (https), `COOKIE_SAME_SITE`, `COOKIE_DOMAIN`, `TRUST_PROXY`, `AUTH_RATE_LIMIT_*` ; pour Web et Admin : `API_INTERNAL_URL`, `WEB_APP_ORIGIN` / `ADMIN_APP_ORIGIN`.
- Etapes a definir au prochain lot : build des artefacts, `prisma migrate deploy` (jamais `migrate reset` ni `db push`), sonde `/api/health`, strategie de retour arriere.
