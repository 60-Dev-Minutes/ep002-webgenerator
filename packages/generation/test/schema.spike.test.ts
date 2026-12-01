/** Real API check that each structured-output schema compiles (SPIKE=1 only; ~1 cent). */
import { describe, it, expect } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { ConceptWire, ContentFlatWire, EditWire, TranslationWire } from "../src/wire.js";

describe.skipIf(process.env.SPIKE !== "1")("structured output schemas compile on the real API", () => {
  const client = new Anthropic({ apiKey: process.env.AI_TEXT_KEY, maxRetries: 0 });
  for (const [name, schema] of Object.entries({ ConceptWire, ContentFlatWire, EditWire, TranslationWire })) {
    it(name, async () => {
      let outcome: string;
      try {
        const m = await client.messages.create({ model: "claude-opus-5-5", max_tokens: 16, output_config: { effort: "low", format: zodOutputFormat(schema) }, messages: [{ role: "user", content: "Return any valid example." }] });
        outcome = `ok:${m.stop_reason}`;
      } catch (e) {
        outcome = `error:${e instanceof Error ? e.message.slice(0, 200) : e}`;
      }
      console.log(name, outcome);
      expect(outcome.startsWith("ok")).toBe(true);
    }, 120_000);
  }
});
