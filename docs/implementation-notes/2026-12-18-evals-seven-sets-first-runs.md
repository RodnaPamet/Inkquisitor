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

## The fact sets' second run

The re-run with the detail showed three things, none of them the model being
careless:

- **Answer keys listed one or two facts a passage.** A model that also stated
  "Pip is twelve" failed precision. The owner chose an `alsoAccepted` list per
  case (2026-12-18): true facts the text plainly states, counted as correct for
  precision and never required. Only facts the text states, each with words it
  must contain; never a wrong-predicate copy of an expected fact.
- **Two prompt rules contradicted the validators.** The quote was asked to be
  "the shortest exact words", but a statement is grounded against the quote
  alone, so a tight quote refused its own fact; and a subject was to "prefer a
  book-names spelling" while the validator refuses a subject the passage does
  not name ("Dr. Ines Albar" against "Ines Albar"). Both now say what the
  validator checks (`FACT_QUOTE_RULE`, the subject line).
- **Predicates were read differently.** One guide (`FACT_PREDICATE_GUIDE`) now
  says which predicate a fact takes, the same in all three prompts. Bible facts
  also says how to restate a repeat so the claim key recognises it.

Research and rephrase print their per-case detail too (findings kept and
refused by code, proposals by operation; the model's own declines).

## Files

| File | Role |
| --- | --- |
| `src/lib/research/{run,researcher,model-seam}.ts`, `evals/evaluation.ts` | a run may name no book; the evaluation names none |
| `src/lib/interview/evals/rephrase-evaluation.ts`, `run-evaluations.ts` | `rephraseDetailOf`, printed per failed case |
| `src/lib/sources/evals/case-detail.ts` | `factCaseDetail`, shared by three graders |
| `src/lib/{sources,draft-facts,facts}/evals/evaluation.ts` | the detail on each failed case |
| seven `evals/evaluation.ts` files | the copied-reference check counts every case |
| `scripts/evaluate-packs.ts` | failed calls counted; research and sources detail printed |
| `src/lib/sources/predicate-guide.ts`, the three fact prompts | the shared predicate guide and quote rule; versions bumped |
| `src/lib/{sources,draft-facts,facts}/evals/*.json`, `eval-set.ts` | `alsoAccepted` per case |

## Decisions

- Detail is codes, counts, predicates and subjects only, never model text: the
  summary goes to the workflow's public step summary.
- No bar changed. The sets gained accepted facts and the three fact prompts
  changed; their structural records were regenerated.
