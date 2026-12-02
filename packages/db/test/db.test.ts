import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import {
  ensurePersonalTenant, createProject, getProject, listProjects, applyCredit, creditBalance, reserveBudget, releaseBudget,
  createJob, setJobProgress, appendRevision, saveDraft, resolveEntitlements, newId, nowIso, type TenantCtx,
} from "../src/index.js";
import { fixtureSite } from "@siteforge/testing";

async function user(name: string): Promise<TenantCtx> {
  const id = newId("usr");
  const now = nowIso();
  await env.DB.prepare(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?,?,?,1,?,?)`).bind(id, name, `${id}@example.test`, now, now).run();
  const tenantId = await ensurePersonalTenant(env.DB, id, name, "local");
  return { db: env.DB, tenantId, userId: id, requestId: "test" };
}

describe("tenancy", () => {
  it("creates exactly one personal tenant per user, even concurrently", async () => {
    const a = await user("A");
    const ids = await Promise.all([1, 2, 3].map(() => ensurePersonalTenant(env.DB, a.userId, "A", "local")));
    expect(new Set([...ids, a.tenantId]).size).toBe(1);
  });

  it("isolates projects between tenants", async () => {
    const a = await user("A");
    const b = await user("B");
    const p = await createProject(a, "Alpha", null);
    expect(await getProject(a, p.id)).not.toBeNull();
    expect(await getProject(b, p.id)).toBeNull();
    expect((await listProjects(b, { limit: 10 })).map((x) => x.id)).not.toContain(p.id);
  });

  it("new tenants start on the free plan without paid capabilities", async () => {
    const a = await user("A");
    const e = await resolveEntitlements(env.DB, a.tenantId, "local");
    expect(e.plan).toBe("free");
    expect(e.capabilities).not.toContain("source_export");
    expect(e.capabilities).not.toContain("custom_domain");
  });
});

describe("credits", () => {
  it("is idempotent and never negative under concurrency", async () => {
    const a = await user("A");
    expect(await applyCredit(env.DB, a.tenantId, `grant-${a.tenantId}`, 2, "initial")).toBe("applied");
    expect(await applyCredit(env.DB, a.tenantId, `grant-${a.tenantId}`, 2, "initial")).toBe("duplicate");
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => applyCredit(env.DB, a.tenantId, `debit-${a.tenantId}-${i}`, -1, "spend")));
    expect(results.filter((r) => r === "applied").length).toBe(2);
    expect(await creditBalance(env.DB, a.tenantId)).toBe(0);
  });
});

describe("budget", () => {
  it("concurrent reservations cannot exceed the daily cap", async () => {
    const a = await user("A");
    const cfg = { dailyCapMicros: 10_000_000 };
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => reserveBudget(env.DB, cfg, { tenantId: a.tenantId, jobId: null, operationKey: `op-${a.tenantId}-${i}`, micros: 3_000_000 })));
    const applied = results.filter((r) => r.result === "applied");
    expect(applied.length).toBe(3);
    // releasing frees capacity
    await releaseBudget(env.DB, applied[0]!.reservationId!);
    expect((await reserveBudget(env.DB, cfg, { tenantId: a.tenantId, jobId: null, operationKey: `op-${a.tenantId}-x`, micros: 3_000_000 })).result).toBe("applied");
  });
});

describe("per-tenant budget cap", () => {
  it("one tenant can't consume the shared daily budget", async () => {
    const a = await user("A");
    const b = await user("B");
    const cfg = { dailyCapMicros: 100_000_000, tenantDailyCapMicros: 5_000_000 };
    const ra = await Promise.all([0, 1, 2].map((i) => reserveBudget(env.DB, cfg, { tenantId: a.tenantId, jobId: null, operationKey: `ta-${a.tenantId}-${i}`, micros: 2_000_000 })));
    expect(ra.filter((r) => r.result === "applied").length).toBe(2);
    expect((await reserveBudget(env.DB, cfg, { tenantId: b.tenantId, jobId: null, operationKey: `tb-${b.tenantId}`, micros: 2_000_000 })).result).toBe("applied");
  });
});

describe("jobs", () => {
  it("enforces per-tenant concurrency and idempotency", async () => {
    const a = await user("A");
    const limits = { perTenant: 1, global: 100 };
    const r1 = await createJob(env.DB, limits, { tenantId: a.tenantId, projectId: null, kind: "concepts", idempotencyKey: "k1", input: { x: 1 }, createdBy: a.userId });
    expect(r1.outcome).toBe("created");
    const again = await createJob(env.DB, limits, { tenantId: a.tenantId, projectId: null, kind: "concepts", idempotencyKey: "k1", input: { x: 1 }, createdBy: a.userId });
    expect(again.outcome).toBe("existing");
    const mismatch = await createJob(env.DB, limits, { tenantId: a.tenantId, projectId: null, kind: "concepts", idempotencyKey: "k1", input: { x: 2 }, createdBy: a.userId });
    expect(mismatch.outcome).toBe("idempotency_mismatch");
    const busy = await createJob(env.DB, limits, { tenantId: a.tenantId, projectId: null, kind: "concepts", idempotencyKey: "k2", input: { x: 3 }, createdBy: a.userId });
    expect(busy.outcome).toBe("tenant_busy");
  });

  it("job progress never moves backwards (workflow replays re-run progress calls)", async () => {
    const a = await user("P");
    const r = await createJob(env.DB, { perTenant: 5, global: 1000 }, { tenantId: a.tenantId, projectId: null, kind: "build", idempotencyKey: "p1", input: {}, createdBy: a.userId });
    if (r.outcome !== "created") throw new Error(r.outcome);
    const read = async () => JSON.parse((await env.DB.prepare("SELECT progress_json FROM jobs WHERE id = ?").bind(r.job.id).first<{ progress_json: string }>())!.progress_json);
    await setJobProgress(env.DB, r.job.id, { stage: "content", pct: 10 });
    await setJobProgress(env.DB, r.job.id, { stage: "verify", pct: 90 });
    await setJobProgress(env.DB, r.job.id, { stage: "content", pct: 10 }); // replay
    expect(await read()).toEqual({ stage: "verify", pct: 90 });
    await setJobProgress(env.DB, r.job.id, { stage: "verify", pct: 91, attempt: 2 });
    expect(await read()).toMatchObject({ pct: 91, attempt: 2 });
  });

  it("enforces the global cap under concurrency", async () => {
    const users = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => user(`G${i}`)));
    const before = await env.DB.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status IN ('queued','running','waiting')").first<{ n: number }>();
    const limits = { perTenant: 1, global: (before?.n ?? 0) + 4 };
    const res = await Promise.all(users.map((u) => createJob(env.DB, limits, { tenantId: u.tenantId, projectId: null, kind: "concepts", idempotencyKey: "g", input: {}, createdBy: u.userId })));
    expect(res.filter((r) => r.outcome === "created").length).toBe(4);
    expect(res.filter((r) => r.outcome === "capacity").length).toBe(2);
  });
});

describe("revisions", () => {
  it("rejects stale saves with optimistic concurrency", async () => {
    const a = await user("A");
    const p = await createProject(a, "Rev", null);
    const site = fixtureSite();
    const r1 = await appendRevision(env.DB, { tenantId: a.tenantId, projectId: p.id, baseVersion: 0, site, source: "generation", createdBy: a.userId, parentRevisionId: null });
    expect(r1.ok).toBe(true);
    const [x, y] = await Promise.all([
      appendRevision(env.DB, { tenantId: a.tenantId, projectId: p.id, baseVersion: 1, site, source: "cms", createdBy: a.userId, parentRevisionId: null }),
      appendRevision(env.DB, { tenantId: a.tenantId, projectId: p.id, baseVersion: 1, site, source: "cms", createdBy: a.userId, parentRevisionId: null }),
    ]);
    expect([x.ok, y.ok].filter(Boolean).length).toBe(1);
    const stale = await appendRevision(env.DB, { tenantId: a.tenantId, projectId: p.id, baseVersion: 1, site, source: "cms", createdBy: a.userId, parentRevisionId: null });
    expect(stale).toEqual({ ok: false, reason: "stale", headVersion: 2 });
  });

  it("cannot append to another tenant's project", async () => {
    const a = await user("A");
    const b = await user("B");
    const p = await createProject(a, "Mine", null);
    const r = await appendRevision(env.DB, { tenantId: b.tenantId, projectId: p.id, baseVersion: 0, site: fixtureSite(), source: "cms", createdBy: b.userId, parentRevisionId: null });
    expect(r.ok).toBe(false);
  });

  it("questionnaire autosave uses versions", async () => {
    const a = await user("A");
    const p = await createProject(a, "Q", null);
    expect(await saveDraft(a, p.id, 0, 1, { businessName: "X" })).toBe(1);
    expect(await saveDraft(a, p.id, 0, 1, { businessName: "Y" })).toBeNull();
    expect(await saveDraft(a, p.id, 1, 1, { businessName: "Y" })).toBe(2);
    expect(await saveDraft(a, p.id, 1, 1, { businessName: "Z" })).toBeNull();
  });
});
