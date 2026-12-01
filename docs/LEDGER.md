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

## Measurements (2026-12-02)

| Metric | Value | Method |
|---|---|---|
| Source LOC (TS/TSX/SQL/MJS/CSS, excl. dependencies and generated font map) | 11,194 | `git ls-files` + `wc -l` |
| of which test code | 1,027 | test directories only |
| Automated tests | 57 (+1 Playwright journey) | vitest + Playwright, all passing locally and in CI |
| Runtime AI calls made | 0 real (fixture only) | `cost_ledger` |

## Costs

| Category | Amount | Source |
|---|---|---|
| Development model usage | TBD | Claude Code usage report (operator) |
| Runtime AI generation | US$0.00 | No real calls yet |
| Infrastructure | Existing Workers Paid plan; no new resources created yet | Cloudflare billing |

## Decisions and deviations
- Repository is `ep002-webgenerator` instead of the proposed name (ADR-0001).
- No OpenAI key: imagery and logos are deterministic vector compositions; AI image generation is BLOCKED (ADR-0005).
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
