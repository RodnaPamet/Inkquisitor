# Shared reasoning library — decision after the first experiments (13 December 2026)

> **Updated 13 December 2026 (round 2):** the `reach` port test has been run; its result is the section "The `reach`
> port test" below, and the gate status is revised there. The decision stands.

**Decision: do not build a shared RodnaPamet library yet.** Two operation families have shown a measured benefit in
two repositories each, but the two implementations of each family have different contracts, so nothing has yet
"passed both fixture suites unchanged". Each operation is under 200 lines, and decision D6 favours copying them.
The next step that could change this is named at the end.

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

- **Keep each implementation local.** They are small and shaped by their domain: subjects and propositions; evidence,
  controls and requirements; lots and links. Merge the three PRs on their own merits.
- **`reach` has been ported and measured (above).** It matches Inkquisitor's join on membership and support and
  falls short on witnesses. It stays a copied module, recorded in Inkquisitor's carve manifest, which D6 allows. A
  package needs both a second user that needs every witness and an owner amendment to D6.
- **The bounded read is too small to share** (about 20 lines). Write it down as a convention instead: one past the cap,
  a deterministic order, a named reason. The check should read the generated SQL, not the source (see the review's
  correction on Prisma 7's implicit ordering).

## Owner decisions this leaves open

Status after round 4 (17 December 2026) in brackets.

1. **Inkquisitor:** fix the three baseline defects. [Done in [#141](https://github.com/RodnaPamet/Inkquisitor/pull/141):
   the read keeps the newest 4,000 facts by arrival, each subject is newest-first before halving, and the rule-group
   cut is recorded. The boundary cases lose 0 new facts, down from 3. Their seeded pairs stay lost, because the old
   half is now the one cut, which is the trade the owner chose.]
2. **Inkquisitor:** shadow mode for the selector [built, off:
   [#142](https://github.com/RodnaPamet/Inkquisitor/pull/142), `CONTINUITY_SELECTOR_SHADOW`], and a model-level
   evaluation. [Run on 17 December 2026 (Evals run 50140881012, the deep tier, 45 holdout cases per arm): the typed
   selector shows 32 of 40 seeded pairs and the model flags 25 of them; newest-first shows 10 and the model flags 9.
   Unexpected pairs proposed: 151 against 246. Labelled in
   [#161](https://github.com/RodnaPamet/Inkquisitor/pull/161) by a rubric fixed before the pairs were counted, none
   is a clear false alarm: 29 and 37 are real contradictions the filler planted by construction, the other 122 and
   209 are arguable (cloak colours over time, two markets on one named day), and none is compatible. The arguable
   class is a question about the prompt's threshold, not about selection. Whether to make the selector the live plan
   is open; it stays in shadow until the owner decides.]
3. **Inflect:** whether an "evidence gap" is a statement the product makes beside coverage, and which definition of
   "current" it uses. [#6369 merged as an experiment; the product decision is open. The 2,000-edge read's clock, order
   and dropped cut flag are fixed in [#6381](https://github.com/RodnaPamet/inflect-compliance/pull/6381), merged. The
   flag is shown since [#6464](https://github.com/RodnaPamet/inflect-compliance/pull/6464), merged: a banner on the
   Frameworks list, the agent Coverage tab and the ASI report, whose body now says which bound fired (agent rows or
   mapping edges). The mapping walk reports `depthLimited` when its depth bound hid a reportable hop.]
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
   labels, is [#3541](https://github.com/RodnaPamet/agri-saas/pull/3541), merged.
5. **Cross-repo:** [The port has been run (above). The gate stands: met for membership and support, not met for
   witnesses.] Whether to extend `reach` with every witness, and whether D6 allows a package. [Open; no second user
   needs it yet.]
