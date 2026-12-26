# 2026-12-13 — reasoning I0: the deep check's selection benchmark

> **Corrected 24 December 2026.** "Disjoint vocabularies" below holds for objects and places only. TRAIT, ABILITY and
> PARAPHRASE have four distinct pairs each, shared with development, and one paraphrase pair does share a word ("eye").
> The counts are in `docs/reasoning/ROADMAP.md`, "How independent the holdout is".
>
> **Not run, and not said at the time:** `npm run packs:evaluate -- --no-packs --continuity`. The deep check's prompt, its
> set and its schema did not change, so the record committed then still held
> (`tests/guards/evaluation-records-current.test.ts`).

## Design

The RodnaPamet reasoning roadmap (reviewed in `docs/reasoning/`) asks whether a better selection of a large
subject's facts would let the nightly deep continuity check see an old fact beside the new one it contradicts. I0
freezes a model-free benchmark for that question and records the shipped baseline.

```
cases.ts      seeded fictional books ── dev 60 / holdout 120 (disjoint books AND vocabularies) + boundary cases
   │                                     digest pinned: a changed set is a new set and needs a fresh holdout run
pipeline.ts   replay of continuity-check between the read and the deep calls:
                read (subject, statedAt ASC, cap 4,000) → rule sweep (group 400) → planNight night after night
benchmark.ts  pair RECOVERED = both ids in one planned call; each loss records its cause
prevalence.ts modelled book shapes (Zipf) → how often a subject is past the window / the read / the rule group
scripts/continuity-selection.ts → npm run continuity:selection [--holdout] [--json <file>]
```

The replay calls the real `planNight` and `detectRuleContradictions`; it re-implements only the read's order and
cap, which live in a Prisma query. Nothing in production changed.

## Files

| File | Role |
|---|---|
| `src/lib/continuity/evals/selection/cases.ts` | The case generator and its frozen digest |
| `src/lib/continuity/evals/selection/pipeline.ts` | The faithful replay of the shipped selection |
| `src/lib/continuity/evals/selection/benchmark.ts` | Scoring and omission causes |
| `src/lib/continuity/evals/selection/prevalence.ts` | Modelled book shapes |
| `scripts/continuity-selection.ts`, `package.json` | The report |
| `tests/unit/continuity/selection-benchmark.test.ts` | Digest, baseline, causes, determinism, prevalence pinned |
| `docs/reasoning/ROADMAP.md`, `REVIEW.md`, `Review.csv` | The reviewed roadmap and its register |

## Decisions

- **The metric is model-free.** Whether the model flags a recovered pair is a later, paid gate (the Evals workflow);
  the selection is measurable without it, and that is what makes this the right first experiment.
- **POSITIVE cases are circular by design and the report says so.** Newest-first cannot recover them; their number
  is only meaningful beside `prevalence.ts` and beside the PARAPHRASE family, which a lexical selector must miss.
- **Prevalence is modelled, not measured.** There are no measured books; the shapes are stated assumptions.
- **Three defects were found and are recorded, not fixed:** the read cap keeps the oldest facts, the rule sweep's
  group cut is never recorded, and the budget halving keeps a subject's oldest half. Fixing them changes what
  production sends the model; the baseline stays frozen so I1 is measured against the code as shipped, and each fix
  is an owner decision and a pull request of its own.
- **Draft facts are not replayed.** No case carries one; their read and per-subject cap are a separate path.
- **The cost function is the benchmark's** (characters plus a line overhead), so a case that needs budget pressure
  states its budget in those units rather than depending on the deployed model's price.
