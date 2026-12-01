import { all, first, newId, nowIso, run, type TenantCtx } from "../core.js";

export interface MembershipRow {
  tenant_id: string;
  user_id: string;
  role: "owner";
}

/** Returns the user's tenant, creating a personal tenant + free entitlement on first use. Idempotent. */
export async function ensurePersonalTenant(db: D1Database, userId: string, displayName: string, environment: string, initialCredits = 0): Promise<string> {
  const existing = await first<MembershipRow>(db, "SELECT tenant_id, user_id, role FROM memberships WHERE user_id = ? AND role = 'owner'", userId);
  if (existing) return existing.tenant_id;
  const tenantId = newId("ten");
  const now = nowIso();
  try {
    await db.batch([
      db.prepare("INSERT INTO tenants (id, name, status, created_at) VALUES (?, ?, 'active', ?)").bind(tenantId, displayName.slice(0, 120), now),
      db.prepare("INSERT INTO memberships (tenant_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)").bind(tenantId, userId, now),
      db
        .prepare("INSERT INTO entitlements (id, tenant_id, plan, source, environment, test_mode, valid_from, status, created_at, updated_at) VALUES (?, ?, 'free', 'free', ?, 0, ?, 'active', ?, ?)")
        .bind(newId("ent"), tenantId, environment, now, now, now),
      ...(initialCredits > 0
        ? [db.prepare("INSERT INTO credit_ledger (id, tenant_id, operation_key, delta, reason, created_at) VALUES (?,?,?,?, 'initial free credits', ?)").bind(newId("crd"), tenantId, `free-grant:${tenantId}`, initialCredits, now)]
        : []),
    ]);
  } catch (e) {
    // Lost a race with a concurrent request: the unique owner index rejected the second insert batch.
    const again = await first<MembershipRow>(db, "SELECT tenant_id, user_id, role FROM memberships WHERE user_id = ? AND role = 'owner'", userId);
    if (again) return again.tenant_id;
    throw e;
  }
  return tenantId;
}

export async function tenantForUser(db: D1Database, userId: string): Promise<{ tenantId: string; status: string } | null> {
  const row = await first<{ tenant_id: string; status: string }>(
    db,
    "SELECT m.tenant_id, t.status FROM memberships m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = ? AND m.role = 'owner'",
    userId,
  );
  return row ? { tenantId: row.tenant_id, status: row.status } : null;
}

export async function platformRole(db: D1Database, userId: string): Promise<"admin" | "support_read" | null> {
  const row = await first<{ role: "admin" | "support_read" }>(db, "SELECT role FROM platform_admins WHERE user_id = ?", userId);
  return row?.role ?? null;
}

// ---------- Audit ----------
export interface AuditInput {
  actorType: "user" | "admin" | "service" | "provider";
  actorId?: string | null;
  tenantId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  outcome: "success" | "denied" | "failure";
  requestId?: string;
  /** Must not contain PII or secrets. */
  detail?: Record<string, unknown>;
}

export function auditStmt(db: D1Database, a: AuditInput): D1PreparedStatement {
  return db
    .prepare("INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, target_type, target_id, outcome, request_id, detail_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .bind(newId("aud"), a.actorType, a.actorId ?? null, a.tenantId ?? null, a.action, a.targetType ?? null, a.targetId ?? null, a.outcome, a.requestId ?? null, a.detail ? JSON.stringify(a.detail) : null, nowIso());
}

export async function audit(db: D1Database, a: AuditInput): Promise<void> {
  await auditStmt(db, a).run();
}

export const auditCtx = (ctx: TenantCtx, action: string, outcome: AuditInput["outcome"], target?: { type: string; id: string }, detail?: Record<string, unknown>) =>
  audit(ctx.db, { actorType: "user", actorId: ctx.userId, tenantId: ctx.tenantId, action, targetType: target?.type, targetId: target?.id, outcome, requestId: ctx.requestId, detail });

// ---------- Feature flags (deny by default) ----------
export async function flagEnabled(db: D1Database, key: string): Promise<boolean> {
  const row = await first<{ enabled: number }>(db, "SELECT enabled FROM feature_flags WHERE key = ?", key);
  return row?.enabled === 1;
}

export async function setFlag(db: D1Database, key: string, enabled: boolean, by: string, reason: string): Promise<void> {
  await run(
    db,
    "INSERT INTO feature_flags (key, enabled, reason, updated_by, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET enabled = excluded.enabled, reason = excluded.reason, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
    key,
    enabled ? 1 : 0,
    reason,
    by,
    nowIso(),
  );
}

export async function listFlags(db: D1Database) {
  return all<{ key: string; enabled: number; reason: string | null; updated_by: string; updated_at: string }>(db, "SELECT * FROM feature_flags ORDER BY key");
}
