import { zipSync, strToU8 } from "fflate";
import { FONT_FAMILIES, type ConceptBrief } from "@siteforge/contracts";
import { effectivePalette, contrastRatio, hexToRgb, esc } from "@siteforge/renderer";
import { buildLogos, colorize, logoSvg, type LogoColors } from "./logo.js";
import { brandGuidePdf, businessCardPdf } from "./pdf.js";
import type { FontSet } from "./text-path.js";

export const BRAND_KIT_VERSION = 1;

export type Rasterizer = (svg: string, widthPx: number) => Promise<Uint8Array>;

export interface BrandKitInput {
  projectId: string;
  brief: ConceptBrief;
  businessName: string;
  tagline: string;
  voice: { summary: string; traits: string[]; do: string[]; dont: string[] };
  contact: { name?: string; title?: string; email?: string; phone?: string; website?: string };
  card?: { widthMm: number; heightMm: number; bleedMm: number };
  /** Customer-supplied logo to preserve exactly (raw bytes + mime). Generated logos are then secondary. */
  preservedLogo?: { bytes: Uint8Array; mime: string; name: string };
}

export interface BrandFile {
  path: string;
  mime: string;
  bytes: Uint8Array;
  description: string;
  vector: boolean;
}

export interface BrandManifest {
  generator: string;
  kitVersion: number;
  projectId: string;
  businessName: string;
  concept: string;
  palette: { name: string; hex: string; rgb: [number, number, number]; contrastOnWhite: number; contrastOnText: number }[];
  fonts: { role: string; family: string; licence: string; url: string }[];
  files: { path: string; mime: string; bytes: number; sha256: string; description: string; vector: boolean }[];
  limitations: string[];
  placeholders: string[];
}

async function sha256Hex(b: Uint8Array) {
  const d = await crypto.subtle.digest("SHA-256", new Uint8Array(b));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** ICO container holding PNG images (supported by all current browsers and Windows Vista+). */
export function pngIco(images: { size: number; png: Uint8Array }[]): Uint8Array {
  const header = 6 + 16 * images.length;
  const total = header + images.reduce((n, i) => n + i.png.length, 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, 0, true); dv.setUint16(2, 1, true); dv.setUint16(4, images.length, true);
  let offset = header;
  images.forEach((img, i) => {
    const e = 6 + i * 16;
    out[e] = img.size >= 256 ? 0 : img.size; out[e + 1] = img.size >= 256 ? 0 : img.size;
    dv.setUint16(e + 4, 1, true); dv.setUint16(e + 6, 32, true);
    dv.setUint32(e + 8, img.png.length, true); dv.setUint32(e + 12, offset, true);
    out.set(img.png, offset);
    offset += img.png.length;
  });
  return out;
}

const SAFE_NAME = /^[a-z0-9][a-z0-9/_.-]{0,120}$/;

export async function buildBrandKit(input: BrandKitInput, deps: { fonts: FontSet; rasterize: Rasterizer | null; evaluationOnly: boolean }): Promise<{ files: BrandFile[]; manifest: BrandManifest }> {
  const { brief } = input;
  const p = effectivePalette(brief.theme);
  const logos = await buildLogos(brief, input.businessName, deps.fonts);
  const limitations: string[] = [];
  const placeholders: string[] = [];
  const files: BrandFile[] = [];
  const add = (path: string, mime: string, bytes: Uint8Array, description: string, vector = false) => {
    if (!SAFE_NAME.test(path) || path.includes("..")) throw new Error(`Unsafe file name ${path}`);
    files.push({ path, mime, bytes, description, vector });
  };
  const svgFile = (path: string, svg: string, description: string) => add(path, "image/svg+xml", strToU8(svg), description, true);
  const png = async (path: string, svg: string, width: number, description: string) => {
    if (!deps.rasterize) return;
    add(path, "image/png", await deps.rasterize(svg, width), description);
  };

  if (logos.missingGlyphs.length) limitations.push(`The wordmark font has no glyphs for: ${logos.missingGlyphs.join(" ")}. These characters are left as spaces in vector logos. Choose a different font or supply your own logo.`);
  if (!deps.rasterize) limitations.push("PNG export was unavailable when this kit was built. Only vector (SVG) and PDF files are included.");

  const variants: [string, LogoColors, string][] = [
    ["primary", { mark: p.primary, markFg: p.onPrimary, text: p.text, background: null }, "full colour, for light backgrounds"],
    ["light", { mark: p.primary, markFg: p.onPrimary, text: p.text, background: null }, "for light backgrounds (same as primary)"],
    ["dark", { mark: p.accent, markFg: "#111111", text: "#FFFFFF", background: null }, "for dark backgrounds"],
    ["mono-black", { mark: "#000000", markFg: "#FFFFFF", text: "#000000", background: null }, "single colour black"],
    ["mono-white", { mark: "#FFFFFF", markFg: "#000000", text: "#FFFFFF", background: null }, "single colour white, for dark backgrounds"],
  ];
  for (const [name, colors, desc] of variants) {
    const h = logoSvg(logos.horizontal, colors);
    const s = logoSvg(logos.stacked, colors);
    svgFile(`logos/logo-horizontal-${name}.svg`, h, `Primary horizontal logo, ${desc} (vector)`);
    svgFile(`logos/logo-stacked-${name}.svg`, s, `Secondary stacked logo, ${desc} (vector)`);
    await png(`logos/logo-horizontal-${name}.png`, h, 1200, `Primary horizontal logo, ${desc}, transparent PNG`);
    await png(`logos/logo-stacked-${name}.png`, s, 800, `Secondary stacked logo, ${desc}, transparent PNG`);
  }
  const markColors: LogoColors = { mark: p.primary, markFg: p.onPrimary, text: p.text, background: null };
  const markSvg = logoSvg(logos.mark, markColors);
  svgFile("logos/logo-mark.svg", markSvg, "Logo mark only (vector)");
  await png("logos/logo-mark.png", markSvg, 512, "Logo mark only, transparent PNG");

  if (input.preservedLogo) {
    const ext = input.preservedLogo.mime === "image/svg+xml" ? "svg" : input.preservedLogo.mime === "image/png" ? "png" : input.preservedLogo.mime === "image/webp" ? "webp" : "jpg";
    add(`logos/customer-logo-original.${ext}`, input.preservedLogo.mime, input.preservedLogo.bytes, "Your supplied logo, preserved exactly as uploaded", ext === "svg");
    limitations.push("Your supplied logo is included unchanged. Generated logos are alternatives, not replacements.");
  }

  // Favicons: tile with the mark on the primary colour
  const tile = logoSvg(logos.mark, { mark: p.onPrimary, markFg: p.primary, text: p.onPrimary, background: p.primary });
  svgFile("favicon/favicon.svg", tile, "Favicon (vector)");
  if (deps.rasterize) {
    const p16 = await deps.rasterize(tile, 16), p32 = await deps.rasterize(tile, 32), p48 = await deps.rasterize(tile, 48);
    add("favicon/favicon.ico", "image/x-icon", pngIco([{ size: 16, png: p16 }, { size: 32, png: p32 }, { size: 48, png: p48 }]), "Favicon ICO (16, 32, 48 px)");
    add("favicon/favicon-32.png", "image/png", p32, "Favicon 32 px");
    await png("favicon/apple-touch-icon.png", tile, 180, "Apple touch icon 180 px");
    await png("favicon/icon-512.png", tile, 512, "App icon 512 px");
  }

  // Social
  const avatar = logoSvg(logos.mark, { mark: p.onPrimary, markFg: p.primary, text: p.onPrimary, background: p.primary }, { width: 400 });
  svgFile("social/profile-400.svg", avatar, "Social profile picture (vector)");
  await png("social/profile-400.png", avatar, 400, "Social profile picture 400×400");
  const coverW = 1500, coverH = 500;
  const lw = 700, lh = (lw * logos.horizontal.h) / logos.horizontal.w;
  const coverLogo = colorize(logos.horizontal, { mark: p.onPrimary, markFg: p.primary, text: p.onPrimary, background: null }).map((x) => `<path d="${x.d}" fill="${x.fill}"/>`).join("");
  const cover = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${coverW} ${coverH}" width="${coverW}" height="${coverH}"><rect width="${coverW}" height="${coverH}" fill="${p.primary}"/><circle cx="${coverW - 120}" cy="60" r="260" fill="${p.accent}" opacity=".35"/><circle cx="${coverW - 330}" cy="${coverH + 40}" r="180" fill="${p.secondary}" opacity=".55"/><g transform="translate(110 ${((coverH - lh) / 2).toFixed(1)}) scale(${(lw / logos.horizontal.w).toFixed(4)})">${coverLogo}</g></svg>`;
  svgFile("social/cover-1500x500.svg", cover, "Social cover image (vector)");
  await png("social/cover-1500x500.png", cover, 1500, "Social cover image 1500×500");

  // Colour tokens
  const palette = (["primary", "secondary", "accent", "background", "surface", "text", "muted"] as const).map((k) => ({
    name: k, hex: p[k], rgb: hexToRgb(p[k]), contrastOnWhite: contrastRatio(p[k], "#FFFFFF"), contrastOnText: contrastRatio(p[k], p.text),
  }));
  add("colors/palette.json", "application/json", strToU8(JSON.stringify({ palette, onPrimary: p.onPrimary }, null, 2)), "Colour palette (HEX/RGB) with contrast ratios");
  add("colors/palette.css", "text/css", strToU8(`:root{\n${palette.map((c) => `  --brand-${c.name}: ${c.hex};`).join("\n")}\n  --brand-on-primary: ${p.onPrimary};\n}\n`), "Colour palette as CSS custom properties");

  // Business card
  const card = input.card ?? { widthMm: 85, heightMm: 55, bleedMm: 3 };
  const person = {
    name: input.contact.name || "Your Name",
    title: input.contact.title || "Your role",
    email: input.contact.email || "you@example.com",
    phone: input.contact.phone || "+00 000 000 000",
    website: input.contact.website || "www.example.com",
  };
  for (const [k, v] of Object.entries(person)) if (!input.contact[k as keyof typeof input.contact]) placeholders.push(`business card ${k}: "${v}"`);
  add(
    "print/business-card.pdf",
    "application/pdf",
    await businessCardPdf({
      brief, businessName: input.businessName, person, placeholders,
      logoPaths: colorize(logos.horizontal, markColors),
      logoOnPrimaryPaths: colorize(logos.horizontal, { mark: p.onPrimary, markFg: p.primary, text: p.onPrimary, background: null }),
      logoSize: { w: logos.horizontal.w, h: logos.horizontal.h }, ...card,
    }),
    `Business card front/back print proof, ${card.widthMm}×${card.heightMm} mm + ${card.bleedMm} mm bleed, crop marks`,
  );

  // Email signature (no tracking pixels, inline styles only)
  const logoRef = "logo-horizontal-primary.png";
  const sigHtml = `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.4;color:${p.text}">
<tr><td style="padding:0 14px 0 0;border-right:3px solid ${p.primary};vertical-align:top"><img src="${esc(logoRef)}" alt="${esc(input.businessName)}" width="160" style="display:block;border:0;width:160px;height:auto"></td>
<td style="padding:0 0 0 14px;vertical-align:top">
<strong style="font-size:14px;color:${p.text}">${esc(person.name)}</strong><br>
<span style="color:${p.muted}">${esc(person.title)}, ${esc(input.businessName)}</span><br>
<a href="mailto:${esc(person.email)}" style="color:${p.link};text-decoration:none">${esc(person.email)}</a><br>
<span>${esc(person.phone)}</span><br>
<a href="https://${esc(person.website.replace(/^https?:\/\//, ""))}" style="color:${p.link};text-decoration:none">${esc(person.website)}</a>
</td></tr></table>`;
  add("email/signature.html", "text/html", strToU8(sigHtml), "Email signature (HTML, inline styles, no tracking). Upload the PNG logo and replace the image src with its public URL.");
  add("email/signature.txt", "text/plain", strToU8(`${person.name}\n${person.title}, ${input.businessName}\n${person.email}\n${person.phone}\n${person.website}\n`), "Email signature (plain text)");
  await png(`email/${logoRef}`, logoSvg(logos.horizontal, markColors), 320, "Small logo for the email signature");

  // Brand guide PDF
  add(
    "brand-guidelines.pdf",
    "application/pdf",
    await brandGuidePdf(
      { brief, businessName: input.businessName, tagline: input.tagline, voice: input.voice, logoPaths: colorize(logos.horizontal, markColors), logoSize: { w: logos.horizontal.w, h: logos.horizontal.h }, missingGlyphs: logos.missingGlyphs, evaluationOnly: deps.evaluationOnly },
      deps.fonts,
    ),
    "Brand guidelines (PDF)",
  );

  const fonts = [
    { role: "heading", family: FONT_FAMILIES[brief.theme.fonts.heading].name, licence: FONT_FAMILIES[brief.theme.fonts.heading].licence, url: FONT_FAMILIES[brief.theme.fonts.heading].url },
    { role: "body", family: FONT_FAMILIES[brief.theme.fonts.body].name, licence: FONT_FAMILIES[brief.theme.fonts.body].licence, url: FONT_FAMILIES[brief.theme.fonts.body].url },
  ];
  add("licences.txt", "text/plain", strToU8(
    [
      `Brand kit for ${input.businessName}, generated by SiteForge (kit v${BRAND_KIT_VERSION}).`,
      deps.evaluationOnly ? "LICENCE: EVALUATION ONLY. Not for commercial use until a paid plan is activated." : "LICENCE: see the rights grant recorded for your project and the accepted terms.",
      "",
      "Fonts (SIL Open Font License 1.1, free for commercial use):",
      ...fonts.map((f) => `- ${f.family} (${f.role}): ${f.url}`),
      "",
      "Logos are geometric compositions plus outlined lettering made from the fonts above. No trademark search or clearance has been done.",
      "Business card PDFs are print layout proofs, not colour-managed print files.",
    ].join("\n"),
  ), "Licences and notices");

  const manifest: BrandManifest = {
    generator: "SiteForge",
    kitVersion: BRAND_KIT_VERSION,
    projectId: input.projectId,
    businessName: input.businessName,
    concept: brief.name,
    palette,
    fonts,
    files: await Promise.all(files.map(async (f) => ({ path: f.path, mime: f.mime, bytes: f.bytes.length, sha256: await sha256Hex(f.bytes), description: f.description, vector: f.vector }))),
    limitations,
    placeholders,
  };
  return { files, manifest };
}

/** ZIP with manifest. Names are validated (no traversal, no absolute paths); timestamps fixed for reproducibility. */
export function brandZip(files: BrandFile[], manifest: BrandManifest, folder: string): Uint8Array {
  const safeFolder = folder.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "brand-kit";
  const entries: Record<string, [Uint8Array, { mtime: Date }]> = {};
  const mtime = new Date("2026-01-01T00:00:00Z");
  for (const f of files) {
    if (!SAFE_NAME.test(f.path) || f.path.includes("..") || f.path.startsWith("/")) throw new Error(`Unsafe zip entry ${f.path}`);
    entries[`${safeFolder}/${f.path}`] = [f.bytes, { mtime }];
  }
  entries[`${safeFolder}/manifest.json`] = [strToU8(JSON.stringify(manifest, null, 2)), { mtime }];
  return zipSync(entries, { level: 6 });
}
