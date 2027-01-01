# 2027-01-01 — Search by meaning in the nightly check

The owner's rule of 31 December 2026 (`docs/reasoning/ROADMAP.md`, "The next test of search by meaning") was met by the paid
run of 1 January 2027, so the semantic arm becomes the way the rest of an oversized entry's call is filled. It is built; it
takes effect on a host once that release is deployed there.

## Design

`selectHistory` takes one more input, `similarity`: a score for each older fact. With a score for every one of them, the older
facts that are no witness are ordered by score, then newest, then id; without, newest first, as before. Everything above
them (the new facts, their witnesses, the pass's other new facts) and below (facts past the pass's target) is unchanged.

The night:

1. plans as before (synchronous, pure);
2. for the entries that plan selected for, reads the pairs that already have a proposal (as before, one read) and, new, each
   entry's closeness (one read an entry, kept for the night);
3. plans again with them. A changed choice of facts can cost differently and let the plan reach an entry it had not, so this
   repeats until no entry is new: each round settles at least one more. A plan selects for at most one entry a call and the
   one it stops at, so a night of two calls usually makes one to three readings;
4. calls, counts and explains as before, from what each call holds.

`readEntryCloseness` is the whole of "all or nothing": nothing older, draft facts, no embedder, another embedder, a
missing vector or a failed read each answer a code and no scores.

`selectHistoryWithin` keeps the promise that a call never holds fewer facts for this. The planner halves a call whose worst case is over
the budget. The closest facts can be longer than the newest: one new fact with 100 newest older facts of 110 characters and 100
closer ones of 118 makes a call of 100 by the typed selector and, by meaning, one of 50. So at each size the planner asks for,
if the choice by meaning is over the budget and the typed one is not, the typed one is returned (`OVER_BUDGET`). Where both are over, the
call is halved as before and asked for again. The paid run never met it: over the three case sets every full call is inside the
budget, which a test holds.

A vector lost for good is repaired here. The dispatcher drops an `EmbeddingTask` after five failures, one a minute, and the
backfill skips a workspace it has finished, so five minutes without TEI would leave a fact without a vector, and its entry without
this, until somebody restarted the backfill. The ids the reading finds without a vector are queued again with the backfill's own
writer (`queueTasks`: a waiting task is left as it is), at most 1,000 an entry, in a transaction of its own. The dispatcher embeds
them as it embeds any task, and the entry's next check finds them. A failure to queue is a code in the log. For this `similarityToAnchors`
names exactly the ids without a vector; before, with no new fact holding one, it named every older fact too.

`similarityToAnchors` is one statement. The vectors are normalised once as they are read, and compared by inner product: a
768-dimension vector is stored out of line, and comparing the columns themselves reads it again for every pair.
Through the repository, inside a workspace transaction, on a sandbox of four cores with 8,000 vectors:

| Older facts × new facts | Five readings, ms |
|---|---|
| 500 × 6 | 12 to 33 |
| 4,000 × 50 | 90 to 102 |
| 3,600 × 400 | 353 to 427 |
| 3,000 × 1,000 | 861 to 993 |
| 2,000 × 2,000 | 1,758 to 2,065 |

The last row is the worst there is: a night reads 4,000 facts of a book, so the two sides add up to at most that. It stays inside the
transaction's ten seconds, so there is no bound past which the check falls back; the repository refuses a larger question.

## Files

| File | Role |
|---|---|
| `src/lib/continuity/history-select.ts` | `similarity`; `rest`: how the older facts were ordered; `selectHistoryWithin`: the budget asked first |
| `src/lib/continuity/similarity.ts` | the scaling, and the embedder that was measured |
| `src/app-layer/usecases/continuity-similarity.ts` | one entry's closeness, or the code that says why there is none; the facts without a vector queued again |
| `src/app-layer/usecases/continuity-check.ts` | reads it between two plans; counts `metrics.selection.fill` |
| `src/app-layer/repositories/vector.repository.ts`, `vector/` | `similarityToAnchors` on both backends |
| `src/lib/continuity/evals/selection/semantic.ts` | the benchmark arm, now a call of the same function |
| `src/lib/continuity/pilot-report.ts` | prints the counts by code |
| `messages/en.json`, `docs/user/continuity.md` | no longer say the rest is always the newest |

## Decisions

- **One function, not two that agree.** The arm had its own loop over the typed selector's answer. It now calls the selector as
  the check does. The loop the paid run judged is kept in `tests/unit/continuity/similarity.test.ts` as the oracle.
- **The embedder is compared by revision** (model, size and prefixes), a constant in code. Production's is the same and a test
  holds them together. Moving production to another model turns this off until somebody measures it again.
- **The pairs and the reasons are those of the call as made.** A fact brought in by meaning can turn out to be a witness of a
  new fact that had no place for it; the page then lists the pair, which is true.
- **Draft facts turn it off for their entry.** They have no vector by design (D35), and ordering only the others would put them
  last for having been missed. With the draft's reading turned on, that is probably nearly every large entry: one claim among up to
  30 is enough, and a large entry is a main character. Ranking the others and leaving the draft's claims in their typed places was
  not tested, so it was not built.
- **The gain is for few new facts, and not all of it is meaning.** At 25 and 60 new facts both ways make the same calls; a call with no
  room left for an older fact is counted `NO_ROOM`, not `BY_MEANING`. With
  shuffled similarities the arm still shows 27 to 31 of the 36 paid pairs (33 with real ones, 26 typed).
- **Found on the way, and not changed:** the product embeds a fact as `name: statement`, the case sets as the statement alone
  (`readEmbeddingItems` in `fact-layer-dispatch.ts`). Changing the product's text would mean embedding every fact again and
  would change retrieval elsewhere. **[TO BE FILLED IN: the case sets' similarities made again in the product's form, and the free
  comparison repeated. Being measured on 1 January 2027; no result yet.]**
- **Nothing is stored that was not.** No migration: the counts are two more keys in the run's metrics.
