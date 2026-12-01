import { Hono } from "hono";
import { z } from "zod";
import {
  AppError, QuestionnaireDraftSchema, QuestionnaireSubmitSchema, QUESTIONNAIRE_SCHEMA_VERSION, IdSchema, ConceptBriefSchema,
} from "@siteforge/contracts";
import {
  createProject, getProject, listProjects, countActiveProjects, renameProject, archiveProject, getDraft, saveDraft, snapshotQuestionnaire,
  createJob, getJob, listProjectJobs, jobSteps, jobCosts, transitionJob, listConcepts, getConcept, transitionProject, insertAsset, getAsset, listAssets,
  projectUploadBytes, softDeleteAsset, newId, sha256Hex, nowIso, addSeconds, auditCtx, applyCredit, first, resolveEntitlements, flagEnabled, all,
} from "@siteforge/db";
import type { AppContext } from "../env.js";
import { body, idempotencyKey, ops, tctx, type C } from "../http.js";
import { validateImage, UploadRejected } from "../uploads.js";

export const projects = new Hono<AppContext>();

const projectView = (p: NonNullable<Awaited<ReturnType<typeof getProject>>>) => ({
  id: p.id, name: p.name, slug: p.slug, status: p.status, questionnaireVersion: p.questionnaire_version, selectedConceptId: p.selected_concept_id,
  activeDemoRevisionId: p.active_demo_revision_id, activeLiveRevisionId: p.active_live_revision_id, headRevisionVersion: p.head_revision_version,
  publicSiteId: p.public_site_id, expiresAt: p.expires_at, createdAt: p.created_at, updatedAt: p.updated_at,
});

async function mustProject(c: C, id: string) {
  if (!IdSchema.safeParse(id).success) throw new AppError("NOT_FOUND", "Project not found");
  const p = await getProject(tctx(c), id);
  if (!p) throw new AppError("NOT_FOUND", "Project not found"); // same answer for other tenants' ids (no enumeration)
  return p;
}
export { mustProject };

projects.get("/", async (c) => {
  const cursor = c.req.query("cursor");
  const rows = await listProjects(tctx(c), { cursor: cursor && IdSchema.safeParse(cursor).success ? cursor : undefined, limit: 25 });
  return c.json({ items: rows.map(projectView), nextCursor: rows.length === 25 ? rows[rows.length - 1]!.id : null });
});

projects.post("/", async (c) => {
  const { name } = await body(c, z.object({ name: z.string().trim().min(1).max(120) }).strict());
  const ctx = tctx(c);
  const o = ops(c.env);
  const ent = await resolveEntitlements(c.env.DB, ctx.tenantId, c.env.ENVIRONMENT);
  const limit = ent.plan === "free" ? o.freeProjectsPerAccount : ent.plan === "sponsored_starter" ? o.freeProjectsPerAccount : 10;
  if ((await countActiveProjects(ctx)) >= limit) throw new AppError("QUOTA_EXCEEDED", `Your plan allows ${limit} active project${limit === 1 ? "" : "s"}. Archive one to start another.`);
  const days = ent.plan === "sponsored_starter" ? o.previewDaysSponsored : ent.plan === "free" ? o.previewDaysFree : null;
  const p = await createProject(ctx, name, days ? addSeconds(nowIso(), days * 86400) : null);
  await auditCtx(ctx, "project.create", "success", { type: "project", id: p.id });
  return c.json(projectView(p), 201);
});

projects.get("/:p", async (c) => c.json(projectView(await mustProject(c, c.req.param("p")))));

projects.patch("/:p", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const { name } = await body(c, z.object({ name: z.string().trim().min(1).max(120) }).strict());
  await renameProject(tctx(c), p.id, name);
  return c.json(projectView((await getProject(tctx(c), p.id))!));
});

projects.delete("/:p", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  if (!(await archiveProject(tctx(c), p.id))) throw new AppError("INVALID_STATE", "Live projects must be unpublished before archiving");
  await auditCtx(tctx(c), "project.archive", "success", { type: "project", id: p.id });
  return c.body(null, 204);
});

// ---------- Questionnaire (autosave with optimistic concurrency) ----------

projects.get("/:p/questionnaire", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const d = await getDraft(tctx(c), p.id);
  return c.json({ version: d?.version ?? 0, schemaVersion: QUESTIONNAIRE_SCHEMA_VERSION, data: d ? JSON.parse(d.data_json) : {}, updatedAt: d?.updated_at ?? null, submittedVersion: p.questionnaire_version });
});

projects.put("/:p/questionnaire", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const { baseVersion, data } = await body(c, z.object({ baseVersion: z.number().int().min(0), data: QuestionnaireDraftSchema }).strict());
  const v = await saveDraft(tctx(c), p.id, baseVersion, QUESTIONNAIRE_SCHEMA_VERSION, data);
  if (v === null) {
    const cur = await getDraft(tctx(c), p.id);
    return c.json({ error: { code: "STALE_REVISION", message: "This questionnaire was changed in another tab. Reload to continue.", requestId: c.get("requestId"), currentVersion: cur?.version ?? 0 } }, 409);
  }
  return c.json({ version: v });
});

/** Check whether the draft is complete enough to generate (used by the UI before spending credits). */
projects.post("/:p/questionnaire/validate", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const d = await getDraft(tctx(c), p.id);
  const r = QuestionnaireSubmitSchema.safeParse(d ? JSON.parse(d.data_json) : {});
  return c.json(r.success ? { ok: true } : { ok: false, fieldErrors: Object.fromEntries(r.error.issues.map((i) => [i.path.join("."), i.message])) });
});

// ---------- Assets ----------

projects.post("/:p/assets", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const ctx = tctx(c);
  const o = ops(c.env);
  const len = Number(c.req.header("Content-Length") ?? "0");
  if (len > o.uploadMaxBytes + 64 * 1024) throw new AppError("PAYLOAD_TOO_LARGE", "File too large");
  const form = await c.req.formData();
  const file = form.get("file");
  const purpose = String(form.get("purpose") ?? "photo");
  if (!(file instanceof File)) throw new AppError("VALIDATION_FAILED", "Missing file");
  if (!["logo", "photo", "reference"].includes(purpose)) throw new AppError("VALIDATION_FAILED", "Invalid purpose");
  if (form.get("rightsAttested") !== "true") throw new AppError("VALIDATION_FAILED", "Confirm you have the rights to use this file", { fieldErrors: { rightsAttested: ["Required"] } });
  if ((await projectUploadBytes(ctx, p.id)) + file.size > o.projectUploadMaxBytes) throw new AppError("QUOTA_EXCEEDED", "Project upload storage is full");
  let img;
  try {
    img = validateImage(new Uint8Array(await file.arrayBuffer()), { maxBytes: o.uploadMaxBytes, maxPixels: o.uploadMaxPixels });
  } catch (e) {
    await auditCtx(ctx, "asset.upload", "denied", { type: "project", id: p.id }, { reason: e instanceof UploadRejected ? e.message : "invalid" });
    if (e instanceof UploadRejected) throw new AppError("UNSUPPORTED_MEDIA_TYPE", e.message);
    throw e;
  }
  const sha = await sha256Hex(img.bytes);
  const id = newId("ast");
  const storageKey = `t/${ctx.tenantId}/p/${p.id}/uploads/${id}`; // generated, never from the file name
  await c.env.FILES.put(storageKey, img.bytes, { httpMetadata: { contentType: img.mime }, customMetadata: { sha256: sha } });
  await insertAsset(c.env.DB, {
    id, tenant_id: ctx.tenantId, project_id: p.id, purpose: purpose as "logo" | "photo" | "reference", storage_key: storageKey, sha256: sha, mime: img.mime,
    size_bytes: img.bytes.length, width: img.width, height: img.height, original_name: file.name.slice(0, 120).replace(/[^\w.\- ]/g, "_"),
    licence: "customer-supplied", source: "upload", scan_status: "accepted", createdBy: ctx.userId,
  });
  await auditCtx(ctx, "asset.upload", "success", { type: "asset", id });
  return c.json({ id, mime: img.mime, width: img.width, height: img.height, sizeBytes: img.bytes.length, purpose }, 201);
});

projects.get("/:p/assets", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  return c.json({ items: (await listAssets(tctx(c), p.id)).map((a) => ({ id: a.id, purpose: a.purpose, mime: a.mime, width: a.width, height: a.height, sizeBytes: a.size_bytes, name: a.original_name, status: a.scan_status })) });
});

// ---------- Concepts ----------

projects.post("/:p/concept-jobs", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const ctx = tctx(c);
  const idem = idempotencyKey(c);
  const { confirmCredit } = await body(c, z.object({ confirmCredit: z.boolean().default(false) }).strict());
  const replay = await replayed(c, "concepts", idem);
  if (replay) return replay;
  if (!(await flagEnabled(c.env.DB, "ai_generation"))) throw new AppError("FEATURE_DISABLED", "Generation is paused right now. Please try again later.");
  const draft = await getDraft(ctx, p.id);
  const parsed = QuestionnaireSubmitSchema.safeParse(draft ? JSON.parse(draft.data_json) : {});
  if (!parsed.success) throw new AppError("VALIDATION_FAILED", "Complete the required questions first", { fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), [i.message]])) });
  const snap = await snapshotQuestionnaire(ctx, p.id, QUESTIONNAIRE_SCHEMA_VERSION, parsed.data);
  // First concept batch per project is included; later batches cost one credit (confirmed by the user).
  // The free allowance is per tenant (archived projects included): one concept batch. Jobs that already ran AI count.
  const priorBatches = await first<{ n: number }>(c.env.DB, "SELECT (SELECT COUNT(DISTINCT batch_id) FROM concepts WHERE tenant_id = ?) + (SELECT COUNT(*) FROM jobs j WHERE j.tenant_id = ? AND j.kind = 'concepts' AND j.status IN ('queued','running','waiting')) AS n", ctx.tenantId, ctx.tenantId);
  const needsCredit = (priorBatches?.n ?? 0) > 0;
  if (needsCredit && !confirmCredit) throw new AppError("ENTITLEMENT_REQUIRED", "New concepts cost 1 credit. Confirm to continue.", { fieldErrors: { confirmCredit: ["required"] } });
  const o = ops(c.env);
  const res = await createJob(c.env.DB, { perTenant: o.maxJobsPerTenant, global: o.maxJobsGlobal }, { tenantId: ctx.tenantId, projectId: p.id, kind: "concepts", idempotencyKey: idem, input: { snapshotId: snap.id, batchId: `bat_${(await sha256Hex(`${ctx.tenantId}:${idem}`)).slice(0, 26)}` }, createdBy: ctx.userId });
  return handleJobCreate(c, res, p.id, needsCredit ? 1 : 0, ["draft", "concepts_ready", "selected", "demo_ready"], "concepts_pending");
});

/** An exact replay of an Idempotency-Key returns the original job before any allowance/credit decision. */
async function replayed(c: C, kind: string, idem: string) {
  const j = await first<{ id: string; status: string }>(c.env.DB, "SELECT id, status FROM jobs WHERE tenant_id = ? AND kind = ? AND idempotency_key = ?", tctx(c).tenantId, kind, idem);
  return j ? c.json({ jobId: j.id, status: j.status, existing: true }, 202) : null;
}

/** Shared: idempotency outcomes → HTTP, credit debit exactly once, kick off the workflow. */
export async function handleJobCreate(
  c: C,
  res: Awaited<ReturnType<typeof createJob>>,
  projectId: string,
  credits: number,
  fromStatuses: Parameters<typeof transitionProject>[3] | null,
  toStatus: Parameters<typeof transitionProject>[4] | null,
) {
  const ctx = tctx(c);
  if (res.outcome === "idempotency_mismatch") throw new AppError("IDEMPOTENCY_MISMATCH", "This Idempotency-Key was used for a different request");
  if (res.outcome === "tenant_busy") throw new AppError("QUOTA_EXCEEDED", "Another job is still running for your account. Wait for it to finish.", { retryAfterSeconds: 30 });
  if (res.outcome === "capacity") throw new AppError("CAPACITY_EXHAUSTED", "We're at capacity right now. Please try again in a few minutes.", { retryAfterSeconds: 60 });
  const job = res.job;
  if (res.outcome === "created") {
    if (credits > 0) {
      const r = await applyCredit(c.env.DB, ctx.tenantId, `job:${job.id}`, -credits, `${job.kind} job`, job.id);
      if (r === "insufficient") {
        await transitionJob(c.env.DB, job.id, ["queued"], "cancelled", { error_code: "INSUFFICIENT_CREDITS", error_message: "Not enough credits" });
        throw new AppError("QUOTA_EXCEEDED", "Not enough credits for this action");
      }
    }
    if (fromStatuses && toStatus) await transitionProject(c.env.DB, ctx.tenantId, projectId, fromStatuses, toStatus);
    await auditCtx(ctx, `job.create.${job.kind}`, "success", { type: "job", id: job.id });
    c.executionCtx.waitUntil(c.env.JOBS.startJob(job.id).catch((e: unknown) => console.error(JSON.stringify({ level: "error", msg: "startJob failed; cron will reconcile", jobId: job.id, e: String(e) }))));
  }
  return c.json({ jobId: job.id, status: job.status, existing: res.outcome === "existing" }, 202);
}

projects.get("/:p/concepts", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const rows = await listConcepts(tctx(c), p.id);
  return c.json({
    currentSnapshotId: p.concept_snapshot_id,
    items: [...rows].sort((a, b) => (a.batch_id === b.batch_id ? a.ordinal - b.ordinal : b.created_at.localeCompare(a.created_at))).map((r) => ({ id: r.id, batchId: r.batch_id, ordinal: r.ordinal, snapshotId: r.snapshot_id, brief: ConceptBriefSchema.parse(JSON.parse(r.brief_json)), source: r.source, createdAt: r.created_at, current: r.snapshot_id === p.concept_snapshot_id })),
  });
});

projects.get("/:p/concepts/:c/mockup/:viewport", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const concept = await getConcept(c.env.DB, tctx(c).tenantId, c.req.param("c"));
  if (!concept || concept.project_id !== p.id) throw new AppError("NOT_FOUND", "Concept not found");
  const obj = await c.env.FILES.get(c.req.param("viewport") === "mobile" ? concept.mobile_key : concept.desktop_key);
  if (!obj) throw new AppError("NOT_FOUND", "Mockup not found");
  return new Response(obj.body, { headers: { "Content-Type": "image/svg+xml", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox", "Content-Disposition": "inline", "Cache-Control": "private, max-age=3600" } });
});

projects.post("/:p/concepts/:c/select", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const ctx = tctx(c);
  const idem = idempotencyKey(c);
  const { confirmCredit } = await body(c, z.object({ confirmCredit: z.boolean().default(false) }).strict());
  const replay = await replayed(c, "build", idem);
  if (replay) return replay;
  const concept = await getConcept(c.env.DB, ctx.tenantId, c.req.param("c"));
  if (!concept || concept.project_id !== p.id) throw new AppError("NOT_FOUND", "Concept not found");
  if (concept.snapshot_id !== p.concept_snapshot_id) throw new AppError("INVALID_STATE", "This concept is from an older questionnaire. Generate new concepts or pick a current one.");
  // One free build per tenant. Builds that succeeded, or were cancelled/failed after AI was spent, use it up.
  const priorBuilds = await first<{ n: number }>(
    c.env.DB,
    "SELECT COUNT(*) AS n FROM jobs j WHERE j.tenant_id = ? AND j.kind = 'build' AND (j.status = 'succeeded' OR EXISTS (SELECT 1 FROM cost_ledger k WHERE k.job_id = j.id AND k.cost_micros > 0))",
    ctx.tenantId,
  );
  const needsCredit = (priorBuilds?.n ?? 0) > 0;
  if (needsCredit && !confirmCredit) throw new AppError("ENTITLEMENT_REQUIRED", "Building a different concept costs 1 credit. Confirm to continue.", { fieldErrors: { confirmCredit: ["required"] } });
  const o = ops(c.env);
  const res = await createJob(c.env.DB, { perTenant: o.maxJobsPerTenant, global: o.maxJobsGlobal }, { tenantId: ctx.tenantId, projectId: p.id, kind: "build", idempotencyKey: idem, input: { conceptId: concept.id, snapshotId: concept.snapshot_id }, createdBy: ctx.userId });
  if (res.outcome === "created") await transitionProject(c.env.DB, ctx.tenantId, p.id, ["concepts_ready", "selected", "demo_ready"], "selected", { selected_concept_id: concept.id });
  return handleJobCreate(c, res, p.id, needsCredit ? 1 : 0, ["selected"], "building");
});

// ---------- Jobs ----------

export const jobs = new Hono<AppContext>();

jobs.get("/:j", async (c) => {
  const ctx = tctx(c);
  const j = await getJob(c.env.DB, ctx.tenantId, c.req.param("j"));
  if (!j) throw new AppError("NOT_FOUND", "Job not found");
  const costs = await jobCosts(c.env.DB, ctx.tenantId, j.id);
  return c.json({
    id: j.id, kind: j.kind, status: j.status, projectId: j.project_id, progress: JSON.parse(j.progress_json), result: j.result_json ? JSON.parse(j.result_json) : null,
    error: j.error_code ? { code: j.error_code, message: j.error_message } : null, attempts: j.attempts, createdAt: j.created_at, updatedAt: j.updated_at,
    steps: await jobSteps(c.env.DB, j.id),
    cost: { totalMicros: costs.reduce((n, x) => n + x.cost_micros, 0), calls: costs.length, models: [...new Set(costs.map((x) => x.model))] },
  });
});

jobs.post("/:j/cancel", async (c) => {
  const ctx = tctx(c);
  const j = await getJob(c.env.DB, ctx.tenantId, c.req.param("j"));
  if (!j) throw new AppError("NOT_FOUND", "Job not found");
  if (j.kind === "domain_order") throw new AppError("INVALID_STATE", "Domain orders can't be cancelled once started");
  if (!(await transitionJob(c.env.DB, j.id, ["queued", "running", "waiting"], "cancelled"))) throw new AppError("INVALID_STATE", "Job already finished");
  c.executionCtx.waitUntil(c.env.JOBS.cancelJob(j.id));
  if (j.kind === "deploy" || j.kind === "build") {
    const depId = j.kind === "deploy" ? (JSON.parse(j.input_json) as { deploymentId?: string }).deploymentId : null;
    await c.env.DB.prepare(
      "UPDATE deployments SET status = 'failed', failure_class = 'CANCELLED', failure_message = 'Cancelled by user', completed_at = ?, updated_at = ? WHERE tenant_id = ? AND status IN ('requested','allocating','uploading','verifying') AND (id = ? OR intent_key = ?)",
    ).bind(new Date().toISOString(), new Date().toISOString(), ctx.tenantId, depId, `${j.id}:demo`).run();
  }
  await auditCtx(ctx, "job.cancel", "success", { type: "job", id: j.id });
  return c.json({ status: "cancelled" });
});

projects.get("/:p/jobs", async (c) => {
  const p = await mustProject(c, c.req.param("p"));
  const rows = await listProjectJobs(c.env.DB, tctx(c).tenantId, p.id);
  return c.json({ items: rows.map((j) => ({ id: j.id, kind: j.kind, status: j.status, progress: JSON.parse(j.progress_json), error: j.error_code ? { code: j.error_code, message: j.error_message } : null, createdAt: j.created_at })) });
});

export { getAsset, softDeleteAsset, all };
