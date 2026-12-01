# Acceptance matrix

Results use **PASS / FAIL / BLOCKED / NOT RUN**. Coverage = PASS ÷ all criteria; BLOCKED and NOT RUN stay in the
denominator. A criterion is PASS only if **every** part has evidence. Evidence from labelled fakes (FIXTURE AI,
FIXTURE deployer, simulated Stripe API) is listed, but on its own it never makes a real integration PASS.

Last updated: **2026-12-02 12:45**. Environments so far: `local` (wrangler dev, fixture providers), `workerd` test runs
and GitHub Actions CI. Staging is deployed at https://siteforge.kratt.nz with real providers: Claude Opus 5.5, Cloudflare Pages, Registrar
sandbox, Stripe test mode and Email Service. Evidence: `docs/evidence/STAGING-2026-12-02.md`.

| ID | Pri | Criterion (summary) | Result | Evidence | Env | Known limitation / what's missing |
|---|---|---|---|---|---|---|
| A01 | P0 | Verified signup, resumable questionnaire, image upload; unverified generation denied | **PASS** | API tests (single-use links, cookie flags, uploads), e2e (autosave/resume), staging: real magic link via Cloudflare Email Service, allowlist enforced | local / staging | Turnstile not implemented; public signup closed by flag |
| A02 | P0 | Three distinct concept mockups, no per-concept deployments; choice persists | **PASS** | Staging: real Opus 5.5 concepts in 39 s, three families/fonts; 0 deployments until selection (`docs/evidence/STAGING-2026-12-02.md`) | staging | — |
| A03 | P0 | Selected site on a real Pages URL; desktop/mobile smoke | **PASS** | Real Pages deploy, job verification + independent external fetch; 360/768/1440 screenshots; et route | staging | First-publish public TLS takes about 2 min (handled by longer verification and a UI note) |
| A04 | P0 | CVI preview + entitled ZIP; PDF/logo/card/signature/manifest consistent; SVG limits flagged | **PASS** | `packages/brand` tests; staging commercial ZIP (41 files) after paid entitlement; free → 403 | local / staging | Print colour profiles not applied (documented) |
| A05 | P0 | CMS edit → new demo deploy; stale edit rejected; rollback restores exact content | **PASS** | Staging: edit v2 → publish (externally verified) → 409 stale → rollback redeploys the stored artifact, HTML identical to the original | staging | — |
| A06 | P0 | AI patch diff + approve; malformed/stale patch can't publish; credit charged once | **PASS** | Staging: real proposal, diff, apply once, 1 credit; `edits-domains.test.ts`: malformed/unknown op 422, stale 409 | staging / workerd | — |
| A07 | P0 | en-NZ + et routes, switcher, localized metadata; unreviewed translation blocks live | **PASS** | Renderer tests (live excludes `draft` locales, missing translation throws); staging: real et translation, localized title, `lang="et"` | local / staging | — |
| A08 | P0 | Free demo; export/live/domain unavailable; sponsorship unlocks only stated benefits | **PASS** | API tests (free gating, keyed-HMAC sponsorship) | workerd | Real Substack export import not yet run (fixture snapshot) |
| A09 | P0 | Stripe test payment → entitlement + rights grant once; spoofed/duplicate/out-of-order don't | **PASS** | Staging: real hosted Checkout (4242) → webhook → `starter` test-mode entitlement + rights grant; integration tests for forged/stale/duplicate/out-of-order/livemode | staging / workerd | Live payments disabled (needs separate approval) |
| A10 | P0 | Registrar sandbox order with consent; separate real DNS/TLS test | **PASS** | Staging: sandbox quote → confirm + registrant → registered; controlled `sf-test.kratt.nz` active with TLS in about 2.5 min, then cleaned up | staging | Live registration disabled; renewals/transfers not available in the API beta |
| A11 | P0 | External domain proof; unrelated DNS untouched; duplicate/cross-tenant attach rejected | **PASS** | Staging: TXT proof via DoH, duplicate 409, zone diff identical; integration test: no proof → not verified, cross-tenant 409/404 | staging / workerd | Live hostname attach happens at live publish (disabled) |
| A12 | P0 | Authorized export: static site/assets/licences, no secrets/tenant data | **PASS** | Staging: paid export ZIP 27 files + licence manifest; secret/ID scan clean; free → 403 | staging | Export ships the demo build (banner/noindex); live-mode export to-do |
| A13 | P0 | Tenant negative matrix, malicious file/XSS/CSRF, webhook signature, admin auth; no open high/critical | **NOT RUN** | 21-endpoint two-tenant matrix, hostile uploads, XSS, CSRF, webhook signatures, admin TOTP step-up, cross-tenant domains; CI gitleaks + audit clean | workerd / CI | Independent security review not yet done |
| A14 | P0 | Concurrent reservations can't exceed cap; no double charge; kill switch blocks jobs | **PASS** | `packages/db` concurrency tests, webhook dedupe, kill-switch test, AI-edit credit once on staging | workerd / staging | — |
| A15 | P0 | Timeout/partial failure resumes without repeated side effects; failed deploy keeps prior site | **NOT RUN** | Failed deploy keeps the previous revision pointer (test). Staging build failure (schema 400) failed cleanly, no charge | workerd / staging | Resume after an injected transient failure not yet demonstrated on Workflows |
| A16 | P0 | Demo noindex/disclaimer, form simulation, expiry/cleanup; private draft not leaked | **NOT RUN** | Staging: `X-Robots-Tag` + meta noindex, demo banner, simulated form; drafts in an opaque-origin sandbox with signed expiring tokens | staging | Expiry cleanup job not yet exercised |
| A17 | P1 | Multi-page, services, pricing, gallery, testimonials, map, social, contact, blog, SEO rendered + browser-tested | **NOT RUN** | All kinds rendered (renderer test); real multi-page + blog site in staging | local / staging | Per-component browser assertions to add |
| A18 | P1 | Live enquiry to authorized recipient, consent, throttling; aggregate analytics | **NOT RUN** | Public intake Worker deployed (schema, honeypot, D1 rate limit, demo simulation) | staging | Live forms disabled until live publishing is approved |
| A19 | P1 | Keyboard/axe, 360/768/1440, RTL fixture, Lighthouse ≥ 90 | **NOT RUN** | Lighthouse mobile Performance 99; axe 0 violations (projects, questionnaire); 360/768/1440 no overflow; RTL render test | staging / local | Manual keyboard pass outstanding; Accessibility 96 fix to be re-measured |
| A20 | P0 | CI green, reproducible setup, deployment evidence, ledger | **PASS** | CI green on `main` (gitleaks, typecheck, tests, bundles, migration dry run, audit, Playwright); `docs/DEVELOPMENT.md`; staging evidence; ledger | CI / staging | — |

**Coverage:** 14 / 20 PASS (P0 gate: 14 / 17; open P0: A13 security review, A15 transient-failure resume, A16 expiry cleanup). BLOCKED: 0. NOT RUN: 6.
