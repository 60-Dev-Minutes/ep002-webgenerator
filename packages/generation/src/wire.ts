import { z } from "zod";
import { TEMPLATE_FAMILIES, FONT_FAMILIES, SECTION_KINDS } from "@siteforge/contracts";

/**
 * "Wire" schemas: the JSON shapes requested from the model via structured outputs.
 * Deliberately simple (no refinements). Everything is re-validated against the strict contract schemas after.
 */

const fontKeys = Object.keys(FONT_FAMILIES) as [string, ...string[]];

export const ConceptWire = z.object({
  concepts: z
    .array(
      z.object({
        name: z.string(),
        family: z.enum(TEMPLATE_FAMILIES),
        colors: z.object({ primary: z.string(), secondary: z.string(), accent: z.string(), background: z.string(), surface: z.string(), text: z.string(), muted: z.string() }),
        headingFont: z.enum(fontKeys),
        bodyFont: z.enum(fontKeys),
        radius: z.enum(["none", "sm", "md", "lg", "pill"]),
        density: z.enum(["compact", "regular", "airy"]),
        typeScale: z.enum(["1.2", "1.25", "1.333", "1.414"]),
        buttonStyle: z.enum(["solid", "outline", "pill"]),
        heroLayout: z.enum(["split", "centered", "full-bleed", "stacked"]),
        headerStyle: z.enum(["bar", "transparent", "centered"]),
        rationale: z.string(),
        moodWords: z.array(z.string()),
        imageryBrief: z.string(),
        sectionPlan: z.array(z.enum(SECTION_KINDS as [string, ...string[]])),
        heroHeadline: z.string(),
        heroSubheading: z.string(),
        logoMark: z.enum(["monogram", "circle", "square", "diamond", "arc", "leaf", "spark", "wordmark-only"]),
        wordmarkCase: z.enum(["as-is", "upper", "lower"]),
        letterSpacing: z.enum(["tight", "normal", "wide"]),
      }),
    )
    .describe("Exactly three distinct creative directions"),
});
export type ConceptWire = z.infer<typeof ConceptWire>;

const Cta = z.object({ label: z.string(), href: z.string() });

/** Section content in the default locale. `placeholderFields` lists fields that are suggestions needing customer input. */
export const SectionWire = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("hero"), eyebrow: z.string(), heading: z.string(), subheading: z.string(), primaryCta: Cta, secondaryCta: Cta.nullable(), placeholderFields: z.array(z.string()) }),
  z.object({ kind: z.literal("about"), heading: z.string(), body: z.string(), placeholderFields: z.array(z.string()) }),
  z.object({ kind: z.literal("services"), heading: z.string(), intro: z.string(), items: z.array(z.object({ title: z.string(), description: z.string(), priceNote: z.string().nullable(), icon: z.enum(["star", "check", "bolt", "leaf", "heart", "shield", "chat", "tool", "home", "sun"]) })), placeholderFields: z.array(z.string()) }),
  z.object({ kind: z.literal("features"), heading: z.string(), intro: z.string(), items: z.array(z.object({ title: z.string(), description: z.string() })), steps: z.boolean().optional(), placeholderFields: z.array(z.string()) }),
  z.object({ kind: z.literal("gallery"), heading: z.string(), intro: z.string(), captions: z.array(z.string()), placeholderFields: z.array(z.string()) }),
  z.object({ kind: z.literal("testimonials"), heading: z.string(), placeholderFields: z.array(z.string()) }),
  z.object({ kind: z.literal("pricing"), heading: z.string(), intro: z.string(), tiers: z.array(z.object({ name: z.string(), price: z.string(), period: z.string().nullable(), features: z.array(z.string()), highlighted: z.boolean() })), disclaimer: z.string(), placeholderFields: z.array(z.string()) }),
  z.object({ kind: z.literal("faq"), heading: z.string(), items: z.array(z.object({ question: z.string(), answer: z.string() })), placeholderFields: z.array(z.string()) }),
  z.object({ kind: z.literal("contact"), heading: z.string(), intro: z.string(), submitLabel: z.string(), consentText: z.string(), successMessage: z.string(), placeholderFields: z.array(z.string()) }),
  z.object({ kind: z.literal("map"), heading: z.string(), placeholderFields: z.array(z.string()) }),
  z.object({ kind: z.literal("social"), heading: z.string(), placeholderFields: z.array(z.string()) }),
  z.object({ kind: z.literal("cta"), heading: z.string(), body: z.string(), cta: Cta, placeholderFields: z.array(z.string()) }),
  z.object({ kind: z.literal("blog-index"), heading: z.string(), intro: z.string(), placeholderFields: z.array(z.string()) }),
]);
export type SectionWire = z.infer<typeof SectionWire>;

/** Scene descriptions for contextual images: English for the image model, alt text in the site's default language. */
export const ImageSceneWire = z.object({ slot: z.enum(["hero", "about", "gallery"]), scene: z.string(), alt: z.string() });
export type ImageSceneWire = z.infer<typeof ImageSceneWire>;

export const ContentWire = z.object({
  tagline: z.string(),
  footerText: z.string(),
  brandVoice: z.object({ summary: z.string(), traits: z.array(z.string()), do: z.array(z.string()), dont: z.array(z.string()) }),
  pages: z.array(
    z.object({
      id: z.enum(["home", "about", "services", "pricing", "gallery", "faq", "contact", "blog"]),
      navLabel: z.string(),
      slug: z.string().describe("lowercase URL slug in the site language; empty for home"),
      seoTitle: z.string(),
      seoDescription: z.string(),
      sections: z.array(SectionWire),
    }),
  ),
  blogPosts: z.array(z.object({ title: z.string(), slug: z.string(), excerpt: z.string(), seoDescription: z.string(), paragraphs: z.array(z.string()) })),
  imageScenes: z.array(ImageSceneWire).optional(),
});
export type ContentWire = z.infer<typeof ContentWire>;

export const TranslationWire = z.object({
  items: z.array(z.object({ key: z.string(), text: z.string() })),
});
export type TranslationWire = z.infer<typeof TranslationWire>;

export const EditWire = z.object({
  summary: z.string(),
  ops: z.array(
    z.discriminatedUnion("op", [
      z.object({ op: z.literal("set_field"), pageId: z.string(), sectionId: z.string(), locale: z.string(), path: z.string(), value: z.string() }),
      z.object({ op: z.literal("set_visibility"), pageId: z.string(), sectionId: z.string(), visible: z.boolean() }),
      z.object({ op: z.literal("move_section"), pageId: z.string(), sectionId: z.string(), toIndex: z.number().int() }),
      z.object({ op: z.literal("set_variant"), pageId: z.string(), sectionId: z.string(), variant: z.string() }),
      z.object({
        op: z.literal("set_colors"),
        primary: z.string().nullable(), secondary: z.string().nullable(), accent: z.string().nullable(), background: z.string().nullable(), surface: z.string().nullable(), text: z.string().nullable(), muted: z.string().nullable(),
      }),
      z.object({ op: z.literal("set_fonts"), heading: z.enum(fontKeys), body: z.enum(fontKeys) }),
      z.object({ op: z.literal("set_seo"), pageId: z.string(), locale: z.string(), title: z.string(), description: z.string() }),
    ]),
  ),
  cannotDo: z.array(z.string()).describe("Requested changes that are not possible with the available operations"),
});
export type EditWire = z.infer<typeof EditWire>;

/**
 * Flat content schema actually sent to the model. A per-kind discriminated union compiles to a grammar that is
 * too large for structured outputs (HTTP 400 "compiled grammar is too large"), so every section uses one generic
 * shape and `flatToContent` maps it to the typed per-kind shapes deterministically.
 * Unused fields are empty strings.
 */
const FlatSection = z.object({
  kind: z.enum(SECTION_KINDS as [string, ...string[]]),
  eyebrow: z.string(),
  heading: z.string(),
  subheading: z.string(),
  body: z.string(),
  note: z.string(),
  ctaLabel: z.string(),
  ctaHref: z.string(),
  secondaryCtaLabel: z.string(),
  secondaryCtaHref: z.string(),
  items: z.array(z.object({ title: z.string(), text: z.string(), extra: z.string() })),
  layout: z.enum(["default", "steps"]).describe('"steps" only for a features section whose items are an ordered process'),
  placeholderFields: z.array(z.string()),
});
export type FlatSection = z.infer<typeof FlatSection>;

export const ContentFlatWire = z.object({
  tagline: z.string(),
  footerText: z.string(),
  brandVoice: z.object({ summary: z.string(), traits: z.array(z.string()), do: z.array(z.string()), dont: z.array(z.string()) }),
  pages: z.array(z.object({ id: z.enum(["home", "about", "services", "pricing", "gallery", "faq", "contact", "blog"]), navLabel: z.string(), slug: z.string(), seoTitle: z.string(), seoDescription: z.string(), sections: z.array(FlatSection) })),
  blogPosts: z.array(z.object({ title: z.string(), slug: z.string(), excerpt: z.string(), seoDescription: z.string(), paragraphs: z.array(z.string()) })),
  imageScenes: z.array(ImageSceneWire).describe("Exactly 5: 1 hero, 1 about, 3 gallery"),
});
export type ContentFlatWire = z.infer<typeof ContentFlatWire>;

const ICON_CYCLE = ["check", "star", "leaf", "shield", "heart", "bolt", "chat", "tool", "home", "sun"] as const;
const cta = (label: string, href: string) => (label.trim() ? { label, href: href || "#contact" } : null);

export function flatToSection(f: FlatSection): SectionWire {
  const ph = f.placeholderFields;
  switch (f.kind as SectionWire["kind"]) {
    case "hero": return { kind: "hero", eyebrow: f.eyebrow, heading: f.heading, subheading: f.subheading, primaryCta: cta(f.ctaLabel, f.ctaHref) ?? { label: "Get in touch", href: "#contact" }, secondaryCta: cta(f.secondaryCtaLabel, f.secondaryCtaHref), placeholderFields: ph };
    case "about": return { kind: "about", heading: f.heading, body: f.body || f.subheading, placeholderFields: ph };
    case "services": return { kind: "services", heading: f.heading, intro: f.subheading, items: f.items.map((i, n) => ({ title: i.title, description: i.text, priceNote: null, icon: ICON_CYCLE[n % ICON_CYCLE.length]! })), placeholderFields: ph };
    case "features": return { kind: "features", heading: f.heading, intro: f.subheading, items: f.items.map((i) => ({ title: i.title, description: i.text })), steps: f.layout === "steps", placeholderFields: ph };
    case "gallery": return { kind: "gallery", heading: f.heading, intro: f.subheading, captions: f.items.map((i) => i.title), placeholderFields: ph };
    case "testimonials": return { kind: "testimonials", heading: f.heading, placeholderFields: ph };
    case "pricing": return { kind: "pricing", heading: f.heading, intro: f.subheading, tiers: f.items.map((i, n) => ({ name: i.title, price: i.extra || "Contact us for a quote", period: null, features: i.text.split(/\s*[;\n]\s*/).filter(Boolean), highlighted: n === 1 })), disclaimer: f.note, placeholderFields: ph };
    case "faq": return { kind: "faq", heading: f.heading, items: f.items.map((i) => ({ question: i.title, answer: i.text })), placeholderFields: ph };
    case "contact": return { kind: "contact", heading: f.heading, intro: f.subheading, submitLabel: f.ctaLabel, consentText: f.note, successMessage: f.body, placeholderFields: ph };
    case "map": return { kind: "map", heading: f.heading, placeholderFields: ph };
    case "social": return { kind: "social", heading: f.heading, placeholderFields: ph };
    case "cta": return { kind: "cta", heading: f.heading, body: f.body || f.subheading, cta: cta(f.ctaLabel, f.ctaHref) ?? { label: "Contact us", href: "#contact" }, placeholderFields: ph };
    case "blog-index": return { kind: "blog-index", heading: f.heading, intro: f.subheading, placeholderFields: ph };
  }
}

export function flatToContent(f: ContentFlatWire): ContentWire {
  return { ...f, pages: f.pages.map((p) => ({ ...p, sections: p.sections.map(flatToSection) })) };
}

const blank = { eyebrow: "", heading: "", subheading: "", body: "", note: "", ctaLabel: "", ctaHref: "", secondaryCtaLabel: "", secondaryCtaHref: "", items: [] as FlatSection["items"], layout: "default" as FlatSection["layout"], placeholderFields: [] as string[] };

/** Inverse mapping, used by the fixture provider so fixtures exercise the same flat path as real AI. */
export function sectionToFlat(s: SectionWire): FlatSection {
  const b = { ...blank, kind: s.kind, heading: "heading" in s ? s.heading : "", placeholderFields: s.placeholderFields };
  switch (s.kind) {
    case "hero": return { ...b, eyebrow: s.eyebrow, subheading: s.subheading, ctaLabel: s.primaryCta.label, ctaHref: s.primaryCta.href, secondaryCtaLabel: s.secondaryCta?.label ?? "", secondaryCtaHref: s.secondaryCta?.href ?? "" };
    case "about": return { ...b, body: s.body };
    case "services": return { ...b, subheading: s.intro, items: s.items.map((i) => ({ title: i.title, text: i.description, extra: "" })) };
    case "features": return { ...b, subheading: s.intro, items: s.items.map((i) => ({ title: i.title, text: i.description, extra: "" })), layout: s.steps ? "steps" : "default" };
    case "gallery": return { ...b, subheading: s.intro, items: s.captions.map((c) => ({ title: c, text: "", extra: "" })) };
    case "pricing": return { ...b, subheading: s.intro, note: s.disclaimer, items: s.tiers.map((t) => ({ title: t.name, text: t.features.join("; "), extra: t.price })) };
    case "faq": return { ...b, items: s.items.map((i) => ({ title: i.question, text: i.answer, extra: "" })) };
    case "contact": return { ...b, subheading: s.intro, ctaLabel: s.submitLabel, note: s.consentText, body: s.successMessage };
    case "cta": return { ...b, body: s.body, ctaLabel: s.cta.label, ctaHref: s.cta.href };
    case "blog-index": return { ...b, subheading: s.intro };
    default: return b;
  }
}
