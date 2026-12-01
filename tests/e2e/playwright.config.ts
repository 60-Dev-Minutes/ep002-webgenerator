import { defineConfig, devices } from "@playwright/test";

// Runs against `pnpm dev:local` (wrangler dev on :8787 with fixture providers) unless BASE_URL is set.
export default defineConfig({
  testDir: "./specs",
  timeout: 240_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  reporter: [["list"], ["json", { outputFile: "test-results/results.json" }]],
  use: { baseURL: process.env.BASE_URL ?? "http://localhost:8787", trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
  ],
});
