/**
 * Design guidelines as data (docs/design/DESIGN_PLAYBOOK.md). Three uses:
 *  1. prompt text (general rules + the matching industry playbook),
 *  2. deterministic enforcement on AI concepts (font pairing, non-text contrast, section order),
 *  3. a lint over generated content, recorded with each build and used by the design eval.
 * Industry playbooks are SiteForge's synthesis of the cited general guidelines applied to each
 * industry's visitor "top tasks". They are validated by the design eval, not by an external standard.
 */
import { FONT_PAIRINGS, isCuratedPairing, type ConceptBrief, type QuestionnaireSubmit, type SectionKind, type TemplateFamily } from "@siteforge/contracts";
import { contrastRatio, ensureContrast } from "@siteforge/renderer";
import type { ContentWire } from "./wire.js";

export const PLAYBOOK_VERSION = "playbook-v1.1";

export interface IndustryPlaybook {
  id: string;
  label: string;
  /** Matched against industry, description and service names (lower-cased). */
  match: RegExp;
  /** What visitors come to find out, in priority order (top tasks). */
  visitorTasks: string[];
  /** Home page sections that must be present (besides hero/contact), in a sensible order. */
  requiredSections: SectionKind[];
  /** Include an ordered "how it works" process (features section, steps layout). */
  process: boolean;
  primaryCta: string;
  /** Trust signals to surface ONLY when the customer supplied them. */
  trustSignals: string[];
  faqTopics: string[];
  families: TemplateFamily[];
  visual: string;
  imagery: string;
  copy: string[];
  avoid: string[];
}

export const GENERAL_PLAYBOOK: IndustryPlaybook = {
  id: "general",
  label: "General small business",
  match: /$^/,
  visitorTasks: ["What do you do and for whom?", "Why choose you?", "How do I get in touch?"],
  requiredSections: ["services", "about"],
  process: false,
  primaryCta: "Get in touch",
  trustSignals: ["years in business", "qualifications", "customer testimonials"],
  faqTopics: ["how to get started", "areas or customers served", "what happens after you get in touch"],
  families: ["modern-business", "minimal", "editorial"],
  visual: "Calm, credible and uncluttered.",
  imagery: "Real-looking scenes of the work or the people it is for.",
  copy: [],
  avoid: [],
};

export const PLAYBOOKS: IndustryPlaybook[] = [
  {
    id: "construction",
    label: "Construction, building and trades",
    match: /\b(build(er|ing)?s?|construct\w*|renovat\w*|carpent\w*|joiner\w*|roof\w*|plumb\w*|electric\w*|landscap\w*|concret\w*|deck\w*|tiler?s?|tiling|painter|painting and decorating|drainlay\w*|excavat\w*|fenc\w*|trades?(man|people)?)\b/,
    visitorTasks: [
      "Do you do my kind of job, in my area?",
      "Can I see work you have finished?",
      "How does the process work and how long does it take?",
      "Are you licensed and insured, and can I trust you with my property?",
      "How do I get a quote?",
    ],
    requiredSections: ["services", "features", "gallery", "about", "faq", "cta"],
    process: true,
    primaryCta: "Request a quote",
    trustSignals: ["trade licences or registrations", "insurance", "guarantees or warranties", "industry memberships", "years in business"],
    faqTopics: ["how quotes are prepared and whether they are fixed-price", "consents and permits", "typical timelines", "communication during the job", "service area"],
    families: ["bold-service", "modern-business"],
    visual: "Sturdy and practical: strong sans-serif headings, high-contrast blocks, one confident working colour (site orange, safety yellow, deep navy or charcoal). Square or slightly rounded corners, not playful pills.",
    imagery: "Finished projects and work in progress, tools and materials, the team on site. No generic handshake stock photos.",
    copy: [
      "Name the region or service area in the hero subheading or about section when it is given.",
      "Describe services by outcome (a dry roof, a bigger kitchen), then the scope.",
      "Write the process as 4–5 concrete steps from first call to handover.",
    ],
    avoid: ["Claims about licences, insurance, guarantees or years in business unless they are in the data", "Vague superlatives like 'best builders in town'"],
  },
  {
    id: "hospitality",
    label: "Food and hospitality",
    match: /\b(caf[eé]s?|coffee|restaurant\w*|bistro|bakery|bakeries|baker|catering|caterer|food truck|bar|pub|brewery|winery|deli|eatery|dining|takeaway|accommodation|b&b|lodge|motel|hotel)\b/,
    visitorTasks: ["What kind of food or stay is it?", "Opening hours and location", "Menu or what's on offer, with prices if given", "How to book or order"],
    requiredSections: ["about", "services", "gallery", "faq"],
    process: false,
    primaryCta: "Book a table",
    trustSignals: ["awards", "local sourcing", "dietary options", "reviews"],
    faqTopics: ["bookings and walk-ins", "dietary requirements", "parking and access", "groups and private events"],
    families: ["editorial", "premium-portfolio", "product-showcase"],
    visual: "Appetising and warm: generous imagery, warm or fresh palettes drawn from the food or setting, an expressive serif or friendly sans for headings.",
    imagery: "The food, drinks and room itself, in natural light.",
    copy: ["Lead with the experience (what you eat, how it feels), not the business history.", "If the CTA is 'call' or 'visit', use 'Call to book' or 'Find us' instead of 'Book a table'."],
    avoid: ["Invented dishes, prices or opening hours"],
  },
  {
    id: "health",
    label: "Health, wellness and fitness",
    match: /\b(physio\w*|clinic|health|medical|dent\w*|massage|chiropract\w*|osteopath\w*|wellness|yoga|pilates|fitness|gym|personal train\w*|nutrition\w*|therap\w*|counsel\w*|psycholog\w*|naturopath\w*|acupunct\w*|podiatr\w*|optometr\w*)\b/,
    visitorTasks: ["Can you help with my problem?", "Who will I see and are they qualified?", "What happens at the first appointment and what does it cost?", "How do I book?"],
    requiredSections: ["services", "about", "features", "faq"],
    process: true,
    primaryCta: "Book an appointment",
    trustSignals: ["professional registrations", "qualifications", "funding or insurance accepted"],
    faqTopics: ["what to expect at the first visit", "referrals", "cancellations", "accessibility of the premises"],
    families: ["modern-business", "minimal", "premium-portfolio"],
    visual: "Calm and reassuring: light backgrounds, soft greens, blues or warm neutrals, rounded corners, plenty of space.",
    imagery: "People in calm, real settings; the space; hands-on care. No graphic medical imagery.",
    copy: ["Use plain words for conditions and treatments and explain jargon.", "The process section describes a first visit: book, assessment, plan, follow-up."],
    avoid: ["Health outcome claims, cures or guarantees", "Fear-based messaging"],
  },
  {
    id: "professional",
    label: "Professional services",
    match: /\b(account\w*|bookkeep\w*|lawyer|legal|law firm|solicitor|consult\w*|advis\w*|financ\w*|tax|audit\w*|insurance broker|mortgage|real estate|property manag\w*|architect\w*|engineer\w*|recruit\w*|hr\b|it support|managed services)\b/,
    visitorTasks: ["Do you specialise in clients like me?", "What exactly do you handle?", "How do you work and what does it cost?", "Who are the people?"],
    requiredSections: ["services", "features", "about", "faq", "cta"],
    process: true,
    primaryCta: "Book a free consultation",
    trustSignals: ["professional memberships", "qualifications", "client sectors served"],
    faqTopics: ["how fees work", "what information to prepare", "switching from another provider", "response times"],
    families: ["modern-business", "editorial", "minimal"],
    visual: "Credible and precise: restrained palette (navy, deep green, charcoal) with one accent, clean sans or refined serif headings.",
    imagery: "The people and the place, working sessions. Avoid generic office stock.",
    copy: ["Lead with the client's situation and outcome, not a list of credentials.", "Only offer a 'free' consultation if the data says so; otherwise 'Book a consultation'."],
    avoid: ["Invented credentials, client names or results"],
  },
  {
    id: "beauty",
    label: "Beauty and personal care",
    match: /\b(salon|hair|barber\w*|beauty|nails?|spa\b|lash\w*|brow\w*|makeup|make-up|skin ?care|esthetic\w*|aesthetic\w*|tattoo\w*|groom\w*)\b/,
    visitorTasks: ["What treatments do you offer and for how much?", "What does your work look like?", "Who are the stylists or therapists?", "How do I book?"],
    requiredSections: ["services", "gallery", "about", "faq"],
    process: false,
    primaryCta: "Book now",
    trustSignals: ["qualifications", "products used", "hygiene standards"],
    faqTopics: ["booking and cancellations", "patch tests or consultations", "how long appointments take", "gift vouchers"],
    families: ["premium-portfolio", "editorial", "product-showcase"],
    visual: "Polished and personal: elegant serif or refined sans headings, a soft or bold signature colour, image-led layouts.",
    imagery: "Close-up results, the salon space, the team at work.",
    copy: ["Describe each service by the result and the experience."],
    avoid: ["Before/after or medical claims"],
  },
  {
    id: "creative",
    label: "Creative studios and portfolios",
    match: /\b(photograph\w*|videograph\w*|design(er|ers)? studio|graphic design\w*|illustrat\w*|artist|studio|art\b|ceramic\w*|potter\w*|interior design\w*|florist\w*|wedding\w*|music\w*|band|film\w*|animation)\b/,
    visitorTasks: ["Do I like your style?", "Have you done work like mine?", "What is it like to work with you?", "Are you available and how do I enquire?"],
    requiredSections: ["gallery", "services", "about", "features", "cta"],
    process: true,
    primaryCta: "Start a project",
    trustSignals: ["publications or exhibitions", "clients", "awards"],
    faqTopics: ["availability and lead times", "how pricing works", "usage rights", "what is included"],
    families: ["premium-portfolio", "minimal", "editorial"],
    visual: "Let the work lead: restrained interface, large imagery, distinctive typography with a point of view.",
    imagery: "The work itself, large, with minimal decoration.",
    copy: ["Keep copy short so the work carries the page."],
    avoid: ["Invented clients, publications or awards"],
  },
  {
    id: "retail",
    label: "Shops, makers and products",
    match: /\b(shop|store|boutique|retail|products?|maker|handmade|e-?commerce|online store|brand of|we sell|wholesale|garden centre|nursery)\b/,
    visitorTasks: ["What do you sell and what makes it different?", "Can I see the products?", "Where and how can I buy?", "Delivery, returns and stock questions"],
    requiredSections: ["services", "gallery", "about", "faq"],
    process: false,
    primaryCta: "Shop the range",
    trustSignals: ["materials and origin", "guarantees or returns policy", "reviews"],
    faqTopics: ["delivery", "returns", "custom orders", "stockists or visiting the shop"],
    families: ["product-showcase", "editorial", "minimal"],
    visual: "Product-first: bright, clean backgrounds, a confident accent, rounded geometric details.",
    imagery: "Products in use and in detail, in natural light.",
    copy: ["If there is no online store link, the CTA is an enquiry ('Ask about an order' or 'Visit the shop')."],
    avoid: ["Invented prices, stock levels or shipping terms"],
  },
  {
    id: "education",
    label: "Education, coaching and lessons",
    match: /\b(tutor\w*|coach\w*|lesson\w*|course\w*|teach\w*|training|school|academy|class(es)?|workshop\w*|mentor\w*|driving instruct\w*|language school|music lessons?)\b/,
    visitorTasks: ["Is this right for my level or my child?", "What is taught and how?", "Who teaches it?", "Times, format and cost", "How do I start?"],
    requiredSections: ["services", "features", "about", "faq", "cta"],
    process: true,
    primaryCta: "Book a trial lesson",
    trustSignals: ["qualifications", "teaching experience", "student testimonials"],
    faqTopics: ["levels and ages", "online or in person", "what to bring", "missed sessions"],
    families: ["modern-business", "product-showcase", "editorial"],
    visual: "Encouraging and clear: friendly sans headings, an optimistic palette, rounded shapes.",
    imagery: "Learning in progress, real settings, the teacher with students.",
    copy: ["The process section describes how a learner starts: first contact, assessment or trial, regular sessions, progress."],
    avoid: ["Guaranteed results or grades"],
  },
];

export function playbookFor(q: Pick<QuestionnaireSubmit, "industry" | "description" | "productsServices">): IndustryPlaybook {
  const industry = (q.industry ?? "").toLowerCase();
  const all = `${industry} ${q.description ?? ""} ${(q.productsServices ?? []).map((s) => s.name).join(" ")}`.toLowerCase();
  // The stated industry wins; the full text is the fallback.
  return PLAYBOOKS.find((p) => industry && p.match.test(industry)) ?? PLAYBOOKS.find((p) => p.match.test(all)) ?? GENERAL_PLAYBOOK;
}

/** Rules that apply to every site (distilled from WCAG 2.2, NN/g, GOV.UK content design, Google Search Central). */
export const GENERAL_RULES = `Design guidelines (${PLAYBOOK_VERSION}):
Page structure
- The hero answers "what is this, for whom, and what can I do here" within one screen: a specific headline (not a slogan), a one-sentence subheading naming the audience or area, and one primary call to action.
- One primary action per page, repeated near the end. Secondary actions are visually quieter.
- Order the home page by the visitor's questions (listed below), most important first. Finish with a short call-to-action band and then contact.
Copy (plain language)
- Front-load headings and sentences with the words visitors scan for. Headings state the point ("Fixed-price quotes within a week"), not a label ("Our approach").
- Sentences of 25 words or fewer; paragraphs of 1–3 sentences. Use "you" and "we". No jargon, no buzzwords, no exclamation marks.
- Button and link text says what happens ("Request a quote", "See our projects"). Never "Click here", "Learn more", "Submit" or "Read more" on their own.
- Services: 3–6 items, each with a title of 2–5 words and a one- or two-sentence description of the outcome.
- FAQ: 4–6 real questions in the visitor's words, answered directly in the first sentence. Choose questions the data lets you answer; skip a suggested topic rather than leave a gap.
- Only write what the data supports. Never put bracketed text, "TBC" or "add your …" instructions in visible copy. If an essential detail is missing (for example opening hours or prices), write one short generic line that points visitors to contact ("Message us for this week's hours") and list the field in placeholderFields.
- Don't refer to content that isn't on the page ("see our hours below", "listed above").
Visual system
- Palette roles: background and surface carry most of the page; primary is the action colour (buttons, key bands); accent is a small highlight. Primary must stand out clearly from the background.
- Use the industry's visual direction below as a starting point, but the three concepts must still differ.
- Heading/body font pairs must come from this list (heading: allowed bodies): ${Object.entries(FONT_PAIRINGS).map(([h, b]) => `${h}: ${b.join("/")}`).join("; ")}.
- typeScale 1.2–1.25 for compact, information-heavy sites; 1.333–1.414 only for airy, image-led or editorial concepts.
SEO
- seoTitle: the page topic first, then the business name; unique per page; at most 60 characters.
- seoDescription: one or two plain sentences that summarise the page and include the region if given; at most 155 characters.`;

export function playbookPrompt(pb: IndustryPlaybook): string {
  const lines = [
    `Industry playbook: ${pb.label}`,
    `- Visitors' questions, in priority order: ${pb.visitorTasks.join(" | ")}`,
    `- Home page must include: hero, ${pb.requiredSections.join(", ")}, contact (contact last).`,
    pb.process ? `- Include a process: a "features" section with layout "steps" and 3–5 ordered steps from first contact to result.` : null,
    `- Primary call to action: "${pb.primaryCta}" (adapt to the customer's chosen contact method if different).`,
    `- Trust signals to feature ONLY if the data contains them: ${pb.trustSignals.join(", ")}. Otherwise omit them; never imply them.`,
    `- Suggested FAQ topics (use only those the data lets you answer): ${pb.faqTopics.join("; ")}.`,
    `- Suitable template families: ${pb.families.join(", ")}. At least two of the three concepts should use one of these.`,
    `- Visual direction: ${pb.visual}`,
    `- Imagery: ${pb.imagery}`,
    ...pb.copy.map((c) => `- ${c}`),
    ...pb.avoid.map((a) => `- Avoid: ${a}`),
  ];
  return lines.filter(Boolean).join("\n");
}

// ---------------------------------------------------------------------------------------------
// Deterministic enforcement on AI concepts

export interface EnforcementNote { rule: string; detail: string }

/** Apply code-enforced design rules to a validated brief. Returns the corrected brief and what changed. */
export function enforceConceptRules(brief: ConceptBrief, q: Pick<QuestionnaireSubmit, "testimonials">, pb: IndustryPlaybook): { brief: ConceptBrief; notes: EnforcementNote[] } {
  const notes: EnforcementNote[] = [];
  const theme = structuredClone(brief.theme);

  if (!isCuratedPairing(theme.fonts.heading, theme.fonts.body)) {
    const body = FONT_PAIRINGS[theme.fonts.heading][0]!;
    notes.push({ rule: "font-pairing", detail: `${theme.fonts.heading}+${theme.fonts.body} → ${theme.fonts.heading}+${body}` });
    theme.fonts.body = body;
  }
  // WCAG 2.2 SC 1.4.11: the primary (button/band) colour needs 3:1 against the page background.
  if (contrastRatio(theme.colors.primary, theme.colors.background) < 3) {
    const fixed = ensureContrast(theme.colors.primary, theme.colors.background, 3).toUpperCase();
    notes.push({ rule: "non-text-contrast", detail: `primary ${theme.colors.primary} → ${fixed}` });
    theme.colors.primary = fixed;
  }

  const hasTestimonials = (q.testimonials?.length ?? 0) > 0;
  let plan: SectionKind[] = brief.sectionPlan.filter((k) => k !== "hero" && k !== "contact" && (hasTestimonials || k !== "testimonials"));
  for (const req of pb.requiredSections) {
    if (!plan.includes(req)) {
      notes.push({ rule: "required-section", detail: `added ${req}` });
      plan.push(req);
    }
  }
  // A closing CTA band sits directly before contact.
  if (plan.includes("cta")) plan = [...plan.filter((k) => k !== "cta"), "cta" as const];
  plan = [...new Set<SectionKind>(["hero", ...plan])].slice(0, 9);
  return { brief: { ...brief, theme, sectionPlan: [...plan, "contact"] }, notes };
}

// ---------------------------------------------------------------------------------------------
// Content lint (no AI). Recorded with each build; used by the design eval.

export interface LintIssue { rule: string; where: string; detail: string }

const VAGUE_CTA = /^(click here|learn more|read more|submit|more|here|go|send)$/i;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);

export function lintContent(content: ContentWire, pb: IndustryPlaybook): { issues: LintIssue[]; score: number; checks: number } {
  const issues: LintIssue[] = [];
  let checks = 0;
  const check = (ok: boolean, rule: string, where: string, detail: string) => { checks++; if (!ok) issues.push({ rule, where, detail }); };
  const home = content.pages.find((p) => p.id === "home");
  check(!!home, "home-page", "site", "no home page");
  const allSections = content.pages.flatMap((p) => p.sections.map((s) => ({ page: p.id, s })));
  if (home) {
    const kinds = home.sections.map((s) => s.kind);
    check(kinds[0] === "hero", "hero-first", "home", `first section is ${kinds[0]}`);
    // Required sections may live on the home page or on a dedicated page.
    for (const req of pb.requiredSections) check(allSections.some((x) => x.s.kind === req), "required-section", "site", `missing ${req}`);
    if (pb.process) check(allSections.some((x) => x.s.kind === "features" && x.s.steps), "process-steps", "site", "no ordered process section");
    const hero = home.sections.find((s) => s.kind === "hero");
    if (hero?.kind === "hero") {
      check(words(hero.heading).length <= 10, "hero-headline-length", "home.hero", `${words(hero.heading).length} words`);
      check(!!hero.primaryCta?.label, "hero-cta", "home.hero", "no primary call to action");
      check(words(hero.subheading).length <= 30, "hero-subheading-length", "home.hero", `${words(hero.subheading).length} words`);
    }
  }
  for (const p of content.pages) {
    check(p.seoTitle.length > 0 && p.seoTitle.length <= 60, "seo-title-length", p.id, `${p.seoTitle.length} chars`);
    check(p.seoDescription.length >= 50 && p.seoDescription.length <= 155, "seo-description-length", p.id, `${p.seoDescription.length} chars`);
  }
  const titles = content.pages.map((p) => p.seoTitle.toLowerCase());
  check(new Set(titles).size === titles.length, "seo-title-unique", "site", "duplicate seoTitle");
  for (const { page, s } of allSections) {
    const where = `${page}.${s.kind}`;
    const labels = [
      s.kind === "hero" ? s.primaryCta?.label : null,
      s.kind === "hero" ? s.secondaryCta?.label : null,
      s.kind === "cta" ? s.cta.label : null,
      s.kind === "contact" ? s.submitLabel : null,
    ].filter((x): x is string => !!x);
    for (const l of labels) check(!VAGUE_CTA.test(l.trim()), "descriptive-cta", where, `"${l}"`);
    const texts: string[] = [];
    if (s.kind === "about") texts.push(s.body);
    if (s.kind === "services" || s.kind === "features") texts.push(...s.items.map((i) => i.description));
    if (s.kind === "faq") texts.push(...s.items.map((i) => i.answer));
    const sentences = texts.flatMap((t) => t.split(/(?<=[.!?])\s+/)).filter((x) => x.trim());
    const long = sentences.filter((x) => words(x).length > 25);
    if (sentences.length) check(long.length / sentences.length <= 0.1, "sentence-length", where, `${long.length}/${sentences.length} sentences over 25 words`);
    if (s.kind === "services") check(s.items.length >= 2 && s.items.length <= 8, "services-count", where, `${s.items.length} items`);
    if (s.kind === "faq") check(s.items.length >= 3 && s.items.length <= 8, "faq-count", where, `${s.items.length} questions`);
    if (s.kind === "features" && s.steps) check(s.items.length >= 3 && s.items.length <= 6, "process-step-count", where, `${s.items.length} steps`);
    const visible = visibleStrings(s).join("\n");
    check(!/!/.test(visible.replace(/https?:\/\/\S+/g, "")), "no-exclamation", where, "exclamation mark");
    check(!/\[[^\]]{3,}\]|\b(add your|tbc|lorem ipsum)\b/i.test(visible), "visible-placeholder", where, (visible.match(/\[[^\]]{3,}\]|\b(add your|tbc|lorem ipsum)\b[^.]*/i) ?? [""])[0].slice(0, 80));
    check(!/\b(see|listed|shown|below|above)\b[^.]{0,30}\b(below|above)\b|\b(details|hours|prices|times) (below|above)\b/i.test(visible), "dangling-reference", where, "refers to content below/above");
  }
  return { issues, checks, score: checks ? Math.round(((checks - issues.length) / checks) * 100) : 100 };
}

/** Every visitor-visible string in a section (excludes hrefs and placeholderFields). */
function visibleStrings(s: ContentWire["pages"][number]["sections"][number]): string[] {
  const out: string[] = [];
  const walk = (v: unknown, key = "") => {
    if (key === "href" || key === "placeholderFields" || key === "kind" || key === "icon") return;
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach((x) => walk(x));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(s);
  return out;
}
