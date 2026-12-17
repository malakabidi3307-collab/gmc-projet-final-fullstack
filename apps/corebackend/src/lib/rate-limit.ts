import type { Request, RequestHandler } from "express";
import { AppError } from "../errors/app-error.js";

export interface RateLimitOptions {
  /** Duree de la fenetre fixe, en millisecondes. */
  windowMs: number;
  /** Nombre maximal de requetes par cle et par fenetre. */
  max: number;
  /** Cle de comptage (par defaut : adresse IP de la requete). */
  keyOf?: (req: Request) => string;
  /** Horloge injectable (tests). */
  now?: () => number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const MAX_KEYS = 50_000;

/**
 * Limiteur a fenetre fixe, en memoire (un seul processus). Sans dependance externe.
 * Au-dela de `max`, repond 429 RATE_LIMITED avec l'en-tete Retry-After.
 */
export function createRateLimiter(options: RateLimitOptions): RequestHandler {
  const now = options.now ?? Date.now;
  const keyOf = options.keyOf ?? ((req: Request) => req.ip ?? "unknown");
  const buckets = new Map<string, Bucket>();
  let nextSweep = now() + options.windowMs;

  function sweep(current: number): void {
    if (current < nextSweep && buckets.size < MAX_KEYS) return;
    for (const [key, bucket] of buckets) if (bucket.resetAt <= current) buckets.delete(key);
    nextSweep = current + options.windowMs;
    // Garde-fou memoire : sous attaque massive, on repart de zero plutot que de grossir sans limite.
    if (buckets.size >= MAX_KEYS) buckets.clear();
  }

  return (req, res, next) => {
    const current = now();
    sweep(current);
    const key = keyOf(req);
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= current) {
      bucket = { count: 0, resetAt: current + options.windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > options.max) {
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil((bucket.resetAt - current) / 1000))));
      next(new AppError(429, "RATE_LIMITED", "Trop de requetes. Reessayez plus tard."));
      return;
    }
    next();
  };
}
