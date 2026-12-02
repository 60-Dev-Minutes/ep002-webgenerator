import type { QuestionnaireSubmit } from "@siteforge/contracts";

/** Fictional businesses for the design eval, one per industry playbook. English only (no translation cost). */
const base = { defaultLocale: "en-NZ", locales: ["en-NZ"], ctaType: "contact_form" as const, singlePage: true, goals: ["leads" as const] };

export const BUSINESSES: { id: string; q: QuestionnaireSubmit }[] = [
  { id: "construction", q: { ...base, businessName: "Harbourline Builders", industry: "Residential construction", region: "Wellington, New Zealand",
    description: "Harbourline Builders is a Wellington building company delivering new homes, renovations and extensions. We manage every project from consent to handover with one dedicated site manager, fixed-price quotes and weekly progress updates.",
    targetAudience: "Homeowners in the Wellington region planning a new build or major renovation", tone: ["professional", "warm"],
    productsServices: [{ name: "New homes" }, { name: "Renovations and extensions" }, { name: "Kitchens and bathrooms" }, { name: "Decks and outdoor living" }] } },
  { id: "hospitality", q: { ...base, businessName: "Tide & Toast", industry: "Café", region: "Napier, New Zealand", ctaType: "visit",
    description: "A seaside café on Marine Parade serving brunch, sourdough toasties and locally roasted coffee. Dog-friendly courtyard, kids' menu and gluten-free options.",
    targetAudience: "Locals, families and visitors walking the waterfront", tone: ["friendly", "warm"],
    productsServices: [{ name: "All-day brunch" }, { name: "Coffee and cabinet food" }, { name: "Small group bookings" }] } },
  { id: "health", q: { ...base, businessName: "Kauri Physio", industry: "Physiotherapy", region: "Hamilton, New Zealand",
    description: "Physiotherapy clinic treating sports injuries, back and neck pain, and post-surgery rehabilitation. Thirty-minute and hour-long appointments with a personalised exercise plan.",
    targetAudience: "Active adults and people recovering from injury or surgery", tone: ["calm", "professional"],
    productsServices: [{ name: "Sports injury treatment" }, { name: "Back and neck pain" }, { name: "Post-surgery rehabilitation" }, { name: "Clinical pilates" }] } },
  { id: "professional", q: { ...base, businessName: "Ledger & Co", industry: "Accounting", region: "Auckland, New Zealand",
    description: "Small accounting practice for sole traders and small businesses: annual accounts, GST returns, payroll and Xero setup. Fixed monthly fees agreed up front.",
    targetAudience: "Sole traders and small businesses with up to 20 staff", tone: ["professional", "friendly"],
    productsServices: [{ name: "Annual accounts and tax returns" }, { name: "GST returns" }, { name: "Payroll" }, { name: "Xero setup and training" }] } },
  { id: "beauty", q: { ...base, businessName: "Fern Hair Studio", industry: "Hair salon", region: "Christchurch, New Zealand",
    description: "Independent hair salon specialising in colour, balayage and precision cuts, using vegan and cruelty-free products.",
    targetAudience: "Women and men aged 25–55 who want a considered, unhurried salon experience", tone: ["warm", "luxurious"],
    productsServices: [{ name: "Cuts and styling" }, { name: "Colour and balayage" }, { name: "Treatments" }] } },
  { id: "creative", q: { ...base, businessName: "Southlight Photography", industry: "Wedding and portrait photography", region: "Queenstown, New Zealand",
    description: "Natural-light wedding, elopement and family photography in Central Otago. Relaxed, documentary style with an online gallery delivered within four weeks.",
    targetAudience: "Couples planning a wedding or elopement in the South Island, and local families", tone: ["warm", "calm"],
    productsServices: [{ name: "Weddings" }, { name: "Elopements" }, { name: "Family portraits" }] } },
  { id: "retail", q: { ...base, businessName: "Clay Harbour Ceramics", industry: "Handmade ceramics shop", region: "Nelson, New Zealand",
    description: "Small-batch stoneware made in a Nelson studio: mugs, bowls, plates and planters. Studio shop open on weekends; custom orders for cafés and restaurants.",
    targetAudience: "People who value handmade homeware, and hospitality businesses wanting custom tableware", tone: ["calm", "warm"],
    productsServices: [{ name: "Mugs and cups" }, { name: "Bowls and plates" }, { name: "Planters" }, { name: "Custom café tableware" }] } },
  { id: "education", q: { ...base, businessName: "Bright Path Maths", industry: "Maths tutoring", region: "Tauranga, New Zealand",
    description: "One-to-one and small-group maths tutoring for Year 7–13 students, including NCEA preparation. Sessions in person in Tauranga or online.",
    targetAudience: "Parents of secondary school students and the students themselves", tone: ["friendly", "professional"],
    productsServices: [{ name: "One-to-one tutoring" }, { name: "Small-group sessions" }, { name: "NCEA exam preparation" }] } },
];
