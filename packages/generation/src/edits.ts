import { PatchOpSchema, applyPatch, describePatch, AppError, type PatchOp, type Site } from "@siteforge/contracts";
import { untrusted, type TextProvider } from "@siteforge/providers";
import { EditWire } from "./wire.js";
import { PROMPTS } from "./prompts.js";
import type { CallRecord } from "./generate.js";

export interface EditProposal {
  summary: string;
  ops: PatchOp[];
  diff: ReturnType<typeof describePatch>;
  cannotDo: string[];
  rejected: { op: unknown; reason: string }[];
}

/** Compact, content-only view of the site for the model (no assets' storage keys, no business contact data). */
function siteView(site: Site, locale: string) {
  return {
    theme: site.theme,
    locale,
    pages: site.pages.map((p) => ({
      id: p.id,
      seo: p.seo[locale],
      sections: p.sections.map((s) => ({ id: s.id, kind: s.kind, variant: s.variant, visible: s.visible, content: (s.content as Record<string, unknown>)[locale] })),
    })),
  };
}

/**
 * Ask the model for typed operations, then validate each operation and the resulting site.
 * Invalid operations are dropped and reported. Nothing is applied here: the user approves the proposal first.
 */
export async function proposeEdit(provider: TextProvider, site: Site, locale: string, request: string, requestId: string, onCall: (c: CallRecord) => Promise<void>): Promise<EditProposal> {
  const res = await provider.generateStructured({
    system: PROMPTS.edit.system,
    input: `Locale: ${locale}\n\n${untrusted("site", siteView(site, locale))}\n\n${untrusted("request", request.slice(0, 2000))}`,
    schema: EditWire,
    maxOutputTokens: 8000,
    promptVersion: PROMPTS.edit.version,
    requestId,
    stage: "ai_edit",
  });
  await onCall({ stage: "ai_edit", result: res });
  const ops: PatchOp[] = [];
  const rejected: EditProposal["rejected"] = [];
  for (const w of res.output.ops.slice(0, 50)) {
    let candidate: unknown;
    if (w.op === "set_colors") {
      const colors = Object.fromEntries(Object.entries(w).filter(([k, v]) => k !== "op" && typeof v === "string").map(([k, v]) => [k, (v as string).toUpperCase()]));
      candidate = { op: "set_theme", theme: { colors: { ...site.theme.colors, ...colors } } };
    } else if (w.op === "set_fonts") candidate = { op: "set_theme", theme: { fonts: { heading: w.heading, body: w.body } } };
    else if (w.op === "set_seo") candidate = { op: "set_seo", pageId: w.pageId, locale: w.locale, seo: { title: w.title, description: w.description } };
    else candidate = w;
    const parsed = PatchOpSchema.safeParse(candidate);
    if (!parsed.success) { rejected.push({ op: w, reason: parsed.error.issues[0]?.message ?? "invalid" }); continue; }
    try {
      applyPatch(site, [...ops, parsed.data]);
      ops.push(parsed.data);
    } catch (e) {
      rejected.push({ op: w, reason: e instanceof AppError ? e.message : "would produce an invalid site" });
    }
  }
  return { summary: res.output.summary.slice(0, 500), ops, diff: describePatch(site, ops), cannotDo: res.output.cannotDo.slice(0, 10).map((s) => s.slice(0, 300)), rejected };
}
