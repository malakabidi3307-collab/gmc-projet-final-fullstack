import { PrismaPg } from "@prisma/adapter-pg";
import { env } from "../config/env.js";
import { PrismaClient } from "../generated/prisma/client.js";

// Production (Render Free : 512 Mo, Neon Free : calcul mis en veille apres 5 minutes d'inactivite) :
// pool reduit, connexions inactives liberees vite, et delai de connexion suffisant pour laisser Neon se reveiller.
const productionPool = env.NODE_ENV === "production" ? { max: 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 20_000 } : {};

export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: env.DATABASE_URL, ...productionPool }),
});
