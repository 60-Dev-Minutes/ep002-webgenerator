/**
 * Real-provider spikes (stage 0). Skipped unless SPIKE=1 with credentials in the environment.
 * Evidence is written to the scratch directory given by SPIKE_OUT (never committed).
 */
import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { renderSite } from "@siteforge/renderer";
import { fixtureSite } from "@siteforge/testing";
import { CloudflarePagesDeployer, CloudflareRegistrar, type StaticFile } from "../src/index.js";

const on = process.env.SPIKE === "1";
const acct = process.env.CLOUDFLARE_ACCOUNT_ID ?? "";
const token = process.env.CLOUDFLARE_API_TOKEN ?? "";
const out = (name: string, data: unknown) => process.env.SPIKE_OUT && writeFileSync(`${process.env.SPIKE_OUT}/${name}.json`, JSON.stringify(data, null, 2));

describe.skipIf(!on)("staging spikes (real providers)", () => {
  it("Pages Direct Upload: create project, upload, deploy, verify noindex demo site", async () => {
    const site = fixtureSite();
    const r = renderSite(site, { mode: "demo", siteId: "s_spike_0001", publicApiOrigin: "https://forms.siteforge.kratt.nz", frameAncestor: "https://siteforge.kratt.nz" });
    const files: StaticFile[] = r.files.map((f) => {
      if (f.kind === "text") return { path: f.path, contentType: f.contentType, bytes: new TextEncoder().encode(f.content) };
      if (f.kind === "font") return { path: f.path, contentType: f.contentType, bytes: new Uint8Array(readFileSync(new URL(`../../renderer/fonts/${f.source}`, import.meta.url))) };
      return { path: f.path, contentType: f.contentType, bytes: new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900"><rect width="1200" height="900" fill="#2F5D50"/></svg>`) };
    });
    const d = new CloudflarePagesDeployer({ accountId: acct, apiToken: token });
    const name = "sf-stg-spike-demo";
    const proj = await d.ensureProject(name);
    const t0 = Date.now();
    const dep = await d.deploy(name, files, { commitMessage: "SiteForge stage-0 spike" });
    let status = "building";
    for (let i = 0; i < 40 && status !== "active"; i++) {
      status = await d.status(name, dep.deploymentId);
      if (status === "failure") break;
      if (status !== "active") await new Promise((res) => setTimeout(res, 3000));
    }
    expect(status).toBe("active");
    let res: Response | null = null;
    for (let i = 0; i < 20; i++) {
      res = await fetch(dep.url).catch(() => null);
      if (res?.status === 200) break;
      await new Promise((r2) => setTimeout(r2, 3000));
    }
    const html = await res!.text();
    const et = await fetch(`${dep.url}/et/`);
    const evidence = {
      project: name, subdomain: proj.subdomain, deploymentId: dep.deploymentId, url: dep.url, elapsedMs: Date.now() - t0, files: files.length,
      status: res!.status, xRobots: res!.headers.get("x-robots-tag"), csp: res!.headers.get("content-security-policy"), hasSentinel: html.includes('data-sf-site="s_spike_0001"'), hasNoindexMeta: html.includes("noindex"), etStatus: et.status, etLang: (await et.text()).match(/<html lang="([^"]+)"/)?.[1],
    };
    out("pages-spike", evidence);
    expect(evidence.status).toBe(200);
    expect(evidence.xRobots).toContain("noindex");
    expect(evidence.hasSentinel).toBe(true);
    expect(evidence.etLang).toBe("et");
  }, 300_000);

  it("Registrar sandbox: search, definitive check, unsupported/premium handling", async () => {
    const r = new CloudflareRegistrar("sandbox", { accountId: acct, apiToken: token });
    const search = await r.search("kowhaigardenstudio", 5);
    const check = await r.check(["kowhaigardenstudio-sf-test.com", "example.com"]);
    out("registrar-sandbox-search-check", { search, check });
    expect(Array.isArray(search)).toBe(true);
    expect(check.find((c) => c.domain === "example.com")?.registrable).toBe(false);
  }, 120_000);
});
