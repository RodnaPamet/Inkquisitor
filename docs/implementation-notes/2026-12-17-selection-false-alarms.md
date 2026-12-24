# 2026-12-17 — the selection-detection run's unexpected pairs, labelled

> **Corrected 24 December 2026** (`2026-12-24-K3-evaluation-and-docs.md`). The two arms' counts are not distinguishable
> from one run: 87 of the 95 pairs between 246 and 151 come from cases where both arms sent the same facts. And the
> labels below cover only what the model proposed: of 41 distinct REAL contradictions the filler planted per arm, it
> proposed 16 (NEWEST_FIRST) and 15 (TYPED). Prompt continuity-deep.5.3.0; the live one is 5.3.1, not re-measured.

**Input:** the `pack-evaluation-records` artifact of Evals run 50140881012 (supplied by the owner), committed as
`tests/fixtures/selection-detection/run-50140881012.json`.

## Design

`gradeDetection` counts as a false alarm every proposed pair the case does not expect. The case builder fills each
subject from eight filler templates chosen at random, so a subject can carry two facts that genuinely contradict
("patient" and "quick-tempered" with strangers; "trusts A more than B" and its reverse) without the case expecting the
pair. The count was therefore an upper bound.

`src/lib/continuity/evals/selection/false-alarms.ts` lists exactly the grader's unexpected pairs
(`unexpectedPairs`) and labels each by a rubric keyed on the two facts' templates (`labelFillerPair`):

| Label | Rule |
|---|---|
| REAL | `TEMPER_OPPOSITES`, `TRUST_REVERSED` |
| ARGUABLE | `CLOAK_COLOURS` (grey against green), `TWO_MARKETS_ONE_DAY` (two places on "the fair day" or "the last day of spring") |
| COMPATIBLE | different subjects, the same fact twice, different templates, any other pair of one template |
| HAND | a seeded (non-template) fact; labelled in `HAND_LABELS` with a reason |

The rubric was written before the pairs were listed. No pair needed a hand label.

## Result

| Arm | Unexpected | Real | Arguable | Compatible |
|---|---|---|---|---|
| NEWEST_FIRST | 246 | 37 | 209 | 0 |
| TYPED | 151 | 29 | 122 | 0 |

## Decisions

- The record is committed as a fixture: it holds only fact numbers and contradiction kinds over invented cases, and
  pinning it lets the unit test replay the reported figures and the labels, so a rubric change is visible in review.
- ARGUABLE is reported as its own class rather than folded into either side. Whether the deep check should flag two
  cloak colours is a question about the prompt's threshold, which this experiment does not change.
- The summary line of `--selection-detection` now prints the breakdown beside the count, so the next run's figure is
  read the same way.
- One run, one model, synthetic cases.
