# Deploiement en ligne 100 % gratuit - IFAG Formation

Architecture : **Neon** (PostgreSQL) <- **Render Free** (API Express) <- **Vercel Hobby** (Web et Admin, deux projets) ; **GitHub Actions** deploie, **seulement apres une CI verte**.

```
Navigateur --https--> Vercel (Web)   --https, serveur a serveur--> Render (API Express) --TLS--> Neon (PostgreSQL, Frankfurt)
Navigateur --https--> Vercel (Admin) --https, serveur a serveur--> Render (API Express)
```

Le navigateur ne parle JAMAIS a l'API : il parle uniquement a son application Next.js (BFF, meme origine). Les cookies de session sont donc poses par chaque application sur SON domaine Vercel (host-only, HttpOnly, Secure, SameSite=Lax). L'API n'a aucune origine navigateur a ouvrir en CORS, hormis les deux applications (liste fermee).

Valeurs de cette page verifiees le **2026-12-17** (sources en fin de document). Les offres gratuites changent : reverifier avant une echeance importante.

---

## 1. Limites actuelles des offres gratuites et compatibilite

| Service | Limite gratuite (verifiee) | Impact sur IFAG | Decision |
|---|---|---|---|
| **Render Free (web service)** | Mise en veille apres **15 min** sans trafic entrant ; reveil ~**1 min** ; **750 h d'instance gratuites / mois** et par espace de travail ; systeme de fichiers ephemere ; **pas de commande pre-deploy** (reservee aux offres payantes) ; retour arriere vers les **2 deploiements precedents** ; minutes de build mensuelles limitees | L'API garde ses etats en base (sessions, verrouillages) : seuls les compteurs du limiteur (memoire) repartent a zero apres un reveil. Pas de fichier a conserver. Migrations impossibles cote Render | Migrations lancees par GitHub Actions avant le deploiement. Reveil absorbe par le BFF (attente) et le warm-up facultatif |
| **Vercel Hobby** | Usage **non commercial** et personnel ; **100 deploiements / jour** ; fonctions jusqu'a **300 s** ; une region de fonctions au choix ; retour arriere instantane vers le **deploiement de production precedent** seulement ; anciens deploiements supprimes au-dela de 10 Go | Projet de fin de formation = usage non commercial : conforme. 2 projets (Web, Admin) : sous la limite de projets par depot. Attente du reveil Render (~1 min) < 300 s | Une seule region `fra1` (Frankfurt, comme Neon et Render) |
| **Neon Free** | **100 CU-heures / mois / projet**, **1 Go** de stockage par projet, calcul mis en veille apres **5 min** (non modifiable en Free), **6 h** d'historique (restauration instantanee, branche racine), 10 branches, PgBouncer (hote `-pooler`) | 100 CU-h = ~400 h de calcul 0,25 CU : suffisant tant que la base dort hors usage. Reveil < 1 s a quelques secondes | Chaine **poolee** pour l'API, chaine **directe** pour les migrations |
| **GitHub Actions** | Depot public : minutes gratuites illimitees ; depot prive (GitHub Free) : 2 000 min / mois ; environnements avec approbateurs requis : depots publics seulement en offre gratuite | CI + deploiement ~15-20 min par mise en production | Si le depot est prive : pas d'approbation manuelle d'environnement, mais l'interrupteur `DEPLOY_ENABLED` et le declenchement manuel restent disponibles |

**Aucune facturation automatique n'est activee** : aucun plan payant n'est selectionne, aucun moyen de paiement n'est requis par ces procedures. Ne jamais choisir "Starter", "Pro", "Launch" ni ajouter une carte. Free Render Postgres n'est PAS utilise (il expire apres 30 jours) : la base est Neon.

**Compatibilite avec l'architecture** : aucune limite ci-dessus n'oblige a modifier l'architecture. Contraintes assumees : (1) reveil de l'API apres 15 min d'inactivite ; (2) compteurs de limitation de debit en memoire (un seul processus, remis a zero a chaque reveil/deploiement - l'API etant mono-instance, c'est coherent) ; (3) Hobby = non commercial.

---

## 2. Ce qui a ete execute et ce qui reste a valider sur les hebergeurs

**Execute reellement dans l'environnement de preparation** (Linux, PostgreSQL 16 local, Node 22) :
- Tests unitaires et d'integration : Web 150/150, Admin 78/78 (suites completes de l'environnement de preparation) ; Backend : 55/55 sur le sous-ensemble disponible (dont 14 nouveaux) ; scripts de deploiement 11/11 (`node --test`).
- `tsc` Backend, Web, Admin ; `next build` Web et Admin ; compilation du Backend et demarrage en mode `NODE_ENV=production`.
- Sequence de build Render sur une copie propre (`npx pnpm@12.6.0 install --frozen-lockfile --filter @ifag/corebackend...` + `prisma generate` + build) puis `node apps/corebackend/dist/server.js`.
- Topologie complete en mode production en local (API + Web + Admin) : 30/30 controles de `post-deploy-check.mjs` ; cookies observes : `HttpOnly; Secure; SameSite=Lax` sans `Domain` ; limitation de connexion comptee **par client** a travers le BFF (client A bloque a la 11e tentative, client B non).
- `pnpm audit --prod` et `pnpm audit` avant/apres (voir SECURITE-DEPENDANCES.md) ; script de politique d'audit ; `actionlint` sur les workflows ; installateur (dry-run + installation + idempotence) sur un depot factice.

**NON executable ici - a valider sur votre poste ou sur les hebergeurs** :
1. Suite Backend complete (493 + 14 tests) et `pnpm e2e` (56 tests) sur Windows/PostgreSQL 18 : a relancer apres installation.
2. Premier build reel sur Render (variable `NODE_VERSION`, `npx pnpm@12.6.0`, quota de minutes de build).
3. `prisma migrate deploy` reel contre Neon (les binaires Prisma ne sont pas telechargeables depuis l'environnement de preparation).
4. Connexion Neon (chaine poolee + SSL) depuis Render ; reveil de Neon.
5. `vercel pull/build/deploy --prebuilt` depuis la racine du monorepo avec "Root Directory" (voir section 6).
6. Declenchement `workflow_run` sur main, secrets/variables GitHub, approbation d'environnement.
7. Duree reelle du reveil Render et comportement du proxy Render (en-tetes) : l'adresse du client ne depend PAS de ces details, elle est relayee par le BFF authentifie (section 9).
8. Creation du premier administrateur sur Neon.

---

## 3. Informations a me communiquer (jamais de secret)

Noms exacts, sans valeur secrete : nom et URL (`https://....onrender.com`) du service Render ; noms et URL `*.vercel.app` des deux projets Vercel ; depot **public ou prive** ; environnements/secrets GitHub deja crees (noms seulement) ; region choisie sur Render (Frankfurt recommande) ; nom de la base Neon (`neondb` par defaut). Les fichiers `deploy/env/*.example` utilisent des noms a remplacer.

---

## 4. Preparer et installer le lot (sur votre poste)

```powershell
cd <racine-du-depot>
git switch feat/deployment                       # jamais main
node <dossier-du-zip>\apply-deployment.mjs --dry-run
node <dossier-du-zip>\apply-deployment.mjs
pnpm install --no-frozen-lockfile                # met a jour pnpm-lock.yaml (Prisma 7.10.1, shadcn 4.24.1)
pnpm audit --prod ; pnpm audit                   # attendu : aucune vulnerabilite elevee ou critique
pnpm --filter @ifag/corebackend exec prisma generate
pnpm --filter @ifag/corebackend typecheck
pnpm --filter @ifag/corebackend test             # 493 + 14 tests
pnpm --filter @ifag/web test ; pnpm --filter @ifag/admin test      # 150 et 78 tests
pnpm test:deploy                                 # 11 tests des scripts de deploiement
pnpm e2e                                         # 56 tests Playwright
pnpm --filter @ifag/web build ; pnpm --filter @ifag/admin build
git status                                       # relire, puis commiter vous-meme
```

Ne commitez que si tout est vert. Le depot ne doit contenir **aucun secret** : verification avant chaque commit :

```powershell
git grep -nE "postgres(ql)?://[^ :@]+:[^ @]+@" -- . ":!docs" ":!*.md" ":!.github/workflows" ":!deploy"
```

(aucun resultat attendu ; les URL d'exemple des tests CI sont dans `.github/workflows/ci.yml`).

---

## 5. Neon (base PostgreSQL)

Deja fait : projet `ifag-project`, branche `production`, region Frankfurt.

1. Console Neon > projet > **Connect**. Noter (sans les coller dans un chat ni dans le depot) :
   - la chaine **poolee** (hote `ep-...-pooler....neon.tech`) -> variable Render `DATABASE_URL` ;
   - la chaine **directe** (hote sans `-pooler`) -> secret GitHub `DATABASE_URL_DIRECT`.
2. Parametres des chaines :
   - **Render (`DATABASE_URL`, driver `pg`)** : terminer par `?sslmode=verify-full` ; retirer `channel_binding=require` s'il est propose. (`require` fonctionne mais `pg` l'interprete comme `verify-full` et affiche un avertissement ; `verify-full` evite aussi le changement de comportement annonce pour `pg` 9.)
   - **GitHub (`DATABASE_URL_DIRECT`, moteur de migration Prisma)** : `?sslmode=require`.
3. Pourquoi deux chaines : les migrations Prisma utilisent des verrous consultatifs, incompatibles avec PgBouncer en mode transaction (hote poole) ; l'API, elle, gagne a passer par le pooler (nombreuses connexions courtes). L'API limite son pool a 5 connexions en production (`apps/corebackend/src/lib/prisma.ts`), avec un delai de connexion de 20 s pour laisser Neon se reveiller.
4. **Jamais** de `prisma migrate reset`, de `db push` ni de copie des donnees locales vers Neon. Les scripts fournis ne le permettent pas (voir section 11).
5. Base vide : la premiere execution de `prisma migrate deploy` (workflow) cree le schema (2 migrations existantes).

## 6. Vercel (Web et Admin, deux projets distincts)

Pour chacun des deux projets (Settings) :

1. **General > Root Directory** : `apps/web` (projet Web) ou `apps/admin` (projet Admin) ; laisser coche **"Include source files outside of the Root Directory in the Build Step"**.
2. **General > Node.js Version** : 24.x.
3. **Git** : le depot peut rester connecte. Le fichier `apps/<app>/vercel.json` contient `git.deploymentEnabled=false` : Vercel ne deploie plus automatiquement. Aucun "Ignored Build Step" n'est necessaire.
4. **Functions > Function Region** : Frankfurt (`fra1`) - deja force par `vercel.json`.
5. **Environment Variables** (environnement **Production** uniquement ; modeles dans `deploy/env/vercel-web.env.example` et `vercel-admin.env.example`) :
   - `API_INTERNAL_URL` = `https://<service>.onrender.com`
   - `WEB_APP_ORIGIN` (projet Web) ou `ADMIN_APP_ORIGIN` (projet Admin) = domaine de production exact du projet, en https, sans slash final
   - `BFF_SHARED_SECRET` = meme valeur que sur Render, cocher **Sensitive**
   - **Aucune variable `NEXT_PUBLIC_*`** : tout ce qui est `NEXT_PUBLIC_` est publie dans le navigateur. Supprimer toute variable `NEXT_PUBLIC_API_URL` eventuelle de ces projets.
6. **Deployment Protection** : verifier que le domaine de production (`<projet>.vercel.app`) est accessible sans connexion Vercel (sinon les utilisateurs et `post-deploy-check` seraient bloques).
7. Relever les identifiants : Account/Team > Settings (`VERCEL_ORG_ID`) et Project > Settings > General (`Project ID`, `prj_...`), et creer un jeton : Account Settings > Tokens (`VERCEL_TOKEN`, portee = votre equipe/compte, expiration courte conseillee).

Les deploiements se font **uniquement** par GitHub Actions (`vercel pull` -> `vercel build --prod` -> `vercel deploy --prebuilt --prod`, CLI epinglee en `vercel@69.4.0`), depuis la racine du depot avec le Root Directory du projet. Ne pas cliquer "Redeploy" dans Vercel : un build distant utiliserait `installCommand` avec la version de pnpm de Vercel. Premier lancement : si `vercel pull/build` echoue sur le chemin du projet, c'est le point a ajuster (indiquer l'erreur).

Limites a connaitre : 100 deploiements/jour ; usage non commercial ; retour arriere instantane vers la version precedente seulement.

## 7. Render (API Express)

Service existant `ifag-project` (offre **Free**, region **Frankfurt**). Reglages (reference : `deploy/render/service-settings.yaml`) :

| Reglage | Valeur |
|---|---|
| Runtime / Plan | Node / **Free** |
| Branch | `main` |
| Root Directory | (vide) |
| Build Command | `NODE_ENV=development npx --yes pnpm@12.6.0 install --frozen-lockfile --filter @ifag/corebackend... && npx --yes pnpm@12.6.0 --filter @ifag/corebackend exec prisma generate && npx --yes pnpm@12.6.0 --filter @ifag/corebackend build` |
| Start Command | `node apps/corebackend/dist/server.js` |
| Health Check Path | `/api/health` |
| **Auto-Deploy** | **Off** (obligatoire : sinon Render deploierait avant la CI ; le workflow le verifie et refuse de continuer sinon) |

Explications : `NODE_ENV=development` n'est applique qu'a l'installation (sinon `typescript` et `prisma`, devDependencies, seraient omis alors que le build en a besoin) ; `prisma generate` produit le client (`src/generated/prisma`, non versionne) ; `--filter ...` limite l'installation au backend (economise le quota de build). Il n'y a pas de pre-deploy sur l'offre Free : les migrations sont faites par GitHub Actions.

Variables d'environnement (modele : `deploy/env/render-backend.env.example`) :

| Variable | Valeur | Remarque |
|---|---|---|
| `NODE_VERSION` | `24.18.0` | meme version que `.nvmrc` |
| `NODE_ENV` | `production` | active HSTS, cookies `Secure`, controles de demarrage |
| `DATABASE_URL` | chaine Neon **poolee**, `sslmode=verify-full` | secret |
| `JWT_SECRET` | 48 octets aleatoires | secret, >= 32 caracteres, refuse si valeur d'exemple |
| `BFF_SHARED_SECRET` | 48 octets aleatoires, **different** de JWT_SECRET | secret, identique cote Vercel |
| `WEB_ORIGIN` / `ADMIN_ORIGIN` | domaines Vercel de production exacts, https | sinon l'API refuse de demarrer |
| `TRUST_PROXY` | `1` | un seul proxy de confiance (celui de Render) |
| `COOKIE_SAME_SITE` | `lax` | ne pas definir `COOKIE_DOMAIN` |
| `PORT` | ne pas definir | fourni par Render |

Fonctionnement : au demarrage l'API valide sa configuration et **refuse de demarrer** (liste des seuls NOMS de variables invalides) en cas de secret d'exemple, d'origine non https ou de variable manquante.

Cle d'API pour GitHub Actions : Render > Account Settings > API Keys > creer ; la stocker dans le secret GitHub `RENDER_API_KEY`. `RENDER_SERVICE_ID` = identifiant `srv-...` visible dans l'URL du service (variable GitHub, non secrete).

## 8. GitHub (environnement, secrets, variables)

1. Settings > Environments > **New environment** `production`. Si le depot est public : cocher **Required reviewers** (vous) pour une approbation manuelle avant chaque deploiement. Depot prive en offre gratuite : cette option n'existe pas ; s'en remettre a `DEPLOY_ENABLED` et au declenchement manuel.
2. Dans `production` > **Environment secrets** : `DATABASE_URL_DIRECT`, `RENDER_API_KEY`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID_WEB`, `VERCEL_PROJECT_ID_ADMIN`.
3. Settings > Secrets and variables > Actions > **Variables** (depot) : `API_URL`, `WEB_URL`, `ADMIN_URL`, `RENDER_SERVICE_ID` (origines https sans slash final).
4. **Dernier**, une fois tout configure : variable `DEPLOY_ENABLED` = `true`. Tant qu'elle est absente, le workflow ne deploie rien (il se termine proprement).
5. Protection de branche `main` (voir `docs/CI-CD.md`) : check requis `CI success`.

Aucun secret n'est dans le depot ni dans `NEXT_PUBLIC_*`. Les secrets ne sont lus que par les jobs de l'environnement `production`.

## 9. Cookies, CORS, CSRF, BFF, proxy et limitation de debit en HTTPS

- **Cookies** : poses par l'API, relayes tels quels par le BFF a la reponse navigateur : `HttpOnly; Secure; SameSite=Lax; Path=/` (jeton d'acces) et `Path=/api/auth` (jeton de renouvellement), **sans `Domain`** -> cookie lie a l'hote Vercel de chaque application. Les sessions Web et Admin sont donc isolees. `vercel.app` est un suffixe public : aucun partage entre projets possible.
- **CSRF** : deux barrieres. (1) Le BFF n'accepte une ecriture que si `Origin` == `WEB_APP_ORIGIN`/`ADMIN_APP_ORIGIN`. (2) L'API n'accepte une ecriture que depuis `WEB_ORIGIN`/`ADMIN_ORIGIN`. **Consequence** : utilisez uniquement le domaine de production configure ; une URL d'apercu Vercel (`...-git-...vercel.app`) sera refusee (403), c'est voulu.
- **CORS** : liste fermee des deux origines ; les appels BFF -> API sont de serveur a serveur et ne dependent pas du CORS.
- **Proxy** : `TRUST_PROXY=1` = seul le proxy de Render est cru pour `req.ip`.
- **Limitation de debit** : les compteurs (connexion, renouvellement, changement de mot de passe) s'appliquent **par client reel**. Pour cela le BFF relaie l'adresse du client (`X-Client-IP`, issue de l'en-tete pose par Vercel) accompagnee du secret partage `X-BFF-Secret` ; l'API ne croit cette adresse que si le secret est exact (comparaison en temps constant), sinon elle utilise `req.ip` (non falsifiable par un appel direct). Sans `BFF_SHARED_SECRET`, tous les utilisateurs partageraient l'adresse des serveurs Vercel : **ne jamais l'omettre en production**. Le verrouillage par compte (5 echecs / 15 min) s'applique en plus et ne depend pas de l'adresse.
- La sonde `/api/health/db` (reveil de Neon) est limitee a 30 appels/minute/client pour proteger le quota de calcul gratuit ; `/api/health` ne touche pas la base.
- **JWT** : HS256, secret >= 32 caracteres, emetteur `ifag-api`, audience = application, jetons d'acces 15 min, renouvellement 7 jours avec rotation.

## 10. Demarrage a froid de Render (sans affaiblir la securite)

- Apres 15 min sans trafic, la premiere requete attend ~1 min. Le BFF (fonction Vercel, 300 s max) attend la reponse : l'utilisateur voit un chargement un peu long, sans erreur. Les compteurs memoire repartent a zero (inconvenient mineur) ; les sessions, verrouillages et rotations sont en base et survivent.
- **Avant une demonstration** : GitHub > Actions > **Warm-up API (facultatif)** > Run workflow (attend que l'API reponde), ou ouvrir `<API_URL>/api/health`.
- **Warm-up planifie (facultatif, desactive par defaut)** : variable `WARMUP_ENABLED=true`. Il appelle seulement `/api/health` (public, sans secret, sans base) toutes les 10 min, du lundi au vendredi de 07:00 a 19:50 UTC : ~280 h/mois < 750 h gratuites. Les declenchements planifies GitHub peuvent etre retardes (reveil a froid possible) ; GitHub suspend les workflows planifies d'un depot public inactif 60 jours. Pour une disponibilite 24 h/24 il faudrait ~744 h/mois : tres proche du plafond, deconseille.
- Aucune desactivation de controle n'est necessaire : le warm-up n'utilise aucun point authentifie.

## 11. Premier administrateur et donnees de demonstration

Les donnees personnelles locales ne vont **jamais** en production. Deux seuls mecanismes, depuis votre poste, via `scripts/deploy/prod-db-task.mjs` (chaine Neon saisie masquee, validee : hote `*.neon.tech`, chaine directe, base differente de `ifag_db`/`ifag_test`/`ifag_e2e`, SSL obligatoire ; rien n'est ecrit ni affiche) :

```powershell
pnpm deploy:db status          # etat des migrations (lecture seule)
pnpm deploy:db create-admin    # premier administrateur : nom, e-mail, mot de passe (12+ car., masque) saisis au clavier
pnpm deploy:db seed-demo       # FACULTATIF : donnees fictives (@example.com), ajout seulement, confirmation SEED-DEMO-PRODUCTION
```

Attention `seed-demo` : cree des comptes de demonstration (formateurs, apprenants) partageant le mot de passe que vous saisissez ; a n'utiliser que pour une evaluation, avec un mot de passe fort, puis desactiver ces comptes (statut `DISABLED` depuis l'Admin) apres la demonstration. Le script ne supprime ni ne modifie rien d'existant et refuse toute base qui n'est pas un hote Neon.

Aucune commande de reinitialisation n'existe dans ces scripts. Ne jamais executer `prisma migrate reset` ni `prisma db push --force-reset`, sur aucune base de production.

## 12. Premier deploiement

1. Fusionner la PR (CI verte) avec `DEPLOY_ENABLED` encore absent : rien ne se deploie.
2. Configurer Neon, Render, Vercel, GitHub (sections 5 a 8), puis definir `DEPLOY_ENABLED=true`.
3. GitHub > Actions > **Deploy (production)** > Run workflow : `sha` = SHA complet du dernier commit de `main`, `target` = `all`, `run_migrations` = coche. (Les deploiements suivants sont automatiques apres chaque CI verte sur `main`.)
4. Ordre execute : controle CI -> garde-fous -> migrations (`prisma migrate deploy` + `status`) -> deploiement Render du commit exact (suivi jusqu'a `live`) -> controles API -> Vercel Web -> Vercel Admin -> controles.
5. Creer le premier administrateur (section 11), puis se connecter sur l'Admin.

## 13. Controles apres deploiement

Automatiques (`node scripts/deploy/post-deploy-check.mjs`, aussi lancable a la main avec `API_URL`, `WEB_URL`, `ADMIN_URL`) : sante API (avec patience pour le reveil), en-tetes de securite (nosniff, X-Frame-Options, HSTS, pas de X-Powered-By, no-store), base joignable, `/api/auth/me` sans session = 401, route inconnue = 404, connexion depuis une origine inconnue = 403, CORS ferme, pages `/login` Web et Admin (en-tetes, CSP `frame-ancestors 'none'`), BFF refuse une origine inconnue, liaison BFF -> API (401 sur un compte inexistant, sans cookie), proxy `/api/backend/health` (Web).

Manuels (une fois) : connexion Admin, deconnexion, ouverture du Web avec un compte de demonstration ou un compte cree ; dans les outils du navigateur, les cookies ont `HttpOnly`, `Secure`, `SameSite=Lax` et aucun `Domain` ; le code source de la page ne contient aucun secret ni URL de base de donnees ; l'onglet Reseau ne montre aucun appel direct du navigateur vers `onrender.com`.

## 14. Migrations en production et retour arriere

**Regle** : migrations *compatibles* (expand/contract) : ajouter avant de retirer, ne jamais renommer/supprimer une colonne utilisee par la version precedente en une seule etape. Ainsi le code precedent reste compatible avec la base apres migration.

| Composant | Retour arriere |
|---|---|
| **API (Render)** | Soit workflow **Deploy (production)** avec `sha` = SHA anterieur valide par la CI, `target` = `backend`, `run_migrations` **decoche** ; soit tableau de bord Render > Events/Deploys > **Rollback** (limite aux 2 deploiements precedents ; pas de reconstruction). Auto-Deploy est deja Off. |
| **Web / Admin (Vercel)** | Projet > **Instant Rollback** (ou `vercel rollback`) : uniquement vers la version de production **precedente** (limite Hobby) ; sinon redeployer un SHA anterieur par le workflow (`target` = `web` ou `admin`). |
| **Base (Neon)** | Pas de `down` Prisma. Pour une migration defectueuse : corriger par une **nouvelle migration** (roll-forward). En dernier recours : Neon > Backup & Restore > **instant restore** de la branche racine (fenetre de **6 h** en Free) en **creant d'abord une branche** pour comparer ; la restauration en place est destructive pour les donnees posterieures. Conseil : avant toute migration risquee, faire un instantane manuel (1 inclus en Free). |

## 15. Depannage rapide

| Symptome | Cause probable |
|---|---|
| Le workflow se termine "Deploiement desactive" | `DEPLOY_ENABLED` absent (normal avant configuration) |
| `deploy-guard` refuse la base | chaine locale, `-pooler` dans `DATABASE_URL_DIRECT`, ou nom de base reserve |
| "Le deploiement automatique Render est actif" | mettre Auto-Deploy sur Off dans Render |
| API ne demarre pas : "Configuration invalide. Variables a corriger : ..." | variable manquante/d'exemple/origine non https (les noms sont listes) |
| 403 "Origine de la requete non autorisee" | domaine Vercel different de `WEB_APP_ORIGIN`/`WEB_ORIGIN` (ou apercu Vercel) |
| 502 "serveur indisponible" juste apres une inactivite | reveil Render en cours : reessayer apres ~1 min |
| 429 "Trop de requetes" | limitation de connexion ; attendre `Retry-After` |
| `ERR_PNPM_OUTDATED_LOCKFILE` en CI | commiter `pnpm-lock.yaml` apres `pnpm install --no-frozen-lockfile` |
| Echec `prisma migrate deploy` sur Neon endormi | relance automatique (3 essais) ; sinon relancer le workflow |

## 16. Sources (consultees le 2026-12-17)

- Render : https://render.com/docs/free ; https://render.com/docs/rollbacks ; https://render.com/docs/deploys ; https://render.com/articles/how-to-rollback-a-broken-deployment-quickly
- Vercel : https://vercel.com/docs/plans/hobby ; https://vercel.com/docs/limits ; https://vercel.com/docs/functions/limitations ; https://vercel.com/docs/project-configuration/git-configuration ; https://vercel.com/docs/deployments/rollback-production-deployment
- Neon : https://neon.com/faqs/free-plan-limits-and-quotas ; https://neon.com/docs/postgres/backup-restore/history-window ; https://neon.tech/docs/introduction/plans
- GitHub : https://docs.github.com/get-started/learning-about-github/githubs-plans
