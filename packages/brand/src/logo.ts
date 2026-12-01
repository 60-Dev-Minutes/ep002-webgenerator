import type { ConceptBrief } from "@siteforge/contracts";
import type { FontSet } from "./text-path.js";

/**
 * Deterministic vector logos: approved geometric marks + wordmark converted to outline paths.
 * Geometry is computed once; colour variants (primary, monochrome, light, dark) only change fills.
 * Every part is plain path data, so the same geometry renders to SVG, PNG (via SVG) and PDF.
 */
export type PartRole = "mark" | "markFg" | "text";
export interface LogoGeometry {
  w: number;
  h: number;
  parts: { d: string; role: PartRole }[];
}
export interface LogoColors {
  mark: string;
  markFg: string;
  text: string;
  background: string | null;
}

const LS = { tight: -0.02, normal: 0, wide: 0.08 } as const;
const f = (n: number) => n.toFixed(2);

function rectPath(x: number, y: number, w: number, h: number, r: number) {
  if (r <= 0) return `M${f(x)} ${f(y)}H${f(x + w)}V${f(y + h)}H${f(x)}Z`;
  return `M${f(x + r)} ${f(y)}H${f(x + w - r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + w)} ${f(y + r)}V${f(y + h - r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + w - r)} ${f(y + h)}H${f(x + r)}A${f(r)} ${f(r)} 0 0 1 ${f(x)} ${f(y + h - r)}V${f(y + r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + r)} ${f(y)}Z`;
}
function circlePath(cx: number, cy: number, r: number) {
  return `M${f(cx - r)} ${f(cy)}A${f(r)} ${f(r)} 0 1 0 ${f(cx + r)} ${f(cy)}A${f(r)} ${f(r)} 0 1 0 ${f(cx - r)} ${f(cy)}Z`;
}

async function markParts(brief: ConceptBrief, fonts: FontSet, ox: number, oy: number, s: number, initial: string): Promise<{ d: string; role: PartRole }[]> {
  const letter = async (size: number, role: PartRole) => {
    const probe = await fonts.textToPath(brief.theme.fonts.heading, initial, size);
    const tp = await fonts.textToPath(brief.theme.fonts.heading, initial, size, { x: ox + (s - probe.width) / 2, baseline: oy + s / 2 + size * 0.35 });
    return { d: tp.d, role };
  };
  switch (brief.logoConcept.mark) {
    case "circle": return [{ d: circlePath(ox + s / 2, oy + s / 2, s / 2), role: "mark" }, await letter(s * 0.55, "markFg")];
    case "square": return [{ d: rectPath(ox, oy, s, s, s * 0.16), role: "mark" }, await letter(s * 0.55, "markFg")];
    case "diamond": return [{ d: `M${f(ox + s / 2)} ${f(oy)}L${f(ox + s)} ${f(oy + s / 2)}L${f(ox + s / 2)} ${f(oy + s)}L${f(ox)} ${f(oy + s / 2)}Z`, role: "mark" }];
    case "arc": {
      const t = s * 0.16;
      return [{ d: `M${f(ox)} ${f(oy + s)}A${f(s / 2)} ${f(s / 2)} 0 0 1 ${f(ox + s)} ${f(oy + s)}H${f(ox + s - t)}A${f(s / 2 - t)} ${f(s / 2 - t)} 0 0 0 ${f(ox + t)} ${f(oy + s)}Z`, role: "mark" }];
    }
    case "leaf": return [{ d: `M${f(ox + s * 0.1)} ${f(oy + s * 0.9)}C${f(ox + s * 0.1)} ${f(oy + s * 0.2)} ${f(ox + s * 0.6)} ${f(oy)} ${f(ox + s)} ${f(oy)}C${f(ox + s)} ${f(oy + s * 0.5)} ${f(ox + s * 0.7)} ${f(oy + s * 0.9)} ${f(ox + s * 0.1)} ${f(oy + s * 0.9)}Z`, role: "mark" }];
    case "spark": return [{ d: `M${f(ox + s / 2)} ${f(oy)}L${f(ox + s * 0.62)} ${f(oy + s * 0.38)}L${f(ox + s)} ${f(oy + s / 2)}L${f(ox + s * 0.62)} ${f(oy + s * 0.62)}L${f(ox + s / 2)} ${f(oy + s)}L${f(ox + s * 0.38)} ${f(oy + s * 0.62)}L${f(ox)} ${f(oy + s / 2)}L${f(ox + s * 0.38)} ${f(oy + s * 0.38)}Z`, role: "mark" }];
    case "monogram":
    case "wordmark-only":
      return [await letter(s * 0.95, "mark")];
  }
}

export interface LogoSet {
  horizontal: LogoGeometry;
  stacked: LogoGeometry;
  mark: LogoGeometry;
  missingGlyphs: string[];
}

export async function buildLogos(brief: ConceptBrief, businessName: string, fonts: FontSet): Promise<LogoSet> {
  const raw = businessName.trim();
  const c = brief.logoConcept.wordmarkCase;
  const name = c === "upper" ? raw.toUpperCase() : c === "lower" ? raw.toLowerCase() : raw;
  const initial = [...raw][0]?.toUpperCase() ?? "S";
  const ls = LS[brief.logoConcept.letterSpacing];
  const hasMark = brief.logoConcept.mark !== "wordmark-only";
  const pad = 24;

  // Horizontal (primary)
  const size = 96;
  const markS = hasMark ? size * 1.1 : 0;
  const gap = hasMark ? size * 0.35 : 0;
  const hH = pad * 2 + Math.max(markS, size * 1.25);
  const hText = await fonts.textToPath(brief.theme.fonts.heading, name, size, { x: pad + markS + gap, baseline: hH / 2 + size * 0.34, letterSpacingEm: ls });
  const horizontal: LogoGeometry = {
    w: pad * 2 + markS + gap + hText.width,
    h: hH,
    parts: [...(hasMark ? await markParts(brief, fonts, pad, (hH - markS) / 2, markS, initial) : []), { d: hText.d, role: "text" }],
  };

  // Stacked (secondary)
  const sSize = 80;
  const sMark = hasMark ? 200 : 0;
  const probe = await fonts.textToPath(brief.theme.fonts.heading, name, sSize, { letterSpacingEm: ls });
  const sW = Math.max(sMark, probe.width) + pad * 2;
  const sGap = hasMark ? 40 : 0;
  const sText = await fonts.textToPath(brief.theme.fonts.heading, name, sSize, { x: (sW - probe.width) / 2, baseline: pad + sMark + sGap + sSize * 0.8, letterSpacingEm: ls });
  const stacked: LogoGeometry = {
    w: sW,
    h: pad * 2 + sMark + sGap + sSize * 1.1,
    parts: [...(hasMark ? await markParts(brief, fonts, (sW - sMark) / 2, pad, sMark, initial) : []), { d: sText.d, role: "text" }],
  };

  // Mark only (square, used for favicon and social avatar)
  const m = 512;
  const markBrief = hasMark ? brief : { ...brief, logoConcept: { ...brief.logoConcept, mark: "monogram" as const } };
  const mark: LogoGeometry = { w: m, h: m, parts: await markParts(markBrief, fonts, m * 0.1, m * 0.1, m * 0.8, initial) };

  return { horizontal, stacked, mark, missingGlyphs: hText.missing };
}

export function colorize(g: LogoGeometry, c: LogoColors): { d: string; fill: string }[] {
  return g.parts.map((p) => ({ d: p.d, fill: p.role === "mark" ? c.mark : p.role === "markFg" ? c.markFg : c.text }));
}

export function logoSvg(g: LogoGeometry, c: LogoColors, opts: { width?: number; height?: number; padTo?: { w: number; h: number } } = {}): string {
  const w = opts.padTo?.w ?? g.w;
  const h = opts.padTo?.h ?? g.h;
  const dx = (w - g.w) / 2, dy = (h - g.h) / 2;
  const body = colorize(g, c).map((p) => `<path d="${p.d}" fill="${p.fill}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(w)} ${f(h)}" width="${Math.round(opts.width ?? w)}" height="${Math.round(opts.height ?? (opts.width ? (opts.width * h) / w : h))}">${c.background ? `<rect width="${f(w)}" height="${f(h)}" fill="${c.background}"/>` : ""}${dx || dy ? `<g transform="translate(${f(dx)} ${f(dy)})">${body}</g>` : body}</svg>`;
}
