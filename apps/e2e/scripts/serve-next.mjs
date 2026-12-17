// Compile (sauf E2E_SKIP_BUILD=1 avec un build existant) puis lance une application Next.js sur son port E2E.
// Usage : node scripts/serve-next.mjs web|admin
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { APPS_ROOT, DIST_DIR, ORIGINS, PORTS } from "./e2e-env.mjs";

const app = process.argv[2];
if (app !== "web" && app !== "admin") {
  console.error("Usage : node scripts/serve-next.mjs web|admin");
  process.exit(1);
}
const dir = join(APPS_ROOT, app);
const nextBin = join(dir, "node_modules", "next", "dist", "bin", "next");
const env = {
  ...process.env,
  NEXT_DIST_DIR: DIST_DIR, // build isole : le .next de developpement n'est jamais ecrase
  NEXT_TELEMETRY_DISABLED: "1",
  API_INTERNAL_URL: ORIGINS.backend,
  ...(app === "web" ? { WEB_APP_ORIGIN: ORIGINS.web } : { ADMIN_APP_ORIGIN: ORIGINS.admin }),
};
delete env.NEXT_PUBLIC_API_URL; // le BFF utilise API_INTERNAL_URL

const run = (args) =>
  new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [nextBin, ...args], { cwd: dir, env, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolvePromise() : reject(new Error(`next ${args[0]} a echoue (code ${code}).`))));
  });

try {
  if (process.env.E2E_SKIP_BUILD === "1" && existsSync(join(dir, DIST_DIR))) console.log(`[e2e] build ${app} reutilise`);
  else await run(["build"]);
} catch (error) {
  console.error(`[e2e] ${error.message}`);
  process.exit(1);
}
const server = spawn(process.execPath, [nextBin, "start", "-p", String(PORTS[app])], { cwd: dir, env, stdio: "inherit" });
const stop = () => server.kill();
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
server.on("exit", (code) => process.exit(code ?? 0));
