/**
 * Custom domain association for Pages projects + ownership verification for external domains.
 * We never create, change or delete DNS records in customer zones: customers are told exactly which records
 * to add. Ownership proof = a one-time random TXT record, checked via DNS-over-HTTPS against a fixed resolver.
 */

const API = "https://api.cloudflare.com/client/v4";
const DOH = "https://cloudflare-dns.com/dns-query";

export interface PagesDomainStatus {
  status: "initializing" | "pending" | "active" | "deactivated" | "blocked" | "error" | "unknown";
  sslStatus?: string;
  verificationErrors?: string[];
}

export interface DomainAssociator {
  readonly name: "cloudflare_pages" | "fixture";
  associate(pagesProject: string, hostname: string): Promise<PagesDomainStatus>;
  status(pagesProject: string, hostname: string): Promise<PagesDomainStatus>;
  detach(pagesProject: string, hostname: string): Promise<void>;
}

export class CloudflarePagesDomains implements DomainAssociator {
  readonly name = "cloudflare_pages" as const;
  constructor(private readonly cfg: { accountId: string; apiToken: string; fetcher?: typeof fetch }) {}
  private async call<T>(path: string, init: RequestInit = {}): Promise<{ status: number; result: T | null; error?: string }> {
    const f = this.cfg.fetcher ?? fetch;
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${this.cfg.apiToken}`);
    if (init.body) headers.set("Content-Type", "application/json");
    const res = await f(`${API}/accounts/${this.cfg.accountId}/pages/projects${path}`, { ...init, headers });
    const body = (await res.json().catch(() => ({}))) as { result?: T; errors?: { message: string }[] };
    return { status: res.status, result: res.ok ? (body.result ?? null) : null, error: body.errors?.[0]?.message };
  }
  private map(r: { status?: string; validation_data?: { status?: string; error_message?: string }; verification_data?: { status?: string; error_message?: string } } | null): PagesDomainStatus {
    if (!r) return { status: "unknown" };
    const known = ["initializing", "pending", "active", "deactivated", "blocked", "error"];
    return {
      status: (known.includes(r.status ?? "") ? r.status : "unknown") as PagesDomainStatus["status"],
      sslStatus: r.validation_data?.status,
      verificationErrors: [r.validation_data?.error_message, r.verification_data?.error_message].filter((x): x is string => !!x),
    };
  }
  async associate(project: string, hostname: string) {
    const r = await this.call<Parameters<CloudflarePagesDomains["map"]>[0]>(`/${project}/domains`, { method: "POST", body: JSON.stringify({ name: hostname }) });
    if (!r.result && r.status !== 409) throw new Error(`Domain association failed: ${r.error ?? r.status}`);
    return r.result ? this.map(r.result) : this.status(project, hostname);
  }
  async status(project: string, hostname: string) {
    const r = await this.call<Parameters<CloudflarePagesDomains["map"]>[0]>(`/${project}/domains/${encodeURIComponent(hostname)}`);
    return this.map(r.result);
  }
  async detach(project: string, hostname: string) {
    const r = await this.call(`/${project}/domains/${encodeURIComponent(hostname)}`, { method: "DELETE" });
    if (!r.result && r.status !== 404 && r.status >= 300) throw new Error(`Detach failed: ${r.error ?? r.status}`);
  }
}

export class FixtureDomains implements DomainAssociator {
  readonly name = "fixture" as const;
  readonly attached = new Map<string, string>();
  async associate(project: string, hostname: string): Promise<PagesDomainStatus> {
    this.attached.set(hostname, project);
    return { status: "pending", sslStatus: "initializing" };
  }
  async status(_p: string, hostname: string): Promise<PagesDomainStatus> {
    return { status: this.attached.has(hostname) ? "active" : "unknown", sslStatus: "active" };
  }
  async detach(_p: string, hostname: string) {
    this.attached.delete(hostname);
  }
}

export const verificationRecordName = (hostname: string) => `_siteforge-verify.${hostname}`;

export interface TxtResolver {
  txt(name: string): Promise<string[]>;
}

/** DNS-over-HTTPS TXT lookup against a fixed resolver (no user-controlled fetch targets). */
export class DohResolver implements TxtResolver {
  // Wrap fetch: calling a stored global `fetch` as a method throws "Illegal invocation" in Workers.
  constructor(private readonly fetcher: (input: string, init?: RequestInit) => Promise<Response> = (i, n) => fetch(i, n)) {}
  async txt(name: string): Promise<string[]> {
    const res = await this.fetcher(`${DOH}?name=${encodeURIComponent(name)}&type=TXT`, { headers: { accept: "application/dns-json" } });
    if (!res.ok) return [];
    const body = (await res.json()) as { Answer?: { type: number; data: string }[] };
    return (body.Answer ?? []).filter((a) => a.type === 16).map((a) => a.data.replace(/^"|"$/g, "").replace(/"\s*"/g, ""));
  }
}

export class FixtureResolver implements TxtResolver {
  readonly records = new Map<string, string[]>();
  async txt(name: string) {
    return this.records.get(name) ?? [];
  }
}
