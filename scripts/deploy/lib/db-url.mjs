// Controle d'une chaine de connexion PostgreSQL avant toute operation sur la base de PRODUCTION (Neon).
// Aucune valeur sensible n'est jamais retournee ni affichee : uniquement l'hote et le nom de la base.

const PROTECTED_DATABASES = new Set(["ifag_db", "ifag_test", "ifag_e2e"]);

/**
 * Valide une chaine de connexion Neon DIRECTE (non poolee), destinee aux migrations et aux taches d'administration.
 * @returns {{ ok: true, host: string, database: string } | { ok: false, reason: string }}
 */
export function checkProductionDatabaseUrl(raw, { allowPooler = false } = {}) {
  let url;
  try {
    url = new URL(String(raw ?? "").trim());
  } catch {
    return { ok: false, reason: "chaine de connexion illisible" };
  }
  if (url.protocol !== "postgresql:" && url.protocol !== "postgres:") return { ok: false, reason: "le protocole doit etre postgresql://" };
  const host = url.hostname.toLowerCase();
  if (!host.endsWith(".neon.tech")) return { ok: false, reason: "l'hote doit etre un hote Neon (*.neon.tech) : jamais une base locale" };
  if (!allowPooler && host.includes("-pooler")) {
    return { ok: false, reason: "utilisez la chaine DIRECTE (sans -pooler) pour les migrations et les taches d'administration" };
  }
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!database) return { ok: false, reason: "nom de base manquant" };
  if (PROTECTED_DATABASES.has(database)) return { ok: false, reason: `la base ${database} est reservee au developpement local` };
  if (!url.username || !url.password) return { ok: false, reason: "identifiants manquants dans la chaine de connexion" };
  const sslmode = url.searchParams.get("sslmode");
  if (sslmode !== "require" && sslmode !== "verify-full") return { ok: false, reason: "sslmode=require (ou verify-full) est obligatoire" };
  return { ok: true, host, database };
}
