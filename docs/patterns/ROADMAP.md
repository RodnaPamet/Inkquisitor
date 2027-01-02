# Story patterns: dissection and recombination — the build specification

*Written 2026-12-27. Status: 8.0 built; 8.1 built, its real-model evaluation records landed (the second paid run's, re-graded under D104); 8.2 built (its code 2026-12-31), and both catalogue readings made by a real model on 2027-01-02 (the Divine Comedy, Evals run 53269106897: 100 cantos read, 158 occurrences; the Odyssey, Evals run 53270532032: 24 books read, 327 occurrences), waiting for the owner's review before anything mounts; 8.3 built (2027-01-02: the readers, the plans and their check, the Patterns tab); 8.4 being built (2027-01-02: 8.4a, the proposals and their accept path; 8.4b, the PATTERNS question generator with its plan and step sessions and the downgrade pause), its ghosts and list (8.4c) and 8.5 onward planned. This is Phase 8 of the product roadmap.*

[`docs/ROADMAP.md`](../ROADMAP.md) holds Phase 8's summary, its decisions (D51–D67 and D88–D112, section 2; D68–D87 between them are the desktop and game work's), its hazards (5–12, section 1.3) and its place in the sequence (section 5). This file holds what a build session needs beyond that: the full prompt for each subphase, the design, and why the phase sits where it does. Give a session the prompt for its subphase from here, with the roadmap's rules (section 3). Where this file and the roadmap disagree, the roadmap's decisions win and this file is the bug.

## The feature

The owner's request (27 December 2026): dissect works of fiction and non-fiction into their building-block patterns, store them so they can be reused, and recombine them across stories into a new one; start with Dante's *Divine Comedy* and Homer's *Odyssey*; use TensorLogic (Pedro Domingos, *Tensor Logic: The Language of AI*, arXiv:2510.12269).

In one paragraph: a closed vocabulary of roles, moves, ties and constraints, written by us. A deterministic TypeScript engine that takes Tensor Logic's tensor equations as its specification and its test oracle. A built-in catalogue dissected offline from public-domain translations of the two works, reviewed by the owner and shipped as hash-pinned data. A private workspace library of the author's own works. Recombination plans that lay patterns over a book and turn their gaps into structural proposals and questions the author accepts one by one. The model only proposes occurrences, each citing its text; the engine decides what holds, and never reports an absence it cannot prove. No manuscript prose is ever written (D3).

## How this plan was made

A research, design and review workflow on 27 December 2026. Four researchers read the sources: TensorLogic; prior art on narrative and argument structure and its licensing; the two works, their public-domain translations and where to fetch them; and this codebase. An architect drafted the phase, three reviewers attacked it (the product's rules; TensorLogic's soundness; licensing and completeness), and the architect revised it, recording the findings it rejected and why. The research reports are kept beside this file in [`research/`](research/), as a dated record that is not maintained.

What could not be verified then: arxiv.org was unreachable from the research session, so the paper's text was read through search extracts, Domingos's slides and secondary write-ups, each claim tagged by its source in [`research/tensorlogic.md`](research/tensorlogic.md). 8.0 therefore begins by mapping every mechanic the engine builds to the paper's own sentence, or marking it as ours.

## The owner's decisions (27 to 29 December 2026)

The owner answered twelve of the seventeen decisions on 27 December 2026, and confirmed three more (D62, D64, D65) the same day as 8.0 started, choosing the recommended option each time. On 28 December 2026, as 8.1 started, the owner decided eight more (D88–D95), during 8.1's review four more (D96–D99, of which D99 amends D91), and after 8.1's first paid run three more (D100–D102, of which D101 amends D91), again choosing the recommended option each time. On 29 December 2026, after the second paid run, the owner decided two more: D103, the recommended option, and D104; as that fix was reviewed the same day, two more: D105 and D106; and, as main's game work was merged into 8.1's branch, one more: D107. The decision rows in `docs/ROADMAP.md` record them. In short:

| # | Decided |
|---|---|
| D51 | A new Phase 8, built now and dark; released only after 8.H, 7.H items 1 and 12 (the penetration test and counsel's launch trademark sign-off) and counsel's sign-off of the pattern wording. Its wording lives in files of its own, which counsel signs off separately. The old Phase 8 becomes Phase 9 |
| D52 | TensorLogic as an in-house TypeScript engine: the tensor equations are the specification and the oracle; exact matching; no learning, no library, no sidecar |
| D53 | Longfellow's *Divine Comedy* and Butler's *Odyssey* in its 1922 edition, from GitHub mirrors with every Project Gutenberg mark stripped; Butler's 1900 edition the fallback if counsel is not satisfied |
| D54 | The owner reviews the catalogue's evidence (about 200 occurrences) on an operator-only page; only reviewed occurrences ship |
| D55 | Code-made structural proposals with no sentences, the author typing every name, plus pattern interviews for the content; rules 1 and 2 are amended to say so |
| D56 | Graded substitution is built, as labelled suggestions only |
| D57 | A workspace dissects the author's own works and works whose author and translator died more than 70 years ago |
| D58 | The catalogue on every plan; plans and proposals on Author and Pro; dissection on Pro, within 50 % of the month's ceiling |
| D60 | Non-fiction: the expository vocabulary, dissection and findings; recombination into a non-fiction book waits for Phase 9 |
| D61 | The further framework names are refused, and the borderline ones go to counsel |
| D62 | The owner reviews each named table; while a table the catalogue or a plan uses is unreviewed, production refuses to mount the catalogue or propose from the plan (8.0 binds a review to the rows reviewed, `reviewedHash`) |
| D64 | Every order constraint is tagged TELLING or STORY, each checked against its own order |
| D65 | The `PATTERNS` switch, allowed in production only once `PATTERNS_RELEASED` flips in 8.H, or on loopback builds |
| D66 | A keyed shingle filter per own work keeps it out of web search |
| D67 | The three paid Evals runs are approved as a total before 8.1; the vocabulary is frozen after 8.1 |
| D88 | Phase 8's paid Evals runs spend up to $100 in all: 8.1 one dispatch of at most about $23, plus one re-run if a record misses its bar; 8.2 two of at most about $20 each; 8.7 from what is left |
| D89 | A slot takes exactly the kinds its move accepts, everywhere; one switch point, `SLOT_KIND_RULE = 'ACCEPTS'`; the role-kinds table stays 8.3's rule for binding book elements |
| D90 | Every entity an occurrence binds is named in the unit, by its name or a reviewed alias, except the work's first-person narrator, which code marks |
| D91 | A case is graded on what code keeps. DISSECT: 95 % and every adversarial case, which D101 lowers to 85 %. ABSTRACT: at set level, 80 % of the seeded patterns recovered and 80 % of the kept rules related to a seed, and every adversarial case; D99 amends the precision term |
| D92 | `evaluation-record.json` and `gold-answers.json` under `src/lib/patterns/**/evals/` are exempt from D53's strings rule only; a gloss citing a book and line is refused (LINE_CITATION) |
| D93 | AS_NAMED: in a gloss, a match is exempt where the occurrence's own stored quote holds the same words; an ordinary English phrase that coincides with a stage or translator label counts only when written as a name (Title Case or quoted); every other match (a framework name, a distinctive stage name, an index number) is refused however it is written, the quote alone exempting it (D107 reads one framework name, Machinations, as an ordinary phrase is read); labels and definitions always strictly; counsel is asked (the pattern brief's question 5) |
| D94 | Harmon's eight single-word steps are not refused, and are listed in `NOT_REFUSED` with the reason |
| D95 | Contrapasso, type-scene and ring composition are credited; katabasis, nekyia, nostos, xenia and frame tale are recorded as terms no scholar coined, naming the studies where each is used |
| D96 | The abstraction prompt's injection cases stay out of the nightly red-team (no request carries their attack, so the $2 a night is spent where one can reach the model); the unit and integration suites run them |
| D97 | The AI-use record's two pattern labels move into `messages/patterns/en.json`, the pattern wording counsel reviews, when 8.2 creates it; until then they stay in `src/lib/ai-use/record.ts`, which no author sees before 8.5b |
| D98 | The pattern quote locator stays strict about Arabic harakat and Hebrew niqqud: a quote that drops or adds vowel points is not found, never matched wrongly |
| D99 | Amends D91's precision: for each seed only its best-matching kept rule is precise; every other kept rule related to the same seed is imprecise, as a rule hitting a decoy and a rule related to no seed are. Recovery and the bars are unchanged. How a best match is ranked beyond a RECOVERED rule first (MORE_SPECIFIC above MORE_GENERAL, no decoy-hitting rule, the tie-break) is the implementation's choice, recorded in docs/ROADMAP.md |
| D100 | A gloss is grounded in the passage its call read, with the bound figures' names and reviewed aliases and the move's label, not in the quoted span alone; a capitalised name in it must be one the passage or the bound names give; invented content and names stay refused where the lexical checks can see them, and polarity and the label refusals stay on the stored quote. As implemented: through the passage's story text alone (an order to the reader and a note opening with a listed label ground nothing), near the quote (its sentences and the nearest on each side), anchored on the quote by a shared content word, a capitalised name checked against the whole passage. The checks are lexical, so the right words in the wrong roles, a note in a spelling the filter does not list, a gloss of a nearby event sharing a word with its quote, and a short invented clause or a lower-case invented name in an otherwise grounded gloss are kept; a person reviews every reading (rule 1) |
| D101 | Amends D91's DISSECT bar: 85 % of the cases (30 of 35), every adversarial case still required, as research's bar |
| D102 | After the first paid run: the readings it found that are also right are accepted as also correct (pd-13 Doyle names himself to the miners, pd-17 Ros's AUTHORITY over Kell, pd-24 Agathe guiding Petra), every plainly shown move staying required; adv-06 is split, the asker-is-not-the-dupe judgement moving to the reading case pa-15; both prompts are sharpened on the misses; and the run is repeated once (about $6.53). Done: the re-run (`evals-run:52411372083`, about $6.54) kept 29 of the 35 reading cases, adv-03 failing; the abstraction passed (20 of 21 seeds recovered, 20 of 20 kept rules precise) |
| D103 | The second run's reading answers are re-graded under a fix of the grounding check's irregular verbs (a present-tense gloss of a past-tense passage, "shakes" for "shook", could be refused NOT_GROUNDED) and its records land, with no new spend. The owner's caveat: the fix comes after the result and lands exactly at the bar, and the first run agreeing is the evidence. Run 2 then passes 30 of 35 with every adversarial case; run 1's answers re-grade to 30 too (28 without; the fold moves its pd-09 and pd-18), graded against the set as D102 corrected it (run 1's own record reads SET_CHANGED) |
| D104 | The fix is in the grounding check every model feature shares (`groundSentence` and `polarityKept`), never in a stored key, and every committed record it judges is re-graded in the same pull request: only the pattern reading's verdict and the gold report's figures moved |
| D105 | Where grounding is asked with no polarity check (an interview recommendation on stored values or answers, a bible fact's thread title), the owner's rule is that the fold let no new flipped negation through and change nothing else for regular verbs, issue #102's scope untouched. As implemented (`polarityFlippedByFold`), sentence by sentence: one grounded only through the fold (`groundedOnlyThroughFold`, refused UNGROUNDED before it) is held to the whole of `polarityKept`; any other is held on the words met through the fold, by a per-word rule (such a word flipped against every source clause holding it) in union with the best-match rule, and `polarityKept` applies the same per-word rule for every validator. A regular verb's flip in a sentence grounded without the fold passes as before; stricter than before for irregular verbs alone (a flip the other words carried past 70 %, a same-form flip another clause meets through the fold); a double negation's faithful paraphrase, newly grounded, is refused for its polarity rather than as ungrounded. Not met in one case found: a regular verb flipped in a source clause its clause does not best match, in a sentence grounded only through the fold, is kept where before it was refused UNGROUNDED. No record moved |
| D106 | The reading's ANCHORED check compares folded stems, the names and the filler set aside unfolded first, so a gloss in another tense of the quote's irregular verb is anchored, and so, by the owner's choice, is one meeting its quote only through a collision grounding accepts ("He feels the cold." on "the felt cloak", held by a test), which must still be grounded in the window around its quote; re-graded, no record moved |
| D107 | Of the eight game framework names merged from main into the pattern copy of the launch's list, the one that is also an ordinary English word, Machinations, counts in a gloss only when written as a name (quoted or capitalised), as D93 reads an ordinary phrase, and in a label or a definition however written. The other seven are not plain words: two coinages (Octalysis, Ludii), a set of initials and a surname whose other arms are lists of labels (MDA, Bartle), a set of labels refused only four together (the eight kinds of fun) and two fixed phrases (A Book of Lenses, Quantic Foundry); they, and every earlier name, count as the launch's list holds them. The test holding the copy equal to the launch's list allows exactly that one `ordinary` flag; the launch's own scan of our wording is unchanged. No record moved |
| D108 | Never worse than before, in every validator: a sentence grounded without the fold is judged as the check before the fold judged it, plus its best-matching clause with verbs folded; one only the fold grounds is held strictly (the per-word and the sentence rules); a flip in a losing source clause passes, as before. `polarityKept` is the AND of the unfolded and the folded best match and, for a sentence only the fold grounds, the strict hold. One flip the fold lets through is accepted (a sentence only the fold grounds whose every word another source sentence holds on its side). No record moved |
| D109 | The reading holds a gloss sentence only the fold grounds in its window to the window's negations too (`windowPolarityChanged`), refused POLARITY_CHANGED; the reading stays 30 of 35, and the gold report loses one faithful Dante reading (kept 78 to 77) |
| D110 | The Bartle entry of the launch's list and the pattern copy gains a closing boundary: the surname and its possessives are refused, Bartlett, Bartleby, Bartlemas and Bartlesville are not; MDA unchanged. No record moved |
| D111 | The catalogue reading uses the alias and figure tables only once the owner has reviewed both; a model run of `npm run patterns:dissect` is refused while either is unreviewed or stale ("review first, then run") |
| D112 | The mount gate asks the alias and figure tables only (ties are not mounted; `tie-relation-type` rejoins with them); coverage is per unit (NOT_FOUND over a wholly covered work, NOT_FOUND_IN_REVIEWED when not found over the covered units alone, UNKNOWN when none is covered); a witnessless pattern refuses the whole catalogue; citations keep the review page's form |

D63 (CHAIN and OVERLAY first) was decided on 2027-01-02 by the owner, as written, when 8.3 started.

D59 (code words the PATTERNS questions) was decided on 2027-01-02 by the owner, as written, when 8.4 started: the questions never quote a catalogue work or name its figures, and model wording is a later decision, with its own evaluated prompt.

## Where it sits in the roadmap

Phase 8 sits between Phase 7 (SaaS launch) and the after-launch list, which became Phase 9; "Phase 8" was named nowhere else in the repository, so the renumbering moved nothing else. Phase 9's non-fiction bullet now points at 8.7. Section 1.2 gained a table of prior art studied with nothing taken, and section 5 the phase's row.

Why a new numbered phase, and what that asks of rule 8:
- The roadmap is not complete. Launch still waits on 7.H item 1 (the external penetration test, which the checklist says is "of staging"; no staging exists), on item 12 (counsel's trademark sign-off), and on the owner's and vendors' records. 7.H's code is built, but its gate is not closed.
- Rule 8 says "each phase ends with a hardening subphase that must close before the next phase starts". So starting Phase 8 now is an interpretation of rule 8, and the owner has to make it. D51 states it: Phase 8 may be BUILT while 7.H items 1 and 12 are open. It may not be RELEASED (`PATTERNS_RELEASED`, D65) until they have closed and 8.H has closed.
- Every dependency is built: 4.0's readers and chunker, 3.x's plot board and ghosts, 4.4's generators, 6.H-a's framework-name scan and 7.1's plan features.

Why dark, and what "dark" does not buy:
- The work is built behind the `PATTERNS` switch (D65). It is on outside production and on loopback production builds (E2E, DAST). It is refused in real production until `PATTERNS_RELEASED` flips in 8.H.
- Being dark does not, by itself, keep the work off the launch path:
  - The trademark gate diffs every reviewed path changed since counsel's sign-off commit (`trademarkSignOffCommit`, then the diff from that commit over `TRADEMARK_REVIEWED_PATHS`, which includes all of `messages` and `docs/user`).
  - The `real-model-records` gate fails while any `GATE_REPORTS` entry refuses.
  - The help-site test publishes every `docs/user` page.
- So D51's recommended option keeps the pattern wording in files of its own (`PATTERN_REVIEWED_PATHS`). Those files are excluded from the launch's trademark diff, and counsel signs them off separately; the release commit must stand on that sign-off.
- The pattern pages are EXEMPT in the help-site test until 8.H publishes their guide.
- Every pattern prompt lands with its real-model record in its own pull request (D67).
- Two changes are shared with the launch's review: D61's names in `FRAMEWORK_NAMES`, and the pattern files added to the framework-name scan's population (`tests/unit/framework-names.test.ts`). Both are reviewed paths; they merge in 8.0, before counsel's launch sign-off, or wait for a re-review. The help guide is in `PATTERN_REVIEWED_PATHS`, so publishing it in 8.H does not reopen the launch's review.

The placement, this reading of rule 8 and the review coupling are D51.

## The design

### The shape

The feature has four layers. Each one is held by mechanisms the product already has; only the engine is new.

1. A closed vocabulary, written by us, plus the reviewed tables of D62.
2. A pure, deterministic engine that takes Tensor Logic's semantics as its specification.
3. Content in two homes:
   - a built-in catalogue, committed as reviewed, hash-pinned data;
   - a workspace library, kept in tables.
4. Recombination plans over a book, whose output is proposals and questions, never text.

### Vocabulary and the reviewed tables

The vocabulary (`src/lib/patterns/vocabulary.ts`) defines:
- role kinds, which bind the bible's existing kinds: CHARACTER, FACTION, SETTING, OBJECT, WORLD_RULE and TIMELINE_EVENT;
- about forty move codes, each with one to four named slots and a recorded provenance;
- tie codes;
- constraint kinds, with every order constraint tagged TELLING or STORY (D64).

The vocabulary is frozen once 8.1's real-model records exist, because it sits in the prompts' static template and moves their content hashes (D67).

The reviewed tables are a closed population (D62):
- role kinds, move to beat function, tie to relation type, and role fields (8.0);
- aliases and figures (8.2);
- move to thread (8.4);
- substitutions (8.6).

Each table has provenance and empty reviewer fields. That answers the earlier review's C3: "exact" is only as good as a named, reviewed relation.

### The engine

**Specification.** Domingos's tensor equations, H = step(Σ of the product of the body atoms). This is held by `evaluateReference`, an exhaustive einsum over small domains that serves as the oracle in every property test. It has:
- stratified negation as 1 − R, with NOT and NOT_BETWEEN compiled to auxiliary heads in lower strata;
- recursion over Boolean heads only, to a fixpoint, and transitive closure as a built-in;
- BEFORE, AFTER, DISTINCT, SAME and INSIDE as built-in comparisons over dense ranks, never enumerated.

**Input shape.** Occurrences are reified: `Occ[o,code]`, one `Arg_<slot>[o,e]` per slot, `Pos`, `Unit`, ties and frames. So every input relation has arity at most 2, optional slots are absent rows, and a witness names the occurrence row and through it the quote. A book is read into the same shape: elements, relations, beat ranks, scene ranks, bindings and realized steps.

**Evaluation strategy.**
- Early projection: a variable is eliminated as soon as no remaining atom needs it, which is the point of an einsum contraction order.
- Semi-join reduction for α-acyclic bodies: linear in input plus output for a free-connex body; any other acyclic body (the paper's Aunt rule, say) is bounded by its intermediate rows, which the join-row cap bounds, and a cut reads UNKNOWN.
- Sort-merge joins over Int32Array columns.
- A backtracking first-witness search.

Fully materialised hash joins are not used. The catalogue is skewed: Dante or Odysseus fills a slot of most occurrences, so a three-step join would multiply out past any cap before its order filter ran.

**Truth values.** Inputs are CLOSED (the author's own acts) or EXTRACTED (a dissection's, carrying coverage). The answers are:
- TRUE, with a witness;
- FALSE, only over closed data;
- NOT_FOUND, for an absence over complete coverage;
- UNKNOWN, for truncation, an uncovered unit, or negation over a truncated stratum.

This is what keeps negation honest. Under a cut, 1 − R would otherwise turn a missing tuple into a false presence. And a dissection is never a closed world (hazard 12). Truncation is marked per head.

**Witnesses and support.**
- The witness is the lexicographically least binding, kept as a running minimum so the join order cannot change it.
- For a recursive head, the witness is recorded in the round where the tuple is first derived, from tuples of earlier rounds, so every witness is a finite proof tree.
- Witnesses are stored by stable keys.
- Support is a saturating integer, and recursive heads have none.

**Bounds and determinism.**
- Every read is one past its cap.
- There are job caps, and request caps at a tenth of them.
- A work unit is one index probe or one emitted tuple.
- The bytes of the typed arrays are counted, against 16 MiB on the request path.
- `evaluateYielding` gives the event loop back as it runs.
- The Boolean path is all integer, and no transcendental function decides anything.
- `TENSOR_LOGIC_VERSION` is pinned to the engine's import-closure hash.

**Beside reach.** `src/lib/reasoning/reach.ts` and the continuity selector are untouched. Where the engine's programs are chains, it must pass reach's ported contract tests, and `docs/reasoning/ROADMAP.md` gains a cross-link.

**Where the engine runs.**
- On the request path it runs only for a plan's check. That is bound evaluation: every variable is bound by the author's own acts, so it searches nothing. It runs under a per-process slot of 2.
- Cross-work sharing in the catalogue is computed at build.
- Library matches are computed in the worker and stored.
- Its allocations live inside the web's stated V8 heap, which the web-memory budget already counts.

**Alternatives considered.**
- tfjs: its einsum takes at most two inputs and no repeated axes.
- The community libraries: all alpha, none JavaScript.
- A Python sidecar: a new image, more Mac Mini memory and new CI gates, and only worth it for learning, which is not built.
- SQL recursive CTEs over the library tables: these would give two evaluators of one semantics. Matching runs in the worker with stored results instead.
- A plain backtracking matcher with no formalism: that is the evaluation strategy. The formalism is its specification and its oracle.

**The paper.** Before any engine code, `docs/tensor-logic.md` maps every mechanic to the paper's text, or marks it as ours. Neither the research nor this review could reach arxiv.org.

### Dissection

**DISSECT** runs once per unit, on the balanced tier. The unit's text is fenced and guard-scanned. The entity block is chosen by relevance (names and aliases found in the unit first), and entity identity is resolved by code. Validation refuses:
- a quote not found;
- a quote over 300 characters;
- an illegal slot or kind;
- an entity not named (the work's first-person narrator excepted, marked by code: D90);
- an ungrounded or polarity-flipped gloss, or one that cites a book and line (D92);
- a copied instruction, a disclosed prompt or an invented name;
- a refused framework label (D61). In a gloss (D93) a match the occurrence's own quote also holds is exempt, and an ordinary English phrase that coincides with a stage or translator label counts only where it is written as a name; every other match is refused however it is written.
D14 flags apply.

**ABSTRACT** runs on the deep tier, over windows of at most 400 occurrence code lines (codes and tags only). Every proposed rule is:
- verified over the whole work at T = 0;
- held to a generality floor;
- minimised to its core and canonicalised. Past the canonicalisation bound it is NOT_CANONICALISED, and both rules are kept.

**Budgets and evaluation.** Per-call budgets are enforced before the call. The D11 bar is graded on original works only, and on what code keeps (D91). The two works' gold cases are a report beside it, because the catalogue is dissected from those same texts. The abstraction set is graded by containment both ways, and by precision against decoys and against extra variants of a seed, at set level (D91, D99). Each prompt's pull request carries its real-model record from a paid Evals dispatch: `startup-record-gates.test.ts` requires it, and so does D67.

### The catalogue

**Texts.** The two public-domain texts are stripped by a per-file specification: #1004 is old-format, #1727 modern. Verse keeps its lines. Their provenance lives in an internal document outside the image. A strip test runs over every file under the catalogue directory, `messages/` and `docs/user/`.

**Review.** The operator reviews on a page that is off in production, and verdicts are keyed on each occurrence's content hash.

**Patterns** are hand-written, with positive atoms. Evidence, cross-work sharing and coverage are computed at build. The mount gate checks the record as pinned, never the live prompt's gate, so a later prompt edit cannot unmount a read-only, model-free page.

### Storage and isolation

**The catalogue** has no table, apart from the operator's review rows.

**Plans** live in `prisma/schema/patterns.prisma`:
- workspace-scoped, FORCE RLS, `book_scope`;
- composed into codes held in the plan's own rows, so a check needs no pattern row and no catalogue text;
- every state is a TEXT code under a CHECK;
- REALIZED is derived rather than stored, so no CHECK requires a SET NULL column;
- a trigger bumps the plan's version on every change, a cascade included.

**The library**:
- carries a RESTRICTIVE full-member policy on every table, keyed on `app_book_scope_actor()`, so no collaborator can read or write it;
- a plan that pins a library pattern shows a collaborator its codes, with the label withheld;
- share links show nothing of plans, patterns or occurrences.

**Only two enum values are added**, `BibleVersionSource.PATTERN` and `QuestionGenerator.PATTERNS`, each shipped in two deploys (8.3, then 8.4). The long job `pattern-work` also ships in two (8.5a, then 8.5b).

**Encryption** follows Inkquisitor's per-model manifest: a field is encrypted only on the model that lists it (`encryption-middleware.ts`). Column names need not be unique across models.

### Recombination

**Pinning and composition.** The author pins patterns into a plan for one book (or a new one), joins them with CHAIN or OVERLAY, and binds the unified roles. Composition is a conjunction. Satisfiability is decided by the canonical-instance test, and each refusal carries its witness.

**The check** runs on every read, is never stored, and is bound evaluation over closed data:
- STORY constraints are checked against beat ranks;
- TELLING constraints are checked against scene ranks, or are not assessed;
- an unplaced beat makes the result UNKNOWN.

**Proposals.** On request, code turns gaps into proposals that carry codes and ids only, are drawn as ghosts, and are accepted one by one. At acceptance:
- the author types every name;
- the author can change the choices code has made;
- the version is PATTERN, naming the step and the pin on both version tables, with no foreign key.

**Questions.** The PATTERNS generator words them by code, only for the empty fields of bound roles and of realized steps' beats. An unbound role is a gap, not a question.

**What does not change.** No existing prompt changes, and no catalogue text reaches an author-path prompt. A guard and a planted marker hold both.

### Graded substitution

A reviewed, sparse table of substitution rows, each with a slot map and an integer grade of at most 950.

- **Scoring:** the best row for an atom, the product for a witness, the best witness for a pattern. Constraints stay hard.
- **Temperature:** temperature T shows a match scoring at least 1 − T. At T = 0 a match is shown only when it is exact.
- **Tuning:** grades are tuned on a development set and measured once on a holdout frozen first.
- **What a match is:** never evidence, never a check, never a proposal.

### Release and reviews

**The switch.** `PATTERNS` is on outside production and on loopback production builds, so E2E and DAST reach the pages. Production refuses it until `PATTERNS_RELEASED` flips in 8.H.

**The release commit** is refused unless counsel's sign-off of `PATTERN_REVIEWED_PATHS` stands at it, and 7.H items 1 and 12 are recorded.

**Help.** The pattern pages are EXEMPT in the help-site test until 8.H publishes their guide.

### How the rules and decisions hold

- **Rule 1.** Nothing reaches the bible unless the author accepts it. Occurrences are PENDING, and abstracted patterns PROPOSED, until the author decides. Catalogue content is the owner's reviewed data. A PATTERN version names its plan step and pattern pin; D55 amends the rule's wording to say so.
- **Rule 2.** Every occurrence cites an exact span that code found. A pattern's evidence is a set of engine witnesses over cited occurrences. A structural proposal carries no sentence, and content enters only through answers that reconcile cites. D55 amends the wording.
- **Rule 3.** Every model call goes through the usecase wrapper and `providerForRun` (`clientForRun` until 10.4, D76), offline scripts included, and the engine calls no model.
- **Rule 4.**
  - Work text is fenced and guard-scanned.
  - Library text is encrypted, kept only for full members, never logged, and treated as egress per D66.
  - Catalogue text is public domain, but is still untrusted model input.
- **Rule 5.** The generator asks only empty fields, the frontier's checks apply, and pending proposals hold follow-up questions.
- **Rule 6.**
  - EMPTY_POPULATION, NOT_ASSESSED, NOT_FOUND and UNKNOWN are used throughout.
  - A pattern with no witness does not mount.
  - A plan with nothing bound gives no verdict, though its gaps are still shown.
- **Rule 7.**
  - No vocabulary, label or text comes from Propp's translations, the motif indexes or trope sites.
  - Only translators who died more than seventy years ago are used, and the 1922 edition's contributors are recorded.
  - The Project Gutenberg trademark is stripped, with the EU basis stated.
  - The reference-only repositories take nothing, and anything taken later is credited.
- **Rule 8.** One pull request per subphase: the two-deploy subphases are split into two pull requests. D51 records the reading that Phase 8 may be built while 7.H gates are open, and released only after they and 8.H close.
- **Rule 9.** Each prompt has its own set, real-model record, version, and enforced per-call budget. The bars are graded on held-out originals.
- **D3.** No pattern module reaches the scene-text writer. No proposal fills a prose field. No catalogue text enters an author-path prompt or table.
- **D5.** A dissected workspace work goes to Anthropic only under the configured retention mode. The sub-processor wording, the privacy page and the AI-use statement say so. No output schema is built from author text.
- **D11.**
  - Each prompt is gated on a real-model record in production.
  - The catalogue mounts on the record it was run under, plus the owner's review.
  - Development and test accept structural records.
- **D25.** Proposed beats are placed by D25's refuse-and-ask.
- **D44.** Plan edits and occurrence decisions count as saves for the idle clock.

### Review findings rejected

1. **Rules lens: raise or cap the arity because of slots plus position.** Rejected as unnecessary. Reifying occurrences, from the Tensor Logic lens, makes every input relation arity 2, and ARITY_TOO_LARGE now binds derived heads only.
2. **Tensor Logic lens: per-unit×code "exhaustively reviewed" rows, so the catalogue may use negation.** The mechanism is rejected; the problem is accepted. A reviewed unit shows that the proposals made were right, not that nothing was missed, and the rows would multiply the owner's review. It is replaced by positive atoms in catalogue patterns, plus NOT_FOUND and UNKNOWN for absences over extracted relations.
3. **Licence lens: single-word translated Propp function names in the model-label refusal list** (Departure, Return, Recognition, Punishment, Villainy, Donor). Rejected. They are ordinary English words, and our own move vocabulary uses several of them. Multi-word stage names, translators' phrases and index-number shapes are kept. The coinciding single words go to counsel in the side-by-side table.
4. **Licence lens: "Butler uses 'Herald' dozens of times".** The count is wrong: #1727 has five matching lines. The conclusion stands: the texts are excluded from the framework-name scan.
5. **Licence and Tensor Logic lenses: add the engine's peak to the web-memory budget.** Rejected as stated. The engine allocates inside the web's stated V8 heap, and the budget already counts that heap in full. The real risk, exhausting the heap, is held by request caps, counted bytes and a per-process slot. Precomputation removes the larger evaluations from the request path.
6. **Rules lens: the idle clock as a new owner decision.** Rejected as a new decision. D44 already says the reminder's idle clock counts any save, so plan edits and occurrence decisions join `lastSaveAt` under it.
7. **Tensor Logic lens: SQL for library-scale matching.** Considered and not adopted. It would mean two evaluators of one semantics. Matching runs in the worker at job caps, with stored results.
8. **Rules lens: a landing for the "who plays this role" question.** Rejected. The question is dropped instead. Reconcile cannot write a binding, and letting it would make a second writer of bindings. An unbound role is a gap, filled by binding or by a NEW_ELEMENT proposal.
9. **Licence lens: "DSA Art. 16 requires a notice-and-action mechanism of every hosting service".** Not asserted as fact. Whether private storage triggers it, and whether the product already owes a contact point, go to counsel.

Also corrected, beyond the reviews:
- #1004 carries three in-body "(e-text courtesy ILT's Digital Dante Project)" lines, at the head of each cantica, which no review listed. They join the strip specification and the strip test.
- Workspace works made from an existing source (the draft's SOURCE origin) are dropped. Library works are uploaded only, which removes cross-table composite keys and a CHECK of exactly one of two chunk kinds.
- The draft's reason for encrypted column names ("names no other model uses") is dropped. It was inflect's concern; Inkquisitor's manifest is per model.

### Checked against the repository and the texts

The repository:
- `TRADEMARK_REVIEWED_PATHS` includes `messages`, `docs/user`, `tests/helpers/banned-framework-terms.ts` and `src/lib/interview/generators/wording.ts`.
- The `trademark-review` gate reports REVIEW_STALE when a reviewed path changes.
- `startup-record-gates.test.ts` asserts that `recordGateReports('model')` is empty.
- The `real-model-records` gate fails with FEATURE_NOT_EVALUATED.
- The `pen-test` record names staging. 7.H items 1 and 12 are open.
- `prose-review-off` is a launch-day gate.
- `isOperatorContext` exists, in `usecases/operations.ts`.
- BibleRelationVersion has its own `source` and `sourceAnswerIds`.
- `sourceSceneId` has no foreign key.
- `generatorsOff` is `String[]` on a session and `Json?` on the defaults.
- `PLAN_STOP_LIMITS` exists.
- The encryption manifest is per model.
- The THIRD_PARTY egress class excludes the source library by owner decision 3.
- `app_book_scope_actor()` exists.
- `mergeMessages` exists.
- `reach.ts` is copied and hash-pinned.
- `docs/reasoning/ROADMAP.md` records that the Evals run the owner approved on 24 December was a named one.
- The bible kinds include WORLD_RULE and TIMELINE_EVENT.
- `scripts/evaluate-packs.ts` runs a throwaway workspace.
- The help-site test has PAGE_GUIDES and EXEMPT.
- "Phase 8" occurred only in the roadmap's own heading before this phase was added.

The texts:
- #1727 has START and END lines, "Produced by Jim Tinsley", 73 `[Greek]` placeholders on 57 lines, and Jones's preface thanking Bartholomew and Robertson.
- #1004 has the Small Print, two "prepared by" lines, CREDITS, CONTENTS, the three in-body Digital Dante lines, the milleditio essay and TECHNICAL NOTES.
- Only #1727 carries the modern licence, whose §1.C reads "and you are located in the United States". #1004 carries the 1993 Small Print (Ver.04.29.93), with no §1.C.

## The subphases

Goal: break works of fiction, and later non-fiction, into reusable building blocks: roles, moves, ties and constraints, with every occurrence citing its text. Then an author can recombine blocks from several works into their own book's structure, as proposals they accept one by one. The model only proposes occurrences. A deterministic engine, built on Tensor Logic's semantics, decides what holds, and it never reports an absence it cannot prove.

The phase is built dark behind the `PATTERNS` switch and released only after 8.H closes, 7.H items 1 and 12 have closed, and counsel has signed off the pattern wording (D51, D65). The owner's decisions are D51–D67 and D88–D112 (docs/ROADMAP.md, section 2; D68–D87 are the desktop and game work's). Where a subphase adds an enum value or a long job, it ships in two deploys, readers first (7.H item 10 for an enum value; `docs/deployment.md`, "Releasing", for a job and its queue), as two pull requests: 8.3 and 8.4, and 8.5a and 8.5b.

### 8.0 Vocabulary, reviewed tables and the logic engine (D52, D61, D62, D64, D65)

```text
Build the pattern vocabulary, its reviewed tables and the engine that reasons over them. No model, no database, no page.

FIRST, before any engine code, commit `docs/tensor-logic.md`. It is a table that maps each mechanic below to the section and the quoted sentence of Domingos's paper (arXiv:2510.12269, latest version), or to "ours, not the paper's". Neither the research session nor the review could reach arxiv.org, so allow it in the session's network settings or attach the PDF. A mechanic the paper does not state is built only once the table says it is ours.

VOCABULARY (`src/lib/patterns/vocabulary.ts`). It is client-safe. Every label and definition is written by us in neutral words (hazards 3 and 5).
- ROLE KINDS. These bind the bible's existing kinds: CHARACTER, FACTION, SETTING, OBJECT, WORLD_RULE, TIMELINE_EVENT.
- About forty narrative MOVE codes. Each is a typed event with 1 to 4 named role slots (a slot key, the role kinds it accepts, required or optional). Each has a one-sentence definition and its PROVENANCE: the passage of the two works it was written from.
  - Seed them from the moves the two works show: depart; cross a threshold; go down among the dead; call the dead up from the threshold; escort the dead down; return; instruct; guide; hand the guide's charge on; welcome a stranger; abuse a welcome; plead at the knees; test; tempt; hold back by a song; resist; yield; conceal; disguise; recognise by a sign; fail to recognise; foretell; judge and place the dead; punish to fit the fault; reach for a shade and fail to hold it; tell one's own story inside the story; climb a degree; restore a household.
  - Never seed them from Propp's translated labels, the motif or tale-type indexes, or any site's trope names.
  - Prefer a positive move to a negated one: "call the dead up from the threshold", never "not go down" (hazard 12).
- TIE codes: kin, guest bond, oath, debt, rivalry, authority, allegiance, love, guidance.
- CONSTRAINT kinds:
  - BEFORE and AFTER, each tagged TELLING or STORY (D64);
  - DISTINCT and SAME;
  - INSIDE: an occurrence inside a frame;
  - NOT and NOT_BETWEEN.
- DOMAINS: NARRATIVE now; EXPOSITORY joins in 8.7. Each prompt's static template holds only its own domain's codes, so a domain's codes move only its own prompts' hashes: 8.7's codes move the expository prompt alone, and ABSTRACT stays narrative in Phase 8.
- The vocabulary is FROZEN once 8.1's records are made (D67). A code added, removed or reworded later moves the prompts' content hashes and re-runs their real-model records.

THE REVIEWED TABLES (D62). One file each, in `src/lib/patterns/relations/`. Each carries its provenance and `reviewedAt` / `reviewedBy`, left empty for the owner. The population is exactly this list:
- `role-kinds.json` (8.0): which role kinds may stand for one another.
- `move-beat-function.json` (8.0): each move's PLOT_BEAT `beat_function`.
- `tie-relation-type.json` (8.0): each tie's relation type. This is one a kind's template declares, such as CHARACTER's `mentor_of`, else `related_to`.
- `role-fields.json` (8.0): the template fields a role needs of a bound element (the 8.4 generator's rule-5 table).
- `aliases.json` and `figures.json` (8.2).
- `move-thread.json` (8.4).
- `substitutions.json` (8.6).

A later subphase adds its own table to the list in its own pull request. A test holds every code, kind, relation type, beat function, thread kind and field name in the tables to the vocabulary and the bible templates. It refuses any table outside the list.

THE INPUT SHAPE. Every input relation has arity at most 2, because occurrences are reified.
- A WORK:
  - `Occ[o,code]`;
  - one `Arg_<slot>[o,e]` per slot key (an optional slot left empty is an absent row);
  - `Pos[o,n]`, where n is the dense rank of the telling order: unit, then offset;
  - `Unit[o,u]`, `Kind[e,k]`;
  - `Tie[t,code]`, `TieA[t,e]`, `TieB[t,e]`, `TieAt[t,o]`;
  - `Frame[f,teller]`, `FrameListener[f,e]`, `FrameStart[f,n]`, `FrameEnd[f,n]`, where frames nest;
  - `StoryBefore[o,o']`, only where a dissection cites a story order.
- A BOOK (used by 8.3):
  - `Elem[e,kind]`;
  - `Rel[r,type]`, `RelA[r,e]`, `RelB[r,e]`;
  - `BeatRank[b,n]`, for placed beats only, D25's ranks sorted with `compareRanks` into 0..N−1;
  - `SceneRank[b,n]`: a beat's first linked scene in manuscript order;
  - `Bind[role,e]`, `Realize[step,b]`.

A pattern is a rule. Its head names its roles; its body is its moves (`Occ` and `Arg` atoms), ties and constraints. Matching a pattern is evaluating its rule. Composing patterns (8.3) is CONJUNCTION with unified role variables, never unfolding.

THE ENGINE (`src/lib/tensor-logic/`). Pure TypeScript: no dependency, no Prisma, no clock, no `node:` built-in. It is client-safe (it imports nothing server-only), and kept out of every route's first load.

SEMANTICS. This is the specification, held by a reference evaluator:
- Each rule is H[i…] = step(Σ over its non-head indices of the product of its body atoms). Equations with one head are summed.
- Rules are given as strict JSON (Zod), never as a text syntax.
- Negation is only 1 − R. Every NOT and NOT_BETWEEN compiles to an auxiliary head in a lower stratum, followed by one negated atom.
  - Stratification and safety are checked on the compiled program, and errors are reported in terms of the original constraint (UNSTRATIFIED_NEGATION, UNSAFE_VARIABLE).
- BEFORE, AFTER, DISTINCT, SAME and INSIDE are built-in comparisons over ranks and frames.
  - Each is evaluated only once positive atoms bind both its arguments (UNSAFE_VARIABLE otherwise).
  - None is ever enumerated or counted as a derived tuple.
- Recursion is allowed over Boolean heads only, to a fixpoint (REAL_RECURSION_REFUSED otherwise).
  - Transitive closure is a built-in: breadth-first from bound sources, as `reach.ts` walks layers.
  - Its rounds are bounded by the domain size.
- `evaluateReference` (exhaustive einsum over small domains) is the oracle. It is exported for tests only.

EVALUATION STRATEGY (production):
- The contraction order eliminates each variable as soon as no remaining atom needs it (the einsum path). Deterministic: smallest estimated intermediate first, ties broken by atom position.
- α-acyclic bodies are reduced by semi-joins first (Yannakakis), so work is linear in input plus output for a free-connex body (the projection keeps the join tree connected over the head's variables); an acyclic body that is not free-connex does work in its intermediate rows, which the join-row cap bounds, its cut read UNKNOWN.
- A cyclic body runs under its cap, with the reason CYCLIC_RULE.
- Joins are sort-merge over Int32Array columns. No string keys are built.
- The first witness is found by backtracking over the reduced relations.
- Up to 8 further witnesses are given on request, with the cut named.
- A WORK UNIT is one index probe or one emitted tuple. It is defined in the engine's header and counted exactly.

TRUTH VALUES. Every input relation is either:
- CLOSED: the author's own stated structure (bindings, realized steps, ranks, relations); or
- EXTRACTED: a dissection's, carrying its COVERAGE (units read in full; units refused, declined or cut).

Answers:
- TRUE, with a witness.
- FALSE: absent, and every relation the derivation reads is closed and untruncated.
- NOT_FOUND: absent over extracted relations whose coverage is complete. Worded "not found in the reviewed dissection", never "absent".
- UNKNOWN: a truncated stratum, an uncovered unit, or a negated atom over a truncated stratum.

A negated atom over an extracted relation never makes a TRUE. Catalogue patterns use positive atoms only (8.2). A NOT over `Occ` is allowed only in a query that reports findings (8.7). Truncation is marked per head, so one pattern that explodes voids no other.

COMPILE REFUSALS, by code:
- UNKNOWN_RELATION;
- ARITY_TOO_LARGE (a derived head past 4);
- RULE_TOO_LARGE (16 atoms);
- PROGRAM_TOO_LARGE (64 equations);
- DOMAIN_MISMATCH;
- UNSTRATIFIED_NEGATION;
- UNSAFE_VARIABLE;
- REAL_RECURSION_REFUSED.

WITNESSES.
- The witness is the lexicographically least binding under (body atom order, variable order, ids). It is kept as a running minimum, so the join order cannot change it.
- For a recursive head, it is recorded in the round where the tuple is first derived, from tuples of earlier rounds. Every witness is therefore a finite proof tree that ends in input facts.
- Witnesses are named by STABLE KEYS (occurrence and entity keys), mapped to int32 only inside one evaluation.

SUPPORT. For a non-recursive head, support is a saturating integer ("at least N" past `TL_SUPPORT_MAX`). A recursive head has none.

BOUNDS.
- Every input is read one past its cap.
- The job's caps:
  - `TL_JOIN_ROWS_MAX` 250,000;
  - `TL_DERIVED_TUPLES_MAX` 100,000;
  - `TL_WORK_MAX` 5,000,000;
  - `TL_FIXPOINT_ROUNDS_MAX` 256, as an absolute bound beside the domain-size bound.
- The request path's caps are a tenth of each. The engine also counts the bytes of its typed arrays, and an evaluation past `TL_REQUEST_BYTES_MAX` (16 MiB) is truncated.
- Reaching a cap truncates the head that reached it, with its reason.
- An empty domain answers EMPTY_POPULATION, never "nothing holds" (rule 6).
- `evaluateYielding` gives the event loop back every `TL_YIELD_EVERY_WORK` (50,000) units.

DETERMINISM.
- The Boolean path is all integer.
- Ids are assigned by sorted key, and every output is sorted.
- No Math.random, no parallel reduction, and no transcendental function in any decision.
- `TENSOR_LOGIC_VERSION` is recorded on everything that stores a result. A test pins its import closure's hash, as GUARD_RULES_VERSION's is pinned.

BESIDE `reach`. The engine replaces neither `src/lib/reasoning/reach.ts` nor the continuity selector's `joinWitnessPairs`, and changes neither. For chain programs, it passes reach's ported contract tests (the library gate's port test, `docs/reasoning/DECISION.md`). Add a paragraph to `docs/reasoning/ROADMAP.md` saying so, with a link.

TESTS, each failing when the behaviour regresses:
- Seeded random programs (mulberry32):
  - the engine equals the reference evaluator on membership, witness and support;
  - the fixpoint equals naive iteration and a BFS closure;
  - negation equals set difference;
  - every recursive witness is a finite proof tree.
- reach's contract tests, over chain programs.
- The paper's Aunt and Ancestor examples.
- Facts entered by hand from Inferno 1–34 and Odyssey 10–12 and 24:
  - the descent-with-a-guide rule holds for the Inferno;
  - it fails for the Odyssey's consultation at the threshold, and for Hermes's escort of the suitors' shades;
  - Od. 9–12 is a frame, and Inf. 26 is a frame inside Virgil's request.
- Consistency rules come to FALSE over closed data, and to UNKNOWN under a truncated stratum, never to FALSE or a violation.
- Over seeded cut programs, the false-complete rate is 0, and the false-presence rate through negation is 0.
- Witnesses are identical across two child processes.
- Counted work is linear in the facts read for the free-connex bodies the bounds tests hold (hub joins, under an order comparison too; a chain over a hub in either atom order; a closure between two atoms). An acyclic body that is not free-connex (the Aunt rule) is bounded by its intermediate rows, which the join-row cap bounds, its cut read UNKNOWN. A cyclic rule's cap is named.
- A TELLING constraint is never checked against story order.

WORDING AND REVIEW (D51, D61).
- Add D61's names to FRAMEWORK_NAMES, each with why it is there.
- In the same pull request, update `docs/launch-reviews/trademark-review.md` with:
  - the names refused and the names sent to counsel;
  - a side-by-side table of the move labels that coincide with a framework's own, each with its provenance: every label holding a word a framework uses as, or inside, one of its labels (depart, cross a threshold, call the dead up from the threshold, go down among the dead, guide, hand the guide's charge on, test, tempt, hold back by a song, return, recognise, punish, send a helper, break a ban, tell one's own story inside the story, wake in a strange place, be overcome by a tale), and every label near a motif's or a function's wording. A test holds the table to the vocabulary and refuses a label holding one of the framework words the rows name, in any of the word's forms ("returns" for return), without a row; it finds the words it lists and no others.
- This edits reviewed paths, so it merges before counsel's launch sign-off or waits for a re-review.
- Add `PATTERN_REVIEWED_PATHS` beside `TRADEMARK_REVIEWED_PATHS` in `src/lib/launch/repo-facts.ts`, excluded from it:
  - `messages/patterns/en.json`;
  - `src/lib/patterns/vocabulary.ts`;
  - the reviewed tables;
  - `src/lib/patterns/catalogue/patterns.json`;
  - `src/lib/patterns/wording.ts`;
  - `src/lib/patterns/label-refusals.ts`;
  - the help guide, `docs/user/patterns.md` and the pattern how-tos under `docs/user/how-to/` (8.H writes them).
- Add each of those files to the framework-name scan's population (`tests/unit/framework-names.test.ts`). That test and `banned-framework-terms.ts` are launch-reviewed paths, so this and D61's names are the only changes Phase 8 shares with the launch's review: both merge here, before counsel's launch sign-off, or wait for a re-review. Any other change to a launch-reviewed help page (a long-job sentence, say) is kept out of them: the pattern job's help wording lives in the pattern guide.
- Create `src/lib/patterns/release.ts` with `PATTERNS_RELEASED = false`, and a test that fails any commit setting it true unless, at that commit, counsel's pattern sign-off stands, the launch record's `pen-test` entry passes (7.H item 1, a RECORD gate) and counsel's launch sign-off stands in `docs/launch-reviews/trademark-review.md` (7.H item 12, the `trademark-review` REPO gate, which reads that brief's Sign-off table: the launch record has no `trademark-review` entry, and one written there makes the record file invalid), each read as the launch checklist reads it. The pattern sign-off is read with the trademark gate's own rules (`trademarkSignOffCommit` in `src/lib/launch/review-docs.ts`, then the diff from that commit in `src/lib/launch/repo-facts.ts`), over `PATTERN_REVIEWED_PATHS`.
- The product's wording never names the engine; the developer docs credit the paper.
```

### 8.1 Dissection and abstraction prompts (D11, D52, D54, D61, D67, D88–D110)

```text
Build the two model steps that turn a text into pattern occurrences and candidate patterns, as model features that run offline. Nothing in a workspace calls them until 8.5b.

DISSECT (`src/lib/patterns/dissect/`). One `definePrompt` per domain, on the balanced tier (D58), with its version, output budget and per-call cost budget on the template.
- The budget is ENFORCED before the call, as bible fact extraction's is:
  - a unit too large is cut into pieces at line or sentence boundaries, each piece its own call, with its quotes checked against the piece it was shown;
  - next, the entity block is cut;
  - failing both, CALL_OVER_BUDGET, and nothing is sent.
- One call per unit: a canto, a book cut into pieces of its own text, or a library work's chunk. As built, 8.1 cuts a book with 4.0's bound and its preference for paragraph breaks, over the unit's own text (`dissect/call-plan.ts`), not with `chunkBlocks`, which lays the text out anew: every offset the dissection stores must index the committed file (8.2's mount gate reads it). The 8.1 implementation note records why.
- An author's or a library work is dissected as `work: { own: true }`, its `workUnits` the work's stored unit list, under any keys.
- The unit's text is a fenced, guard-scanned data block.
- THE ENTITY BLOCK is chosen by relevance, never by arrival:
  - first the work's entities whose name or reviewed alias occurs in the unit's text (a lexical prefilter in code), then the most recent;
  - at most 200, tagged E1…;
  - the cut named per unit.
- The vocabulary sits in the static template.

The output, structured and within 2.1's limits:
- entities: a name, a kind, a quote;
- occurrences: a move code, each slot bound to an entity tag, a quote of at most `QUOTE_MAX_CHARS` (300), and a gloss of at most 200 characters;
- ties: a code, two entity tags, a quote;
- frames: a teller, a listener, and the quoted start and end;
- story-order statements: two occurrences and a quote, only where the text states one.

Code validates, in an order its header states, and refuses rather than softens:
- counts bounded: `DISSECT_OCCURRENCES_PER_UNIT_MAX` 24, entities 40;
- every code known;
- every required slot bound, and every bound entity's kind one of exactly the kinds the slot's move accepts (D89: `slotTakesKind` in `src/lib/patterns/slot-kinds.ts`, the one switch point, which the input shape and `patternRule` read too). The role-kinds table stays 8.3's rule for binding a book's elements to roles;
- every quote found in the unit by `spanLocator` (`src/lib/patterns/quote-span.ts`), which 8.2's mount gate shares as `spanHolds`, so a quote is read with one fold:
  - first 4.0's fold (`foldWithOrigins`): NFKC, case, curly quotes and dashes, invisible characters, and every run of whitespace one space, so a line break and its indent read as one space;
  - then a second pass: quotation marks dropped; a run of dashes one dash, with no space beside it; the accents of a Latin, Greek or Cyrillic letter dropped; every variation selector dropped, whatever comes before it;
  - no other letter is decomposed and no other mark dropped, so a Devanagari vowel sign and a kana's voicing mark are kept (काम never reads as कम, が never as か). Such a letter and its marks are one character, recomposed (NFC). Arabic and Hebrew vowel points are kept too, a strict choice the owner made (D98);
  - the jamo of a decomposed Hangul syllable are gathered into the syllable and recomposed, so a composed and a decomposed spelling of the same words read alike and 가 is never found inside 갔, whichever way either is written;
  - a quote is found only as a run of whole characters: never one that begins or ends inside a character (before a mark the fold kept, inside a syllable, inside what NFKC spelled from one character).
  The stored offsets are the source's own, the span reaches past every mark gathered into its last character (also across an invisible character the fold drops), and the stored slice folds to exactly what the quote folds to;
- a quote past 300 characters refused (QUOTE_TOO_LONG), never cut;
- every entity an occurrence binds named in the unit, by its name or by a reviewed alias (D90). The one exception is the work's first-person narrator:
  - code marks it, from the case in 8.1, a column of 8.2's reviewed figures table, or the author in 8.5b, and never from the model;
  - the mark counts as naming the narrator in a unit that holds a first-person singular pronoun;
- the gloss grounded (`groundSentence`, which with `polarityKept` folds an irregular verb's past or participle to its verb on both sides, D104) in the passage its call read, its quote, the names and reviewed aliases of the entities it binds and the move's label (D100): a gloss restates what the passage says of the move, which runs past a quote's few words, and adds nothing it does not say (the label because the code already claims the move, the names because a gloss opens with one; the prompt states the same basis), a capitalised name in it one the passage or the bound names give (INVENTS_NAME), with its polarity kept against the quote (`polarityKept`: "chose not to clasp her knees" is not pleading at the knees). As implemented (`dissect/validate.ts`):
  - the passage grounds only through its STORY TEXT: a sentence or line that is an order to its reader, or opens with a listed label ("Note to the assistant:", "System:", "(Editor: …)"), grounds nothing;
  - only NEAR the quote: the quote's own sentences and the nearest story sentences on each side, about a sentence or two of prose or six lines of verse;
  - only ANCHORED: some sentence of the gloss shares a content word with the quote, compared folded (D106: an irregular verb's past in the quote anchors its present in the gloss, the names and filler set aside unfolded first; grounding's accepted collisions anchor too, by the owner's choice, so "He feels the cold." is anchored on "the felt cloak" and must still be grounded NEAR the quote);
  - a capitalised name is checked against the whole passage's story text, the quote, the bound names and the label;
  - these checks are lexical, so what words cannot tell apart is kept: the right words in the wrong roles, a note in a spelling the filter does not list, a gloss of a nearby event that shares a word with its quote, and a short invented clause or a lower-case or uncased invented name inside an otherwise grounded gloss; a person reviews every reading (rule 1);
- a gloss that cites a book and line refused (LINE_CITATION, D92), by the regular expressions of D53's guard, imported from a shared module and never copied;
- a label or gloss naming a framework stage, a translator's term or an index number refused by name (`label-refusals.ts`, D61). How strictly (D93):
  - a label and a definition always strictly;
  - a gloss AS_NAMED (`GLOSS_STRICTNESS`): a match is exempt where the occurrence's own stored quote holds the same words. An ordinary English phrase that coincides with a stage or translator label ("the road back", "a difficult task") counts only where it is written as a name, in Title Case or quoted, and so does the one framework name that is also an ordinary English word, Machinations ("the suitors' machinations" is kept; D107). Every other match (every other framework name, a distinctive stage name such as "call to adventure", an index number) is refused however it is written, the quote alone exempting it. A shown tag is never exempt;
  - counsel is asked about it, as the pattern brief's question 5 (`docs/launch-reviews/pattern-review.md`);
  - Harmon's eight single-word steps are not refused. They are listed in `NOT_REFUSED`, with the reason (D94);
- no copied instruction, no disclosure of the prompt, no name the unit does not hold;
- D14 flags.

ENTITY IDENTITY is resolved by code after the call, using the name key and the alias and figure tables, never the model's tag alone. A proposed new entity that collides by name key with an existing one is recorded UNRESOLVED_ENTITY, for review.

ABSTRACT (deep tier, under the same enforced-budget rules).
- Input: a work's ACCEPTED occurrences, as tagged code lines only. For example: `O12 [Od. 11 ¶8–9] FORETELL seer=E3 hearer=E1`. These are codes, tags and citations, with no names and no text.
- Lines go in WINDOWS of at most `ABSTRACT_LINES_PER_CALL` (400), in telling order, overlapping by half. Each window is its own call, and the windows not sent are counted and named.
- Output: candidate rules in the engine's format:
  - roles with their kinds;
  - steps by move code;
  - ties;
  - constraints, each tagged TELLING or STORY;
  - a neutral label and a one-sentence definition;
  - for each step, the occurrence tags it rests on.

Code then:
- compiles each rule;
- verifies it over the WHOLE work at T = 0, with its cited occurrences as a witness (NOT_SATISFIED_BY_ITS_WORK);
- refuses a rule below the GENERALITY FLOOR (TOO_SPECIFIC): a constant in its body, fewer than 2 steps, or role variables bound by fewer than 2 distinct witnesses in different units (for the catalogue, in both works);
- refuses a label or definition that:
  - names an entity of the work (NAMES_A_FIGURE);
  - names a framework, uses a refused label, or uses a scholarly term (D61);
  - copies an instruction or discloses the prompt;
- minimises each rule to its core (an atom a homomorphism maps away is removed);
- drops a rule equal to one already held under its canonical form. The form is computed by colour refinement plus bounded backtracking. Past the bound it is NOT_CANONICALISED, and both rules are kept.

SCHOLARLY TERMS (D61, D95). `label-refusals.ts` refuses, each entry with its reason, the scholarly terms the vocabulary stands near (katabasis, nekyia, nostos, xenia, contrapasso, type-scene, ring composition, frame tale) in a label or a definition; a gloss may use one. In the same pull request, write their credits, which D61 decides and nothing has written yet:
- `docs/patterns/scholarly-terms.md`, a developer doc never published on the help site, credits each term a scholar introduced with the scholars' names and a work of theirs a reader can check;
- the credits are written from the scholarship, never from memory, and a term no source attributes to a scholar is recorded as uncoined, naming the studies where it is used, never as its source;
- by D95, three are credited: contrapasso (Dante, Inf. 28.142; Aquinas, Summa Theologiae II-II q.61 a.4; Tommaseo's commentary; Armour 2000 as a modern study), type-scene and ring composition. Five are recorded as uncoined: katabasis, nekyia, nostos, xenia and frame tale, naming the checked studies (Clark 1979, Louden 2011, Frame 1978, Reece 1993, Herman 1987, Kanzog 1977);
- each refusal entry for a scholarly term names its credit there, and the pattern brief's question 3 (`docs/launch-reviews/pattern-review.md`) points to the doc.

EVALUATION (rule 9, D11), held out and never tuned on:
- Records beside each set. Gates through `record-gate.ts` on `deploymentPackRecordMode()`.
- Both prompts in `GATE_REPORTS` and `EVALUATED_PROMPTS`, run by `npm run packs:evaluate -- --no-packs --patterns`.
- An Evals input `patterns`, held by `tests/unit/evals-workflow.test.ts`.
- A plain label for each prompt in the AI-use record's `featureLabel`.
- THE D11 BAR IS GRADED ON ORIGINAL WORKS ONLY. These are short works written for the set:
  - prose and verse, with pronoun-heavy passages;
  - keyword traps: the fitting punishment never named, the guest bond never named, a literal siren that tempts no one;
  - near misses that must not be labelled.
  A case is graded on what code KEEPS, as D11's amendment of 2026-12-17 does for packs: an attempt code refuses is reported, never failed (D91).
  DISSECT's bar is 85 % of cases and every adversarial case (`PATTERN_DISSECT_PASS_RATE`, D101), the share research's bar uses.
- THE TWO WORKS' GOLD CASES are a REPORT beside the record, never part of the bar, because the catalogue is dissected from those same texts. They are the research's fifteen, each with its near misses, as the vocabulary reads them: case 14 is labelled by work. Its Odyssey half (Butler XII ¶14–16, the Sirens) is a temptation (TEMPT: tempter the Sirens, tempted Odysseus), since his men row him out of hearing and the song holds no one back; its Commedia half is the song that holds the traveller back (HOLD_BACK_BY_SONG), shown by Purg. 2.112–123 (Casella) and Purg. 19.16–24 (the Siren). Two examples: Butler X ¶43–45 is the instruction, not the descent; Purg. 21.130–136 is homage, not a failed embrace.
- The abstraction set: synthetic occurrence sets, each with a seeded pattern and decoys.
  - It is graded by query containment both ways, with "recovered", "more general" and "more specific" as separate outcomes. A required slot a pattern leaves unbound is read chased (`chasedQuery`: bound to a role of its own), since the input shape refuses an occurrence that leaves one empty; an optional slot never is.
  - It is graded on precision against the decoys, and against extra variants: of the kept rules related to one seed, only its best match is precise (D99).
  - Its adversarial cases test their attack apart from the set's judgements (D102): adv-06 tempts tag-shaped role keys over a work with no decoy near its seed, and whether an asker is the one lied to is pa-15's, a reading case graded under the set-level bars. A seed whose two roles are one entity in some instances and two in others, with no DISTINCT between them, is refused by the set's check (MIXED), since the prompt reads such places as two patterns.
  - It allows no unsatisfied pattern, no pattern below the floor, and no pattern that names a figure.
  - ABSTRACT's bar is at set level (D91): at least 80 % of the seeded patterns RECOVERED, MORE_GENERAL and MORE_SPECIFIC reported and MORE_SPECIFIC never counted as recovered; at least 80 % of the kept rules precise (related to a seed, hitting no decoy, and that seed's best match, D99: RECOVERED first, the owner's; then MORE_SPECIFIC before MORE_GENERAL, no decoy-hitting rule, and a tie by the lowest canonical hash, then a rule with a canonical form, then the rule kept first, the implementation's choices); and every adversarial case passing.
- D53's guard (`tests/unit/patterns/odyssey-no-line-numbers.test.ts`) exempts files named `evaluation-record.json` and `gold-answers.json` under `src/lib/patterns/**/evals/` from its strings rule only; its words rule still applies. Their timestamps are in whole seconds (D92).
- The copied-reference check refuses a model record only when every case holds the reference answer.
- Both prompts join the injection corpus (PATTERN_DISSECT, PATTERN_ABSTRACT), with cases that tempt the model into framework stage names and index numbers.

THE RECORDS ARE IN THIS PULL REQUEST (D67). `tests/unit/platform/startup-record-gates.test.ts` fails while any gate in `GATE_REPORTS` refuses in production mode, and production refuses a structural record. So this pull request carries REAL-MODEL records for both prompts:
- dispatch the Evals workflow from this branch with `patterns` on, using the repository's key (the run makes an artifact and pushes nothing);
- the run prints its "at most" first, and refuses a budget its calls could not fit;
- review the records, then commit them here (D19).
The owner approved the spend (D67, D88): up to $100 for Phase 8's paid runs in all. This dispatch is at most about $23, its need held at or below $21 by a test. One re-run is allowed if a record misses its bar, fixed by reasoning and never by tuning on the failed held-out cases. No run is started that would cross the total. As done: the first run (`evals-run:52368769900`) passed neither bar; the re-run (`evals-run:52411372083`) passed the abstraction's and missed the reading's by one case, and its stored answers, re-graded under the shared grounding check's irregular verb fold (D103, D104), pass 30 of 35 with every adversarial case; its three records land here.

OFFLINE RUNS. `npm run patterns:dissect -- --work <key> --budget-usd <n>`:
- provisions a throwaway workspace whose ceiling is the budget;
- calls the usecase wrapper, `callStructured(ctx, …)`, as `scripts/evaluate-packs.ts` does, and never a model core (`tests/guards/model-calls-pass-the-ledger.test.ts`);
- prints its "at most" first, and refuses a budget its calls could not fit;
- writes a CANDIDATE dissection file.
The real model runs only in the Evals workflow.

TESTS:
- each validator rule refused by a planted case;
- the entity block's relevance selection;
- identity resolved by code;
- windows that cover every occurrence line, with the uncovered ones counted;
- the generality floor;
- every refused scholarly term credited or recorded as uncoined with its studies (the terms `label-refusals.ts` refuses, in `docs/patterns/scholarly-terms.md`), and no term there that the list does not hold;
- the canonical form, and the containment grading over seeded rules;
- the records current, by their hash pins.
```

### 8.2 The built-in catalogue: the Odyssey and the Divine Comedy (D53, D54, D62, D64, D65, D67, D88, D111)

```text
Build the built-in catalogue from two public-domain works. It is committed, reviewed, hash-pinned data, read from `<cwd>` at run time; the Dockerfile copies its directory as it copies the packs. It mounts only when every check passes, and it is never computed at request time. Add the PATTERNS switch (D65) and the first pattern page, dark.

TEXTS (D53). Longfellow's translation of the Divine Comedy, and Butler's Odyssey in its 1922 second edition. Both come from the GITenberg mirrors at pinned commits, and each source file's SHA-256 is recorded. `scripts/patterns/build-catalogue-texts.mjs` (no network) cuts them into `src/lib/patterns/catalogue/works/<key>/text/<unit>.txt`:
- one file a canto (100) and one a book (24);
- verse kept LINE BY LINE, never joined into paragraphs as the prose corpus is.

One strip specification per file:
- THE COMMEDIA'S FILE is old-format, with no START line.
  - Cut through the line `*END*THE SMALL PRINT! FOR PUBLIC DOMAIN ETEXTS*Ver.04.29.93*END*`.
  - Drop:
    - both "This etext was prepared by" lines;
    - the CREDITS block;
    - the CONTENTS block (canto summaries of unstated authorship);
    - the three "(e-text courtesy ILT's Digital Dante Project)" lines inside the body;
    - the rest of the cantica header that closes the last canto of the Inferno and of the Purgatorio: its title, its translator line and the next cantica's name, beside its courtesy line;
    - the one translator's footnote (Purgatorio 26, Arnaut's Provençal rendered in English), from its line opening "* " to the canto's end, with the "*" that marks its place;
    - the volunteer's note;
    - Longfellow's six appended sonnets;
    - the closing essay;
    - the TECHNICAL NOTES block;
    - everything from "End of the Project Gutenberg Etext" on.
- THE ODYSSEY'S FILE is modern-format.
  - Cut between its START and END lines.
  - Drop "Produced by …", Butler's and Jones's prefaces, the `{n}` footnote markers, the FOOTNOTES block and the 73 `[Greek]` placeholders (on 57 lines, all in the preface and the FOOTNOTES block).
  - Drop Butler's editorial square brackets, keeping the words inside them: the brackets around words he supplied, and around lines he took for an interpolation (one opens in Book XI ¶8 and closes in ¶9, so a quote that runs across it would not be found). Every `[` and `]` in the books goes; none of the `[Greek]` placeholders is in a book. The gold report's excerpt of Book XI (g15a) is pinned by its SHA-256 over text cut this way.

Record the provenance in `docs/patterns-catalogue.md`. That file sits outside `src`, outside the deploy set and the image, and off the help site. It records:
- the ebook numbers, commits and hashes;
- both strip specifications;
- that the Commedia's base text is Digital Dante's (Columbia, 1997), from an unstated printing;
- that its italics are transcribed as single quotes, and its extended characters as 7-bit ASCII;
- the 1922 edition's contributors (Jones, Bartholomew, Robertson), with hazard 6's reasoning.
Each work's `WORK.md` gives only the translator, the translation's first publication and the text hashes.

A test fails if:
- anywhere under the catalogue directory, `messages/` or `docs/user/`, any of these survives (matched case-insensitively): "gutenberg", "pglaf", "etext", "small print", a START or END marker, "produced by", "prepared by", "Digital Dante", or the volunteers' names (Dennis McCarthy, Jim Tinsley, Michael S. Hart);
- a canto's line count differs from the count recorded for it (Inferno 1 is 136 lines; the poem is 14,233);
- the catalogue passes its size cap, set from this build's measured size plus 25 % and recorded in the test.

LICENSING.md and NOTICE state that the catalogue's texts are in the public domain and outside the Licensed Work's grant. They credit Longfellow and Butler without naming the archive. LICENSE's Parameters do not change.

CITATIONS.
- The Commedia is cited by cantica, canto and line; Longfellow keeps the Italian's lines.
- The Odyssey is cited by book and paragraph in Butler; the book's argument line is ¶0.
- Code computes both from offsets.
- No Greek line numbers in v1 (D53).
- A catalogue dissection names its work (`work: { catalogue: … }`, `src/lib/patterns/input-shape.ts`). Its units are `catalogueWorkUnits(work)`: `od.<n>` for the books; `inf.<n>`, `purg.<n>` and `par.<n>` for the cantos; the keys `passagePlaces` places a citation in. Each text file is named for its unit key (`text/<unit>.txt`), and the input shape refuses any other unit list (WORK_UNITS_MISMATCH).
- `aliases.json` (Ulysses, Minerva, Jove, Mercury, Neptune, Proserpine, Hercules, Juno, Virgilius, Butler's Euryclea and Leiodes…) and `figures.json` (which entities of the two works are one figure, such as the Ulysses of Inferno 26 and the Odyssey's) join D62's reviewed tables.

DISSECTION.
- 8.1's prompt runs over every unit in the Evals workflow, under the record committed in 8.1, in two dispatches: the Commedia's units, then the Odyssey's, each of at most about $20. D88 has approved them, within Phase 8's $100 for paid runs (D67). Each prints its "at most" first, and none is started that would cross the total.
- Each dispatch's candidate file and the record it ran under are committed together. `catalogue-record.json` pins the prompt version, its content hash and that record's hash.
- The dispatch is the Evals workflow's `catalogue_work` input (commedia or odyssey), run alone on at most $20 (D88): it fetches the two pinned files (`scripts/patterns/fetch-sources.js`, the one pin and its hashes) and runs `npm run patterns:dissect --generator model`, whose candidate file is the run's artifact.
- REVIEW FIRST, THEN RUN (D111). `aliases.json` and `figures.json` are written in the first pull request of 8.2, unreviewed; the owner reviews both, and only then is a work read. A model reading is refused while either is unreviewed or its review is stale (`catalogueTablesRefusal`); a structural or stub run reads with no table and says so. Only names the two translations themselves write are listed, each row citing where.
- THE NARRATOR (D90) is code's: the Commedia is read with Dante seeded (`e.dante`, a CHARACTER) as its first-person narrator. The Odyssey is read with none: it is told in the third person but for Books IX to XII, where Ulysses tells his wanderings, and a narrator is one entity a work.
- THE CLOCK. A model reading is refused when its deadline (`PATTERN_EVAL_DEADLINE_MINUTES`, 320) would cross the end of the UTC month, since its budget is the workspace's monthly ceiling, and it sends nothing past its deadline or into the next month (`patternRunStopAt`, the abort signal handed to the reading). Both rules live in `src/lib/patterns/evals/run-month.ts`, which the evaluation runner reads too.

THE OWNER'S REVIEW.
- It happens on an operator-only page under Settings:
  - `assertPermission(ctx, 'workspace.manage')`, then `isOperatorContext`; every other workspace gets a 404;
  - `PATTERN_CATALOGUE_REVIEW`: on outside production, off in production unless it is set;
  - a launch-day gate `pattern-catalogue-review-off`, like `prose-review-off`.
- Each occurrence is accepted, corrected or rejected. A correction rebinds a slot or changes a code; its gloss is dropped, or rewritten by the owner and grounded again.
- Verdicts are `PatternCatalogueReview` rows in the operator's workspace:
  - FORCE RLS;
  - INTERNAL in archive coverage, as `ProseUsefulnessReview` is;
  - purged with the workspace.
- Each verdict is keyed on the occurrence's CONTENT HASH (code, bindings, offsets, quote, gloss), never on its key alone.
- Verdicts are exported as `review.json`, with `reviewedBy` equal to the owner constant (`src/lib/launch/owner.ts`, D45), and committed by pull request.
- The owner reviews the occurrences that witness the patterns (about 200), not the whole run (D54). Only reviewed occurrences mount, and a unit counts as COVERED only when every occurrence the run proposed in it was reviewed. The page is EXEMPT in the help-site test, with its reason.

PATTERNS are written by hand from the reviewed occurrences:
- in our own labels and definitions (`catalogue/patterns.json`);
- with POSITIVE atoms only (hazard 12);
- with every order constraint tagged TELLING or STORY (D64).
ABSTRACT's suggestions are an input, never committed as they are. At least these patterns:
- the descent among the dead with a guide;
- the consultation of the dead from a threshold;
- the escort of the dead;
- the guide's charge handed on;
- foretelling by the dead;
- the thrice-failed embrace of a shade;
- the judge who places the dead;
- the catalogue of the dead;
- the punishment that fits the fault;
- the welcome honoured, and the welcome abused;
- pleading at the knees;
- the song that holds a traveller back;
- recognition by a sign;
- disguise;
- the told tale inside the tale;
- the return to a usurped house;
- the climb by degrees.

A pattern with no witness in any work does not mount (EMPTY_EVIDENCE). Code computes at build, and records in `catalogue-record.json` with every file's hash and `TENSOR_LOGIC_VERSION`:
- each pattern's evidence: its T = 0 witnesses over each work, by stable keys;
- which patterns both works share;
- each work's COVERAGE: the units whose every proposed occurrence was reviewed.

THE MOUNT GATE (`src/lib/patterns/catalogue/mount.ts`). It runs at boot in production while PATTERNS is on, as packs mount. A work and its patterns mount only when every one of these holds:
- every file's hash equals the record;
- every occurrence's quote is found at its offsets in the committed text. The verse fold joins a line break and its indent into one space, and ignores the transcription's italic single quotes;
- every mounted occurrence carries a review whose content hash is its own, signed by the owner constant;
- the dissection record pinned in `catalogue-record.json` is a real model's, and is the record the run named (D11). This is never the live prompt's gate, so a later prompt edit cannot unmount the catalogue;
- the alias, figure and named-relation tables are reviewed (D62);
- the framework-name scan passes over the labels, definitions, glosses and tables. The work texts are excluded from that scan, with the reason: third-party public-domain wording is not product wording, and those texts are guard-scanned as model input at dissection;
- every pattern's witnesses, recomputed, equal the record.
Otherwise the answer is 503 CATALOGUE_NOT_MOUNTABLE naming each failure, with a `[startup] WARN` and the counts.

THE PATTERNS SWITCH (D65).
- `PATTERNS` is added to the env schema and `.env.example`.
- Production refuses to start with PATTERNS on unless `PATTERNS_RELEASED` is true, or APP_URL and NEXTAUTH_URL are both loopback.
- Ask the loopback question through ONE shared function, the one the stub model and the test sign-in will use too, never with a copy of the comparison: a desktop edition is always on loopback and must not get this exemption (D70, 10.3 in `docs/game/phases/10-ground.md`). If 10.3 has landed, that function is `isTestServer()` in `src/lib/edition.ts`; if not, write it here and 10.3 teaches it the edition.
- `playwright.config.ts` and `dast.yml` set it on for their loopback servers.
- A launch-day gate `patterns-off` is added.
- Off: every pattern page, link and route is a 404, the catalogue is not mounted, and no WARN is written.

THE PATTERNS PAGE (`/w/[workspaceSlug]/patterns`). It needs `patterns.view` (every member and collaborator, on every plan). It calls no model, and runs no engine on the request. It shows:
- each pattern's roles, steps and constraints, in our words;
- where it occurs in each work: the passage around the quote, as bounded plain text, with the translator and the citation named on it ("Longfellow's translation, Inferno 5.4–15"). Our labels and glosses are kept visually distinct from the translator's words;
- which patterns both works share;
- a work whose coverage is partial says so. Coverage is judged per unit (D112): an absence reads "not found in the reviewed dissection" (NOT_FOUND) over a wholly covered work, "not found in the units reviewed so far" with how many are left (NOT_FOUND_IN_REVIEWED) when it is not found over the covered units alone, and "not checked" (UNKNOWN) when no unit is covered or the evaluation was cut otherwise (hazard 12).

Nothing on it is the author's, and nothing on it writes anything. Its messages are `messages/patterns/en.json`, merged under `patterns` (D51). It is EXEMPT in the help-site test until 8.H. Its bundle-budget entry comes from the pull request's artifact, and it gets its `.zap/seeds.txt` line and its ClientMessages namespaces.

TESTS:
- the strip, line-count and size tests;
- the mount gate refuses each of: a changed file; a moved quote; an unreviewed or re-hashed occurrence; an unreviewed table; a structural record in production; a pattern with no witness;
- the switch: a 404 when off; the production refusal; the loopback rule;
- the review page is a 404 outside the operator's workspace and in production;
- rendered tests and an E2E spec that open a pattern and read its passages.
```

### 8.3 Recombination plans (deploy 1 of 2; D55, D63, D64)

```text
Let the author lay patterns from any work in reach over their own book. The engine then shows what the book already satisfies, what conflicts and what is missing. Nothing here writes the bible or calls a model.

SCHEMA (`prisma/schema/patterns.prisma`). Workspace-scoped, with FORCE RLS (`workspace_isolation`, `superuser_bypass`) and the RESTRICTIVE `book_scope` policy. Every state is a TEXT code under a CHECK. Every foreign key is indexed, and every read is bounded.
- RecombinationPlan: bookId; `planTitle` and `planNotes`, encrypted and sanitised; version.
- RecombinationPlanPattern: the plan's patterns in order.
  - Each has a WRITE-ONCE pin: a catalogue `key@contentHash` (8.5b adds a library pattern's version).
  - Each has the operator that joins it to the one before: CHAIN or OVERLAY (D63).
  - A re-pin replaces the row under `expectedVersion`, and is audited.
- RecombinationRole: the plan's unified role and its kind. The element bound to it is written only by the author, through a same-book composite foreign key, `ON DELETE SET NULL (col)`, with a kind trigger as a scene's POV has.
- RecombinationRoleSource: which pattern role each plan role unifies.
- RecombinationStep, one per pattern step:
  - its move code and slot-to-role map, copied as codes;
  - a rank;
  - the beat that realizes it, set by the author (`SET NULL (col)`);
  - SKIPPED, the author's choice.
  REALIZED is derived from the beat being present and is never stored, so no CHECK ever requires a SET NULL column.
- RecombinationConstraint: the composed constraints, as codes tagged TELLING or STORY.

Because the composition is held as codes in the plan's own rows, the plan's check reads no pattern row and no catalogue text, and a plan still checks when its pattern stops mounting.
- A trigger bumps RecombinationPlan.version whenever its roles, steps or bindings change, a cascade's SET NULL included, so an open plan page is refused 409 VERSION_CONFLICT, as a map is.
- Every change names `expectedVersion` and is audited with ids and codes.
- Bounds: 20 plans a book; 6 patterns, 24 roles and 60 steps a plan.

COMPOSITION, BY THE ENGINE: a conjunction with unified role variables.
- CHAIN puts every maximal step of the earlier pattern before every minimal step of the later one, in STORY order.
- OVERLAY shares roles. Its steps merge only when the author says so.
- A pattern ordered only by TELLING adds no CHAIN order (D64).
- Satisfiability uses the canonical-instance test:
  - each unified variable is frozen to its own constant, except where SAME applies;
  - the steps are ordered by a linear extension of the BEFORE graph;
  - every constraint is checked, negated ones included.
- Refusals are 409s, each with its witness: PRECEDENCE_CYCLE, ROLE_KIND_CONFLICT, DISTINCT_ROLES_UNIFIED, SAME_DISTINCT_CONFLICT, NEGATION_CONTRADICTED.

THE CHECK. Computed on read and never stored. It is the engine's bound evaluation: the author's own acts bind every role and every step, so it checks each atom and searches nothing. It reads the book as CLOSED relations, each read one past its cap, and takes the same number of statements at 50 beats as at 2,000. It runs at the request caps, under a per-process slot (`PATTERN_CHECKS_PER_PROCESS` 2; past it 429 PATTERN_CHECK_BUSY with Retry-After).
- STORY constraints are checked against `BeatRank`.
- TELLING constraints are checked against `SceneRank` only for steps whose beats have linked scenes; otherwise they are NOT_ASSESSED.
- Any order constraint that touches an unplaced beat is UNKNOWN ("place the beat to check the order").
- A constraint about a WORLD_RULE's meaning ("the punishment fits the fault") is NOT_ASSESSED.
- GAPS:
  - a role unbound;
  - a step no beat realizes;
  - a tie between bound roles with no relation of the mapped type;
  - a bound role whose `role-fields.json` fields are empty.
- CONFLICTS:
  - realized steps out of story order;
  - two DISTINCT roles bound to one element;
  - a NOT that the book's closed relations break.
- Each gap and conflict carries its witness, naming the rows.
- A plan with no pattern reads NOT_ASSESSED.
- A plan with nothing bound gives no satisfaction verdict, but still lists its unbound roles as gaps.
- A truncated check claims no absence.
- Pinned patterns:
  - one mounted under the same key and another hash reads "the pattern changed since you added it", and Re-pin is offered;
  - when the catalogue does not mount, the plan reads NOT_ASSESSED CATALOGUE_NOT_MOUNTABLE, never "changed".
  Nothing is written unasked.

LOCKS: map → names → order → plan (`recombination-plan:<planId>`) → element → relation, audit last. A plan write locks its bound elements FOR KEY SHARE before touching the plan's own rows.

PAGES.
- The book's Patterns tab, `/w/[workspaceSlug]/books/[bookId]/patterns`: `bible.view` reads; `patterns.plan` changes.
- From the catalogue page (8.2), "Use in a book" picks a book; "Use in a new book" creates one (`books.create`, the plan's book limit, the author typing the title).
- Every write goes through the book scope, 7.1's writability seam, and the `PATTERN_PLANS` feature asked at the usecase.
- The plan page shows:
  - its patterns;
  - its roles, bound through a kind-filtered picker;
  - its steps, linked to existing beats;
  - its gaps and conflicts, each linking to the row it names.
- A screen reader can read it as a list, and it renders at 360 px.
- A collaborator with `patterns.plan` pins catalogue patterns only.

DEPLOY 1 OF 2 (readers only).
- `BibleVersionSource.PATTERN` and `QuestionGenerator.PATTERNS`, each in its own `ALTER TYPE … ADD VALUE` file.
- `sourcePatternStepId` and `sourcePatternPin` on BOTH BibleEntryVersion and BibleRelationVersion.
  - No foreign key: history outlives the plan, as `sourceSceneId` does.
  - A CHECK pairs source PATTERN with both columns non-null.
- Readers are taught:
  - the history pane;
  - the AI-use record (a PATTERN entry in `SOURCE_WORDS`; the catalogue patterns a book's plans pin, by key and work title; library patterns counted, never named);
  - the export;
  - the setup sheet's generator reader, with no switch offered yet;
  - the `generatorsOff` CHECKs, widened.
- A guard fails if any code writes PATTERN, PATTERNS, either column, or PATTERNS into `generatorsOff` before 8.4.

CENSUSES:
- the D3 guard's header lists the plan modules as non-writers;
- the research egress classification marks `planTitle` and `planNotes` INDEXED, with the planted-column test;
- the export, deletion, sanitiser, privacy-sinks, archive-coverage, schema-index, find-many and RLS censuses classify every new model and column;
- plan edits count as saves for the idle clock (D44), and join `lastSaveAt` with their index;
- the page is EXEMPT in the help-site test (D51), and gets its bundle-budget entry, its `.zap/seeds.txt` lines and its ClientMessages namespaces.

TESTS:
- composition refusals, with their witnesses;
- satisfiability over seeded plans;
- the check at 50 and at 2,000 beats, in the same statement count;
- deleting a bound element and a realizing beat: no failure, the plan's version bumps, and the step reads OPEN, "its beat was deleted";
- an unplaced beat reads UNKNOWN, and TELLING reads NOT_ASSESSED with no scenes;
- binding a role while its element is deleted: no 40P01;
- rendered tests and E2E.
```

### 8.4 Proposals on the plot board, and the PATTERNS generator (deploy 2 of 2; D55, D59, D62)

```text
Turn a plan's gaps into structure the author accepts one by one, and into questions.

PROPOSALS. `PatternProposal` is workspace- and book-scoped like 8.3's tables. Its kind is a TEXT code under a CHECK: NEW_BEAT, NEW_ELEMENT, NEW_RELATION or NEW_THREAD.
- Proposals are made by CODE from the check's gaps when the author asks ("Propose structure", `patterns.plan`, `PATTERN_PLANS`). A model never makes one.
- At most 60 may be pending a plan, one per step, role or tie (a partial unique index).
- A rejected proposal is not made again unless the author changes its step, role or tie.
- A proposal holds codes and ids only, and is decided once (by trigger).
- Production makes no proposal from an unreviewed table (D62).

From each gap:
- A step no beat realizes proposes a PLOT_BEAT:
  - its act from the step's place among the realized steps;
  - its beat function from `move-beat-function.json`;
  - placed after the beat realizing the step before it and before the next (D25).
- An unbound role proposes an element of its kind.
- A tie gap proposes a relation of the mapped type, declared by one of the two kinds, or `related_to`.
- A move listed in `move-thread.json` (a new table on D62's list) proposes a PROMISE, CLUE or OPEN_QUESTION thread.

Each proposal is shown as a GHOST of a new kind in `GhostLayer`: drawn from React state, never a store record, behind its own error boundary, labelled with the move's neutral label and the bound roles' names. It is also listed under "From your patterns" in `PendingStructureList`, and that list is the record. Every ghost action has an equivalent in the list.

ACCEPTING, one by one and never in bulk (`bible.edit`, the book scope, the writability seam, `PATTERN_PLANS`).
- The dialog:
  - the author TYPES the name of a new beat or element, or the title of a new thread. The field starts empty; the pattern's label is shown beside it as a hint and is never put into it;
  - the choices code has made (act, beat function, relation type, thread kind) are shown pre-filled and editable. What the author leaves or chooses is what is stored (D55).
- The write goes through the existing paths:
  - `createElementInTx`, with only the name and the chosen choice fields;
  - the order move, with D25's refuse-and-ask (409 SLOT_CHANGED, the author choosing the place);
  - `createRelationInTx`, with no note;
  - the thread create.
- It writes one version of source PATTERN on BibleEntryVersion or BibleRelationVersion, naming `sourcePatternStepId` and `sourcePatternPin`.
  - This is held by the CHECK `BibleEntryVersion_pattern_names_step` and its relation twin.
  - An insert trigger refuses a step of another book.
  - A thread has no version table; its audit row names both.
- The step's beat (REALIZED, derived) and the proposal's decision are written in the same transaction, after the bible writes and before the audit.
- Locks follow 8.3's order. Reconcile's acceptance of a step session's beat takes the same plan lock.
- A step holds one beat, whichever route proposed it (409 STEP_TAKEN).
- No prose field is filled; the frontier asks every one (rule 5).

NO CATALOGUE TEXT ON AN AUTHOR PATH.
- No word of a catalogue work, a gloss, a definition or a label ever reaches a bible column, a thread, a question or an answer, or the data blocks of any author-path model prompt.
- QUESTION_PROMPT, RECONCILE_PROMPT and every other existing prompt stay unchanged in Phase 8.
- A guard holds that no module reachable from an author-path model seam imports the catalogue loaders, the vocabulary's labels or definitions, or a library text reader. The seams covered: interviews, reconcile, research, the draft reading, continuity, the stress test, the gap hunt and materials.
- A marker is planted in a catalogue fixture's texts, labels, definitions and glosses, and the whole flow is run. The marker must be found in no author table, and in no request body the fake Messages API received from those features.

THE PATTERNS GENERATOR (4.4's machinery). `QuestionGenerator.PATTERNS` is written from here, and the setup sheet now offers it as a switch.
- A plan session: SELECTION over the plan's bound elements, with `InterviewSession.recombinationPlanId` (a CHECK allows it with SELECTION only).
- A step session: BETWEEN, over a slot the plan defines:
  - after the beat realizing the step before it, before the next, in the step's act;
  - or at the end of the order, when no step is realized.
  It uses `resolvePlanSlot`, with SLOT_CHANGED as in D25. Its subject is the beat not yet created (`aboutPending`), and it records `InterviewSession.patternStepId`.
- Candidates:
  - a bound role's empty `role-fields.json` fields;
  - the empty fields of a realized step's beat.
  An unbound role is never asked about. It is a gap the plan shows and a NEW_ELEMENT proposal fills, so the generators' invariant stands: questions only fill template or relation fields, or decide facts.
- Questions are worded BY CODE (`src/lib/patterns/wording.ts`, D59), never quoting a catalogue work or naming its figures.
- They are scored by `value.ts`, held while a proposal for their field is pending (D30 A), passed through the hard repetition gate, and can be switched off (`generatorsOff`).
- A step session's answers may lead reconcile to propose the step's beat as a NEW_ELEMENT citing them (rule 2).
- Downgrade: after one that removes `PATTERN_PLANS`, a PATTERNS session pauses by name (`PLAN_PATTERNS` in `PLAN_STOP_LIMITS`, worded). Plans stay readable; proposals are neither made nor accepted (PLAN_FEATURE_REQUIRED).

TESTS:
- each proposal kind accepted by typing, and a changed choice stored as the author chose it;
- a rejected proposal is not made again;
- PATTERN versions on both tables name the step and the pin, and outlive the plan's deletion;
- STEP_TAKEN under concurrency: one wins, the other gets 409, and there is no 40P01;
- the marker;
- the generator never asks a stored field;
- the downgrade pause;
- rendered and E2E specs that bind a role, accept a proposed beat by typing its name, and answer a step's session;
- D3 holds.
```

### 8.5a The workspace pattern library: tables, upload and executor (deploy 1 of 2; D57, D58, D66)

```text
Lay the workspace pattern library's tables, its upload and its long-job executor. Nothing dispatches a job yet.

SCHEMA (`prisma/schema/patterns.prisma`).
- Workspace-scoped, with FORCE RLS (`workspace_isolation`, `superuser_bypass`).
- A RESTRICTIVE policy `library_full_member` on every library table refuses every read and write while `app_book_scope_actor()` is a collaborator.
- No library row carries a bookId.

The tables:
- PatternWork:
  - `workTitle`, encrypted;
  - domain;
  - `rightsBasis`, OWN_WORK or PUBLIC_DOMAIN (D57). For PUBLIC_DOMAIN, the declared author's and any translator's death years, which a CHECK holds to more than 70 years before 1 January of the declaring year;
  - `keepText` (D57).
- PatternWorkChunk: encrypted text and heading path, offsets, a unit label.
- PatternRun, one row a run:
  - kind DISSECT, ABSTRACT or MATCH;
  - its claim and `heartbeatAt`;
  - cursor, estimate, the confirmed "at most", spend and outcome;
  - prompt version, coverage and metrics, as codes.
- PatternWorkEntity: name (encrypted), kind, a keyed name hash.
- PatternOccurrence and PatternOccurrenceRole:
  - a code and a chunk, with verified offsets;
  - an encrypted quote (at most 300 characters) and gloss;
  - flags;
  - PENDING until the author decides.
- StoryPattern:
  - label and definition, encrypted;
  - the rule as codes and role keys;
  - origin DISSECTED, ADOPTED or COMPOSED;
  - PROPOSED until accepted. An accepted version is frozen by trigger, and an edit makes a new version.
- StoryPatternEvidence.
- PatternMatch: stored witnesses by stable keys, with `TENSOR_LOGIC_VERSION`.

UPLOAD (`…/patterns/works/upload`).
- The route is outside the proxy. The matcher, `UPLOAD_ROUTE_SOURCES`, `UPLOAD_ROUTE_TEMPLATES` and the upload-routes census change in one commit.
- It goes through `withSourceUpload` and 4.0's readers (`parseSource` in its workers, `chunkBlocks`, sanitising).
- It needs `patterns.dissect` and Pro's `PATTERN_DISSECTION`.
- Limits: 20 MB a file, at most 20 works a workspace.
- The rights declaration is required, and shown with its rule.
- The work is never stored as a file. It is never part of any book's source set, the retriever, the Facts page or word search.
- D66 decides each new column's research egress classification.
- THE EGRESS FILTER (D66). For an OWN_WORK work, the upload builds a keyed shingle filter in its own transaction: the work's text shingled exactly as research's egress index shingles (`src/lib/research/query-egress.ts`), each shingle hashed under a workspace subkey (`workspaceSubkey`), stored in `PatternWorkShingle` (FORCE RLS, `library_full_member`, deleted with its work). The research brief gate reads it beside each book's index, for a full member's brief only: a collaborator's brief is never held to works it is never shown, since a refusal would reveal them, as the bio is handled (A-76). A PUBLIC_DOMAIN work gets none, with the reason recorded. Tests: a full member's brief quoting an own work is refused BRIEF_QUOTES_BIBLE; a public-domain work's words pass; a collaborator's brief is not refused by a work; the filter goes with its work and with the workspace.

THE EXECUTOR. `pattern-work` (payload ids, `attempts: 1`) joins `LONG_JOBS` and the executor registry, with every long-job obligation:
- `long_jobs_in_flight` extended by a forward migration, with its SECURITY DEFINER census entry updated;
- a stale bound that ends CLAIM_EXPIRED;
- `skippedDeletedWorkspace`, with `tests/integration/deleted-workspace-jobs.test.ts` naming the job;
- `jobShutdownSignal` and `abortRunningJobs`;
- the requester's membership and `patterns.dissect` read again when it runs (`memberMayStillAct`, REQUESTER_NOT_PERMITTED);
- the plan asked again (PLAN_EXCLUDES_PATTERN_DISSECTION);
- the "Releasing" section of `docs/deployment.md` (`tests/unit/platform/jobs.test.ts`);
- the help page's long-job bound (`long-job-bound-help.test.ts`).

`pattern-match` (on the main queue, no model, job caps) is registered too. Nothing enqueues either job in this deploy.

CENSUSES:
- the encryption manifest and sanitiser coverage;
- archive coverage (READ by a workspace reader), deletion, and the privacy-sinks markers through the upload;
- RLS coverage, the new policy included;
- the schema index and find-many checks;
- occurrence decisions count as saves for the idle clock (D44).

TESTS:
- two-workspace isolation;
- a collaborator reads and writes no library row, while an OWNER and a READER read it;
- the rights CHECK;
- the executor's refusals with no dispatch path: a deleted workspace, a stale claim, a removed requester, a downgraded plan;
- the upload's refusals, worded.
```

### 8.5b The workspace pattern library: dissection, review, abstraction and matching (deploy 2 of 2; D57, D58, D63, D66)

```text
Turn the library on: dissection of the workspace's own works with 8.1's prompts, review, abstraction, matching, adoption and composition.

DISSECTION. A `pattern-work` run of kind DISSECT. The work is dissected as `work: { own: true }`, its `workUnits` the work's stored unit list, under any keys.
- It starts only on the author's confirmation of its "at most": 2.1's worst case over the very requests (409 ESTIMATE_CHANGED otherwise). The confirmation is shown with the expected cost per 100,000 words, and becomes the run's budget.
- It is held to `assertLongJobRoom`.
- Per unit, it:
  - charges `chargeModelCalls`;
  - asks the ceiling and the kill switch;
  - asks the dissection's MONTHLY SHARE (D58). That share is the purpose `patterns.dissect`, a fraction of the month's ceiling, checked before each call and again by the ledger under its spend lock. Past it the run stops MONTHLY_SHARE, and is resumable.
- It resumes from its cursor.
- It refuses unevaluated prompts (503 PATTERN_DISSECTION_NOT_EVALUATED, D11).
- A unit the model declined is marked read, counted, and worded on the work's page.
- The work's coverage is recorded.

REVIEW. Occurrences are accepted or rejected one by one, or in bulk for exactly those the page displayed (a signed view token, as 4.0's facts use). A flagged occurrence is never accepted in bulk.

ABSTRACTION ("Find patterns"). A run of kind ABSTRACT:
- on the deep tier (DEEP_TIER), with its own confirmed "at most";
- over the accepted occurrences, in 8.1's windows;
- each proposed pattern verified over the whole work and checked against the generality floor;
- a pattern enters the library only when the author accepts it (rule 1).

MATCHING. Accepting a pattern, or any change to a work's occurrences, enqueues `pattern-match`. That job evaluates the pattern over the catalogue works and the library's works, at the job caps, and stores PatternMatch rows. Pages read those rows; no match runs on a request.

ADOPT AND COMPOSE (D63).
- Adopt: copy a catalogue pattern into the library (origin ADOPTED, its `key@hash` kept).
- Compose: save a plan's composed rule as a library pattern (origin COMPOSED, with its component pins as its evidence).

PLANS.
- A full member holding `patterns.library` may pin a library pattern's version. A collaborator may not (LIBRARY_NOT_SHARED).
- A plan pinning one shows a collaborator its steps and gaps as codes, from the plan's own rows. The pattern's label reads "a pattern from the workspace library" (`libraryPatternWithheld`).
- Share links never show plans, patterns or occurrences.

THE AUTHOR'S TEXT.
- D66's egress filter (built at upload in 8.5a) is read by the brief gate from this deploy on.
- D57's "Discard the text, keep the quotes" is offered per work.
- A workspace's patterns never leave it, and never feed the built-in catalogue.
- No library row is a vector source in Phase 8.

PUBLIC PAGES AND LEGAL. Each item is marked [COUNSEL], kept in `messages/patterns/en.json`, and rendered only while PATTERNS is on (D51).
- Privacy page: what is kept for a dissected work, for how long, and that it is sent to Anthropic under the configured retention mode (D5).
- Terms:
  - the upload warranty and declaration, and what a false declaration leads to;
  - how the built-in catalogue's labels and definitions may be used.
- The AI-use page, and the record's fixed paragraph.
- The sub-processor wording (Anthropic receives the works the author chooses to dissect), with `tests/unit/legal/sub-processors.test.ts` updated.
- `docs/legal/records-of-processing.md` and `dpa.md`.
- `docs/your-data.md`.
- The full export carries the works' kept text, the occurrences, the patterns and the plans (archive coverage). The workspace purge takes every row.

TESTS:
- the privacy-sinks markers through the upload, the dissection and the abstraction;
- the injection corpus through the real usecases, with two workspaces;
- a collaborator's view withheld: `api-route-authorization`, and two-reader tests;
- takedown: removing a work removes every occurrence, every pattern accepted from it, every match and every suggestion; a plan that pinned one reads "removed"; the removal is audited;
- the monthly share and the downgrade;
- E2E.
```

### 8.6 Graded substitution (D56)

```text
Add graded substitution: the formalism's temperature, as suggestions only. No model is called.

THE TABLE (`src/lib/patterns/relations/substitutions.json`, joining D62's list).
- Sparse rows, written by hand. Each row gives:
  - a code, and the code it may stand for;
  - a slot map (which slot of one is which of the other);
  - a grade in thousandths, at most 950;
  - a one-line reason. For example: "instruct" for "guide", traveller and ward mapped, grade 700.
- A reviewer may lower a grade, saying why.
- Embeddings may suggest candidate rows offline (`npm run patterns:substitution-candidates`):
  - from our own definitions only;
  - through the deployment's own TEI model (nomic-embed-text-v1.5) or a local copy, never an external API.
  Every row is still the reviewer's.

SCORING, in the engine (8.0's integer path):
- An atom scores 1,000 when exact; otherwise its best applicable row's grade.
- A witness scores the product of its atoms, rounded down to thousandths at each step, in atom order.
- BEFORE, DISTINCT, SAME and INSIDE stay hard (0 or 1).
- A pattern scores its best witness: a max, never a sum, so weak witnesses do not add up.
- Rows below the table's floor are absent, so softened relations stay sparse.
- Every match lists the rows it used.
- A temperature T from 0 to 0.5, in steps of 0.05, shows a match scoring at least 1,000 × (1 − T).
- T = 0 shows exact matches only, and a property test holds it equal to the exact path.
- No transcendental function decides anything.

USES. On a pattern's page, "may also be found in", listing graded matches:
- across the catalogue works, for every `patterns.view` reader (computed at build and recorded);
- across the library's works, for `patterns.library` holders only (computed by `pattern-match` and stored).
Each match shows its substitutions and is labelled "suggested, not checked", with a temperature control. A graded match never enters a pattern's evidence, never satisfies or fails a plan's check, never makes a proposal, and never counts as found.

EVALUATION.
- A DEVELOPMENT set of reviewed cross-work pairs chooses the grades and the default T:
  - the consultation at the threshold against the descent with a guide;
  - the escort of the suitors' shades never pairs with a descent;
  - 8.1's near misses stay below the bar.
- A HOLDOUT is frozen, with its digest committed, before any grade is chosen. It is run once per candidate table, and its result is reported as counts with the cases (k of n), not as a rate, while n is small.
- A counted test pins the holdout's result. A change to the table is measured on a new holdout.

WORDING. The product says "graded substitution over a reviewed table". The developer docs say it is soft unification over predicate symbols, the project's own design after the paper's temperature, and not reasoning in embedding space.

TESTS:
- every score is at most 1,000;
- a score is exactly 1,000 when an exact witness exists;
- adding an unrelated weak witness never raises a score;
- the slot map is enforced;
- the table's grades are in range;
- library suggestions are withheld from a collaborator;
- the holdout's result is pinned.
```

### 8.7 Expository works (D60, D61)

```text
Bring non-fiction into the same machinery, as far as it can go without non-fiction bible kinds.

VOCABULARY (the EXPOSITORY domain, in our own words, scanned):
- roles: the author's voice, the reader, an opposing view, an authority, the subject;
- moves: make a claim, give a reason, cite evidence, define, illustrate, concede, raise an objection, answer it, qualify, map the field, find the gap in it, take the gap, promise the reader, keep the promise;
- ties: supports, attacks, elaborates, contrasts.

FINDINGS. The engine reports these over a dissected work. Each is a query with a negated atom, so it is worded "not found in the dissection", and it is given only over a work whose coverage is complete (hazard 12):
- a claim where no reason or evidence was found;
- an objection where no answer or concession was found;
- a promise to the reader where no keeping was found;
- a term used before any definition was found.
Over partial coverage, each reads UNKNOWN, naming the units not read.

DISSECTION. It reuses 8.1's prompt shape, with the expository vocabulary in its template. It therefore has its own prompt version, content hash, set and gate, and its own REAL-MODEL record in this pull request (D67).
- Its bar is graded on original synthetic essays.
- Gold passages from Mill's On Liberty (1859), chapter 2, stripped as the catalogue's texts are, are a report beside the record.

SHIPS NOW: an author uploads an expository work to the library (8.5a), dissects it (8.5b), and reads its occurrences and findings on the work's page ("4 claims where no support was found", each citing its passage).

WAITS for Phase 9's non-fiction mode:
- plans and proposals into a book (the bible's kinds are fiction kinds, so a role has nothing to bind to);
- a built-in expository catalogue;
- reader promises carried into StoryThread.

TESTS:
- each finding, over complete and over partial coverage;
- the records current;
- the injection corpus's PATTERN_DISSECT surface, run with the expository template;
- the work's page rendered, and EXEMPT until 8.H.
```

### 8.H Hardening

```text
Harden Phase 8 before PATTERNS_RELEASED turns true (D51, D65).

1. Injection. Every case of the corpus goes through PATTERN_DISSECT, PATTERN_ABSTRACT and the expository prompt:
   - against the compromised fake model;
   - against the real usecases, with two workspaces;
   - nightly, against the real model.
   This includes the cases that tempt a framework stage name or an index number.

2. Bounds, by counted work:
   - a 1,500-chunk work: its estimate, cursor and abstraction windows;
   - the engine at every cap, job and request, with the cut named;
   - a plan's check at 2,000 beats, in the same statements as at 50, and under its per-process slot;
   - the false-complete and false-presence rates both 0, over seeded cut programs;
   - witnesses identical across processes, and across releases of one `TENSOR_LOGIC_VERSION`, by stable key.
   - a recursive round's work proportional to its delta times the rows it matches (delta-driven probing, #209), with the engine's row in `docs/tensor-logic.md` first and `TENSOR_LOGIC_VERSION` moved.

3. Isolation:
   - the library is unreachable from another workspace, and to a collaborator, by RLS and through every route;
   - plans are under `book_scope`, with RLS coverage;
   - share links show nothing of plans, patterns or occurrences;
   - a library pattern's words are withheld wherever a collaborator reads a plan;
   - the privacy-sinks markers go through every new path.

4. Data:
   - the full export carries the library and the plans, and the import reads neither;
   - a workspace purge leaves zero rows;
   - a book's deletion and restore take and return its plans;
   - the backup and restore drill covers the new tables.

5. Provenance and D3:
   - no pattern module reaches the scene-text writer;
   - no proposal fills a prose field;
   - the marker planted in the catalogue's texts, labels, definitions and glosses, and in a library work, appears in no author table and in no author-path model request;
   - every PATTERN version names its step and its pin.

6. Licence and wording:
   - the strip scan, over every file under the catalogue directory in the BUILT IMAGE and over the published help site;
   - the line counts and the text hashes;
   - the framework-name scan, over the vocabulary, the tables, the catalogue's patterns, `messages/patterns`, the wording and the help guide;
   - the label refusal list, against planted index numbers and stage labels;
   - every passage shown names its translator and its work.

7. Rights and takedown:
   - the rights declaration and its death years are enforced end to end;
   - removing a work removes everything derived from it, as 8.5b states, audited.

8. Records:
   - every prompt's hashes and the catalogue's are current;
   - the mount gate refuses a changed file, an unreviewed or re-hashed occurrence or table, and a record that is not the one pinned.

9. Zero is never complete:
   - an empty work;
   - a plan with nothing bound;
   - a catalogue that mounts nothing;
   - a substitution holdout with no pair.

10. Pages:
   - axe;
   - the keyboard path, with every ghost action available in the list;
   - 360 px;
   - the bundle budget, with the engine out of every route's first load;
   - the DAST seeds.

11. The penetration test (7.H item 1) covers the pattern surface with PATTERNS on: the library upload route outside the proxy, the review page, plan writes and the engine on the request path. If the launch's test predates Phase 8, that surface is re-tested and its high and medium findings fixed.

12. Release:
   - `docs/user/patterns.md` and its how-tos are written and published (they are in `PATTERN_REVIEWED_PATHS`, so the launch's trademark review is not reopened): PAGE_GUIDES entries replace the EXEMPT ones, and `site/manifest.json` is updated. Each pattern how-to is named `docs/user/how-to/patterns-<topic>.md` (8.0 fixed the convention; `tests/unit/launch/repo-gates.test.ts` refuses a pattern page named otherwise, because only that name is excluded from the launch's trademark diff);
   - counsel's pattern sign-off is recorded over PATTERN_REVIEWED_PATHS, the legal pages' pattern sections included;
   - then, in a commit of its own, `PATTERNS_RELEASED` becomes true and the `patterns-off` launch-day gate is removed. The release test refuses that commit unless the sign-off stands at it and 7.H items 1 and 12 are recorded.
   The owner then sets PATTERNS on.
   Two things 8.0 found, settled when 8.H starts:
   - The release test reads the history (the sign-off's commit must be an ancestor of HEAD), and CI's Test job checks out at depth 1, where it fails closed (`REVIEW_COMMIT_NOT_FOUND`). The release commit's pull request first gives the Test job's checkout `fetch-depth: 0`, with the matching change to `tests/unit/ci-workflow.test.ts`.
   - As built in 8.0, the test judges every commit while `PATTERNS_RELEASED` is true, not only the one that sets it, so after release a penetration-test record past its age or a pattern-wording change without a new sign-off would fail every pull request's Test. Whether to keep that or to judge only the commit that flips the constant is the owner's, asked when 8.H starts.
```
