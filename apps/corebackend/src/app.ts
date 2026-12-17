import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { env } from "./config/env.js";
import { relayedClientIp } from "./lib/client-ip.js";
import { createRateLimiter } from "./lib/rate-limit.js";
import { errorHandler, notFoundHandler } from "./middlewares/error-handler.js";
import { securityHeaders } from "./middlewares/security-headers.js";
import routes from "./routes/index.js";

export interface AuthRateLimit {
  windowMs: number;
  /** Maximum par IP + e-mail (connexion). */
  max: number;
  /** Maximum par IP, toutes adresses e-mail confondues (protection contre le bourrage d'identifiants). */
  ipMax: number;
}

export interface AppOptions {
  /** `false` desactive la limitation (tests) ; par defaut elle suit l'environnement et reste inactive en test. */
  authRateLimit?: AuthRateLimit | false;
  /** Secret partage avec le BFF (Next.js) pour relayer l'adresse du client ; par defaut BFF_SHARED_SECRET. */
  bffSharedSecret?: string;
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  app.disable("x-powered-by");
  if (env.TRUST_PROXY !== undefined) app.set("trust proxy", env.TRUST_PROXY);
  app.use(securityHeaders);
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  const limit: AuthRateLimit | false =
    options.authRateLimit ??
    (env.NODE_ENV === "test"
      ? false
      : { windowMs: env.AUTH_RATE_LIMIT_WINDOW_MINUTES * 60_000, max: env.AUTH_RATE_LIMIT_MAX, ipMax: env.AUTH_RATE_LIMIT_IP_MAX });
  if (limit) {
    // Adresse du client : relayee par le BFF uniquement si le secret partage est presente, sinon adresse vue par le proxy de confiance.
    const bffSecret = options.bffSharedSecret ?? env.BFF_SHARED_SECRET;
    const ipOf = (req: express.Request): string => relayedClientIp(req, bffSecret);
    const emailOf = (req: express.Request): string => {
      const email = (req.body as { email?: unknown } | undefined)?.email;
      return typeof email === "string" ? email.trim().toLowerCase().slice(0, 254) : "";
    };
    const perAccount = createRateLimiter({ windowMs: limit.windowMs, max: limit.max, keyOf: (req) => `${ipOf(req)}|${emailOf(req)}` });
    const perIp = createRateLimiter({ windowMs: limit.windowMs, max: limit.ipMax, keyOf: ipOf });
    app.post("/api/auth/login", perIp, perAccount);
    app.post("/api/auth/change-password", perIp);
    app.post("/api/auth/refresh", createRateLimiter({ windowMs: limit.windowMs, max: limit.ipMax, keyOf: ipOf }));
    // La sonde de base de donnees reveille la base (Neon Free) : on limite son debit pour proteger le quota de calcul.
    app.get("/api/health/db", createRateLimiter({ windowMs: 60_000, max: 30, keyOf: ipOf }));
  }
  app.use("/api", routes);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
