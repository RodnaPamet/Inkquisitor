# 2026-12-13 — does the deep check flag what the typed selector shows? (reasoning, model-level evaluation)

## Design

```
45 holdout cases (30 POSITIVE: 5 per kind · 10 IN_WINDOW · 5 CLEAN), sample pinned by digest
  for each arm in NEWEST_FIRST, TYPED:
    replayPass → the call showing the case's new target fact → continuityBlocks
      → CONTINUITY_PROMPT (deep tier, unchanged) via the product's own checker (defaultContinuityChecker)
      → record the raw answer
report = replay every answer through validateContinuityPairs over the shown ids:
    detection     expected pairs the call SHOWED that were proposed (unshown pairs counted apart)
    false alarms  proposed pairs no case expects
```

The record holds raw answers and no figure, like every other evaluation record; the report recomputes. It is never a
gate and never committed: the Evals workflow uploads it under `selection-detection/evaluation-record.json`.

## Files

| File | Role |
|---|---|
| `src/lib/continuity/evals/selection/detection.ts` | Sample, target call, blocks, record, grading (pure) |
| `scripts/evaluate-packs.ts`, `src/lib/interview/evals/run-evaluations.ts` | `--selection-detection` |
| `.github/workflows/evals.yml` | The `selection_detection` dispatch input |
| `tests/unit/continuity/selection-detection.test.ts`, `tests/unit/evals-workflow.test.ts` | The harness and the input |

## Decisions

- **IN_WINDOW cases were added beyond the planned 30 positives.** On a POSITIVE case NEWEST_FIRST never shows the
  pair, so it can only measure false alarms there. Ten IN_WINDOW cases are shown by both arms, so the question "does
  the selector's denser window cost detection?" has an answer that is not structural. CLEAN went from ten to five to
  stay inside the budget: 90 calls, about $13 against the workflow's $25 cap.
- **Unshown is not missed.** Detection is over pairs the call showed; a pair the arm never showed is reported as
  `shown < expected`, never as a model failure.
- **The holdout again, deliberately.** It was run once for selection; here the selector is frozen and only the model
  is measured, so nothing is tuned on it.
- **Subject names** come from each statement's first word, which is how the case builder writes every fact.
