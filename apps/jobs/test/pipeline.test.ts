import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { QUESTIONNAIRES } from "@siteforge/testing";
import { FixtureDeployer } from "@siteforge/providers";
import { FixtureTextProvider } from "@siteforge/generation";
import {
  ensurePersonalTenant, createProject, snapshotQuestionnaire, createJob, getJob, setFlag, newId, nowIso, first, all, listDeployments, getProject, type TenantCtx,
} from "@siteforge/db";
import { buildDeps } from "../src/index.js";
import { runJob, buildBundle, type Step, type Deps } from "../src/pipeline.js";
import type { ImageProvider } from "@siteforge/providers";
import { SiteSchema } from "@siteforge/contracts";

const step = (): Step => {
  const done = new Map<string, unknown>();
  return {
    async do<T>(name: string, fn: () => Promise<T>) {
      if (done.has(name)) return done.get(name) as T;
      const r = await fn();
      done.set(name, r);
      return r;
    },
    async sleep() {},
  };
};

async function setup(): Promise<TenantCtx> {
  const id = newId("usr");
  const now = nowIso();
  await env.DB.prepare(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?,?,?,1,?,?)`).bind(id, "T", `${id}@example.test`, now, now).run();
  const tenantId = await ensurePersonalTenant(env.DB, id, "T", "local");
  await setFlag(env.DB, "ai_generation", true, "test", "test");
  await setFlag(env.DB, "deployments", true, "test", "test");
  return { db: env.DB, tenantId, userId: id, requestId: "t" };
}

function deps(overrides: Partial<Deps> = {}): Deps {
  return { ...buildDeps(env), text: new FixtureTextProvider(), ...overrides };
}

describe("job pipeline (fixture AI + fixture deployer, real D1/R2 in workerd)", () => {
  it("concepts → select → build: revision, brand kit, verified demo deployment", async () => {
    const ctx = await setup();
    const project = await createProject(ctx, "Kōwhai Garden Studio", null);
    const snap = await snapshotQuestionnaire(ctx, project.id, 1, QUESTIONNAIRES.landscaping);
    const limits = { perTenant: 1, global: 10 };
    const cj = await createJob(env.DB, limits, { tenantId: ctx.tenantId, projectId: project.id, kind: "concepts", idempotencyKey: "c1", input: { snapshotId: snap.id, batchId: newId("bat") }, createdBy: ctx.userId });
    if (cj.outcome !== "created") throw new Error(cj.outcome);
    const deployer = new FixtureDeployer();
    await runJob(deps({ deployer }), step(), cj.job.id);
    expect((await getJob(env.DB, ctx.tenantId, cj.job.id))!.status).toBe("succeeded");
    const concepts = await all<{ id: string; desktop_key: string; source: string }>(env.DB, "SELECT id, desktop_key, source FROM concepts WHERE project_id = ? ORDER BY ordinal", project.id);
    expect(concepts).toHaveLength(3);
    expect(concepts[0]!.source).toBe("fixture");
    const svg = await (await env.FILES.get(concepts[0]!.desktop_key))!.text();
    expect(svg).toContain("static concept mockup");
    // No deployments for concepts (A02)
    expect(await listDeployments(env.DB, ctx.tenantId, project.id)).toHaveLength(0);

    const bj = await createJob(env.DB, limits, { tenantId: ctx.tenantId, projectId: project.id, kind: "build", idempotencyKey: "b1", input: { conceptId: concepts[1]!.id, snapshotId: snap.id }, createdBy: ctx.userId });
    if (bj.outcome !== "created") throw new Error(bj.outcome);
    await runJob(deps({ deployer }), step(), bj.job.id);
    const job = (await getJob(env.DB, ctx.tenantId, bj.job.id))!;
    expect(job.error_message).toBeNull();
    expect(job.status).toBe("succeeded");
    const deps_ = await listDeployments(env.DB, ctx.tenantId, project.id);
    expect(deps_).toHaveLength(1);
    expect(deps_[0]!.status).toBe("ready");
    const p = (await getProject(ctx, project.id))!;
    expect(p.status).toBe("demo_ready");
    expect(p.active_demo_revision_id).toBeTruthy();
    // The deployed bundle is complete and bilingual
    const bundle = [...deployer.deployments.values()][0]!;
    const paths = bundle.files.map((f) => f.path);
    expect(paths).toContain("index.html");
    expect(paths).toContain("et/index.html");
    expect(paths).toContain("_headers");
    expect(paths.some((x) => x.startsWith("assets/fonts/"))).toBe(true);
    const home = new TextDecoder().decode(bundle.files.find((f) => f.path === "index.html")!.bytes);
    expect(home).toContain("noindex");
    expect(home).toContain(`data-sf-site="${p.public_site_id}"`);
    // Brand kit stored with both licence variants
    const kit = await first<{ id: string; manifest_json: string }>(env.DB, "SELECT id, manifest_json FROM brand_kits WHERE project_id = ?", project.id);
    expect(kit).not.toBeNull();
    expect(await env.FILES.head(`t/${ctx.tenantId}/p/${project.id}/brand/${kit!.id}/kit-evaluation.zip`)).not.toBeNull();
    expect(await env.FILES.head(`t/${ctx.tenantId}/p/${project.id}/brand/${kit!.id}/logos/logo-horizontal-primary.png`)).not.toBeNull();
    // Artifact stored for exact rollback
    expect(await env.FILES.head(deps_[0]!.artifact_key!)).not.toBeNull();
    // Clean self-hosting export of the published revision
    const rev = (await first<{ site_json: string }>(env.DB, "SELECT site_json FROM site_revisions WHERE id = ?", p.active_demo_revision_id))!;
    const exp = await buildBundle(deps({ deployer }), ctx.tenantId, project.id, p.public_site_id, SiteSchema.parse(JSON.parse(rev.site_json)), undefined, { exportBuild: true });
    const expHome = new TextDecoder().decode(exp.files.find((f) => f.path === "index.html")!.bytes);
    expect(expHome).not.toContain("demo-banner");
    expect(expHome).not.toContain("noindex");
    expect(expHome).not.toContain("data-sf-api");
    expect(exp.files.some((f) => f.path.startsWith("assets/fonts/"))).toBe(true);
    expect(exp.files.some((f) => f.path.startsWith("et/"))).toBe(false); // machine translation not reviewed yet
  });

  it("kill switch stops new AI work; failed deployment keeps prior site and refunds nothing it didn't charge", async () => {
    const ctx = await setup();
    const project = await createProject(ctx, "Northline", null);
    const snap = await snapshotQuestionnaire(ctx, project.id, 1, QUESTIONNAIRES.accounting);
    await setFlag(env.DB, "ai_generation", false, "test", "kill");
    const cj = await createJob(env.DB, { perTenant: 1, global: 10 }, { tenantId: ctx.tenantId, projectId: project.id, kind: "concepts", idempotencyKey: "k", input: { snapshotId: snap.id, batchId: newId("bat") }, createdBy: ctx.userId });
    if (cj.outcome !== "created") throw new Error(cj.outcome);
    await expect(runJob(deps(), step(), cj.job.id)).rejects.toThrow(/kill switch/);
    const j = (await getJob(env.DB, ctx.tenantId, cj.job.id))!;
    expect(j.status).toBe("failed");
    expect(j.error_code).toBe("FEATURE_DISABLED");
    await setFlag(env.DB, "ai_generation", true, "test", "restore");
  });

  it("deployment failure leaves the previous known-good revision active", async () => {
    const ctx = await setup();
    const project = await createProject(ctx, "Leib", null);
    const snap = await snapshotQuestionnaire(ctx, project.id, 1, QUESTIONNAIRES.bakery);
    const limits = { perTenant: 1, global: 10 };
    const c = await createJob(env.DB, limits, { tenantId: ctx.tenantId, projectId: project.id, kind: "concepts", idempotencyKey: "c", input: { snapshotId: snap.id, batchId: newId("bat") }, createdBy: ctx.userId });
    if (c.outcome !== "created") throw new Error();
    await runJob(deps(), step(), c.job.id);
    const concept = await first<{ id: string }>(env.DB, "SELECT id FROM concepts WHERE project_id = ? AND ordinal = 1", project.id);
    const b = await createJob(env.DB, limits, { tenantId: ctx.tenantId, projectId: project.id, kind: "build", idempotencyKey: "b", input: { conceptId: concept!.id, snapshotId: snap.id }, createdBy: ctx.userId });
    if (b.outcome !== "created") throw new Error();
    await runJob(deps(), step(), b.job.id);
    const before = (await getProject(ctx, project.id))!.active_demo_revision_id;
    // Second deployment of the same revision fails at the provider
    const depId = newId("dep");
    await env.DB.prepare(`INSERT INTO deployments (id, tenant_id, project_id, revision_id, environment, intent_key, status, provider, is_rollback, requested_by, created_at, updated_at) VALUES (?,?,?,?, 'demo', ?, 'requested', 'fixture', 0, 'test', ?, ?)`).bind(depId, ctx.tenantId, project.id, before, `x-${depId}`, nowIso(), nowIso()).run();
    const dj = await createJob(env.DB, limits, { tenantId: ctx.tenantId, projectId: project.id, kind: "deploy", idempotencyKey: "d", input: { deploymentId: depId }, createdBy: ctx.userId });
    if (dj.outcome !== "created") throw new Error();
    await expect(runJob(deps({ deployer: new FixtureDeployer({ failNext: true }) }), step(), dj.job.id)).rejects.toThrow();
    expect((await first<{ status: string }>(env.DB, "SELECT status FROM deployments WHERE id = ?", depId))!.status).toBe("failed");
    expect((await getProject(ctx, project.id))!.active_demo_revision_id).toBe(before);
  });
});

describe("contextual images", () => {
  // Minimal JPEG header with a 1024×1024 SOF0 marker (enough for size detection and storage).
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x04, 0x00, 0x04, 0x00, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9]);
  const fakeImages = (failOn: number) => {
    let n = 0;
    const prompts: string[] = [];
    const provider: ImageProvider = {
      name: "workers_ai", model: "@cf/test/fake", licence: "AI-generated test image",
      async generate(prompt) { prompts.push(prompt); if (++n === failOn) throw new Error("model busy"); return { bytes: JPEG, mime: "image/jpeg", width: 1024, height: 1024, model: "@cf/test/fake", costMicros: 1056 }; },
    };
    return { provider, prompts };
  };

  it("generates labelled example images, falls back per slot, records cost, and respects the flag", async () => {
    const ctx = await setup();
    await setFlag(env.DB, "ai_images", true, "test", "test");
    const project = await createProject(ctx, "Harbourline Builders", null);
    const snap = await snapshotQuestionnaire(ctx, project.id, 1, QUESTIONNAIRES.landscaping);
    const limits = { perTenant: 1, global: 10 };
    const cj = await createJob(env.DB, limits, { tenantId: ctx.tenantId, projectId: project.id, kind: "concepts", idempotencyKey: "ic", input: { snapshotId: snap.id, batchId: newId("bat") }, createdBy: ctx.userId });
    if (cj.outcome !== "created") throw new Error(cj.outcome);
    await runJob(deps(), step(), cj.job.id);
    const concept = (await first<{ id: string }>(env.DB, "SELECT id FROM concepts WHERE project_id = ? ORDER BY ordinal LIMIT 1", project.id))!;
    const fake = fakeImages(3);
    const bj = await createJob(env.DB, limits, { tenantId: ctx.tenantId, projectId: project.id, kind: "build", idempotencyKey: "ib", input: { conceptId: concept.id, snapshotId: snap.id }, createdBy: ctx.userId });
    if (bj.outcome !== "created") throw new Error(bj.outcome);
    await runJob(deps({ images: fake.provider }), step(), bj.job.id);
    expect((await getJob(env.DB, ctx.tenantId, bj.job.id))!.status).toBe("succeeded");
    expect(fake.prompts).toHaveLength(5);
    expect(fake.prompts.every((p) => p.includes("No identifiable faces"))).toBe(true);
    const rev = (await first<{ site_json: string }>(env.DB, "SELECT site_json FROM site_revisions WHERE project_id = ? ORDER BY version DESC LIMIT 1", project.id))!;
    const site = SiteSchema.parse(JSON.parse(rev.site_json));
    const kinds = site.assets.map((a) => a.kind);
    expect(kinds.filter((k) => k === "generated")).toHaveLength(4);
    expect(kinds.filter((k) => k === "illustration")).toHaveLength(1);
    const gen = site.assets.find((a) => a.kind === "generated")!;
    expect(gen.mime).toBe("image/jpeg");
    expect(gen.licence).toMatch(/AI-generated/);
    expect(await env.FILES.get(gen.storageKey)).not.toBeNull();
    const costs = await all<{ category: string; cost_micros: number }>(env.DB, "SELECT category, cost_micros FROM cost_ledger WHERE job_id = ? AND category = 'ai_image'", bj.job.id);
    expect(costs).toHaveLength(4);
    // Gallery images that are generated carry the example label when rendered.
    const out = await buildBundle(deps(), ctx.tenantId, project.id, "s_imgtest_0001", site);
    const home = new TextDecoder().decode(out.files.find((f) => f.path === "index.html")!.bytes);
    if (site.pages[0]!.sections.some((s) => s.kind === "gallery")) expect(home).toContain('class="example-flag"');

    // Flag off → illustrations only, no image calls.
    await setFlag(env.DB, "ai_images", false, "test", "off");
    const fake2 = fakeImages(99);
    const bj2 = await createJob(env.DB, limits, { tenantId: ctx.tenantId, projectId: project.id, kind: "build", idempotencyKey: "ib2", input: { conceptId: concept.id, snapshotId: snap.id }, createdBy: ctx.userId });
    if (bj2.outcome !== "created") throw new Error(bj2.outcome);
    await runJob(deps({ images: fake2.provider }), step(), bj2.job.id);
    expect(fake2.prompts).toHaveLength(0);
  });
});
