#!/usr/bin/env node
/**
 * Builds the side-by-side design eval report from design-eval/out/*.json (+ optional out/round1 for history).
 * Usage: node design-eval/report.mjs  → design-eval/out/report/index.html (+ JPEG screenshots)
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const OUT = fileURLToPath(new URL("./out/", import.meta.url));
const REP = `${OUT}report/`;
mkdirSync(REP, { recursive: true });
const K = ["heroClarity", "visitorNeeds", "credibility", "visualHierarchy", "copyQuality"];
const KL = { heroClarity: "Hero clarity", visitorNeeds: "Answers visitor needs", credibility: "Credibility", visualHierarchy: "Visual hierarchy", copyQuality: "Copy quality" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const load = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(dir + f, "utf8"))) : []);
const ORDER = ["construction", "hospitality", "health", "professional", "beauty", "creative", "retail", "education"];
const rows = load(OUT).sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
const round1 = load(`${OUT}round1/`);

const jpg = (src, dst, width) => execFileSync("ffmpeg", ["-y", "-v", "error", "-i", `${OUT}${src}`, "-vf", `scale=${width}:-2`, "-q:v", "5", `${REP}${dst}`]);
const total = (s) => K.reduce((n, k) => n + s[k], 0);
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
const summary = (rs) => ({
  n: rs.length,
  prefB: rs.filter((r) => r.verdict.preferred === "B").length,
  prefA: rs.filter((r) => r.verdict.preferred === "A").length,
  A: avg(rs.map((r) => total(r.verdict.A))), B: avg(rs.map((r) => total(r.verdict.B))),
  lintA: avg(rs.map((r) => r.A.lint.score)), lintB: avg(rs.map((r) => r.B.lint.score)),
  phA: rs.reduce((n, r) => n + r.A.lint.issues.filter((i) => i.rule === "visible-placeholder").length, 0),
  phB: rs.reduce((n, r) => n + r.B.lint.issues.filter((i) => i.rule === "visible-placeholder").length, 0),
  cost: rs.reduce((n, r) => n + r.A.cost + r.B.cost + r.verdict.cost, 0) / 1e6,
});
const s2 = summary(rows);
const s1 = summary(round1);
const per = Object.fromEntries(K.map((k) => [k, { A: avg(rows.map((r) => r.verdict.A[k])), B: avg(rows.map((r) => r.verdict.B[k])) }]));
// Round 1 placeholders were counted from the page text (the lint rule did not exist yet).
const r1Placeholders = (arm) => round1.reduce((n, r) => n + r[arm].outline.split("\n").filter((l) => /\[[^\]]{3,}\]/.test(l.split(": ").slice(1).join(": "))).length, 0);

for (const r of rows) {
  for (const arm of ["A", "B"]) {
    jpg(`${r.id}-${arm}-desktop-first.png`, `${r.id}-${arm}-d.jpg`, 960);
    jpg(`${r.id}-${arm}-mobile-first.png`, `${r.id}-${arm}-m.jpg`, 390);
    jpg(`${r.id}-${arm}-desktop-full.png`, `${r.id}-${arm}-f.jpg`, 720);
  }
}

// Judge text says "Site 1/Site 2" in its (randomised) order; translate to Before/After for readers.
const relabel = (text, flip) => text.replace(/Site ([12])(['’]s)?/g, (_, n, poss) => `${(n === "1") !== flip ? "Before" : "After"}${poss ?? ""}`);
const bar = (v, max = 5) => `<span class="bar"><i style="inline-size:${(v / max) * 100}%"></i></span>`;
const pill = (pref) => (pref === "B" ? `<span class="pill b">Judge preferred After</span>` : pref === "A" ? `<span class="pill a">Judge preferred Before</span>` : `<span class="pill">Tie</span>`);

const businessHtml = rows.map((r) => {
  const v = r.verdict;
  const col = (arm, label) => {
    const x = r[arm];
    const issues = x.lint.issues.length ? `<ul class="issues">${x.lint.issues.map((i) => `<li><code>${esc(i.rule)}</code> ${esc(i.where)}: ${esc(i.detail)}</li>`).join("")}</ul>` : `<p class="ok">All ${x.lint.checks} guideline checks pass</p>`;
    return `<figure class="arm ${arm}">
      <figcaption><b>${label}</b> <span class="muted">${esc(x.versions.join(" · "))}</span></figcaption>
      <img src="${r.id}-${arm}-d.jpg" alt="${label} home page, desktop first screen" loading="lazy" width="960" height="600">
      <div class="meta"><span>Judge <b>${total(v[arm])}</b>/25</span><span>Lint <b>${x.lint.score}</b></span><span>${esc(x.concept.name)} · ${esc(x.concept.family)} · ${esc(x.concept.fonts.heading)}/${esc(x.concept.fonts.body)}</span></div>
      ${issues}
    </figure>`;
  };
  return `<section class="biz" id="${r.id}">
    <header><h3>${esc(r.business)} <span class="muted">${esc(r.industry)} · playbook: ${esc(r.playbook)}</span></h3>${pill(v.preferred)}</header>
    <div class="pair">${col("A", "Before")}${col("B", "After")}</div>
    <blockquote><span class="muted">Judge's reasoning (AI):</span> ${esc(relabel(v.reason, v.flip))}</blockquote>
    <details><summary>Mobile first screen and full desktop page</summary>
      <div class="pair small">${["A", "B"].map((a) => `<div><p class="muted">${a === "A" ? "Before" : "After"}</p><div class="mob"><img src="${r.id}-${a}-m.jpg" alt="${a === "A" ? "Before" : "After"} on mobile" loading="lazy"></div><img class="full" src="${r.id}-${a}-f.jpg" alt="${a === "A" ? "Before" : "After"} full page" loading="lazy"></div>`).join("")}</div>
    </details>
  </section>`;
}).join("\n");

const html = `<title>Design eval: playbook v1.1</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@600;700&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<style>
/* VOICE work: an eval report a founder reads before approving a change
   IDEA a lab report: finding as title, key figures, one chart, then the evidence pairs
   PICTURE per-criterion dumbbell of judge scores (before vs after), then screenshot pairs
   COLOUR white ground, near-black ink, one working blue for "after", grey for "before", red only for issues
   TYPE Inter Tight 700 display + Inter text
   LAYOUT laptop: title and figures across the top, chart beside the method; phone: stacked */
:root{color-scheme:light dark;--bg:light-dark(#ffffff,#111214);--ink:light-dark(#111214,#f2f2f3);--muted:light-dark(#5f6368,#a5a8ad);--line:light-dark(#e4e5e7,#2b2d31);--soft:light-dark(#f5f6f7,#1a1c1f);--after:light-dark(#1d4ed8,#7aa2ff);--before:light-dark(#9aa0a6,#6b7077);--bad:light-dark(#b42318,#ff8a80);--good:light-dark(#067647,#6ee7a8)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{background:var(--bg);color:var(--ink);font:16px/1.55 Inter,system-ui,sans-serif;overflow-x:clip;margin:0}
.band{padding-block:clamp(24px,4vw,48px);padding-left:max(5vw,16px,env(safe-area-inset-left,0px));padding-right:max(5vw,16px,env(safe-area-inset-right,0px))}
.wrap{max-width:1240px;margin:0 auto}
h1{font:700 clamp(30px,4.2vw,46px)/1.06 "Inter Tight",Inter,sans-serif;letter-spacing:-.02em;margin:0 0 12px;max-width:22ch}
h2{font:700 24px/1.2 "Inter Tight",Inter,sans-serif;margin:0 0 12px}
h3{font:600 20px/1.3 "Inter Tight",Inter,sans-serif;margin:0}
.lede{font-size:18px;color:var(--muted);max-width:68ch;margin:0}
.figs{display:grid;grid-template-columns:repeat(auto-fit,minmax(10em,1fr));gap:1px;background:var(--line);border:1px solid var(--line);border-radius:10px;overflow:hidden;margin-top:24px}
.fig{background:var(--bg);padding:16px 18px}
.fig b{display:block;font:700 clamp(26px,3vw,34px)/1.1 "Inter Tight",Inter,sans-serif;white-space:nowrap}
.fig span{color:var(--muted);font-size:14px}
.two{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:32px 48px;margin-top:36px}
.crit{display:grid;gap:14px}
.crow{display:grid;grid-template-columns:11em minmax(0,1fr) 6.5em;gap:12px;align-items:center;font-size:15px}
.track{position:relative;height:18px}
.track::before{content:"";position:absolute;inset:8px 0;background:var(--line);border-radius:2px}
.dot{position:absolute;top:3px;width:12px;height:12px;border-radius:50%;transform:translateX(-50%)}
.dot.a{background:var(--before)}.dot.b{background:var(--after)}
.link{position:absolute;top:8px;height:2px;background:var(--after)}
.nums{font-variant-numeric:tabular-nums;color:var(--muted);text-align:right;white-space:nowrap}
.legend{display:flex;gap:16px;font-size:14px;color:var(--muted);margin-top:6px}.legend i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;vertical-align:0}
ul.method{margin:0;padding-left:1.1em;color:var(--ink)}ul.method li{margin-bottom:6px}
.muted{color:var(--muted);font-weight:400}
.note{background:var(--soft);border-radius:10px;padding:14px 16px;font-size:15px;margin-top:20px}
.biz{border-top:1px solid var(--line);padding-top:28px;margin-top:28px}
.biz header{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px 16px;margin-bottom:14px}
.pill{font-size:13px;font-weight:600;padding:3px 10px;border-radius:999px;background:var(--soft);white-space:nowrap}
.pill.b{color:var(--after)}.pill.a{color:var(--ink)}
.pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px}
.arm{margin:0}
.arm figcaption{font-size:14px;margin-bottom:6px}
.arm.B figcaption b{color:var(--after)}
.arm img{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:6px}
.meta{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:14px;color:var(--muted);margin-top:8px}.meta b{color:var(--ink)}
.issues{margin:6px 0 0;padding-left:1.1em;font-size:13px;color:var(--bad)}
.issues code{font-size:12px}
.ok{font-size:13px;color:var(--good);margin:6px 0 0}
blockquote{margin:14px 0 0;font-size:15px;max-width:90ch}
details{margin-top:10px}summary{cursor:pointer;font-size:14px;font-weight:500}
.pair.small{margin-top:12px;align-items:start}
.mob{max-width:260px}.mob img,.full{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:6px;margin-bottom:12px}
.full{max-width:520px}
@media(max-width:760px){.two,.pair{grid-template-columns:minmax(0,1fr)}.crow{grid-template-columns:8.5em minmax(0,1fr) 5.5em;font-size:14px}}
</style>

<header class="band">
  <div class="wrap">
    <h1>The design playbook won all 8 blind comparisons</h1>
    <p class="lede">Same eight fictional businesses, same model (Claude Opus 5.5), same renderer. <b>Before</b> uses the current prompts; <b>After</b> uses the design playbook v1.1 (guidelines, industry playbooks and code-enforced rules). An AI judge scored both home pages blind, in random order.</p>
    <div class="figs">
      <div class="fig"><b>${s2.prefB} of ${s2.n}</b><span>businesses where the judge preferred After</span></div>
      <div class="fig"><b>${s2.B.toFixed(1)} vs ${s2.A.toFixed(1)}</b><span>average judge score out of 25</span></div>
      <div class="fig"><b>${s2.phB} vs ${s2.phA}</b><span>visible "[Add …]" placeholders</span></div>
      <div class="fig"><b>${s2.lintB.toFixed(0)} vs ${s2.lintA.toFixed(0)}</b><span>guideline checks passed (%)</span></div>
      <div class="fig"><b>US$${(s1.cost + s2.cost).toFixed(2)}</b><span>total AI cost, both rounds</span></div>
    </div>
    <div class="two">
      <div>
        <h2>After scores higher on every criterion</h2>
        <div class="crit" role="list">
          ${K.map((k) => { const a = per[k].A, b = per[k].B, lo = Math.min(a, b), hi = Math.max(a, b); const x = (v) => ((v - 1) / 4) * 100; return `<div class="crow" role="listitem"><span>${KL[k]}</span><span class="track" aria-label="${KL[k]}: before ${a.toFixed(2)}, after ${b.toFixed(2)} out of 5"><span class="link" style="left:${x(lo)}%;width:${x(hi) - x(lo)}%"></span><span class="dot a" style="left:${x(a)}%"></span><span class="dot b" style="left:${x(b)}%"></span></span><span class="nums">${a.toFixed(2)} → ${b.toFixed(2)}</span></div>`; }).join("")}
        </div>
        <div class="legend"><span><i style="background:var(--before)"></i>Before</span><span><i style="background:var(--after)"></i>After</span><span>Scale 1–5, average of 8</span></div>
        <div class="note" style="margin-top:28px"><b>Round 1 (playbook v1.0)</b> won ${s1.prefB} of ${s1.n}, but its sites had ${r1Placeholders("B")} visible placeholders against ${r1Placeholders("A")} for Before. Suggested FAQ topics the data couldn't answer were the cause. Version 1.1 added a "write only what the data supports" rule, two new lint checks and a heading hyphenation fix, then everything was re-run.</div>
      </div>
      <div>
        <h2>How this was measured</h2>
        <ul class="method">
          <li>8 fictional businesses, one per industry playbook. English only, single page.</li>
          <li>Each version generated three concepts, then the content for concept 1. Each site was rendered and screenshotted at 1440 px and 390 px.</li>
          <li>The judge saw both first screens (desktop and mobile) and the full page text, labelled Site 1 and Site 2 in an order that varied by business. It was not told which version was which.</li>
          <li>The lint is our own guideline check (no AI). It measures adherence to the new rules, so it favours After by design. The judge is the independent measure.</li>
        </ul>

        <div class="note"><b>Limits.</b> One sample per business and an AI judge from the same model family, so treat this as a strong signal, not proof. Credibility barely moved (${per.credibility.A.toFixed(2)} → ${per.credibility.B.toFixed(2)}) and retail was a near tie. Before also uses the new wire format and renderer, so it already gets numbered process steps.</div>
      </div>
    </div>
  </div>
</header>

<main class="band" style="padding-top:0">
  <div class="wrap">
    <h2>All eight, side by side</h2>
    <p class="muted" style="margin:0">Desktop first screen shown; open each row for mobile and the full page. Lint issues are listed under each version.</p>
    ${businessHtml}
    <p class="muted" style="margin-top:32px;font-size:14px">All businesses are fictional. Illustrations are SiteForge's generated placeholders, the same in both versions. Source: tests/e2e/design-eval in the SiteForge repository.</p>
  </div>
</main>`;
writeFileSync(`${REP}index.html`, html);
console.log(`${REP}index.html`, rows.length, "businesses", `cost ${(s1.cost + s2.cost).toFixed(2)}`);
