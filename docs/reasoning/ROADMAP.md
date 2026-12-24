# Inkquisitor · deep-check history selection roadmap (reviewed)

Reviewed adversarially on 13 December 2026 against `7727f44e9b` (the revision the plan was written against).
Supersedes the unreviewed "Tensor Logic implementation roadmap" (RodnaPamet reasoning roadmaps, I0–I5). Findings:
[REVIEW.md](REVIEW.md), section "Inkquisitor". This is a planning document for an experiment; the product's own
roadmap is [docs/ROADMAP.md](../ROADMAP.md).

## The question

When a subject holds more live facts than one deep continuity call carries, does the call still show an older fact
beside the new fact it matters to? The deep check is the model pass that judges what the code rules cannot
(`src/lib/continuity/rules.ts` header). It sees a subject's NEWEST 100 facts (`night-plan.ts`), two calls a night.

## Current state, measured (I0)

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
`continuity-check.ts:222`). The replay uses both.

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
`planNight` hook (`selectOversized`) that production does not pass: same subject ∧ a **named predicate relation**
(`PREDICATE_RELATION`) ∧ a shared proposition word (content words minus the subject's background words) ∧ story
positions not provably incomparable. Fill order: the new facts, then their witnesses (pairs kept together, so a budget
halving keeps them), then the newest filler. "Exact" means the join over that relation: the indexed join equals an
exhaustive enumeration on 200 seeded books. The relation itself is a reviewed table, not a discovery.

Three frozen arms; the holdout run once (case set v2, digest `e5fca7b4…`):

| Arm | Dev POSITIVE | Dev IN_WINDOW kept | Holdout POSITIVE | Holdout IN_WINDOW kept | Holdout facts displaced from the window |
|---|---|---|---|---|---|
| Newest-first (shipped) | 0/30 | 15/15 | 0/60 | 30/30 | 0 |
| Same predicate | 5/30 | 14/15 | 10/60 | 30/30 | 2,506 |
| Typed selector | 22/30 | 15/15 | **44/60** | 30/30 | 141 |

By kind on the holdout, the typed selector recovers SECRET, LOCATION, POSSESSION and TRAIT 10/10 each, ABILITY 2/10
(irregular verbs: "cannot swim" / "swam") and PARAPHRASE 2/10 (no shared word, by design). Case set v2 added the
TRAIT family after the development run showed every positive crossed predicates — a bias against the same-predicate
arm — and before any candidate saw the holdout. The selector was written before the first run and not tuned.

**Decision · PASS at the selection level, with its limits stated.** It shows many more seeded pairs at the same
call count and facts sent, keeps every in-window pair and displaces about one window fact a case. What it does NOT
show: how often a real subject is past the window (the prevalence table is modelled), whether the model flags a pair
it is shown (a paid Evals gate), and anything about facts the 4,000-fact read never returns, which dominate at scale.

### Fact-loss fix (owner decision 2026-12-13: keep the newest 4,000 by arrival) — measured

The fact read is ordered newest-first by arrival (`createdAt`, a source fact's lower bound for `decidedAt`), each
subject's facts reach the planner newest-first (draft facts among them by arrival), and the rule sweep's group cut is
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

### Owner decisions before I2

1. ~~Fix the three baseline defects~~ — done (above): newest-first read and grouping, the rule-group cut recorded.
2. **Model-level evaluation — run (Evals run 50140881012, 17 December 2026).** `src/lib/continuity/evals/selection/detection.ts`
   sends the call each arm shows (NEWEST_FIRST, TYPED) for 45 holdout cases through the unchanged `CONTINUITY_PROMPT`
   on the deep tier and grades detection (an expected pair the call SHOWED is proposed) and false alarms per arm. The
   sample is 30 POSITIVE (5 per kind), 10 IN_WINDOW and 5 CLEAN. Results, 45 calls per arm:

   | Arm | Pairs shown | Detected (of shown) | Detected (of 40 expected) | Unexpected pairs proposed |
   |---|---|---|---|---|
   | NEWEST_FIRST | 10 / 40 | 9 (90%) | 9 | 246, in 25 cases |
   | TYPED | 32 / 40 | 25 (78%) | 25 | 151, in 16 cases |

   So the selector's extra pairs reach the model, and the model flags most of them: end to end the typed selector
   finds 25 of the 40 seeded contradictions against 9. Detection of a shown pair is lower under TYPED (78% against
   90%), because it shows pairs the newest-first plan never does.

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
   is a question about the prompt's threshold, not about selection: the typed selector proposes fewer of them because
   its window carries fewer filler facts. The cases are synthetic, one run, one model; this is a report, not a gate.
   The selector stayed in shadow until the owner decided, on 18 December 2026, to make it the live plan (below).

### Later (unchanged in intent, corrected in detail)

- **I2 semantic ranking — measured as a benchmark arm (owner decisions 2026-12-22); production unchanged.** Fact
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
  | Holdout (one run) | TYPED | 44 / 60 | 30 / 30 | 2 / 10 | 141 |
  | Holdout (one run) | SEMANTIC | 60 / 60 | 30 / 30 | 10 / 10 | 5,026 |
  | Holdout | control (similarities shuffled, 20 seeds) | 51–56 / 60 | 25–29 / 30 | 4–9 / 10 | 5,044–5,177 |

  Leaving newest-first recovers most of the gain on its own; similarity adds the rest and is the only order that
  keeps every in-window pair. The cost is older context: the arm displaces far more of the facts newest-first would
  have sent, which this benchmark does not grade. The cases are synthetic, so a seeded witness may be closer to its new
  fact than real prose would be. No model call was made. Making it the live order would need the gate's production
  scenarios first (opposite negation, a changed embedding revision, missing vectors, a provider outage) and an owner
  decision. See `docs/implementation-notes/2026-12-22-I2-semantic-arm.md`.
- **I3 shadow mode — superseded: the selector is LIVE (owner decision 2026-12-18).** The shadow switch
  (`CONTINUITY_SELECTOR_SHADOW`, `shadow-plan.ts`, `metrics.shadow`) is removed. The nightly check passes
  `selectHistory` to `planNight` as `selectOversized`, so an oversized subject's call holds the pass's new facts, the
  older facts each could contradict, then the newest of the rest; a subject that fits one call is sent whole, as before.
  The run records `metrics.selection.witnessPairsShown` (a count: witness pairs one call holds together). Charges,
  the cursor, the night's share and the per-call budget are unchanged, and `CONTINUITY_PROMPT` is unchanged. There was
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
- **I5 pilot** — as in the original plan, with every gate counted (facts sent, calls, proposals) and timing reported
  only.


## The `reach` port test (library gate)

Inflect's `reach` (inflect-compliance `a3772a3`) is copied unchanged to `src/lib/reasoning/reach.ts`, and its own
contract tests pass here with only the import changed. `src/lib/continuity/reach-witness.ts` restates the witness join
as reach: one call per new fact, two layers (new fact → `predicate|word` → older fact).

- **Pairs and support:** identical to `joinWitnessPairs` on the 200 seeded books and on all 202 oversized subjects of
  the benchmark (657 of 657 pairs; `support` equals the number of shared words on each).
- **Cuts:** a cut never adds a pair and always says `truncated`.
- **Witnesses: the gap.** reach keeps one witness per node. 111 pairs share more than one word; 124 of their 781
  words are not in reach's result, and `selectHistory` ranks on each word's rarity.

Verdict, in `DECISION.md`: met for membership and support, not met for witnesses. Production keeps `joinWitnessPairs`.

## Rules this experiment keeps

No manuscript edits, no automatic canon changes, no model call on author data, no change to the deterministic rule
sweep, `CONTINUITY_PROMPT` unchanged (its D11 evaluation record stays valid). Fixtures are invented; nothing is timed.
