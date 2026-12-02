#!/usr/bin/env node
/** Composes the recorded promo into a 1920×1080 H.264 MP4. Usage: node compose-promo.mjs <workdir> */
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const W = process.argv[2];
const OUT = `${W}/video`;
const { videoPath, mobilePath, marks } = JSON.parse(readFileSync(`${OUT}/manifest.json`, "utf8"));
const at = (n) => marks.find((m) => m.name === n).t;
const dur = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim());
const mainDur = dur(videoPath), mobDur = dur(mobilePath);
const split = at("end") + (mainDur - at("done")) * 0.5; // marks are wall-clock; video may start slightly later
const PHONE = { x: 1180, y: 70, w: 435, h: 942 }; // screen area for the 390×844 recording (scaled ×1.115)

// Background for the mobile segment: caption + phone bezel.
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.setContent(`<!doctype html><html><head><style>
body{margin:0;width:1920px;height:1080px;background:radial-gradient(1200px 700px at 80% 0%,#3f2a12,#0b0b0c 62%);font-family:-apple-system,"Helvetica Neue",Arial,sans-serif;color:#fff;overflow:hidden}
.t{position:absolute;left:170px;top:360px;width:860px}.t h2{font-size:72px;line-height:1.05;margin:0 0 24px;letter-spacing:-.02em}.t p{font-size:32px;color:#d4d4d8;margin:0 0 14px}
.t .k{color:#facc15;font-size:26px;margin-top:30px}
.phone{position:absolute;left:${PHONE.x - 22}px;top:${PHONE.y - 22}px;width:${PHONE.w + 44}px;height:${PHONE.h + 44}px;border-radius:64px;background:#1c1c1e;box-shadow:0 40px 90px rgba(0,0,0,.6),inset 0 0 0 3px #3a3a3c}
.screen{position:absolute;left:22px;top:22px;width:${PHONE.w}px;height:${PHONE.h}px;border-radius:44px;background:#000}</style></head>
<body><div class="t"><h2>Mobile-ready out of the box</h2><p>Every generated site is responsive, accessible (WCAG 2.2 AA checks) and fast: Lighthouse mobile performance and accessibility 100.</p><div class="k">Harbourline Builders · fictional business · AI example images</div></div><div class="phone"><div class="screen"></div></div></body></html>`);
await p.screenshot({ path: `${OUT}/bg-mobile.png` });
await b.close();

const FADE = 0.6;
const filter = [
  `[0:v]fps=30,trim=0:${split},setpts=PTS-STARTPTS,scale=1728:1080,pad=1920:1080:96:0:color=0x0b0b0c,format=yuv420p,settb=AVTB[a]`,
  `[0:v]fps=30,trim=${split},setpts=PTS-STARTPTS,scale=1728:1080,pad=1920:1080:96:0:color=0x0b0b0c,format=yuv420p,settb=AVTB[c]`,
  `[1:v]fps=30,scale=${PHONE.w}:${PHONE.h},setpts=PTS-STARTPTS[ph]`,
  `[2:v]loop=-1:1,fps=30,trim=0:${mobDur},setpts=PTS-STARTPTS[bg]`,
  `[bg][ph]overlay=${PHONE.x}:${PHONE.y}:shortest=1,format=yuv420p,settb=AVTB[m]`,
  `[a][m]xfade=transition=fade:duration=${FADE}:offset=${(split - FADE).toFixed(3)}[am]`,
  `[am][c]xfade=transition=fade:duration=${FADE}:offset=${(split + mobDur - 2 * FADE).toFixed(3)},format=yuv420p[v]`,
].join(";");
execFileSync("ffmpeg", ["-y", "-v", "error", "-i", videoPath, "-i", mobilePath, "-i", `${OUT}/bg-mobile.png`, "-filter_complex", filter, "-map", "[v]", "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-r", "30", `${OUT}/siteforge-promo-harbourline.mp4`], { stdio: "inherit" });
console.log(`${OUT}/siteforge-promo-harbourline.mp4`, (dur(`${OUT}/siteforge-promo-harbourline.mp4`)).toFixed(1) + "s");
