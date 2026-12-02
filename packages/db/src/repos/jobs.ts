import type { JobKind, JobStatus } from "@siteforge/contracts";
import { all, first, newId, nowIso, run, sha256Hex, stableJson } from "../core.js";

export interface JobRow {
  id: string;
  tenant_id: string;
  project_id: string | null;
  kind: JobKind;
  idempotency_key: string;
  input_hash: string;
  input_json: string;
  status: JobStatus;
  workflow_id: string | null;
  attempts: number;
  progress_json: string;
  result_json: string | null;
  error_code: string | null;
  error_message: string | null;
  reservation_id: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface JobLimits {
  perTenant: number;
  global: number;
}

export type CreateJobResult =
  | { outcome: "created"; job: JobRow }
  | { outcome: "existing"; job: JobRow }
  | { outcome: "idempotency_mismatch" }
  | { outcome: "tenant_busy" }
  | { outcome: "capacity" };

const ACTIVE = "('queued','running','waiting')";

/**
 * Create a job atomically, respecting per-tenant and global concurrency caps in the same statement.
 * The idempotency key is bound to (tenant, kind) and to the payload hash: same key + different payload → mismatch.
 */
export async function createJob(
  db: D1Database,
  limits: JobLimits,
  j: { tenantId: string; projectId: string | null; kind: JobKind; idempotencyKey: string; input: unknown; createdBy: string },
): Promise<CreateJobResult> {
  const inputJson = stableJson(j.input);
  const inputHash = await sha256Hex(inputJson);
  const existing = await first<JobRow>(db, "SELECT * FROM jobs WHERE tenant_id = ? AND kind = ? AND idempotency_key = ?", j.tenantId, j.kind, j.idempotencyKey);
  if (existing) return existing.input_hash === inputHash ? { outcome: "existing", job: existing } : { outcome: "idempotency_mismatch" };
  const id = newId("job");
  const now = nowIso();
  const changes = await run(
    db,
    `INSERT INTO jobs (id, tenant_id, project_id, kind, idempotency_key, input_hash, input_json, status, created_by, created_at, updated_at)
     SELECT ?,?,?,?,?,?,?, 'queued', ?, ?, ?
     WHERE (SELECT COUNT(*) FROM jobs WHERE tenant_id = ? AND status IN ${ACTIVE}) < ?
       AND (SELECT COUNT(*) FROM jobs WHERE status IN ${ACTIVE}) < ?
     ON CONFLICT(tenant_id, kind, idempotency_key) DO NOTHING`,
    id, j.tenantId, j.projectId, j.kind, j.idempotencyKey, inputHash, inputJson, j.createdBy, now, now, j.tenantId, limits.perTenant, limits.global,
  );
  if (changes === 1) return { outcome: "created", job: (await getJob(db, j.tenantId, id))! };
  const raced = await first<JobRow>(db, "SELECT * FROM jobs WHERE tenant_id = ? AND kind = ? AND idempotency_key = ?", j.tenantId, j.kind, j.idempotencyKey);
  if (raced) return raced.input_hash === inputHash ? { outcome: "existing", job: raced } : { outcome: "idempotency_mismatch" };
  const tenantActive = await first<{ n: number }>(db, `SELECT COUNT(*) AS n FROM jobs WHERE tenant_id = ? AND status IN ${ACTIVE}`, j.tenantId);
  return (tenantActive?.n ?? 0) >= limits.perTenant ? { outcome: "tenant_busy" } : { outcome: "capacity" };
}

export async function getJob(db: D1Database, tenantId: string, jobId: string): Promise<JobRow | null> {
  return first<JobRow>(db, "SELECT * FROM jobs WHERE tenant_id = ? AND id = ?", tenantId, jobId);
}

/** Service-side read (jobs Worker) where the tenant comes from the job record itself. */
export async function getJobById(db: D1Database, jobId: string): Promise<JobRow | null> {
  return first<JobRow>(db, "SELECT * FROM jobs WHERE id = ?", jobId);
}

export async function listProjectJobs(db: D1Database, tenantId: string, projectId: string, limit = 20): Promise<JobRow[]> {
  return all<JobRow>(db, "SELECT * FROM jobs WHERE tenant_id = ? AND project_id = ? ORDER BY created_at DESC LIMIT ?", tenantId, projectId, limit);
}

export async function transitionJob(db: D1Database, jobId: string, from: JobStatus[], to: JobStatus, fields: { error_code?: string | null; error_message?: string | null; result_json?: string | null; workflow_id?: string | null } = {}): Promise<boolean> {
  const sets = ["status = ?", "updated_at = ?"];
  const params: unknown[] = [to, nowIso()];
  for (const [k, v] of Object.entries(fields)) {
    sets.push(`${k} = ?`);
    params.push(v);
  }
  if (to === "running") sets.push("attempts = attempts + 1");
  return (await run(db, `UPDATE jobs SET ${sets.join(", ")} WHERE id = ? AND status IN (${from.map(() => "?").join(",")})`, ...params, jobId, ...from)) === 1;
}

/**
 * Progress only moves forward: Workflows replay `run()` after every sleep/restart, which re-executes the
 * progress calls before the cached steps, and the dashboard must never see the bar jump backwards.
 */
export async function setJobProgress(db: D1Database, jobId: string, progress: { stage: string; pct: number } & Record<string, unknown>): Promise<void> {
  await run(
    db,
    "UPDATE jobs SET progress_json = ?, updated_at = ? WHERE id = ? AND COALESCE(json_extract(progress_json, '$.pct'), -1) < ?",
    JSON.stringify(progress), nowIso(), jobId, progress.pct,
  );
}

export async function setJobReservation(db: D1Database, jobId: string, reservationId: string | null): Promise<void> {
  await run(db, "UPDATE jobs SET reservation_id = ?, updated_at = ? WHERE id = ?", reservationId, nowIso(), jobId);
}

export async function recordStep(db: D1Database, jobId: string, step: string, status: "running" | "succeeded" | "failed" | "skipped", extra: { outputRef?: string; error?: string } = {}): Promise<void> {
  const now = nowIso();
  await run(
    db,
    `INSERT INTO job_steps (job_id, step, status, attempts, output_ref, error, started_at, finished_at) VALUES (?,?,?,1,?,?,?,?)
     ON CONFLICT(job_id, step) DO UPDATE SET status = excluded.status, attempts = job_steps.attempts + (CASE WHEN excluded.status = 'running' THEN 1 ELSE 0 END),
       output_ref = COALESCE(excluded.output_ref, job_steps.output_ref), error = excluded.error, finished_at = excluded.finished_at`,
    jobId, step, status, extra.outputRef ?? null, extra.error ?? null, now, status === "running" ? null : now,
  );
}

export async function jobSteps(db: D1Database, jobId: string) {
  return all<{ step: string; status: string; attempts: number; error: string | null; started_at: string; finished_at: string | null }>(db, "SELECT step, status, attempts, error, started_at, finished_at FROM job_steps WHERE job_id = ? ORDER BY started_at", jobId);
}

/** Jobs that were queued but never got a workflow (e.g. the API crashed between insert and dispatch). */
export async function strandedJobs(db: D1Database, olderThanIso: string): Promise<JobRow[]> {
  return all<JobRow>(db, "SELECT * FROM jobs WHERE status = 'queued' AND workflow_id IS NULL AND created_at < ? LIMIT 50", olderThanIso);
}
