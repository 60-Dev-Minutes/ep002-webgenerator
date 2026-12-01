# SiteForge — EP002 public specification

**Version:** 1.0 | **Date:** 1 December 2026  
**Experiment:** 60 Dev Minutes | **Operator:** Kratt Ventures Limited  
**Working product:** SiteForge | **Proposed repository:** `60-Dev-Minutes/ep002-website-one-stop-shop` | **Proposed demo:** `siteforge.kratt.nz`

> Can AI build an entire website creation business with just 60 minutes of human engineering input?

This is the public product and engineering specification, not a claim that the system has already been implemented. Internal operational configuration, privileged procedures and detailed abuse-control parameters are intentionally omitted. General security requirements remain public.

## 1. Objective

Create an AI-assisted one-stop shop for small businesses, freelancers and founders who need a professional digital presence without commissioning a designer, developer, hosting provider and domain registrar separately. Starting from a questionnaire, provide three graphical design concepts, a comprehensive corporate visual identity (CVI), one functional website, an integrated CMS, multilingual support, hosting and domain connection/registration.

The customer must be able to see and edit an actual working website before paying. The product is intended to be commercially capable, initially running in demonstration mode. Payments and domain registration are first validated in test environments. Live commerce requires separate readiness checks and approval.

## 2. Customer journey

```mermaid
flowchart TD
  A[Create and verify account] --> B[Business and design questionnaire]
  B --> C[Three graphical design concepts]
  C --> D[Select one design]
  D --> E[Generate CVI and functional website]
  E --> F[Cloudflare Pages working preview]
  F --> G[Edit content, design and translations in CMS]
  G --> H{Ready to launch?}
  H -->|Not yet| G
  H -->|Yes| I[Choose paid plan]
  I --> J{Domain choice}
  J --> K[Register new domain]
  J --> L[Connect existing domain]
  K --> M[Verify DNS and HTTPS]
  L --> M
  M --> N[Publish website]
```

A verified subscriber to 60 Dev Minutes may obtain complimentary Starter-level preview benefits. This is distinct from a paid commercial plan.

## 3. Functional requirements

### FR01 — Account and dashboard

Email registration and verification, secure sessions, project list, autosaved progress, generation status, concept comparison, CVI preview, CMS, language settings, deployment history, plan/credits, domain management and export. Users must be able to resume after interruption and understand errors without technical assistance. Account and project deletion/export must be available subject to legitimate retention requirements.

### FR02 — Questionnaire

Collect business name, industry, description, products/services, target customers, website objectives, calls to action, available copy, existing logo/images, design preferences (style, colours, typography, layout references), pages, contact and social details, languages, SEO and accessibility preferences. A small minimum set is required; missing copy can be proposed by AI and clearly marked as draft or placeholder. Preserve customer-supplied logo when requested. Do not fabricate testimonials, certifications, contact details or factual claims. User can review and edit before generating.

### FR03 — Three graphical concepts

Generate three distinct static graphical concepts, not three complete websites. Each includes visual mockup, colour palette, typography direction, layout and brief rationale. Use controlled template families with enough design-token and component variation to suit different industries. The customer chooses one; only that concept is implemented as a functional website. This is a deliberate cost and latency optimization, and the selected implementation should retain the key characteristics of its graphical concept. Additional regeneration or extensive AI refinements may consume credits.

### FR04 — Corporate visual identity

Generate a consistent brand kit aligned with the selected design, with previews and downloadable assets according to plan:

| Deliverable | Required |
|---|---|
| Primary, secondary and monochrome logo variants | Yes |
| Transparent PNG and genuine SVG where feasible | Yes |
| Favicon | Yes |
| Colour palette (HEX/RGB) and contrast guidance | Yes |
| Typography, usage and brand voice guidelines | Yes |
| Social profile and cover graphics | Yes |
| Business card front/back print layout | Yes |
| HTML and plain-text email signature | Yes |
| PDF brand guidelines | Yes |
| ZIP package and licence/asset manifest | Yes |

Existing logos should be preserved when requested. Where a genuine vector representation is unavailable, disclose that limitation rather than label a raster asset as vector. Business card outputs are print layout proofs, not a guarantee of printer-specific certification. AI-generated brand assets are not guaranteed unique or trademark-cleared.

### FR05 — Functional website and hosting

Deploy the selected design as a working responsive Cloudflare Pages website with its own preview URL. Default to single-page landing website, with multi-page support. Generated websites use reusable, trusted templates rather than arbitrary AI-written executable code; a future Enterprise tier may introduce greater customization subject to review.

Initial feature scope: responsive layouts, contact/enquiry forms, image galleries, testimonials, informational product/service listings, pricing tables, maps/location links, social integrations, SEO metadata and sitemap, privacy/consent configuration, basic analytics and blog pages. Appointment booking and e-commerce are not required for EP002. Preview enquiries are simulated; actual delivery is available only in approved live operation. Preview sites are labelled demos and excluded from indexing where technically supported; shareable URLs are not private, so mock content is the default.

### FR06 — CMS and revisions

Provide three complementary editing modes: visual field/section selection and editing, structured content forms, and AI-assisted editing using natural language. Customers can replace text/images, add/reorder/hide supported sections, update SEO, manage blog articles and translate content. AI changes must be reviewable before application. Maintain version history, draft preview, explicit publishing and rollback. A failed publication must preserve the previous approved website. No technical knowledge should be necessary for ordinary edits.

### FR07 — Multilingual websites

Support multiple content languages from the outset, including locale-specific routes, language selector, titles, descriptions, alt text, SEO and translations. Default language defined per project; AI translation available with review. Support international character sets, locale-aware formatting and layouts adaptable to right-to-left languages. Initial application UI is English; generated website content is multilingual. Test a complete English/non-English flow. Do not silently publish incomplete translations.

### FR08 — Plans, sponsorship and ownership

| Feature | Free | Sponsored Starter | Paid Starter | Business |
|---|---|---|---|---|
| Three concepts + working demo | Yes | Yes | Yes | Yes |
| CVI preview | Yes | Yes | Yes | Yes |
| CVI download | No | Evaluation licence | Commercial | Commercial |
| CMS | Basic | Full preview | Full | Full |
| Multilingual website | Yes | Yes | Yes | Yes |
| AI edits | Limited | Limited | Credits | Credits |
| Production publishing/custom domain | No | No | Yes | Yes |
| Website export | No | No | Yes | Yes |
| Hosting | Temporary | Sponsored preview | Included | Included |
| Indicative monthly NZD | $0 | $0 | $19 | $39 |

Pricing illustrative, not an offer; billing amounts to be confirmed, with domain fees separate. Future Enterprise tier by quotation. Subscription and generation credits are complementary. Free and sponsored access is subject to reasonable usage and retention limits. Verified 60 Dev Minutes subscribers receive sponsored Starter preview tools (including free subscribers under the initial proposal); subscriber eligibility may be checked using authorized publisher records, and updates need not be immediate. No customer Substack credentials required.

Kratt Ventures retains its transferable rights in project-specific generated materials before paid commercial activation. Customers retain their pre-existing assets at all times. After qualifying payment, transferable rights in website-specific deliverables are granted under applicable terms, excluding shared platform IP and third-party licensed material. Customers may export the static website and assets. A domain already owned by the customer remains theirs. Actual new domain registration occurs only after paid activation, explicit approval and successful provider registration; the customer is intended to be the registrant, with managed hosting arrangements. Cancellation of hosting does not automatically remove previously granted rights or domain ownership. Final commercial terms require review before launch.

### FR09 — Payments and domains

Stripe test checkout, subscription lifecycle and plan entitlements. Support domain search, definitive availability/price check, clear order confirmation, supported registration and asynchronous status reporting through Cloudflare Registrar sandbox. Provide a separate flow for connecting an existing domain, verifying ownership, configuring DNS and confirming HTTPS. Domain availability, extensions and pricing depend on provider support. Domain registration in sandbox is simulation, not real ownership; actual DNS/HTTPS integration is tested separately using an authorized test domain. No real domain purchases or live payments enabled by default. Domains have separate renewal/transfer policies and costs; unsupported TLDs need a clear alternative path. Existing DNS/email records must not be unintentionally changed.

## 4. Architecture overview

```mermaid
flowchart LR
  A[React dashboard and CMS] --> B[Hono / Cloudflare Workers API]
  B --> C[(D1 database)]
  B --> D[(R2 assets)]
  B --> E[Workflows and Queues]
  E --> F[AI text and image services]
  E --> G[Trusted template renderer]
  G --> H[Cloudflare Pages]
  B --> I[Stripe billing]
  B --> J[Cloudflare Registrar and DNS]
  J --> H
  H --> K[Forms and analytics service]
```

| Layer | Technology |
|---|---|
| Dashboard | React, TypeScript, Vite, Tailwind CSS, shadcn/ui |
| API | Hono, Cloudflare Workers |
| Data and assets | Cloudflare D1 (SQLite), R2 |
| Background work | Cloudflare Workflows, Queues |
| Auth | Better Auth or equivalent supported library |
| AI | Anthropic Claude for structured reasoning/content, OpenAI image generation; provider adapters |
| Rendering | Versioned schemas and deterministic component templates; static HTML/CSS/JS |
| Hosting and domains | Cloudflare Pages Direct Upload, Registrar and DNS APIs |
| Billing | Stripe |
| Email | Cloudflare Email Sending or Resend |
| Testing / CI | Vitest, Playwright, GitHub Actions |

The control plane manages accounts, projects, jobs, CMS and integrations. The public websites serve published artifacts, separate from unpublished drafts. Each generation/deployment has a traceable revision and status. Provider adapters isolate external dependencies. Future scaling may move from dedicated Pages projects to a shared hosting approach or Workers for Platforms. The initial Pages account project limit and plan quotas constrain scale; automatic cleanup and capacity management are necessary. Cloudflare Registrar API is in beta and not all extensions or premium registrations are supported. Substack supports publisher subscriber exports; a supported real-time individual entitlement API has not been established for this implementation.

## 5. Non-functional requirements

- Usability: guided onboarding, clear status, retries and understandable errors, responsive dashboard, keyboard-accessible controls; WCAG 2.2 AA target.
- Reliability: resumable workflows, versioned content, recoverable deployments, no duplicate billing/domain side effects, explicit failure states and rollback.
- Security: verified authentication, server-side authorization, tenant isolation, validated uploads and AI output, protected credentials, least privilege, safe website rendering, abuse protection, payment verification, domain ownership verification and audited sensitive actions. Do not run arbitrary generated code. Public demos must not expose private drafts. No unresolved known high/critical findings before public exposure.
- Privacy: minimize personal data, respect uploaded asset rights, disclose processors, support export/deletion, consent-aware contact forms and privacy-conscious analytics. Do not claim legal compliance certification solely from implementation.
- Performance: efficient static websites; target Lighthouse mobile performance ≥90 for a documented reference site. Initial concept generation target ≤5 minutes; selected functional website and CVI target ≤15 minutes excluding user selection. Targets are not measured guarantees.
- Cost: target US$2–5 per complete generation and bounded daily AI expenditure. Actual costs, model usage, failed attempts and infrastructure costs recorded. Prefer lightweight graphical concepts and only one functional generation.
- Maintainability: typed contracts, reusable templates, reproducible setup, provider adapters, automated tests and documented limitations.

## 6. Acceptance criteria and experiment methodology

| ID | Expected evidence |
|---|---|
| A01–A02 | Verified account and questionnaire; three distinct graphical concepts, only selected concept proceeds to build. |
| A03–A04 | Independently reachable Pages preview and complete CVI kit with valid downloadable assets. |
| A05–A06 | CMS edit, AI change review, new preview deployment, rollback and stale revision handling. |
| A07 | Two working locales, localized routes/metadata and language switching. |
| A08–A09 | Free demo, verified sponsorship entitlement, Stripe test checkout and correct paid entitlement/rights behavior. |
| A10–A11 | Registrar sandbox order plus separate controlled real DNS/HTTPS test; verified external-domain connection. |
| A12–A13 | Authorized source export, tenant isolation, security and malicious-input tests. |
| A14–A16 | Cost and duplicate-action controls, retry/recovery, labelled expiring demo and no private-draft exposure. |
| A17–A19 | Required component breadth, contact/analytics behavior, responsive/accessibility checks and Lighthouse reference test. |
| A20 | Reproducible setup, mandatory tests passing, deployment evidence and episode ledger. |

Human time is fixed at 60 minutes: planning, prompting, decisions, debugging, testing and reviewing. AI agent elapsed execution time is unrestricted and measured separately. Record development costs and runtime generation costs separately, model/token/image usage, elapsed execution, number of interventions, automated test results, measured LOC, failed attempts and unresolved blockers. Report PASS, FAIL, BLOCKED or NOT RUN per criterion; blocked or untested features are not counted as achieved. Mock integrations and real integrations are explicitly distinguished. A public launch is conditional on required functional and security checks; an incomplete experiment can still be published with transparent findings.

## 7. Implementation priorities and boundaries

First establish provider feasibility and the complete user journey, then enhance CMS and templates, payment/domain integration and functional breadth, and finally security/operational validation. No arbitrary enterprise code execution, online store, appointment engine, custom mailbox or unrestricted hosting in initial scope. No actual purchase, payment or unapproved external action performed simply because an AI agent suggests it. Production pricing, legal terms, domain-management arrangements and provider access remain subject to operator approval.

## 8. Public references (checked 1 December 2026)

- Cloudflare Pages Direct Upload: https://developers.cloudflare.com/pages/get-started/direct-upload/
- Cloudflare Pages limits: https://developers.cloudflare.com/pages/platform/limits/
- Cloudflare custom domains: https://developers.cloudflare.com/pages/configuration/custom-domains/
- Cloudflare Registrar API: https://developers.cloudflare.com/registrar/registrar-api/
- Registrar sandbox: https://developers.cloudflare.com/api/resources/registrar_sandbox/
- Workers for Platforms: https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/
- Cloudflare Email Service: https://developers.cloudflare.com/email-service/
- Substack subscriber dashboard: https://support.substack.com/hc/en-us/articles/360058529871-How-do-I-use-the-subscriber-dashboard-on-Substack
- 60 Dev Minutes: https://60devminutes.substack.com/

**Status:** requirements defined; implementation and results to be measured during EP002.
