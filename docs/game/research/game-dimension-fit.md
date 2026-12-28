# Game dimension: what it touches in the Inkquisitor codebase

*Researched and independently verified 2026-12-28 (section 12 says what changed). A dated record, not maintained.*

Read at commit `059862f`. Every path is relative to the repository root. Nothing was run: no test, build or evaluation. Hash and boot claims are derived from reading the code.

## 1. The short answer

- Add a **medium** to `Book` (`BOOK` or `GAME`). Do not build a separate project type. The page can still say "project".
- A game keeps all 16 story kinds and gains 16 game kinds. That is the point of the product: a level is linked to the setting it plays in.
- Never let a game kind reach a book. `BIBLE_KINDS` is a global list. It feeds two model output schemas, the pack loader and every book's export file. Adding one value there switches off two book features in production until paid evaluation runs pass.
- So the first subphase adds no game feature. It makes the kind list depend on the medium and proves that books did not change.
- Three data gaps are real: there is **no number field**, a relation's fields are **prose only**, and there is no way to say "needs A **or** B".
- The canvas, interview engine, review, versions, facts, research, search and exporter are reused. Most of the work is content (templates, packs, evaluation sets), not machinery.

## 2. Project type or `Book.medium`

| Fact | Number | Source |
|---|---|---|
| Route files under `books/[bookId]` | 121 | `src/app/api/w/[workspaceSlug]/books/[bookId]/` |
| `src` files naming `bookId` | 406 | `git grep -l bookId -- src` |
| Prisma `bookId` columns | 69 | `prisma/schema/*.prisma` |
| Row policies computed from the book | every scoped table | `docs/rls-workspace-isolation.md`, `tests/helpers/book-scope.ts` |

Composite keys, the `book_scope` policies, share links, comments, grants and plan limits all hang on `bookId`. A parallel `Project` table would copy all of it.

**Recommended:** `Book.medium TEXT NOT NULL DEFAULT 'BOOK'` with a CHECK, not an enum. `docs/deployment.md` ("Releasing") says to prefer a CHECK on a TEXT column where it can do the job. Set it when the book is made and never change it. A kind outside the medium is refused in the usecase (`KIND_NOT_IN_MEDIUM`) and by a trigger, because a read-then-write check is never the guarantee here.

A parent that groups a novel with its game can come later. The series library (`BookSeriesSource`) already shares source files between books, but it does not share bible elements.

These parts of `Book` mean nothing for a game: `publishingPath`, `targetLength`, `penName`, the stages, genre word ranges, materials, EPUB and print. Hide them by medium. Keep the columns.

## 3. The 16 game kinds

**Order matters.** A relation is declared once, on the template of the **earlier** kind, and may only target its own kind or a later one (`src/lib/bible/kinds.ts`, `template-schema.ts`). If the game kinds come after the story kinds, every link from a level to a setting must be added to `setting.json`. That edits book templates, and any new relation field key also stales the shared relations pack. If they come **before `PREMISE`**, every such link is declared on a new game template and no story file changes.

The proposed order, top first (names are ours and plain; the relation keys are a first draft, not a decision):

| Kind | Holds | Relations it declares | Wave |
|---|---|---|---|
| `ENGINE_TARGET` | engine, version, platforms, frame target | `sets` TECH_BUDGET; `ships` ASSET | 2 |
| `TECH_BUDGET` | a limit, its unit, where it applies | `limits` LEVEL, ASSET | 2 |
| `CORE_LOOP` | what the player repeats, and why again | `runs_through` MECHANIC; `pays_out` RESOURCE | 1 |
| `SYSTEM` | rules over several mechanics | `contains` MECHANIC; `governs` RESOURCE | 1 |
| `MECHANIC` | player action, rule, feedback, failure | `produces` / `consumes` RESOURCE; `uses` ABILITY; `obeys` WORLD_RULE; `expresses` THEME | 1 |
| `RESOURCE` | what is counted, cap, start amount | `converts_to` RESOURCE; `is_in_the_world` OBJECT | 1 |
| `ABILITY` | what it lets the player do, cost, cooldown | `opens` LEVEL, QUEST; `granted_by` ITEM, QUEST, LEVEL | 1 |
| `ITEM` | use, rarity, value | `opens` LEVEL, QUEST; `found_in` LEVEL, ENCOUNTER; `is_in_the_world` OBJECT | 1 |
| `ENEMY` | behaviour, threat, counter | `appears_in` LEVEL, ENCOUNTER; `is_in_the_world` CHARACTER, FACTION | 1 |
| `LEVEL` | goal, path, pacing, exits | `leads_to` LEVEL; `holds` ENCOUNTER; `set_in` SETTING | 1 |
| `ENCOUNTER` | setup, choices, win and lose | `serves` QUEST; `plays` PLOT_BEAT | 1 |
| `QUEST` | goal, steps, reward, failure | `requires` QUEST; `involves` CHARACTER, FACTION; `plays` PLOT_BEAT | 1 |
| `UI_SCREEN` | purpose, what it shows, input | `goes_to` UI_SCREEN; `uses` ASSET | 2 |
| `AUDIO_CUE` | trigger, feeling, layer | `uses` ASSET; `carries` MOOD | 2 |
| `ART_STYLE` | shape, colour, material rules | `governs` ASSET; `carries` TEXTURE, MOOD | 2 |
| `ASSET` | type, state, source tool, budget class | `depends_on` ASSET; `depicts` CHARACTER, SETTING, OBJECT | 2 |

**The draft above has holes. Close them before G4**, because a relation can only be declared on the earlier kind:

- `ASSET` comes last, so it cannot declare that it depicts an `ENEMY`, `ITEM`, `LEVEL` or `QUEST`. Each of those needs its own `shown_by` relation to `ASSET`. Without it the asset map and the engine spec miss most game things.
- Quest and encounter rewards are missing. `RESOURCE` and `ITEM` need `earned_from` QUEST, ENCOUNTER, LEVEL and ENEMY.
- Prices are missing. `RESOURCE` needs `pays_for` ITEM and ABILITY.
- Without the last two, the "spent but never made" check raises false alarms.
- First-wave kinds that point at `ASSET` (second wave) change their templates later. New relation field keys then stale the `game-relations` pack record. Reuse field keys, or declare these relations in the first wave.

Near twins stay apart. `ITEM` is what the player uses; `OBJECT` is what it means in the story. The same goes for `LEVEL` and `SETTING`, `ENEMY` and `CHARACTER`, `SYSTEM` and `WORLD_RULE`, `ART_STYLE` and `STYLE` (`STYLE` is the prose style sheet and drives the prose checks). One relation joins each pair. Merging them would put stats in a novel's character sheet and change existing templates.

A cost of the "before `PREMISE`" order: `listForInterview` sorts by the enum and a whole-book session reads at most 60 elements (`bible.repository.ts:328`, `SCOPE_ELEMENTS_MAX` in `interview-state.ts:77`). A game with 60 game elements would never be asked about its story. The game's session needs a fair share per kind. The same read, in the same order, feeds four other places: the stress test (80, `STRESS_ELEMENTS_MAX`), the gap hunt (200), the source library's names (200, `BOOK_NAMES_MAX`) and the Facts page (200, `source-facts.ts:204`). `listNamesForLinking` uses the same order. All need the same share rule.

### What the template format cannot hold

Field types are `text`, `richtext`, `list`, `choice` (2 to 8 options) and `scale` 1 to 5 (`template-schema.ts`). Relation fields are 1 to 4 and prose only.

| Need | Today | Change |
|---|---|---|
| Damage, price, triangles, milliseconds | no number | a `number` field with a unit, minimum and maximum |
| "The forge **makes 3** iron" | the edge has no number | the same type on a relation field |
| "Needs the hook **or** the double jump" | a relation is a plain link | a small stored condition (all of / any of), see section 6 |
| A curve per level | none | later; hold it as a table asset, not a field |

A new field type touches `template-schema.ts`, `field-values.ts`, `field-coercion.ts`, `snapshot-text.ts`, `bundle-format.ts`, `FieldEditor.tsx`, `search/plain-text.ts`, `facts/entry-text.ts`, `draft-facts/prefill.ts`, `book-search.ts` (102), `share-links.ts` (435), `enrichment/{prompt,reconcile,validate}.ts`, `research/validate.ts`, `interview/prompt.ts`, `ai/model-stub.ts` and the evaluation graders.

Two more facts on numbers:

- **The interview has no way to ask for one.** Question kinds are OPEN, CHOICE, EITHER_OR, SCENARIO and SCALE (`QuestionKind`, a Prisma enum), and `Answer.scale` is held to 1 to 5 by a CHECK. Start with an OPEN question whose reply reconcile turns into a number. A NUMBER question kind is a later enum value and a prompt change.
- **Whole numbers already fit** the reconcile output: an operation's `value` allows any integer (`enrichment/schema.ts:56`). Decimals and new-relation fields (strings only) do not. Any new value shape moves the book's reconcile hash, so put it in the game's own schema.

## 4. Every file that enumerates `BibleElementKind`

### 4a. Loops over the whole list, or builds a type from it (behaviour changes the moment a kind is added)

| File (line) | What happens |
|---|---|
| `prisma/schema/enums.prisma` (19) | the enum itself |
| `src/lib/bible/kinds.ts` | `BIBLE_KINDS`, `ORDERED_KINDS` |
| `src/lib/bible/templates.ts` (86, 87, 100, 141, 179, 199) | one import and entry a kind; `allRelationFieldKeys()` |
| `src/lib/bible/template-schema.ts` (43, 147) | which kind may target which |
| `src/lib/bible/ui-model.ts` (31, 81) | the board and the relation choices of **every** book |
| `src/lib/bible/bundle-format.ts` (102, 218, 230, 496, 537) | the manifest's `templateFields`: **every book's export bytes** |
| `src/lib/bible/bible-pdf.ts` (153, 308) | PDF sections and their order |
| `src/lib/bible/snapshot.ts` (33) | snapshot parsing |
| `src/lib/enrichment/schema.ts` (43, **63**) | **model output schema** (`NewElementSchema.kind`) |
| `src/lib/research/schema.ts` (50, **81**) | **model output schema** (`newKind`) |
| `src/lib/interview/packs.ts` (434, 490, **650**) | **loads a pack for every kind at start** |
| `src/lib/interview/setup.ts` (269, 322) | the setup sheet's kinds |
| `src/lib/interview/evals/coverage.ts` (67), `evals/rephrase-evaluation.ts` (61) | evaluation sets |
| `src/lib/enrichment/evals/eval-set.ts`, `src/lib/research/evals/eval-set.ts` (38), `src/lib/gap-hunt/evals/eval-set.ts` | evaluation sets |
| `src/lib/gap-hunt/candidates.ts` (76, 101) | loops over every kind, but **skips a kind with no element**; the kind's position also breaks ties |
| `src/lib/onboarding/next-topic.ts` (38) | what to ask next; also skips an empty kind |
| `src/app-layer/usecases/interviews.ts` (**192**) | **a whole-book session pins every kind's pack** |
| `src/app-layer/usecases/bible-elements.ts` (293) | the board |
| `src/app-layer/usecases/book-search.ts` (101) | search |
| `src/app-layer/usecases/ai-use-record.ts` (41) | the AI-use record's groups |
| `src/app-layer/schemas/bible.ts` (105, 151, 152), `bible-transfer.ts` (55, 150, 188), `interview.ts` (80) | request shapes; the import's entry bound |
| `src/components/manuscript/SceneEditorPage.tsx` (728) | the element picker |

`BIBLE_KINDS` is also a local name for other things in `src/lib/export/options.ts:37` (export kinds), `source.repository.ts:382` and `continuity-check.ts:219` (fact kinds). A blind rename would break them.

### 4b. Names particular kinds (decide each one for a game)

- **Maps:** `src/lib/canvas/map-kinds.ts`, `lanes.ts`, `display.ts` (51–53), `structure-preview.ts` (135); `usecases/story-maps.ts` (228, 245, 246, 291, 369, 373, 545); `components/canvas/StoryMapEditor.tsx` (464, 708), `ElementSheet.tsx` (241); `repositories/story-map.repository.ts`
- **Order and slots:** `usecases/bible-order.ts` (270), `story-slot.ts` (40), `src/lib/interview/generators/index.ts`, `usecases/enrichment-review.ts`, `enrichment-reconcile.ts`, `src/lib/enrichment/validate.ts`
- **Question generators:** `usecases/interview-generators.ts` (73 pairs, 76 thread landing fields, 333–335 timeline gaps)
- **Facts and continuity:** `src/lib/sources/vocabulary.ts` (`PREDICATE_FIELDS`), `src/lib/facts/entry-text.ts`, `src/lib/continuity/pair-view.ts` (15, 56), `usecases/continuity-check.ts` (251), `usecases/stress-tests.ts` (129), `usecases/bible-facts.ts`
- **Readiness and gap view:** `usecases/readiness.ts` (54–55), `readiness.repository.ts` (94, 96, raw SQL), `src/lib/readiness/{checklist,links,vocabulary}.ts`, `usecases/gap-hunts.ts` (78)
- **Manuscript and prose:** `usecases/manuscript-scenes.ts` (253), `manuscript-notes.ts`, `prose-check.repository.ts`, `SceneEditorPage.tsx` (654), `ElementPicker.tsx`
- **Bible:** `bible-common.ts`, `bible-versions.ts`, `bible-relations.ts`, `bible-import.ts` (RESEARCH, CUSTOM), `ElementPage.tsx` (354), `CreateElementModal.tsx`, `BookBoard.tsx`, the element page route
- **Sharing:** `src/lib/collaboration/vocabulary.ts` (145, `SHARE_HIDDEN_KINDS`)
- **Patterns (Phase 8):** `src/lib/patterns/{vocabulary,relations,input-shape}.ts` and `relations/{move-beat-function,role-fields,role-kinds,tie-relation-type}.json`
- **Evaluation and tooling:** `src/lib/interview/pack-evaluation.ts` (199), `src/lib/enrichment/evals/evaluation.ts`, `src/lib/research/evals/evaluation.ts`, `src/lib/continuity/evals/selection/{cases,fresh-cases,supplementary-cases,real-cost}.ts`, `src/lib/ai/model-stub.ts`, `src/lib/redteam/injection-suite.ts`, `src/lib/onboarding/sample-book.ts`, `usecases/onboarding.ts` (PREMISE), `scripts/load-test/run.ts`
- **JSON:** all of `src/lib/bible/templates/`, `messages/en.json`, `question-coverage.json`, `rephrase.json`, the persona, relations, enrichment, research, gap, stress and rule-precision sets

### 4c. Only passes the type through (compiles; no change)

`enrichment`, `interview`, `research` and `source` repositories; `relation-common`, `draft-mismatches`, `fact-proposals`, `interview-packs`, `interview-rounds`, `interview-scope`, `interview-state`, `question-dedupe-rekey`, `research-pages`, `research-review`, `research-run`, `share-links`, `source-facts`, `source-retrieval`; `RelationsPanel`, `SessionReview`, `InterviewSession`, `InterviewsList`, `interview/messages.ts`, `ResearchPage`; `src/lib/ai-use/record.ts`, `enrichment/{prompt,reconcile,storage}.ts`, `interview/{frontier,pack-mount,page-model,prompt,rephrase,round,subjects}.ts`, `research/{run,storage,validate}.ts`.

### 4d. Database

Columns: `BibleElement.kind`, `EnrichmentProposal.newKind`, `InterviewSession.targetKind` and `slotKind`, `ResearchProposal.newKind`. Kind rules in SQL: `20261119200000` (type; CUSTOM label CHECK), `20261120500000` (`PLOT_BEAT` added), `20261120510000` (order CHECK), `20261202110000` (point of view, setting and beat triggers).

### 4e. Tests and guards that count kinds

- One template a kind, and `BIBLE_KINDS` **equal to** the Prisma enum in order: `tests/unit/bible/templates.test.ts:46`. The day the enum has 32 values this fails unless the test compares the enum with the game kinds plus `BOOK_KINDS`. One coverage session a kind: `tests/unit/interview/coverage-eval.test.ts:32`. A literal 16: `tests/integration/interview-dials-and-packs.test.ts:238, 325` and `tests/e2e/interview-api.spec.ts:37`.
- Also `tests/unit/bible/{bundle-format,relation-fields,ui-model}`, `tests/unit/interview/{frontier,packs}`, `tests/unit/onboarding/onboarding`, `tests/unit/patterns/vocabulary`, `tests/integration/{bible-lists,search-plan}`, `tests/helpers/{bible-load.ts,bible-ui.tsx}`.
- Map kinds: `tests/unit/canvas/{map-state,round-trip-property}`, `tests/e2e/bible-a11y.spec.ts`. Readiness: `tests/unit/readiness/{checklist,labels}`.
- Guards that will bite: `evaluation-records-current`, `encrypted-field-sanitiser-coverage`, `research-egress-index-coverage`, `rls-migration-coverage`, `schema-index-coverage`, `find-many-bounded`, `api-route-authorization`, `book-writes-ask-writability`, `dials-stay-off-the-bible-write-path`, `model-calls-pass-the-ledger`, `client-message-namespaces`, and `tests/unit/{framework-names,help-site-page-guides}`, `tests/unit/export/archive-coverage`, `scripts/bundle-budget.json`.

## 5. The traps, worst first

1. **Two book features go dark.** `promptContentHash` (`src/lib/ai/prompt-hash.ts`) hashes the output schema. `BIBLE_KINDS` is inside the reconcile and research schemas. One new kind makes both committed real-model records stale. `evaluation-records-current` fails, and in production interview answers stop becoming proposals. **Fix:** freeze today's 16 as `BOOK_KINDS`, use it in the book schemas, and test that the hashes did not move.
2. **One bad game pack blocks every novel.** A whole-book session pins all kinds' packs (`interviews.ts:192`). An unevaluated pack is refused in production, so the session answers 503 `PACKS_NOT_MOUNTABLE`.
3. **The server does not start.** `loadPacks` reads a pack for each kind. The relations pack must cover **exactly** the keys of `allRelationFieldKeys()` (`packs.ts:214–296`). A new relation field without a pattern throws at load, and production exits. Use a separate `game-relations` pack and a key list per medium. Editing the present pack stales its record.
4. **Every book export changes.** The manifest lists fields for every kind. Write only the medium's kinds. Add an optional `medium` to the manifest; absent means `BOOK`. The manifest schema must accept it before anything writes it.
5. **Fact predicates sit in three prompts.** The 19 predicates are in the text and schema of source extraction, bible facts and the draft reading. Adding `COST` stales three records. Game facts need their own list. `PREDICATE_FIELDS` is code only and is safe to extend.
6. **Editing the question prompt stales all 27 packs and the rephrase record.** It says "the bible of their own book". Pack text is hashed per pack, so carry "this is a game" in the game packs first. Fork the prompt only if evaluation shows it is needed.
7. **The enum needs two steps.** `ALTER TYPE … ADD VALUE` goes in a migration of its own (precedent `20261120500000`). Readers ship before writers. A reader is not only the enum: `getTemplate(kind)` is undefined for a kind with no template, and `loadPacks` throws for one with no pack. So the full enum may land first, but the code's game list must hold only the kinds whose template and pack have shipped. On a desktop there is no roll, but there is a worse case: a database migrated by version N+1 and opened by version N, whose client cannot read the new value at all. The app must stamp the schema version, refuse an older build, and back up before each migration.
8. **A third ordered kind is a prompt change.** "Two orders (plot beats and timeline events)" is written in the continuity prompt. Do not make `LEVEL` or `QUEST` an ordered kind in the first wave. Use `leads_to` and `requires`.
9. **Counsel's sign-off reopens.** Templates, packs, `messages`, `docs/user` and readiness are in `TRADEMARK_REVIEWED_PATHS` (`src/lib/launch/repo-facts.ts:44`). Give the game wording its own path list and its own sign-off, as Phase 8 did. Add named game-design methods to `tests/helpers/banned-framework-terms.ts`, which today holds story methods only.
10. **The pattern vocabulary is about to freeze.** Subphase 8.1 freezes it (D67). Keep game kinds out of `ROLE_KINDS`.
11. **An asset graph can outgrow the canvas.** A map holds 500 nodes and 1,500 edges. A game has thousands of files. `ASSET` is a designed thing ("the lighthouse"), not each file. Files belong to the engine track's own table.
12. **New map kinds need an owner decision.** D18 fixes a book at one relationship map, one plot board and one timeline. Five game maps extend that decision; they are not covered by it.

(An earlier draft said the gap hunt would tell a novel it lacks an enemy. That was wrong: `computeGapCandidates` skips a kind with no element.)

## 6. Area by area

**Maps.** One map per book and kind, nodes are elements and edges are relations. The only other thing stored is the free layer of sticky notes (`StoryMap.freeformJson`, encrypted). A gate's condition must therefore live in the bible, not on the map.

| Map | Draws | Layout |
|---|---|---|
| Loop | CORE_LOOP, SYSTEM, MECHANIC, RESOURCE | free, with auto-arrange |
| Progression | ABILITY, ITEM, LEVEL, QUEST | free first; computed tiers later |
| Level flow | LEVEL, ENCOUNTER | free |
| Quest | QUEST, ENCOUNTER | free, with auto-arrange |
| Assets | ASSET, ART_STYLE, TECH_BUDGET | free, filtered |

`mapLayoutMode` treats every kind but `RELATIONSHIP` as derived. That default must be turned round, or new maps fall into lane code that does not know them. `StoryMapKind` is a Prisma enum, so the two-step rule applies again. Save, history, list view, keyboard use and the relation picker need no change. A second graph library would duplicate this platform.

**Interview engine.** The frontier, ladder, value score, dials, session length, compaction and repetition gate do not care which kind they serve. New work: 16 craft packs, one relations pack, and three or four game voices (a player, a producer, a systems designer, a playtester). A pack is 7 to 8 KB with 9 to 15 cases.

**Consistency checks.** The lore rules (`src/lib/continuity/rules.ts`) work as they are. Game logic needs a separate checker in plain code, with no model:

- an ability or item is needed to reach the only place that grants it
- a level or quest cannot be reached from the start
- a resource is spent but never made, or made but never spent
- a quest requires itself through others
- an enemy, ability or item is used nowhere
- totals pass a budget
- an asset has no engine target

**The engine in `src/lib/tensor-logic/` fits only part of this.** What it can do:

- Plain reach ("is there a path") and cycles, with its closure item. A book's relations are handed in as CLOSED (`input-shape.ts`), so "false" is sound.

What it cannot do as written:

- Reach **with gates**. "Open when every needed item is held" is naturally written with a negation inside the recursion. The compiler refuses that (`UNSTRATIFIED_NEGATION`, `compile.ts:566`). It works only if each "all of" is turned into an ordered chain of steps, or into one rule a gate, and a program holds at most 64 rules and 16 atoms a rule.
- Long chains on the request path. Recursion stops after 25 rounds there and 256 in a job (`constants.ts`), and past that the answer is "unknown".
- Budgets. It can count matches, but it cannot add stored amounts.

**Recommended:** write the gated reach as a small loop of our own in TypeScript: start with nothing, open every place whose condition holds, collect what is there, repeat until nothing changes. It handles "all of", "any of" and "at least N" directly, and it always ends. It assumes that what the player holds is never used up: a key that is spent on one of two doors needs a different check, so word those results as "possible". Use the engine only if its witness output is wanted. Budgets are ordinary code.

**Danger:** without "any of" conditions the first check raises false alarms, because two keys to one door read as both being needed. Store conditions before shipping it, or word it as "possible". An empty graph says "not assessed", never "no problems".

**Book-level tools.** The stress test's weak-point kinds are story-only (`UNARGUED_THEME`, …). A game needs its own prompt, kinds and record. The gap hunt's scoring is reusable.

**Readiness.** `READINESS_CHECKLIST` is data over a read model. Write a second checklist with its own stages: Concept, Systems, Content, Production, Vertical slice. Keep the rules: nothing over zero is done, no score, never cached.

**Game design document.** Build it from the bible, not the manuscript. New export kinds: `GDD_MARKDOWN`, `GDD_DOCX`, `GDD_PDF`, `GAME_SPEC_JSON`. `ExportKind` is a Prisma enum. The spec is the contract for the Blender, Maya, Unity and Unreal adapters: versioned, with stable element ids, produced by code. Adapters never parse the Markdown. The reference roadmap has agents *write* the document. Here the author answers and the document is assembled, which is rule 1.

**Concepts from reverse engineering.** Text read out of another game's binary is untrusted data and may be someone else's property. It enters as pending proposals the author decides, with its source named. It never writes an element. It needs its own injection cases (63 cases and 22 surfaces exist today), and so do tool logs and asset names.

## 7. Evaluation records and cost

Production refuses a pack with no passing real-model record (D11). At most one case a pack may miss.

| Item | Number | Source |
|---|---|---|
| Packs today | 27 (16 craft, 9 persona, relations, scene) | `src/lib/interview/packs/` |
| Craft cases today | 188 | the 16 `evals.json` files |
| Budget a question call (logged when passed, not enforced) | $0.25 | `QUESTION_CALL_COST_BUDGET_MICRO_USD` |
| Question calls to evaluate today's 27 packs once | 247, **all in one run** (Evals `50299338151`) | the `answers` of the 27 `evaluation-record.json` files |
| Budget a workflow run | at most $25, 240 minutes | `.github/workflows/evals.yml` |
| Tries before all 27 passed | several; 15, 17, 23, then 25 passing on the way | `docs/implementation-notes/` |

**Expected for 21 game packs of 12 cases:** about 252 question calls. That is the same size as the run that evaluated all 27 book packs, which finished inside the $25 cap. So **one full round costs under $25 and fits one run**; the real figure for that run is not recorded in the repository (UNVERIFIED), but it cannot be above about $0.10 a call. Multiplying by the $0.25 budget gives $63, but that is not a forecast, and it is not a hard limit either: the question prompt's budget is only logged when passed (`call-structured.ts:413`). The run's own cap is what binds. Batch by wave because the content arrives in waves, not because of the cap. Plan three to five rounds. An organisation key and workflow access are needed, so a purely local builder session cannot make these records. Reconcile, research fit, facts, stress test and gap ranking each need a game record too.

In a local app the evaluation record ships inside the build. The user's own key never pays for it. If a user may pick another model, no record covers it: that is an owner decision, not a default.

## 8. Reused unchanged

Versioned saves and the save lock; relations and their history; field encryption; audit trail; row policies; vector store; the one model seam and its spend ledger; the round engine and its page; the review page; research agent; source library; fact tables; threads and stale flags; canvas; word search; comments; notifications; exporter process and sandbox; the pack harness.

Off for a game: manuscript import, prose checks, nightly draft reading, materials, EPUB, print, publishing path. Leave the manuscript itself available: a game script is text the author writes. Rule D3 (no AI prose) then needs a stated answer for dialogue, barks and item text.

## 9. Ordered work breakdown

| Step | Work | Done when |
|---|---|---|
| **G1 Medium** | `Book.medium`; `kindsForMedium()`; `BOOK_KINDS` frozen; every row of 4a moved to it; packs, relation keys and manifest per medium | every prompt hash and a golden book bundle are identical to before |
| **G2 Readers** | one migration for all 16 kinds before `PREMISE`, one for map kinds, one for export kinds; the enum test split by medium; unshipped kinds kept out of the code's list; the schema-version stamp; no writer | an app without game writers opens a database whose enum holds the new values, and skips a kind it has no template for without failing the page |
| **G3 Numbers and conditions** | `number` with a unit on fields and relation fields; "all of / any of" | round trip through save, version, bundle, PDF, search |
| **G4 First-wave templates** | 10 kinds, game-relations pack, board, create, relations; structural records | a game can be filled by hand |
| **G5 First-wave packs** | 10 packs, game voices, game reconcile; real records in two or three batches | every pack mounts in production mode |
| **G6 Maps** | loop, progression, level flow, quest | list view, keyboard and accessibility suites pass |
| **G7 Logic checker** | section 6's checks, with a precision set first | precision and recall at least 0.9, as the lore rules |
| **G8 Second wave** | UI, audio, art style, asset, budget, engine target; asset map | as G4 and G5 |
| **G9 Readiness and design document** | the checklist; four exports; the versioned spec | the adapters read the spec only |
| **G10 Game versions of the book tools** | stress test, gap ranking, facts, research fit | each has its own record |
| **G11 Imported concepts** | pending proposals from the reverse-engineering track | nothing is written without a decision |
| **GH Hardening** | injection surfaces, load at 2,000 elements, help pages, wording review, framework names, downgrade and restore drill | every gate green |

G1 to G4 need no model spend. The engine adapters depend on G9's spec, so **draft the spec's shape in G4** and freeze it in G9.

## 10. Open-source references

Licence files were opened again during verification. Release dates come from each repository's `releases.atom` or the npm registry. Nothing was cloned or run.

| Repository | Licence (file opened) | Latest seen | Class | Use |
|---|---|---|---|---|
| [ArchipelagoMW/Archipelago](https://github.com/ArchipelagoMW/Archipelago) | MIT ([file](https://raw.githubusercontent.com/ArchipelagoMW/Archipelago/main/LICENSE)); subfolders may differ | 0.6.8, Oct 2026 | INSPIRE | **The best model for our conditions.** Its [Rule Builder](https://github.com/ArchipelagoMW/Archipelago/blob/main/docs/rule%20builder.md) holds access rules as data (`And`, `Or`, `AtLeast`, `Has`, `CanReachRegion`) and writes them to JSON. Python; write ours in TypeScript |
| [inkle/ink](https://github.com/inkle/ink) | MIT ([file](https://raw.githubusercontent.com/inkle/ink/master/LICENSE.txt)) | 1.2.1, 2026-05-05 | INSPIRE | an export target for branching dialogue |
| [inkjs](https://www.npmjs.com/package/inkjs) | MIT (`LICENSE.md` in the package) | 2.4.1, 2026-12-22 | DEPEND, optional | check or preview an exported ink script |
| [YarnSpinnerTool/YarnSpinner](https://github.com/YarnSpinnerTool/YarnSpinner) | MIT ([file](https://raw.githubusercontent.com/YarnSpinnerTool/YarnSpinner/main/LICENSE.md)) | v3.3.2, 2026-11-26 | INSPIRE | a second dialogue target, for Unity. This repository is the compiler only; the Unity package is a separate one, licence not checked here |
| [deepnight/ldtk](https://github.com/deepnight/ldtk) | MIT ([file](https://raw.githubusercontent.com/deepnight/ldtk/master/LICENSE)) | 1.5.3, 2024-01-15: no release for almost three years | INSPIRE | how a level file names entities and typed fields |
| [mhgolkar/Arrow](https://github.com/mhgolkar/Arrow) | MIT ([file](https://raw.githubusercontent.com/mhgolkar/Arrow/main/license)) | v3.1.0, 2025-07-30 | INSPIRE | node types of a narrative graph; a Godot app |
| [ncannasse/castle](https://github.com/ncannasse/castle) | ISC ([file](https://raw.githubusercontent.com/ncannasse/castle/master/LICENSE)) | no releases; last commit 2026-11-25 | INSPIRE | typed game data in one JSON file: numbers, references, flags |
| [@dagrejs/dagre](https://www.npmjs.com/package/@dagrejs/dagre) | MIT (`LICENSE` in the package) | 3.1.5, 2026-12-11; the lock file has 3.1.3 | DEPEND, already used | lays out every new map |
| [elkjs](https://www.npmjs.com/package/elkjs) | EPL-2.0 or GPL-3.0+ (`LICENSE.md` in the package) | 0.12.2, 2026-11-25 | AVOID | D18 chose dagre only; a heavier licence for no need |
| [queirozfcom/rachinations](https://github.com/queirozfcom/rachinations) | MIT ([file](https://raw.githubusercontent.com/queirozfcom/rachinations/master/LICENSE.txt)) | last commit 2015-05-15 | INSPIRE | economy diagrams in Ruby (pools, sources, sinks). Abandoned, so read it for ideas only |
| [vrozen/MM-Lib](https://github.com/vrozen/MM-Lib) | README says BSD-3-Clause; **no licence file at the root** | dates not seen; UNVERIFIED | INSPIRE | economy simulation in C++; calls itself an academic prototype |
| [randovania](https://github.com/randovania/randovania) | GPL-3.0 ([file](https://raw.githubusercontent.com/randovania/randovania/main/LICENSE)) | not checked | INSPIRE | reach logic for lock-and-key games. Never copy code or its data |

Four searches (two for economy, two for progression) found no maintained TypeScript library with a permissive licence for either job, and no open-source tool that already turns a structured design into data for several engines. A small one of our own is the plan: sources, pools, converters and sinks over `RESOURCE` relations, stepped with whole numbers.

## 11. What this means for the roadmap

1. Make G1 the first game subphase, and let its only success test be "books did not change".
2. Use `Book.medium` as TEXT with a CHECK. Fix it at creation.
3. Put the game kinds before `PREMISE`, all 16 in one migration, before anything writes one.
4. Ship the content in two waves of ten and six kinds. A wave is the templates, the packs and their records together.
5. Give the game its own reconcile, research, fact, stress-test and gap prompts. Never edit the book's.
6. Build numbers, edge amounts and "any of" conditions before the packs. Changing a template later stales its pack.
7. Extend the present canvas. Do not add a second graph library. This departs from the owner's reference roadmap, which names React Flow; owner decisions D1 and D18 already chose tldraw and dagre here. Ask the owner to confirm it, and to allow the new map kinds.
8. Write the game logic checker as plain code with a precision set. No model. Write the gated reach ourselves; the logic engine refuses its natural form (section 6).
9. Treat `GAME_SPEC_JSON` as the only contract between the story side and the engines.
10. Give game wording its own review list and sign-off.
11. Budget the evaluation runs as real work: several rounds, not one, each under $25.
12. Add the schema stamp and backup before the first local release, not with the game work.

## 12. Questions for the owner

1. Is a game's medium fixed for ever, or must a novel turn into a game later (a copy, not a switch)?
2. Must one project hold a novel and its game with a shared bible? That is a much larger change than `Book.medium`.
3. Are the ten first-wave kinds right, and do the near twins stay separate?
4. Does D3 cover game text: dialogue, barks, item and quest text?
5. May a local user choose a model that has no evaluation record, with a warning?
6. What may each evaluation round spend?
7. May game work start while Phase 8 and the open items of 7.H are unfinished?
8. Which named game-design methods must the wording never use?

## 13. Could not verify

- That the hashes and the boot behave as section 5 says. It follows from the code. It was not run, because dependencies are not installed here. G1's tests must show it.
- What a pack evaluation run really costs. No recorded spend was found. The $0.03 a case is my estimate.
- Whether the present question prompt words game questions well.
- Whether the local app keeps PostgreSQL. If not, the enum, triggers, row policies, CHECKs and vector search in this report lose their database guarantee, and G2 changes.
- The release years marked "year not shown", Arrow's latest release, and castle's licence file.
- What the "Use" column says about each tool's design comes from general knowledge, not from reading its source.
- Line numbers drift. They are true at the commit named above.
13. Fix the relation list (rewards, prices, what an asset shows) before writing the first template.

## 12. Verification

Checked again on 2026-12-28 against the code at `059862f` and the primary web sources. No test, build or evaluation was run.

**Confirmed**

- All counts in section 2 (121 route files, 406 source files, 69 columns).
- Every row of 4a, against a fresh search for `BIBLE_KINDS`. A second search for files naming a kind found none missing from 4a to 4c.
- The line numbers of 4b and 4e that were sampled (over 30), and the SQL rules in 4d. The type columns of 4d were added by four further migrations: `20261119600000`, `20261120000000`, `20261120100000`, `20261120610000`.
- The kinds sit in both model output schemas, and the prompt hash covers the schema. By reading, not by computing a hash.
- The pack loader and relations pack rules, the pinning of every kind for a whole-book session, the strict manifest schema, the "two orders" sentence, the 19 predicates in three prompts, the map limits, the 27 packs, 188 craft cases, 63 injection cases on 22 surfaces, and the $25 and 240-minute limits.
- MIT for Archipelago (subfolders may differ), ink, inkjs, Yarn Spinner, LDtk, Arrow and dagre; EPL-2.0 or GPL-3.0+ for elkjs.

**Changed**

| Was | Now |
|---|---|
| The gap hunt treats an empty kind as a gap | False. It skips a kind with no element, and so does the "what next" topic |
| The logic engine fits the reach checks | Only without gates. Its compiler refuses negation inside recursion; write a small loop instead |
| The engine "has no sums" | It counts matches; it cannot add amounts |
| A map stores only nodes and edges | It also stores sticky notes |
| $63 a round is above one run's budget | 247 calls for all 27 packs already fitted one run of at most $25 |
| The question budget is an upper bound | It is logged when passed, not enforced |
| A new relation on `setting.json` edits the book's packs | It touches the shared relations pack only |
| Only the interview is cut at a number of elements | Four other reads share the order and the problem |
| The first draft of relations | Rewards, prices and what an asset shows were missing |
| rachinations: no licence, AVOID | MIT, abandoned since 2015, INSPIRE |
| Yarn Spinner v3.3.0 | v3.3.2 |
| Release years missing | Added |

**Still UNVERIFIED**

- What the pack evaluation run really cost.
- The licence of MM-Lib beyond its README, and the latest release of randovania.
- That the hashes stay the same after G1. Only G1's own test can show it.
- Whether tldraw stays usable at 500 nodes in the desktop shell's web view (see `desktop-shell.md`).
