import type { ConceptBrief } from "@siteforge/contracts";
import { effectivePalette, mix, esc } from "@siteforge/renderer";

/**
 * Deterministic abstract illustrations in brand colours, used when the customer has no photos and AI image
 * generation is unavailable. Labelled as illustrations (not photos) in asset metadata and alt text.
 */
export function illustrationSvg(brief: ConceptBrief, seed: number, w = 1200, h = 900): string {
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
