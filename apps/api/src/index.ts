import { Hono } from "hono";
import { AppError, parseOpsConfig } from "@siteforge/contracts";
import { getAsset, softDeleteAsset, auditCtx, all, first } from "@siteforge/db";
import type { AppContext, ApiEnv } from "./env.js";
import { createAuth } from "./auth.js";
import { errorResponse, originCheck, requestId, requireUser, securityHeaders, tctx } from "./http.js";
import { projects, jobs, mustProject } from "./routes/projects.js";
import { site, servePreview } from "./routes/site.js";
import { billing, webhooks } from "./routes/billing.js";
import { account, admin, dev } from "./routes/account.js";
import { domains } from "./routes/domains.js";

const app = new Hono<AppContext>();

app.use("*", requestId, securityHeaders);
app.onError((e, c) => errorResponse(c, e));

app.get("/api/health", (c) => c.json({ ok: true, environment: c.env.ENVIRONMENT }));
app.get("/api/ready", async (c) => {
  const db = await c.env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>().catch(() => null);
  let config = true;
  try { parseOpsConfig(c.env.OPS_CONFIG); } catch { config = false; }
  const authSecret = !!c.env.AUTH_SECRET && c.env.AUTH_SECRET.length >= 32;
  const ok = db?.ok === 1 && config && authSecret;
  // Booleans only: never reveal which secrets exist beyond pass/fail.
  return c.json({ ok, checks: { database: db?.ok === 1, config, authSecret } }, ok ? 200 : 503);
});

// Public, non-secret client configuration.
app.get("/api/public-config", (c) => c.json({ turnstileSiteKey: c.env.TURNSTILE_SITE_KEY || null, environment: c.env.ENVIRONMENT }));

// Better Auth (magic link, sessions, 2FA)
app.on(["GET", "POST"], "/api/auth/*", (c) => createAuth(c.env).handler(c.req.raw));

// Authenticated draft previews: opaque-origin sandbox, signed short-lived token.
app.get("/preview/:token/*", (c) => servePreview(c));
app.get("/preview/:token", (c) => c.redirect(`${c.req.path}/`));

const v1 = new Hono<AppContext>();
v1.use("*", originCheck);
v1.route("/webhooks", webhooks);
v1.route("/dev", dev);
v1.get("/plans", (c) => billing.fetch(new Request(new URL("/plans", c.req.url)), c.env, c.executionCtx));

const authed = new Hono<AppContext>();
authed.use("*", requireUser());
authed.route("/", account);
authed.route("/projects", projects);
authed.route("/projects", site);
authed.route("/projects", domains);
authed.route("/jobs", jobs);
authed.route("/admin", admin);

authed.get("/assets/:a", async (c) => {
  const a = await getAsset(tctx(c), c.req.param("a"));
  if (!a) throw new AppError("NOT_FOUND", "Asset not found");
  const obj = await c.env.FILES.get(a.storage_key);
  if (!obj) throw new AppError("NOT_FOUND", "Asset not found");
  return new Response(obj.body, {
    headers: {
      "Content-Type": a.mime,
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "Content-Disposition": a.mime === "image/svg+xml" ? "attachment" : "inline",
      "Cache-Control": "private, max-age=300",
    },
  });
});
authed.delete("/assets/:a", async (c) => {
  const ctx = tctx(c);
  const a = await getAsset(ctx, c.req.param("a"));
  if (!a) throw new AppError("NOT_FOUND", "Asset not found");
  await softDeleteAsset(ctx, a.id);
  await auditCtx(ctx, "asset.delete", "success", { type: "asset", id: a.id });
  return c.body(null, 204);
});
authed.get("/projects/:p/enquiries", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const rows = await all<{ id: string; locale: string; payload_json: string; consent_at: string; delivery_status: string; created_at: string }>(c.env.DB, "SELECT id, locale, payload_json, consent_at, delivery_status, created_at FROM enquiries WHERE tenant_id = ? AND project_id = ? ORDER BY created_at DESC LIMIT 100", tctx(c).tenantId, p.id);
  return c.json({ items: rows.map((r) => ({ ...r, payload: JSON.parse(r.payload_json), payload_json: undefined })) });
});
authed.get("/projects/:p/analytics", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const rows = await all(c.env.DB, "SELECT day, route, locale, pageviews FROM analytics_daily WHERE project_id = ? ORDER BY day DESC LIMIT 500", p.id);
  const total = await first<{ n: number }>(c.env.DB, "SELECT COALESCE(SUM(pageviews),0) AS n FROM analytics_daily WHERE project_id = ?", p.id);
  return c.json({ totalPageviews: total?.n ?? 0, rows, note: "Aggregate, cookie-free counts. No individual visitors are tracked." });
});
authed.route("/billing", billing);

v1.route("/", authed);
app.route("/api/v1", v1);
app.all("/api/*", () => {
  throw new AppError("NOT_FOUND", "Not found");
});

// Everything else: the dashboard SPA (static assets binding handles files + SPA fallback).
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app satisfies ExportedHandler<ApiEnv>;
