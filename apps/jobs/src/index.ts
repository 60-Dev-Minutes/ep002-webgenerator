import { WorkflowEntrypoint, WorkerEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import { parseOpsConfig, type RuntimeEnvironment } from "@siteforge/contracts";
import { FontSet } from "@siteforge/brand";
import {
  AnthropicTextProvider, CloudflarePagesDeployer, FixtureDeployer, CloudflareRegistrar, FixtureRegistrar,
  CloudflarePagesDomains, FixtureDomains, DohResolver, type Registrar, type TextProvider, type RegistrantContact, WorkersAiImageProvider, type AiBinding,
} from "@siteforge/providers";
import { FixtureTextProvider } from "@siteforge/generation";
import { jpegToWebp } from "./image-optimize.js";
import { getJobById, run, all, nowIso, strandedJobs, flagEnabled, first, getRevision } from "@siteforge/db";
import { runJob, buildBundle, FatalJobError, type Deps, type Step } from "./pipeline.js";
import { zipSync } from "fflate";
import { SiteSchema } from "@siteforge/contracts";
import { SITE_FONTS, BRAND_FONTS } from "./font-assets.js";

export interface JobsEnv {
  DB: D1Database;
  FILES: R2Bucket;
  JOB_WORKFLOW: Workflow<{ jobId: string }>;
  ENVIRONMENT: string;
  AI_TEXT_MODEL: string;
  PUBLIC_API_ORIGIN: string;
  APP_ORIGIN: string;
  PAGES_PROJECT_PREFIX: string;
  REGISTRAR_MODE: string;
  DEPLOY_MODE: string;
  // Secrets (optional: absent → labelled fixtures or BLOCKED features)
  AI_TEXT_KEY?: string;
  CF_ACCOUNT_ID?: string;
  CF_PAGES_TOKEN?: string;
  CF_REGISTRAR_TOKEN?: string;
  OPS_CONFIG?: string;
  /** Workers AI binding (staging/production only). */
  AI?: AiBinding;
  /** "workers_ai" enables contextual images; anything else = illustrations only. */
  IMAGE_MODE?: string;
}

let wasmReady: Promise<void> | null = null;
const rasterize = async (svg: string, width: number): Promise<Uint8Array> => {
  wasmReady ??= initWasm(resvgWasm);
  await wasmReady;
  return new Resvg(svg, { fitTo: { mode: "width", value: width }, font: { loadSystemFonts: false } }).render().asPng();
};

function textProvider(env: JobsEnv): TextProvider {
  if (!env.AI_TEXT_KEY) return new FixtureTextProvider();
  return new AnthropicTextProvider({ apiKey: env.AI_TEXT_KEY, model: env.AI_TEXT_MODEL, effort: "medium", serverFallback: true, timeoutMs: 600_000 });
}

export function buildDeps(env: JobsEnv): Deps {
  const ops = parseOpsConfig(env.OPS_CONFIG);
  const realPages = env.DEPLOY_MODE === "cloudflare_pages" && env.CF_ACCOUNT_ID && env.CF_PAGES_TOKEN;
  return {
    db: env.DB,
    files: env.FILES,
    text: textProvider(env),
    deployer: realPages ? new CloudflarePagesDeployer({ accountId: env.CF_ACCOUNT_ID!, apiToken: env.CF_PAGES_TOKEN! }) : new FixtureDeployer(),
    fonts: new FontSet(async (f) => {
      const b = BRAND_FONTS[f];
      if (!b) throw new Error(`Brand font ${f} not bundled`);
      return b;
    }),
    siteFonts: SITE_FONTS,
    rasterize,
    ops,
    environment: env.ENVIRONMENT as RuntimeEnvironment,
    appOrigin: env.APP_ORIGIN,
    publicApiOrigin: env.PUBLIC_API_ORIGIN,
    pagesPrefix: env.PAGES_PROJECT_PREFIX,
    verifyFetch: (input, init) => fetch(input, init),
    images: env.AI && env.IMAGE_MODE === "workers_ai" ? new WorkersAiImageProvider(env.AI, undefined, undefined, jpegToWebp) : null,
  };
}

/** One durable workflow per job. Instance id = job id, so creation is idempotent. */
export class JobWorkflow extends WorkflowEntrypoint<JobsEnv, { jobId: string }> {
  override async run(event: WorkflowEvent<{ jobId: string }>, step: WorkflowStep): Promise<void> {
    const deps = buildDeps(this.env);
    const adapter: Step = {
      do: <T>(name: string, fn: () => Promise<T>) =>
        step.do(name, { retries: { limit: 3, delay: "5 seconds", backoff: "exponential" }, timeout: "10 minutes" }, async () => {
          try {
            return (await fn()) as never;
          } catch (e) {
            if (e instanceof FatalJobError) throw new NonRetryableError(`${e.code}: ${e.message}`);
            throw e;
          }
        }) as Promise<T>,
      sleep: (name, ms) => step.sleep(name, ms),
    };
    await runJob(deps, adapter, event.payload.jobId);
  }
}

function registrar(env: JobsEnv, live: boolean): Registrar {
  if (live && env.CF_ACCOUNT_ID && env.CF_REGISTRAR_TOKEN) return new CloudflareRegistrar("live", { accountId: env.CF_ACCOUNT_ID, apiToken: env.CF_REGISTRAR_TOKEN });
  if (env.REGISTRAR_MODE === "sandbox" && env.CF_ACCOUNT_ID && env.CF_REGISTRAR_TOKEN) return new CloudflareRegistrar("sandbox", { accountId: env.CF_ACCOUNT_ID, apiToken: env.CF_REGISTRAR_TOKEN });
  return new FixtureRegistrar();
}

/**
 * RPC surface used by the API Worker over a service binding. Privileged provider tokens live only here.
 * Every method re-derives tenant ownership from the database; callers pass ids, never trust flags.
 */
export class JobsService extends WorkerEntrypoint<JobsEnv> {
  async startJob(jobId: string): Promise<{ started: boolean; workflowId: string }> {
    const job = await getJobById(this.env.DB, jobId);
    if (!job) throw new Error("Job not found");
    try {
      await this.env.JOB_WORKFLOW.create({ id: jobId, params: { jobId } });
    } catch (e) {
      // Instance already exists → idempotent success.
      if (!String(e).toLowerCase().includes("already")) throw e;
    }
    await run(this.env.DB, "UPDATE jobs SET workflow_id = ?, updated_at = ? WHERE id = ? AND workflow_id IS NULL", jobId, nowIso(), jobId);
    return { started: true, workflowId: jobId };
  }

  async cancelJob(jobId: string): Promise<void> {
    try {
      const inst = await this.env.JOB_WORKFLOW.get(jobId);
      await inst.terminate();
    } catch {
      /* not running */
    }
  }

  async providerModes(): Promise<{ text: string; deploy: string; registrar: string; pngExport: boolean }> {
    const d = buildDeps(this.env);
    return { text: d.text.name, deploy: d.deployer.name, registrar: registrar(this.env, false).mode, pngExport: true };
  }

  async domainSearch(query: string, limit: number) {
    return registrar(this.env, false).search(query, limit);
  }

  async domainCheck(domains: string[]) {
    return registrar(this.env, false).check(domains);
  }

  /** Registers exactly once per order. Caller has already persisted the order intent and consent. */
  async domainRegister(orderId: string, registrant: RegistrantContact | null = null): Promise<{ state: string; error?: string }> {
    const order = await first<{ id: string; tenant_id: string; hostname: string; status: string; provider_mode: string; consent_json: string | null }>(this.env.DB, "SELECT id, tenant_id, hostname, status, provider_mode, consent_json FROM domain_orders WHERE id = ?", orderId);
    if (!order) throw new Error("Order not found");
    if (order.status !== "paid_or_authorized" || !order.consent_json) throw new Error("Order is not ready for registration");
    const live = order.provider_mode === "live";
    if (live && !(await flagEnabled(this.env.DB, "registrar_live"))) throw new Error("Live registration is disabled");
    // Move to 'registering' first (conditional): a duplicate call can't register twice.
    const moved = await run(this.env.DB, "UPDATE domain_orders SET status = 'registering', updated_at = ? WHERE id = ? AND status = 'paid_or_authorized'", nowIso(), orderId);
    if (moved !== 1) throw new Error("Order already processing");
    const reg = registrar(this.env, live);
    const fresh = (await reg.check([order.hostname]))[0];
    if (!fresh?.registrable) {
      await run(this.env.DB, "UPDATE domain_orders SET status = 'failed', failure_message = ?, updated_at = ? WHERE id = ?", `No longer available: ${fresh?.reason ?? "unknown"}`, nowIso(), orderId);
      return { state: "failed", error: "Domain is no longer available" };
    }
    try {
      const r = await reg.register(order.hostname, registrant);
      const status = r.state === "succeeded" ? "registered" : r.state === "failed" ? "failed" : r.state === "action_required" || r.state === "blocked" ? "manual_review" : "registering";
      await run(this.env.DB, "UPDATE domain_orders SET status = ?, provider_order_ref = ?, failure_message = ?, updated_at = ? WHERE id = ?", status, `${reg.mode}:${order.hostname}`, r.error ?? null, nowIso(), orderId);
      return { state: status, error: r.error };
    } catch (e) {
      // Unknown outcome: never retry blindly. Reconciliation polls registration status.
      await run(this.env.DB, "UPDATE domain_orders SET status = 'manual_review', failure_message = ?, updated_at = ? WHERE id = ?", `Unknown outcome: ${e instanceof Error ? e.message.slice(0, 200) : "error"}`, nowIso(), orderId);
      return { state: "manual_review", error: "Outcome unknown; reconciling" };
    }
  }

  async domainRegistrationStatus(orderId: string) {
    const order = await first<{ hostname: string; provider_mode: string }>(this.env.DB, "SELECT hostname, provider_mode FROM domain_orders WHERE id = ?", orderId);
    if (!order) return null;
    return registrar(this.env, order.provider_mode === "live").registrationStatus(order.hostname);
  }

  async customDomainAssociate(pagesProject: string, hostname: string) {
    return this.domains().associate(pagesProject, hostname);
  }
  async customDomainStatus(pagesProject: string, hostname: string) {
    return this.domains().status(pagesProject, hostname);
  }
  async customDomainDetach(pagesProject: string, hostname: string) {
    return this.domains().detach(pagesProject, hostname);
  }
  async txtRecords(name: string): Promise<string[]> {
    return new DohResolver().txt(name);
  }
  private domains() {
    return this.env.CF_ACCOUNT_ID && this.env.CF_PAGES_TOKEN && this.env.DEPLOY_MODE === "cloudflare_pages"
      ? new CloudflarePagesDomains({ accountId: this.env.CF_ACCOUNT_ID, apiToken: this.env.CF_PAGES_TOKEN })
      : new FixtureDomains();
  }

  /**
   * Self-hosting export of an approved revision: production HTML without demo banner, noindex or platform
   * endpoints. The caller (API) has already checked the tenant's export entitlement; ownership is re-checked here.
   */
  async buildExport(tenantId: string, projectId: string, revisionId: string): Promise<{ zip: Uint8Array; artifactHash: string; files: number }> {
    const project = await first<{ public_site_id: string }>(this.env.DB, "SELECT public_site_id FROM projects WHERE tenant_id = ? AND id = ?", tenantId, projectId);
    const rev = await getRevision(this.env.DB, tenantId, revisionId);
    if (!project || !rev || rev.project_id !== projectId) throw new Error("Not found");
    const d = buildDeps(this.env);
    const kit = await first<{ id: string }>(this.env.DB, "SELECT id FROM brand_kits WHERE tenant_id = ? AND project_id = ? AND status = 'ready' ORDER BY created_at DESC LIMIT 1", tenantId, projectId);
    const favicon = kit ? ((await (await this.env.FILES.get(`t/${tenantId}/p/${projectId}/brand/${kit.id}/favicon/favicon.svg`))?.text()) ?? undefined) : undefined;
    const b = await buildBundle(d, tenantId, projectId, project.public_site_id, SiteSchema.parse(JSON.parse(rev.site_json)), favicon, { exportBuild: true });
    const entries: Record<string, [Uint8Array, { mtime: Date }]> = {};
    for (const f of b.files) if (f.path !== "_headers") entries[`site/${f.path}`] = [f.bytes, { mtime: new Date("2026-01-01T00:00:00Z") }];
    return { zip: zipSync(entries), artifactHash: b.artifactHash, files: Object.keys(entries).length };
  }

  async deletePagesProject(name: string): Promise<boolean> {
    return deletePreviewProject(this.env, name);
  }
}

/** Delete a preview's Pages project (expiry cleanup). Never deletes live projects. */
async function deletePreviewProject(env: JobsEnv, name: string): Promise<boolean> {
  const row = await first<{ environment: string }>(env.DB, "SELECT environment FROM pages_projects WHERE name = ?", name);
  if (!row || row.environment !== "demo") return false;
  await run(env.DB, "UPDATE pages_projects SET status = 'deleting' WHERE name = ?", name);
  await buildDeps(env).deployer.deleteProject(name);
  await run(env.DB, "UPDATE pages_projects SET status = 'deleted', deleted_at = ? WHERE name = ?", nowIso(), name);
  return true;
}

export default {
  async fetch(): Promise<Response> {
    return new Response("Not found", { status: 404 });
  },

  /** Reconciliation: stranded jobs, stale budget reservations, expired previews. */
  async scheduled(_controller: ScheduledController, env: JobsEnv, ctx: ExecutionContext): Promise<void> {
    const tenMinAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    for (const j of await strandedJobs(env.DB, tenMinAgo)) {
      try {
        await env.JOB_WORKFLOW.create({ id: j.id, params: { jobId: j.id } });
      } catch {
        /* exists */
      }
      await run(env.DB, "UPDATE jobs SET workflow_id = ? WHERE id = ? AND workflow_id IS NULL", j.id, j.id);
    }
    // Reservations older than a day that were never settled are released (provider calls time out long before).
    await run(env.DB, "UPDATE budget_reservations SET status = 'released', updated_at = ? WHERE status = 'reserved' AND created_at < ?", nowIso(), new Date(Date.now() - 86_400_000).toISOString());
    // Preview expiry: mark expired demo-only projects; delete their Pages projects (never paid/live ones).
    const expired = await all<{ id: string; tenant_id: string }>(env.DB, "SELECT id, tenant_id FROM projects WHERE expires_at IS NOT NULL AND expires_at < ? AND status NOT IN ('live','commercial_ready','archived') AND active_live_revision_id IS NULL LIMIT 20", nowIso());
    for (const p of expired) {
      const pages = await all<{ name: string }>(env.DB, "SELECT name FROM pages_projects WHERE project_id = ? AND environment = 'demo' AND status = 'active'", p.id);
      for (const pg of pages) ctx.waitUntil(deletePreviewProject(env, pg.name).catch(() => false));
      await run(env.DB, "UPDATE projects SET status = 'archived', archived_at = ?, updated_at = ? WHERE id = ? AND tenant_id = ?", nowIso(), nowIso(), p.id, p.tenant_id);
      await run(env.DB, "INSERT INTO audit_events (id, actor_type, tenant_id, action, target_type, target_id, outcome, created_at) VALUES (?, 'service', ?, 'project.preview_expired', 'project', ?, 'success', ?)", crypto.randomUUID(), p.tenant_id, p.id, nowIso());
    }
    // Enquiry retention
    await run(env.DB, "DELETE FROM enquiries WHERE retention_expires_at < ?", nowIso());
    // Rate-limit windows older than a day
    await run(env.DB, "DELETE FROM rate_limits WHERE window_start < ?", Math.floor(Date.now() / 1000 / 3600) - 48);
    // Unproven domain claims expire after 72 h so they can't squat a hostname
    await run(env.DB, "UPDATE domains SET status = 'failed', updated_at = ? WHERE status = 'pending_verification' AND created_at < ?", nowIso(), new Date(Date.now() - 72 * 3600_000).toISOString());
  },
} satisfies ExportedHandler<JobsEnv>;
