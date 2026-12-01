import type { ConceptBrief, Site } from "@siteforge/contracts";
import { all, first, newId, nowIso, run, type TenantCtx } from "../core.js";

// ---------- Assets ----------
export interface AssetRow {
  id: string;
  tenant_id: string;
  project_id: string;
  purpose: "logo" | "photo" | "reference" | "generated" | "brand";
  storage_key: string;
  sha256: string;
  mime: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  original_name: string | null;
  licence: string;
  source: "upload" | "ai" | "platform";
  scan_status: "pending" | "accepted" | "rejected";
  rejection_reason: string | null;
  visibility: "private" | "approved_public";
  created_at: string;
  deleted_at: string | null;
}

export async function insertAsset(db: D1Database, a: Omit<AssetRow, "created_at" | "deleted_at" | "rejection_reason" | "visibility"> & { createdBy: string; visibility?: AssetRow["visibility"] }): Promise<void> {
  await run(
    db,
    `INSERT INTO assets (id, tenant_id, project_id, purpose, storage_key, sha256, mime, size_bytes, width, height, original_name, licence, source, scan_status, visibility, created_by, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    a.id, a.tenant_id, a.project_id, a.purpose, a.storage_key, a.sha256, a.mime, a.size_bytes, a.width, a.height, a.original_name, a.licence, a.source, a.scan_status, a.visibility ?? "private", a.createdBy, nowIso(),
  );
}

export async function getAsset(ctx: TenantCtx, assetId: string): Promise<AssetRow | null> {
  return first<AssetRow>(ctx.db, "SELECT * FROM assets WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL", ctx.tenantId, assetId);
}

export async function listAssets(ctx: TenantCtx, projectId: string): Promise<AssetRow[]> {
  return all<AssetRow>(ctx.db, "SELECT * FROM assets WHERE tenant_id = ? AND project_id = ? AND deleted_at IS NULL AND purpose IN ('logo','photo','reference') ORDER BY created_at", ctx.tenantId, projectId);
}

export async function projectUploadBytes(ctx: TenantCtx, projectId: string): Promise<number> {
  const r = await first<{ n: number | null }>(ctx.db, "SELECT SUM(size_bytes) AS n FROM assets WHERE tenant_id = ? AND project_id = ? AND source = 'upload'" /* deleted-but-not-purged bytes still count */, ctx.tenantId, projectId);
  return r?.n ?? 0;
}

export async function softDeleteAsset(ctx: TenantCtx, assetId: string): Promise<boolean> {
  return (await run(ctx.db, "UPDATE assets SET deleted_at = ? WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL", nowIso(), ctx.tenantId, assetId)) === 1;
}

// ---------- Concepts ----------
export interface ConceptRow {
  id: string;
  tenant_id: string;
  project_id: string;
  snapshot_id: string;
  batch_id: string;
  ordinal: number;
  brief_json: string;
  desktop_key: string;
  mobile_key: string;
  generation_job_id: string;
  source: "ai" | "fixture";
  created_at: string;
}

export function insertConceptStmt(db: D1Database, c: Omit<ConceptRow, "created_at" | "brief_json"> & { brief: ConceptBrief }): D1PreparedStatement {
  return db
    .prepare(`INSERT INTO concepts (id, tenant_id, project_id, snapshot_id, batch_id, ordinal, brief_json, desktop_key, mobile_key, generation_job_id, source, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(batch_id, ordinal) DO NOTHING`)
    .bind(c.id, c.tenant_id, c.project_id, c.snapshot_id, c.batch_id, c.ordinal, JSON.stringify(c.brief), c.desktop_key, c.mobile_key, c.generation_job_id, c.source, nowIso());
}

export async function listConcepts(ctx: TenantCtx, projectId: string): Promise<ConceptRow[]> {
  return all<ConceptRow>(ctx.db, "SELECT * FROM concepts WHERE tenant_id = ? AND project_id = ? ORDER BY created_at DESC, ordinal ASC LIMIT 30", ctx.tenantId, projectId);
}

export async function getConcept(db: D1Database, tenantId: string, conceptId: string): Promise<ConceptRow | null> {
  return first<ConceptRow>(db, "SELECT * FROM concepts WHERE tenant_id = ? AND id = ?", tenantId, conceptId);
}

// ---------- Site revisions (immutable) ----------
export interface RevisionRow {
  id: string;
  tenant_id: string;
  project_id: string;
  version: number;
  parent_revision_id: string | null;
  site_json: string;
  source: "generation" | "cms" | "ai_edit" | "rollback" | "translation";
  validation: "valid" | "invalid";
  artifact_hash: string | null;
  created_by: string;
  created_at: string;
}

export type RevisionMeta = Omit<RevisionRow, "site_json">;

/**
 * Append a new immutable revision with optimistic concurrency against projects.head_revision_version.
 * Both statements run in one D1 batch (atomic). If the head moved, the UPDATE matches 0 rows and the INSERT,
 * guarded by the same condition, inserts nothing → caller gets "stale".
 */
export async function appendRevision(
  db: D1Database,
  r: { tenantId: string; projectId: string; baseVersion: number; site: Site; source: RevisionRow["source"]; createdBy: string; parentRevisionId: string | null },
): Promise<{ ok: true; revision: RevisionMeta } | { ok: false; reason: "stale"; headVersion: number }> {
  const id = newId("rev");
  const version = r.baseVersion + 1;
  const now = nowIso();
  const json = JSON.stringify(r.site);
  const res = await db.batch([
    db
      .prepare(
        `INSERT INTO site_revisions (id, tenant_id, project_id, version, parent_revision_id, site_json, source, validation, created_by, created_at)
         SELECT ?,?,?,?,?,?,?, 'valid', ?, ? WHERE (SELECT head_revision_version FROM projects WHERE tenant_id = ? AND id = ?) = ?`,
      )
      .bind(id, r.tenantId, r.projectId, version, r.parentRevisionId, json, r.source, r.createdBy, now, r.tenantId, r.projectId, r.baseVersion),
    db.prepare("UPDATE projects SET head_revision_version = ?, updated_at = ? WHERE tenant_id = ? AND id = ? AND head_revision_version = ?").bind(version, now, r.tenantId, r.projectId, r.baseVersion),
  ]);
  if ((res[0]?.meta.changes ?? 0) !== 1) {
    const head = await first<{ head_revision_version: number }>(db, "SELECT head_revision_version FROM projects WHERE tenant_id = ? AND id = ?", r.tenantId, r.projectId);
    return { ok: false, reason: "stale", headVersion: head?.head_revision_version ?? 0 };
  }
  return { ok: true, revision: { id, tenant_id: r.tenantId, project_id: r.projectId, version, parent_revision_id: r.parentRevisionId, source: r.source, validation: "valid", artifact_hash: null, created_by: r.createdBy, created_at: now } };
}

export async function getRevision(db: D1Database, tenantId: string, revisionId: string): Promise<RevisionRow | null> {
  return first<RevisionRow>(db, "SELECT * FROM site_revisions WHERE tenant_id = ? AND id = ?", tenantId, revisionId);
}

export async function getRevisionByVersion(db: D1Database, tenantId: string, projectId: string, version: number): Promise<RevisionRow | null> {
  return first<RevisionRow>(db, "SELECT * FROM site_revisions WHERE tenant_id = ? AND project_id = ? AND version = ?", tenantId, projectId, version);
}

export async function headRevision(db: D1Database, tenantId: string, projectId: string): Promise<RevisionRow | null> {
  return first<RevisionRow>(
    db,
    "SELECT r.* FROM site_revisions r JOIN projects p ON p.id = r.project_id AND p.tenant_id = r.tenant_id WHERE r.tenant_id = ? AND r.project_id = ? AND r.version = p.head_revision_version",
    tenantId,
    projectId,
  );
}

export async function listRevisions(db: D1Database, tenantId: string, projectId: string, limit = 50): Promise<RevisionMeta[]> {
  return all<RevisionMeta>(
    db,
    "SELECT id, tenant_id, project_id, version, parent_revision_id, source, validation, artifact_hash, created_by, created_at FROM site_revisions WHERE tenant_id = ? AND project_id = ? ORDER BY version DESC LIMIT ?",
    tenantId, projectId, limit,
  );
}

export async function setRevisionArtifactHash(db: D1Database, revisionId: string, hash: string): Promise<void> {
  await run(db, "UPDATE site_revisions SET artifact_hash = COALESCE(artifact_hash, ?) WHERE id = ?", hash, revisionId);
}

// ---------- Deployments ----------
export interface DeploymentRow {
  id: string;
  tenant_id: string;
  project_id: string;
  revision_id: string;
  environment: "demo" | "live";
  intent_key: string;
  status: "requested" | "allocating" | "uploading" | "verifying" | "ready" | "failed";
  provider: "cloudflare_pages" | "fixture";
  provider_project: string | null;
  provider_deployment_id: string | null;
  url: string | null;
  artifact_key: string | null;
  artifact_hash: string | null;
  failure_class: string | null;
  failure_message: string | null;
  is_rollback: number;
  requested_by: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export async function createDeploymentIntent(
  db: D1Database,
  d: { tenantId: string; projectId: string; revisionId: string; environment: "demo" | "live"; intentKey: string; provider: DeploymentRow["provider"]; requestedBy: string; isRollback: boolean },
): Promise<{ outcome: "created" | "existing"; deployment: DeploymentRow } | { outcome: "busy" }> {
  const existing = await first<DeploymentRow>(db, "SELECT * FROM deployments WHERE intent_key = ?", d.intentKey);
  if (existing) return { outcome: "existing", deployment: existing };
  const id = newId("dep");
  const now = nowIso();
  try {
    await run(
      db,
      `INSERT INTO deployments (id, tenant_id, project_id, revision_id, environment, intent_key, status, provider, is_rollback, requested_by, created_at, updated_at) VALUES (?,?,?,?,?,?, 'requested', ?, ?, ?, ?, ?)`,
      id, d.tenantId, d.projectId, d.revisionId, d.environment, d.intentKey, d.provider, d.isRollback ? 1 : 0, d.requestedBy, now, now,
    );
  } catch (e) {
    // Unique partial index: another deployment for this project/environment is in flight.
    if (String(e).includes("UNIQUE")) {
      const again = await first<DeploymentRow>(db, "SELECT * FROM deployments WHERE intent_key = ?", d.intentKey);
      if (again) return { outcome: "existing", deployment: again };
      return { outcome: "busy" };
    }
    throw e;
  }
  return { outcome: "created", deployment: (await first<DeploymentRow>(db, "SELECT * FROM deployments WHERE id = ?", id))! };
}

export async function updateDeployment(db: D1Database, id: string, from: DeploymentRow["status"][], patch: Partial<DeploymentRow>): Promise<boolean> {
  const allowed = ["status", "provider_project", "provider_deployment_id", "url", "artifact_key", "artifact_hash", "failure_class", "failure_message", "completed_at"] as const;
  const sets = ["updated_at = ?"];
  const params: unknown[] = [nowIso()];
  for (const k of allowed) if (k in patch) { sets.push(`${k} = ?`); params.push(patch[k] ?? null); }
  return (await run(db, `UPDATE deployments SET ${sets.join(", ")} WHERE id = ? AND status IN (${from.map(() => "?").join(",")})`, ...params, id, ...from)) === 1;
}

export async function getDeployment(db: D1Database, tenantId: string, id: string): Promise<DeploymentRow | null> {
  return first<DeploymentRow>(db, "SELECT * FROM deployments WHERE tenant_id = ? AND id = ?", tenantId, id);
}

export async function listDeployments(db: D1Database, tenantId: string, projectId: string, limit = 30): Promise<DeploymentRow[]> {
  return all<DeploymentRow>(db, "SELECT * FROM deployments WHERE tenant_id = ? AND project_id = ? ORDER BY created_at DESC LIMIT ?", tenantId, projectId, limit);
}

/** Point the project at a successfully verified deployment's revision (known-good pointer). */
export async function promoteDemoRevision(db: D1Database, tenantId: string, projectId: string, revisionId: string): Promise<void> {
  await run(
    db,
    "UPDATE projects SET active_demo_revision_id = ?, status = CASE WHEN status IN ('building','selected','concepts_ready') THEN 'demo_ready' ELSE status END, updated_at = ? WHERE tenant_id = ? AND id = ?",
    revisionId, nowIso(), tenantId, projectId,
  );
}
