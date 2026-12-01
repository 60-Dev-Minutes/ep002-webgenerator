import * as opentype from "opentype.js";
import type { FontKey } from "@siteforge/contracts";

/**
 * Converts text to SVG path data using bundled OFL fonts (700 weight, latin + latin-ext subsets).
 * This makes wordmarks genuine vectors with no font dependency. Characters missing from both subsets
 * (e.g. non-Latin scripts) are reported so the caller can flag the limitation, never silently dropped.
 */
/** Serialize an opentype path translated by dx (opentype's own offsetting produced NaN for some glyphs). */
function shiftedPath(path: opentype.Path, dx: number): string {
  const n = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? "NaN" : (Math.round(v * 100) / 100).toString());
  let out = "";
  for (const c of path.commands as Array<{ type: string; x?: number; y?: number; x1?: number; y1?: number; x2?: number; y2?: number }>) {
    if (c.type === "M" || c.type === "L") out += `${c.type}${n(c.x! + dx)} ${n(c.y)}`;
    else if (c.type === "Q") out += `Q${n(c.x1! + dx)} ${n(c.y1)} ${n(c.x! + dx)} ${n(c.y)}`;
    else if (c.type === "C") out += `C${n(c.x1! + dx)} ${n(c.y1)} ${n(c.x2! + dx)} ${n(c.y2)} ${n(c.x! + dx)} ${n(c.y)}`;
    else if (c.type === "Z") out += "Z";
  }
  return out;
}

export type FontLoader = (file: string) => Promise<ArrayBuffer>;

export const brandFontFiles = (key: FontKey) => [`${key}-latin-700.woff`, `${key}-latin-ext-700.woff`];

export class FontSet {
  private cache = new Map<FontKey, opentype.Font[]>();
  constructor(private readonly load: FontLoader) {}

  async fonts(key: FontKey): Promise<opentype.Font[]> {
    const hit = this.cache.get(key);
    if (hit) return hit;
    const fonts = await Promise.all(brandFontFiles(key).map(async (f) => opentype.parse(await this.load(f))));
    this.cache.set(key, fonts);
    return fonts;
  }

  async textToPath(key: FontKey, text: string, size: number, opts: { x?: number; baseline?: number; letterSpacingEm?: number } = {}): Promise<{ d: string; width: number; missing: string[]; ascent: number }> {
    const fonts = await this.fonts(key);
    const primary = fonts[0]!;
    const scale = size / primary.unitsPerEm;
    let x = opts.x ?? 0;
    const y = opts.baseline ?? size;
    const parts: string[] = [];
    const missing: string[] = [];
    const chars = [...text.normalize("NFC")];
    const finite = (d: string) => !/NaN|Infinity/.test(d);
    const glyphFor = (ch: string) => {
      for (const f of fonts) {
        const g = f.charToGlyph(ch);
        if (g.index !== 0) return { font: f, glyph: g };
      }
      return null;
    };
    const draw = (ch: string): { d: string; adv: number } | null => {
      const hit = glyphFor(ch);
      if (!hit) return null;
      const s = size / hit.font.unitsPerEm;
      const d = shiftedPath(hit.glyph.getPath(0, y, size), x);
      if (!finite(d)) return null;
      const adv = Number.isFinite(hit.glyph.advanceWidth) ? hit.glyph.advanceWidth! * s : size * 0.5;
      return { d, adv };
    };
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i]!;
      let out = draw(ch);
      if (!out) {
        // Composite glyphs in subset files can reference components that live in the other subset:
        // fall back to base letter + combining marks (NFD), which both subsets cover.
        const [base, ...marks] = [...ch.normalize("NFD")];
        const b = base && base !== ch ? draw(base) : null;
        if (b) {
          const markParts: string[] = [];
          const startX = x;
          for (const m of marks) {
            x = startX + b.adv; // zero-advance combining marks are drawn left of their origin
            const md = draw(m);
            x = startX;
            if (md) markParts.push(md.d);
          }
          out = { d: b.d + markParts.join(""), adv: b.adv };
        }
      }
      if (!out) {
        if (ch.trim()) missing.push(ch);
        x += size * 0.3;
        continue;
      }
      parts.push(out.d);
      x += out.adv;
      const next = chars[i + 1];
      const cur = glyphFor(ch), nxt = next ? glyphFor(next) : null;
      if (cur && nxt && cur.font === nxt.font) {
        const kern = cur.font.getKerningValue(cur.glyph, nxt.glyph);
        if (Number.isFinite(kern)) x += kern * (size / cur.font.unitsPerEm);
      }
      if (i < chars.length - 1) x += (opts.letterSpacingEm ?? 0) * size;
    }
    const d = parts.join("");
    if (/NaN|Infinity/.test(d)) throw new Error(`Non-finite glyph geometry for "${text}"`);
    return { d, width: x - (opts.x ?? 0), missing: [...new Set(missing)], ascent: primary.ascender * scale };
  }
}
