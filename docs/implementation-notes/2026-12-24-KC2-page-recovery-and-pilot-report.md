# 2026-12-24 — KC2: the page, the job's failures, recovery and the pilot report

An audit compared the reasoning plan's later steps (I3 to I5) with what had been built. This package does what was
missing. Results and open decisions are in `docs/reasoning/ROADMAP.md`; this note is the design.

## Design

**A night asks who and what stands, before each call and after each answer.** The job used to read the book, the acting
member and the draft setting once, at its claim. `standingOf` reads them again:

- the book deleted, or read-only on the plan: the night stops by that name and nothing more is sent;
- the member removed or demoted: another member who may act takes over, and the checker is rebuilt for them; with none,
  `NO_ACTOR`. The run's end is written under the job's own scope when no member stands;
- the draft reading turned off: the rest of the night is planned again from the cursor over bible facts alone, and a draft
  pair in an answer already on its way is dropped and counted (`refusals.DRAFT_READING_OFF`). The save reads the setting
  inside its own transaction.

The drill of a member who leaves *while the model answers* found a defect in the model layer, not in this job. A call's row
names its book, and row-level security then refuses the row, because that member reaches no book any more. All three attempts
to settle failed: the night ended `INTERNAL`, and a call the workspace had paid for had no row and no cost. The last attempt
(`safeCallRecord`) now names no book, which the database takes from anybody bound to the workspace. Every feature that calls a
model gains by it, and only that last attempt changes.

A fact deleted between the plan and the save was already refused (`NOT_LIVE`); it now has a drill.

**A selector that throws is that entry's failed night.** Ending every night on it held the book's check for ever. The
entries planned before it are still checked. The entry then fails like one whose answer is never valid: counted, passed over
after three nights in a row, said on the page, tried again in the next pass.

**Rollback is one argument, and the job can take that step for a test** (`typedSelector: false`). The tests cover a night, the
middle of a pass, and what the card says afterwards.

**What the page now says of a pair** (`pair-view.ts`, pure, computed at the read):

- *when* each fact holds: its own words for the time, else the beat or event it is tied to with its place in the order, else
  its scene's time or beat;
- *why* the check read the two together: what each states, and at most five words both use;
- *doubt*: a finding that is not a fixed rule's is worded as possible, and a line says when a fact has no time or the two
  cannot be ordered. A draft mismatch, listed in its own part of the page, says both the same way; its draft side stands at
  its scene's beat or time, as the comparison reads it.

Two cuts that were recorded and never shown are on the card, and a check with either is not complete: the facts past the
rules' group for one entry, and the draft facts past one entry's bound. They come from the last night that compared
anything, so a night with nothing to do does not wipe them away.

**The pilot report** is a pure aggregation (`pilot-report.ts`) over three reads outside row-level security, under a reason of
its own (`continuity-report`): finished runs, proposals grouped by run and status, dismissals grouped by book. It is an
operator's script, reached by no route.

## Files

| File | Role |
|---|---|
| `src/app-layer/usecases/continuity-check.ts` | What stands during a night; a throwing selector; the rollback step |
| `src/lib/ai/call-structured.ts` | A paid call's last settlement names no book |
| `src/lib/continuity/pair-view.ts` | When, why and doubt, from the facts as they stand |
| `src/app-layer/usecases/{continuity,fact-proposals}.ts`, `src/app-layer/repositories/continuity.repository.ts` | The page's reads, the two cuts, the report's reads |
| `src/components/continuity/{FactWhen,SelectionExplanation,ContinuityPage,DraftAgainstBible}.tsx`, `messages/en.json` | The words |
| `src/app-layer/usecases/draft-mismatches.ts` | A draft mismatch's doubt about its times |
| `src/lib/continuity/pilot-report.ts`, `src/app-layer/usecases/continuity-report.ts`, `scripts/continuity-report.ts` | The report; bundled to `dist/continuity-report.mjs` |
| `src/lib/db/rls-middleware.ts` | The reason `continuity-report` |
| `tests/integration/continuity-{live-drills,pair-view,report,selector-rollback}.test.ts` | The drills, against PostgreSQL |
| `tests/e2e/continuity-explanation.spec.ts` | Keyboard, axe and 360 px in a browser |
| `docs/reasoning/{ROADMAP,DECISION}.md` | Rolling back, the recovery drill, the pilot report, the owner's question |

## Decisions

- **Nothing new is stored.** The shared words are author text, and the explanation's tables hold ids and counts. So *why* is
  worked out again at each read; when a fact has changed since, the reason follows the fact, as the statement does.
- **A pair the author marked "Both are true" stays quiet**, and its explanation is a fact the next check may read. That covers
  a narrator who lies on purpose: there is no separate "unreliable" mark, and none was asked for.
- **"Possible" is for a model's finding, for a clash with the draft, and for a rule's pair whose times do not settle it.** A
  rule compares two plain values, and at one time that is a sure thing. But the rules take a fact with no stated time to
  overlap everything, so a heading that says "at the same time" would contradict the line under it.
- **Every clash with the draft is "possible", also one the rules found:** its draft side is a model's reading of a sentence.
- **The report counts a draft mismatch that settled by itself for neither side.** It is not an author's answer. "Fix the
  draft" is one, that the contradiction is real, so it counts as useful before and after the scene is fixed. The two are told
  apart by who decided; when that person's account has since been deleted, the row no longer says, and it counts for neither.
- **A night stopped part-way is not a skipped one.** Since a night may stop for a lost book after a paid call, the report
  goes by whether a call was made, not by the outcome alone.
- **The report's books are ordinals.** Whoever reads it to judge the selector needs no way back to an author.
- **The recovery drill ran the previous release's source, not its image.** (Corrected 25 December: that release has no published
  image, its build failed.) The machine has no container runtime. The schema,
  the generated client and the code were that release's own.

## Risk assessment

- *The job (medium).* It reads more between calls: a few short reads around each of at most two calls a night. A mistake there would stop a
  night early, by name, and the next night resumes at the cursor; it cannot send more, since every path still passes the
  nightly share, the per-call budget and the charge. The prompt, its schema and its evaluation record are untouched.
- *The ledger's last attempt (low).* It ran only when two settlements had failed, and wrote the book then too. A row without a
  book counts in the workspace's spend and not in that book's AI-use record.
- *The bypass reason (low).* Three reads that select no encrypted column, called by one script.
- *The page (low).* One read more, the same at any number of facts (and one in the scene editor, when the scene has a mismatch). It shows no member anything the facts on the same page did
  not already show.
- *No migration.*

## Rollback plan

Deploy the previous image. Nothing stored changed shape: `refusals.DRAFT_READING_OFF` and the error code `SELECTION_FAILED`
are values the older page does not read. An entry passed over after a selector failure is retried by either release. To take
only the selector away, see `docs/reasoning/ROADMAP.md`, "Rolling the selector back".
