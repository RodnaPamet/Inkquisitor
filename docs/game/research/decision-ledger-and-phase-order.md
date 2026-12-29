# Decision ledger, order of work and house format for the game and desktop roadmap

*Researched and independently re-checked 2026-12-28. A dated record, not maintained. What the re-check changed is at the end.*

Read in full: `docs/ROADMAP.md` (755 lines), `docs/patterns/ROADMAP.md` (1,192), `docs/reasoning/ROADMAP.md` (729), and the owner's reference roadmap. Read in part: the answer, roadmap, question and hazard sections of 24 other reports in this folder. Two more, `game-spec-and-bridge-contract.md` and `re-rights-lanes-settlement.md`, were written at the same time; the re-check read them and brought in what they settle. Commit `059862f`. Line numbers are true at that commit. "RM" means `docs/ROADMAP.md`. "PM" means `docs/patterns/ROADMAP.md`. A bare name such as `unity.md` is a report in this folder.

## 1. The short answer
1. **The next free decision number is D68.** D67 is the last row (RM:233). No tracked text file names D68 or later. Only one report does, to say the same (`local-auth-saas.md:315`).
2. **New phases are numbered 10 to 19.** Phase 9 keeps its number. Nothing has to be renumbered.
3. **Which first?** The edition seam first. Then `Book.medium` and the local app side by side. The broker's contract may start early; its real adapters come third. Nothing is sold before the local app is signed.
4. **Studying games is a separate module.** It uses the 8.0 engine, which is built. It does not wait for 8.1 to 8.5b, and it adds nothing to the frozen story vocabulary.
5. **The desktop never gets the loopback exemptions.** Today two switches (the stub model and the test sign-in) are allowed in production on loopback addresses, and the first also lets unevaluated packs mount. Phase 8.2 would add a third. A desktop app is always on loopback.
6. **The first slice from bible to engine needs no model call at all.** It is code from end to end. So it costs nothing to evaluate, and it can start once questions 1 and 4 are answered. Its last steps still need a real copy of Unreal.
7. **The slowest things are not code.** They are a letter to Unity, one to Autodesk, one to Epic, counsel, and the signing accounts. Send all of them in the first week. **Unity's is the most urgent: its terms bar *developing* an integration without authorisation, not only shipping one** (question 10).

## 2. House format
### 2.1 Where things go, and how long
| What | Where |
|---|---|
| Decisions: `# \| Decision \| Recommended default \| Status` | `docs/ROADMAP.md` section 2 (RM:163-233) |
| Hazards, on from 12; repositories ported or studied | Sections 1.3 (RM:92-161) and 1.2 (RM:41-91) |
| A short prompt for each subphase; the place in the order | Sections 4 (RM:547-727) and 5 (RM:739-755) |
| The full prompt and the design | A file of its own, as `docs/patterns/ROADMAP.md` is. Recommended: `docs/game/ROADMAP.md` |
| Research | `docs/game/research/`, dated, not maintained |

The rule between the two files is already written: "Where this file and the roadmap disagree, the roadmap's decisions win and this file is the bug." (PM:5). Copy it. PM's own order is worth copying too: the feature (7), the owner's decisions (19), where it sits (43), the design (65), how each rule holds (235), findings rejected (265), checked against the repository (282), the subphases (312).

| Prompts, counted by script | Count | Median words | Range |
|---|---|---|---|
| Phases 0 to 7, in RM (hardening: 110 to 329) | 41 | 170 | 79 to 578 |
| Phase 8 summaries, in RM | 10 | 223 | 143 to 315 |
| Phase 8 full prompts, in PM | 10 | 910 | 346 to 2,219 |

New work should have both: a summary of 150 to 300 words in RM, and a full prompt of 500 to 1,500 words in the game file. 8.0, at 2,219 words, is the ceiling, not the model to follow.

### 2.2 Parts of a subphase prompt
| Part | Sample |
|---|---|
| Heading with its decisions | `### 8.1 Dissection and abstraction prompts (D11, D52, D54, D61, D67)` (PM:479) |
| One sentence: what is built and what is not | "Build the two model steps that turn a text into pattern occurrences and candidate patterns, as model features that run offline. Nothing in a workspace calls them until 8.5b." (PM:482) |
| Sections with a name in capitals: paths, constants, bounds, refusal codes | "The budget is ENFORCED before the call, as bible fact extraction's is" (PM, 8.1) |
| What waits, and for what | "WAITS for Phase 9's non-fiction mode:" (PM:1104) |
| Evaluation, the record, and who approves the spend | "The owner approves the spend first (D67)." (PM, 8.1) |
| `TESTS` | "TESTS, each failing when the behaviour regresses:" (PM:442) |

**There is no separate "acceptance criteria" heading.** The TESTS list is the acceptance criteria. Each line names one behaviour that a test can break. Sample: "each validator rule refused by a planted case" (PM, 8.1 TESTS). Where a machine cannot judge, the prompt must say who does. That is new here: a person has to look at a real engine.

A phase opens with `### Phase N — Name` and one `Goal:` line. After the work lands, a note in square brackets follows the prompt: "[Built in 7.H-a (2026-12-11), items 4 to 6, D48. ...]" (RM:543). The prompt itself is not rewritten.

**Two pull requests where the rule asks for them.** A new enum value ships readers first (`docs/deployment.md:536-539`), and so does a new queue (549). Phase 8 names such pairs 8.3 and 8.4, and 8.5a and 8.5b (RM:551). A TEXT column under a CHECK avoids the split.

### 2.3 Parts of a hardening subphase
It is always `N.H`. It opens "Harden Phase N." and lists numbered items. Each can be tested. It ends in honesty: "Report what you could not verify." (RM:282). Items carry numbers: "Load test a book with 2,000 elements and 20,000 versions; fix anything over 300 ms p95" (RM:310). A large one is split into `N.H-a` and `N.H-b`, as Phases 4, 5, 6 and 7 did.

For the new phases every `N.H` should also hold one shared list, from `mcp-router-security.md:248` and `test-ci-gates.md:339-344`: a page on another origin and a false `Host` are refused; a link out of the project is refused; a changed tool list turns the adapter off; an empty allowlist blocks everything; an approval cannot be used twice; a killed editor loses no work; which engine records are stale; any folder no guard reads; and which check is ready to become required. We add three of our own: a full disk, a user folder with non-Latin letters, and version drift.

## 3. Rulings
### (a) What comes first: local app, medium or broker?
**The edition seam, then medium and local app together, then the broker.**
- *The seam is first because everything reads it.* It is small: 3 to 5 days, high confidence (`local-auth-saas.md:370`). It changes nothing online.
- *Medium is next because it is the riskiest edit to code that already works.* One new value in the kind list stales two real-model records and turns off two book features in production (`game-dimension-fit.md:150`). Its only success test is "books did not change" (`game-dimension-fit.md:278`). It needs no desktop.
- *It and 12.2 should also land before the first desktop build ships.* An old app that opens a database with a new enum value cannot read it (`game-dimension-fit.md:156`).
- *The local app is a phase alone, with outside waits.* It can run beside the bible work. They mostly touch different files; both add migrations and settings, so agree who lands first each week. It decides when anything can be **sold**, not when work can start.
- *The broker is third.* It has nothing to carry until there is a spec, and nowhere to run until there is a local process. But its contract and fake tool need neither, so 13.1 may start early. It must come before any real tool (`mcp-router-security.md:239`), and the checkpoint store must come before the first write (`playtest-vcs.md:344`).

### (b) Does studying games wait for Phase 8?
**No. It is a separate module, `src/lib/game/dissection/`, beside Phase 8.** Reasons:
1. What it needs from Phase 8 exists. 8.0 is built. A trial ran the engine unchanged on an invented game and found the loops (`game-dissection.md:135-146`).
2. The story input shape does not fit. It imports the story vocabulary, and its citations are closed to two poems (`game-dissection.md:149`).
3. D67 freezes the story vocabulary at 8.1's paid records (RM:233). `PATTERN_DOMAINS` could take a new domain later without harm: "a domain's codes move only its own prompts' hashes" (PM:337). But role kinds and ties have no domain. A game needs new ones of both, and adding them after 8.1 would re-run every pattern record (`game-dissection.md:153`, `219`).
4. Its first step needs no patterns: the product asks, the author plays and answers.

What this costs: some review and library screens could be built twice (`game-dissection.md:269`). The rule: whichever of 8.5b and 17.3 lands second lifts the shared component out of the first. **One part does wait, and it is not free.** Recombining patterns into a game (17.7) wants the plan and proposal path of 8.3 and 8.4. But 8.3's plan is written for story patterns: it pins catalogue patterns only (library ones arrive with 8.5b, PM 8.3), its roles take the story role kinds (`src/lib/patterns/vocabulary.ts:52`), and its checks read plot beats. A separate game module gives none of those. So 17.7 either widens 8.3's tables to a second vocabulary or builds its own plan. Size it only after 8.4 exists. Confirm this before 8.1's paid runs. After them, choosing the shared module instead would cost money.

### (c) The desktop, `PATTERNS_RELEASED` and the launch gates
**The release constant holds on the desktop exactly as it does online. The loopback exemption does not apply there. The launch checklist gets an edition column.**

The trap. Production refuses each of these unless both addresses are loopback. None asks about the edition. On a desktop that refusal is gone, so a switch left on in a file is enough. Rows 1 and 2 are one switch, `AI_MODEL_STUB=1`. It is also refused beside `ANTHROPIC_API_KEY`, but a desktop key will sit in the keychain, not in that variable:

| Rule | Where | What the switch would turn on |
|---|---|---|
| Stub model (D13) | `src/lib/ai/model-stub.ts:95-96`, start-up check at `:138` | Invented model answers |
| Structural pack records (D13) | `src/lib/interview/pack-records-config.ts:43`, `src/lib/startup-checks.ts:130` | Packs nobody evaluated |
| Test sign-in (D44) | `src/lib/auth/social-providers.ts:55` | Sign-in with no proof |
| Unreleased patterns (D65), arrives with 8.2 | RM:231 | A feature counsel has not cleared |

So in the `local` edition each of the four is refused, whatever the addresses say, **except in the local edition's own test lane** (`local-auth-saas.md:99-100`), or that edition could not be tested end to end without a paid model. A packaged build must not be able to enter that lane: the shell sets the edition and clears these switches itself. One function should answer "is this a test server?" and it must read the edition. **8.2 has not been built. Give its prompt this line now**, so the switch is written once. If 8.2 lands before the edition seam (10.3), it has no edition to read: then 8.2 calls the shared function, and 10.3 teaches that function the edition. `PATTERNS` off in a desktop build while the constant is false is a rule for *our signed build*. The source is public. Anybody may build their own. That is not our release. Do the same for the new work: `GAME_RELEASED = false` and `GAME_REVIEWED_PATHS`, in the shape of `src/lib/patterns/release.ts` and `src/lib/launch/repo-facts.ts:79`. Without it, game wording reopens counsel's launch review once that is signed (it is not yet: the sign-off table is empty). The reviewed paths are not only `messages` and `docs/user`. They include `src/lib/bible/templates`, `src/lib/interview/packs`, `src/lib/readiness` and `src/lib/interview/generators/wording.ts` (`repo-facts.ts:44-60`). **So the game templates of 12.4, the packs of 12.5 and the readiness items of 12.9 trip it too.** Either keep them in folders of their own, or name each file in `GAME_REVIEWED_PATHS` and take it out of the launch's diff, as the pattern files are. The checklist holds 44 gates (`src/lib/launch/checklist.ts:356-938`). For a desktop release:

| Group | Gates |
|---|---|
| **Hold as they are** | `anthropic-evals-run`, `real-model-records` (records ship inside the build), `trademark-review`, `owner-test`, `injection-redteam`, `no-model-stub`, `no-test-sign-in`, `prose-review-off`, `prose-checks-on`, `ai-use-record`, `help-site` |
| **Hold, with a desktop meaning** | `pen-test` (loopback server, shell, broker), `dast-and-scans`, `gdpr`, `public-pages`, `incident-response`, `release-procedure`, `secrets` (made on the machine), `production-starts` (the local arm), `exporter-starts`, `export-sandbox-on` (bubblewrap is Linux only) |
| **Replaced** | `zero-retention` by the user's-own-key statement; `backup-restore` by a local restore drill; `embeddings-production` and `embeddings-switch` by the local model; `ai-on` by "starts with no key" |
| **Do not apply** | `staging`, `deployment-files`, `web-memory`, `compose-variables`, `public-urls`, `alerting`, `status-page`, `error-reporting`, `load-test`, `abuse-controls`, `rate-limits-on`, `av-scan-strict`, `emails-on`, `sign-in-providers`, `sign-in-providers-live`, `stripe-live-webhook`, `billing-edge-cases`, `billing-live` |
| **New** | signed installer; update from the last version; restore on a second machine; parts list and notices; security contact and reporting drill; licence words; written answers from Unity, Autodesk and Epic, each gating its own bridge only; engine records current |

**Rule 8.** D51 is the precedent: built while 7.H items 1 and 12 are open, released only after (RM:217). D68 should say the same for Phases 10 to 19, and add that a phase waits for the hardening of the phases it *depends on*, not for every lower number. Otherwise Unreal would block Unity.

## 4. Amended rules and decisions
| Item | Wording now | Change needed | Why |
|---|---|---|---|
| Rule 1 (RM:237) | "No model output changes a bible entry until the author accepts it ... naming the answers it came from, or ... the plan step and the pattern" | Add: or the concept card. Add: no tool writes to a project without an approved plan and a checkpoint | Cards and engine writes are new kinds of change |
| Rule 2 (RM:238) | "A sentence with no source is refused, not softened" | Extend to the spec: each line cites an entry and its version | Engines read only the spec |
| Rule 3 (RM:239) | "One file loads the model SDK (`clientForRun`)" | "One file per provider, each listed, behind one interface" | 10.4 builds the interface with one provider on the list. The list grows only by decision (section 9) |
| Rule 4 (RM:240) | "Author text is untrusted input to the model", private elsewhere | Add: so is every name, log, error or string read back from a tool | They can carry orders (`mcp-router-security.md:12`) |
| Rule 6 (RM:242) | "reads 'not assessed', never 100%" | Add "not connected" and "no tests ran" | Same rule, new screens |
| Rule 7 (RM:243) | "Each lifted file is recorded in `docs/carve-manifest.md`" | Add: a folder under another licence has its own `LICENSE`; the list of such folders is closed | Blender's own guidance asks for GPL on shared scripts that use its Python API (`blender.md:148`); GPL-3.0-or-later is the safe choice |
| Rule 8 (RM:244) | "a hardening subphase that must close before the next phase starts" | Read as in 3(c) | Parallel phases |
| Rule 9 (RM:245) | "an evaluation set and a cost budget per call, recorded with the prompt version" | Add: and with the provider and model | A record says nothing of another model |
| D2 (RM:168) | "BUSL-1.1, licensor Inflect Ltd." | Name game work, and name *installed* rivals. Counsel drafts | Counsel drafts the words; the owner picks (D85) |
| D3 (RM:169) | "No. It asks, summarises the author's own answers ... and critiques" | Say it covers dialogue, barks, quest and item text. Code, placement and data are not prose | Several reports ask |
| D5 (RM:171) | "zero retention required before public launch"; two modes | A third mode, `user-key`, refused online | The user's key follows the user's own terms |
| D10 (RM:176), D43 (RM:209) | "$50"; no Stripe key "gives every workspace the top plan (Pro)" | Keep both. On a desktop the ceiling is the user's own guard. No plan limit, no read-only book. The licence file is a small module apart | They pay; the mode is built |
| D11 (RM:177) | "refuses to mount any pack without a real-model evaluation record ... with no override" | Keep. The record's key gains the provider and model | Today's 39 record files name only their Evals run (`generator.id`), never a model. They can be filled in from each run's commit with no new spend (`model-layer.md:250`) |
| D13 (RM:179) | refused "unless `APP_URL` and `NEXTAUTH_URL` are both loopback addresses" and no model key is set | And the edition is `online` | 3(c). A desktop starts with no key, so the second test does not help |
| D18 (RM:184) | "exactly one relationship map, one plot board and one timeline"; dagre only | Allow named game maps for a game. Keep dagre | Five new map kinds |
| D44 (RM:210) | sign-in is social only, self-hosted included | Add the local owner: one account, made at first run, no password, the computer's login as the boundary | Production will not start without a provider |
| D57 (RM:223) | "Third-party copyrighted works wait for counsel" | Unchanged for texts. A new decision for games adopts the table in `re-rights-lanes-settlement.md` section 3: play and notes for any game, files only of one's own, and says that one's own game counts as an own work | Nearly every game fails D57 |
| D61 (RM:227), D62 (RM:228) | Names the scan refuses; reviewed tables | Add game-method names before counsel's launch sign-off, or wait for a re-review. Copy the table shape for model licences, patents, engine versions | The list is a reviewed path |
| D65 (RM:231) | allowed in production when released "or when APP_URL and NEXTAUTH_URL are both loopback" | And the edition is `online` | 3(c) |

**Touched and kept as they are:** rule 5 (RM:241); D1, "pinned to 3.x, commercial use with the watermark on" (RM:167); D4, "keep RLS from day one" (RM:170); D45, "THE OWNER ALONE SIGNS" (RM:211); D47 (RM:213); D51, the precedent for D68 (RM:217); D52, in-house engine, which does no arithmetic, so the economy needs its own simulator (RM:218); D53, D54, D56, the two poems, the catalogue and substitutions (RM:219-222); D55, its new source and columns with no foreign key, to be copied for concept cards (RM:221); D58 and D59, pattern plans and wording (RM:224-225); D60, which names Phase 9 (RM:226); D63, D64, D66, joining, order and egress, though D66's filter must also cover notes on a studied game (RM:229-232); D67, "The vocabulary is frozen once 8.1's records are made" (RM:233), so games stay out of it.

### Proposed new rows
| # | Decision | Recommended default |
|---|---|---|
| D68 | Where the work goes, and rule 8 | Phases 10 to 19, `docs/game/ROADMAP.md`; built dark; read as in 3(c) |
| D69, D70 | Editions; local sign-in and loopback | One codebase, `INKQUISITOR_EDITION`, `online` unless set. The local owner; no loopback exemption in `local` |
| D71 | Retention with the user's key | `user-key`, stated on screen, refused online |
| D72, D73 | Shell; local database and queue | Electron with stock Node beside it. PostgreSQL 18 and pgvector, bundled, the queue inside it, no Redis |
| D74, D75 | Game or book; D3 for game text | `Book.medium`, TEXT with a CHECK, fixed at creation. D3 holds |
| D76 | Models and records | A record names provider and model; one second provider at a time |
| D77, D78 | Tool broker; checkpoints | Our own, typed commands, raw code off, vendor routes first. Our own store; the user's branch is never touched |
| D79, D80 | Engine order; licences of what lands in other people's tools | Blender, Unreal, Unity, Maya. Blender runner GPL-3.0-or-later, own folder, separate process. The Unity package and Unreal plugin need a permissive licence, not BUSL: MIT unless the owner says otherwise |
| D81, D82, D83 | Studying games: rights, module, REA | Play and notes for any game one may run, files only for one's own. Beside Phase 8. REA an optional download, pinned, allowlisted |
| D84 | Game maps | Named kinds on the present canvas |
| D85, D86 | Product licence and price; desktop release gates | Counsel drafts, the owner picks. The edition column in 3(c) |
| D87 | Asset generation | Not before the first engine works |

## 5. Owner questions, merged
Default in bold. **[C]** only counsel can answer. **[V]** only a vendor can. The rest are the owner's.

| # | Question and options | Blocks | May go ahead on the default |
|---|---|---|---|
| 1 | May this start while 7.H items and Phase 8 are open? **Yes, as D51 did** | Everything | Nothing: ask first |
| 2 | Does the hosted product go on? **Yes, two editions** / desktop only | 10.3, 11.6 | 10.0 to 10.2 |
| 3 | Electron and bundled PostgreSQL in place of Tauri and SQLite? **Yes** / no | 11.1, 11.5 | 10.2 |
| 4 | Is a game's medium fixed? One project for a novel and its game? **Fixed; a copy later; two projects** / one shared bible | 12.1 | Nothing before it |
| 5 | A local owner with no password? **Yes** / a password | 11.3 | 10.3 |
| 6 | Whose terms cover a user's own key? **The user's, and we say so** / require a zero-retention account. **[C]** for the words | 11.4's release | All code |
| 7 | Does D3 cover dialogue, barks, quest and item text? **Yes** / model drafts for some | 12.5, 12.9 | 12.1 to 12.4 |
| 8 | Are the first kinds right? **Eleven, `ASSET` included, as in `game-spec-and-bridge-contract.md` section 3.1** (an earlier report had ten) / fewer. tldraw watermark kept, new map kinds allowed? **Yes** | 12.4, 12.6 | 12.1 to 12.3 |
| 9 | Which engine first? **Unreal** / Unity | 15, 16 | 13, 14 |
| 10 | May we build and ship a Unity integration (17.2(gg)), and does our app count as an AI caller by an allowed route (17.2(ff))? Do 17.2(p) and (q) bite, beside Unity's own prompt-to-game tool? **Wait for the answer** / apply as a partner. **[V] [C]** | 16.2 onward, and any release | 16.1, **only if the owner accepts the risk**: (gg) says "Develop, distribute, or use", so a private spike is inside its words too. Keep it to Unity's own command line and its documented package commands |
| 11 | Does Autodesk's section 8.3 need a developer licence? **Wait** / buy one. **[V] [C]** | 18's release | 18.1 |
| 12 | Is our Unreal plugin an "Engine Product"? **Python only, free, readable source until answered**. **[V] [C]** | 15's release | 15.1 to 15.4 |
| 13 | Is Maya required for version one? **No** / yes | 18 | All else |
| 14 | May the Blender runner be public under the GPL? **Yes, own folder** / own repository | 14.2 | 14.1 |
| 15 | May files of other people's games be opened? **No** / unencrypted data, or with permission or an open licence. Encrypted files? **Always refused, no key field**. **[C]** | 17.5 beyond one's own games | 17.1 to 17.4, and 17.5 on one's own |
| 16 | Show patent notices? **Not until counsel answers**. Must textures inside a model file carry an AI mark? **Mark them**. **[C]** | One item each in 17.4, 19.3 | The rest of both |
| 17 | Product licence: **clarify now** / a revenue line / closed modules. **[C]** drafts, the owner picks | First public build | All code |
| 18 | One price, yearly or both? Who sells? **Stripe if most buyers are in the EEA, else Paddle** | The shop in 11.8 | All else |
| 19 | Five years of free security fixes, and a person who can file a report within 24 hours of learning that a hole is being exploited? **Yes, with a deputy**. This is EU law, in force for reporting since 2026-09-11 | First outside build | All code |
| 20 | Does the repository stay public? **Yes** / private. Intel Macs? **No** | Runner cost; 11.1, 14.2 | Yes |
| 21 | What may evaluation cost? **Under $25 a round, three to five rounds for the first wave** | Every "Paid" row | All unpaid work |
| 22 | May a user pick a model with no record? **No** / yes, labelled "self-tested" | 19.4 | All else |
| 23 | Which machines have licensed Unreal, Unity and Maya, and who runs them? **The owner's, one dated run a release** | Every "Real" row | Fakes in CI |
| 24 | An operation with no current engine record? **Refused for writes, marked for reads** | 13.2 | 13.1 |
| 25 | Checkpoint limits? **14 days or 20 GB, the newest five kept**. Perforce? **Detect it only** | 13.3 | 13.1 |
| 26 | A recovery code shown once? **Yes**. A plain text project folder? **Off until asked** | 11.4 | 11.1 to 11.3 |
| 27 | Generation in version one? **No: import, blockout and CC0 libraries**. Which paid service? Open | 19.2 | 14.1 to 14.6 |
| 28 | May a public desktop build ship before 7.H items 1 and 12 close? **No** | Release | All building |

Three more came from the two late reports:

| # | Question and options | Blocks | May go ahead on the default |
|---|---|---|---|
| 29 | May the exported spec hold names and player text by default? It will often land in a Git repository others read. **Yes, design prose off, and said at first export** | 12.4's export | 12.1 to 12.3 |
| 30 | May open-source games, and games with written permission, be opened with tools? **Not in the first version** / yes, by widening D57 | Part of 17.5 | 17.1 to 17.4 |
| 31 | May a co-author start a tool run? **No, full members only** | 13.2 | 13.1 |

Only the first four are needed before code starts. But the slice (6.4) also runs into 8 (at 12.4), 14 (at 14.2), 24 (at 13.2) and 25 (at 13.3). Ask those in the same letter, and let the defaults stand if no answer comes.

## 6. The order
### 6.1 Every subphase, with what it needs
*Real*: the exit needs a real or licensed machine. *Paid*: an evaluation run the owner approves. Each phase ends in `N.H`, which needs the whole phase; 11.H, 15.H, 16.H and 18.H are real. 74 subphases in all.

| Id | Subphase | Needs |
|---|---|---|
| **10 Ground** 10.0 | Decisions, counsel's brief, three vendor letters, signing accounts. Documents only | questions 1 to 4 |
| 10.1 | CI ground: `.gitattributes`, one list of code roots the guards read, a second lock, folder licences | 10.0 |
| 10.2 | Shell and transport spike, thrown away afterwards. Real | 10.0 |
| 10.3, 10.4 | The edition seam. Records name provider and model, behind a provider interface | 10.1 |
| **11 The local app** 11.1 | PostgreSQL build, supervisor, migrations at start | 10.2, 10.3 |
| 11.2 | Queue in PostgreSQL, no Redis, catch-up at launch | 11.1 |
| 11.3 | Local owner and launch handshake | 10.2, 10.3 |
| 11.4 | Keychain, recovery code, model key, `user-key` | 11.3, 10.4 |
| 11.5 | Shell, its security, unsigned packages on both systems | 11.1, 11.3 |
| 11.6 | Backup, restore, schema stamp, hosted screens off | 11.1, 11.5 |
| 11.7 | Local embeddings; exports without bubblewrap | 11.2, 11.5 |
| 11.8 | Signing, updates, parts list, licence file, security contact | 11.5, accounts |
| **12 The game bible** 12.1 | `Book.medium`; books proved unchanged | 10.0 |
| 12.2, 12.3 | Readers for every new kind and map, writers nowhere; the kind order is final here, since the earlier kind owns a relation. Numbers with units; "all of" and "any of"; and relation history format 2, without which a number on a relation is saved but **lost from its history with no error** | 12.1 |
| 12.4 | First-wave templates, relations, and a **draft of the game spec** with its JSON and Markdown export (`ExportKind` is a database enum, so its new values are read from 12.2 on) | 12.2, 12.3 |
| 12.5 | First-wave interview packs and the game's own reconcile. Paid | 12.4 |
| 12.6, 12.7 | Game maps. Structure checks and the economy simulator, no model | 12.4 |
| 12.8, 12.10 | Second wave of kinds. Game versions of facts, stress test, gap hunt, research fit. Paid | 12.5 |
| 12.9 | Readiness, design document, ink export; the spec is frozen | 12.6, 12.7 |
| **13 The tool broker** 13.1 | Adapter contract, effect classes, fake tool | 10.1 |
| 13.2 | Grants, approvals, audit, one heavy tool at a time | 13.1, 10.3 |
| 13.3, 13.4 | Checkpoint store and rollback. Find the tools; status in words | 13.1 |
| 13.5 | Tool loop on the fake; the "canon to engine" task harness. Paid | 13.2, 13.3, 10.4 |
| 13.6 | Protocol client; read-only version-control reader | 13.2 |
| **14 Blender and assets** 14.1 | Asset contract, ledger, licence registry, GLB checks | 12.4, 13.1 |
| 14.2 | The GPL runner: find, validate, render | 13.2 to 13.4, question 14 |
| 14.3 | Grey level from the spec | 14.1, 14.2 |
| 14.4 | Normalise, UVs, LODs, collision, export | 14.2 |
| 14.5, 14.6 | Viewer. Import and free libraries. **All of Phase 14 can run in CI** | 14.1 |
| **15 Unreal** 15.1 | Find the engine, read a project. Real | 13.6 |
| 15.2, 15.3 | Data tables from the spec; then the grey level, read back, undo. Real | 15.1, 12.4, 14.1, 14.3 |
| 15.4, 15.6 | Approved assets; then tests, pictures, package. Real | 15.3, 14.4 |
| 15.5 | C++ and repair, at most five tries, with a spend cap. Paid, real | 15.3, 13.5 |
| **16 Unity** 16.1 | Spike on the owner's machine. Real | 13.6 |
| 16.2 to 16.6 | Connection; data; assets and levels; C# and repair; play and build. Real | 16.1, **Unity's answer**, 12.9, 14.4 |
| **17 Study a game** 17.1 | Vocabulary, evidence, rights declaration, the two rooms. No model | 10.3, 12.4 |
| 17.2, 17.3 | The play interview. Manuals and notes. Paid | 17.1, 12.5 |
| 17.4 | Concept cards, the gate, cards become questions. Two pull requests (a new version source) | 17.2 |
| 17.5 | REA on one's own games | 17.4, 13.2, 11.5, question 15 |
| 17.6, 17.7 | Local capture of one's own game (other games' screens wait for counsel); no picture leaves the machine. Recombination into a game | 11.5. 17.4 and **8.3, 8.4**, widened as in 3(b) |
| **18 Maya, optional** 18.1 to 18.4 | Find; channel (Autodesk's own MCP server, a preview since Maya 2027.3, for looking and proposing; our module for the rest); batch worker; rigs. Real | 14.H, **Autodesk's answer** to ship |
| **19 Play, make, go offline** 19.1 | Explorer bot, evidence pack, "play it and tell me" | 15.6 or 16.6 |
| 19.2, 19.3 | Asset generation, local and one paid service; then AI marks and store disclosure | 14.6, question 27 |
| 19.4 | One local text model. Paid in hours | 10.4, 11.4 |
| 19.5, 19.6 | Perforce, and a batch as a branch. Studio rule packs | 13.6, 13.H |

### 6.2 Side by side
```
10.0 -> 10.1 -> 10.3 -> 11.1 .. 11.8 -> 11.H ------------------------> first sale   (11.1 waits for 10.2 too)
   |       |-> 10.4 -----------^
   |       '-> 13.1 -> 13.2, 13.3, 13.4 -> 13.6 -> 14.2 -> 14.3 -> 15.1 .. 15.3 = THE SLICE
   |-> 12.1 -> 12.2, 12.3 -> 12.4 -> 12.5 .. 12.9
   |                           '-> 17.1 .. 17.4      17.5 waits for 11.5; its release for counsel
   '-> letters: Unity ....... gates 16.2     Autodesk ... gates 18     Epic ... gates 15's release
Phase 8: 8.1 -> 8.2 -> 8.3 -> 8.4 -> 8.5b runs beside all of it. It meets this work in four places:
8.2 (the edition test), 8.3 against 12.2, 8.5b against 17.3 (shared screens), and 17.7.
The slice also needs 10.3 (for 13.2), 12.1 to 12.4 and 14.1.
```

Three lanes at most: **app** (11), **bible** (12, 17), **tools** (13 to 16). Where they meet in the same files, one lane waits: 12.2 against 8.3. They add values to different lists (8.3: a version source and a question generator; 12.2: element and map kinds), so the migrations do not clash, but both teach many of the same readers and censuses. Land 12.1 and 12.2 first if 8.3 has not started. An edit to the question prompt stales all 27 packs (`game-dimension-fit.md:155`), so no lane edits it.

### 6.3 Outside waits
| Wait | Who | Send or start | Gates |
|---|---|---|---|
| Unity: 17.2(ff), (gg), (p), (q), headless use | Unity | first week | 16.2 on, and any Unity release; 16.1 if the owner is cautious |
| Autodesk: General Terms 8.3. Epic: is the plugin an Engine Product? | each vendor | first week | release of 18; release of 15 |
| One brief: studying games, licence words, end-user terms, vendor clauses, marks | counsel | written in 10.0 | release of 17 (17.H), anything in 17.5 past one's own games, first sale |
| Certificates: Windows, Apple, company number | the vendors | first week; takes weeks (`desktop-shell.md:249`) | 11.8 |
| Licensed machines | the owner | before 15.1 | every "Real" row |
| Penetration test and counsel's trademark review (7.H items 1 and 12) | outside | open already | any public release |

The certificates stop 11.8, and so 11.H. Nothing else here stops 10.1 to 14.H.

### 6.4 The first vertical slice
**One place, from bible to engine, with no model call.** An author fills in one level, its setting, two characters and one item by hand. Then: (1) 12.1 to 12.4 hold them, versioned. (2) The draft spec cites each entry and version. (3) The broker takes a checkpoint and shows the plan. (4) Blender builds a grey level and exports a GLB. A second tool reads it back. **CI can prove all of this.** (5) Unreal gets a data table and the same grey level. Each actor carries our id and the spec version. (6) The author renames the place in the bible. The app shows what is now out of date and re-applies it. (7) One click undoes the batch, byte for byte.
It runs on a development machine. It needs 10.0, 10.1, 10.3, 12.1 to 12.4, 13.1 to 13.4, 13.6, 14.1 to 14.3 and 15.1 to 15.3. It does **not** need the signed app, Unity, Maya, counsel or a paid run. Step 5 is the author's own copy, not a release. If only half fits, stop after step 4. That is still a demonstration.

### 6.5 The smallest first useful release
**A signed desktop app that holds a book or a game, interviews the author about either, and exports the draft game spec, marked version 0, as JSON and Markdown.** That is 10, 11 and 12.1 to 12.5, with 12.H's checks over what ships. It drives no tool. So it carries no engine maker's terms and runs no code in a user's project. It is not free of waits: certificates, licence words, counsel's trademark review (and of the game wording), the penetration test, 12.5's paid evaluation runs, and the rest of the "New" row in 3(c), above all a working way to receive and report security holes. The second release adds Blender (13, 14). The third adds Unreal (15).

## 7. Numbering
Phases today: 0 to 7 built, 8 patterns (8.0 built), 9 "After launch (unscheduled)" (RM:729). **New ones are 10 to 19. Leave 9 alone.** The number is a name, not an order. Section 5 says the order. Why not renumber? The last time was free: "'Phase 8' was named nowhere else in the repository" (PM:45). It is not free now. "Phase 9" is named at RM:226, 707, 729 and 755, at PM:25, 33, 45 and 1104, in a dated record (`docs/patterns/research/codebase-fit.md:189`), and D51 tells the story of its number (RM:217). Two of those are decisions the owner made. One bullet of Phase 9 overlaps: "Community packs" (RM:734) and studio rule packs (19.6). Add a pointer. Do not move it.

Edits the roadmap's own pull request must make:

| Where | Edit |
|---|---|
| RM:3; RM sections 1.2 and 1.3 | Status line (it still calls Phase 8 "planned"; 8.0 is built, and PM:3 says "nothing built"); new tables; hazards 13 on |
| RM:233; RM:237-245 | Rows D68 on, after D67; the rules of section 4 |
| RM:249 | "Each subphase has a prompt..." says inflect is attached. New ones do not need it |
| RM:729; RM:741-755 | New phases after Phase 9's list, with "numbered after 9, scheduled before it"; one row a phase, and a paragraph on the lanes |
| `CLAUDE.md:5-12`, `CLAUDE.md:937-955` | The product sentence and where the new prompts live; its copy of the rules |
| PM:588 on (8.2's prompt) | The edition test in the `PATTERNS` switch |
| `README.md:11-14` | Says "The repository is in Phase 0". Already wrong |

We found no test that pins the phase list. The help site publishes `docs/user/` only, so `docs/game/` stays off it. **The repository itself is public**, so these reports will be too, once committed.

## 8. Coverage
### 8.1 The owner's request
| Asked | Served by |
|---|---|
| A local application on the Inkquisitor engine; a game side to it | 10 and 11; 12 to 19 |
| Blender; Unreal; Unity; Maya | 14; 15; 16 once Unity answers; 18, optional, with the user's own licence |
| Used with story, world and character building | 12, and the spec every tool reads (12.4, 12.9) |
| Research on open source to port or learn from | The 26 other reports. The port list goes in RM section 1.2 |
| `morluto/rea` for game concepts | 17.5. **REA reads how a game is built. It does not find its design** (`rea.md:8`). The concept work is 17.2 to 17.4 |
| A more detailed roadmap, with phases, subphases and hardening | Section 6.1; departures in 8.2; 10.H to 19.H |
| A prompt for each subphase | The roadmap's author, in the format of section 2 |

### 8.2 The reference roadmap
| Item | Goes to | Or why not |
|---|---|---|
| Local files; own key; NDA; localhost links to tools | 11, 11.4; 13 | Local is not safe by itself. Every link **we** make needs a token. Epic's own server has none, only an origin check, so it cannot meet that rule: use it as an optional route, never the one that writes |
| "100% offline" | 11.7, 19.4 | Partly. The interview needs a hosted model until 19.4. Say so |
| One-time, fallback or seat price | 11.8 | Counsel first |
| Tauri, Bun / Electron | 11.5 for Electron | Tauri dropped: the app is a server and needs Chromium (`desktop-shell.md:13-17`) |
| `.orchestrator/`, SQLite, Drizzle | 11.1; a text folder later | Dropped: it loses the rules the database keeps |
| Mastra; a model router | 11.2, 13.5; 10.4, 19.4 | Dropped as libraries. "Waiting for the author" is a row; one reviewed provider at a time |
| DCC-MCP hub | 13 | Dropped as the hub. Parts may be ported |
| `mcp-for-blender` / `blender-use-mcp` | 14.2 | The first dropped: GPL now, runs any Python. The second: port its checks, not the server |
| Community Unity bridges, Autopilot | 16 | Replaced by Unity's own command line. Autopilot is another firm's product |
| EngineWire / Maya `commandPort` | 15 / 18 | EngineWire (MIT) optional later, since Epic ships a server, marked experimental. `commandPort` dropped: no sign-in on it. Autodesk ships a Maya server too, since 2027.3 |
| glTF-Transform; Draco, Meshopt, KTX2 | 14.1, 14.4 | The compression is dropped for engine files: they want a plain file (`asset-pipeline.md:10`) |
| 3D viewer; React Flow | 14.5; 12.6 | Plain three.js; the present canvas (D1, D18) |
| 1.2 design document, asset manifest, milestone lock | 12.4, 12.9; 14.1; 12.9 | Written from the author's answers, not from one idea by a pipeline |
| 1.3 discovery, status lights | 13.4 | In words: found, version, connected, not checked |
| 2.1 generation, ComfyUI; approve or regenerate; audio | 19.2; 14.1; 12.8 | Later. Files land in a staging folder. No audio tool is named |
| 2.2 axis and scale; UVs and LODs; rigs | 14.1; 14.4; 18.4 | Also handedness, forward and units. Automatic retopology and rigging dropped, and with them the "rigged character" exit: one prop and a grey level instead |
| 2.3 headless checks, contact sheet, automatic retries | 14.2; 15.5 | Code decides; tries are bounded |
| 3.1 scene file; terrain and biomes | 12.9, 14.3 | JSON; USD waits. Terrain dropped from the first version |
| 3.2 import, materials, level, lights | 15.3, 15.4, 16 | A grey level is promised. A lit one is not |
| 3.3 coding with a compiler, five tries | 15.5, 16 | Tests at run time matter more (`agent-game-studios.md:215`) |
| 4.1 play tests; a vision model judges | 15.6, 16, 19.1 | The model writes notes, never a pass |
| 4.2 checkpoints; Git LFS; Perforce | 13.3; 13.6; 19.5 | **Before the first write**, and never a commit on the user's branch |
| 4.3 installers and updates; skill packs | 11.5, 11.8; 19.6 | Installers move to the first desktop phase |
| 5 Resource Guard; Unity reloads; confirm and snapshot | 13.2; 16.2; 13.2, 13.3 | |
| Months 1 to 10 | | Dropped. Give order, exit test and outside waits |

## 9. Where the reports disagree, and the ruling
| Point | A | B | Ruling |
|---|---|---|---|
| Rule 3 | One file per provider (`model-layer.md:15`) | One file that loads any (`test-ci-gates.md:230`) | One file per provider, each host in a list. The guard stays exact |
| Checkpoint | Git checkpoint (`unity.md:272`) | Own store (`playtest-vcs.md:15`) | Own store. In a test, `git lfs prune` with default options deleted the large files of older checkpoints (`playtest-vcs.md:231`) |
| Local queue | `pg-boss` (`local-data-layer.md:296`) | The present queue library's PostgreSQL backend (`local-jobs-services.md:14`) | The second: five files import the library, about 14 name a Redis client, and the jobs themselves stay. The backend is in the pinned 6.7.7 package. It has open differences from Redis (`local-jobs-services.md:104-118`), so `pg-boss` stays the fallback |
| Reaching the window | Socket, no port (`desktop-shell.md:256`) | One fixed port with a token (`local-auth-saas.md:18`) | The spike, 10.2, decides |
| Room 1, the notes on a studied game, apart from Room 2, the author's project | A database file of its own (`re-law.md:234`) | One database (`local-data-layer.md:220`) | Its own tables and key in the one database, behind a second row lock, with an import guard and a test that no request to Room 2 holds a Room 1 word. `re-rights-lanes-settlement.md` section 5 rules the same and gives the design. Ask counsel if that is enough |
| Name of the spec | `story-game.json` (`narrative-game-tools.md:301`) | `GAME_SPEC_JSON` (`game-dimension-fit.md:286`) | The export kind is `GAME_SPEC_JSON`, the file `game-spec.json`. The contract report agrees |
| First game step | The broker (`mcp-router-security.md:239`) | The medium (`game-dimension-fit.md:278`) | Medium first in the bible lane, broker first in the tools lane |
| Database version | 18 (`local-data-layer.md:290`) | 16 is decided (D7, RM:173) | 18 on the desktop and in CI. Production moves on its own day |

## 10. What this means for the roadmap
1. Open with a pull request that changes documents only: D68 to D87, rules, numbering, `docs/game/ROADMAP.md`.
2. Ask the owner questions 1 to 4 before it. Put the other defaults in as "Open: the recommended default stands", the wording D59 uses (RM:225).
3. Send three letters and start three accounts the same week.
4. Give 8.2's prompt the edition test now, through one shared function so that the order of 8.2 and 10.3 does not matter. It is the cheapest fix in this report.
5. Decide 3(b) before 8.1's paid runs.
6. Build the slice before breadth. Do not start a second wave of kinds, a second engine or generation until the slice has run on a real machine and the owner has played with it.
7. Write each prompt in two sizes, with a TESTS block. For a "Real" row add one more block, `BY HAND`: who looks, on what machine, at what, and where the dated record goes.
8. Use fewer subphases in later phases if the slice teaches something. 16, 18 and 19 are written on the least evidence. Mark their prompts "re-read after 15.H".
9. Do not lift counsel's questions into code. 17.5's refusals are built first and stay on.

**Hazards of the plan itself.** It is large: 74 subphases beside an unfinished Phase 8 and an unlaunched product. The honest risk is three half-built lanes. If only one person drives it, run the lanes in turn: 10, then the slice, then 11. A second risk: `docs/reasoning/ROADMAP.md` shows how a plan drifts. Four of its replacements were made "without asking the owner" (its section "What was replaced, and who agreed"). Record every departure as a decision on the day it is made.

## 11. Could not verify
- The other reports were read in their roadmap, question and hazard sections, not line by line. Outside facts here are theirs. The re-check fetched only those listed under Verification.
- The current words of Autodesk's section 8.3 and of Epic's "Engine Product": both sites refused our tool.
- That the loopback rules behave as read. It follows from the code cited. Nothing was run.
- Any effort figure except the one quoted. No size is given for Phases 12 to 19, because no report measured one.
- That the slice needs no C++ in Unreal. `unreal.md:247` says a struct asset must stand in for a C++ one, and that making it from plain Python is untested. 15.1 must test this first.
- Whether 8.3 and 12.2 collide in fact. The files were compared by reading prompts, not code.

## Verification
Re-checked on 2026-12-28 by a second pass that tried to refute the report.

**Held up**
- Every RM, PM, CLAUDE.md, README and `docs/deployment.md` line number and quote, but one range (corrected). D67 is the last row, and no tracked text names D68 or later. The prompt counts and word figures were run again and match. "Phase 9" is named exactly where section 7 says.
- The code: the loopback rules, `packRecordModeOf`, the start-up check, `PATTERNS_RELEASED`, both reviewed-path lists. The checklist has 44 gates, and the table in 3(c) names each exactly once. The kind list sits in just two model output schemas, reconcile's and research's. There are 27 pack records and 39 record files in all. There are 74 subphases.
- The lines cited in other reports say what this one says they do, but for the corrections below.
- Licence files opened: `morluto/rea` MIT; `ahujasid/mcp-for-blender` GPL-3; `open201miles/blender-use-mcp` MIT (Lukas Geiger); `dcc-mcp/dcc-mcp-core` MIT; `ChiR24/Unreal_mcp` MIT. `bullmq` 6.7.7 unpacked and read, not run: MIT, with a PostgreSQL backend inside; the newest is 6.9.3 (2026-12-26). `rea-agents` is still 7.2.0.
- [Unity's Terms](https://unity.com/legal/terms-of-service), last updated 2026-11-16: clauses (p), (q), (ff) and (gg) read in full. [Unity Spark](https://unity.com/legal/unity/spark-additional-terms): closed beta, terms effective 2026-12-02. [Unity's page on shipping commands in your own package](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/ship-commands-in-package.html) exists and is the best argument for permission by documentation.
- [Epic's MCP page](https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor): 5.9, experimental, "There's no authentication layer". [EU Cyber Resilience Act](https://digital-strategy.ec.europa.eu/en/policies/cyber-resilience-act): reporting since 2026-09-11, the rest from 2027-12-11.

**Changed**

| The report said | Now |
|---|---|
| A Unity spike on the owner's machine may go ahead | Clause (gg) bars developing and using, not only shipping. It is the owner's risk to take. Clause (ff), on AI and automated callers, was missing from the question and the letter |
| 17.7 simply "reuses" 8.3 and 8.4 | 8.3's plan takes story role kinds, plot beats and catalogue patterns only. A separate module must widen it or build its own |
| Phase 8 meets this work at 17.7 only | Four places |
| Game wording trips counsel's review in `messages` and `docs/user` | Also in templates, packs and readiness, which is where 12.4, 12.5 and 12.9 write |
| The four loopback exemptions are refused, always | Except in the local test lane. Two of the four are one switch. If 8.2 lands before 10.3 it has no edition to read |
| No outside wait stops 10.1 to 14.H | Certificates stop 11.8 |
| The first release waits "only" for four things | Also paid evaluation, counsel on the game wording, and the security reporting duty. 12.4 must carry the export |
| Ten first kinds | Eleven, by the later contract report. Relation history format 2 added to 12.3 |
| "Git's own clean-up" lost files | It was `git lfs prune` |
| The queue swap is "five files" | Five plus about 14 that name a Redis client |
| Every tool link needs a token | Epic's own server has none |
| No word on Autodesk's own Maya server | Added to Phase 18. It is a preview since 2027.3 ([news](https://www.cgchannel.com/2026/11/autodesk-releases-maya-2027-3/), read as a search extract) |
| The shared hardening list | It had dropped five of the security items its own source lists. Restored |

**Still open**
- Autodesk's section 8.3. The live page refused us. A [2023 copy of the terms](https://www.dlt.com/sites/default/files/documents/2024-11/2023-TOU-General-Terms-Final.pdf) was read: APIs may be used to "develop applications, services, modules, or components solely for Your internal business use". The sentence about a separate developer licence is newer and was seen only in search extracts.
- Epic's "Engine Product" words, and Blender's own licence page (both refused us). They rest on `unreal.md` and `blender.md`.
- Every effort figure, and whether three lanes are realistic for one person.
