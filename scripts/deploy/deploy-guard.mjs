#!/usr/bin/env node
// Garde-fous executes par le workflow de deploiement AVANT toute action sur la production.
// Lit uniquement des variables d'environnement ; n'affiche jamais de secret (noms de variables et hote/base seulement).
import { checkProductionDatabaseUrl } from "./lib/db-url.mjs";

const problems = [];
const need = (name) => {
  if (!process.env[name]?.trim()) problems.push(`variable manquante : ${name}`);
};

const httpsUrl = (name) => {
  need(name);
  const value = process.env[name]?.trim();
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") problems.push(`${name} doit etre en https`);
    if (url.pathname !== "/" || url.search || url.hash) problems.push(`${name} doit etre une origine seule (sans chemin), ex. https://exemple.onrender.com`);
    if (/localhost|127\.0\.0\.1/.test(url.hostname)) problems.push(`${name} ne doit pas pointer vers la machine locale`);
  } catch {
    problems.push(`${name} n'est pas une URL valide`);
  }
};

const target = process.argv[2] ?? "all";
const wants = (...parts) => target === "all" || parts.includes(target);

if (wants("backend")) {
  ["API_URL", "RENDER_SERVICE_ID", "RENDER_API_KEY"].forEach(need);
  httpsUrl("API_URL");
  if (process.env.RUN_MIGRATIONS !== "false") {
    need("DATABASE_URL_DIRECT");
    const verdict = checkProductionDatabaseUrl(process.env.DATABASE_URL_DIRECT);
    if (process.env.DATABASE_URL_DIRECT && !verdict.ok) problems.push(`DATABASE_URL_DIRECT refusee : ${verdict.reason}`);
    else if (verdict.ok) console.log(`Base cible des migrations : ${verdict.database} sur ${verdict.host}`);
  }
}
if (wants("web", "admin")) {
  ["VERCEL_TOKEN", "VERCEL_ORG_ID", "VERCEL_PROJECT_ID"].forEach(need);
  httpsUrl("DEPLOY_URL");
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`::error::${problem}`);
  process.exit(1);
}
console.log("Garde-fous de deploiement : OK.");
