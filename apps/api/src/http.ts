import type { Context, MiddlewareHandler } from "hono";
import type { z } from "zod";
import { AppError, flattenIssues, parseOpsConfig, type OpsConfig } from "@siteforge/contracts";
import { ensurePersonalTenant, tenantForUser, type TenantCtx } from "@siteforge/db";
import { CloudflareEmailMailer, LogMailer, type Mailer } from "@siteforge/providers";
import type { AppContext, ApiEnv } from "./env.js";
import { createAuth } from "./auth.js";

export type C = Context<AppContext>;

export const requestId: MiddlewareHandler<AppContext> = async (c, next) => {
  const id = crypto.randomUUID();
  c.set("requestId", id);
  await next();
  c.header("X-Request-Id", id);
};

/** Security headers for every API/dashboard response. */
export const securityHeaders: MiddlewareHandler<AppContext> = async (c, next) => {
  await next();
  if (c.req.path.startsWith("/preview/")) return; // preview responses set their own sandbox CSP
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("X-Frame-Options", "DENY");
  c.header("Cross-Origin-Opener-Policy", "same-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  if (c.req.path.startsWith("/api/")) {
    c.header("Cache-Control", "no-store");
    c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  }
  if (c.env.APP_ORIGIN.startsWith("https://")) c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
};

/**
 * CSRF: state-changing API calls must come from our own origin (cookies are also SameSite=Lax).
 * Provider webhooks are exempt and verified by signature instead.
 */
export const originCheck: MiddlewareHandler<AppContext> = async (c, next) => {
  const m = c.req.method;
  if (m === "GET" || m === "HEAD" || m === "OPTIONS" || c.req.path.startsWith("/api/v1/webhooks/") || c.req.path.startsWith("/api/v1/public/")) return next();
  const origin = c.req.header("Origin");
  const site = c.req.header("Sec-Fetch-Site");
  if (origin !== c.env.APP_ORIGIN || (site && site !== "same-origin")) throw new AppError("FORBIDDEN", "Cross-origin request rejected");
  return next();
};

export function errorResponse(c: C, e: unknown) {
  const requestId = c.get("requestId") ?? "unknown";
  if (e instanceof AppError) {
    if (e.extra.retryAfterSeconds) c.header("Retry-After", String(e.extra.retryAfterSeconds));
    return c.json({ error: { code: e.code, message: e.message, requestId, ...e.extra } }, e.status as 400);
  }
  console.error(JSON.stringify({ level: "error", requestId, path: c.req.path, message: e instanceof Error ? e.message : String(e) }));
  return c.json({ error: { code: "INTERNAL", message: "Something went wrong. Please try again.", requestId } }, 500);
}

/** Session → verified user → personal tenant. Tenant is never taken from the request. */
export const requireUser = (opts: { verified?: boolean } = { verified: true }): MiddlewareHandler<AppContext> => async (c, next) => {
  const auth = createAuth(c.env);
  const s = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!s) throw new AppError("UNAUTHENTICATED", "Please sign in");
  if (opts.verified !== false && !s.user.emailVerified) throw new AppError("EMAIL_NOT_VERIFIED", "Verify your email address first");
  c.set("user", { id: s.user.id, email: s.user.email, emailVerified: s.user.emailVerified, name: s.user.name, twoFactorEnabled: (s.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled ?? null });
  c.set("session", { id: s.session.id, createdAt: new Date(s.session.createdAt), expiresAt: new Date(s.session.expiresAt) });
  const existing = await tenantForUser(c.env.DB, s.user.id);
  if (existing?.status === "suspended") throw new AppError("FORBIDDEN", "This account is suspended");
  const tenantId = existing?.tenantId ?? (await ensurePersonalTenant(c.env.DB, s.user.id, s.user.name || s.user.email.split("@")[0]!, c.env.ENVIRONMENT, ops(c.env).freeInitialCredits));
  c.set("tenantId", tenantId);
  await next();
};

export function tctx(c: C): TenantCtx {
  return { db: c.env.DB, tenantId: c.get("tenantId"), userId: c.get("user")!.id, requestId: c.get("requestId") };
}

export async function body<S extends z.ZodType>(c: C, schema: S, maxBytes = 256 * 1024): Promise<z.infer<S>> {
  const len = Number(c.req.header("Content-Length") ?? "0");
  if (len > maxBytes) throw new AppError("PAYLOAD_TOO_LARGE", "Request body too large");
  const text = await c.req.text();
  if (text.length > maxBytes) throw new AppError("PAYLOAD_TOO_LARGE", "Request body too large");
  let raw: unknown;
  try {
    raw = text ? JSON.parse(text) : {};
  } catch {
    throw new AppError("VALIDATION_FAILED", "Invalid JSON");
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw new AppError("VALIDATION_FAILED", "Please check the highlighted fields", { fieldErrors: flattenIssues(r.error.issues) });
  return r.data;
}

/** Idempotency key header, required for job creation, checkout and domain orders. Scoped to tenant+action by callers. */
export function idempotencyKey(c: C): string {
  const k = c.req.header("Idempotency-Key");
  if (!k || !/^[A-Za-z0-9_-]{8,80}$/.test(k)) throw new AppError("VALIDATION_FAILED", "Idempotency-Key header (8–80 url-safe characters) is required");
  return k;
}

export const ops = (env: ApiEnv): OpsConfig => parseOpsConfig(env.OPS_CONFIG);

export function mailer(env: ApiEnv): Mailer {
  if (env.ENVIRONMENT === "local") return localMailer;
  const o = ops(env);
  // emailAllowlist: null = deliver to the address the user entered (operator decision for staging, 2026-12-02);
  // a list = only those recipients (e.g. closed testing).
  return new CloudflareEmailMailer(env.EMAIL, { email: env.EMAIL_FROM, name: "SiteForge" }, o.emailAllowlist ? o.emailAllowlist.map((x) => x.toLowerCase()) : null);
}

/** Local development only. Read via GET /api/v1/dev/outbox (404 outside ENVIRONMENT=local). */
export const localMailer = new LogMailer();

/**
 * Server-side Turnstile check for custom endpoints (sign-in uses Better Auth's captcha plugin).
 * Fails closed outside local development when no secret is configured. Checks action and hostname so a
 * token minted for another form or site can't be replayed here.
 */
export async function verifyTurnstile(
  env: Pick<ApiEnv, "ENVIRONMENT" | "TURNSTILE_SECRET_KEY" | "APP_ORIGIN">,
  token: string | undefined,
  action: string,
  ip: string | undefined,
  fetcher: typeof fetch = (i, n) => fetch(i, n),
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!env.TURNSTILE_SECRET_KEY) return env.ENVIRONMENT === "local" ? { ok: true } : { ok: false, reason: "captcha_not_configured" };
  if (!token || token.length > 2048) return { ok: false, reason: "missing_token" };
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET_KEY);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  form.append("idempotency_key", crypto.randomUUID());
  try {
    const r = await fetcher("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
    const d = (await r.json()) as { success?: boolean; action?: string; hostname?: string; "error-codes"?: string[] };
    if (!d.success) return { ok: false, reason: (d["error-codes"] ?? ["failed"]).join(",") };
    if (d.action !== action) return { ok: false, reason: "action_mismatch" };
    if (d.hostname !== new URL(env.APP_ORIGIN).hostname) return { ok: false, reason: "hostname_mismatch" };
    return { ok: true };
  } catch {
    return { ok: false, reason: "siteverify_unreachable" };
  }
}
