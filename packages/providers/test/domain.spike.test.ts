/** Controlled real DNS + TLS test on an operator-approved hostname (SPIKE=1 only). Cleans up after itself. */
import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { CloudflarePagesDomains, DohResolver } from "../src/index.js";

const on = process.env.SPIKE === "1" && !!process.env.SPIKE_PAGES_PROJECT;
const acct = process.env.CLOUDFLARE_ACCOUNT_ID ?? "", token = process.env.CLOUDFLARE_API_TOKEN ?? "", zone = process.env.SPIKE_ZONE_ID ?? "";
const host = "sf-test.kratt.nz";
const project = process.env.SPIKE_PAGES_PROJECT ?? "";
const cf = (path: string, init: RequestInit = {}) => fetch(`https://api.cloudflare.com/client/v4${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } }).then((r) => r.json() as Promise<{ success: boolean; result: any }>);

describe.skipIf(!on)("controlled custom domain (real DNS + TLS)", () => {
  it("associates, serves over HTTPS with our content, then detaches cleanly", async () => {
    const d = new CloudflarePagesDomains({ accountId: acct, apiToken: token });
    const ev: Record<string, unknown> = { host, project, start: new Date().toISOString() };
    const initial = await d.associate(project, host);
    ev.associate = initial;
    const rec = await cf(`/zones/${zone}/dns_records`, { method: "POST", body: JSON.stringify({ type: "CNAME", name: host, content: `${project}.pages.dev`, proxied: true, ttl: 1, comment: "SiteForge staging DNS test" }) });
    ev.cnameCreated = rec.success;
    let status = initial;
    for (let i = 0; i < 60 && status.status !== "active"; i++) { await new Promise((r) => setTimeout(r, 10_000)); status = await d.status(project, host); }
    ev.finalStatus = status;
    let http = 0, body = "";
    for (let i = 0; i < 30 && http !== 200; i++) {
      try { const r = await fetch(`https://${host}/`); http = r.status; body = await r.text(); ev.robots = r.headers.get("x-robots-tag"); } catch (e) { ev.lastError = String(e); }
      if (http !== 200) await new Promise((r) => setTimeout(r, 10_000));
    }
    ev.https = http;
    ev.sentinel = /data-sf-site="s_[A-Za-z0-9_-]+"/.test(body);
    ev.doh = await new DohResolver().txt(`_siteforge-verify.${host}`);
    ev.activeAt = new Date().toISOString();
    // Cleanup: detach + remove only the record we created (no dangling CNAME).
    await d.detach(project, host);
    if (rec.success) await cf(`/zones/${zone}/dns_records/${rec.result.id}`, { method: "DELETE" });
    ev.detachedStatus = await d.status(project, host);
    if (process.env.SPIKE_OUT) writeFileSync(`${process.env.SPIKE_OUT}/domain-spike.json`, JSON.stringify(ev, null, 2));
    console.log(JSON.stringify(ev));
    expect(status.status).toBe("active");
    expect(http).toBe(200);
    expect(ev.sentinel).toBe(true);
  }, 1_500_000);
});
