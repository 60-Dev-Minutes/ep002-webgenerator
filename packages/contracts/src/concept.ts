import { z } from "zod";
import { safeText, nonEmptyText } from "./primitives.js";
import { TemplateFamilySchema, ThemeSchema } from "./theme.js";
import { SectionKindSchema } from "./site.js";

/** AI output for one creative direction. Validated strictly. Unknown keys are rejected. */
export const ConceptBriefSchema = z
  .object({
    name: nonEmptyText(60),
    family: TemplateFamilySchema,
    theme: ThemeSchema,
    rationale: nonEmptyText(800),
    moodWords: z.array(nonEmptyText(30)).min(2).max(6),
    imageryBrief: nonEmptyText(400),
    sectionPlan: z.array(SectionKindSchema).min(3).max(10),
    heroHeadline: nonEmptyText(120),
    heroSubheading: safeText(240),
    logoConcept: z
      .object({
        mark: z.enum(["monogram", "circle", "square", "diamond", "arc", "leaf", "spark", "wordmark-only"]),
        wordmarkCase: z.enum(["as-is", "upper", "lower"]),
        letterSpacing: z.enum(["tight", "normal", "wide"]),
      })
      .strict(),
  })
  .strict();
export type ConceptBrief = z.infer<typeof ConceptBriefSchema>;

export const ConceptBriefSetSchema = z.object({ concepts: z.array(ConceptBriefSchema).length(3) }).strict();
export type ConceptBriefSet = z.infer<typeof ConceptBriefSetSchema>;

/** Distinctness rule: no two concepts share the same family AND the same heading font AND similar primary. */
export function conceptsAreDistinct(concepts: ConceptBrief[]): { ok: boolean; reason?: string } {
  for (let i = 0; i < concepts.length; i++) {
    for (let j = i + 1; j < concepts.length; j++) {
      const a = concepts[i]!;
      const b = concepts[j]!;
      const sameFamily = a.family === b.family;
      const sameFont = a.theme.fonts.heading === b.theme.fonts.heading;
      const sameLayout = a.theme.heroLayout === b.theme.heroLayout;
      const colourClose = colourDistance(a.theme.colors.primary, b.theme.colors.primary) < 60;
      const differences = [!sameFamily, !sameFont, !sameLayout, !colourClose].filter(Boolean).length;
      if (differences < 2) return { ok: false, reason: `Concepts ${i + 1} and ${j + 1} are too similar` };
    }
  }
  return { ok: true };
}

function colourDistance(a: string, b: string): number {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [r1, g1, b1] = p(a) as [number, number, number];
  const [r2, g2, b2] = p(b) as [number, number, number];
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}
