import { describe, expect, it } from "vitest";
import { verifyTurnstile } from "../src/http.js";

const env = { ENVIRONMENT: "staging" as const, TURNSTILE_SECRET_KEY: "secret", APP_ORIGIN: "https://siteforge.kratt.nz" };
const fake = (body: object): typeof fetch => async () => Response.json(body);

describe("verifyTurnstile", () => {
  it("accepts only a successful token for the same action and hostname", async () => {
    expect(await verifyTurnstile(env, "t", "plan-interest", undefined, fake({ success: true, action: "plan-interest", hostname: "siteforge.kratt.nz" }))).toEqual({ ok: true });
    expect(await verifyTurnstile(env, "t", "plan-interest", undefined, fake({ success: true, action: "sign-in", hostname: "siteforge.kratt.nz" }))).toEqual({ ok: false, reason: "action_mismatch" });
    expect(await verifyTurnstile(env, "t", "plan-interest", undefined, fake({ success: true, action: "plan-interest", hostname: "evil.example" }))).toEqual({ ok: false, reason: "hostname_mismatch" });
    expect(await verifyTurnstile(env, "t", "plan-interest", undefined, fake({ success: false, "error-codes": ["invalid-input-response"] }))).toEqual({ ok: false, reason: "invalid-input-response" });
    expect(await verifyTurnstile(env, undefined, "plan-interest", undefined, fake({}))).toEqual({ ok: false, reason: "missing_token" });
  });
  it("fails closed without a secret outside local development", async () => {
    expect(await verifyTurnstile({ ...env, TURNSTILE_SECRET_KEY: undefined }, "t", "x", undefined)).toEqual({ ok: false, reason: "captcha_not_configured" });
    expect(await verifyTurnstile({ ...env, ENVIRONMENT: "local" as const, TURNSTILE_SECRET_KEY: undefined }, undefined, "x", undefined)).toEqual({ ok: true });
  });
});
