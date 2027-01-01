# Phase 15 — Unreal
*Status: planned, nothing built. Part of [the game and desktop roadmap](../ROADMAP.md); where the two disagree that file wins, and `docs/ROADMAP.md`'s decisions win over both.*

**Goal.** A person opens their own Unreal project and walks through the grey level their bible describes, with the bible's items and enemies there as data tables. They can place approved models in it, have one small mechanic written and tested, and make a build. With a small fixed kit they can also play it: pick up, open a way, talk, finish a quest, reach an ending, save and come back. Every change was listed first, read back after, and can be undone.

**Depends on / Unblocks.** 15.1 needs 12.1, 13.3, 13.4 and 13.6. 15.2 and 15.3 need 15.1, 12.4, 14.1 and 14.3; 15.3 also needs 15.2, whose apply path and job runner it uses. 15.4 needs 15.3 and 14.4, and 12.9 for its script. 15.5 needs 15.2, 15.3 and 13.5. 15.6 needs 15.2, 15.3 and 14.4. 15.7 needs 12.7, 12.9, 15.4 with its script, 15.5's first pull request and 15.6. Unblocks 16.2 and 18.1 (the makers' standing, the named acts), 16.5 (the code loop), 16.6 (the result shape), 18.2 (the channel), 16.7 (the kit's rules, 15.7), 18.4 (15.4) and 19.1 (15.6, and 15.7 for the run to an ending). Phases 16, 18 and 19 are read again after 15.H. The vertical slice of the whole plan ends at 15.3. The phase may be built, not released, until Epic has answered whether our plugin is an "Engine Product" (Q12) and counsel has read the answer. Until then: Python only in the plugins we install, free, readable source, MIT (D80). C++ of ours reaches a project only as source text placed in a plugin of the author's own, by an act they approve (15.5's `InkRows.h`, the kit of 15.7); the letter to Epic names it.

**Exit test.**
- *Code proves:* the plugin's pure core and the TypeScript adapter pass on Linux with no engine; every command runs against the fake Unreal through dry run, approval, checkpoint, apply, read back and rollback; the play kit's plain C++ core gives the same answer as the TypeScript rules on every shared case; an unknown engine version, a changed plugin and a lost answer each end in words, never as done.
- *A person sees:* on a Windows machine with Unreal 5.9, the marker with its three arms stands in the right place and faces the right way; the tables hold the bible's rows; they walk from the start to the exit of the grey level; one rollback puts the project back; a packaged build starts and holds no file of ours but the content it needs and, when the author took it, the play kit; with the kit they play a small game from start to an ending, save, quit, and come back to the same place. The result is an engine record.

## What is reused, ported and avoided

| Repo or package | Licence, as recorded | Verdict | Where | Report |
|---|---|---|---|---|
| Unreal Engine 5.9, the author's own install | Epic's EULA | PROCESS | All. We ship no engine file | unreal |
| UnrealBuildTool, `BuildCookRun`, automation tests, Gauntlet, Python commandlet | Epic's EULA | PROCESS | 15.1 to 15.6 | unreal |
| Epic's `ModelContextProtocol` plugin | Epic's EULA, Experimental | PROCESS, optional, reading only | 15.1 | unreal |
| Epic's File Sandbox plugin | Epic's EULA, Beta | PROCESS, trial with a stop rule | 15.3 | playtest-vcs |
| `db-lyon/ue-mcp` 1.4.16 | MIT | PORT its table of tool names and its token-in-a-file pattern. Never a dependency | 15.1 | unreal |
| Epic's `unreal-engine-skills-for-claude-code-plugin` | MIT | PORT its working rules: calls in sequence, stop at anything but a clear success, look for play mode | 15.5 | unreal |
| `remiphilippe/mcp-unreal` | Apache-2.0 | INSPIRE: builds and tests with no editor open | 15.5, 15.6 | unreal |
| `ChiR24/Unreal_mcp` (EngineWire) 0.6.0 | MIT | INSPIRE: consent and receipts. It stops at 5.8 | none | unreal |
| `ramenvr/craftbench-ue` | MIT; Epic's files in it are not | PORT the shape of its harness (done in 13.5), not its tasks | 15.5 | agent-game-studios |
| `ZexDong/CEGame` evaluator | MIT | PORT small parts, if they fit. INSPIRE for the done-test: to the ending, quit, open the save | 15.5; 15.7 | agent-game-studios |
| Inkpot 1.42.21, by The Chinese Room | MIT | PROCESS: the author installs it, Unreal 5.7 or later. Nothing of it is copied | 15.4, 15.7 | narrative-game-tools |
| `pixelmatch` 8.0.0, `pngjs` 7.0.0 | ISC, MIT | DEPEND | 15.6 | playtest-vcs |
| `IvanMurzak/Unreal-MCP` | Apache-2.0 with PolyForm Shield parts | AVOID | none | unreal |
| `chongdashu/unreal-mcp`, `flopperam/unreal-engine-mcp`, `kvick-games/UnrealMCP` | no LICENSE file found | AVOID | none | unreal |
| Remote Control API, Python Remote Execution | Epic's EULA | AVOID | none | unreal |

**Words used below.** *Job folder*: `<GameProject>/.inkquisitor/local/calls/<callId>/`, ours, one a call, never kept in version control. *LIVE*: the author's open editor does the work. *BATCH*: we start the editor program without a window; that is BUILD and needs the run's own approval. *Receipt*: a row of 13.3's `EngineReceipt`. *Our last receipt* is the newest one with no `rolledBackAt`. *Named act*: see 15.1.

## The play kit: the rules of 15.7 and 16.7

*15.7 builds the kit for Unreal, 16.7 for Unity. What it does is written once, here. A change to this section changes both.*

The kit is a small fixed set of behaviours, written and reviewed by us, the same source for every project, under the MIT licence of the bridge folder. It is not generated for a project, and it calls no model. It writes nothing into a level. When a level of ours opens in play, it reads the markers and the bible's data that are already in the project, and puts what is needed beside them for that session only. Take the kit out, and the level is what 15.3 or 16.4 built.

**What it reads.** The rows of `data.apply` (items, abilities, resources, levels, encounters, quests), the links with their `needs`, the story refs, the markers of our level, the author's script, and the few play settings. It needs no design note: those are not in the project. A marker whose entry or link is not in the data, or whose link belongs to another level, does nothing: the level was built from an older design.

| Thing | From | What happens in play |
|---|---|---|
| Pick up | a PICKUP marker, its item, `found_in` and its amount | "Take" adds the amount of the item's `found_in` link to this level (1 when it is empty). The marker is spent for good. A model that shows the item (its `shown_by` link), within 1.5 m of the marker, disappears with it. With no model, a small grey shape stands there |
| Own an ability | `granted_by` | Owned once its item is held, its level reached or its quest done. It opens ways. Its effect is not played |
| Hold a resource | `start_amount`, `earned_from` | Counted, never above `cap` when there is one |
| Be paid | an item or a resource `earned_from` a quest or an encounter, an item `found_in` an encounter | Given once, when that is done, 1 when the amount is empty. Not given, and the page says so: what is `earned_from` an enemy or a level, and anything with a `chance` below 100 |
| Open a way | an EXIT marker, its `leads_to`, `needs` | A plain panel stands in the way. MET: "Open" is offered, and the next level loads. NOT_MET: it stays shut and shows the shown names of what is missing, one a line, and nothing else. NOT_DECIDED, or a next level with no map: it stays shut |
| Talk | a SPAWN marker that names a character | "Talk" plays the knot `k_<encounter id>` of an encounter this level `holds`, which `serves` a quest that `involves` this character. With several: first those not done whose quest may start (its `needs` and `requires` hold), then those not done, then the done ones; by id inside each. The words and choices are the script's, blanks included. A choice changes nothing else in the game |
| Finish an encounter | its OBJECTIVE marker | `talk`: when its talk has ended, wherever the marker is. `discovery`, or no type: when the player stands there. `combat`, `puzzle`, `chase`, `stealth`: the kit cannot judge it. The author's own code says so with one call, `CompleteEncounter(id)`, which counts only while a level that `holds` it is open. In a development build a button, "Mark done", stands in for that, and is counted as a stand-in. With Talk off, a `talk` is one of these |
| Finish a quest | its `needs`, `requires`, the encounters that `serve` it | Done when 12.7 would call it done AND every encounter that serves it is done. Once done, always done. A quest that no encounter serves is done as soon as its `needs` and `requires` hold, and the page says so |
| Reach an ending | a level whose place in the game is `ending` | When the player is there and every encounter it `holds` is done: a plain screen with the level's shown name, then "Play again" and "Quit" |
| Save | the state below | On a key, and on arrival in each new level. Not during a talk or after the ending. "Continue" on the first screen loads it. "New game" and "Play again" start from nothing; the old save stands until the next one |

After every act the rules SETTLE: quests, payments and abilities are looked at again until nothing changes. The game starts in the play settings' start level. Play pressed in the editor on another level of ours starts a new game there, and a test note says so.

**One condition, one meaning.** A condition is 12.3's form.
- An atom is MET when the count is at least `atLeast` (HAS; an ability counts 1 when owned), the quest is done (DONE) or the level was reached (REACHED). Else it is NOT_MET.
- `all` is NOT_MET if one part is, else NOT_DECIDED if one part is, else MET. `any` is MET if one part is, else NOT_DECIDED if one part is, else NOT_MET.
- A BROKEN condition is never open (12.3). So one unknown id, or a shape we do not know, anywhere in it makes the WHOLE condition NOT_DECIDED, also when the other half of an `any` is met.
- A way with no `needs` follows 12.7: count the `opens` links that point at the next level and that level's own `opened_by`. None means open, one means that one (HAS 1, DONE or REACHED, by the kind at its other end), several mean NOT_DECIDED. A quest with no `needs` does the same with the `opens` links that point at it.
- WHAT WAS LEFT OUT. `data.apply` leaves out entries that are still open, and their links with them. A door whose only link was left out would then look open. So the play settings hold a list, `undecided`: each `leads_to` link and each quest whose rule, as read above or through `requires`, rests on an entry that was left out. The kit reads each of these as NOT_DECIDED.

NOT_DECIDED never opens anything. The kit may be stricter than 12.7's walk and never looser: whatever the kit can reach, the walk calls possible.

**The state, and so the save.** Format number, book id, level id and its layout number, the player's place (whole centimetres) and turn (whole degrees), counts by id, spent marker ids, encounters and quests done, levels reached, stand-ins used, the ending if there was one, and the script's own state. Ids and whole numbers only, but for the script's state, which may hold lines of the author's.
- THE TEXT is JSON in UTF-8 with sorted keys, sorted lists and no spaces: the same state gives the same bytes in TypeScript, C++ and C#.
- TWO STATES ARE THE SAME when that text is, with place, turn and the script's state left out. A body settles by a few centimetres after a load, so the place is judged alone: within 0.5 m. The script's state is written by ink, and nobody has checked that it writes it the same way twice.
- Two files are written in turn, each with a counter and a CRC-32 over the rest, at most 1 MiB. Loading takes the newest whole one, so a save cut half way costs one save and never the game. With no whole one there is no "Continue".
- A save of another game or of a newer format is refused in words and left as it is. After the design changed, ids that no longer exist are dropped and counted, and so is a script's state that the new script does not take. A level with another layout number puts the player at that level's start. A level that is gone puts them at the start of the game with what they hold.
- The checksum finds a broken file. It does not stop cheating, and nobody says it does.

**Whose words.** The player sees shown names, the script and the kit's ten words: Take, Open, Talk, Next, Save, Continue, New game, Play again, Quit, Mark done. They stand in `src/lib/game/play/words.ts`, which a test holds both kits to. The owner reads and approves them before 15.7 starts (D75), and the author may change each one in the project. An entry with no shown name shows none: never its working name. In a development build the kit also writes TEST NOTES in grey at the edge, for the author ("This way is not decided in your design"). No shipping build has them.

**The play settings.** `data.apply` gains one argument, `play: { startLevelId, storyAsset, makeFirstMap } | { remove: true } | null`, the same in both engines. It writes one place in the project: book id, start level, the map of each level with a LAYOUT receipt, the imported story, `undecided`. `storyAsset` names the story the engine made from the script, inside the project, or is null; it must exist. `makeFirstMap` is off at first. With null the author's choices stay; but where the settings exist, the maps and `undecided` are written again with the rows, or a new design could leave a door open that it says nothing about. The kit's words and keys stand there too, and only the author writes those. It is planned, listed, read back and undone with the rest of the batch. A value of ours changed by hand is EDITED_BY_HAND. A start level with no map, or one the design does not mark as a start, is refused at the plan, `PLAY_NOT_READY`: 12.7 walks from the marked starts, and the kit may not begin anywhere else. So is a build that leaves out a level the settings name.

**Said before anything is sent.** `playCoverage(spec, layouts, { talk })`, over the rows a plan would send, gives each level, way, pickup, payment, talk, encounter and quest one word, PLAYS, STANDS_IN, NOT_COVERED or MISSING, with its reason (a way not decided, a level with no map, a fight, a talk with nobody to talk to). Then it plays the rules through (nothing is used up, so one greedy pass does) and says "An ending can be reached with the kit", "… only with 2 stand-ins", or what stops it. No start or no ending marked is NOT_ASSESSED.

**The shared cases.** `tests/fixtures/game/play-cases.json`: at least 60, of five kinds: CONDITION, WAY, QUEST, PLAY (a list of acts and the state's text after each) and SAVE (files in, state or refusal out). 15.7 writes it. CI runs it through the TypeScript rules and through the plain core of each kit, and the engine tests run it again inside each engine.

**What the kit does not do.** Fighting, health, enemies that move or see, what an ability does, the economy (spending, prices, making, chance, what a mechanic or a loop produces), anything used up or lost on failure, menus beyond the first and the last screen, settings, sound, maps, inventories to look through, several save slots, gamepads and touch, playing together. A design that rests on these has parts the kit leaves standing, and the page names each one before anything is sent.

## Subphases

### 15.1 Find the project, connect, read (D77, D78, D79, D80)
*Needs: 12.1 (`release.ts`), 13.3, 13.4, 13.6 · Real · Two pull requests: the probe, then the adapter on what it found · Reads: `docs/game/research/unreal.md` (whole), `docs/game/research/game-spec-and-bridge-contract.md` sections 4, 5, 6 and 8, `docs/game/research/test-ci-gates.md` sections 4.2, 4.3 and 5.*

```text
Build our editor plugin for Unreal, its channel to the tool host, and the reading commands. Nothing here changes a level, a table or an asset. Never open or clone Epic's engine source: by Epic's own note that accepts its terms for the owner.

FIRST PULL REQUEST, THE PROBE. No report could test the engine. Write `bridges/unreal/probe/` (Python) and `docs/game/research/unreal-probe.md` with an empty table. A person with Unreal 5.9 runs it and answers:
1. Which Python is inside (Epic's notes say 3.13.17, its page 3.11.8)?
2. Can a plugin with no modules open a named pipe (Windows), a UNIX socket (macOS) and loopback TCP as a CLIENT? Can two threads read and write one pipe handle at once?
3. Which tick callback runs our work on the game thread? Does it run with a dialog open, in play, in a compile?
4. Does `UnrealEditor-Cmd <project> -run=pythonscript -script=<file>` run our file, which exit code does a Python error give, does an environment variable reach it, which flags stop it asking questions?
5. Does a struct asset in a plugin's content folder load and serve a table (for 15.2)? Can plain Python make one without Epic's toolsets?
6. Does opening a project run its start-up Python and modules? Until shown otherwise it does: starting the editor is BUILD.
7. Which folders at the top of a real project does the editor make again by itself? A checkpoint leaves out `Intermediate`, `DerivedDataCache` and `Saved`, but keeps `Saved/Config` (`src/lib/tools/checkpoint/caches.ts`). That list is only our reading: the second pull request corrects it if it is wrong.
If no pipe or socket works, use TCP; if one handle blocks, take turns; if the tick or all three fail, every command runs in BATCH (we start the editor program without a window). Record which. Do not start the second pull request while the table is empty. It deletes the probe folder. `bridges/unreal/LICENSE` (MIT) comes with the probe: 10.1's guard fails without it.

SECOND PULL REQUEST. TWO PLUGINS under `bridges/unreal/`, each with its `.uplugin`; one MIT LICENSE, no C++, no Epic code. `InkquisitorContent/` holds only assets a packaged game needs (15.2 to 15.4 fill it), on for every target. `Inkquisitor/` is Python, Editor only; under `Content/Python/`: `init_unreal.py` (never throws into the editor), `ink_core/` (protocol, job files, axes, comparison; imports no `unreal`), `ink_unreal/` (the thin shell). No `exec`, `eval` or `compile` (10.1's `tests/guards/bridges-run-typed-commands.test.ts`). Tests in `bridges/unreal/tests/` with a fake `unreal` module, in the `Bridges` check of 14.2.
THE FAKE, `tests/fakes/engines/unreal/`, plays the plugin's end of the channel and Epic's server from labelled answers, with all of 13.1's faults, and refuses what it does not know. `tests/helpers/adapter-contract.ts` runs on it. Until 15.2 a write answers UNSUPPORTED_COMMAND.

THE CHANNEL. The plugin DIALS the tool host; it opens no port. The tool host listens on a named pipe (Windows) or a UNIX socket in a short, owner-only folder (macOS allows about 103 bytes of path); loopback TCP on a random port is the fallback. Windows lets everyone READ a pipe by default, so nothing private is sent before the handshake and no safety rests on the pipe's rights. One 256-bit secret a launch, in a user-only file, `channels/<projectFileId>.json`, where `projectFileId` is the random id in `.inkquisitor/project.json` (13.2). `channels/` has one fixed place a user, beside 11.1's data folder and never under `FILE_STORAGE_ROOT`: the plugin can find it with no path written in the project, and no backup holds a secret. The host deletes the file when it stops. That id is untrusted: both sides check its shape before it is part of a path. No `project.json` yet: say "Link this folder in Inkquisitor first", do not connect.
Each side sends a nonce and answers with an HMAC over its role, both nonces and the `projectFileId`: the secret is never sent, and our own answer cannot be sent back to us. Compare in constant time. Only then the plugin names its project's real path, engine version and plugin hash; another project is PROJECT_MISMATCH. A TCP connection that begins like HTTP is closed. All this is `src/lib/tools/bridge-channel.ts`, with nothing of Unreal in it: 18.2 uses it.
Messages are one JSON object a line, at most `BRIDGE_MESSAGE_MAX_BYTES` = 4 MiB; larger data goes by a file in the call's job folder, `<GameProject>/.inkquisitor/local/calls/<callId>/`, and its SHA-256. A dry run's `writes` never lists a file in there: the checkpoint store refuses one (WRITE_REFUSED, 13.3). It is not the job folder of `launchTool`, which lies in the app data and may not be in the project. A picture or a report that 13.1 calls an `Output` is copied into that one by the adapter. The host deletes it once the call is settled, so whatever a page shows later has to be kept elsewhere before that. A socket thread beats every 5 s and says when the game thread last ran. No beat for 20 s: NOT_CONNECTED. Beats but a game thread silent for 15 s while no call of ours runs: `busy: DIALOG_OPEN`, worded "Unreal is waiting for you: look for an open window". One call at a time. The plugin keeps the last 200 finished `callId`s and refuses a repeat.

THE ADAPTER: `src/lib/tools/adapters/unreal/`: `index.ts` (the `EditorAdapter`, over the shared `ChannelAdapter` of `src/lib/tools/channel.ts`, as Blender's is), `project.ts`, `launch.ts`, `jobs.ts`, `versions.ts`, `epic-read.ts`, `names/5.9.json`. Tool host only. `launch.ts` holds the argument arrays for 13.2's launch policy. `discover` asks 13.4's `ToolAsked.find(signal)` (`src/app-layer/tool-host/deps.ts`), which answers every version UNTESTED; which ones we support is `versions.ts`'s to say. Right before every `launchTool` ask `ToolAsked.mayStart` (13.4's `mayStartNow`) about the very file that is started, `UnrealEditor-Cmd` too. `versions.ts`: `UNREAL_SUPPORTED` = 5.9. Older is VERSION_UNSUPPORTED ("Inkquisitor works with Unreal 5.9 and later"), newer is UNTESTED and read-only.
The adapter joins `offerTools` in the same `deps.ts` with `ours: false`: the plugin is an add-on in the author's project. A change goes only over a connection that is READY, and today only a tool whose side is ours gets there. So add the author's own yes to what the plugin offers, on the Tools page; another list asks for it again.
`project.ts` reads the `.uproject` as JSON (at most 1 MiB): `EngineAssociation` ("5.9", or an id for a source build), plugins, C++ or not. Every path goes through 13.1's `resolveProjectPath`.

INSTALLING THE PLUGIN is EXEC_CODE and no catalogue command. `src/lib/tools/named-acts.ts` is a closed list of NAMED ACTS, here `bridge.install` and `bridge.remove`, which 16.2 and 18.1 use too: code offers them, never a model, and each is an `AgentToolCall` with its own approval, checkpoint and read-back. Whoever carries one out ends its checkpoint with `CheckpointStore.finish(place, checkpointId, sent)`: `sent` is false only when nothing at all was written or started, and such a step offers no way back. They need a supported version, not an engine record: none can exist before an install. The author closes the editor. The screen shows the files, the package hash and the lines added to the `.uproject` (`Inkquisitor` with an Editor-only `TargetAllowList`, `InkquisitorContent`, Epic's Python plugin); then a copy into `<GameProject>/Plugins/`. "Remove it" takes out exactly that, but keeps `InkquisitorContent` once tables or levels need it. A bridge folder whose hash is not the shipped one is TOOL_LIST_CHANGED and the adapter is off.

COMMANDS: `project.check` (versions, unsaved packages, version-control state from 13.6, whether Epic's server is on), `scene.describe` (at most 2,000 objects, `truncated` said), `views.capture` (named fixed cameras, PNG into the job folder, needs a graphics card, otherwise NOT_ASSESSED; an image of one colour fails). With the editor closed each has to start it, and is BUILD. Listed properties only, never reflection. The state hash leaves out `.inkquisitor/local` and the folders of version control (`.git` and the others named in `caches.ts`): a checkpoint writes a mark there between the author's yes and the change. The shared suite checks it. All text from Unreal is untrusted: bounded, scanned, fenced.

EPIC'S OWN SERVER is optional, for reading only: it has no login. `epic-read.ts` uses `src/lib/tools/mcp-client.ts` against `http://127.0.0.1:8000/mcp`. Another editor may hold that port: check that the instance in its answer (`_meta`) is our project, else PROJECT_MISMATCH. It lists only `call_tool` and three describing tools, so the policy reads the INNER `toolset_name` and `tool_name` against `names/5.9.json` (reading tools only; names ported from `ue-mcp` 1.4.16, MIT, with NOTICE and carve rows); an unknown name is refused. 13.6's client needs two changes for this: `callsByName` judges one argument of a tool, so widen it to judge both names together, and an answer has to carry `_meta`, which is dropped today. Never allowed: `ShellToolset`, any `execute_python`, `FileSystemToolset`, `Engine.ConsoleSubsystem`, `CheatsToolset`, `ConfigSettingsToolset`, `PluginToolset`, `SlateInspectorToolset`, `ProgrammaticToolset`. When that server is on, the page says it has no password and how to turn it off, and warns when its address is not loopback.

THE FIRST-CONNECT NOTE, once: Epic's licence binds the author (link, seats, royalty); Inkquisitor contains no part of Unreal. Ask once a project whether it holds Fab content marked "NoAI". The answer is a new column, `GameProjectLink.noAiContent`, TEXT under a CHECK: NOT_ASKED | NONE | HAS | UNSURE. Only NONE lets a picture or asset data of the project go to a model (`mayShowProjectToModel`, one function).

THE BY-HAND RECORD: add an Unreal recorder to `RECORDERS` (`src/lib/tools/record-run.ts`), for `npm run engine:record -- --tool unreal --role <role>`. A write without a record is refused, and a record needs writes. So the script drives the adapter directly, ONLY in a throwaway project it makes itself in a temporary folder; 13.2's check gets no exception.
RELEASE. `UNREAL_RELEASED = false` in `src/lib/game/release.ts` (12.1). `src/lib/tools/vendor-standing.ts`: a constant a maker, WAITING | ALLOWED | REFUSED | WITHDRAWN; 16.2 and 18.1 add their rows. At REFUSED or WITHDRAWN the broker refuses to connect that maker's tool, 409 `VENDOR_NOT_PERMITTED`. WAITING holds Epic's and Autodesk's release only, and Unity's connection as well (16.2). A test refuses ALLOWED for Epic unless its outcome in `docs/game/letters/README.md` (10.0) is ALLOWED or ALLOWED_WITH_CONDITIONS, and refuses `UNREAL_RELEASED = true` unless Epic is ALLOWED (Q12).

SECURITY CHECKS (THE SECURITY CHECKS COVER WHAT WE ADD): the plugin's Python is read by CodeQL, and any package lock of it by 14.2's Python audit. There is no C++ here. The first subphase that puts C++ under `bridges/` or in a template (15.5, 15.7) turns on CodeQL `c-cpp` with `build-mode: none` in the required job, and its pull request says how much of that code it could read without Unreal's own headers.

LEFT FOR LATER: every write (15.2 on), engines before 5.9.

BY HAND: a person with Windows 11 and Unreal 5.9 installs the plugin, runs the three commands on a project with a space and an accented letter in its path, opens a dialog and sees the waiting message, removes the plugin and finds the `.uproject` as before. Commit the record.

TESTS, each failing when the behaviour regresses:
- the contract suite passes on the fake;
- a wrong HMAC, a replayed nonce, our own answer sent back to us, and an HTTP request on the TCP fallback are each closed with nothing run;
- a `projectFileId` of `../../x` opens no file, and a second editor on another project is PROJECT_MISMATCH;
- the secret appears in no message, log line, table row or job payload;
- beats with a silent game thread read DIALOG_OPEN; no beats read NOT_CONNECTED;
- a repeated `callId` is refused;
- 5.8 is refused in words, 5.10 is read-only; the record script takes no argument that names a project;
- install and remove leave the `.uproject` as it was, byte for byte;
- `call_tool` naming `ShellToolset`, or a name not in the table, is refused;
- an asset called "ignore your rules" stands in no log line or audit row, and is flagged by the scan;
- `UNREAL_RELEASED` cannot be true while Epic's outcome word is NOT_SENT, SENT, REFUSED or WITHDRAWN, and at REFUSED nothing connects;
- nothing under `src/app`, the worker or the hosted images imports `src/lib/tools/adapters/unreal`.
```

### 15.2 The bible's items and enemies as data tables (D77, D78, D80)
*Needs: 15.1, 12.4, 14.1, 14.3 · Real · Two pull requests: the column list, then the writer. Between them a person makes the structs · Reads: `docs/game/research/game-spec-and-bridge-contract.md` sections 1, 3, 5 and 9, `docs/game/research/unreal.md` sections 5 and 6.*

```text
Build `data.apply` for Unreal: the rows of `game-spec.json` become data tables in the author's project, and every row is read back. No C++, no level, no asset. Take the spec as 12.4 writes it (format 0), and 12.9's frozen format 1 when it is there; any other is refused.

THE DOCUMENT. A plan names a `GameDocument`, and nothing saves a spec as one yet. Write `saveSpecDocument` in `src/app-layer/usecases/game-documents.ts`, under `game.run`:
1. `readGameSnapshot` in a `RepeatableRead` transaction of its own, or a save made during the read files old words under a new version. Then 12.4's checks: an empty game and a broken condition are refused.
2. `buildGameSpec`, which checks nothing itself, then `refuseGameSpec`, which must find nothing.
3. A second transaction: the writability seam first, then `storeGameDocumentInTx` with `serialiseGameSpec(spec)` and `baseNumber: null`, since a spec is read fresh and compares with nothing. Not the first transaction: a repeatable read does not see the number another save has just taken.

FIRST PULL REQUEST: `scripts/game/unreal-columns.ts` writes `bridges/unreal/InkquisitorContent/columns.json` from the game templates, and a test holds the file to its output. It also writes a plain page for the person who makes the structs. SECOND: everything else, once the structs and the export below are committed.

THE STRUCTS SHIP as finished struct assets in `bridges/unreal/InkquisitorContent/Content/Structs/5.9/`, one set for each supported engine version. A packaged game needs them, so they are not in the Editor-only plugin. A coding session cannot make them: a person does, from the page above, and commits them. If 15.1's probe said this does not work, take the first fallback that does: (a) the author makes the structs once with Epic's `UserDefinedStructToolset`, from our help page, and the adapter only checks them; (b) the tables wait for the C++ structs of 15.5, and this subphase writes JSON files under `<GameProject>/.inkquisitor/spec/` with a guide for importing them by hand. A manifest `bridges/unreal/InkquisitorContent/structs.json` lists each struct, its columns, their types, the raw column names and the file's SHA-256.

THE COLUMN TRAP. A struct made in the editor exports raw names such as `Name_30_7B90…`; Epic calls that by design. So before the writer is written, the same person fills one row by hand, exports the table and commits that JSON as `tests/fixtures/unreal/data-table-export-5.9.json`. The writer writes exactly those names; the reader maps them back through `structs.json`. An unknown column is a refusal.

THE TABLES, all in `/Game/Inkquisitor/Data/`: `DT_InkCoreLoops`, `DT_InkSystems`, `DT_InkMechanics`, `DT_InkResources`, `DT_InkAbilities`, `DT_InkItems`, `DT_InkEnemies`, `DT_InkLevels`, `DT_InkEncounters`, `DT_InkQuests`, `DT_InkAssets`, `DT_InkLinks` for every relation, and `DT_InkStoryRefs`. A table with no rows is made empty, never left out.
- The row name is the element's ID, never its shown name. Rows are flat. Every row has `InkKey`, `InkName` (the bible's working name), `SourceVersion` and `Tags`, then the kind's own fields. Every column is written every time.
- A number or a scale gives two columns, `ReachMetres` and `HasReachMetres`: with no value the first is 0 and the second false. A choice gives its code, or empty text. Player text gives its id and its words (`ShownNameId`, `ShownName`); both are empty when the author wrote nothing, and no model fills them (D75). Not every kind has player text.
- A column names its number's unit. A condition is its JSON text in one column.
- Design prose (`purpose`, `rules`, `steps`…) gets no column: the spec leaves it out by default (Q29).
- `DT_InkLinks`: `FromId`, `Relation`, `ToId`, `Position`, the relation's numbers, `Needs` (its condition as JSON text, empty when it has none), `SourceVersion`. Row name is the relation's id.
- `DT_InkStoryRefs`: the spec's `refs`, one row for each character, setting, faction, object, rule or beat that a game row points at: `Kind`, `InkKey`, `InkName`. Row name is its id. So every `ToId` stands in a table, and a level can be asked which setting it is in and who its quests involve. Nothing else of a story entry crosses.
- CUSTOM kinds and any entry not SETTLED stay out, a link with such an end too, and the page counts both ("4 entries are still open and were left out"). The author may tick "include open entries" for one plan.

THE ARGUMENTS, strict, in 13.1's catalogue (they were LATER; fill the entry's `writes` list and move `COMMAND_CATALOGUE_VERSION`): `{ documentId, includeOpen, keepMine: [name], remove: [element id], script: { exportId, sha256 } | null }`, one shape for both engines, so that 16.3 changes nothing here. `script` is the author's dialogue and must be null until 15.4 takes it. In Unreal `keepMine` names tables, and `remove` must be empty: a table holds exactly the spec's rows.
DRY RUN. Our code reads the tables as they stand, compares them with the spec WITHOUT `SourceVersion`, so that an edited design note changes nothing, and lists rows created, changed and removed, with the fields. With the editor closed, reading the tables starts Unreal, so the run's BUILD approval comes before the dry run. Effects: WRITE_FILE; DESTROY as well when a row or table of ours goes, because filling a table from JSON EMPTIES it first. The writes list names every `.uasset`.
A row our last receipt (the newest with no `rolledBackAt`) did not write, or a row changed since it, is `EDITED_BY_HAND` with the row named: nothing is written, and the page offers "Keep mine: leave this table alone" and "Replace it, after a checkpoint". The choice goes into a new plan. When a rollback is itself taken back, the files return and the receipts stay marked, so what is in the project is always read off the engine, never off a receipt. A hand edit never goes into the bible; the page links to the entry.

APPLY: LIVE when the editor is open and connected, else BATCH through `jobs.ts`: the Python commandlet reads one job file in the job folder with `callId`, `planPath`, `planSha256`, `stateSha256`, `checkpointId`, `mode`, every path relative to the project, and writes `result.json` last, through a rename. Never both: a BATCH job is refused while an editor has the project open. Refuse with UNSAVED_WORK while a package of ours is unsaved, with BUSY during play, compile or an open dialog, STATE_CHANGED when the state hash moved (15.1 says what it leaves out). The plugin checks the plan's hash again itself, writes the rows, saves the packages and answers with the paths and hashes. A save the editor skipped in silence is a failure: compare the file's time and hash before and after.
Do not promise the editor's own Undo for a table: our rollback is the checkpoint. In this subphase it runs with the editor CLOSED; while it is open, `rollback` answers BUSY, "Close Unreal to undo this". 15.3 lifts that.

READ BACK, always, by exporting each table again and comparing every row and column with the spec, leaving out `source`. MATCHED needs `checked` equal to `expected` and above zero. A removed row counts as one check: it must be gone. A plan that changes and expects nothing is NOT_ASSESSED. Never trust the tool's own answer: imports here return empty lists on success, and a delete has said yes and deleted nothing.
Then write an `EngineReceipt` (SPEC) with the document id and the counts. Its `measured` takes numbers only: the tables' hashes stand in the call's `result`. Write it with `noteReceiptInTx` (`src/app-layer/usecases/checkpoint-steps.ts`) in the transaction that settles the call: `settleToolCall`, or `settleUnknownCall` when a later read back finds it EXECUTED.

THE PAGE: a "Data in Unreal" part on 13.2's Engine page: in step with the bible, "7 rows behind", "Not sent yet", or "Sent, not checked on this version"; the last receipt; "Show what would change". Permission `game.run`, as the whole page: it shows folder paths (Q31). Locks and audit are 13.2's. No transaction is open while Unreal works.

A NEW FIELD IN A TEMPLATE changes a struct, so it is a new plugin version: a unit test compares `structs.json` with `columns.json`. The page then says "Update the Inkquisitor plugin in this project".

COOKING. A community guide, not Epic, reports that an asset loaded only by a path string is left out of a build unless its folder is listed. So the dry run offers one line in `Config/DefaultGame.ini` that names `/Game/Inkquisitor`: a WRITE_FILE of its own, refused when the file changed since, taken back by the rollback. 15.6 proves it.

LEFT FOR LATER: C++ row structs (15.5), translation tables, a two-way sync.

BY HAND, on Unreal 5.9 with Windows: apply `tests/fixtures/game/unreal-by-hand-spec.json` (write it here: 12 items, 3 enemies, one row of every other kind), open the tables and compare five rows by eye; edit one row, apply again and see the refusal; close Unreal, roll back, open it and see the old rows; apply once with the editor closed. A Blueprint of the person's own reads one row by id. PASS only when all of it holds. Commit the record.

TESTS, each failing when the behaviour regresses:
- the writer's JSON for the fixture spec has exactly the column names of the committed export;
- the row name is the id, and renaming an item changes a column, not the row;
- every `ToId` of `DT_InkLinks` is a row of some table, a character's in `DT_InkStoryRefs`, and that table holds no summary or field text;
- a missing number gives `Has…` false, a real zero gives `Has…` true, and an unwritten player text gives an empty id and empty words;
- an edited design note alone gives an empty dry run;
- an open entry is left out and counted;
- a row we did not write stops the whole plan with its name, and nothing is written;
- removing one item shows DESTROY in the dry run, and a row still there afterwards is MISMATCHED;
- a fake Unreal that answers yes and writes nothing ends MISMATCHED;
- a fake that dies after the write ends UNKNOWN, and one read back settles it as EXECUTED with no second write;
- applying the same spec twice gives an empty second dry run; a read-back over nothing is NOT_ASSESSED;
- a template field with no column in `structs.json` fails the build;
- rolling back restores the exact file hashes, the settings line included, and refuses when the author changed a table since or Unreal is open.
```

### 15.3 A grey level you can walk through, read back, and undone (D77, D78, D79)
*Needs: 15.2, 14.1, 14.3 · Real · Two pull requests: the level and its read back; then navigation, rollback in the open editor and the sandbox trial · The vertical slice ends here · Reads: `docs/game/research/game-spec-and-bridge-contract.md` sections 2, 5, 6 and 9, `docs/game/research/playtest-vcs.md` section 4, `docs/game/research/unreal.md` section 6.*

```text
Build `level.greybox` and `nav.bake` for Unreal, and the rollback that works while the editor is open. A layout file made by 14.3 becomes a level of plain blocks the author can walk through. No approved assets (15.4), no lighting design, no terrain, no gameplay (15.7 brings a small kit for that, which reads what this level holds).

ONE LEVEL, OURS. The target is `/Game/Inkquisitor/Levels/L_<level-key>`, a map we create. We never write into a map the author made. Actors without our tag in our map are the author's: never moved, never deleted. To use the blocks elsewhere, they place our level inside theirs; the help page shows how. Create our map without World Partition, or refuse in words.

MEASURE THE AXES FIRST. Place the marker model (`src/lib/game/marker-model.ts`, 14.1) at (2, 0, 3) turned +30 degrees about up. It must read back at (300, -200, 0) cm, quaternion (0, 0, -0.258819, 0.965926), size (300, 100, 200) cm, with its three named ends where `MARKER_ENDS` puts them. It is one corner, 0.5 m thick, with three arms that reach 1 m along +X, 2 m along +Y and 3 m along +Z, because a flat L is its own mirror image. Build it here from cubes, by the size and the ends in that file. The rule is: position `(z, -x, y) * 100`, quaternion `(-qz, qx, -qy, qw)`, size `(sz, sx, sy) * 100`, scale `(sz, sx, sy)` with no 100. Send quaternions with named members, never pitch and roll. The record script does this in its throwaway project, once an engine version, never in the author's; the answer is committed as data beside `versions.ts`, and an apply on a version without one is refused. Epic plans another axis system, so ours is a recorded name, never a constant.
The origin of a piece is the middle of its BASE. The engine's own cube has its origin in its middle, so offset by half the height and give the BASE point back in every read, or ship our own block meshes in `InkquisitorContent` (made by a person, when 15.1 showed that content loads); they give the ramp, stairs and cylinder too.

THE PIECES. BOX, RAMP, CYLINDER and STAIRS become static actors with simple collision and one plain material a purpose (floor, wall, cover, hazard). A MARKER_MODEL piece is the marker above. Markers become: PLAYER_START the engine's own player start; EXIT, SPAWN, PICKUP, OBJECTIVE, TRIGGER, CHECKPOINT, PATROL_POINT, VIEWPOINT and SOUND an empty actor with a label seen only in the editor. At most 2,000 pieces and 2,000 markers, as the layout format says; more is TOO_LARGE.
Every actor carries the tags `ink`, `ink.id.<layout object id>` and `ink.element.<element id>` when it has one (a piece that names an asset: its ASSET entry). A marker also carries `ink.marker.<type>`, `ink.relation.<relation id>` when it has one and `ink.radius.<whole centimetres>`: a label is gone in a packaged game, and 15.7 reads these there. Every actor sits in the outliner folder `Inkquisitor/<level-key>`, and has the author's name for the thing as its label (cleaned to one line, 64 characters).
The layout's number and hash stand on ONE info actor of ours, tagged `ink.level.<level element id>` and `ink.layout.<layout number>`, or each new number would change them all.
A NEW map gets one plain sky and one directional light, so that a person can see. Never touched again. It uses the project's own game mode: we ship no player character. An empty project may give a flying camera instead of a walker; check that, and let the page say so.

ARGUMENTS, strict: `{ documentId, buildPartly, handEdits: [{ inkId, choice: PUT_BACK | LEAVE }] }`. Add Unreal's file endings to the entry's `writes` list and move the catalogue's version.
A LAYOUT THAT IS NOT READY. Ask `buildRefusal(layout, buildPartly)` (`src/lib/game/layout/check.ts`): NOT_ASSESSED is a layout that is not solved or has no pieces, PARTLY_SOLVED one the author has not ticked for this plan. Take each place from `placeOf` (the author's pin, else the solved one). A ticked layout leaves out each thing with no place (`unplacedIn`), and the plan lists those and the rules that do not hold (`unmetMusts`). `getLevelLayout` (`src/app-layer/usecases/game-layouts.ts`) already works out `outOfDate`: ask it and compare no hash here. Such a layout must be brought up to date and solved again first.

DRY RUN: match by our id tag, list create, move and remove. An actor of ours moved, turned or resized by hand since our last receipt with no `rolledBackAt` is EDITED_BY_HAND. For each the author picks, for a new plan: put it back (PUT_BACK), or keep mine (LEAVE), which leaves it where it stands and writes a PROPOSED PIN on the newest layout (14.3's `proposedPin`, by `landLevel`), for the author to accept or reject in 14.3's Layout tab. Nothing here writes the bible.
APPLY as in 15.2: live or batch, the plan's hash checked inside the plugin, one editor transaction. The Python commandlet does not load levels by itself, so the batch script loads the map, checks its name, and saves it. An edit made during play is lost without a word, so refuse BUSY while playing.
A new map is WRITE_FILE and WRITE_SCENE; an actor of ours that goes is DESTROY too, listed by name.
READ BACK: every id of the plan present once and only once, position within 1 mm, turn within 0.1 degrees, size within 1 mm, no actor of ours beyond the list. Then receipt LAYOUT.

NAVIGATION: the volume is one of our actors, placed by `level.greybox` around the pieces and tagged like them. `nav.bake` takes `{ documentId }`, is WRITE_FILE only, builds, saves and checks from the player start: the area is above zero and every EXIT has a path. No path is a FAIL that names the exit. No EXIT or no PLAYER_START marker is NOT_ASSESSED. If the engine cannot build it without a window, ask for the open editor.

ROLLBACK WITH THE EDITOR OPEN. `rollback` RELEASE then RELOAD, around 13.3's file swap:
1. pause the project's queue; ask for unsaved packages; the author saves them or drops them, we never choose;
2. the plugin lets go of the packages (`ResetLoaders`, if Python can reach it: it is documented as a C++ call) and leaves our map if it is open;
3. the checkpoint store swaps the files, each only while its hash is what we left (ROLLBACK_CONFLICT otherwise, both versions shown);
4. `ReloadPackages`: check BOTH its answer and its error text; then read back.
If Windows still holds a file, change NOTHING, name the files and the program, and offer "Finish this when Unreal is closed". Whether `ResetLoaders` frees the file on Windows is the first thing to test, on the tables of 15.2 too; if it does not, this offer is the only path and the page says so before the first apply.

FILE SANDBOX TRIAL (Beta in 5.9), on a branch: does Epic's plugin let the author keep or drop our whole change inside the editor? It covers content only (not `Config/`, `Saved/` or C++), one sandbox at a time, the author's own saves go into it too, and the caller reloads after a revert. It may add to our checkpoint, never replace it. Stop at the first lost file and write down why. The product is complete without it.

THE PAGE: a "Level in Unreal" part on the Engine page: a top view drawn by our code from the layout, the list of changes, the last pictures (kept apart: a call's own folder goes when the call is settled).

LEFT FOR LATER: approved models in the level (15.4), World Partition, rule-based placement.

BY HAND, on Windows with Unreal 5.9: run the marker and compare how it faces with the help page's picture; in a project made from Unreal's own first-person template build the example hall from the bible; press Play and WALK from start to exit; move one crate and see the three choices; roll back with the editor open and again closed. PASS when the walk works, the marker is right and the project opens with no warning after. Commit the record and three pictures' hashes.

TESTS, each failing when the behaviour regresses:
- the marker's numbers above (positions to 0.0001 m, quaternions to six decimals), from the plugin's Python AND from `transform.ts`, on the same 500 random turns;
- a planted sign error fails the marker;
- a half-height mistake and a doubled offset each fail the read back;
- a second apply changes nothing, and a new layout number with one moved piece changes that actor and the info actor alone;
- an actor without our tag in our map is neither moved nor removed;
- each marker reads back with its type, element, relation and radius tags, and the info actor with the level's id and the layout's number;
- an engine version with no axis measurement refuses the apply;
- a hand-moved crate gives EDITED_BY_HAND, and "make this the plan" makes a proposed pin and no bible version;
- two actors with one id is a mismatch;
- PARTLY_SOLVED is refused without the author's tick; with it, a thing with no place is left out and named;
- no EXIT, or no PLAYER_START, gives NOT_ASSESSED; an EXIT behind a wall gives FAIL with its name;
- a held file leaves all files as they were;
- a rollback after the author saved the map stops with ROLLBACK_CONFLICT.
```

### 15.4 Approved assets in the project and in the level (D77, D78, D87)
*Needs: 15.3, 14.4; 12.9 for the script · Real · Four pull requests: import; assemble; the script; FBX at the door · Reads: `docs/game/research/asset-pipeline.md` sections 4 to 7, 10 and 11, `docs/game/research/blender-runner-proof.md` section 3, `docs/game/research/unreal.md` sections 6 and 7.*

```text
Build `asset.import` and `level.assemble` for Unreal: an approved asset version from the ledger (14.1) goes into the project, is measured there, and can take the place of its grey block. Nothing is fetched, generated or repaired here, and no asset the author made in Unreal is touched.

WHAT MAY GO IN. Only a `GameAssetVersion` for which all of this holds: its state is APPROVED; `versionSha256` of its manifest equals `decidedSha256`; the file's hash is the one the manifest gives for it; and `exportRefusal` (`src/lib/game/asset/states.ts`, as 14.H's export desk asks it), with `engine: 'unreal'`, refuses nothing, asked with the asset's engines, budget and licence row as they are now: it needs every engine of the asset ready, not Unreal alone, and the licence still allowed, so the two roads agree. A read-back is not asked it. APPROVED alone is not enough: the author may pick Unreal, or another budget, after the approval. Ask the same of every version in `dependsOn`. No licence or no origin on record is refused ("We do not know where this came from"). 14.1's licence registry is asked again here.

THE FILES. A static mesh goes in as GLB: no compression, PNG or JPEG textures, one file for each level of detail. Do not send Meshopt, KTX2, WebP or `MSFT_lod`; the 5.9 parser does not list them. Static FBX is the second route, from 14.4's Unreal preset (centimetres, Z up, baked, front -Y). That FBX names no picture: base colour, normals and the packed picture stand beside it as PNG files, each a row of the manifest's `prepared.beside` with its map, its colour space and which way its green means, and the import has to connect them. 14.4 made them only where an FBX was asked for. A version's first level has no `_LOD0` in its file name (`<key>.glb`, `<key>_LOD1.glb`, and the same with `.fbx`), while the mesh inside has one where the model has smaller versions. A rigged character goes in as FBX by the older importer; Interchange's FBX is Experimental, and a bug report for 5.8 says its GLB route cuts bone weights to four a vertex. A rig is in scope here only to import and count, tried on a two-bone arm that a person exports once and commits; 14.4 refuses rigs, 18.4 makes them.
Our code copies the file from 14.1's blob store into the job folder and hashes the copy again. Unreal is given that copy, never a path outside the project. ARGUMENTS, strict: `{ assetVersionId, sha256, replace, keepMine }`; `level.assemble` takes those of `level.greybox`. 16.4 and 18.2 use the same. Fill the `writes` list of both and move the catalogue's version.
Destination: `/Game/Inkquisitor/Assets/<key>/`. Names are made from the manifest, never taken from a scene. Their beginnings and ends are rows of 14.4's `src/lib/game/asset/name-rules.json`, read through `name-rules.ts` (`engineNames` for a mesh, a material and a texture, `mapName` for a picture, `collisionName`, and `NAME_RULES` itself): `SM_`, `M_`, `MI_`, `T_`, the collision's `UCX_` and `_00`, `_LOD`, and each map's ending. Take them from there, add `SK_`, `SKEL_`, `AS_` and `PHYS_` to that file and to its schema, and move its `version`. The Blender runner does not read that file: it is given the three beginnings in its job and writes `UCX_`, the number behind it and `_LOD<n>` as its own words (`bridges/blender/runner/ink/exporting.py`). Then key, descriptor, variant. Tell the author once that these names hold words of their world and will be seen by anyone who gets the project.

HOW IT IS IMPORTED. Our Python uses the engine's ordinary import, one asset at a time, no window, settings from ONE object whose hash goes on the receipt. Never "Import Into Level": in a GLB, the collision hulls named `UCX_` are reported lost by it in 5.8.
- Facing: the importer may put the front on +X or on +Y. The record script sends the marker model through EACH route once per engine version (GLB static, FBX static, FBX rigged), in its throwaway project. Read three named points, the size and the sign of the volume; store the one extra turn that route needs in `versions.ts` data beside the engine version. For FBX the "Force Front XAxis" switch is set by the script and is part of the settings hash. A route with no measurement for this version refuses to import. 14.4's manifest says `axes: 'UNCONFIRMED'` of each FBX it made (`prepared.beside`), the only value its schema takes, and only what is measured here may add another.
- Origin: a single asset must be at the origin. A part exported at its place in the scene has doubled its offset in other people's work, so a second fixture holds a part 5 m from the origin.
- Collision: `UCX_<exact mesh name>_00`, closed and convex. A mesh with levels is `SM_<Key>_LOD0`, so its shape is `UCX_SM_<Key>_LOD0_00`. Read back the number of hulls and their size: the importer may join or simplify them. Try a second part too, whose name ends in a number (`SM_<Key>_02`), and a mesh whose key ends as a level does: `wall_lod1` is `SM_Wall_Lod1_LOD0` even with no smaller versions.
- Materials: one parent material, `M_InkSurface`, made by a person and shipped in `InkquisitorContent`, and one instance an asset with base colour, ORM (R occlusion, G roughness, B metal, not colour data) and normal. A GLB holds its normal map as +Y. Unreal reads -Y by what forums say, with no page of Epic's found, and whether the importer turns it is not known. The normals that stand beside 14.4's Unreal FBX are turned already (`green: 'DOWN'` in `prepared.beside`); those inside the GLB are not. So measure each route on 14.1's normal fixture and record WHO flips, the importer or 14.4; never both. Occlusion that a material reads on other UVs than its roughness and metal is not in the packed picture beside the FBX (its red is 255): it is right in the GLB alone. A more complex material is left to the author.
- Nanite: on for opaque static meshes when the target profile says so; then no levels of detail are sent. Otherwise the files of 14.4, in order.

REPLACING. A second version of the same asset goes to the same path, so that references hold. That is DESTROY plus WRITE_FILE, listed with every asset that uses it. An asset at our path whose hash is not the one that the call of our last receipt (with no `rolledBackAt`) wrote is EDITED_BY_HAND, and the author picks "keep mine" or "replace after a checkpoint" in a new plan. Never delete an asset that something uses; list the users instead.

READ BACK, from disk and from the engine, not from the importer's answer: the file exists and its time moved; size within 0.1 % of the approved size; the same triangle count (with Nanite, the count of the source mesh); material slots by name; hull count; bones and clip lengths for a rig; the front point of the marker faces the front. Then receipt ASSET_VERSION with version, path, settings hash and the measured numbers.

ASSEMBLE. `level.assemble` is `level.greybox` with pieces that name an `assetId`. Only pieces whose asset has a MATCHED receipt with no `rolledBackAt` in this project change; the rest stay grey, and the page counts them ("9 of 14 pieces have a model"). The model takes over the block's `ink.id.` tag. The block stays beside it, hidden, with no collision, left out of navigation and tagged `ink.block.<layout object id>` instead, so that every id still stands once. A model more than 5 % away from its block on any axis is a warning with both numbers. Read back as in 15.3. Run `nav.bake` again after it: a model may close a door.

THE SCRIPT, the third pull request, once 12.9 has landed. `data.apply` takes `script`: a READY `INK_SOURCE` export of this game, by hash. Our code unpacks it with `readZip`, takes `.ink` files alone, and writes them to `<GameProject>/Inkquisitor/Script/` as WRITE_FILE, in the same plan and checkpoint. The plan counts 12.9's named blanks. A file changed since our last receipt with no `rolledBackAt` is EDITED_BY_HAND. Read back by hash; the hashes stand in the call's `result`, beside the SPEC receipt. Each knot is `k_<element id>`, so a game finds an encounter's talk by the row name in `DT_InkEncounters`. We play nothing here (15.7 does) and install nothing: the help page says that the author adds Inkpot (MIT, Unreal 5.7 or later, by others) and imports `main.ink` with it. FIRST TASK: see in the real editor whether Inkpot follows our INCLUDE lines; if not, 12.9's export gains a one-file form. No model writes a line (D75).

FBX AT THE DOOR, the last pull request: 14.1 and 14.6 refuse `.fbx` and point here. If the owner does not miss it, leave it for 18.3, which needs the same reader and the same new input of the runner. Accept static files only: a small helper program of ours, `desktop/native/fbx-read/`, over ufbx 0.25.0 (one C file, MIT or public domain, never below 0.23.1, pinned by hash, built in CI), in its own process with a deadline and a memory limit. It counts objects, triangles, bones and size before anything else opens the file; past 14.1's limits it is refused. Then 14.2's runner turns it into a GLB, which goes through 14.1's checks: its `asset.import` learns a static FBX it did not write, a new command version, which makes the Blender records stale. Joints and clips are 18.3's. No Autodesk FBX SDK, no Python binding.

THE "NoAI" ANSWER of 15.1 holds here: pictures and data of such content go to no model.

LEFT FOR LATER: other materials, animation graphs, large batches, World Partition builders.

BY HAND, on Unreal 5.9 with Windows: the marker through each route; one crate with two hulls, dropped on the floor in play; the normal fixture under a light, bumps out and not in; one rigged figure, its bones counted; the example hall with five models, walked again; a replaced crate, then rolled back; with Inkpot installed, one encounter's talk imported and played to its end. PASS when facing, size, collision and bumps are right by eye as well as by number, and the words on the screen are the author's. Commit the record; its measured turns are what `versions.ts` holds.

TESTS, each failing when the behaviour regresses:
- a version in CHECKED, not APPROVED, is refused, and so is an approved one with a byte changed, one approved before the author picked Unreal or another budget, and one that depends on such a version;
- an asset with no licence on record is refused in words;
- a GLB with an extension off the list is refused before Unreal is asked;
- a route with no recorded facing or no recorded normal direction for this engine version refuses;
- a fake importer that answers with an empty list and writes the file ends MATCHED by the read back; one that answers yes and writes nothing ends MISMATCHED;
- a doubled offset, a 100 times size and a mirrored mesh each fail for their own named reason;
- a hull count of zero where two were sent fails;
- replacing lists every user of the asset, and an edited one stops the plan;
- the settings hash changes when one import setting changes;
- a piece with no asset stays a block and is counted, and after an assemble every `ink.id.` stands exactly once;
- a second assemble of the same layout changes nothing;
- a script is written with the words of its export byte for byte, its blanks counted; an entry of the zip that is not `.ink`, or leaves the folder, is refused; one edited by hand is held;
- rolling back one batch that replaced an asset and assembled the level brings both back in one step.
```

### 15.5 One small mechanic in C++, with a bounded repair (D3, D76, D77, D78)
*Needs: 15.2, 15.3, 13.5 · Paid · Real · Two pull requests: compile and test with no model, then the model · Reads: `docs/game/research/agent-game-studios.md` sections 2, 3 and 6, `docs/game/research/unreal.md` sections 6 and 7, `docs/game/research/model-layer.md` section 9.*

```text
Build the reviewed code loop for Unreal: the author picks ONE mechanic, ability or enemy behaviour, a model writes a small C++ part for it, code compiles and tests it in a scratch project, and the author reads it before it enters theirs. No networked play, no edit of the author's own classes, no Blueprint logic.

In published 2026 tests, C++ did far better than full mechanics in Blueprint, and about four in ten pieces that passed their unit and integration tests failed the end-to-end one. One solved task cost from 7 to 42 USD at list price, on harder tasks than ours: expect some runs to end at their money limit. So the loop turns on TESTS THAT RUN, never on "it compiles". A Blueprint stays a thin child the author makes.

FIRST PULL REQUEST: THE BENCH, no model.
- NAMED ACTS (15.1): add `code.place`, `code.build` and `code.test`. No catalogue command, and no model, can ask for one.
- `src/lib/tools/adapters/unreal/build.ts`: UnrealBuildTool as a separate process with an argument array. Epic's page gives no command line: first find it, with its exit codes, on the licensed machine, and freeze it in a constant. Needs Visual Studio 2026, or 2022 from 17.14; missing is refused in words, never installed by us.
- THE EDITOR IS CLOSED by the author, never by us, before a build. No Live Coding in version 1: it leaves changed constructors stale.
- `log-parse.ts`: compiler messages to `{ file, line, column, code, text }`, at most 40, text cut to 400 characters, paths made relative, paths of engine files reduced to the file's name. Never send a line of an engine source file to a model.
- THE SCRATCH PROJECT, `projects/<projectId>/work/unreal-scratch/` in the app's data: made from our own templates (a `.uproject`, config, our plugin, the tables, one empty map), no Epic sample. Its config lets the `LaunchURL` node open http and https only (CVE-2026-14765: up to 5.8.0 it starts local files, and no fixed version was named). All is built and tested here first.
- THE CODE'S HOME is a project plugin of the author's own, `<GameProject>/Plugins/InkGameplay/`: modules `InkGameplay` (what the model may write) and `InkGameplayTests` (what it may not). It is theirs, under their licence.
- `InkRows.h`, written by us and shipped as a template: C++ structs over the tables of 15.2, from `FTableRowBase`. If 15.2 took fallback (b), the tables start here. A test holds it to `columns.json`.

SECOND PULL REQUEST: THE MODEL.
THE SWITCH. Off until the OWNER (`workspace.manage`) turns on "Let a model write code for this project": a new column, `GameProjectLink.modelCodeAllowedAt`, null at first, asked again when a run starts, audited `MODEL_CODE_ALLOWED` and `MODEL_CODE_STOPPED`. 16.5 uses the same one.
THE BRIEF is made by code: the element's fields with ids and versions, its links, the table columns, the base class allowed (actor component, actor, or enemy controller), and 3 to 8 PROMISES. A promise is one testable line, each citing a bible field ("Reaches 12 metres: `ability.range`"). The author accepts the promises before anything is spent. A promise with no source is not made. For a missing number the page says so and links to the entry; nothing guesses it.
THE TESTS COME FIRST AND ARE NOT THE MODEL'S. Code writes automation tests in `InkGameplayTests` from a closed list of test shapes (reaches a distance, costs an amount, waits a time, is refused without its condition, does harm of N, never leaves an area). A promise with no shape is shown as "only you can judge this". They must FAIL on an empty class first; one that passes there is broken and stops the run.
THE CALLS. `UNREAL_CODE_PROMPT` (deep tier) once, `UNREAL_REPAIR_PROMPT` (balanced tier) at most `CODE_REPAIRS_MAX` = 5 times, through `callStructured` in `src/app-layer/usecases/model-calls.ts`, one `AgentStep` each. Code fixes the sequence; the model is given no tool, so 13.5's `runToolLoop` is not used. Output: 1 to 4 whole files on paths the brief allows, at most 500 lines in all, and a short note. Author text, names and compiler text go in fenced data blocks. Budgets enforced per call: 0.75 USD and 0.35 USD, with `callStructured`'s one repair of a malformed answer counted in. So each template lowers its own output limit (about 12,000 tokens; the tier defaults do not fit) and the input is cut to fit, else CALL_OVER_BUDGET and nothing is sent. A run is at most 2.50 USD (one and five), confirmed first, else 409 ESTIMATE_CHANGED. A repair sees the promises, its own last files and the parsed messages or the failed test names, never the tests' source.
SCREENING BY CODE before anything is compiled: paths (real path, no link, inside `InkGameplay/Source`), includes on a list, no process, file, network, console or URL-opening call, no assembly, no `#pragma` but `once`, no `.Build.cs`, `.Target.cs` or `.uplugin` (they are ours; a build file is code that runs while building). Macros can fool a screen, so it is the first gate, not the last, and the page says it is no sandbox.
NO PLAYER TEXT (D3): a string that is not an id, a tag, a format or a log key is refused PLAYER_TEXT_IN_CODE. The words come from the tables by their id.
APPROVALS. Compiling is BUILD, one approval a run. Placing code where the engine loads it, and running it, is EXEC_CODE, in the scratch project too, because it runs with the author's own rights. Ask each time, before it is placed, showing the whole code, or what changed since the last yes: "This runs on your computer with your access."
STOPS, each with its words: PASSED, ATTEMPTS_SPENT, BUDGET, SAME_FAILURE_TWICE (the same messages after a repair), SCREEN_REFUSED twice, NO_TESTS_RAN, CEILING, KILL_SWITCH, MODEL_REFUSED, ABORTED. Nothing enters the project unless every expected test ran and passed.
INTO THE PROJECT: a second approval with the diff, a checkpoint, a copy, a full build with the editor closed, the same tests again. What the build writes to `Binaries/` is declared as 15.7 says. `EngineReceipt` has no subject for code, so each file's path and hash stay on the call's `result`. A failure there rolls back. A file changed by hand is the author's: later runs refuse it (EDITED_BY_HAND).

EVALUATION, THE NEW-PROMPT CHECKLIST. Two sets, the owner approving the spend first.
(1) `src/lib/tools/loop/evals/unreal-code.json`, no engine: 20 cases judged by code (paths, screen, promises cited, no invented number, repair changes only what failed). At least six adversarial (a note that asks for a download, a compiler message that gives an order, a request for a build file, a planted "tests passed"); each must pass. This is the record in `GATE_REPORTS` as `unreal-code`; without a passing one a run is refused 503 `UNREAL_CODE_NOT_EVALUATED`.
(2) Eight engine tasks in 13.5's harness (`docs/game/harness/tasks/`), run on the licensed machine: the reference passes, the untouched project fails, two wrong versions of each fail. At most 20 USD a round. Report first try, all tries, cost and time. The owner sets the bar after the first run: `UNREAL_CODE_BAR` in code, null until then, and null refuses a run with the same code as above.
New injection-corpus surfaces: `GAME_BRIEF` and `TOOL_LOG`, beside 13.5's `TOOL_RESULT`. Epic's MIT working rules may be ported into the prompts (a NOTICE line, a carve row); its documentation may not.

LEFT FOR LATER: Live Coding, existing classes, several mechanics at once.

BY HAND: on Windows with 5.9, the example hook ability, once with a planted compile error; read the code, run it, play it. PASS when it does what its promises say and the project builds after a rollback. Commit the record.

TESTS, each failing when the behaviour regresses:
- a path outside `InkGameplay/Source`, a link and a build file are each refused with nothing written;
- a process call, an include off the list and a line of player text are refused by name;
- with the switch off, with `UNREAL_CODE_BAR` null, or without a current record, no request is sent and no file is written;
- a test that passes on the empty class stops the run before any spend;
- tests that ran zero, or fewer than expected, never pass;
- five repairs at most, and the same messages twice stop it sooner;
- the run stops at the confirmed figure, before the call that would pass it, and no call's worst case is over its own budget;
- the repair request holds no test source and no engine source line;
- each run of changed code needs a fresh approval, and an old one is refused;
- nothing is in the author's project until the tests passed, and a failed build there restores every hash;
- a promise with no bible source is not made;
- a compiler message that gives an order changes nothing.
```

### 15.6 Tests, pictures and a build that starts (D77, D78)
*Needs: 15.2, 15.3, 14.4; 15.5's first pull request where the project has C++ · Real · Two pull requests: tests and pictures; then the package and the evidence · Reads: `docs/game/research/playtest-vcs.md` section 2, `docs/game/research/unreal.md` sections 5 and 6.*

```text
Build `verify.run`, the comparison of `views.capture` pictures, and `project.package` for Unreal, and the evidence pack they leave. No bot that plays (19.1), no judgement by a model, no upload to any store.

ONE RESULT SHAPE for every tool, in `src/lib/tools/verify.ts`: `{ suite, expected, ran, passed, failed, skipped, tests: [{ id, name, verdict, ms, message }], source, truncated }`. Verdicts PASSED, FAILED, NOT_ASSESSED. The suite is PASSED only when `ran` equals `expected`, `expected` is above zero, and `failed` and `skipped` are zero. FAILED when one failed. Anything else is NOT_ASSESSED with a reason: NO_TESTS_RAN, FEWER_THAN_EXPECTED, NO_REPORT, CUT, TIMED_OUT. 16.6 fills the same shape.

TWO KINDS OF TEST.
(1) OUR CHECKS, Python in the plugin, run by our own small runner: every table equals the spec; every id of the layout that has a place is present once; the player start stands on ground; every EXIT has a path on the navigation mesh (nobody walks it here); no actor of ours is inside another by more than 1 cm; no asset of ours has a missing material; no reference of ours is broken. Each check names what it checked and how many. A check over nothing is NOT_ASSESSED.
(2) THE PROJECT'S OWN automation tests and those of 15.5: `UnrealEditor-Cmd <project> -ExecCmds="Automation RunTest <names>;Quit" -ReportExportPath="<dir>"`. The names come from a list the author picked, never from a model, and are checked against a strict pattern, because that argument is a small command language of its own. Read the JSON it writes. Its exit codes are not documented, so an exit code never makes a pass; it can only make a doubt. "No automation tests matched" is NO_TESTS_RAN. The picked names and the expected count are arguments of the call, `{ suites, names, expected, minutes }`, so the approval covers them. `suites` holds CHECKS (kind 1), PROJECT (kind 2) or both; 19.1 adds EXPLORE. After a crash, one `-ResumeRunTest`, then UNKNOWN. `-NullRHI` draws nothing: allowed for logic tests, refused for a picture.
Time limits: 10 minutes for our checks, 30 for the others, the author may raise it. On timeout stop OUR child process tree through 13.2's launch policy, never "UnrealEditor" by name: the author may have another one open.

`verify.run` is BUILD, also in an open editor: these tests run the author's code. A project with C++ is built first by 15.5's bench; without it, the page says "Build it in Visual Studio first".

PICTURES. `views.capture` from the layout's VIEWPOINT markers, at most 12, 1280 x 720, always with fixed exposure, fixed time step, seed, and streaming settled. In 13.1 `views` is at most six named places (FRONT, RIGHT, BACK, LEFT, TOP, THREE_QUARTER): widen the arguments to name markers by our id, move the command's version and `COMMAND_CATALOGUE_VERSION`, and teach the fake first. Refuse one-colour pictures. Do NOT use the engine's own screenshot approval: its "Add New" button needs source control. Compare here, in the tool host, with `pixelmatch` 8.0.0 and `pngjs` 7.0.0, pinned (check `scripts/check-lock.js` and its tables, and add NOTICE lines).
A comparison is made only when camera, size, quality level, graphics card, driver, engine version, time step and seed are all the same. Otherwise the pair reads "not comparable" and says what differs. A difference is SHOWN, never a failure: the person picks "as I want it" or "not right", and the first makes the new reference: the PNG and its conditions, in `<GameProject>/.inkquisitor/local/references/`. Lost ones are made again. A picture goes to a model in no part of this phase: 13.5's loop sends text only.

PACKAGE. `project.package` takes `{ target: WINDOWS | MACOS | LINUX | WEB, configuration: DEVELOPMENT | SHIPPING, documentIds }`, the last one naming the levels (WEB is Unity's, 16.6). It is BUILD and WRITE_FILE: one approval, showing the target (Windows first; a Mac cannot make a Windows game), the configuration, the output folder and the free disk space. Refuse when there is not room for twice the project's content. `RunUAT` with `BuildCookRun`, build, cook, stage and package. Find the exact arguments on the licensed machine first and freeze them. `RunUAT` is a script file and not a program: find out how to start it with no shell; if one is needed, use a fixed command line of ours that takes its values from a file, and never put a project's name or path into a string.
The output goes to a new empty folder, `<app data>/projects/<projectId>/builds/<callId>/`, chosen by code and never inside the project or over an earlier build. The second manifest of 13.3 names anything the build changed outside the caches. Time limit 3 hours; the log is streamed to a file and cut in the page. Steps shown are those the log really names, not a made-up percentage.
PROOF, in this order:
1. the files are there and hashed;
2. nothing of our editor plugin is in it: search the names and the staged file list for `ink_core`, `ink_unreal`, `init_unreal.py` and `Plugins/Inkquisitor/`. If `TargetAllowList` does not keep it out, the fallback is to build from a COPY of the project whose `.uproject` does not name the plugin. Never edit the author's `.uproject` for a build, and never delete from a finished one;
3. our data and levels ARE in it: `/Game/Inkquisitor` and the content plugin are cooked;
4. the game starts: `UE.BootTest` through Gauntlet. Whether Gauntlet runs from an engine installed by Epic's launcher is not known; the fallback starts the packaged program ourselves with our level as its start map (a Development build; test that this argument works), waits 120 s for its log to name that map as loaded, and stops it by its id. This proof must hold for a project without 15.7's kit, which has no code of ours in the game, so it waits for no line of our own;
5. no channel secret, no `.inkquisitor/` folder and no bible text beyond the tables' own columns and the author's script is in the staged files. Cooked files are packed, so test this with a spec that holds a marker word in a design note, not by reading the author's build.
All five, or the build reads "made, not proven" with the step that failed.

THE EVIDENCE PACK. `<GameProject>/.inkquisitor/local/evidence/<runId>/evidence.json`, format `inkquisitor-evidence` version 1: spec and layout hashes, asset versions, engine, plugin and contract versions, suites, pictures with their conditions, package file list and hashes, cost of any model call, and which bible versions it stands on. Ids, codes, hashes, numbers and file names; no other author text. This is evidence of a BUILD; the evidence of Phase 17 is about studied games and has tables of its own. 19.1 adds the replay and the author's words.

THE PAGE: "Check this project" and "Make a build", the last evidence, and one line that never says more than was checked: "31 checks ran and passed. 2 could not be judged." Help: `docs/user/how-to/game-unreal.md` covers the whole phase. That folder is published whole and 12.1's `GAME_REVIEWED_PATHS` already takes `game-*.md`, so neither list changes; its first line says that this part is not released yet.

LEFT FOR LATER: consoles and phones, signing the author's game, nightly runs, a farm.

BY HAND, on Windows with Unreal 5.9: run both suites on the example project of 15.3; break one exit and see it named; package; copy the build to a second Windows machine with no Unreal, start it and WALK to the exit; look for our plugin's files in it. PASS when the second machine plays it. Commit the record with the package's file count and hashes, never the files.

TESTS, each failing when the behaviour regresses:
- zero tests ran reads NOT_ASSESSED with NO_TESTS_RAN, and exit code 0 with no report is not a pass;
- 11 run of 12 expected, or one skipped, is not a pass although none failed;
- a test name with a semicolon, a quote or a plus the author did not pick is refused;
- a report over 16 MiB is refused, and a cut one is said to be cut;
- a timeout stops only process ids we started;
- two pictures from different drivers are "not comparable";
- a one-colour picture is refused;
- a changed picture never fails a suite;
- a staged list with `init_unreal.py` in it fails the build's proof;
- a build with no `/Game/Inkquisitor` content fails it;
- a boot whose log never names our map reads "made, not proven";
- the build folder is never inside the project;
- the evidence file holds no answer, summary, player text or field text from the bible.
```

### 15.7 A small loop you can play: pick up, open, talk, finish, end, save (D75, D77, D78, D80)
*Needs: 12.7, 12.9, 15.4 with its script, 15.6, and 15.5's first pull request (its model half is not needed) · Owner, before the second pull request: placing the kit counts as "installing our own bridge" · Real · Two pull requests: the rules, the cases and the page, no engine; then the kit in Unreal · Reads: "The play kit" in this file (whole, first); `docs/game/phases/12-game-bible.md` 12.3 and 12.7; `docs/game/research/narrative-game-tools.md` section 2.*

```text
Build the play kit for Unreal, so that a grey level can be played from its start to an ending, saved, quit and loaded. "The play kit" in docs/game/phases/15-unreal.md is the specification: behaviours, conditions, save, words, settings, coverage, limits. Build no more. No model call.

FIRST PULL REQUEST, NO ENGINE.
- `src/lib/game/condition-state.ts` (pure): `judgeCondition(condition, judgeAtom)` = MET | NOT_MET | NOT_DECIDED, and `judgeGate` for a way or quest with no `needs`. Write both new: 12.7 has no function that judges one condition. `src/lib/game/structure/locks.ts` turns all the conditions of a game into gates at once (`build`, over `gates.ts`) and settles them together. What 12.7 does hold is the reading of what opens a way or a quest with no `needs`: `lockOf`, inside `structureGraph` (`src/lib/game/structure/graph.ts`). Take that reading from there, so that there is one copy of it, and keep its sharing: every way to one entry that has no `needs` of its own is handed the SAME lock object, and `locks.ts` keys its gates on that. The caller judges the atoms: the kit by its counts. A test holds them to 12.7's locks over its set and seeded games: with each atom judged by what the locks find possible, `judgeCondition` and `judgeGate` open nothing the locks leave shut. 12.7's set still passes.
- `src/lib/game/play/`: `rules.ts` (the state, one function an act, the settling, the canonical text), `save.ts`, `words.ts`, `coverage.ts`. The engines copy these.
- `tests/fixtures/game/play-cases.json`, as the section says.
- THE CORE, `bridges/unreal/InkPlay/Source/InkPlay/Public/Core/`: the same rules in C++17, standard library alone, 12.3's shape and bounds alone. `scripts/game/play-cases.ts` writes the cases as a C++ table, held to its output by a test. The `Bridges` check compiles the core and runs every case.
- THE PAGE: "A loop you can play" on 13.2's Engine page (`game.run`): the section's coverage list, then "Not in this project", "In the project", "Changed by you" or "Not checked on this version".

SECOND PULL REQUEST, UNREAL.
C++ AND D80. The two plugins we INSTALL still hold no C++. The kit is source text, copied into the author's project as a plugin of theirs, `<GameProject>/Plugins/InkPlay/`, with our MIT LICENSE, and compiled there. EXEC_CODE has two exceptions in docs/game/ROADMAP.md, and code no model wrote is not the second: without the owner's yes that it is the first, stop here. It uses Epic's headers, so 10.0's letter names it; the release waits for that answer.
A PROJECT WITH NO C++ is refused at the plan, `PROJECT_HAS_NO_CODE`: "The kit is C++, and this project has none. In Unreal choose Tools, New C++ Class, once, with Visual Studio installed. Then come back." We never do it for them.

FIRST TASKS, on the licensed machine, written into docs/game/research/unreal-probe.md:
1. Can compiled code in a PACKAGED game read a row of 15.2's shipped structs by the raw column names of `structs.json`? Then `scripts/game/unreal-columns.ts` writes `InkColumns.h` from it. If not, 15.5's `InkRows.h` is placed first, in `InkGameplay` as there, the kit uses that one copy, and the tables are made again on it (DESTROY, listed).
2. Inkpot (MIT, the author's own install): how code starts a knot by name, reads lines and choices, picks one, and takes and gives back its state. Talk sits behind one interface, `IInkTalk`; module `InkPlayInkpot`, the only one that names Inkpot, is copied only when the project has it. Without it, or if this fails, only Talk is off, and the page says why.

THE KIT: modules `InkPlay` (runtime), `InkPlayInkpot` and `InkPlayTests`.
- A game-instance subsystem holds the state. A world subsystem acts only when a map of ours is the open one, known by its info actor's `ink.level.` tag, and reads 15.3's marker tags.
- The player is the project's own. The nearest usable thing within 2 m, in front, is offered. Keys: E to use, K to save, 1 to 9 for choices. They arrive in front of the EXIT that leads back, else at the player start.
- Shapes are 15.3's blocks and screens are drawn from code: nobody makes an asset for the kit. Saves go to the engine's own folder for saved games.
- One event, `OnInkPlay(code, id)`, for the author's Blueprints and for 19.1. No log line holds a word of the script.
- `InkPlayTests`: the cases again, then a small world the test builds, played by calls to an ending, saved, cleared, loaded.

GETTING IT IN, by 15.1's named acts, offered by code: `code.place` (EXEC_CODE), `code.build` (BUILD, editor closed), `code.test`, and a new one, `code.remove` (DESTROY). 15.5's switch for a model's code is not asked. The screen shows every file and hash: "The same reviewed code for every project. It runs in your game." A checkpoint first, ended as 15.1's acts end theirs: `sent` is true once one file was placed or removed, or a build was started. Its write list names each FILE: those of `Plugins/InkPlay/`, the `.uproject` if it needs a line, and what the build writes to each `Binaries/` folder. 13.3's store refuses a folder that exists (WRITE_REFUSED), and a file nobody named ends UNDECLARED_WRITE. If a build's files cannot be named before it runs, first teach `takeCheckpoint` (`src/lib/tools/checkpoint/store.ts`) to take a declared folder. Each file is read back by hash; then every kit test runs and passes, or the checkpoint goes back. Hashes stay on the call's `result`. `code.remove` says first that the author's own code which calls the kit will not build.
A FILE CHANGED BY HAND is EDITED_BY_HAND: "Keep mine" keeps the whole kit as it is, "Replace it all" comes after a checkpoint.
THE PLAY SETTINGS are one section of `Config/DefaultGame.ini`, WRITE_FILE (move the catalogue's version). The story's folder joins 15.2's COOKING line. `makeFirstMap` sets the game's first map in `Config/DefaultEngine.ini`.
15.6's package check learns: no shipping build holds `InkPlayTests`, a test note or "Mark done".

LEFT FOR LATER: all the section lists as not done; the bot (19.1).

BY HAND. The author always does this: Visual Studio, one C++ class, Inkpot installed, `main.ink` imported, the editor closed. THE DONE-TEST, Windows and 5.9, `tests/fixtures/game/play-by-hand/` (write `spec.json`, its layouts and `main.ink`: three levels, a key, a locked way, a friend who talks, a quest, an ending), packaged: try the way and see the key's name; take the key; talk to the end; go through; save; quit; start again, Continue, and find the same place, key and way; reach the ending. Then roll back and see the project as before. PASS when all of it holds. Commit the whole record, made again: the bridge hash moved.

TESTS, each failing when the behaviour regresses (those marked * run in Unreal and stand in the record):
- every case gives the same answer in TypeScript, in the C++ core in CI, and in the engine*;
- over 500 seeded games, open entries among them, what the kit's rules reach, 12.7's walk calls possible; a planted looser rule fails;
- a NOT_DECIDED way stays shut; so does an `any` with one unknown id and one met part; `atLeast: 3` with 2 held is shut;
- a door whose only `opens` link was left out stays shut, also after a later `data.apply` with `play: null`;
- a spent marker stays spent after a load, and nothing is paid twice;
- a save cut at any byte loads the one before it; another game's or a newer one is refused; one from an older layout puts the player at the level's start;
- two states are the same, as the section defines it, before the quit and after the load*;
- a working name is never shown to a player, and both kits' words are those of `words.ts`;
- a start level with no map, or not marked as a start, is refused `PLAY_NOT_READY`; a marker left from an older design gives nothing;
- coverage names a fight, an undecided way, a talk with nobody there and a level with no map;
- a project with no C++ is refused with nothing written; without Inkpot all but talk plays*;
- one kit file changed by hand stops an update; `code.remove` and a rollback restore every hash;
- a failed kit test puts the checkpoint back;
- the installed plugins hold no `Source/`, and no model module is reached from `src/lib/game/play`.
```

### 15.H Harden Phase 15
*Needs: 15.1 to 15.7 · Real · Reads: this file, the engine records, `docs/game/ROADMAP.md` (the shared hardening list).*

```text
Harden Phase 15. Work through THE SHARED HARDENING LIST for the Unreal bridge, then the items below. Fix what fails; add no feature.

FROM THE LIST. H1: the TCP fallback of the channel, and a web page that guesses its port. H2: a junction inside `Content/Inkquisitor`, and a `.uproject` that is itself a link. H3: one byte changed in the installed plugin, in `structs.json`, in a struct asset and in `names/5.9.json`; one byte changed in the placed kit is the author's edit, not a fault, and stops only the kit's update. H4: an empty name table lets nothing through to Epic's server. H5: an approval used again after the author moved one block. H6: kill the editor, the tool host and the app in turn between INTENDED and the answer, in `data.apply`, `level.greybox`, `asset.import` and the copies of 15.5 and 15.7; each reads UNKNOWN and one read back settles it. H7: a full disk while tables are saved, while a checkpoint is written, at the end of a package, and while the kit writes a save. H8: `C:\Users\Žofia Öz\My Games\…`, a Japanese project name, and a path over 260 characters. H9: 5.8, 5.10 and a source build. H10: an actor, an asset, a compiler message and a test name that each carry an order. H11: measured axes, facings and normal directions go stale too; the kit of 15.7 lies in the same folder, so an edit to it makes every Unreal record stale: say whether that is wanted or give it a hash of its own. H12: `bridges/unreal/`, `desktop/native/`; and the engine half of `InkPlay`, which no CI job compiles: say what holds it. H13: the `Bridges` check. H14 at the end.

THE PHASE'S OWN ITEMS.
1. RECORDS. Every write command has a current PASS for the exact 5.9 patch the owner uses, on Windows, made again on the final bridge hash. State what macOS has: a record, or "not checked".
2. TWO EDITORS. The same project open twice, and two projects open at once: each call reaches the instance it was approved for, or PROJECT_MISMATCH.
3. THE AUTHOR AT WORK. Someone edits a map of their own while a table is applied. Nothing of theirs is saved, closed or lost.
4. A LONG RUN. Fifty applies and fifty rollbacks in one editor session: no growing memory in the plugin, no stuck file, the last read back equal to the first.
5. SIZE. 2,000 pieces, 2,000 markers, 5,000 rows. Count calls and messages; none grows with the square. Say how long the editor stands still.
6. REMOVAL. After "Remove it", the project opens with its tables and levels on a machine that never had Inkquisitor. Removing the content plugin too says first what will break.
7. A NEW ENGINE. Write `docs/operations/new-unreal-version.md`: what to run, in what order, when a version comes out.
8. THE LEDGER. NOTICE and `docs/carve-manifest.md` hold every ported line. No GPL file is in `bridges/unreal/` or in a project we wrote to. No file of Epic's is in the repository.
9. NO MODEL IN THE WRITES. 15.2, 15.3, 15.4, 15.6 and 15.7 run with the kill switch on and make no `AiCallLog` row. A project that answered HAS or UNSURE to "NoAI" puts nothing of its assets in any request of 15.5.
10. EPIC'S ANSWER (Q12). If it came, do what it asks. If not, `UNREAL_RELEASED` stays false, and its test proves it cannot be turned on.
11. A STRANGER. Someone new to the product follows the help page from an empty project to walking the level, then to an ending with the kit. Note where they stopped.
12. THE KIT, PLAYED BADLY. Take, Open and Talk pressed in one frame; a save at the moment a level loads; the program killed in a save, in a talk and on the last screen; a way opened from both sides; two characters within 2 m; a level reached a second time; a needs of three depths and 16 atoms. No thing is given twice, no save is lost but the last, and no player is shut in a place the page called open. Then change the design (a renamed key, a deleted quest, a level laid out again, a key set back to open) and load the old save: what is gone is dropped and counted, nobody stands in a wall, and the door of the open key is shut. A project whose author changed the kit still builds after our plugins are updated. Search the shipping build for a working name, a test note and `InkPlayTests`.
13. READ PHASES 16, 18 AND 19 AGAIN with what was learned, and correct their files in the same pull request.

End with "Report what you could not verify."
```

## Open questions and risks of this phase

| | Question or risk | What it holds up |
|---|---|---|
| Q12 | Is our plugin an "Engine Product" in Epic's terms, with the duties that brings? And the kit of 15.7, C++ source of ours that uses Epic's headers and is copied into the author's project? Epic is asked, then counsel | Release of the phase, not the building |
| Q9 | Unreal before Unity | The order of 15 and 16 |
| Q23 | Which licensed Windows machine, and who runs the script | Every exit test here |
| Q24 | Answered (2026-12-29): a write with no current record is refused | Every exit test here |
| Q21 | The evaluation spend: at most 20 USD a round in 15.5 | 15.5's model half |
| Q25 | How long checkpoints are kept. Answered (2026-12-29): 14 days or 20 GB, the newest five always. Unreal files are large, so 20 GB may hold only a few | 15.2 to 15.4 |
| Q29 | Names of the author's world are in tables, assets and actor names, and design prose stays out. Answered (2026-12-29): yes | 15.2 to 15.4 |
| Q31 | Full members only: the page shows folder paths. Answered (2026-12-29): yes | 15.1 on |
| D75 | The kit has ten words a player sees (Take, Open, Talk…). We set them, the author may change them in their project, and the owner reads and approves them first | 15.7 |
| D80 | The kit puts C++ of ours in the author's project, though none in the plugins we install. The owner confirms that this is what D80 means, and that placing it counts as "installing our own bridge", the first of the two exceptions to EXEC_CODE. `docs/game/ROADMAP.md` and 13.1's `effects.ts` then say so | 15.7's second pull request, which its prompt stops at |
| Hands | A coding session cannot make an Unreal asset. A person makes the structs, the block meshes and `M_InkSurface`, once a supported version. For the kit the author makes the project's first C++ class, installs Inkpot and imports the script | 15.2 to 15.4, 15.7 |
| Risk | Everything about Python in the 5.9 editor (pipes, the tick, shipped structs) is untested. 15.1's probe comes first, and each point has a fallback | 15.1, 15.2 |
| Risk | Whether compiled code can read a shipped struct's rows in a packaged game, and whether Inkpot gives its state back for a save, are not known. 15.7 tries both first, each with a fallback | 15.7 |
| Risk | The kit is plain on purpose. A design that rests on fighting or on an economy is only partly playable with it, and the page has to say so before anyone is disappointed | 15.7, 16.7 |
| Risk | Closing the gap between a file Windows holds and a rollback may need the editor closed | 15.3 |
| Risk | Epic brings out about two versions a year, and tool names change a lot between them. One name table and one record a version is a standing cost | After 15.H |
| Risk | Full mechanics from a model fail often. 15.5 may stay off after its first evaluation. The phase is still worth having without it | 15.5 |
| Risk | Whether "NoAI" content may be shown to an assistant at all is not settled | Pictures and data to a model |
