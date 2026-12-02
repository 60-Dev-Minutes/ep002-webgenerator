import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { api, signIn, seedFlags } from "./helpers.js";
import { fixtureSite } from "@siteforge/testing";

async function paidUser(email: string) {
  const cookie = await signIn(email);
  const me = (await (await api("/api/v1/me", { cookie })).json()) as { tenantId: string };
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO entitlements (id, tenant_id, plan, source, environment, test_mode, provider_ref, valid_from, status, created_at, updated_at) VALUES (?, ?, 'starter', 'admin_test', 'local', 1, ?, ?, 'active', ?, ?)").bind(`ent_${me.tenantId}`, me.tenantId, `test:${me.tenantId}`, now, now, now).run();
  const p = (await (await api("/api/v1/projects", { method: "POST", cookie, json: { name: "Site" } })).json()) as { id: string };
  return { cookie, tenantId: me.tenantId, projectId: p.id };
}

async function seedRevision(tenantId: string, projectId: string) {
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO site_revisions (id, tenant_id, project_id, version, site_json, source, validation, created_by, created_at) VALUES (?,?,?,1,?, 'generation', 'valid', 'test', ?)").bind(`rev_${projectId}_1`, tenantId, projectId, JSON.stringify(fixtureSite()), now),
    env.DB.prepare("UPDATE projects SET head_revision_version = 1 WHERE id = ?").bind(projectId),
  ]);
}

async function proposal(tenantId: string, projectId: string, baseVersion: number, ops: unknown[]) {
  const id = `job_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO jobs (id, tenant_id, project_id, kind, idempotency_key, input_hash, input_json, status, result_json, created_by, created_at, updated_at) VALUES (?,?,?, 'ai_edit', ?, 'h', '{}', 'succeeded', ?, 'test', ?, ?)")
    .bind(id, tenantId, projectId, id, JSON.stringify({ baseVersion, locale: "en-NZ", proposal: { summary: "x", ops, diff: [], cannotDo: [], rejected: [] } }), now, now).run();
  return id;
}

describe("AI edit apply safety (A06)", () => {
  it("rejects stale and malformed proposals; applies a valid one once", async () => {
    await seedFlags();
    const u = await paidUser("editor@example.test");
    await seedRevision(u.tenantId, u.projectId);
    const good = [{ op: "set_field", pageId: "home", sectionId: "hero", locale: "en-NZ", path: "heading", value: "Approved headline" }];
    const malformedId = await proposal(u.tenantId, u.projectId, 1, [{ op: "set_field", pageId: "home", sectionId: "hero", locale: "en-NZ", path: "primaryCta.href", value: "javascript:alert(1)" }]);
    const unknownOpId = await proposal(u.tenantId, u.projectId, 1, [{ op: "run_script", code: "x" }]);
    expect((await api(`/api/v1/projects/${u.projectId}/ai-edits/${malformedId}/apply`, { method: "POST", cookie: u.cookie, json: {} })).status).toBe(422);
    expect((await api(`/api/v1/projects/${u.projectId}/ai-edits/${unknownOpId}/apply`, { method: "POST", cookie: u.cookie, json: {} })).status).toBe(422);
    const goodId = await proposal(u.tenantId, u.projectId, 1, good);
    const staleId = await proposal(u.tenantId, u.projectId, 1, good);
    expect((await api(`/api/v1/projects/${u.projectId}/ai-edits/${goodId}/apply`, { method: "POST", cookie: u.cookie, json: {} })).status).toBe(201);
    const stale = await api(`/api/v1/projects/${u.projectId}/ai-edits/${staleId}/apply`, { method: "POST", cookie: u.cookie, json: {} });
    expect(stale.status).toBe(409); // head moved to v2: proposals against v1 can't be applied
    const head = (await (await api(`/api/v1/projects/${u.projectId}/revisions/head`, { cookie: u.cookie })).json()) as { version: number; site: { pages: { sections: { id: string; content: Record<string, { heading?: string }> }[] }[] } };
    expect(head.version).toBe(2);
    expect(head.site.pages[0]!.sections[0]!.content["en-NZ"]!.heading).toBe("Approved headline");
  });
});

describe("external domain connection (A11)", () => {
  it("needs DNS proof; the same hostname can't be attached by another tenant", async () => {
    const a = await paidUser("dom-a@example.test");
    const b = await paidUser("dom-b@example.test");
    const c1 = await api(`/api/v1/projects/${a.projectId}/domains/connect`, { method: "POST", cookie: a.cookie, json: { domain: "www.unproven-example.com" } });
    expect(c1.status).toBe(201);
    const d = (await c1.json()) as { id: string; instructions: { verify: { name: string; value: string } } };
    expect(d.instructions.verify.name).toBe("_siteforge-verify.www.unproven-example.com");
    const v = (await (await api(`/api/v1/projects/${a.projectId}/domains/${d.id}/verify`, { method: "POST", cookie: a.cookie, json: {} })).json()) as { verified: boolean };
    expect(v.verified).toBe(false); // no TXT record → not verified
    // Unproven claims don't block others (no hostname squatting): B may also start a claim
    expect((await api(`/api/v1/projects/${b.projectId}/domains/connect`, { method: "POST", cookie: b.cookie, json: { domain: "WWW.Unproven-Example.com." } })).status).toBe(201);
    // B can't verify or detach A's domain
    expect((await api(`/api/v1/projects/${b.projectId}/domains/${d.id}/verify`, { method: "POST", cookie: b.cookie, json: {} })).status).toBe(404);
    expect((await api(`/api/v1/projects/${a.projectId}/domains/${d.id}`, { method: "DELETE", cookie: b.cookie })).status).toBe(404);
    // Proven hostname (stub resolver returns the token for names containing "proven" when the token matches)
    const c2 = (await (await api(`/api/v1/projects/${a.projectId}/domains/connect`, { method: "POST", cookie: a.cookie, json: { domain: "www.proven-example.com" } })).json()) as { id: string };
    await env.DB.prepare("UPDATE domains SET verification_token = 'TESTTOKEN' WHERE id = ?").bind(c2.id).run();
    const v2 = (await (await api(`/api/v1/projects/${a.projectId}/domains/${c2.id}/verify`, { method: "POST", cookie: a.cookie, json: {} })).json()) as { verified: boolean };
    expect(v2.verified).toBe(true);
    // Once A has PROVEN www.proven-example.com, B can't take it over even with a claim of its own
    const bc = (await (await api(`/api/v1/projects/${b.projectId}/domains/connect`, { method: "POST", cookie: b.cookie, json: { domain: "www.proven-example.com" } })).json()) as { id: string };
    await env.DB.prepare("UPDATE domains SET verification_token = 'TESTTOKEN' WHERE id = ?").bind(bc.id).run();
    expect((await api(`/api/v1/projects/${b.projectId}/domains/${bc.id}/verify`, { method: "POST", cookie: b.cookie, json: {} })).status).toBe(409);
    // A duplicate pending claim in the same tenant is rejected
    expect((await api(`/api/v1/projects/${a.projectId}/domains/connect`, { method: "POST", cookie: a.cookie, json: { domain: "www.unproven-example.com" } })).status).toBe(409);
    // Detach works and is tenant-scoped
    expect((await api(`/api/v1/projects/${a.projectId}/domains/${d.id}`, { method: "DELETE", cookie: a.cookie })).status).toBe(200);
  });
});

describe("draft previews don't leak (A16)", () => {
  it("serves drafts only via a signed, unexpired token, in an opaque-origin sandbox, never indexable", async () => {
    const u = await paidUser("preview@example.test");
    await seedRevision(u.tenantId, u.projectId);
    const t = (await (await api(`/api/v1/projects/${u.projectId}/preview-token`, { method: "POST", cookie: u.cookie, json: { version: 1 } })).json()) as { url: string };
    const ok = await api(t.url);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-security-policy")).toMatch(/^sandbox allow-scripts;/);
    expect(ok.headers.get("x-robots-tag")).toContain("noindex");
    expect(await ok.text()).toContain("data-sf-section");
    // Tampered signature / forged payload → 404 (no oracle)
    const [b64, sig] = t.url.split("/")[2]!.split(".");
    const flipped = sig!.slice(0, -1) + (sig!.endsWith("0") ? "1" : "0");
    expect((await api(`/preview/${b64}.${flipped}/`)).status).toBe(404);
    const forged = btoa(`${u.tenantId}.rev_other.9999999999`).replace(/=+$/, "");
    expect((await api(`/preview/${forged}.${sig}/`)).status).toBe(404);
    // Another tenant can't mint a token for this project
    const other = await paidUser("preview-b@example.test");
    expect((await api(`/api/v1/projects/${u.projectId}/preview-token`, { method: "POST", cookie: other.cookie, json: { version: 1 } })).status).toBe(404);
  });
});


describe("security review regressions", () => {
  it("M4: SVG with an event handler hidden behind a quoted '>' is rejected", async () => {
    const u = await paidUser("svg@example.test");
    const up = (svg: string) => {
      const fd = new FormData();
      fd.append("file", new File([svg], "x.svg"));
      fd.append("purpose", "photo");
      fd.append("rightsAttested", "true");
      return api(`/api/v1/projects/${u.projectId}/assets`, { method: "POST", cookie: u.cookie, body: fd });
    };
    expect((await up(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" x=">" onload="alert(document.domain)"></svg>`)).status).toBe(415);
    expect((await up(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="1" height="1" fill="#000" /><a href="javascript:x">x</a></svg>`)).status).toBe(415);
    expect((await up(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#123456"/></svg>`)).status).toBe(201);
  });

  it("M3: admin TOTP verification locks after 5 attempts", async () => {
    const cookie = await signIn("totp-lock@example.test");
    const me = (await (await api("/api/v1/me", { cookie })).json()) as { id: string };
    await env.DB.prepare("INSERT INTO platform_admins (user_id, role, created_at) VALUES (?, 'admin', ?)").bind(me.id, new Date().toISOString()).run();
    await api("/api/v1/admin/mfa/enroll", { method: "POST", cookie, json: {} });
    const codes = [] as number[];
    for (let i = 0; i < 6; i++) codes.push((await api("/api/v1/admin/mfa/verify", { method: "POST", cookie, json: { code: "000000" } })).status);
    expect(codes.slice(0, 5).every((x) => x === 403)).toBe(true);
    expect(codes[5]).toBe(429);
  });

  it("L7: AI proposals can't bypass plan limits on layout/theme changes", async () => {
    await seedFlags();
    const cookie = await signIn("free-ai@example.test");
    const me = (await (await api("/api/v1/me", { cookie })).json()) as { tenantId: string };
    const p = (await (await api("/api/v1/projects", { method: "POST", cookie, json: { name: "Free" } })).json()) as { id: string };
    await seedRevision(me.tenantId, p.id);
    const jid = await proposal(me.tenantId, p.id, 1, [{ op: "set_theme", theme: { radius: "pill" } }]);
    expect((await api(`/api/v1/projects/${p.id}/ai-edits/${jid}/apply`, { method: "POST", cookie, json: {} })).status).toBe(403);
  });

  it("H2: the free concept allowance is per tenant, not per project", async () => {
    await seedFlags();
    const cookie = await signIn("allowance@example.test");
    const me = (await (await api("/api/v1/me", { cookie })).json()) as { tenantId: string };
    const p1 = (await (await api("/api/v1/projects", { method: "POST", cookie, json: { name: "One" } })).json()) as { id: string };
    // Simulate a used free batch on a project that was then archived
    const snap = `qsn_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
    await env.DB.batch([
      env.DB.prepare("INSERT INTO questionnaire_snapshots (id, tenant_id, project_id, version, schema_version, data_json, data_hash, created_by, created_at) VALUES (?,?,?,1,1,'{}','h','t',?)").bind(snap, me.tenantId, p1.id, new Date().toISOString()),
      env.DB.prepare("INSERT INTO concepts (id, tenant_id, project_id, snapshot_id, batch_id, ordinal, brief_json, desktop_key, mobile_key, generation_job_id, source, created_at) VALUES (?,?,?,?, 'bat_used', 1, '{}', 'k', 'k', 'job', 'fixture', ?)").bind(`cpt_${snap}`, me.tenantId, p1.id, snap, new Date().toISOString()),
    ]);
    expect((await api(`/api/v1/projects/${p1.id}`, { method: "DELETE", cookie })).status).toBe(204);
    const p2 = (await (await api("/api/v1/projects", { method: "POST", cookie, json: { name: "Two" } })).json()) as { id: string };
    await api(`/api/v1/projects/${p2.id}/questionnaire`, { method: "PUT", cookie, json: { baseVersion: 0, data: { businessName: "Two", description: "A business description that is long enough.", goals: ["leads"], defaultLocale: "en-NZ", locales: ["en-NZ"] } } });
    const r = await api(`/api/v1/projects/${p2.id}/concept-jobs`, { method: "POST", cookie, json: {}, idem: "allowance-0001" });
    expect(r.status).toBe(403); // needs explicit credit confirmation: the free batch was already used
  });
});

describe("plan interest (pre-launch)", () => {
  it("records interest, notifies the operator with the escaped note, and is per-user idempotent", async () => {
    await seedFlags();
    const cookie = await signIn(`interest+${Date.now()}@example.test`);
    const plans = (await (await api("/api/v1/plans", { cookie })).json()) as { mode: string; plans: { code: string; interest: boolean; purchasable: boolean }[] };
    expect(plans.mode).toBe("interest");
    expect(plans.plans.find((p) => p.code === "starter")).toMatchObject({ interest: true, purchasable: false });
    expect(plans.plans.find((p) => p.code === "free")?.interest).toBe(false);

    const bad = await api("/api/v1/billing/interest", { method: "POST", cookie, json: { plan: "enterprise" } });
    expect(bad.status).toBe(422);
    const r = await api("/api/v1/billing/interest", { method: "POST", cookie, json: { plan: "business", note: "Two sites <b>please</b>" } });
    expect(r.status).toBe(200);
    await api("/api/v1/billing/interest", { method: "POST", cookie, json: { plan: "business" } });
    const rows = await env.DB.prepare("SELECT plan, note, submissions, notify_result FROM plan_interest WHERE note LIKE 'Two sites%'").all();
    expect(rows.results).toEqual([{ plan: "business", note: "Two sites <b>please</b>", submissions: 2, notify_result: "sent" }]);
    const outbox = (await (await api("/api/v1/dev/outbox")).json()) as { items: { to: string; subject: string; text: string }[] };
    const mail = outbox.items.filter((m) => m.to === "ops@example.test").at(-1)!;
    expect(mail.subject).toMatch(/interest in Business/);
    expect(mail.text).toContain("Two sites <b>please</b>");
    expect((await api("/api/v1/billing/interest", { method: "POST", json: { plan: "starter" } })).status).toBe(401);
  });
});
