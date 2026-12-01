import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex } from "@noble/hashes/utils.js";

/**
 * Cloudflare Pages Direct Upload via REST (same protocol as `wrangler pages deploy`):
 *   1. GET  /accounts/:a/pages/projects/:p/upload-token          → scoped JWT
 *   2. POST /pages/assets/check-missing   (Bearer JWT)           → hashes to upload
 *   3. POST /pages/assets/upload          (Bearer JWT, base64)    → upload buckets
 *   4. POST /pages/assets/upsert-hashes   (Bearer JWT)
 *   5. POST /accounts/:a/pages/projects/:p/deployments (multipart: manifest, branch, _headers)
 * No shell, no subprocess, no user input in URLs except validated project names.
 * Generated sites contain no Functions/_worker.js: only static files.
 */

export interface StaticFile {
  path: string; // relative, e.g. "index.html", "assets/site.abc.css"
  contentType: string;
  bytes: Uint8Array;
}

export interface DeployResult {
  providerProject: string;
  deploymentId: string;
  /** Immutable per-deployment URL. */
  url: string;
  /** Stable project URL (production alias). */
  aliasUrl: string;
  provider: "cloudflare_pages" | "fixture";
}

export interface Deployer {
  readonly name: "cloudflare_pages" | "fixture";
  ensureProject(projectName: string): Promise<{ subdomain: string }>;
  deploy(projectName: string, files: StaticFile[], meta: { commitMessage: string }): Promise<DeployResult>;
  status(projectName: string, deploymentId: string): Promise<"active" | "building" | "failure" | "unknown">;
  deleteProject(projectName: string): Promise<void>;
  /** Count of Pages projects in the account (for capacity management). */
  countProjects(): Promise<number>;
}

const API = "https://api.cloudflare.com/client/v4";
const PROJECT_NAME = /^[a-z0-9][a-z0-9-]{0,56}[a-z0-9]$/;
const MAX_BUCKET_BYTES = 40 * 1024 * 1024;
const MAX_BUCKET_FILES = 2000;
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const SPECIAL = new Set(["_headers", "_redirects", "_routes.json", "_worker.js"]);

export class PagesError extends Error {
  constructor(message: string, readonly retryable: boolean, readonly code?: number) {
    super(message);
  }
}

/** Same scheme as wrangler: blake3(base64(content) + extension), first 32 hex chars. */
export function pagesAssetHash(bytes: Uint8Array, path: string): string {
  const ext = path.includes(".") ? path.slice(path.lastIndexOf(".") + 1) : "";
  const enc = new TextEncoder();
  return bytesToHex(blake3(enc.encode(toBase64(bytes) + ext))).slice(0, 32);
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export class CloudflarePagesDeployer implements Deployer {
  readonly name = "cloudflare_pages" as const;
  constructor(private readonly cfg: { accountId: string; apiToken: string; fetcher?: typeof fetch }) {}

  private async call<T>(path: string, init: RequestInit & { auth?: string } = {}): Promise<T> {
    const f = this.cfg.fetcher ?? fetch;
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${init.auth ?? this.cfg.apiToken}`);
    const res = await f(`${API}${path}`, { ...init, headers });
    let body: { success?: boolean; result?: T; errors?: { code: number; message: string }[] };
    try {
      body = await res.json();
    } catch {
      throw new PagesError(`Pages API ${res.status} (non-JSON)`, res.status >= 500 || res.status === 429);
    }
    if (!res.ok || body.success === false) {
      const err = body.errors?.[0];
      throw new PagesError(`Pages API ${res.status}: ${err?.message ?? "error"}`.slice(0, 300), res.status >= 500 || res.status === 429, err?.code);
    }
    return body.result as T;
  }

  async ensureProject(projectName: string): Promise<{ subdomain: string }> {
    if (!PROJECT_NAME.test(projectName)) throw new PagesError("Invalid Pages project name", false);
    try {
      const p = await this.call<{ subdomain: string }>(`/accounts/${this.cfg.accountId}/pages/projects/${projectName}`);
      return { subdomain: p.subdomain };
    } catch (e) {
      if (!(e instanceof PagesError) || !/404|8000007|not found/i.test(e.message + e.code)) throw e;
    }
    const p = await this.call<{ subdomain: string }>(`/accounts/${this.cfg.accountId}/pages/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: projectName, production_branch: "main" }),
    });
    return { subdomain: p.subdomain };
  }

  async deploy(projectName: string, files: StaticFile[], meta: { commitMessage: string }): Promise<DeployResult> {
    if (!PROJECT_NAME.test(projectName)) throw new PagesError("Invalid Pages project name", false);
    const assets = files.filter((f) => !SPECIAL.has(f.path));
    if (files.some((f) => f.path === "_worker.js" || f.path.startsWith("functions/"))) throw new PagesError("Executable code is not allowed in generated sites", false);
    for (const f of assets) {
      if (f.bytes.length > MAX_FILE_BYTES) throw new PagesError(`File too large: ${f.path}`, false);
      if (f.path.includes("..") || f.path.startsWith("/")) throw new PagesError(`Unsafe path ${f.path}`, false);
    }
    const hashed = assets.map((f) => ({ ...f, hash: pagesAssetHash(f.bytes, f.path) }));
    const { jwt } = await this.call<{ jwt: string }>(`/accounts/${this.cfg.accountId}/pages/projects/${projectName}/upload-token`);
    const missing = new Set(
      await this.call<string[]>(`/pages/assets/check-missing`, { method: "POST", auth: jwt, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hashes: [...new Set(hashed.map((h) => h.hash))] }) }),
    );
    const toUpload = [...new Map(hashed.filter((h) => missing.has(h.hash)).map((h) => [h.hash, h])).values()].sort((a, b) => b.bytes.length - a.bytes.length);
    const buckets: (typeof toUpload)[] = [];
    let cur: typeof toUpload = [];
    let size = 0;
    for (const f of toUpload) {
      if (cur.length && (size + f.bytes.length > MAX_BUCKET_BYTES || cur.length >= MAX_BUCKET_FILES)) { buckets.push(cur); cur = []; size = 0; }
      cur.push(f);
      size += f.bytes.length;
    }
    if (cur.length) buckets.push(cur);
    for (const bucket of buckets) {
      await this.call(`/pages/assets/upload`, {
        method: "POST",
        auth: jwt,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bucket.map((f) => ({ key: f.hash, value: toBase64(f.bytes), metadata: { contentType: f.contentType }, base64: true }))),
      });
    }
    await this.call(`/pages/assets/upsert-hashes`, { method: "POST", auth: jwt, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hashes: hashed.map((h) => h.hash) }) });
    const manifest = Object.fromEntries(hashed.map((h) => [`/${h.path}`, h.hash]));
    const form = new FormData();
    form.append("manifest", JSON.stringify(manifest));
    form.append("branch", "main");
    form.append("commit_message", meta.commitMessage.slice(0, 300));
    const headersFile = files.find((f) => f.path === "_headers");
    if (headersFile) form.append("_headers", new File([new Uint8Array(headersFile.bytes)], "_headers"));
    const redirects = files.find((f) => f.path === "_redirects");
    if (redirects) form.append("_redirects", new File([new Uint8Array(redirects.bytes)], "_redirects"));
    const dep = await this.call<{ id: string; url: string; aliases?: string[] | null; project_name: string }>(`/accounts/${this.cfg.accountId}/pages/projects/${projectName}/deployments`, { method: "POST", body: form });
    return { providerProject: projectName, deploymentId: dep.id, url: dep.url, aliasUrl: `https://${projectName}.pages.dev`, provider: "cloudflare_pages" };
  }

  async status(projectName: string, deploymentId: string) {
    const d = await this.call<{ latest_stage?: { name: string; status: string } }>(`/accounts/${this.cfg.accountId}/pages/projects/${projectName}/deployments/${encodeURIComponent(deploymentId)}`);
    const s = d.latest_stage;
    if (!s) return "unknown" as const;
    if (s.status === "failure") return "failure" as const;
    if (s.name === "deploy" && s.status === "success") return "active" as const;
    return "building" as const;
  }

  async deleteProject(projectName: string): Promise<void> {
    if (!PROJECT_NAME.test(projectName)) throw new PagesError("Invalid Pages project name", false);
    await this.call(`/accounts/${this.cfg.accountId}/pages/projects/${projectName}`, { method: "DELETE" });
  }

  async countProjects(): Promise<number> {
    let total = 0;
    for (let page = 1; page < 20; page++) {
      const f = this.cfg.fetcher ?? fetch;
      const res = await f(`${API}/accounts/${this.cfg.accountId}/pages/projects?page=${page}&per_page=10`, { headers: { Authorization: `Bearer ${this.cfg.apiToken}` } });
      const body = (await res.json()) as { result?: unknown[]; result_info?: { total_count?: number } };
      if (body.result_info?.total_count !== undefined) return body.result_info.total_count;
      total += body.result?.length ?? 0;
      if ((body.result?.length ?? 0) < 10) break;
    }
    return total;
  }
}

/**
 * FIXTURE deployer: stores the bundle in memory/R2 and returns a fake (clearly labelled) URL.
 * Used for local development and tests. Never presented as a real deployment.
 */
export class FixtureDeployer implements Deployer {
  readonly name = "fixture" as const;
  readonly deployments = new Map<string, { project: string; files: StaticFile[] }>();
  private n = 0;
  constructor(private readonly opts: { failNext?: boolean } = {}) {}
  async ensureProject(projectName: string) {
    return { subdomain: `${projectName}.fixture.invalid` };
  }
  async deploy(projectName: string, files: StaticFile[]): Promise<DeployResult> {
    if (this.opts.failNext) { this.opts.failNext = false; throw new PagesError("Injected fixture deployment failure", true); }
    const id = `fixture-${++this.n}`;
    this.deployments.set(id, { project: projectName, files });
    return { providerProject: projectName, deploymentId: id, url: `https://${id}.${projectName}.fixture.invalid`, aliasUrl: `https://${projectName}.fixture.invalid`, provider: "fixture" };
  }
  async status() {
    return "active" as const;
  }
  async deleteProject() {}
  async countProjects() {
    return new Set([...this.deployments.values()].map((d) => d.project)).size;
  }
}
