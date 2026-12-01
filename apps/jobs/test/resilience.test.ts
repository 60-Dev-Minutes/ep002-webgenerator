import { env, createScheduledController, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { QUESTIONNAIRES } from "@siteforge/testing";
import { FixtureDeployer, ProviderError, type TextProvider } from "@siteforge/providers";
import { FixtureTextProvider } from "@siteforge/generation";
import { ensurePersonalTenant, createProject, snapshotQuestionnaire, createJob, getJob, setFlag, newId, nowIso, first, all, type TenantCtx } from "@siteforge/db";
import worker, { buildDeps } from "../src/index.js";
import { runJob, FatalJobError, type Step } from "../src/pipeline.js";

/** Mimics Workflows: successful steps are checkpointed (never re-run); failing steps retry up to 3 times unless fatal. */
function workflowStep(): Step & { runs: Map<string, number> } {
  const done = new Map<string, unknown>();
  const runs = new Map<string, number>();
  return {
    runs,
    async do<T>(name: string, fn: () => Promise<T>) {
      if (done.has(name)) return done.get(name) as T;
      for (let attempt = 1; ; attempt++) {
        runs.set(name, (runs.get(name) ?? 0) + 1);
        try {
          const r = await fn();
          done.set(name, r);
          return r;
        } catch (e) {
          if (e instanceof FatalJobError || attempt >= 3) throw e;
        }
      }
    },
    async sleep() {},
  };
}

/** Provider that times out N times on one stage, then works. */
class FlakyProvider implements TextProvider {
  readonly name = "fixture" as const;
  calls = 0;
  constructor(private readonly inner: TextProvider, private readonly stage: string, private failures: number) {}
  estimateMaxCostMicros() { return 0; }
  async generateStructured<W extends import("zod").ZodType>(req: import("@siteforge/providers").StructuredRequest<W>) {
    this.calls++;
    if (req.stage === this.stage && this.failures > 0) { this.failures--; throw new ProviderError("timeout", "simulated provider timeout", true); }
    return this.inner.generateStructured(req);
  }
}

async function tenant(): Promise<TenantCtx> {
  const id = newId("usr");
  const now = nowIso();
  await env.DB.prepare(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?,?,?,1,?,?)`).bind(id, "R", `${id}@example.test`, now, now).run();
  const tenantId = await ensurePersonalTenant(env.DB, id, "R", "local");
  await setFlag(env.DB, "ai_generation", true, "t", "t");
  await setFlag(env.DB, "deployments", true, "t", "t");
  return { db: env.DB, tenantId, userId: id, requestId: "t" };
}

describe("A15: transient failures resume without repeating side effects", () => {
  it("content times out twice, the step retries; completed steps and side effects are not repeated", async () => {
    const ctx = await tenant();
    const project = await createProject(ctx, "Resilient", null);
    const snap = await snapshotQuestionnaire(ctx, project.id, 1, QUESTIONNAIRES.landscaping);
    const limits = { perTenant: 1, global: 50 };
    const c = await createJob(env.DB, limits, { tenantId: ctx.tenantId, projectId: project.id, kind: "concepts", idempotencyKey: "c", input: { snapshotId: snap.id, batchId: newId("bat") }, createdBy: ctx.userId });
    if (c.outcome !== "created") throw new Error();
    await runJob({ ...buildDeps(env), text: new FixtureTextProvider() }, workflowStep(), c.job.id);
    const concept = await first<{ id: string }>(env.DB, "SELECT id FROM concepts WHERE project_id = ? AND ordinal = 1", project.id);
    const b = await createJob(env.DB, limits, { tenantId: ctx.tenantId, projectId: project.id, kind: "build", idempotencyKey: "b", input: { conceptId: concept!.id, snapshotId: snap.id }, createdBy: ctx.userId });
    if (b.outcome !== "created") throw new Error();
    const flaky = new FlakyProvider(new FixtureTextProvider(), "content", 2);
    const deployer = new FixtureDeployer();
    const step = workflowStep();
    await runJob({ ...buildDeps(env), text: flaky, deployer }, step, b.job.id);
    expect((await getJob(env.DB, ctx.tenantId, b.job.id))!.status).toBe("succeeded");
    expect(step.runs.get("content")).toBe(3); // 2 timeouts + 1 success
    const contentStep = await first<{ attempts: number; status: string }>(env.DB, "SELECT attempts, status FROM job_steps WHERE job_id = ? AND step = 'content'", b.job.id);
    expect(contentStep).toMatchObject({ attempts: 3, status: "succeeded" });
    // Every other side-effecting step ran exactly once
    for (const s of ["site_assets", "revision", "brand_kit", "deploy_intent"]) expect(step.runs.get(s), s).toBe(1);
    expect(await all(env.DB, "SELECT id FROM site_revisions WHERE project_id = ?", project.id)).toHaveLength(1);
    expect(await all(env.DB, "SELECT id FROM deployments WHERE project_id = ?", project.id)).toHaveLength(1);
    expect(deployer.deployments.size).toBe(1);
    expect(await all(env.DB, "SELECT id FROM concepts WHERE project_id = ?", project.id)).toHaveLength(3); // concepts not regenerated
  });

  it("re-running a finished job (e.g. duplicate dispatch) changes nothing", async () => {
    const ctx = await tenant();
    const project = await createProject(ctx, "Twice", null);
    const snap = await snapshotQuestionnaire(ctx, project.id, 1, QUESTIONNAIRES.accounting);
    const c = await createJob(env.DB, { perTenant: 1, global: 50 }, { tenantId: ctx.tenantId, projectId: project.id, kind: "concepts", idempotencyKey: "c", input: { snapshotId: snap.id, batchId: newId("bat") }, createdBy: ctx.userId });
    if (c.outcome !== "created") throw new Error();
    await runJob({ ...buildDeps(env), text: new FixtureTextProvider() }, workflowStep(), c.job.id);
    await runJob({ ...buildDeps(env), text: new FixtureTextProvider() }, workflowStep(), c.job.id);
    expect(await all(env.DB, "SELECT id FROM concepts WHERE project_id = ?", project.id)).toHaveLength(3);
  });
});

describe("A16: preview expiry cleanup", () => {
  it("archives expired demo projects and deletes their preview hosting; never touches live or unexpired ones", async () => {
    const ctx = await tenant();
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const expired = await createProject(ctx, "Expired", past);
    const fresh = await createProject(ctx, "Fresh", future);
    const live = await createProject(ctx, "Live", past);
    await env.DB.prepare("UPDATE projects SET status = 'live', active_live_revision_id = 'rev_x' WHERE id = ?").bind(live.id).run();
    for (const [p, envName] of [[expired.id, "demo"], [fresh.id, "demo"], [live.id, "live"]] as const)
      await env.DB.prepare("INSERT INTO pages_projects (name, tenant_id, project_id, environment, status, created_at) VALUES (?,?,?,?, 'active', ?)").bind(`sf-test-${p.slice(-8).toLowerCase()}-${envName}`, ctx.tenantId, p, envName, nowIso()).run();
    const ectx = createExecutionContext();
    await worker.scheduled!(createScheduledController({ cron: "*/5 * * * *", scheduledTime: Date.now() }), env, ectx);
    await waitOnExecutionContext(ectx);
    const status = async (id: string) => (await first<{ status: string }>(env.DB, "SELECT status FROM projects WHERE id = ?", id))!.status;
    expect(await status(expired.id)).toBe("archived");
    expect(await status(fresh.id)).toBe("draft");
    expect(await status(live.id)).toBe("live");
    const pages = await all<{ project_id: string; status: string }>(env.DB, "SELECT project_id, status FROM pages_projects WHERE tenant_id = ?", ctx.tenantId);
    expect(pages.find((p) => p.project_id === expired.id)!.status).toBe("deleted");
    expect(pages.find((p) => p.project_id === fresh.id)!.status).toBe("active");
    expect(pages.find((p) => p.project_id === live.id)!.status).toBe("active");
    const audit = await first<{ n: number }>(env.DB, "SELECT COUNT(*) AS n FROM audit_events WHERE action = 'project.preview_expired' AND target_id = ?", expired.id);
    expect(audit!.n).toBe(1);
  });
});
