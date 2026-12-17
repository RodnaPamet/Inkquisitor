# 2026-12-17 — selection-detection: the model run

**Run:** Evals run 50140881012 on `main` 6947f7d (`packs: none`, `selection_detection: true`, budget $25).

## Design

The harness from `2026-12-13-selection-detection-eval.md` was run once against the real model, the deep tier, through
the unchanged `CONTINUITY_PROMPT`. The figures below are the run's own summary line, read from the job log; the
`pack-evaluation-records` artifact holds the full record.

| Arm | Calls | Pairs shown | Detected (of shown) | Unexpected pairs proposed | Refused items |
|---|---|---|---|---|---|
| NEWEST_FIRST | 45 | 10 / 40 | 9 (90%) | 246, in 25 cases | 0 |
| TYPED | 45 | 32 / 40 | 25 (78%) | 151, in 16 cases | 0 |

## Decisions

- The figures go into `docs/reasoning/` as a report. No gate moves and no production default changes: the selector
  stays behind `CONTINUITY_SELECTOR_SHADOW`, and making it the live plan is the owner's decision.
- "Unexpected pairs" is what the harness grades as false alarms: any proposed pair the case does not expect. The cases'
  filler facts are synthetic and unlabelled, so some of those pairs may be real contradictions. The column is an upper
  bound on false alarms, and is reported as such.
- The run's summary line `Model calls: 0; spent: $0.0000` counts the pack generator's calls only; this run sent no
  pack. The detection and prose-judge calls are in the throwaway workspace's ledger under the $25 ceiling.
- One run, one model, synthetic cases: a second run, or real books, could move these figures.
