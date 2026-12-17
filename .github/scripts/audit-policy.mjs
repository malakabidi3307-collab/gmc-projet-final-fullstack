#!/usr/bin/env node
// Politique d'audit des dependances.
//   node .github/scripts/audit-policy.mjs <audit.json> --scope prod|all
//
// - CRITIQUE : echec systematique (aucune exception possible).
// - ELEVEE en scope "prod" : echec, sauf entree valide dans .github/audit-allowlist.json (raison + date d'expiration).
// - ELEVEE en scope "all" (outils de developpement compris) : signalee, non bloquante, sauf CRITIQUE.
// - MOYENNE / FAIBLE : signalees dans le resume, non bloquantes.
// - Audit illisible ou entree d'exception expiree : echec (jamais de succes silencieux).
import { appendFileSync, readFileSync } from "node:fs";

const [file, , scopeArg] = process.argv.slice(2);
const scope = scopeArg ?? "prod";
if (!file || !["prod", "all"].includes(scope)) { console.error("Usage : audit-policy.mjs <audit.json> --scope prod|all"); process.exit(2); }

let audit;
try { audit = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")); } catch { console.error(`::error::Audit illisible (${file}) : reseau ou registre indisponible ?`); process.exit(1); }
if (!audit.advisories || !audit.metadata) { console.error("::error::Format d'audit inattendu."); process.exit(1); }

const allow = JSON.parse(readFileSync(new URL("../audit-allowlist.json", import.meta.url), "utf8")).entries ?? [];
const today = new Date().toISOString().slice(0, 10);
const failures = [];
const lines = [`### Audit des dependances (${scope === "prod" ? "production" : "complet"})`, "", "| Gravite | Paquet | Plage | Corrige en | Decision |", "|---|---|---|---|---|"];

const rank = { critical: 0, high: 1, moderate: 2, low: 3, info: 4 };
const advisories = Object.values(audit.advisories).sort((a, b) => (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9));
for (const a of advisories) {
  let decision = "signale";
  const entry = allow.find((e) => e.ghsa === a.github_advisory_id && (e.scope === scope || e.scope === "all"));
  if (a.severity === "critical") { decision = "BLOQUANT (critique : aucune exception)"; failures.push(`${a.module_name} ${a.github_advisory_id} (critique)`); }
  else if (a.severity === "high" && scope === "prod") {
    if (!entry) { decision = "BLOQUANT (elevee non listee)"; failures.push(`${a.module_name} ${a.github_advisory_id} (elevee non documentee)`); }
    else if (entry.expires < today) { decision = `BLOQUANT (exception expiree le ${entry.expires})`; failures.push(`${a.module_name} ${a.github_advisory_id} (exception expiree)`); }
    else decision = `toleree jusqu'au ${entry.expires}`;
  } else if (entry) decision = `documentee (jusqu'au ${entry.expires})`;
  lines.push(`| ${a.severity} | ${a.module_name} | ${a.vulnerable_versions} | ${a.patched_versions} | ${decision} |`);
  if (decision.startsWith("BLOQUANT")) console.log(`::error::${a.severity} ${a.module_name} ${a.github_advisory_id} : ${decision}`);
}
// Entrees d'exception expirees ou orphelines : a nettoyer.
for (const e of allow) {
  if (e.expires < today) { failures.push(`exception ${e.ghsa} expiree (${e.expires})`); console.log(`::error::Exception ${e.ghsa} expiree le ${e.expires} : reevaluer ou supprimer.`); }
}
const v = audit.metadata.vulnerabilities;
lines.push("", `Total : critique=${v.critical ?? 0}, elevee=${v.high ?? 0}, moyenne=${v.moderate ?? 0}, faible=${v.low ?? 0}`);
if (failures.length) lines.push("", `**ECHEC** : ${failures.join(" ; ")}`);
const summary = lines.join("\n");
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
process.exit(failures.length ? 1 : 0);
