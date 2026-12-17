// Lance le backend Express reel pour les E2E : prepare d'abord la base, puis demarre sur le port 4100.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { BACKEND_DIR, RUNTIME_DIR, backendEnv, resolveDatabaseUrl } from "./e2e-env.mjs";
import { prepareDatabase } from "./prepare-db.mjs";

const require = createRequire(import.meta.url);

try {
  await prepareDatabase();
} catch (error) {
  console.error(`\n[e2e] ECHEC de la preparation de la base : ${error.message}`);
  process.exit(1);
}
mkdirSync(RUNTIME_DIR, { recursive: true });
const child = spawn(
  process.execPath,
  [require.resolve("tsx/cli"), "--tsconfig", join(BACKEND_DIR, "tsconfig.json"), join(BACKEND_DIR, "src", "server.ts")],
  { cwd: RUNTIME_DIR, env: backendEnv(resolveDatabaseUrl().toString()), stdio: "inherit" },
);
const stop = () => child.kill();
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code) => process.exit(code ?? 0));
