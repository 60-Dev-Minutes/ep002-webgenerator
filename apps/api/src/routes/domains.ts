import { Hono } from "hono";
import { z } from "zod";
import { AppError } from "@siteforge/contracts";
import { first, run, all, newId, nowIso, addSeconds, randomToken, resolveEntitlements, flagEnabled, auditCtx } from "@siteforge/db";
import { normalizeHostname, isReservedHostname, verificationRecordName } from "@siteforge/providers";
import type { AppContext } from "../env.js";
import { body, idempotencyKey, ops, tctx, type C } from "../http.js";
import type { ApiEnv } from "../env.js";

/** Reserved platform hostnames are refused, except operator test hostnames outside production. */
function reserved(env: ApiEnv, ascii: string): boolean {
  const o = ops(env);
  if (env.ENVIRONMENT !== "production" && o.allowedTestHostnames.includes(ascii)) return false;
  return isReservedHostname(ascii, o.platformDomains);
}
import { mustProject } from "./projects.js";

export const domains = new Hono<AppContext>();

const QUOTE_TTL_S = 5 * 60;

async function requireDomainEntitlement(c: C, cap: "domain_purchase" | "custom_domain") {
  const ent = await resolveEntitlements(c.env.DB, tctx(c).tenantId, c.env.ENVIRONMENT);
  if (!ent.capabilities.includes(cap)) throw new AppError("ENTITLEMENT_REQUIRED", cap === "domain_purchase" ? "Registering a domain needs a paid plan" : "Connecting a domain needs a paid plan");
  return ent;
}

domains.post("/:p/domains/search", async (c) => {
  await mustProject(c, c.req.param("p"));
  const { query } = await body(c, z.object({ query: z.string().trim().min(2).max(63).regex(/^[\p{L}\p{N}.-]+$/u) }).strict());
  const results = await c.env.JOBS.domainSearch(query, 6);
  const mode = (await c.env.JOBS.providerModes()).registrar;
  return c.json({ mode, note: mode === "live" ? null : "SANDBOX / TEST: results and prices come from a simulation, not a real registry.", results });
});

/** Definitive check + fresh quote (expires after 5 minutes). Quotes are stored server-side; clients never set prices. */
domains.post("/:p/domains/check", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const ctx = tctx(c);
  const { domain } = await body(c, z.object({ domain: z.string().max(253) }).strict());
  const host = normalizeHostname(domain);
  if (!host || reserved(c.env, host.ascii)) throw new AppError("VALIDATION_FAILED", "Enter a valid domain name such as example.com");
  const [q] = await c.env.JOBS.domainCheck([host.ascii]);
  if (!q) throw new AppError("PROVIDER_UNAVAILABLE", "Couldn't check availability right now");
  const mode = (await c.env.JOBS.providerModes()).registrar;
  let quoteId: string | null = null;
  if (q.registrable && q.tier !== "premium") {
    quoteId = newId("dqo");
    await run(c.env.DB, `INSERT INTO domain_orders (id, tenant_id, project_id, hostname, display_hostname, idempotency_key, quote_json, quote_expires_at, status, provider_mode, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?, 'quoted', ?, ?, ?, ?)`,
      quoteId, ctx.tenantId, p.id, host.ascii, host.display, `quote:${quoteId}`, JSON.stringify(q), addSeconds(nowIso(), QUOTE_TTL_S), mode === "live" ? "live" : mode === "sandbox" ? "sandbox" : "fixture", ctx.userId, nowIso(), nowIso());
  }
  return c.json({ ...q, ascii: host.ascii, display: host.display, quoteId, quoteExpiresInSeconds: quoteId ? QUOTE_TTL_S : null, mode, premiumNotSupported: q.tier === "premium", renewalNote: "Renewal is not automatic until a renewal policy is approved. You'll be asked before any renewal charge." });
});

/** Explicit confirmation of domain, price, term and registrant consent. Real purchases are separately gated. */
domains.post("/:p/domains/orders", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const ctx = tctx(c);
  const idem = idempotencyKey(c);
  const req = await body(c, z.object({
    quoteId: z.string().min(8).max(64),
    confirm: z.object({ domain: z.string(), price: z.string(), currency: z.string(), termYears: z.literal(1), registrantIsCustomer: z.literal(true), acceptRegistrarTerms: z.literal(true), understandNonRefundable: z.literal(true) }).strict(),
    // Passed straight to the registrar; never stored by SiteForge (data minimisation).
    registrant: z.object({
      name: z.string().trim().min(2).max(120), organization: z.string().trim().max(120).optional(), email: z.email().max(254), phone: z.string().regex(/^\+\d{1,3}\.\d{4,14}$/, "Use the format +64.211234567"),
      street: z.string().trim().min(2).max(200), city: z.string().trim().min(1).max(100), state: z.string().trim().max(100).default(""), postalCode: z.string().trim().min(2).max(20), countryCode: z.string().regex(/^[A-Z]{2}$/),
    }).strict(),
  }).strict());
  const order = await first<{ id: string; tenant_id: string; project_id: string; hostname: string; quote_json: string; quote_expires_at: string; status: string; provider_mode: string; idempotency_key: string }>(c.env.DB, "SELECT * FROM domain_orders WHERE id = ? AND tenant_id = ?", req.quoteId, ctx.tenantId);
  if (!order || order.project_id !== p.id) throw new AppError("NOT_FOUND", "Quote not found");
  if (order.idempotency_key === idem && order.status !== "quoted") return c.json({ orderId: order.id, status: order.status });
  if (order.status !== "quoted") throw new AppError("INVALID_STATE", "This quote was already used");
  if (order.quote_expires_at < nowIso()) { await run(c.env.DB, "UPDATE domain_orders SET status = 'expired' WHERE id = ?", order.id); throw new AppError("CONFLICT", "The price quote expired. Check the domain again for a fresh quote."); }
  const q = JSON.parse(order.quote_json) as { registrationCost?: string; currency?: string };
  if (req.confirm.domain !== order.hostname || req.confirm.price !== q.registrationCost || req.confirm.currency !== q.currency) throw new AppError("CONFLICT", "The confirmed domain or price doesn't match the quote");
  if (order.provider_mode === "live") {
    await requireDomainEntitlement(c, "domain_purchase");
    if (!(await flagEnabled(c.env.DB, "registrar_live"))) throw new AppError("FEATURE_DISABLED", "Real domain registration is not enabled");
    throw new AppError("FEATURE_DISABLED", "Real domain purchases need the separate domain payment flow, which isn't enabled yet");
  }
  // Sandbox/fixture: no money moves. Demonstrates the confirmed → paid_or_authorized → registering flow.
  if (!(await flagEnabled(c.env.DB, "registrar_sandbox"))) throw new AppError("FEATURE_DISABLED", "Domain registration sandbox is disabled");
  const consent = { ...req.confirm, at: nowIso(), userId: ctx.userId, ip: c.req.header("cf-connecting-ip") ? "recorded" : "n/a", sandbox: true };
  const moved = await run(c.env.DB, "UPDATE domain_orders SET status = 'paid_or_authorized', idempotency_key = ?, consent_json = ?, updated_at = ? WHERE id = ? AND status = 'quoted'", idem, JSON.stringify(consent), nowIso(), order.id);
  if (moved !== 1) throw new AppError("CONFLICT", "Order already submitted");
  await auditCtx(ctx, "domain.order.confirm", "success", { type: "domain_order", id: order.id }, { mode: order.provider_mode });
  const r = req.registrant;
  const result = await c.env.JOBS.domainRegister(order.id, {
    email: r.email, phone: r.phone,
    postal_info: { name: r.name, organization: r.organization, address: { street: r.street, city: r.city, state: r.state, postal_code: r.postalCode, country_code: r.countryCode } },
  });
  return c.json({ orderId: order.id, status: result.state, sandbox: true, message: "SANDBOX registration: this is a simulated order. No real domain was registered and no DNS zone was created." }, 202);
});

domains.get("/:p/domains/orders/:o", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const order = await first<{ id: string; project_id: string; hostname: string; display_hostname: string; status: string; provider_mode: string; failure_message: string | null; created_at: string }>(c.env.DB, "SELECT id, project_id, hostname, display_hostname, status, provider_mode, failure_message, created_at FROM domain_orders WHERE id = ? AND tenant_id = ?", c.req.param("o"), tctx(c).tenantId);
  if (!order || order.project_id !== p.id) throw new AppError("NOT_FOUND", "Order not found");
  if (order.status === "registering" || order.status === "manual_review") {
    const s = await c.env.JOBS.domainRegistrationStatus(order.id);
    if (s?.state === "succeeded") { await run(c.env.DB, "UPDATE domain_orders SET status = 'registered', updated_at = ? WHERE id = ? AND status IN ('registering','manual_review')", nowIso(), order.id); order.status = "registered"; }
  }
  return c.json(order);
});

// ---------- Existing domain connection (ownership proof → association → HTTPS) ----------

domains.get("/:p/domains", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const rows = await all<{ id: string; hostname: string; display_hostname: string; source: string; status: string; ssl_status: string | null; verification_token: string; last_checked_at: string | null }>(c.env.DB, "SELECT id, hostname, display_hostname, source, status, ssl_status, verification_token, last_checked_at FROM domains WHERE tenant_id = ? AND project_id = ? AND status <> 'detached' ORDER BY created_at", tctx(c).tenantId, p.id);
  const orders = await all(c.env.DB, "SELECT id, hostname, display_hostname, status, provider_mode, created_at FROM domain_orders WHERE tenant_id = ? AND project_id = ? AND status <> 'quoted' ORDER BY created_at DESC LIMIT 20", tctx(c).tenantId, p.id);
  return c.json({ items: rows.map((d) => ({ ...d, instructions: instructions(d.hostname, d.verification_token, c.env.ENVIRONMENT) })), orders });
});

function instructions(hostname: string, token: string, _env: string) {
  const apex = hostname.split(".").length === 2;
  return {
    verify: { type: "TXT", name: verificationRecordName(hostname), value: `siteforge-verify=${token}` },
    route: apex
      ? { note: "Apex domains need Cloudflare nameservers to point at Cloudflare Pages. If your DNS is elsewhere, connect www." + hostname + " instead and redirect the apex at your DNS provider.", type: "CNAME (via Cloudflare DNS)", name: hostname }
      : { type: "CNAME", name: hostname, value: "<your-site>.pages.dev (shown after verification)" },
    untouched: "We never change or delete your other DNS records (MX, TXT, etc.). Add only the records shown here.",
  };
}

domains.post("/:p/domains/connect", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const ctx = tctx(c);
  await requireDomainEntitlement(c, "custom_domain");
  if (!(await flagEnabled(c.env.DB, "custom_domains"))) throw new AppError("FEATURE_DISABLED", "Custom domains aren't enabled in this environment yet");
  const { domain } = await body(c, z.object({ domain: z.string().max(253) }).strict());
  const host = normalizeHostname(domain);
  if (!host || reserved(c.env, host.ascii)) throw new AppError("VALIDATION_FAILED", "Enter a valid domain you own, such as www.example.com");
  const id = newId("dom");
  try {
    await run(c.env.DB, `INSERT INTO domains (id, tenant_id, project_id, hostname, display_hostname, source, status, verification_token, created_at, updated_at) VALUES (?,?,?,?,?, 'external', 'pending_verification', ?, ?, ?)`, id, ctx.tenantId, p.id, host.ascii, host.display, randomToken(18), nowIso(), nowIso());
  } catch (e) {
    if (String(e).includes("UNIQUE")) {
      await auditCtx(ctx, "domain.connect", "denied", { type: "domain", id: host.ascii }, { reason: "hostname_in_use" });
      throw new AppError("CONFLICT", "This domain is already connected (or already pending in your account)");
    }
    throw e;
  }
  await auditCtx(ctx, "domain.connect", "success", { type: "domain", id });
  const d = (await first<{ verification_token: string }>(c.env.DB, "SELECT verification_token FROM domains WHERE id = ?", id))!;
  return c.json({ id, hostname: host.ascii, display: host.display, status: "pending_verification", instructions: instructions(host.ascii, d.verification_token, c.env.ENVIRONMENT) }, 201);
});

domains.post("/:p/domains/:d/verify", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const ctx = tctx(c);
  const d = await first<{ id: string; project_id: string; hostname: string; status: string; verification_token: string }>(c.env.DB, "SELECT id, project_id, hostname, status, verification_token FROM domains WHERE id = ? AND tenant_id = ?", c.req.param("d"), ctx.tenantId);
  if (!d || d.project_id !== p.id || d.status === "detached") throw new AppError("NOT_FOUND", "Domain not found");
  const owner = await first<{ tenant_id: string }>(c.env.DB, "SELECT tenant_id FROM domains WHERE hostname = ? AND status IN ('verified','dns_pending','tls_pending','active') AND id <> ?", d.hostname, d.id);
  if (owner) throw new AppError("CONFLICT", "This domain is already connected to another site");
  const txt = await c.env.JOBS.txtRecords(verificationRecordName(d.hostname));
  const proven = txt.includes(`siteforge-verify=${d.verification_token}`);
  if (!proven) {
    await run(c.env.DB, "UPDATE domains SET last_checked_at = ? WHERE id = ?", nowIso(), d.id);
    return c.json({ status: d.status, verified: false, message: "We couldn't find the TXT record yet. DNS changes can take a while; try again in a few minutes." });
  }
  const pages = await first<{ name: string; subdomain: string | null }>(c.env.DB, "SELECT name, subdomain FROM pages_projects WHERE project_id = ? AND environment = 'live' AND status = 'active'", p.id);
  if (!pages) {
    try {
      await run(c.env.DB, "UPDATE domains SET status = 'verified', last_checked_at = ?, updated_at = ? WHERE id = ?", nowIso(), nowIso(), d.id);
    } catch (e) {
      if (String(e).includes("UNIQUE")) throw new AppError("CONFLICT", "This domain is already connected to another site");
      throw e;
    }
    return c.json({ status: "verified", verified: true, message: "Ownership verified. The domain will be attached when the site goes live." });
  }
  const st = await c.env.JOBS.customDomainAssociate(pages.name, d.hostname);
  const status = st.status === "active" ? "active" : "tls_pending";
  await run(c.env.DB, "UPDATE domains SET status = ?, ssl_status = ?, last_checked_at = ?, updated_at = ? WHERE id = ?", status, st.sslStatus ?? null, nowIso(), nowIso(), d.id);
  await auditCtx(ctx, "domain.verify", "success", { type: "domain", id: d.id });
  return c.json({ status, verified: true, cname: pages.subdomain });
});

domains.delete("/:p/domains/:d", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const ctx = tctx(c);
  const d = await first<{ id: string; project_id: string; hostname: string }>(c.env.DB, "SELECT id, project_id, hostname FROM domains WHERE id = ? AND tenant_id = ? AND status <> 'detached'", c.req.param("d"), ctx.tenantId);
  if (!d || d.project_id !== p.id) throw new AppError("NOT_FOUND", "Domain not found");
  const pages = await first<{ name: string }>(c.env.DB, "SELECT name FROM pages_projects WHERE project_id = ? AND environment = 'live' AND status = 'active'", p.id);
  if (pages) await c.env.JOBS.customDomainDetach(pages.name, d.hostname);
  await run(c.env.DB, "UPDATE domains SET status = 'detached', detached_at = ?, updated_at = ? WHERE id = ?", nowIso(), nowIso(), d.id);
  await auditCtx(ctx, "domain.detach", "success", { type: "domain", id: d.id });
  return c.json({ status: "detached", message: `Detached. Remove the CNAME/TXT records for ${d.hostname} at your DNS provider so the name can't point at a site you no longer control. Your domain stays yours.` });
});
