# Development and deployment

## Prerequisites
- Node 22 (`.nvmrc`), pnpm 10
- A Cloudflare account on Workers Paid, for staging (D1, R2, Workflows, Pages, Email Service)

## Local development (fixture providers, no keys needed)

```bash
pnpm install --frozen-lockfile
cp apps/api/.dev.vars.example apps/api/.dev.vars   # then put random 64-hex values in the three secrets
pnpm db:migrate:local
pnpm dev:local          # builds the dashboard, runs api + jobs + public Workers on http://localhost:8787
```

- Sign in at http://localhost:8787. In local mode, magic-link emails are kept in memory. Read them at
  `GET /api/v1/dev/outbox` (this route returns 404 outside `ENVIRONMENT=local`).
- `POST /api/v1/dev/seed-flags` (send header `Origin: http://localhost:8787`) turns on the local feature flags.
- Without `AI_TEXT_KEY` in `apps/jobs/.dev.vars`, the **FIXTURE** text provider is used. Its output is labelled as
  fixture everywhere. Without Pages credentials, the **FIXTURE** deployer is used and URLs end in `.fixture.invalid`.
- For dashboard hot reload, run `pnpm --filter @siteforge/dashboard dev`. Vite on :5173 proxies `/api` and `/preview`
  to :8787.

## Commands

| Command | What it does |
|---|---|
| `pnpm -r typecheck` | TypeScript across all packages |
| `pnpm test` | Unit and integration tests. D1/R2/Workers tests run inside workerd via `@cloudflare/vitest-plugin` |
| `pnpm test:e2e` | Playwright journey against the running local stack (`pnpm dev:local` first) |
| `pnpm safety` | Fails if any tracked file looks like an internal document or a credential |
| `pnpm db:migrate:local` | Applies D1 migrations to the local persisted database |

## Test inventory (as of 2026-12-02)

| Suite | Tests | Runtime | Covers |
|---|---|---|---|
| packages/renderer | 17 | Node | Locales, routes, escaping/XSS, URL allowlist, CSP, noindex demo, live gates, RTL, determinism, concept distinctness |
| packages/generation | 6 | Node | Redaction, concepts, assembly, translation, link/price sanitizing, AI edit proposals |
| packages/brand | 2 | Node + resvg-wasm | Full kit: PNG/SVG/ICO/PDF/ZIP validity, vector wordmarks, placeholders, licence variants |
| packages/db | 10 | workerd (D1) | Tenancy, concurrent credits/budget/job caps, optimistic revisions |
| apps/jobs | 3 | workerd (D1, R2, wasm) | Concepts → build → brand kit → verified demo deploy; kill switch; failed deploy keeps prior site |
| apps/api | 17 | workerd + stubs | Magic-link auth, cookie flags, uploads, 21-endpoint tenant isolation matrix, CSRF, idempotency, entitlements, sponsorship, domains, Stripe webhooks |
| tests/e2e | 1 journey | Chromium | Questionnaire (autosave/resume) → concepts → build → visual edit in sandboxed preview → et locale → publish → brand kit → domains; axe WCAG 2.2 AA on projects and questionnaire |

## Staging deployment (Cloudflare)

These one-time provisioning steps need an operator token (see "Required access" below).

```bash
# 1. Resources
wrangler d1 create siteforge-staging              # put the id into apps/*/wrangler.jsonc env.staging
wrangler r2 bucket create siteforge-staging-files
wrangler email sending enable siteforge.kratt.nz   # Cloudflare Email Service sending domain

# 2. Schema
wrangler d1 migrations apply DB --remote -c apps/api/wrangler.jsonc -e staging

# 3. Secrets (never committed)
wrangler secret put AUTH_SECRET -c apps/api/wrangler.jsonc -e staging
wrangler secret put PREVIEW_SIGNING_KEY -c apps/api/wrangler.jsonc -e staging
wrangler secret put SUBSCRIBER_HMAC_KEY -c apps/api/wrangler.jsonc -e staging
wrangler secret put STRIPE_SECRET_KEY -c apps/api/wrangler.jsonc -e staging      # sk_test_ only (refused otherwise)
wrangler secret put STRIPE_WEBHOOK_SECRET -c apps/api/wrangler.jsonc -e staging
wrangler secret put OPS_CONFIG -c apps/api/wrangler.jsonc -e staging              # private limits JSON
wrangler secret put TURNSTILE_SECRET_KEY -c apps/api/wrangler.jsonc -e staging    # sign-in bot protection (site key is the TURNSTILE_SITE_KEY var)
wrangler secret put AI_TEXT_KEY -c apps/jobs/wrangler.jsonc -e staging
wrangler secret put CF_ACCOUNT_ID -c apps/jobs/wrangler.jsonc -e staging
wrangler secret put CF_PAGES_TOKEN -c apps/jobs/wrangler.jsonc -e staging
wrangler secret put CF_REGISTRAR_TOKEN -c apps/jobs/wrangler.jsonc -e staging
wrangler secret put OPS_CONFIG -c apps/jobs/wrangler.jsonc -e staging

# 4. Deploy (jobs first: the API binds to it)
pnpm --filter @siteforge/dashboard build
wrangler deploy -c apps/jobs/wrangler.jsonc -e staging
wrangler deploy -c apps/public-api/wrangler.jsonc -e staging
wrangler deploy -c apps/api/wrangler.jsonc -e staging
```

Never `source` a file containing `OPS_CONFIG` in a shell: the shell strips the JSON quotes. Upload secrets with
`wrangler secret bulk <file.json>` written by a script.

Every feature flag starts **off**. An admin turns them on in the Admin page (2FA required) or with SQL during
bootstrap. Live payments, real domain registration and live publishing stay off until the operator approves them
separately.

### Required access (least privilege)
- **Deploy token** (CI/operator): Workers Scripts Edit, Workers Routes Edit (zone kratt.nz), D1 Edit, Workers R2
  Storage Edit, Workflows Edit, Email Sending Edit, Account Settings Read.
- **`CF_PAGES_TOKEN`** (jobs Worker secret): Cloudflare Pages Edit only.
- **`CF_REGISTRAR_TOKEN`** (jobs Worker secret): Registrar Sandbox. The live Registrar permission is a separate token
  and is only issued after operator approval.

## Rollback
- **Customer sites:** the History panel redeploys the exact stored artifact of a previously published revision.
- **Platform:** `wrangler rollback` per Worker. D1 point-in-time restore via Time Travel
  (`wrangler d1 time-travel restore`). Restores can't re-trigger payments or registrations, because those are
  reconciled against provider state.
