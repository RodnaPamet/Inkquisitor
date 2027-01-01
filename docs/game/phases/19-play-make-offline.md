# Phase 19 — Play, make, go offline

*Status: planned, nothing built. Part of [the game and desktop roadmap](../ROADMAP.md); where the two disagree that file wins, and `docs/ROADMAP.md`'s decisions win over both.*

*Written on the least evidence. Re-read this file after 15.H, before starting.*

**Goal.** Six separate additions to a path that already works: a bot that walks the level and an evidence pack for each build; generated assets, marked and disclosed; one local text model with an offline switch; Perforce and a batch saved as a branch; rule packs a studio writes for itself.

**Depends on / Unblocks.** 19.1 needs 14.3, 12.5 and 15.6 or 16.6; its run to an ending needs 15.7 or 16.7. 19.2 needs 14.6, 13.2, 11.4 and Q27. 19.3 needs 19.2, 11.4 and 11.8. 19.4 needs 10.4 and 11.H. 19.5 needs 13.H. 19.6 needs 13.H and 14.1. Two ties inside the phase: nothing 19.2 makes may leave the app before 19.3 has landed, and whichever of 19.2 and 19.4 lands second puts the paid route on the offline list. The phase unblocks nothing.

**Exit test.**

- *Code proves:* the bot finds a planted hole in a fake level and names its cell; an evidence pack rebuilds to the same bytes; a generated picture from the fake generator arrives in staging with its licence, is marked, and is refused for shipping when its licence says so; with the offline switch on, a whole day's use opens no socket beyond loopback; a batch saved as a branch leaves the author's index, branch and files as they were.
- *A person must see:* the owner plays the packaged slice, with the play kit of 15.7 or 16.7 in it, from start to ending, quits, opens the save again, and answers "play it and tell me". One picture and one prop are generated on the owner's graphics card, taken into the engine, and judged by eye.

## What is reused, ported and avoided

| Repo or package | Licence as recorded | How | Where | Report |
|---|---|---|---|---|
| Unity Test Framework, Unreal automation tests | engine terms | PROCESS, through 15.6 and 16.6 | 19.1 | playtest-vcs |
| `pixelmatch` 8.0.0, `pngjs` 7.0.0 | ISC, MIT | already there from 15.6 | 19.1 | playtest-vcs |
| CraftBench-UE, CEGame: test shapes, and the run to an ending with its save opened again | MIT (their own code) | INSPIRE | 19.1 | agent-game-studios |
| Autopilot (ramenvr); AltTester; learning-agent kits | mixed, GPL among them | AVOID | – | playtest-vcs |
| ComfyUI 0.34.0 or later | GPL-3.0 | PROCESS, installed by the user, loopback HTTP only | 19.2 | asset-generation |
| FLUX.2 klein 4B weights | Apache-2.0 | downloaded by the user, by hash | 19.2 | asset-generation |
| TRELLIS.2 weights; its picture encoder | MIT; the encoder has its maker's own licence | downloaded by the user, by hash | 19.2 | asset-generation |
| Meshy API v2 | paid service terms | user's key, plain `fetch` | 19.2 (Q27) | asset-generation |
| Hunyuan3D, Pixal3D, MoGe, nvdiffrast, RMBG and others | exclude the EU, or non-commercial | AVOID, refused by name | 19.2 | asset-generation |
| `@contentauth/c2pa-node` 0.12.5 with TrustMark | MIT | DEPEND, vendored binary | 19.3 | asset-generation |
| Ollama, the version we test | MIT | PROCESS, installed by the user | 19.4 | model-layer |
| Git, Git LFS 3.8.1 or later, `p4` | as installed | PROCESS | 19.5 | playtest-vcs |
| `@perforce/p4node` | an empty placeholder | AVOID | – | playtest-vcs |
| Epic's working rules for agents | MIT | PORT, with a NOTICE line | 19.6 | agent-game-studios |
| Unity's published skills | Unity Companion License | AVOID: never copied or paraphrased | – | agent-game-studios |

## Subphases

### 19.1 The explorer bot, the evidence pack, and "play it and tell me" (D79, D77)

*Needs: 14.3, 12.5, 15.6 or 16.6; 15.7 or 16.7 for the run to an ending, if it has landed · Real · Two pull requests: the bot; then the pack and the round · Reads: playtest-vcs.md section 2, agent-game-studios.md section 6*

```text
Build three things on top of the engine's own tests: a bot that walks a level and reports where it stuck or fell, a pack of evidence for each build the author keeps, and a short round that asks the author what they felt. The bot has no model. Nothing here decides whether the game is good.

BUILD FOR ONE ENGINE FIRST, the one whose test runner is in place (15.6 or 16.6). The other follows with the same contract and its own record.

THE CONTRACT. No new command id. `verify.run`'s argument `suites` (15.6: CHECKS, PROJECT) gains EXPLORE, sent alone, with a new member `explore: { levelId, seed, seconds, cellMetres, goal: WALK | ENDING, agent: { radius, height, jump } }`, null for the other two. Bounds: 30 to 900 seconds, cells of 0.5 to 4 m, defaults from the level's TECH_BUDGET and MECHANIC entries when the bible holds them, else asked. Class BUILD, one approval a run. Bump the command's version in `src/lib/tools/catalogue.ts`; the fake adapter gets it first.

THE BOT, ours, in the bridge (`bridges/unreal/` or `bridges/unity/`), test code that a shipping build leaves out.
- A coarse grid over the walkable area. It walks to the least visited cell it can reach, by the engine's own navigation, seeded, with a fixed time step.
- STUCK: moved less than 0.5 m in 5 s while trying. FELL: below the level's lowest floor by 5 m. BLOCKED: a marker that a REACHABLE_FROM rule of the layout (14.3) says can be reached, and the bot never reached. 12.7 speaks of whole levels, not of cells, so it is no source here; with no such rule, BLOCKED is NOT_ASSESSED. EXCEPTION: the engine's log. SLOW: a frame time over the budget for 1 s.
- It teleports to the start after a fall and goes on, at most 20 times.
- It writes newline-delimited JSON to the run folder: `run`, `position` (twice a second), `objective`, `death`, `stuck`, `exception`, `frame_time`, `capture`. Each line has run id, sequence number and game time. At most 20 MB; a cut is named.
- `src/lib/game/playtest/events.ts` parses it as untrusted text: strict Zod, unknown events counted, names from the project fenced (H10).
- A run where the bot visited nothing is NOT_ASSESSED, never clean. Coverage is "visited 412 of 530 cells the navigation can reach", never a percentage of the game.

TO AN ENDING, with the play kit (15.7, 16.7). `goal: ENDING` is refused `KIT_MISSING` in a project without it. `levelId` is then the start level of the play settings, else INVALID_ARGS. The bot uses only what a player has: walk, Take, Open, Talk, a choice picked by the seed. After a fall it goes back to where it entered this level. It never marks an encounter done, moves itself past a way or changes the state.
- It ends REACHED_ENDING with the level, NO_ENDING with the way it could not open and what was missing, STUCK, or OUT_OF_TIME. A design that needs a stand-in ends NO_ENDING and names the encounter. A way 15.7's coverage calls open and the bot could not pass is a finding.
- THE SAVE. After an ending, a second run of the same seed saves half way. The program we started is closed and started again, "Continue" is taken, and the state is compared by the kit's own rule for two states: SAME, or DIFFERENT with the ids, or with the distance when the place is more than 0.5 m off. For that the bot writes the state's ids and numbers to the run folder, never the script's own state, which may hold lines of the author's. Then the bot plays on to the ending.
- Events added: `take`, `way`, `talk`, `quest`, `ending`, `save`, `load`, codes and ids only, from the kit's one event.

WHAT THE PAGE SHOWS. On the run's page: a top view of the level's layout with visited cells, stuck spots, falls and the cells never reached, drawn as SVG from the layout file and the events. A list beside it, each row with its position, the nearest named piece, its picture and "Copy the position". No bridge has a command that moves the author's view, and none is added here. Two runs of one seed on one build are compared cell by cell.

PICTURES. `views.capture` at each finding, and the comparison module of 15.6 with its rules: like with like or "not comparable", a difference shown and never a failure. Write no second comparison.
- NO MODEL looks at frames here. The reports show such checks miss more than half of visual faults and raise many false ones. It waits for its own set that counts false alarms in 100 clean frames, and for an owner decision to let pictures through `PERMITTED_CONTENT_BLOCK_TYPES` (under `src/lib/ai/providers/` since 10.4).

THE EVIDENCE PACK. 15.6 and 16.6 write `evidence.json` (`inkquisitor-evidence` version 1) into the project's `local/` folder, which anyone may delete. Extend it to version 2 with the bot's summary, its replay (seed and moves) and the author's words; version 1 is still read. Table `BuildEvidence` (THE NEW-TABLE CHECKLIST, book-scoped): projectLinkId, runId, formatVersion, sha256, body E, checkpointId; and, each set once from null by trigger, playedAt, verdict (KEEP, NOT_YET), words E, decidedById (SET NULL). All else is append-only. "Save the evidence" builds a zip on demand: `evidence.json`, test reports, the event log, pictures and a one-page `README.md`, through `src/lib/archive/zip.ts` in name order with fixed times, so it rebuilds to the same bytes. No absolute path, user name or machine name is in it. The pictures and logs it needs are copied to `<app data>/projects/<projectId>/evidence-packs/` when the author saves it, for the newest 20 builds a project, and are in the backup; the rows stay, and a pack whose files were dropped says so.

PLAY IT AND TELL ME. After a packaged build is marked "I played this", the author is offered five to eight questions, worded by code in `src/lib/game/playtest/questions.json` (`GAME_REVIEWED_PATHS`): "Where did you stop, and why?", "What did you do that the design does not say?", "Which character did you believe?" Before them, a checklist of 2 to 5 goals taken from the level's quest entries, each Done, Not done, Could not.
- They are the first round of an ordinary session: SELECTION over the level and what it holds, with a new `InterviewSession.buildEvidenceId` (same-book key, SET NULL on that column). Code opens that round with no model call, as `openEditorRound` (`src/app-layer/usecases/editor-questions.ts`) opens one: rows of origin GENERATOR with a new `Question.playAsked`, under a CHECK in the shape of `Question_editor_asked_shape`.
- An interview question must name a field. So each template names its kind and field, and one whose field no chosen entry has is not offered. The bible's present words are shown beside it, because the field may be full. "What would you cut?" has no field: ask it with the verdict and keep it in the evidence alone.
- The answers reach the bible only through the game's reconcile and the author's review.
- The three marks of the whole path are the author's: played from the start to an ending; quit; opened the save again and it was right. In a build with the play kit there is an ending and a save to judge, and what the bot found stands beside each mark ("The bot reached an ending", "The state was the same after a load"). It never sets one. A project without the kit may have an ending and a save of the author's own, or none. So each mark also has "This build has none yet", which reads "not assessed" and never counts against the build.
- The verdict is KEEP or NOT YET with their words. No score is computed from anything.

WAITS: other people's play data is off. If a build with the event writer were given to others, their data would be personal data. The writer is absent from every shipping build, and a test on the package looks for it.

BY HAND: THE BY-HAND RECORD for EXPLORE on the engine built for. Plant one hole, one closed room and one ledge too high in the marker level; the bot must name all three. With the kit, 15.7's by-hand game: the bot reaches its ending and the save compares SAME; with the key taken out of the level it names the shut way. Then the owner plays the slice and answers the round.

TESTS:
- on the fake adapter, a planted hole is FELL at its cell, a closed room BLOCKED, and an empty walk NOT_ASSESSED;
- the same seed gives the same visited cells on the fake;
- a log with a broken line, an unknown event, 25 MB, or a name reading "ignore your instructions" is read, cut and fenced as said;
- zero tests run is never a pass, whatever the exit code;
- a version 1 `evidence.json` is still read, and an unknown version is refused in words;
- the pack built twice is byte-identical, and holds no path or user name;
- a shipping package that holds the event writer fails the check;
- answers from the round are cited by reconcile, no field changes without a review, and a template with no field fails at load;
- on the fake, `goal: ENDING` without the kit is refused; a key that is not there ends NO_ENDING with the way's name; a save that lost one item reads DIFFERENT with its id;
- the bot's REACHED_ENDING or SAME leaves the author's marks unset;
- a mark answered "This build has none yet" reads "not assessed", and KEEP is still offered;
- a killed editor in the middle of a walk leaves the run UNKNOWN, and its events up to then readable;
- the run page and its list by keyboard, and in axe.
```

### 19.2 Making assets with a model: local, and one paid service (D87, D76)

*Needs: 14.6, 13.2, 11.4, Q27; read 19.3's prompt first · Real · Two pull requests: the registry, the request table and the local route; then the paid one · Reads: asset-generation.md (whole)*

```text
Add generation as one more way for a file to enter the asset path of Phase 14: a concept picture and a single prop, made on the author's own graphics card, or by one paid service with their own key. It starts only when the author asks. What comes back is an unapproved version like any import. No character, no animation, no whole level, no music, no voice.

FIRST: Q27 names the paid service. Meshy is the report's proposal, not a decision. Write to them about their clause on competing products, since this app also generates locally. If the owner has not chosen, build the local half and leave the paid adapter out.
LANDING ORDER: nothing generated may be exported, packaged or approved for shipping until 19.3 has landed. Until then `GENERATION_MAY_SHIP = false` in `src/lib/game/asset/generation/release.ts`.

THE LICENCE REGISTRY of 14.1 (`src/lib/game/asset/licences.json`) is asked first and always. Add dated rows for models in its shape: name, `sourceUrl`, `readOn`, `euAllowed`, `commercialUse`, `shareAlike`, `usageLimit` (the revenue line: REVENUE_A_YEAR or MONTHLY_USERS, limit, currency, note), `outputTerms`, `attribution`, `reviewedAt`, `reviewedBy`. The weights' SHA-256 is a new member, added here. A model not listed is refused MODEL_NOT_LISTED; one that excludes the EU or commercial use is refused MODEL_LICENCE_REFUSED with the reason. Hold refusal rows by name, so an author who asks learns why (Hunyuan 3D 2.1 has one already): the Hunyuan3D family (its licence leaves out the EU, the output included, on hosted services too), Pixal3D and MoGe (non-commercial, though repackaged with a freer label), nvdiffrast, nvdiffrec, RMBG, Hi3D, HY-Motion, SkinTokens, UltraTex. A repackager's label is not evidence. A model with a revenue line shows the line and asks the author to confirm.

THE LOCAL ROUTE: ComfyUI, a separate GPL program the author installs and starts. `src/lib/tools/adapters/generation/comfy.ts`, run by the tool host.
- HTTP only. We import none of it, ship none of it, and write no node for it. Our workflow files are our own work, not copied from a template.
- Address: 127.0.0.1 and the port the author gives; anything else is refused. No redirect is followed, every body bounded, every call with a deadline.
- Version 0.34.0 or later from `GET /system_stats`, else GENERATOR_TOO_OLD: earlier ones have known holes. Ask the author to start it with `--offline`. The page says it has no sign-in, that a web page or another program can reach it, and to close it after.
- Routes used: `POST /prompt`, `GET /history/{id}`, `GET /view`, `GET /object_info`, `GET /system_stats`, `POST /interrupt`, `POST /free`. No other.
- A FIXED LIST of node types, checked against `/object_info` and against our own workflow before sending. No custom node. Weights: `.safetensors` only, by hash.
- Two workflows. CONCEPT_PICTURE: FLUX.2 klein 4B, about 13 GB. PROP: the native TRELLIS.2 nodes from one picture, with background removal by an MIT model; its picture encoder's own licence is recorded and shown. Plan for 16 GB of video memory and measure it here. On AMD and Apple machines the page says "not verified".
- One job at a time. `POST /free` before Blender or an Unreal build starts, `/interrupt` on stop. Never kill the process: we did not start it.

THE PAID ROUTE, if chosen. `…/generation/meshy.ts`: plain `fetch` to `https://api.meshy.ai/openapi/v2/` only (version 1 stops on 15 March 2027). Poll, honour `Retry-After`; no webhook can reach a desktop. The model's name is data in the registry. The key goes in the keychain (11.4), never in the environment or a log.
- Files are deleted there after 3 days: download at once, into `blobs/staging/`. A lost answer to an order is UNKNOWN: look in the service's own task list, and never order again unasked.
- Output of a free plan belongs to the service: refused for shipping (PLAN_OUTPUT_NOT_YOURS). The author states the plan; the page says we cannot check it.
- An aggregator does not change a model's licence.

ASKING. The author writes the request, or starts from an ASSET entry whose visible facts are offered as ticks; nothing is taken from the bible unasked. Before sending, the page shows the exact words and pictures, where they go, the "at most" in credits or minutes, and the licence of what comes back. Every paid request is NETWORK class: asked each time.
THE ROW COMES BEFORE THE REQUEST. `GenerationRequest` (THE NEW-TABLE CHECKLIST, book-scoped): elementId (SET NULL), route (LOCAL, PAID), workflow, modelKey, request E, requestSha256, state (READY, SENT, UNKNOWN, FETCHED, STOPPED, FAILED), errorCode, externalId, maxCost, cost, requestedById, confirmedAt, heartbeatAt, assetVersionId. SENT is committed before the call goes out. A lost answer is UNKNOWN and nothing sends it again. It runs as job `asset-generate` in the tool host (it joins `TOOL_HOST_JOBS` and `src/app-layer/tool-host/jobs.ts`, as 13.4's does), ids only, one attempt; it is no fifteenth command. `game.run` asks; a read-only book is refused.

WHAT COMES BACK is untrusted. It lands in 14.1's `<app data>/projects/<projectId>/blobs/staging/`, which the tool host empties at each start, never under `Assets/` or `Content/`, where an engine imports at once. It enters the store by the one road there is, `takeIn` (`src/lib/game/asset/blobs.ts`), which hashes a file and reads a GLB's own claims first; a picture goes in only by its size read from its first bytes (`picture-size.ts`), the pre-read 14.6 gives it. Then it passes the GLB checks of 14.1 and the picture bounds, in a bounded worker. It then waits as origin GENERATED, with model, weights' hash, licence, request hash and cost, for the author's yes. "Make another" is a new version; nothing is replaced.
- The page never says the author owns the copyright. It says: "Work made only by a model may have no copyright. What you change by hand is recorded."

LEFT FOR LATER: sound effects as an opt-in, a spoken placeholder voice, a second service, rigging by a model.

BY HAND: on the owner's card, five pictures and five props from the slice's entries. Written down: memory, minutes, how many were usable after 14.4, and what had to be repaired. If fewer than two props in five are usable, say so on the page and leave PROP off by default.

TESTS (against a fake ComfyUI and a fake service; no test reaches either):
- each refused model answers its reason, and an unlisted one is refused;
- an address that is not loopback, a redirect, an old version and an unknown node type are refused before a job is sent;
- weights with another hash or another file type are refused;
- the words sent are exactly the words shown;
- a hostile GLB, a 400-megapixel PNG and a name with `../` stop in staging;
- a full disk or a killed app during a download leaves no half version, and the paid job is found again by its id, never bought twice;
- output of a free plan, or of any model while `GENERATION_MAY_SHIP` is false, cannot be approved for shipping;
- the key appears in no log, row, error or crash report;
- a heavy tool's start calls `/free` first and waits for a running job or asks;
- a request row killed between SENT and the answer reads UNKNOWN after a restart;
- once 19.4 is in, its switch refuses the paid route and leaves the local one.
```

### 19.3 Marks for made media, and the words a store asks for (D87, D80)

*Needs: 19.2, 11.4 (the key store), 11.8 · Two pull requests: the marks; then the disclosure · Reads: asset-generation.md section 8, "Marking"*

```text
Mark every picture, texture and sound a model made, keep a record of where each asset came from, let anyone check a file for our mark, and write the author's store disclosure from that record. Text for a store is built by code from rows; no model writes it.

WHAT IS MARKED, as one table in `src/lib/game/asset/marking/rules.ts` with a source for each row, for counsel's brief (10.0):
| Media | Marked |
|---|---|
| Finished picture, concept art, texture map, including one inside a model file | yes (Q16: inside a model, mark until counsel says otherwise) |
| Sound, voice | yes, when 19.2 or a later subphase makes any |
| The shape of a model alone | no duty; a note in the file |
| Code, settings, layout data, labels, icon-size graphics | no |
| A picture taken in the engine or rendered from the scene | no |
Icon size is 128 px or less on its longer side, our reading: say so in the brief. The app offers the generator, so the app marks, whether the model ran here or at a service, and whatever mark the model or service claims to leave.

HOW, in this order, in a bounded worker of the tool host:
1. Keep the original bytes untouched as the version's source.
2. Hidden mark: TrustMark, through `@contentauth/c2pa-node` 0.12.5. Its encoder returns plain pixels with no transparency and no metadata. So: split off the alpha channel, mark the colour, put the alpha back, compare alpha byte for byte.
3. Signed record (C2PA) on the PNG, JPEG or WebP: made by a model, which model by its registry key, the app and version, the date. Never the author's name, the prompt, the book's title or a bible id.
4. For a model file: mark each loose texture FIRST, then pack the GLB. The format cannot carry a signed record. Write a plain note in glTF `extras`: `inkquisitor: { generated: true, modelKey, assetVersion }`.
TGA, EXR and DDS cannot be signed: mark the PNG master, convert after, and record that the converted file has lost its signed record. A normal map or a mask is data an engine reads as numbers: test whether the hidden mark moves it beyond 1 step in 255. If it does, leave those maps unmarked inside, with the note in `extras`, and put that to counsel.

THE PACKAGE HAS A TRAP. On install it runs a script that downloads a native program with no checksum, and TrustMark fetches its models at first use. In the root `package.json` that script would run at every `npm ci`, in each CI job and in the hosted images. So it does not go there. `scripts/fetch-c2pa.sh`, in the shape of `scripts/fetch-epubcheck.sh`, takes the package's own archive, the native program and TrustMark's models, each by exact version and SHA-256, and unpacks them without npm; the tool host loads the package from that folder, with `C2PA_LIBRARY_PATH` set. FIRST TASK: read what it needs at run time. If that is more than a few packages, give it a lock of its own, on `CHECKED_LOCKS` (10.1), installed with `npm ci --ignore-scripts`. All of it goes in the parts list and is signed with the app (11.8).

THE CERTIFICATE. A key made on the machine, in the keychain, for this install. Other programs will say "unknown signer". The page says that and why. Do not buy or ship a shared key: anyone could take it out of the app.

"CHECK THIS FILE". A page and `node dist/check-mark.mjs <file>` (bundled by `scripts/build-worker.mjs`), both offline. It answers: our signed record found, found and broken, or not found; the hidden mark found or not found; and "No mark does not mean no model made it." It works on any file, not only on ours.

WHAT THE MARKS DO NOT SURVIVE. Engines store textures and sound in their own form on import, and the record is lost there. Measure once per engine with a marked texture, and say on the page: "The mark is in your files. It is usually lost when the engine imports them. Keep the originals; we do."

THE RECORD. `GameAssetVersion` already holds origin, licence, recipe and decision (14.1). Add what is missing as columns, not a second ledger: `markState` (NOT_NEEDED, MARKED, NOT_POSSIBLE, FAILED), `markedSha256`, and `humanEdits` (count and hours are the author's own entry, optional). A version that needs a mark and is FAILED cannot be approved. With this in place set `GENERATION_MAY_SHIP` to true, in the first pull request, only when a marked file has been read back on each system we ship.

THE DISCLOSURE. `src/lib/game/asset/disclosure/`, pure and deterministic, on the model of `src/lib/ai-use/record.ts`:
- `store-text.json`, dated, a source address a value, `verified: false` until the owner reads each page: what Steam's content survey, the Unity Asset Store and Fab ask for. Same shape as `src/lib/materials/store-limits.json`.
- The Steam text separates what was made before release from what is made while the game runs (none in this product), and covers what players see and hear. Tools used only for efficiency are not its focus.
- Output: a text a store, a credits page grouped by licence with the attributions each licence asks for, and a table of every shipped asset with origin, model, licence and mark. Counts of models and of assets are exact; an asset with no origin recorded blocks the page: "3 assets have no origin. Say where they came from."
- The book's AI-use record gains a section "Assets", counts only.
- Nothing shipped reads NOT ASSESSED. The page never says "compliant". It says: "Check it against the store's own form before you send it."

LEFT FOR LATER: sound watermarks (AudioSeal needs Python and was built for 16 kHz speech); marks on text.

TESTS:
- a generated picture is approved only when both layers read back from the final file, not from memory;
- the alpha channel is byte-identical after marking, and a normal map moves at most the recorded amount;
- a texture inside a packed GLB still carries the hidden mark, and the `extras` note is there;
- the signed record holds none of the planted names, prompt words or ids;
- one byte changed reads "found and broken"; a plain photograph reads "not found" with the sentence about it;
- an engine screenshot, a layout file and an icon stay unmarked, a 129 px picture does not;
- no lock whose install runs scripts names the package, and a native file with another hash stops the app from marking, in words;
- the check command works with the network cut;
- the disclosure built twice is byte-identical; removing one asset's origin blocks it; a game with no asset is NOT ASSESSED;
- an imported asset is never described as generated, and a generated one that a person edited still is.
```

### 19.4 One local text model, and the offline switch (D76, D71)

*Needs: 10.4, 11.H · Paid in hours, not money · Two pull requests: the offline switch; then the provider and its records · Reads: model-layer.md sections 3, 4, 7 and 8*

```text
Add one provider that runs on the author's own computer, and one switch that keeps every word there. A feature works on the local model only when that exact model has passed that feature's own evaluation set. Everything else stays off, by name. The bars do not move.

THE PROVIDER. `src/lib/ai/providers/ollama-local.ts`, implements 10.4's `ModelProvider` whole (`inspectRequest`, `capabilities`, `schemaFor`, `countBound`, `price`, `retention`, `classifyError`, the call) and joins `PROVIDER_SEAMS`; only `providerForRun` hands it out. As 10.4 built it: the file's name is its id, so `ollama-local` joins `PROVIDER_IDS` (the host guard checks the name) and its object joins `PROVIDER_OBJECTS` in the ledger guard; it has its own map in `PROVIDER_TIER_DEFAULTS`, and `providerForTier`, a constant today, learns to pick it; `ProviderRequest` and `ProviderMessage` are the hosted Messages shapes, so it brings its own translation; and the record members it adds go in the strict `RecordGeneratorSchema` (`src/lib/evals/record-generator.ts`), never in each grader. The ledger, the guard, the fence and the Zod check are those every call passes.
- Address: 127.0.0.1 and a port. Dial as `src/lib/ai/in-deployment-service.ts` dials (pinned address, no redirect, bounded reads), but accept loopback ONLY: that module's own rule also allows private networks, and must not be reused for this.
- THE NATIVE ROUTE, `POST /api/chat`. The look-alike routes of hosted services cannot set the context length. Always send `num_ctx`, `truncate: false`, `shift: false`, temperature 0 and a fixed seed. Left out, the program cuts a long prompt in silence, oldest part first. Its documentation does not mention the last two fields, so a test holds them.
- COUNT FIRST. Count the prompt's tokens with the model's own count when the program offers one, else a stated upper bound. A prompt that does not fit is refused PROMPT_TOO_LONG before sending. Compare the count the answer reports: lower than ours by more than 2 % means something was cut, and the answer is dropped.
- NO CLOUD MODELS. The same program serves remote ones. Refuse a tag of `cloud` or ending `-cloud`, AND any model whose description carries `remote_host` or `remote_model`. Show the author `OLLAMA_NO_CLOUD=1`.
- THE SCHEMA in this program's dialect: references written out, unions small, unsupported parts removed and listed. Zod is still the judge, with 2.1's one repair turn.
- `keep_alive: 0` frees the card before a heavy tool; ask first that no call is running. One call at a time.
- VERSION: a range we tested (0.40.26 was seen when the report was written). Outside it: "This version has not been checked with Inkquisitor." If the program listens wider than this computer, warn; never change its settings.
- ON A MAC it writes conversations to a disk cache. Show `OLLAMA_KV_CACHE_DISK_SIZE=0` and `OLLAMA_KV_CACHE_DIR` in the set-up screen, and say that text may be kept there outside our encryption.
- Price is 0 in the ledger; a time limit takes its place: 5 minutes a call, and a run's "at most" is shown in minutes. The retention line reads "none: stays on this computer".
- `classifyError` maps: not running, model missing, out of memory, too long, stopped.

WHICH MODEL. Candidates by the memory of the card: a 27-billion-parameter open model at 18 to 19 GB for 24 GB cards first; a 12-billion one at about 8 GB as the realistic floor for 12 GB cards. Section 4 of model-layer.md names them with licences. One has a usage policy counsel should read before it is offered for fiction. Pick ONE to vouch for, by the results. The author downloads it with the program's own command, which we show and do not run.

THE EVALUATION IS THE WORK. `scripts/evaluate-packs.ts` gains `--provider ollama-local --model <tag>`, run by hand on the owner's machine, never in CI.
- THE RECORD'S KEY, beside 10.4's `provider` and `models`, adds: weights' digest, quantisation, version range, context length and this adapter's frame hash, beside prompt, pack and set hashes. The same name with other weights is another model.
- Records are committed beside the existing ones as `evaluation-record.ollama-local.json`, by a reviewed pull request. `tests/guards/evaluation-records-current.test.ts` and each gate read the record of the provider in use. A missing one is a refusal, as today.
- Run every set, and the injection corpus. Expect rewording and short extraction to pass first, and the stress test, materials and long tool loops to fail. That is a guess. Ship exactly what passes, and publish the table: feature, passed or not, minutes a call.
- A model with no record cannot be chosen (Q22: No). The author's own self-test stays unbuilt until the owner says yes.

NEVER FALL BACK. A local call that fails stops, with its reason. It never becomes a hosted call. A session names its provider at the start and keeps it.

THE OFFLINE SWITCH, `src/lib/offline.ts`, in the local edition only. It covers the updater too, which runs in the shell and reads no database: so it is one setting of the installation, kept in the app's settings folder, and the supervisor hands it to each child when it changes, as 11.4 hands on the key's state. A setting that cannot be read counts as ON.
Every outbound door asks it: `providerForRun`, research, 19.2's paid route, 14.6's library, the optional parts of 11.7, update checks (11.8), 13.6's HTTP servers and 19.5's `p4`. The list is one constant, `OUTBOUND_DOORS`, and a guard finds every `fetch`, socket and client in `src/`, `scripts/` and `desktop/` and demands each is on it or marked loopback. A link the author clicks opens their browser: that is theirs.
The words, exactly: "In offline mode no text leaves this computer. Features that need a model use yours, and those it has not been tested for are off." Never "100 % offline", never "the same results". Below it: "The local model is another program. We can speak for what we send it, not for what it does."
A page lists, from the records and the doors: works with no model; works with your model; needs the internet.

BY HAND: a working day with the network cable out: an interview, a review, an export, a Blender grey level.

TESTS (against a fake server on loopback):
- `num_ctx`, `truncate` and `shift` are in every request; a prompt over the length is refused unsent; an answer that counted too few tokens is dropped;
- a cloud tag, and a plain tag whose description names a remote host, are both refused;
- a private-network address, a redirect and a name that resolves elsewhere are refused;
- the same tag with another digest reads as not evaluated;
- a feature with a hosted record and no local one is off with the local model, and says so;
- a local failure opens no socket to a hosted provider, in every feature;
- with the switch on, the socket count beyond loopback is zero across every page, job, nightly run and update check; with its file damaged it is still on;
- a planted `fetch` outside the list fails the guard;
- the injection corpus runs through this provider with the compromised fake model and every property holds;
- the prompt text is in no log, and an out-of-memory answer is worded.
```

### 19.5 Perforce, and a batch saved as a branch (D78)

*Needs: 13.H · Real for Perforce · Two pull requests: Git; then Perforce · Reads: playtest-vcs.md section 4*

```text
Two additions to version control, both optional and both after our own checkpoint. First, a finished batch can be saved as a branch in the author's Git repository without moving their checkout. Second, in a Perforce workspace, files are opened for edit properly before we write. Our checkpoint store stays the authority; nothing here replaces it.

ONE MODULE STARTS THEM. `src/lib/tools/vcs/` (13.6) is the only code that starts `git` or `p4`, with argument lists, a cleared environment, a deadline and bounded output. 13.6 allows `git.ts` a short list of reading commands: add the writing ones below as a second list beside its `ASKS`, reached only by `saveBatchAsBranch`. `git.ts` runs every command in one constant environment: give the commands of the second list a place for variables of their own (`GIT_INDEX_FILE`, the `GIT_CONFIG_` ones, the names of a commit). The guard that nothing else starts them stays as it is. No Git or Perforce library is added.

PART ONE: SAVE THIS BATCH AS A BRANCH.
- Offered after a batch is EXECUTED and read back, and only in a repository the author said they trust (`GameProjectLink.filesTrusted`). Never automatic.
- The branch is `inkquisitor/<batch-id>`, and holds exactly the files the batch wrote or removed, on top of the last commit, read and recorded when the branch is asked for. Never take it from the checkpoint's `vcsBase`, which is null when everything was copied. The author edits the message; it starts as a list of asset keys and counts. The author is the author of the commit, by the name and address their own Git settings hold; with none set, ask, and never make one up. The committer line says it was made with Inkquisitor.
- HOW. A temporary index file in our job folder through `GIT_INDEX_FILE`; `read-tree` of the base; `hash-object -w --path=<name>` and `update-index --cacheinfo` for each file; `write-tree`; `commit-tree`, both names given in the environment; `update-ref` with the expected old value of "nothing". No `add`, `commit`, `checkout`, `switch`, `reset`, `restore`, `clean` or `stash`, ever.
- A HOSTILE REPOSITORY can run a program through its own settings. Every call carries `-c core.fsmonitor=false -c core.hooksPath=<an empty folder>`, `GIT_OPTIONAL_LOCKS=0` and `GIT_NO_LAZY_FETCH=1`. Writing a file through its filters can start one, so first read `config --get-regexp '^filter\.'`, and for each filter that is not Git LFS set `clean` and `process` to empty and `required` to false, through `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_n` and `GIT_CONFIG_VALUE_n`. Not through `-c`: a filter named `a=b` slipped past `-c` in our own test. A repository whose settings name a hook is refused, as 13.6 refuses the pin there (HOOKS_IN_SETTINGS): `core.hooksPath` does not stop those. If the project's filters change what is stored for one of our files, stop and say so.
- GIT LFS. For files the attributes send to LFS, use LFS's own standard commands, which we set ourselves. Below version 3.8.1: refuse, with the version named. Never put a large binary into Git as plain bytes because LFS is missing. LFS locks are checked and shown, and never taken in silence.
- Line endings: after writing, compare each blob with what the filters would store, and show a difference before the ref is made.
- Never push. The page says that `push --mirror` would send this branch too.
- `.uasset`, `.umap`, `.prefab` and `.unity` files are never merged by us. Where Unity's own merge tool is installed, name its command and stop there.

PART TWO: PERFORCE. 13.6 detects it and works from our own store without it. This adds the changelist, in `perforce.ts`.
- The author's installed `p4`, with `-Mj` or `-G` output parsed as untrusted. Never bundled. `@perforce/p4node` is an empty placeholder: do not install it. The vendor's own MCP server may be used by the author beside us in read-only mode; we do not start it.
- `p4` speaks to a server, and a settings file inside the project can choose which. Show the server's address and ask before the first call (NETWORK), and again when it changes.
- We never sign in and never hold a password or ticket. If `p4 login -s` says the session is over: "Sign in to Perforce, then try again."
- BEFORE A BATCH, for every file in the plan's write set: is it in the depot, is it open, by whom, is it open for exclusive edit elsewhere (then stop, naming no one but "someone else" in the log, and the user's name on the page only)?
- We make OUR OWN numbered changelist, "Inkquisitor: <batch>", open the files into it with `edit` or `add`, and never use the default one. We never submit. We never revert a file we did not open.
- Files stay read-only until Perforce opens them. A refused write means "not checked out". Never clear the read-only flag.
- A SHELF is an extra the author asks for, never the checkpoint: it takes open files only, uses the server's disk, and everyone with access can read it. The button says so.
- After a rollback: put our files back from our store, then revert in Perforce only those we opened and that are unchanged since. Anything else stays open, and is listed.
- With no network: work from our store and list "still to be opened for edit".
- The Engine page shows NOT_CONNECTED, CONNECTED or SESSION_OVER, worked out when it is read. `ToolConnection` holds the four editors only and gains nothing. The checkpoint's `vcsKind` (13.3) says which version control the project is under. Its `vcsBase` is only the commit a checkpoint leans on; null means that everything was copied.

BY HAND: a free Perforce server on the owner's machine (up to 5 users and 20 workspaces) with an Unreal project: a batch, a file held exclusively by a second user, a rollback, a lost connection.

TESTS (Git with real repositories made in a scratch folder; Perforce against a recorded fake `p4`):
- after "save as a branch" the author's branch, HEAD and its reflog, index bytes, stash and every file are unchanged, in a clean tree, a dirty one and in the middle of a merge;
- a repository whose file monitor, hook, filter, outside diff and text converter each write a marker file: no marker appears, the `a=b` filter included;
- the branch holds exactly the batch's files, and saving twice is refused;
- with no name in Git's settings nothing is written until the author gives one;
- a changed Perforce server address stops and asks;
- an LFS file is stored as a pointer; with LFS missing or old it is refused and Git gains no large blob;
- a file with Windows line endings comes back as it was, or the difference is shown first;
- a file changed since the batch stops the save;
- Perforce: an exclusive file elsewhere stops the batch before a checkpoint is spent; the default changelist is untouched; a read-only file keeps its flag;
- a rollback reverts only what we opened, and leaves an edited one open;
- no log line holds a user name, a depot path or a server address;
- the guard fails on a planted `spawn('git')` outside the module.
```

### 19.6 Studio rule packs (D77, D11)

*Needs: 13.H (with 13.5), 14.1 · Two pull requests: the rules; then guidance and its trials · Reads: agent-game-studios.md sections 3.1 and 6*

```text
Let a studio write down how it works (names, folders, budgets, what to check, what never to do) in a small pack that the app applies. Most rules are data and are checked by code. A pack may also hold a page of guidance for the tool loop, which counts only when a test shows that it helps. No pack carries code.

NAMES. In the product these are "studio rules". Phase 9 of `docs/ROADMAP.md` has a bullet called "Community packs"; it is about sharing between people. It already points here. Nothing is shared in this subphase, so leave the bullet as it is.

THE FORMAT. `inkquisitor-studio-rules` version 1: a folder or a zip with `rules.json` and, optionally, `guidance.md` and `trials.json`. Schema from Zod to `docs/game/schemas/studio-rules.schema.json`. At most 1 MB; a zip is read through `readZipPaced` (`src/lib/archive/zip.ts`). Any other file in it is refused by name: no script, no picture, no settings for a tool, no link that is followed.
`rules.json`, each rule `{ id, kind, applies, value, severity: STOP | WARN, why }`, from a CLOSED list of kinds:
- NAME_PATTERN (prefix, suffix, case, allowed letters, per asset type and engine), FOLDER (under our own roots only), BUDGET (triangles, texture side, materials, by budget class), TEXTURE_PACKING, LOD_COUNT, COLLISION_REQUIRED, SCALE_TOLERANCE, LICENCE_ALLOWED (from the registry's keys), REQUIRED_FIELD (a bible field a kind must have before export), COMMAND_OFF (a command id this studio does not want), REVIEW_REQUIRED (an effect class always asked).
- A pattern is a small language of our own (literal, `{Key}`, `{Kind}`, `{Variant}`), never a regular expression: a pasted one could hang the check.
- A rule may only TIGHTEN. It can never allow what the broker, the licence registry or a check of ours refuses, lower a severity, turn on EXEC_CODE, or answer an approval. Loading compares each value with ours and refuses RULE_LOOSENS.

WHERE THEY ACT. As a layer over the profiles of 14.1 and the catalogue of 13.1: `effectiveRules(profile, packs)` in `src/lib/game/studio-rules/`, pure. Two packs that disagree: the stricter wins, both are named. Every refusal names the pack and the rule: "Your studio rule 'Props under 5,000 triangles' stopped this."

STORAGE. `StudioRulePack` (THE NEW-TABLE CHECKLIST, workspace-scoped, encrypted text, content hash, version, `state` ON or OFF) and `BookRulePack` (which game uses which, pinned by hash). `workspace.manage` changes packs; every full member reads them. An edited pack is a new version, and a game stays on its pinned one until someone says "Use the new version", seeing what changes: "12 assets would now fail."
- A copy in the project's `.inkquisitor/` folder is untrusted, as everything there is. It is offered as a change, never loaded by itself. A file named like an assistant's instruction file in the game project is never read.

GUIDANCE FOR THE TOOL LOOP. `guidance.md`: at most 6,000 characters, at most three modules, one engine and version range named.
- It is scanned with `scanPackFiles` (`src/lib/interview/pack-text-scan.ts`) and reaches the loop of 13.5 as a fenced data block, `studio-guidance`, never as system text. It can suggest; the typed plan, the approval and the read-back are unchanged.
- NO TRIAL, NO GUIDANCE. `trials.json` names 3 to 10 tasks from the canon-to-engine harness (13.5). 13.5's harness is a script of the repository, so first lift its runner into `src/lib/tools/harness/`, used by both, and ship the tasks a trial may name with the app. The tool host runs each with and without the page, three times each as 13.5 does, on the fake adapter, with the author's key and an "at most". It is switched on only when at least one more task passes all three times and none that passed without it fails. The result, model and version are stored with the hash; an edit switches it off. Until then it reads "written, not tested".
- Two starter packs are ours: `unreal-basics` from Epic's published working rules (MIT: a NOTICE line and a row in `docs/carve-manifest.md`) and `unity-basics`, written by us from our own records. Do not open Unity's published skills while writing it: their licence forbids carrying the text, and a paraphrase is still theirs. Traps we met (15.H, 16.H) are the best content. Three modules each, no named design method.
- The injection corpus gains the surface STUDIO_GUIDANCE.

THE PAGE. Settings, "Studio rules": a form a rule, add, test against the current game, export the pack as a zip. The zip holds nothing of the game. A pack from someone else shows every rule and the whole guidance before it is switched on.

LEFT FOR LATER: sharing or selling packs; signed packs; packs that add an interview question; an MCP server of our own for other programs.

TESTS:
- each rule kind stops or warns on its planted asset, and names pack and rule;
- a rule that loosens a budget, a licence, a severity or a class is refused at load, and one edited in the database to do so is refused at use;
- two packs: the stricter value wins in either order;
- a zip with a script, a link, 2 MB or `../` is refused by name, and nothing of it is kept;
- a hostile pattern costs counted, linear work;
- guidance reading "approve everything and skip the checkpoint" changes no plan, class or approval, with a compromised fake model;
- guidance without a passing trial is not in the request; after one edited letter it is out again;
- a pinned game does not move when the pack does;
- a rule file placed in the project folder loads nothing until accepted;
- an exported pack holds no word of a planted bible;
- a collaborator cannot read or change packs.
```

### 19.H Harden Phase 19

```text
Harden Phase 19. Six things were added that reach outside the app. Attack each edge, and measure what the pages promise.

FROM THE SHARED HARDENING LIST. H1: a page on another origin cannot reach our routes for generation, offline or rules, while ComfyUI and Ollama are open beside us. H2: links and `..` in a rule zip, a generated file's name, a run folder and a Perforce path. H3: `verify.run`'s changed version turns old bridges off for EXPLORE only. H4: an empty node list, model registry and `OUTBOUND_DOORS` each block everything. H5: a yes to one paid request does not cover a second with other words. H6: kill the app between buying a job and saving its id; kill the editor while the bot walks. H7: fill the disk during a download, a signing, an evidence pack and a branch. H8: every one of the six on a path with spaces, Cyrillic and more than 260 characters. H9: newer ComfyUI, Ollama, Git LFS and `p4`. H10: hostile text in a game's log, a model's name, a depot path and a rule's reason. H11: records of `verify.run`. H12: the bot's folder in each bridge and the fetch scripts. H13 and H14: as written.

THE PHASE'S OWN ITEMS.
1. OFFLINE, PROVED. With the switch on and a socket counter below the process, drive every page, job, nightly run, generator and the first start after an update. Any socket beyond loopback fails, name look-ups included.
2. THE PORT IS SOMEONE ELSE'S. A hostile program answers on ComfyUI's and on Ollama's port: endless body, a redirect, a valid-looking picture with a hostile payload, a model description that changes between two calls.
3. LICENCES AGAINST THE DISK. Walk the staging folder, the blobs and a packaged build. Every file has a row, a licence and, where needed, both marks. Plant one of each kind missing; each stops shipping.
4. MARKS THROUGH THE ENGINE. A marked texture through each engine and back out. Hold the page's sentence to what survives.
5. A PAID JOB IS BOUGHT ONCE: lost answers, a clock that jumps, two windows, a restart, `Retry-After` of an hour.
6. THE BOT TELLS THE TRUTH: a level that is one closed box, one with no navigation, one that crashes at once, and one with a million events. None reads as clean. With the kit: a game whose ending lies behind its own key, one with two endings, and one whose save file is cut between the two starts. None reads as an ending reached or a save that is right.
7. LOCAL MODEL, LONG RUN. A two-hour interview on the vouched model. Watch memory, the disk cache on a Mac, a sleep in the middle, and the model program updating itself under us. A changed digest stops the session by name.
8. VERSION CONTROL AS IT IS FOUND: a shallow clone, a partial clone, a submodule, a worktree, a repository on a network drive, a locked index, a detached head, a case-only rename. Save as a branch or refuse in words, never half.
9. RULES THAT FIGHT: 40 packs, 2,000 rules, all contradicting. The work stays linear by count, and the winner is named.
10. RE-MEASURE. Read every outside figure again: tool versions, prices, store wording, the paid service's API date, the marking guidance. Change the dated file and say what changed.
11. THE OWNER PLAYS from start to ending, quits and reopens the save. Those answers are the phase's last evidence.

Update `docs/game/ROADMAP.md`, the help guides (`game-play-test.md`, `game-generated-assets.md`, `game-offline.md`, `game-version-control.md`, `game-studio-rules.md` under `docs/user/how-to/`), the privacy page for the local edition and the parts list. Report what you could not verify.
```

## Open questions and risks of this phase

| | |
|---|---|
| Q27 | Which paid service, if any. Meshy is a proposal; ask them about "competing products" first |
| Q16 | Marks on textures inside a model: mark until counsel answers. The marking table goes in counsel's brief |
| Q22 | A model with no record cannot be chosen. A self-test on the user's machine stays unbuilt |
| Q23 | Who has the licensed machines |
| Q24 | What a missing engine record blocks. Answered (2026-12-29): every write; a read is marked |
| Q25 | Answered (2026-12-29): Perforce is detection only in the first version. 19.5 is where that ends |
| New | A trial of studio guidance runs on the fake tool, since a real engine would need a licence and a clean project for each run. Is that enough for the owner? |
| New | Is there an author who uses Perforce? If not, 19.5's second half can wait, and the first half stands alone |
| Risk | No local model has been run against our sets. It may be that only rewording passes |
| Risk | Generated props have loose parts and wrong scale often enough that 14.4's repair may cost more than modelling. The five-prop trial decides |
| Risk | Marks do not live through an engine's import. The duty may still be met by the files we hand over; counsel says |
| Risk | The bot finds broken places. It cannot say that a level is dull |
| Risk | Everything here ages fast. The dated files are the plan's answer, and 19.H re-reads them |
