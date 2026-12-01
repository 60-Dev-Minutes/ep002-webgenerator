import type { Site, QuestionnaireSubmit, ConceptBrief } from "@siteforge/contracts";

/** SYNTHETIC fixtures only. Businesses, people and contact details are fictional. */

export const QUESTIONNAIRES: Record<"landscaping" | "bakery" | "accounting", QuestionnaireSubmit> = {
  landscaping: {
    businessName: "Kōwhai Garden Studio",
    tagline: "Native gardens that look after themselves",
    industry: "Landscape design",
    description: "A small Wellington studio designing low-maintenance native gardens for homes and cafés. We plan, plant and maintain.",
    productsServices: [
      { name: "Garden design", description: "Site visit, concept plan and planting schedule." },
      { name: "Native planting", description: "Sourcing and planting eco-sourced natives." },
      { name: "Seasonal maintenance", description: "Pruning, mulching and weeding visits." },
    ],
    targetAudience: "Homeowners and small hospitality businesses in the Wellington region",
    region: "Wellington, New Zealand",
    goals: ["leads"],
    ctaType: "contact_form",
    contact: { email: "hello@example.com", phone: "+64 4 000 0000" },
    pages: ["home", "services", "contact"],
    singlePage: false,
    defaultLocale: "en-NZ",
    locales: ["en-NZ", "et"],
    tone: ["warm", "professional"],
    styleDescriptors: "natural, calm, earthy",
    preferredColors: ["#2F5D50"],
    showRealDataInPreview: false,
    uploadRightsAttested: false,
  },
  bakery: {
    businessName: "Leib & Co Bakery",
    industry: "Artisan bakery",
    description: "Family bakery making Estonian-style rye bread and pastries, selling at weekend markets and to local cafés.",
    goals: ["information", "sales_enquiries"],
    defaultLocale: "et",
    locales: ["et", "en-NZ"],
    tone: ["warm", "playful"],
    productsServices: [{ name: "Rye bread" }, { name: "Cinnamon buns" }, { name: "Café wholesale" }],
  },
  accounting: {
    businessName: "Northline Advisory",
    industry: "Accounting for small businesses",
    description: "Fixed-fee bookkeeping, GST returns and year-end accounts for sole traders and small companies.",
    goals: ["leads", "information"],
    defaultLocale: "en-NZ",
    locales: ["en-NZ"],
    tone: ["professional", "calm"],
    productsServices: [{ name: "Bookkeeping" }, { name: "GST returns" }, { name: "Year-end accounts" }],
  },
};

export const CONCEPT_BRIEFS: ConceptBrief[] = [
  {
    name: "Fern & Stone",
    family: "editorial",
    theme: {
      colors: { primary: "#2F5D50", secondary: "#1E3A33", accent: "#D9A441", background: "#FBFAF7", surface: "#F1EEE6", text: "#1C1F1D", muted: "#5B625E" },
      fonts: { heading: "fraunces", body: "inter" },
      radius: "sm", density: "airy", typeScale: 1.333, buttonStyle: "solid", heroLayout: "split", headerStyle: "bar",
    },
    rationale: "Editorial serif headings and generous whitespace give a calm, crafted feel suited to garden design.",
    moodWords: ["calm", "natural", "crafted"],
    imageryBrief: "Close-up native foliage, soft morning light",
    sectionPlan: ["hero", "services", "about", "testimonials", "contact"],
    heroHeadline: "Native gardens that look after themselves",
    heroSubheading: "Design, planting and care for Wellington homes and cafés.",
    logoConcept: { mark: "leaf", wordmarkCase: "as-is", letterSpacing: "normal" },
  },
  {
    name: "Bright Canopy",
    family: "product-showcase",
    theme: {
      colors: { primary: "#0F766E", secondary: "#134E4A", accent: "#F59E0B", background: "#FFFFFF", surface: "#F0FDFA", text: "#0F172A", muted: "#475569" },
      fonts: { heading: "space-grotesk", body: "dm-sans" },
      radius: "lg", density: "regular", typeScale: 1.25, buttonStyle: "pill", heroLayout: "centered", headerStyle: "bar",
    },
    rationale: "Modern geometric type and a bright accent present the studio as fresh and approachable.",
    moodWords: ["fresh", "friendly", "modern"],
    imageryBrief: "Bright planted courtyards",
    sectionPlan: ["hero", "features", "services", "pricing", "contact"],
    heroHeadline: "Gardens that grow with you",
    heroSubheading: "Low-maintenance native landscapes, planned and planted for you.",
    logoConcept: { mark: "circle", wordmarkCase: "lower", letterSpacing: "tight" },
  },
  {
    name: "Bold Roots",
    family: "bold-service",
    theme: {
      colors: { primary: "#B45309", secondary: "#1C1917", accent: "#FACC15", background: "#FAFAF9", surface: "#F5F5F4", text: "#1C1917", muted: "#57534E" },
      fonts: { heading: "work-sans", body: "work-sans" },
      radius: "none", density: "compact", typeScale: 1.414, buttonStyle: "solid", heroLayout: "full-bleed", headerStyle: "transparent",
    },
    rationale: "High-contrast blocks and uppercase headings communicate confidence and hands-on service.",
    moodWords: ["confident", "practical", "strong"],
    imageryBrief: "Work in progress, tools and soil",
    sectionPlan: ["hero", "services", "testimonials", "cta", "contact"],
    heroHeadline: "We plant. You relax.",
    heroSubheading: "Native garden design and maintenance across Wellington.",
    logoConcept: { mark: "square", wordmarkCase: "upper", letterSpacing: "wide" },
  },
];

const L = ["en-NZ", "et"] as const;

export function fixtureSite(overrides: Partial<Site> = {}): Site {
  const site: Site = {
    schemaVersion: 1,
    template: "editorial",
    templateVersion: 1,
    defaultLocale: "en-NZ",
    locales: [
      { code: "en-NZ", enabled: true, status: "reviewed", dir: "ltr" },
      { code: "et", enabled: true, status: "reviewed", dir: "ltr" },
    ],
    theme: CONCEPT_BRIEFS[0]!.theme,
    business: {
      name: "Kōwhai Garden Studio",
      tagline: { "en-NZ": "Native gardens that look after themselves", et: "Kodumaised aiad, mis hoolitsevad iseenda eest" },
      email: "hello@example.com",
      phone: "+64 4 000 0000",
      address: "1 Example Street, Wellington",
      mapUrl: "https://www.openstreetmap.org/#map=15/-41.29/174.78",
      social: [{ network: "instagram", url: "https://instagram.com/example" }],
    },
    pages: [
      {
        id: "home",
        slug: {},
        navLabel: { "en-NZ": "Home", et: "Avaleht" },
        seo: {
          "en-NZ": { title: "Kōwhai Garden Studio | Native garden design", description: "Low-maintenance native gardens in Wellington." },
          et: { title: "Kōwhai Garden Studio | Kodumaiste aedade kujundus", description: "Vähese hooldusega kodumaised aiad Wellingtonis." },
        },
        showInNav: true,
        sections: [
          { id: "hero", kind: "hero", variant: "split", visible: true, provenance: { heading: "ai_draft" }, content: {
            "en-NZ": { eyebrow: "Wellington garden studio", heading: "Native gardens that look after themselves", subheading: "Design, planting and seasonal care.", primaryCta: { label: "Get a quote", href: "#contact" }, secondaryCta: { label: "Our services", href: "/services/" } },
            et: { eyebrow: "Wellingtoni aiastuudio", heading: "Kodumaised aiad, mis hoolitsevad iseenda eest", subheading: "Kujundus, istutamine ja hooajaline hooldus.", primaryCta: { label: "Küsi pakkumist", href: "#contact" }, secondaryCta: { label: "Teenused", href: "/et/teenused/" } },
          } },
          { id: "features", kind: "features", variant: "grid", visible: true, provenance: {}, content: {
            "en-NZ": { heading: "Why natives", items: [{ title: "Less water", description: "Adapted to local conditions." }, { title: "More birds", description: "Food and shelter for native birds." }] },
            et: { heading: "Miks kodumaised taimed", items: [{ title: "Vähem vett", description: "Kohanenud kohalike oludega." }, { title: "Rohkem linde", description: "Toit ja varjupaik lindudele." }] },
          } },
          { id: "gallery", kind: "gallery", variant: "grid", visible: true, provenance: {}, content: {
            "en-NZ": { heading: "Recent gardens", images: [{ assetId: "img-garden-1", caption: "Courtyard planting" }] },
            et: { heading: "Hiljutised aiad", images: [{ assetId: "img-garden-1", caption: "Siseõue istutus" }] },
          } },
          { id: "testimonials", kind: "testimonials", variant: "cards", visible: true, provenance: {}, content: {
            "en-NZ": { heading: "What clients say", items: [{ quote: "Our courtyard has never looked better.", author: "Sample Client", isSample: true }] },
            et: { heading: "Klientide tagasiside", items: [{ quote: "Meie siseõu pole kunagi paremini välja näinud.", author: "Näidisklient", isSample: true }] },
          } },
          { id: "pricing", kind: "pricing", variant: "cards", visible: true, provenance: {}, content: {
            "en-NZ": { heading: "Packages", tiers: [{ name: "Design", price: "From $450", features: ["Site visit", "Concept plan"], highlighted: false }, { name: "Design + planting", price: "Quote", features: ["Everything in Design", "Planting"], highlighted: true, cta: { label: "Ask us", href: "#contact" } }], disclaimer: "Indicative prices, GST inclusive." },
            et: { heading: "Paketid", tiers: [{ name: "Kujundus", price: "Alates 450 $", features: ["Kohapealne visiit", "Kontseptsiooniplaan"], highlighted: false }, { name: "Kujundus + istutus", price: "Pakkumine", features: ["Kõik kujunduspaketist", "Istutus"], highlighted: true, cta: { label: "Küsi", href: "#contact" } }], disclaimer: "Hinnangulised hinnad koos käibemaksuga." },
          } },
          { id: "faq", kind: "faq", variant: "accordion", visible: true, provenance: {}, content: {
            "en-NZ": { heading: "Questions", items: [{ question: "Do you work outside Wellington?", answer: "Within the wider region, yes." }] },
            et: { heading: "Küsimused", items: [{ question: "Kas töötate ka väljaspool Wellingtoni?", answer: "Jah, laiemas piirkonnas." }] },
          } },
          { id: "map", kind: "map", variant: "link-card", visible: true, provenance: {}, content: { "en-NZ": { heading: "Find us" }, et: { heading: "Leia meid" } } },
          { id: "social", kind: "social", variant: "icons", visible: true, provenance: {}, content: { "en-NZ": { heading: "Follow along" }, et: { heading: "Jälgi meid" } } },
          { id: "blog", kind: "blog-index", variant: "cards", visible: true, provenance: {}, content: { "en-NZ": { heading: "From the journal", limit: 3 }, et: { heading: "Ajaveebist", limit: 3 } } },
          { id: "contact", kind: "contact", variant: "split", visible: true, provenance: {}, content: {
            "en-NZ": { heading: "Get in touch", intro: "Tell us about your garden.", showForm: true, fields: ["name", "email", "message"], submitLabel: "Send", consentText: "I agree to be contacted about my enquiry.", successMessage: "Thanks! We'll be in touch." },
            et: { heading: "Võta ühendust", intro: "Räägi meile oma aiast.", showForm: true, fields: ["name", "email", "message"], submitLabel: "Saada", consentText: "Nõustun, et minuga võetakse päringu osas ühendust.", successMessage: "Aitäh! Võtame peagi ühendust." },
          } },
        ],
      },
      {
        id: "services",
        slug: { "en-NZ": "services", et: "teenused" },
        navLabel: { "en-NZ": "Services", et: "Teenused" },
        seo: { "en-NZ": { title: "Services | Kōwhai Garden Studio", description: "Design, planting and maintenance." }, et: { title: "Teenused | Kōwhai Garden Studio", description: "Kujundus, istutus ja hooldus." } },
        showInNav: true,
        sections: [
          { id: "services", kind: "services", variant: "cards", visible: true, provenance: {}, content: {
            "en-NZ": { heading: "Services", items: [{ title: "Garden design", description: "Concept plan and planting schedule.", icon: "leaf" }, { title: "Planting", description: "Eco-sourced natives.", icon: "sun" }, { title: "Maintenance", description: "Seasonal visits.", icon: "tool" }] },
            et: { heading: "Teenused", items: [{ title: "Aia kujundus", description: "Kontseptsiooniplaan ja istutuskava.", icon: "leaf" }, { title: "Istutus", description: "Kohalikud taimed.", icon: "sun" }, { title: "Hooldus", description: "Hooajalised külastused.", icon: "tool" }] },
          } },
          { id: "about", kind: "about", variant: "text-only", visible: true, provenance: {}, content: {
            "en-NZ": { heading: "About the studio", body: "We are a small studio.\n\nWe love natives." },
            et: { heading: "Stuudiost", body: "Oleme väike stuudio.\n\nArmastame kodumaiseid taimi." },
          } },
          { id: "cta", kind: "cta", variant: "banner", visible: true, provenance: {}, content: {
            "en-NZ": { heading: "Ready to start?", cta: { label: "Contact us", href: "/#contact" } },
            et: { heading: "Valmis alustama?", cta: { label: "Võta ühendust", href: "/et/#contact" } },
          } },
        ],
      },
    ],
    blog: {
      enabled: true,
      posts: [
        {
          id: "post-1",
          publishedAt: "2026-11-20",
          provenance: "ai_draft",
          content: {
            "en-NZ": { title: "Five natives for small courtyards", slug: "five-natives", excerpt: "Hardy plants for tight spaces.", seoDescription: "Five native plants for small courtyards.", body: [{ type: "p", text: "Small spaces can still be lush." }, { type: "ul", items: ["Coprosma", "Hebe"] }] },
            et: { title: "Viis kodumaist taime väikesesse siseõue", slug: "viis-taime", excerpt: "Vastupidavad taimed kitsastesse kohtadesse.", seoDescription: "Viis taime väikesesse siseõue.", body: [{ type: "p", text: "Ka väike ruum võib olla lopsakas." }] },
          },
        },
      ],
    },
    assets: [
      {
        id: "img-garden-1",
        kind: "illustration",
        file: "assets/img-garden-1.svg",
        mime: "image/svg+xml",
        width: 1200,
        height: 900,
        alt: { "en-NZ": "Illustration of a planted courtyard", et: "Illustratsioon istutatud siseõuest" },
        sha256: "0".repeat(64),
        storageKey: "fixtures/img-garden-1.svg",
        licence: "Generated by SiteForge (fixture)",
      },
    ],
    footer: { "en-NZ": { text: "Native garden design in Wellington." }, et: { text: "Kodumaiste aedade kujundus Wellingtonis." } },
    privacy: { analytics: "aggregate", consentBanner: false },
    seo: { keywords: ["native garden", "landscaping"] },
  };
  return { ...site, ...overrides };
}

/** RTL fixture (Arabic + English) for layout checks. Content is synthetic. */
export function rtlFixtureSite(): Site {
  const base = fixtureSite();
  return {
    ...base,
    defaultLocale: "ar",
    locales: [
      { code: "ar", enabled: true, status: "reviewed", dir: "rtl" },
      { code: "en-NZ", enabled: true, status: "reviewed", dir: "ltr" },
    ],
    pages: [
      {
        id: "home",
        slug: {},
        navLabel: { ar: "الرئيسية", "en-NZ": "Home" },
        seo: { ar: { title: "استوديو الحدائق", description: "تصميم حدائق محلية" }, "en-NZ": { title: "Garden studio", description: "Native garden design" } },
        showInNav: true,
        sections: [
          { id: "hero", kind: "hero", variant: "split", visible: true, provenance: {}, content: {
            ar: { heading: "حدائق تعتني بنفسها", subheading: "تصميم وزراعة وعناية موسمية.", primaryCta: { label: "اطلب عرض سعر", href: "#contact" } },
            "en-NZ": { heading: "Gardens that look after themselves", primaryCta: { label: "Get a quote", href: "#contact" } },
          } },
          { id: "contact", kind: "contact", variant: "split", visible: true, provenance: {}, content: {
            ar: { heading: "تواصل معنا", showForm: true, fields: ["name", "email", "message"], submitLabel: "إرسال", consentText: "أوافق على التواصل معي بخصوص طلبي.", successMessage: "شكرًا لك!" },
            "en-NZ": { heading: "Contact", showForm: true, fields: ["name", "email", "message"], submitLabel: "Send", consentText: "I agree to be contacted.", successMessage: "Thanks!" },
          } },
        ],
      },
    ],
    blog: { enabled: false, posts: [] },
    footer: {},
  };
}
