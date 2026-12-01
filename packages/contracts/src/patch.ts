import { z } from "zod";
import { LocalIdSchema, LocaleSchema, safeText } from "./primitives.js";
import { SectionSchema, SiteSchema, type Site, PageSeoSchema } from "./site.js";
import { ThemeSchema } from "./theme.js";
import { AppError } from "./errors.js";

/**
 * Typed edit operations. Used by both the structured CMS and AI edit proposals.
 * A patch is always applied to an explicit base revision version, and the result is fully re-validated.
 */
const FieldPath = z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*(\.(\d{1,2}|[a-zA-Z][a-zA-Z0-9]*)){0,4}$/, "Invalid field path");

export const PatchOpSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("set_field"), pageId: LocalIdSchema, sectionId: LocalIdSchema, locale: LocaleSchema, path: FieldPath, value: z.union([safeText(4000), z.boolean(), z.number()]) }).strict(),
  z.object({ op: z.literal("replace_section_content"), pageId: LocalIdSchema, sectionId: LocalIdSchema, locale: LocaleSchema, content: z.record(z.string(), z.unknown()) }).strict(),
  z.object({ op: z.literal("set_visibility"), pageId: LocalIdSchema, sectionId: LocalIdSchema, visible: z.boolean() }).strict(),
  z.object({ op: z.literal("move_section"), pageId: LocalIdSchema, sectionId: LocalIdSchema, toIndex: z.number().int().min(0).max(29) }).strict(),
  z.object({ op: z.literal("remove_section"), pageId: LocalIdSchema, sectionId: LocalIdSchema }).strict(),
  z.object({ op: z.literal("add_section"), pageId: LocalIdSchema, index: z.number().int().min(0).max(29), section: SectionSchema }).strict(),
  z.object({ op: z.literal("set_variant"), pageId: LocalIdSchema, sectionId: LocalIdSchema, variant: z.string().max(40) }).strict(),
  z.object({ op: z.literal("set_theme"), theme: ThemeSchema.partial() }).strict(),
  z.object({ op: z.literal("set_seo"), pageId: LocalIdSchema, locale: LocaleSchema, seo: PageSeoSchema }).strict(),
  z.object({ op: z.literal("set_locale_status"), locale: LocaleSchema, status: z.enum(["missing", "draft", "reviewed"]), enabled: z.boolean().optional() }).strict(),
]);
export type PatchOp = z.infer<typeof PatchOpSchema>;

export const PatchSchema = z.object({ baseVersion: z.number().int().positive(), ops: z.array(PatchOpSchema).min(1).max(100), summary: safeText(500).optional() }).strict();
export type Patch = z.infer<typeof PatchSchema>;

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

/** Pure function: returns a new validated site or throws AppError(VALIDATION_FAILED). Never mutates input. */
export function applyPatch(site: Site, ops: PatchOp[]): Site {
  const draft: Site = structuredClone(site);
  for (const op of ops) {
    switch (op.op) {
      case "set_theme":
        draft.theme = { ...draft.theme, ...op.theme, colors: { ...draft.theme.colors, ...(op.theme.colors ?? {}) }, fonts: { ...draft.theme.fonts, ...(op.theme.fonts ?? {}) } };
        break;
      case "set_locale_status": {
        const l = draft.locales.find((x) => x.code === op.locale);
        if (!l) throw new AppError("VALIDATION_FAILED", `Unknown locale ${op.locale}`);
        l.status = op.status;
        if (op.enabled !== undefined) l.enabled = op.enabled;
        break;
      }
      case "set_seo": {
        const page = findPage(draft, op.pageId);
        page.seo[op.locale] = op.seo;
        break;
      }
      case "add_section": {
        const page = findPage(draft, op.pageId);
        if (page.sections.some((s) => s.id === op.section.id)) throw new AppError("VALIDATION_FAILED", "Section id already exists");
        page.sections.splice(Math.min(op.index, page.sections.length), 0, op.section);
        break;
      }
      default: {
        const page = findPage(draft, op.pageId);
        const idx = page.sections.findIndex((s) => s.id === op.sectionId);
        if (idx < 0) throw new AppError("VALIDATION_FAILED", `Unknown section ${op.sectionId}`);
        const section = page.sections[idx]!;
        if (op.op === "set_visibility") section.visible = op.visible;
        else if (op.op === "remove_section") page.sections.splice(idx, 1);
        else if (op.op === "move_section") {
          page.sections.splice(idx, 1);
          page.sections.splice(Math.min(op.toIndex, page.sections.length), 0, section);
        } else if (op.op === "set_variant") (section as { variant: string }).variant = op.variant;
        else if (op.op === "replace_section_content") {
          (section.content as Record<string, unknown>)[op.locale] = op.content;
          section.provenance = { ...section.provenance };
        } else if (op.op === "set_field") {
          const content = (section.content as Record<string, Record<string, unknown>>)[op.locale] ?? structuredClone(firstContent(section.content));
          setPath(content, op.path, op.value);
          (section.content as Record<string, unknown>)[op.locale] = content;
          const root = op.path.split(".")[0]!;
          section.provenance = { ...section.provenance, [root]: "user" };
        }
      }
    }
  }
  const parsed = SiteSchema.safeParse(draft);
  if (!parsed.success) {
    throw new AppError("VALIDATION_FAILED", "Edit would produce an invalid site", { fieldErrors: flattenIssues(parsed.error.issues) });
  }
  return parsed.data;
}

function firstContent(content: Record<string, unknown>): Record<string, unknown> {
  const v = Object.values(content)[0];
  return (v as Record<string, unknown>) ?? {};
}

function findPage(site: Site, pageId: string) {
  const page = site.pages.find((p) => p.id === pageId);
  if (!page) throw new AppError("VALIDATION_FAILED", `Unknown page ${pageId}`);
  return page;
}

function setPath(obj: Record<string, unknown>, path: string, value: unknown) {
  const parts = path.split(".");
  let cur: Record<string, unknown> | unknown[] = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i]!;
    if (FORBIDDEN_KEYS.has(key)) throw new AppError("VALIDATION_FAILED", "Invalid path");
    const next: unknown = (cur as Record<string, unknown>)[key];
    if (next === undefined || next === null || typeof next !== "object") {
      throw new AppError("VALIDATION_FAILED", `Path ${path} does not exist`);
    }
    cur = next as Record<string, unknown>;
  }
  const last = parts[parts.length - 1]!;
  if (FORBIDDEN_KEYS.has(last)) throw new AppError("VALIDATION_FAILED", "Invalid path");
  (cur as Record<string, unknown>)[last] = value;
}

export function flattenIssues(issues: readonly { path: readonly PropertyKey[]; message: string }[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const i of issues) {
    const key = i.path.map(String).join(".") || "_";
    (out[key] ??= []).push(i.message);
  }
  return out;
}

/** Human-readable diff lines for review UI. */
export function describePatch(site: Site, ops: PatchOp[]): { op: string; target: string; before?: unknown; after?: unknown }[] {
  return ops.map((op) => {
    if (op.op === "set_field") {
      const section = site.pages.find((p) => p.id === op.pageId)?.sections.find((s) => s.id === op.sectionId);
      const content = (section?.content as Record<string, Record<string, unknown>> | undefined)?.[op.locale];
      const before = op.path.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined), content);
      return { op: op.op, target: `${op.pageId}/${op.sectionId} [${op.locale}] ${op.path}`, before, after: op.value };
    }
    if (op.op === "set_theme") return { op: op.op, target: "theme", before: site.theme, after: op.theme };
    if (op.op === "set_seo") return { op: op.op, target: `${op.pageId} SEO [${op.locale}]`, before: site.pages.find((p) => p.id === op.pageId)?.seo[op.locale], after: op.seo };
    if (op.op === "set_locale_status") return { op: op.op, target: `locale ${op.locale}`, after: op.status };
    if (op.op === "add_section") return { op: op.op, target: `${op.pageId} @${op.index}`, after: op.section.kind };
    return { op: op.op, target: `${op.pageId}/${op.sectionId}`, after: "visible" in op ? op.visible : "toIndex" in op ? op.toIndex : "variant" in op ? op.variant : undefined };
  });
}
