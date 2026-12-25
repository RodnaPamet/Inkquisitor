# 2026-12-24 — K1: the nightly selector, hardened

## Design

The typed selector has been the nightly deep check's live plan since 18 December 2026. A review found that it lost the
facts it exists for, and that the job around it told it the wrong things. `CONTINUITY_PROMPT` and its schema are
unchanged, so no evaluation record moved.

**The selection (`selectHistory`).** It used to write a new fact, then up to six of its witnesses, then the next new
fact, until the call was full. With about sixteen new facts on one entry the later ones were never sent, no reason was
recorded, and the pass marked them covered. The frozen benchmark could not see it: every case has one new fact. Now:

1. The pass's new facts get their places first, at most half of a FULL call (50), however the call is halved. When more
   are new than that, those with a witness go first, then the newest.
2. Their witnesses share the places left, round-robin: every new fact's strongest before any one's second, at most six
   places for one new fact. A halved call keeps at least a tenth of its places for them.
3. Then the pass's other new facts, the newest history, and last what the next pass will cover.

A witness is any fact that reached the check before the new one, so two facts of one pass can be a pair: a first pass,
or an import, has nothing but new facts. `NEW_FACTS_CUT` is said whenever a new fact is not in the call. `pairs` is every
pair the call holds together, and `pairsOmitted` every pair found that it does not.

**A halving selects again** (`planNight`), from all the entry's facts at the smaller size, whether or not the entry
fitted the call by count. An entry of 80 to 100 facts used to be cut to its newest half with no selection and no
explanation, so it was treated worse than one of 101.

**What the job tells the selector** (`continuity-check.ts`):

| Before | Now |
|---|---|
| Draft facts read before the author turned their reading on counted as old | One rule, `reachedAt`, decides whether an entry is due, its order and what is new |
| Facts that arrived after the pass's target took places from the pass's own | They are filler only; the next pass covers them |
| A passed-over entry's retry found nothing new in it | All its facts are new to the retry |
| Two draft facts could take each other's witness places, though the check may not compare them | `comparable` leaves them out, and a draft fact against anything not the bible's |
| Pairs that already had a proposal took places, and the answer about them was dropped | `exclude`, from one read (`proposedAmong`) for tonight's chosen entries only |

**The draft read** (`listLiveDraftForBook`) ranked by entry id and bounded each entry afterwards, so past 2,000 draft
facts the same later entries were read on no night. Each entry's newest 30 are now ranked in the query, then the book's
newest are taken. When even that is cut, the run records `draftReadCut`, the page says so, and the check is not
complete, for as long as the author has the check read the draft.

**A paid call keeps what it did.** The explanation is written with the call's page and cursor, in one transaction, so a
worker lost before the run finishes loses neither. An unexpected error used to write back the cursor the night started
with, and the answered page was paid for again; the cursor now only moves forward, and the page's state is taken over
only once its transaction has committed.

## Results

`src/lib/continuity/evals/selection/many-new.ts` replays the frozen cases with 1, 10, 30, 60 and 150 new facts on the
target. The frozen figures, one new fact a target, are unchanged for every arm, the semantic one included. Holdout, 120
cases, 90 seeded pairs; "before" is the code this replaces:

| New facts a target | Of | Newest-first: sent, pairs | Before: sent, pairs | Now: sent, pairs |
|---|---|---|---|---|
| 1 | 120 | 120, 30 | 120, 74 | 120, 74 |
| 10 | 1,200 | 1,200, 30 | 1,200, 74 | 1,200, 74 |
| 30 | 3,600 | 3,600, 30 | 2,744, 68 | 3,600, 71 |
| 60 | 7,200 | 7,200, 30 | 3,260, 60 | 6,868, 67 |
| 150 | 17,494 | 12,000, 30 | 7,883, 61 | 11,277, 67 |

In a call the budget halves: 1,087, 67 before and 1,200, 68 now at 10; 1,132, 55 and 3,600, 71 at 30; 1,198, 47 and
5,567, 67 at 60; 3,151, 49 and 5,928, 67 at 150.

How far to trust these:

- The seeded trigger is always the target's newest new fact, which favours any plan that takes new facts newest first.
- The filler shares a small vocabulary, so witnesses are denser than in most prose.
- The tenth reserved for witnesses in a halved call came after a first run of this table, over both splits, showed 21
  pairs at 60 new facts without it. For that rule the holdout was not blind.
- Newest-first still sends more new facts at 60 and 150. Past 50 new facts the selector gives some up to put the others
  beside something they could contradict, and says so.

## Files

| File | Role |
|---|---|
| `src/lib/continuity/history-select.ts` | The selection, its join, and the limits a pair is held to |
| `src/lib/continuity/night-plan.ts` | A halving selects again |
| `src/app-layer/usecases/continuity-check.ts` | What is new, comparable and excluded; the cursor; the explanation with its call |
| `src/app-layer/repositories/continuity.repository.ts` | The draft read ranked by entry; `holds` |
| `src/app-layer/repositories/fact-layer.repository.ts` | `proposedAmong` |
| `src/app-layer/usecases/continuity.ts`, `src/components/continuity/ContinuityPage.tsx`, `messages/en.json` | The cut draft read on the page; three sentences reworded so they stay true |
| `src/lib/continuity/evals/selection/many-new.ts`, `arms.ts`, `semantic.ts`, `scripts/continuity-selection.ts` | The measurement at many new facts; the arms follow the selector |
| `src/lib/continuity/reach-witness.ts` | The port test's join, kept equal to the selector's |
| `tests/integration/continuity-selector-hardening.test.ts` | What a night hands the selector and keeps, against PostgreSQL |

## Decisions

- **Half a call for new facts, not all of it.** At 60 new facts all would fit, but half and half is the split that puts
  the most new facts beside a witness, and a fact shown beside nothing it could contradict is rarely worth its place.
  The ones left out are said.
- **The new facts' share is not halved with the call.** 45 new facts survive a halving to 50 places. The price is few
  witnesses there: the reserve keeps five.
- **A retried entry is new as a whole.** The coverage that stood when it was passed over is not stored. Storing it needs
  a column; treating every fact as new needs none, and errs towards checking more. Its "new facts" figure is then the
  whole entry's.
- **The proposals are read after a first plan, and only when it chose an entry's facts.** Planning is pure and cheap, so
  a night with no such entry makes no extra read, and the read names at most two entries.
- **An open draft mismatch excludes its pair; a settled one does not**, because the draft reading may raise it again.
  (Until 25 December this held only until the scene was read again, when the same claim is stored as another fact.)
- **No cap on pairs held together, only on rows stored, and each call has its own part of them.** The count is what
  the call held. The rows stay at 600 a run, 300 for each of the night's two calls. After an import one call can hold
  more than 600 pairs (at 150 new facts most of the development cases do, though their filler is denser than most
  prose), and first come, first served would leave the night's second entry a card with no pairs and a dismissal keyed
  on none, which would then hide later nights that checked other facts. The selector lists the pairs it placed first
  and goes round the new facts, so a cut list still has a row for every new fact with a pair. A part is fixed, not
  shared out by how many calls a night makes, so the same pairs give the same dismissal key whatever else that night
  checked.

## Risk assessment

No schema change (comments only) and no migration. The deep call's prompt, its budget, the night's share, the charges and
the number of calls are unchanged; what changes is which of an entry's own facts are in the call. The two behaviours an
author can notice: the card may list more pairs, and an entry halved by the budget is now explained where it was silent.
A first pass over an entry of thousands of facts now looks for pairs among all of them: 4,000 facts sharing 60 words took
about three seconds of the worker's time and no notable memory, once a pass. The draft read is two statements where it
was one, and runs only for a book whose author turned that on. Rows and metrics stay ids, counts and codes.

## Rollback plan

Revert the commit. Nothing stored needs undoing: the explanation rows have the same shape, `draftReadCut` is an extra
key in a run's metrics that older code ignores, and the cursor is written as before.
