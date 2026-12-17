const PROTECTED_DATABASES = new Set(["ifag_test", "ifag_e2e"]);

/**
 * Cible autorisee pour le peuplement de DEMONSTRATION (donnees fictives uniquement, jamais de reinitialisation).
 * - la base locale de developpement `ifag_db` reste autorisee, comme avant ;
 * - une base distante n'est autorisee qu'avec l'accord explicite IFAG_ALLOW_REMOTE_DEMO_SEED=yes
 *   ET un hote Neon (jamais une base locale, de test ou E2E).
 */
export function isSeedTargetAllowed(databaseName: string, databaseUrl: string, allowRemote: string | undefined): boolean {
  if (databaseName === "ifag_db") return true;
  if (allowRemote !== "yes" || PROTECTED_DATABASES.has(databaseName)) return false;
  try {
    return new URL(databaseUrl).hostname.toLowerCase().endsWith(".neon.tech");
  } catch {
    return false;
  }
}
