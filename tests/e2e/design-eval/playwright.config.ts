import { defineConfig } from "@playwright/test";

// Design eval only (real API). Not part of the normal e2e run: the default config's testDir is ./specs.
export default defineConfig({
  testDir: ".",
  testMatch: "design-eval.spec.ts",
  timeout: 20 * 60_000,
  workers: 4,
  reporter: [["list"]],
});
