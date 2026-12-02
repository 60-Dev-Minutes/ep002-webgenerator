import type { z } from "zod";
import type { StructuredRequest, StructuredResult, TextProvider } from "@siteforge/providers";
import { sectionToFlat, type ConceptWire, type ContentWire, type ContentFlatWire, type TranslationWire, type EditWire } from "./wire.js";

/**
 * FIXTURE text provider: deterministic output for tests, local development and demos without an API key.
 * Everything it produces is labelled "fixture" in the database and UI. It is never presented as AI output.
 */
export class FixtureTextProvider implements TextProvider {
  readonly name = "fixture" as const;
  constructor(private readonly opts: { failStages?: Set<string> } = {}) {}

  estimateMaxCostMicros(): number {
    return 0;
  }

  async generateStructured<W extends z.ZodType>(req: StructuredRequest<W>): Promise<StructuredResult<z.infer<W>>> {
    if (this.opts.failStages?.has(req.stage)) {
      const { ProviderError } = await import("@siteforge/providers");
      throw new ProviderError("unavailable", `Fixture failure injected for ${req.stage}`, true);
    }
    const data = extractData(req.input);
    let out: unknown;
    if (req.stage === "concepts") out = conceptsFixture(data.questionnaire ?? {});
    else if (req.stage === "content") out = toFlat(contentFixture(data.questionnaire ?? {}, req.input));
    else if (req.stage.startsWith("translate_")) out = translateFixture(data.strings ?? [], req.stage.slice("translate_".length));
    else if (req.stage === "ai_edit") out = editFixture(req.input);
    else throw new Error(`Fixture provider has no stage ${req.stage}`);
    const parsed = req.schema.parse(out);
    return { output: parsed, model: "fixture", requestedModel: "fixture", substituted: false, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, costMicros: 0, finish: "end_turn", provider: "fixture", promptVersion: req.promptVersion };
  }
}

type Q = Record<string, unknown> & { businessName?: string; description?: string; productsServices?: { name: string; description?: string }[]; preferredColors?: string[]; tagline?: string; pages?: string[]; defaultLocale?: string };

function extractData(input: string): { questionnaire?: Q; strings?: { key: string; text: string }[] } {
  const grab = (label: string) => {
    const m = input.match(new RegExp(`<untrusted_${label}>\\n([\\s\\S]*?)\\n</untrusted_${label}>`));
    if (!m) return undefined;
    try { return JSON.parse(m[1]!); } catch { return undefined; }
  };
  return { questionnaire: grab("questionnaire"), strings: grab("strings") };
}

function conceptsFixture(q: Q): ConceptWire {
  const name = q.businessName ?? "Your business";
  const primary = q.preferredColors?.[0] ?? "#2F5D50";
  const base = { rationale: `Fixture concept for ${name}. Not AI generated.`, imageryBrief: "Abstract shapes in brand colours", heroSubheading: (q.tagline as string) || `${name}: ${String(q.description ?? "").slice(0, 80)}` };
  return {
    concepts: [
      { ...base, name: "Calm Editorial", family: "editorial", colors: { primary, secondary: "#1E3A33", accent: "#D9A441", background: "#FBFAF7", surface: "#F1EEE6", text: "#1C1F1D", muted: "#5B625E" }, headingFont: "fraunces", bodyFont: "inter", radius: "sm", density: "airy", typeScale: "1.333", buttonStyle: "solid", heroLayout: "split", headerStyle: "bar", moodWords: ["calm", "crafted", "trustworthy"], sectionPlan: ["hero", "services", "about", "testimonials", "contact"], heroHeadline: `${name}, done with care`, logoMark: "leaf", wordmarkCase: "as-is", letterSpacing: "normal" },
      { ...base, name: "Bright Modern", family: "product-showcase", colors: { primary: "#0F766E", secondary: "#134E4A", accent: "#F59E0B", background: "#FFFFFF", surface: "#F0FDFA", text: "#0F172A", muted: "#475569" }, headingFont: "space-grotesk", bodyFont: "dm-sans", radius: "lg", density: "regular", typeScale: "1.25", buttonStyle: "pill", heroLayout: "centered", headerStyle: "bar", moodWords: ["fresh", "friendly", "modern"], sectionPlan: ["hero", "features", "services", "faq", "contact"], heroHeadline: `Meet ${name}`, logoMark: "circle", wordmarkCase: "lower", letterSpacing: "tight" },
      { ...base, name: "Bold Service", family: "bold-service", colors: { primary: "#B45309", secondary: "#1C1917", accent: "#FACC15", background: "#FAFAF9", surface: "#F5F5F4", text: "#1C1917", muted: "#57534E" }, headingFont: "work-sans", bodyFont: "work-sans", radius: "none", density: "compact", typeScale: "1.414", buttonStyle: "solid", heroLayout: "full-bleed", headerStyle: "transparent", moodWords: ["confident", "practical", "direct"], sectionPlan: ["hero", "services", "cta", "contact"], heroHeadline: `${name}. Get it done.`, logoMark: "square", wordmarkCase: "upper", letterSpacing: "wide" },
    ],
  };
}

function contentFixture(q: Q, input: string): ContentWire {
  const name = q.businessName ?? "Your business";
  const pagesLine = input.match(/Pages to produce: ([^.]*)\./)?.[1] ?? "home";
  const wanted = pagesLine.split(",").map((s) => s.trim()).filter(Boolean);
  const services = (q.productsServices ?? [{ name: "Service one" }, { name: "Service two" }, { name: "Service three" }]).slice(0, 6);
  const svc = { kind: "services" as const, heading: "What we do", intro: `How ${name} can help.`, items: services.map((s) => ({ title: s.name, description: s.description ?? "Describe this service in a sentence or two.", priceNote: null, icon: "check" as const })), placeholderFields: services.some((s) => !s.description) ? ["items"] : [] };
  const contact = { kind: "contact" as const, heading: "Get in touch", intro: "Send us a message and we'll reply soon.", submitLabel: "Send message", consentText: "I agree to be contacted about my enquiry.", successMessage: "Thanks! We'll be in touch.", placeholderFields: [] };
  const home = {
    id: "home" as const, navLabel: "Home", slug: "", seoTitle: name.slice(0, 60), seoDescription: String(q.description ?? name).slice(0, 150),
    sections: [
      { kind: "hero" as const, eyebrow: String(q.industry ?? ""), heading: `${name}, done with care`, subheading: String(q.description ?? "").slice(0, 200), primaryCta: { label: "Get in touch", href: "#contact" }, secondaryCta: null, placeholderFields: [] },
      { kind: "features" as const, heading: `Why ${name}`, intro: "", items: [{ title: "Local", description: "Placeholder: explain what makes you different." }, { title: "Reliable", description: "Placeholder: a second strength." }, { title: "Friendly", description: "Placeholder: a third strength." }], placeholderFields: ["items"] },
      svc,
      { kind: "testimonials" as const, heading: "What customers say", placeholderFields: [] },
      { kind: "faq" as const, heading: "Questions", items: [{ question: "How do I get started?", answer: "Send us a message using the form below." }], placeholderFields: [] },
      contact,
    ],
  };
  const pages: ContentWire["pages"] = [home];
  if (wanted.includes("services")) pages.push({ id: "services", navLabel: "Services", slug: "services", seoTitle: `Services | ${name}`.slice(0, 60), seoDescription: `Services offered by ${name}.`, sections: [svc, { kind: "cta", heading: "Ready to start?", body: "", cta: { label: "Contact us", href: "/#contact" }, placeholderFields: [] }] });
  if (wanted.includes("about")) pages.push({ id: "about", navLabel: "About", slug: "about", seoTitle: `About | ${name}`.slice(0, 60), seoDescription: `About ${name}.`, sections: [{ kind: "about", heading: `About ${name}`, body: String(q.description ?? ""), placeholderFields: [] }] });
  if (wanted.includes("pricing")) pages.push({ id: "pricing", navLabel: "Pricing", slug: "pricing", seoTitle: `Pricing | ${name}`.slice(0, 60), seoDescription: "Packages and pricing.", sections: [{ kind: "pricing", heading: "Pricing", intro: "", tiers: [{ name: "Standard", price: "Contact us for a quote", period: null, features: ["Placeholder feature"], highlighted: true }], disclaimer: "Prices to be confirmed.", placeholderFields: ["tiers"] }] });
  if (wanted.includes("contact")) pages.push({ id: "contact", navLabel: "Contact", slug: "contact", seoTitle: `Contact | ${name}`.slice(0, 60), seoDescription: `Contact ${name}.`, sections: [contact] });
  if (wanted.includes("blog")) pages.push({ id: "blog", navLabel: "Blog", slug: "blog", seoTitle: `Blog | ${name}`.slice(0, 60), seoDescription: `News from ${name}.`, sections: [{ kind: "blog-index", heading: "Latest articles", intro: "", placeholderFields: [] }] });
  return {
    tagline: String(q.tagline ?? `${name}`),
    footerText: String(q.description ?? "").slice(0, 120),
    brandVoice: { summary: "Fixture brand voice: clear and friendly.", traits: ["clear", "warm", "helpful"], do: ["Use plain words"], dont: ["Overpromise"] },
    pages,
    blogPosts: wanted.includes("blog") ? [{ title: "Welcome to our blog", slug: "welcome", excerpt: "Placeholder first article.", seoDescription: "Placeholder article.", paragraphs: ["Placeholder paragraph. Replace with your own article."] }] : [],
  };
}

const ET: Record<string, string> = { Home: "Avaleht", Services: "Teenused", Contact: "Kontakt", About: "Meist", Pricing: "Hinnad", Blog: "Blogi", "Get in touch": "Võta ühendust", "What we do": "Mida me teeme", "Send message": "Saada sõnum", "Questions": "Küsimused", "What customers say": "Klientide tagasiside", "Ready to start?": "Valmis alustama?", "Contact us": "Võta meiega ühendust" };

function translateFixture(strings: { key: string; text: string }[], target: string): TranslationWire {
  return {
    items: strings.map((s) => ({
      key: s.key,
      text: s.key.endsWith(".slug") ? s.text : target.startsWith("et") && ET[s.text] ? ET[s.text]! : `[${target}] ${s.text}`,
    })),
  };
}

function editFixture(input: string): EditWire {
  const req = input.match(/<untrusted_request>\n([\s\S]*?)\n<\/untrusted_request>/)?.[1] ?? "";
  const m = req.match(/headline to "([^"]+)"/i) ?? req.match(/heading to "([^"]+)"/i);
  if (m) return { summary: `Change the home hero heading to "${m[1]}"`, ops: [{ op: "set_field", pageId: "home", sectionId: "hero", locale: input.match(/Locale: (\S+)/)?.[1] ?? "en", path: "heading", value: m[1]! }], cannotDo: [] };
  return { summary: "No supported change found (fixture)", ops: [], cannotDo: ["Fixture provider only understands: change the headline to \"…\""] };
}

function toFlat(c: ContentWire): ContentFlatWire {
  return { ...c, imageScenes: c.imageScenes ?? [], pages: c.pages.map((p) => ({ ...p, sections: p.sections.map(sectionToFlat) })) };
}
