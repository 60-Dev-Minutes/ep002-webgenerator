import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { api, signIn } from "./helpers.js";
import { hotp, base32Decode, verifyTotp } from "../src/totp.js";

describe("TOTP (RFC 6238)", () => {
  it("matches the RFC test vector", async () => {
    const secret = new TextEncoder().encode("12345678901234567890");
    expect(await hotp(secret, Math.floor(59 / 30), 8)).toBe("94287082");
    expect(await verifyTotp(secret, "287082", 59_000)).toBe(1);
    expect(await verifyTotp(secret, "000000", 59_000)).toBeNull();
  });
});

describe("admin MFA enforcement", () => {
  it("requires enrollment, a valid code, and a fresh step-up; rejects replayed codes", async () => {
    const cookie = await signIn("admin@example.test");
    const me = (await (await api("/api/v1/me", { cookie })).json()) as { id: string };
    await env.DB.prepare("INSERT INTO platform_admins (user_id, role, created_at) VALUES (?, 'admin', ?)").bind(me.id, new Date().toISOString()).run();

    const blocked = await api("/api/v1/admin/status", { cookie });
    expect(blocked.status).toBe(403);
    expect(((await blocked.json()) as { error: { message: string } }).error.message).toContain("MFA_ENROLLMENT_REQUIRED");

    const enroll = (await (await api("/api/v1/admin/mfa/enroll", { method: "POST", cookie, json: {} })).json()) as { secret: string; otpauthUri: string };
    expect(enroll.otpauthUri).toMatch(/^otpauth:\/\/totp\/SiteForge:/);
    const secret = base32Decode(enroll.secret);
    const now = Math.floor(Date.now() / 1000 / 30);

    expect((await api("/api/v1/admin/mfa/verify", { method: "POST", cookie, json: { code: "123456" === (await hotp(secret, now)) ? "654321" : "123456" } })).status).toBe(403);
    const code = await hotp(secret, now);
    expect((await api("/api/v1/admin/mfa/verify", { method: "POST", cookie, json: { code } })).status).toBe(200);
    // replay of the same code is rejected
    expect((await api("/api/v1/admin/mfa/verify", { method: "POST", cookie, json: { code } })).status).toBe(403);

    expect((await api("/api/v1/admin/status", { cookie })).status).toBe(200);
    const flag = await api("/api/v1/admin/flags", { method: "POST", cookie, json: { key: "ai_generation", enabled: false, reason: "test kill switch" } });
    expect(flag.status).toBe(200);
    // another session (no step-up) cannot mutate
    const cookie2 = await signIn("admin@example.test");
    expect((await api("/api/v1/admin/flags", { method: "POST", cookie: cookie2, json: { key: "ai_generation", enabled: true, reason: "x x x" } })).status).toBe(403);
    // secret is stored sealed, not in plain base32
    const row = await env.DB.prepare("SELECT secret_enc FROM admin_totp WHERE user_id = ?").bind(me.id).first<{ secret_enc: string }>();
    expect(row!.secret_enc).not.toContain(enroll.secret);
    await env.DB.prepare("UPDATE feature_flags SET enabled = 1 WHERE key = 'ai_generation'").run();
  });
});
