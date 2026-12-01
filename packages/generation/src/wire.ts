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
  z.object({ kind: z.literal("features"), heading: z.string(), intro: z.string(), items: z.array(z.object({ title: z.string(), description: z.string() })), placeholderFields: z.array(z.string()) }),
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
