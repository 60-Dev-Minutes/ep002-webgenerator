import { capabilitiesFor, type Capability, type EntitlementView, type PlanCode, type RuntimeEnvironment } from "@siteforge/contracts";
import { all, first, newId, nowIso, run } from "../core.js";
import { creditBalance } from "./ledger.js";

export interface EntitlementRow {
  id: string;
  tenant_id: string;
  plan: PlanCode;
  source: "free" | "sponsored" | "stripe" | "admin_test";
  environment: RuntimeEnvironment;
  test_mode: number;
  provider_ref: string | null;
  valid_from: string;
  valid_until: string | null;
  grace_until: string | null;
  status: "active" | "grace" | "expired" | "revoked";
}

const GRACE_CAPABILITIES: Capability[] = ["source_export", "cvi_download_commercial"];

/**
 * Resolve effective capabilities. Rules:
 *  - Only entitlements recorded for the *current* environment count.
 *  - In production, test-mode entitlements never count.
 *  - Expired/revoked never count; 'grace' counts until grace_until.
 */
export async function resolveEntitlements(db: D1Database, tenantId: string, environment: RuntimeEnvironment): Promise<EntitlementView> {
  const now = nowIso();
  const rows = await all<EntitlementRow>(db, "SELECT * FROM entitlements WHERE tenant_id = ? AND environment = ? AND status IN ('active','grace')", tenantId, environment);
  const usable = rows.filter((r) => {
    if (environment === "production" && r.test_mode === 1) return false;
    if (r.source === "admin_test" && environment === "production") return false;
    if (r.status === "active") return !r.valid_until || r.valid_until > now;
    return !!r.grace_until && r.grace_until > now;
  });
  // A paid plan in grace (cancelled / past due) keeps only access to what was already granted: export and the
  // commercial brand kit. It does NOT keep hosting, domains or new AI work.
  const paidGrace = usable.filter((r) => r.status === "grace" && (r.plan === "starter" || r.plan === "business"));
  const effective = usable.filter((r) => !paidGrace.includes(r));
  const plans = effective.map((r) => r.plan);
  if (!plans.includes("free")) plans.push("free");
  const sponsored = rows.find((r) => r.source === "sponsored");
  const sponsorshipStatus: EntitlementView["sponsorship"]["status"] = !sponsored
    ? "none"
    : effective.includes(sponsored)
      ? sponsored.status === "grace" ? "grace" : "active"
      : "expired";
  const order: PlanCode[] = ["business", "starter", "sponsored_starter", "free"];
  return {
    plan: order.find((p) => plans.includes(p)) ?? "free",
    sources: [...new Set(effective.map((r) => r.source))],
    capabilities: (() => {
      const caps = new Set(capabilitiesFor(plans));
      if (paidGrace.length) for (const c of GRACE_CAPABILITIES) caps.add(c);
      return [...caps];
    })(),
    environment,
    testMode: effective.some((r) => r.test_mode === 1 && (r.plan === "starter" || r.plan === "business")),
    credits: { balance: await creditBalance(db, tenantId) },
    sponsorship: { status: sponsorshipStatus, validUntil: sponsored?.grace_until ?? sponsored?.valid_until ?? null },
  };
}

export async function hasCapability(db: D1Database, tenantId: string, environment: RuntimeEnvironment, cap: Capability): Promise<boolean> {
  return (await resolveEntitlements(db, tenantId, environment)).capabilities.includes(cap);
}

/** Upsert a Stripe-derived entitlement keyed by subscription id (idempotent). */
export async function upsertStripeEntitlement(
  db: D1Database,
  e: { tenantId: string; plan: PlanCode; environment: RuntimeEnvironment; testMode: boolean; subscriptionId: string; status: EntitlementRow["status"]; validUntil: string | null; graceUntil: string | null },
): Promise<void> {
  const now = nowIso();
  await run(
    db,
    `INSERT INTO entitlements (id, tenant_id, plan, source, environment, test_mode, provider_ref, valid_from, valid_until, grace_until, status, created_at, updated_at)
     VALUES (?,?,?, 'stripe', ?,?,?,?,?,?,?,?,?)
     ON CONFLICT(source, provider_ref) WHERE provider_ref IS NOT NULL DO UPDATE SET plan = excluded.plan, status = excluded.status, valid_until = excluded.valid_until, grace_until = excluded.grace_until, updated_at = excluded.updated_at`,
    newId("ent"), e.tenantId, e.plan, e.environment, e.testMode ? 1 : 0, e.subscriptionId, now, e.validUntil, e.graceUntil, e.status, now, now,
  );
}

export async function grantSponsorship(db: D1Database, tenantId: string, environment: RuntimeEnvironment, snapshotId: string, validUntil: string): Promise<string> {
  const existing = await first<{ id: string }>(db, "SELECT id FROM entitlements WHERE tenant_id = ? AND source = 'sponsored' AND environment = ?", tenantId, environment);
  const now = nowIso();
  if (existing) {
    await run(db, "UPDATE entitlements SET status = 'active', valid_until = ?, grace_until = NULL, provider_ref = ?, updated_at = ? WHERE id = ?", validUntil, `snapshot:${snapshotId}:${tenantId}`, now, existing.id);
    return existing.id;
  }
  const id = newId("ent");
  await run(
    db,
    `INSERT INTO entitlements (id, tenant_id, plan, source, environment, test_mode, provider_ref, valid_from, valid_until, status, created_at, updated_at) VALUES (?,?, 'sponsored_starter', 'sponsored', ?, 0, ?, ?, ?, 'active', ?, ?)`,
    id, tenantId, environment, `snapshot:${snapshotId}:${tenantId}`, now, validUntil, now, now,
  );
  return id;
}
