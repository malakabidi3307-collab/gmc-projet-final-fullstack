import { config } from "dotenv";
import { z } from "zod";

// En test, seules les variables de .env.test (chargees par Vitest) comptent.
if (process.env.NODE_ENV !== "test") {
  config({ quiet: true });
}

const origin = z.url().transform((value) => new URL(value).origin);

// Valeurs d'exemple qu'un deploiement ne doit jamais conserver comme secret JWT.
const PLACEHOLDER_SECRET = /(change[-_ ]?me|changeme|example|placeholder|your[-_ ]|secret[-_ ]?here|do[-_ ]not[-_ ]use)/i;

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().min(1),
    WEB_ORIGIN: origin.default("http://localhost:3000"),
    ADMIN_ORIGIN: origin.default("http://localhost:3001"),
    JWT_SECRET: z.string().min(32),
    ACCESS_TTL_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
    REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    REFRESH_REUSE_GRACE_SECONDS: z.coerce.number().int().min(0).max(60).default(10),
    COOKIE_SAME_SITE: z.enum(["lax", "strict", "none"]).default("lax"),
    COOKIE_DOMAIN: z.string().min(1).optional(),
    LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(5),
    LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).default(15),
    // Limitation des tentatives de connexion par adresse IP (et par IP + e-mail), en plus du verrouillage du compte.
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),
    AUTH_RATE_LIMIT_IP_MAX: z.coerce.number().int().min(1).default(600),
    AUTH_RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
    // Nombre de proxys de confiance devant l'API (0 = aucun) ; indispensable pour lire la vraie IP des clients.
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).optional(),
    // Secret partage avec le BFF : il permet a Express de croire l'adresse du client relayee par Next.js (voir lib/client-ip.ts).
    BFF_SHARED_SECRET: z.preprocess((value) => (value === "" ? undefined : value), z.string().min(32).optional()),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV !== "production") return;
    // Configuration de production : jamais de secret d'exemple, jamais d'origine non chiffree.
    if (PLACEHOLDER_SECRET.test(value.JWT_SECRET)) {
      ctx.addIssue({ code: "custom", path: ["JWT_SECRET"], message: "secret d'exemple interdit en production" });
    }
    if (value.BFF_SHARED_SECRET && PLACEHOLDER_SECRET.test(value.BFF_SHARED_SECRET)) {
      ctx.addIssue({ code: "custom", path: ["BFF_SHARED_SECRET"], message: "secret d'exemple interdit en production" });
    }
    for (const key of ["WEB_ORIGIN", "ADMIN_ORIGIN"] as const) {
      if (!value[key].startsWith("https://")) ctx.addIssue({ code: "custom", path: [key], message: "https obligatoire en production" });
    }
  })
  .transform((value) => ({ ...value, CORS_ORIGINS: [value.WEB_ORIGIN, value.ADMIN_ORIGIN] }));

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    // Uniquement les NOMS des variables invalides, jamais leurs valeurs (secrets).
    const names = [...new Set(result.error.issues.map((issue) => issue.path.join(".")))];
    throw new Error(`Configuration invalide. Variables a corriger : ${names.join(", ")}`);
  }
  return result.data;
}

export const env = loadEnv();
