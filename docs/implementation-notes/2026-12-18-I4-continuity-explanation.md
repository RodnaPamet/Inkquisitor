# 2026-12-18 — I4: the explanation on the Continuity page

**Commit:** see the pull request (branch `claude/inkq-continuity-explanation`).

## Design

Since the owner's decision of 2026-12-18 the nightly deep check chooses an OVERSIZED subject's call (more facts than
one call carries) with the typed selector (`selectHistory`): the pass's new facts, then the older facts each could
contradict, then the newest of the rest. Until now the run kept one count of it (`metrics.selection.witnessPairsShown`)
and the author could not see why a call held what it did. I4 keeps the WHY and shows it, read-only.

```
selectOversized (planNight)  ── HistorySelection kept in memory, by subject key (words never leave memory)
        │
call answered (validated, raised)  ── explainSelection(subjectKey, held, ids of the call AS MADE)
        │                                → one subject row + one pair row per placed witness pair (shown?)
finish (run's transaction)  ── boundSelection (≤ 600 pair rows a run, pairsCut)
        │                    ── ContinuitySelectionRepository.replace: delete earlier runs' rows, insert this run's
Continuity page  ── subjects (take 101) → the run's pairs (take 601) → the pairs' LIVE statements by id (one read)
        │
SelectionExplanation on the nightly card ("Why these facts were checked together")
```

Two tables, ids and counts only (owner decision): `ContinuitySelectionSubject` (the subject's order key, new facts,
facts sent and left out, pairs shown and not, reasons as codes, `pairsCut`) and `ContinuitySelectionPair` (two plain
fact ids with no foreign key, `shown`). Both carry the run's book in a same-book composite key to `ContinuityRun`
(a new unique index `(workspaceId, bookId, id)` on it), cascade with the run and the book, and have FORCE RLS,
`workspace_isolation`, `superuser_bypass` and the RESTRICTIVE `book_scope`; `app_user` holds no UPDATE or TRUNCATE.

## Files

| File | Role |
| --- | --- |
| `prisma/schema/continuity.prisma`, `prisma/migrations/20261219130000_continuity_selection/` | the two tables, their CHECKs, RLS, grants; the run's same-book unique |
| `src/lib/continuity/vocabulary.ts` | `SELECTION_PAIRS_PER_RUN_MAX`, `SELECTION_REASONS` |
| `src/app-layer/repositories/continuity.repository.ts` | `ContinuitySelectionRepository` (replace, reads), `ContinuityFactRepository.liveStatements` |
| `src/app-layer/usecases/continuity-check.ts` | keeps each oversized subject's selection; `explainSelection` on an answered call; `boundSelection` and the write in `finish` |
| `src/app-layer/usecases/continuity.ts`, `src/lib/continuity/api-client.ts` | the page's `selection` and its types |
| `src/components/continuity/SelectionExplanation.tsx`, `ContinuityPage.tsx`, `messages/en.json` | the section on the nightly card |
| `tests/helpers/continuity.ts` | `seedSelection`: an oversized subject explained, through the product's own nights |
| `docs/user/continuity.md` | the help paragraph |

## Decisions

- **What is stored is the call AS MADE.** `shown` asks whether the answered call — after the per-call budget's
  halving — held both facts, not whether the selector placed them. `pairsOmitted` is the selector's pairs found with no
  room plus its placed pairs the halving cut; only placed pairs get rows (the selector's no-room pairs are a count).
- **Only answered calls are explained.** A subject whose call was refused, failed or never made gets no row: the page
  says why facts WERE checked together, never what a plan intended.
- **The latest run, not a history.** A run that made at least one answered deep call replaces the book's rows (none,
  when no subject was oversized, so a stale explanation does not outlive a whole-subject night); a run that made no
  deep call (nothing new, a stop, the kill switch, no evaluation record) leaves the last one standing. A pass that
  spans nights is explained by its last night only; a history would need retention rules nobody has decided.
- **Facts are read as they stand.** Pair rows hold ids with no foreign key (a fact may be superseded or deleted, and
  an explanation must not block either); the page reads live statements in one query and a gone fact reads
  "no longer in the book".
- **No words, by construction and by CHECK.** `WitnessPair.words` never leaves memory; the subject key is
  `KIND:elementId` and fact ids an id's shape (CHECKs), and the reasons a closed list. `metrics.selection` is unchanged.
- **Statement count.** The page adds one read when nothing is explained and three at most; the load test holds the
  count equal at 1,000 and 2,000 facts (37 each, 36 before).
- **Read-only first** (owner decision). Dismissing an explanation so it survives the next night, and opening each
  fact's sources from a pair, are the remaining I4.H items.
