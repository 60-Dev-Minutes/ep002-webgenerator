import { Hono } from "hono";
import { z } from "zod";
import Stripe from "stripe";
import { AppError, INDICATIVE_NZD_MONTHLY, PLAN_CAPABILITIES, type PlanCode } from "@siteforge/contracts";
import { first, run, all, newId, nowIso, addSeconds, upsertStripeEntitlement, audit, auditStmt, flagEnabled } from "@siteforge/db";
import type { AppContext, ApiEnv } from "../env.js";
import { body, idempotencyKey, mailer, ops, requireUser, tctx, verifyTurnstile } from "../http.js";

/** Fixed-window limiter: true if this key hasn't been used in the current window. */
export async function allowOnce(db: D1Database, key: string, windowS: number, max = 1): Promise<boolean> {
  const win = Math.floor(Date.now() / 1000 / windowS);
  await run(db, "INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1) ON CONFLICT(key, window_start) DO UPDATE SET count = count + 1", key, win);
  const r = await first<{ count: number }>(db, "SELECT count FROM rate_limits WHERE key = ? AND window_start = ?", key, win);
  return (r?.count ?? 0) <= max;
}

export const TERMS_VERSION = "draft-2026-12-01 (not yet legally reviewed)";

export function stripe(env: ApiEnv): Stripe {
  if (!env.STRIPE_SECRET_KEY) throw new AppError("FEATURE_DISABLED", "Billing is not configured in this environment");
  if (env.ENVIRONMENT !== "production" && !env.STRIPE_SECRET_KEY.startsWith("sk_test_") && !env.STRIPE_SECRET_KEY.startsWith("rk_test_")) {
    throw new AppError("FEATURE_DISABLED", "Refusing to use a live Stripe key outside production");
  }
  return new Stripe(env.STRIPE_SECRET_KEY, { httpClient: Stripe.createFetchHttpClient(), maxNetworkRetries: 1 });
}

const priceFor = (env: ApiEnv, plan: "starter" | "business") => (plan === "starter" ? env.STRIPE_PRICE_STARTER : env.STRIPE_PRICE_BUSINESS);
const planForPrice = (env: ApiEnv, priceId: string | undefined): PlanCode | null =>
  priceId && priceId === env.STRIPE_PRICE_STARTER ? "starter" : priceId && priceId === env.STRIPE_PRICE_BUSINESS ? "business" : null;

export const billing = new Hono<AppContext>();

billing.get("/plans", async (c) => {
  // Pre-launch: paid plans collect interest instead of taking (test) payments.
  const mode = (await flagEnabled(c.env.DB, "plan_interest")) ? "interest" : "checkout";
  return c.json({
    mode,
    currencyNote: mode === "interest" ? "Indicative NZD prices. Paid plans aren't on sale yet: register your interest and we'll contact you." : "Indicative NZD prices, shown for information. Checkout uses approved USD prices and is in TEST MODE.",
    testMode: c.env.ENVIRONMENT !== "production",
    plans: (Object.keys(PLAN_CAPABILITIES) as PlanCode[]).map((p) => ({
      code: p, indicativeMonthlyNzdMinor: INDICATIVE_NZD_MONTHLY[p], capabilities: PLAN_CAPABILITIES[p],
      purchasable: mode === "checkout" && (p === "starter" || p === "business") && !!priceFor(c.env, p),
      interest: mode === "interest" && (p === "starter" || p === "business"),
    })),
  });
});

const InterestBody = z.object({
  plan: z.enum(["starter", "business"]),
  note: z.string().trim().max(1000).optional(),
  captchaToken: z.string().max(2048).optional(),
}).strict();

const escHtml = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** Register interest in a paid plan: captcha-protected, rate-limited, stored, and emailed to the operator. */
billing.post("/interest", requireUser(), async (c) => {
  const ctx = tctx(c);
  const user = c.get("user")!;
  if (!(await flagEnabled(c.env.DB, "plan_interest"))) throw new AppError("FEATURE_DISABLED", "Registering interest isn't open right now");
  const req = await body(c, InterestBody);
  const ip = c.req.header("cf-connecting-ip");
  const captcha = await verifyTurnstile(c.env, req.captchaToken, "plan-interest", ip);
  if (!captcha.ok) {
    await audit(c.env.DB, { actorType: "user", actorId: ctx.userId, tenantId: ctx.tenantId, action: "billing.interest", targetType: "plan", targetId: req.plan, outcome: "denied", requestId: ctx.requestId, detail: { reason: captcha.reason } });
    throw new AppError("FORBIDDEN", "The security check didn't complete. Please try again.");
  }
  if (!(await allowOnce(c.env.DB, `interest:${ctx.userId}`, 3600, 5))) throw new AppError("RATE_LIMITED", "Too many requests. Please try again later.");

  const now = nowIso();
  const id = newId("int");
  await run(
    c.env.DB,
    `INSERT INTO plan_interest (id, tenant_id, user_id, plan, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(user_id, plan) DO UPDATE SET note = COALESCE(excluded.note, plan_interest.note), submissions = plan_interest.submissions + 1, updated_at = excluded.updated_at`,
    id, ctx.tenantId, ctx.userId, req.plan, req.note || null, now, now,
  );
  const row = (await first<{ id: string; submissions: number; note: string | null }>(c.env.DB, "SELECT id, submissions, note FROM plan_interest WHERE user_id = ? AND plan = ?", ctx.userId, req.plan))!;

  const to = ops(c.env).operatorEmail;
  let notify: { ok: boolean; reason?: string } = { ok: false, reason: "no_operator_email" };
  if (to) {
    const planName = req.plan === "starter" ? "Starter" : "Business";
    const projects = (await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM projects WHERE tenant_id = ? AND status != 'archived'", ctx.tenantId))?.n ?? 0;
    const lines = [
      `${user.email} registered interest in the ${planName} plan (${c.env.ENVIRONMENT}).`,
      `Projects: ${projects} · Submission #${row.submissions} for this plan`,
      row.note ? `Note: ${row.note}` : "No note.",
      `Reply directly to ${user.email}.`,
    ];
    const r = await mailer(c.env).send({
      to,
      subject: `SiteForge: interest in ${planName} from ${user.email}`,
      text: lines.join("\n\n"),
      html: `<p>${lines.map(escHtml).join("</p><p>")}</p>`,
    });
    notify = r.ok ? { ok: true } : { ok: false, reason: r.reason };
  }
  await run(c.env.DB, "UPDATE plan_interest SET notified_at = ?, notify_result = ? WHERE id = ?", notify.ok ? now : null, notify.ok ? "sent" : (notify.reason ?? "failed").slice(0, 100), row.id);
  await audit(c.env.DB, { actorType: "user", actorId: ctx.userId, tenantId: ctx.tenantId, action: "billing.interest", targetType: "plan", targetId: req.plan, outcome: "success", requestId: ctx.requestId, detail: { notified: notify.ok } });
  console.log(JSON.stringify({ event: "plan_interest", plan: req.plan, notified: notify.ok, reason: notify.reason ?? null }));
  return c.json({ ok: true, plan: req.plan });
});

billing.post("/checkout", requireUser(), async (c) => {
  const ctx = tctx(c);
  const idem = idempotencyKey(c);
  const { plan } = await body(c, z.object({ plan: z.enum(["starter", "business"]) }).strict());
  if (!(await flagEnabled(c.env.DB, "stripe_checkout"))) throw new AppError("FEATURE_DISABLED", "Checkout is not enabled yet");
  const price = priceFor(c.env, plan);
  if (!price) throw new AppError("FEATURE_DISABLED", "This plan isn't available for purchase yet");
  const existing = await first<{ id: string; stripe_checkout_session_id: string | null }>(c.env.DB, "SELECT id, stripe_checkout_session_id FROM payment_orders WHERE tenant_id = ? AND idempotency_key = ?", ctx.tenantId, idem);
  const s = stripe(c.env);
  if (existing?.stripe_checkout_session_id) {
    const sess = await s.checkout.sessions.retrieve(existing.stripe_checkout_session_id);
    return c.json({ url: sess.url, orderId: existing.id });
  }
  const orderId = existing?.id ?? newId("ord");
  if (!existing) await run(c.env.DB, `INSERT INTO payment_orders (id, tenant_id, kind, plan, idempotency_key, status, environment, test_mode, created_by, created_at, updated_at) VALUES (?,?, 'subscription', ?, ?, 'created', ?, ?, ?, ?, ?)`, orderId, ctx.tenantId, plan, idem, c.env.ENVIRONMENT, c.env.ENVIRONMENT === "production" ? 0 : 1, ctx.userId, nowIso(), nowIso());
  let customer = (await first<{ stripe_customer_id: string }>(c.env.DB, "SELECT stripe_customer_id FROM billing_customers WHERE tenant_id = ? AND environment = ?", ctx.tenantId, c.env.ENVIRONMENT))?.stripe_customer_id;
  if (!customer) {
    const cu = await s.customers.create({ email: c.get("user")!.email, metadata: { tenant_id: ctx.tenantId, environment: c.env.ENVIRONMENT } }, { idempotencyKey: `cust:${ctx.tenantId}:${c.env.ENVIRONMENT}` });
    customer = cu.id;
    await run(c.env.DB, "INSERT INTO billing_customers (tenant_id, environment, stripe_customer_id, created_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING", ctx.tenantId, c.env.ENVIRONMENT, customer, nowIso());
  }
  const session = await s.checkout.sessions.create(
    {
      mode: "subscription",
      customer,
      line_items: [{ price, quantity: 1 }],
      client_reference_id: orderId,
      metadata: { tenant_id: ctx.tenantId, order_id: orderId, environment: c.env.ENVIRONMENT },
      subscription_data: { metadata: { tenant_id: ctx.tenantId, order_id: orderId, plan, environment: c.env.ENVIRONMENT } },
      success_url: `${c.env.APP_ORIGIN}/billing?checkout=success&order=${orderId}`,
      cancel_url: `${c.env.APP_ORIGIN}/billing?checkout=cancelled`,
    },
    { idempotencyKey: `checkout:${orderId}` },
  );
  await run(c.env.DB, "UPDATE payment_orders SET stripe_checkout_session_id = ?, status = 'pending', updated_at = ? WHERE id = ?", session.id, nowIso(), orderId);
  await audit(c.env.DB, { actorType: "user", actorId: ctx.userId, tenantId: ctx.tenantId, action: "billing.checkout", targetType: "payment_order", targetId: orderId, outcome: "success", requestId: ctx.requestId });
  return c.json({ url: session.url, orderId });
});

/** Return-page reconciliation: the redirect itself grants nothing; we ask Stripe for the authoritative state. */
billing.post("/reconcile", requireUser(), async (c) => {
  const ctx = tctx(c);
  // Each call hits the Stripe API: at most once per 30 s per tenant.
  if (!(await allowOnce(c.env.DB, `reconcile:${ctx.tenantId}`, 30))) throw new AppError("RATE_LIMITED", "Please wait a moment and try again", { retryAfterSeconds: 30 });
  const sub = await first<{ stripe_subscription_id: string }>(c.env.DB, "SELECT stripe_subscription_id FROM subscriptions WHERE tenant_id = ? AND environment = ? ORDER BY updated_at DESC LIMIT 1", ctx.tenantId, c.env.ENVIRONMENT);
  if (sub) await reconcileSubscription(c.env, stripe(c.env), sub.stripe_subscription_id, null);
  const orders = await all<{ id: string; status: string; plan: string }>(c.env.DB, "SELECT id, status, plan FROM payment_orders WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 5", ctx.tenantId);
  return c.json({ orders });
});

billing.post("/portal", requireUser(), async (c) => {
  const ctx = tctx(c);
  const customer = await first<{ stripe_customer_id: string }>(c.env.DB, "SELECT stripe_customer_id FROM billing_customers WHERE tenant_id = ? AND environment = ?", ctx.tenantId, c.env.ENVIRONMENT);
  if (!customer) throw new AppError("NOT_FOUND", "No billing account yet");
  const s = await stripe(c.env).billingPortal.sessions.create({ customer: customer.stripe_customer_id, return_url: `${c.env.APP_ORIGIN}/billing` });
  return c.json({ url: s.url });
});

// ---------- Webhook: raw body, signature, dedupe, authoritative reconciliation ----------

export const webhooks = new Hono<AppContext>();

webhooks.post("/stripe", async (c) => {
  const secret = c.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return c.json({ error: { code: "FEATURE_DISABLED", message: "Webhook not configured", requestId: c.get("requestId") } }, 503);
  const sig = c.req.header("stripe-signature");
  const raw = await c.req.text();
  if (!sig || raw.length > 1024 * 1024) return c.json({ error: { code: "FORBIDDEN", message: "Bad signature", requestId: c.get("requestId") } }, 400);
  let event: Stripe.Event;
  try {
    event = await Stripe.webhooks.constructEventAsync(raw, sig, secret, 300, Stripe.createSubtleCryptoProvider());
  } catch {
    await audit(c.env.DB, { actorType: "provider", action: "stripe.webhook", outcome: "denied", requestId: c.get("requestId"), detail: { reason: "signature" } });
    return c.json({ error: { code: "FORBIDDEN", message: "Bad signature", requestId: c.get("requestId") } }, 400);
  }
  // Environment scoping: live events are never processed outside production, and vice versa.
  if (event.livemode !== (c.env.ENVIRONMENT === "production")) {
    await audit(c.env.DB, { actorType: "provider", action: "stripe.webhook", outcome: "denied", targetId: event.id, detail: { reason: "environment_mismatch" } });
    return c.json({ received: true, ignored: "environment_mismatch" });
  }
  const inserted = await run(c.env.DB, "INSERT INTO provider_events (id, provider, type, created_unix, livemode, object_id, status, received_at) VALUES (?, 'stripe', ?, ?, ?, ?, 'received', ?) ON CONFLICT(id) DO NOTHING", event.id, event.type, event.created, event.livemode ? 1 : 0, (event.data.object as { id?: string }).id ?? null, nowIso());
  if (inserted === 0) {
    const prior = await first<{ status: string }>(c.env.DB, "SELECT status FROM provider_events WHERE id = ?", event.id);
    if (prior?.status === "processed" || prior?.status === "ignored") return c.json({ received: true, duplicate: true });
  }
  try {
    const subId = subscriptionIdOf(event);
    if (subId) await reconcileSubscription(c.env, stripe(c.env), subId, event);
    await run(c.env.DB, "UPDATE provider_events SET status = ?, processed_at = ? WHERE id = ?", subId ? "processed" : "ignored", nowIso(), event.id);
    return c.json({ received: true });
  } catch (e) {
    await run(c.env.DB, "UPDATE provider_events SET status = 'failed', error = ? WHERE id = ?", (e instanceof Error ? e.message : "error").slice(0, 300), event.id);
    return c.json({ error: { code: "INTERNAL", message: "Processing failed; Stripe will retry", requestId: c.get("requestId") } }, 500);
  }
});

function subscriptionIdOf(event: Stripe.Event): string | null {
  const o = event.data.object as unknown as Record<string, unknown>;
  if (event.type.startsWith("customer.subscription.")) return o.id as string;
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") return (o.subscription as string) ?? null;
  if (event.type.startsWith("invoice.")) {
    const parent = o.parent as { subscription_details?: { subscription?: string } } | undefined;
    return (parent?.subscription_details?.subscription as string) ?? (o.subscription as string) ?? null;
  }
  return null;
}

/**
 * Fetch the subscription from Stripe (authoritative) and derive entitlement. Out-of-order and duplicate
 * events converge on the same state. Paid entitlement needs status active/trialing AND a paid latest invoice.
 */
export async function reconcileSubscription(env: ApiEnv, s: Stripe, subscriptionId: string, event: Stripe.Event | null): Promise<void> {
  const sub = await s.subscriptions.retrieve(subscriptionId, { expand: ["latest_invoice"] });
  const tenantId = sub.metadata.tenant_id;
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const mapped = await first<{ tenant_id: string }>(env.DB, "SELECT tenant_id FROM billing_customers WHERE stripe_customer_id = ?", customerId);
  if (!tenantId || !mapped || mapped.tenant_id !== tenantId) {
    await audit(env.DB, { actorType: "provider", action: "stripe.reconcile", outcome: "denied", targetId: subscriptionId, detail: { reason: "tenant_mismatch" } });
    return;
  }
  const plan = planForPrice(env, sub.items.data[0]?.price.id);
  if (!plan) {
    await audit(env.DB, { actorType: "provider", tenantId, action: "stripe.reconcile", outcome: "denied", targetId: subscriptionId, detail: { reason: "unknown_price" } });
    return;
  }
  const invoice = typeof sub.latest_invoice === "object" ? sub.latest_invoice : null;
  const paid = invoice?.status === "paid" || (invoice?.amount_due ?? 1) === 0;
  const periodEnd = sub.items.data[0]?.current_period_end ? new Date(sub.items.data[0].current_period_end * 1000).toISOString() : null;
  const o = ops(env);
  // Grace windows derive ONLY from Stripe's own timestamps, never from "now", so repeated reconciliation can't
  // extend them. Grace exists only if the subscription was actually paid at least once.
  const everPaid = paid || !!(await first<{ id: string }>(env.DB, "SELECT id FROM rights_grants WHERE tenant_id = ? AND payment_ref = ? LIMIT 1", tenantId, subscriptionId));
  const iso = (unix: number | null | undefined) => (unix ? new Date(unix * 1000).toISOString() : null);
  let status: "active" | "grace" | "expired" | "revoked";
  let graceUntil: string | null = null;
  if ((sub.status === "active" || sub.status === "trialing") && paid) status = "active";
  else if (sub.status === "past_due" && everPaid && periodEnd) { status = "grace"; graceUntil = addSeconds(periodEnd, 7 * 86400); }
  else if ((sub.status === "canceled" || sub.status === "unpaid" || sub.status === "incomplete_expired") && everPaid) {
    const endedAt = iso(sub.ended_at) ?? iso(sub.canceled_at) ?? periodEnd;
    if (endedAt) { status = "grace"; graceUntil = addSeconds(endedAt, o.exportGraceDays * 86400); } else status = "expired";
  } else status = "expired"; // incomplete, paused, or never paid: no paid entitlement until authoritative success
  const testMode = !sub.livemode;
  const environment = env.ENVIRONMENT;
  await upsertStripeEntitlement(env.DB, { tenantId, plan, environment, testMode, subscriptionId, status, validUntil: status === "active" ? periodEnd : null, graceUntil });
  await run(
    env.DB,
    `INSERT INTO subscriptions (id, tenant_id, stripe_subscription_id, stripe_customer_id, plan, status, current_period_end, cancel_at_period_end, latest_event_created, environment, test_mode, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(stripe_subscription_id) DO UPDATE SET plan = excluded.plan, status = excluded.status, current_period_end = excluded.current_period_end,
       cancel_at_period_end = excluded.cancel_at_period_end, latest_event_created = MAX(subscriptions.latest_event_created, excluded.latest_event_created), updated_at = excluded.updated_at`,
    newId("sub"), tenantId, subscriptionId, customerId, plan, sub.status, periodEnd, sub.cancel_at_period_end ? 1 : 0, event?.created ?? 0, environment, testMode ? 1 : 0, nowIso(),
  );
  const orderId = sub.metadata.order_id;
  if (orderId) await run(env.DB, "UPDATE payment_orders SET status = ?, stripe_subscription_id = ?, updated_at = ? WHERE id = ? AND tenant_id = ?", status === "active" ? "paid" : sub.status === "canceled" ? "cancelled" : "pending", subscriptionId, nowIso(), orderId, tenantId);
  if (status === "active") {
    // Rights grant per project, once per payment reference (UNIQUE(project_id, payment_ref)). Never revoked automatically.
    const projects = await all<{ id: string }>(env.DB, "SELECT id FROM projects WHERE tenant_id = ? AND archived_at IS NULL", tenantId);
    const stmts = [];
    for (const p of projects) {
      const manifest = await first<{ manifest_json: string }>(env.DB, "SELECT manifest_json FROM brand_kits WHERE tenant_id = ? AND project_id = ? AND status = 'ready' ORDER BY created_at DESC LIMIT 1", tenantId, p.id);
      stmts.push(
        env.DB.prepare(`INSERT INTO rights_grants (id, tenant_id, project_id, scope, terms_version, payment_ref, environment, test_mode, asset_manifest_json, effective_at, created_at) VALUES (?,?,?, 'project_deliverables', ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(project_id, payment_ref) DO NOTHING`)
          .bind(newId("rgt"), tenantId, p.id, TERMS_VERSION, subscriptionId, environment, testMode ? 1 : 0, manifest?.manifest_json ?? "{}", nowIso(), nowIso()),
      );
    }
    stmts.push(auditStmt(env.DB, { actorType: "provider", tenantId, action: "entitlement.paid_active", targetType: "subscription", targetId: subscriptionId, outcome: "success", detail: { plan, testMode } }));
    await env.DB.batch(stmts);
  }
}
