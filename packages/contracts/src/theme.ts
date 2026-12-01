import { z } from "zod";
import { HexColorSchema } from "./primitives.js";

export const TEMPLATE_FAMILIES = [
  "editorial",
  "modern-business",
  "bold-service",
  "premium-portfolio",
  "product-showcase",
  "minimal",
] as const;
export const TemplateFamilySchema = z.enum(TEMPLATE_FAMILIES);
export type TemplateFamily = z.infer<typeof TemplateFamilySchema>;

/** Self-hosted, OFL-licensed font families the renderer ships (see packages/renderer/fonts). */
export const FONT_FAMILIES = {
  inter: { name: "Inter", category: "sans", licence: "OFL-1.1", url: "https://github.com/rsms/inter" },
  manrope: { name: "Manrope", category: "sans", licence: "OFL-1.1", url: "https://github.com/sharanda/manrope" },
  "dm-sans": { name: "DM Sans", category: "sans", licence: "OFL-1.1", url: "https://github.com/googlefonts/dm-fonts" },
  "space-grotesk": { name: "Space Grotesk", category: "sans", licence: "OFL-1.1", url: "https://github.com/floriankarsten/space-grotesk" },
  "work-sans": { name: "Work Sans", category: "sans", licence: "OFL-1.1", url: "https://github.com/weiweihuanghuang/Work-Sans" },
  "playfair-display": { name: "Playfair Display", category: "serif", licence: "OFL-1.1", url: "https://github.com/clauseggers/Playfair" },
  fraunces: { name: "Fraunces", category: "serif", licence: "OFL-1.1", url: "https://github.com/undercasetype/Fraunces" },
  lora: { name: "Lora", category: "serif", licence: "OFL-1.1", url: "https://github.com/cyrealtype/Lora-Cyrillic" },
} as const;
export type FontKey = keyof typeof FONT_FAMILIES;
export const FontKeySchema = z.enum(Object.keys(FONT_FAMILIES) as [FontKey, ...FontKey[]]);

export const ThemeSchema = z
  .object({
    colors: z
      .object({
        primary: HexColorSchema,
        secondary: HexColorSchema,
        accent: HexColorSchema,
        background: HexColorSchema,
        surface: HexColorSchema,
        text: HexColorSchema,
        muted: HexColorSchema,
      })
      .strict(),
    fonts: z.object({ heading: FontKeySchema, body: FontKeySchema }).strict(),
    radius: z.enum(["none", "sm", "md", "lg", "pill"]),
    density: z.enum(["compact", "regular", "airy"]),
    typeScale: z.union([z.literal(1.2), z.literal(1.25), z.literal(1.333), z.literal(1.414)]),
    buttonStyle: z.enum(["solid", "outline", "pill"]),
    heroLayout: z.enum(["split", "centered", "full-bleed", "stacked"]),
    headerStyle: z.enum(["bar", "transparent", "centered"]),
  })
  .strict();
export type Theme = z.infer<typeof ThemeSchema>;
