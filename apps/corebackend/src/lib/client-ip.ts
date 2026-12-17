import { createHash, timingSafeEqual } from "node:crypto";
import type { Request } from "express";

const IP_FORMAT = /^[0-9a-fA-F:.]{3,45}$/;

const digest = (value: string): Buffer => createHash("sha256").update(value).digest();

/**
 * Adresse du client pour la limitation des tentatives.
 *
 * Derriere le BFF (Next.js heberge sur Vercel), Express ne voit que l'adresse du serveur Vercel : tous les
 * utilisateurs partageraient alors les memes compteurs. Le BFF relaie donc l'adresse reelle dans `X-Client-IP`
 * et prouve son identite avec `X-BFF-Secret` (secret partage, compare en temps constant).
 * Sans secret configure, sans en-tete valide ou avec un mauvais secret, on retombe sur `req.ip`
 * (adresse vue par le proxy de confiance, non falsifiable par un appel direct).
 */
export function relayedClientIp(req: Request, sharedSecret: string | undefined): string {
  const fallback = req.ip ?? "unknown";
  if (!sharedSecret) return fallback;
  const provided = req.get("x-bff-secret");
  const ip = req.get("x-client-ip");
  if (!provided || !ip || !IP_FORMAT.test(ip)) return fallback;
  return timingSafeEqual(digest(provided), digest(sharedSecret)) ? ip : fallback;
}
