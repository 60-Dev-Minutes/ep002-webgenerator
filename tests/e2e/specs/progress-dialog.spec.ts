import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { signIn } from "./helpers.js";

// The build progress modal maps server stages to named steps. Job endpoints are stubbed so the
// mid-build state (certificate check, attempt 3) is deterministic; fixture builds finish instantly.
test("build progress modal: named steps, hide to background, restore", async ({ context, request, baseURL }) => {
  const page = await signIn(request, context, baseURL!, `progress+${Date.now()}@example.test`);
  await page.getByLabel("Business or project name").fill("Harbourline Builders");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { name: "Your business" })).toBeVisible();
  const projectUrl = page.url().replace(/\/questionnaire$/, "");

  const createdAt = new Date(Date.now() - 197_000).toISOString();
  await page.route("**/api/v1/projects/*/jobs", (r) => r.fulfill({ json: { items: [{ id: "job_stub", kind: "build", status: "running", progress: {}, error: null, createdAt }] } }));
  await page.route("**/api/v1/projects/*/questionnaire", (r) =>
    r.request().method() === "GET" ? r.fulfill({ json: { data: { businessName: "Harbourline Builders", locales: ["en-NZ", "et"], defaultLocale: "en-NZ" }, version: 3 } }) : r.continue(),
  );
  await page.route("**/api/v1/jobs/job_stub", (r) => r.fulfill({ json: {
    id: "job_stub", kind: "build", status: "running", progress: { stage: "verify", pct: 90, attempt: 3 }, result: null, error: null, createdAt,
    steps: [], cost: { totalMicros: 0, calls: 0, models: [] },
  } }));

  await page.goto(`${projectUrl}/concepts`);
  const dialog = page.getByRole("dialog", { name: "Building your website" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[aria-current="step"]')).toContainText("Checking the preview is live");
  await expect(dialog.locator('[aria-current="step"]')).toContainText("(check 3)");
  await expect(dialog.getByText("Translating into Estonian (done)")).toBeAttached();
  await expect(dialog.getByText(/3:1\d elapsed/)).toBeVisible();
  const value = Number(await dialog.getByRole("progressbar").getAttribute("aria-valuenow"));
  expect(value).toBeGreaterThanOrEqual(90);
  expect(value).toBeLessThan(100);
  const axe = await new AxeBuilder({ page }).include("dialog").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  await page.screenshot({ path: "evidence/02c-build-progress-running.png" });

  await dialog.getByRole("button", { name: "Keep working in the background" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Show progress" }).click();
  await expect(page.getByRole("dialog", { name: "Building your website" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Show progress" })).toBeVisible();
});
