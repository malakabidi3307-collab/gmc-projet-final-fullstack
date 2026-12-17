// Constantes et garde-fous communs aux scripts E2E. Aucun secret reel : tous les identifiants sont des valeurs de test.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const E2E_ROOT = resolve(here, "..");
export const APPS_ROOT = resolve(E2E_ROOT, "..");
export const BACKEND_DIR = join(APPS_ROOT, "corebackend");
export const RUNTIME_DIR = join(E2E_ROOT, ".runtime");

// Ports distincts des ports de developpement (3000, 3001, 4000) : les E2E ne touchent jamais aux serveurs de dev.
export const PORTS = { backend: 4100, web: 3100, admin: 3101 };
export const ORIGINS = {
  backend: `http://localhost:${PORTS.backend}`,
  web: `http://localhost:${PORTS.web}`,
  admin: `http://localhost:${PORTS.admin}`,
};
export const E2E_DB_NAME = "ifag_e2e";
export const DIST_DIR = ".next-e2e";

// Secret JWT de TEST uniquement (jamais utilise hors E2E).
export const E2E_JWT_SECRET = "e2e-only-jwt-secret-not-for-real-use-0123456789abcdef";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function readEnvFileValue(file, key) {
  if (!existsSync(file)) return undefined;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(new RegExp(`^\\s*${key}\\s*=\\s*(.*)\\s*$`));
    if (m) return m[1].replace(/^["']|["']$/g, "");
  }
  return undefined;
}

/** URL de la base E2E : E2E_DATABASE_URL, puis .env.e2e, puis identifiants de corebackend/.env avec le nom de base remplace. */
export function resolveDatabaseUrl() {
  const raw =
    process.env.E2E_DATABASE_URL ??
    readEnvFileValue(join(E2E_ROOT, ".env.e2e"), "E2E_DATABASE_URL") ??
    deriveFromBackendEnv() ??
    `postgresql://postgres:postgres@localhost:5432/${E2E_DB_NAME}`;
  const url = new URL(raw);
  assertSafeDatabase(url);
  return url;
}

function deriveFromBackendEnv() {
  const dev = readEnvFileValue(join(BACKEND_DIR, ".env"), "DATABASE_URL");
  if (!dev) return undefined;
  try {
    const url = new URL(dev);
    url.pathname = `/${E2E_DB_NAME}`;
    url.search = "";
    return url.toString();
  } catch {
    return undefined;
  }
}

/** Garde-fous : on ne reinitialise QUE la base locale nommee exactement ifag_e2e. Ne jamais afficher l'URL (mot de passe). */
export function assertSafeDatabase(url) {
  const problems = [];
  if (!/^postgres(ql)?:$/.test(url.protocol)) problems.push("le protocole doit etre postgresql://");
  if (decodeURIComponent(url.pathname.replace(/^\//, "")) !== E2E_DB_NAME) problems.push(`le nom de base doit etre exactement "${E2E_DB_NAME}"`);
  if (!LOCAL_HOSTS.has(url.hostname)) problems.push("la base doit etre sur la machine locale (localhost, 127.0.0.1 ou ::1)");
  if (process.env.NODE_ENV === "production") problems.push("NODE_ENV=production : E2E interdits");
  const dev = process.env.DATABASE_URL;
  if (dev) {
    try {
      const d = new URL(dev);
      if (d.hostname === url.hostname && d.port === url.port && d.pathname === url.pathname) problems.push("DATABASE_URL (environnement) designe la meme base : refus");
    } catch { /* URL de dev invalide : sans effet ici */ }
  }
  if (problems.length) {
    throw new Error(`Base E2E refusee (${url.hostname}:${url.port || "5432"}${url.pathname}) :\n - ${problems.filter(Boolean).join("\n - ")}`);
  }
}

/** Environnement du backend E2E. Variables toutes definies ici : le .env de developpement n'est jamais lu (cwd = .runtime). */
export function backendEnv(databaseUrl) {
  return {
    ...process.env,
    NODE_ENV: "development",
    PORT: String(PORTS.backend),
    DATABASE_URL: databaseUrl,
    WEB_ORIGIN: ORIGINS.web,
    ADMIN_ORIGIN: ORIGINS.admin,
    JWT_SECRET: E2E_JWT_SECRET,
    ACCESS_TTL_MINUTES: "15",
    REFRESH_TTL_DAYS: "7",
    REFRESH_REUSE_GRACE_SECONDS: "10",
    COOKIE_SAME_SITE: "lax",
    LOGIN_MAX_ATTEMPTS: "5",
    LOGIN_LOCK_MINUTES: "15",
    AUTH_RATE_LIMIT_MAX: "500",
    AUTH_RATE_LIMIT_IP_MAX: "5000",
    NOTIFICATION_TIME_ZONE: "Africa/Lagos",
    E2E_BACKEND_DIR: BACKEND_DIR,
  };
}
