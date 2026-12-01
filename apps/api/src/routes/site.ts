import { Hono } from "hono";
import { z } from "zod";
import { strToU8, zipSync, unzipSync } from "fflate";
import { AppError, PatchSchema, SiteSchema, applyPatch, describePatch, LocaleSchema, PatchOpSchema, type Site } from "@siteforge/contracts";
import {
  headRevision, getRevision, getRevisionByVersion, listRevisions, appendRevision, createJob, getJob, listDeployments, createDeploymentIntent,
  resolveEntitlements, hmacHex, timingSafeEqual, first, auditCtx, applyCredit, flagEnabled, all,
} from "@siteforge/db";
import { renderSite, publishableLocales, sitePolicy } from "@siteforge/renderer";
import type { AppContext, ApiEnv } from "../env.js";
import { body, idempotencyKey, ops, tctx, type C } from "../http.js";
import { mustProject, handleJobCreate } from "./projects.js";

export const site = new Hono<AppContext>();

const revisionMeta = (r: { id: string; version: number; parent_revision_id: string | null; source: string; validation: string; artifact_hash: string | null; created_by: string; created_at: string }) => ({
  id: r.id, version: r.version, parentRevisionId: r.parent_revision_id, source: r.source, validation: r.validation, artifactHash: r.artifact_hash, createdBy: r.created_by, createdAt: r.created_at,
});

/** Publish gates (spec §6): problems that block live publication. Demo deploys only warn. */
export function publishIssues(s: Site): string[] {
  const issues: string[] = [];
  for (const l of s.locales) if (l.enabled && l.status !== "reviewed") issues.push(`Locale ${l.code} is enabled but not reviewed`);
  for (const p of s.pages) for (const sec of p.sections) {
    if (!sec.visible) continue;
    if (Object.values(sec.provenance).includes("placeholder")) issues.push(`${p.id}/${sec.id} still has placeholder content`);
    if (sec.kind === "testimonials" && JSON.stringify(sec.content).includes('"isSample":true')) issues.push(`${p.id}/${sec.id} contains sample testimonials`);
  }
  return issues;
}

site.get("/:p/revisions", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  return c.json({ headVersion: p.head_revision_version, activeDemoRevisionId: p.active_demo_revision_id, items: (await listRevisions(c.env.DB, tctx(c).tenantId, p.id)).map(revisionMeta) });
});

site.get("/:p/revisions/:r", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const r = c.req.param("r") === "head" ? await headRevision(c.env.DB, tctx(c).tenantId, p.id) : await getRevision(c.env.DB, tctx(c).tenantId, c.req.param("r"));
  if (!r || r.project_id !== p.id) throw new AppError("NOT_FOUND", "Revision not found");
  const s = SiteSchema.parse(JSON.parse(r.site_json));
  c.header("ETag", `"v${r.version}"`);
  return c.json({ ...revisionMeta(r), site: s, publishIssues: publishIssues(s) });
});

/** Save a CMS edit as a new immutable revision. Requires If-Match / baseVersion; stale → 409, client keeps its edits. */
site.post("/:p/revisions", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const ctx = tctx(c);
  const patch = await body(c, PatchSchema, 512 * 1024);
  const ifMatch = c.req.header("If-Match");
  if (ifMatch && ifMatch !== `"v${patch.baseVersion}"`) throw new AppError("VALIDATION_FAILED", "If-Match does not match baseVersion");
  const ent = await resolveEntitlements(c.env.DB, ctx.tenantId, c.env.ENVIRONMENT);
  if (!ent.capabilities.includes("cms_full") && patch.ops.some((o) => ["add_section", "remove_section", "set_theme", "move_section"].includes(o.op))) {
    throw new AppError("ENTITLEMENT_REQUIRED", "Layout and theme changes need Sponsored Starter or a paid plan. Text and image edits are available on Free.");
  }
  const base = await getRevisionByVersion(c.env.DB, ctx.tenantId, p.id, patch.baseVersion);
  if (!base) throw new AppError("NOT_FOUND", "Base revision not found");
  if (patch.baseVersion !== p.head_revision_version) return staleResponse(c, p.head_revision_version);
  const next = applyPatch(SiteSchema.parse(JSON.parse(base.site_json)), patch.ops);
  const r = await appendRevision(c.env.DB, { tenantId: ctx.tenantId, projectId: p.id, baseVersion: patch.baseVersion, site: next, source: "cms", createdBy: ctx.userId, parentRevisionId: base.id });
  if (!r.ok) return staleResponse(c, r.headVersion);
  await auditCtx(ctx, "revision.create", "success", { type: "revision", id: r.revision.id }, { ops: patch.ops.length });
  c.header("ETag", `"v${r.revision.version}"`);
  return c.json({ ...revisionMeta(r.revision), publishIssues: publishIssues(next) }, 201);
});

function staleResponse(c: C, headVersion: number) {
  return c.json({ error: { code: "STALE_REVISION", message: "The site was changed elsewhere. Your edits are kept; reload the latest version and re-apply them.", requestId: c.get("requestId"), headVersion } }, 409);
}

// ---------- Draft preview (authenticated, sandboxed, never deployed) ----------

async function previewKey(env: ApiEnv) {
  const k = env.PREVIEW_SIGNING_KEY ?? env.AUTH_SECRET;
  if (!k || k.length < 32) throw new AppError("INTERNAL", "Preview signing key not configured");
  return k;
}

site.post("/:p/preview-token", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const { version } = await body(c, z.object({ version: z.number().int().positive() }).strict());
  const r = await getRevisionByVersion(c.env.DB, tctx(c).tenantId, p.id, version);
  if (!r) throw new AppError("NOT_FOUND", "Revision not found");
  const exp = Math.floor(Date.now() / 1000) + 15 * 60;
  const payload = `${tctx(c).tenantId}.${r.id}.${exp}`;
  const sig = await hmacHex(await previewKey(c.env), payload);
  const token = `${btoa(payload).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")}.${sig}`;
  return c.json({ url: `/preview/${token}/`, expiresAt: new Date(exp * 1000).toISOString() });
});

/** Mounted at /preview/:token/* — renders the draft in edit mode inside an opaque-origin sandbox. */
export async function servePreview(c: C) {
  const token = c.req.param("token") ?? "";
  const [b64, sig] = token.split(".");
  if (!b64 || !sig) return c.text("Not found", 404);
  let payload: string;
  try { payload = atob(b64.replace(/-/g, "+").replace(/_/g, "/")); } catch { return c.text("Not found", 404); }
  const expected = await hmacHex(await previewKey(c.env), payload);
  if (!timingSafeEqual(expected, sig)) return c.text("Not found", 404);
  const [tenantId, revisionId, exp] = payload.split(".");
  if (!tenantId || !revisionId || Number(exp) < Date.now() / 1000) return c.text("Preview link expired. Reopen the editor.", 410);
  const rev = await getRevision(c.env.DB, tenantId, revisionId);
  if (!rev) return c.text("Not found", 404);
  const s = SiteSchema.parse(JSON.parse(rev.site_json));
  const basePath = `/preview/${token}`;
  const rendered = renderSite(s, { mode: "edit", siteId: "preview", publicApiOrigin: null, basePath, editorParentOrigin: c.env.APP_ORIGIN });
  const rest = c.req.path.slice(basePath.length).replace(/^\//, "") || "index.html";
  const want = rest.endsWith("/") ? `${rest}index.html` : rest;
  const file = rendered.files.find((f) => f.path === want) ?? rendered.files.find((f) => f.path === `${want}/index.html`);
  const headers: Record<string, string> = {
    // Opaque origin: the draft can't read dashboard cookies or call the API as the user.
    "Content-Security-Policy": `sandbox allow-scripts; default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; frame-ancestors ${c.env.APP_ORIGIN}; base-uri 'none'; form-action 'none'`,
    "X-Robots-Tag": "noindex, nofollow",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Access-Control-Allow-Origin": "*", // sandboxed documents have a null origin; fonts need CORS
  };
  if (!file) return c.text("Not found", 404, headers);
  if (file.kind === "text") return new Response(file.content, { headers: { ...headers, "Content-Type": file.contentType } });
  if (file.kind === "asset") {
    if (!file.storageKey.startsWith(`t/${tenantId}/`)) return c.text("Not found", 404);
    const obj = await c.env.FILES.get(file.storageKey);
    return obj ? new Response(obj.body, { headers: { ...headers, "Content-Type": file.contentType } }) : c.text("Not found", 404);
  }
  // Fonts are served from the dashboard's own static assets (same files).
  const font = await c.env.ASSETS.fetch(new Request(new URL(`/fonts/${file.source}`, c.req.url)));
  return new Response(font.body, { status: font.status, headers: { ...headers, "Content-Type": "font/woff2" } });
}

// ---------- AI edits: propose (job) → review diff → apply against base version ----------

site.post("/:p/ai-edits", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const ctx = tctx(c);
  const idem = idempotencyKey(c);
  const req = await body(c, z.object({ baseVersion: z.number().int().positive(), locale: LocaleSchema, request: z.string().trim().min(3).max(2000) }).strict());
  if (req.baseVersion !== p.head_revision_version) return staleResponse(c, p.head_revision_version);
  const ent = await resolveEntitlements(c.env.DB, ctx.tenantId, c.env.ENVIRONMENT);
  if (!ent.capabilities.includes("ai_edits")) throw new AppError("ENTITLEMENT_REQUIRED", "AI edits are not included in your plan");
  // Credit sufficiency is enforced atomically by handleJobCreate (after the idempotency lookup), so a replay of the
  // same Idempotency-Key returns the original job instead of a "no credits" error.
  const o = ops(c.env);
  const res = await createJob(c.env.DB, { perTenant: o.maxJobsPerTenant, global: o.maxJobsGlobal }, { tenantId: ctx.tenantId, projectId: p.id, kind: "ai_edit", idempotencyKey: idem, input: req, createdBy: ctx.userId });
  return handleJobCreate(c, res, p.id, 1, null, null);
});

/** Apply a completed proposal. Ops are re-validated against the CURRENT head; stale or invalid → nothing applied. */
site.post("/:p/ai-edits/:j/apply", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const ctx = tctx(c);
  const job = await getJob(c.env.DB, ctx.tenantId, c.req.param("j"));
  if (!job || job.project_id !== p.id || job.kind !== "ai_edit") throw new AppError("NOT_FOUND", "Proposal not found");
  if (job.status !== "succeeded" || !job.result_json) throw new AppError("INVALID_STATE", "Proposal is not ready");
  const already = await first<{ id: string }>(c.env.DB, "SELECT id FROM audit_events WHERE tenant_id = ? AND action = 'ai_edit.apply' AND target_id = ? AND outcome = 'success'", ctx.tenantId, job.id);
  if (already) throw new AppError("CONFLICT", "This proposal was already applied");
  const result = JSON.parse(job.result_json) as { baseVersion: number; proposal: { ops: unknown[] } };
  if (result.baseVersion !== p.head_revision_version) return staleResponse(c, p.head_revision_version);
  const parsedOps = z.array(PatchOpSchema).max(100).safeParse(result.proposal?.ops);
  if (!parsedOps.success) throw new AppError("VALIDATION_FAILED", "This proposal contains changes that aren't allowed and can't be applied");
  const ops_ = parsedOps.data;
  const entNow = await resolveEntitlements(c.env.DB, ctx.tenantId, c.env.ENVIRONMENT);
  if (!entNow.capabilities.includes("cms_full") && ops_.some((o) => ["add_section", "remove_section", "set_theme", "move_section"].includes(o.op))) {
    throw new AppError("ENTITLEMENT_REQUIRED", "This proposal changes layout or theme, which needs Sponsored Starter or a paid plan");
  }
  if (ops_.length === 0) throw new AppError("VALIDATION_FAILED", "The proposal has no changes to apply");
  const base = (await getRevisionByVersion(c.env.DB, ctx.tenantId, p.id, result.baseVersion))!;
  const next = applyPatch(SiteSchema.parse(JSON.parse(base.site_json)), ops_);
  const r = await appendRevision(c.env.DB, { tenantId: ctx.tenantId, projectId: p.id, baseVersion: result.baseVersion, site: next, source: "ai_edit", createdBy: ctx.userId, parentRevisionId: base.id });
  if (!r.ok) return staleResponse(c, r.headVersion);
  await auditCtx(ctx, "ai_edit.apply", "success", { type: "job", id: job.id }, { revision: r.revision.id });
  return c.json(revisionMeta(r.revision), 201);
});

site.post("/:p/translate", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const ctx = tctx(c);
  const idem = idempotencyKey(c);
  const req = await body(c, z.object({ baseVersion: z.number().int().positive(), locale: LocaleSchema, confirmCredit: z.literal(true) }).strict());
  if (req.baseVersion !== p.head_revision_version) return staleResponse(c, p.head_revision_version);
  const o = ops(c.env);
  const res = await createJob(c.env.DB, { perTenant: o.maxJobsPerTenant, global: o.maxJobsGlobal }, { tenantId: ctx.tenantId, projectId: p.id, kind: "translate", idempotencyKey: idem, input: { baseVersion: req.baseVersion, locale: req.locale }, createdBy: ctx.userId });
  return handleJobCreate(c, res, p.id, 1, null, null);
});

// ---------- Deployments, rollback ----------

site.get("/:p/deployments", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const rows = await listDeployments(c.env.DB, tctx(c).tenantId, p.id);
  return c.json({ items: rows.map((d) => ({ id: d.id, revisionId: d.revision_id, environment: d.environment, status: d.status, provider: d.provider, url: d.url, isRollback: !!d.is_rollback, failure: d.failure_class ? { class: d.failure_class, message: d.failure_message } : null, createdAt: d.created_at, completedAt: d.completed_at })) });
});

async function requestDeploy(c: C, revisionId: string, isRollback: boolean) {
  const p = await mustProject(c, c.req.param("p") ?? "");
  const ctx = tctx(c);
  const idem = idempotencyKey(c);
  if (!(await flagEnabled(c.env.DB, "deployments"))) throw new AppError("FEATURE_DISABLED", "Publishing is paused right now");
  const rev = await getRevision(c.env.DB, ctx.tenantId, revisionId);
  if (!rev || rev.project_id !== p.id) throw new AppError("NOT_FOUND", "Revision not found");
  if (isRollback) {
    const ok = await first<{ id: string }>(c.env.DB, "SELECT id FROM deployments WHERE tenant_id = ? AND revision_id = ? AND status = 'ready' LIMIT 1", ctx.tenantId, rev.id);
    if (!ok) throw new AppError("INVALID_STATE", "You can only roll back to a version that was published successfully before");
  }
  const intent = await createDeploymentIntent(c.env.DB, { tenantId: ctx.tenantId, projectId: p.id, revisionId: rev.id, environment: "demo", intentKey: `${ctx.tenantId}:deploy:${idem}`, provider: "cloudflare_pages", requestedBy: ctx.userId, isRollback });
  if (intent.outcome === "busy") throw new AppError("CONFLICT", "A publish is already in progress for this site");
  if (intent.deployment.revision_id !== rev.id) throw new AppError("IDEMPOTENCY_MISMATCH", "Idempotency-Key reused for a different revision");
  const o = ops(c.env);
  const res = await createJob(c.env.DB, { perTenant: o.maxJobsPerTenant, global: o.maxJobsGlobal }, { tenantId: ctx.tenantId, projectId: p.id, kind: "deploy", idempotencyKey: `deploy:${intent.deployment.id}`, input: { deploymentId: intent.deployment.id }, createdBy: ctx.userId });
  return handleJobCreate(c, res, p.id, 0, null, null);
}

site.post("/:p/deployments", async (c) => {
  const { revisionId, environment } = await body(c, z.object({ revisionId: z.string().min(8).max(64), environment: z.enum(["demo", "live"]) }).strict());
  if (environment === "live") {
    const ent = await resolveEntitlements(c.env.DB, tctx(c).tenantId, c.env.ENVIRONMENT);
    if (!ent.capabilities.includes("live_hosting") || !(await flagEnabled(c.env.DB, "live_publishing"))) throw new AppError("ENTITLEMENT_REQUIRED", "Live publishing needs a paid plan and is not enabled in this environment yet");
    const rev = await getRevision(c.env.DB, tctx(c).tenantId, revisionId);
    const issues = rev ? publishIssues(SiteSchema.parse(JSON.parse(rev.site_json))) : [];
    if (issues.length) throw new AppError("VALIDATION_FAILED", "Fix these before going live", { fieldErrors: { publish: issues } });
    throw new AppError("FEATURE_DISABLED", "Live publishing is not enabled in this environment");
  }
  return requestDeploy(c, revisionId, false);
});

site.post("/:p/rollback", async (c) => {
  const { revisionId } = await body(c, z.object({ revisionId: z.string().min(8).max(64) }).strict());
  return requestDeploy(c, revisionId, true);
});

// ---------- Brand kit ----------

site.get("/:p/brand-kit", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const kit = await first<{ id: string; status: string; manifest_json: string | null; created_at: string }>(c.env.DB, "SELECT id, status, manifest_json, created_at FROM brand_kits WHERE tenant_id = ? AND project_id = ? ORDER BY created_at DESC LIMIT 1", tctx(c).tenantId, p.id);
  if (!kit) return c.json({ status: "none" });
  const ent = await resolveEntitlements(c.env.DB, tctx(c).tenantId, c.env.ENVIRONMENT);
  const download = ent.capabilities.includes("cvi_download_commercial") ? "commercial" : ent.capabilities.includes("cvi_download_evaluation") ? "evaluation" : null;
  return c.json({ id: kit.id, status: kit.status, createdAt: kit.created_at, manifest: kit.manifest_json ? JSON.parse(kit.manifest_json) : null, download });
});

/** Preview individual kit files (viewing is free for all plans). */
site.get("/:p/brand-kit/files/*", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const kit = await first<{ id: string; manifest_json: string }>(c.env.DB, "SELECT id, manifest_json FROM brand_kits WHERE tenant_id = ? AND project_id = ? AND status = 'ready' ORDER BY created_at DESC LIMIT 1", tctx(c).tenantId, p.id);
  if (!kit) throw new AppError("NOT_FOUND", "Brand kit not found");
  const path = c.req.path.split("/brand-kit/files/")[1] ?? "";
  const manifest = JSON.parse(kit.manifest_json) as { files: { path: string; mime: string }[] };
  const entry = manifest.files.find((f) => f.path === decodeURIComponent(path)); // only manifest paths: no traversal
  if (!entry) throw new AppError("NOT_FOUND", "File not found");
  const obj = await c.env.FILES.get(`t/${tctx(c).tenantId}/p/${p.id}/brand/${kit.id}/${entry.path}`);
  if (!obj) throw new AppError("NOT_FOUND", "File not found");
  const risky = entry.mime === "image/svg+xml" || entry.mime === "text/html";
  return new Response(obj.body, {
    headers: {
      "Content-Type": entry.mime === "text/html" ? "text/plain; charset=utf-8" : entry.mime,
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; sandbox",
      "Content-Disposition": risky || c.req.query("download") ? `attachment; filename="${entry.path.split("/").pop()}"` : "inline",
      "Cache-Control": "private, max-age=300",
    },
  });
});

site.get("/:p/brand-kit/download", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const ctx = tctx(c);
  const ent = await resolveEntitlements(c.env.DB, ctx.tenantId, c.env.ENVIRONMENT);
  const variant = ent.capabilities.includes("cvi_download_commercial") ? "commercial" : ent.capabilities.includes("cvi_download_evaluation") ? "evaluation" : null;
  if (!variant) {
    await auditCtx(ctx, "brand_kit.download", "denied", { type: "project", id: p.id });
    throw new AppError("ENTITLEMENT_REQUIRED", "Downloading the brand kit needs Sponsored Starter (evaluation licence) or a paid plan. You can preview every item here.");
  }
  const kit = await first<{ id: string }>(c.env.DB, "SELECT id FROM brand_kits WHERE tenant_id = ? AND project_id = ? AND status = 'ready' ORDER BY created_at DESC LIMIT 1", ctx.tenantId, p.id);
  if (!kit) throw new AppError("NOT_FOUND", "Brand kit not ready");
  const obj = await c.env.FILES.get(`t/${ctx.tenantId}/p/${p.id}/brand/${kit.id}/kit-${variant}.zip`);
  if (!obj) throw new AppError("NOT_FOUND", "Brand kit file missing");
  await auditCtx(ctx, "brand_kit.download", "success", { type: "project", id: p.id }, { variant });
  return new Response(obj.body, { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${p.slug}-brand-kit${variant === "evaluation" ? "-evaluation" : ""}.zip"` } });
});

// ---------- Source export (paid) ----------

site.get("/:p/export", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const ctx = tctx(c);
  const ent = await resolveEntitlements(c.env.DB, ctx.tenantId, c.env.ENVIRONMENT);
  if (!ent.capabilities.includes("source_export")) {
    await auditCtx(ctx, "export", "denied", { type: "project", id: p.id });
    throw new AppError("ENTITLEMENT_REQUIRED", "Website export is available on paid plans");
  }
  const grant = await first<{ id: string; terms_version: string; effective_at: string; test_mode: number }>(c.env.DB, "SELECT id, terms_version, effective_at, test_mode FROM rights_grants WHERE tenant_id = ? AND project_id = ? ORDER BY effective_at DESC LIMIT 1", ctx.tenantId, p.id);
  const dep = await first<{ artifact_key: string; artifact_hash: string; revision_id: string }>(c.env.DB, "SELECT artifact_key, artifact_hash, revision_id FROM deployments WHERE tenant_id = ? AND project_id = ? AND status = 'ready' AND artifact_key IS NOT NULL ORDER BY created_at DESC LIMIT 1", ctx.tenantId, p.id);
  if (!dep) throw new AppError("INVALID_STATE", "Publish the site at least once before exporting");
  const obj = await c.env.FILES.get(dep.artifact_key);
  if (!obj) throw new AppError("NOT_FOUND", "Export artifact missing");
  const files = unzipSync(new Uint8Array(await obj.arrayBuffer()));
  const out: Record<string, Uint8Array> = {};
  for (const [path, bytes] of Object.entries(files)) {
    if (path === "_headers") continue; // platform hosting config, not part of the customer site
    // Exported HTML doesn't call the platform's form/analytics endpoints: those only work on SiteForge hosting.
    out[`site/${path}`] = bytes;
  }
  out["LICENCE-MANIFEST.json"] = strToU8(JSON.stringify({
    project: p.name, exportedAt: new Date().toISOString(), artifactHash: dep.artifact_hash, revisionId: dep.revision_id,
    rightsGrant: grant ? { id: grant.id, termsVersion: grant.terms_version, effectiveAt: grant.effective_at, testMode: !!grant.test_mode } : null,
    excluded: ["SiteForge platform code and renderer", "third-party font files remain under the SIL Open Font License (see site/assets/fonts)", "hosting configuration"],
    notes: ["Contact forms and analytics only work on SiteForge hosting; replace them if you host elsewhere.", "Fonts: SIL Open Font License 1.1."],
  }, null, 2));
  await auditCtx(ctx, "export", "success", { type: "project", id: p.id });
  return new Response(zipSync(out), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${p.slug}-website.zip"` } });
});

export { publishableLocales, sitePolicy, applyCredit, all, describePatch };
