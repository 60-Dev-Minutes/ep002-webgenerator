# ADR-0007: Stack versions and small deviations from the suggested layout

- Status: Accepted
- Date: 2026-12-02

| Topic | Spec suggestion | Implemented | Why |
|---|---|---|---|
| UI components | shadcn/ui | Hand-written shadcn-style primitives (`apps/dashboard/src/components/ui.tsx`) on Tailwind 4 | Avoids the CLI code generator. Only a handful of primitives were needed |
| Router | — | react-router 7 | react-router 8 needs Node ≥ 22.22; the workspace uses engine-strict on Node 22.17 |
| TypeScript | — | 5.9 | 7.x (native) is too new for some tooling |
| Layout | `packages/*` list | Added `packages/generation` (prompts, wire schemas, assembly, fixture provider) | Shared by the jobs Worker and tests; keeps `providers` limited to adapters |
| Queues | Queues + Workflows | Workflows + D1 job intent + cron reconciliation (ADR-0004) | Fewer moving parts. Same durability guarantees |
| Image AI | OpenAI images | Deterministic vector/illustration pipeline (ADR-0005) | No key available |
| Vitest Workers integration | `@cloudflare/vitest-pool-workers` | `@cloudflare/vitest-plugin` | The pool package was renamed and deprecated |
