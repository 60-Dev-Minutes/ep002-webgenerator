import { all, dayUtc, first, newId, nowIso, run } from "../core.js";

/**
 * Credits and AI budget. Every mutation is a SINGLE conditional SQL statement: D1 executes statements
 * serially against one SQLite primary, so the "check + insert" can't interleave with another writer.
 * operation_key UNIQUE makes every grant/debit/reservation idempotent.
 */

export async function creditBalance(db: D1Database, tenantId: string): Promise<number> {
  const r = await first<{ b: number | null }>(db, "SELECT SUM(delta) AS b FROM credit_ledger WHERE tenant_id = ?", tenantId);
  return r?.b ?? 0;
}

export type LedgerResult = "applied" | "duplicate" | "insufficient";

/** Grant (delta > 0) or debit (delta < 0) credits. Never lets the balance go negative. */
export async function applyCredit(db: D1Database, tenantId: string, operationKey: string, delta: number, reason: string, jobId: string | null = null): Promise<LedgerResult> {
  if (!Number.isInteger(delta) || delta === 0) throw new Error("delta must be a non-zero integer");
  const changes = await run(
    db,
    `INSERT INTO credit_ledger (id, tenant_id, operation_key, delta, reason, job_id, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ?
     WHERE (SELECT COALESCE(SUM(delta), 0) FROM credit_ledger WHERE tenant_id = ?) + ? >= 0
     ON CONFLICT(operation_key) DO NOTHING`,
    newId("crd"), tenantId, operationKey, delta, reason, jobId, nowIso(), tenantId, delta,
  );
  if (changes === 1) return "applied";
  const existing = await first<{ tenant_id: string; delta: number }>(db, "SELECT tenant_id, delta FROM credit_ledger WHERE operation_key = ?", operationKey);
  if (existing) {
    if (existing.tenant_id !== tenantId || existing.delta !== delta) throw new Error("operation_key reused with different parameters");
    return "duplicate";
  }
  return "insufficient";
}

export interface BudgetConfig {
  /** Aggregate daily cap for AI spend across all tenants, USD micro-dollars. */
  dailyCapMicros: number;
  /** Per-tenant daily cap, so one account can't exhaust the shared budget. */
  tenantDailyCapMicros?: number;
}

const ACTIVE_SPEND = `COALESCE(SUM(CASE status WHEN 'reserved' THEN reserved_micros WHEN 'settled' THEN settled_micros ELSE 0 END), 0)`;

export async function reserveBudget(
  db: D1Database,
  cfg: BudgetConfig,
  r: { tenantId: string; jobId: string | null; operationKey: string; micros: number },
): Promise<{ result: LedgerResult; reservationId: string | null }> {
  const id = newId("bud");
  const day = dayUtc();
  const now = nowIso();
  const changes = await run(
    db,
    `INSERT INTO budget_reservations (id, tenant_id, job_id, operation_key, day, reserved_micros, status, created_at, updated_at)
     SELECT ?, ?, ?, ?, ?, ?, 'reserved', ?, ?
     WHERE (SELECT ${ACTIVE_SPEND} FROM budget_reservations WHERE day = ?) + ? <= ?
       AND (SELECT ${ACTIVE_SPEND} FROM budget_reservations WHERE day = ? AND tenant_id = ?) + ? <= ?
     ON CONFLICT(operation_key) DO NOTHING`,
    id, r.tenantId, r.jobId, r.operationKey, day, r.micros, now, now, day, r.micros, cfg.dailyCapMicros,
    day, r.tenantId, r.micros, cfg.tenantDailyCapMicros ?? cfg.dailyCapMicros,
  );
  if (changes === 1) return { result: "applied", reservationId: id };
  const existing = await first<{ id: string }>(db, "SELECT id FROM budget_reservations WHERE operation_key = ?", r.operationKey);
  if (existing) return { result: "duplicate", reservationId: existing.id };
  return { result: "insufficient", reservationId: null };
}

/** Settle with actual cost (may be lower or, if the provider over-ran, higher than reserved). */
export async function settleBudget(db: D1Database, reservationId: string, actualMicros: number): Promise<void> {
  await run(db, "UPDATE budget_reservations SET status = 'settled', settled_micros = ?, updated_at = ? WHERE id = ? AND status = 'reserved'", actualMicros, nowIso(), reservationId);
}

export async function releaseBudget(db: D1Database, reservationId: string): Promise<void> {
  await run(db, "UPDATE budget_reservations SET status = 'released', updated_at = ? WHERE id = ? AND status = 'reserved'", nowIso(), reservationId);
}

export async function budgetToday(db: D1Database, cfg: BudgetConfig) {
  const day = dayUtc();
  const r = await first<{ spent: number }>(db, `SELECT ${ACTIVE_SPEND} AS spent FROM budget_reservations WHERE day = ?`, day);
  const spent = r?.spent ?? 0;
  return { day, spentMicros: spent, capMicros: cfg.dailyCapMicros, pct: cfg.dailyCapMicros ? Math.round((spent / cfg.dailyCapMicros) * 100) : 100 };
}

export interface CostEntry {
  tenantId: string;
  jobId: string | null;
  operationKey: string;
  category: "ai_text" | "ai_image" | "infra" | "email" | "domain";
  provider: string;
  model?: string;
  stage?: string;
  inputTokens?: number;
  outputTokens?: number;
  images?: number;
  costMicros: number;
  estimated: boolean;
}

export async function recordCost(db: D1Database, c: CostEntry): Promise<void> {
  await run(
    db,
    `INSERT INTO cost_ledger (id, tenant_id, job_id, operation_key, category, provider, model, stage, input_tokens, output_tokens, images, cost_micros, currency, estimated, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'USD', ?, ?) ON CONFLICT(operation_key) DO NOTHING`,
    newId("cst"), c.tenantId, c.jobId, c.operationKey, c.category, c.provider, c.model ?? null, c.stage ?? null, c.inputTokens ?? null, c.outputTokens ?? null, c.images ?? null, c.costMicros, c.estimated ? 1 : 0, nowIso(),
  );
}

export async function jobCosts(db: D1Database, tenantId: string, jobId: string) {
  return all<{ stage: string; model: string; input_tokens: number; output_tokens: number; images: number; cost_micros: number; estimated: number }>(
    db,
    "SELECT stage, model, input_tokens, output_tokens, images, cost_micros, estimated FROM cost_ledger WHERE tenant_id = ? AND job_id = ? ORDER BY created_at",
    tenantId,
    jobId,
  );
}
