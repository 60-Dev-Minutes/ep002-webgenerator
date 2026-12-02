import {
  SiteSchema, isSafeUrl, SECTION_VARIANTS, type ConceptBrief, type QuestionnaireSubmit, type Site, type Section, type SiteAsset, type Page, type BlogPost,
} from "@siteforge/contracts";
import { localeDir } from "@siteforge/i18n";
import type { ContentWire, SectionWire } from "./wire.js";

const clip = (s: string | null | undefined, n: number) => (s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, n);
const slugify = (s: string) =>
  s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "page";

export interface AssembleInput {
  q: QuestionnaireSubmit;
  brief: ConceptBrief;
  content: ContentWire;
  /** Approved images available to the site: hero first, then gallery images. */
  assets: SiteAsset[];
  logoAssetId?: string;
  /** Use real contact details in the preview only if the customer opted in. */
  showRealData: boolean;
  publishedAt: string;
}

function variantFor(kind: Section["kind"], brief: ConceptBrief, index: number): string {
  const options = SECTION_VARIANTS[kind];
  if (kind === "hero") return brief.theme.heroLayout;
  if (kind === "about") return index % 2 ? "image-right" : "image-left";
  if (kind === "services") return brief.family === "editorial" || brief.family === "minimal" ? "list" : "cards";
  if (kind === "faq") return brief.family === "premium-portfolio" ? "two-column" : "accordion";
  if (kind === "testimonials") return brief.family === "premium-portfolio" ? "single" : "cards";
  return options[0]!;
}

/** Only allow CTA links we can trust: in-page anchors, site paths, or URLs supplied by the customer. */
function safeCtaHref(href: string, allowedExternal: Set<string>): string {
  if (href.startsWith("#") || (href.startsWith("/") && !href.startsWith("//"))) return isSafeUrl(href) ? href : "#contact";
  return allowedExternal.has(href) && isSafeUrl(href) ? href : "#contact";
}

export function assembleSite(a: AssembleInput): Site {
  const { q, brief, content } = a;
  const L = q.defaultLocale;
  const allowedExternal = new Set([q.contact?.bookingUrl, q.contact?.mapUrl, ...(q.social ?? []).map((s) => s.url)].filter((x): x is string => !!x));
  const images = a.assets.filter((x) => x.kind !== "logo");
  const hero = images[0];
  const gallery = images.slice(1);
  const usedIds = new Map<string, number>();
  const sid = (pageId: string, kind: string) => {
    const k = `${pageId}:${kind}`;
    const n = (usedIds.get(k) ?? 0) + 1;
    usedIds.set(k, n);
    return n === 1 ? kind : `${kind}-${n}`;
  };

  const toSection = (pageId: string, w: SectionWire, index: number): Section | null => {
    const prov: Record<string, "ai_draft" | "placeholder" | "sample" | "user"> = {};
    for (const f of w.placeholderFields) prov[f.split(".")[0]!] = "placeholder";
    const base = { id: sid(pageId, w.kind), visible: true, variant: variantFor(w.kind, brief, index) };
    // Shapes are re-validated by SiteSchema.parse below; `never` lets the builder satisfy each section type.
    const c = (obj: object): Record<string, never> => ({ [L]: obj as never });
    const cta = (x: { label: string; href: string } | null | undefined) => (x && x.label.trim() ? { label: clip(x.label, 60), href: safeCtaHref(x.href, allowedExternal) } : undefined);
    switch (w.kind) {
      case "hero":
        return { ...base, kind: "hero", provenance: { heading: "ai_draft", ...prov }, content: c({ eyebrow: clip(w.eyebrow, 120) || undefined, heading: clip(w.heading, 160) || a.q.businessName, subheading: clip(w.subheading, 400) || undefined, primaryCta: cta(w.primaryCta), secondaryCta: cta(w.secondaryCta), image: hero ? { assetId: hero.id } : undefined }) } as Section;
      case "about":
        return { ...base, kind: "about", variant: hero && gallery[0] ? base.variant : "text-only", provenance: prov, content: c({ heading: clip(w.heading, 160), body: clip(w.body, 4000), image: gallery[0] ? { assetId: gallery[0].id } : undefined }) } as Section;
      case "services": {
        const supplied = q.productsServices ?? [];
        const items = w.items.slice(0, 12).map((it, i) => ({
          title: clip(it.title, 120),
          description: clip(it.description, 400),
          // Price notes only from the customer's own data.
          priceNote: supplied.find((s) => s.name.toLowerCase() === it.title.toLowerCase())?.priceNote || undefined,
          icon: it.icon,
          _i: i,
        })).map(({ _i, ...rest }) => rest);
        return { ...base, kind: "services", provenance: prov, content: c({ heading: clip(w.heading, 160), intro: clip(w.intro, 400) || undefined, items }) } as Section;
      }
      case "features":
        return { ...base, variant: w.steps ? "steps" : base.variant, kind: "features", provenance: prov, content: c({ heading: clip(w.heading, 160), intro: clip(w.intro, 400) || undefined, items: w.items.slice(0, 12).map((x) => ({ title: clip(x.title, 120), description: clip(x.description, 400) })) }) } as Section;
      case "gallery":
        if (gallery.length === 0) return null;
        // The about section shows gallery[0]; don't repeat it in the gallery when there are others.
        const shown = gallery.length > 1 ? gallery.slice(1) : gallery;
        return { ...base, kind: "gallery", provenance: prov, content: c({ heading: clip(w.heading, 160), intro: clip(w.intro, 400) || undefined, images: shown.slice(0, 24).map((g, i) => ({ assetId: g.id, caption: clip(g.kind === "generated" ? g.alt[L] : w.captions[i], 120) || undefined })) }) } as Section;
      case "testimonials": {
        const real = q.testimonials ?? [];
        const items = real.length
          ? real.map((t) => ({ quote: clip(t.quote, 600), author: clip(t.author, 120), role: t.role ? clip(t.role, 120) : undefined, isSample: false }))
          : [
              { quote: "Replace this with a short quote from a real customer.", author: "Customer name", isSample: true },
              { quote: "Real testimonials build trust. Add one in the CMS before going live.", author: "Customer name", isSample: true },
            ];
        return { ...base, kind: "testimonials", provenance: real.length ? { items: "user" } : { items: "sample" }, content: c({ heading: clip(w.heading, 160), items }) } as Section;
      }
      case "pricing":
        return {
          ...base, kind: "pricing", provenance: { tiers: "placeholder", ...prov },
          content: c({ heading: clip(w.heading, 160), intro: clip(w.intro, 400) || undefined, tiers: w.tiers.slice(0, 6).map((t) => ({ name: clip(t.name, 80), price: clip(t.price, 40) || "—", period: t.period ? clip(t.period, 120) : undefined, features: t.features.slice(0, 12).map((f) => clip(f, 160)).filter(Boolean), highlighted: t.highlighted })), disclaimer: clip(w.disclaimer, 400) || undefined }),
        } as Section;
      case "faq":
        return { ...base, kind: "faq", provenance: prov, content: c({ heading: clip(w.heading, 160), items: w.items.slice(0, 20).map((x) => ({ question: clip(x.question, 240), answer: clip(x.answer, 4000) })) }) } as Section;
      case "contact":
        return { ...base, kind: "contact", provenance: prov, content: c({ heading: clip(w.heading, 160), intro: clip(w.intro, 400) || undefined, showForm: true, fields: q.ctaType === "call" ? ["name", "phone", "message"] : ["name", "email", "message"], submitLabel: clip(w.submitLabel, 40) || "Send", consentText: clip(w.consentText, 400) || "I agree to be contacted about my enquiry.", successMessage: clip(w.successMessage, 200) || "Thank you!" }) } as Section;
      case "map":
        if (!a.showRealData || !(q.contact?.address || q.contact?.mapUrl)) return null;
        return { ...base, kind: "map", provenance: prov, content: c({ heading: clip(w.heading, 160) }) } as Section;
      case "social":
        if (!(q.social?.length)) return null;
        return { ...base, kind: "social", provenance: prov, content: c({ heading: clip(w.heading, 160) }) } as Section;
      case "cta":
        return { ...base, kind: "cta", provenance: prov, content: c({ heading: clip(w.heading, 160), body: clip(w.body, 400) || undefined, cta: cta(w.cta) ?? { label: "Contact us", href: "#contact" } }) } as Section;
      case "blog-index":
        return { ...base, kind: "blog-index", provenance: prov, content: c({ heading: clip(w.heading, 160), intro: clip(w.intro, 400) || undefined, limit: 6 }) } as Section;
    }
  };

  const seenSlugs = new Set<string>();
  const pages: Page[] = [];
  const wirePages = [...content.pages].sort((x, y) => (x.id === "home" ? -1 : y.id === "home" ? 1 : 0));
  if (wirePages[0]?.id !== "home") throw new Error("Content has no home page");
  for (const wp of wirePages) {
    if (pages.some((p) => p.id === wp.id)) continue;
    let slug = wp.id === "home" ? "" : slugify(wp.slug || wp.navLabel || wp.id);
    while (slug && seenSlugs.has(slug)) slug = `${slug}-2`;
    if (slug) seenSlugs.add(slug);
    const sections = wp.sections.map((s, i) => toSection(wp.id, s, i)).filter((s): s is Section => s !== null).slice(0, 30);
    if (wp.id === "home" && !sections.some((s) => s.kind === "contact") && q.singlePage !== false) {
      // Every site needs a way to get in touch.
    }
    pages.push({
      id: wp.id,
      slug: slug ? { [L]: slug } : {},
      navLabel: { [L]: clip(wp.navLabel, 40) || wp.id },
      seo: { [L]: { title: clip(wp.seoTitle, 70) || a.q.businessName, description: clip(wp.seoDescription, 170) } },
      showInNav: true,
      sections,
    });
  }

  const posts: BlogPost[] = content.blogPosts.slice(0, 10).map((bp, i) => ({
    id: `post-${i + 1}`,
    publishedAt: a.publishedAt,
    provenance: "ai_draft",
    content: { [L]: { title: clip(bp.title, 160), slug: slugify(bp.slug || bp.title), excerpt: clip(bp.excerpt, 400), seoDescription: clip(bp.seoDescription, 170), body: bp.paragraphs.slice(0, 50).map((p) => ({ type: "p" as const, text: clip(p, 4000) })).filter((b) => b.text) } },
  }));

  const show = a.showRealData;
  const site: Site = {
    schemaVersion: 1,
    template: brief.family,
    templateVersion: 1,
    defaultLocale: L,
    locales: q.locales.map((code) => ({ code, enabled: true, status: code === L ? "draft" : "missing", dir: localeDir(code) })),
    theme: brief.theme,
    business: {
      name: q.businessName,
      tagline: { [L]: clip(content.tagline || q.tagline, 160) },
      email: show && q.contact?.email ? q.contact.email : undefined,
      phone: show && q.contact?.phone ? clip(q.contact.phone, 40) : undefined,
      address: show && q.contact?.address ? clip(q.contact.address, 300) : undefined,
      mapUrl: show && q.contact?.mapUrl ? q.contact.mapUrl : undefined,
      social: (q.social ?? []).slice(0, 10),
    },
    logoAssetId: a.logoAssetId,
    pages,
    blog: { enabled: posts.length > 0 && pages.some((p) => p.sections.some((s) => s.kind === "blog-index")), posts },
    assets: a.assets,
    footer: { [L]: { text: clip(content.footerText, 300) } },
    privacy: { analytics: "aggregate", consentBanner: false },
    seo: { keywords: (q.seoKeywords ?? []).slice(0, 20) },
  };
  return SiteSchema.parse(site);
}

// ---------- Translation helpers: flatten / apply ----------

const TRANSLATABLE_SKIP = new Set(["type", "href", "assetId", "isSample", "highlighted", "showForm", "fields", "limit", "icon"]);

/** Flatten all translatable strings of the default locale into key → text. Keys are stable paths. */
export function extractStrings(site: Site, from: string): { key: string; text: string }[] {
  const out: { key: string; text: string }[] = [];
  const walk = (prefix: string, v: unknown) => {
    if (typeof v === "string") { if (v.trim()) out.push({ key: prefix, text: v }); return; }
    if (Array.isArray(v)) { v.forEach((x, i) => walk(`${prefix}.${i}`, x)); return; }
    if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (!TRANSLATABLE_SKIP.has(k)) walk(`${prefix}.${k}`, x);
  };
  for (const p of site.pages) {
    walk(`p.${p.id}.nav`, p.navLabel[from]);
    if (p.slug[from]) walk(`p.${p.id}.slug`, p.slug[from]);
    walk(`p.${p.id}.seo`, p.seo[from]);
    for (const s of p.sections) walk(`p.${p.id}.s.${s.id}`, (s.content as Record<string, unknown>)[from]);
  }
  for (const post of site.blog.posts) walk(`b.${post.id}`, post.content[from]);
  for (const a of site.assets) if (a.alt[from]) walk(`a.${a.id}.alt`, a.alt[from]);
  walk("tagline", site.business.tagline[from]);
  walk("footer", site.footer[from]?.text);
  return out;
}

/** Build target-locale content from source structure + translations. Missing strings fall back to source and are reported. */
export function applyTranslations(site: Site, from: string, to: string, t: Map<string, string>): { site: Site; missing: string[] } {
  const missing: string[] = [];
  const draft: Site = structuredClone(site);
  const tr = (key: string, fallback: string) => {
    const v = t.get(key);
    if (v === undefined) { missing.push(key); return fallback; }
    return v;
  };
  const build = (prefix: string, v: unknown, k?: string): unknown => {
    if (typeof v === "string") return k && TRANSLATABLE_SKIP.has(k) ? v : v.trim() ? tr(prefix, v) : v;
    if (Array.isArray(v)) return v.map((x, i) => build(`${prefix}.${i}`, x));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([kk, x]) => [kk, TRANSLATABLE_SKIP.has(kk) ? x : build(`${prefix}.${kk}`, x, kk)]));
    return v;
  };
  for (const p of draft.pages) {
    p.navLabel[to] = String(build(`p.${p.id}.nav`, p.navLabel[from]));
    if (p.slug[from]) p.slug[to] = slugify(String(build(`p.${p.id}.slug`, p.slug[from])));
    if (p.seo[from]) p.seo[to] = build(`p.${p.id}.seo`, p.seo[from]) as Page["seo"][string];
    for (const s of p.sections) {
      const src = (s.content as Record<string, unknown>)[from];
      if (src) (s.content as Record<string, unknown>)[to] = build(`p.${p.id}.s.${s.id}`, src);
    }
  }
  for (const post of draft.blog.posts) {
    const src = post.content[from];
    if (src) {
      const c = build(`b.${post.id}`, src) as NonNullable<BlogPost["content"][string]>;
      post.content[to] = { ...c, slug: slugify(c.slug) };
    }
  }
  for (const a of draft.assets) if (a.alt[from]) a.alt[to] = String(build(`a.${a.id}.alt`, a.alt[from]));
  if (draft.business.tagline[from]) draft.business.tagline[to] = String(build("tagline", draft.business.tagline[from]));
  if (draft.footer[from]) draft.footer[to] = { text: String(build("footer", draft.footer[from]!.text)) };
  const loc = draft.locales.find((l) => l.code === to);
  if (loc) loc.status = "draft"; // machine translation always needs review before publishing
  return { site: SiteSchema.parse(draft), missing };
}
