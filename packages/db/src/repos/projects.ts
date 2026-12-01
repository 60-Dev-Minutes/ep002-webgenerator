import type { ProjectStatus } from "@siteforge/contracts";
import { all, first, newId, nowIso, randomToken, run, sha256Hex, stableJson, type TenantCtx } from "../core.js";

export interface ProjectRow {
  id: string;
  tenant_id: string;
  slug: string;
  name: string;
  status: ProjectStatus;
  questionnaire_version: number;
  concept_snapshot_id: string | null;
  selected_concept_id: string | null;
  active_demo_revision_id: string | null;
  active_live_revision_id: string | null;
  head_revision_version: number;
  public_site_id: string;
  ownership_grant_id: string | null;
  expires_at: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

function slugify(name: string): string {
  return (
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "site"
  );
}

export async function createProject(ctx: TenantCtx, name: string, expiresAt: string | null): Promise<ProjectRow> {
  const id = newId("prj");
  const now = nowIso();
  const base = slugify(name);
  const slug = `${base}-${id.slice(-6).toLowerCase()}`;
  // Public site id is used by generated sites' form/analytics calls. Not a secret, not an authorization token.
  const publicSiteId = `s_${randomToken(12)}`;
  await run(
    ctx.db,
    `INSERT INTO projects (id, tenant_id, slug, name, status, public_site_id, expires_at, created_at, updated_at) VALUES (?,?,?,?, 'draft', ?, ?, ?, ?)`,
    id, ctx.tenantId, slug, name.slice(0, 120), publicSiteId, expiresAt, now, now,
  );
  return (await getProject(ctx, id))!;
}

/** Tenant-scoped read. Returns null for other tenants' projects (route maps to 404). */
export async function getProject(ctx: TenantCtx, projectId: string): Promise<ProjectRow | null> {
  return first<ProjectRow>(ctx.db, "SELECT * FROM projects WHERE tenant_id = ? AND id = ?", ctx.tenantId, projectId);
}

export async function listProjects(ctx: TenantCtx, opts: { cursor?: string; limit: number }): Promise<ProjectRow[]> {
  return opts.cursor
    ? all<ProjectRow>(ctx.db, "SELECT * FROM projects WHERE tenant_id = ? AND archived_at IS NULL AND id < ? ORDER BY id DESC LIMIT ?", ctx.tenantId, opts.cursor, opts.limit)
    : all<ProjectRow>(ctx.db, "SELECT * FROM projects WHERE tenant_id = ? AND archived_at IS NULL ORDER BY id DESC LIMIT ?", ctx.tenantId, opts.limit);
}

export async function countActiveProjects(ctx: TenantCtx): Promise<number> {
  const r = await first<{ n: number }>(ctx.db, "SELECT COUNT(*) AS n FROM projects WHERE tenant_id = ? AND archived_at IS NULL", ctx.tenantId);
  return r?.n ?? 0;
}

export async function renameProject(ctx: TenantCtx, projectId: string, name: string): Promise<boolean> {
  return (await run(ctx.db, "UPDATE projects SET name = ?, updated_at = ? WHERE tenant_id = ? AND id = ?", name.slice(0, 120), nowIso(), ctx.tenantId, projectId)) === 1;
}

export async function archiveProject(ctx: TenantCtx, projectId: string): Promise<boolean> {
  const now = nowIso();
  return (await run(ctx.db, "UPDATE projects SET status = 'archived', archived_at = ?, updated_at = ? WHERE tenant_id = ? AND id = ? AND status <> 'live'", now, now, ctx.tenantId, projectId)) === 1;
}

/** Conditional status transition; returns false if the project wasn't in one of `from`. */
export async function transitionProject(db: D1Database, tenantId: string, projectId: string, from: ProjectStatus[], to: ProjectStatus, extra: Partial<Pick<ProjectRow, "selected_concept_id" | "concept_snapshot_id" | "active_demo_revision_id">> = {}): Promise<boolean> {
  const sets = ["status = ?", "updated_at = ?"];
  const params: unknown[] = [to, nowIso()];
  for (const [k, v] of Object.entries(extra)) {
    sets.push(`${k} = ?`);
    params.push(v);
  }
  const placeholders = from.map(() => "?").join(",");
  return (await run(db, `UPDATE projects SET ${sets.join(", ")} WHERE tenant_id = ? AND id = ? AND status IN (${placeholders})`, ...params, tenantId, projectId, ...from)) === 1;
}

// ---------- Questionnaire ----------

export interface DraftRow {
  version: number;
  schema_version: number;
  data_json: string;
  updated_at: string;
}

export async function getDraft(ctx: TenantCtx, projectId: string): Promise<DraftRow | null> {
  return first<DraftRow>(ctx.db, "SELECT version, schema_version, data_json, updated_at FROM questionnaire_drafts WHERE tenant_id = ? AND project_id = ?", ctx.tenantId, projectId);
}

/** Optimistic-concurrency autosave. baseVersion 0 creates the draft. Returns new version, or null on conflict. */
export async function saveDraft(ctx: TenantCtx, projectId: string, baseVersion: number, schemaVersion: number, data: unknown): Promise<number | null> {
  const json = JSON.stringify(data);
  const now = nowIso();
  if (baseVersion === 0) {
    const changes = await run(
      ctx.db,
      "INSERT INTO questionnaire_drafts (tenant_id, project_id, version, schema_version, data_json, updated_by, updated_at) VALUES (?,?,1,?,?,?,?) ON CONFLICT(tenant_id, project_id) DO NOTHING",
      ctx.tenantId, projectId, schemaVersion, json, ctx.userId, now,
    );
    return changes === 1 ? 1 : null;
  }
  const changes = await run(
    ctx.db,
    "UPDATE questionnaire_drafts SET version = version + 1, schema_version = ?, data_json = ?, updated_by = ?, updated_at = ? WHERE tenant_id = ? AND project_id = ? AND version = ?",
    schemaVersion, json, ctx.userId, now, ctx.tenantId, projectId, baseVersion,
  );
  return changes === 1 ? baseVersion + 1 : null;
}

export interface SnapshotRow {
  id: string;
  project_id: string;
  version: number;
  schema_version: number;
  data_json: string;
  data_hash: string;
  created_at: string;
}

/** Immutable snapshot of the submitted questionnaire. Re-submitting identical data returns the existing snapshot. */
export async function snapshotQuestionnaire(ctx: TenantCtx, projectId: string, schemaVersion: number, data: unknown): Promise<SnapshotRow> {
  const json = stableJson(data);
  const hash = await sha256Hex(json);
  const latest = await first<SnapshotRow>(ctx.db, "SELECT * FROM questionnaire_snapshots WHERE tenant_id = ? AND project_id = ? ORDER BY version DESC LIMIT 1", ctx.tenantId, projectId);
  if (latest && latest.data_hash === hash) return latest;
  const version = (latest?.version ?? 0) + 1;
  const id = newId("qsn");
  await ctx.db.batch([
    ctx.db
      .prepare("INSERT INTO questionnaire_snapshots (id, tenant_id, project_id, version, schema_version, data_json, data_hash, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .bind(id, ctx.tenantId, projectId, version, schemaVersion, json, hash, ctx.userId, nowIso()),
    ctx.db.prepare("UPDATE projects SET questionnaire_version = ?, updated_at = ? WHERE tenant_id = ? AND id = ?").bind(version, nowIso(), ctx.tenantId, projectId),
  ]);
  return (await first<SnapshotRow>(ctx.db, "SELECT * FROM questionnaire_snapshots WHERE id = ?", id))!;
}

export async function getSnapshot(db: D1Database, tenantId: string, snapshotId: string): Promise<SnapshotRow | null> {
  return first<SnapshotRow>(db, "SELECT * FROM questionnaire_snapshots WHERE tenant_id = ? AND id = ?", tenantId, snapshotId);
}
