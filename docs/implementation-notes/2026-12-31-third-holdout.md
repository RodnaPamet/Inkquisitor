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
  1. more found: over the 36 paid cases with a pair, the 95% bootstrap interval of the paired difference is above zero;
  2. recent pairs: over the set's 30 recent cases, in the free comparison, at most one fewer is shown than by the live selector;
  3. false alarms: the clean run's rule, unchanged, over all 42 paid cases.
- **The pre-check**: condition 2 is known before paying. Two or more recent pairs fewer stops the run.
- **The run** (`detection.ts`, `third-report.ts`, `third-scores.ts`). A sample names its pair of arms. THIRD compares TYPED with
  SEMANTIC, reads the committed similarities, and refuses to start without them. Its record names their digest.

## Decisions

- **Half of each kind has few new facts, by design.** On the fresh holdout the two arms made the same call in all 58 cases with 25
  or 60 new facts, and different calls in all 62 others.
- **Recent pairs are judged on 30 cases, not on the 6 paid ones.** A thirtieth of 6 is no pair at all.
- **The clean rule needed 50 of 60 cases compared.** The paid sample keeps the same share: 35 of 42, and 30 of 36 for condition 1.
- **The price is an upper bound found without asking an arm** (`armFreeCostBound`): the hundred longest lines of each entry, twice.
  It is $14.94 with the last call's reservation. The errands were worded short to fit it, so no case had to be dropped.
- **The set was changed once, before anything was run.** The live selector finds an older fact by a content word the two sentences
  share. In the first draft (digest `2c1b0785…`) 29 of the 60 pairs shared one, against 42 on the fresh holdout, which tilted the set
  towards the semantic arm. Thirteen pairs were reworded, so that each kind now has the fresh holdout's own count: SECRET, LOCATION and
  POSSESSION 10 of ten, ABILITY 5, TRAIT 7, PARAPHRASE 0. They were taken in list order from the kinds that were short: six LOCATION,
  three ABILITY and four TRAIT pairs that shared no word. No arm and no similarity had been run on the draft. A test holds the counts.
