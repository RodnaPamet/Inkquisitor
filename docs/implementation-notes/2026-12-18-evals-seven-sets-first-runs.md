# 2026-12-18 — the seven evaluation sets' first real-model runs

**Commit:** squashed in PR #165.

## Design

The owner approved one real-model run each of research, rephrase, sources (with
the draft reading), bible facts, continuity, book level (with question order)
and materials, at $25 a run, one at a time. None passed on the first try, and
most failures said only a code. This change does three things before any prompt
is touched:

- **Research could not run at all.** `caseRunInput` named a made-up book
  (`eval-book-<case>`). The model call succeeded, but `AiCallLog`'s book key is a
  foreign key, so the call record could not be settled and the run crashed.
  Every other set passes `bookId: null`; research now does too
  (`ResearchRunInput.bookId` is `string | null`; a product run still names its
  book).
- **A failed case says why.** Rephrase names the call's failure and the engine's
  drops by code. Sources, the draft reading and bible facts name the missed and
  extra facts by predicate and subject (`src/lib/sources/evals/case-detail.ts`),
  the validator's refusals, and for bible facts what resolution restated and
  contradicted and the thread ops kept. The sets are synthetic and committed, so
  a predicate and a subject name nothing of an author's; a statement or quote is
  never printed. Research prints its failed cases, not only `BELOW_BAR`.
- **A failed call is counted.** Each fact-shaped set answers a failed call with
  an empty output, which then fails its case as a miss. The script wraps every
  model extractor and prints the failures by feature and code.

## The copied-reference check

Question order (qo-01) and the logline's adversarial case were refused
`STRUCTURAL_OUTPUT_AS_MODEL` for being right: each has one correct answer, so a
correct model answer equals the reference. Seven graders refused on any one
match; the pack, rephrase, reconcile, continuity and stress-test graders refused
only when every case matched. The owner chose to align them (2026-12-18): a
record is refused as copied only when every case holds the reference answer.

## Files

| File | Role |
| --- | --- |
| `src/lib/research/{run,researcher,model-seam}.ts`, `evals/evaluation.ts` | a run may name no book; the evaluation names none |
| `src/lib/interview/evals/rephrase-evaluation.ts`, `run-evaluations.ts` | `rephraseDetailOf`, printed per failed case |
| `src/lib/sources/evals/case-detail.ts` | `factCaseDetail`, shared by three graders |
| `src/lib/{sources,draft-facts,facts}/evals/evaluation.ts` | the detail on each failed case |
| seven `evals/evaluation.ts` files | the copied-reference check counts every case |
| `scripts/evaluate-packs.ts` | failed calls counted; research and sources detail printed |

## Decisions

- Detail is codes, counts, predicates and subjects only, never model text: the
  summary goes to the workflow's public step summary.
- No prompt, set, bar or record changed here; prompt fixes follow from what the
  re-runs show.
