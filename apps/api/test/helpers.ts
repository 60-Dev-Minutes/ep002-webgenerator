import { SELF } from "cloudflare:test";

export const ORIGIN = "http://localhost:8787";

export async function api(path: string, init: RequestInit & { cookie?: string; json?: unknown; idem?: string } = {}) {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("Cookie", init.cookie);
  if (init.json !== undefined) headers.set("Content-Type", "application/json");
  if (init.idem) headers.set("Idempotency-Key", init.idem);
  if (init.method && init.method !== "GET" && !headers.has("Origin")) headers.set("Origin", ORIGIN);
  return SELF.fetch(`${ORIGIN}${path}`, { ...init, headers, body: init.json !== undefined ? JSON.stringify(init.json) : init.body, redirect: "manual" });
}

/** Full passwordless flow: request link → read dev outbox → open link → session cookie. */
let ipCounter = 10;
export async function signIn(email: string): Promise<string> {
  // Each simulated user comes from a different client IP, as in production (rate limits are per IP).
  const ip = `203.0.113.${ipCounter++}`;
  const r = await api("/api/auth/sign-in/magic-link", { method: "POST", json: { email, callbackURL: "/" }, headers: { "cf-connecting-ip": ip } });
  if (r.status !== 200) throw new Error(`magic link request failed ${r.status} ${await r.text()}`);
  const outbox = (await (await api("/api/v1/dev/outbox")).json()) as { items: { to: string; text: string }[] };
  const mail = [...outbox.items].reverse().find((m) => m.to === email);
  if (!mail) throw new Error("no magic link email");
  const url = mail.text.match(/https?:\/\/\S+/)![0];
  const v = await SELF.fetch(url.replace(/^https?:\/\/[^/]+/, ORIGIN), { redirect: "manual", headers: { "cf-connecting-ip": ip } });
  const cookies = v.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  if (!cookies.includes("session_token")) throw new Error(`no session cookie (${v.status})`);
  return cookies;
}

export async function seedFlags() {
  await api("/api/v1/dev/seed-flags", { method: "POST" });
}

export const fullQuestionnaire = {
  businessName: "Kōwhai Garden Studio",
  description: "A small Wellington studio designing low-maintenance native gardens.",
  goals: ["leads"],
  defaultLocale: "en-NZ",
  locales: ["en-NZ", "et"],
};
