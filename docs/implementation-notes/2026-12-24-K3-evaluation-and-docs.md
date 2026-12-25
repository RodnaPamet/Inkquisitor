# 2026-12-24 — K3: the evaluation says only what it measured

## Design

Stacked on K1 (the selector) and K2 (the page). No product code changes: this is the selection-detection harness, its
report and the documents that quote it. The review found that the figures behind "go live" were read as saying more
than they did.

**A failed call is not an answer.** `detectionAnswers` stored a call that timed out, was refused, gave invalid output or
met the budget as `{ contradictions: [] }`, the same as a model that found nothing. It lowered detection and lowered the
false alarms, with no trace. Now the answer carries `failure` (the error code) and no output. Such a call is left out of
`calls`, `shown`, `detected` and the false alarms, counted as `failed` with its codes, and the printed report begins with
INCOMPLETE. The kill switch, the ceiling and an unavailable model end the run, since every later call would meet them;
what was never asked counts as failed too (`NOT_ASKED`). A record without the field still parses.

**One question, one answer.** In seven of the 45 cases both arms send the identical call. It was asked twice, and the
model's two answers differed by up to 19 pairs, which the report showed as a difference between the arms. It is now asked
once and recorded for both: 83 calls for 90 answers.

**What the report now shows.** Detection by family and by contradiction kind, and `plantedRecall`: of the distinct
contradictions the synthetic filler planted in the answered calls, how many the model proposed. The rubric existed; it
was applied only to what the model had proposed.

## Results (the committed record, replayed; no model was called)

| Reading | NEWEST_FIRST | TYPED |
|---|---|---|
| In-window pairs, which both arms show: detected | 9 of 10 | 9 of 10 |
| POSSESSION pairs detected | not shown | 0 of 5 |
| Unexpected pairs, where both arms sent the same facts (11 cases) | 117 | 30 |
| Unexpected pairs, everywhere else | 129 | 121 |
| Distinct planted REAL contradictions proposed | 16 of 41 | 15 of 41 |
| Distinct planted ARGUABLE ones proposed | 68 of 443 | 34 of 445 |
| Empty answers (may hold failed calls) | 12 | 7 |

So the headline stands (25 seeded contradictions found end to end against 9) and three conclusions drawn beside it do
not: that TYPED proposes fewer unexpected pairs, that selection lowers detection, and that no clear false alarm means the
check is thorough on a full call.

## Files

| File | Role |
|---|---|
| `src/lib/continuity/evals/selection/detection.ts` | Failures, the shared call, detection by kind and family |
| `src/lib/continuity/evals/selection/false-alarms.ts` | `plantedRecall` |
| `src/lib/continuity/evals/selection/cases.ts` | Its header says which pools are split; the cases and their digest are unchanged |
| `scripts/evaluate-packs.ts`, `.github/workflows/evals.yml` | The printed report; 83 calls |
| `docs/reasoning/{ROADMAP.md,DECISION.md,Review.csv}` | The corrections, the ledger of K1 to K3, the current status |
| `docs/deployment.md`, `deploy/docker-compose.mac.yml`, `deploy/docker-compose.prod.yml` | The embedding service's memory and the floor of its batch bound: comments and a warning, no value |
| `tests/unit/deploy/compose-prod.test.ts` | The bound stays above a source passage |
| `CLAUDE.md` | The explanation's reads |
| Four earlier notes | A dated correction in each; their text stands |

## Decisions

- **The case set is not touched.** Its digest pins the recorded run and the similarity fixture. The shared pools, the
  "eye" pair and the undated sold / polished pair are named as limits, and are the next set's to fix.
- **The prompt is not touched** on the POSSESSION result: the case may be what is wrong.
- **An unavailable model ends the run too**, beside the kill switch and the ceiling. No later call could be answered.
- **The other evaluation sets keep their rule**: a failed call is graded there as an empty answer, which fails a case that
  expects something and passes one that expects nothing. That predates this work and is shared by every one of them. The run
  already prints how many calls failed; that line no longer says each fails its case.
- **The test that names the record's prompt fails when a newer record lands**, on purpose: the documents quote its figures.
- **No batch bound was chosen for the embedding service.** It could not be started here: there is no container runtime,
  and the model's host is outside this environment's network policy. The files said a lower bound is refused, which its
  own earlier run disproves. They now say so, and say to measure before a first deployment. Open.
- **A bound has a floor, and it is a source passage, not a bible entry.** The first version of the warning said a low bound
  would cost only the end of a very long entry. A passage of an uploaded source is up to about 2,000 estimated tokens and
  is embedded whole, so `1024`, the only value seen starting, would leave up to half of a full one out of its vector, with
  no error. The embedding revision does not record the bound, so a later change embeds nothing again. The guide and both
  compose files now say this, and a test holds each file's bound a tenth above the passage size. The base file's comment
  that the seam clips what it sends was wrong and is corrected.

## Risk assessment

Nothing in the product, the schema or the prompts changes. The detection report is not a gate, so no release depends on
the new shape. The compose changes are comments.

## Rollback plan

Revert the commit.
