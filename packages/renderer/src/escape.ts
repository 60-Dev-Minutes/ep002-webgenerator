import { isSafeUrl } from "@siteforge/contracts";

const HTML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };

/** Escape for HTML text nodes AND quoted attribute values. Every dynamic string goes through this. */
export function esc(value: unknown): string {
  return String(value ?? "").replace(/[&<>"'`]/g, (c) => HTML_ESCAPES[c]!);
}

/** Validated URL for href/src. Unsafe values become "#" and are never emitted. */
export function safeHref(value: string | undefined | null): string {
  if (!value || !isSafeUrl(value)) return "#";
  return esc(value);
}

/** Escape for XML (SVG, sitemap). */
export const escXml = esc;

/** Tagged template that leaves nested `Html` alone and escapes everything else. */
export class Html {
  constructor(readonly value: string) {}
  toString() {
    return this.value;
  }
}

export function html(strings: TemplateStringsArray, ...values: unknown[]): Html {
  let out = strings[0]!;
  values.forEach((v, i) => {
    out += render(v) + strings[i + 1]!;
  });
  return new Html(out);
}

function render(v: unknown): string {
  if (v instanceof Html) return v.value;
  if (Array.isArray(v)) return v.map(render).join("");
  if (v === null || v === undefined || v === false) return "";
  return esc(v);
}

export const raw = (s: string) => new Html(s);
export const join = (parts: Html[], sep = "") => new Html(parts.map((p) => p.value).join(sep));
