# 2026-12-31 — The FRESH run: its result, and what the runner says it spent

The owner's one paid run over the FRESH sample was made on 31 December 2026 (Evals run 53020838526, `main` at `a32e90fe`), after the
rule for reading it was merged (`2026-12-31-fresh-run-prepared.md`). The result is in `docs/reasoning/ROADMAP.md`, "The result", under that rule, which
was not edited. Nothing on a product path changed.

## Design

The record was taken from the job's log with the command in the head of `evals.yml`; its SHA-256 is the one the job printed. It is kept as it
came, and a test replays every published figure from it through the code that existed before the run.

**The runner's spend line.** The job printed "Model calls: 0; spent: $0.0000." above a run that made 101 calls. That counter meters the
interview generators and the reconcile step alone. `reportedSpend` now gives a selection-detection run its record's own calls and cost, and prints no
line when the record kept none. The other sets that counter does not meter are as they were.

## Files

| File | Role |
|---|---|
| `tests/fixtures/selection-detection/run-53020838526.json` | The record, byte for byte |
| `tests/unit/continuity/selection-detection.test.ts` | The replay |
| `docs/reasoning/{ROADMAP,DECISION}.md`, `Review.csv` | The result, its limits, what is left to spend |
| `src/lib/interview/evals/run-evaluations.ts`, `scripts/evaluate-packs.ts` | `reportedSpend` |
| `src/lib/continuity/evals/selection/detection.ts` | A comment: which run answered the sample |

## Decisions

- **The two unexpected pairs are described and not labelled**, as the rule said before the run.
- **24 of 40 is called a ceiling.** The check found every pair it was shown, so the figure measures the selection.
- **The register stays open** until somebody who did not write the result has read it.
