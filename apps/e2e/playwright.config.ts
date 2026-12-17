import { defineConfig, devices } from "@playwright/test";
import { ORIGINS } from "./scripts/e2e-env.mjs";

const CI = process.env.CI === "true" || process.env.CI === "1";
// E2E_BROWSER_CHANNEL=chrome|msedge : utiliser un navigateur deja installe (sinon : pnpm --filter @ifag/e2e browsers).
const channel = process.env.E2E_BROWSER_CHANNEL || undefined;

// E2E_REUSE_SERVERS=1 : reutiliser des serveurs E2E deja lances (iteration locale rapide ; jamais en CI).
const REUSE = process.env.E2E_REUSE_SERVERS === "1" && !CI;

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  // Une seule base partagee : execution sequentielle et deterministe (les specs sont independantes entre elles).
  fullyParallel: false,
  workers: 1,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  outputDir: "test-results",
  use: {
    locale: "fr-FR",
    timezoneId: "Africa/Lagos",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], ...(channel ? { channel } : {}) } }],
  // Les trois serveurs sont demarres puis arretes automatiquement. reuseExistingServer=false par defaut : si un port E2E est
  // deja occupe, le test echoue plutot que de viser un serveur inattendu.
  webServer: [
    { command: "node scripts/serve-backend.mjs", url: `${ORIGINS.backend}/api/health`, timeout: 120_000, reuseExistingServer: REUSE, stdout: "pipe", stderr: "pipe" },
    { command: "node scripts/serve-next.mjs web", url: `${ORIGINS.web}/login`, timeout: 480_000, reuseExistingServer: REUSE, stdout: "pipe", stderr: "pipe" },
    { command: "node scripts/serve-next.mjs admin", url: `${ORIGINS.admin}/login`, timeout: 480_000, reuseExistingServer: REUSE, stdout: "pipe", stderr: "pipe" },
  ],
});
