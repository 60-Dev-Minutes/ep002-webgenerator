import { Hono } from "hono";
import { z } from "zod";
import { parseOpsConfig } from "@siteforge/contracts";
import { first, run, newId, nowIso, addSeconds, sha256Hex, flagEnabled, dayUtc } from "@siteforge/db";

/**
 * Restricted public endpoints for generated sites. The site id is NOT a secret and grants nothing by itself:
 * every request is schema-validated, size-limited, rate-limited, and gated on the site's environment.
 * Demo sites never deliver enquiries (preview simulation). CORS reflects only the site's own hostnames.
 */
interface Env {
  DB: D1Database;
  ENVIRONMENT: string;
  OPS_CONFIG?: string;
}

const app = new Hono<{ Bindings: Env }>();

interface SiteRow {
  project_id: string;
  tenant_id: string;
  status: string;
  active_live_revision_id: string | null;
}

async function siteFor(db: D1Database, siteId: string): Promise<SiteRow | null> {
  if (!/^s_[A-Za-z0-9_-]{8,40}$/.test(siteId)) return null;
  return first<SiteRow>(db, "SELECT id AS project_id, tenant_id, status, active_live_revision_id FROM projects WHERE public_site_id = ? AND archived_at IS NULL", siteId);
}

/** Allowed browser origins for a site: its Pages hostnames and active custom domains. */
async function allowedOrigin(db: D1Database, projectId: string, origin: string | undefined): Promise<string | null> {
  if (!origin) return null;
  let host: string;
  try { host = new URL(origin).hostname; } catch { return null; }
  // Match the Pages subdomain Cloudflare actually assigned (stored at provisioning), never a name we derive ourselves.
  const pages = await first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM pages_projects WHERE project_id = ? AND status = 'active' AND subdomain IS NOT NULL AND (? = subdomain OR substr(?, -length(subdomain) - 1) = '.' || subdomain)", projectId, host, host);
  if ((pages?.n ?? 0) > 0) return origin;
  const dom = await first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM domains WHERE project_id = ? AND hostname = ? AND status = 'active'", projectId, host);
  return (dom?.n ?? 0) > 0 ? origin : null;
}

/** Fixed-window limiter in D1 (single statement upsert). */
async function limited(db: D1Database, key: string, max: number, windowS = 60): Promise<boolean> {
  const win = Math.floor(Date.now() / 1000 / windowS);
  await run(db, "INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1) ON CONFLICT(key, window_start) DO UPDATE SET count = count + 1", key, win);
  const r = await first<{ count: number }>(db, "SELECT count FROM rate_limits WHERE key = ? AND window_start = ?", key, win);
  return (r?.count ?? 0) > max;
}

app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Cache-Control", "no-store");
});

app.options("/api/v1/public/sites/:site/*", async (c) => {
  const site = await siteFor(c.env.DB, c.req.param("site"));
  const origin = site ? await allowedOrigin(c.env.DB, site.project_id, c.req.header("Origin")) : null;
  if (!origin) return c.body(null, 204);
  return c.body(null, 204, { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "content-type", "Access-Control-Max-Age": "600", Vary: "Origin" });
});

const Enquiry = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.email().max(254).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional(),
  message: z.string().trim().min(1).max(4000),
  consent: z.literal(true),
  locale: z.string().max(20).optional(),
  website: z.string().max(0).optional(), // honeypot must stay empty
}).strict();

app.post("/api/v1/public/sites/:site/enquiries", async (c) => {
  const site = await siteFor(c.env.DB, c.req.param("site"));
  if (!site) return c.json({ error: { code: "NOT_FOUND", message: "Unknown site" } }, 404);
  const origin = await allowedOrigin(c.env.DB, site.project_id, c.req.header("Origin"));
  if (origin) { c.header("Access-Control-Allow-Origin", origin); c.header("Vary", "Origin"); }
  const ops = parseOpsConfig(c.env.OPS_CONFIG);
  const len = Number(c.req.header("Content-Length") ?? "0");
  if (len > 16 * 1024) return c.json({ error: { code: "PAYLOAD_TOO_LARGE", message: "Message too long" } }, 413);
  // Validate before counting, so junk can't consume rate-limit capacity.
  const parsed = Enquiry.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: { code: "VALIDATION_FAILED", message: "Please check the form" } }, 422);
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  // Per site + IP, and per site overall. No platform-wide bucket: one site's flood can't block other sites.
  if (await limited(c.env.DB, `enq:${site.project_id}:${await sha256Hex(ip)}`, ops.formSubmissionsPerMinutePerIp)) return c.json({ error: { code: "RATE_LIMITED", message: "Too many messages, try again shortly" } }, 429);
  if (await limited(c.env.DB, `enq-site:${site.project_id}`, 60)) return c.json({ error: { code: "RATE_LIMITED", message: "Busy, try again shortly" } }, 429);
  if (parsed.data.website) return c.json({ ok: true }); // honeypot: pretend success, store nothing
  // Demo/preview sites: simulate only. Live delivery requires a live site + paid entitlement + operator flag.
  const live = site.status === "live" && !!site.active_live_revision_id && (await flagEnabled(c.env.DB, "real_contact_forms"));
  if (!live) return c.json({ ok: true, simulated: true, message: "Preview mode: this message was not delivered." }, 202);
  const { website: _hp, consent: _c, ...payload } = parsed.data;
  await run(
    c.env.DB,
    `INSERT INTO enquiries (id, tenant_id, project_id, locale, payload_json, consent_text_hash, consent_at, delivery_status, created_at, retention_expires_at) VALUES (?,?,?,?,?,?,?, 'stored', ?, ?)`,
    newId("enq"), site.tenant_id, site.project_id, payload.locale ?? null, JSON.stringify(payload), "consent-v1", nowIso(), nowIso(), addSeconds(nowIso(), ops.enquiryRetentionDays * 86400),
  );
  return c.json({ ok: true }, 201);
});

const Event = z.object({ type: z.literal("pageview"), path: z.string().max(200).regex(/^\/[^\s]*$/), locale: z.string().max(20) }).strict();

app.post("/api/v1/public/sites/:site/events", async (c) => {
  const site = await siteFor(c.env.DB, c.req.param("site"));
  if (!site || site.status !== "live") return c.body(null, 204); // analytics only for live sites
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  if (await limited(c.env.DB, `evt:${site.project_id}:${await sha256Hex(ip)}`, 60)) return c.body(null, 204);
  const parsed = Event.safeParse(JSON.parse((await c.req.text()).slice(0, 2000) || "null"));
  if (!parsed.success) return c.body(null, 204);
  // Aggregate counters only: no cookies, no IP storage, no fingerprinting.
  await run(c.env.DB, "INSERT INTO analytics_daily (project_id, day, route, locale, pageviews, events) VALUES (?,?,?,?,1,0) ON CONFLICT(project_id, day, route, locale) DO UPDATE SET pageviews = pageviews + 1", site.project_id, dayUtc(), parsed.data.path.split("?")[0]!, parsed.data.locale);
  return c.body(null, 204);
});

app.get("/health", (c) => c.json({ ok: true }));
app.all("*", (c) => c.json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));

export default app;
