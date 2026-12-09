import { env } from "cloudflare:test";
import { describe, expect, it, beforeAll } from "vitest";
import { api, signIn, seedFlags, fullQuestionnaire, ORIGIN } from "./helpers.js";

const PNG_1x1 = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

let A = "", B = "";
let projectA = "";

beforeAll(async () => {
  await seedFlags();
  A = await signIn("alice@example.test");
  B = await signIn("bob@example.test");
  const r = await api("/api/v1/projects", { method: "POST", cookie: A, json: { name: "Alice garden" } });
  projectA = ((await r.json()) as { id: string }).id;
});

describe("auth (A01)", () => {
  it("requires a session", async () => {
    expect((await api("/api/v1/me")).status).toBe(401);
  });
  it("signs in via magic link and returns the verified user", async () => {
    const me = (await (await api("/api/v1/me", { cookie: A })).json()) as { email: string; emailVerified: boolean };
    expect(me.email).toBe("alice@example.test");
    expect(me.emailVerified).toBe(true);
  });
  it("sets HttpOnly, SameSite=Lax, host-only session cookies", async () => {
    const r = await api("/api/auth/sign-in/magic-link", { method: "POST", json: { email: "cookie@example.test", callbackURL: "/" } });
    expect(r.status).toBe(200);
    const outbox = (await (await api("/api/v1/dev/outbox")).json()) as { items: { to: string; text: string }[] };
    const url = outbox.items.reverse().find((m) => m.to === "cookie@example.test")!.text.match(/https?:\/\/\S+/)![0];
    const v = await (await import("cloudflare:test")).SELF.fetch(url.replace(/^https?:\/\/[^/]+/, ORIGIN), { redirect: "manual" });
    const sc = v.headers.getSetCookie().find((c) => c.includes("session_token"))!;
    expect(sc).toMatch(/HttpOnly/i);
    expect(sc).toMatch(/SameSite=Lax/i);
    expect(sc).not.toMatch(/Domain=/i);
  });
  it("magic links are single use", async () => {
    await api("/api/auth/sign-in/magic-link", { method: "POST", json: { email: "once@example.test", callbackURL: "/" } });
    const outbox = (await (await api("/api/v1/dev/outbox")).json()) as { items: { to: string; text: string }[] };
    const url = outbox.items.reverse().find((m) => m.to === "once@example.test")!.text.match(/https?:\/\/\S+/)![0].replace(/^https?:\/\/[^/]+/, ORIGIN);
    const { SELF } = await import("cloudflare:test");
    const first = await SELF.fetch(url, { redirect: "manual" });
    expect(first.headers.getSetCookie().some((c) => c.includes("session_token"))).toBe(true);
    const second = await SELF.fetch(url, { redirect: "manual" });
    expect(second.headers.getSetCookie().some((c) => c.includes("session_token=") && !c.includes("session_token=;"))).toBe(false);
  });
});

describe("questionnaire + uploads (A01)", () => {
  it("autosaves with optimistic versions and resumes", async () => {
    const r1 = await api(`/api/v1/projects/${projectA}/questionnaire`, { method: "PUT", cookie: A, json: { baseVersion: 0, data: { businessName: "Kōwhai" } } });
    expect(r1.status).toBe(200);
    const stale = await api(`/api/v1/projects/${projectA}/questionnaire`, { method: "PUT", cookie: A, json: { baseVersion: 0, data: { businessName: "X" } } });
    expect(stale.status).toBe(409);
    await api(`/api/v1/projects/${projectA}/questionnaire`, { method: "PUT", cookie: A, json: { baseVersion: 1, data: fullQuestionnaire } });
    const got = (await (await api(`/api/v1/projects/${projectA}/questionnaire`, { cookie: A })).json()) as { version: number; data: { businessName: string } };
    expect(got.version).toBe(2);
    expect(got.data.businessName).toBe("Kōwhai Garden Studio");
  });
  it("autosaves a half-typed contact email but blocks generation until it is valid", async () => {
    const put = await api(`/api/v1/projects/${projectA}/questionnaire`, { method: "PUT", cookie: A, json: { baseVersion: 2, data: { ...fullQuestionnaire, contact: { email: "info@kowhai" } } } });
    expect(put.status).toBe(200);
    const v = (await (await api(`/api/v1/projects/${projectA}/questionnaire/validate`, { method: "POST", cookie: A, json: {} })).json()) as { ok: boolean; fieldErrors?: Record<string, string> };
    expect(v.ok).toBe(false);
    expect(Object.keys(v.fieldErrors ?? {})).toEqual(["contact.email"]);
    const fixed = await api(`/api/v1/projects/${projectA}/questionnaire`, { method: "PUT", cookie: A, json: { baseVersion: 3, data: fullQuestionnaire } });
    expect(fixed.status).toBe(200);
  });
  it("accepts a real PNG and rejects disguised/hostile files", async () => {
    const up = async (bytes: Uint8Array, name: string, attest = "true") => {
      const fd = new FormData();
      fd.append("file", new File([new Uint8Array(bytes)], name));
      fd.append("purpose", "photo");
      fd.append("rightsAttested", attest);
      return api(`/api/v1/projects/${projectA}/assets`, { method: "POST", cookie: A, body: fd });
    };
    expect((await up(PNG_1x1, "ok.png")).status).toBe(201);
    expect((await up(PNG_1x1, "ok.png", "false")).status).toBe(422);
    expect((await up(new TextEncoder().encode("<html><script>alert(1)</script>"), "evil.png")).status).toBe(415);
    expect((await up(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" onload="alert(1)"></svg>'), "x.svg")).status).toBe(415);
    expect((await up(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><foreignObject/></svg>'), "x.svg")).status).toBe(415);
    expect((await up(Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]), "a.zip")).status).toBe(415);
    expect((await up(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#123456"/></svg>'), "ok.svg")).status).toBe(201);
  });
});

describe("tenant isolation matrix (A13)", () => {
  it("B cannot read, change or act on A's resources by guessing ids", async () => {
    const paths: [string, string, unknown?][] = [
      ["GET", `/api/v1/projects/${projectA}`],
      ["PATCH", `/api/v1/projects/${projectA}`, { name: "pwned" }],
      ["DELETE", `/api/v1/projects/${projectA}`],
      ["GET", `/api/v1/projects/${projectA}/questionnaire`],
      ["PUT", `/api/v1/projects/${projectA}/questionnaire`, { baseVersion: 2, data: { businessName: "pwned" } }],
      ["GET", `/api/v1/projects/${projectA}/assets`],
      ["GET", `/api/v1/projects/${projectA}/concepts`],
      ["POST", `/api/v1/projects/${projectA}/concept-jobs`, {}],
      ["GET", `/api/v1/projects/${projectA}/revisions`],
      ["GET", `/api/v1/projects/${projectA}/revisions/head`],
      ["POST", `/api/v1/projects/${projectA}/preview-token`, { version: 1 }],
      ["GET", `/api/v1/projects/${projectA}/deployments`],
      ["POST", `/api/v1/projects/${projectA}/rollback`, { revisionId: "rev_00000000000000000000000000" }],
      ["GET", `/api/v1/projects/${projectA}/brand-kit`],
      ["GET", `/api/v1/projects/${projectA}/brand-kit/download`],
      ["GET", `/api/v1/projects/${projectA}/export`],
      ["GET", `/api/v1/projects/${projectA}/domains`],
      ["POST", `/api/v1/projects/${projectA}/domains/connect`, { domain: "www.example-b.com" }],
      ["GET", `/api/v1/projects/${projectA}/enquiries`],
      ["GET", `/api/v1/projects/${projectA}/analytics`],
      ["GET", `/api/v1/projects/${projectA}/jobs`],
    ];
    for (const [method, path, json] of paths) {
      const r = await api(path, { method, cookie: B, json, idem: "idem-key-b-123" });
      expect(r.status, `${method} ${path}`).toBe(404);
    }
    const assets = (await (await api(`/api/v1/projects/${projectA}/assets`, { cookie: A })).json()) as { items: { id: string }[] };
    expect((await api(`/api/v1/assets/${assets.items[0]!.id}`, { cookie: B })).status).toBe(404);
    expect((await api(`/api/v1/assets/${assets.items[0]!.id}`, { method: "DELETE", cookie: B })).status).toBe(404);
    // A still owns everything unchanged
    const p = (await (await api(`/api/v1/projects/${projectA}`, { cookie: A })).json()) as { name: string };
    expect(p.name).toBe("Alice garden");
  });

  it("job ids are tenant scoped", async () => {
    const r = await api(`/api/v1/projects/${projectA}/concept-jobs`, { method: "POST", cookie: A, json: {}, idem: "concepts-a-0001" });
    expect(r.status).toBe(202);
    const { jobId } = (await r.json()) as { jobId: string };
    expect((await api(`/api/v1/jobs/${jobId}`, { cookie: A })).status).toBe(200);
    expect((await api(`/api/v1/jobs/${jobId}`, { cookie: B })).status).toBe(404);
    expect((await api(`/api/v1/jobs/${jobId}/cancel`, { method: "POST", cookie: B })).status).toBe(404);
    // Idempotent replay returns the same job; reuse with a different payload is rejected
    const again = (await (await api(`/api/v1/projects/${projectA}/concept-jobs`, { method: "POST", cookie: A, json: {}, idem: "concepts-a-0001" })).json()) as { jobId: string; existing: boolean };
    expect(again.jobId).toBe(jobId);
    expect(again.existing).toBe(true);
    // One active job per tenant
    const busy = await api(`/api/v1/projects/${projectA}/concept-jobs`, { method: "POST", cookie: A, json: {}, idem: "concepts-a-0002" });
    expect([429, 403]).toContain(busy.status);
    await api(`/api/v1/jobs/${jobId}/cancel`, { method: "POST", cookie: A });
  });
});

describe("CSRF / origin (A13)", () => {
  it("rejects state-changing requests from other origins", async () => {
    const r = await api("/api/v1/projects", { method: "POST", cookie: A, json: { name: "x" }, headers: { Origin: "https://evil.example" } });
    expect(r.status).toBe(403);
    const r2 = await api("/api/v1/projects", { method: "POST", cookie: A, json: { name: "x" }, headers: { Origin: ORIGIN, "Sec-Fetch-Site": "cross-site" } });
    expect(r2.status).toBe(403);
  });
  it("sets security headers and never leaks stack traces", async () => {
    const r = await api("/api/v1/projects/not-an-id!", { cookie: A });
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("x-request-id")).toBeTruthy();
    const body = (await r.json()) as { error: { code: string; requestId: string } };
    expect(body.error.code).toBe("NOT_FOUND");
    expect(JSON.stringify(body)).not.toMatch(/at .*\.ts/);
  });
});

describe("entitlements (A08)", () => {
  it("free accounts can't export, download the kit, or connect domains", async () => {
    const e = (await (await api("/api/v1/entitlements", { cookie: A })).json()) as { plan: string; capabilities: string[] };
    expect(e.plan).toBe("free");
    expect((e as unknown as { credits: { balance: number } }).credits.balance).toBe(1); // initial free credit
    expect((await api(`/api/v1/projects/${projectA}/export`, { cookie: A })).status).toBe(403);
    expect((await api(`/api/v1/projects/${projectA}/brand-kit/download`, { cookie: A })).status).toBe(403);
    expect((await api(`/api/v1/projects/${projectA}/domains/connect`, { method: "POST", cookie: A, json: { domain: "www.example-a.com" } })).status).toBe(403);
  });

  it("sponsorship: only verified subscribers from an imported snapshot get evaluation downloads, not export", async () => {
    // Operator import is simulated by writing digests directly (admin route needs 2FA; covered separately).
    const { hmacHex } = await import("@siteforge/db");
    const digest = await hmacHex(env.SUBSCRIBER_HMAC_KEY!, "carol@example.test");
    await env.DB.batch([
      env.DB.prepare("INSERT INTO subscriber_snapshots (id, source, as_of, row_count, rejected_count, status, is_fixture, imported_by, created_at, activated_at) VALUES ('sns_fixture_1', 'test', ?, 1, 0, 'active', 1, 'test', ?, ?)").bind(new Date().toISOString().slice(0, 10), new Date().toISOString(), new Date().toISOString()),
      env.DB.prepare("INSERT INTO subscriber_digests (snapshot_id, email_hmac, eligibility) VALUES ('sns_fixture_1', ?, 'free')").bind(digest),
    ]);
    const C = await signIn("carol@example.test");
    const claim = (await (await api("/api/v1/sponsorship/claim", { method: "POST", cookie: C, json: {} })).json()) as { eligible: boolean };
    expect(claim.eligible).toBe(true);
    const e = (await (await api("/api/v1/entitlements", { cookie: C })).json()) as { plan: string; capabilities: string[] };
    expect(e.plan).toBe("sponsored_starter");
    expect(e.capabilities).toContain("cvi_download_evaluation");
    expect(e.capabilities).not.toContain("source_export");
    expect(e.capabilities).not.toContain("custom_domain");
    const no = (await (await api("/api/v1/sponsorship/claim", { method: "POST", cookie: B, json: {} })).json()) as { eligible: boolean };
    expect(no.eligible).toBe(false);
  });
});

describe("domains (A10/A11)", () => {
  it("rejects reserved, wildcard, IP and malformed hostnames", async () => {
    for (const d of ["*.example.com", "127.0.0.1", "localhost", "foo.pages.dev", "siteforge.kratt.nz", "a b.com", "http://x.com/y"]) {
      const r = await api(`/api/v1/projects/${projectA}/domains/check`, { method: "POST", cookie: A, json: { domain: d } });
      expect(r.status, d).toBe(422);
    }
  });
  it("issues a server-side quote and requires explicit matching confirmation", async () => {
    const q = (await (await api(`/api/v1/projects/${projectA}/domains/check`, { method: "POST", cookie: A, json: { domain: "Kōwhai-Garden.com" } })).json()) as { quoteId: string; ascii: string; registrationCost: string; currency: string };
    expect(q.ascii).toBe("xn--kwhai-garden-ggc.com");
    const bad = await api(`/api/v1/projects/${projectA}/domains/orders`, { method: "POST", cookie: A, idem: "order-key-0001", json: { quoteId: q.quoteId, confirm: { domain: q.ascii, price: "0.01", currency: q.currency, termYears: 1, registrantIsCustomer: true, acceptRegistrarTerms: true, understandNonRefundable: true }, registrant: { name: "Test Registrant", email: "registrant@example.test", phone: "+64.211234567", street: "1 Example Street", city: "Wellington", postalCode: "6011", countryCode: "NZ" } } });
    expect(bad.status).toBe(409);
    const ok = await api(`/api/v1/projects/${projectA}/domains/orders`, { method: "POST", cookie: A, idem: "order-key-0002", json: { quoteId: q.quoteId, confirm: { domain: q.ascii, price: q.registrationCost, currency: q.currency, termYears: 1, registrantIsCustomer: true, acceptRegistrarTerms: true, understandNonRefundable: true }, registrant: { name: "Test Registrant", email: "registrant@example.test", phone: "+64.211234567", street: "1 Example Street", city: "Wellington", postalCode: "6011", countryCode: "NZ" } } });
    expect(ok.status).toBe(202);
    const replay = await api(`/api/v1/projects/${projectA}/domains/orders`, { method: "POST", cookie: A, idem: "order-key-0003", json: { quoteId: q.quoteId, confirm: { domain: q.ascii, price: q.registrationCost, currency: q.currency, termYears: 1, registrantIsCustomer: true, acceptRegistrarTerms: true, understandNonRefundable: true }, registrant: { name: "Test Registrant", email: "registrant@example.test", phone: "+64.211234567", street: "1 Example Street", city: "Wellington", postalCode: "6011", countryCode: "NZ" } } });
    expect(replay.status).toBe(409); // a quote can be used once
  });
});

describe("Stripe webhooks (A09)", () => {
  async function sign(payload: string, secret = "whsec_testsecret", t = Math.floor(Date.now() / 1000)) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${payload}`));
    return `t=${t},v1=${[...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  }
  const ev = (id: string, type: string, obj: unknown, created = Math.floor(Date.now() / 1000)) => JSON.stringify({ id, object: "event", type, created, livemode: false, data: { object: obj }, api_version: "2026-11-01" });

  it("rejects forged, missing and replayed-old signatures", async () => {
    const p = ev("evt_forged", "customer.subscription.updated", { id: "sub_x" });
    expect((await api("/api/v1/webhooks/stripe", { method: "POST", body: p, headers: { "stripe-signature": await sign(p, "whsec_wrong") } })).status).toBe(400);
    expect((await api("/api/v1/webhooks/stripe", { method: "POST", body: p })).status).toBe(400);
    expect((await api("/api/v1/webhooks/stripe", { method: "POST", body: p, headers: { "stripe-signature": await sign(p, "whsec_testsecret", Math.floor(Date.now() / 1000) - 3600) } })).status).toBe(400);
  });

  it("paid subscription unlocks test entitlement + rights grant once; duplicates and out-of-order events converge", async () => {
    const me = (await (await api("/api/v1/me", { cookie: A })).json()) as { tenantId: string };
    await env.DB.prepare("INSERT INTO billing_customers (tenant_id, environment, stripe_customer_id, created_at) VALUES (?, 'local', 'cus_alice', ?)").bind(me.tenantId, new Date().toISOString()).run();
    const sub = (status: string, invoiceStatus: string) => ({ id: "sub_alice", object: "subscription", customer: "cus_alice", status, livemode: false, cancel_at_period_end: false, metadata: { tenant_id: me.tenantId, order_id: "ord_x", plan: "starter" }, items: { object: "list", data: [{ id: "si_1", price: { id: "price_starter_test" }, current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400 }] }, latest_invoice: { id: "in_1", object: "invoice", status: invoiceStatus, amount_due: 1900 } });
    const set = (s: unknown) => fetch("https://stripe-fake.test/__set", { method: "POST", body: JSON.stringify({ id: "sub_alice", sub: s }) });

    // checkout completed while payment still pending → no entitlement
    await set(sub("incomplete", "open"));
    const e1 = ev("evt_1", "checkout.session.completed", { id: "cs_1", subscription: "sub_alice" });
    expect((await api("/api/v1/webhooks/stripe", { method: "POST", body: e1, headers: { "stripe-signature": await sign(e1) } })).status).toBe(200);
    let ent = (await (await api("/api/v1/entitlements", { cookie: A })).json()) as { plan: string; testMode: boolean };
    expect(ent.plan).toBe("free");

    // invoice paid → authoritative state active+paid → starter (test mode)
    await set(sub("active", "paid"));
    const e2 = ev("evt_2", "invoice.paid", { id: "in_1", subscription: "sub_alice" });
    await api("/api/v1/webhooks/stripe", { method: "POST", body: e2, headers: { "stripe-signature": await sign(e2) } });
    ent = (await (await api("/api/v1/entitlements", { cookie: A })).json()) as { plan: string; testMode: boolean };
    expect(ent.plan).toBe("starter");
    expect(ent.testMode).toBe(true);

    // duplicate delivery + a late, older event → still exactly one rights grant, still active
    await api("/api/v1/webhooks/stripe", { method: "POST", body: e2, headers: { "stripe-signature": await sign(e2) } });
    await api("/api/v1/webhooks/stripe", { method: "POST", body: e1, headers: { "stripe-signature": await sign(e1) } });
    const grants = await env.DB.prepare("SELECT COUNT(*) AS n FROM rights_grants WHERE tenant_id = ?").bind(me.tenantId).first<{ n: number }>();
    expect(grants?.n).toBe(1);
    ent = (await (await api("/api/v1/entitlements", { cookie: A })).json()) as { plan: string; testMode: boolean };
    expect(ent.plan).toBe("starter");

    // livemode events are ignored outside production
    const live = JSON.stringify({ id: "evt_live", object: "event", type: "invoice.paid", created: 1, livemode: true, data: { object: { id: "in_2", subscription: "sub_alice" } } });
    const r = (await (await api("/api/v1/webhooks/stripe", { method: "POST", body: live, headers: { "stripe-signature": await sign(live) } })).json()) as { ignored?: string };
    expect(r.ignored).toBe("environment_mismatch");

    // cancellation → grace anchored on Stripe's ended_at: export only, not hosting/domains; rights grant remains
    const endedAt = Math.floor(Date.now() / 1000) - 3600;
    await set({ ...sub("canceled", "paid"), ended_at: endedAt, canceled_at: endedAt });
    const e3 = ev("evt_3", "customer.subscription.deleted", { id: "sub_alice" });
    await api("/api/v1/webhooks/stripe", { method: "POST", body: e3, headers: { "stripe-signature": await sign(e3) } });
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM rights_grants WHERE tenant_id = ?").bind(me.tenantId).first<{ n: number }>())?.n).toBe(1);
    const graced = (await (await api("/api/v1/entitlements", { cookie: A })).json()) as { plan: string; capabilities: string[] };
    expect(graced.plan).toBe("free");
    expect(graced.capabilities).toContain("source_export");
    expect(graced.capabilities).not.toContain("custom_domain");
    expect(graced.capabilities).not.toContain("live_hosting");
    const g1 = await env.DB.prepare("SELECT grace_until FROM entitlements WHERE provider_ref = 'sub_alice'").first<{ grace_until: string }>();
    // Re-delivering events later can't extend the grace window (H1)
    const e4 = ev("evt_4", "customer.subscription.updated", { id: "sub_alice" });
    await api("/api/v1/webhooks/stripe", { method: "POST", body: e4, headers: { "stripe-signature": await sign(e4) } });
    const g2 = await env.DB.prepare("SELECT grace_until FROM entitlements WHERE provider_ref = 'sub_alice'").first<{ grace_until: string }>();
    expect(g2!.grace_until).toBe(g1!.grace_until);
    expect(g1!.grace_until.slice(0, 13)).toBe(new Date((endedAt + 30 * 86400) * 1000).toISOString().slice(0, 13));
  });
});

describe("admin surface", () => {
  it("is invisible to non-admins", async () => {
    expect((await api("/api/v1/admin/status", { cookie: A })).status).toBe(404);
    expect((await api("/api/v1/admin/flags", { method: "POST", cookie: A, json: { key: "ai_generation", enabled: true, reason: "x" } })).status).toBe(404);
  });
});
