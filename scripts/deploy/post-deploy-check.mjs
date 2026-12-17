#!/usr/bin/env node
// Controles apres deploiement. Aucun secret, aucune session : uniquement des requetes publiques.
//   API_URL=https://... WEB_URL=https://... ADMIN_URL=https://... node scripts/deploy/post-deploy-check.mjs [--only=api|web|admin] [--wait=180]
// Options de test local : --web-origin=... et --admin-origin=... (origine annoncee aux BFF quand elle differe de l'URL appelee).
// Le premier appel a l'API tolere le demarrage a froid de Render Free (jusqu'a ~1 minute) : il reessaie jusqu'a --wait secondes.
// Le sondage de connexion (compte inexistant) compte une tentative echouee dans la fenetre de limitation, sans effet sur un vrai compte.
const args = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => a.slice(2).split("=")));
const only = args.only;
const waitSeconds = Number(args.wait ?? 180);
const trim = (v) => (v ?? "").trim().replace(/\/$/, "");
const API = trim(process.env.API_URL);
const WEB = trim(process.env.WEB_URL);
const ADMIN = trim(process.env.ADMIN_URL);

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "OK  " : "ECHEC"} ${name}${detail ? ` - ${detail}` : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(url, init = {}) {
  const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(70_000), ...init });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: res.status, headers: res.headers, json, text };
}

async function waitForHealth(url) {
  const deadline = Date.now() + waitSeconds * 1000;
  let last = "aucune reponse";
  for (let attempt = 1; Date.now() < deadline; attempt++) {
    try {
      const res = await call(url);
      if (res.status === 200) return { res, attempts: attempt };
      last = `statut ${res.status}`;
    } catch (error) {
      last = error instanceof Error ? error.name : "erreur reseau";
    }
    await sleep(5000);
  }
  throw new Error(`service injoignable apres ${waitSeconds} s (${last})`);
}

function headerChecks(prefix, res, { api }) {
  const h = (n) => res.headers.get(n);
  record(`${prefix} : X-Content-Type-Options nosniff`, h("x-content-type-options") === "nosniff");
  record(`${prefix} : X-Frame-Options DENY`, h("x-frame-options") === "DENY");
  record(`${prefix} : HSTS present`, /max-age=\d{7,}/.test(h("strict-transport-security") ?? ""));
  record(`${prefix} : pas d'en-tete X-Powered-By`, h("x-powered-by") === null);
  if (api) record(`${prefix} : Cache-Control no-store`, /no-store/.test(h("cache-control") ?? ""));
  else record(`${prefix} : CSP frame-ancestors 'none'`, /frame-ancestors 'none'/.test(h("content-security-policy") ?? ""));
}

async function checkApi() {
  console.log(`\n== API ${API}`);
  const { res, attempts } = await waitForHealth(`${API}/api/health`);
  record("API : /api/health repond 200", res.json?.status === "ok", attempts > 1 ? `apres ${attempts} essais (demarrage a froid)` : "");
  headerChecks("API", res, { api: true });
  const db = await call(`${API}/api/health/db`);
  record("API : base de donnees joignable (/api/health/db)", db.status === 200 && db.json?.database === "up", `statut ${db.status}`);
  const me = await call(`${API}/api/auth/me`);
  record("API : /api/auth/me sans session = 401", me.status === 401, `statut ${me.status}`);
  const unknown = await call(`${API}/api/route-inexistante`);
  record("API : route inconnue = 404 JSON", unknown.status === 404 && unknown.json !== undefined, `statut ${unknown.status}`);
  const evil = await call(`${API}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://origine-non-autorisee.example" },
    body: JSON.stringify({ email: "controle@invalide.example", password: "x", client: "web" }),
  });
  record("API : connexion depuis une origine inconnue refusee (CSRF)", evil.status === 403, `statut ${evil.status}`);
  const preflight = await call(`${API}/api/auth/login`, {
    method: "OPTIONS",
    headers: { Origin: "https://origine-non-autorisee.example", "Access-Control-Request-Method": "POST" },
  });
  record("API : CORS n'autorise pas une origine inconnue", preflight.headers.get("access-control-allow-origin") === null);
}

async function checkFront(label, base, { proxy, origin: announced }) {
  console.log(`\n== ${label} ${base}`);
  const origin = announced ?? new URL(base).origin;
  const page = await call(`${base}/login`);
  record(`${label} : /login repond 200`, page.status === 200, `statut ${page.status}`);
  headerChecks(label, page, { api: false });
  const foreign = await call(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://origine-non-autorisee.example" },
    body: JSON.stringify({ email: "controle@invalide.example", password: "x" }),
  });
  record(`${label} : BFF refuse une origine inconnue (403)`, foreign.status === 403, `statut ${foreign.status}`);
  const probe = await call(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ email: "controle-deploiement@invalide.example", password: "mot-de-passe-incorrect" }),
  });
  record(`${label} : liaison BFF -> API et origine de confiance (401 attendu)`, probe.status === 401, `statut ${probe.status}`);
  record(`${label} : aucun cookie pose apres un echec de connexion`, probe.headers.get("set-cookie") === null);
  if (proxy) {
    const viaProxy = await call(`${base}/api/backend/health`);
    record(`${label} : proxy /api/backend/health`, viaProxy.status === 200 && viaProxy.json?.status === "ok", `statut ${viaProxy.status}`);
  }
}

async function main() {
  const missing = [];
  if ((!only || only === "api") && !API) missing.push("API_URL");
  if ((!only || only === "web") && !WEB) missing.push("WEB_URL");
  if ((!only || only === "admin") && !ADMIN) missing.push("ADMIN_URL");
  if (missing.length) {
    console.error(`Variables manquantes : ${missing.join(", ")}`);
    process.exit(2);
  }
  try {
    if (!only || only === "api") await checkApi();
    if (!only || only === "web") await checkFront("Web", WEB, { proxy: true, origin: args["web-origin"] });
    if (!only || only === "admin") await checkFront("Admin", ADMIN, { proxy: false, origin: args["admin-origin"] });
  } catch (error) {
    record("Execution des controles", false, error instanceof Error ? error.message : "erreur");
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} controles reussis.`);
  process.exit(failed.length ? 1 : 0);
}

main();
