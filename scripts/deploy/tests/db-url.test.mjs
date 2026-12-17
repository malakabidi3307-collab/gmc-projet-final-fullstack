import assert from "node:assert/strict";
import { test } from "node:test";
import { checkProductionDatabaseUrl } from "../lib/db-url.mjs";

const direct = "postgresql://utilisateur:motdepasse@ep-demo-123456.eu-central-1.aws.neon.tech/neondb?sslmode=require"; // valeur fictive
test("accepte une chaine Neon directe et ne renvoie que l'hote et la base", () => {
  const verdict = checkProductionDatabaseUrl(direct);
  assert.deepEqual(verdict, { ok: true, host: "ep-demo-123456.eu-central-1.aws.neon.tech", database: "neondb" });
  assert.ok(!JSON.stringify(verdict).includes("motdepasse"));
});
test("refuse une chaine poolee sauf demande explicite", () => {
  const pooled = direct.replace("ep-demo-123456", "ep-demo-123456-pooler");
  assert.equal(checkProductionDatabaseUrl(pooled).ok, false);
  assert.equal(checkProductionDatabaseUrl(pooled, { allowPooler: true }).ok, true);
});
test("refuse les bases locales et les bases reservees au developpement", () => {
  assert.equal(checkProductionDatabaseUrl("postgresql://postgres:x@localhost:5432/ifag_db?sslmode=require").ok, false);
  for (const name of ["ifag_db", "ifag_test", "ifag_e2e"]) {
    assert.equal(checkProductionDatabaseUrl(direct.replace("neondb", name)).ok, false, name);
  }
});
test("refuse un SSL absent, un protocole inconnu et une valeur illisible", () => {
  assert.equal(checkProductionDatabaseUrl(direct.replace("?sslmode=require", "")).ok, false);
  assert.equal(checkProductionDatabaseUrl(direct.replace("?sslmode=require", "?sslmode=disable")).ok, false);
  assert.equal(checkProductionDatabaseUrl("mysql://u:p@x.neon.tech/db?sslmode=require").ok, false);
  assert.equal(checkProductionDatabaseUrl("n'importe quoi").ok, false);
  assert.equal(checkProductionDatabaseUrl(undefined).ok, false);
});
test("accepte sslmode=verify-full et exige des identifiants", () => {
  assert.equal(checkProductionDatabaseUrl(direct.replace("require", "verify-full")).ok, true);
  assert.equal(checkProductionDatabaseUrl("postgresql://ep-demo.eu-central-1.aws.neon.tech/neondb?sslmode=require").ok, false);
});
