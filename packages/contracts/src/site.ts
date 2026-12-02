import { z } from "zod";
import { LocalIdSchema, LocaleSchema, SafeUrlSchema, safeText, nonEmptyText, IdSchema } from "./primitives.js";
import { TemplateFamilySchema, ThemeSchema } from "./theme.js";

/**
 * Canonical site document (schemaVersion 1).
 * Everything rendered to a customer site comes from this validated structure: no raw HTML, CSS or JS.
 */

export const ProvenanceSchema = z.enum(["user", "ai_draft", "placeholder", "licensed", "sample"]);
export type Provenance = z.infer<typeof ProvenanceSchema>;

const Short = safeText(120);
const Medium = safeText(400);
const Long = safeText(4000);

const Cta = z.object({ label: nonEmptyText(60), href: SafeUrlSchema }).strict();
const ImageRef = z.object({ assetId: LocalIdSchema }).strict();

/** Content shapes per section kind (per locale). */
export const SectionContent = {
  hero: z
    .object({ eyebrow: Short.optional(), heading: nonEmptyText(160), subheading: Medium.optional(), primaryCta: Cta.optional(), secondaryCta: Cta.optional(), image: ImageRef.optional() })
    .strict(),
  about: z.object({ heading: nonEmptyText(160), body: Long, image: ImageRef.optional() }).strict(),
  services: z
    .object({
      heading: nonEmptyText(160),
      intro: Medium.optional(),
      items: z.array(z.object({ title: nonEmptyText(120), description: Medium, priceNote: Short.optional(), icon: z.enum(["star", "check", "bolt", "leaf", "heart", "shield", "chat", "tool", "home", "sun"]).optional() }).strict()).max(12),
    })
    .strict(),
  features: z
    .object({ heading: nonEmptyText(160), intro: Medium.optional(), items: z.array(z.object({ title: nonEmptyText(120), description: Medium }).strict()).max(12) })
    .strict(),
  gallery: z
    .object({ heading: nonEmptyText(160), intro: Medium.optional(), images: z.array(z.object({ assetId: LocalIdSchema, caption: Short.optional() }).strict()).max(24) })
    .strict(),
  testimonials: z
    .object({
      heading: nonEmptyText(160),
      items: z
        .array(
          z
            .object({
              quote: nonEmptyText(600),
              author: nonEmptyText(120),
              role: Short.optional(),
              /** True unless the customer supplied it. Sample testimonials are labelled and block live publishing. */
              isSample: z.boolean(),
            })
            .strict(),
        )
        .max(12),
    })
    .strict(),
  pricing: z
    .object({
      heading: nonEmptyText(160),
      intro: Medium.optional(),
      tiers: z
        .array(
          z
            .object({ name: nonEmptyText(80), price: nonEmptyText(40), period: Short.optional(), features: z.array(nonEmptyText(160)).max(12), highlighted: z.boolean().default(false), cta: Cta.optional() })
            .strict(),
        )
        .max(6),
      disclaimer: Medium.optional(),
    })
    .strict(),
  faq: z
    .object({ heading: nonEmptyText(160), items: z.array(z.object({ question: nonEmptyText(240), answer: Long }).strict()).max(20) })
    .strict(),
  contact: z
    .object({
      heading: nonEmptyText(160),
      intro: Medium.optional(),
      showForm: z.boolean(),
      fields: z.array(z.enum(["name", "email", "phone", "message"])).min(1).max(4),
      submitLabel: nonEmptyText(40),
      consentText: nonEmptyText(400),
      successMessage: nonEmptyText(200),
    })
    .strict(),
  map: z.object({ heading: nonEmptyText(160), addressLabel: Medium.optional(), mapUrl: SafeUrlSchema.optional() }).strict(),
  social: z.object({ heading: nonEmptyText(160) }).strict(),
  cta: z.object({ heading: nonEmptyText(160), body: Medium.optional(), cta: Cta }).strict(),
  "blog-index": z.object({ heading: nonEmptyText(160), intro: Medium.optional(), limit: z.number().int().min(1).max(50) }).strict(),
} as const;

export type SectionKind = keyof typeof SectionContent;
export const SECTION_KINDS = Object.keys(SectionContent) as SectionKind[];
export const SectionKindSchema = z.enum(SECTION_KINDS as [SectionKind, ...SectionKind[]]);

export const SECTION_VARIANTS: Record<SectionKind, readonly string[]> = {
  hero: ["split", "centered", "full-bleed", "stacked"],
  about: ["image-left", "image-right", "text-only"],
  services: ["cards", "list", "columns"],
  features: ["grid", "alternating", "steps"],
  gallery: ["grid", "masonry"],
  testimonials: ["cards", "single"],
  pricing: ["cards", "table"],
  faq: ["accordion", "two-column"],
  contact: ["split", "stacked"],
  map: ["link-card"],
  social: ["icons"],
  cta: ["banner", "card"],
  "blog-index": ["cards", "list"],
};

const sectionBase = {
  id: LocalIdSchema,
  visible: z.boolean().default(true),
  /** field name -> provenance; used for labelling and publish gating. */
  provenance: z.record(z.string().max(64), ProvenanceSchema).default({}),
};

function sectionOf<K extends SectionKind>(kind: K) {
  return z
    .object({
      ...sectionBase,
      kind: z.literal(kind),
      variant: z.string().refine((v) => SECTION_VARIANTS[kind].includes(v), { message: `Unknown ${kind} variant` }),
      content: z.record(LocaleSchema, SectionContent[kind]),
    })
    .strict();
}

export const SectionSchema = z.discriminatedUnion("kind", [
  sectionOf("hero"),
  sectionOf("about"),
  sectionOf("services"),
  sectionOf("features"),
  sectionOf("gallery"),
  sectionOf("testimonials"),
  sectionOf("pricing"),
  sectionOf("faq"),
  sectionOf("contact"),
  sectionOf("map"),
  sectionOf("social"),
  sectionOf("cta"),
  sectionOf("blog-index"),
]);
export type Section = z.infer<typeof SectionSchema>;
export type SectionOf<K extends SectionKind> = Extract<Section, { kind: K }>;

const SlugSchema = z.string().regex(/^[a-z0-9À-ɏЀ-ӿ-]{1,64}$/u, "Invalid slug");

export const PageSeoSchema = z.object({ title: nonEmptyText(70), description: safeText(170) }).strict();

export const PageSchema = z
  .object({
    id: LocalIdSchema,
    /** "home" page has no slug; other pages have a slug per locale. */
    slug: z.record(LocaleSchema, SlugSchema).default({}),
    navLabel: z.record(LocaleSchema, nonEmptyText(40)),
    seo: z.record(LocaleSchema, PageSeoSchema),
    showInNav: z.boolean().default(true),
    sections: z.array(SectionSchema).max(30),
  })
  .strict();
export type Page = z.infer<typeof PageSchema>;

export const BlogBlockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("p"), text: nonEmptyText(4000) }).strict(),
  z.object({ type: z.literal("h2"), text: nonEmptyText(160) }).strict(),
  z.object({ type: z.literal("h3"), text: nonEmptyText(160) }).strict(),
  z.object({ type: z.literal("quote"), text: nonEmptyText(1000) }).strict(),
  z.object({ type: z.literal("ul"), items: z.array(nonEmptyText(400)).min(1).max(30) }).strict(),
  z.object({ type: z.literal("image"), assetId: LocalIdSchema, caption: Short.optional() }).strict(),
]);

export const BlogPostSchema = z
  .object({
    id: LocalIdSchema,
    publishedAt: z.iso.date(),
    coverAssetId: LocalIdSchema.optional(),
    content: z.record(
      LocaleSchema,
      z.object({ title: nonEmptyText(160), slug: SlugSchema, excerpt: Medium, body: z.array(BlogBlockSchema).max(200), seoDescription: safeText(170) }).strict(),
    ),
    provenance: ProvenanceSchema.default("user"),
  })
  .strict();
export type BlogPost = z.infer<typeof BlogPostSchema>;

export const SiteAssetSchema = z
  .object({
    id: LocalIdSchema,
    kind: z.enum(["upload", "generated", "illustration", "logo"]),
    /** Path inside the static bundle, generated by the platform (never user supplied). */
    file: z.string().regex(/^assets\/[a-z0-9][a-z0-9._-]{0,120}$/),
    mime: z.enum(["image/png", "image/jpeg", "image/webp", "image/svg+xml"]),
    width: z.number().int().positive().max(10000),
    height: z.number().int().positive().max(10000),
    alt: z.record(LocaleSchema, safeText(300)),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    /** Private R2 key of the approved, sanitized source. */
    storageKey: z.string().max(300),
    licence: safeText(200),
  })
  .strict();
export type SiteAsset = z.infer<typeof SiteAssetSchema>;

export const TranslationStatusSchema = z.enum(["missing", "draft", "reviewed"]);

export const SiteSchema = z
  .object({
    schemaVersion: z.literal(1),
    template: TemplateFamilySchema,
    templateVersion: z.number().int().positive(),
    defaultLocale: LocaleSchema,
    locales: z
      .array(z.object({ code: LocaleSchema, enabled: z.boolean(), status: TranslationStatusSchema, dir: z.enum(["ltr", "rtl"]).default("ltr") }).strict())
      .min(1)
      .max(10),
    theme: ThemeSchema,
    business: z
      .object({
        name: nonEmptyText(120),
        tagline: z.record(LocaleSchema, safeText(160)).default({}),
        email: z.email().max(254).optional(),
        phone: safeText(40).optional(),
        address: safeText(300).optional(),
        mapUrl: SafeUrlSchema.optional(),
        social: z
          .array(z.object({ network: z.enum(["facebook", "instagram", "linkedin", "x", "youtube", "tiktok", "github", "website"]), url: SafeUrlSchema }).strict())
          .max(10)
          .default([]),
      })
      .strict(),
    logoAssetId: LocalIdSchema.optional(),
    pages: z.array(PageSchema).min(1).max(12),
    blog: z.object({ enabled: z.boolean(), posts: z.array(BlogPostSchema).max(200) }).strict().default({ enabled: false, posts: [] }),
    assets: z.array(SiteAssetSchema).max(200).default([]),
    footer: z.record(LocaleSchema, z.object({ text: safeText(300) }).strict()).default({}),
    privacy: z
      .object({
        analytics: z.enum(["off", "aggregate"]),
        consentBanner: z.boolean(),
        policyUrl: SafeUrlSchema.optional(),
      })
      .strict()
      .default({ analytics: "aggregate", consentBanner: false }),
    seo: z.object({ keywords: z.array(safeText(60)).max(20).default([]) }).strict().default({ keywords: [] }),
  })
  .strict()
  .superRefine((site, ctx) => {
    const codes = site.locales.map((l) => l.code);
    if (new Set(codes).size !== codes.length) ctx.addIssue({ code: "custom", message: "Duplicate locale", path: ["locales"] });
    if (!codes.includes(site.defaultLocale)) ctx.addIssue({ code: "custom", message: "defaultLocale must be in locales", path: ["defaultLocale"] });
    const pageIds = new Set<string>();
    const sectionIds = new Set<string>();
    const assetIds = new Set(site.assets.map((a) => a.id));
    if (assetIds.size !== site.assets.length) ctx.addIssue({ code: "custom", message: "Duplicate asset id", path: ["assets"] });
    if (site.pages[0]?.id !== "home") ctx.addIssue({ code: "custom", message: "First page must be 'home'", path: ["pages", 0, "id"] });
    site.pages.forEach((p, pi) => {
      if (pageIds.has(p.id)) ctx.addIssue({ code: "custom", message: "Duplicate page id", path: ["pages", pi, "id"] });
      pageIds.add(p.id);
      for (const loc of codes) {
        if (pi > 0 && site.locales.find((l) => l.code === loc)?.enabled && !p.slug[loc] && loc === site.defaultLocale)
          ctx.addIssue({ code: "custom", message: "Non-home page needs a slug in the default locale", path: ["pages", pi, "slug"] });
      }
      p.sections.forEach((s, si) => {
        const key = `${p.id}/${s.id}`;
        if (sectionIds.has(key)) ctx.addIssue({ code: "custom", message: "Duplicate section id", path: ["pages", pi, "sections", si, "id"] });
        sectionIds.add(key);
        for (const ref of collectAssetRefs(s)) {
          if (!assetIds.has(ref)) ctx.addIssue({ code: "custom", message: `Unknown asset ${ref}`, path: ["pages", pi, "sections", si] });
        }
      });
    });
    if (site.logoAssetId && !assetIds.has(site.logoAssetId)) ctx.addIssue({ code: "custom", message: "Unknown logo asset", path: ["logoAssetId"] });
  });
export type Site = z.infer<typeof SiteSchema>;

export function collectAssetRefs(section: Section): string[] {
  const refs: string[] = [];
  for (const c of Object.values(section.content) as Record<string, unknown>[]) {
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") {
        for (const [k, inner] of Object.entries(v)) {
          if (k === "assetId" && typeof inner === "string") refs.push(inner);
          else walk(inner);
        }
      }
    };
    walk(c);
  }
  return refs;
}

/** Site revision envelope stored in D1. */
export const SiteRevisionMetaSchema = z.object({
  id: IdSchema,
  projectId: IdSchema,
  version: z.number().int().positive(),
  parentRevisionId: IdSchema.nullable(),
  createdAt: z.string(),
  createdBy: z.string(),
  source: z.enum(["generation", "cms", "ai_edit", "rollback", "translation"]),
  validation: z.enum(["valid", "invalid"]),
  artifactHash: z.string().nullable(),
});
export type SiteRevisionMeta = z.infer<typeof SiteRevisionMetaSchema>;

export type SectionContentOf<K extends SectionKind> = z.infer<(typeof SectionContent)[K]>;
