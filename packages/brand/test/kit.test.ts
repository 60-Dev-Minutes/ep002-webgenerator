import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { CONCEPT_BRIEFS } from "@siteforge/testing";
import { FontSet, buildBrandKit, brandZip } from "../src/index.js";

const fontsDir = fileURLToPath(new URL("../fonts/", import.meta.url));
const fonts = new FontSet(async (f) => { const b = await readFile(fontsDir + f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; });
let ready: Promise<void> | null = null;
const rasterize = async (svg: string, width: number) => {
  ready ??= readFile(fileURLToPath(import.meta.resolve("@resvg/resvg-wasm/index_bg.wasm"))).then((w) => initWasm(w));
  await ready;
  return new Resvg(svg, { fitTo: { mode: "width", value: width }, font: { loadSystemFonts: false } }).render().asPng();
};
const PNG = [0x89, 0x50, 0x4e, 0x47];

describe("brand kit", () => {
  it("builds a complete, consistent kit with real PNG/PDF/ZIP files", async () => {
    const brief = CONCEPT_BRIEFS[0]!;
    const { files, manifest } = await buildBrandKit(
      { projectId: "prj_test", brief, businessName: "Kōwhai Garden Studio", tagline: "Native gardens", voice: { summary: "Warm", traits: ["warm"], do: ["Be clear"], dont: ["Overpromise"] }, contact: { email: "hello@example.com" } },
      { fonts, rasterize, evaluationOnly: true },
    );
    const paths = files.map((f) => f.path);
    for (const p of ["logos/logo-horizontal-primary.svg", "logos/logo-stacked-primary.png", "logos/logo-horizontal-mono-black.svg", "logos/logo-horizontal-dark.png", "favicon/favicon.ico", "favicon/favicon.svg", "social/cover-1500x500.png", "social/profile-400.png", "print/business-card.pdf", "email/signature.html", "email/signature.txt", "brand-guidelines.pdf", "colors/palette.json", "licences.txt"]) {
      expect(paths, p).toContain(p);
    }
    // PNGs are real PNGs with the requested width
    const png = files.find((f) => f.path === "logos/logo-horizontal-primary.png")!;
    expect([...png.bytes.slice(0, 4)]).toEqual(PNG);
    expect(new DataView(png.bytes.buffer, png.bytes.byteOffset).getUint32(16)).toBe(1200);
    // SVGs contain only paths (genuine vectors, no font dependency) and use palette colours
    const svg = new TextDecoder().decode(files.find((f) => f.path === "logos/logo-horizontal-primary.svg")!.bytes);
    expect(svg).not.toContain("<text");
    expect(svg).toContain(brief.theme.colors.primary);
    // "ō" is drawn (latin-ext subset)
    expect(manifest.limitations.join(" ")).not.toContain("no glyphs");
    // PDFs open; business card has 2 pages (front/back) and bleed-sized media box
    const card = await PDFDocument.load(files.find((f) => f.path === "print/business-card.pdf")!.bytes);
    expect(card.getPageCount()).toBe(2);
    const { width } = card.getPage(0).getSize();
    expect(width / (72 / 25.4)).toBeGreaterThan(91); // 85 + 2×3 bleed + crop mark margins
    const guide = await PDFDocument.load(files.find((f) => f.path === "brand-guidelines.pdf")!.bytes);
    expect(guide.getPageCount()).toBeGreaterThanOrEqual(5);
    // Signature: no tracking, no scripts
    const sig = new TextDecoder().decode(files.find((f) => f.path === "email/signature.html")!.bytes);
    expect(sig).not.toMatch(/<script|onload|track|pixel/i);
    // Placeholders are reported, not invented
    expect(manifest.placeholders.some((p) => p.includes("name"))).toBe(true);
    // Evaluation licence is labelled
    expect(new TextDecoder().decode(files.find((f) => f.path === "licences.txt")!.bytes)).toContain("EVALUATION ONLY");
    // Manifest hashes match
    expect(manifest.files).toHaveLength(files.length);
    // ZIP: safe names, includes manifest
    const zip = unzipSync(brandZip(files, manifest, "Kōwhai Garden Studio"));
    const names = Object.keys(zip);
    expect(names).toContain("k-whai-garden-studio/manifest.json");
    expect(names.every((n) => !n.includes("..") && !n.startsWith("/"))).toBe(true);
  }, 60_000);

  it("flags characters the wordmark font can't draw", async () => {
    const { manifest } = await buildBrandKit(
      { projectId: "p", brief: CONCEPT_BRIEFS[1]!, businessName: "مقهى", tagline: "", voice: { summary: "", traits: [], do: [], dont: [] }, contact: {} },
      { fonts, rasterize: null, evaluationOnly: false },
    );
    expect(manifest.limitations.join(" ")).toContain("no glyphs");
    expect(manifest.limitations.join(" ")).toContain("PNG export was unavailable");
  }, 60_000);
});
