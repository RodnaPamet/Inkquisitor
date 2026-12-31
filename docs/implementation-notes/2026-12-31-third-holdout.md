# 2026-12-31 — A third holdout for the semantic arm, and its rule

The owner decided on 31 December 2026 to test picking facts by meaning once more: on a set nobody has used, with the rule
fixed before the test, and then one paid run of up to $15. This change freezes the set and the rule, and prepares the run.
Nothing has been run: no similarity was made for the set, no arm was replayed on it, no model was asked.

## Design

- **The set** (`src/lib/continuity/evals/selection/third-cases.ts`). Sixty new pairs, ten of a kind, in books with names, towns,
  goods and errands of their own. Sizes, new-fact counts and families are the fresh holdout's. The fresh holdout's builder now
  takes the world as a parameter; its digest and every other digest are unchanged.
- **The paid sample** (`thirdPaidSample`). 42 cases whose target has one or six new facts: 30 older pairs (five a kind), 6 recent
  pairs (one a kind), 6 clean cases. Two arms, so 84 calls at most.
- **The rule** (`third-rule.ts`), three conditions, all needed:
  1. more found: over the 36 paid cases with a pair, the 95% bootstrap interval of the paired difference is above zero. It must stay so
     with every unanswered case counted against the arm, and all 6 recent cases must be answered;
  2. recent pairs: over the set's 30 recent cases, in the free comparison, at most one fewer is shown than by the live selector;
  3. false alarms: the clean run's statistic over all 42 paid cases. All 6 clean cases must be answered, and every other unanswered case
     counts as one more flag for the arm. At least 35 cases whose two calls differ must be answered.
- **Flags on a planted fact** (`third-labels.ts`). 36 of the 42 cases hold planted facts, and no rule can say whether an errand
  contradicts one. Both arms' counts are printed and the pairs are listed. When there is any, from either arm, the verdict is WITHHELD
  until one person has labelled every such pair by a fixed rubric, on a sheet that does not say which arm raised it. Then the ones
  labelled `not` count as false alarms under condition 3; `arguable` ones are only reported.
- **The pre-check** (`thirdPreCheck`): two or more recent pairs fewer, or fewer than 35 of the 42 cases with calls that differ, stops
  the run before paying. The number is printed either way.
- **The run** (`detection.ts`, `third-report.ts`, `third-scores.ts`). A sample names its pair of arms. THIRD compares TYPED with
  SEMANTIC, reads the committed similarities, and refuses to start without them. Its record names their digest. It is refused a
  budget above $15. The Evals workflow offers it (`selection_detection: THIRD`).

## Decisions

- **Half of each kind has few new facts, by design.** On the fresh holdout the two arms made the same call in all 58 cases with 25
  or 60 new facts, and different calls in all 62 others.
- **Recent pairs are judged on 30 cases, not on the 6 paid ones.** A thirtieth of 6 is no pair at all.
- **The clean rule needed 50 of 60 cases compared.** The paid sample keeps the same share: 35 of 42.
- **A run cut short may not say ADOPT.** It asks the older pairs first, where the arm is expected to lead, and the clean cases last. So
  missing answers count against the arm. The price: one call that failed twice is enough to withhold adoption, unless the live selector was
  flagged in several more cases.
- **The price is an upper bound found without asking an arm** (`armFreeCostBound`): the hundred longest lines of each entry, twice.
  It is $14.92 with the last call's reservation. Repaired calls
  come on top, so a run with many could be stopped at $15 and be incomplete. The errands were worded short to fit it, so no case had to be dropped.
- **The order of the commits, and two changes of the wording.** The first draft of the set and the rule came first, then the tooling,
  then a change of the wording, then a second one with corrections of the rule. Nothing had been run at any of these points: no arm, no
  similarity, no model.
  1. *First change, for balance.* The live selector finds an older fact by a content word the two sentences share. In the first draft
     (digest `2c1b0785…`) 29 of the 60 pairs shared one, against 42 on the fresh holdout, which tilted the set towards the semantic arm.
     Thirteen pairs were reworded, taken in list order from the kinds that were short. Each kind now has the fresh holdout's own count:
     SECRET, LOCATION and POSSESSION 10 of ten, ABILITY 5, TRAIT 7, PARAPHRASE 0. A test holds the counts.
  2. *Second change, for truth.* An independent reader found pairs that could both be true. A motorbike and a trumpet were also goods of
     the errands, so an errand could explain the contradiction away, and other pairs were loosely worded. Fourteen pairs were reworded,
     and the five goods that a pair also names were replaced. A test holds that no pair names a good or a person of the errands.
- **Labels whenever there is anything to label.** A first version asked for them only when the semantic arm had more flags on planted facts
  than the live selector. Six real contradictions flagged from one side would then have hidden six false ones from the other.
- **A failed call is asked once more**, at the end of the run and inside the budget, for both arms alike. No answer has been seen, so
  asking again chooses nothing. The record says which calls were asked twice, and their cost is both askings'.
