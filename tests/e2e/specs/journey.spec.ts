import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { signIn } from "./helpers.js";

const shot = (name: string) => `evidence/${name}.png`;

test("full customer journey: questionnaire → concepts → build → CMS edit → publish → brand kit (A01–A05, A07, A16)", async ({ context, request, baseURL }) => {
  const email = `journey+${Date.now()}@example.test`;
  const page = await signIn(request, context, baseURL!, email);
  await expect(page.getByRole("heading", { name: "Your projects" })).toBeVisible();
  const axeProjects = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(axeProjects.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);

  await page.getByLabel("Business or project name").fill("Kōwhai Garden Studio");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { name: "Your business" })).toBeVisible();
  await page.getByLabel("What does the business do?").fill("A small Wellington studio designing low-maintenance native gardens for homes and cafés.");
  await page.getByRole("button", { name: "Get enquiries / leads" }).click();
  await page.getByRole("button", { name: "Estonian" }).click();
  await page.getByRole("button", { name: "Add a service" }).click();
  await page.getByLabel("Service 1 name").fill("Garden design");
  await expect(page.getByText("All changes saved")).toBeVisible();
  // Resume after refresh (autosave persisted)
  await page.reload();
  await expect(page.getByLabel("Service 1 name")).toHaveValue("Garden design");
  const axeQ = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(axeQ.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  await page.screenshot({ path: shot("01-questionnaire"), fullPage: true });

  await page.getByRole("button", { name: "Generate 3 concepts" }).click();
  await expect(page.getByRole("heading", { name: "Pick a direction" })).toBeVisible({ timeout: 120_000 });
  await expect(page.locator("article")).toHaveCount(3);
  await page.screenshot({ path: shot("02-concepts"), fullPage: true });

  await page.getByRole("button", { name: "Build this concept" }).first().click();
  // Progress is a modal with named steps, not just a status label.
  const progress = page.getByRole("dialog", { name: /Building your website|Your website is ready/ });
  await expect(progress).toBeVisible();
  await expect(progress.getByRole("progressbar", { name: "Overall progress" })).toBeVisible();
  await expect(progress.getByText("Creating your brand kit")).toBeVisible();
  await page.screenshot({ path: shot("02b-build-progress"), fullPage: false });
  await expect(page.getByText("Private draft preview")).toBeVisible({ timeout: 180_000 });
  const frame = page.frameLocator('iframe[title="Draft preview"]');
  await expect(frame.locator("h1").first()).toBeVisible();
  await page.screenshot({ path: shot("03-editor"), fullPage: false });

  // Visual edit: click the hero heading inside the sandboxed preview → field gets focus → change it → autosave → preview reloads
  await frame.locator("h1").first().click();
  const heading = page.getByLabel("Heading", { exact: true });
  await expect(heading).toBeFocused();
  await heading.fill("Gardens for busy people");
  await heading.blur();
  await expect(page.getByText(/Saved · v2/)).toBeVisible({ timeout: 20_000 });
  await expect(frame.locator("h1").first()).toHaveText("Gardens for busy people");

  // Estonian locale route and language switcher in the draft
  await page.getByLabel("Language").selectOption("et");
  await expect(frame.locator("html")).toHaveAttribute("lang", "et");

  // Publish preview (fixture deployer locally)
  await page.getByRole("button", { name: "Publish preview" }).click();
  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.getByText("ready").first()).toBeVisible({ timeout: 60_000 });

  // Brand kit
  await page.getByRole("link", { name: "4. Brand kit" }).click();
  await expect(page.getByRole("heading", { name: /Brand kit:/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Unlock download" })).toBeVisible(); // free plan: view only
  await page.screenshot({ path: shot("04-brand-kit"), fullPage: true });

  // Publish & domain page
  await page.getByRole("link", { name: "5. Publish & domain" }).click();
  await expect(page.getByRole("heading", { name: "Register a new domain" })).toBeVisible();
  await page.screenshot({ path: shot("05-publish"), fullPage: true });
});
