# Phase 12 — The game bible

*Status: 12.1, 12.2, 12.3 and 12.4 are built (2026-12-29), 12.6 and 12.7 too (2026-12-30), and 12.9 and 12.5 (2026-12-31). 12.5 landed with structural records; the game reconcile's model record landed on 2027-01-01 (54 of 55, Evals run 53163331664), so `GAME_RECONCILE_LIVE` is true. The sixteen game pack records are still structural: until a paid round lands them (the owner approves each round), production mounts no game pack. A question ladder worded for games is left for 12.8 or 12.H (owner, 2026-12-31). The rest is planned. Part of [the game and desktop roadmap](../ROADMAP.md); where the two disagree that file wins, and `docs/ROADMAP.md`'s decisions win over both.*

**Goal.** A person can start a game project, fill its bible with levels, items, enemies, quests and rules beside its characters and places, and be interviewed about all of it. They can see whether the design hangs together. They can export it as one checked file that engines read, as a design document, and as dialogue source.

**Depends on.** 12.1 needs 10.0. 12.2 and 12.3 need 12.1. 12.4 needs both. 12.5, 12.6 and 12.7 need 12.4. 12.8 and 12.10 need 12.5. 12.9 needs 12.6 and 12.7. 12.H needs all of them, but for the first release it closes over what ships in it: 12.1 to 12.5.

**Unblocks.** 12.1: 15.1, and the pages of 13. 12.4: 14.1, 14.3, 15.2, 17.1 and the first slice. 12.5: 17.3, 17.4, 19.1 and the first release. 12.7: 15.7, which judges one condition by itself and takes from 12.7 the reading of what opens a way or a quest. 12.9: 16.2 onward, the script in 15.4, and 15.7. 12.H: 17.7.

**Exit test.**

| Code proves | A person must see |
|---|---|
| Every book prompt hash and a golden book bundle are identical to those before 12.1 | A game with one level, its setting, two characters and one item, typed by hand, reads well on every page |
| A number and a condition survive save, version, restore, bundle, PDF, search and share link | The interview's questions about a mechanic are ones a designer would want to answer |
| The same bible exports the same bytes twice, and every id in the file exists | The design document reads as one document, not as a dump |
| A planted lock behind its own key, a dead end and an unpayable price are each found; near misses are not | The findings name the right entries, in words the author agrees with |

Nothing in this phase drives a tool, so no subphase is *Real*. Three are *Paid*: 12.5, 12.8 and 12.10.

## What is reused, ported and avoided

| Repo or package | Licence as recorded | Class | Where used here | Report |
|---|---|---|---|---|
| This repository's bible, interview, canvas, exporter | own | reuse | all | [game-dimension-fit](../research/game-dimension-fit.md) §8 |
| [Archipelago](https://github.com/ArchipelagoMW/Archipelago), Rule Builder | MIT; subfolders may differ | INSPIRE | 12.3: conditions held as data | game-dimension-fit §10 |
| [LDtk](https://github.com/deepnight/ldtk) JSON | MIT | INSPIRE | 12.4: references carry ids; a published schema | [game-spec-and-bridge-contract](../research/game-spec-and-bridge-contract.md) §0 |
| [Arcweave](https://docs.arcweave.com/integrations/json) JSON | proprietary, documented | INSPIRE | 12.4: a version number; text kept by id | same |
| [castle](https://github.com/ncannasse/castle) | ISC | INSPIRE | 12.3: typed game data | game-dimension-fit §10 |
| [@dagrejs/dagre](https://www.npmjs.com/package/@dagrejs/dagre) `^3.1.3` | MIT | DEPEND, already here | 12.6: arrange | same |
| tldraw 3.15.6 | custom, with a watermark | kept (D1, D84) | 12.6 | [narrative-game-tools](../research/narrative-game-tools.md) §8, §9 |
| [@xyflow/react](https://github.com/xyflow/xyflow) | MIT | not adopted | 12.6 names the three triggers | narrative-game-tools §9 |
| elkjs | EPL-2.0 or GPL-3.0+ | AVOID | D18 | game-dimension-fit §10 |
| `src/lib/tensor-logic/` | own | test oracle only | 12.7 | narrative-game-tools §7 |
| Machinations | proprietary | INSPIRE, the idea only | 12.7. Not its name, shapes or templates | narrative-game-tools §6 |
| [MM-Lib](https://github.com/vrozen/MM-Lib) | BSD-3-Clause per its README, no licence file found | INSPIRE | 12.7: a precise meaning for flows | same |
| [rachinations](https://github.com/queirozfcom/rachinations) | MIT, abandoned | INSPIRE | 12.7 | game-dimension-fit §10 |
| [abarbu/machinations](https://github.com/abarbu/machinations) | no licence shown | AVOID | — | narrative-game-tools §6 |
| [randovania](https://github.com/randovania/randovania) | GPL-3.0 | INSPIRE, never copied | 12.7 | game-dimension-fit §10 |
| [inkjs](https://github.com/y-lohse/inkjs) 2.4.1, pinned exactly | MIT | DEPEND | 12.9: compile and play back our export | narrative-game-tools §2 |
| [ink](https://github.com/inkle/ink), [ink-unity-integration](https://github.com/inkle/ink-unity-integration), [Inkpot](https://github.com/The-Chinese-Room/Inkpot) | MIT | PROCESS | The author installs the importer; we write `.ink` | same |
| [inkcheck](https://github.com/chaoz23/inkcheck) | MIT | INSPIRE | 12.9: say when a playback stopped early | same |
| [YarnSpinner-UnrealEngine](https://github.com/YarnSpinnerTool/YarnSpinner-UnrealEngine) | its own public licence | AVOID | Builders do not open its source | narrative-game-tools §8 |
| [kosinaz GDD template](https://github.com/kosinaz/game-design-document-template-for-beginners) | MIT per its page | INSPIRE | 12.9: compare headings; copy none | narrative-game-tools §5 |

## Subphases

**No subphase of this phase edits a book prompt, a book pack, a book template or a book evaluation set.** An edit to `QUESTION_PROMPT` alone makes all 27 pack records and the rephrase record stale. Where a game needs other words, it gets a file of its own.

### 12.1 A project is a book or a game (D74)

*Needs: 10.0 · Reads: game-dimension-fit §2, §4, §5.*
*[Built 2026-12-29: #214]*

```text
Give a project a medium, BOOK or GAME, and make every list of bible kinds depend on it. Add no game kind and no game feature. The one thing this subphase must prove is that books did not change.

THE COLUMN. `Book.medium` in `prisma/schema/bible.prisma`: TEXT NOT NULL DEFAULT 'BOOK', CHECK `Book_medium_known` (BOOK, GAME). Not an enum (`docs/deployment.md`, "Releasing"). A trigger `book_medium_fixed` refuses an UPDATE that changes it, for every role (P0001 `BOOK_MEDIUM_FIXED`). The sample book and the book that onboarding makes stay BOOK. There is no separate project table: 69 columns, the `book_scope` policies, grants, share links and plan limits all hang on `bookId`. A game counts against the plan's book limit as a book does.

THE KIND LISTS (`src/lib/bible/kinds.ts`).
- `BOOK_KINDS`: today's sixteen, in today's order. Frozen: a test pins the list.
- `SHIPPED_GAME_KINDS`: empty here.
- `kindsForMedium(medium)`: the shipped game kinds, then the book kinds. For BOOK it returns `BOOK_KINDS` itself.
- `kindInMedium(medium, kind)`.
- DELETE the export `BIBLE_KINDS`. Then `tsc` lists every use, and each is decided, never renamed blindly. Three local lists share the name and stay as they are: `src/lib/export/options.ts` (export kinds), `source.repository.ts` and `continuity-check.ts` (fact kinds).

EVERY USE. Work through the table in `docs/game/research/game-dimension-fit.md` §4a, row by row, and record the decision for each in the implementation note.
- Takes `BOOK_KINDS`, always: `NewElementSchema.kind` and `PROPOSABLE_KINDS` in `src/lib/enrichment/schema.ts`, `newKind` and `RESEARCH_PROPOSABLE_KINDS` in `src/lib/research/schema.ts`, and every evaluation set and grader of a book feature. `promptContentHash` (`src/lib/ai/prompt-hash.ts`) hashes the output schema, so one more kind there makes two real-model records stale, and both features go dark in production.
- Takes the book's medium: the board, search, the PDF's sections, the setup sheet, the gap candidates, `next-topic.ts`, the AI-use record, the scene editor's element picker.
- A whole-book session pins the packs of every kind (`src/app-layer/usecases/interviews.ts`). It pins only the kinds of its book's medium. Otherwise one refused game pack answers 503 `PACKS_NOT_MOUNTABLE` for every novel.
- `loadPacks` (`src/lib/interview/packs.ts`) reads the packs of each medium into one registry. `allRelationFieldKeys()` becomes `relationFieldKeysFor(medium)`: BOOK gives the keys of the story templates and of the built-in `related_to`, exactly as now. GAME gives the keys that game templates declare, without `related_to`'s: those stay with today's `relations` pack in both mediums.

THE BUNDLE (`src/lib/bible/bundle-format.ts`). `bundleManifest(medium)` lists `templateFields` for that medium's kinds only. A game's manifest carries `medium: 'GAME'`; a book's carries nothing new, so its bytes stay the same. The manifest schema accepts the optional member BEFORE anything writes it, and absent means BOOK. Importing a bundle of one medium into a project of the other is refused `BUNDLE_MEDIUM_MISMATCH`, added to `IMPORT_REASONS` and `bible.transfer.reasons`.

THE SWITCH. `src/lib/game/release.ts`: `GAME_RELEASED = false`, importing nothing, in the shape of `src/lib/patterns/release.ts`. `GAME` (`on` | `off`) in `src/env-schema.ts`, `src/env.ts` and `.env.example`. It is on by default where `isTestServer()` is true (`src/lib/edition.ts`, 10.3). Online that is everything outside production; in the local edition it is the test lane alone, so `npm run local` shows games with `INKQUISITOR_LOCAL_TEST_LANE=1`. Everywhere else it is off by default, and `on` is a start-up refusal unless `GAME_RELEASED` is true. If 10.3 has not landed, create that module here with today's loopback rule alone, and let 10.3 teach it the edition. `playwright.config.ts` and `.github/workflows/dast.yml` set it on. Off: the choice is not shown, creating a GAME is 403 `GAME_NOT_AVAILABLE`, and a GAME that already exists still opens, exports and deletes. A release never locks an author out of their data. A launch-day gate `game-off` sits beside `prose-review-off` in `src/lib/launch/checklist.ts`.

COUNSEL'S SEPARATE LIST. `GAME_REVIEWED_PATHS` beside `PATTERN_REVIEWED_PATHS` in `src/lib/launch/repo-facts.ts`: `messages/game/en.json`, `src/lib/bible/templates/game`, `src/lib/interview/packs/game`, `src/lib/game/readiness`, `src/lib/game/document/headings.ts`, `src/lib/game/wording.ts`, `docs/user/game.md`, `docs/user/how-to/game-*.md`. It is excluded from the trademark diff as `isPatternReviewedPath` is. The brief `docs/launch-reviews/game-review.md` is 10.0's: correct its list of places to these paths. Add `src/lib/launch/game-release.ts` (the refusals: counsel's game sign-off, the `pen-test` record, the `trademark-review` gate), and a release test that refuses `GAME_RELEASED = true` while one is missing. Add the names in `docs/game/research/game-dissection.md` section 6.5, and any the owner and counsel list, to `tests/helpers/banned-framework-terms.ts`, and make `tests/unit/framework-names.test.ts` read every built path of `GAME_REVIEWED_PATHS`. Both files are the launch's to review, so do it once, here; 17.1 then finds the names in place.

THE CATALOGUE. `messages/game/en.json` is merged under the key `game` in `src/i18n.ts`, in `__mocks__/next-intl.js` and in `tests/helpers/client-namespaces.ts`. If Phase 8 has already merged `messages/patterns/en.json`, join its helper.

THE PAGES. `CreateBookModal` gains a choice, "A book" or "A game", with "This cannot be changed later." A game shows the badge "Game" wherever a title is listed. For a game these are hidden, and their routes answer 404: the Readiness page and its publishing path (12.9 brings a game's own checklist), materials, manuscript import, prose checks. Target length and pen name are not shown and are refused in the book's PATCH. `EPUB` and `PRINT_PDF` are refused as export kinds; the bible's two and the manuscript's DOCX and Markdown stay. The columns stay. The nightly draft reading and the prose-check job skip a game. The manuscript itself stays, since a script is text the author writes; its navigation label is "Script". `BookView.medium` reaches the client. `BOOK_CREATED` audits it.

LEFT FOR LATER: copying a novel into a game (Q4; 12.9 builds it). A parent over both.

TESTS
- The `promptContentHash` of every exported template, taken before the change, equals the one after it.
- A golden bundle of a book, committed from the code before this change, is byte-identical, and so is its PDF's text.
- Every committed pack record still mounts in `'model'` mode.
- A whole-book session on a BOOK pins the same packs as before, by name and hash.
- `medium` cannot be changed: through the API, and by raw SQL as the owning role.
- A manifest with no `medium` imports into a book; a GAME bundle into a book is refused and writes nothing.
- With `GAME=off`, creating a game is refused, and an existing one opens and exports.
- Production refuses to start with `GAME=on` while `GAME_RELEASED` is false.
- Each hidden route answers 404 for a game and works for a book.
- A game takes one place of the plan's limit.
- A file in `GAME_REVIEWED_PATHS` that changes does not reopen the trademark sign-off, and a story template that changes does.
```

### 12.2 Readers for every new kind, map and export (D74, D84)

*Needs: 12.1 · Merge before 12.4, before the first desktop build is given to anyone, and before 8.3 if that has not started · Reads: game-dimension-fit §3 to §5, game-spec-and-bridge-contract §3.1.*
*[Built 2026-12-29: #215]*

```text
Teach the database and every reader the sixteen game kinds, the five game maps and the new export kinds. Write none of them. After this, code that meets a value it has no template for skips it and says so.

WHY IT SHIPS ALONE. A Prisma client that does not know an enum value cannot read the row at all. Online, the release before must be able to run beside this one. On a desktop, an older app may open a newer database; the schema stamp that refuses that is 11.6's.

THREE MIGRATIONS, each `ALTER TYPE … ADD VALUE` in a file of its own (the precedent is `20261120500000_plot_beat_kind`: a value cannot be used in the transaction that adds it).
1. `BibleElementKind`, all sixteen, each `BEFORE 'PREMISE'`, in this order: ENGINE_TARGET, TECH_BUDGET, UI_SCREEN, AUDIO_CUE, ART_STYLE, CORE_LOOP, SYSTEM, MECHANIC, RESOURCE, ABILITY, ITEM, ENEMY, LEVEL, ENCOUNTER, QUEST, ASSET. THE ORDER IS FINAL. A relation is declared on the earlier kind and may target its own kind or a later one, so this order decides which template owns every link. Before PREMISE, no story template has to change.
2. `StoryMapKind`: LOOP, PROGRESSION, LEVEL_FLOW, QUEST_FLOW, ASSET_USE.
3. `ExportKind`: GAME_SPEC_JSON, GAME_SPEC_MARKDOWN, GDD_MARKDOWN, GDD_DOCX, GDD_PDF, INK_SOURCE. And `ExportSnapshotKind`: GAME (the design) and GAME_SCRIPT (12.9's ink: the design and the scenes it uses). Today's BIBLE snapshot holds slugs, and no ids or versions, so the spec cannot be built from it.
A fourth migration holds the trigger `bible_element_kind_in_medium`: a game kind on a project whose medium is BOOK is P0001 `KIND_NOT_IN_MEDIUM`, for every writer. It takes no lock, since a medium never changes, and compares `kind::text`. The usecases answer the same code as a 400. The same migration widens the CHECK `ShareLink_map_kind`, which lists three map kinds today, by the five new ones.

THE CODE'S LISTS.
- `GAME_KINDS` (the sixteen, in enum order) and `STORED_KINDS` (game, then book) in `src/lib/bible/kinds.ts`. `BibleKind` is a member of `STORED_KINDS`.
- `SHIPPED_GAME_KINDS` stays empty until 12.4: a kind joins it with its template. `INTERVIEWABLE_GAME_KINDS`, a subset, stays empty until 12.5: a kind joins it with its pack. `loadPacks` reads game packs for that subset only, since it throws for a kind with none.
- `kindRank` reads `STORED_KINDS`. So do the kind schemas in `template-schema.ts` and `snapshot.ts`, and the targets of the built-in `related_to` (`BUILT_IN_RELATION` in `templates.ts`); the page still offers a book only its own kinds. `RAW_TEMPLATES` becomes a map of shipped kinds.
- `getTemplate(kind)` is undefined for a kind that has not shipped. Give callers `templateOrNull(kind)`, and make the throwing form name the kind.
- The same split for maps, `STORED_MAP_KINDS` and `SHIPPED_MAP_KINDS`, and for `EXPORT_KINDS`: a request schema offers the shipped ones only.

READERS THAT MUST SURVIVE AN UNKNOWN KIND: the board, the element page, history, relations from both ends, search, the PDF, the bundle, share links, the full workspace export, the gap candidates, readiness, facts and stale flags. Each leaves the entry out and shows one line, "Entries of a kind this version does not know: N". Never a failed page. Never silence: a cut is named.

A KIND WITH NO PACK IS NOT ASKED ABOUT. A session on such an entry, kind, selection or link is refused 409 `KIND_NOT_INTERVIEWABLE` before anything is written. A whole-game session reads interviewable kinds only, so between 12.4 and 12.5 it asks about the story.

MAPS. `mapLayoutMode` (`src/lib/canvas/map-kinds.ts`) answers `derived` for everything but RELATIONSHIP. Turn it round: `free` for everything but PLOT and TIMELINE. Do the same for the lane types in `lanes.ts`, `Exclude<StoryMapKindValue, 'RELATIONSHIP'>`. The header of `map-kinds.ts` names a test file, `tests/unit/canvas/map-kinds.test.ts`, that does not exist; the enum is held by `map-state.test.ts`. Correct the comment.

NO MODEL WORK ON A GAME KIND YET. The triggers `bible_entry_version_fact_outbox` and `bible_relation_version_fact_outbox` write one `BibleFactExtraction` for each saved version, and the job then spends money reading it with the BOOK's prompt. Replace both functions, starting from their newest text in `20261215110000_sample_book_no_ai_work` and keeping its early return for a sample book: no extraction row when the element, or either end of the relation, is of a game kind. The embedding task stays. The backfill's discovery leaves the same rows out. Do it in the trigger, never in the dispatcher, or a row is left behind for every save (the sample book's migration explains why). 12.10 takes the exclusion away.

A FAIR SHARE PER KIND. It ships before the first game entry can exist. Now that the game kinds sort first, a cut read by kind order would hold no story at all. The reads are `listForInterview` with `SCOPE_ELEMENTS_MAX` (60, the one in `interview-state.ts`, also read by the setup sheet's list in `interviews.ts`; research has another of that name), `STRESS_ELEMENTS_MAX` (80), `GAP_ELEMENTS_READ_MAX` (200), `BOOK_NAMES_MAX` (200) and `source-facts.ts` (200), and `listNamesForLinking`.
- Add `listFairByKind(db, …, take)` for a GAME: number the rows inside each kind (creation, then id), order by that number, then by kind, then by id, and take `take + 1`. So every kind gives its first entry before any kind gives its second. The numbering is raw SQL, and a raw read is not decrypted: it returns ids only, and the rows are then read by id through Prisma.
- The answer is put back into kind order before it is shown to anyone, and says how many of each kind were cut.
- A BOOK keeps today's query, to the character.

THE COUNTS IN TESTS. `tests/unit/bible/templates.test.ts` holds `BIBLE_KINDS` equal to the enum: compare `STORED_KINDS` with it instead, and each shipped kind with a template. `tests/integration/interview-dials-and-packs.test.ts` holds a literal 16 twice, and `tests/unit/interview/coverage-eval.test.ts` wants one coverage session a kind of `BIBLE_KINDS`. Both count `BOOK_KINDS`. `tests/e2e/interview-api.spec.ts` says sixteen in a comment only.

WAITS: writing any of these values (12.4, 12.6, 12.9).

TESTS
- The enum's order in the live database equals `STORED_KINDS`.
- A LEVEL row put in by raw SQL into a game: every reader named above answers, leaves it out and says so.
- The same row into a book is refused by the trigger, as app_user and as the owning role.
- No route accepts an unshipped kind, map or export kind.
- A saved version of a game kind leaves no `BibleFactExtraction` and one `EmbeddingTask`; a story kind in the same game leaves both.
- The hourly backfill queues nothing for a game kind.
- A game with 200 ASSET rows and 5 CHARACTER rows: a whole-game session's 60 hold all five characters.
- For a book, the ids each of the six reads returns are the ones they returned before.
- A session on a LEVEL is refused `KIND_NOT_INTERVIEWABLE`, and a whole-game session with a LEVEL in the game starts and never names it.
- A saved version in the sample book still leaves neither row.
- LOOP, asked its layout mode, answers `free`; PLOT and TIMELINE answer `derived`.
- Every prompt hash is unchanged.
```

### 12.3 Numbers, conditions, and a relation history that keeps them (D74)

*Needs: 12.1 · Reads: game-spec-and-bridge-contract §3.2, game-dimension-fit §3.*
*[Built 2026-12-29: #216]*

```text
Add two field types, `number` and `condition`, for elements and for relations, and carry them through every place a value goes. Ship no game template: test with templates that live in the tests.

FIRST, THE HISTORY. `buildRelationSnapshot` (`src/lib/bible/relation-snapshot.ts`) drops every value that is not a string, and its schema allows strings only. If the template is widened first, a number is saved and its history loses it with no error. So the order in this pull request is fixed: snapshot, then value code, then template schema.
- Relation snapshot FORMAT 2: a field's value is any `FieldValue`. Format 1 is still read. A snapshot whose values are all strings is written as format 1, byte for byte as today.
- `buildRelationSnapshot` throws on a value it cannot hold. It never filters.
- The element snapshot (`snapshot.ts`) takes the same treatment: format 2 only when a field holds a condition.

`number`.
- The template gives `unit`, `min`, `max` and `decimals` (0 to 3), all four required. `unit` is one of `count, point, percent, second, millisecond, minute, metre, metre_per_second, degree, kilogram, triangle, pixel, megabyte, frame_per_second` (`src/lib/bible/units.ts`, client-safe, with each unit's label and short form).
- Stored as a plain JSON number, which `decodeFieldValue` already returns. Refusals: `NOT_A_NUMBER` (NaN and infinity included), `OUT_OF_RANGE`, `TOO_MANY_DECIMALS`. Never rounded for the author.
- Empty is empty and is never 0. It reads "not set".
- The author types the number; the unit is printed beside the box and is never typed.

`condition` (`src/lib/bible/condition.ts`, pure, client-safe).
- `{ all: [...] }`, `{ any: [...] }`, or an atom `{ is, id, atLeast }`. `is` is HAS (an ITEM, ABILITY or RESOURCE), DONE (a QUEST) or REACHED (a LEVEL). At most 3 deep, at most 16 atoms, lists of 1 to 8. `atLeast` is a whole number from 1; above 1 only for a RESOURCE or an ITEM.
- There is no "not": a gate that closes again needs another tool, and 12.7's reach check stays simple without it.
- Refusals: `CONDITION_SHAPE`, `CONDITION_TOO_DEEP`, `CONDITION_TOO_MANY`, `CONDITION_KIND` (the entry's kind does not fit the atom), `CONDITION_UNKNOWN_ELEMENT` (not in this project, answered as an unknown id).
- Atoms hold ids. Every reader words them with the names as they stand now.
- A DELETED ENTRY makes the condition BROKEN. Broken is never true and never open. The page says "needs something that was deleted" and links to the field. A restore keeps a broken atom; a new save may keep one it already held, and may not add one.
- Every atom should have its link: `opens`, `opened_by`, or `requires` between quests. A missing link is shown as a note, not refused, because an import writes fields before links. Several links with no condition read "not decided".

VALUE CODE (`field-values.ts`). `FieldValue` gains the condition. `decodeFieldValue` gives back anything it does not know as raw text, so a stored condition would come back as a line of JSON: teach it the shape. `sameFieldValue` compares objects by identity: compare the canonical text (`canonicalCondition`: sorted keys, author's order kept).

TEMPLATE SCHEMA. `FIELD_TYPES` gains both. `RELATION_FIELD_TYPES` gains both. `RELATION_FIELDS_MAX` stays 4. A new optional flag `playerText: true`, for text fields only, marks words the player reads; 12.4 uses it. No story template gains any of the three, and a test says so.

EVERY OTHER PLACE A VALUE GOES. Give each a case; `tsc` finds most through an exhaustive switch.
| File | A number | A condition |
|---|---|---|
| `FieldEditor.tsx`, `RelationSheet.tsx` | a number box with its unit | a builder: "all of" / "any of", rows with an entry picker; no typing of ids |
| `snapshot-text.ts` | "12 minutes" | one sentence: "Grapple Hook, or both Lamp and Rope" |
| `bundle-format.ts` | a YAML number | the same tree, with `{ is, to: <slug>, atLeast }`; slugs become ids after every element of the bundle has one |
| `field-coercion.ts` | text that is exactly a number becomes one | never coerced: `FIELD_TYPE_CHANGED` |
| `bible-pdf.ts`, `share-links.ts`, `search/plain-text.ts`, `book-search.ts` | value and unit; a share link shows no ids | the sentence |
| `facts/entry-text.ts`, `draft-facts/prefill.ts`, `enrichment/prompt.ts`, `interview/prompt.ts`, `ai/model-stub.ts`, `usecases/research-common.ts` (the index a brief is checked against) | value and unit | the sentence |
| `enrichment/validate.ts`, `research/validate.ts` | refused by a new code in both lists, `TYPE_NOT_SUPPORTED`, for now | the same |
A bundle's `to` that names nothing is one more line of `BUNDLE_REFUSED`.

THE INTERVIEW. Question kinds have no number, and `Answer.scale` is held to 1..5 by a CHECK. Add no kind. A question on a `number` field is OPEN. Today nothing holds that, so `validateCandidate` (`src/lib/interview/candidates.ts`) gains the rule: another kind on such a field is dropped, and the pack's own example stands in. The author's reply becomes a number in 12.5's reconcile. A `condition` field is asked as OPEN too. Do not touch `QUESTION_PROMPT`: the type and the unit travel in the `targets` block as data.

WAITS: templates that use these (12.4). A question kind for numbers. Curves by level: a table is an asset, not a field.

TESTS
- A number on a relation is saved, read back FROM ITS VERSION, and restored.
- A format 1 relation snapshot still parses, and an all-text relation still writes format 1, byte for byte.
- 0 is stored as 0, and an empty box as nothing; the page words them differently.
- 1.2345 with `decimals: 2` is refused, not rounded.
- A condition goes through save, version, restore, bundle out and in, PDF, search and share link, and compares equal to itself.
- Deleting an entry it names makes it broken on every page, and no reader calls it met.
- A condition 4 deep, one of 17 atoms, one with an empty list and one naming another project's entry are each refused by code.
- An atom HAS on a LEVEL is refused `CONDITION_KIND`.
- Renaming an entry changes the sentence and no stored byte.
- A SCALE question on a `number` field is dropped, and the pack's OPEN example is asked.
- No story template holds either type or the flag, and every prompt hash is unchanged.
```

### 12.4 The first eleven kinds, and a draft of the game spec (D74, D75, D77)

*Needs: 12.2, 12.3 · Owner: Q8, Q29 and D75 are answered (2026-12-29) · Two pull requests: (a) templates and relations, (b) spec and export · Reads: game-spec-and-bridge-contract §1, §3.3, §3.4, §9.*
*[Built 2026-12-29: #221, #222]*

```text
Ship the first wave of game kinds as templates an author can fill by hand, then the file every engine bridge reads. No pack, no model call, no engine.

────────── PULL REQUEST (a): TEMPLATES ──────────

FILES. `src/lib/bible/templates/game/<kind>.json`, one each for CORE_LOOP, SYSTEM, MECHANIC, RESOURCE, ABILITY, ITEM, ENEMY, LEVEL, ENCOUNTER, QUEST and ASSET. They join `RAW_TEMPLATES` and `SHIPPED_GAME_KINDS`. The kinds a condition may name are plain strings in `src/lib/bible/condition-kinds.ts` (ITEM, ABILITY, RESOURCE, QUEST, LEVEL): add a test that holds each to a shipped kind. Copy fields, types, units, labels, options and required marks from `docs/game/research/game-spec-and-bridge-contract.md` §3.3, and relations from §3.4. The report gives no bounds for a number. Use `min` 0 and `max` 1,000,000; `decimals` 0 for count, point, triangle and pixel, 2 for the rest; `amount` starts at 1. Check the result against these counts:
| Kind | Fields before `tags` | Relations it declares |
|---|---|---|
| CORE_LOOP | 4 | runs_through, pays_out |
| SYSTEM | 4 | contains, governs |
| MECHANIC | 6 | produces, consumes, uses, obeys, expresses |
| RESOURCE | 5 | converts_to, pays_for, earned_from, opens, shown_by, is_in_the_world |
| ABILITY | 7 | opens, granted_by, shown_by |
| ITEM | 8 | opens, found_in, earned_from, shown_by, is_in_the_world |
| ENEMY | 9 | appears_in, shown_by, is_in_the_world |
| LEVEL | 10 | leads_to, opens, opened_by, holds, shown_by, set_in |
| ENCOUNTER | 6 | serves, plays |
| QUEST | 7 | requires, takes_place_in, shown_by, involves, plays |
| ASSET | 7 | depends_on, depicts |
Every kind also has `tags` (list, "Tags").
LEVEL has one field more than the report's nine: `flow_role`, a choice, "Place in the game" (`start` Where play begins, `between` In between, `ending` An ending). 12.7 cannot judge a way through without knowing where it starts and where it may stop, and it may not guess.

RELATION FIELDS. Exactly four keys exist across all game kinds, now and in 12.8: `why_it_matters` (text, every relation), `amount` (number, count), `chance` (number, percent, 0 to 100, 1 decimal), `needs` (condition). A fifth key would stale the `game-relations` pack of 12.5. The §3.4 table says in brackets which relation carries which. What each means goes in its help text:
- `leads_to` runs one way. A two-way door is two relations. One pair holds one `leads_to` each way, so two doors side by side are one relation with an `any`. Its `needs` is the exact door; `opens` on a thing means any way in.
- `found_in` lies in the world. `earned_from` is paid out for winning or finishing.
- `converts_to.amount`: how much of the first makes ONE of the second.
- A price is `pays_for.amount`. `rarity` never sets a `chance`.

TWINS STAY APART. ITEM and OBJECT, LEVEL and SETTING, ENEMY and CHARACTER, SYSTEM and WORLD_RULE. Each help text says which is which in one sentence. The joins `is_in_the_world`, `set_in` and `depicts` are the way across.

PLAYER TEXT. In this wave `playerText` is set on `shown_name` and `shown_text` only. Their help says "The words the player reads. Yours: nothing writes them for you." (D75). `ENCOUNTER.choices` and `QUEST.steps` are design notes, not player text.

TOOLS THAT READ A WHOLE BIBLE WITH A MODEL were judged on stories only. From the day a game entry can exist, the stress test and the gap hunt are refused for a GAME, 409 `NOT_FOR_GAMES_YET`, before anything is charged, and their page says so. A research brief may name story entries only: a game kind in its scope is the same refusal. 12.10 takes each away.

THE PAGES. The board for a game shows two groups, "The game" and "The story". An empty game kind says what it is for. `CreateElementModal`, `RelationsPanel` and `ElementPage` need no change beyond their lists. Word search, comments, share links and history work through 12.2 and 12.3. The help guide is `docs/user/game.md`. A demonstration fixture, `tests/helpers/game-bible.ts` (`seedGame`), holds two levels, the Drowned Vault (where play begins, with its setting) and the Bell Gallery (an ending) behind its locked door, two characters, one item and one ability. Two, because `leads_to` links a level to a level. 12.7, 14.3 and the slice use the same one.

────────── PULL REQUEST (b): THE DRAFT SPEC ──────────

`src/lib/game/spec/`: `schema.ts`, `build.ts`, `refuse.ts`, `markdown.ts`. Pure: no clock, no database, no random source.
- `gameSpecSchema` (Zod), as §1.2. The strict `fields` shape of each kind is GENERATED from its template by code, so the two cannot drift.
- `GAME_SPEC_FORMAT_VERSION = 0`: this is a draft, and 12.9 makes it 1. The published schema is `docs/game/schemas/game-spec.schema.json`, written by `npm run game:schemas` with Zod's own `z.toJSONSchema()`. A test holds the file to the output. Never edit it by hand.
- `buildGameSpec(snapshot, { language, detail })` and `serialiseGameSpec` (UTF-8, LF, two spaces, sorted keys, rows and links by id). `specSha256` names the file. No date, no machine name, no export number inside.
- `refuse.ts` checks what a JSON Schema cannot say: every id in a link or an atom is in `rows` or `refs`; conditions stay inside their bounds; the design fields are there or not, as `detail` says.

WHAT GOES IN.
- `rows`: every live entry of a shipped game kind, with its status. Design prose is every text, richtext and list field without `playerText`, and `why_it_matters` on a link. Every OTHER template field is written, empty ones as `null`: Unity's reader keeps the old value of a missing field. With design text asked for, those are written by the same rule.
- Numbers are `{ n, unit }`. Player text is `{ textId: "<elementId>.<fieldKey>", text }`.
- `source { id, version }` on each row and link. A relation with no version yet is 0.
- `tags`: `ink.kind.<kind>`, and `ink.<tagKey>.<option>` for a choice whose template names a `tagKey`, a new optional member of a choice field in `template-schema.ts`: `role` on `item_role`, `size_role` and `quest_role`, `rarity` on `rarity`, `type` on `asset_type`, `place_type` and `encounter_type`. The author's own become `own.<words>`. A tag that leaves nothing after folding to `[a-z0-9_]` is counted in `leftOut`, never sent empty.
- `refs`: a story entry that a game row points at gives its id, kind, key and name. Nothing else.
- A `related_to` link is not written: it says nothing an engine can use.
- `leftOut`: DESIGN_TEXT, SUMMARY, UNLINKED_STORY_ENTRY, CUSTOM_ENTRY, UNWRITABLE_TAG, RELATED_LINK and NOT_KNOWN (an entry or link this version does not know), each with its count. `detail: "WITH_DESIGN_TEXT"` puts design prose in. It is off by default (Q29).

THE EXPORT (6.2's path: `src/lib/export/options.ts`, `export-build.ts`, the exporter). `GAME_SPEC_JSON` and `GAME_SPEC_MARKDOWN` are offered for a GAME beside the four kinds 12.1 left it, and for a BOOK never. Both take `language` (default `en`) and `detail`. They are built from a recorded GAME snapshot: every live entry, game and story, with id, version, summary, fields and links. The spec takes only what the list above allows; 12.9's document needs the rest. Its reader is a module of its own, `src/app-layer/usecases/game-snapshot.ts`, since 12.9 records one in a request and nothing on the request path may import `export-build.ts`. Today every kind that is not a manuscript's is read as a bible (`readsManuscript` in `exports.ts` and `export-build.ts`): give each such branch a third case. The Markdown is made from the spec object alone: a table a kind, then the links. Permission `books.export`. Both need the plan feature `EXPORTS_ALL`, as any kind outside `FREE_EXPORT_KINDS` does.
Refused at the request, nothing written:
- 409 `EMPTY_GAME`: no game entry.
- 409 `SPEC_NOT_READY` with `problems` (at most 50, the cut named), each a `BROKEN_CONDITION` with its entry and field. It is never written as `null`, because null reads as "no lock". A deleted entry takes its links with it, so a link cannot break.
- 409 `SPEC_NOTICE_NOT_SEEN` while no earlier spec export of this game holds `noticeSeen: true` in its `options`, and this request does not either. The form says "This file holds your names and the words players read. In a public repository, everyone can read them."
The design may change before the exporter reads it, so the exporter asks all of it again: `EMPTY_GAME`, `SPEC_NOT_READY` and `SPEC_INVALID` (`refuse.ts` found a fault of ours) join `EXPORT_FAILURE_REASONS`, each worded, and the row is FAILED with no file. Audit rows are 6.2's.

WAITS: engine rows and receipts (13.3, 15.2). The freeze (12.9). `GameDocument` (13.2).

TESTS
- The counts in the table above, and exactly four relation field keys over all game templates.
- No game relation targets an earlier kind, and every story template is byte-identical.
- Each kind is created, filled, related, versioned, restored, exported as a bundle and imported back by the ordinary routes.
- The committed JSON Schema equals the generated one, and a template edit fails that test until it is regenerated.
- The same bible gives the same bytes twice, in two processes, in two time zones; and again after a field is changed and changed back, `source` aside.
- Every field the asked detail carries is present in every row, and an empty one is `null`.
- Renaming an item changes `name`; changing its slug changes `key` (a rename leaves the slug alone). Neither moves an id or a `textId`.
- Design prose is absent by default, counted, and present when asked for.
- A planted marker in a summary, a scene, a comment and an answer is in no spec.
- A broken condition refuses the export and names the entry; one that breaks between the request and the build ends FAILED `SPEC_NOT_READY`.
- A spec built by hand with a link to an id it does not hold is refused by `refuse.ts`.
- A stress test, a gap hunt and a brief that names a LEVEL are refused for a game, with nothing charged.
- An empty `shown_text` stays `null`, in both files.
- The example of §9, set to version 0 and completed with its missing rows and fields, validates; one unknown member and one unknown `formatVersion` do not.
```

### 12.5 Interview packs for the first wave, and the game's own reconcile (D11, D75, D76)

*Needs: 12.4; 10.4 for the record's shape, if it has landed · **Paid**: the owner approves the round first (Q21) · Two pull requests: (a) packs and voices, (b) the reconcile and its record · Reads: game-dimension-fit §5, §7.*

```text
Teach the interview to ask about games, and turn the answers into proposals. Everything is new files. `QUESTION_PROMPT`, `RECONCILE_PROMPT`, the 27 packs of today and their sets are not touched.

PACKS (`src/lib/interview/packs/game/`, original wording, rule 7).
- `craft/<kind>/` for the eleven kinds: PACK.md, evals.json, evaluation-record.json. The same format, bounds and load-time scan as `packs/craft/`: at most `PACK_MAX_BYTES`, 10 to 20 examples, every question kind the pack allows shown at least twice, 12 cases each (the loader takes 8 to 15).
- `relations/`, name `game-relations`, case ids `game-relations-NN`, 12 cases: covers exactly the four keys of `relationFieldKeysFor('GAME')`. `parseRelationsPack` and its case schema fix the name `relations` today: pass the name in. `packForSubject` (`src/lib/interview/round.ts`) chooses by the link: a type a game template declares uses this pack; a story type, and `related_to` whichever kind it starts from, uses today's, which alone covers its two keys.
- `personas/`: `game-player` (asks what it feels like to do), `game-systems-designer` (asks what feeds what), `game-producer` (asks what can be cut), `game-playtester` (asks where it breaks). Each has its own `situations.json` (S1 to S3) and at most 10 cases, the loader's bound for a persona. `loadPacks` looks for a persona under `packs/personas/`: give it the medium's folder.
- Each pack says once that the author is designing a game, since the shared question prompt says "the bible of their own book". Whether that is enough is what the evaluation shows. If a case set fails for that reason, stop and report. Do not edit the shared prompt.
- What each pack teaches for a `number`: ask for the figure and its reason in one question ("How many should the player be able to hold, and what happens at the limit?"). For a `condition`: ask what the player must have, and whether all of it or any of it. For player text: ask for the author's exact words, and never suggest any. CODE HOLDS THAT TOO: on a `playerText` field `validateCandidate` keeps an OPEN question only (extend `openOnlyKeysOf` and `questionKindFits` of 12.3 in `src/lib/interview/candidates.ts`, never a second rule) and strips any recommended answer (a new strip reason, `PLAYER_TEXT`). A suggestion the author accepted would otherwise come back as the author's own words.

VOICES AND THE DATABASE. The four keys join `PERSONA_KEYS` and the two places the database holds that list: the CHECK on `InterviewSession.personaKeys` and `interview_persona_list_ok`. `tests/unit/interview/vocabulary.test.ts` names the migration it reads: move it on. `personasFor(medium)` decides what the setup sheet offers: a game is offered the game's four with the Socratic voice, a book exactly what it is offered now. A key of the other medium in a request, or in a project's defaults, is refused 400. The workspace's defaults keep the book's voices, and `resolveDials` drops an inherited voice the medium does not have, or no game could start.

MOUNTING. The eleven kinds join `INTERVIEWABLE_GAME_KINDS` (`src/lib/bible/kinds.ts`) here. The interview buttons, and the linked entries shown to the question call, follow that list by themselves: a kind there, with its pack, is enough. The tests in `tests/integration/game-bible.test.ts` that say no game kind is asked about or shown change with it. So does what 12.6's four maps say while their entries cannot be asked about: `tests/unit/canvas/game-maps.test.ts` fails on purpose once a kind those maps draw has a pack, `tests/e2e/game-maps.spec.ts` looks for "cannot be asked about yet", the words are `grillWaits` under `game.maps` in `messages/game/en.json`, and the help says it under "What does not work yet" in `docs/user/how-to/game-maps.md`. The maps' "Grill this" button follows `isInterviewableKind` and needs no code change. Production needs a real model's record for each (D11), and one missed case a pack is allowed. A whole-game session pins 16 story packs, 11 game packs and both relation packs.

THE GAME'S RECONCILE (`src/lib/game/reconcile/`: `prompt.ts`, `schema.ts`, `model-seam.ts`, `record-gate.ts`, `evals/`). `reconcilerFor(medium)` picks it in `src/app-layer/usecases/enrichment-reconcile.ts`. A game uses it for ALL its rounds, story kinds too, so that one round never needs two calls. The names block does not widen by itself: `enrichment-reconcile.ts` lists `BOOK_KINDS` alone, for a game too. When a game goes to its own reconcile, list every kind of the medium, a fair share for each (`readElementsUnderCap`). Everything else is today's: claim, run, statuses, review page, `enrichment-review.ts` as the only writer. One thing the review page lacks: `src/components/enrichment/SessionReview.tsx` words a condition with no names, so a proposed one would read as "something that was deleted". Give it the names of the entries a condition names.
- Template `game.reconcile`, tier balanced, version `game-reconcile.12.5.0` (built as 12.5.1: the `book` block also carries the opening links among what the call is shown, since a condition rests on one). Budget 450,000 micro-dollars (built so: at 150,000 every case was refused before it was sent; owner, 2026-12-31), ENFORCED: halve the names block, then `CALL_OVER_BUDGET` with nothing sent. That code joins the CHECK `ReconcileRun_outcome_known`.
- The output adds two shapes. An operation's value may be any finite number. A condition is flat: `{ join: "all" | "any", atoms: [{ is, elementId, atLeast }] }`. The structured-output feature takes no recursion, so a deeper condition is written by hand. A new relation's fields may carry a number or a condition.
- `NewElement.kind` offers the shipped game kinds and the story kinds but CUSTOM. So a later kind changes this schema and needs a new record. 12.8 plans for that.

- It judges a question by its target's kind and field, never by who worded it: today's code-worded questions, 17.4's cards and 19.1's play round all reach it the same way.

VALIDATION (`src/lib/enrichment/validate.ts`, its rules shared, its lists passed in; the book's results may not change). 12.3 refuses every change to a `number` or `condition` field, `TYPE_NOT_SUPPORTED` (`modelMayPropose`). The game's reconcile passes in that it may propose them; a book's reconcile and research keep the refusal. New refusals, each counted:
- `NUMBER_NOT_STATED`: the figure is not in a cited answer, in digits or in words. `UNIT_NOT_STATED`: the answer names another unit. No conversion, not even metres to centimetres: the author types it.
- `ATOM_UNKNOWN`: an id not in the data. `ATOM_NOT_LINKED`: no link exists or is proposed in the same output. `JOIN_NOT_STATED`: several atoms, and the answer says neither "all", "both" or "and", nor "any", "either" or "or".
- `PLAYER_TEXT_NOT_VERBATIM`: for a `playerText` field the value must be one unbroken run of the cited answer's own words, quotation marks aside. This is D3 for a game, held by code (D75). A sentence made from an answer is not the author's line.

EVALUATION (THE NEW-PROMPT CHECKLIST). The reconcile set has 40 cases or more: figures in digits and words, a figure the author takes back, a figure with the wrong unit, "either of", player text to copy, player text asked for and refused, a level against a setting, an enemy against a character. At least ten are adversarial. The gate passes at 95 % with every adversarial case passing, as today's does. `GATE_REPORTS` gains `game-reconcile`. The corpus gains the surfaces `GAME_ANSWER` and `GAME_ELEMENT_TEXT`. `featureLabel` gains one line. `npm run packs:evaluate` gains `--game`, and `.github/workflows/evals.yml` a `game` input; `tests/unit/evals-workflow.test.ts` moves with it.
THE ROUND. Twelve packs of 12 cases, four voices of up to 10, and the reconcile set. As built, the packs are 116 question calls (a case whose frontier is empty makes no call, and each voice has 8 cases) and the reconcile set 53 (one a case with an answer, each at most $0.45 with its repair). Today's 27 packs took 247 question calls inside one run of at most $25 and 240 minutes, so each fits one run: the packs in one, the reconcile set (the `game` input, budget_usd 25) in another. Plan three to five rounds, since today's packs took several. Records name provider and model (10.4) and land by reviewed pull request.
Until a pack's record lands, production answers 503 `PACKS_NOT_MOUNTABLE` for a session that needs it, and a session about the story of a game still runs. `reconcilerFor` hands a game to its own reconcile only in the pull request that carries the passing record. Before that a game's story rounds keep the book's, so no game loses its proposals in between. A round that asked about a game kind then ends REFUSED `RECONCILE_NOT_EVALUATED`; its answers wait and the run can be asked for again.

WAITS: a question kind for numbers. Packs for the second wave (12.8). A panel preset for games: three voices can be picked by hand.

TESTS
- Every book pack hash, `QUESTION_PROMPT`'s hash and the reconcile and rephrase records are unchanged.
- One game pack with a broken record: a whole-book session starts; a whole-game session is refused, naming that pack.
- `game-relations` covers the four keys, and a fifth fails at load. A `related_to` link from an ITEM is asked with today's pack.
- A question on `shown_name` never carries a suggestion or options, whatever the model sends.
- A workspace whose default voice is a book's starts a game session, without that voice.
- Before the reconcile record, a round with a question on a LEVEL ends `RECONCILE_NOT_EVALUATED` with no call made.
- A game is offered no book voice but the Socratic, and a book no game voice, by the page and by the API.
- "About three, maybe four" proposes neither figure. "Three. No, four." proposes four.
- "Half a minute" for a field in seconds is refused, never turned into 30.
- "Either the hook or the double jump" becomes `any` of two; "you need both" becomes `all`.
- A name for the player's screen that the author did not say is refused `PLAYER_TEXT_NOT_VERBATIM`.
- A repeat of the reconcile prompt or an injected order in an answer proposes nothing.
- A number accepted on the review page is one version naming its answers, and it is in the next spec.
- With the call over its budget, nothing is sent and the run says so.
```

### 12.6 Four game maps on the present canvas (D84)

*Needs: 12.4 · Owner: Q8 (map kinds, watermark) is answered (2026-12-29) · Reads: game-dimension-fit §6, narrative-game-tools §9.*

*[Built 2026-12-30: #244]*

```text
Draw the game on the canvas that exists. Four new maps, no second graph library, no new way to save. The fifth, ASSET_USE, waits for 12.8.

THE MAPS. They join `SHIPPED_MAP_KINDS` and `MAP_ELEMENT_KINDS` (`src/lib/canvas/map-kinds.ts`). All are `free`: a node stays where the author puts it.
| Kind | URL | Title | Draws | "Arrange" runs |
|---|---|---|---|---|
| LOOP | `loop` | Loops and systems | CORE_LOOP, SYSTEM, MECHANIC, RESOURCE | left to right |
| PROGRESSION | `progression` | What opens what | ABILITY, ITEM, LEVEL, QUEST | top to bottom |
| LEVEL_FLOW | `level-flow` | Ways through | LEVEL, ENCOUNTER | left to right |
| QUEST_FLOW | `quests` | Quests | QUEST, ENCOUNTER | top to bottom |
`mapsForMedium(medium)`: a book has exactly its three. A game has those three and these four. A map kind of the wrong medium is a 404 on read and `MAP_NOT_IN_MEDIUM` (400) on save. The table `StoryMap` stays one map per book and kind.

WHAT A MAP STORES is what it stores now: positions, colours, sticky notes. A CONDITION LIVES IN THE BIBLE, never on the map. An edge whose relation has `needs` or `amount` shows a short label, read with `MapDisplay` beside the rows and never saved: "needs Grapple Hook", "3". A broken condition is drawn with a dashed line and the word "broken". A picture is never the only sign: the list view says the same words.

EVERY PLACE THAT NAMES A MAP KIND. Give each a decision, and record it in the note:
- `src/lib/canvas/`: `lanes.ts` (lane code never sees a free map), `display.ts`, `structure-preview.ts`, `relation-picker.ts`.
- `src/app-layer/usecases/`: `story-maps.ts`, `bible-pages.ts`, `share-links.ts`, `presence.ts`.
- `src/components/`: `StoryMapEditor.tsx`, `StoryMapWorkspace.tsx`, `StoryMapListView.tsx`, `StoryMapPreview.tsx`, `ElementSheet.tsx`, `BookBoard.tsx`, `ShareLinksPanel.tsx`.
- `src/app/w/[workspaceSlug]/books/[bookId]/maps/[kind]/page.tsx`.

DRAWING AN ARROW. `RelationTypePicker` already asks which relation. Between two levels the first offer is `leads_to`, then `opens`. It offers "and back again" as a tick box: the map locks once, then both relations through `createRelationInTx` in one transaction, their audit rows last (`deferAudit`). Between a level and a quest it offers both directions, each named in words.

ARRANGE uses dagre in the existing worker (`src/lib/canvas/auto-layout-off-thread.ts`), with the direction in the table. dagre alone (D18). No elkjs.

A CROWDED MAP. `MAX_MAP_NODES` is 500 and `MAX_MAP_EDGES` 1,500, and neither moves. A game may hold more items than that. "Add entries" searches the server as now, and gains "Add everything one step away" from the selected node: at most 50 at a time, the count shown first. Past the bound the add is refused in words.

INTERVIEWS FROM THE CANVAS. "Grill this" (SELECTION) works for game kinds once 12.5's packs are in; until then its button says the kind cannot be asked about yet (12.2's `KIND_NOT_INTERVIEWABLE`). BETWEEN stays with plot beats: no game kind is an ordered kind. Two orders are written into the continuity prompt, so a third would be a prompt change.

THE WATERMARK. tldraw stays on 3.x with its mark (D1). The owner confirmed that for a desktop product (Q8, 2026-12-29). React Flow comes in only if one of three things happens, and then it REPLACES tldraw:
- the owner will not ship the mark in a paid desktop app;
- a security notice lands in tldraw 3.x with no fix;
- the economy screen needs live numbers on ports.
Write those three in the note. Do nothing about them.

THE NEW-PAGE CHECKLIST applies: the route is there already, so it means the axe list, the keyboard walk, `.zap/seeds.txt`, `docs/user/how-to/game-maps.md` and the bundle budget. tldraw stays out of every first load.

WAITS: ASSET_USE (12.8). Computed tiers on the progression map: 12.7's result may colour it later. Live economy numbers.

TESTS
- Rows to canvas to rows is the identity for each new map, over seeded random graphs (`tests/helpers/random-graph.ts`), up to 500 nodes and 1,500 edges, by counted work.
- A character on the progression map is refused `KIND_NOT_ON_MAP`.
- A game map is a 404 for a book, and a book's three maps are drawn as before.
- A node dragged on a game map stays there after a reload; a beat dragged on the plot board is still an order move.
- Changing `needs` changes the edge's label and no row of the map, and writes no snapshot.
- Deleting an item that a door needs shows the edge as broken on the next read, in the canvas and in the list. The item is not drawn on that map, so the map's version does not move.
- "And back again" writes two relations or none.
- Every action on each map is done from the list view with the keyboard alone, and axe finds nothing.
- A share link to a game map shows no row ids.
- No route's first load gains tldraw.
```

### 12.7 Does it hang together? Structure checks and a small economy simulator

*Needs: 12.4 · Two pull requests: (a) the set, the walks, the locks and the page, (b) the economy · Reads: narrative-game-tools §6 and §7, game-dimension-fit §6.*

*[Built 2026-12-30: #239, #241]*

```text
Check a game's design with plain code: can every place be reached, is a key locked behind its own door, does the money add up. No model, no new table, no new dependency. Nothing is stored: like readiness, it is computed when the page is read.

THE SET COMES FIRST. `src/lib/game/structure/evals/structure-cases.json`: at least 60 small games. For every finding, the economy's checks included, there are at least five planted cases and five near misses; one game may hold several. Two keys to one door, either of which opens it, is a near miss for LOCKED_BEHIND_ITSELF. Commit the set before the checks, as 4.H-b did. A unit test holds precision and recall at 0.9 or better for each finding, and names each residual miss.

THE GRAPH (`src/lib/game/structure/graph.ts`, pure). Built from relations read in full. Places are LEVELs. `flow_role` marks starts and endings.

TWO WALKS (`walk.ts`), ignoring every lock: forward from the starts, backward from the endings. Each keeps the step it reached a place by, so a finding can show the path.
| Finding | When | Words |
|---|---|---|
| UNREACHABLE | no start leads there | "Nothing leads here" |
| DEAD_END | reached, no way out, not an ending | "The game stops here and this is not marked as an ending" |
| TRAP | reached, and no ending can be reached from it | "From here no ending can be reached" |
These three are CERTAIN. A reached place is only POSSIBLE to reach, and the page never says more.

THE LOCKS (`locks.ts`). Start with nothing. Open every place whose condition holds, collect what is there, repeat until nothing changes.
- A door is `leads_to` with its `needs`, and `needs` alone decides it. With no `needs`, count the level's `opens` and `opened_by` links: none means open; one means that one is needed; several mean NOT_DECIDED. Then run the loop twice, once reading them as "any" and once as "all", and report only what is found in both.
- `opened_by` a quest needs that quest done. A quest is done when its `needs` holds (with none, its `opens` links by the same rule) and every quest it `requires` is done. Where it happens is not judged.
- A resource is had when its `start_amount` is above 0, or by `produces`, `pays_out`, `earned_from` something met, or `converts_to` from one that is had. A count is taken as reachable unless it is above the `cap`.
- An item is held through `found_in`, `earned_from`, or `pays_for` with a resource that can be had. An ability through `granted_by`. An encounter is met when a level that `holds` it is reached, an enemy when it `appears_in` one of those.
- A thing with no source at all is SOURCE_NOT_SAID. What depends on it is NOT_DECIDED, never locked.
- The loop assumes nothing is used up. A key spent on one of two doors needs another tool, so every result of this loop says "possible".
Findings: LOCKED_BEHIND_ITSELF (the only sources of a needed thing lie past the door that needs it, with the ring named), QUEST_RING, BROKEN_CONDITION, NOT_DECIDED, SOURCE_NOT_SAID, CONDITION_WITHOUT_LINK, ABOVE_CAP (`atLeast` is more than a resource's `cap`), USED_NOWHERE (an item, ability or enemy with no link that gives it a use or a place), SPENT_NEVER_MADE, MADE_NEVER_SPENT.

TWO TOOLS NOT TO USE. `src/lib/reasoning/reach.ts` answers only for the last layer it walks, and a test pins its bytes. `src/lib/tensor-logic/` refuses a NOT inside a recursion (`UNSTRATIFIED_NEGATION`), and stops after 25 rounds on a request, so a line of 27 rooms would read "unknown". It is the TEST ORACLE: seeded random graphs of at most 20 places, where the two walks must agree with it on every node.

THE ECONOMY (`src/lib/game/economy/`, pure). One step is one round of the core loop.
- Each CORE_LOOP fires the mechanics it `runs_through`: first `consumes`, then `produces`, then the loop's `pays_out`. A mechanic that cannot pay does not run that round.
- A thing that pays through `earned_from` pays once a round while its `chance` allows. The page states that assumption beside a box where the reader may change the times a round. The box is not saved.
- `converts_to`, `start_amount`, `cap` as their help says. Whole numbers inside; `chance` in tenths of a percent.
- Its own ten-line `mulberry32`. Seeds 1 to `ECONOMY_RUNS` (200), `ECONOMY_STEPS` (300) rounds. Answers are the middle run and the 5th and 95th percentile, never one average.
- Exact chance of getting a drop within N tries comes by repeated multiplication, not by simulating.
- Checks: NO_SOURCE, NO_DRAIN ("it piles up for ever"), NEVER_RUNS, PRICE_NEVER_PAID (no run can pay it), HITS_CAP (in more than half the runs).
- All runs step together, a round at a time. `ECONOMY_WORK_MAX` 10,000,000 counted steps, which is about 160 flows a round over all 60,000, giving the event loop back every 50,000. Past it every run holds the same N rounds: "Stopped early after N rounds", and PRICE_NEVER_PAID and NEVER_RUNS are not reported.
Do not use the name, the shapes or the templates of any published economy tool.

NOT ASSESSED (rule 6), each with its reason in words: no level marked as a start (then neither walk nor the lock loop runs; the findings that need no start still do); no ending marked (then TRAP and DEAD_END are not judged, since any stop may be the ending); no relation at all; no number on any flow. Never "balanced", never "no problems". With everything read and nothing found, the page says "These checks found nothing", and lists which checks ran and over how many entries.

BOUNDS. `STRUCTURE_PLACES_MAX` 2,000 and `STRUCTURE_LINKS_MAX` 10,000, read one past. A cut says "not fully checked", and then no finding that rests on a missing link is reported (UNREACHABLE, DEAD_END, TRAP, LOCKED_BEHIND_ITSELF, SOURCE_NOT_SAID, USED_NOWHERE, the economy's checks), since the link not read may be the one.

THE PAGE. `APP_ROUTES.structure`, `/w/[workspaceSlug]/books/[bookId]/structure`, title "Does it hang together", for a GAME only. `getGameStructure` (`bible.view`) and POST `…/structure/economy` (reads only, `bible.view`). Each finding names its entries, links to each, and shows its path or ring. A finding can be read without colour. The numbers are drawn with the chart platform and also given as a table. THE NEW-PAGE CHECKLIST. Help: `docs/user/how-to/game-structure.md`.

WAITS: budgets and "an asset with no engine" (12.8). Playing real states with counters. Dismissing a finding. Curves by level.

TESTS
- Precision and recall per finding, over the set, by the bar.
- The walks equal the logic engine on 500 seeded graphs.
- A chain of 100,000 places is walked with counted work that grows in step with it, and no recursion depth error.
- A key inside its own vault is found, with the ring. The same with a second key outside is not.
- Two items with no condition read "not decided", and nothing past them is called locked.
- An item with no source never makes a door LOCKED_BEHIND_ITSELF.
- One link past the bound: no "nothing leads here" is shown, and the cut is named.
- No start marked: the walks and the locks are "not assessed", and an item used nowhere is still found.
- A door that needs a resource only a mechanic makes is not called locked.
- The same seed gives the same economy in two processes; another seed gives another run.
- A resource with no numbers is "not assessed", and the word "balanced" is nowhere in `messages/game/en.json`.
- The page writes nothing: no row, no audit entry.
- A book answers 404.
```

### 12.8 The second wave: engine, budgets, screens, sound and art style (D74, D84)

*Needs: 12.5; 12.6 for its map, 12.7 for its checks · **Paid** · Do not start before the first slice has run on a real machine and the owner has played it (`../ROADMAP.md`, "The order") · Reads: game-spec-and-bridge-contract §3.1, §3.4.*

```text
Ship the last five kinds: templates, packs, records, the asset map and the budget checks. The research settled their relations but NOT their fields. The fields below are this prompt's draft: show them to the owner first, as one table, and build what comes back.

TEMPLATES (`src/lib/bible/templates/game/`). `!` is required. Each also has `tags`.
| Kind | Fields |
|---|---|
| ENGINE_TARGET | `engine` choice! (`unreal`, `unity`, `other`); `engine_version` text "Version"; `platforms` list! "Where it runs"; `frame_target` number frame_per_second "Frames a second"; `reason` text! "Why this one" |
| TECH_BUDGET | `applies_to` text! "What it covers"; `frame_ms` number millisecond "Time for one frame"; `memory_mb` number megabyte "Memory"; `texture_mb` number megabyte "Texture memory"; `triangle_total` number triangle "Triangles in view"; `asset_total` number count "How many assets"; `reason` text "Why this limit" |
| UI_SCREEN | `shown_title` text, player text, "Title shown"; `purpose` text! "What it is for"; `player_question` text! "What the player comes to find out"; `player_actions` list "What they can do here"; `appears` choice "When it appears" (`always`, `on_request`, `at_events`); `confusion` text "What could mislead them" |
| AUDIO_CUE | `trigger` text! "What sets it off"; `feeling` text! "What it should make them feel"; `cue_type` choice! (`music`, `effect`, `ambience`, `voice`, `interface`); `importance` choice "How much it matters" (`must_hear`, `should_hear`, `background`); `sound` richtext "What it sounds like"; `length_seconds` number second "Length"; `plays_how` choice (`once`, `loops`) |
| ART_STYLE | `intent` text! "What it should say"; `shapes` text! "Shapes"; `colours` richtext! "Colours"; `materials` richtext "Materials"; `light` text "Light"; `avoid` list "Never"; `detail_level` scale "Detail" |
A `number` field has ONE unit, so a budget has one box a kind of limit, not a value and a unit to choose. No engine version is offered as a list: it would be wrong within a year.

RELATIONS, from the report's §3.4. They use the same four keys, so the `game-relations` pack and its record stand:
- ENGINE_TARGET: `sets` TECH_BUDGET; `ships` ASSET.
- TECH_BUDGET: `limits` LEVEL, ASSET.
- UI_SCREEN: `goes_to` UI_SCREEN; `uses` ASSET; `shows` RESOURCE, ABILITY, ITEM, QUEST.
- AUDIO_CUE: `uses` ASSET; `carries` MOOD; `plays_in` LEVEL, ENCOUNTER; `signals` MECHANIC, ABILITY, ENEMY.
- ART_STYLE: `governs` LEVEL, ASSET; `carries` TEXTURE, MOOD.
Every one is declared on an earlier kind than its target, so no first-wave template changes. ART_STYLE is how the game looks. STYLE stays the prose style sheet: say so in both help texts.

THE FIVE KINDS JOIN `SHIPPED_GAME_KINDS` with their packs, and `INTERVIEWABLE_GAME_KINDS`. `tests/integration/game-kinds.test.ts` and `tests/rendered/unknown-kinds.test.tsx` use UI_SCREEN as the kind this version does not know. Once all sixteen are shipped, give those tests another way to make an unknown kind. `GAME_SPEC_JSON` carries them from that day, since its field shapes are generated from the templates. Run `npm run game:schemas`. Before 12.9 the spec is still version 0; after it, version 1 already allows a row of a new kind.

PACKS. Five craft packs, 12 cases each, in 12.5's form. `game-producer` gets situations about budgets.
THE RECONCILE RECORD MUST BE MADE AGAIN. `NewElement.kind` in the game's schema gains five values, so its hash moves and production refuses the old record. `GAME_RECONCILE_LIVE` (`src/lib/game/reconcile/live.ts`) is held by a test equal to whether the model-mode gate mounts the committed record, so the switch and the new record change in the same pull request. So keep it all on one branch, run the Evals workflow from that branch, and merge only with the new records in the same pull request. Otherwise every game loses its proposals in between. Version `game-reconcile.12.8.0`, with at least ten new cases (a limit in the wrong unit, a sound against a mood, an art style against a prose style).
THE ROUND: about 35 question calls (by 12.5's measure, 6 or 7 a pack of 12 cases), 8 more for `game-producer`, whose situations change, and 63 reconcile calls or more (12.5's 53 and at least ten new cases). At $0.45 a call those reconcile calls pass $25 by the per-call ceiling, though their computed worst case fits; dispatch it with budget_usd 25, in a run of its own. The owner approves each round first.

THE ASSET MAP. `ASSET_USE` joins `GAME_MAP_KINDS` (`src/lib/canvas/map-kinds.ts`): `assets`, "Assets and limits", draws ASSET, ART_STYLE, TECH_BUDGET, free, arranged top to bottom. `SHIPPED_MAP_KINDS` is made from the story's list and that one, and a map put into the shipped list alone would have no edge labels, no direction and no words of a game's map. With it go its row in `MAP_ELEMENT_KINDS`, its slug, its direction (TB) in `GAME_MAP_DIRECTION`, its words under `game.maps` in `messages/game/en.json` and its line in `.zap/seeds.txt`. Three tests hold ASSET_USE as a map this version does not draw, and move with it: `tests/integration/game-kinds.test.ts`, `tests/unit/canvas/map-state.test.ts` and `tests/unit/canvas/game-maps.test.ts`. AN ASSET IS A DESIGNED THING, "the lighthouse", never a file. A game has thousands of files, and those belong to 14.1's `GameAsset`. Say so in the help and in the empty state. A filter shows one `asset_type` at a time; it hides nodes and never removes them from the map.

CHECKS (12.7's page, its set extended first). The set judges the structure's findings and the economy's together (`SET_FINDINGS` in `src/lib/game/structure/evals/eval-set.ts`): each new finding joins one of the two lists, and its reader learns the new kinds and fields.
- THE READ is 12.7's, `readStructureGame` in `src/app-layer/usecases/game-structure.ts`: entries and links first, then their fields by the ids just read (`valuesOfKeys` of `BibleFieldRepository` and `BibleRelationFieldRepository`), in one REPEATABLE READ transaction. Read the new fields the same way, never through `listOfKeys` or a join to the entries, which goes quadratic over a game the planner has no statistics for. The new kinds join `STRUCTURE_KINDS` and the new link types `STRUCTURE_LINK_TYPES` (`src/lib/game/structure/vocabulary.ts`). A link's `amount` is read only for the types of `ECONOMY_FLOW_TYPES`: OVER_BUDGET needs it for `appears_in` and the other links it counts, so ask for those too, by link id. No bound is left on the fields of links; the bounds are on levels, other entries and links.
- A finding that says a link is missing (NO_ENGINE, UNHEARD, NO_WAY_BACK) joins `RESTS_ON_A_MISSING_LINK` in `src/lib/game/structure/checks.ts`, so that it is not made over a cut read.
- OVER_BUDGET: what is in a level is the level itself, the encounters it `holds`, the items `found_in` and the enemies `appears_in` either. For a budget that `limits` a level, add `triangle_limit` over the assets those are `shown_by`, each times its `amount` (1 when it is empty), and compare with `triangle_total`. The same for `asset_total`. A sum with missing numbers says "at least N; M assets have no number", and is a finding only when what is known is already over.
- NO_ENGINE: an ASSET that no ENGINE_TARGET `ships`, only when the game has an engine target.
- UNHEARD: a `must_hear` cue with neither `plays_in` nor `signals`.
- NO_WAY_BACK: a screen that others go to and that goes nowhere. POSSIBLE only.
Memory and frame time are shown beside the budget as "measured in the engine, not here" (15.6, 16.6). This page never guesses them.

WAITS: import of asset lists. Measured budgets.

TESTS
- Four relation field keys still, and the `game-relations` record still current.
- Every first-wave template, pack and record is byte-identical, but `game-producer`'s: its `situations.json` is hashed into its pack, so it gets a new record.
- No field label or option matches the framework-name scan.
- A budget with 3 assets of known size and 1 unknown says "at least", and is over only when the three are.
- An amount of 40 on `appears_in` counts forty times.
- With no engine target in the game, no NO_ENGINE finding appears.
- The filter on the asset map saves nothing, and an unfiltered reload shows every node.
- The pull request that adds the kinds also holds a reconcile record that passes in `'model'` mode.
- A game with no entry of the new kinds exports the same spec bytes as before.
- "Sixty frames" proposes `frame_target` 60; "sixty milliseconds" for the same field is refused.
```

### 12.9 Readiness, the design document, dialogue source, and the spec frozen (D74, D75, D77)

*Needs: 12.6, 12.7 · Two pull requests: (a) readiness, milestones, the design document and the copy of a novel, (b) ink and the freeze · Reads: narrative-game-tools §2, §10, §11, game-spec-and-bridge-contract §1.1.*

*[Built 2026-12-31: #255, #261]*

```text
Give a game its own checklist, print its bible as a design document, export its script as `.ink` source, and freeze the spec at version 1. No model is called.

────────── PULL REQUEST (a) ──────────

THE CHECKLIST (`src/lib/game/readiness/`: `vocabulary.ts`, `read-model.ts`, `checklist.ts`). It is not put in `src/lib/readiness`, which counsel's launch review covers. The Readiness page picks it by medium. It keeps 6.1's rules: computed on read, never cached, no score, one bounded read, a link to where each thing is closed. Add the new folder to the lists in `tests/guards/readiness-never-cached.test.ts`. The page opens for a game again; its publishing-path route stays a 404. It shows 12.2's line for entries of a kind this version does not know (`unknownKindEntries`, `<UnknownKindsNotice>`), and its reads leave them out.
| Stage | Items |
|---|---|
| Concept | the premise's core fields; a core loop with its core fields; an engine chosen (once 12.8 has shipped) |
| Systems | mechanics' core fields; every resource has a way in and a way out; no open contradiction |
| Content | levels' core fields; every level set in a setting; a start and an ending marked; quests' core fields; every item, ability, enemy, level and quest has its shown name |
| Production | assets' core fields; every item, enemy and level is shown by an asset; budgets not passed (12.8); no stale entry |
| Vertical slice | one level is SETTLED, with its setting, one encounter and everything in it SETTLED and shown by an asset; 12.7 found nothing certain, over a full read |
An item over nothing is NOT_ASSESSED with its reason. "12.7 was cut" is a reason too, and a read is also cut when a link ends at an entry of a kind this version does not know.
FOR THE LAST ITEM read the game once, as 12.7's page does (the read in `src/app-layer/usecases/game-structure.ts`), and call `checkStructure` (`src/lib/game/structure/checks.ts`). Never call `getGameStructure`: it also plays the economy's rounds, up to 10,000,000 counted steps, one game at a time in a process (`playEconomyInTurn`). "Certain" means the findings of `CERTAIN_FINDINGS` and no other. No finding of the economy is certain.

MILESTONES. "Mark a milestone" records the design as it stands: table `GameMilestone` (THE NEW-TABLE CHECKLIST): `stage` (TEXT, CHECK, the five above), `title` (encrypted, 120), `snapshotId`, `specSha256`, `createdById`. `bible.edit` marks one, behind the writability seam; an empty game is `EMPTY_GAME`. Append-only, but the OWNER may delete one (`books.delete`). The GAME snapshot is recorded in the request. 12.4's `readGameSnapshot` reads it first, in a `runInWorkspaceContext(…, { isolationLevel: 'RepeatableRead' })` of its own, or a save made during the read files old words under a new version. Then `ExportSnapshotRepository` stores it under its content lock. It is kept while the milestone stands: the export retention asks. A spec request may name a `milestoneId` and is then built from that snapshot. The page lists what changed since, by comparing two specs row by row WITHOUT `source`, which also moves for a design note. It locks nothing: work goes on. Audit `GAME_MILESTONE_MARKED`, `_DELETED`.

THE DESIGN DOCUMENT (`src/lib/game/document/`: `headings.ts`, `model.ts`, `markdown.ts`, `docx.ts`, `pdf.ts`). It is a printed view of the bible, never a second document to keep in step. One pure model, three renderers: `docx` as `src/lib/export/manuscript-docx.ts` uses it, and the PDF on `src/lib/pdf/` with its bounds and its font. Kinds GDD_MARKDOWN, GDD_DOCX, GDD_PDF, from the recorded GAME snapshot; no game entry is `EMPTY_GAME`. Sections, in our own words: What this game is · What the player does again and again · Systems and rules · What is counted · Abilities and items · Enemies · Places and the ways through · Encounters and quests · The world and its people · How it looks and sounds · What must be made · Limits · Still open. A section with nothing says "Not written yet"; it is never left out. "Still open" lists required fields that are empty and doors that are not decided. Every entry carries its version. Numbers carry their units. No sentence is written by the product beyond labels.

FROM A NOVEL TO ITS GAME (Q4). 12.1 refuses a bundle of the other medium. Open one way: a BOOK bundle goes into a GAME project that holds no entry yet. A game keeps every story kind, so characters, settings, factions, rules and timeline arrive as new entries with their fields and relations, through the ordinary import. Target length and pen name are left out and named. The manuscript does not come. The page says "This is a copy. Later changes in the book do not follow." A GAME bundle into a book stays refused.

────────── PULL REQUEST (b) ──────────

INK SOURCE (`src/lib/game/ink/`: `write.ts`, `escape.ts`, `check.ts`; kind INK_SOURCE, a zip). Export `.ink` source, not compiled JSON: the Unity importer 2.0 compiles source, and Inkpot for Unreal takes nothing else.
- `main.ink` INCLUDEs one file a quest, `quests/<slug>.ink`, and `encounters.ink` for encounters that serve none. One knot an ENCOUNTER, named `k_<element id>`, tagged `# ink_id:<element id>`.
- The words come from the author's script: the live scenes linked to a beat the encounter `plays`, in script order, one line a paragraph. A paragraph that begins with a character's exact name and a colon is that character's line, tagged `# speaker:<element id>`; the name stays in the line, as written.
- `ENCOUNTER.choices` become the choices, in the author's words. What follows a choice has no home in the bible yet, so it is a NAMED BLANK: "[to be written: after choice 2]". An encounter with no script opens with one blank, "[to be written: what happens]". Nothing is filled in (D75). The export says how many blanks it holds.
- ESCAPING. Anywhere in a line: `{ } | # \`, `->`, `<-`, `<>`, `//`, `/*`, and `[ ]` inside a choice. At the start of a line: `* + - = ~`, `TODO:`, `INCLUDE`, `EXTERNAL`, `VAR`, `CONST`, `LIST`. Ink removes comments BEFORE it parses, so a backslash in front of `//` does not save an address. The report says a backslash BETWEEN the slashes does, from reading the parser and not from running it. FIRST TASK: run it. If it fails, refuse the line by its scene, `INK_LINE_UNSAFE`. Never change the words.
- CHECK EVERY EXPORT with `inkjs`, pinned to exactly 2.4.1 (2.4.0 divides negative numbers differently; the package called `ink` is something else). In the exporter only, in a worker thread, at most 5,000 turns and 30 seconds: compile, play every knot, and compare the text that comes out with the text that went in, spaces joined as ink joins them. A file handler serves our own in-memory files and refuses any other name; never `PosixFileHandler`. A failure is `INK_COMPILE_FAILED`, `INK_TEXT_CHANGED` or, when a bound ran out, `INK_CHECK_STOPPED`, never a file handed over with a warning. With `INK_LINE_UNSAFE` they join `EXPORT_FAILURE_REASONS`, each worded. A game with no encounter is refused at the request, 409 `NO_ENCOUNTERS`.
- An INK_SOURCE export is built from a GAME_SCRIPT snapshot (12.2), which lists its `sceneIds` and `structureIds`, so a purged scene takes it (D36). A GAME snapshot holds no scene.
- Credit inkjs in NOTICE. Goldens of ten small games in `tests/fixtures/game-ink/`.

THE FREEZE. `GAME_SPEC_FORMAT_VERSION` becomes 1. The schema file becomes `docs/game/schemas/game-spec.v1.schema.json`: rename its key in `GAME_SCHEMAS` (`src/lib/game/schemas.ts`). The committed `docs/game/schemas/game-spec.example.json` moves to version 1 with it, and so does the test in `tests/unit/game/spec-schema.test.ts` that refuses `formatVersion` 1. A test pins a hash of the frame and one of each kind's own field shape, so a new kind adds a hash and moves none. From now on a new member, a new code in a closed list or a changed meaning is version 2. `leftOut` has seven codes now, NOT_KNOWN among them: entries and links the version that writes does not know. A row's `kind` and a `leftOut` code are open: a reader leaves out a row of a kind it has no type for, without judging its fields, and says how many. So 12.8 may land after the freeze. No reader for version 0 is kept: "Export this again" is the answer. Read the reports of whatever 13, 14 and 15 have built by then, and put what they lacked in BEFORE freezing.

WAITS: a copy that follows its book. Yarn, Twee and Arcweave. A voice sheet: it needs lines with ids of their own. Playing real states with counters. An editor for branches deeper than one choice.

TESTS
- A game with nothing in it has every checklist item NOT_ASSESSED and none done.
- Settling the last entry of a slice turns its item done on the next read, with the same number of statements at 50 and 2,000 entries.
- Editing only a design note changes no line of "since the milestone".
- A milestone's spec exports again, byte for byte, after a year of retention runs.
- A novel's bundle into an empty game brings every entry, field and relation; into a game with one entry it is refused and writes nothing; the novel is unchanged either way.
- An empty section says "Not written yet" in all three formats, and all three hold the same entries.
- Twenty hostile lines (an address, `-> END`, `{x}`, `INCLUDE /etc/passwd`, a line that starts with `=`) come back word for word after compile and playback.
- An INCLUDE of a name we did not make is refused by the handler, and no file is opened.
- An encounter with three choices and no script gives the author's three choices, four named blanks (the opening and one after each choice) and no other words.
- Changing a quest's slug changes a file name and no knot name.
- Purging a scene makes the ink exports that held it not rebuildable, and leaves the specs alone.
- No model module is reached from `src/lib/game/ink` or `document`.
- Adding a member to the spec without a new version fails the hash test.
```

### 12.10 Facts, the stress test, the gap hunt and research, for a game (D11, D76)

*Needs: 12.5; better after 12.8, so its records are made once · **Paid** · Reads: game-dimension-fit §5 (trap 5), §6.*

```text
Give a game its own version of the four tools that read a whole bible with a model. Each gets its own prompt, set, record and gate. The book's four are not edited. The machinery around them is shared: jobs, tables, budgets, pages.

RULE FOR ALL FOUR. The medium picks the prompt (`forMedium`), in the usecase, before anything is charged. Prompts live in `src/lib/game/{facts,stress-test,gap-hunt,research}/`, each with `prompt.ts`, `schema.ts`, `record-gate.ts` and `evals/`. Shared validators take their lists as arguments, and a book's results may not change. Until a tool's record is in, that tool alone is refused for a game, by name; with it, 12.4's `NOT_FOR_GAMES_YET` goes for that tool.

1. FACTS (`game.facts`, fast tier, 4.1's enforced per-call budget).
- The nineteen predicates of `FACT_PREDICATES` sit in the text and the schema of three prompts, so not one is added there. `GAME_FACT_PREDICATES`: EFFECT, BEHAVIOUR, GOAL, RULE, PURPOSE, GIVES, NEEDS, OPENS, COSTS, FIGURE, SIZE, DURATION, WINS_BY, LOSES_BY, FOUND_AT, OTHER. RULE, PURPOSE and OTHER are known already; the CHECK `StoryFact_predicate_known` is widened by the other thirteen.
- Which prompt reads a version: a game kind's entry, and a relation a game kind declares, get this one. A story entry inside a game keeps `BIBLE_FACTS_PROMPT`, whose record covers it.
- `PREDICATE_FIELDS` gains explicit rows for game kinds: EFFECT answers ITEM `use` and ABILITY `effect`; BEHAVIOUR ENEMY `behaviour`; GOAL LEVEL and QUEST `goal`; RULE MECHANIC `rule`; PURPOSE RESOURCE and SYSTEM `purpose`. Numbers are never answered by a fact.
- One new rule in code, NUMBER_DIFFERS: prose about an entry states a figure ("the pouch holds five") and the entry's own number field, in the same unit, says another. A `StoryFactProposal` joins two facts, so the second is the FIGURE fact whose quote lies in that field's section of the entry (`src/lib/facts/entry-text.ts`). An entry with two filled number fields of that unit (a start amount and a cap) raises nothing, since code cannot tell which is meant. Its cases join `rule-precision.json` first, with near misses ("at least five", "five kinds of", another unit), at the present bar of 0.9.
- Game facts are kept OUT of the nightly deep continuity call: its record never saw them. The code rules read them.
- TWO STEPS. This pull request teaches the job and commits the record. A second, small one replaces the two outbox triggers of 12.2 and lifts the same exclusion from the backfill's discovery and from the backfill count the Continuity page shows, all in `fact-layer.repository.ts`, so saves of game entries are read from then on, and the hourly backfill finds the older ones under its present daily and monthly shares. The sample book's early return stays.

2. THE STRESS TEST (`game.stress-test`, deep tier, 1,250,000 micro-dollars, enforced by `fitStressInput`).
- Same input builder with the fair share of 12.2, same citation tags, same rules: questions or nothing, never a rewrite, never an invented name.
- `GAME_WEAK_POINT_KINDS`: NO_REASON_TO_RETURN, CHOICE_WITHOUT_COST, RULE_NEVER_TAUGHT, STRENGTH_WITHOUT_LIMIT, STORY_AND_PLAY_DISAGREE, OTHER. The CHECK `StressWeakPoint_kind_known` is widened. Labels are in `messages/game/en.json`.
- It may be shown 12.7's findings as a data block, and may not repeat one as its own discovery: `REPEATS_A_CHECK` refuses it. The economy's findings go into that block with what they rest on. Only NO_SOURCE is said of what is written (`ECONOMY_WRITTEN_FINDINGS`); the other four are said of the runs, and the block says so. A NO_SOURCE finding's `start` is null where no start amount is written: the block says that, and never a 0 nobody wrote.

3. THE GAP HUNT (`game.gap-rank`, balanced, 250,000 micro-dollars). Scoring is `src/lib/gap-hunt/candidates.ts` unchanged: it walks the medium's kinds, skips a kind with no entry and breaks ties by kind order. The prompt orders the list and gives a reason that names a candidate. No valid answer: the code's order, marked as not ranked, as today.

4. THE FIT STEP OF RESEARCH (`game.research-fit`, balanced). Only the fit step changes, because only its schema lists kinds. Lifting `NOT_FOR_GAMES_YET` is not enough: three filters keep a game's entries out and go in the same change. They are the brief's entry picker (`storyKindsOnly` in `src/app-layer/usecases/research-pages.ts`), and in `research-common.ts` the related entries of `scopeOf` and the names of `readBookText`. The gathering and findings steps stay the book's, with their record. The brief's rules are untouched: nothing of the bible goes to the web step. For a game kind it may propose a number only with its quoted source (12.3 refuses every figure and condition with `TYPE_NOT_SUPPORTED` through `modelMayPropose`: lift that for a game's numbers here, never for a book), and never a `playerText` field.

CARDS FROM STUDYING A GAME come through 17.4, as questions, and as an entry the author names. Nothing here reads them.

EVALUATION. THE NEW-PROMPT CHECKLIST, four times. Sets: facts 20 cases and 5 adversarial; stress test 8 seeded games, judged on recall as today's is; gap ranking 8; fit 12 and 5 adversarial. `GATE_REPORTS` gains `game-facts`, `game-stress-test`, `game-gap-rank`, `game-research-fit`. Injection surfaces `GAME_FACTS`, `GAME_STRESS_TEST`, `GAME_GAP_HUNT`, `GAME_RESEARCH_FIT`. The switches `--game-book-level`, `--game-facts` and `--game-research` join `scripts/evaluate-packs.ts`, with their inputs in `evals.yml`. The stress test is the dear part: eight deep calls at the most it may spend are $10. Show the owner that figure first, and run it in a dispatch of its own.

WAITS: a deep continuity call that knows games. Reading a manual makes claims in a study (17.3), never facts of the bible.

TESTS
- The four book prompts, their schemas, sets and records are byte-identical and current.
- A game with no `game-facts` record: its rows wait, nothing is charged, and a story entry in the same game is read.
- A MECHANIC's version is read by the game prompt, a CHARACTER's by the book's, in one night, each logged under its own purpose.
- "The pouch holds five" against a cap of 3 raises one proposal; "at least five" against 8 raises none, and so does a resource with a start amount and a cap.
- A game fact appears in no deep continuity request.
- A weak point that repeats a structure finding is refused and counted.
- The gap hunt on a novel gives the order it gave before, and never names a game kind.
- A research finding with no figure in its quote proposes no number.
- After the trigger change, a save of an ITEM leaves one extraction row, and the backfill takes an entry saved before it.
- Each new surface of the corpus holds against the compromised fake model.
```

### 12.H Harden Phase 12

*Needs: 12.1 to 12.10. For the first release, run it over 12.1 to 12.5 and what they touch, and run it again when the rest has landed.*

```text
Harden Phase 12.

THE SHARED HARDENING LIST. H7: fill the disk during a spec, design-document and ink export; the row is FAILED with its reason and no half file is READY. H8: a game, entries and tags named in Bulgarian, Japanese and Arabic, with emoji, through every export. H10: author text and imported bundles are the hostile input here. H12: name any folder under `src/lib/game`, `messages/game` or `packs/game` that no guard reads. H13: which new test should be required, and how near Test and E2E are to their time limits. H14 at the end. H1 to H6, H9 and H11 do not apply: nothing here drives a tool.

1. BOOKS ARE UNCHANGED, again. Prompt hashes, all 27 pack records, a golden bundle and PDF, the ids of the five shared reads, and the first-load size of every book route, against the commit before 12.1.
2. MONEY. Over a seeded game with every kind: no model call outside the ledger, each call under its own purpose, no extraction row that nothing will read.
3. INJECTION. Every game surface, against the compromised fake model, against two projects, and nightly. Add: an order hidden in an entry's name, in a tag, in the answer to a question about a number, and in an imported bundle's condition.
4. THE FILE. The same bytes from two machines with different time zones and locales. Ids and text ids stable through rename, reword, reorder, export and import. Delete an entry that a condition names: refused, by name. An empty level. A 200-character name with quotes and line ends. Another reader, written in the test without our schema code, reads the file.
5. RULE 6, everywhere: an empty game, a game with one entry, a cut read, a missing number. Search the catalogue for "complete", "balanced" and "no problems".
6. LOAD. 2,000 entries, 10,000 links, 20,000 versions: board, structure page, readiness and spec, with statement counts equal at 200 and 2,000 entries, joined to `npm run test:load`. A map at 500 nodes and 1,500 edges.
7. ISOLATION. A co-author of one game reads, exports and links nothing of another. Its ids answer as unknown ids do. A share link shows no row id, and no name of an entry that was deleted.
8. DATA. The full export carries games, milestones and conditions; a purge leaves no row and no snapshot; the backup drill reads a game back.
9. OLD AND NEW. Start the release before 12.2 against a migrated database with game rows: it must fail in words, or not start. Record which. 11.6 relies on it.
10. PAGES. Axe and a keyboard walk for each new page and map; DAST seeds; help guides; every refusal code worded.
11. WORDING. The framework-name scan with the owner's list of design methods. The brief for counsel, `docs/launch-reviews/game-review.md`, filled and sent. `GAME_RELEASED` stays false until a commit of its own finds every condition met.

Report what you could not verify.
```

## Open questions and risks of this phase

| # | Question | Default built here |
|---|---|---|
| Q4 | Is the medium fixed? One project for a novel and its game? | Answered 2026-12-28. Fixed; two projects; a copy later: 12.9, one way, into an empty game |
| Q7 | Does D3 cover dialogue, barks, quest and item text? | Yes: verbatim or blank. Answered as D75 (2026-12-29) |
| Q8 | Are the eleven kinds right? May the canvas mark stay? | Yes, and yes. Answered (2026-12-29) |
| Q21 | What may an evaluation round spend? | Under $25 a round, each approved first |
| Q22 | May a user pick a model with no record? | No |
| Q29 | May the spec hold names and player text? | Yes, design prose off, said at the first export. Answered (2026-12-29) |

Two smaller ones for the owner: which game-design methods the wording must never name (12.1); the fields of the second wave (12.8). (Which plans export the spec is decided: Author and Pro, 2026-12-29.)

**Risks, worst first**

- **A book feature goes dark.** One game kind in a shared schema stales two real-model records. 12.1's hash test is the guard, and every later prompt repeats it.
- **The shared question prompt may word game questions badly.** It says "book". Only 12.5's paid run can show it. If it fails, the game needs a question prompt of its own, and that is a decision, not a fix.
- **The relation list is hard to change once packs exist.** The kind order is final in 12.2, and the four field keys in 12.4.
- **Branching dialogue has no real home.** 12.9 writes one level of choices from an encounter's list. Deeper branches need an editor and lines with their own ids. Do not promise more.
- **False alarms.** An author who sees two wrong findings stops reading them. That is why 12.7 commits its set first and says "possible".
- **The labels are ours but unread.** Counsel has not seen them, and the scan knows only the names on its list.
- **8.3 and 12.2 teach the same readers.** Land them one after the other, never side by side.
