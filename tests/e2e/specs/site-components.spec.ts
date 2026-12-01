import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderSite, type RenderedFile } from "@siteforge/renderer";
import { fixtureSite, rtlFixtureSite } from "@siteforge/testing";
import type { Site } from "@siteforge/contracts";

/**
 * Browser tests for every generated-site component (A17) and accessibility/responsiveness (A19).
 * The site is rendered by the real renderer and served from memory via request interception (no server needed).
 */
const ORIGIN = "https://site.test";
const fontsDir = fileURLToPath(new URL("../../../packages/renderer/fonts/", import.meta.url));
const ILLUSTRATION = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900"><rect width="1200" height="900" fill="#2F5D50"/></svg>`;

async function serve(page: Page, site: Site, mode: "demo" | "live" = "demo") {
  const r = renderSite(site, { mode, siteId: "s_e2e_000001", publicApiOrigin: "https://forms.test", canonicalOrigin: mode === "live" ? ORIGIN : undefined });
  const files = new Map<string, RenderedFile>(r.files.map((f) => [`/${f.path}`, f]));
  await page.route(`${ORIGIN}/**`, async (route) => {
    let path = new URL(route.request().url()).pathname;
    if (path.endsWith("/")) path += "index.html";
    const f = files.get(path);
    if (!f) return route.fulfill({ status: 404, body: "not found" });
    const body = f.kind === "text" ? f.content : f.kind === "font" ? readFileSync(fontsDir + f.source) : ILLUSTRATION;
    return route.fulfill({ status: 200, contentType: f.contentType, body });
  });
  // Forms in demo mode must never reach the network.
  const formRequests: string[] = [];
  await page.route("https://forms.test/**", (route) => { formRequests.push(route.request().url()); return route.fulfill({ status: 201, body: "{}" }); });
  return { formRequests, routes: r.routes };
}

test.describe("generated site components (A17)", () => {
  test("every component renders and behaves in the browser", async ({ page }) => {
    const { formRequests } = await serve(page, fixtureSite());
    await page.goto(`${ORIGIN}/`);
    await expect(page.locator("h1")).toHaveText("Native gardens that look after themselves");
    await expect(page.locator(".demo-banner")).toContainText("Demo preview");
    // features
    await expect(page.locator("section.features .card")).toHaveCount(2);
    // gallery image loads
    const img = page.locator(".gallery img").first();
    await expect(img).toBeVisible();
    expect(await img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    // testimonials: sample flag visible
    await expect(page.locator(".testimonials .sample-flag")).toBeVisible();
    // pricing: tiers + highlighted tier
    await expect(page.locator(".pricing .tier")).toHaveCount(2);
    await expect(page.locator(".pricing .tier.hl")).toHaveCount(1);
    // FAQ expands
    const faq = page.locator(".faq details").first();
    await faq.locator("summary").click();
    await expect(faq).toHaveAttribute("open", "");
    // map link opens safely
    const map = page.locator(".map a.btn");
    await expect(map).toHaveAttribute("rel", /noopener/);
    await expect(map).toHaveAttribute("href", /^https:\/\/www\.openstreetmap\.org/);
    // social
    await expect(page.locator(".social a")).toHaveAttribute("rel", /noopener/);
    // contact: preview form validates, then simulates without network
    await page.locator("form.enquiry button[type=submit]").click();
    await expect(page.locator("form.enquiry .form-status")).toBeEmpty(); // invalid → browser validation, nothing sent
    await page.fill("#contact-name", "Test Person");
    await page.fill("#contact-email", "test@example.com");
    await page.fill("#contact-message", "Hello");
    await page.check("form.enquiry input[name=consent]");
    await page.locator("form.enquiry button[type=submit]").click();
    await expect(page.locator("form.enquiry .form-status")).toContainText("Preview mode");
    expect(formRequests).toEqual([]);
    // multi-page nav → services page (services + about + cta)
    await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "Services" }).click();
    await expect(page).toHaveURL(`${ORIGIN}/services/`);
    await expect(page.locator("section.services .card")).toHaveCount(3);
    await expect(page.locator(".cta-band")).toBeVisible();
    await expect(page.getByRole("link", { name: "Services", exact: true })).toHaveAttribute("aria-current", "page");
    // language switch keeps the page
    await page.locator('.lang a[hreflang="et"]').click();
    await expect(page).toHaveURL(`${ORIGIN}/et/teenused/`);
    await expect(page.locator("html")).toHaveAttribute("lang", "et");
    await expect(page.locator("h2").first()).toHaveText("Teenused");
    // blog index → article
    await page.goto(`${ORIGIN}/`);
    await page.locator(".post-card a").first().click();
    await expect(page).toHaveURL(`${ORIGIN}/blog/five-natives/`);
    await expect(page.locator("article.post h1")).toHaveText("Five natives for small courtyards");
    await page.getByRole("link", { name: /Back to all articles/ }).click();
    await expect(page).toHaveURL(`${ORIGIN}/`);
    // 404
    const res = await page.goto(`${ORIGIN}/no-such-page/`);
    expect(res?.status()).toBe(404);
  });

  test("live mode SEO: canonical, hreflang, description, sitemap, robots", async ({ page }) => {
    await serve(page, fixtureSite(), "live");
    await page.goto(`${ORIGIN}/services/`);
    await expect(page).toHaveTitle("Services | Kōwhai Garden Studio");
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", "Design, planting and maintenance.");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${ORIGIN}/services/`);
    await expect(page.locator('link[hreflang="et"]')).toHaveAttribute("href", `${ORIGIN}/et/teenused/`);
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    await page.goto(`${ORIGIN}/sitemap.xml`);
    expect(await page.content()).toContain(`${ORIGIN}/et/teenused/`);
    await page.goto(`${ORIGIN}/robots.txt`);
    expect(await page.textContent("body")).toContain("Sitemap:");
  });
});

test.describe("accessibility and responsiveness of generated sites (A19)", () => {
  for (const width of [360, 768, 1440]) {
    test(`axe WCAG 2.2 AA + no horizontal overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await serve(page, fixtureSite());
      for (const path of ["/", "/services/", "/et/", "/blog/five-natives/"]) {
        await page.goto(`${ORIGIN}${path}`);
        const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
        expect(axe.violations.map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${path} overflow`).toBe(true);
      }
    });
  }

  test("keyboard: skip link first, mobile menu operable, visible focus", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await serve(page, fixtureSite());
    await page.goto(`${ORIGIN}/`);
    await page.keyboard.press("Tab");
    await expect(page.locator(".skip")).toBeFocused();
    await expect(page.locator(".skip")).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`${ORIGIN}/#main`);
    await page.goto(`${ORIGIN}/`);
    const menu = page.getByRole("button", { name: "Menu" });
    await menu.focus();
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Enter");
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Tab");
    const focused = page.locator(":focus");
    await expect(focused).toHaveText("Home");
    const outline = await focused.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline).not.toBe("none");
  });

  test("RTL fixture renders right-to-left without overflow and passes axe", async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await serve(page, rtlFixtureSite());
    await page.goto(`${ORIGIN}/`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const brandX = await page.locator(".brand").boundingBox();
    expect(brandX!.x).toBeGreaterThan(300); // brand sits on the right in RTL
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
