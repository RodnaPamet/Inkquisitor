# 2026-12-24 — KC1: finishing the selection experiment

An audit compared the original reasoning plan (I0 to I2) with what had been built. This package does what was missing.
Results and open decisions are in `docs/reasoning/ROADMAP.md`; this note is the design.

## Design

**One production change: the read is ordered by arrival.** The nightly check reads at most 4,000 facts of a book, newest
first. "Newest" was `createdAt`, when a row was written. Everything after the read uses arrival (`arrivedAt`): a source
fact is new when the author confirms it. In a book past the bound, a source fact read early and confirmed late was cut,
and the pass then marked it covered, so no night would have checked it. `ContinuityFactRepository.listLiveForBook` now
ranks ids in SQL by arrival and reads those rows through Prisma, which decrypts them, as the draft read beside it
already did. Ties go by id in byte order, so the read does not depend on a collation.

**Everything else is evaluation code**, under `src/lib/continuity/evals/selection/`, which no product module imports. The
live selector, `CONTINUITY_PROMPT`, its schema and its evaluation set are untouched.

- **A fact has two times.** `SelectionFact.createdAt` beside `arrivedAt`, and `at` for its place in the story. Both are
  optional and absent from the first set, whose digest and whose calls to the model are byte for byte what they were
  (both pinned).
- **Two more arms**, the word-overlap baseline I2.1 asked for: with the entry's name, and without it.
- **A fresh holdout**, frozen before it was run: the generator, its digest and the five arms were committed first
  (`51ee7aa2`), then every arm was run once, at the production price and in the benchmark's units, with the same result.
  What was read afterwards (by size, by number of new facts, by kind) came from those same calls.
- **Supplementary scenarios** with a digest of their own: a renamed character, a negated sentence, a pair another fact
  explains, a three-night pass, an entry over the budget, a source fact confirmed late.
- **A replay that says what each night did**: the cursor before and after, the facts left out, each call's worst case.
  `real-cost.ts` prices a call as production does.
- **Paired outcomes** (`paired.ts`): pairs gained and lost, and a seeded percentile bootstrap that resamples whole
  clusters, by book or by text. It is a development statistic (REVIEW C6).
- **Work counted, time reported** (`work.ts`, REVIEW C2): reads and comparisons through getters on the facts, held by a
  test; five warm-up and thirty timed runs, printed and never judged.
- **The detection harness** records each answer's tokens and price, counts the calls answered with no pair, pairs the two
  arms, and knows two samples by digest. The Evals input now asks the fresh one.
- **The semantic arm** is the typed selector, fact for fact, whenever its vectors may not be used. The program that makes
  the vectors is committed (`semantic-make.ts`, `npm run continuity:embeddings`), with a check against the committed ones.
  A fixture belongs to one case set (`ScoreSet`): the arm refuses the first set's similarities for the fresh cases and the
  other way round, and `continuity:selection -- --fresh --scores <file>` reads the fresh ones once somebody makes them.

## Files

| File | Role |
|---|---|
| `src/app-layer/repositories/continuity.repository.ts` | `listLiveForBook`: the newest facts by arrival |
| `src/lib/continuity/evals/selection/{cases,pipeline,arms,detection,semantic}.ts` | Two times a fact, the nights, the overlap arms, cost and pairing, the fallback |
| `src/lib/continuity/evals/selection/{fresh-cases,supplementary-cases}.ts` | The two new sets |
| `src/lib/continuity/evals/selection/{call-lines,real-cost,paired,work,semantic-make}.ts` | A call's blocks, its price, the interval, the work, the similarities |
| `scripts/continuity-selection.ts`, `scripts/continuity-embeddings.ts`, `scripts/evaluate-packs.ts`, `.github/workflows/evals.yml` | The reports, the generator, the fresh detection sample |
| `src/lib/continuity/history-select.ts`, `src/lib/reasoning/reach.ts` | Comments only: the relation is not "reviewed"; the test that pins the copy, by its real name |
| `tests/integration/continuity-selector-{hardening,rollback}.test.ts` | The late source fact; two entries of one name; a superseded fact; the draft turned off again; the selector taken away in the middle of a pass |
| `tests/unit/continuity/selection-*.test.ts`, `history-select.test.ts`, `reach-witness.test.ts`, `tests/fixtures/reasoning/mira-example.json` | The figures, the determinism, the plan's own example as given |

## Decisions

- **Order the read, not a second read.** A bounded read of what arrived since the last pass would have done it too, with a
  second bound to explain. One order for the read and for "new" leaves nothing to keep in step.
- **A decision carried to a changed file's next version keeps its old arrival.** The fact makes the same claim, already
  checked; the check has always read it so, and the read now agrees.
- **The live method was not changed**, though two findings argue about it: in entries with many new facts the selector
  loses recent pairs newest-first keeps, and plain word overlap is not certainly worse. Changing it is the owner's
  decision, and either change needs a holdout nobody has looked at.
- **The fresh holdout is now used.** Its figures are pinned and the set is frozen; an arm that changes needs another one.
- **The rollback is tested on the state a night stores.** Production has no switch for the selector: taking it away is a
  release. The test runs the real job with the selector withheld from `planNight`, and asserts the cursor and what was paid.
- **`detectionRecord` names its sample**, so nobody can grade one sample's answers as the other's.
- **On the fresh sample an unexpected pair is a clear false alarm only between two errands.** An errand can contradict a
  planted fact (a delivery, by somebody confined to the infirmary), so the detection report counts the pairs that hold one
  apart (`unexpectedWithPlanted`) and calls neither right nor wrong. The frozen cases did not change for it.
- **42 of 60 is what the typed selector's join had to work with, not a ceiling for every arm.** The first version of this
  package said the second; plain overlap shows seven pairs that share no word, through the entry's name. A test holds
  which arms reach such pairs.
- **The predicate relation is no longer called reviewed.** Nobody had reviewed it.

## Risk and rollback of the read order

**Risk: low.** Only a book of more than 4,000 live facts reads a different set, and only when it holds a source fact
confirmed after it was read. The statement filters exactly what the old one did, inside the caller's transaction, with
row-level security and the book scope as before; the rows still come through Prisma. It is one statement more a night
for each book, over the facts of one book, and the sort is by an expression no index serves, as `createdAt` within a book
had none. No schema change, nothing stored differs.

**Rollback:** deploy the previous image. Nothing written by the new one is read differently by the old.
