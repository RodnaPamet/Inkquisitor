# 2026-12-24 — K2: a Continuity page that says only what the check did

## Design

The nightly card and its explanation ("Why these facts were checked together") made claims the check did not support.
Stacked on K1 (the selector itself). The deep call, its prompt and its budget are unchanged.

**New facts no check held.** An entry with more new facts than one call holds sends some of them. When the pass ends, all
of them count as covered, so the rest lead no later check. The page still said "every fact checked", because the figure
was kept only in the run's metrics and nothing read it. Now each answered call adds the new facts it did not hold to
`ContinuityCheck.newFactsUnchecked`, in the transaction that saves its page. The count runs over all the nights of a pass
and is reset when a new pass starts, as `parkedSubjects` is. Above zero, the pass is never complete, and the card says how
many, outside the explanation, which an author may dismiss.

Older facts left out are not counted: earlier passes covered them, and a very full entry would otherwise never be
complete. So the best outcome now reads "every new fact checked", which is what a complete pass did.

**The explanation speaks for the call as made.** K1 already took the pair counts and "new facts were cut" from the call.
What was left: "no earlier fact shared a topic … the rest was the newest of the older facts" was also said on a first
pass, where there are no older facts, and with nothing new. It is said now only of a call that holds both. An explanation
stands until a later night explains the book again, so for a book that does not change the old sentence would have stood for
good: the migration corrects the stored reasons too, where the stored counts prove them false.

**Dismissing.** A dismissal hashed whatever was stored at the click, so a page left open overnight hid an explanation
nobody had read. The request now names the key of the explanation shown. If a night has replaced it, the answer is 409
`EXPLANATION_CHANGED`, nothing is written, and the page reloads with the new one. The wording no longer promises that
other facts bring it back: an explanation with no pairs is keyed on its reasons alone (the owner's definition, kept), so
other facts may not.

**A deleted scene's words.** With the draft read by the deep check, a pair could show a sentence taken from a scene the
author had since deleted. The read now withholds the statement and keeps the source, until the scene is restored.

**The list is collapsed.** An entry can list 300 pairs above the contradictions. They open on request; the counts and
reasons always show.

## Files

| File | Role |
|---|---|
| `prisma/migrations/20261224100000_continuity_new_facts_unchecked/`, `prisma/schema/continuity.prisma` | The count, its CHECK, what the stored explanations already prove about finished passes, and their false reasons corrected |
| `src/app-layer/usecases/continuity-check.ts` | Adds each answered call's unread new facts |
| `src/app-layer/usecases/continuity.ts` | `complete`, the count, the explanation's key, the refused dismissal |
| `src/app-layer/repositories/continuity.repository.ts` | The withheld statement |
| `src/app-layer/schemas/continuity.ts`, `src/lib/continuity/api-client.ts`, the dismissals route | The key in the request |
| `src/lib/continuity/history-select.ts` | When "no witness" is said |
| `src/components/continuity/ContinuityPage.tsx`, `SelectionExplanation.tsx`, `messages/en.json`, `docs/user/continuity.md` | The page and its words |
| `tests/unit/continuity/explain-selection.test.ts` | `explainSelection` and `boundSelection`, which had no test of their own |

## Decisions

- **A count on the check, not the last run's metric.** A pass may span nights, and only an early one may have left
  something out. `subjectFactsCut` also counts older facts.
- **Reset by the next pass, though the facts stay unread.** Keeping it would leave a book incomplete for good after one
  large import, and retrying the entry would buy a deep call every week. The card and the help page say they are not tried
  again by themselves. Reading them in later calls would be a change to the check, and to its cost.
- **An entry passed over before counts as new as a whole when it is retried** (K1), so its count then includes facts an
  earlier pass may have read. The count stays (it errs towards saying less was checked), and the words are true of both
  cases: the facts "may not have been checked", the entry had "more facts to check" than there was room for, and the
  explanation says "counted as new". What was new before the entry was passed over is not stored, so the two cannot be told
  apart after the fact. The help page says why.
- **Stored reasons are corrected only where nothing had a pair.** With NO_WITNESS stored, the earlier release's call was the
  entry's newest facts in order, so the counts say exactly what it held. An entry with pairs may still say that new facts
  were left out when all were sent, until its next explanation; its counts cannot show it.
- **Finished passes get a lower bound.** Where a stored explanation has more new facts than its call held facts, at least
  the difference was left out, and the migration writes that. Nothing else about a past pass is known, so nothing else is
  claimed. Such a book reads "not every fact was checked" until its next pass.
- **The key is required.** A tab opened before the release posts without it and is refused (400) until it is reloaded.
- **The key goes to readers too.** It is a keyed hash of ids and codes, and means nothing outside the workspace.
- **The statement is withheld in the repository**, so no caller can show it by mistake. The scene's title stays: showing it
  is a recorded decision, and Recently deleted lists it.
- **Pairs stay repeated in the payload.** Sending each fact once would change the view's shape for a list that is now
  closed by default.

## Risk assessment

One additive column with a default and a CHECK, and two UPDATEs: the check's rows and the reasons of stored
explanations; no lock of note on tables of a few rows a book. An explanation dismissed on a corrected reason shows once
more. The previous release reads and writes the table as before. The new checks can only make the page claim less. The
dismissal route is stricter; nothing else calls it. No author text is stored, logged or audited that was not, and one
read returns less than it did.

## Rollback plan

Redeploy the previous release. It ignores the column, whose default keeps its inserts valid; the migration stays
(forward only). While it runs the count is neither added to nor reset, so after rolling forward again a book may show an
old count until its next pass. The corrected reasons are codes it knows. Dismissals made by either release have the same
key and stay valid.
