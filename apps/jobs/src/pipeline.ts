import { strToU8, zipSync } from "fflate";
import {
  QuestionnaireSubmitSchema, ConceptBriefSchema, SiteSchema, AppError, dailyAiCapMicros,
  type ConceptBrief, type OpsConfig, type QuestionnaireSubmit, type Site, type SiteAsset, type RuntimeEnvironment,
} from "@siteforge/contracts";
import {
  getJobById, getSnapshot, transitionJob, setJobProgress, recordStep, reserveBudget, settleBudget, releaseBudget, recordCost,
  insertConceptStmt, getConcept, transitionProject, appendRevision, headRevision, getRevision, getRevisionByVersion, newId, nowIso, sha256Hex,
  flagEnabled, applyCredit, updateDeployment, promoteDemoRevision, setRevisionArtifactHash, first, run, all, audit,
  type JobRow, type DeploymentRow,
} from "@siteforge/db";
import { renderSite, renderConceptSvg, type RenderedFile } from "@siteforge/renderer";
import { buildBrandKit, brandZip, type FontSet, type Rasterizer } from "@siteforge/brand";
import { ProviderError, type Deployer, type ImageProvider, type StaticFile, type TextProvider, type StructuredResult } from "@siteforge/providers";
import {
  generateConcepts, generateContent, assembleSite, extractStrings, translateStrings, applyTranslations, proposeEdit, illustrationSvg, motifFor,
  type CallRecord, type ContentWire,
  PROMPTS, lintContent, playbookFor,
} from "@siteforge/generation";

/** Minimal step abstraction: Cloudflare Workflows `step` in production, an in-memory executor in tests. */
export interface Step {
  do<T>(name: string, fn: () => Promise<T>): Promise<T>;
  sleep(name: string, ms: number): Promise<void>;
}

export interface Deps {
  db: D1Database;
  files: R2Bucket;
  text: TextProvider;
  deployer: Deployer;
  fonts: FontSet;
  siteFonts: Record<string, ArrayBuffer>;
  rasterize: Rasterizer | null;
  ops: OpsConfig;
  environment: RuntimeEnvironment;
  appOrigin: string;
  publicApiOrigin: string;
  pagesPrefix: string;
  /** Fetch used to verify deployments (real network in staging). */
  verifyFetch: typeof fetch;
  /** Contextual image generation; null = illustrations only (local, tests). */
  images: ImageProvider | null;
}

/** Errors that must not be retried by the workflow engine. */
export class FatalJobError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

const key = (tenantId: string, projectId: string, rest: string) => `t/${tenantId}/p/${projectId}/${rest}`;

// ---------------------------------------------------------------------------------------------
// AI calls: kill switch → budget reservation → call → settle/release → cost ledger.

async function withBudget<T>(d: Deps, job: JobRow, stage: string, estimateMicros: number, call: (onCall: (c: CallRecord) => Promise<void>) => Promise<T>): Promise<T> {
  if (!(await flagEnabled(d.db, "ai_generation"))) throw new FatalJobError("FEATURE_DISABLED", "AI generation is paused by the operator (kill switch).");
  let reservationId: string | null = null;
  if (d.text.name !== "fixture") {
    const cap = dailyAiCapMicros(d.ops);
    if (cap.capMicros === 0) throw new FatalJobError("BUDGET_EXHAUSTED", `AI budget unavailable: ${cap.reason ?? "cap is zero"}`);
    const r = await reserveBudget(d.db, { dailyCapMicros: cap.capMicros, tenantDailyCapMicros: Math.round(d.ops.tenantDailyAiCapUsd * 1_000_000) }, { tenantId: job.tenant_id, jobId: job.id, operationKey: `${job.id}:${stage}:${crypto.randomUUID()}`, micros: estimateMicros });
    if (r.result === "insufficient") throw new FatalJobError("BUDGET_EXHAUSTED", "The daily AI allowance is used up (yours or the platform's). The job can be retried tomorrow.");
    reservationId = r.reservationId;
  }
  let spent = 0;
  const onCall = async (c: CallRecord) => {
    spent += c.result.costMicros;
    await recordCost(d.db, {
      tenantId: job.tenant_id, jobId: job.id, operationKey: `${job.id}:${c.stage}:${crypto.randomUUID()}`, category: "ai_text", provider: c.result.provider,
      model: c.result.substituted ? `${c.result.model} (fallback from ${c.result.requestedModel})` : c.result.model, stage: c.stage,
      inputTokens: c.result.usage.inputTokens, outputTokens: c.result.usage.outputTokens, costMicros: c.result.costMicros, estimated: true,
    });
  };
  try {
    const out = await call(onCall);
    if (reservationId) await settleBudget(d.db, reservationId, spent);
    return out;
  } catch (e) {
    if (e instanceof ProviderError && e.usage) {
      spent += e.usage.costMicros;
      await recordCost(d.db, { tenantId: job.tenant_id, jobId: job.id, operationKey: `${job.id}:${stage}:failed:${crypto.randomUUID()}`, category: "ai_text", provider: d.text.name, model: e.usage.model, stage: `${stage}_failed`, inputTokens: e.usage.inputTokens, outputTokens: e.usage.outputTokens, costMicros: e.usage.costMicros, estimated: true });
    }
    if (reservationId) {
      if (spent > 0) await settleBudget(d.db, reservationId, spent);
      else await releaseBudget(d.db, reservationId);
    }
    if (e instanceof ProviderError && !e.retryable) throw new FatalJobError(e.kind === "refusal" ? "AI_REFUSED" : "PROVIDER_ERROR", e.message);
    throw e;
  }
}

// ---------------------------------------------------------------------------------------------

async function loadJob(d: Deps, jobId: string): Promise<JobRow> {
  const job = await getJobById(d.db, jobId);
  if (!job) throw new FatalJobError("NOT_FOUND", `Job ${jobId} not found`);
  return job;
}

async function loadQuestionnaire(d: Deps, job: JobRow, snapshotId: string): Promise<QuestionnaireSubmit> {
  const snap = await getSnapshot(d.db, job.tenant_id, snapshotId);
  if (!snap || snap.project_id !== job.project_id) throw new FatalJobError("NOT_FOUND", "Questionnaire snapshot not found");
  return QuestionnaireSubmitSchema.parse(JSON.parse(snap.data_json));
}

async function tracked<T>(d: Deps, step: Step, job: JobRow, name: string, fn: () => Promise<T>): Promise<T> {
  return step.do(name, async () => {
    await recordStep(d.db, job.id, name, "running");
    try {
      const r = await fn();
      await recordStep(d.db, job.id, name, "succeeded");
      return r;
    } catch (e) {
      await recordStep(d.db, job.id, name, "failed", { error: e instanceof Error ? e.message.slice(0, 300) : "error" });
      throw e;
    }
  });
}

export async function runJob(d: Deps, step: Step, jobId: string): Promise<void> {
  const job = await step.do("load", async () => {
    const j = await loadJob(d, jobId);
    if (j.status === "queued" || j.status === "waiting") await transitionJob(d.db, j.id, ["queued", "waiting"], "running");
    return (await loadJob(d, jobId)) as JobRow;
  });
  if (job.status !== "running") return; // cancelled or already finished
  try {
    const input = JSON.parse(job.input_json) as Record<string, unknown>;
    let result: unknown;
    switch (job.kind) {
      case "concepts": result = await runConcepts(d, step, job, input as { snapshotId: string; batchId: string }); break;
      case "build": result = await runBuild(d, step, job, input as { conceptId: string; snapshotId: string }); break;
      case "deploy": result = await runDeploySteps(d, step, job, (input as { deploymentId: string }).deploymentId); break;
      case "translate": result = await runTranslate(d, step, job, input as { baseVersion: number; locale: string }); break;
      case "ai_edit": result = await runAiEdit(d, step, job, input as { baseVersion: number; locale: string; request: string }); break;
      default: throw new FatalJobError("UNSUPPORTED", `Unsupported job kind ${job.kind}`);
    }
    await step.do("complete", async () => {
      await transitionJob(d.db, job.id, ["running"], "succeeded", { result_json: JSON.stringify(result ?? {}), error_code: null, error_message: null });
      return true;
    });
  } catch (e) {
    const code = e instanceof FatalJobError ? e.code : e instanceof AppError ? e.code : "FAILED";
    const message = (e instanceof Error ? e.message : "Job failed").slice(0, 500);
    await step.do("fail", async () => {
      await transitionJob(d.db, job.id, ["running", "waiting"], "failed", { error_code: code, error_message: message });
      // Credits charged for this job are refunded once (idempotent operation key).
      const charged = await first<{ delta: number }>(d.db, "SELECT delta FROM credit_ledger WHERE operation_key = ?", `job:${job.id}`);
      if (charged && charged.delta < 0) await applyCredit(d.db, job.tenant_id, `refund:${job.id}`, -charged.delta, "job failed refund", job.id);
      if (job.project_id && job.kind === "concepts") await transitionProject(d.db, job.tenant_id, job.project_id, ["concepts_pending"], "draft");
      if (job.project_id && job.kind === "build") await transitionProject(d.db, job.tenant_id, job.project_id, ["building"], "selected");
      return true;
    });
    throw e;
  }
}

// ---------------------------------------------------------------------------------------------
// Stage: three concepts

async function runConcepts(d: Deps, step: Step, job: JobRow, input: { snapshotId: string; batchId: string }) {
  const q = await loadQuestionnaire(d, job, input.snapshotId);
  await setJobProgress(d.db, job.id, { stage: "concepts", pct: 10 });
  const briefs = await tracked(d, step, job, "concept_briefs", () =>
    withBudget(d, job, "concepts", d.text.estimateMaxCostMicros(JSON.stringify(q).length, 12000) * 2, (onCall) => generateConcepts(d.text, q, job.id, onCall)),
  );
  await setJobProgress(d.db, job.id, { stage: "mockups", pct: 85 });
  const ids = await tracked(d, step, job, "concept_mockups", async () => {
    const stmts: D1PreparedStatement[] = [];
    const ids: string[] = [];
    const services = (q.productsServices ?? []).map((s) => s.name);
    for (const [i, raw] of briefs.entries()) {
      const brief = ConceptBriefSchema.parse(raw);
      const ordinal = i + 1;
      const base = key(job.tenant_id, job.project_id!, `concepts/${input.batchId}/${ordinal}`);
      const mock = { brief, businessName: q.businessName, services, ctaLabel: q.ctaType === "call" ? "Call us" : "Get in touch", label: `Concept ${ordinal} of 3` };
      await d.files.put(`${base}-desktop.svg`, renderConceptSvg(mock, "desktop"), { httpMetadata: { contentType: "image/svg+xml" } });
      await d.files.put(`${base}-mobile.svg`, renderConceptSvg(mock, "mobile"), { httpMetadata: { contentType: "image/svg+xml" } });
      const id = `cpt_${input.batchId.slice(-12)}_${ordinal}`;
      ids.push(id);
      stmts.push(insertConceptStmt(d.db, { id, tenant_id: job.tenant_id, project_id: job.project_id!, snapshot_id: input.snapshotId, batch_id: input.batchId, ordinal, brief, desktop_key: `${base}-desktop.svg`, mobile_key: `${base}-mobile.svg`, generation_job_id: job.id, source: d.text.name === "fixture" ? "fixture" : "ai" }));
    }
    await d.db.batch(stmts);
    await transitionProject(d.db, job.tenant_id, job.project_id!, ["concepts_pending", "draft", "concepts_ready"], "concepts_ready", { concept_snapshot_id: input.snapshotId });
    return ids;
  });
  return { conceptIds: ids, source: d.text.name };
}

// ---------------------------------------------------------------------------------------------
// Stage: selected concept → content, assets, translations, revision, brand kit, demo deployment

async function runBuild(d: Deps, step: Step, job: JobRow, input: { conceptId: string; snapshotId: string }) {
  const q = await loadQuestionnaire(d, job, input.snapshotId);
  const concept = await getConcept(d.db, job.tenant_id, input.conceptId);
  if (!concept || concept.project_id !== job.project_id || concept.snapshot_id !== input.snapshotId) throw new FatalJobError("INVALID_STATE", "Concept does not belong to this project snapshot");
  const brief = ConceptBriefSchema.parse(JSON.parse(concept.brief_json));
  const projectId = job.project_id!;
  await setJobProgress(d.db, job.id, { stage: "content", pct: 10 });

  const content = await tracked(d, step, job, "content", () =>
    withBudget(d, job, "content", d.text.estimateMaxCostMicros(JSON.stringify(q).length + 2000, 24000), (onCall) => generateContent(d.text, q, brief, job.id, onCall)),
  ) as ContentWire;

  await setJobProgress(d.db, job.id, { stage: "assets", pct: 35 });
  const assets = await tracked(d, step, job, "site_assets", async () => {
    const list: SiteAsset[] = [];
    // Approved customer photos first (only accepted uploads).
    const photos = await all<{ id: string; storage_key: string; sha256: string; mime: string; width: number; height: number }>(
      d.db, `SELECT id, storage_key, sha256, mime, width, height FROM assets WHERE tenant_id = ? AND project_id = ? AND purpose = 'photo' AND scan_status = 'accepted' AND deleted_at IS NULL ORDER BY created_at LIMIT 12`, job.tenant_id, projectId,
    );
    for (const [i, p] of photos.entries()) {
      const ext = p.mime === "image/png" ? "png" : p.mime === "image/webp" ? "webp" : p.mime === "image/svg+xml" ? "svg" : "jpg";
      list.push({ id: `photo-${i + 1}`, kind: "upload", file: `assets/photo-${p.sha256.slice(0, 12)}.${ext}`, mime: p.mime as SiteAsset["mime"], width: p.width, height: p.height, alt: { [q.defaultLocale]: `${q.businessName} photo ${i + 1}` }, sha256: p.sha256, storageKey: p.storage_key, licence: "Customer supplied" });
    }
    // Missing photos: contextual AI images when enabled (labelled as examples), otherwise deterministic illustrations.
    // Order matters for assembly: hero, about, then gallery.
    const needed = Math.max(0, 5 - list.length);
    const generated = needed > 0 ? await generateSiteImages(d, job, imageScenesFor(content, q, needed)) : [];
    for (let i = 0; i < needed; i++) {
      const g = generated[i];
      if (g) {
        list.push({ id: `img-${i + 1}`, kind: "generated", file: `assets/gen-${g.sha.slice(0, 12)}.${g.mime === "image/webp" ? "webp" : "jpg"}`, mime: g.mime, width: g.width, height: g.height, alt: { [q.defaultLocale]: g.alt }, sha256: g.sha, storageKey: g.storageKey, licence: d.images!.licence });
        continue;
      }
      const svg = illustrationSvg(brief, i + 1, 1200, 900, motifFor(`${q.industry ?? ""} ${q.description}`));
      const sha = await sha256Hex(svg);
      const storageKey = key(job.tenant_id, projectId, `assets/${sha}.svg`);
      await d.files.put(storageKey, svg, { httpMetadata: { contentType: "image/svg+xml" } });
      list.push({ id: `ill-${i + 1}`, kind: "illustration", file: `assets/ill-${sha.slice(0, 12)}.svg`, mime: "image/svg+xml", width: 1200, height: 900, alt: { [q.defaultLocale]: "Abstract illustration in brand colours" }, sha256: sha, storageKey, licence: "Generated by SiteForge (deterministic illustration)" });
    }
    return list;
  });

  const baseSite = await tracked(d, step, job, "assemble", async () =>
    assembleSite({ q, brief, content, assets, showRealData: q.showRealDataInPreview === true, publishedAt: nowIso().slice(0, 10) }),
  );

  let site: Site = SiteSchema.parse(baseSite);
  const otherLocales = q.locales.filter((l) => l !== q.defaultLocale);
  const translationReport: Record<string, number> = {};
  for (const [li, locale] of otherLocales.entries()) {
    await setJobProgress(d.db, job.id, { stage: `translate_${locale}`, pct: 45 + li * 10 });
    const strings = extractStrings(site, q.defaultLocale);
    const translated = await tracked(d, step, job, `translate_${locale}`, () =>
      withBudget(d, job, `translate_${locale}`, d.text.estimateMaxCostMicros(JSON.stringify(strings).length, 16000) * Math.ceil(strings.length / 120), async (onCall) => {
        const r = await translateStrings(d.text, strings, q.defaultLocale, locale, job.id, onCall);
        return Object.fromEntries(r.translated);
      }),
    );
    const applied = applyTranslations(site, q.defaultLocale, locale, new Map(Object.entries(translated)));
    site = applied.site;
    translationReport[locale] = applied.missing.length;
  }

  const revision = await tracked(d, step, job, "revision", async () => {
    const head = await headRevision(d.db, job.tenant_id, projectId);
    const r = await appendRevision(d.db, { tenantId: job.tenant_id, projectId, baseVersion: head?.version ?? 0, site, source: "generation", createdBy: `job:${job.id}`, parentRevisionId: head?.id ?? null });
    if (!r.ok) throw new Error("Revision conflict, retrying");
    return { id: r.revision.id, version: r.revision.version };
  });

  await setJobProgress(d.db, job.id, { stage: "brand_kit", pct: 70 });
  await tracked(d, step, job, "brand_kit", async () => {
    const kitId = `bk_${revision.id.slice(4)}`;
    const existing = await first<{ id: string }>(d.db, "SELECT id FROM brand_kits WHERE id = ?", kitId);
    if (existing) return kitId;
    const kitInput = {
      projectId, brief, businessName: q.businessName, tagline: content.tagline, voice: content.brandVoice,
      contact: q.showRealDataInPreview ? { email: q.contact?.email || undefined, phone: q.contact?.phone || undefined } : {},
    };
    // Two packages: an evaluation-licensed one (sponsored) and a commercial one (paid). The download route picks by entitlement.
    const commercial = await buildBrandKit(kitInput, { fonts: d.fonts, rasterize: d.rasterize, evaluationOnly: false });
    for (const f of commercial.files) await d.files.put(key(job.tenant_id, projectId, `brand/${kitId}/${f.path}`), f.bytes, { httpMetadata: { contentType: f.mime } });
    await d.files.put(key(job.tenant_id, projectId, `brand/${kitId}/kit-commercial.zip`), brandZip(commercial.files, commercial.manifest, q.businessName), { httpMetadata: { contentType: "application/zip" } });
    const evaluation = await buildBrandKit(kitInput, { fonts: d.fonts, rasterize: d.rasterize, evaluationOnly: true });
    await d.files.put(key(job.tenant_id, projectId, `brand/${kitId}/kit-evaluation.zip`), brandZip(evaluation.files, evaluation.manifest, q.businessName), { httpMetadata: { contentType: "application/zip" } });
    const manifest = commercial.manifest;
    await run(
      d.db,
      `INSERT INTO brand_kits (id, tenant_id, project_id, concept_id, status, manifest_json, zip_key, template_version, prompt_version, created_at) VALUES (?,?,?,?, 'ready', ?, ?, 1, ?, ?) ON CONFLICT(id) DO NOTHING`,
      kitId, job.tenant_id, projectId, input.conceptId, JSON.stringify(manifest), key(job.tenant_id, projectId, `brand/${kitId}/`), PROMPTS.content.version, nowIso(),
    );
    return kitId;
  });

  await setJobProgress(d.db, job.id, { stage: "publish", pct: 80 });
  const deploymentId = await tracked(d, step, job, "deploy_intent", async () => {
    const existing = await first<{ id: string }>(d.db, "SELECT id FROM deployments WHERE intent_key = ?", `${job.id}:demo`);
    if (existing) return existing.id;
    const id = newId("dep");
    const now = nowIso();
    await run(
      d.db,
      `INSERT INTO deployments (id, tenant_id, project_id, revision_id, environment, intent_key, status, provider, is_rollback, requested_by, created_at, updated_at) VALUES (?,?,?,?, 'demo', ?, 'requested', ?, 0, ?, ?, ?)`,
      id, job.tenant_id, projectId, revision.id, `${job.id}:demo`, d.deployer.name, `job:${job.id}`, now, now,
    );
    return id;
  });
  const dep = await runDeploySteps(d, step, job, deploymentId);
  // Design-guideline lint (docs/design/DESIGN_PLAYBOOK.md), recorded for quality tracking; never blocks a build.
  const lint = lintContent(content, playbookFor(q));
  return { revisionId: revision.id, revisionVersion: revision.version, deployment: dep, translationsMissing: translationReport, source: d.text.name, guidelines: { playbook: playbookFor(q).id, score: lint.score, issues: lint.issues.slice(0, 20) } };
}

// ---------------------------------------------------------------------------------------------
// Contextual images (Workers AI). Never fails a build: any slot that fails falls back to an illustration.

const IMAGE_STYLE = "Photorealistic editorial photograph, natural light, true-to-life colours, 35mm lens. No identifiable faces, no text, no signage, no logos, no watermarks.";
const cleanScene = (s: string) => s.replace(/[\u0000-\u001F<>{}]/g, " ").replace(/\s+/g, " ").trim().slice(0, 500);

export function imageScenesFor(content: ContentWire, q: QuestionnaireSubmit, n: number): { scene: string; alt: string }[] {
  const scenes = content.imageScenes ?? [];
  const ordered = [...scenes.filter((x) => x.slot === "hero"), ...scenes.filter((x) => x.slot === "about"), ...scenes.filter((x) => x.slot === "gallery")]
    .filter((x) => x.scene.trim())
    .map((x) => ({ scene: cleanScene(x.scene), alt: x.alt.trim().slice(0, 120) || q.businessName }));
  const fallback = { scene: cleanScene(`A realistic, typical scene for a ${q.industry ?? "small business"} in ${q.region ?? "New Zealand"}: ${q.description.slice(0, 200)}`), alt: q.businessName };
  return Array.from({ length: n }, (_, i) => ordered[i] ?? fallback);
}

async function generateSiteImages(d: Deps, job: JobRow, scenes: { scene: string; alt: string }[]) {
  if (!d.images || !(await flagEnabled(d.db, "ai_images")) || !(await flagEnabled(d.db, "ai_generation"))) return [];
  const provider = d.images;
  const results = await Promise.allSettled(scenes.map((sc) => provider.generate(`${sc.scene} ${IMAGE_STYLE}`)));
  const out: ({ sha: string; storageKey: string; width: number; height: number; alt: string; mime: "image/jpeg" | "image/webp" } | null)[] = [];
  for (const [i, r] of results.entries()) {
    if (r.status !== "fulfilled") { console.log(JSON.stringify({ event: "image_failed", jobId: job.id, slot: i, error: String(r.reason).slice(0, 200) })); out.push(null); continue; }
    const img = r.value;
    const sha = await sha256Hex(img.bytes);
    const storageKey = key(job.tenant_id, job.project_id!, `assets/${sha}.${img.mime === "image/webp" ? "webp" : "jpg"}`);
    await d.files.put(storageKey, img.bytes, { httpMetadata: { contentType: img.mime } });
    await recordCost(d.db, { tenantId: job.tenant_id, jobId: job.id, operationKey: `${job.id}:image:${i}:${sha}`, category: "ai_image", provider: provider.name, model: img.model, stage: "site_images", inputTokens: 0, outputTokens: 0, costMicros: img.costMicros, estimated: true });
    out.push({ sha, storageKey, width: img.width, height: img.height, alt: scenes[i]!.alt, mime: img.mime });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Deployment: render → bundle → (artifact) → Pages → verify → promote. Failure leaves the previous site intact.

export async function buildBundle(d: Deps, tenantId: string, projectId: string, siteId: string, site: Site, faviconSvg?: string, opts: { exportBuild?: boolean } = {}): Promise<{ files: StaticFile[]; artifactHash: string }> {
  const rendered = opts.exportBuild
    ? renderSite(site, { mode: "live", siteId, publicApiOrigin: null, exportBuild: true, faviconSvg })
    : renderSite(site, { mode: "demo", siteId, publicApiOrigin: d.publicApiOrigin, frameAncestor: d.appOrigin, faviconSvg });
  const files: StaticFile[] = [];
  const prefix = `t/${tenantId}/p/${projectId}/`;
  for (const f of rendered.files as RenderedFile[]) {
    if (f.kind === "text") files.push({ path: f.path, contentType: f.contentType, bytes: strToU8(f.content) });
    else if (f.kind === "font") {
      const buf = d.siteFonts[f.source];
      if (!buf) throw new FatalJobError("MISSING_FONT", `Font ${f.source} is not bundled`);
      files.push({ path: f.path, contentType: f.contentType, bytes: new Uint8Array(buf) });
    } else {
      // Tenant boundary: an asset reference must point inside this tenant's project prefix.
      if (!f.storageKey.startsWith(prefix)) throw new FatalJobError("FORBIDDEN_ASSET", "Asset reference outside the project");
      const obj = await d.files.get(f.storageKey);
      if (!obj) throw new FatalJobError("MISSING_ASSET", `Asset missing: ${f.path}`);
      const bytes = new Uint8Array(await obj.arrayBuffer());
      if ((await sha256Hex(bytes)) !== f.sha256) throw new FatalJobError("ASSET_HASH_MISMATCH", `Asset changed: ${f.path}`);
      files.push({ path: f.path, contentType: f.contentType, bytes });
    }
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  const parts: string[] = [];
  for (const f of files) parts.push(`${f.path}:${await sha256Hex(f.bytes)}`);
  return { files, artifactHash: await sha256Hex(parts.join("\n")) };
}

function pagesProjectName(d: Deps, projectId: string, env: "demo" | "live") {
  return `${d.pagesPrefix}-${projectId.slice(-10).toLowerCase()}-${env}`.replace(/[^a-z0-9-]/g, "-");
}

export async function runDeploySteps(d: Deps, step: Step, job: JobRow, deploymentId: string) {
  const dep = await step.do(`deploy_load_${deploymentId}`, async () => {
    const row = await first<DeploymentRow>(d.db, "SELECT * FROM deployments WHERE id = ? AND tenant_id = ?", deploymentId, job.tenant_id);
    if (!row) throw new FatalJobError("NOT_FOUND", "Deployment not found");
    return row;
  });
  if (dep.status === "ready") return { deploymentId, url: dep.url, status: "ready" };
  try {
    if (!(await flagEnabled(d.db, "deployments"))) throw new FatalJobError("FEATURE_DISABLED", "Deployments are paused by the operator.");
    await setJobProgress(d.db, job.id, { stage: "publish", pct: 82 });
    const uploaded = await tracked(d, step, job, `deploy_upload_${deploymentId}`, async () => {
      await updateDeployment(d.db, deploymentId, ["requested", "allocating"], { status: "allocating" });
      const project = (await first<{ public_site_id: string }>(d.db, "SELECT public_site_id FROM projects WHERE tenant_id = ? AND id = ?", dep.tenant_id, dep.project_id))!;
      const name = pagesProjectName(d, dep.project_id, dep.environment);
      // Capacity: one Pages project per site and environment; keep a safety reserve.
      const existing = await first<{ name: string }>(d.db, "SELECT name FROM pages_projects WHERE project_id = ? AND environment = ? AND status IN ('reserved','active')", dep.project_id, dep.environment);
      if (!existing) {
        const used = await first<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM pages_projects WHERE status IN ('reserved','active','deleting')");
        if ((used?.n ?? 0) >= d.ops.pagesProjectLimit - d.ops.pagesProjectReserve) throw new FatalJobError("CAPACITY_EXHAUSTED", "Hosting capacity is full right now. You'll be able to retry once capacity frees up.");
        await run(d.db, "INSERT INTO pages_projects (name, tenant_id, project_id, environment, status, created_at) VALUES (?,?,?,?, 'reserved', ?) ON CONFLICT(name) DO NOTHING", name, dep.tenant_id, dep.project_id, dep.environment, nowIso());
      }
      const ensured = await d.deployer.ensureProject(name);
      await run(d.db, "UPDATE pages_projects SET status = 'active', subdomain = ? WHERE name = ?", ensured.subdomain, name);

      // Rollbacks reuse the exact stored artifact of the target revision when it exists.
      let files: StaticFile[];
      let artifactHash: string;
      const prior = await first<{ artifact_key: string; artifact_hash: string }>(d.db, "SELECT artifact_key, artifact_hash FROM deployments WHERE revision_id = ? AND status = 'ready' AND artifact_key IS NOT NULL ORDER BY created_at DESC LIMIT 1", dep.revision_id);
      if (dep.is_rollback && prior) {
        const obj = await d.files.get(prior.artifact_key);
        if (!obj) throw new FatalJobError("MISSING_ARTIFACT", "Stored artifact missing");
        const { unzipSync } = await import("fflate");
        const entries = unzipSync(new Uint8Array(await obj.arrayBuffer()));
        files = Object.entries(entries).map(([path, bytes]) => ({ path, bytes, contentType: contentTypeFor(path) }));
        artifactHash = prior.artifact_hash;
      } else {
        const rev = await getRevision(d.db, dep.tenant_id, dep.revision_id);
        if (!rev) throw new FatalJobError("NOT_FOUND", "Revision not found");
        const kit = await first<{ id: string }>(d.db, "SELECT id FROM brand_kits WHERE tenant_id = ? AND project_id = ? AND status = 'ready' ORDER BY created_at DESC LIMIT 1", dep.tenant_id, dep.project_id);
        let favicon: string | undefined;
        if (kit) favicon = (await (await d.files.get(key(dep.tenant_id, dep.project_id, `brand/${kit.id}/favicon/favicon.svg`)))?.text()) ?? undefined;
        const b = await buildBundle(d, dep.tenant_id, dep.project_id, project.public_site_id, SiteSchema.parse(JSON.parse(rev.site_json)), favicon);
        files = b.files;
        artifactHash = b.artifactHash;
      }
      const artifactKey = key(dep.tenant_id, dep.project_id, `artifacts/${deploymentId}.zip`);
      const zipEntries: Record<string, [Uint8Array, { mtime: Date }]> = {};
      for (const f of files) zipEntries[f.path] = [f.bytes, { mtime: new Date("2026-01-01T00:00:00Z") }];
      await d.files.put(artifactKey, zipSync(zipEntries), { httpMetadata: { contentType: "application/zip" } });
      await updateDeployment(d.db, deploymentId, ["allocating"], { status: "uploading", provider_project: name, artifact_key: artifactKey, artifact_hash: artifactHash });
      const res = await d.deployer.deploy(name, files, { commitMessage: `SiteForge ${dep.is_rollback ? "rollback" : "deploy"} ${deploymentId}` });
      await updateDeployment(d.db, deploymentId, ["uploading"], { status: "verifying", provider_deployment_id: res.deploymentId, url: res.url });
      return { url: res.url, providerDeploymentId: res.deploymentId, name, artifactHash, siteId: project.public_site_id };
    });

    // Verify: the exact deployment URL serves our sentinel, is noindex, and has mobile viewport meta.
    let verified = false;
    // New Pages projects need ~1 minute (sometimes more) before their certificate serves. Up to ~12 minutes total.
    for (let attempt = 0; attempt < 14 && !verified; attempt++) {
      await setJobProgress(d.db, job.id, { stage: "verify", pct: 88 + Math.min(attempt, 10), attempt: attempt + 1 });
      verified = await step.do(`deploy_verify_${deploymentId}_${attempt}`, async () => verifyDeployment(d, uploaded.url, uploaded.siteId, uploaded.name, uploaded.providerDeploymentId));
      if (!verified) await step.sleep(`deploy_wait_${deploymentId}_${attempt}`, Math.min(10_000 * (attempt + 1), 90_000));
    }
    if (!verified) throw new FatalJobError("VERIFY_FAILED", "The deployment did not pass verification in time");
    await step.do(`deploy_promote_${deploymentId}`, async () => {
      await updateDeployment(d.db, deploymentId, ["verifying"], { status: "ready", completed_at: nowIso() });
      await setRevisionArtifactHash(d.db, dep.revision_id, uploaded.artifactHash);
      if (dep.environment === "demo") await promoteDemoRevision(d.db, dep.tenant_id, dep.project_id, dep.revision_id);
      await audit(d.db, { actorType: "service", tenantId: dep.tenant_id, action: dep.is_rollback ? "deployment.rollback" : "deployment.ready", targetType: "deployment", targetId: deploymentId, outcome: "success", detail: { provider: d.deployer.name } });
      return true;
    });
    return { deploymentId, url: uploaded.url, status: "ready", provider: d.deployer.name };
  } catch (e) {
    await step.do(`deploy_failed_${deploymentId}`, async () => {
      await updateDeployment(d.db, deploymentId, ["requested", "allocating", "uploading", "verifying"], {
        status: "failed", failure_class: e instanceof FatalJobError ? e.code : "PROVIDER", failure_message: (e instanceof Error ? e.message : "failed").slice(0, 300), completed_at: nowIso(),
      });
      return true;
    });
    throw e;
  }
}

async function verifyDeployment(d: Deps, url: string, siteId: string, project: string, providerDeploymentId: string): Promise<boolean> {
  if (d.deployer.name === "fixture") return true; // fixture deployments are verified by content tests, not network
  const status = await d.deployer.status(project, providerDeploymentId).catch(() => "unknown" as const);
  if (status === "failure") throw new FatalJobError("DEPLOY_FAILED", "Pages reported a failed deployment");
  if (status !== "active") return false;
  for (const ua of ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) SiteForgeVerify/1.0", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) SiteForgeVerify/1.0"]) {
    const res = await d.verifyFetch(url, { headers: { "user-agent": ua }, redirect: "follow" }).catch(() => null);
    if (!res || res.status !== 200) return false;
    const html = await res.text();
    if (!html.includes(`data-sf-site="${siteId}"`)) return false;
    if (!html.includes('name="viewport"') || !html.includes("noindex")) return false;
    if (!(res.headers.get("x-robots-tag") ?? "").includes("noindex")) return false;
  }
  return true;
}

function contentTypeFor(path: string): string {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return ({ html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", woff2: "font/woff2", txt: "text/plain; charset=utf-8", xml: "application/xml" } as Record<string, string>)[ext] ?? "application/octet-stream";
}

// ---------------------------------------------------------------------------------------------

async function runTranslate(d: Deps, step: Step, job: JobRow, input: { baseVersion: number; locale: string }) {
  const projectId = job.project_id!;
  const rev = await getRevisionByVersion(d.db, job.tenant_id, projectId, input.baseVersion);
  if (!rev) throw new FatalJobError("NOT_FOUND", "Base revision not found");
  const site = SiteSchema.parse(JSON.parse(rev.site_json));
  if (!site.locales.some((l) => l.code === input.locale) || input.locale === site.defaultLocale) throw new FatalJobError("VALIDATION_FAILED", "Locale is not a secondary locale of this site");
  const strings = extractStrings(site, site.defaultLocale);
  const translated = await tracked(d, step, job, `translate_${input.locale}`, () =>
    withBudget(d, job, `translate_${input.locale}`, d.text.estimateMaxCostMicros(JSON.stringify(strings).length, 16000) * Math.ceil(strings.length / 120), async (onCall) =>
      Object.fromEntries((await translateStrings(d.text, strings, site.defaultLocale, input.locale, job.id, onCall)).translated),
    ),
  );
  const applied = applyTranslations(site, site.defaultLocale, input.locale, new Map(Object.entries(translated)));
  const r = await tracked(d, step, job, "revision", async () => {
    const res = await appendRevision(d.db, { tenantId: job.tenant_id, projectId, baseVersion: input.baseVersion, site: applied.site, source: "translation", createdBy: `job:${job.id}`, parentRevisionId: rev.id });
    if (!res.ok) throw new FatalJobError("STALE_REVISION", `The site changed (now version ${res.headVersion}). Start the translation again.`);
    return { id: res.revision.id, version: res.revision.version };
  });
  return { revisionId: r.id, version: r.version, missing: applied.missing.length };
}

async function runAiEdit(d: Deps, step: Step, job: JobRow, input: { baseVersion: number; locale: string; request: string }) {
  const rev = await getRevisionByVersion(d.db, job.tenant_id, job.project_id!, input.baseVersion);
  if (!rev) throw new FatalJobError("NOT_FOUND", "Base revision not found");
  const site = SiteSchema.parse(JSON.parse(rev.site_json));
  const proposal = await tracked(d, step, job, "ai_edit", () =>
    withBudget(d, job, "ai_edit", d.text.estimateMaxCostMicros(rev.site_json.length, 8000), (onCall) => proposeEdit(d.text, site, input.locale, input.request, job.id, onCall)),
  );
  return { baseVersion: input.baseVersion, locale: input.locale, proposal, source: d.text.name };
}

export type { StructuredResult };
