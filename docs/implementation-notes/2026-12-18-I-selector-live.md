# 2026-12-18 — I · the typed history selector is the live plan

Owner decision, 18 December 2026: the typed history selector (`selectHistory`, reasoning roadmap I1) becomes the live
plan of the nightly deep continuity check, outright, and the shadow switch (I3) is removed.

## Design

`planNight` (`src/lib/continuity/night-plan.ts`) has always taken an optional `selectOversized` hook for a subject
holding more facts than one call carries. Production did not pass it, so such a subject was cut newest-first: the
call showed the subject's newest `maxFacts` facts and never the older fact a new one may contradict. The shadow mode
planned each night a second time with the selector and stored how the two plans differed, in counts.

`executeContinuityCheck` (`src/app-layer/usecases/continuity-check.ts`) now passes the hook on the live plan, built
exactly as the shadow built it: each planned fact read as a selectable fact through the rule sweep's own reading
(`asRuleFact`, with its draft side), its arrival as `createdAt`, the pass's `coveredThrough` as `changedSince`, and the
book's story clock. The selector keeps the pass's new facts, then the older facts each could contradict (a related
predicate, a shared proposition word, comparable story positions), then the newest of the rest, in the order a
budget halving should keep them. A subject that fits one call is sent whole, as before.

Nothing else in the night moved: the per-call budget and its halving, the night's share and its halves, the rate
minute, the charges and the cursor all see the plan exactly as they saw the newest-first one. `CONTINUITY_PROMPT` is
unchanged, so every evaluation record's hash is unchanged.

The run records one count, `metrics.selection.witnessPairsShown`: the selector's witness pairs that one of the
night's calls still holds together after the budget fitting. Metrics are stored, so it carries no id and no text.

## Files

| File | Role |
|---|---|
| `src/app-layer/usecases/continuity-check.ts` | Passes `selectHistory` as `selectOversized`; records `metrics.selection`; the shadow block, its dependency and `metrics.shadow` removed |
| `src/lib/continuity/shadow-plan.ts` | Removed, with `tests/unit/continuity/shadow-plan.test.ts` |
| `src/env.ts`, `.env.example` | `CONTINUITY_SELECTOR_SHADOW` removed |
| `src/lib/continuity/history-select.ts`, `night-plan.ts` | Docblocks only: the selector is live (no logic changed) |
| `tests/integration/continuity-selector-live.test.ts` | Replaces the shadow test: an older witness the newest-first cut dropped is sent, and the count recorded |
| `CLAUDE.md`, `docs/reasoning/ROADMAP.md`, `docs/reasoning/Review.csv` | The plan as it now runs |

## Decisions

- **Outright, not behind a switch.** The owner chose to make the selector live rather than turn the shadow on first.
  There is therefore no production reading of how often a subject is past one call; the evidence is the selection
  benchmark (holdout 44/60 against 0/60) and the model-level run (25 of 40 seeded contradictions found against 9).
  Rolling back is `planNight` without the hook: the newest-first cut, which the night-plan unit tests still hold.
  (Corrected 24 December 2026: this said "reverting the commit", which conflicts with the work built on it since. See
  `docs/reasoning/ROADMAP.md`, "Rolling the selector back".)
- **A count of pairs shown, not of pairs found.** The selector reports the pairs it placed; a budget halving after it
  may still cut a witness. Counting only pairs one call holds together keeps the figure true of what the model saw.
- **The selection evals are untouched.** The benchmark and the detection evaluation replay both arms directly through
  `planNight`, so they keep measuring newest-first against the selector whatever production passes.
- **A selector that throws now ends the night**, as any planning error does: the run's outcome is `INTERNAL`, the
  pass keeps its cursor, and the next night tries again. The shadow's catch-and-log existed because the shadow must
  never stop a night it did not plan; the live plan has no second path to fall back on, and a silent fallback to
  newest-first would hide a defect. (Changed 24 December 2026, KC2: a throw repeats, so ending every night on it held the
  book's check for ever. It now counts as a failed night of that entry, which is passed over after three.)
