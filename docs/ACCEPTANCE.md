# Acceptance matrix

Results use **PASS / FAIL / BLOCKED / NOT RUN**. Coverage = PASS ÷ all required criteria; BLOCKED and NOT RUN stay in
the denominator. Evidence that comes from labelled fakes (`FIXTURE`) is marked as such and never counts as a real
integration PASS.

Last updated: 2026-12-02 (project start)

| ID | Priority | Criterion (summary) | Result | Evidence | Environment | Known limitation |
|---|---|---|---|---|---|---|
| A01 | P0 | Verified signup, resumable questionnaire, accepted image upload; unverified generation denied | NOT RUN | | | |
| A02 | P0 | Three distinct static concept mockups, no per-concept deployments; one choice persists | NOT RUN | | | |
| A03 | P0 | Selected template deployed to a real Pages URL; desktop/mobile smoke | NOT RUN | | | |
| A04 | P0 | CVI preview + entitled ZIP; PDF/logo/cards/signature/manifest consistent; SVG limits flagged | NOT RUN | | | |
| A05 | P0 | CMS edit → new demo deploy; stale edit rejected; rollback restores exact prior content | NOT RUN | | | |
| A06 | P0 | AI patch preview/diff/approve; malformed or stale patch can't publish; credit charged once | NOT RUN | | | |
| A07 | P0 | en-NZ + et routes, switcher, localized metadata; unreviewed translation blocks live | NOT RUN | | | |
| A08 | P0 | Free demo works; export/live/domain unavailable; sponsorship unlocks only stated benefits | NOT RUN | | | |
| A09 | P0 | Stripe test payment unlocks entitlement + rights grant once; spoofed/duplicate/out-of-order events don't | NOT RUN | | | |
| A10 | P0 | Registrar sandbox search/check/register/poll with consent; separate controlled DNS + TLS test | NOT RUN | | | |
| A11 | P0 | External domain proof required; unrelated DNS untouched; duplicate/cross-tenant attach rejected | NOT RUN | | | |
| A12 | P0 | Authorized export contains static site/assets/licences, no secrets or tenant data | NOT RUN | | | |
| A13 | P0 | Tenant negative matrix, malicious file/XSS/CSRF, webhook signature, admin auth | NOT RUN | | | |
| A14 | P0 | Concurrent reservations can't exceed cap; no double charge; kill switch blocks new jobs | NOT RUN | | | |
| A15 | P0 | Timeout/partial failure resumes without repeated side effects; failed deploy keeps prior site | NOT RUN | | | |
| A16 | P0 | Demo noindex/disclaimer, form simulation, expiry/cleanup; private draft not leaked | NOT RUN | | | |
| A17 | P1 | Multi-page, services, pricing, gallery, testimonials, map, social, contact, blog, SEO rendered + browser tested | NOT RUN | | | |
| A18 | P1 | Live test enquiry to authorized recipient only, consent recorded, throttled; aggregate analytics | NOT RUN | | | |
| A19 | P1 | Keyboard/axe, 360/768/1440 widths, RTL fixture, Lighthouse mobile ≥90 on reference site | NOT RUN | | | |
| A20 | P0 | CI green, reproducible setup, deployment evidence, ledger complete | NOT RUN | | | |

**Coverage:** 0 / 20 (P0 gate: 0 / 17)
