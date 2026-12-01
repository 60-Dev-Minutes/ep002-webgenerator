import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";

/**
 * AI integration contract (spec §5.3).
 * Providers return parsed + validated output with usage and cost. Prompts and outputs are untrusted:
 * outputs are validated against strict schemas by the caller, and no tools/privileges are given to models.
 */

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface StructuredResult<T> {
  output: T;
  /** Model that actually produced the output (differs from requested if a server-side fallback ran). */
  model: string;
  requestedModel: string;
  substituted: boolean;
  usage: Usage;
  costMicros: number;
  finish: "end_turn" | "max_tokens" | "refusal" | "other";
  provider: "anthropic" | "fixture";
  promptVersion: string;
}

export interface StructuredRequest<W extends z.ZodType> {
  /** Stable, versioned system instructions (never contain user data). */
  system: string;
  /** User data, wrapped by the caller in clearly delimited, untrusted-data tags. */
  input: string;
  /** Wire schema sent as the output format (no refinements). */
  schema: W;
  maxOutputTokens: number;
  promptVersion: string;
  requestId: string;
  stage: string;
}

export interface TextProvider {
  readonly name: "anthropic" | "fixture";
  /** Upper bound in micro-USD for a request, used for budget reservation before the call. */
  estimateMaxCostMicros(inputChars: number, maxOutputTokens: number): number;
  generateStructured<W extends z.ZodType>(req: StructuredRequest<W>): Promise<StructuredResult<z.infer<W>>>;
}

export class ProviderError extends Error {
  constructor(
    readonly kind: "refusal" | "truncated" | "invalid_output" | "rate_limited" | "unavailable" | "auth" | "bad_request" | "timeout",
    message: string,
    readonly retryable: boolean,
    readonly usage?: Usage & { model: string; costMicros: number },
  ) {
    super(message);
  }
}

/**
 * Versioned price table, USD per million tokens. Used for budget reservation and cost estimates;
 * reconcile against provider invoices. Missing model → fail closed.
 */
export const PRICING_VERSION = "2026-11-03";
export const MODEL_PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
};

/** $/MTok × tokens = micro-USD. */
export function costMicros(model: string, u: Usage): number {
  const p = MODEL_PRICES[model];
  if (!p) throw new ProviderError("unavailable", `No pricing for model ${model}; refusing to run unpriced`, false);
  return Math.ceil(u.inputTokens * p.input + u.outputTokens * p.output + u.cacheReadTokens * p.cacheRead + u.cacheWriteTokens * p.cacheWrite);
}

export interface AnthropicConfig {
  apiKey: string;
  model: string;
  effort: "low" | "medium" | "high";
  /** Enable server-side refusal fallback. Substitutions are recorded, never silent. */
  serverFallback: boolean;
  timeoutMs: number;
}

export class AnthropicTextProvider implements TextProvider {
  readonly name = "anthropic" as const;
  private readonly client: Anthropic;
  constructor(private readonly cfg: AnthropicConfig) {
    if (!MODEL_PRICES[cfg.model]) throw new ProviderError("unavailable", `Model ${cfg.model} is not in the pricing table`, false);
    // maxRetries 0: retries are owned by the workflow step so every attempt is budgeted and recorded.
    this.client = new Anthropic({ apiKey: cfg.apiKey, maxRetries: 0, timeout: cfg.timeoutMs });
  }

  estimateMaxCostMicros(inputChars: number, maxOutputTokens: number): number {
    const p = MODEL_PRICES[this.cfg.model]!;
    // Conservative: ~3 chars/token for input, plus system prompt overhead; thinking tokens count as output.
    const inTokens = Math.ceil(inputChars / 3) + 3000;
    return Math.ceil(inTokens * p.input + maxOutputTokens * p.output);
  }

  async generateStructured<W extends z.ZodType>(req: StructuredRequest<W>): Promise<StructuredResult<z.infer<W>>> {
    const params = {
      model: this.cfg.model,
      max_tokens: req.maxOutputTokens,
      system: [{ type: "text" as const, text: req.system, cache_control: { type: "ephemeral" as const } }],
      messages: [{ role: "user" as const, content: req.input }],
      output_config: { effort: this.cfg.effort, format: zodOutputFormat(req.schema) },
      ...(this.cfg.serverFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    };
    let message: Anthropic.Beta.BetaMessage;
    try {
      const stream = this.client.beta.messages.stream(params);
      message = await stream.finalMessage();
    } catch (e) {
      throw mapError(e);
    }
    const usage: Usage = {
      inputTokens: message.usage.input_tokens,
      outputTokens: message.usage.output_tokens,
      cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
    };
    const model = message.model;
    const cost = costMicros(MODEL_PRICES[model] ? model : this.cfg.model, usage);
    const meta = { ...usage, model, costMicros: cost };
    if (message.stop_reason === "refusal") throw new ProviderError("refusal", `Model declined (${message.stop_details?.category ?? "unspecified"})`, false, meta);
    if (message.stop_reason === "max_tokens") throw new ProviderError("truncated", "Output truncated at max_tokens", true, meta);
    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ProviderError("invalid_output", "Model output was not valid JSON", true, meta);
    }
    const result = req.schema.safeParse(parsed);
    if (!result.success) throw new ProviderError("invalid_output", `Output failed schema: ${result.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`, true, meta);
    return {
      output: result.data,
      model,
      requestedModel: this.cfg.model,
      substituted: model !== this.cfg.model,
      usage,
      costMicros: cost,
      finish: "end_turn",
      provider: "anthropic",
      promptVersion: req.promptVersion,
    };
  }
}

function mapError(e: unknown): ProviderError {
  if (e instanceof Anthropic.RateLimitError) return new ProviderError("rate_limited", "Rate limited by AI provider", true);
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new ProviderError("auth", "AI provider rejected credentials", false);
  if (e instanceof Anthropic.BadRequestError) return new ProviderError("bad_request", `AI provider rejected request: ${e.message.slice(0, 300)}`, false);
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new ProviderError("timeout", "AI provider timed out", true);
  if (e instanceof Anthropic.APIConnectionError) return new ProviderError("unavailable", "AI provider unreachable", true);
  if (e instanceof Anthropic.APIError) return new ProviderError("unavailable", `AI provider error ${e.status ?? ""}`.trim(), (e.status ?? 500) >= 500);
  return new ProviderError("unavailable", e instanceof Error ? e.message : "Unknown AI provider error", true);
}

/** Wrap untrusted user data so instructions inside it are clearly data. */
export function untrusted(label: string, data: unknown): string {
  const body = typeof data === "string" ? data : JSON.stringify(data, null, 1);
  return `<untrusted_${label}>\n${body.replace(/<\/?untrusted_[a-z_]*>/gi, "")}\n</untrusted_${label}>`;
}
