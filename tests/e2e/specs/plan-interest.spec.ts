import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { signIn } from "./helpers.js";

// Local stack has no Turnstile secret, so the captcha step is skipped here; staging enforces it (see turnstile.test.ts).
test("paid plans collect interest with a note instead of checkout", async ({ context, request, baseURL }) => {
  const page = await signIn(request, context, baseURL!, `interest+${Date.now()}@example.test`);
  await page.getByRole("link", { name: "Plan & billing" }).click();
  await expect(page.getByRole("heading", { name: "Plan & billing" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Choose (Starter|Business)/ })).toHaveCount(0);
  await page.getByRole("button", { name: "I'm interested" }).last().click();
  const dialog = page.getByRole("dialog", { name: "Interested in Business?" });
  await expect(dialog).toBeVisible();
  const axe = await new AxeBuilder({ page }).include("dialog").withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  await dialog.getByLabel(/Anything we should know/).fill("Two construction sites, launching in March.");
  await page.screenshot({ path: "evidence/06-plan-interest.png" });
  await dialog.getByRole("button", { name: "Register interest" }).click();
  await expect(page.getByText(/We've noted your interest in Business/)).toBeVisible();
  await expect(page.getByText("Interest registered")).toBeVisible();
  const outbox = (await (await request.get("/api/v1/dev/outbox")).json()) as { items: { subject: string; text: string }[] };
  expect(outbox.items.some((m) => /interest in Business/.test(m.subject) && m.text.includes("launching in March"))).toBe(true);
});
