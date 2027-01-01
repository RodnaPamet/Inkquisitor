# Inkquisitor · deep-check history selection roadmap (reviewed)

Reviewed adversarially on 13 December 2026 against `7727f44e9b` (the revision the plan was written against).
Supersedes the unreviewed "Tensor Logic implementation roadmap" (RodnaPamet reasoning roadmaps, I0–I5). Findings:
[REVIEW.md](REVIEW.md), section "Inkquisitor". This is a planning document for an experiment; the product's own
roadmap is [docs/ROADMAP.md](../ROADMAP.md).

## The question

When a subject holds more live facts than one deep continuity call carries, does the call still show an older fact
beside the new fact it matters to? The deep check is the model pass that judges what the code rules cannot
(`src/lib/continuity/rules.ts` header). When this was asked it saw a subject's NEWEST 100 facts (`night-plan.ts`), two
calls a night.

## Now (1 January 2027)

- **Decided on 31 December** by the owner. The typed selector stays live, with no switch. The paid run over the FRESH sample was
  approved: once, at most $17.50, published whatever it shows. It was made that day and cost $2.09. Search by meaning was tested again, by a
  rule fixed first: one paid run, made on 1 January 2027 for $1.73. The counted and seeded tests that took the place of human or live ones are accepted
  as final; reviews by people stay open.
- **What runs.** The nightly check reads a book's facts newest-first by arrival. An entry too large for one call is chosen by
  the typed selector, in the code since 18 December and corrected on 24 December. The first app image that holds it was
  published on 22 December; what any host runs is not recorded here.
- **What it is worth.** On a fresh holdout it shows 36 of 60 seeded pairs, against 0 for newest-first and 25 for plain word
  overlap, and loses 7 of the 30 pairs newest-first keeps ("The fresh holdout"). With a real model, on pairs none had
  seen, the check found 24 of 40 seeded contradictions against 10 for newest-first ("The result"). It found every pair it was shown. The other 16
  were never sent, and four of them were recent pairs that newest-first does send. In the first run it was 25 of 40 against 9.
- **Search by meaning, measured beside it.** On the same holdout, filling the rest of a call by similarity shows 47 of the 60, and
  leaves out twice as many of the recent facts newest-first would send. The plan's own rule did not promote it there.
  On a third set, unseen until then, it shows 45 of 60 against 38, and as many recent pairs. In the one paid run over that set, on
  entries with few new facts, the model found 33 of 36 contradictions from its calls and 26 from the live selector's, and flagged nothing else in either. **All three parts
  of the owner's rule hold** ("The paid run"), so it is built into the nightly check, and takes effect on a host once that release is
  deployed there ("Search by meaning in the nightly check").
- **False flags.** On 60 invented entries with nothing to find, neither way of choosing facts raised one ("The run over 60 clean cases").
- **What is not known.** How often a real entry is too large; whether the check raises more false flags on a real book; what authors
  make of a pair. No real book has been read.
- **Is the plan complete? No.** Of the ten steps in the register, seven pass (I0, I1, I2, I4, the fact-loss fix, the `reach` port and
  the live selector), the owner replaced one (I3), one is open (the model run, made, with the labels of two people still to come), and one is
  blocked (I5). The last two sections say what was replaced, and what each open thing waits for. The register is [Review.csv](Review.csv).

Below, what was measured comes first, then what was found wrong and repaired, then what is left.

## State at I0, measured (13 December 2026, `7727f44e9b`)

What the experiment started from. The line numbers and the behaviour are that revision's; the fixes are below.

Limits: two deep calls a night, 100 facts a call, 10-fact minimum, a 4,000-fact read, $0.75 a call
(`src/lib/continuity/vocabulary.ts:153-158`, `prompt.ts:36`). The benchmark
(`src/lib/continuity/evals/selection/`, `npm run continuity:selection`) replays the shipped pipeline — read, rule
sweep, `planNight` night after night — over seeded fictional books, model-free. Its findings:

| Limit | Behaviour found | Cause the benchmark records |
|---|---|---|
| 4,000-fact read (`continuity.repository.ts:274`) | ordered subject, `statedAt` ASCENDING: a cut loses whole later subjects by id and the **newest** facts of the boundary subject | `READ_CAP` |
| rule sweep, 400 facts a subject (`rules.ts:370-392`) | compares the **oldest** 400; the run records `compared` and never the group cut (`continuity-check.ts:495-496`) | `RULE_GROUP_CAP` |
| oversized subject (`night-plan.ts:87-93`) | newest 100 by arrival; older facts never shown in the pass | `SUBJECT_CUT` |
| budget halving (`night-plan.ts:109-114`) | a subject that fits by count but not by budget keeps the front of its list — its **oldest** half — and drops the new facts | `HALVED_OLDEST` |

Two clocks: the read orders by `statedAt`, the planner by `arrivedAt` (`decidedAt` for a source fact,
`continuity-check.ts:222`). The replay used both for that revision's order only. The case set gave a fact one arrival
and no writing time, so it could not show a source fact read long ago and confirmed late; `cases.ts` has carried both
since 24 December, and the case that needs them (`s-late-source`) found a loss in production ("Fact-loss fix", below).

Every pass of this case set also ends in one night, inside its budget, in the benchmark's own units. What a longer
pass and the production price do is in "Nights, price and planning", below.

**Baseline** (case set v1, digest `2012cc37…`; v2 adds a TRAIT family and leaves these figures unchanged): development 0/30 POSITIVE pairs and 15/15 IN_WINDOW pairs recovered, all 30
losses `SUBJECT_CUT`; holdout 0/60 and 30/30, all 60 `SUBJECT_CUT`. POSITIVE cases are built so newest-first cannot
show the pair; that zero is a property of the fixtures, not a finding. Every boundary case records exactly the cause
it was built for.

**How often it matters** (modelled book shapes — Zipf over subjects, twenty facts a subject on average; the product
has no measured books, so these are assumptions stated as such):

| Facts | Subjects | Zipf | Largest subject | Subjects > 100 | Facts outside the window | Facts the read never returns | Facts the rules never compare |
|---|---|---|---|---|---|---|---|
| 500 | 25 | 1.0 | 131 | 1 | 31 | 0 | 0 |
| 2,000 | 100 | 1.0 | 386 | 3 | 408 | 0 | 0 |
| 4,000 | 200 | 1.0 | 681 | 6 | 1,067 | 0 | 281 |
| 10,000 | 500 | 1.0 | 1,472 | 14 | 3,386 | 6,000 | 1,499 |
| 10,000 | 500 | 0.8 | 776 | 12 | 1,785 | 6,000 | 421 |

The window cut affects a handful of main characters from about 2,000 facts. Past 4,000 facts the read cap dominates:
at the load test's 10,000 facts, 60% of a book's facts reach neither the rules nor the deep check, and no change to
the planner can recover them.

## Plan

### I1 · Exact typed selector (first decision) — measured

`src/lib/continuity/history-select.ts`, a pure selector for an oversized subject, reached only through an optional
`planNight` hook (`selectOversized`), which production did not pass when this was measured and has passed since
18 December 2026: same subject ∧ a **named predicate relation**
(`PREDICATE_RELATION`) ∧ a shared proposition word (content words minus the subject's background words) ∧ story
positions not provably incomparable. Fill order: the new facts, then their witnesses (pairs kept together, so a budget
halving keeps them), then the newest filler. "Exact" means the join over that relation: the indexed join equals an
exhaustive enumeration on 200 seeded books. The relation itself is a table somebody wrote, not a discovery
("The predicate relation", below).

Three arms were frozen and run together once on 13 December 2026 (case set v2, digest `e5fca7b4…`). The two
word-overlap arms, the cheap baseline this plan's I2.1 asked for, were left out and nobody said so; they were added on
24 December, on a holdout already used:

| Arm | Dev POSITIVE | Dev IN_WINDOW kept | Holdout POSITIVE | Holdout IN_WINDOW kept | Holdout facts displaced from the window |
|---|---|---|---|---|---|
| Newest-first (shipped) | 0/30 | 15/15 | 0/60 | 30/30 | 0 |
| Same predicate | 5/30 | 14/15 | 10/60 | 30/30 | 2,506 |
| Word overlap | 30/30 | 15/15 | 55/60 | 30/30 | 4,674 |
| Word overlap, the entry's name left out | 22/30 | 15/15 | 44/60 | 30/30 | 288 |
| Typed selector | 22/30 | 15/15 | 44/60 | 30/30 | 141 |

Case by case, with 95% bootstrap intervals over books (a development statistic: one generator wrote every case, and
the interval says only how much a figure owes to which cases were drawn), the typed selector's holdout pairs are ahead
of the same-predicate arm's by 34 to 0 (+0.57, 0.45 to 0.68; 0.38 to 0.78 when cases of one text are resampled
together), even with the nameless overlap on every case, and behind plain overlap by 0 to 11 (−0.18, −0.28 to −0.08).
So on this set the predicate relation earned nothing over a word test, except in what it left in the call.

By kind on the holdout, the typed selector recovers SECRET, LOCATION, POSSESSION and TRAIT 10/10 each, ABILITY 2/10
(irregular verbs: "cannot swim" / "swam") and PARAPHRASE 2/10 (both are the one paraphrase whose two statements share a
word, "eye"; the other three pairs share none).

**How independent the holdout is.** Only objects and places are split between development and holdout. The other pools
are shared, so for half of the kinds the holdout mostly repeats development sentences under another name:

| Kind | Holdout cases | Distinct pairs of statements | Cases whose pair development also holds |
|---|---|---|---|
| SECRET | 10 | 8 | 0 |
| LOCATION | 10 | 10 | 0 |
| POSSESSION | 10 | 6 | 0 |
| ABILITY | 10 | 4 | 8 |
| TRAIT | 10 | 4 | 10 |
| PARAPHRASE | 10 | 4 | 6 |

The selector was not tuned on the development run, so this did not raise its figures. It does mean that TRAIT, ABILITY
and PARAPHRASE are four texts each, not ten cases. The set is frozen; the next one splits those pools (below).

Case set v2 added the
TRAIT family after the development run showed every positive crossed predicates — a bias against the same-predicate
arm — and before any candidate saw the holdout. The selector was written before the first run and not tuned.

**Decision · PASS at the selection level, with its limits stated.** It shows many more seeded pairs at the same
call count and facts sent, keeps every in-window pair and displaces about one window fact a case. What it does NOT
show: how often a real subject is past the window (the prevalence table is modelled), whether the model flags a pair
it is shown (a paid Evals gate), and anything about facts the 4,000-fact read never returns, which dominate at scale. The plan's other
target, no more false flags on 60 clean cases, was not measured then. It was on 25 December 2026, and is met on
invented cases ("The run over 60 clean cases").

### The fresh holdout (24 December 2026)

`fresh-cases.ts`, digest `c82ffbf7…`: 120 new books, 60 different pairs of statements (ten a kind) with no content word
in common with the first set, entries of 130, 400, 700 and 1,500 older facts, 1, 6, 25 or 60 new facts each, passes of
two and three nights, and every "sold, then used" pair placed in story order. Its digest and all five arms were
committed before any arm was run on it; it was then run once. Nothing was tuned on it, and the breakdowns below were
read from that run.

| Arm | Pairs shown | In-window pairs kept | Facts displaced | Typed selector ahead by (95%, over books) |
|---|---|---|---|---|
| Newest-first | 0/60 | 30/30 | 0 | 36 to 0: +0.60 (0.47 to 0.72) |
| Same predicate | 12/60 | 18/30 | 2,851 | 28 to 4: +0.40 (0.25 to 0.55) |
| Word overlap | 25/60 | 13/30 | 6,276 | 21 to 10: +0.18 (0.00 to 0.35) |
| Word overlap, the entry's name left out | 18/60 | 13/30 | 5,009 | 21 to 3: +0.30 (0.17 to 0.43) |
| **Typed selector (live)** | **36/60** | 23/30 | 3,271 | |

By kind the typed selector shows SECRET 7, LOCATION 10, POSSESSION 8, ABILITY 4, TRAIT 7 and PARAPHRASE 0 of ten. It joins
two facts only over a shared word, and 42 of the 60 pairs share one (the entry's name apart), so 42 is what it had to work
with. That is no ceiling for the arms that need no shared word: 7 of plain overlap's 25 pairs share none, and 4 of the
same-predicate arm's 12. Plain overlap reaches them through the entry's name, which every fact of it shares, and by
ranking short statements high; with the name left out it shows none of them.

What it says, both ways:

- **The larger the entry and the more that is new, the more the relation is worth.** At 1,500 older facts the typed
  selector shows 10 of 12 pairs and plain overlap 3; with one new fact overlap still leads, 14 of 15 against 7.
- **It loses in-window pairs, which the first set could not show.** Seven of 30, all in entries with 25 or 60 new facts:
  the older half of the pair was recent, and its place went to another fact's witnesses. Newest-first keeps all thirty.
  In all, the typed selector shows 59 of the 90 pairs and newest-first 30. **Open, the owner's decision:** whether to
  keep part of a call for the newest older facts. It must not be tuned on this set. The fourth holdout is there to judge it.

**Why this method was kept.** The plan's rule keeps the simplest arm that recovers at least 6 more of 60 pairs than
newest-first and raises no more false flags, and the existing one on a tie. Counting pairs, the same-predicate arm and
both overlap arms qualified on the first holdout, and this page did not say so. (False flags are the model's, and no
simpler arm has been put to it.) The same-predicate arm lost an in-window pair
in development and displaced 2,506 facts to show 10 pairs. Plain overlap showed the most pairs there and displaced 4,674.
On the fresh set the typed selector shows more pairs than any of them, keeps more in-window pairs than any of them, and
displaces about half of what overlap does; only its lead over plain overlap is not certain (the interval reaches zero).
It is also the one already live. Replacing it with a simpler one would be the owner's decision.

**The predicate relation.** Twelve pairs of predicates that can bear on each other (`RELATED_PAIRS`,
`history-select.ts`), written by one engineer from the deep check's contradiction kinds before the first run. It has
decided the live selection since 18 December. This page and the code called it "reviewed"; no reviewer was ever
recorded, and none exists. **Open:** somebody who edits fiction reads the twelve pairs, and their name and the date are
written here. The sheet to send them is ready: `labelling/kinds-of-note.csv`, with `labelling/instructions-kinds.md`.

### Scenarios the plan named (24 December 2026)

`supplementary-cases.ts`, digest `fe1bee9a…`: cases written to try a known limit, not a holdout; the arms were run on them
as they were written.

| Scenario | Newest-first | Same predicate | Word overlap | Typed selector |
|---|---|---|---|---|
| A character renamed between the two facts | 0/6 | 1/6 | 5/6 | 5/6 |
| A sentence and its negation, among restatements | 0/6 | 6/6 | 6/6 | 6/6 |
| A pair that only looks contradictory: shown, and with the fact that explains it | 0 | 1, 0 with it | 9, 9 with it | 6, 4 with it |

The two apparent contradictions the typed selector shows without their explanation are both explained by the author's
own resolution. Such a fact has the predicate OTHER, which the relation joins to nothing else, so only chance brings it
along. A pair that already has a proposal is never offered again, which covers a resolution written for that very pair.
**Open:** whether a resolution should always travel with the facts it explains.

### Nights, price and planning (24 December 2026)

`npm run continuity:selection` prints each night's cursor, the facts left out and each call's worst case at the
production price.

- **Three nights.** Six entries of 120 facts, two calls a night: the cursor moves two entries a night and each entry is
  called once, with the selector and without it. Taking the selector away in the middle of a pass, or putting it back,
  resumes at the stored cursor and pays for no entry twice (tested against PostgreSQL).
- **Over the budget.** An entry whose ten facts are over the budget is passed over, and the next one is checked.
- **The real price.** A full call of a hundred of the benchmark's short facts has a worst case of about $0.67 to $0.70
  of the $0.75 allowed. When the statements average 123 characters it no longer fits, and the call is halved. So
  halvings are ordinary nights in a book of longer facts, not an edge. The development and fresh figures above are the same
  at the production price as in the benchmark's own units.
- **Planning**, one entry of 4,000 facts, counted: newest-first reads arrivals 7,998 times. The typed selector reads them
  28,351 times with one new fact and 263,138 with sixty, reads each statement once, and judges 533 and 31,984 pairs of
  facts. When all 4,000 are new it judges 1.1 million, of 8 million possible. The counts are held by a test.
- **Timed, once, on a shared machine, never a gate:** thirty plans of the whole development set after five to warm up.
  Newest-first took 1.0 ms at the median and 8.4 at the 95th percentile, the typed selector 41.6 and 49.3; the heap grew by
  6 and 8 MiB. The plan's "no more than 10% extra planning time" is therefore not met, and is not used: planning is under a
  millisecond an entry, before a call that takes many seconds.

### Fact-loss fix (owner decision 2026-12-13: keep the newest 4,000 by arrival) — measured

The fact read is ordered newest-first by arrival, each subject's facts reach the planner newest-first (draft facts among them by arrival), and the rule sweep's group cut is
recorded (`ruleGroupCut`). The planner and the rules are unchanged: the order they are given is the fix.

| Boundary case | Before (cause · new facts lost) | After (cause · new facts lost) |
|---|---|---|
| 4,001-fact read | READ_CAP · the new trigger unread | READ_CAP · none (the oldest fact is what the cut drops) |
| 402-fact rule group | RULE_GROUP_CAP · the new AGE fact never compared | RULE_GROUP_CAP · none (the oldest is what the group leaves out, and it is recorded) |
| 60-fact halving | HALVED_OLDEST · the new trigger not shown | HALVED · none (the newest half is kept) |

**What changed and what did not.** Under this newest-first plan no new fact was lost to a bound: 3 → 0 on the boundary
cases, and the split results are identical. (The selector that replaced it on 18 December 2026 broke that for a subject
with many new facts; see "Many new facts" below.) The boundary PAIRS are still lost, because a bound now drops their OLD half. That is the trade
the owner chose over reading every due subject in full; a changed subject's old history past the bound is not checked
against the new fact. Integration: the continuity load test's statement count is unchanged (36 at 1,000 and 2,000
facts).

**It did lose one kind of new fact, until 24 December 2026.** The read was ordered by `createdAt`, when a row was
written, though a source fact is new when the author CONFIRMS it. In a book past 4,000 facts, a source fact read early and
confirmed late was the first to be cut, and the pass then marked it covered. No night would have checked it. This page
said no new fact was lost to a bound. The read is now ordered by arrival, the same moment the check calls a fact new by
(tested against PostgreSQL).

### Owner decisions before I2

1. ~~Fix the three baseline defects~~ — done (above): newest-first read and grouping, the rule-group cut recorded.
2. **Model-level evaluation — run (Evals run 50140881012, 17 December 2026).** `src/lib/continuity/evals/selection/detection.ts`
   sends the call each arm shows (NEWEST_FIRST, TYPED) for 45 holdout cases through `CONTINUITY_PROMPT` on the deep
   tier (version continuity-deep.5.3.0; the live prompt has been 5.3.1 since 18 December 2026 and is NOT
   re-measured) and grades detection (an expected pair the call SHOWED is proposed) and false alarms per arm. The
   sample is 30 POSITIVE (5 per kind), 10 IN_WINDOW and 5 CLEAN. Results, 45 calls per arm:

   | Arm | Pairs shown | Detected (of shown) | Detected (of 40 expected) | Unexpected pairs proposed |
   |---|---|---|---|---|
   | NEWEST_FIRST | 10 / 40 | 9 (90%) | 9 | 246, in 25 cases |
   | TYPED | 32 / 40 | 25 (78%) | 25 | 151, in 16 cases |

   So the selector's extra pairs reach the model: end to end the typed selector finds 25 of the 40 seeded
   contradictions against 9. There is no evidence that selection lowers detection. On the ten in-window cases, the only
   pairs both arms show, both find 9. TYPED's lower rate over all its shown pairs (25 of 32 against 9 of 10, a
   difference this sample cannot tell from chance) is its mix of cases:

   | Kind (TYPED, POSITIVE cases) | Shown | Detected |
   |---|---|---|
   | SECRET | 5 | 5 |
   | LOCATION | 5 | 4 |
   | POSSESSION | 5 | 0 |
   | ABILITY | 1 | 1 |
   | TRAIT | 5 | 5 |
   | PARAPHRASE | 1 | 1 |

   The model never flagged a POSSESSION pair ("sold the silver locket to a stranger" against "polished the silver
   locket by the fire"): 0 of 5, and 0 of 6 with the in-window miss, which is the same pair in both arms. That is six of
   TYPED's seven misses. It may be the case that is wrong: the two facts carry no story time, so both hold if the
   polishing came first. The next case set must give the pair an order, or relabel it, before the prompt is judged on it.

   **What this run cannot say.** The harness of that day stored a failed call as the answer "no contradictions". The
   record has 12 empty answers for NEWEST_FIRST and 7 for TYPED, and 12 of those 19 calls held a contradiction the filler
   had planted. Whether any of them was a failure cannot be recovered, so the detected and proposed counts may be
   low. Since 24 December a failed call is recorded with its error code, left out of the figures and reported, and a run with one
   says it is incomplete.

   **The unexpected pairs, labelled (17 December 2026).** A "false alarm" in the table is any proposed pair the case
   does not expect, and the synthetic filler (`cases.ts`, FILLER) plants contradictions nobody labelled: one character
   can be "patient" and "quick-tempered" with strangers. `src/lib/continuity/evals/selection/false-alarms.ts` labels
   every such pair by a rubric fixed before the pairs were read, keyed on the two facts' templates; the run's record
   is committed as `tests/fixtures/selection-detection/run-50140881012.json` and replays to the figures above.

   | Arm | Unexpected | Real (planted) | Arguable | Compatible (a clear false alarm) |
   |---|---|---|---|---|
   | NEWEST_FIRST | 246 | 37 | 209 | 0 |
   | TYPED | 151 | 29 | 122 | 0 |

   Real: "patient" against "quick-tempered", and "trusts A more than B" against its reverse. Arguable: two cloak
   colours, or walking to the market in two places on one named day. The model proposed no pair a careful reader would
   call compatible, in either arm. What it does flag that a product might not want shown is the ARGUABLE class, which
   is a question about the prompt's threshold, not about selection.

   **246 against 151 is not a difference between the arms.** Every call in both arms holds exactly 100 facts, and the
   two arms' calls differ by at most three. In seven cases the calls are identical, and on those the model proposed 77
   unexpected pairs the first time it was asked and 30 the second; four more cases sent the same facts in another order:
   one got 40 against 0, the other three none in either arm. Those eleven account for 87 of the 95 pairs between the
   arms. It is one model's variation from run to run. (This paragraph said until 24 December that the typed window
   "carries fewer filler facts"; it does not.)
   A call both arms share is now asked once and counted for both. Paired case by case, the detected pairs differ (16 to 0
   of 40: +0.40, 95% interval 0.25 to 0.55, or 0.22 to 0.60 by text) and the unexpected ones do not (−2.1 a case, −5.0 to
   +0.5). That interval holds the choice of cases alone, not the model's variation, so it is if anything too narrow.

   **What it left out.** The rubric also finds the contradictions the filler planted that the model did NOT propose.
   Counting each once per case, of 41 distinct REAL ones per arm the model proposed 16 (NEWEST_FIRST) and 15 (TYPED),
   and of the ARGUABLE ones 68 of 443 and 34 of 445. The prompt asks for few, certain pairs, and some silences may be
   failed calls; still, "no clear false alarm" describes what the check says, not how much it finds in a full call.

   **What it cost is not known.** The run's tokens and price were in a throwaway workspace's ledger and were not kept. Since
   24 December each answer records its own, a failed one's too, and the report prints them for each arm and for the run
   (a shared call once), with the calls in which the model proposed nothing: 12 for NEWEST_FIRST and 7 for TYPED here.

   **The run over the fresh sample was made on 31 December 2026**, once, with the owner's approval. How its result is read was
   written before it existed; both are below. The Evals input `selection_detection: FRESH` asks the FRESH holdout's sample,
   picked by the same fixed rule (30 POSITIVE, 10 IN_WINDOW, 5 CLEAN) with nine pairs that only look contradictory: 54 cases,
   101 calls. Its "sold, then used" pairs are in story order. The false-alarm rubric is keyed on the first set's filler,
   so its unexpected pairs were counted and not labelled, in two counts. Two errands of the filler can always both be
   true, so a pair of two is a clear false alarm. A pair with a planted fact is not: "delivered a barrel to Dunmere" may
   well contradict "is confined to the infirmary until Easter". Those must be read before anybody calls them wrong. The paid
   run the owner approved on 24 December was another one, next.

   **The run over 60 clean cases (25 December 2026): PASS.** What it asks, how it is judged and what it may cost were
   written down that day and merged before any model saw it. It was made once, on `8f8619d0`
   ([Evals run 51847998987](https://github.com/RodnaPamet/Inkquisitor/actions/runs/51847998987)).

   | | Newest first | Typed selector |
   |---|---|---|
   | Calls answered | 60 of 60 | 60 of 60 |
   | Clear false alarms | 0 | 0 |
   | The one questionable pair | not proposed | not proposed |

   The difference is 0.00 (95% interval 0.00 to 0.00) over the 59 cases whose two calls hold different facts. The run used
   703,298 tokens and cost $2.35, less than the estimate, which counts every call's whole output budget. **Read it with its limits:**
   up to 5% of such entries could still get a false flag, in either arm, and a model that never flags anything would pass
   too. It shows no sign that the selector adds false flags on errands, and does not say that the check is right about a real book.

   - **The cases.** The fresh holdout's 30 clean cases and 30 more from the same generator (`moreCleanCases`), digest
     `ac1df84e…`. A case is one entry of errands and nothing else. No two errands deny each other, so none of the 60 holds a
     real contradiction; one holds a pair a reader could question, in both arms' calls, and that pair is counted apart. The first
     holdout's 30 clean cases were not used. The coded rubric finds a real contradiction in 24 of them and an arguable one in all
     30, planted by accident by the filler, so a flag there would not be a false one; and its two arms differ by three facts at most.
   - **What is compared.** In 59 of the 60 the two arms send different facts (30 of them at the median). The sixtieth sends the same
     facts in another order and is left out of the comparison. No two calls are identical, so there are 120.
   - **The rule** (`clean-false-alarms.ts`). For each case, the clear false alarms in the typed selector's call less those in
     newest-first's, with a 95% interval over the cases. FAIL: the whole interval is above zero. PASS: it does not go above zero.
     INCONCLUSIVE: anything else, or fewer than 50 cases answered by both. Flags in the typed call alone make it a FAIL from the
     fourth case; one to three leave it open.
   - **What a PASS does not say.** With no flag in 59 cases, up to 5% of such entries could still get one. A model that never
     flags anything passes too: nothing here is there to be found. And errands are easier to tell apart than a real character's facts.
   - **The price**, from the product's own table: about $11; at most $20 if no call has to be repaired. If every one did it would be $83,
     which the run cannot spend: its budget, $25 at most, is a hard stop, and a run stopped by it says INCOMPLETE and keeps
     what it has. A budget under $20.68 is refused before anything is sent.
   - **How it was started:** Actions, Evals, "Run workflow" on `main`; `selection_detection: CLEAN60`, `budget_usd: 25`.
     The sample runs alone. The verdict is in the job's log, and the record in its artifact, which GitHub keeps for 30 days.

   The cases are synthetic, one run, one model; this is a report, not a gate.
   The selector stayed in shadow until the owner decided, on 18 December 2026, to make it the live plan (below).

### How the FRESH run will be read (written on 31 December 2026, before any result)

No model has been asked about this sample, but for its five clean cases (the run of 25 December). This section, and the test
that holds its main figures, were written before the run. A change to it after the run is a new question and needs a new run. It adds
no measure: every figure below comes from the run's record through code that already exists (`detection.ts`, `paired.ts`, `clean-false-alarms.ts`).

**What is asked.** 54 invented cases, 101 calls, today's prompt (`continuity-deep.5.3.1`), digest `63fdf597…`. Forty cases hold one
seeded contradiction each: 30 with an older pair, 10 with a recent one. Five hold none. Nine hold a pair that only looks
contradictory. Each case is asked twice, with the facts newest-first would send and with those the typed selector sends; seven
cases send the same call both ways and are asked once.

**What can come out of it is known in part.** Newest-first shows 10 of the 40 pairs, all recent. The typed selector shows 24:
18 older, and 6 of the 10 recent. A pair no call holds cannot be found. If the check found every pair it was shown, the
typed selector would be ahead by 18 to 4: +0.35 (95% interval 0.15 to 0.55). No result can be better than that.

**The main figure: contradictions found, case by case.** Over the 40 cases: the pairs found in the typed selector's calls less those found
in newest-first's, divided by 40, with a 95% interval. The interval is `pairedDetection`'s: 10,000 draws of whole cases, with a
fixed seed. It says how much the figure owes to which cases were drawn. It does not hold the model's own change from one asking to the next.

| The interval | What it means |
|---|---|
| All of it above zero | The check finds more contradictions with the typed selector than with newest-first. The first run's gain (25 against 9 of 40) holds on pairs no model had seen, on today's prompt |
| Zero is inside it | Not settled. The selector shows more pairs, and this run did not show that the check finds more |
| All of it below zero | The check finds fewer with the typed selector. The owner is told so at once, in those words |

About how much is enough: with none of the four pairs lost that only newest-first shows, the typed selector must find about 4 that
newest-first does not. With one lost it is about 7, with two 9, with three 11, and with all four 12. Which cases they are can move
this by one. The interval decides, not these numbers.

**Recent pairs, given apart.** Of the 10, how many the check finds in each arm. The typed selector already leaves four of them out, so it can
find 6 at most. The new thing the run says is how many of those four the check finds when it is shown them: that is what
leaving them out costs in contradictions, and not only in facts. The owner has not yet decided whether to keep part of a call
for recent facts, and this is the figure for that decision.

**Of the pairs shown, how many are found**, by arm and by kind, as in the first run (90% and 78% there). Two kinds are watched:

- "Sold, then used" (POSSESSION): four are shown, in story order. None was found in the first run, where the order was missing.
  If one is found now, the missing order was at least part of the reason. If none is, the check does not see this kind, and
  that is a question about its prompt, which this run does not change.
- PARAPHRASE: the typed selector shows none of the five. Nothing is asked about them, and nothing may be said.

**False alarms.** They are counted, and give no verdict:

- *The five clean cases* are judged by the rule in `clean-false-alarms.ts`, unchanged. That rule decides nothing on fewer than 50 compared
  cases, so its answer here is INCONCLUSIVE whatever they show, over the whole sample too (46 cases differ: of the 47 asked twice,
  `fresh-in_window-004` sends the same facts in another order). With no flag in
  five cases, up to 45% of such cases could still get one. The answer of 25 December (none in 60) stands; these five were among its cases.
- *Two errands* flagged as a contradiction are a clear false alarm, and are counted for each arm. One pair is excepted by that same rule, because a
  reader could question it (`fresh-positive-019`, in newest-first's call). The job's line counts it as clear; the published figure will not.
- *A pair with a planted fact in it* that no case expects is counted and **stays unlabelled**. It is not called right or wrong, and no
  rubric is written for it after the run.
- The difference between the arms in unexpected pairs is published with its interval and read as nothing more. In the first run that difference was noise (K3.1).
- *Pairs that only look contradictory*: the typed selector shows 6 of the 9, 4 of them with the fact that explains them, and newest-first none.
  How many the check flags is published.

**Not to be compared** number for number with the first run: the cases, the prompt and the handling of failed calls all differ.

**If calls fail.** A case with a call that got no answer is left out of the comparison and counted, and the result is published as INCOMPLETE. The run asks
the 30 older pairs first and the 10 recent ones after them, so a run cut short lacks the cases in which the typed selector can only lose. Cut
after 34 cases it could read +0.50, more than a whole run can. So an incomplete run is read by the table above only if both hold:

- the interval says the same when every case not answered in both arms is counted against the typed selector (found by newest-first, missed by the typed selector);
- all ten recent cases were answered in both arms.

Otherwise it is not settled, whatever the interval. The rule is `detectedOutcome` in `detection.ts`; it changes no other figure.

**Once.** A dispatch that is refused before its first call has asked nothing and is not the run. From the first call sent it is the run: it is not
repeated because it was cut short, or because of what it shows. A second one needs the owner.

**Published whatever it shows**, on this page, in [DECISION.md](DECISION.md) and in the register, with its cost and the whole record
beside the first run's in `tests/fixtures/selection-detection/`.

**It changes nothing live by itself.** The typed selector stays live, by the owner's decision, in all three outcomes. A result
against it is a reason to ask the owner again, not a rollback.

**The budget.** The first attempts cost $16.77 at most, and the runner wants room for one more call, so the least it accepts is $17.48. The
owner's limit, $17.50, passes with under three cents to spare. The likely cost is well under that: about $9 by the estimate, which counts
every call's whole output, and the 120 clean calls came to $2.35. The limit is a hard stop.

**How to start it:** Actions, Evals, "Run workflow" on `main`: `selection_detection: FRESH`, `budget_usd: 17.50`, everything else as it stands. The
sample runs alone. Not in the last hours of a UTC month: a call of the next month is refused unsent, which would end the run
half paid. (The two earlier runs took 4 and 14 minutes.) The result is in the job's log, and so is the whole record, between the
lines `DETECTION-RECORD BEGIN` and `END`; the head of `evals.yml` says how to turn it back into the file. It is in the artifact too, for 30 days.

#### The result: run 53020838526, 31 December 2026

It was made once, on `main` at `a32e90fe` ([Evals run 53020838526](https://github.com/RodnaPamet/Inkquisitor/actions/runs/53020838526)),
after the rule above was merged. All 101 calls were answered. It used 600,568 tokens and cost $2.09. The record is
`tests/fixtures/selection-detection/run-53020838526.json`, and a test replays the figures here from it.

**All of the interval is above zero: the check finds more contradictions with the typed selector than with newest-first.**

| | Newest-first | Typed selector |
|---|---|---|
| Seeded contradictions found, of 40 | 10 | **24** |
| Shown to the check, of 40 | 10 | 24 |
| Found, of the 30 with an older pair | 0 | 18 |
| Found, of the 10 with a recent pair | 10 | 6 |
| Clear false alarms (two errands) | 0 | 0 |
| Pairs no case expects | 0 | 2, in one case |
| Pairs that only look contradictory, flagged of shown | none shown | 1 of 6 |

The difference is +0.35 (95% interval 0.15 to 0.55), 18 cases to 4. That is the most this run could show. Ten of the 40 cases repeat the two
sentences of another. Drawing the 30 different wordings instead of the cases leaves the interval as it is; that is an extra, not part of the rule.

- **Every pair the check was shown, it found**: 28 pairs across the two arms (10 and 24, 6 of them in both), in 22 different wordings. By kind for the typed selector: SECRET 4 of 4, LOCATION 5 of 5,
  POSSESSION 4 of 4, ABILITY 2 of 2, TRAIT 3 of 3. No PARAPHRASE pair was shown.
- **"Sold, then used" is found when the story order is given**, 4 of 4, against 0 of 5 in the first run, where it was missing. By the rule above, the missing
  order was at least part of the reason. The pairs and the prompt differ too.
- **What leaving out recent facts costs.** Newest-first was shown the four recent pairs that the typed selector leaves out, and the check found all four. So on
  these cases the typed selector gains 18 contradictions and loses 4 that the check would have found. Whether to keep part of a call for
  recent facts is still the owner's decision.
- **The clean-case rule: INCONCLUSIVE**, as was said before the run. Neither arm flagged anything in the five clean cases.
- **The two unexpected pairs** are in one case, `s-explained-7`, in the typed selector's call. Its three written facts are, oldest first: "Ruben does not know
  the crossing signal", "Ruben was taught the crossing signal by a deserter", "Ruben gave the crossing signal". None carries a story time. The check paired the
  first with the third, and the first with the second. They stay unlabelled.
- **The one pair flagged of those that only look contradictory** is the first of these two, so it is counted in both rows. The fact that explains it, the
  second, was in the same call. Of the other five shown, none was flagged: three had their explanation in the call and two did not.
- The difference in unexpected pairs is 0.04 a case (0.00 to 0.11), and is read as nothing more.

**What it does not show:**

- **24 of 40 was the ceiling, not a success rate.** The live selector never sent the other 16 pairs, 12 older and 4 recent, so the check could not find them. Of
  the 12, five are paraphrases, three ABILITY, two TRAIT, one SECRET and one POSSESSION. What limits the check on these cases is what is chosen, not what the model sees in it.
- **The pairs are invented and blunt.** Each was written to contradict, in two short sentences. Real notes are longer and less plain, and nothing here says
  how the check does on them. None missed in 22 wordings still leaves room for about one in eight, on pairs just like these.
- **One sample, each call asked once.** The interval holds the choice of cases, not the model's change from one asking to the next.
- No real book was read, and nothing live changed.

A second, independent reader recomputed the result from the raw record on 31 December 2026. The figures hold. Their remark on the
repeated wordings is taken in above.

### The next test of search by meaning: its rule (owner decision, 31 December 2026)

The owner wants the semantic arm tested further: a new set no arm and no model has seen, then **one** paid run of at most $15. The
rule was fixed before the set exists. The arm is adopted only if all three hold against the live typed selector:

1. **The model finds clearly more contradictions**: the 95% interval of the paired difference (the figure above, with the semantic arm in the place of
   the typed selector and the typed selector in the place of newest-first) is above zero.
2. **It loses at most 1 more recent pair in 30** than the typed selector. This is counted as in the tables on this page: recent pairs kept in the call.
3. **It raises no more false alarms** than the typed selector.

If one fails, the arm stays a benchmark. This rule is for the new test alone. It does not change what the plan's own rule said of the arm on the
sets already used: not promoted.

### The third holdout (31 December 2026 and 1 January 2027)

The set, the sample and the way each part of the rule is counted were fixed before anything was run. The set (`third-cases.ts`) has sixty new pairs, in books with
names, places and goods of their own, and the fresh holdout's sizes. Its digest is `9e7b220d…`.

How the three parts are counted (`third-rule.ts`):

1. **It finds more.** Over the 36 paid cases that hold a contradiction, the model finds more of them from the arm's calls than from the
   live selector's: the 95% interval of the paired difference is above zero. It must stay above zero with every unanswered case counted
   against the arm, and all 6 recent cases must be answered.
2. **It keeps the recent pairs.** Over the set's 30 recent cases, in the free comparison, its calls show at most one pair fewer than the
   live selector's. This counts pairs shown, so it is exact and needs no model. The paid run has only 6 recent pairs, too few to judge
   one in thirty by; what the model finds of them counts under the first condition.
3. **It raises no more false alarms.** The clean run's statistic over all 42 paid cases, with three additions. All 6 clean cases must be
   answered. Every other unanswered case counts as one more flag for the arm. And flags that involve a planted fact count too: when either
   side has any, the verdict is withheld until one person has labelled each such pair without being told which side raised it
   (`third-labels.ts`; the rubric is fixed), and those labelled as no contradiction are false alarms.

A condition that is not settled does not hold. One more flagged case than the live selector, with none the other way, already withholds
adoption, and so in most cases does one unanswered case. A call that fails is asked once more at the end of the run, whichever side it
belongs to, inside the same budget; one that fails twice is unanswered.

**Before paying,** the run is stopped when no answer could lead to adoption: the free comparison shows two or more recent pairs fewer,
or fewer than 35 of the 42 paid cases have calls that differ.

- **The paid sample** is 42 cases, chosen by what they are and not by what an arm does with them: 30 older pairs (five of each kind),
  6 recent pairs (one of each kind) and 6 clean cases, all with one or six new facts. On the fresh holdout the two arms made the same
  call in all 58 cases with 25 or 60 new facts. Two arms make at most 84 calls.
- **The price:** about $7.71, at most $14.22 if no call is repaired, and $14.92 with the last call's reservation. That bound holds
  whatever the arms send. Repaired calls and calls asked again come on top: the run stops at $15, and a run stopped there is incomplete. A budget above $15
  is refused.
- **What is known against the set.** It is not independent: its author had read how both arms work. Its wording was changed twice, each
  time before any arm or similarity was run. In the first draft (`2c1b0785…`) 29 of the 60 pairs shared a word, against 42 on the fresh
  holdout, and the live selector needs one; thirteen pairs were reworded so that each kind has the fresh holdout's own count. Then an
  independent reader found pairs that could both be true; fourteen were reworded, and no pair names a good of the filler any more.

**How it is run,** in this order:

1. `npm run continuity:embeddings -- --revision … --image … --third --out tests/fixtures/selection-semantic/third-scores.json`
   (about three and a half hours, 4 GB of memory, as the fresh set took);
2. `npm run continuity:selection -- --third --scores tests/fixtures/selection-semantic/third-scores.json`, once. It prints every arm,
   in how many paid cases the calls differ, and whether the run may be paid for;
3. commit the similarities, whatever they show;
4. if the pre-check allows it, Evals with `selection_detection: THIRD` and `budget_usd: 15`;
5. if the verdict is withheld: `npm run continuity:labels -- third-make --record <file> --out <folder>`, the sheet and its rubric to one
   person who has not read the report or the record, then `third-apply --record <file> --sheet <file>`.

**The free comparison,** made once, on 31 December 2026, after the set and the rule were on `main`
(`selection-third-scores.test.ts` replays it from the committed similarities):

| | The live selector | Search by meaning |
|---|---|---|
| Older pairs shown, of 60 | 38 | 45 (7 gained, 0 lost: 0.12, interval 0.05 to 0.20) |
| Recent pairs shown, of 30 | 24 | 24 |
| Recent facts of the entry left out | 3,319 | 6,556 |
| Pairs of the kind PARAPHRASE, of 10 | 0 | 3 |
| In the 42 paid cases: older pairs, of 30 | 20 | 27 |
| In the 42 paid cases: recent pairs, of 6 | 6 | 6 |

- The second part of the rule holds: no recent pair fewer, where one is allowed.
- The two arms' calls differ in all 42 paid cases, so the pre-check allows the paid run.
- All seven pairs it gains are among the 36 paid ones. The first part of the rule can therefore hold only if the model finds most of
  what it is shown.
- It gains less here than on the fresh set (47 against 36). It still leaves out about twice as many recent facts.
- The similarities are 106,824 statements from the production model, made in 3 hours 13 minutes on a temporary container.

**The paid run,** made once, on 1 January 2027 (Evals run 53071662312, `main` at `2f8b92c0`, prompt `continuity-deep.5.3.1`): 84
calls, every one answered, 496,288 tokens, $1.73. The record is `tests/fixtures/selection-detection/run-53071662312.json`, as the job
printed it, and `selection-third-scores.test.ts` replays every figure from it. **All three parts of the rule hold: adopt.**

| | The live selector | Search by meaning |
|---|---|---|
| 1. Contradictions found, of 36 | 26 | 33 (7 to 0: +0.19, interval 0.08 to 0.33) |
| 2. Recent pairs kept, of 30 (the free comparison) | 24 | 24 |
| 3. Clear false alarms, in 42 cases | 0 | 0 (difference 0.00) |
| Found of the pairs it was shown | 26 of 26 | 33 of 33 |
| Older pairs, of 30 / recent pairs, of 6 | 20 / 6 | 27 / 6 |

- **Where it gains:** all seven are pairs whose two sentences share no content word, the ones today's selector cannot see: 7 of the 10 such paid
  pairs against 0 (paraphrases 3 of 5, abilities 2 of 3, traits 2 of 2). Secrets, places and possessions are 5 of 5 in both.
- **Part of the gain is not similarity's own.** With the similarities shuffled (20 seeds, no model), the same arm shows 27 to 31 of the 36 pairs, 29 on
  average, against 33 with the real ones and 26 for the live selector. So 1 to 5 of the seven come with any order that is not
  newest-first. Shuffled, it also keeps fewer recent pairs over the whole set: 20 to 23 of 30, against 24. The rule did not ask for this control.
- **Plain word overlap is no rival here:** over the whole set it shows 21 of 60 older pairs and 13 of 30 recent ones.
- **Nothing had to be labelled.** Neither arm flagged any pair but the planted ones, so no person's reading was needed for the verdict.

What it does not show:

- The model again found everything it was shown, so this measures the choice of facts and hardly the model. The pairs are invented and
  blunt.
- The paid cases all have one or six new facts. With 25 or 60 the two arms make the same call, in all 60 such cases of this set and all 58 of the
  fresh one. So +0.19 speaks of entries with few new facts; over the whole set the arm shows +0.12 more.
- The tie in recent pairs rests on 15 of the 30 cases, for the same reason. Both arms keep all of those 15.
- No false alarm in 42 cases still allows up to about 7 in 100 such cases, in either arm. Only 6 of the 42 hold nothing to find, and the run
  over 60 clean cases did not try this arm.
- It leaves out about twice as many of the entry's recent facts. The rule counts recent *pairs*, and none was lost; what else those facts would
  have been good for is not measured.
- The set is not independent: its author knew both arms. One model, one run, each call asked once.

**What follows.** The owner's rule decides it: search by meaning becomes the way the rest of an oversized entry's call is filled. It needs
each fact's stored vector. Where one is missing, or no embedder is set, the check must choose exactly as it does now. That includes every
oversized entry with a fact read from the draft, which never gets a vector. It is built: "Search by meaning in the nightly check".

### The fourth holdout (1 January 2027)

**Unused as of 1 January 2027.** No arm, no selector, no similarity and no model was run on it. It is ready for the next change to what the
nightly check sends. Nobody has proposed one, so no rule is written for it.

The set is `fourth-cases.ts`, in two parts, each with a digest of its own. They are reported apart, never as one figure.

- **The core** (`ad3103d0…`): 120 cases in the third holdout's shape, with sixty new pairs, ten of each kind. So its figures can be read
  beside the earlier sets'. It shares no name, no sentence and no content word with them, but for 17 plain words such as "never".
- **The recent part** (`e68d7fd9…`): 30 more recent pairs, all in entries with 25 or 60 new facts. That is where the live selector loses most: 7 of
  14 on the fresh holdout and 6 of 15 on the third. The core has 15 of them too, which is too few: with about seven to win back, a change that won
  back five and lost one could not be told from chance. Together there are 45, and about twenty to win back.

**How many pairs are beyond chance** (the whole 95% interval of the paired difference above zero):

| Pairs lost by the change | Gained, of the 45 recent pairs | Gained, of the core's 15 alone | Gained, of the 60 older pairs |
|---|---|---|---|
| None | 4 | 4 | 4 |
| One | 7 | 6 | 7 |
| Two | 9 | 9 | 9 |

A change that keeps recent facts takes places from the older facts a new one could contradict. So it must be read on both sides, and say how many
older pairs it lost. Half of the 60 older pairs are in entries with 25 or 60 new facts.

**The rules of its use** (in full in the head of the file):

1. It judges one change, already finished and committed. It is not for tuning, examples or prices.
2. The rule that judges the change is written and committed before the run.
3. Once, and every arm together: the change, the selector live that day, and newest-first at least.
4. The commit that uses it removes the test that refuses every import of it, and writes the date, the arms and the result here, whatever they are.

**What is known against it.** It is not independent: its author knew the selectors and their results, and added the recent part because of
them. An independent agent, not a person, then read the sixty pairs: in seven both sentences could be true, and they were reworded before
anything was run, which changed both digests. From here a changed word makes another set. A skill or a habit with no date is taken to hold,
as in the older sets.

### Later (unchanged in intent, corrected in detail)

- **I2 semantic ranking — measured as a benchmark arm (owner decisions 2026-12-22), then built on 1 January 2027 ("Search by
  meaning in the nightly check"). What follows is how it was measured before that.** Fact
  vectors already exist when an embedder is configured (Phase 4.1); the question is calibration per revision, not
  existence. Similarity ranks only among permitted candidates and never establishes truth, identity or chronology.
  The arm (`src/lib/continuity/evals/selection/semantic.ts`) keeps every fact the typed selector places for a new
  fact or a witness, and orders the rest of the call by each older fact's highest cosine similarity to the pass's new
  facts instead of newest first. The similarities are a pinned fixture
  (`tests/fixtures/selection-semantic/scores.json`): the production model (nomic-embed-text-v1.5, the passage
  prefix) run once in a scratch TEI, naming its revision and image, refused when the cases or statements change.

  | Split | Arm | Seeded pairs shown | In-window kept | Paraphrases | Target facts displaced |
  |---|---|---|---|---|---|
  | Development | TYPED | 22 / 30 | 15 / 15 | 2 / 5 | 84 |
  | Development | SEMANTIC | 30 / 30 | 15 / 15 | 5 / 5 | 2,665 |
  | Development | word overlap | 30 / 30 | 15 / 15 | 5 / 5 | 2,372 |
  | Holdout (reused) | TYPED | 44 / 60 | 30 / 30 | 2 / 10 | 141 |
  | Holdout (reused) | SEMANTIC | 60 / 60 | 30 / 30 | 10 / 10 | 5,026 |
  | Holdout (reused) | word overlap | 55 / 60 | 30 / 30 | 5 / 10 | 4,674 |
  | Holdout | control (similarities shuffled, 20 seeds) | 51–56 / 60 | 25–29 / 30 | 4–9 / 10 | 5,044–5,177 |

  The holdout had already been used for the first arms and for the detection sample when this arm ran on it.

  In these cases leaving newest-first recovers most of the gain on its own, and similarity adds the rest. (This page
  called similarity the only order that keeps every in-window pair. Word overlap keeps them too; it had not been run.)
  That reading of the control does not carry to a larger entry. The holdout's
  target entries hold 106 to 270 facts, so filling about 99 places at random includes any one older fact 37 to 94% of
  the time; at 386 facts it would be 26%, and at 1,472 facts 7% (the largest entries modelled at 2,000 and 10,000 facts
  a book, above).

  **I2.3's rule, applied on 24 December 2026: not promoted.** The plan drops semantic ranking unless it recovers at least 3
  more pairs in 60 than the best simpler selector on development, at equal or lower cost. That selector is word overlap,
  and the gain over it is 0 of 30. On the reused holdout the gain is 5 of 60 (+0.08, 95% interval 0.02 to 0.17), for 352
  more facts displaced, and for reading every stored vector of the entry: 22,359 vectors and 22,239 comparisons over the
  120 cases, or as many embeddings, in 405 requests, if none were stored. Against the typed selector it is 16 more pairs
  for 4,885 more facts displaced, about 305 a pair.

  **On the fresh holdout it shows more pairs than any other arm (run once, 31 December 2026).** The similarities were made with
  the production model over 25 and 26 December (`tests/fixtures/selection-semantic/fresh-scores.json`, held to the cases by
  `selection-semantic-fresh.test.ts`). The other arms had used the set since 24 December; this arm was written before the set
  was, and nothing was tuned on it. One generator made every case.

  | Arm | Older pairs shown | Recent pairs kept | Facts displaced | Semantic arm ahead by (95%, over books) |
  |---|---|---|---|---|
  | Newest-first | 0 / 60 | 30 / 30 | 0 | 47 to 0: +0.78 (0.67 to 0.88) |
  | Same predicate | 12 / 60 | 18 / 30 | 2,851 | 36 to 1: +0.58 (0.45 to 0.72) |
  | Word overlap | 25 / 60 | 13 / 30 | 6,276 | 23 to 1: +0.37 (0.23 to 0.50) |
  | Word overlap, the entry's name left out | 18 / 60 | 13 / 30 | 5,009 | 29 to 0: +0.48 (0.37 to 0.62) |
  | Typed selector (live) | 36 / 60 | 23 / 30 | 3,271 | 11 to 0: +0.18 (0.10 to 0.28) |
  | **Semantic** | **47 / 60** | 22 / 30 | 6,717 | |
  | Its control, the similarities shuffled (20 seeds) | 38–43 / 60 | 17–20 / 30 | 6,656–6,732 | |

  - **Where it helps.** ABILITY 7 of ten (the typed selector 4), TRAIT 10 (7), PARAPHRASE 3 (0), SECRET 8 (7), POSSESSION 9 (8).
    With one new fact it shows 15 of 15 pairs (the typed selector 7, word overlap 14), and with six new facts 12 of 15 (9 and 6).
    With 25 or 60 its calls are the typed selector's: the new facts and their witnesses take every place, in all 58 of those cases.
  - **What is similarity's own.** Part of the gain. The control keeps what the typed selector placed and fills the rest in no useful
    order, and it already shows 38 to 43. So of the 11 pairs more than the typed selector, 2 to 7 come with any order that is not
    newest-first, and 4 to 9 with what the similarities say.
  - **What it costs.** Every arm sends as many facts. This one displaces twice as many of the recent facts newest-first would have
    sent (313 more for each extra pair), loses one more recent pair, and reads 104,910 stored vectors for 322 oversized
    entries, or makes as many embeddings in 1,803 requests.

  **Does this change the rule's answer? No, though its first half was a weak test here.** I2.3 judges on development, where word
  overlap already shows 30 of 30, so no arm could gain anything there. On the fresh set the arm shows 22 more pairs than overlap
  and 11 more than the live selector. It would still fail the rule's other half, "equal or lower cost": it displaces 441 more facts
  than overlap and 3,446 more than the live selector, and it needs the vectors. A rule is not rewritten after its result is known, so the
  arm stays **not promoted** on these sets. Before it could be the live order it would need a model run (no model had read what it
  chose then, and more pairs shown is not more contradictions found) and another unseen holdout. On 31 December 2026 the owner asked
  for both, with a rule fixed first: "The next test of search by meaning", above. Both were made, and that rule is met ("The paid run").

  **The similarities can be made again.** `npm run continuity:embeddings` makes them against a TEI, and `--check` compares: on
  25 December 2026, against the pinned amd64 image and model revision, all 38,994 scores of the first set came out equal to the
  committed ones (5,474 statements, 229,448 characters, 86 requests). The fresh set (`-- --fresh --out <file>`: 110,210
  statements, 6.7 million characters, 1,723 requests) was made once, in about three and a half hours on two processors, and has
  not been made twice. It needs more than 1.5 GB of memory; it was given 4 GB. `npm run continuity:selection -- --fresh --scores
  tests/fixtures/selection-semantic/fresh-scores.json` prints the arm beside the others.

  **Without usable vectors the arm is the typed selector, fact for fact** (tested over the 120 holdout cases): another
  model, size, prefix or revision, no row, a short row, or one older fact with no vector. A sentence and its negation
  given one score each as high as the other changes no pair and no contradiction. How close the real model puts them, measured
  on 25 December 2026 over the six negated cases (`tests/fixtures/selection-semantic/negation-2026-12-25.json`): 0.94 to 0.99, as close as a sentence that says the same in other words
  (0.91 to 0.99), against 0.64 to 0.72 on average for twelve other facts of the entry. So similarity finds what two sentences are
  about and cannot tell that they deny each other: it can choose what the check reads, never what contradicts.

  The cost is older context: the arm displaces far more of the facts newest-first would
  have sent, which this benchmark does not grade. The cases are synthetic, so a seeded witness may be closer to its new
  fact than real prose would be. No model call was made. See `docs/implementation-notes/2026-12-22-I2-semantic-arm.md`.
- **I3 shadow mode — superseded: the selector is LIVE (owner decision 2026-12-18).** The shadow switch
  (`CONTINUITY_SELECTOR_SHADOW`, `shadow-plan.ts`, `metrics.shadow`) is removed. The nightly check passes
  `selectHistory` to `planNight` as `selectOversized`, so an oversized subject's call holds the pass's new facts, the
  older facts each could contradict, then the newest of the rest (since 1 January 2027 the closest in meaning, where that is known); a subject that fits one call is sent whole, as before.
  The run records `metrics.selection.witnessPairsShown` (a count: witness pairs one call holds together). Charges,
  the cursor, the night's share and the per-call budget are unchanged, and the switch did not touch
  `CONTINUITY_PROMPT`. There was
  no production shadow reading before the switch: the evidence is the selection benchmark and Evals run 50140881012
  above. See `docs/implementation-notes/2026-12-18-I-selector-live.md`.
  **Many new facts — the selector lost them; fixed (24 December 2026).** Every frozen case gives its target ONE new
  fact, so the benchmark could not see that the live selector filled a call with the first new facts' witnesses and
  never placed the rest. `many-new.ts` moves each case's pass back so the target has 1, 10, 30, 60 or 150 new facts and
  replays it. Now the new facts get their places first and witnesses share what is left, round-robin; two facts of one
  pass may be a pair; a halved call is selected again. The one-new-fact figures above did not move by a fact.
  Holdout, 120 cases, 90 seeded pairs:

  | New facts a target | Of | Newest-first: sent · pairs | Selector before: sent · pairs | Selector now: sent · pairs |
  |---|---|---|---|---|
  | 1 | 120 | 120 · 30 | 120 · 74 | 120 · 74 |
  | 10 | 1,200 | 1,200 · 30 | 1,200 · 74 | 1,200 · 74 |
  | 30 | 3,600 | 3,600 · 30 | 2,744 · 68 | 3,600 · 71 |
  | 60 | 7,200 | 7,200 · 30 | 3,260 · 60 | 6,868 · 67 |
  | 150 | 17,494 | 12,000 · 30 | 7,883 · 61 | 11,277 · 67 |

  In a call the budget halves (50 facts): 30 new, 3,600 · 71 now against 1,132 · 55 before; 60 new, 5,567 · 67 against
  1,198 · 47. Up to 45 new facts none is lost, halved or not; past 50 some are, and the card says so. How to read it:
  the seeded trigger is always the target's NEWEST new fact, which favours any plan that takes new facts newest first;
  the filler shares a small vocabulary, so witnesses are denser than in most prose; and the reserve of a tenth of a
  halved call for witnesses was added after a first run of this table, on both splits, showed 21 pairs at 60 new facts
  without it, so for that rule the holdout was not blind.
- **I4 explanation on the Continuity page — built, read-only (owner decisions 2026-12-18).** The run keeps (since 24
  December with each answered call, not at its finish), for each oversized subject whose call the model answered, its counts (new facts, facts sent and left out, pairs shown
  and not) and the selector's reasons as codes, and each witness pair the selector placed as two fact ids and whether
  the call as made held both — in two NEW tables of ids and counts only (`ContinuitySelectionSubject`,
  `ContinuitySelectionPair`); `metrics.selection` stays `{ witnessPairsShown }`. Only the book's latest run that made
  an answered deep call is kept. The nightly card's "Why these facts were checked together" shows each pair's facts as
  they stand now (a fact since replaced or removed says so). Since 24 December the pairs are collapsed until opened, the
  reasons are only those true of the call as made, and the new facts no call held are counted over the whole pass
  (`ContinuityCheck.newFactsUnchecked`), so the page no longer says every fact was checked over them
  (`docs/implementation-notes/2026-12-24-K2-honest-continuity-page.md`). See
  `docs/implementation-notes/2026-12-18-I4-continuity-explanation.md`.
- **I4.H dismissing an explanation — built (owner decision 2026-12-18).** An editor dismisses one subject's
  explanation; the dismissal lives in its own table (`ContinuityExplanationDismissal`), never on the explanation's
  rows, which the next answered run replaces: it names the subject and a keyed hash (HMAC under the workspace's
  subkey) of the subject's witness pairs and reason codes. It holds while later nights explain the same pairs and stops
  holding when they change; it names the explanation the author read, and is refused once a night has replaced it (24
  December); the page counts the dismissed ones, and "Show them again" clears the book's dismissals.
  Ids and a hash only, at most 2,000 a book. See `docs/implementation-notes/2026-12-18-I4H-explanation-dismissal.md`.
- **I4.H each fact's source — built (2026-12-22).** Each fact on a pair says where it comes from: the bible entry or
  the link between two entries it was read from, the source file (the book's or the series'), the manuscript scene (a
  scene in Recently deleted is named but not linked, and since 24 December the fact's words are withheld until it is
  restored), or the author's own resolution; a source whose row is gone reads
  as such. It is the same read as the statements (`ContinuityFactRepository.liveStatements`, its relations selected),
  so the page's statement count does not grow with the book; names only, no field value, quote or note. See
  `docs/implementation-notes/2026-12-22-I4H-fact-sources.md`.
- **I4.H the scenarios the plan named (24 December 2026).** *A translated explanation:* the interface has one language,
  English, so there is no second wording to check. What the author wrote need not be English, and goes through the selector
  and the page unchanged (tested in Bulgarian, from the fact to the card). *An unreliable narrator:* a character states
  one thing and the book shows another, on purpose. The author answers "Both are true" and says why; the pair is not
  raised again, on that night or the next, and the explanation reaches the next check as a fact of its own (tested). *A
  source that has gone:* a deleted file, an entry or a scene reads as such. *By keyboard, on a phone:* a browser test opens
  the pairs, follows a source, dismisses and brings back by keys alone, with axe and at 360 px.
- **I4.1 when, and why (24 December 2026).** Every fact of a pair says when in the story it holds: its own words for the
  time, else the beat or the event it is tied to, else its scene's time. Each explained pair says why the check read the
  two together: what each states, and the words both use. Both are worked out as the page is read; nothing is stored. A
  pair the model proposed, or one read from the draft, is worded as possible ("These may not both hold"), and says so when a fact has no time or the
  two cannot be put in order. A pair the fixed rules found keeps its definite heading, unless one of those lines stands under it.
- **I5 pilot — prepared, not run.** Every gate is counted (facts sent, calls, proposals); timing is reported only. The plan put
  two gates before any release: a pass over one consenting author's book, and thirty decisions by authors. The selector went
  live before both, by the owner's decision, and both are still owed. The plan's last step, asking who learned what from
  whom across characters, was to follow the pilot by a decision of its own. It has not been started.

### The pilot report (24 December 2026)

`npm run continuity:report -- --all` (or `--workspace <id>`, and `--json`; `node dist/continuity-report.mjs` in a web
container) reads the finished runs and prints, for each book and pass and for each size of book: the nights a pass took,
its cost and calls, the deep check's proposals by what the author decided, the explanations dismissed, the witness pairs
shown, and how often something was cut (the read, an entry past one call, the rules' group, the draft's own bound).

- **Counts only.** A book is a number in the report. No id, name or word of the author's is read out, and no encrypted
  column is selected. It writes nothing.
- **Nothing over nothing.** With no decision or no finished pass a figure reads "not assessed".
- **"Useful"** is the share of DECIDED proposals not answered "Not a contradiction". "Fix the draft" is an answer, and counts as
  useful, before the scene is fixed (`FIX_PENDING`) and after (`FIXED`). An open proposal counts for neither side, and nor does
  a draft mismatch that settled before anybody answered it, because the scene (`DRAFT_CHANGED`) or the entry (`BIBLE_GONE`)
  changed.
- **One answer counts once**, for the proposal the author answered. Setting a fact aside also closes every other open proposal
  about that fact; nobody judged those, so they are listed as `SETTLED_WITH_ANOTHER` and count for neither side. The audit
  trail says which proposal was answered. The thirty decisions the plan asks for are answers, counted the same way.
- **A night that stopped part-way** is a night of its pass, with its cost and proposals. A night with no work (the book gone or
  read-only, nobody to act for it, nothing new) that made no call is counted as skipped. A night stopped before its first call
  for another reason, such as the night's share of the budget, is still a night the pass took, because the author waited for it.
- **Witness pairs and cut entries** are counted only from nights that made a call. The pairs are those the answered calls held
  together. Runs stored before 25 December hold what the night had planned, which can be more.
  The cut entries are what the night planned, calls it did not get to included. An entry planned again on a later night is
  counted again, so the figure can be more than what the pass left out.
- With `npm run continuity:selection` (the synthetic cases) it is the quality and budget report the release gate asks the
  owner to be able to make alone.

**Blocked:** its first real reading, on books being live and on the owner's permission to read authors' figures. Nor can
it say what the corrected I0 asked, how common oversized entries are, before then.

### Rolling the selector back

There is no switch, by the owner's decision, and reverting the commit that made the selector live (`4aa06e17`) does not
work: later work stands on the same lines, so the revert conflicts, and it would bring the shadow mode back.

**The rollback is one argument.** In `src/app-layer/usecases/continuity-check.ts`, the call of `planNight` passes
`selectOversized`. Without it, `planNight` cuts an oversized entry to its newest facts, as it did before 18 December. Take
the argument away, release, and nothing stored needs undoing. The job takes the same step for a test
(`typedSelector: false`), and the tests against PostgreSQL hold what follows:

- a night then plans newest-first, and the explanation card says nothing false: it goes on showing the last night the selector
  explained, with that night's date, and the counts of facts not checked stay right;
- in the middle of a pass it resumes at the stored cursor: no entry is skipped, none is paid for twice, and the author's
  decisions stand;
- a selector that fails is not a reason to roll back in a hurry. The night ends and is counted; after three such nights in a
  row the entry is passed over, said on the page, and tried again in the next pass.

### Search by meaning in the nightly check

Built on 1 January 2027, because the owner's rule for it was met. There is no switch, by the owner's decision.

**What a night does now.** For an entry too large for one call, the new facts and the older facts each could contradict are chosen
as before. The room that is left used to go to the newest older facts. It now goes to the older facts closest in meaning to the new
ones: each older fact's highest similarity to any new fact of the pass, equal ones the newest first. Where the new facts and
what they could contradict fill the call, there is no such room and nothing changes. A call never holds fewer facts for it. Where the newest facts would be over the budget and the closest are not, it holds more, and a night may reach an entry it
would have stopped at. The nightly bounds and the prompt are unchanged. What a call costs can differ a little, because the closest facts may be longer or shorter sentences than the newest; its budget is the
same. Nothing is embedded for it: the similarities come from the vectors the product already stores.

It is built. It takes effect on a host once that release is deployed there.

**What was tested is what runs.** The check and the benchmark hand their similarities to one function, `selectHistory`. The
code the paid run judged is kept in a test, and the two make the same calls, fact for fact, over the three case sets.

**One small difference from what was tested.** A call has a budget, and a call over it is halved. The closest facts can be longer than the
newest, and so put a call over its budget that was inside it before: it would then hold 50 facts where it held 100, and could lose new
facts too. So there the check makes the call it made before (`OVER_BUDGET`). No call ever holds fewer facts because of this change. The paid run never met the case:
over the three case sets every such call is inside the budget (a statement there averages 58 bytes; it takes about 110 to come near).

**All or nothing.** The closest-first order is used only when every older fact and every new one of the entry has a stored vector from
the embedding model that was tested. Otherwise the call is exactly the one the check made before. The night counts which it was:

| Code | What it means |
|---|---|
| `BY_MEANING` | The rest was filled by meaning |
| `NO_ROOM` | The new facts and what they could contradict filled the call. It is the same either way |
| `OVER_BUDGET` | The closest facts would have put the call over its budget, and the newest do not. The newest were sent |
| `NOTHING_OLDER` | Every fact counts as new: a first check of the entry, or a check of one that was passed over |
| `VECTORS_MISSING` | At least one fact has no vector. It is queued to be embedded again |
| `DRAFT_FACTS` | The entry is checked with claims from the draft. Those are never given a vector |
| `NO_EMBEDDER`, `OTHER_EMBEDDER` | The deployment makes no vectors, or makes them with another model, size or prefix |
| `READ_FAILED` | The vectors could not be read. The night goes on |

`npm run continuity:report` prints these counts for each pass and in all.

**A lost vector is repaired.** A fact is embedded within minutes of being saved, and given up after five failed tries, one a minute. So an outage
of the embedding service of five minutes used to leave facts with no vector for good, and one such fact is enough to turn this off for its entry. Now the night
that finds them puts them back in the queue (at most 1,000 an entry), and the entry's next check finds them embedded. The check itself embeds nothing. A few `VECTORS_MISSING` after an
outage are normal. **If the count stays, look at the embedding service**, then run `node dist/embeddings-admin.mjs restart`
([deployment.md](../deployment.md), "Switching the embedding model").

**Where it does nothing:**

- **An entry with many new facts.** With 25 or 60 new facts the two ways of choosing made the same calls in every case of the
  benchmark. The change acts on entries with few new facts.
- **A book whose author lets the check read the draft.** That choice is off until the author turns it on. Once on, up to 30 claims from the draft join each
  entry they speak of, and one is enough for `DRAFT_FACTS`. An entry with more than 100 facts is usually a main character, whom the
  draft speaks of from the first chapters. So in such a book expect nearly every large entry to be chosen as before. How
  often that happens is not known; the count says. Ordering the other facts by meaning and leaving the draft's claims where they stand
  today would be possible. It is not what was tested, so it was not built.

**How much of the gain is meaning.** Not all of it. With the similarities shuffled, so that they mean nothing, the arm still shows 27 to 31 of the 36
pairs of the paid sample; with the real ones it shows 33, and the selector before it 26. Part of the gain comes from no longer filling the room with the newest facts.

**The rollback is one argument.** In `src/app-layer/usecases/continuity-check.ts`, the call of `selectHistoryWithin` passes `similarity`.
Take it away and release: the rest of a call is the newest older facts again, and nothing stored needs undoing. A test takes the same
step (`fillByMeaning: false`) and holds the two calls equal. Taking `selectOversized` away ("Rolling the selector back") undoes both.

**What it costs the database.** One reading for each such entry the night plans a call for, usually one to three. Measured in a workspace transaction on four cores, at 4,000
older facts and 50 new ones it takes 0.1 seconds. The worst a night can ask, 2,000 and 2,000, takes 2 seconds, inside the
transaction's ten.

**The product's own text, measured.** The product embeds a fact as its subject's name, a colon and the statement; the case sets were
embedded as the statement alone. On 1 January 2027 the 60 cases of the third set where similarity decides anything were embedded again in
the product's form, with the same model on another runner (`tests/fixtures/selection-semantic/third-scores-named.json`; over statements
alone that runner gives the committed scores to within 0.001). A score moves by 0.025 on average, and the calls show exactly the same
pairs: 45 of 60 older, 24 of 30 recent, and the same 33 of the 36 paid ones. No model was asked about those calls.

**What is not known:**

- Production's embedding model runs from the arm64 build of its server. The tests used the amd64 build of the same model.
- No real book has been read, and the paid cases all had one or six new facts.

### The recovery drill (24 December 2026)

The release before the explanation (`9724de05`) was run against a database with every migration of today, on a scratch
database, with books made by today's code: three explained entries, one contradiction decided, one explanation dismissed.

| Step | Result |
|---|---|
| The previous release opens the page | It opens, with no explanation on it. The two open contradictions are listed, the decided one is not |
| It decides a contradiction, and runs a night over a new entry | Both work; the night ends OK |
| Its own continuity, fact and draft suites, on this schema | 96 tests in 8 suites pass |
| Today's release again, on the same rows | The decisions made by both releases stand. The two explanations are back, the dismissed one still dismissed |
| An explained entry is deleted | Its explanation names no entry and shows no fact |

One figure is stale after a return: the count of new facts no check held is the newer release's, and the older one does not
reset it. It stays on the page, on the cautious side, until the next pass starts. The drill ran
the release's source, not an image.

**There is no published image of `9724de05`**: its image build failed twice, so nothing was published. The last published
image without the explanation is `7727f44e` (12 December). It also lacks the live selector, and nobody has drilled it. Going
back to `9724de05` means building it first.


## The `reach` port test (library gate)

Inflect's `reach` (inflect-compliance `a3772a3`) is copied unchanged to `src/lib/reasoning/reach.ts`, and its own
contract tests pass here with only the import changed. `src/lib/continuity/reach-witness.ts` restates the witness join
as reach: one call per new fact, two layers (new fact → `predicate|word` → older fact).

- **Pairs and support:** identical to `joinWitnessPairs` on the 200 seeded books and on all 202 oversized subjects of
  the benchmark (657 of 657 pairs; `support` equals the number of shared words on each).
- **Cuts:** a cut never adds a pair and always says `truncated`.
- **Witnesses: the gap.** reach keeps one witness per node. 111 pairs share more than one word; 124 of their 781
  words are not in reach's result, and `selectHistory` ranks on each word's rarity.
- Computed again on 24 December 2026, after the selector's fixes: the same totals, now held by a test.

Verdict, in `DECISION.md`: met for membership and support, not met for witnesses. Production keeps `joinWitnessPairs`.

**Beside `reach`: the pattern engine (Phase 8.0).** The Tensor Logic engine in `src/lib/tensor-logic/` (what it takes
from the paper, and what is ours: [docs/tensor-logic.md](../tensor-logic.md)) replaces neither `src/lib/reasoning/reach.ts`
nor the continuity selector's `joinWitnessPairs`, and changes neither: the continuity check does not import it. For
chain programs (a source relation and, per layer, `F_{l+1}(y) ← From_l(e, x), F_l(x), To_l(e, y)`), it passes reach's
contract tests, ported in `tests/unit/tensor-logic/reach-port.test.ts`: an empty population is a named refusal that
reads nothing, reaching nothing is a different answer, a cut is found at one past its cap and never answers absent, and
over seeded graphs it gives reach's reached nodes, supports and witness paths. It differs in two places. Its population
is a domain: an empty domain is `EMPTY_POPULATION`, but no sources over a node domain that some layer populates is
judged, and answers FALSE, still reading no layer, where reach refuses an empty source list whatever its layers hold.
And a cap applies elsewhere: reach reads each layer for the frontier, one past its cap, and the engine is handed whole
relations, so a cap bounds a layer's relation, judged on the rows handed in (a repeated row counted).
`memoisedLayerRead` has no counterpart, since the engine reads nothing itself.

## Rules this experiment keeps

No manuscript edits, no automatic canon changes, no model call on author data, no change to the deterministic rule
sweep. The experiment never changes `CONTINUITY_PROMPT`. Another change did, on 18 December 2026 (5.3.0 to 5.3.1: a fact
that carries instructions is never paired), with a new D11 record of its own; the detection run above predates it.
Fixtures are invented, and no gate rests on a time: planning time was measured once and is only reported ("Nights, price and
planning").

## Review and hardening (24 December 2026)

Everything above was reviewed after the selector had gone live: each finding was checked against the code by a second
reader before it was accepted, and duplicates are merged below into one row a defect. K1 is the selector and its job,
K2 the page, K3 the evaluation and the documents. No finding exposed one author's text to another. The register rows
have the same ids ([Review.csv](Review.csv)); the designs are the three notes of 2026-12-24 in
`docs/implementation-notes/`.

**Fixed** means a test fails without the change. **Corrected** means a document or a comment now says what is true.
**Open** says what is left.

| Id | What was wrong | Status | Package |
|---|---|---|---|
| K1.1 | From about sixteen new facts on one entry, the live selector filled the call with the first ones' witnesses and dropped the rest, unsaid; the pass marked them checked. Every benchmark case had one new fact, so it could not show this | Fixed: new facts get their places first. Past 50 new facts some are still left out, and the page says so (K2.1) | K1 |
| K1.2 | Two facts that arrived in the same pass were never paired, so a first pass or an import had no contradiction placed side by side on purpose | Fixed | K1 |
| K1.3 | An entry that fitted by count but not by budget was cut to its newest half with no selection and no explanation | Fixed: a halving selects again | K1 |
| K1.4 | Draft facts read before the author turned the draft reading on counted as old when it was on | Fixed | K1 |
| K1.5 | An entry passed over and retried had "nothing new" in it, so its unchecked facts got no witness | Fixed: the retry treats the whole entry as new | K1 |
| K1.6 | Pairs the check may not compare (two draft facts, a draft fact and anything not the bible's) used up the witness places | Fixed | K1 |
| K1.7 | The draft read cut by entry id: past the bound the same later entries were read on no night, and were marked covered | Fixed: each entry's newest, then the book's newest; a cut read is said on the page | K1 |
| K1.8 | In a pass over several nights, facts that arrived after its target took places from the pass's own facts | Fixed | K1 |
| K1.9 | Pairs that already had a proposal took places from undecided ones | Fixed. A draft mismatch still did once its scene was read again: fixed on 25 December | K1 |
| K1.10 | A worker lost after an answered call lost that call's explanation, so the page explained an older night | Fixed: written with the call | K1 |
| K1.11 | An unexpected error after an answered call moved the cursor back to the start of the night, and the call was paid for again | Fixed | K1 |
| K1.12 | The fact-loss fix was tested on the benchmark's copy of the read order: reverting production's left the tests green | Fixed: tested against PostgreSQL | K1 |
| K1.13 | The benchmark's "no new fact lost" was asserted for the plan that is no longer live | Fixed: asserted for the live selector | K1 |
| K2.1 | The page said "every fact checked" over facts no call had held | Fixed: counted over the whole pass; above zero it is never complete, and complete now reads "every new fact checked" | K2 |
| K2.2 | The explanation counted pairs as "not checked side by side" that were in the same call | Fixed (the counts come from the call as made) | K1, K2 |
| K2.3 | The reasons were false on an entry's first pass, with nothing new, and after a halving | Fixed, stored ones included where their own counts prove them false | K1, K2 |
| K2.4 | Dismissing an explanation with no pairs hides later ones with no pairs, though the page promised it would return | Corrected: the key stands (the owner's definition), the promise is gone | K2 |
| K2.5 | Dismiss acted on the explanation stored now, not the one the author had read | Fixed: refused with 409 once a night has replaced it | K2 |
| K2.6 | Up to 600 pair cards stood open above the contradictions | Fixed: collapsed until opened | K2 |
| K2.7 | The two functions that decide what the explanation claims had no test for their cut branches | Fixed: tests added | K2 |
| K2.8 | The explanation showed words read from a scene the author had since deleted | Fixed: withheld until the scene is restored | K2 |
| K3.1 | "151 unexpected pairs against 246" was published as an effect of selection, with a false cause | Corrected; a call both arms share is asked once, so the harness cannot repeat it | K3 |
| K3.2 | A failed model call was recorded as "no contradictions": a miss, and a clean answer | Fixed for later runs. Open: whether run 50140881012 holds any cannot be known | K3 |
| K3.3 | The report hid that no POSSESSION pair was detected, and blamed selection for the lower rate | Fixed: reported by kind and family. The fresh set puts such pairs in story order, and the check found 4 of 4 on 31 December | K3 |
| K3.4 | "No clear false alarm" was reported without saying how many planted contradictions the model had left out | Fixed: counted beside it (16 and 15 of 41) | K3 |
| K3.5 | The holdout was called disjoint from development; for three of six kinds it is not | Corrected, the counts held by a test. The fresh holdout shares no content word with it | K3 |
| K3.6 | The I2 control's "most of the gain" depends on the size of the fixtures' entries, unsaid | Corrected, the sizes held by a test. The fresh holdout has entries of up to 1,500 facts; there the control shows 38 to 43 of 60 and the arm 47 | K3 |
| K3.7 | The detection figures belong to an earlier prompt, and nothing said so | Corrected; a test fails when a newer record lands. The first sample was not asked again; the FRESH run is on the live prompt | K3 |
| K3.8 | The deployment files say the embedding service refuses a batch bound under 8,192; it had started with 1,024, and been killed with 8,192, in I2's own run | Measured on 25 December 2026, on the amd64 image: as written, the VM's file could not have started (killed while warming up at TEI's own default, with 3 GB), nor the Mac's 8,192 with 2, 3 or 7 GB. Now `3072` at 3 GB on the VM (peak 2.5 GB) and `2560` at 2,304 MB on the Mac (2.2 GB): [deployment.md](../deployment.md), "Memory". Open: the Mac Mini's arm64 image, before the first deployment there. A bound must stay above a source passage (about 2,000 estimated tokens, the prefix and a margin), or the end of many passages is silently left out of vector search; `1024` is a last resort | K3 |
| K3.9 | This page still described the pipeline before the fixes in the present tense | Corrected | K3 |
| K3.10 | `DECISION.md` stopped at 18 December | Corrected: a dated status, and each repository's roadmap named as the current one | K3 |
| K3.11 | `CLAUDE.md` said the explanation costs three statements at most | Corrected: a fixed number, whatever the facts | K3 |

Each package was read by a second agent before it was merged, one that had not written it: 4 issues in K1, 2 in K2, 1 in K3,
all repaired first. No person has read them. The readers' own records belong to the workflow that ran them and are not kept
in this repository; the commits that repaired what they found are in the register.

## Completion (24 December 2026)

An audit then asked whether each step of the original plan had been carried out, not only whether what was built works.

**KC1** did what was missing of I0 to I2. The design and the files are in
`docs/implementation-notes/2026-12-24-KC1-selection-completion.md`; the results are in the sections above. One of the
gaps was a defect in production: the read order ("Fact-loss fix").

**KC2** did the rest of the page, the job's failures and the recovery
(`docs/implementation-notes/2026-12-24-KC2-page-recovery-and-pilot-report.md`): the sections "I4.1", "The pilot report",
"Rolling the selector back" and "The recovery drill" above. Three defects it found: a selector that failed on one entry held
that book's check for ever; a member removed, a book deleted or the draft reading turned off in the middle of a night was
noticed only the night after; and a call answered just after its member had left was paid for and left no row in the ledger.

Both were read by a second agent too, before they were merged (#198 and #199): 4 issues in KC1, 6 in KC2, all repaired first.

**The final review (25 December 2026)** read it all once more and confirmed thirteen defects, none in what the selector
chooses but one: an open draft mismatch took a witness's place again once its scene had been read again. The others were a
sentence on the page, two figures of the pilot report, a missing test, and documents. They are repaired, and one is kept as a
known limit: what a scene says is not new to the deep check when the scene is restored
(`docs/implementation-notes/2026-12-25-final-review-repairs.md`).

## What was replaced, and who agreed

The plan asked for some things that were done another way. The owner decided five of the changes. The other four were
made without asking the owner, and this page did not say so until 24 December. On 31 December 2026 the owner accepted as final the
counted and seeded tests that had replaced human or live ones, in all three repositories. Reviews by people stay open.

| The plan asked for | What was done instead | Who agreed |
|---|---|---|
| Two readers label the pairs the model proposed, and settle where they differ | One coded rubric, fixed before the pairs were read (`false-alarms.ts`). The sheets for two readers are ready since 25 December | Not asked at the time. The owner accepted the coded labels as final on 31 December 2026. The two readers' review stays open |
| No more false flags on 60 clean cases | 5 clean cases an arm, to stay inside the run's budget. The target was not measured | **Nobody: the owner was not asked** at the time. On 24 December 2026 the owner asked for the 60 cases to be run. Run on 25 December: no false flag in either arm |
| Gates on time: p95, and no more than 10% extra planning time | Counted work. The time is reported and judges nothing; it is over the 10% ("Nights, price and planning") | Not asked at the time: it was the reviewer's change. Accepted as final by the owner on 31 December 2026 |
| Every frozen arm put to the model, over the whole holdout | Two arms, 45 of 120 cases. The same-predicate arm has no result from a model | **No decision on the rest.** The sample was fixed before the run. On 31 December 2026 the owner approved a second sample (FRESH, 45 of the fresh 120; made that day) and one model run for the semantic arm (made on 1 January 2027, over 42 cases of a third set). Nobody has asked for the same-predicate arm or the other cases |
| A shadow period, a switch that is off by default, and a pilot before release | Live outright, with no switch | The owner, 18 December 2026, and again on 31 December |
| Every older fact compared with a new one | The newest 4,000 facts by arrival. In a modelled book of 10,000 facts, 60% are outside; look again in the pilot | The owner, 13 December 2026 |
| Every witness of a pair out of a shared operation | The first shared word only, in a copied module | The owner, 18 December 2026 |
| Semantic ranking, for production if it earns it | A benchmark arm. By the plan's own rule, not promoted | The owner, 22 December 2026. Tested again by the owner's rule of 31 December, which is met: built, and in effect on a host once that release is deployed there |
| Turn the selector off for one workspace | A release that takes one argument away ("Rolling the selector back") | The owner, 18 December 2026 (no switch), and again on 31 December |

## Where it stands (1 January 2027)

**What may be spent.** On 24 December 2026 the owner approved paid model runs of up to $50 in total, for this repository and
Agrent's together, each run made once on the repaired code and its result published whatever it shows. For Inkquisitor they
named one: false alarms on 60 clean cases. It was made on 25 December and cost $2.35. Agrent's cost about $5.50. On 31 December the owner named two more
for Inkquisitor, each once: the FRESH sample, at most $17.50, and the semantic arm on a new set, at most $15. The first was made that day and cost
$2.09. The second was made on 1 January 2027 and cost $1.73. About $38 of the $50 is left, and nothing more is approved here.

**What the owner decided on 31 December 2026:**

| Decision | What it settles |
|---|---|
| The typed selector stays live, with no switch | The question at the end of [DECISION.md](DECISION.md): answer (a). The rollback stays one argument taken away |
| The paid run over the FRESH sample: once, at most $17.50, published whatever it shows | Made that day. Read as "How the FRESH run will be read" says; "The result" is under it |
| Search by meaning is tested further: a new unseen set, then one paid run of at most $15 | Made on 1 January 2027. All three parts of the rule hold: adopt ("The paid run") |
| Counted and seeded tests that replaced human or live tests are final | The coded labels and the counted work of the table above. Reviews by people stay open |

**Done.** The two frozen case sets and their baselines (I0). The live selector, its repairs and its rollback. The explanation
on the page, with sources, times, reasons, keyboard and a narrow screen (I4). The fact-loss fix. The `reach` port. The
recovery drill. The pilot report. The run over 60 clean cases. The run over the FRESH sample. The run over the third holdout. Search by meaning, built into the
nightly check. A fourth holdout, frozen and unused. The blank sheets for
the two readers and the fiction editor, with their instructions ("What the readers get"). Every defect in the table of "Review and hardening", but for what is listed next.

**Can be done now**, by an engineer, asking nobody: nothing is left. The last item was another holdout, which any change to the selector needs,
because three sets are used. It is made and unused ("The fourth holdout").

**Blocked**, and by whom:

| What | Waits for |
|---|---|
| Seven of 30 recent pairs lost when many facts are new | The owner's decision. The holdout that would judge the change is ready ("The fourth holdout"). The FRESH run says what it costs: of ten such pairs the typed selector left out four, and the check found all four when newest-first showed them |
| A resolution shown with the facts it explains | The owner's decision |
| The first holdout's other 75 cases and the same-predicate arm, never put to a model | Nobody has asked for them. The owner, and a wider run prepared first |
| The embedding service's memory on the Mac Mini (K3.8); measured on the amd64 image alone | The Mac Mini: its arm64 image cannot run here. Before the first deployment there |
| Labels for the pairs the model proposed | People: two readers, who do not see each other's labels. Their sheets are ready |
| The twelve pairs of the predicate relation, read | A person who edits fiction. The sheet is ready |
| Authors who try the page, and say whether a pair and its reasons are clear | People: an editor and authors, chosen by the owner |
| A reading of the pilot report on real books, how common oversized entries are, and the thirty decisions | Books live, and the owner's permission |

**What the readers get.** [labelling/](labelling/) holds two sheets, one for each reader, with the same 135 pairs of notes in two orders,
and one page of instructions. The 397 pairs the run proposed unasked and the 40 it was meant to find come to 135 once each pair
of notes is counted once: 97 unasked and 38 planted. A sheet says nothing of where a pair came from, which version of the check
raised it, or what the coded rubric calls it. It cannot hide everything: the planted pairs are worded less alike than the rest.
Send each person their own sheet and the page, not a link to this folder.
**The key is not there.** It is `tests/fixtures/selection-detection/labelling-key.json`, and no reader should open it, or this
page, before both have finished. When the sheets are back, `npm run continuity:labels -- score --a <file> --b <file>` gives
Cohen's kappa and the pairs to settle, and then the settled labels beside the rubric's.
The fiction editor's sheet asks about the twelve pairs of kinds; nothing in it is a decoy, so it can show which of ours are wrong,
and only the editor's own additions can show what is missing.
