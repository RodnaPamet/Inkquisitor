# 2027-01-01 — The paid run over the third holdout: its result

The owner's one paid run for the semantic arm was made on 1 January 2027 (Evals run 53071662312, `main` at `2f8b92c0`, budget $15, spent
$1.73), after the set, the sample, the rule and the similarities were merged (`2026-12-31-third-holdout.md`). The result is in
`docs/reasoning/ROADMAP.md`, "The third holdout": all three parts of the rule hold. Nothing on a product path changed here.

## Design

The record was taken from the job's log with the command in the head of `evals.yml`; its SHA-256 is the one the job printed. It is kept as it
came, and a test replays every published figure from it through code that was on `main` before the run.

## Files

| File | Role |
|---|---|
| `tests/fixtures/selection-detection/run-53071662312.json` | The record, byte for byte |
| `tests/unit/continuity/selection-third-scores.test.ts` | The replay, beside the free comparison's |
| `docs/reasoning/{ROADMAP,DECISION}.md`, `Review.csv` | The result, its limits, what follows |
| `src/lib/continuity/evals/selection/semantic.ts` | A comment: the test was made |

## Decisions

- **The rule was not touched after the result.** The limits are written beside the verdict, not folded into it.
- **Adopted is not yet built.** The documents say that the nightly check still chooses as before. Building it is a change of its own, because
  it reads stored vectors on a product path.
- **An independent reader recomputed the result** from the raw record, without the graders. The figures hold. They asked for what the page now says
  and did not: part of the gain comes with any order that is not newest-first (the shuffled control), the gain is in entries with few new facts,
  only six of the paid cases hold nothing to find, and an entry with a draft fact will always be chosen as now.
