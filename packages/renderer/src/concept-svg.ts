import type { ConceptBrief, Theme } from "@siteforge/contracts";
import { esc } from "./escape.js";
import { fontStack } from "./fonts.js";
import { effectivePalette } from "./css.js";
import { mix } from "./color.js";

/**
 * Deterministic static concept mockups (desktop + mobile SVG), built from the same theme tokens and
 * template family as the eventual site. This is a graphical concept, not a deployed website.
 */
export interface ConceptMockupInput {
  brief: ConceptBrief;
  businessName: string;
  services: string[];
  ctaLabel: string;
  /** e.g. "Concept 2 of 3". Rendered as a corner label. */
  label: string;
}

function wrap(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > maxChars && cur) {
      lines.push(cur);
      cur = w;
      if (lines.length === maxLines) break;
    } else cur = (cur + " " + w).trim();
  }
  if (lines.length < maxLines && cur) lines.push(cur);
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) lines[maxLines - 1] = lines[maxLines - 1]!.replace(/.{0,2}$/, "…");
  return lines;
}

const r = (theme: Theme) => ({ none: 0, sm: 4, md: 10, lg: 18, pill: 22 })[theme.radius];

function textBlock(lines: string[], x: number, y: number, size: number, lh: number, attrs: string, anchor: "start" | "middle" = "start"): string {
  return lines.map((l, i) => `<text x="${x}" y="${y + i * lh}" font-size="${size}" text-anchor="${anchor}" ${attrs}>${esc(l)}</text>`).join("");
}

function imagery(theme: Theme, x: number, y: number, w: number, h: number, seed: number, family: string): string {
  const p = effectivePalette(theme);
  const rad = r(theme);
  const c1 = p.secondary, c2 = p.accent, c3 = mix(p.primary, "#FFFFFF", 0.35);
  const cx = (f: number) => x + w * f;
  const cy = (f: number) => y + h * f;
  const shapes =
    family === "minimal" || family === "editorial"
      ? `<rect x="${cx(0.08)}" y="${cy(0.1)}" width="${w * 0.5}" height="${h * 0.8}" fill="${c3}"/><circle cx="${cx(0.7)}" cy="${cy(0.45)}" r="${h * 0.28}" fill="${c2}" opacity=".85"/><rect x="${cx(0.55)}" y="${cy(0.7)}" width="${w * 0.35}" height="${h * 0.08}" fill="${c1}"/>`
      : family === "bold-service"
        ? `<polygon points="${cx(0)},${cy(1)} ${cx(0.6)},${cy(0)} ${cx(1)},${cy(0)} ${cx(1)},${cy(1)}" fill="${c2}"/><circle cx="${cx(0.3)}" cy="${cy(0.35)}" r="${h * 0.22}" fill="${c3}"/>`
        : `<circle cx="${cx(0.35 + (seed % 3) * 0.1)}" cy="${cy(0.4)}" r="${h * 0.36}" fill="${c3}"/><circle cx="${cx(0.72)}" cy="${cy(0.65)}" r="${h * 0.25}" fill="${c2}" opacity=".9"/><rect x="${cx(0.12)}" y="${cy(0.68)}" width="${w * 0.34}" height="${h * 0.18}" rx="${rad}" fill="${c1}" opacity=".9"/>`;
  return `<g><clipPath id="clip${seed}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rad}"/></clipPath><g clip-path="url(#clip${seed})"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${mix(p.surface, p.primary, 0.12)}"/>${shapes}</g></g>`;
}

function logoMark(brief: ConceptBrief, x: number, y: number, size: number, color: string, bg: string, name: string): string {
  const letter = esc([...name.trim()][0]?.toUpperCase() ?? "S");
  const s = size;
  switch (brief.logoConcept.mark) {
    case "circle": return `<circle cx="${x + s / 2}" cy="${y + s / 2}" r="${s / 2}" fill="${color}"/><text x="${x + s / 2}" y="${y + s * 0.68}" font-size="${s * 0.5}" text-anchor="middle" fill="${bg}" font-weight="700">${letter}</text>`;
    case "square": return `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${s * 0.18}" fill="${color}"/><text x="${x + s / 2}" y="${y + s * 0.68}" font-size="${s * 0.5}" text-anchor="middle" fill="${bg}" font-weight="700">${letter}</text>`;
    case "diamond": return `<rect x="${x + s * 0.15}" y="${y + s * 0.15}" width="${s * 0.7}" height="${s * 0.7}" fill="${color}" transform="rotate(45 ${x + s / 2} ${y + s / 2})"/>`;
    case "arc": return `<path d="M${x} ${y + s} A ${s / 2} ${s / 2} 0 0 1 ${x + s} ${y + s}" fill="none" stroke="${color}" stroke-width="${s * 0.18}"/>`;
    case "leaf": return `<path d="M${x + s * 0.1} ${y + s * 0.9} C ${x + s * 0.1} ${y + s * 0.2} ${x + s * 0.6} ${y} ${x + s} ${y} C ${x + s} ${y + s * 0.5} ${x + s * 0.7} ${y + s * 0.9} ${x + s * 0.1} ${y + s * 0.9} Z" fill="${color}"/>`;
    case "spark": return `<path d="M${x + s / 2} ${y} L ${x + s * 0.62} ${y + s * 0.38} L ${x + s} ${y + s / 2} L ${x + s * 0.62} ${y + s * 0.62} L ${x + s / 2} ${y + s} L ${x + s * 0.38} ${y + s * 0.62} L ${x} ${y + s / 2} L ${x + s * 0.38} ${y + s * 0.38} Z" fill="${color}"/>`;
    case "monogram": return `<text x="${x + s / 2}" y="${y + s * 0.8}" font-size="${s * 0.95}" text-anchor="middle" fill="${color}" font-weight="700">${letter}</text>`;
    default: return "";
  }
}

function wordmark(brief: ConceptBrief, name: string): string {
  const c = brief.logoConcept.wordmarkCase;
  return c === "upper" ? name.toUpperCase() : c === "lower" ? name.toLowerCase() : name;
}

export function renderConceptSvg(input: ConceptMockupInput, viewport: "desktop" | "mobile"): string {
  const { brief } = input;
  const t = brief.theme;
  const p = effectivePalette(t);
  const W = viewport === "desktop" ? 1440 : 390;
  const pad = viewport === "desktop" ? 96 : 24;
  const hf = `font-family='${fontStack(t.fonts.heading).replace(/"/g, "")}'`;
  const bf = `font-family='${fontStack(t.fonts.body).replace(/"/g, "")}'`;
  const rad = r(t);
  const ls = brief.logoConcept.letterSpacing === "wide" ? "letter-spacing='3'" : brief.logoConcept.letterSpacing === "tight" ? "letter-spacing='-1'" : "";
  const parts: string[] = [];
  let y = 0;

  // Demo label + header
  parts.push(`<rect width="${W}" height="36" fill="#1F2937"/><text x="${W / 2}" y="23" font-size="13" text-anchor="middle" fill="#F9FAFB" ${bf}>${esc(input.label)} · static concept mockup, not a live website</text>`);
  y = 36;
  const headerH = viewport === "desktop" ? 84 : 64;
  const heroDark = t.heroLayout === "full-bleed" || brief.family === "bold-service" || brief.family === "premium-portfolio";
  const heroBg = t.heroLayout === "full-bleed" ? p.primary : brief.family === "bold-service" ? p.secondary : p.background;
  const heroFg = t.heroLayout === "full-bleed" ? p.onPrimary : brief.family === "bold-service" ? p.onSecondary : p.text;
  const headerBg = t.headerStyle === "transparent" && heroDark ? heroBg : p.background;
  const headerFg = t.headerStyle === "transparent" && heroDark ? heroFg : p.text;
  parts.push(`<rect y="${y}" width="${W}" height="${headerH}" fill="${headerBg}"/>`);
  const mark = brief.logoConcept.mark !== "wordmark-only";
  const logoSize = viewport === "desktop" ? 34 : 28;
  const centered = t.headerStyle === "centered" && viewport === "desktop";
  const lx = centered ? W / 2 - 120 : pad;
  if (mark) parts.push(logoMark(brief, lx, y + (headerH - logoSize) / 2, logoSize, p.primary, p.onPrimary, input.businessName));
  parts.push(`<text x="${lx + (mark ? logoSize + 12 : 0)}" y="${y + headerH / 2 + 8}" font-size="${viewport === "desktop" ? 24 : 19}" font-weight="700" fill="${headerFg}" ${hf} ${ls}>${esc(wordmark(brief, input.businessName).slice(0, 28))}</text>`);
  if (viewport === "desktop") {
    const navItems = ["Services", "About", "Pricing", "Contact"];
    navItems.forEach((n, i) => parts.push(`<text x="${W - pad - (navItems.length - 1 - i) * 120 - 60}" y="${y + headerH / 2 + 6}" font-size="16" fill="${headerFg}" ${bf} ${brief.family === "premium-portfolio" ? "letter-spacing='2'" : ""}>${brief.family === "premium-portfolio" ? n.toUpperCase() : n}</text>`));
  } else {
    parts.push(`<rect x="${W - pad - 44}" y="${y + 16}" width="44" height="32" rx="${Math.min(rad, 8)}" fill="none" stroke="${mix(headerBg, headerFg, 0.4)}"/>` + [0, 1, 2].map((i) => `<rect x="${W - pad - 34}" y="${y + 24 + i * 7}" width="24" height="2" fill="${headerFg}"/>`).join(""));
  }
  y += headerH;

  // Hero
  const heroH = viewport === "desktop" ? (t.heroLayout === "stacked" ? 860 : 620) : t.heroLayout === "split" || t.heroLayout === "stacked" ? 820 : 600;
  parts.push(`<rect y="${y}" width="${W}" height="${heroH}" fill="${heroBg}"/>`);
  if (brief.family === "product-showcase") parts.push(`<circle cx="${W * 0.75}" cy="${y}" r="${heroH * 0.7}" fill="${p.accent}" opacity=".18"/>`);
  const titleSize = viewport === "desktop" ? (brief.family === "editorial" ? 72 : 64) : 38;
  const headingText = brief.family === "bold-service" ? brief.heroHeadline.toUpperCase() : brief.heroHeadline;
  const split = t.heroLayout === "split" && viewport === "desktop";
  const centeredHero = t.heroLayout === "centered" || t.heroLayout === "full-bleed";
  const textW = split ? W * 0.5 - pad : W - pad * 2;
  const charsPerLine = Math.floor(textW / (titleSize * 0.52));
  const titleLines = wrap(headingText, charsPerLine, 3);
  const anchor = centeredHero ? "middle" : "start";
  const tx = centeredHero ? W / 2 : pad;
  let ty = y + (viewport === "desktop" ? 150 : 80);
  parts.push(`<text x="${tx}" y="${ty - titleSize * 0.9}" font-size="${viewport === "desktop" ? 14 : 12}" font-weight="700" letter-spacing="3" text-anchor="${anchor}" fill="${heroDark ? heroFg : p.accentOnBg}" ${bf}>${esc(brief.moodWords.slice(0, 3).join(" · ").toUpperCase())}</text>`);
  parts.push(textBlock(titleLines, tx, ty, titleSize, titleSize * 1.12, `fill="${heroFg}" font-weight="${brief.family === "premium-portfolio" ? 400 : 700}" ${hf}`, anchor));
  ty += titleLines.length * titleSize * 1.12 + 10;
  const subLines = wrap(brief.heroSubheading, Math.floor(textW / 10.5), 3);
  parts.push(textBlock(subLines, tx, ty, viewport === "desktop" ? 21 : 17, viewport === "desktop" ? 32 : 26, `fill="${heroDark ? heroFg : p.muted}" opacity="${heroDark ? 0.9 : 1}" ${bf}`, anchor));
  ty += subLines.length * 32 + 30;
  const btnW = Math.max(160, input.ctaLabel.length * 11 + 48);
  const bx = centeredHero ? W / 2 - btnW / 2 : pad;
  const btnRad = t.buttonStyle === "pill" ? 26 : rad;
  const btnFill = t.heroLayout === "full-bleed" ? p.onPrimary : brief.family === "bold-service" ? p.accent : p.primary;
  const btnText = t.heroLayout === "full-bleed" ? p.primary : brief.family === "bold-service" ? "#111111" : p.onPrimary;
  parts.push(t.buttonStyle === "outline"
    ? `<rect x="${bx}" y="${ty}" width="${btnW}" height="52" rx="${btnRad}" fill="none" stroke="${btnFill}" stroke-width="2"/><text x="${bx + btnW / 2}" y="${ty + 33}" font-size="17" font-weight="600" text-anchor="middle" fill="${heroDark ? heroFg : p.link}" ${bf}>${esc(input.ctaLabel)}</text>`
    : `<rect x="${bx}" y="${ty}" width="${btnW}" height="52" rx="${btnRad}" fill="${btnFill}"/><text x="${bx + btnW / 2}" y="${ty + 33}" font-size="17" font-weight="600" text-anchor="middle" fill="${btnText}" ${bf}>${esc(input.ctaLabel)}</text>`);
  ty += 52;
  if (split) parts.push(imagery(t, W * 0.54, y + 70, W * 0.46 - pad, heroH - 140, 1, brief.family));
  else if (t.heroLayout === "stacked" || viewport === "mobile") {
    const iy = ty + 48;
    const ih = y + heroH - iy - 40;
    if (ih > 120) parts.push(imagery(t, pad, iy, W - pad * 2, ih, 2, brief.family));
  }
  y += heroH;

  // Services
  const svcH = viewport === "desktop" ? 480 : 140 + Math.min(3, input.services.length) * 170;
  parts.push(`<rect y="${y}" width="${W}" height="${svcH}" fill="${p.surface}"/>`);
  parts.push(`<text x="${pad}" y="${y + (viewport === "desktop" ? 110 : 70)}" font-size="${viewport === "desktop" ? 44 : 30}" font-weight="700" fill="${p.surfaceText}" ${hf}>${brief.family === "bold-service" ? "WHAT WE DO" : "What we do"}</text>`);
  const svcs = (input.services.length ? input.services : ["Service one", "Service two", "Service three"]).slice(0, 3);
  svcs.forEach((name, i) => {
    const cols = viewport === "desktop" ? 3 : 1;
    const gap = 24;
    const cw = (W - pad * 2 - gap * (cols - 1)) / cols;
    const cx = pad + (viewport === "desktop" ? i * (cw + gap) : 0);
    const cy = y + (viewport === "desktop" ? 160 : 110 + i * 170);
    const ch = viewport === "desktop" ? 240 : 150;
    const cardFill = brief.family === "editorial" || brief.family === "minimal" ? "none" : p.background;
    const stroke = brief.family === "bold-service" ? `stroke="${p.text}" stroke-width="2"` : brief.family === "modern-business" ? "" : `stroke="${p.border}"`;
    if (brief.family === "editorial") parts.push(`<rect x="${cx}" y="${cy}" width="${cw}" height="3" fill="${p.text}"/>`);
    else parts.push(`<rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" rx="${rad}" fill="${cardFill}" ${stroke}/>`);
    const ix = brief.family === "editorial" ? cx : cx + 24;
    parts.push(brief.family === "product-showcase" ? `<circle cx="${ix + 20}" cy="${cy + 44}" r="20" fill="${p.accent}"/>` : `<rect x="${ix}" y="${cy + 24}" width="40" height="40" rx="${Math.min(rad, 10)}" fill="${brief.family === "minimal" ? "none" : p.primary}" ${brief.family === "minimal" ? `stroke="${p.border}"` : ""}/>`);
    parts.push(textBlock(wrap(name, Math.floor((cw - 48) / 13), 2), ix, cy + 100, 24, 30, `font-weight="700" fill="${p.text}" ${hf}`));
    parts.push(`<rect x="${ix}" y="${cy + (viewport === "desktop" ? 160 : 120)}" width="${(cw - 48) * 0.85}" height="10" rx="5" fill="${p.muted}" opacity=".35"/>` + (viewport === "desktop" ? `<rect x="${ix}" y="${cy + 182}" width="${(cw - 48) * 0.6}" height="10" rx="5" fill="${p.muted}" opacity=".35"/>` : ""));
  });
  y += svcH;

  // CTA band
  const ctaH = viewport === "desktop" ? 280 : 300;
  parts.push(`<rect y="${y}" width="${W}" height="${ctaH}" fill="${p.background}"/>`);
  parts.push(`<rect x="${pad}" y="${y + 50}" width="${W - pad * 2}" height="${ctaH - 100}" rx="${rad}" fill="${p.secondary}"/>`);
  parts.push(textBlock(wrap(`Ready to work with ${input.businessName}?`, viewport === "desktop" ? 40 : 18, 2), pad + 40, y + 50 + (viewport === "desktop" ? 80 : 60), viewport === "desktop" ? 36 : 24, viewport === "desktop" ? 44 : 30, `font-weight="700" fill="${p.onSecondary}" ${hf}`));
  const cbx = viewport === "desktop" ? W - pad - 40 - btnW : pad + 40;
  const cby = viewport === "desktop" ? y + ctaH / 2 - 26 : y + ctaH - 50 - 40 - 52 + 10;
  parts.push(`<rect x="${cbx}" y="${cby}" width="${btnW}" height="52" rx="${btnRad}" fill="${p.onSecondary}"/><text x="${cbx + btnW / 2}" y="${cby + 33}" font-size="17" font-weight="600" text-anchor="middle" fill="${p.secondary}" ${bf}>${esc(input.ctaLabel)}</text>`);
  y += ctaH;

  // Footer
  parts.push(`<rect y="${y}" width="${W}" height="120" fill="${p.background}"/><rect y="${y}" width="${W}" height="1" fill="${p.border}"/><text x="${pad}" y="${y + 66}" font-size="15" fill="${p.muted}" ${bf}>© ${esc(input.businessName)}</text>`);
  y += 120;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${y}" width="${W}" height="${y}" role="img" aria-label="${esc(`${brief.name}: ${viewport} mockup for ${input.businessName}`)}"><rect width="${W}" height="${y}" fill="${p.background}"/>${parts.join("")}</svg>`;
}
