# ADR-0004: Jobs — Workflows with D1 job intent (no Queues yet)

- Status: Accepted
- Date: 2026-12-02

## Decision
- The `jobs` table is the durable intent. A unique key on `(tenant, kind, idempotency_key)` plus a payload hash
  binds each Idempotency-Key to one request. Per-tenant and global concurrency caps are enforced in the same
  conditional INSERT.
- Each job runs as one Cloudflare Workflow instance whose **instance id equals the job id**, so dispatch is
  idempotent. Steps are checkpointed (`step.do`), and large artifacts go to R2, never into step state.
- The API dispatches through an RPC service binding (`JobsService.startJob`). If that call is lost, a cron job
  (every 5 minutes) re-dispatches stranded `queued` jobs. This covers the "outbox + reconciliation" requirement
  without Queues. Queues stay available on Workers Paid if fan-out is ever needed.
- Credits are debited once per job with operation key `job:<id>` and refunded once (`refund:<id>`) if the job
  fails. AI budget is reserved before every provider call attempt, then settled or released.
- Kill switches (`feature_flags`) are checked before every AI call and every deployment. Missing flags count as
  disabled.

## Consequences
Every privileged provider call (AI, Pages, Registrar) happens in the jobs Worker, which has no public routes.
