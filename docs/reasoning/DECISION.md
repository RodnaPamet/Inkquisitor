# Shared reasoning library — decision after the first experiments (13 December 2026)

> **Updated 13 December 2026 (round 2):** the `reach` port test has been run; its result is the section "The `reach`
> port test" below, and the gate status is revised there. The decision stands.
>
> **Updated 18 December 2026 (round 5):** the owner answered every open point ("Owner decisions this leaves open"). The
> decision stands and is now the owner's: `reach` stays a copied module, with no every-witness mode and no D6 amendment.
>
> **Updated 24 December 2026:** the decision stands, and rests on the two contracts being different, not on how small the
> code is. One question waited for the owner: does Inkquisitor's selector stay live (the last section, answered on 31 December)? This page is a dated
> record, not the current status: for that, read each repository's own roadmap ([Inkquisitor](ROADMAP.md),
> [Inflect](https://github.com/RodnaPamet/inflect-compliance/blob/main/docs/reasoning/ROADMAP.md),
> [Agrent](https://github.com/RodnaPamet/agri-saas/blob/main/docs/reasoning/ROADMAP.md)). What changed since round 5 is
> in the section "Status, 24 December 2026".
>
> **Updated 31 December 2026:** two repositories now have a rule engine that draws on the same paper. Neither came from this
> plan, and neither changes the decision by itself. Inkquisitor's (`src/lib/tensor-logic/`, its story-pattern work, not
> released) has four truth values, strata and proofs. Agrent's
> ([`src/lib/rules/engine.ts`](https://github.com/RodnaPamet/agri-saas/blob/main/src/lib/rules/engine.ts), in use for waiting
> periods) joins facts, keeps the reasons and says when it was cut. They have not been compared, and no contract has been run
> through both. If a shared operation is looked for again, start there.
>
> **Also on 31 December 2026,** the owner answered the question at the end of this page: Inkquisitor's selector stays live, with no
> switch. In all three repositories the counted and seeded tests that replaced human or live ones are final; reviews by people
> stay open. Each repository's other decisions of that day are in its own roadmap.

**Decision: do not build a shared RodnaPamet library yet.** Two operation families have shown a measured benefit in
two repositories each, but the two implementations of each family have different contracts, so nothing has yet
"passed both fixture suites unchanged". That is the whole reason. (Until 24 December this also said "each operation is under
200 lines". Inkquisitor's selector was 227 lines on the day it was written and is 334 now; `reach` is 196.) Decision D6
favours copying what two repositories need. What could change this is a second user that needs every witness ("The `reach`
port test").

## What each experiment measured

All figures are counted on frozen, invented fixtures. None is timed, and none comes from real customer data.

| Repository | Pull request | Operation | Counted result against its baseline | Caveat |
|---|---|---|---|---|
| Inkquisitor | [#140](https://github.com/RodnaPamet/Inkquisitor/pull/140) | **Witnessed join of typed ids**: new fact ⋈ older facts on a related predicate and a shared proposition word, the witness kept (`history-select.ts`) | Holdout, run once: **44/60** seeded pairs shown together, against 0/60 for newest-first and 10/60 for same-predicate; every in-window pair kept; 141 window facts displaced; calls and facts sent unchanged | Positives are built so newest-first fails. The same-predicate comparison is the fair one. Prevalence is modelled, and the model's verdict on a pair is untested. |
| Inflect | [#6369](https://github.com/RodnaPamet/inflect-compliance/pull/6369) | **`reach`**: a layered join of typed ids, an existence test after each layer, one witness path per node, every layer read one past its cap (`reach.ts`) | Against the expiry monitor, 9 evidence-level review items become 6 controls: 4 false alarms removed, 1 missed loss found. 0 mismatches against the real sweep-then-readiness result (5 controls, 12 requirement pairs). 0 false-complete over 986 cut random graphs | No earlier implementation of this projection exists, so it beats an evidence-level alarm, not another join. N/A controls are not excluded. |
| Agrent | [#3506](https://github.com/RodnaPamet/agri-saas/pull/3506) | **Bounded read with a one-past probe and a named cut** (`takeOnePast`) + **frontier-minus-visited walk with depth** (`walkBounded`) | False-complete on the 4 cut fixtures: 4/4 → 0/4. The visited-aware probe vs the cheap rule: 4/4 false-truncated → 0/4. Query counts unchanged on graphs that reach no bound, plus at most 1 probe per direction | The baseline had no completeness field, so 100% → 0% is circular. The probe comparison is the fair one. Real genealogy depth and width are unknown. |

## The two families against the gate

1. **Witnessed existence join** (Inkquisitor, Inflect). There is a benefit in both. The contracts differ:
   - Inkquisitor's join is one layer, keyed on a relation table and words, and its witness is the shared words.
   - Inflect's is multi-layer over typed edges, and its witness is an edge path.

   A common contract would be Inflect's `reach` with Inkquisitor's pair join expressed as two layers. That has not
   been written or run.
2. **Bounded read with a one-past probe and a named truncation reason** (Inflect inside `reach`, Agrent's
   `takeOnePast`). Both reduce false-complete results to zero on cut inputs.

   That is a benefit only in the sense of "silent → reported": neither baseline could report a cut at all. Inkquisitor
   recorded its read-cap losses in the benchmark but did not add a probe.

Frontier-minus-visited reachability (Agrent's walk, Inflect's layers) appears in two shapes and has one measured
benefit (Agrent's probe), so it does not meet the gate.

**Gate status: not met.** The benefit is shown, but no single contract has passed both fixture suites.

## The `reach` port test (round 2, 13 December 2026)

Run in [Inkquisitor#143](https://github.com/RodnaPamet/Inkquisitor/pull/143). Inflect's `reach.ts` was copied unchanged
from inflect-compliance at `a3772a3` (#6369's merge commit) to `src/lib/reasoning/reach.ts`, recorded in the carve
manifest, and its SHA-256 below a provenance header is pinned by a test. Inflect's own contract tests were ported with
one line changed (the import path). Inkquisitor's witness join was then restated as reach: one call per new fact, two
layers (new fact → `predicate|word` keys → older facts).

| Measured (counted) | Result |
|---|---|
| Inflect's contract tests, run in Inkquisitor | **Pass unchanged** (12 tests: the exhaustive oracle, the cap at exactly cap + 1, determinism, the memoised read) |
| (new, older) pair set, 200 seeded books | **Identical** to `joinWitnessPairs` (which is itself held to the exhaustive enumeration) |
| Pair set, every oversized subject of the 186 benchmark cases (202 subjects, 38,558 facts, 182 new facts) | **657 of 657 pairs identical** |
| reach's `support` against the number of shared words | **Equal on every pair** |
| Story-position exclusion (the clock) | Identical |
| A cut read (cap 3, 200 seeded books) | Never adds a pair, and says `truncated` whenever it misses one |
| Reads | 364 = 2 per new fact (one reach call each) |
| **The witness** | reach keeps **one** witness per node: the first shared word. **111 of the 657 pairs share more than one word, and 124 of their 781 words (16%) are not recoverable from reach's result** |

**What this shows.** reach's contract is expressive enough for Inkquisitor's join: same membership, same counts, honest
cuts. It does not carry the witness Inkquisitor uses. `selectHistory` ranks a pair by the rarity of each of its shared
words, so reach cannot feed the production selector as it stands. reach is also async, while the selector is
synchronous. Restating the join as reach brings Inkquisitor no new benefit: the results are identical, with more code.

**Gate status, revised: met for membership and support, not met for witnesses.** One contract now passes both
repositories' fixture suites for which (new, older) pairs exist and how many links support each. It does not pass for
what the pair rests on.

**What would close the gap** is a contract change in Inflect first: an opt-in `witnesses: 'all'` mode that keeps
every edge into a node, with its own oracle tests, then this port re-run. That is worth doing only if a second user
needs every witness. Inflect's evidence-gap projection does not. Until then, reach stays a copied module (D6), the port
test stays in Inkquisitor as the measurement, and production uses `joinWitnessPairs`.

## Recommendation

- **Keep each implementation local.** Their contracts differ, because each is shaped by its domain: subjects and
  propositions; evidence, controls and requirements; lots and links. Merge the three PRs on their own merits.
- **`reach` has been ported and measured (above).** It matches Inkquisitor's join on membership and support and
  falls short on witnesses. It stays a copied module, recorded in Inkquisitor's carve manifest, which D6 allows. The
  owner decided on 18 December 2026 to keep it that way: no `witnesses: 'all'` mode and no D6 amendment. Reopening it
  needs a second user that needs every witness and a new owner decision.
- **The bounded read is too small to share** (about 20 lines). It is a convention instead, written since 24 December 2026
  as one rule in Inkquisitor's `CLAUDE.md` ("THE BOUNDED READ"): ask for one past the cap, in a deterministic order, and
  name the reason when it cuts. The order is checked in the SQL Prisma sends, not in the source (see the review's
  correction on Prisma 7's implicit ordering). Stating it in Inflect's and Agrent's own files is theirs to do.

## Owner decisions this leaves open

Status after round 4 (17 December 2026) in brackets; round 5 (18 December 2026, the owner's answers) after it.

1. **Inkquisitor:** fix the three baseline defects. [Done in [#141](https://github.com/RodnaPamet/Inkquisitor/pull/141):
   the read keeps the newest 4,000 facts by arrival, each subject is newest-first before halving, and the rule-group
   cut is recorded. The boundary cases lose 0 new facts, down from 3. Their seeded pairs stay lost, because the old
   half is now the one cut, which is the trade the owner chose.]
2. **Inkquisitor:** shadow mode for the selector [built, off:
   [#142](https://github.com/RodnaPamet/Inkquisitor/pull/142), `CONTINUITY_SELECTOR_SHADOW`], and a model-level
   evaluation. [Run on 17 December 2026 (Evals run 50140881012, the deep tier, 45 holdout cases per arm): the typed
   selector shows 32 of 40 seeded pairs and the model flags 25 of them; newest-first shows 10 and the model flags 9.
   Unexpected pairs proposed: 151 against 246 (corrected 24 December 2026: not a difference between the arms; 87 of
   those 95 pairs come from cases where both sent the same facts, and a failed call was recorded as an empty answer;
   prompt continuity-deep.5.3.0, not re-measured on the live 5.3.1). Labelled in
   [#161](https://github.com/RodnaPamet/Inkquisitor/pull/161) by a rubric fixed before the pairs were counted, none
   is a clear false alarm: 29 and 37 are real contradictions the filler planted by construction, the other 122 and
   209 are arguable (cloak colours over time, two markets on one named day), and none is compatible. The arguable
   class is a question about the prompt's threshold, not about selection. Whether to make the selector the live plan
   is open; it stays in shadow until the owner decides.] [Round 5: the owner chose to go live outright, with no
   shadow and no kill switch. Since [#166](https://github.com/RodnaPamet/Inkquisitor/pull/166), merged, the nightly
   check's plan IS the typed selection: `CONTINUITY_SELECTOR_SHADOW` and the shadow comparison are removed, and each run
   records how many witness pairs its plan showed (`metrics.selection.witnessPairsShown`). The prompt, its record and
   the spend caps are unchanged. (Corrected 24 December 2026: this said "Rollback is a revert". Reverting that commit
   conflicts with what was built on it since. The rollback is one argument taken away: `ROADMAP.md`, "Rolling the
   selector back".) What the evidence for going live did not show, and the question it leaves the owner, is the last
   section.]
3. **Inflect:** whether an "evidence gap" is a statement the product makes beside coverage, and which definition of
   "current" it uses. [#6369 merged as an experiment; the product decision is open. The 2,000-edge read's clock, order
   and dropped cut flag are fixed in [#6381](https://github.com/RodnaPamet/inflect-compliance/pull/6381), merged. The
   flag is shown since [#6464](https://github.com/RodnaPamet/inflect-compliance/pull/6464), merged: a banner on the
   Frameworks list, the agent Coverage tab and the ASI report, whose body now says which bound fired (agent rows or
   mapping edges). The mapping walk reports `depthLimited` when its depth bound hid a reportable hop.] [Round 5: the owner decided to
   show it, to admins only. Since [#6495](https://github.com/RodnaPamet/inflect-compliance/pull/6495), merged, the
   framework's Coverage tab carries an evidence-gap panel: controls whose current evidence (the coverage predicate)
   will all have expired in 30 days, each with its witness path, labelled an evidence gap and never coverage. It is
   `admin.view` only, behind a per-workspace switch that is off by default, and it says "not assessed" or shows the cut
   banner rather than an empty list. The cut banner now names the bound that fired (mapping edges, requirements or
   candidate frameworks), one sentence each, also in [#6495](https://github.com/RodnaPamet/inflect-compliance/pull/6495).]
4. **Agrent:** fix the parcel derivation's missing season window
   ([agri-saas#3504](https://github.com/RodnaPamet/agri-saas/issues/3504)). [Fixed from the next harvest on in
   [#3507](https://github.com/RodnaPamet/agri-saas/pull/3507); existing links are append-only and keep the over-match.
   A2 witness paths are built on it in [#3508](https://github.com/RodnaPamet/agri-saas/pull/3508): a harvest recorded
   before the fix is labelled not season-bounded.] Also settle the advice-evaluation premises
   ([agri-saas#3505](https://github.com/RodnaPamet/agri-saas/issues/3505)). [Routed through the advisor in
   [#3509](https://github.com/RodnaPamet/agri-saas/pull/3509), behind `ai.advisor-routing`, off until the owner flips
   it after merging. One deviation from the plan: the route uses `askAdvisor`, which wraps the knowledge base's own
   answer plus the intent check, the safe fallback and the disclaimer, not `askAgronomyAdvisor`, which refuses any
   dosage question that names no product. A recall@k over the corpus is built in
   [#3538](https://github.com/RodnaPamet/agri-saas/pull/3538), merged, with 44 Bulgarian questions labelled as drafts
   for the owner's review. Without embeddings, recall@1, @3 and @5 are all 0: the keyword branch matches the whole
   question as a substring, so it answers no natural question. The hybrid figure is not measured; it needs an
   embedding backend.] The A3 trace evidence page, a linkable read-only view of a lot's trace with its partial-evidence
   labels, is [#3541](https://github.com/RodnaPamet/agri-saas/pull/3541), merged. [Round 5, 18 December 2026:
   `ai.advisor-routing` is on for everyone in production. The 44 labels were reviewed with the owner and accepted as
   written ([#3552](https://github.com/RodnaPamet/agri-saas/pull/3552)). The keyword branch is tokenised
   ([#3559](https://github.com/RodnaPamet/agri-saas/pull/3559)): content words, a five-letter prefix, ranked by match
   count. Keyword-only recall@1/3/5 went from 0.000 / 0.000 / 0.000 to 0.659 / 0.955 / 1.000; the prefix length was
   chosen on these same questions, so the holdout still has to check it. Production turned out to hold no knowledge
   chunks and no embedding backend, so the knowledge base retrieved nothing; it is now seeded keyword-only (44
   passages, [#3555](https://github.com/RodnaPamet/agri-saas/pull/3555)), and the suite run in the production app
   container reads the same 0.659 / 0.955 / 1.000 ([#3570](https://github.com/RodnaPamet/agri-saas/pull/3570)). The
   hybrid figure is still unmeasured: it needs an embedder, and every production question meanwhile pays a failed
   embedding call before the keyword branch answers.]
5. **Cross-repo:** [The port has been run (above). The gate stands: met for membership and support, not met for
   witnesses.] Whether to extend `reach` with every witness, and whether D6 allows a package. [Round 5: decided, no. The owner
   chose on 18 December 2026 to keep copied modules: no every-witness mode, no D6 amendment, no shared package.]

## Status, 24 December 2026

What happened after round 5, in one place. The figures are each repository's own; its roadmap is the source.

- **Agrent, retrieval (A4), done.** Two sentences above are out of date. The failed embedding call is gone
  ([#3577](https://github.com/RodnaPamet/agri-saas/pull/3577)): with no embedder configured, the question goes straight
  to the keyword branch. And the hybrid figure is measured: with the self-hosted embedder, recall@1/3/5 is
  0.864 / 1.000 / 1.000 on the 44 questions and 0.800 / 1.000 / 1.000 on an 80-question holdout, against 0.659 / 0.955 /
  1.000 and 0.675 / 0.875 / 0.988 for keywords alone. It has run in production since 21 December
  ([#3734](https://github.com/RodnaPamet/agri-saas/pull/3734)). The holdout also checked the five-letter prefix; the
  owner kept it. Graded answers did not improve with vectors beyond the variation between runs.
- **Agrent, release (A5), done** ([#3825](https://github.com/RodnaPamet/agri-saas/pull/3825)): the trace and the vectors
  each have a switch of their own. The advisor's was retired by the owner on 24 December 2026: its safety layer is permanent
  ([#3919](https://github.com/RodnaPamet/agri-saas/pull/3919)). The vectors were released on recall, by the owner's decision; the
  original answer-quality gate was not met.
- **Inflect, invoice evidence chain (F5):** both gates are built, for finance reviewers only: the entries handed off or
  linked with a step missing, and, since the second, those in flight whose revision no longer reconciles.
- **Inflect, depth bound:** the two reports that carry the marker have pages, and say so when the walk stopped at its
  bound: a requirement's Traceability sheet and "Compare with another framework".
- **Inkquisitor, I2:** similarity ranking was measured as a benchmark arm, and built into the nightly check on 1 January 2027. By the plan's own
  rule it is **not promoted**: on the development books it recovers no pair more than plain word overlap (0 of 30, which
  already shows them all). On the fresh holdout, run once on 31 December, it shows 47 of 60 older pairs against 36 for the live
  selector, and leaves out twice as many of the recent facts newest-first would send. On 31 December the owner
  asked for one more test: a new unseen set, then one paid run of at most $15. The arm is adopted only if the model finds clearly more contradictions
  (the 95% interval of the paired difference is above zero), it loses at most 1 more recent pair in 30 than the live selector, and it
  raises no more false alarms ([ROADMAP.md](ROADMAP.md), "The next test of search by meaning"). **That rule is met.**
  In the one paid run, on 1 January 2027 ($1.73), over entries with few new facts, the model found 33 of 36 contradictions from its calls and 26 from the live selector's (+0.19, 95% interval
  0.08 to 0.33); it keeps 24 of 30 recent pairs, as the live selector does; neither raised a false alarm. Part of the gain comes with any order that is not newest-first (shuffled similarities show 27 to 31 of the 36). It is built, and takes effect on a host once that release is
  deployed there ("The paid run", "Search by meaning in the nightly check").
- **Inkquisitor, the FRESH run:** the owner approved it on 31 December: once, at most $17.50, published whatever it shows. How its result is
  read was written before the run. It was made that day, 101 calls for $2.09. The check found 24 of 40 seeded contradictions with the typed selector and 10
  with newest-first: +0.35 (95% interval 0.15 to 0.55), the most the run could show. It found every pair it was shown. The other 16 were never sent, and four of
  them are recent pairs that it did find in newest-first's calls. No clear false alarm in either. The pairs are invented and blunt, and each call was asked once
  ([ROADMAP.md](ROADMAP.md), "The result").
- **Inkquisitor, I4.H:** the explanation can be dismissed, and names each fact's source.
- **A review of all three** on 24 December found about 95 separate defects, several of them claims that were not true.
  Inkquisitor's are repaired and merged, except what waits for a measurement or a model run; they are listed in
  [ROADMAP.md](ROADMAP.md), "Review and hardening". The other two repositories record their own.
- **An audit of the original plan** the same day found steps never done, and requirements replaced without the owner being
  asked. Inkquisitor's are in [ROADMAP.md](ROADMAP.md), "What was replaced, and who agreed" and "Where it stands".

None of it moves the library gate: no operation gained a second user that needs a shared contract.

## A question for the owner: the selector stays live? (24 December 2026, answered 31 December)

> **Answer (31 December 2026): (a).** The typed selector stays live, with no switch. The rollback stays a one-line release. The four
> weaknesses below stand as written; the answer does not remove them. The FRESH run, made that day, put pairs of the fresh holdout to
> the model: it found 24 of 40 with this selector and 10 with newest-first. It changes nothing live by itself.

On 18 December the owner chose to make the typed selector the live plan outright, with no shadow period and no switch.
The figures shown then were 44 of 60 seeded pairs against none for newest-first, and 25 of 40 contradictions found by
the model against 9. The reviews since then have made that evidence weaker in four ways, and the owner had not been asked again:

1. **Every case had one new fact in its entry.** With sixteen or more the selector then lost new facts, in production,
   and said nothing. That is fixed, and measured with up to 150 new facts (`ROADMAP.md`, "Many new facts").
2. **"151 unexpected pairs against 246" was noise.** It was read as fewer false alarms. It is one model's variation from
   one run to the next, and no difference between the arms was shown. (Since 25 December: on 60 invented entries with nothing
   to find, neither raised a false flag. That is one run on one kind of entry; `ROADMAP.md`, "The run over 60 clean cases".)
3. **No simpler method was in the comparison the owner saw.** On the fresh holdout the typed selector shows 36 of the 60 older
   pairs, plain word overlap 25 (a lead that is not certain) and newest-first none. It also loses seven of 30 recent pairs
   that newest-first keeps. (Since 31 December: filling the rest of the call by similarity shows 47. That is
   a benchmark figure. Since 1 January 2027 a model has been put to that way of filling a call, on a third set: `ROADMAP.md`, "The paid run".)
4. **There is no reading from a real book.** Nothing says how often an entry has more facts than one check holds. The report
   that would say it is built (`npm run continuity:report`, counts only) and has nothing to read before books are live.

What has not weakened: the selector sends no more calls and no more facts, costs the same, and changes neither the bible
nor the manuscript; and it can be taken away in the middle of a pass without skipping an entry or paying for one twice
(tested against PostgreSQL).

**The question.** (a) Stay live as it is, with the rollback a one-line release. (b) Stay live behind a switch the operator
can turn off without a release. (c) Go back to newest-first until the report has read real books.
**Recommended: (a).** The one part that was unsafe is fixed, and going back would show fewer contradictions today.
**Answered:** (a), on 31 December 2026. Nothing was changed while waiting for it, and nothing is changed by it.
