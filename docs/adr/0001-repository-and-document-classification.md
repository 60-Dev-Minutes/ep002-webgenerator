# ADR-0001: Repository name and document classification

- Status: Accepted
- Date: 2026-12-02

## Context
The specifications propose the repository `60-Dev-Minutes/ep002-website-one-stop-shop`. The operator created
`60-Dev-Minutes/ep002-webgenerator` (public) and asked for it to be used. There are two specifications: a PUBLIC one,
which is publishable, and an INTERNAL one, which holds operational parameters and must never be published.

## Decision
- Use `60-Dev-Minutes/ep002-webgenerator` as the public repository.
- Keep only the PUBLIC specification, source code, ADRs, the acceptance matrix, the ledger and sanitized developer docs in it.
- Keep internal documents in `docs/internal/` locally. It is git-ignored and never pushed.
- `scripts/check-public-safety.mjs` fails the build when a tracked file carries an internal classification marker or
  looks like a credential. It runs in CI and should be run before every push. CI also runs a history-aware secret scan
  (gitleaks).
- Operational limits (budgets, quotas, rate limits) are read from environment configuration with conservative code
  defaults, so private values never need to be committed.

## Consequences
Implementers need local access to the internal spec. Public readers see the intended behaviour and the security
design, but not private tuning values.
