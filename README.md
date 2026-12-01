# SiteForge — EP002 of *60 Dev Minutes*

> Can AI build an entire website creation business with just 60 minutes of human engineering input?

SiteForge turns a short business questionnaire into **three graphical design concepts**, a full
**corporate visual identity (CVI)**, one **functional multilingual website** deployed to Cloudflare Pages,
a **CMS** (visual, structured and AI-assisted editing) and **domain/hosting** management.

**Status (2026-12-02): staging deployed at https://siteforge.kratt.nz with real providers (Claude Opus 5.5,
Cloudflare Pages, Registrar sandbox, Stripe test mode, Email Service). 14/20 acceptance criteria PASS (see the
acceptance matrix and `docs/evidence/`). Demo mode only: public signup closed, no live payments, no real domain
purchases.** Payments use Stripe *test mode*. Domain
registration uses the Cloudflare Registrar *sandbox*. Nothing in this repository is a live commercial offer.

- Product and engineering specification: [`docs/SPECIFICATION_PUBLIC_V1.0.md`](docs/SPECIFICATION_PUBLIC_V1.0.md)
- Architecture decisions: [`docs/adr/`](docs/adr)
- Acceptance matrix (PASS / FAIL / BLOCKED / NOT RUN with evidence): [`docs/ACCEPTANCE.md`](docs/ACCEPTANCE.md)
- Episode ledger (human time, agent time, cost): [`docs/LEDGER.md`](docs/LEDGER.md)
- Developer setup and deployment: [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md)

## Repository layout

```text
apps/dashboard/      React + Vite + Tailwind dashboard, onboarding, CMS
apps/api/            Hono control-plane Worker (auth, projects, CMS, billing, domains); serves the dashboard
apps/public-api/     Restricted public Worker for generated sites' forms and analytics
apps/jobs/           Workflows, queue consumers, scheduled reconciliation
packages/contracts/  Zod schemas, API DTOs, error codes
packages/renderer/   Deterministic static-site renderer and template families
packages/brand/      CVI generation and export (SVG, PNG, PDF, ZIP)
packages/providers/  AI, payment, mail, Pages deploy and registrar adapters (+ labelled fakes)
packages/db/         D1 migrations, repositories, tenancy helpers
packages/generation/ Prompts, AI wire schemas, site assembly, translation, labelled fixture provider
packages/i18n/       Locale helpers and UI dictionaries
packages/testing/    Fixtures and fakes for tests
infra/               Wrangler configuration templates and provisioning scripts
tests/e2e/           Playwright browser tests
docs/                Public spec, ADRs, acceptance matrix, ledger
```

## Principles

- **Trusted rendering only.** AI produces validated structured data, never HTML or JavaScript. A deterministic
  renderer turns site JSON into static files.
- **No silent mocks.** Every fake provider is labelled `FIXTURE` in the UI and in evidence. Real integrations that
  aren't available yet are reported as **BLOCKED**, not as passing.
- **No spending without approval.** Live payments, real domain registrations and paid provider calls sit behind
  feature flags that are off by default.
- **Assume the source is public.** Security never depends on hiding code.

## Licence

Source is published for the *60 Dev Minutes* experiment. All rights reserved by Kratt Ventures Limited unless stated
otherwise. Generated customer deliverables are covered by the product terms, not this repository.
