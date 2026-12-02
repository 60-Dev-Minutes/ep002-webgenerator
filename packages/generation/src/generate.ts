import {
  ConceptBriefSchema, conceptsAreDistinct, type ConceptBrief, type QuestionnaireSubmit, type Theme,
} from "@siteforge/contracts";
import { untrusted, ProviderError, type TextProvider, type StructuredResult } from "@siteforge/providers";
import { effectivePalette, contrastRatio } from "@siteforge/renderer";
import { ConceptWire, ContentFlatWire, TranslationWire, flatToContent, type ContentWire as ContentWireT } from "./wire.js";
import { PROMPTS, LEGACY_PROMPTS } from "./prompts.js";
import { enforceConceptRules, playbookFor, playbookPrompt, type EnforcementNote } from "./playbooks.js";

export interface GenerationOptions {
  /** false = previous prompts without playbooks or enforcement (design eval baseline only). Default true. */
  guidelines?: boolean;
  onEnforcement?: (conceptIndex: number, notes: EnforcementNote[]) => void;
}

/** Remove personal contact data before sending the questionnaire to an AI provider. */
export function redactForAi(q: QuestionnaireSubmit) {
  const { contact: _c, social: _s, logoAssetId: _l, photoAssetIds: _p, domainSuggestions: _d, testimonials, ...rest } = q;
  return {
    ...rest,
    hasContactEmail: Boolean(q.contact?.email),
    hasPhone: Boolean(q.contact?.phone),
    hasAddress: Boolean(q.contact?.address),
    hasSocialLinks: (q.social?.length ?? 0) > 0,
    suppliedTestimonialCount: testimonials?.length ?? 0,
    hasPhotos: (q.photoAssetIds?.length ?? 0) > 0,
    hasLogo: Boolean(q.logoAssetId),
  };
}

export interface CallRecord {
  stage: string;
  result: Pick<StructuredResult<unknown>, "model" | "requestedModel" | "substituted" | "usage" | "costMicros" | "provider" | "promptVersion">;
}

function wireToBrief(w: ConceptWire["concepts"][number]): unknown {
  return {
    name: w.name,
    family: w.family,
    theme: {
      colors: Object.fromEntries(Object.entries(w.colors).map(([k, v]) => [k, v.toUpperCase()])),
      fonts: { heading: w.headingFont, body: w.bodyFont },
      radius: w.radius,
      density: w.density,
      typeScale: Number(w.typeScale),
      buttonStyle: w.buttonStyle,
      heroLayout: w.heroLayout,
      headerStyle: w.headerStyle,
    },
    rationale: w.rationale,
    moodWords: w.moodWords.slice(0, 6),
    imageryBrief: w.imageryBrief,
    sectionPlan: dedupe(["hero", ...w.sectionPlan.filter((k) => k !== "hero")]).slice(0, 10),
    heroHeadline: w.heroHeadline,
    heroSubheading: w.heroSubheading,
    logoConcept: { mark: w.logoMark, wordmarkCase: w.wordmarkCase, letterSpacing: w.letterSpacing },
  };
}

const dedupe = <T>(xs: T[]) => [...new Set(xs)];

export function checkThemeAccessibility(theme: Theme): string[] {
  const p = effectivePalette(theme);
  const issues: string[] = [];
  if (contrastRatio(theme.colors.text, theme.colors.background) < 4.5) issues.push("text/background contrast below 4.5 (auto-corrected on render)");
  if (contrastRatio(p.onPrimary, p.primary) < 3) issues.push("primary button contrast below 3");
  return issues;
}

/**
 * Stage: three concept briefs. One constrained repair attempt on invalid or too-similar output (spec §5.3).
 */
export async function generateConcepts(provider: TextProvider, q: QuestionnaireSubmit, requestId: string, onCall: (c: CallRecord) => Promise<void>, opts: GenerationOptions = {}): Promise<ConceptBrief[]> {
  const guidelines = opts.guidelines !== false;
  const pb = playbookFor(q);
  const prompt = guidelines ? PROMPTS.concepts : LEGACY_PROMPTS.concepts;
  const baseInput = guidelines ? `${untrusted("questionnaire", redactForAi(q))}\n\n${playbookPrompt(pb)}` : untrusted("questionnaire", redactForAi(q));
  let input = baseInput;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await provider.generateStructured({
      system: prompt.system,
      input,
      schema: ConceptWire,
      maxOutputTokens: 12000,
      promptVersion: guidelines ? `${prompt.version}+${pb.id}` : prompt.version,
      requestId,
      stage: "concepts",
    });
    await onCall({ stage: attempt === 0 ? "concepts" : "concepts_repair", result: res });
    const problems: string[] = [];
    const briefs: ConceptBrief[] = [];
    if (res.output.concepts.length !== 3) problems.push(`Expected exactly 3 concepts, got ${res.output.concepts.length}`);
    for (const [i, w] of res.output.concepts.slice(0, 3).entries()) {
      const parsed = ConceptBriefSchema.safeParse(wireToBrief(w));
      if (parsed.success) {
        if (!guidelines) { briefs.push(parsed.data); continue; }
        const enforced = enforceConceptRules(parsed.data, q, pb);
        if (enforced.notes.length) opts.onEnforcement?.(i, enforced.notes);
        briefs.push(ConceptBriefSchema.parse(enforced.brief));
      }
      else problems.push(`Concept ${i + 1}: ${parsed.error.issues.slice(0, 4).map((x) => `${x.path.join(".")} ${x.message}`).join("; ")}`);
    }
    if (briefs.length === 3) {
      const distinct = conceptsAreDistinct(briefs);
      if (distinct.ok) return briefs;
      problems.push(distinct.reason!);
    }
    input = `${baseInput}\n\nYour previous answer had these problems. Fix them and return all three concepts again:\n- ${problems.join("\n- ")}`;
  }
  throw new ProviderError("invalid_output", "Concepts failed validation after one repair attempt", false);
}

export async function generateContent(
  provider: TextProvider,
  q: QuestionnaireSubmit,
  brief: ConceptBrief,
  requestId: string,
  onCall: (c: CallRecord) => Promise<void>,
  opts: GenerationOptions = {},
): Promise<ContentWireT> {
  const guidelines = opts.guidelines !== false;
  const pb = playbookFor(q);
  const prompt = guidelines ? PROMPTS.content : LEGACY_PROMPTS.content;
  const pages = q.singlePage ? ["home"] : dedupe(["home", ...(q.pages ?? ["services", "contact"])]).filter((p) => p !== "testimonials");
  const res = await provider.generateStructured({
    system: prompt.system,
    input: [
      untrusted("questionnaire", redactForAi(q)),
      guidelines ? playbookPrompt(pb) : "",
      untrusted("concept", { name: brief.name, family: brief.family, sectionPlan: brief.sectionPlan, heroHeadline: brief.heroHeadline, heroSubheading: brief.heroSubheading, moodWords: brief.moodWords }),
      `Default language: ${q.defaultLocale}. Pages to produce: ${pages.join(", ")}. singlePage: ${q.singlePage ? "true" : "false"}. Blog requested: ${pages.includes("blog") ? "yes" : "no"}.`,
    ].filter(Boolean).join("\n\n"),
    schema: ContentFlatWire,
    maxOutputTokens: 24000,
    promptVersion: guidelines ? `${prompt.version}+${pb.id}` : prompt.version,
    requestId,
    stage: "content",
  });
  await onCall({ stage: "content", result: res });
  return flatToContent(res.output);
}

/** Translate a flat list of strings. Returns key → text; missing keys are reported, never silently filled. */
export async function translateStrings(
  provider: TextProvider,
  strings: { key: string; text: string }[],
  sourceLocale: string,
  targetLocale: string,
  requestId: string,
  onCall: (c: CallRecord) => Promise<void>,
): Promise<{ translated: Map<string, string>; missing: string[] }> {
  const translated = new Map<string, string>();
  const chunks: { key: string; text: string }[][] = [];
  for (let i = 0; i < strings.length; i += 120) chunks.push(strings.slice(i, i + 120));
  for (const [ci, chunk] of chunks.entries()) {
    const res = await provider.generateStructured({
      system: PROMPTS.translate.system,
      input: `Source language: ${sourceLocale}\nTarget language: ${targetLocale}\n\n${untrusted("strings", chunk)}`,
      schema: TranslationWire,
      maxOutputTokens: 16000,
      promptVersion: PROMPTS.translate.version,
      requestId: `${requestId}:${ci}`,
      stage: `translate_${targetLocale}`,
    });
    await onCall({ stage: `translate_${targetLocale}_${ci}`, result: res });
    const wanted = new Set(chunk.map((c) => c.key));
    for (const item of res.output.items) if (wanted.has(item.key) && item.text.trim()) translated.set(item.key, item.text);
  }
  return { translated, missing: strings.filter((s) => !translated.has(s.key)).map((s) => s.key) };
}
