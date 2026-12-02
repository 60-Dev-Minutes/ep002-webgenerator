#!/usr/bin/env node
/**
 * Records the SiteForge promo walkthrough against a deployed environment (default: staging).
 * Usage: node record-promo.mjs <workdir>
 *   <workdir>/demo-cookie.txt  session cookie line "name=value" for a demo account (never committed)
 *   <workdir>/demo-run.json    { projectId, rebuild: { deployment: { url } } }
 * Output: <workdir>/video/*.webm + manifest.json (then run compose-promo.sh).
 * Captions and the cursor are injected only into this recording browser (bypassCSP), never into the product.
 */
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const W = process.argv[2];
const OUT = `${W}/video`;
mkdirSync(OUT, { recursive: true });
const B = process.env.BASE_URL ?? "https://siteforge.kratt.nz";
const run = JSON.parse(readFileSync(`${W}/demo-run.json`, "utf8"));
const P = run.projectId;
const SITE = run.rebuild?.deployment?.url ?? run.result.deployment.url;
const [cname, ...cv] = readFileSync(`${W}/demo-cookie.txt`, "utf8").trim().split("=");
// Story images (optional): <workdir>/story/{blueprint,framing,house}.jpg — the plan → build → built sequence.
const storyImg = (n) => { try { return `data:image/jpeg;base64,${readFileSync(`${W}/story/${n}.jpg`).toString("base64")}`; } catch { return null; } };
const STORY = { blueprint: storyImg("blueprint"), framing: storyImg("framing"), house: storyImg("house") };
const HEADING_EDIT = process.env.HEADING_EDIT ?? "New homes built right, on time and on budget";

const OVERLAY = () => {
  const mk = () => {
    if (document.getElementById("__rec_cursor")) return;
    const c = document.createElement("div"); c.id = "__rec_cursor";
    Object.assign(c.style, { position: "fixed", left: "-50px", top: "-50px", width: "22px", height: "22px", borderRadius: "50%", background: "rgba(250,204,21,.85)", border: "2px solid #111", zIndex: 2147483647, pointerEvents: "none", transform: "translate(-50%,-50%)", transition: "left .08s linear, top .08s linear", boxShadow: "0 2px 8px rgba(0,0,0,.3)" });
    const cap = document.createElement("div"); cap.id = "__rec_caption";
    Object.assign(cap.style, { position: "fixed", left: "50%", bottom: "28px", transform: "translateX(-50%)", maxWidth: "80%", background: "rgba(17,17,17,.9)", color: "#fff", font: "600 24px/1.35 Inter, system-ui, sans-serif", padding: "14px 26px", borderRadius: "14px", zIndex: 2147483646, pointerEvents: "none", opacity: "0", transition: "opacity .4s", textAlign: "center", boxShadow: "0 8px 30px rgba(0,0,0,.35)" });
    document.documentElement.append(c, cap);
    addEventListener("mousemove", (e) => { c.style.left = e.clientX + "px"; c.style.top = e.clientY + "px"; }, true);
    addEventListener("mousedown", () => { c.style.background = "rgba(234,88,12,.9)"; }, true);
    addEventListener("mouseup", () => { c.style.background = "rgba(250,204,21,.85)"; }, true);
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", mk); else mk();
  window.__caption = (t) => { mk(); const cap = document.getElementById("__rec_caption"); if (!t) { cap.style.opacity = "0"; return; } cap.textContent = t; cap.style.opacity = "1"; };
};

const card = (title, sub, extra = "") => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Inter;src:url(${B}/fonts/inter-latin.woff2) format("woff2");font-weight:100 900}
body{margin:0;height:100vh;display:grid;place-items:center;background:radial-gradient(1200px 600px at 70% -10%,#3f2a12,#0b0b0c 60%);color:#fff;font-family:Inter,system-ui,sans-serif}
.w{text-align:center;max-width:1100px;padding:0 40px}.k{display:inline-flex;align-items:center;gap:14px;font-weight:700;font-size:28px;opacity:0;animation:f .8s .1s forwards}
.k svg{width:44px;height:44px}h1{font-size:68px;line-height:1.05;margin:26px 0 18px;letter-spacing:-.02em;opacity:0;animation:f .9s .35s forwards}
p{font-size:28px;color:#d4d4d8;margin:0;opacity:0;animation:f .9s .7s forwards}.x{margin-top:34px;font-size:22px;color:#facc15;opacity:0;animation:f .9s 1.1s forwards}
@keyframes f{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}</style></head><body><div class="w">
<div class="k"><svg viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#fff"/><path d="M18 40c4 5 10 7 15 7 8 0 13-4 13-10 0-13-27-7-27-19 0-5 5-9 12-9 5 0 9 2 12 5" fill="none" stroke="#e0701f" stroke-width="6" stroke-linecap="round"/></svg>SiteForge</div>
<h1>${title}</h1><p>${sub}</p>${extra ? `<div class="x">${extra}</div>` : ""}</div></body></html>`;

// Story cards: text on the left, the house on the right. "plan" shows the blueprint; "built" animates plan → framing → house.
const storyCard = (variant, kicker, title, sub, extra = "") => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Inter;src:url(${B}/fonts/inter-latin.woff2) format("woff2");font-weight:100 900}
body{margin:0;height:100vh;display:grid;grid-template-columns:1.05fr 1fr;align-items:center;gap:56px;padding:0 72px;box-sizing:border-box;background:radial-gradient(1200px 700px at 80% -10%,#16365f,#0b0f17 62%);color:#fff;font-family:Inter,system-ui,sans-serif}
.k{display:flex;align-items:center;gap:12px;font-weight:700;font-size:22px;opacity:0;animation:f .7s .1s forwards}.k svg{width:36px;height:36px}
h1{font-size:60px;line-height:1.04;margin:24px 0 18px;letter-spacing:-.02em;opacity:0;animation:f .8s .35s forwards}
p{font-size:24px;line-height:1.45;color:#d4d8e0;margin:0;opacity:0;animation:f .8s .7s forwards}.x{margin-top:28px;font-size:18px;color:#facc15;opacity:0;animation:f .8s 1.1s forwards}
.stage{position:relative;aspect-ratio:1;border-radius:18px;overflow:hidden;box-shadow:0 30px 80px rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.12);opacity:0;animation:f .9s .2s forwards}
.stage img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.lab{position:absolute;left:18px;bottom:18px;background:rgba(10,14,22,.78);padding:8px 14px;border-radius:999px;font-weight:700;font-size:18px;letter-spacing:.02em}
.plan .draw{clip-path:inset(0 100% 0 0);animation:draw 3.2s .5s cubic-bezier(.6,.05,.3,1) forwards}
.built .framing{clip-path:inset(0 100% 0 0);animation:draw 1.1s 1.6s ease-in-out forwards}
.built .house{clip-path:inset(0 100% 0 0);animation:draw 1.3s 3.3s ease-in-out forwards}
.built .l1{animation:out .3s 1.8s forwards}.built .l2{opacity:0;animation:in .3s 1.9s forwards,out .3s 3.5s forwards}.built .l3{opacity:0;animation:in .3s 3.6s forwards}
@keyframes draw{to{clip-path:inset(0 0 0 0)}}@keyframes in{to{opacity:1}}@keyframes out{to{opacity:0}}
@keyframes f{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}</style></head><body>
<div><div class="k"><svg viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#fff"/><path d="M18 40c4 5 10 7 15 7 8 0 13-4 13-10 0-13-27-7-27-19 0-5 5-9 12-9 5 0 9 2 12 5" fill="none" stroke="#e0701f" stroke-width="6" stroke-linecap="round"/></svg>${kicker}</div>
<h1>${title}</h1><p>${sub}</p>${extra ? `<div class="x">${extra}</div>` : ""}</div>
${variant === "plan"
  ? `<div class="stage plan"><div style="position:absolute;inset:0;background:#123a76"></div><img class="draw" src="${STORY.blueprint}" alt=""><span class="lab">The plan</span></div>`
  : `<div class="stage built"><img src="${STORY.blueprint}" alt=""><img class="framing" src="${STORY.framing}" alt=""><img class="house" src="${STORY.house}" alt=""><span class="lab l1">Plan</span><span class="lab l2">Build</span><span class="lab l3">Built</span></div>`}
</body></html>`;
const HAS_STORY = Boolean(STORY.blueprint && STORY.framing && STORY.house);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, bypassCSP: true, recordVideo: { dir: OUT, size: { width: 1440, height: 900 } } });
await ctx.addCookies([{ name: cname, value: cv.join("="), domain: new URL(B).hostname, path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
await ctx.addInitScript(OVERLAY);
const page = await ctx.newPage();
const marks = [];
const t0 = Date.now();
const mark = (name) => marks.push({ name, t: (Date.now() - t0) / 1000 });
const cap = (t) => page.evaluate((x) => window.__caption?.(x), t).catch(() => {});
const pause = (ms) => page.waitForTimeout(ms);
const glide = (x, y, steps = 25) => page.mouse.move(x, y, { steps });
async function scroll(total, step = 60, delay = 16) { for (let d = 0; d < total; d += step) { await page.mouse.wheel(0, step); await page.waitForTimeout(delay); } }

mark("title");
if (HAS_STORY) {
  await page.setContent(storyCard("plan", "SiteForge", "Every build starts with a plan", "Watch a builder's website go from a short questionnaire to a live site with its own images, brand kit and hosting.", "60 Dev Minutes · Episode 002"));
  await pause(6200);
} else {
  await page.setContent(card("From questionnaire to a live website in minutes", "Design concepts, brand kit, CMS, hosting and domains: generated with AI, built on Cloudflare", "60 Dev Minutes · Episode 002"));
  await pause(5200);
}

mark("questionnaire");
await page.goto(`${B}/projects/${P}/questionnaire`);
await page.getByRole("heading", { name: "Your business" }).waitFor();
await glide(400, 300);
await cap("1 · The brief: a short questionnaire about the business, autosaved");
await pause(1800);
await page.getByLabel("Tagline").click();
await scroll(900, 50, 25); await pause(800); await scroll(900, 50, 25); await pause(1200);
await page.mouse.wheel(0, -5000); await pause(600);

mark("concepts");
await page.goto(`${B}/projects/${P}/concepts`);
await page.getByRole("heading", { name: "Pick a direction" }).waitFor();
await cap("2 · The design: Claude proposes three distinct concepts in about 35 seconds");
await glide(300, 500); await pause(900); await glide(760, 520); await pause(900); await glide(1180, 520); await pause(900);
await scroll(500, 40, 25); await pause(1500);
await page.getByRole("button", { name: "Mobile" }).click();
await cap("Each follows a construction playbook: quote first, process, projects, FAQ");
await pause(2600);
await page.getByRole("button", { name: "Desktop" }).click();
await page.mouse.wheel(0, -2000); await pause(500);

mark("editor");
await page.goto(`${B}/projects/${P}/site`);
await page.getByText("Private draft preview").waitFor();
const frame = page.frameLocator('iframe[title="Draft preview"]');
await frame.locator("h1").first().waitFor();
await cap("3 · The build: the chosen concept becomes a real website with a click-to-edit CMS");
await pause(1800);
const box = await page.locator('iframe[title="Draft preview"]').boundingBox();
await glide(box.x + 260, box.y + 230, 30); await pause(400);
await frame.locator("h1").first().click();
const heading = page.getByLabel("Heading", { exact: true });
await heading.waitFor(); await pause(700);
await heading.click({ clickCount: 3 });
await page.keyboard.type(HEADING_EDIT, { delay: 45 });
await page.keyboard.press("Tab");
await cap("Click any text, change it, and it saves as a new version automatically");
await frame.locator("h1").filter({ hasText: "on budget" }).first().waitFor({ timeout: 25000 });
await pause(2200);
await cap("Multilingual from day one: English and Estonian, translated by AI and reviewed by you");
await page.getByLabel("Language").selectOption("et");
await frame.locator("html[lang=et]").waitFor({ timeout: 20000 });
await pause(3000);
await page.getByLabel("Language").selectOption("en-NZ"); await pause(800);
await page.getByRole("tab", { name: "Sections" }).click();
await cap("Reorder, hide and restyle sections, edit SEO, or ask AI for changes you approve first");
await pause(3200);

mark("brand");
await page.goto(`${B}/projects/${P}/brand`);
await page.getByRole("heading", { name: /Brand kit:/ }).waitFor();
await cap("4 · The fit-out: logos, colours, typography, business card and email signature");
await pause(1500);
await scroll(700, 40, 25); await pause(1200); await scroll(900, 40, 25); await pause(2000); await scroll(1200, 60, 20); await pause(1200);

mark("domains");
await page.goto(`${B}/projects/${P}/publish`);
await page.getByRole("heading", { name: "Register a new domain" }).waitFor();
await cap("5 · Handover: hosting on Cloudflare, domain search and registration");
await pause(1200);
await page.getByLabel("Domain name").scrollIntoViewIfNeeded();
await page.mouse.wheel(0, 220); await pause(400);
await page.getByLabel("Domain name").click();
await page.keyboard.type("harbourlinebuilders.com", { delay: 55 });
await page.getByRole("button", { name: "Check" }).click();
const result = page.getByText(/^Available|Not available/).first();
await result.waitFor({ timeout: 20000 });
await result.scrollIntoViewIfNeeded(); await page.mouse.wheel(0, 160);
await pause(3200);

mark("live");
await page.goto(SITE);
await page.locator("h1").waitFor();
await cap("6 · Live: contextual images, fast and accessible (Lighthouse 100 on mobile)");
await pause(1800);
await scroll(1400, 40, 22); await pause(900); await scroll(1600, 40, 22); await pause(1200);
await page.locator('.lang a[hreflang="et"]').click();
await page.locator("html[lang=et]").waitFor();
await cap("Every page is available in each language, with proper SEO metadata");
await pause(2400);

mark("end");
if (HAS_STORY) {
  await page.setContent(storyCard("built", "SiteForge", "Planned. Built. Live.", "Harbourline Builders: questionnaire → 3 concepts → website, brand kit, images and hosting in about 3½ minutes of build time, for about US$0.43 of AI.", "siteforge.kratt.nz · fictional business · images are AI-generated examples"));
  await pause(7200);
} else {
  await page.setContent(card("Harbourline Builders: built by SiteForge", "Questionnaire → 3 concepts → website, brand kit and hosting in about 4 minutes, for about US$0.45 in AI cost", "siteforge.kratt.nz · fictional demo business"));
  await pause(5500);
}
mark("done");
const videoPath = await page.video().path();
await ctx.close();

const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, bypassCSP: true, recordVideo: { dir: OUT, size: { width: 390, height: 844 } } });
await mctx.addInitScript(OVERLAY);
const m = await mctx.newPage();
await m.goto(SITE);
await m.locator("h1").waitFor();
await m.waitForTimeout(1200);
for (let i = 0; i < 70; i++) { await m.mouse.wheel(0, 40); await m.waitForTimeout(30); }
await m.waitForTimeout(800);
await m.mouse.wheel(0, -10000); await m.waitForTimeout(500);
await m.getByRole("button", { name: "Menu" }).click(); await m.waitForTimeout(1800);
await m.getByRole("button", { name: "Menu" }).click();
for (let i = 0; i < 90; i++) { await m.mouse.wheel(0, 50); await m.waitForTimeout(25); }
await m.waitForTimeout(1200);
const mobilePath = await m.video().path();
await mctx.close();
await browser.close();
writeFileSync(`${OUT}/manifest.json`, JSON.stringify({ videoPath, mobilePath, marks }, null, 2));
console.log(JSON.stringify({ marks }));
