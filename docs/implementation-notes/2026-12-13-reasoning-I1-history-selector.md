# 2026-12-13 — reasoning I1: an exact typed history selector, measured

> **Added 24 December 2026. Not run, and not said at the time:** `npm run packs:evaluate -- --no-packs --continuity`. The
> selector changes neither the deep check's prompt, its set nor its schema, so the record committed then still held
> (`tests/guards/evaluation-records-current.test.ts`). The selector has been the live plan since 18 December 2026.

## Design

`src/lib/continuity/history-select.ts` picks the facts of an oversized subject for its deep call:

```
new facts (arrived after the pass's coveredThrough), newest first, at most half the call
  └─ for each, its WITNESSES: older facts with a related predicate (PREDICATE_RELATION)
       ∧ a shared proposition word (content words minus the subject's background words)
       ∧ story positions not in two different orders
     strongest first (rarer shared words), at most six a new fact
then the newest of the rest, to the call's size
```

The join is an index (predicate → word → older facts) probed once per (related predicate, word); its oracle is an
exhaustive enumeration over the same conditions. `planNight` gains an optional `selectOversized` hook; production
does not pass it, so the live planner is unchanged. The benchmark's arms (`evals/selection/arms.ts`) compare
newest-first, a same-predicate selector and the typed selector over the frozen cases.

## Files

| File | Role |
|---|---|
| `src/lib/continuity/history-select.ts` | The selector, the indexed join, the enumeration oracle, the relation table |
| `src/lib/continuity/night-plan.ts` | The optional `selectOversized` hook (absent: the newest-first cut, unchanged) |
| `src/lib/continuity/evals/selection/arms.ts` | The three frozen arms and displacement |
| `src/lib/continuity/evals/selection/cases.ts` | Case set v2: the TRAIT family |
| `src/lib/continuity/evals/selection/pipeline.ts`, `scripts/continuity-selection.ts` | The hook threaded through the replay; the arms in the report |
| `tests/unit/continuity/history-select.test.ts` | Join = oracle, exclusions, keep order, planner parity, recorded results |

## Decisions

- **Not wired into the nightly job.** Shadow mode (roadmap I3) is an owner decision; a hook nobody passes keeps the
  production plan byte-identical, which the tests assert.
- **Case set v2 before the holdout.** The development run showed every positive pair crossed predicates, so the
  same-predicate arm could not score by construction; the TRAIT family was added and the digest re-pinned before any
  arm saw the holdout. The selector was not tuned on the development results (its ABILITY misses stay misses: the
  skill words are not split between dev and holdout, so a fix tuned on development would leak).
- **Background words are relative to the subject.** A word in more than a fifth of the subject's facts says nothing
  about which facts belong together. In a handful-of-facts subject every shared word is background; the selector
  runs only past one call, where that is not so.
- **Pairs kept together for the halving.** The planner halves by keeping the front of the list, so the output puts
  each new fact beside its witnesses before any filler.
- **What the result does not show** is stated in `docs/reasoning/ROADMAP.md`: prevalence is modelled, the model's
  verdict is untested, and read-cap losses are out of a planner's reach.
