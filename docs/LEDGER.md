# Episode ledger

Human time counts planning, prompting, decisions, troubleshooting, manual testing and review. Agent execution time is
logged separately. All costs are recorded as measured. Estimates are labelled as estimates.

## Human interventions

| # | Date (NZDT) | Duration (min, est.) | What | Notes |
|---|---|---|---|---|
| 1 | 2026-12-02 10:18 | 11:58 (operator-measured, through intervention 1) | Kick-off prompt plus four setup decisions: Cloudflare access (same account, scoped token), Workers Paid confirmed, Cloudflare Email Service, keys available (Anthropic, Stripe test) | Measured by the operator |
| 2 | 2026-12-02 ~11:40 | ~12 (operator estimate) | Reviewed the progress report; created the scoped Cloudflare token and the Anthropic and Stripe test keys in a local ignored file; approved subdomains, email allowlist, admin account, NZ$50/day AI cap, test subdomain and pushing to GitHub | Includes key and token creation |

**Human total so far:** ~24 / 60 min

## Agent sessions

| # | Date (NZDT) | Model | Work | Elapsed | Notes |
|---|---|---|---|---|---|
| 1 | 2026-12-02 10:19–11:30 | Claude Opus 5.5 (Claude Code) | Spec review, repo, ADRs, contracts, renderer, D1 schema/repos, providers, generation, brand kit, jobs Worker, API Worker, public Worker, dashboard, tests, CI, docs | ~70 min wall clock | Local vertical slice works end to end with fixture providers |
| 2 | 2026-12-02 11:40–11:56 | Claude Opus 5.5 (Claude Code) | Credential checks, staging D1 + migrations + seed (admin, flags), Stripe test prices + webhook, admin TOTP MFA, GitHub push, CI fixes (gitleaks licence, false positives) → CI green | ~16 min | Deploy blocked: token lacks R2/Pages/Registrar/DNS/Email permissions |
| 3 | 2026-12-02 11:58–12:45 | Claude Opus 5.5 (Claude Code) | Staging deploy; real-provider spikes; real generation runs; CMS/AI edit/Stripe/export/domain verification on staging; 9 defects fixed; evidence and docs | ~47 min | Coverage 5 → 14 / 20 |
| 4 | 2026-12-02 12:45–13:25 | Claude Opus 5.5 (Claude Code) + independent security-review subagent (~256k tokens) | A15/A16 tests, browser component/a11y/keyboard/RTL tests (2 overflow bugs fixed), independent security review, all 12 findings fixed with regression tests, redeployed, CI green | ~40 min | Coverage 14 → 19 / 20; P0 gate 17/17 |
| 5 | 2026-12-02 13:25–13:55 | Claude Opus 5.5 (Claude Code) | Sign-in email to any address (operator), Harbourline Builders demo generation, promo video v1 (Playwright recording + ffmpeg), share page | ~30 min | |
| 6 | 2026-12-02 13:55–14:10 | Claude Opus 5.5 (Claude Code) | Build progress modal with named steps, monotonic job progress, e2e | ~15 min | |
| 7 | 2026-12-02 14:10–14:55 | Claude Opus 5.5 (Claude Code) | Design playbook (cited guidelines, 8 industry playbooks, enforced rules, lint), A/B design eval (2 rounds, blind AI judge), report page; image options spike (Workers AI FLUX) | ~45 min | Eval US$4.21 |
| 8 | 2026-12-02 14:55–15:50 | Claude Opus 5.5 (Claude Code) | Plan interest (Turnstile, operator email), contextual AI images (Workers AI + WebP), demo regenerated, promo video v2 (plan → built story), docs | ~55 min | Lighthouse mobile 100/100 |

## Measurements (2026-12-02)

| Metric | Value | Method |
|---|---|---|
| Source LOC (TS/TSX/SQL/MJS/CSS, excl. dependencies and generated font map) | 11,194 | `git ls-files` + `wc -l` |
| of which test code | 1,027 | test directories only |
| Automated tests | 60 (+1 Playwright journey, + 4 opt-in real-provider spikes) | vitest + Playwright |
| Runtime AI calls made (staging) | 5 calls, US$0.545 total; one full generation US$0.454 | staging `cost_ledger` (estimated from price table) |
| Generation time (staging) | concepts 39 s; selected site + CVI + deploy 200 s | job timestamps |

## Costs

| Category | Amount | Source |
|---|---|---|
| Development model usage | TBD | Claude Code usage report (operator) |
| Runtime AI generation (staging, all runs to 15:46) | US$2.42 (text US$2.40 across 23 calls; images US$0.016 for 15 images) | staging `cost_ledger` |
| Design eval (playbook v1.0 and v1.1, 2 rounds × 8 businesses × 2 arms + judge) | US$4.21 (estimated) | `tests/e2e/design-eval/out/*.json` |
| Infrastructure | Existing Workers Paid plan; R2 enabled (free tier); Email Service; no domain purchases | Cloudflare billing |

## Decisions and deviations
- Repository is `ep002-webgenerator` instead of the proposed name (ADR-0001).
- No OpenAI key: imagery and logos are deterministic vector compositions; AI image generation is BLOCKED (ADR-0005).
- Superseded for site imagery (2026-12-02): contextual images are generated with FLUX.1 [schnell] on Cloudflare Workers AI, labelled as examples (ADR-0009).
- One shared Cloudflare token for staging and sign-in email to any address (operator decisions, ADR-0008).
- Paid plans collect "register interest" (Turnstile-protected, emailed to the operator) instead of checkout before launch (ADR-0009).
- Design playbook v1.1 is live on staging after a blind A/B eval (8/8 preferred; docs/design/DESIGN_PLAYBOOK.md §9).
- Email provider: Cloudflare Email Service (operator decision).
- AI budget: NZ$50/day (operator). FX 0.56 USD/NZD dated 2026-12-02, chosen by the agent slightly below the latest
  published rate (XE 0.563 on 4 Nov 2026), which makes the cap ≈ US$28/day. The operator should confirm or replace it.
- Stripe test prices (agent-chosen, test mode only): Starter US$11/month, Business US$22/month (≈ NZ$19/NZ$39).
- Workflows + D1 intent + cron reconciliation instead of Queues (ADR-0004). Further small stack deviations in ADR-0007.

## Defects found by testing (and fixed)
1. Concept job batch id was random per request, which broke idempotent replays (API test).
2. Machine translation translated structural fields (blog block `type`) and broke the site schema (local end-to-end run).
3. Better Auth would have started with a library default secret if `AUTH_SECRET` was missing. It now fails closed.
4. Dashboard step links resolved relative to the current sub-route (Playwright).
5. opentype.js produced NaN coordinates for some glyph offsets; glyphs are now translated manually (brand tests).
6. Real API: the per-kind content schema was too large for structured outputs. Switched to a flat schema (staging).
7. Workers "Illegal invocation" in the DNS-over-HTTPS resolver (staging).
8. AI-edit idempotent replay returned "no credits" instead of the original job (staging).
9. Malformed stored proposal returned 500 instead of 422 (integration test).
10. New free accounts didn't receive their initial AI-edit credit (staging).
11. Lighthouse: eyebrow text contrast 3.5:1; raised to ≥ 4.5:1.
12. Mobile header wrapped with long language names; compact switcher added.
13. The sandbox registrar needs a registrant contact. The registrant is now passed through and never stored (staging).
14. Shell sourcing stripped quotes from the `OPS_CONFIG` JSON; explicit config errors and readiness checks added.
15. The pricing disclaimer inherited `white-space: nowrap` and overflowed at 360 px (browser test).
16. Long unbroken words could overflow headings on narrow screens; wrapping and hyphenation added.
17–28. Independent security review: 2 High, 4 Medium, 3 Low, 3 suspected, all fixed
    (`docs/evidence/SECURITY-REVIEW-2026-12-02.md`).
29. An exact Idempotency-Key replay was evaluated against the free allowance before the idempotency lookup.
