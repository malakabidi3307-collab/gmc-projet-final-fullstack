// Prepare la base E2E : (re)cree ifag_e2e, applique les migrations existantes, charge les fixtures deterministes.
// Usage : pnpm --filter @ifag/e2e db:prepare   (execute aussi automatiquement avant chaque lancement des tests)
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import pg from "pg";
import { BACKEND_DIR, E2E_DB_NAME, E2E_ROOT, RUNTIME_DIR, backendEnv, resolveDatabaseUrl } from "./e2e-env.mjs";

const require = createRequire(import.meta.url);

function run(label, args, options) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, args, { stdio: "inherit", ...options });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolvePromise() : reject(new Error(`${label} a echoue (code ${code}).`))));
  });
}

export async function prepareDatabase() {
  const url = resolveDatabaseUrl(); // refuse tout ce qui n'est pas la base locale ifag_e2e
  const where = `${url.hostname}:${url.port || "5432"}/${E2E_DB_NAME}`;

  // 1. Recreation de la base (connexion a la base de maintenance "postgres" du meme serveur local).
  const adminUrl = new URL(url.toString());
  adminUrl.pathname = "/postgres";
  const client = new pg.Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    // Le nom est une constante de ce depot (valide par resolveDatabaseUrl) : jamais une saisie.
    await client.query(`DROP DATABASE IF EXISTS "${E2E_DB_NAME}" WITH (FORCE)`);
    await client.query(`CREATE DATABASE "${E2E_DB_NAME}"`);
  } finally {
    await client.end();
  }
  console.log(`[e2e] base recreee : ${where}`);

  const env = backendEnv(url.toString());

  // 2. Migrations existantes (aucune nouvelle migration), via la CLI Prisma du backend.
  // E2E_PRISMA_CLI : chemin d'une autre CLI (environnements ou le moteur Prisma ne peut pas etre telecharge).
  const prismaCli = process.env.E2E_PRISMA_CLI ?? join(BACKEND_DIR, "node_modules", "prisma", "build", "index.js");
  await run("prisma migrate deploy", [prismaCli, "migrate", "deploy", "--config", "prisma7.config.ts"], { cwd: BACKEND_DIR, env });

  // 3. Fixtures deterministes, via le code du backend (cwd vide : aucun .env de developpement n'est lu).
  mkdirSync(RUNTIME_DIR, { recursive: true });
  const tsxCli = require.resolve("tsx/cli");
  await run("seed E2E", [tsxCli, "--tsconfig", join(BACKEND_DIR, "tsconfig.json"), join(E2E_ROOT, "scripts", "seed.ts")], { cwd: RUNTIME_DIR, env });
  console.log("[e2e] fixtures chargees");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  prepareDatabase().catch((error) => {
    console.error(`\n[e2e] ECHEC : ${error.message}`);
    process.exit(1);
  });
}
