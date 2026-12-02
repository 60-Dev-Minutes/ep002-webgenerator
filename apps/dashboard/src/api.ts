/** Thin, typed fetch wrapper for /api/v1. Same-origin cookies only; errors keep the server envelope. */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fieldErrors?: Record<string, string[]>,
    readonly requestId?: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export function newIdempotencyKey(prefix = "ui"): string {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return `${prefix}-${[...b].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

export async function api<T = unknown>(path: string, init: { method?: string; json?: unknown; body?: BodyInit; idem?: string; headers?: Record<string, string> } = {}): Promise<T> {
  const headers: Record<string, string> = { ...(init.headers ?? {}) };
  if (init.json !== undefined) headers["Content-Type"] = "application/json";
  if (init.idem) headers["Idempotency-Key"] = init.idem;
  const res = await fetch(path.startsWith("/api") ? path : `/api/v1${path}`, {
    method: init.method ?? (init.json !== undefined || init.body ? "POST" : "GET"),
    headers,
    body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    credentials: "same-origin",
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const e = (data as { error?: { code: string; message: string; fieldErrors?: Record<string, string[]>; requestId?: string } & Record<string, unknown> } | null)?.error;
    throw new ApiError(res.status, e?.code ?? "HTTP_" + res.status, e?.message ?? `Request failed (${res.status})`, e?.fieldErrors, e?.requestId, e ?? {});
  }
  return data as T;
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.requestId ? `${e.message} (ref ${e.requestId.slice(0, 8)})` : e.message;
  return e instanceof Error ? e.message : "Something went wrong";
}

// ---- Shared response types (subset of server DTOs) ----
export interface Me { id: string; email: string; name: string; tenantId: string; platformRole: string | null; environment: string; demoMode: boolean; twoFactorEnabled: boolean }
export interface Entitlements { plan: string; sources: string[]; capabilities: string[]; testMode: boolean; credits: { balance: number }; sponsorship: { status: string; validUntil: string | null } }
export interface Project { id: string; name: string; slug: string; status: string; questionnaireVersion: number; selectedConceptId: string | null; activeDemoRevisionId: string | null; headRevisionVersion: number; publicSiteId: string; expiresAt: string | null; createdAt: string; updatedAt: string }
export interface JobView { id: string; kind: string; status: string; progress: { stage?: string; pct?: number; attempt?: number }; createdAt?: string; result: Record<string, unknown> | null; error: { code: string; message: string } | null; steps: { step: string; status: string; attempts: number; error: string | null }[]; cost: { totalMicros: number; calls: number; models: string[] } }
