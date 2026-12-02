import { describe, expect, it } from "vitest";
import { CONCEPT_BRIEFS, QUESTIONNAIRES } from "@siteforge/testing";
import { ConceptBriefSchema, isCuratedPairing } from "@siteforge/contracts";
import { contrastRatio } from "@siteforge/renderer";
import { playbookFor, enforceConceptRules, lintContent, playbookPrompt, PLAYBOOKS, GENERAL_PLAYBOOK, GENERAL_RULES } from "../src/playbooks.js";
import type { ContentWire } from "../src/wire.js";

const pb = (id: string) => PLAYBOOKS.find((p) => p.id === id)!;

describe("playbookFor", () => {
  it.each([
    [{ industry: "Residential construction", description: "We build homes." }, "construction"],
    [{ industry: "Kitchen renovations", description: "Kitchens and bathrooms." }, "construction"],
    [{ industry: "Yoga studio", description: "Classes for all levels." }, "health"],
    [{ industry: "Wedding photography", description: "Natural light photos." }, "creative"],
    [{ industry: "Accounting", description: "Tax and bookkeeping for sole traders." }, "professional"],
    [{ industry: "Café", description: "Coffee and brunch." }, "hospitality"],
    [{ industry: "Hair salon", description: "Cuts and colour." }, "beauty"],
    [{ industry: "Maths tutoring", description: "NCEA support." }, "education"],
    [{ industry: "", description: "We are a friendly team that builds decks and fences." }, "construction"],
    [{ industry: "Something unusual", description: "We do a niche thing." }, "general"],
  ])("%o → %s", (q, id) => {
    expect(playbookFor(q).id).toBe(id);
  });

  it("prompt text names the required sections and the trust-signal rule", () => {
    const t = playbookPrompt(pb("construction"));
    expect(t).toContain("Request a quote");
    expect(t).toContain("ONLY if the data contains them");
    expect(GENERAL_RULES).toContain("25 words or fewer");
  });
});

describe("enforceConceptRules", () => {
  const base = CONCEPT_BRIEFS[0]!;

  it("replaces a non-curated font pairing with the heading's first curated body face", () => {
    const brief = { ...base, theme: { ...base.theme, fonts: { heading: "playfair-display" as const, body: "fraunces" as const } } };
    const r = enforceConceptRules(brief, {}, GENERAL_PLAYBOOK);
    expect(r.brief.theme.fonts).toEqual({ heading: "playfair-display", body: "inter" });
    expect(isCuratedPairing(r.brief.theme.fonts.heading, r.brief.theme.fonts.body)).toBe(true);
    expect(r.notes.map((n) => n.rule)).toContain("font-pairing");
  });

  it("raises primary to 3:1 against the background (WCAG 1.4.11)", () => {
    const brief = { ...base, theme: { ...base.theme, colors: { ...base.theme.colors, primary: "#F3E9C8", background: "#FFFFFF" } } };
    const r = enforceConceptRules(brief, {}, GENERAL_PLAYBOOK);
    expect(contrastRatio(r.brief.theme.colors.primary, "#FFFFFF")).toBeGreaterThanOrEqual(3);
  });

  it("normalises the section plan: hero first, required sections, no fake testimonials, CTA then contact last", () => {
    const brief = { ...base, sectionPlan: ["services", "testimonials", "cta", "hero", "about"] as typeof base.sectionPlan };
    const r = enforceConceptRules(brief, { testimonials: [] }, pb("construction"));
    const plan = r.brief.sectionPlan;
    expect(plan[0]).toBe("hero");
    expect(plan.at(-1)).toBe("contact");
    expect(plan.at(-2)).toBe("cta");
    expect(plan).not.toContain("testimonials");
    for (const k of pb("construction").requiredSections) expect(plan).toContain(k);
    expect(new Set(plan).size).toBe(plan.length);
    expect(ConceptBriefSchema.safeParse(r.brief).success).toBe(true);
  });

  it("keeps testimonials when the customer supplied some", () => {
    const brief = { ...base, sectionPlan: ["hero", "testimonials", "contact"] as typeof base.sectionPlan };
    const r = enforceConceptRules(brief, { testimonials: [{ quote: "Great", author: "A" }] }, GENERAL_PLAYBOOK);
    expect(r.brief.sectionPlan).toContain("testimonials");
  });
});

describe("lintContent", () => {
  const content = (overrides: Partial<ContentWire["pages"][number]> = {}): ContentWire => ({
    tagline: "t", footerText: "f", blogPosts: [],
    brandVoice: { summary: "s", traits: [], do: [], dont: [] },
    pages: [{
      id: "home", navLabel: "Home", slug: "", seoTitle: "Builders in Wellington | Harbourline", seoDescription: "New homes, renovations and extensions across Wellington, with fixed-price quotes and one site manager.",
      sections: [
        { kind: "hero", eyebrow: "", heading: "Homes built right, on time", subheading: "New homes and renovations across Wellington.", primaryCta: { label: "Request a quote", href: "#contact" }, secondaryCta: null, placeholderFields: [] },
        { kind: "services", heading: "What we build", intro: "", items: [{ title: "New homes", description: "From plans to keys.", priceNote: null, icon: "home" }, { title: "Renovations", description: "More space, same address.", priceNote: null, icon: "tool" }], placeholderFields: [] },
        { kind: "features", heading: "How it works", intro: "", steps: true, items: [{ title: "Call", description: "We talk." }, { title: "Quote", description: "Fixed price." }, { title: "Build", description: "Weekly updates." }], placeholderFields: [] },
        { kind: "contact", heading: "Talk to us", intro: "", submitLabel: "Send my enquiry", consentText: "I agree to be contacted.", successMessage: "Thanks.", placeholderFields: [] },
      ],
      ...overrides,
    }],
  });

  it("passes well-formed content", () => {
    const r = lintContent(content(), { ...GENERAL_PLAYBOOK, requiredSections: ["services"], process: true });
    expect(r.issues).toEqual([]);
    expect(r.score).toBe(100);
  });

  it("flags vague CTAs, long sentences, missing process and required sections", () => {
    const c = content();
    const hero = c.pages[0]!.sections[0]!;
    if (hero.kind === "hero") hero.primaryCta = { label: "Learn more", href: "#contact" };
    const svc = c.pages[0]!.sections[1]!;
    if (svc.kind === "services") svc.items[0]!.description = Array(30).fill("word").join(" ") + ".";
    c.pages[0]!.sections.splice(2, 1);
    const rules = lintContent(c, pb("construction")).issues.map((i) => i.rule);
    expect(rules).toEqual(expect.arrayContaining(["descriptive-cta", "sentence-length", "process-steps", "required-section"]));
  });
});

it("fixture questionnaires map to sensible playbooks", () => {
  expect(playbookFor(QUESTIONNAIRES.bakery).id).toBe("hospitality");
  expect(playbookFor(QUESTIONNAIRES.accounting).id).toBe("professional");
});

it("lint flags visible placeholders and dangling references (v1.1)", () => {
  const c: ContentWire = {
    tagline: "t", footerText: "f", blogPosts: [], brandVoice: { summary: "s", traits: [], do: [], dont: [] },
    pages: [{ id: "home", navLabel: "Home", slug: "", seoTitle: "Café in Napier | Tide & Toast", seoDescription: "Brunch, toasties and locally roasted coffee on Marine Parade, Napier. Dog-friendly courtyard.",
      sections: [
        { kind: "hero", eyebrow: "", heading: "Brunch by the sea", subheading: "On Marine Parade.", primaryCta: { label: "Find us", href: "#contact" }, secondaryCta: null, placeholderFields: [] },
        { kind: "faq", heading: "Questions", items: [
          { question: "When are you open?", answer: "Please check our opening hours below before you visit. [Add your opening hours here.]" },
          { question: "Dogs?", answer: "Yes, in the courtyard." }, { question: "Gluten-free?", answer: "Yes, ask at the counter." },
        ], placeholderFields: [] },
      ] }],
  };
  const rules = lintContent(c, GENERAL_PLAYBOOK).issues.map((i) => i.rule);
  expect(rules).toEqual(expect.arrayContaining(["visible-placeholder", "dangling-reference"]));
});
