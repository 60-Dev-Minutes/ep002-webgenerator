/**
 * Design eval: previous prompts (A) vs playbook-v1 (B) on 8 fictional businesses. REAL API, costs money.
 * Run: DESIGN_EVAL=1 AI_TEXT_KEY=... npx playwright test -c design-eval/playwright.config.ts
 * Writes design-eval/out/<business>.json + screenshots; then `node design-eval/report.mjs` builds the report.
 */
import { test, type Browser } from "@playwright/test";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { QuestionnaireSubmitSchema, SiteSchema, type QuestionnaireSubmit, type SiteAsset } from "@siteforge/contracts";
import { renderSite, type RenderedFile } from "@siteforge/renderer";
import { AnthropicTextProvider, costMicros } from "@siteforge/providers";
import { generateConcepts, generateContent, assembleSite, illustrationSvg, motifFor, lintContent, playbookFor, type CallRecord } from "@siteforge/generation";
import { BUSINESSES } from "./businesses.js";

const OUT = fileURLToPath(new URL("./out/", import.meta.url));
const fontsDir = fileURLToPath(new URL("../../../packages/renderer/fonts/", import.meta.url));
const MODEL = "claude-opus-5-5";
const ORIGIN = "https://eval.test";

test.describe.configure({ mode: "parallel" });
test.skip(process.env.DESIGN_EVAL !== "1", "Set DESIGN_EVAL=1 (real API, about US$0.40 per business)");

async function runArm(q: QuestionnaireSubmit, id: string, guidelines: boolean) {
  const provider = new AnthropicTextProvider({ apiKey: process.env.AI_TEXT_KEY!, model: MODEL, effort: "medium", serverFallback: true, timeoutMs: 600_000 });
  let cost = 0;
  const versions: string[] = [];
  const onCall = async (c: CallRecord) => { cost += c.result.costMicros; versions.push(c.result.promptVersion); };
  const enforcement: string[] = [];
  const briefs = await generateConcepts(provider, q, `eval-${id}-${guidelines ? "B" : "A"}`, onCall, { guidelines, onEnforcement: (i, n) => enforcement.push(...n.map((x) => `concept ${i + 1}: ${x.rule} (${x.detail})`)) });
  const brief = briefs[0]!;
  const content = await generateContent(provider, q, brief, `eval-${id}-${guidelines ? "B" : "A"}`, onCall, { guidelines });
  const svgs = new Map<string, string>();
  const assets: SiteAsset[] = [1, 2, 3, 4].map((i) => {
    const svg = illustrationSvg(brief, i, 1200, 900, motifFor(`${q.industry ?? ""} ${q.description}`));
    const sha = createHash("sha256").update(svg).digest("hex");
    svgs.set(`eval/${sha}.svg`, svg);
    return { id: `ill-${i}`, kind: "illustration", file: `assets/ill-${sha.slice(0, 12)}.svg`, mime: "image/svg+xml", width: 1200, height: 900, alt: { [q.defaultLocale]: "Illustration in brand colours" }, sha256: sha, storageKey: `eval/${sha}.svg`, licence: "Generated" } as SiteAsset;
  });
  const site = SiteSchema.parse(assembleSite({ q, brief, content, assets, showRealData: false, publishedAt: "2026-12-02" }));
  const lint = lintContent(content, playbookFor(q));
  return { brief, briefs, content, site, svgs, lint, cost, versions, enforcement };
}

async function shoot(browser: Browser, arm: Awaited<ReturnType<typeof runArm>>, file: string) {
  const r = renderSite(arm.site, { mode: "demo", siteId: "s_eval_000001", publicApiOrigin: "https://forms.test" });
  const files = new Map<string, RenderedFile>(r.files.map((f) => [`/${f.path}`, f]));
  const shots: Record<string, string> = {};
  let outline = "";
  for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]] as const) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: name === "mobile" });
    const page = await ctx.newPage();
    await page.route(`${ORIGIN}/**`, async (route) => {
      let path = new URL(route.request().url()).pathname;
      if (path.endsWith("/")) path += "index.html";
      const f = files.get(path);
      if (!f) return route.fulfill({ status: 404, body: "" });
      const body = f.kind === "text" ? f.content : f.kind === "font" ? readFileSync(fontsDir + f.source) : arm.svgs.get(f.storageKey) ?? "";
      return route.fulfill({ status: 200, contentType: f.contentType, body });
    });
    await page.route("https://forms.test/**", (route) => route.fulfill({ status: 201, body: "{}" }));
    await page.goto(`${ORIGIN}/`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${OUT}${file}-${name}-first.png` });
    await page.screenshot({ path: `${OUT}${file}-${name}-full.png`, fullPage: true });
    shots[name] = `${file}-${name}`;
    if (name === "desktop") {
      // Text outline of the page for the judge: headings, paragraphs, buttons, in document order.
      outline = await page.evaluate(() => [...document.querySelectorAll("main h1, main h2, main h3, main p, main a.btn, main button, main summary, main li")]
        .map((e) => `${e.tagName.toLowerCase()}${e.classList.contains("btn") ? "[button]" : ""}: ${(e.textContent ?? "").replace(/\s+/g, " ").trim()}`)
        .filter((l) => l.split(": ")[1]).join("\n").slice(0, 12000));
    }
    await ctx.close();
  }
  return { shots, outline };
}

const SiteScore = z.object({
  heroClarity: z.number().int().describe("1-5: within one screen, is it clear what the business does, for whom, and what to do next?"),
  visitorNeeds: z.number().int().describe("1-5: does the page answer what a typical visitor to this kind of business needs, in a sensible order?"),
  credibility: z.number().int().describe("1-5: trustworthy and specific, without invented or unverifiable claims"),
  visualHierarchy: z.number().int().describe("1-5: layout, typography, colour and spacing make the page easy to scan, on desktop and mobile"),
  copyQuality: z.number().int().describe("1-5: plain, concrete, scannable copy with specific headings and button labels"),
  notes: z.string(),
});
const Verdict = z.object({ site1: SiteScore, site2: SiteScore, preferred: z.enum(["site1", "site2", "tie"]), reason: z.string() });

async function judge(q: QuestionnaireSubmit, a: { outline: string; file: string }, b: { outline: string; file: string }, flip: boolean) {
  const client = new Anthropic({ apiKey: process.env.AI_TEXT_KEY!, maxRetries: 2 });
  const [s1, s2] = flip ? [b, a] : [a, b];
  const img = (f: string) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data: readFileSync(`${OUT}${f}`).toString("base64") } });
  const block = (label: string, s: typeof a) => [
    { type: "text" as const, text: `${label}: desktop first screen, mobile first screen, then the full page text outline.` },
    img(`${s.file}-desktop-first.png`), img(`${s.file}-mobile-first.png`),
    { type: "text" as const, text: `${label} outline:\n${s.outline}` },
  ];
  const m = await client.messages.create({
    model: MODEL, max_tokens: 4000,
    output_config: { effort: "medium", format: zodOutputFormat(Verdict) },
    system: "You are an experienced web designer and UX writer reviewing two alternative home pages generated for the same small business. Judge them as a prospective customer of that business would experience them, and as a design lead would critique them. Be strict and specific; ignore the 'demo preview' banner and illustration style (both use the same placeholder illustrations). Score each 1-5 per criterion, then pick the one you would ship, or 'tie'.",
    messages: [{ role: "user", content: [
      { type: "text", text: `The business (from its questionnaire):\n${JSON.stringify({ name: q.businessName, industry: q.industry, region: q.region, description: q.description, audience: q.targetAudience, services: q.productsServices?.map((s) => s.name) })}` },
      ...block("Site 1", s1), ...block("Site 2", s2),
    ] }],
  });
  const text = m.content.find((c) => c.type === "text");
  const v = Verdict.parse(JSON.parse(text && text.type === "text" ? text.text : "{}"));
  const cost = costMicros(MODEL, { inputTokens: m.usage.input_tokens, outputTokens: m.usage.output_tokens, cacheReadTokens: m.usage.cache_read_input_tokens ?? 0, cacheWriteTokens: m.usage.cache_creation_input_tokens ?? 0 });
  // Map back to arms.
  const A = flip ? v.site2 : v.site1;
  const B = flip ? v.site1 : v.site2;
  const preferred = v.preferred === "tie" ? "tie" : (v.preferred === "site1") !== flip ? "A" : "B";
  return { A, B, preferred, reason: v.reason, flip, cost };
}

for (const b of BUSINESSES) {
  test(b.id, async ({ browser }) => {
    test.setTimeout(20 * 60_000);
    mkdirSync(OUT, { recursive: true });
    const q = QuestionnaireSubmitSchema.parse(b.q);
    const [A, B] = await Promise.all([runArm(q, b.id, false), runArm(q, b.id, true)]);
    const [sa, sb] = await Promise.all([shoot(browser, A, `${b.id}-A`), shoot(browser, B, `${b.id}-B`)]);
    const flip = createHash("sha256").update(b.id).digest()[0]! % 2 === 1; // deterministic, but varies across businesses
    const verdict = await judge(q, { outline: sa.outline, file: `${b.id}-A` }, { outline: sb.outline, file: `${b.id}-B` }, flip);
    const summarise = (x: typeof A) => ({
      versions: x.versions, cost: x.cost, enforcement: x.enforcement,
      concept: { name: x.brief.name, family: x.brief.family, fonts: x.brief.theme.fonts, colors: x.brief.theme.colors, typeScale: x.brief.theme.typeScale, heroLayout: x.brief.theme.heroLayout, sectionPlan: x.brief.sectionPlan, heroHeadline: x.brief.heroHeadline },
      families: x.briefs.map((c) => c.family),
      lint: x.lint,
      site: x.site,
    });
    writeFileSync(`${OUT}${b.id}.json`, JSON.stringify({ id: b.id, business: q.businessName, industry: q.industry, playbook: playbookFor(q).id, A: { ...summarise(A), outline: sa.outline }, B: { ...summarise(B), outline: sb.outline }, verdict }, null, 2));
  });
}
