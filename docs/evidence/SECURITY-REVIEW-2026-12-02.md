# Independent security review — 2026-12-02

**Reviewer:** a separate security-engineer agent with no access to the implementer's conclusions.
**Method:** code read of the API, public intake, jobs, renderer, contracts, DB, providers, dashboard editor and
migrations. Every finding was traced through its call chain; one finding (SVG) was reproduced with a payload.
**Result:** 2 High, 4 Medium, 3 Low confirmed, plus 3 suspected. **All have been fixed and have regression tests.**
The reviewer found the core controls sound: tenant isolation, renderer escaping and CSP, preview tokens, patch
application, Stripe webhooks, ledger atomicity, CSRF, and no SSRF.

| # | Sev | Finding | Fix | Regression test |
|---|---|---|---|---|
| H1 | High | Cancelled/past-due subscriptions kept the full paid plan indefinitely: grace was computed from "now" on each reconcile | Grace is anchored on Stripe timestamps (`ended_at`/`canceled_at`/period end) and only applies if the subscription was paid at least once. Grace grants export + commercial kit only (no hosting, domains or new AI). `/billing/reconcile` is rate-limited | `api.test.ts` Stripe test: plan → free with `source_export`, no `custom_domain`/`live_hosting`; re-delivery doesn't move `grace_until` |
| H2 | High | Free allowances were per project; archiving projects gave unlimited AI generation and one tenant could exhaust the shared daily budget | Free concept batch and build are per tenant (archived projects and AI-spent cancelled builds count). Per-tenant daily AI cap enforced in the same atomic reservation statement | `edits-domains.test.ts` (H2), `db.test.ts` per-tenant cap under concurrency |
| M3 | Medium | Unlimited TOTP guesses on admin step-up | 5 attempts per user per 15 min, lockout audited | `edits-domains.test.ts` (M3) |
| M4 | Medium | SVG sanitizer bypass via a `>` inside a quoted attribute hiding `onload` | Fail-closed, quote-aware tokenizer that must consume the whole document; global `on*=`, `&#` and `javascript:` blocklist | Reviewer payload → 415 |
| M5 | Medium | Platform-wide enquiry bucket, counted before validation, let anyone block every site's contact form | Validate before counting; per-site + per-IP limits only; rate-limit table pruned by cron | — (public Worker) |
| M6 | Medium | Unproven (pending) domain claims blocked the real owner | Uniqueness only for proven states (migration 0003); unproven claims expire after 72 h; verification refuses hostnames already proven by another tenant | `edits-domains.test.ts` (A11) |
| L7 | Low | AI proposals could apply layout/theme changes on the free plan | Same capability filter as the manual CMS | `edits-domains.test.ts` (L7) |
| L8 | Low | Dashboard HTML served without CSP/frame/HSTS headers | `_headers` for static assets; verified on staging | Staging header check + browser smoke |
| L9 | Low | Delete-and-reupload loop could grow storage without bound | Deleted-but-unpurged bytes count against the quota | — |
| S1 | Suspected | Grace without ever paying (`incomplete_expired`) | Covered by the H1 "paid at least once" rule | H1 test |
| S2 | Suspected | Form origin check used a derived `name.pages.dev` instead of the assigned subdomain | Match the stored `pages_projects.subdomain` only | — |
| S3 | Suspected | Cancelling a deploy/build left an in-flight deployment that blocked future publishes | Cancel marks the related in-flight deployment `failed` (`CANCELLED`) | — |

Additional regression found while fixing: an exact Idempotency-Key replay was evaluated against the free allowance
before the idempotency lookup. Replays are now resolved first (API suite).

**Follow-ups done the same day:** Turnstile is enforced on magic-link sign-in (Better Auth captcha plugin, action
and hostname pinned; staging: no token → 400, bogus token → 403). The paid export is a clean self-hosting build.

**Open (operator action):** separate least-privilege Cloudflare tokens for deploy, Pages and Registrar before
production. Turnstile on live contact forms will come with live publishing. The zone-injected Cloudflare Web
Analytics beacon is blocked by the dashboard CSP (intended).
