/**
 * Cloudflare Registrar API (beta) + sandbox. Real registration is irreversible spend: the live mode is only
 * constructed when the environment flag AND operator approval allow it, and it is never retried blindly.
 */

export interface DomainQuote {
  domain: string;
  registrable: boolean;
  reason?: string;
  tier?: "standard" | "premium";
  currency?: string;
  registrationCost?: string;
  renewalCost?: string;
}

export type RegistrationState = "pending" | "in_progress" | "action_required" | "blocked" | "succeeded" | "failed";

export interface RegistrantContact {
  email: string;
  phone: string;
  postal_info: { name: string; organization?: string; address: { street: string; city: string; state: string; postal_code: string; country_code: string } };
}

export interface Registrar {
  readonly mode: "sandbox" | "live" | "fixture";
  search(q: string, limit: number): Promise<DomainQuote[]>;
  check(domains: string[]): Promise<DomainQuote[]>;
  register(domain: string, registrant: RegistrantContact | null): Promise<{ state: RegistrationState; httpStatus: number; error?: string }>;
  registrationStatus(domain: string): Promise<{ state: RegistrationState; error?: string } | null>;
}

export class RegistrarError extends Error {
  constructor(message: string, readonly retryable: boolean, readonly status?: number) {
    super(message);
  }
}

const API = "https://api.cloudflare.com/client/v4";
const DOMAIN = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

type Raw = { name: string; registrable: boolean; reason?: string; tier?: "standard" | "premium"; pricing?: { currency: string; registration_cost: string; renewal_cost: string } };
const toQuote = (d: Raw): DomainQuote => ({ domain: d.name, registrable: d.registrable, reason: d.reason, tier: d.tier, currency: d.pricing?.currency, registrationCost: d.pricing?.registration_cost, renewalCost: d.pricing?.renewal_cost });

export class CloudflareRegistrar implements Registrar {
  constructor(readonly mode: "sandbox" | "live", private readonly cfg: { accountId: string; apiToken: string; fetcher?: typeof fetch }) {}

  private base() {
    return `${API}/accounts/${this.cfg.accountId}/${this.mode === "sandbox" ? "registrar-sandbox" : "registrar"}`;
  }

  private async call<T>(path: string, init: RequestInit = {}): Promise<{ status: number; result: T | null; error?: string }> {
    const f = this.cfg.fetcher ?? fetch;
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${this.cfg.apiToken}`);
    if (init.body) headers.set("Content-Type", "application/json");
    let res: Response;
    try {
      res = await f(`${this.base()}${path}`, { ...init, headers });
    } catch (e) {
      throw new RegistrarError(`Registrar unreachable: ${e instanceof Error ? e.message : "network"}`, true);
    }
    const body = (await res.json().catch(() => ({}))) as { result?: T; errors?: { message: string }[] };
    if (!res.ok) return { status: res.status, result: null, error: body.errors?.[0]?.message ?? `HTTP ${res.status}` };
    return { status: res.status, result: body.result ?? null };
  }

  async search(q: string, limit: number) {
    const r = await this.call<{ domains: Raw[] }>(`/domain-search?q=${encodeURIComponent(q.slice(0, 63))}&limit=${Math.min(Math.max(limit, 1), 20)}`);
    if (!r.result) throw new RegistrarError(r.error ?? "search failed", r.status >= 500);
    return r.result.domains.map(toQuote);
  }

  async check(domains: string[]) {
    const valid = domains.filter((d) => DOMAIN.test(d)).slice(0, 20);
    if (!valid.length) return [];
    const r = await this.call<{ domains: Raw[] }>(`/domain-check`, { method: "POST", body: JSON.stringify({ domains: valid }) });
    if (!r.result) throw new RegistrarError(r.error ?? "check failed", r.status >= 500);
    return r.result.domains.map(toQuote);
  }

  async register(domain: string, registrant: RegistrantContact | null) {
    if (!DOMAIN.test(domain)) throw new RegistrarError("Invalid domain", false);
    const body: Record<string, unknown> = { domain_name: domain };
    if (registrant) body.contacts = { registrant };
    // Async preference: we always poll rather than holding the request open.
    const r = await this.call<{ state: RegistrationState; error?: { message: string } }>(`/registrations`, { method: "POST", body: JSON.stringify(body), headers: { Prefer: "respond-async" } });
    if (!r.result) return { state: "failed" as const, httpStatus: r.status, error: r.error };
    return { state: r.result.state, httpStatus: r.status, error: r.result.error?.message };
  }

  async registrationStatus(domain: string) {
    const r = await this.call<{ state: RegistrationState; error?: { message: string } }>(`/registrations/${encodeURIComponent(domain)}/registration-status`);
    if (r.status === 404) return null;
    if (!r.result) throw new RegistrarError(r.error ?? "status failed", r.status >= 500);
    return { state: r.result.state, error: r.result.error?.message };
  }
}

/** FIXTURE registrar for tests: deterministic availability, no network. */
export class FixtureRegistrar implements Registrar {
  readonly mode = "fixture" as const;
  readonly registered = new Set<string>();
  async search(q: string, limit: number) {
    const base = q.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40) || "example";
    return ["com", "net", "nz"].slice(0, limit).map((tld) => this.quote(`${base}.${tld}`));
  }
  async check(domains: string[]) {
    return domains.map((d) => this.quote(d));
  }
  private quote(d: string): DomainQuote {
    if (d.endsWith(".nz")) return { domain: d, registrable: false, reason: "extension_not_supported_via_api" };
    if (d.startsWith("taken") || this.registered.has(d)) return { domain: d, registrable: false, reason: "domain_unavailable" };
    return { domain: d, registrable: true, tier: "standard", currency: "USD", registrationCost: "10.44", renewalCost: "10.44" };
  }
  async register(domain: string) {
    if (this.registered.has(domain)) return { state: "failed" as const, httpStatus: 409, error: "already registered" };
    this.registered.add(domain);
    return { state: "succeeded" as const, httpStatus: 201 };
  }
  async registrationStatus(domain: string) {
    return this.registered.has(domain) ? { state: "succeeded" as const } : null;
  }
}

/** Normalize a user-entered hostname to ASCII (punycode via URL), lower-case, no trailing dot. */
export function normalizeHostname(input: string): { ascii: string; display: string } | null {
  const trimmed = input.trim().toLowerCase().replace(/\.$/, "");
  if (!trimmed || trimmed.length > 253 || /[\s/:@?#\\*]/.test(trimmed)) return null;
  let ascii: string;
  try {
    ascii = new URL(`https://${trimmed}`).hostname;
  } catch {
    return null;
  }
  if (!DOMAIN.test(ascii)) return null; // rejects IPs, single labels, wildcards
  return { ascii, display: trimmed };
}

/** Hostnames that must never be attached to customer sites. */
export function isReservedHostname(ascii: string, platformDomains: string[]): boolean {
  const reserved = ["localhost", "pages.dev", "workers.dev", "cloudflare.com", "example.com", "example.net", "example.org", "invalid", "test"];
  return [...reserved, ...platformDomains].some((r) => ascii === r || ascii.endsWith(`.${r}`));
}
