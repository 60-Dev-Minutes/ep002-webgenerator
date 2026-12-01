# Episode ledger

Human time counts planning, prompting, decisions, troubleshooting, manual testing and review. Agent execution time is
logged separately. All costs are recorded as measured. Estimates are labelled as estimates.

## Human interventions

| # | Date (UTC) | Duration (min, est.) | What | Notes |
|---|---|---|---|---|
| 1 | 2026-12-02 | 3 | Kick-off prompt plus four setup decisions (Cloudflare access, plan, email provider, available keys) | The operator should correct the duration if needed |

**Human total:** ~3 / 60 min

## Agent sessions

| # | Date (UTC) | Model | Work | Elapsed | Notes |
|---|---|---|---|---|---|
| 1 | 2026-12-02 | Claude Opus 5.5 (Claude Code) | Spec review, repo setup, ADRs, foundation | in progress | |

## Costs

| Category | Amount | Source |
|---|---|---|
| Development model usage | TBD | Claude Code usage report |
| Runtime AI generation | 0 | cost_ledger (no real calls yet) |
| Infrastructure | Existing Workers Paid plan | Cloudflare billing |

## Decisions and deviations
- Repository is `ep002-webgenerator` instead of the proposed name (ADR-0001).
- No OpenAI key is available. Image generation uses deterministic SVG compositions, and real AI image generation is
  BLOCKED until a key is provided (ADR-0005, to be written).
- Email provider: Cloudflare Email Service (operator decision).
