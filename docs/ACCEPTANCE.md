# Acceptance matrix

Results use **PASS / FAIL / BLOCKED / NOT RUN**. Coverage = PASS ÷ all criteria; BLOCKED and NOT RUN stay in the
denominator. A criterion is PASS only if **every** part has evidence. Evidence from labelled fakes (FIXTURE AI,
FIXTURE deployer, simulated Stripe API) is listed, but on its own it never makes a real integration PASS.

Last updated: **2026-12-02**. Environments so far: `local` (wrangler dev, fixture providers) and `workerd` test
runs (`@cloudflare/vitest-plugin`). No staging deployment yet: waiting on Cloudflare/Anthropic/Stripe credentials.

| ID | Pri | Criterion (summary) | Result | Evidence | Env | Known limitation / what's missing |
|---|---|---|---|---|---|---|
| A01 | P0 | Verified signup, resumable questionnaire, image upload; unverified generation denied | **PASS** | `apps/api/test/api.test.ts` (auth, single-use links, cookie flags, uploads), `tests/e2e/specs/journey.spec.ts` (autosave + reload resume) | local / workerd | Real email delivery through Cloudflare Email Service NOT RUN (local log mailer). Turnstile not implemented |
| A02 | P0 | Three distinct concept mockups, no per-concept deployments; choice persists | **BLOCKED** | Fixture: `apps/jobs/test/pipeline.test.ts` (3 concepts, 0 deployments), journey e2e, `renderer` distinctness test | local | Needs real AI generation (`AI_TEXT_KEY`) |
| A03 | P0 | Selected site on a real Pages URL; desktop/mobile smoke | **BLOCKED** | Fixture deployer + Direct Upload adapter (`packages/providers/src/pages.ts`) | local | Needs Cloudflare Pages token + staging |
| A04 | P0 | CVI preview + entitled ZIP; PDF/logo/card/signature/manifest consistent; SVG limits flagged | **PASS** | `packages/brand/test/kit.test.ts` (real PNG/PDF/ICO/ZIP, vector-only SVG, missing-glyph flag), jobs pipeline test (both licence ZIPs stored), API test (free → 403) | local / workerd | Print colour profiles not applied (documented) |
| A05 | P0 | CMS edit → new demo deploy; stale edit rejected; rollback restores exact content | **NOT RUN** | Edit → autosave revision → preview refresh → publish (e2e). Stale revision 409 (`packages/db` test). Rollback redeploys the stored artifact (code) | local | Rollback not yet exercised end to end; real Pages deploy BLOCKED |
| A06 | P0 | AI patch diff + approve; malformed/stale patch can't publish; credit charged once | **NOT RUN** | Proposal is typed and validated, and not applied until approved (`packages/generation` test). Apply route re-checks the base version | local | API apply/stale path not integration-tested; real AI BLOCKED |
| A07 | P0 | en-NZ + et routes, switcher, localized metadata; unreviewed translation blocks live | **PASS** | `renderer` tests (routes, hreflang, lang/dir, live excludes draft locales, missing translation throws), e2e (et locale in preview) | local | Machine translation via real AI BLOCKED (fixture translation used) |
| A08 | P0 | Free demo; export/live/domain unavailable; sponsorship unlocks only stated benefits | **PASS** | `api.test.ts` entitlements + sponsorship (keyed-HMAC snapshot match) | workerd | Real Substack export import NOT RUN (fixture snapshot) |
| A09 | P0 | Stripe test payment → entitlement + rights grant once; spoofed/duplicate/out-of-order don't | **BLOCKED** | Simulated Stripe API: forged/stale signatures rejected, pending ≠ paid, duplicates and out-of-order converge, one rights grant, livemode isolation (`api.test.ts`) | workerd | Needs Stripe test keys + price IDs for a real test-mode checkout |
| A10 | P0 | Registrar sandbox order with consent; separate real DNS/TLS test | **BLOCKED** | Quote/confirm/one-time-use flow with fixture registrar (`api.test.ts`) | workerd | Needs Registrar sandbox token and an operator-controlled test subdomain |
| A11 | P0 | External domain proof; unrelated DNS untouched; duplicate/cross-tenant attach rejected | **NOT RUN** | TXT proof + unique active-hostname index (code). Reserved/IP/wildcard rejection tested | workerd | Connect/verify flow not tested on a paid test account; real DNS BLOCKED |
| A12 | P0 | Authorized export: static site/assets/licences, no secrets/tenant data | **NOT RUN** | Export route built from the stored artifact (code). Free plan export denied (tested) | — | Paid export not tested yet |
| A13 | P0 | Tenant negative matrix, malicious file/XSS/CSRF, webhook signature, admin auth; no open high/critical | **NOT RUN** | 21-endpoint two-tenant matrix, hostile SVG/HTML/zip uploads, renderer XSS, CSRF origin, webhook signatures, admin 404 (all pass) | workerd | Independent security review + dependency/secret scans in CI not yet run |
| A14 | P0 | Concurrent reservations can't exceed cap; no double charge; kill switch blocks jobs | **PASS** | `packages/db` concurrency tests (credits, budget, job caps), webhook dedupe, `apps/jobs` kill-switch test | workerd | — |
| A15 | P0 | Timeout/partial failure resumes without repeated side effects; failed deploy keeps prior site | **NOT RUN** | Failed deploy keeps the previous revision pointer (`apps/jobs` test). Checkpointed steps (design) | workerd | Resume after injected provider timeout not yet tested with real Workflows |
| A16 | P0 | Demo noindex/disclaimer, form simulation, expiry/cleanup; private draft not leaked | **NOT RUN** | noindex meta + header, banner, preview forms (`renderer`); draft served in an opaque-origin sandbox with a signed, expiring token | local | Expiry cleanup job not exercised |
| A17 | P1 | Multi-page, services, pricing, gallery, testimonials, map, social, contact, blog, SEO rendered + browser-tested | **NOT RUN** | All kinds rendered (`renderer` test). Browser checks only on the generated draft | local | Per-component browser assertions to add |
| A18 | P1 | Live enquiry to authorized recipient, consent, throttling; aggregate analytics | **NOT RUN** | Public intake Worker (schema, honeypot, D1 rate limit, demo simulation) | — | Live forms disabled by design until live publishing is approved |
| A19 | P1 | Keyboard/axe, 360/768/1440, RTL fixture, Lighthouse ≥ 90 | **NOT RUN** | axe WCAG 2.2 AA: 0 violations on projects + questionnaire (e2e). RTL render test | local | Other widths, keyboard pass, Lighthouse on a real Pages URL still to run |
| A20 | P0 | CI green, reproducible setup, deployment evidence, ledger | **NOT RUN** | CI workflow added (`.github/workflows/ci.yml`) | — | First CI run on GitHub pending |

**Coverage:** 5 / 20 PASS (P0 gate: 5 / 17). BLOCKED: 5, all waiting on credentials. NOT RUN: 10.
