import type { Request } from "express";
import { AppError } from "../errors/app-error.js";
import type { AuthUser } from "../middlewares/authenticate.js";

/** Utilisateur authentifie de la requete (le middleware authenticate l'a deja verifie). */
export function actorOf(req: Request): AuthUser {
  if (!req.user) {
    throw new AppError(401, "UNAUTHENTICATED", "Authentification requise.");
  }
  return req.user;
}
