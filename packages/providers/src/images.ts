/**
 * Contextual image generation (docs/design/DESIGN_PLAYBOOK.md §10). Workers AI binding, so no extra vendor or key.
 * Generated images are illustrative only: the pipeline labels them and never presents them as the customer's work.
 */
export interface GeneratedImage {
  bytes: Uint8Array;
  mime: "image/jpeg" | "image/webp";
  width: number;
  height: number;
  model: string;
  costMicros: number;
}

export interface ImageProvider {
  readonly name: "workers_ai";
  readonly model: string;
  /** Licence/provenance text stored with every generated asset. */
  readonly licence: string;
  generate(prompt: string): Promise<GeneratedImage>;
}

/** Minimal shape of the Workers AI binding. */
export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export const FLUX_SCHNELL = "@cf/black-forest-labs/flux-1-schnell";
/** Workers AI: US$0.011 per 1,000 neurons → 11 micro-USD per neuron. FLUX.1 [schnell]: 4.80/512² tile + 9.60/step. */
const MICROS_PER_NEURON = 11;

export class WorkersAiImageProvider implements ImageProvider {
  readonly name = "workers_ai" as const;
  readonly licence = "AI-generated illustrative image (FLUX.1 [schnell], Apache-2.0, via Cloudflare Workers AI). Not a photo of the business's own work.";
  constructor(
    private readonly ai: AiBinding,
    readonly model: string = FLUX_SCHNELL,
    private readonly steps = 8,
    /** Optional re-encoder (e.g. JPEG → WebP). If it fails, the original JPEG is kept. */
    private readonly optimize?: (jpeg: Uint8Array) => Promise<{ bytes: Uint8Array; mime: "image/webp" }>,
  ) {}

  async generate(prompt: string): Promise<GeneratedImage> {
    const r = (await this.ai.run(this.model, { prompt: prompt.slice(0, 2048), steps: this.steps })) as { image?: string } | null;
    if (!r?.image) throw new Error("Image model returned no image");
    const bytes = Uint8Array.from(atob(r.image), (ch) => ch.charCodeAt(0));
    const dims = jpegSize(bytes);
    if (!dims) throw new Error("Image model returned something other than a JPEG");
    const tiles = Math.ceil(dims.width / 512) * Math.ceil(dims.height / 512);
    const costMicros = Math.ceil((tiles * 4.8 + this.steps * 9.6) * MICROS_PER_NEURON);
    if (this.optimize) {
      try {
        const o = await this.optimize(bytes);
        if (o.bytes.length > 0 && o.bytes.length < bytes.length) return { bytes: o.bytes, mime: o.mime, ...dims, model: this.model, costMicros };
      } catch { /* keep the JPEG */ }
    }
    return { bytes, mime: "image/jpeg", ...dims, model: this.model, costMicros };
  }
}

/** Reads width/height from a baseline or progressive JPEG's SOF marker; null if not a JPEG. */
export function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1]!;
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
      return { height: (b[i + 5]! << 8) | b[i + 6]!, width: (b[i + 7]! << 8) | b[i + 8]! };
    }
    i += 2 + len;
  }
  return null;
}
