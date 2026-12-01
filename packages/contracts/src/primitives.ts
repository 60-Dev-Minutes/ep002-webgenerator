import { z } from "zod";

/** Control characters other than tab/newline are never accepted in user or AI text. */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/;

export const safeText = (max: number) =>
  z
    .string()
    .max(max)
    .refine((s) => !CONTROL_CHARS.test(s), { message: "Contains control or bidi-override characters" });

export const nonEmptyText = (max: number) => safeText(max).refine((s) => s.trim().length > 0, { message: "Required" });

/** Opaque identifiers: ULID-like / UUID / short slug ids we generate. */
export const IdSchema = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "Invalid id");

/** Stable section/page/field ids inside a site document. */
export const LocalIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/, "Invalid local id");

export const HexColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Expected #RRGGBB");

/**
 * BCP 47 language tag, restricted to the common subset: language[-Script][-REGION].
 * e.g. en, en-NZ, et, ar, zh-Hant-TW.
 */
export const LocaleSchema = z.string().regex(/^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?$/, "Invalid BCP 47 locale");
export type Locale = z.infer<typeof LocaleSchema>;

const SAFE_PROTOCOLS = ["https:", "http:", "mailto:", "tel:"] as const;

/**
 * URL allowlist for anything rendered into an href/src:
 *  - absolute http(s), mailto:, tel:
 *  - site-internal paths starting with a single "/" and in-page anchors "#id"
 * Rejects javascript:, data:, vbscript:, protocol-relative "//host", backslashes and whitespace tricks.
 */
export function isSafeUrl(value: string): boolean {
  if (value.length === 0 || value.length > 2048) return false;
  if (/[\s\\<>"'`]/.test(value)) return false;
  if (value.startsWith("#")) return /^#[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value);
  if (value.startsWith("/")) return !value.startsWith("//") && /^\/[A-Za-z0-9\-._~/%?=&#+]*$/.test(value);
  try {
    const u = new URL(value);
    if (!(SAFE_PROTOCOLS as readonly string[]).includes(u.protocol)) return false;
    if ((u.protocol === "https:" || u.protocol === "http:") && (!u.hostname || u.username || u.password)) return false;
    return true;
  } catch {
    return false;
  }
}

export const SafeUrlSchema = z.string().refine(isSafeUrl, { message: "URL not allowed" });

/** Money is always integer minor units + ISO 4217 currency. */
export const MoneySchema = z.object({
  amountMinor: z.number().int().nonnegative(),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
export type Money = z.infer<typeof MoneySchema>;

export const EmailSchema = z.email().max(254);

export const normalizeEmail = (email: string) => email.trim().toLowerCase().normalize("NFC");
