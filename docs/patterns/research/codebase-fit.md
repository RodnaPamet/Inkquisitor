> **A research record of 27 December 2026, not maintained.** Written for the story patterns phase ([`../ROADMAP.md`](../ROADMAP.md)) by one of four research agents. It records what was found and how sure each finding is; where it differs from the build specification or `docs/ROADMAP.md`, those win.

# Pattern library (dissect, store, recombine): codebase survey and proposal

I read CLAUDE.md, the whole of docs/ROADMAP.md (D1–D50, the rules in §3, Phases 0–7, Phase 8 "After launch", §5) and the code paths cited below. I modified nothing.

**Where the roadmap stands.** Phases 0–7 are built. What stays open is owner, counsel and vendor actions: counsel's trademark sign-off, `LEGAL_PAGES_DRAFT`, backups, staging, the owner's own test. So the feature fits as a new scheduled phase. The next decision number is D51. Phase 8's "Non-fiction mode" bullet overlaps this feature (§11).

## 1. Source library (4.0): reuse its pipeline, put dissection beside it

**Upload to chunks.** This part can be reused unchanged.
- The routes go through `withSourceUpload` (`src/lib/sources/upload-admission.ts`). The upload is admitted, paced and virus-scanned.
- `parseSource` (`src/lib/sources/parse.ts`) sniffs the format from the bytes (DOCX, Markdown, TXT, EPUB, PDF; no OCR). The PDF and DOCX readers run in bounded workers (`parse-worker.ts`, `scripts/{pdf,docx}-text-worker.mjs`). EPUB and DOCX are read through `readZipPaced`.
- `chunkBlocks` (`src/lib/sources/chunk.ts`) cuts 1–2k-token chunks along headings. A source may make at most 1,500 chunks (`CHUNKS_PER_SOURCE_MAX`, `vocabulary.ts`). The Odyssey or the Divine Comedy in English translation is about 100 chunks.
- Only the encrypted, sanitised chunks are kept, never the file (`prisma/schema/sources.prisma`: `Source`, `SourceChunk`; manifest entry `SourceChunk: ['text','headingPath']`).

**Ingestion.** `executeSourceIngest` (`src/app-layer/usecases/source-ingest.ts`) works in four steps:
1. It claims the source and re-reads the requester's membership.
2. It embeds the chunks through `getVectorRepository()`.
3. It makes one fast-tier `callStructured` per chunk, resumable on `extractedAt`. Each call is preceded by `chargeModelCalls`, the confirmed budget and the abort signal. 2.1 handles the ceiling and the kill switch.
4. `validateFacts` (`src/lib/sources/validate.ts`) runs over the answer, and each quote is checked by `locateQuote` (`src/lib/sources/quote.ts`). Facts are written as `StoryFact` rows of kind SOURCE_CHUNK, PENDING until the author decides.

**Gates and bounds around it.**
- The cost confirmation is `confirmWorstCaseMicroUsd` in `dispatchIngestion` (`source-library.ts`, 409 ESTIMATE_CHANGED).
- The D11 gate is `extractionGate` (`src/lib/sources/record-gate.ts`).
- The job runs on the long queue (`LONG_JOBS = ['source-ingest','research-run','stress-test']`, `src/app-layer/jobs/types.ts:467`; `LONG_JOB_CONCURRENCY = 3`).
- It is held to the workspace bound `LONG_JOBS_IN_FLIGHT_MAX = 2` through `assertLongJobRoom` (`usecases/long-jobs.ts`). That counts through the SECURITY DEFINER `long_jobs_in_flight` (migration `20261223150000`).

**Why dissection must not live inside the book or series library.** `bookSourceSet` (`usecases/source-common.ts:98`) puts every source in a book's own library into that book's set. The retriever then reads every chunk of the set lexically, ingested or not (`source-retrieval.ts:339-357`). So an Odyssey uploaded to a book's library would feed Homer's passages into that book's question generator and fact checks.

**Recommendation.** Reuse upload → parse → chunk → encrypt → embed unchanged, but under a new library scope, REFERENCE.
- `SourceLibraryScope` is an enum (`enums.prisma:336`), so the new value ships in two deploys (`docs/deployment.md` "Releasing").
- A REFERENCE source is never in any `bookSourceSet` and is refused fact ingestion by name.
- Dissection is its own pass, beside ingestion: its own job, prompts and tables.
- Pattern instances must not be `StoryFact` rows. The frontier's checks, the continuity check and the retriever all read live facts, so a fact about Odysseus would pollute the author's canon.

## 2. Facts, continuity, and the closed set of kinds

**Fact model.** `StoryFact` (`sources.prisma`) is one table of kinds held by CHECK `StoryFact_kind_columns`. Predicates are a closed list (`FACT_PREDICATES`). A confirmed fact answers a template field only through `PREDICATE_FIELDS`, which is a reviewed, explicit table.

**Threads and contradictions.** `StoryThread` (PROMISE, CLUE, OPEN_QUESTION) and contradictions as `StoryFactProposal` are in `prisma/schema/continuity.prisma`. Before and after are read from the story order's rank alone (D25). The rule detectors are in `src/lib/continuity/rules.ts`.

**Story order.** `BibleElement.orderRank` is a fractional rank (`src/lib/bible/story-order.ts`), held to `ORDERED_KINDS = ['PLOT_BEAT','TIMELINE_EVENT']` (`src/lib/bible/kinds.ts`). A move takes the order lock and the element lock (`usecases/bible-order.ts`). A spent gap is rebalanced.

**Plot board.** PLOT_BEAT's template (`src/lib/bible/templates/plot_beat.json`) has `what_happens`, `act` (opening / escalation / crisis / resolution) and `beat_function` (sets_up, complicates, reverses, reveals, forces_choice, confronts, settles). Lanes are derived (`src/lib/canvas/lanes.ts`). That field set is a ready landing place for a pattern's steps.

**The kinds are closed.** `BIBLE_KINDS` mirrors `enum BibleElementKind`, and `tests/unit/bible/templates.test.ts` fails if they drift. Adding a kind is:
- an `ALTER TYPE … ADD VALUE` in a migration file of its own (`20261120500000_plot_beat_kind`);
- shipped in two deploys now that production is live: readers first, then writers. A container on the previous image fails every read of a row holding a value its Prisma client lacks.

Recommendation: add **no bible kind**. A pattern is not a part of the author's book; it is a tool beside it. Steps land as PLOT_BEAT elements and roles bind to existing kinds.

## 3. The interview engine: a PATTERNS generator

**How generators work now.** The generators in `src/lib/interview/generators/index.ts` (FRONTIER, LADDER, RELATIONS, SOURCES, CONTINUITY) are pure. Their inputs are loaded and bounded in `usecases/interview-generators.ts`. Each candidate carries a code value score (`value.ts`) and, unless the model words it, its question text from `wording.ts`. `selectCandidates` (`select.ts`) validates, deduplicates and orders them.

The header's invariant is the one that matters here: "Questions only ever fill template fields or relation fields, or decide facts." Rule 5 is held by the frontier (`src/lib/interview/frontier.ts`), the stored-value checks, `withoutRepeats` and the hold on fields with a PENDING proposal (D30 A).

**A PATTERNS generator needs three things:**
1. **A role → field table.** `ROLE_FIELDS` is a reviewed table, like `PREDICATE_FIELDS`: a GUIDE role bound to a CHARACTER targets `role`, `want` and so on; a REALM bound to a SETTING targets `place_type`. A role bound to an element whose mapped fields are stored yields nothing (rule 5).
2. **A subject for an unrealized plan step.** That is the beat not yet created (`PENDING_SUBJECT_ID`, `aboutPending`, `src/lib/interview/subjects.ts`), exactly as a BETWEEN slot works. A step already realized by a beat holding its fields is never asked.
3. **Code wording.** Personas word only the frontier (D30 C, D31).

**Schema cost.** `QuestionGenerator` is a Prisma enum (`enums.prisma:166`), so a PATTERNS value is a two-deploy change. The `generatorsOff` CHECK is widened in a migration. There is a precedent for avoiding the enum: `Question.editorAsked` keeps the FRONTIER value until "a later deploy" (`interview.prisma:265`).

A pattern session should not add an `InterviewScope` value. It should reuse BETWEEN, or SELECTION, with a `patternPlanStepId` column, as `stressTestId` and `staleFlagId` already do (`interview.prisma:75-77`).

## 4. The canvas: ghosts the author accepts

**How ghosts work now.**
- Ghosts are drawn in `OnTheCanvas` from React state (`src/components/canvas/GhostLayer.tsx`, geometry in `src/lib/canvas/structure-preview.ts`). They are never store records, never serialised, saved or snapshotted, and sit behind their own error boundary.
- The plain list (`PendingStructureList.tsx`) is the record.
- Ghosts are fed by `PendingStructureView`, which comes from PENDING `EnrichmentProposal` rows of kind NEW_ELEMENT / NEW_RELATION (`enrichment.prisma`).

**What blocks drawing a plan as proposals.** The deferred trigger refuses a proposal with no answer citation (rule 2). So a recombination plan cannot be drawn as proposals.

**Recommendation.** Plan steps are their own rows (`RecombinationPlanStep`), drawn as a second ghost kind ("open step", with the pattern's neutral step label and the bound role names), listed in the plain list. Each step offers "Ask me about this step":
- That opens a slot session.
- Reconcile proposes the beat as a NEW_ELEMENT citing the answers (the D24 path).
- Accepting it places the beat with D25's "refuse and ask" placement (`usecases/story-slot.ts`: `slotChangeOf`, SLOT_CHANGED).

Today `resolveBetweenSlot` needs two adjacent placed beats of one act. A plan step can sit at an end, in an empty act, or between beats of different acts in the one free order (D25). So that resolver needs a plan-defined slot (after X / before Y / unplaced, in act A). This is the delicate extension.

## 5. D3: what a recombination may and may not produce

**How D3 is held.** `tests/guards/scene-text-stays-off-the-model-path.test.ts` keeps every module that reaches the model away from `usecases/manuscript-text.ts` and the scene and version text methods. Separately, rules 1 and 2 hold the bible: only accepted proposals that cite answers write it.

**Recombination may produce:**
- an ordered plan of steps, each a function code, an act hint, role slots and the catalogue's own neutral label;
- role bindings, chosen by the author directly;
- code-worded questions;
- beats created only through the author's answers and reconcile.

**It must never produce:**
- scene text;
- a beat's `what_happens` written by a model;
- a model-written retelling of the Odyssey in the author's names. That would be bible text with no answer behind it (rule 2), and prose drift against D3.

The D3 guard's model population is derived from the import graph, so new pattern modules are covered automatically. Its header should still list the pattern modules as non-writers.

## 6. Evaluation records a new model feature must join

**What a new model feature must have, one per prompt (rule 9, D11):**
- a set under `<feature>/evals/` with an `evaluation-record.json`;
- a `record-gate.ts` using `deploymentPackRecordMode()`;
- an entry in `GATE_REPORTS` (`src/lib/evals/record-gate-reports.ts`, checked by `tests/unit/platform/startup-record-gates.test.ts`);
- an entry in `EVALUATED_PROMPTS` in `tests/guards/evaluation-records-current.test.ts`, which recomputes `promptContentHash`, `promptFrameHash` and the gate check;
- a flag in `scripts/evaluate-packs.ts` (`npm run packs:evaluate -- --no-packs --<flag>`);
- an input in `.github/workflows/evals.yml`, whose real-model records land by reviewed PR (D19);
- a per-call cost budget enforced before the call (`definePrompt`, tier fast / balanced / deep);
- an injection-corpus surface (`src/lib/redteam/injection-corpus.json`) and a privacy-sinks case.

**What this feature should check by code.** Its grading can be stronger than most: a pattern abstracted from a work must be satisfied by that work's verified instances (§12.3). The graders' rule that a copied reference refuses a record only when every case copies it (CLAUDE.md, 4.H-a) also applies.

## 7. Packs as precedent for shipped, reviewed content

Packs (`src/lib/interview/packs/{craft,personas,relations,scene}/<pack>/`) are a folder each: `PACK.md`, `evals.json`, `evaluation-record.json`.
- They are read from `process.cwd()`, and the Dockerfile copies the directory.
- They are scanned at load (`pack-text-scan.ts`).
- They are mounted only when their record replays and passes (`pack-mount.ts`, `pack-evaluation.ts`).
- Their content hash is pinned write-once on a session (`packPins`), and a changed pack pauses the session PACK_CHANGED.

Two more data-file precedents carry dated, reviewed data with owner review fields left empty: `src/lib/readiness/genre-word-ranges.json` (sources, `verified`, `reviewedAt/By`) and `src/lib/materials/store-limits.json`.

**Recommendation.** The built-in catalogue is committed data with no table: `src/lib/patterns/catalogue/<work>/` with `WORK.md` (provenance), `patterns.json` and `instances.json`. Instances are quotes plus offsets into a pinned public-domain edition, whose SHA-256 is recorded. Patterns are mounted only when all of these pass:
1. the text scan;
2. the framework-name scan;
3. every quote is found in the committed public-domain text;
4. every pattern is satisfied by its own work at T=0 (§12.2);
5. the record is current.

Plans pin `catalogueKey@contentHash` write-once, like `packPins`.

**The texts.** They follow the prose-corpus precedent (`docs/prose-check-corpus.md`, `tests/fixtures/prose-corpus/`): pre-1927 public-domain texts from Project Gutenberg with its trademark stripped, held by a test, and a size cap. Candidates are Butler's Odyssey (1900, prose) and Longfellow's Divine Comedy (1867). The build session must confirm the editions and ebook numbers.

**Wording.** `tests/helpers/banned-framework-terms.ts` refuses "Hero's Journey" and "monomyth". Hazard 3 also covers those frameworks' beat labels. The Odyssey's patterns must carry original, neutral labels. `src/lib/patterns/catalogue` must join the scan roots in `tests/unit/framework-names.test.ts` and `TRADEMARK_REVIEWED_PATHS` (`src/lib/launch/repo-facts.ts:41`).

## 8. Privacy and multi-tenancy

**Global rows.** `GLOBAL_MODELS` (`src/lib/db/rls-tripwire.ts:40`) is a review decision that no workspace data ever lives in a table. A committed-data catalogue needs no such entry, which is a reason to prefer data over a table.

**Every new table is workspace-scoped.** It needs:
- FORCE RLS with `workspace_isolation` and `superuser_bypass` in its migration (`tests/integration/rls-coverage.test.ts`, `tests/guards/rls-migration-coverage.test.ts`);
- a RESTRICTIVE `book_scope` policy if it has a `bookId` or is reached through one (`tests/helpers/book-scope.ts`; a NULL `bookId` passes);
- indexed foreign keys (`schema-index-coverage`) and bounded reads (`find-many-bounded`).

**Encryption and sanitising.** Author or third-party text is listed in `src/lib/security/encrypted-fields.ts`. (Correction, from the build specification's review: in Inkquisitor a field is encrypted only on the model that lists it (`src/lib/db/encryption-middleware.ts`), so column names need not be unique across models; the "CRM note" this sentence cited is inflect-compliance's.) Each listed field is classified in `tests/guards/encrypted-field-sanitiser-coverage.test.ts`.

**Egress index.** Every encrypted column is classified in `tests/helpers/research-egress-classification.ts`:
- reference-work instances and entities are `THIRD_PARTY`;
- dissection output is `MODEL_WRITTEN`;
- a plan's own notes are the author's and `INDEXED`.

**Export and deletion.**
- Every model is classified in `tests/unit/export/archive-coverage.test.ts`: plans READ by a book reader, the library by a workspace reader (like `SeriesExportReaders`).
- Every row cascades from `Workspace`; `workspace-deletion.test.ts` counts zero rows per `workspaceId` model.
- Plans also cascade from `Book`.

**Vectors.** Optional later: a new vector source model joins `VECTOR_SOURCE_MODELS` (`vector.repository.ts:132`) with both triggers (`tests/guards/vector-source-registry.test.ts`, `embedding-deletion.test.ts`).

## 9. Plans and bounds

**Plans.** `PLAN_FEATURES` (`src/lib/billing/plans.ts:44`): EXPORTS_ALL, DEEP_TIER (Author and Pro), STRESS_TEST, PANEL, COLLABORATORS, SHARE_LINKS. A book-level abstraction call is deep-tier, so it falls under DEEP_TIER. Browsing the catalogue and building plans needs no model and can be on every plan. A pattern feature key is an owner choice.

**Bounds.** Dissection is a long job: `assertLongJobRoom`, a stale bound ending CLAIM_EXPIRED, `skippedDeletedWorkspace`, `jobShutdownSignal`, and the `long_jobs_in_flight` function extended in a forward migration. Adding a new job name is also a release-order note: a rolled-back long worker drops jobs outside its list. No stream is needed; composition is code within the request.

## 10. Help site

`site/manifest.json` is an allowlist, and new guides go in "Your book".

`tests/unit/help-site-page-guides.test.ts` maps every `page.tsx` to a guide and a phrase (`PAGE_GUIDES`), or to `EXEMPT` with a reason, and refuses source paths, API routes and permission keys in `docs/user/`. That means `docs/user/patterns.md`, how-tos, and entries for the pages, e.g. `/w/[workspaceSlug]/patterns` and `/w/[workspaceSlug]/books/[bookId]/patterns`.

`messages` and `docs/user` are both counsel-reviewed paths. Any change after counsel's sign-off reopens the trademark gate (`REVIEWED_PATHS_CHANGED`).

## 11. Prior art in the repository

- **Non-fiction.** Only Phase 8's bullet "Non-fiction mode: argument, evidence, reader promise, chapter outcomes", and a mention in `docs/legal/dpa.md`. The bible kinds are fiction kinds.
- **Motifs.** These exist as TEXTURE fields (`motifs`, `motif_visibility`, `motif_development` in `templates/texture.json`). There is no archetype or pattern model.
- **Tensor Logic.** It has been tried here already:
  - `docs/reasoning/REVIEW.md` reviewed an earlier "Tensor Logic implementation roadmap". Its verdicts: benchmarks were circular (C1); timed gates measure noise, so gates must use counted work (C2); "exact" holds only over a named relation with provenance and a reviewer (C3); bounded reads need a one-past probe and a named cut (C4); a shared package conflicts with D6 (C5); and "the plan is better read as 'make bounded reads honest and joins explainable' than as an application of Tensor Logic" (C7).
  - What came of it: `src/lib/continuity/history-select.ts`, a join over a named `RELATED_PAIRS` predicate relation, live since 18 December. Its reviewer was never recorded (`docs/reasoning/ROADMAP.md`).
  - `src/lib/reasoning/reach.ts` was copied from inflect per D6 with its hash pinned. It is a bounded, witnessed, existence-thresholded join across layers ("the sum of products of 0/1 memberships… only support > 0 decides membership"), and is not on a production path.

  So "use TensorLogic" has a house reading already: Datalog-style rules over sparse 0/1 relations, evaluated by honest bounded joins, and held to these review findings.

## 12. Proposal

### 12.1 Placement
Add a new **Phase 8 — Pattern library: dissection and recombination**, and rename "After launch (unscheduled)" to Phase 9. Its "Non-fiction mode" bullet stays there; expository dissection (P.7) depends on it. The phase has subphases P.0 through P.H (numbered 8.0 … 8.H if accepted). Phase 7's build is closed, so rule 8 does not block it. Sequencing against counsel's review is an owner decision (D51 below).

### 12.2 TensorLogic, concretely: the T=0 fragment, in-house
A dissected work is a set of sparse Boolean relations over typed ids:
- `Entity(e, kind)`, where kind is one of the bible's kinds;
- `Step(s, function, position)`;
- `Plays(s, slot, e)`, with slots such as AGENT, GUIDE, OPPONENT, REALM, PRIZE;
- `Precedes(s, s′)`, the transitive closure of position by a fixed point;
- `Causes(s, s′)`, only with a quote.

A **pattern is a rule**: a conjunctive body over those relations with role variables, plus constraints (PRECEDES, DISTINCT_ROLE, SAME_ROLE). It is evaluated as a join followed by an existence threshold, which is Tensor Logic's einsum-then-step on Boolean tensors.

The evaluator is a pure module, `src/lib/patterns/logic/`:
- No tensor library, no dense arrays, no shared package (D6).
- Every relation read is one past its cap and says `truncated`, and a truncated result never claims an absence.
- An empty population is refused.
- Each match carries a deterministic witness: which instance stood for which atom.
- Work is counted, never timed.
- Its correctness is a property test: the join equals exhaustive enumeration on seeded works, as with `reach`.

It is used four ways:
1. **Verify.** A model-abstracted pattern is stored only if its own work satisfies it at T=0, every atom witnessed by an instance whose quote was found. This is rule 2's analogue for abstraction.
2. **Match across works.** Does the Divine Comedy hold the Odyssey's descent-and-return? Cross-work role compatibility is a named relation (`ROLE_KIND_COMPATIBLE`) with empty reviewer fields, per C3.
3. **Recombine.** Composing patterns is a conjunction with unified role variables. Code proves it satisfiable (no PRECEDES cycle, no role bound to incompatible kinds) and orders the steps as a deterministic linear extension.
4. **Bind.** Plan roles are joined with the book's elements (kind match plus `ROLE_FIELDS` answered). Unbound roles and open steps become PATTERNS candidates.

**Temperature.** T=0 is the only mode that may count as "matched" or "answered". Analogical matching (T>0: embedding similarity of instances through the vector store) is a later subphase and only ever yields labelled suggestions the author confirms.

### 12.3 First data model (`prisma/schema/patterns.prisma`, all workspace-scoped)
- **`PatternLibrary`**: one per workspace (partial unique, like the series library), `bookId` NULL, `scope` TEXT under CHECK.
- **`WorkDissection`**: one per REFERENCE `Source`. It carries the same columns as ingestion:
  - `status` and `outcome` (TEXT under CHECK);
  - `chunksDone`, the cursor;
  - estimate, worst case, budget and spend in micro-dollars;
  - `promptVersion` and `metrics` (codes only);
  - `requestedById`;
  - `startedAt` and `heartbeatAt`, the claim.
- **`WorkEntity`**: `name` (encrypted, column name kept unique to the model), `entityKind`, `dissectionId`.
- **`PatternInstance`**: `dissectionId`, `chunkId` (composite FK, cascade), `position`, `functionCode`, `instanceSummary` and `instanceQuote` (encrypted), `quoteStart` and `quoteEnd` (verified), and `flags` (D14).
- **`PatternInstanceRole`**: `(instanceId, slot, entityId)`.
- **`Pattern`**:
  - `libraryId`, `key`, `patternName` and `patternDescription` (encrypted), `domain` (NARRATIVE | EXPOSITORY, TEXT);
  - `origin` (DISSECTED | COMPOSED | ADOPTED), with `catalogueKey` and `catalogueHash` when adopted;
  - `status` (PROPOSED → ACCEPTED or REJECTED: the author decides);
  - `version` and `contentHash`, with accepted versions frozen by trigger.
- **`PatternRole`**: `(patternId, roleKey, roleKind, required)`.
- **`PatternStep`**: `(patternId, stepKey, ordinal, functionCode, actHint)`.
- **`PatternStepRole`**: `(stepId, roleId, slot)`.
- **`PatternConstraint`**: `(patternId, kind, leftRef, rightRef)`.
- **`PatternMatch`**: the stored T=0 witness. It holds pattern, dissection and the role → entity / step → instance map (ids only), so the author sees where in the work a pattern occurs.
- **`RecombinationPlan`**:
  - `bookId` (RESTRICTIVE `book_scope`), `planName` and `planNotes` (encrypted, INDEXED);
  - `version` (an optimistic lock, 409 VERSION_CONFLICT);
  - `patternPins`, written once, as `packPins` are.
- **`RecombinationRole`**: the unified plan role (the join variable across patterns), `elementId` (same-book composite FK, `ON DELETE SET NULL (col)`), and a kind trigger as POV and setting have. It is set only by the author.
- **`RecombinationRoleSource`**: maps (pattern, role) → plan role.
- **`RecombinationPlanStep`**:
  - `planId`, its source (pattern, step), `act`, `rank` (fractional);
  - `beatElementId` (`SET NULL (col)`);
  - `status` OPEN, REALIZED or SKIPPED, every move by the author.
- **On `InterviewSession`**: `patternPlanStepId`, beside `stressTestId`.

Built-in catalogue patterns are never rows. A plan pins them by key and hash, and adopting one copies it in as ADOPTED.

### 12.4 Reused unchanged
- The upload, parse, chunk, encrypt and embed pipeline.
- `callStructured`, the guard, fencing, the ledger, the ceiling, the kill switch and `chargeModelCalls`.
- The long queue and its bound.
- `locateQuote` and `quoteMatcher`.
- The D11 record machinery and the Evals workflow.
- Pack-style mounting and pinning.
- Reconcile NEW_ELEMENT, the review UI and D25 placement.
- `GhostLayer`, `PendingStructureList` and the derived lanes.
- `selectCandidates` and the hard repetition gate.
- `reach.ts`, as the evaluator's chained-join primitive where a rule is a chain.

### 12.5 The first five subphases, in build order
1. **P.0 — Vocabulary and logic core.** Pure code: no database, no model. Depends on nothing.
   - Function codes and role slots with original neutral labels.
   - `ROLE_KIND_COMPATIBLE` and `ROLE_FIELDS`, with empty reviewer fields.
   - The rule format and the evaluator: join, fixed point, bounds, witnesses, counted work.
   - Exhaustive-enumeration property tests.
   - The framework-name scan and trademark paths extended.
2. **P.1 — The dissection step (a model feature, runnable offline).** Depends on P.0.
   - `DISSECT_PROMPT`: per chunk, it returns entities and instances with quotes.
   - `ABSTRACT_PROMPT`: per work, over tagged instances only, never the text, bounded like the stress test's `buildStressInput`. It returns patterns citing instance tags.
   - Validators: quote found, tags known, grounding, polarity, injection, disclosure, no invented names, T=0 self-satisfaction.
   - Enforced per-call budgets.
   - Evaluation sets of original synthetic short works with seeded patterns and adversarial cases.
   - Structural records, gates in `GATE_REPORTS`, `EVALUATED_PROMPTS`, Evals inputs, and an injection surface.
   - `npm run patterns:dissect` writes a candidate catalogue file.
3. **P.2 — The built-in catalogue: the Odyssey and the Divine Comedy.** Depends on P.1.
   - Public-domain texts in fixtures with a provenance document and a trademark-strip test.
   - Real-model dissection in the Evals workflow, hand-reviewed by the owner (review fields), committed by PR.
   - The mount gate from §7.
   - Cross-work matches between the two works computed by code.
   - A read-only Patterns page (no model, every plan) and its help guide.
4. **P.3 — Recombination plans on the plot board.** Depends on P.2 and Phase 3.
   - Schema: the tables, RLS, `book_scope`, the encryption manifest, the export, egress and sanitiser classifications.
   - Composition, satisfiability and ordering by code.
   - Role binding by an author picker.
   - Open steps as ghosts plus the list.
   - A plan-defined slot, realized only through answers, reconcile and D25 placement.
   - The D3 guard header extended.
5. **P.4 — The PATTERNS question generator.** Depends on P.3 and 4.4.
   - The enum value in two deploys.
   - Questions code-worded from open steps and unbound or unanswered roles via `ROLE_FIELDS`.
   - Rule 5 holds, held follow-ups, value scores, `generatorsOff`.

**Later subphases:**
- **P.5 — Dissecting the author's own uploads.** The REFERENCE scope in two deploys; a `work-dissection` long job added to `LONG_JOBS`, `assertLongJobRoom` and `long_jobs_in_flight`; cost confirmation; D11; DEEP_TIER for abstraction; proposed patterns accepted into the library.
- **P.6 — Analogical (T>0) suggestions.**
- **P.7 — Expository works**, after non-fiction mode.
- **P.H — Hardening**: injection over the dissected text, counted-work bounds at 1,500 chunks, isolation, the export and purge drills, and the evaluator's false-complete rate.

### 12.6 Open owner decisions (D51 onward)
1. **Timing against launch.** Build before counsel's review, so counsel reads this wording too, or after launch, accepting that any change to `messages` or `docs/user` reopens the trademark gate.
2. **Translations and scope.** Butler or Murray for the Odyssey; Longfellow or Cary for the Divine Comedy; all three canticles at once or the Inferno first.
3. **What "TensorLogic" means here.** The in-house T=0 Datalog fragment above, or a specific library (a licence and D6 question).
4. **Rule 2 for plan steps.** Beats only through answers (recommended), or a new version source PATTERN naming the step.
5. **The two named relations.** Who reviews them. The predicate relation's review is still unrecorded.
6. **The author's own uploads.** Copyrighted works dissected privately, with stored quotes as sources already allow, and under which plan.
7. **Non-fiction.** Pull non-fiction mode forward, or keep expository dissection after it.
8. **Entitlements.** Catalogue and plans on every plan? Own-work dissection on Author and up?
