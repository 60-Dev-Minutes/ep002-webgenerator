import { betterAuth } from "better-auth";
import { magicLink, twoFactor, captcha } from "better-auth/plugins";
import { magicLinkEmail } from "@siteforge/providers";
import { flagEnabled } from "@siteforge/db";
import type { ApiEnv } from "./env.js";
import { mailer } from "./http.js";

/**
 * Better Auth on D1. Passwordless magic links (a used link verifies the email address).
 * Admins additionally need TOTP two-factor (enforced on admin routes). Cookies are host-only,
 * HttpOnly, Secure (on https) and SameSite=Lax, so they never reach customer sites (different registrable domains).
 */
export function createAuth(env: ApiEnv) {
  // Fail closed: never fall back to a library default secret.
  if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32) throw new Error("AUTH_SECRET is missing or too short");
  const secure = env.APP_ORIGIN.startsWith("https://");
  return betterAuth({
    appName: "SiteForge",
    database: env.DB,
    secret: env.AUTH_SECRET,
    baseURL: env.APP_ORIGIN,
    basePath: "/api/auth",
    trustedOrigins: [env.APP_ORIGIN],
    emailAndPassword: { enabled: false },
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24, freshAge: 60 * 10 },
    rateLimit: { enabled: true, storage: "database", window: 60, max: env.ENVIRONMENT === "local" ? 1000 : 30, customRules: { "/sign-in/magic-link": { window: 300, max: env.ENVIRONMENT === "local" ? 200 : 5 } } },
    advanced: {
      useSecureCookies: secure,
      cookiePrefix: "sf",
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    plugins: [
      magicLink({
        expiresIn: 15 * 60,
        disableSignUp: false,
        sendMagicLink: async ({ email, url }) => {
          // Account creation can stay closed until email/budget/abuse readiness is verified.
          if (env.ENVIRONMENT !== "local" && !(await flagEnabled(env.DB, "public_signup"))) {
            const existing = await env.DB.prepare(`SELECT id FROM "user" WHERE email = ?`).bind(email.toLowerCase()).first();
            if (!existing) return; // uniform response: no account enumeration, no email sent
          }
          const r = await mailer(env).send({ to: email, ...magicLinkEmail(url) });
          // Never log the address or link; only the outcome.
          console.log(JSON.stringify({ level: r.ok ? "info" : "error", msg: "magic_link_email", ok: r.ok, reason: r.ok ? undefined : r.reason }));
        },
      }),
      twoFactor({ issuer: "SiteForge" }),
      // Bot protection on the only unauthenticated, email-sending endpoint. Enabled when a secret is configured.
      ...(env.TURNSTILE_SECRET_KEY
        ? [captcha({ provider: "cloudflare-turnstile", secretKey: env.TURNSTILE_SECRET_KEY, endpoints: ["/sign-in/magic-link"], expectedAction: "sign-in", allowedHostnames: [new URL(env.APP_ORIGIN).hostname] })]
        : []),
    ],
  });
}
