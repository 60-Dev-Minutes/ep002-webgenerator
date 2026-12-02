import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { AppError, FLAGS, normalizeEmail, EmailSchema, dailyAiCapMicros } from "@siteforge/contracts";
import {
  resolveEntitlements, hmacHex, first, run, all, newId, nowIso, addSeconds, grantSponsorship, applyCredit, audit, platformRole, setFlag, listFlags, budgetToday,
} from "@siteforge/db";
import type { AppContext } from "../env.js";
import { body, ops, tctx, localMailer } from "../http.js";
import { base32Encode, seal, unseal, verifyTotp } from "../totp.js";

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

/**
 * Admin guard: platform role (else 404), enrolled + verified TOTP, and for mutations a TOTP step-up bound to this
 * session within the last 10 minutes. Magic-link sign-in alone never grants admin power.
 */
const requireAdmin = (mutating: boolean): MiddlewareHandler<AppContext> => async (c, next) => {
  const u = c.get("user")!;
  const role = await platformRole(c.env.DB, u.id);
  if (!role || (mutating && role !== "admin")) {
    await audit(c.env.DB, { actorType: "user", actorId: u.id, action: `admin.${c.req.path}`, outcome: "denied", requestId: c.get("requestId") });
    throw new AppError("NOT_FOUND", "Not found");
  }
  const totp = await first<{ verified_at: string | null }>(c.env.DB, "SELECT verified_at FROM admin_totp WHERE user_id = ?", u.id);
  if (!totp?.verified_at) throw new AppError("FORBIDDEN", "MFA_ENROLLMENT_REQUIRED: set up an authenticator app before using admin tools");
  if (mutating) {
    const step = await first<{ verified_until: string }>(c.env.DB, "SELECT verified_until FROM admin_stepups WHERE session_id = ? AND user_id = ?", c.get("session")!.id, u.id);
    if (!step || step.verified_until < nowIso()) throw new AppError("FORBIDDEN", "MFA_STEPUP_REQUIRED: enter a code from your authenticator app to confirm admin changes");
  }
  await next();
};

/** MFA enrollment/step-up endpoints need only the platform role. */
const requireRole: MiddlewareHandler<AppContext> = async (c, next) => {
  if (!(await platformRole(c.env.DB, c.get("user")!.id))) throw new AppError("NOT_FOUND", "Not found");
  await next();
};

admin.get("/mfa", requireRole, async (c) => {
  const row = await first<{ verified_at: string | null }>(c.env.DB, "SELECT verified_at FROM admin_totp WHERE user_id = ?", c.get("user")!.id);
  const step = await first<{ verified_until: string }>(c.env.DB, "SELECT verified_until FROM admin_stepups WHERE session_id = ?", c.get("session")!.id);
  return c.json({ enrolled: !!row?.verified_at, pending: !!row && !row.verified_at, stepUpUntil: step && step.verified_until > nowIso() ? step.verified_until : null });
});

admin.post("/mfa/enroll", requireRole, async (c) => {
  const u = c.get("user")!;
  const row = await first<{ verified_at: string | null }>(c.env.DB, "SELECT verified_at FROM admin_totp WHERE user_id = ?", u.id);
  if (row?.verified_at) throw new AppError("CONFLICT", "An authenticator is already set up. Ask another admin to reset it.");
  if (Date.now() - c.get("session")!.createdAt.getTime() > 10 * 60_000) throw new AppError("FORBIDDEN", "Sign in again (within 10 minutes) to set up your authenticator");
  const secret = crypto.getRandomValues(new Uint8Array(20));
  await run(c.env.DB, "INSERT INTO admin_totp (user_id, secret_enc, created_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET secret_enc = excluded.secret_enc, created_at = excluded.created_at WHERE admin_totp.verified_at IS NULL", u.id, await seal(c.env.AUTH_SECRET, secret), nowIso());
  const b32 = base32Encode(secret);
  await audit(c.env.DB, { actorType: "admin", actorId: u.id, action: "admin.mfa.enroll_started", outcome: "success", requestId: c.get("requestId") });
  return c.json({ secret: b32, otpauthUri: `otpauth://totp/SiteForge:${encodeURIComponent(u.email)}?secret=${b32}&issuer=SiteForge&digits=6&period=30` });
});

admin.post("/mfa/verify", requireRole, async (c) => {
  const u = c.get("user")!;
  const { code } = await body(c, z.object({ code: z.string().regex(/^\d{6}$/) }).strict());
  // Brute-force protection: at most 5 attempts per user per 15 minutes (codes have ~10^6 space).
  const win = Math.floor(Date.now() / 1000 / 900);
  await run(c.env.DB, "INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1) ON CONFLICT(key, window_start) DO UPDATE SET count = count + 1", `totp:${u.id}`, win);
  const attempts = await first<{ count: number }>(c.env.DB, "SELECT count FROM rate_limits WHERE key = ? AND window_start = ?", `totp:${u.id}`, win);
  if ((attempts?.count ?? 0) > 5) {
    await audit(c.env.DB, { actorType: "admin", actorId: u.id, action: "admin.mfa.locked", outcome: "denied", requestId: c.get("requestId") });
    throw new AppError("RATE_LIMITED", "Too many attempts. Wait 15 minutes and try again.", { retryAfterSeconds: 900 });
  }
  const row = await first<{ secret_enc: string; verified_at: string | null; last_counter: number }>(c.env.DB, "SELECT secret_enc, verified_at, last_counter FROM admin_totp WHERE user_id = ?", u.id);
  if (!row) throw new AppError("INVALID_STATE", "Set up an authenticator first");
  const counter = await verifyTotp(await unseal(c.env.AUTH_SECRET, row.secret_enc), code);
  // Replay protection: each code (time step) can be used once.
  if (counter === null || counter <= row.last_counter || (await run(c.env.DB, "UPDATE admin_totp SET last_counter = ?, verified_at = COALESCE(verified_at, ?) WHERE user_id = ? AND last_counter < ?", counter, nowIso(), u.id, counter)) !== 1) {
    await audit(c.env.DB, { actorType: "admin", actorId: u.id, action: "admin.mfa.verify", outcome: "denied", requestId: c.get("requestId") });
    throw new AppError("FORBIDDEN", "That code didn't work. Wait for the next code and try again.");
  }
  const until = addSeconds(nowIso(), 10 * 60);
  await run(c.env.DB, "INSERT INTO admin_stepups (session_id, user_id, verified_until) VALUES (?,?,?) ON CONFLICT(session_id) DO UPDATE SET verified_until = excluded.verified_until", c.get("session")!.id, u.id, until);
  await audit(c.env.DB, { actorType: "admin", actorId: u.id, action: "admin.mfa.verify", outcome: "success", requestId: c.get("requestId") });
  return c.json({ ok: true, stepUpUntil: until });
});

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
  for (const f of ["ai_generation", "deployments", "public_signup", "stripe_checkout", "registrar_sandbox", "custom_domains", "plan_interest"] as const) await setFlag(c.env.DB, f, true, "dev", "local development");
  return c.json({ ok: true });
});
