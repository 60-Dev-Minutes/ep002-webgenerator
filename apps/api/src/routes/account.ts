import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { AppError, FLAGS, normalizeEmail, EmailSchema, dailyAiCapMicros } from "@siteforge/contracts";
import {
  resolveEntitlements, hmacHex, first, run, all, newId, nowIso, addSeconds, grantSponsorship, applyCredit, audit, platformRole, setFlag, listFlags, budgetToday,
} from "@siteforge/db";
import type { AppContext } from "../env.js";
import { body, ops, tctx, localMailer } from "../http.js";

export const account = new Hono<AppContext>();

account.get("/me", async (c) => {
  const u = c.get("user")!;
  const ctx = tctx(c);
  const role = await platformRole(c.env.DB, u.id);
  return c.json({ id: u.id, email: u.email, name: u.name, emailVerified: u.emailVerified, tenantId: ctx.tenantId, platformRole: role, twoFactorEnabled: !!u.twoFactorEnabled, environment: c.env.ENVIRONMENT, demoMode: c.env.ENVIRONMENT !== "production" });
});

account.get("/entitlements", async (c) => c.json(await resolveEntitlements(c.env.DB, tctx(c).tenantId, c.env.ENVIRONMENT)));

/**
 * Sponsorship claim: matches the VERIFIED account email against keyed digests from the latest active
 * subscriber snapshot. Response never reveals whether an address is on the list beyond the caller's own result.
 */
account.post("/sponsorship/claim", async (c) => {
  const ctx = tctx(c);
  const u = c.get("user")!;
  if (!u.emailVerified) throw new AppError("EMAIL_NOT_VERIFIED", "Verify your email first");
  if (!c.env.SUBSCRIBER_HMAC_KEY) throw new AppError("FEATURE_DISABLED", "Sponsorship checks aren't available yet");
  const o = ops(c.env);
  const snap = await first<{ id: string; as_of: string; is_fixture: number }>(c.env.DB, "SELECT id, as_of, is_fixture FROM subscriber_snapshots WHERE status = 'active' ORDER BY activated_at DESC LIMIT 1");
  if (!snap) throw new AppError("FEATURE_DISABLED", "No subscriber list has been imported yet");
  if (snap.is_fixture && c.env.ENVIRONMENT === "production") throw new AppError("FEATURE_DISABLED", "Subscriber data unavailable");
  const stale = Date.now() - new Date(snap.as_of).getTime() > o.subscriberSnapshotStaleDays * 86_400_000;
  if (stale) throw new AppError("FEATURE_DISABLED", "The subscriber list is being refreshed. Please try again in a few days.");
  const digest = await hmacHex(c.env.SUBSCRIBER_HMAC_KEY, normalizeEmail(u.email));
  const hit = await first<{ eligibility: string }>(c.env.DB, "SELECT eligibility FROM subscriber_digests WHERE snapshot_id = ? AND email_hmac = ?", snap.id, digest);
  if (!hit) {
    await audit(c.env.DB, { actorType: "user", actorId: u.id, tenantId: ctx.tenantId, action: "sponsorship.claim", outcome: "denied", requestId: ctx.requestId });
    return c.json({ eligible: false, message: "We couldn't match this email to a 60 Dev Minutes subscription. If you subscribe with a different address, contact support for a manual review." });
  }
  const validUntil = addSeconds(nowIso(), o.previewDaysSponsored * 86400);
  const entId = await grantSponsorship(c.env.DB, ctx.tenantId, c.env.ENVIRONMENT, snap.id, validUntil);
  await run(c.env.DB, "INSERT INTO subscriber_matches (tenant_id, snapshot_id, matched_at, entitlement_id) VALUES (?,?,?,?) ON CONFLICT DO NOTHING", ctx.tenantId, snap.id, nowIso(), entId);
  if (o.sponsoredInitialCredits > 0) await applyCredit(c.env.DB, ctx.tenantId, `sponsor-grant:${ctx.tenantId}`, o.sponsoredInitialCredits, "sponsored starter credits");
  // Sponsored previews last longer.
  await run(c.env.DB, "UPDATE projects SET expires_at = ? WHERE tenant_id = ? AND expires_at IS NOT NULL AND expires_at < ?", validUntil, ctx.tenantId, validUntil);
  await audit(c.env.DB, { actorType: "user", actorId: u.id, tenantId: ctx.tenantId, action: "sponsorship.claim", outcome: "success", requestId: ctx.requestId, detail: { fixture: !!snap.is_fixture } });
  return c.json({ eligible: true, validUntil, fixtureSnapshot: !!snap.is_fixture });
});

account.get("/projects-summary", async (c) => {
  const ctx = tctx(c);
  const credits = await first<{ b: number }>(c.env.DB, "SELECT COALESCE(SUM(delta),0) AS b FROM credit_ledger WHERE tenant_id = ?", ctx.tenantId);
  return c.json({ credits: credits?.b ?? 0 });
});

// ---------- Admin (separate role, 2FA, recent re-auth for mutations, audited, no impersonation) ----------

export const admin = new Hono<AppContext>();

const requireAdmin = (mutating: boolean): MiddlewareHandler<AppContext> => async (c, next) => {
  const u = c.get("user")!;
  const role = await platformRole(c.env.DB, u.id);
  if (!role || (mutating && role !== "admin")) {
    await audit(c.env.DB, { actorType: "user", actorId: u.id, action: `admin.${c.req.path}`, outcome: "denied", requestId: c.get("requestId") });
    throw new AppError("NOT_FOUND", "Not found");
  }
  if (!u.twoFactorEnabled && c.env.ENVIRONMENT !== "local") throw new AppError("FORBIDDEN", "Admin access requires two-factor authentication");
  if (mutating) {
    const s = c.get("session")!;
    if (Date.now() - s.createdAt.getTime() > 10 * 60_000) throw new AppError("FORBIDDEN", "Sign in again to confirm this admin action (re-authentication within 10 minutes)");
  }
  await next();
};

admin.get("/status", requireAdmin(false), async (c) => {
  const o = ops(c.env);
  const cap = dailyAiCapMicros(o);
  const [jobs, pages, flags, budget, events] = await Promise.all([
    all<{ status: string; n: number }>(c.env.DB, "SELECT status, COUNT(*) AS n FROM jobs GROUP BY status"),
    first<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM pages_projects WHERE status IN ('reserved','active','deleting')"),
    listFlags(c.env.DB),
    budgetToday(c.env.DB, { dailyCapMicros: cap.capMicros }),
    all<{ status: string; n: number }>(c.env.DB, "SELECT status, COUNT(*) AS n FROM provider_events GROUP BY status"),
  ]);
  return c.json({ environment: c.env.ENVIRONMENT, jobs, pagesProjects: { used: pages?.n ?? 0, limit: o.pagesProjectLimit, reserve: o.pagesProjectReserve }, flags, budget: { ...budget, capReason: cap.reason ?? null, alert: budget.pct >= 100 ? "100%" : budget.pct >= 90 ? "90%" : budget.pct >= 70 ? "70%" : null }, providerEvents: events, providers: await c.env.JOBS.providerModes() });
});

admin.post("/flags", requireAdmin(true), async (c) => {
  const { key, enabled, reason } = await body(c, z.object({ key: z.enum(FLAGS), enabled: z.boolean(), reason: z.string().trim().min(3).max(300) }).strict());
  if (key === "registrar_live" && enabled && c.env.ENVIRONMENT !== "production") throw new AppError("FORBIDDEN", "Live registration can only be enabled in production");
  await setFlag(c.env.DB, key, enabled, c.get("user")!.id, reason);
  await audit(c.env.DB, { actorType: "admin", actorId: c.get("user")!.id, action: "admin.flag", targetType: "flag", targetId: key, outcome: "success", requestId: c.get("requestId"), detail: { enabled, reason } });
  return c.json({ key, enabled });
});

/**
 * Subscriber snapshot import (authorized Substack publisher export, CSV). Only keyed digests are stored;
 * the raw file is never persisted. Activation is atomic; counts are audited without email values.
 */
admin.post("/subscribers/import", requireAdmin(true), async (c) => {
  if (!c.env.SUBSCRIBER_HMAC_KEY) throw new AppError("FEATURE_DISABLED", "SUBSCRIBER_HMAC_KEY is not configured");
  const form = await c.req.formData();
  const file = form.get("file");
  const asOf = z.iso.date().parse(form.get("asOf"));
  const fixture = form.get("fixture") === "true";
  if (!(file instanceof File) || file.size > 20 * 1024 * 1024) throw new AppError("VALIDATION_FAILED", "CSV file (max 20 MB) required");
  const text = await file.text();
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const header = (lines.shift() ?? "").toLowerCase().split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
  const emailCol = header.findIndex((h) => h === "email" || h === "email address");
  const typeCol = header.findIndex((h) => h.includes("subscription") || h === "type" || h === "plan");
  if (emailCol < 0) throw new AppError("VALIDATION_FAILED", "CSV needs an 'email' column");
  const id = newId("sns");
  await run(c.env.DB, "INSERT INTO subscriber_snapshots (id, source, as_of, row_count, rejected_count, status, is_fixture, imported_by, created_at) VALUES (?, 'substack_export', ?, 0, 0, 'importing', ?, ?, ?)", id, asOf, fixture ? 1 : 0, c.get("user")!.id, nowIso());
  let ok = 0, rejected = 0;
  const seen = new Set<string>();
  let batch: D1PreparedStatement[] = [];
  for (const line of lines) {
    const cols = line.split(",").map((x) => x.trim().replace(/^"|"$/g, ""));
    const email = normalizeEmail(cols[emailCol] ?? "");
    if (!EmailSchema.safeParse(email).success) { rejected++; continue; }
    const t = (cols[typeCol] ?? "free").toLowerCase();
    const eligibility = t.includes("comp") ? "comp" : t.includes("paid") || t.includes("founding") ? "paid" : "free";
    const digest = await hmacHex(c.env.SUBSCRIBER_HMAC_KEY, email);
    if (seen.has(digest)) continue;
    seen.add(digest);
    batch.push(c.env.DB.prepare("INSERT INTO subscriber_digests (snapshot_id, email_hmac, eligibility) VALUES (?,?,?) ON CONFLICT DO NOTHING").bind(id, digest, eligibility));
    ok++;
    if (batch.length >= 500) { await c.env.DB.batch(batch); batch = []; }
  }
  if (batch.length) await c.env.DB.batch(batch);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE subscriber_snapshots SET status = 'superseded' WHERE status = 'active'"),
    c.env.DB.prepare("UPDATE subscriber_snapshots SET status = 'active', row_count = ?, rejected_count = ?, activated_at = ? WHERE id = ?").bind(ok, rejected, nowIso(), id),
  ]);
  await audit(c.env.DB, { actorType: "admin", actorId: c.get("user")!.id, action: "admin.subscribers.import", targetType: "subscriber_snapshot", targetId: id, outcome: "success", requestId: c.get("requestId"), detail: { accepted: ok, rejected, fixture } });
  return c.json({ snapshotId: id, accepted: ok, rejected });
});

admin.get("/audit", requireAdmin(false), async (c) => {
  const tenant = c.req.query("tenant");
  const rows = tenant
    ? await all(c.env.DB, "SELECT id, actor_type, action, target_type, target_id, outcome, created_at FROM audit_events WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 200", tenant)
    : await all(c.env.DB, "SELECT id, actor_type, tenant_id, action, target_type, target_id, outcome, created_at FROM audit_events ORDER BY created_at DESC LIMIT 200");
  await audit(c.env.DB, { actorType: "admin", actorId: c.get("user")!.id, action: "admin.audit.read", targetType: "tenant", targetId: tenant ?? "*", outcome: "success", requestId: c.get("requestId") });
  return c.json({ items: rows });
});

// ---------- Local development helpers (404 outside ENVIRONMENT=local) ----------

export const dev = new Hono<AppContext>();
dev.use("*", async (c, next) => {
  if (c.env.ENVIRONMENT !== "local") throw new AppError("NOT_FOUND", "Not found");
  await next();
});
dev.get("/outbox", (c) => c.json({ items: localMailer.outbox.slice(-20).map((m) => ({ to: m.to, subject: m.subject, text: m.text })) }));
dev.post("/seed-flags", async (c) => {
  for (const f of ["ai_generation", "deployments", "public_signup", "stripe_checkout", "registrar_sandbox", "custom_domains"] as const) await setFlag(c.env.DB, f, true, "dev", "local development");
  return c.json({ ok: true });
});
