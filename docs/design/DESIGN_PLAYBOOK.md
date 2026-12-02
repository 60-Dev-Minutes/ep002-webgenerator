# SiteForge design playbook (playbook-v1.1)

This document is the source for how SiteForge designs and writes sites. Each rule names where it comes from and
**how it is applied**: in code (always followed), in the prompt (guidance the model follows), or as a lint
(measured on every build and in the design eval). Code lives in `packages/generation/src/playbooks.ts`,
`packages/contracts/src/theme.ts` (font pairings) and `packages/renderer/src/css.ts`.

The industry playbooks (§6) are **SiteForge's own synthesis**: the general guidelines below applied to the
questions visitors bring to each kind of business. No external standard defines them. We validate them with the
design eval (§8), and later with real customer feedback.

Versioning: prompts are `concepts-v2.1` and `content-v3.1`. Every AI call records `<prompt version>+<playbook id>`
(for example `content-v3.1+construction`). Changing any rule here means bumping `PLAYBOOK_VERSION` and the prompt
versions.

## 1. Sources

| Ref | Source | Used for |
|---|---|---|
| WCAG | W3C, *Web Content Accessibility Guidelines 2.2* — https://www.w3.org/TR/WCAG22/ | Contrast, reflow, target size, link purpose, labels |
| NNG-H | Jakob Nielsen, *10 Usability Heuristics for User Interface Design*, Nielsen Norman Group — https://www.nngroup.com/articles/ten-usability-heuristics/ | Visibility of status, match with the real world, minimalist design |
| NNG-R | Nielsen Norman Group, *How Users Read on the Web* — https://www.nngroup.com/articles/how-users-read-on-the-web/ and *F-Shaped Pattern for Reading Web Content* — https://www.nngroup.com/articles/f-shaped-pattern-reading-web-content/ | Scannable, front-loaded copy |
| GOVUK | Government Digital Service, *Writing for GOV.UK* — https://www.gov.uk/guidance/content-design/writing-for-gov-uk | Plain language, sentence length, specific link text |
| GSC | Google Search Central: *Title links* — https://developers.google.com/search/docs/appearance/title-link, *Snippets / meta descriptions* — https://developers.google.com/search/docs/appearance/snippet, *LocalBusiness structured data* — https://developers.google.com/search/docs/appearance/structured-data/local-business | Titles, descriptions, local business data |
| TYPO | Robert Bringhurst, *The Elements of Typographic Style* (line length of 45–75 characters); Tim Brown, *More Meaningful Typography*, A List Apart — https://alistapart.com/article/more-meaningful-typography/ (modular scales) | Measure and type scale |
| TOP | Gerry McGovern, *Top Tasks* (2018) | Ordering pages by what visitors come to do |
| GRID | 4/8-point spacing grid, as used by Material Design 3 — https://m3.material.io/ | Spacing |

Only paraphrased rules appear here and in the prompts. No text is copied from these sources.

## 2. Accessibility (WCAG 2.2 AA)

| Rule | Ref | Applied |
|---|---|---|
| Body text 7:1, small/muted text and links 4.5:1 against their background | WCAG 1.4.3, 1.4.6 | **Code**: `effectivePalette` corrects colours at render time |
| Primary (buttons, bands) at least 3:1 against the page background | WCAG 1.4.11 | **Code**: `enforceConceptRules` adjusts the AI's primary colour |
| No horizontal scrolling at 320–360 px; text reflows | WCAG 1.4.10 | **Code** + e2e (axe and overflow checks at 360/768/1440 px) |
| Every input has a visible label; consent is explicit | WCAG 3.3.2 | **Code** (renderer forms) |
| Link and button text describes the destination or action | WCAG 2.4.4 | **Prompt** + **lint** (`descriptive-cta`) |
| Reduced motion respected; visible focus | WCAG 2.3.3, 2.4.7 | **Code** (base CSS) |
| Process steps are a real ordered list | WCAG 1.3.1 | **Code** (`features` `steps` variant renders `<ol>`) |

## 3. Visual system

| Rule | Ref | Applied |
|---|---|---|
| Heading/body fonts come from curated pairs. Display faces (Playfair Display, Fraunces, Space Grotesk) are headings only | TYPO | **Code**: `FONT_PAIRINGS`. AI concepts are corrected; customers can still choose freely in the editor |
| Type sizes follow a modular scale (1.2, 1.25, 1.333 or 1.414). Large ratios only for airy, image-led or editorial concepts | TYPO | **Code** (scale is an enum, h1/h2 clamp on small screens) + **prompt** (when to use which) |
| Paragraphs at most about 70 characters wide (lead text 60) | TYPO | **Code** (`max-inline-size: 70ch` / `60ch`) |
| Spacing on an 8 px grid: section padding 56/80/112 px | GRID | **Code** (`DENSITY`) |
| Colour roles: background and surface carry most of the page, primary is the action colour, accent is a small highlight (the 60/30/10 rule of thumb) | — | **Code**: the renderer decides where each role is used, so the AI can't paint the page in the accent colour |
| Three concepts differ in at least two of family, heading font, hero layout and primary colour | — | **Code** (`conceptsAreDistinct`, with one repair attempt) |

## 4. Page structure

| Rule | Ref | Applied |
|---|---|---|
| The hero says what this is, for whom, and what to do next: a specific headline of at most 9 words, a one-sentence subheading naming the audience or area, and one primary action | NNG-H, NNG-R | **Prompt** + **lint** (`hero-headline-length`, `hero-subheading-length`, `hero-cta`) |
| Home page sections follow the visitor's questions in order; a closing call-to-action band sits right before contact; contact is last | TOP | **Code** (`enforceConceptRules` section order) + **prompt** |
| Each industry's required sections are present | TOP | **Code** (added to the plan) + **lint** (`required-section`) |
| Testimonials appear only when the customer supplied real ones | Truthfulness | **Code** (removed from the plan otherwise; the renderer labels samples) |
| A process ("how it works") is an ordered list of 3–5 steps, where the industry expects one | TOP | **Prompt** + **lint** (`process-steps`, `process-step-count`) |

## 5. Copy

| Rule | Ref | Applied |
|---|---|---|
| Front-load headings and sentences; headings state the point, not a label | NNG-R, GOVUK | **Prompt** |
| Sentences of 25 words or fewer, paragraphs of 1–3 sentences, "you" and "we", no jargon | GOVUK | **Prompt** + **lint** (`sentence-length`: at most 10% of sentences over 25 words) |
| No "Click here", "Learn more", "Read more" or "Submit" on their own | GOVUK, WCAG 2.4.4 | **Prompt** + **lint** (`descriptive-cta`) |
| No exclamation marks or buzzwords | GOVUK | **Prompt** + **lint** (`no-exclamation`) |
| Write only what the data supports: never bracketed or "add your …" text in visible copy; skip an FAQ topic the data can't answer; missing essentials point to contact | Truthfulness, NNG-H (error prevention) | **Prompt** + **lint** (`visible-placeholder`). Added in v1.1 after the first eval round |
| Never refer to content that isn't on the page ("see below") | NNG-H | **Prompt** + **lint** (`dangling-reference`) |
| Headings hyphenate only on narrow screens; balanced line breaks on desktop | TYPO | **Code** (base CSS). Added in v1.1 |
| 3–6 services, each with an outcome-first description | NNG-R | **Prompt** + **lint** (`services-count`) |
| 4–6 FAQs in the visitor's words, answered in the first sentence | NNG-R | **Prompt** + **lint** (`faq-count`) |
| Never invent reviews, credentials, prices, years, guarantees or results | Truthfulness | **Prompt** (shared rules) + **code** (prices and testimonials only from customer data) |

## 6. SEO

| Rule | Ref | Applied |
|---|---|---|
| Title: page topic first, then the business name, unique per page, at most 60 characters | GSC | **Prompt** + **lint** (`seo-title-length`, `seo-title-unique`) |
| Description: 50–155 characters, one or two plain sentences, region included when given | GSC | **Prompt** + **lint** (`seo-description-length`) |
| Canonical, hreflang, sitemap and robots | GSC | **Code** (renderer, live mode) |

## 7. Industry playbooks

Each playbook defines, for one kind of business:
- the visitors' questions, in priority order
- the required home page sections, and whether a process is shown
- the primary call to action
- the trust signals to show **only when supplied**
- suitable FAQ topics and template families
- the visual and imagery direction
- what to avoid

The playbook is chosen from the questionnaire's industry, falling back to the description and services
(`playbookFor`).

| Playbook | Primary action | Required sections (besides hero and contact) | Process |
|---|---|---|---|
| Construction, building and trades | Request a quote | services, features (process), gallery, about, faq, cta | yes |
| Food and hospitality | Book a table | about, services, gallery, faq | no |
| Health, wellness and fitness | Book an appointment | services, about, features (first visit), faq | yes |
| Professional services | Book a (free) consultation | services, features, about, faq, cta | yes |
| Beauty and personal care | Book now | services, gallery, about, faq | no |
| Creative studios and portfolios | Start a project | gallery, services, about, features, cta | yes |
| Shops, makers and products | Shop the range / enquire | services, gallery, about, faq | no |
| Education, coaching and lessons | Book a trial lesson | services, features, about, faq, cta | yes |
| General (fallback) | Get in touch | services, about | no |

The full text of each playbook is in `packages/generation/src/playbooks.ts`. Adding an industry means adding an
entry, a `playbookFor` test case, and a business to the eval set.

## 8. Measuring it: the design eval

Run the eval with `tests/e2e/design-eval/` (real API; see its README):
- **Set**: 8 fictional businesses, one per playbook.
- **Arms**: A = previous prompts (`concepts-v1`, `content-v2`, no playbook, no enforcement). B = this playbook.
  Each arm builds concept 1 and its home page.
- **Scores**:
  1. the deterministic lint (§2–§6);
  2. a blind AI judge that sees both home pages as screenshots, in random order, and scores them against a
     rubric (clarity of the hero, answers to the visitors' questions, credibility, visual hierarchy, copy quality),
     then picks a preference.
- **Output**: a side-by-side report with screenshots, lint results, judge scores and cost.

We switch versions only when B wins on the judge and doesn't regress on the lint. A human review of the
screenshots is the final call.

## 9. Eval results

| Round | Version | After preferred | Judge average (out of 25), after vs before | Visible placeholders, after vs before | AI cost |
|---|---|---|---|---|---|
| 1 | playbook-v1.0 (`concepts-v2`, `content-v3`) | 6 of 8 | 20.5 vs 18.75 | 16 vs 3 | US$2.11 |
| 2 | playbook-v1.1 (`concepts-v2.1`, `content-v3.1`) | **8 of 8** | **21.0 vs 18.5** | **0 vs 2** | US$2.09 |

Round 1 found a regression. Suggested FAQ topics that the business data couldn't answer produced visible
"[Add …]" placeholders. v1.1 added the "write only what the data supports" rule, the `visible-placeholder` and
`dangling-reference` lints, and the desktop heading hyphenation fix.

Per-criterion averages in round 2 (before → after): hero clarity 4.13 → 5.00, answers visitor needs
3.50 → 4.13, credibility 3.63 → 3.88, visual hierarchy 3.88 → 4.00, copy quality 3.38 → 4.00.

Limits:
- One sample per business, and the judge comes from the same model family as the generator.
- Credibility barely moved, and retail was a near tie.
- Arm A already uses the new wire format and renderer (for example numbered process steps), so the difference
  measures the prompts and playbooks rather than the full change.

Status (2026-12-02, 15:00): live on staging. The operator asked for the updated demo video on the new version, which was taken as approval.

## 10. Contextual images (content-v3.2, added 2026-12-02)

The abstract illustrations looked "too fictional" (operator feedback). Generated sites now get contextual,
photo-like images.

| Rule | Applied |
|---|---|
| The customer's own photos always come first. AI images only fill missing slots (hero, about, 3 gallery) | **Code** (`site_assets` step) |
| Claude writes 5 scene briefs from the questionnaire, region and concept (`imageScenes`: an English scene plus alt text in the site language). No identifiable faces, text, signage, logos or brand names | **Prompt** (content-v3.2) + **code** (fixed style suffix; scenes are cleaned and clipped to 500 characters) |
| Model: FLUX.1 [schnell] (Apache-2.0) on Cloudflare Workers AI, through a binding (no extra vendor or key). About US$0.001 per image | **Code** (`WorkersAiImageProvider`), cost recorded as `ai_image` |
| Re-encoded from JPEG to WebP q72 in the Worker (jSquash WASM): about 500 KB → 50–100 KB. The demo site went from 2.6 MB to 345 KB, and Lighthouse mobile performance from 80 to 100 | **Code** (`image-optimize.ts`) |
| AI images are illustrative. Gallery images carry an "Example image" label (localised), their caption is their own description, and they're a publish gate: replace them or hide the gallery before going live | **Code** (renderer, `publishIssues`) |
| Asset licence text states the images are AI-generated and not the business's own work | **Code** |
| Any image failure falls back to an illustration for that slot; a build never fails because of images. `ai_images` flag plus the `ai_generation` kill switch | **Code** |

Why not stock photos: the Unsplash API requires hotlinking from Unsplash's CDN, attribution and production
approval, which conflicts with self-contained, exportable sites under a strict CSP. Stock photos are also generic
and shared with competitors. Generated images are specific to the business and region, and are clearly labelled.
