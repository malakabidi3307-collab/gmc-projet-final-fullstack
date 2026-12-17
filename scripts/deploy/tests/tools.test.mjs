import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { planFor } from "../prod-db-task.mjs";

const run = (file, args = [], env = {}) =>
  spawnSync(process.execPath, [fileURLToPath(new URL(`../${file}`, import.meta.url)), ...args], { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env }, encoding: "utf8" });

test("prod-db-task : les seules taches sont status, create-admin et seed-demo (aucune reinitialisation)", () => {
  assert.ok(planFor("status") && planFor("create-admin") && planFor("seed-demo"));
  for (const forbidden of ["reset", "push", "drop", "migrate-reset"]) assert.equal(planFor(forbidden), null);
  for (const task of ["status", "create-admin", "seed-demo"]) assert.ok(!/reset|--force|push|deploy/.test(planFor(task).command), task);
});
test("prod-db-task --dry-run n'execute rien et ne demande aucune chaine de connexion", () => {
  const result = run("prod-db-task.mjs", ["status", "--dry-run"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /rien n'est execute/);
});
test("prod-db-task refuse une tache inconnue", () => {
  assert.equal(run("prod-db-task.mjs", ["reset"]).status, 2);
});
test("deploy-guard : refuse une base locale et des URL non https, sans afficher de secret", () => {
  const env = {
    API_URL: "http://localhost:4000",
    RENDER_SERVICE_ID: "srv-x",
    RENDER_API_KEY: "cle-secrete-fictive",
    DATABASE_URL_DIRECT: "postgresql://postgres:motdepasse-fictif@localhost:5432/ifag_db?sslmode=require",
  };
  const result = run("deploy-guard.mjs", ["backend"], env);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /API_URL doit etre en https/);
  assert.match(result.stderr, /DATABASE_URL_DIRECT refusee/);
  assert.ok(!(result.stdout + result.stderr).includes("motdepasse-fictif"));
  assert.ok(!(result.stdout + result.stderr).includes("cle-secrete-fictive"));
});
test("deploy-guard : accepte une configuration saine", () => {
  const env = {
    API_URL: "https://ifag-api.onrender.com",
    RENDER_SERVICE_ID: "srv-x",
    RENDER_API_KEY: "cle-secrete-fictive",
    DATABASE_URL_DIRECT: "postgresql://u:p@ep-demo-1.eu-central-1.aws.neon.tech/neondb?sslmode=require",
  };
  assert.equal(run("deploy-guard.mjs", ["backend"], env).status, 0);
  assert.equal(run("deploy-guard.mjs", ["backend"], { ...env, RUN_MIGRATIONS: "false", DATABASE_URL_DIRECT: "" }).status, 0);
});
test("deploy-guard : cible front sans identifiants Vercel = refus", () => {
  const result = run("deploy-guard.mjs", ["web"], { DEPLOY_URL: "https://ifag-web.vercel.app" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /VERCEL_TOKEN/);
});
