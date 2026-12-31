# 2026-12-31 — The run over the FRESH sample, prepared; the owner's decisions of the day

No model was asked, no workflow was started and no money was spent. Nothing on a product path changed: `CONTINUITY_PROMPT`, its schema,
its record, the live selector and the frozen case sets are as they were.

## Design

**The reading is written before the result.** `docs/reasoning/ROADMAP.md`, "How the FRESH run will be read", says which figures are read, how
their intervals are made, what each outcome means, what stays unlabelled, and what counts as the one run. It uses what the code
already computes. A test (`selection-detection.test.ts`) holds its main figures: the best result possible, about the least the typed selector must
find, and that the clean-case rule can decide nothing on this sample.

**An incomplete run** is read by `detectedOutcome` (`detection.ts`), added after an independent reader found the first rule wrong. That rule asked for 34 of
the 40 cases. The older pairs are asked first, so a run cut there would have lost only recent ones and read better than a whole run can.

**The record in the log.** The last step of `evals.yml` prints a sample's whole record between `DETECTION-RECORD BEGIN` and `END`: gzip, then base64 in
numbered lines of 120 characters, with the file's SHA-256, bytes and lines on both markers. The first run's record (58,919 bytes) comes to 28 lines.
The head of `evals.yml` holds the command that turns a downloaded log back into the file. The test runs the step on that
record, wraps its output as GitHub serves a log, runs that command and compares the bytes.

**Decisions.** All of them are recorded in `docs/reasoning/`: the roadmap, `DECISION.md` and `Review.csv`.

## Files

| File | Role |
|---|---|
| `.github/workflows/evals.yml` | The printing step; the FRESH sample's price and budget on its input |
| `docs/reasoning/{ROADMAP,DECISION}.md`, `docs/reasoning/Review.csv` | The reading, the rule for the next test of search by meaning, the decisions |
| `src/lib/continuity/evals/selection/detection.ts` | `detectedOutcome`, evaluation code only |
| `tests/unit/evals-workflow.test.ts`, `tests/unit/continuity/selection-detection.test.ts` | What holds them |
| `CLAUDE.md` | The two sentences that changed |

## Decisions

- **Numbered lines, not one block.** GitHub puts a time before each line, and echoes a step's script above its output. A number after the marker tells
  the data from both, and shows a missing line. The SHA-256 shows any other damage.
- **The step holds no key and reads no variable.** The record is invented cases and the model's answers to them, and the artifact already
  offered it to anybody signed in. The upload stays, and stands before it.
- **It runs when the run was cut short**, because the record is saved after every case. With no record it says so. A fault in it
  never fails the job (`continue-on-error`): it prints a copy of what the artifact holds.
- **The budget passes narrowly.** The least accepted is $17.48 and the owner's limit $17.50. A change to the prompt's length or to the price table could
  move the least past the limit; a test fails if it does.
- **The month's end is a condition for the person who starts the run, not a check.** The story pattern sets refuse to start near it, since they may
  send for hours. The two earlier detection runs took 4 and 14 minutes.
