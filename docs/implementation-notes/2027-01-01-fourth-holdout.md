# 2027-01-01 — A fourth holdout for the deep check's selector, unused

Any change to what the nightly check sends must be judged on cases nothing has seen. All three sets were used. This change makes a fourth,
pins its digests, and stops there. Nothing was run on it: no arm, no selector, no similarity, no model. Nothing on a product path changed.

## Design

- **The core** (`fourthCases`). Sixty new pairs of statements, ten of each kind, in books with names, towns, trades, goods, errands and beats of
  their own. It is made by the third set's builder (`buildHoldout`, and `shapes`, which the third set now exports). So the sizes, the new-fact counts, the
  families and the numbers of cases are the third's, and the figures can be read side by side.
- **The recent part** (`fourthRecentCases`). Thirty more recent pairs, in entries with 25 or 60 new facts, five of each kind, with a digest of
  its own. Its pairs are the ones the core's recent cases do not use.
- **The guard** (`selection-fourth.test.ts`). A test refuses any module, script, workflow or data file that names the set or one of its cases. It reads
  text, so it stops an accident, not somebody who builds the name from pieces. Its message says what to do when
  the set is to be used: commit the rule first, then remove the test in the change that uses the set, and record the use.
- **The rules of use** are in the head of `fourth-cases.ts`: one finished change, a rule committed first, once, every arm together, the two
  parts reported apart.

## Files

| File | Role |
|---|---|
| `src/lib/continuity/evals/selection/fourth-cases.ts` | The set, its two parts, the rules of its use |
| `tests/unit/continuity/selection-fourth.test.ts` | The digests, the shape, the wording, and that nothing imports the set |
| `src/lib/continuity/evals/selection/{cases,fresh-cases}.ts` | The name `fourth` in two types |
| `src/lib/continuity/evals/selection/third-cases.ts` | `shapes` is exported. Its cases and its digest are unchanged |
| `docs/reasoning/ROADMAP.md`, `Review.csv`, `CLAUDE.md` | The set exists, and it is unused |

## Decisions

- **Why a recent part.** The known weakness of the live selector is recent pairs lost when many facts are new: 7 of 14 on the fresh set, 6 of 15 on
  the third. The core has 15 such pairs, so about seven to win back. By `paired.ts`, a change needs four of them with none lost, six with one
  lost and nine with two lost. Nine cannot be had from seven. With 45 pairs there are about twenty to win back, and it needs four, seven and nine.
- **Why apart.** Added to the core, the thirty would move its figure for recent pairs away from the older sets'.
- **No more older pairs were added.** A change that keeps recent facts can lose older ones. The core has 60 older pairs, 30 of them with many new
  facts. That shows a loss of four. It cannot prove that none is lost, and the roadmap says so.
- **No rule is written.** Nobody has proposed a change, and a rule for no change would fit none.
- **The lessons of the third set came first, not as corrections.** Each kind shares a content word between its two sentences as often as in the older
  sets. No pair names a good or a person of the errands. What a person does not know, they never learn, or learn too late; what is given up is
  destroyed or gone for good. The places of the pairs are mixed too, so the core's recent cases and the recent part each hold both sorts of ability.
- **The errand wordings are about as long as the third set's** (59 characters on average, against 58), so a call costs about the same.
- **The false-alarm rubric does not know this set's errands.** `labelErrandPair` reads the older sets'. Teaching it would import the set, which the guard
  refuses. The change that uses the set adds `fourthErrandOf` there; the errands keep the order of kinds the rubric needs.
- **Undated skills and habits hold.** "Cannot ski" and a later "skied" are a contradiction here, as in the older sets, though a person could learn.
- **An independent reader reworded seven pairs before anything was run.** It was an agent, not a person, and read the pairs before this note. In these
  seven both sentences could be true in the order they are stated. The first digests (`a6af12c3…` and `21793262…`) became `ad3103d0…` and
  `e68d7fd9…`. Each pair kept its kind, its predicates and whether its sentences share a word, so the counts did not move.

  | Kind | Before | After | Why both could be true |
  |---|---|---|---|
  | SECRET | has never had a clue what the envelope contains | never has a clue what the envelope contains | "Has never" holds until then; the envelope could be packed later |
  | SECRET | is convinced the vaccine is lethal | has been convinced from the outset that the vaccine is lethal | A change of mind |
  | SECRET | has never obtained the liqueur recipe | was denied the liqueur recipe and never obtained it | It could be obtained later |
  | LOCATION | deals cards at the casino for tips | has dealt cards at the casino for a decade | A new job, after "has never entered the casino" |
  | LOCATION | is at the racecourse most Saturdays | has not missed a Saturday at the racecourse since adolescence | A return, after ten years away |
  | ABILITY | has never hit a target with any gun | cannot hit a target with any gun | A first hit |
  | PARAPHRASE | quarrelled with a mother-in-law at brunch | fell a decade behind with the alimony | Somebody else's mother-in-law, or a later marriage |

- **Undated skills and traits were left as they are.** The third set's second wording keeps "cannot cook" beside "cooked a banquet", and "dislikes cats"
  beside "dotes on cats". Being stricter here would make the two sets harder to compare.
- **Not independent all the same.** The author had read how the selectors work and what they showed.
