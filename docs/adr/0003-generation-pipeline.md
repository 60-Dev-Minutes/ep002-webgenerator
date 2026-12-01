# ADR-0003: Generation pipeline, concepts and trusted rendering

- Status: Accepted
- Date: 2026-12-02

## Decision
- **AI produces data, never code.** Claude returns structured JSON through structured outputs, using "wire" schemas.
  The JSON is re-validated against strict contract schemas (`packages/contracts`) and gets one constrained repair
  attempt. The deterministic renderer (`packages/renderer`) is the only thing that produces HTML, CSS and JS. All text
  is escaped and every URL passes an allowlist.
- **Model:** `claude-opus-5-5` at `effort: medium`, with server-side refusal fallback (`fallbacks: "default"`). A
  substitution is recorded in the cost ledger as `model (fallback from …)`, never silently. The SDK does no retries
  (`maxRetries: 0`): the workflow step owns retries, so every attempt is budgeted.
- **Concepts are static mockups.** The same template tokens produce desktop and mobile SVG composites. Nothing is
  deployed per concept. The dashboard re-renders the SVG from the validated brief so the real fonts are used. Three
  concepts must differ in at least two of: family, heading font, hero layout, primary colour.
- **Translation** flattens default-locale strings to stable keys, translates in chunks, and rebuilds the locale.
  Structural fields (`type`, `href`, flags, asset ids) are never translated. Machine translations are `draft` and
  can't be published until a person marks them reviewed.
- **Truthfulness rules live in the prompts and in code.** Price notes come only from customer data. Testimonials
  come from the customer or are fixed, labelled samples (`isSample`), and samples block live publishing. External
  CTA links are kept only if the customer supplied them. Contact details are added by the platform, never by the
  model, and are hidden in shareable previews by default.
- **Prompts are versioned** (`concepts-v1`, `content-v1`, `translate-v1`, `edit-v1`) and the version is stored with
  each artifact.
- **Fixtures:** `FixtureTextProvider` produces deterministic output for tests and keyless environments. Everything it
  produces is stored with `source = fixture` and shown as **FIXTURE (not AI)** in the UI.
