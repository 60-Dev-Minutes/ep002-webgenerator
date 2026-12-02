import { describe, expect, it } from "vitest";
import { renderSite, renderConceptSvg, contrastRatio, effectivePalette, sitePolicy } from "../src/index.js";
import { fixtureSite, rtlFixtureSite, CONCEPT_BRIEFS } from "@siteforge/testing";
import { SiteSchema, conceptsAreDistinct } from "@siteforge/contracts";

const opts = { mode: "demo" as const, siteId: "site_test_123", publicApiOrigin: "https://forms.example.test" };
const text = (r: ReturnType<typeof renderSite>, path: string) => {
  const f = r.files.find((x) => x.path === path);
  if (!f || f.kind !== "text") throw new Error(`missing ${path}: ${r.files.map((x) => x.path).join(", ")}`);
  return f.content;
};

describe("renderSite", () => {
  it("renders the features 'steps' variant as an ordered list", () => {
    const site = fixtureSite();
    const page = site.pages[0]!;
    const sec = page.sections.find((x) => x.kind === "features")!;
    (sec as { variant: string }).variant = "steps";
    const r = renderSite(site, opts);
    const html = r.files.find((f) => f.kind === "text" && f.path.endsWith("index.html") && f.content.includes('class="s features'));
    expect(html && html.kind === "text" && html.content).toMatch(/<ol class="steps"><li><span class="step-n" aria-hidden="true">1<\/span>/);
  });

  it("validates the fixture", () => {
    expect(SiteSchema.safeParse(fixtureSite()).success).toBe(true);
  });

  it("renders every locale route with lang attributes and a language switcher", () => {
    const r = renderSite(fixtureSite(), opts);
    const paths = r.routes.map((x) => x.path).sort();
    expect(paths).toEqual(["/", "/blog/five-natives/", "/et/", "/et/blog/viis-taime/", "/et/teenused/", "/services/"].sort());
    const et = text(r, "et/index.html");
    expect(et).toContain('<html lang="et" dir="ltr"');
    expect(et).toContain('hreflang="en-NZ"');
    expect(et).toContain("Kodumaised aiad");
    expect(text(r, "index.html")).toContain('lang="en-NZ"');
  });

  it("is deterministic", () => {
    const a = renderSite(fixtureSite(), opts);
    const b = renderSite(fixtureSite(), opts);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("marks demo output as noindex, shows the demo banner and simulates forms", () => {
    const r = renderSite(fixtureSite(), opts);
    const home = text(r, "index.html");
    expect(home).toContain('<meta name="robots" content="noindex,nofollow">');
    expect(home).toContain("demo-banner");
    expect(home).toContain('data-sf-form="preview"');
    expect(home).toContain('action="#"');
    expect(text(r, "robots.txt")).toContain("Disallow: /");
    expect(text(r, "_headers")).toContain("X-Robots-Tag: noindex");
    expect(r.files.some((f) => f.path === "sitemap.xml")).toBe(false);
  });

  it("renders all P1 component kinds", () => {
    const r = renderSite(fixtureSite(), opts);
    const html = text(r, "index.html") + text(r, "services/index.html");
    for (const cls of ["hero split", "features", "gallery", "testimonials", "pricing", "faq", "contact", "map", "social", "blog-index", "services", "about", "cta"]) {
      expect(html, cls).toContain(`class="s ${cls}`);
    }
    expect(html).toContain("sample-flag");
  });

  it("live mode: canonical, hreflang, sitemap, live form, no demo banner", () => {
    const r = renderSite(fixtureSite(), { ...opts, mode: "live", canonicalOrigin: "https://garden.example" });
    const home = text(r, "index.html");
    expect(home).not.toContain("noindex");
    expect(home).not.toContain("demo-banner");
    expect(home).toContain('<link rel="canonical" href="https://garden.example/">');
    expect(home).toContain('hreflang="x-default"');
    expect(home).toContain('data-sf-form="live"');
    expect(text(r, "sitemap.xml")).toContain("https://garden.example/et/teenused/");
    expect(text(r, "_headers")).toContain("Strict-Transport-Security");
  });

  it("live mode excludes unreviewed locales", () => {
    const site = fixtureSite();
    site.locales[1]!.status = "draft";
    const r = renderSite(site, { ...opts, mode: "live", canonicalOrigin: "https://garden.example" });
    expect(r.routes.every((x) => x.locale === "en-NZ")).toBe(true);
  });

  it("live mode refuses to publish missing translations; preview falls back visibly", () => {
    const site = fixtureSite();
    delete (site.pages[1]!.sections[0]!.content as Record<string, unknown>)["et"];
    expect(() => renderSite(site, { ...opts, mode: "live", canonicalOrigin: "https://x.example" })).toThrow(/Missing et content/);
    const r = renderSite(site, opts);
    expect(text(r, "et/teenused/index.html")).toContain("fallback-note");
    expect(r.warnings.length).toBeGreaterThan(0);
  });

  it("escapes hostile text everywhere", () => {
    const site = fixtureSite();
    site.business.name = `Evil"><script>alert(1)</script>`;
    const hero = site.pages[0]!.sections[0]!;
    (hero.content as Record<string, { heading: string }>)["en-NZ"]!.heading = `<img src=x onerror=alert(1)>`;
    site.pages[0]!.seo["en-NZ"]!.title = `</title><script>x()</script>`;
    const r = renderSite(site, opts);
    const all = r.files.filter((f) => f.kind === "text" && f.path.endsWith(".html")).map((f) => (f as { content: string }).content).join("\n");
    expect(all).not.toMatch(/<script>alert/);
    expect(all).not.toContain("<img src=x");
    expect(all).not.toContain("</title><script>");
    expect(all).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("rejects javascript: and data: URLs at the schema boundary", () => {
    const site = fixtureSite();
    const hero = site.pages[0]!.sections[0]!;
    (hero.content as Record<string, { primaryCta: { href: string } }>)["en-NZ"]!.primaryCta.href = "javascript:alert(1)";
    expect(() => renderSite(site, opts)).toThrow();
    (hero.content as Record<string, { primaryCta: { href: string } }>)["en-NZ"]!.primaryCta.href = "data:text/html,hi";
    expect(() => renderSite(site, opts)).toThrow();
    (hero.content as Record<string, { primaryCta: { href: string } }>)["en-NZ"]!.primaryCta.href = "//evil.example";
    expect(() => renderSite(site, opts)).toThrow();
  });

  it("emits a strict CSP without inline scripts or styles", () => {
    const csp = sitePolicy(opts);
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("unsafe-inline");
    const r = renderSite(fixtureSite(), opts);
    for (const f of r.files) {
      if (f.kind === "text" && f.path.endsWith(".html")) {
        expect(f.content).not.toMatch(/<script>(?!<\/script>)/);
        expect(f.content).not.toMatch(/\sstyle="/);
        expect(f.content).not.toMatch(/\son[a-z]+=/i);
      }
    }
  });

  it("export build: production HTML, no banner/noindex/platform endpoints, no form, draft locales excluded", () => {
    const site = fixtureSite();
    site.locales[1]!.status = "draft";
    const r = renderSite(site, { mode: "live", siteId: "s_x", publicApiOrigin: null, exportBuild: true });
    const home = text(r, "index.html");
    expect(home).not.toContain("demo-banner");
    expect(home).not.toContain("noindex");
    expect(home).not.toContain("<form");
    expect(home).not.toContain("data-sf-api");
    expect(home).toContain("hello@example.com");
    expect(r.routes.every((x) => x.locale === "en-NZ")).toBe(true);
    expect(text(r, "robots.txt")).toContain("Allow: /");
  });

  it("renders RTL fixture with dir=rtl", () => {
    const r = renderSite(rtlFixtureSite(), opts);
    expect(text(r, "index.html")).toContain('<html lang="ar" dir="rtl"');
    expect(text(r, "en/index.html")).toContain('dir="ltr"');
  });

  it("edit mode adds editor hooks only there", () => {
    const r = renderSite(fixtureSite(), { ...opts, mode: "edit", basePath: "/preview/tok", editorParentOrigin: "https://app.example" });
    const home = text(r, "index.html");
    expect(home).toContain('data-sf-section="home/hero"');
    expect(home).toContain('data-sf-field="heading"');
    expect(home).toContain("/preview/tok/assets/editor.js");
    const demo = text(renderSite(fixtureSite(), opts), "index.html");
    expect(demo).not.toContain("data-sf-field");
    expect(demo).not.toContain("editor.js");
  });

  it("references fonts and assets as binary refs", () => {
    const r = renderSite(fixtureSite(), opts);
    expect(r.files.filter((f) => f.kind === "font").map((f) => f.path)).toContain("assets/fonts/fraunces-latin.woff2");
    expect(r.files.find((f) => f.kind === "asset")?.path).toBe("assets/img-garden-1.svg");
  });

  it("palette meets WCAG AA for body text", () => {
    for (const b of CONCEPT_BRIEFS) {
      const p = effectivePalette(b.theme);
      expect(contrastRatio(p.text, p.background)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(p.muted, p.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.onPrimary, p.primary)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(p.accentOnBg, p.background)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("concept mockups", () => {
  it("renders three distinct, well-formed concept SVGs", () => {
    expect(conceptsAreDistinct(CONCEPT_BRIEFS).ok).toBe(true);
    const svgs = CONCEPT_BRIEFS.map((brief, i) =>
      renderConceptSvg({ brief, businessName: "Kōwhai <Garden> & Co", services: ["Design", "Planting", "Care"], ctaLabel: "Get a quote", label: `Concept ${i + 1} of 3` }, "desktop"),
    );
    expect(new Set(svgs).size).toBe(3);
    for (const s of svgs) {
      expect(s.startsWith("<svg")).toBe(true);
      expect(s).toContain("Kōwhai &lt;Garden&gt; &amp; Co");
      expect(s).not.toContain("<Garden>");
    }
    const mobile = renderConceptSvg({ brief: CONCEPT_BRIEFS[0]!, businessName: "X", services: [], ctaLabel: "Go", label: "m" }, "mobile");
    expect(mobile).toContain('viewBox="0 0 390');
  });

  it("flags near-identical concepts", () => {
    const a = CONCEPT_BRIEFS[0]!;
    expect(conceptsAreDistinct([a, a, CONCEPT_BRIEFS[1]!]).ok).toBe(false);
  });
});
