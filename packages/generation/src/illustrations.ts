import type { ConceptBrief } from "@siteforge/contracts";
import { effectivePalette, mix, esc } from "@siteforge/renderer";

/**
 * Deterministic abstract illustrations in brand colours, used when the customer has no photos and AI image
 * generation is unavailable. Labelled as illustrations (not photos) in asset metadata and alt text.
 */
export type IllustrationMotif = "abstract" | "architecture";

/** Pick a motif from the business description (deterministic keyword match). */
export function motifFor(text: string): IllustrationMotif {
  return /\b(build|builder|construct|renovat|architect|carpent|roof|plumb|electric|joiner|landscap|home|house|property|engineer|concrete|deck)/i.test(text) ? "architecture" : "abstract";
}

/** Simple building skyline with windows, a crane and a ground line, in brand colours. */
function architectureSvg(brief: ConceptBrief, seed: number, w: number, h: number): string {
  const p = effectivePalette(brief.theme);
  const rnd = mulberry32(seed * 7919 + 17);
  const ground = h * 0.86;
  const sky = mix(p.surface, p.primary, 0.08);
  const parts: string[] = [`<rect width="${w}" height="${h}" fill="${esc(sky)}"/>`];
  parts.push(`<circle cx="${(w * (0.72 + rnd() * 0.15)).toFixed(0)}" cy="${(h * 0.2).toFixed(0)}" r="${(h * 0.09).toFixed(0)}" fill="${esc(mix(p.accent, "#FFFFFF", 0.35))}"/>`);
  // back row (lighter) and front row of buildings
  for (const [row, shade, minH, maxH] of [[0, 0.55, 0.25, 0.45], [1, 0, 0.3, 0.6]] as const) {
    let x = -rnd() * 40;
    while (x < w) {
      const bw = w * (0.08 + rnd() * 0.1);
      const bh = h * (minH + rnd() * (maxH - minH));
      const fill = row === 0 ? mix(p.secondary, sky, shade) : rnd() > 0.5 ? p.primary : p.secondary;
      const top = ground - bh;
      parts.push(`<rect x="${x.toFixed(0)}" y="${top.toFixed(0)}" width="${bw.toFixed(0)}" height="${bh.toFixed(0)}" fill="${esc(fill)}"/>`);
      if (row === 1) {
        const win = mix(fill, "#FFFFFF", 0.55);
        for (let wy = top + 16; wy < ground - 24; wy += 26) for (let wx = x + 12; wx < x + bw - 16; wx += 22) if (rnd() > 0.25) parts.push(`<rect x="${wx.toFixed(0)}" y="${wy.toFixed(0)}" width="10" height="14" fill="${esc(win)}"/>`);
        if (rnd() > 0.6) parts.push(`<polygon points="${x.toFixed(0)},${top.toFixed(0)} ${(x + bw / 2).toFixed(0)},${(top - bw * 0.35).toFixed(0)} ${(x + bw).toFixed(0)},${top.toFixed(0)}" fill="${esc(fill)}"/>`);
      }
      x += bw + (row === 0 ? 6 : 14 + rnd() * 20);
    }
  }
  // tower crane
  const cx = w * (0.15 + rnd() * 0.2), ct = h * 0.12, arm = w * 0.38;
  const steel = mix(p.accent, "#000000", 0.1);
  parts.push(`<rect x="${cx.toFixed(0)}" y="${ct.toFixed(0)}" width="14" height="${(ground - ct).toFixed(0)}" fill="${esc(steel)}"/>`);
  parts.push(`<rect x="${(cx - arm * 0.25).toFixed(0)}" y="${ct.toFixed(0)}" width="${arm.toFixed(0)}" height="12" fill="${esc(steel)}"/>`);
  parts.push(`<line x1="${(cx + arm * 0.6).toFixed(0)}" y1="${(ct + 12).toFixed(0)}" x2="${(cx + arm * 0.6).toFixed(0)}" y2="${(ct + h * 0.28).toFixed(0)}" stroke="${esc(steel)}" stroke-width="3"/>`);
  parts.push(`<rect x="${(cx + arm * 0.6 - 18).toFixed(0)}" y="${(ct + h * 0.28).toFixed(0)}" width="36" height="22" fill="${esc(p.primary)}"/>`);
  parts.push(`<rect y="${ground.toFixed(0)}" width="${w}" height="${(h - ground).toFixed(0)}" fill="${esc(mix(p.text, sky, 0.75))}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${parts.join("")}</svg>`;
}

export function illustrationSvg(brief: ConceptBrief, seed: number, w = 1200, h = 900, motif: IllustrationMotif = "abstract"): string {
  if (motif === "architecture") return architectureSvg(brief, seed, w, h);
  const p = effectivePalette(brief.theme);
  const rnd = mulberry32(seed * 9973 + brief.name.length * 31);
  const shapes: string[] = [];
  const palette = [p.primary, p.secondary, p.accent, mix(p.primary, "#FFFFFF", 0.45), mix(p.accent, "#FFFFFF", 0.35)];
  const angular = brief.family === "bold-service" || brief.family === "minimal";
  for (let i = 0; i < 7; i++) {
    const c = palette[Math.floor(rnd() * palette.length)]!;
    const x = rnd() * w, y = rnd() * h, s = (0.15 + rnd() * 0.35) * Math.min(w, h);
    const op = (0.55 + rnd() * 0.45).toFixed(2);
    if (angular || rnd() > 0.6) shapes.push(`<rect x="${(x - s / 2).toFixed(0)}" y="${(y - s / 2).toFixed(0)}" width="${s.toFixed(0)}" height="${(s * (0.5 + rnd())).toFixed(0)}" fill="${esc(c)}" opacity="${op}" transform="rotate(${(rnd() * 40 - 20).toFixed(1)} ${x.toFixed(0)} ${y.toFixed(0)})"/>`);
    else shapes.push(`<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(s / 2).toFixed(0)}" fill="${esc(c)}" opacity="${op}"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${esc(mix(p.surface, p.primary, 0.1))}"/>${shapes.join("")}</svg>`;
}

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
