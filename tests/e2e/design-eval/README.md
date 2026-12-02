# Design eval

A/B comparison of generation guidelines on 8 fictional businesses (`businesses.ts`), one per industry playbook.
Arm A uses the previous prompts (`LEGACY_PROMPTS`, no playbook, no enforcement). Arm B uses the current playbook.
This calls the **real API**: about US$0.26 per business per round (both arms plus the judge).

```bash
cd tests/e2e
DESIGN_EVAL=1 AI_TEXT_KEY=<anthropic key> npx playwright test -c design-eval/playwright.config.ts   # ~2 min, 4 workers
node design-eval/report.mjs                                                                       # → design-eval/out/report/index.html
```

- Outputs go to `design-eval/out/` (gitignored). Each `<business>.json` holds both arms' concept, lint result,
  page outline, rendered site JSON, cost and the judge's verdict. Screenshots sit next to it.
- The judge (Claude Opus 5.5) sees both home pages' first screens (desktop and mobile) and the full page text,
  in a deterministic order that varies by business. It doesn't know which arm is which.
- The lint (`lintContent`) measures adherence to the playbook rules, so it favours arm B by design. The judge is
  the independent signal. A human review of the screenshots decides whether to ship.
- Keep a previous round's outputs in `out/round1/` and the report shows them as history.

Results and the decision log are in `docs/design/DESIGN_PLAYBOOK.md` §9.
