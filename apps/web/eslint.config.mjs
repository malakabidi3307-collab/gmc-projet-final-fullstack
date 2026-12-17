import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Builds generes (non analyses) : .next-e2e est produit par les tests E2E (NEXT_DIST_DIR) ; le code source reste entierement lint.
    ".next-e2e/**",
  ]),
]);

export default eslintConfig;
