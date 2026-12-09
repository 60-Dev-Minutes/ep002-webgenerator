import { z } from "zod";
import { LocaleSchema, SafeUrlSchema, safeText, nonEmptyText, HexColorSchema, IdSchema } from "./primitives.js";

export const QUESTIONNAIRE_SCHEMA_VERSION = 1;

export const GoalSchema = z.enum(["leads", "information", "sales_enquiries", "portfolio", "bookings_enquiries"]);
export const CtaTypeSchema = z.enum(["contact_form", "call", "email", "visit", "external_link"]);
export const ToneSchema = z.enum(["friendly", "professional", "playful", "luxurious", "technical", "warm", "bold", "calm"]);

const contactFields = {
  phone: safeText(40).optional(),
  address: safeText(300).optional(),
  mapUrl: SafeUrlSchema.optional().or(z.literal("")),
  bookingUrl: SafeUrlSchema.optional().or(z.literal("")),
};
/**
 * Autosave runs while the user is still typing, so a draft accepts a half-typed email ("info@acme").
 * The submit schema requires a valid address before generation.
 */
const ContactDraftSchema = z.object({ email: safeText(254).optional(), ...contactFields }).strict();
const ContactSubmitSchema = z.object({ email: z.email("Enter a valid email address, e.g. hello@example.com").max(254).optional().or(z.literal("")), ...contactFields }).strict();

/**
 * Draft questionnaire: every field optional so autosave can store partial input.
 * `QuestionnaireSubmitSchema` enforces the minimum required for generation.
 */
export const QuestionnaireDraftSchema = z
  .object({
    businessName: safeText(120).optional(),
    tagline: safeText(160).optional(),
    industry: safeText(120).optional(),
    description: safeText(3000).optional(),
    productsServices: z.array(z.object({ name: nonEmptyText(120), description: safeText(500).optional(), priceNote: safeText(60).optional() }).strict()).max(20).optional(),
    targetAudience: safeText(1000).optional(),
    region: safeText(200).optional(),
    goals: z.array(GoalSchema).max(5).optional(),
    ctaType: CtaTypeSchema.optional(),
    contact: ContactDraftSchema.optional(),
    pages: z.array(z.enum(["home", "about", "services", "pricing", "gallery", "testimonials", "faq", "contact", "blog"])).max(9).optional(),
    singlePage: z.boolean().optional(),
    existingCopy: safeText(10000).optional(),
    factualClaims: safeText(3000).optional(),
    testimonials: z.array(z.object({ quote: nonEmptyText(600), author: nonEmptyText(120), role: safeText(120).optional() }).strict()).max(10).optional(),
    defaultLocale: LocaleSchema.optional(),
    locales: z.array(LocaleSchema).max(6).optional(),
    tone: z.array(ToneSchema).max(3).optional(),
    styleDescriptors: safeText(500).optional(),
    preferredColors: z.array(HexColorSchema).max(5).optional(),
    dislikedColors: z.array(HexColorSchema).max(5).optional(),
    colorNotes: safeText(300).optional(),
    fontNotes: safeText(300).optional(),
    /** Reference links are stored as text only and never fetched (MVP). */
    layoutReferences: z.array(safeText(500)).max(5).optional(),
    logoAssetId: IdSchema.optional(),
    preserveLogo: z.boolean().optional(),
    photoAssetIds: z.array(IdSchema).max(20).optional(),
    brandGuidelines: safeText(3000).optional(),
    accessibilityNeeds: safeText(1000).optional(),
    social: z.array(z.object({ network: z.enum(["facebook", "instagram", "linkedin", "x", "youtube", "tiktok", "github", "website"]), url: SafeUrlSchema }).strict()).max(10).optional(),
    seoKeywords: z.array(safeText(60)).max(20).optional(),
    contactConsent: z.boolean().optional(),
    domainSuggestions: z.array(safeText(253)).max(5).optional(),
    /** Whether the shareable demo may show real business details. Default false → sanitized. */
    showRealDataInPreview: z.boolean().optional(),
    uploadRightsAttested: z.boolean().optional(),
  })
  .strict();
export type QuestionnaireDraft = z.infer<typeof QuestionnaireDraftSchema>;

export const QuestionnaireSubmitSchema = QuestionnaireDraftSchema.extend({
  businessName: nonEmptyText(120),
  description: nonEmptyText(3000).refine((s) => s.trim().length >= 20, { message: "Please describe the business in at least 20 characters" }),
  goals: z.array(GoalSchema).min(1).max(5),
  defaultLocale: LocaleSchema,
  locales: z.array(LocaleSchema).min(1).max(6),
  contact: ContactSubmitSchema.optional(),
}).superRefine((q, ctx) => {
  if (!q.locales.includes(q.defaultLocale)) ctx.addIssue({ code: "custom", path: ["locales"], message: "Locales must include the default locale" });
  const hasUploads = Boolean(q.logoAssetId) || (q.photoAssetIds?.length ?? 0) > 0;
  if (hasUploads && !q.uploadRightsAttested) ctx.addIssue({ code: "custom", path: ["uploadRightsAttested"], message: "Confirm you have the rights to the uploaded files" });
});
export type QuestionnaireSubmit = z.infer<typeof QuestionnaireSubmitSchema>;
