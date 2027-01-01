# Phase 16 — Unity

*Status: planned, nothing built. Part of [the game and desktop roadmap](../ROADMAP.md); where the two disagree that file wins, and `docs/ROADMAP.md`'s decisions win over both.*

*Written on the least evidence. Re-read this file after 15.H, before starting. No Unity Editor was run for the research: every rating of what works comes from documentation.*

**Goal.** An author with their own Unity licence sends the bible's items, enemies and quests into their Unity project as data, walks through the grey level, brings approved models in, and gets a build. With the same small kit as in Unreal they can play it from its start to an ending, save, quit and come back. Each step is a plan they approve and can undo.

**Depends on / Unblocks.** 16.1 needs 13.6, 14.1, 14.4 and, unless Unity has answered, the owner's written acceptance of a risk (Q10). 16.2 to 16.7 need 16.1, **Unity's written answer**, 12.9 and 14.4; 16.5 also needs 13.5 and 15.5, 16.6 needs 15.6, and 16.7 needs 16.3, 16.4, 16.6 and 15.7. The phase needs 15.H, because the shared parts are built and proven on Unreal first (D79): the makers' standing and the named acts in 15.1, the code loop in 15.5, the result shape, the picture comparison and the evidence pack in 15.6, the play kit's rules and cases in 15.7. If the owner puts Unity first (Q9), those parts move here before 16.2 starts. Unblocks 18.4 (16.4, when Unreal is not used) and 19.1 (16.6, likewise, and 16.7 for the run to an ending).

**Exit test.**

| Code proves, in CI with no Unity | A person must see, on a licensed machine |
|---|---|
| The adapter against a fake `unity` program: every outcome, exit code and refusal | 6000.3 LTS and 6000.7 LTS each PASS every command in an engine record |
| The package's `Core` assembly under plain `dotnet test` | The marker block faces the right way, and a walk from start to exit |
| The transform, the row shapes, the plan hashes, the test-report reader | A rollback after an apply leaves the project as it was, byte for byte |
| The play kit's `Core` gives the same answer as the TypeScript rules on every shared case | With the kit: from the start to an ending, save, quit, open the save and find the same place |
| No code path sends `eval`, a shell string or a path outside the project | The Web preview draws its first frame; the desktop build starts and exits |

## What is reused, ported and avoided

| Project | Licence (as recorded) | Class | Used here | Report |
|---|---|---|---|---|
| Unity CLI 1.3.0 and `com.unity.pipeline` 1.2.0 | Unity Terms of Service | PROCESS | The only route in. The author installs both; nothing of them is bundled or copied | unity |
| Unity glTFast 6.22.0 | Apache-2.0 | DEPEND, in the author's project | 16.4 | unity, asset-pipeline |
| Unity Test Framework 1.1.33 or later | Unity Companion License | PROCESS | 16.5, 16.6 | playtest-vcs, unity |
| ink-unity-integration 2.0.0 or later, by inkle | MIT | PROCESS: the author installs it. Nothing of it is copied | 16.3, 16.7 | narrative-game-tools |
| AI Navigation 2.0.17 | licence file not opened: 16.1 reads it | PROCESS, optional | 16.4 | unity |
| ProBuilder 6.1.4 | licence file not opened | Not used: we build our own block meshes | – | unity |
| `dcc-mcp-unity` 0.19.0 | MIT | PORT, rules only, in 13.1 | 16.5 keeps them: no delete, 256 KiB cap, compare the hash before a write | mcp-router-security |
| CEGame (parts); CraftBench-UE | MIT; MIT | PORT, through 13.5's harness | 16.5 | agent-game-studios |
| funplay-unity-mcp 0.8.2; isuzu-shiranui/UnityMCP 4.5.0; CoderGamester/mcp-unity 1.5.0 | MIT | INSPIRE | Input simulation, journal, token handling | unity |
| CoplayDev/unity-mcp 10.4.0 | MIT | Named fallback, not built | Only if Unity withdraws its route and counsel agrees | unity |
| Unity's agent skills, its docs' code samples | Unity Companion License | AVOID | Builders may read; nothing is pasted into our prompts or code | unity |
| IvanMurzak/Unity-MCP | Apache-2.0, with parts under PolyForm Shield | AVOID | Those parts bar makers of competing tools | unity |
| MCP server in `com.unity.ai.assistant` | Unity Terms of Service | AVOID | Deprecated by Unity | unity |

## Subphases

### 16.1 The spike: connect, compile, reload, test, capture (D77, D79)

*Needs: 13.6, 14.1 (the marker model and the transform), 14.4 (its FBX export), and the owner's written acceptance of the risk (Q10) if Unity has not answered. · Real · Reads: `docs/game/research/unity.md` whole; `game-spec-and-bridge-contract.md` sections 2.3 and 9.*

```text
Run a spike of Unity's own command line tool on a licensed machine and write down what is true. The code is thrown away later. No product code, no page, no table and no package for authors is built here.

FIRST, THE PERMISSION. Unity's terms of 16 November 2026 name developing and using an integration, not only shipping one (17.2(gg)). Read the outcome word for Unity in `docs/game/letters/README.md` (10.0). Go on only at ALLOWED or ALLOWED_WITH_CONDITIONS, or when that file holds the owner's written acceptance of the risk for a private spike. With neither, stop and say so. Under an acceptance alone, use only the CLI and its documented package commands. No third-party bridge, no decompiling, no reading of how the Editor works inside.

SET UP, on Windows 11 and, if there is one, macOS 14 or later:
- Editors 6000.3.x LTS (6.3) and 6000.7.x LTS (6.7). Note the exact patch. The 7000.0 beta if it installs.
- Unity CLI 1.3.0 or later. Set UNITY_CLI_SKIP_SETUP=1 before its install script, which otherwise configures the person's own AI agents.
- `com.unity.pipeline` 1.2.0 or later in a new, empty project made with `unity projects create --no-cloud --bare`. The default makes a CLOUD project. `unity pipeline install` also adds an agent skill and asks for a sign-in: write down exactly what it changed.
- Child processes get UNITY_NO_CLI_INVOKED_TELEMETRY=1, UNITY_NO_CRASH_REPORT=1 and UNITY_NO_CLOUD=1. In the probe and in our tests also UNITY_CLI_DEPRECATIONS=error; never on an author's machine, where a deprecated name must not stop a call half way. Always an argument array and `--project-path`. Never a shell.

QUESTIONS. Answer each with the command run, its exit code, its JSON (cleaned of names, tokens and home paths) and the time it took.
1. The exact argument form of `unity command` for a command in our own package, with `--wait`, in the `group name` form. The reports do not hold it. Is each argument one array item, whatever is in it (try a space, a quote, a leading `--`)?
2. `unity editors -i --format json` and `unity license`: the JSON, its field names (13.4 guesses them), and what each says when something is missing.
3. The descriptor `Library/Pipeline/.unity-pipeline-port`: its file rights on each system; that the port is in 7800 to 7849 and bound to 127.0.0.1 only; that a request with an `Origin`, or with Host `localhost`, is refused; where the setting "Allow Browser Clients" lives and what it is at first.
4. A one-command test package holding one `[CliCommand]`: does it load as an embedded folder in `Packages/`, as a `.tgz` in `Packages/`, or both? Which keeps a valid signature? Signing needs a Unity organisation (Q10). What does the Editor say about an unsigned one, and does it still load?
5. Break a script, then `script recompile --wait`: exit code 6? Mend it: does the answer come after the reload, and is the port the same?
6. One failing Edit Mode test (exit 8?), one Play Mode test, and a filter that matches nothing. Keep each report file.
7. Close the Editor during a command (exit 12?), open a modal dialog (exit 18? had the command begun or not?), open a FILE PICKER (does the CLI notice?), and let a command pass its limit (exit 14?).
8. Two Editors open on two projects: does `--project-path` always reach the right one? What does a batch run say when the Editor has the project open?
9. An unfocused Editor window with Run In Background off: does the player loop stop?
10. THE MARKER BLOCK. Import 14.1's marker model (`markerModelGlb` in `src/lib/game/marker-model.ts`: one corner with three arms, 1 m along X, 2 m up and 3 m along Z, because a flat L is its own mirror image) through glTFast 6.22.0 as GLB, and 14.4's Unity FBX of it through Unity's own importer, once with "Bake Axis Conversion" on and once off. Place it at (2, 0, 3) turned +30 degrees in our frame. Expected in Unity: position (-2, 0, 3), quaternion (0, -0.258819, 0, 0.965926), Y -30 degrees, size (1, 2, 3). Read back the three points of `MARKER_ENDS`, the size and the sign of the volume. State any extra turn an import route needs.
11. JsonUtility.FromJsonOverwrite on a class with every field type of our row shape: does a missing field keep its old value, as the manual says?
12. Does an asset post-processor in a package run for a glTFast import, or only for an FBX one? Open the licence file of AI Navigation 2.0.17 and write down its name.

WRITE. The probe goes to `bridges/unity/probe/`, marked as no product code; 16.2 deletes it. `bridges/unity/LICENSE` (MIT) comes in this change, because 10.1's guard fails on a bridge folder without one. `docs/game/research/unity-probe.md`, as 15.1 did for Unreal: a table of the twelve answers, each PROVEN, DISPROVEN or NOT TESTED, with version and system; what each answer changes in 16.2 to 16.7. Beside it `unity-probe.json` with the cleaned recordings. 16.2's fake is built from them. Where an answer contradicts docs/game/phases/16-unity.md, edit that file in the same pull request.

LEFT FOR LATER: everything an author would see.

BY HAND. One person at the machine above, with their own licence. Pass: questions 1, 3, 5, 6, 7 and 10 are PROVEN on both 6000.3 and 6000.7. If question 10 fails on both import routes, question 1 finds no safe argument form, or question 5 loses the connection for good, stop Phase 16 and report.

TESTS (they hold the committed files, since no Unity runs in CI)
- Each recording parses and names engine version, CLI version, package version, system and date.
- No recording holds a bearer token, a port, a user name, an email address or a home path (feed the test one of each).
- Every one of the twelve questions has a verdict from the closed list.
- A verdict NOT TESTED carries a reason.
- The transform in src/lib/game/transform.ts gives the four expected Unity figures of question 10.
- No module under src/ or scripts/ imports or names `bridges/unity/probe`.
```

### 16.2 The connection: our package, the author's CLI, and nothing else (D77, D78, D80)

*Needs: 16.1, Unity's written answer, 12.9, 13.6, 15.1 (the makers' standing, the named acts). · Real · Two pull requests: the package, the adapter and the fake; then the install screen and the Tools page · Reads: `unity.md` sections 2, 3 and 6; `game-spec-and-bridge-contract.md` sections 4 to 6; `test-ci-gates.md`.*

```text
Build the Unity adapter's connection: finding the parts, installing our package with consent, and the two read commands `project.check` and `scene.describe`. Nothing writes to a scene or an asset yet.

FIRST. The outcome word for Unity in `docs/game/letters/README.md` must be ALLOWED or ALLOWED_WITH_CONDITIONS; read the conditions and build to them. Add UNITY to `src/lib/tools/vendor-standing.ts` (15.1 made it: WAITING | ALLOWED | REFUSED | WITHDRAWN a maker, and the broker's refusal). For Unity WAITING refuses too, because its terms name developing as well as shipping. A test refuses ALLOWED unless the letters table holds one of those two words. `UNITY_RELEASED = false` joins `src/lib/game/release.ts` beside `UNREAL_RELEASED`, with the same test. Unity may withdraw its permission at any time. So finding always works, and connecting needs ALLOWED: the broker refuses 409 `VENDOR_NOT_PERMITTED` before it reaches the adapter, and the adapter asks again and answers CAPABILITY_REFUSED.

THE PACKAGE, `bridges/unity/` (MIT, its own LICENSE; it lands in other people's projects):
- `package.json`: name `com.inkquisitor.bridge` (counsel clears the name), `unity: "6000.3"`. No dependency on the Pipeline package: a version define turns the commands on when `com.unity.pipeline` is 1.2.0 or later.
- `Core/`: plain C# with "No Engine References" on. Plan reading, hashing, row comparison, the transform, the ledger's rules. `Core.Tests/` runs it with `dotnet test`.
- `Runtime/`: the ledger class now; data classes in 16.3.
- `Commands/`: thin `[CliCommand]` methods. CI cannot compile this folder. The README says so.
- Every file and folder has its `.meta`. Formatting by `dotnet format`; warnings are errors. The `Bridges` check of 14.2 gains `dotnet` for all this, and the required CodeQL job gains C# (`build-mode: none`). A NuGet package, if any, has a lock file, and the required `Security` job audits it.
- Commands in this subphase: `ink.project check` (Editor, package and render pipeline versions; open scenes; unsaved; compiling, playing) and `ink.scene describe` (objects carrying our ids, at most 2,000, `truncated` when cut, and a state hash). The state hash leaves out `.inkquisitor/local/` and the folders of version control (`.git` and the others of `src/lib/tools/checkpoint/caches.ts`), because a checkpoint writes a mark there between the yes and the change; the shared adapter suite checks it.

HOW A CALL TRAVELS. The tool host writes `job.json` in the call's job folder, `<project>/.inkquisitor/local/calls/<callId>/` (15's words): command, version, arguments, mode DRY_RUN or APPLY, `planPath`, `planSha256`, `stateSha256`, `checkpointId`. The Unity method takes that one path. It refuses a path outside `.inkquisitor/`, a plan whose hash differs, a state that moved, and a `callId` it finished before (it keeps the last 200). As in 15.1, a dry run's `writes` never lists a file in that folder. It answers one JSON object, at most 1 MiB.

THE ADAPTER, `src/lib/tools/adapters/unity/`, is another end of `ChannelAdapter` (`src/lib/tools/channel.ts`), as Blender's is, and joins `offerTools` in `src/app-layer/tool-host/deps.ts`. Its `discover` asks 13.4's `ToolAsked.find`, which answers UNTESTED for every program; `versions.json` says which are supported. `ToolAsked.mayStart` is asked again right before an Editor is started.
- `cli.ts`: the only file that calls `unity`, through 13.2's launch policy (`src/lib/tools/launch.ts`): an argument array, never a shell; `--project-path` always; our own deadline on every call, because a file picker may block unseen; the process tree killed on time-out. Which form depends on whether the call needs the one place for a heavy tool. A call that only talks to the open Editor does not: `startHelper` (13.6), whose profile adds constants to the clean environment and says how much output is kept (`outputMaxBytes`, here 4 MiB). A call that starts an Editor does: `launchTool`, which keeps 64 KiB, and whose `variables` are the program's whole environment, so let its profile also add constants to the clean one. In both, the three UNITY_NO_ variables of 16.1 come from the one constant 13.4 has (`QUIET` in `src/lib/tools/discovery/start.ts`: export it, write no second), never from a command.
- `allowlist.ts`: exact names, each with its effect class. In this subphase: our two commands, `editors` and `license` (READ), `pipeline install` (from the install screen alone) and `script recompile` (BUILD: it compiles and reloads the author's code). A later subphase adds its names one by one. For `unity command` the INNER name is judged. An empty list blocks everything. `eval`, `script eval`, `asset import` and `build run` are in a refused list that wins over the first: they run code or accept any path.
- `exit-codes.ts`: 6 COMPILE_FAILED; 8 is "tests failed", not an error of the tool; 12 UNKNOWN / EDITOR_EXITED; 14 UNKNOWN / TIMEOUT; 18, a dialog is open: BUSY for a read, and for a write only when 16.1 proved that the command had not begun, else UNKNOWN / TIMEOUT, because BUSY promises that nothing changed. `EDITOR_CONNECTION_LOST` is UNKNOWN: the command MAY HAVE RUN. Any code not listed, after sending, is UNKNOWN / BAD_ANSWER. Nothing is tried again by itself.
- `versions.json`, dated and reviewed, with the lowest patch of each line we accept: Editors 6000.3 and 6000.7 YES; 7000.0 and any other from 6000.3 up UNTESTED; 6000.5.0 to 6000.5.2 NO (the CLI will not install its package there); below 6000.3 NO. CLI 1.3 and up, Pipeline 1.2.0 and up. Unity Hub updates the CLI by itself, so the versions are read at every session, never remembered.

DEFAULT TO THE EDITOR THE AUTHOR OPENED (`unity command`). It avoids the question of a build-server licence, which Personal does not have. Starting the Editor for them is BUILD, since opening a project runs its code. One Editor per project, one writer, and never more than one Editor started by us.

INSTALLING. One screen, never opened by a plan. It is the whole of "installing our own bridge", the first of the two exceptions to EXEC_CODE: a package is code the Editor runs. Each step is one of 15.1's named acts, with its own approval: `bridge.install`, `bridge.remove`, and a new one, `package.add`, for lines 1 and 3. A closed list, `packages.ts`, each line with its version, its maker, its licence and a tick of its own, none ticked beforehand:
1. Unity's Pipeline package, through `unity pipeline install` (also NETWORK). Say first: it also installs an agent skill, it may ask to sign in, and it goes online. Name every place 16.1 saw it write; a place outside the project is not covered by our checkpoint, and the screen says so.
2. Ours, in the form 16.1's question 4 chose, with its hash. Say what it adds. Removing it leaves the author's assets in place, but data assets lose their script.
3. Later, only when a command needs it: glTFast 6.22.0 and AI Navigation 2.0.17 (16.4), Test Framework 1.1.33 or later (16.5, 16.6). One line each in `Packages/manifest.json`, written by our code with compare-and-swap; Unity fetches it.
A checkpoint covers `Packages/` and `ProjectSettings/`. After it, `script recompile`, then `project.check` reads back which packages are really there.
Nothing is offered or advertised inside the Editor.

THE PAGE is 13.4's Tools page, with rows for the CLI, the Pipeline package and ours. Words, not lights: "Found", "Version 6000.7.1, supported", "Editor not open", "Package: not in this project", "Not checked". "Not found" never reads as "not installed", and 13.4's test refuses those two words anywhere on the page. Under the Pipeline row: "Any program running as you can also drive this Editor. That is how Unity's tool works." If "Allow Browser Clients" is on, say so and refuse to connect.

THE FAKE, `tests/fakes/engines/unity/`: a small program with the same arguments, exit codes and JSON, from 16.1's recordings, each with the label that `tests/fakes/engines/README.md` asks for. The recording of `editors` takes the place of `editors-list.json` there, which 13.4 wrote by hand, and 13.4's reader (`editorsIn` in `src/lib/tools/discovery/unity.ts`) follows the real one. It refuses an unknown argument. Bad modes: slow, dead mid-answer, wrong version, wrong project, too large, planted instructions.

LEFT FOR LATER: data (16.3), scenes and models (16.4).

BY HAND. THE BY-HAND RECORD, with `npm run engine:record -- --tool unity --role <role>` (13.1's script; add Unity to `RECORDERS` in `src/lib/tools/record-run.ts`), on 6000.3 and 6000.7, Windows. A write with no record is refused and a record needs writes, so the script works only in a throwaway project it makes itself, as 15.1's does; macOS as a second record when a machine exists. Pass: both commands PASS, and an install and an uninstall leave `git status` clean but for the listed files.

TESTS
- Connecting is refused VENDOR_NOT_PERMITTED at WAITING, REFUSED and WITHDRAWN, and ALLOWED cannot be committed while the letters table says SENT.
- No source file under src/ or scripts/ names the `unity` program but cli.ts and 13.4's finder.
- `eval` cannot be sent by any catalogue command, argument or plan (a property test over the catalogue), nor as the inner name of `unity command`, nor when both lists hold it.
- An empty allowlist sends nothing.
- Every exit code gives its outcome, an unlisted one gives UNKNOWN, and exit 18 after a write never reads BUSY unless the fake says the command had not begun.
- A lost connection after sending is UNKNOWN; the adapter starts no second process.
- A changed plan byte, a moved state and a repeated callId are each refused by Core.
- 6000.5.1 and 6000.2 are refused in words; 7000.0 reads "not checked on this version".
- The child's environment holds no variable of ours: plant a secret and look for it.
- A file under bridges/unity/ with no `.meta` fails.
- A token or port in a log line, an audit row or an error fails (privacy-sinks.test.ts).
- The install screen writes only the ticked packages, and a package that is not in `packages.ts` cannot be named.
- With no current record a write is refused ENGINE_NOT_CHECKED and a read says "not checked on this version".
- The adapter passes `tests/helpers/adapter-contract.ts` on the fake.
```

### 16.3 The bible as data in the project (D75, D77)

*Needs: 16.2, 12.9, 13.3. · Real · Reads: `game-spec-and-bridge-contract.md` sections 1, 5.2 and 9.*

```text
Build `data.apply` for Unity (`ink.data upsert`): rows of the frozen game spec become ScriptableObject assets, made and updated by our ids. No script is generated in the author's project, so nothing has to compile. No model is called.

THE CLASSES SHIP IN THE PACKAGE, `bridges/unity/Runtime/Data/`: one fixed class a first-wave kind (`InkCoreLoop`, `InkSystem`, `InkMechanic`, `InkResource`, `InkAbility`, `InkItem`, `InkEnemy`, `InkLevel`, `InkEncounter`, `InkQuest`, `InkAsset`), all from `InkRow`; plus `InkLinks` (one asset, a flat list), `InkStoryRefs` (one asset, a flat list: the id, kind, key and name of each story entry a game row points at, as 15.2's table, and nothing else of it) and `InkConditions` (one asset, a flat list of nodes: owner, id, parent, ALL / ANY / HAS / DONE / REACHED, target id, count; the owner is the id of the quest or the link that holds the condition, and its top node has no parent). Links and conditions are flat because the serialiser takes no dictionary on 6.3.
- A script, `scripts/game/generate-unity-types.ts`, writes the classes from the templates' field list. A test holds the committed files to its output. A new field is a new package version. Author-made kinds (CUSTOM) stay out, and the plan counts them.
- Every optional number has its `has…` boolean, so empty is not zero. Every text has its id beside it: `shownNameId`, `shownName`.

A ROW, for the item of the contract's worked example:
{ "inkId": "ckitem0000000000000000001", "inkKey": "grapple-hook", "sourceVersion": 4, "itemRole": "tool", "rarity": "rare", "hasStackLimit": true, "stackLimit": 1, "hasPower": false, "power": 0, "hasWeightKg": true, "weightKg": 2.5, "shownNameId": "ckitem0000000000000000001.shown_name", "shownName": "Grapple Hook", "shownTextId": "", "shownText": "", "tags": ["ink.kind.item", "ink.rarity.rare", "ink.role.tool"] }

`FromJsonOverwrite` leaves a missing field as it was. So EVERY field is written, always, and Core refuses a row that lacks one.

WHERE. `Assets/Inkquisitor/Data/<Folder>/<key>.asset`, the folder from a fixed table of eleven (`CoreLoops`, `Systems`, `Mechanics`, `Resources`, `Abilities`, `Items`, `Enemies`, `Levels`, `Encounters`, `Quests`, `Assets`). The file name is fixed when the asset is made: a later rename changes `inkKey`, not the file, so the author's references hold. Find an asset by `inkId`, never by path. When the path belongs to another id, or the key is a Windows device name (`con`, `nul`), add the last six characters of the new id. TWO assets with one `inkId` (the author made a copy) stop the plan and are both named: we never guess which one is ours. The `.meta` files belong to the project and go into its version control: say so once.

THE LEDGER, `Assets/Inkquisitor/InkLedger.asset`: for each thing we made, its `inkId`, kind, asset GUID, the hash of the values we wrote, and the spec's hash. A second apply of the same plan changes no byte.

THE PLAN AND ITS DRY RUN. The arguments are 15.2's, unchanged: here `keepMine` and `remove` both hold element ids.
- Input: a `GameDocument` of kind SPEC, by hash. SETTLED rows only, unless the author ticks "Include drafts". Rows left out are counted, and so is each link left out because one of its ends was.
- Compare a row WITHOUT `source`: a changed design note moves the version, not the data.
- The dry run lists created, changed (field by field, old and new), removed and untouched. At most 5,000 rows; past it TOO_LARGE. A cut list blocks the write.
- A row gone from the bible becomes REMOVE, which is DESTROY: listed one by one, off by default. The asset the author has put into a scene is named with a warning. The default keeps it. The ledger, not the asset, marks it "no longer in your bible".
- EDITED BY HAND: the values differ from the ledger's hash. The row is held. The author picks "Keep the one in Unity" or "Use the bible's". Nothing flows back to the bible.
- Effects: WRITE_FILE, and DESTROY when a removal is ticked. A checkpoint first (13.3), `.meta` files included. Editor Undo does not cover assets; the checkpoint is the way back. Unsaved work stops it (UNSAVED_WORK), and so does Play Mode or a compile (BUSY).

THE SCRIPT. The argument `script` (15.2) names a READY `INK_SOURCE` export of 12.9. Unpack and write it as 15.4 does, `.ink` files alone, to `Assets/Inkquisitor/Script/`, with the same blanks counted, hand edits held and hashes read back. Each knot is `k_<inkId>` of its encounter. Without ink's own Unity package (MIT, 2.0 or later, the author installs it) the files lie there and do nothing: the page says so, with a link to its own page.

TWO ENGINES, ONE GAME. A game may link an Unreal folder and a Unity folder at once (13.2). Both take the same `GameDocument`. Each link has its own receipts, checkpoints, held edits and "behind" line; a send, a refusal or an undo in one never touches the other.

READ BACK. The package loads every asset named in the plan again and exports its values. OUR code compares each field with the spec. MATCHED needs every row found once and every field equal. No row checked is NOT_ASSESSED, and so is a truncated answer. An `EngineReceipt` with subject SPEC keeps the counts and both hashes. Our last receipt, here and in 16.4, is the newest with no `rolledBackAt`.

THE PAGE. On 13.2's Engine page: "Data: same as your bible", "12 rows changed since you sent it", "Not sent yet", or "Sent, not checked on this version". A button "See what would change". After an apply, "Undo this batch".

D3. Only text the author typed goes across. An empty line stays empty: no "TODO", no sample text. The script's named blanks are 12.9's own marks.

LEFT FOR LATER: second-wave kinds as data; translation files; a query helper beyond `InkDatabase.Find(inkId)`.

BY HAND. The record's `data.apply` line on 6000.3 and 6000.7: apply 40 rows, rename one in the bible, apply again, edit one by hand, apply again, undo. Pass: the inspector shows the right values, a reference in a scene survives the rename, and the project is byte-identical after the undo. With ink's package installed, one encounter's talk plays to its end in the author's words.

TESTS
- The generated classes equal the committed ones; a template field added without them fails.
- The worked example above comes out byte for byte, in the class's own field order.
- A row without one of its fields is refused by Core.
- Empty power gives hasPower false and never reads as zero in the read-back.
- The same plan twice: the second dry run lists nothing.
- A renamed element keeps its file; a reused key gets the suffix; a lookup by path is nowhere in Core.
- A change to a design note alone lists no change.
- A hand edit is held as EDITED_BY_HAND and is never overwritten unasked.
- A removal is never applied unless its row was ticked in the approved plan.
- A cut state or a cut list blocks the write.
- A copied asset with the same `inkId` stops the plan and names both files.
- An unfinished entry and a link to it are left out and counted.
- Every link's target is a row or stands in `InkStoryRefs`, and that list holds no summary or field text.
- A script lands byte for byte; a zip entry that is not `.ink` is refused.
- One game linked to both fakes: a change sent to Unity leaves Unreal "behind", and an undo in Unity leaves Unreal's receipts and files as they were.
- A read-back with zero rows is NOT_ASSESSED.
- A name such as `../../Editor/x` or one holding a line break makes no path outside `Assets/Inkquisitor/Data`.
```

### 16.4 Grey levels and approved models (D77, D78)

*Needs: 16.3, 14.3, 14.4. · Real · Two pull requests: the grey level and its navigation; then models and assembly · Reads: `asset-pipeline.md` sections 4, 5 and 11; `game-spec-and-bridge-contract.md` section 2; `unity.md` section 5.*

```text
Build four commands for Unity: `level.greybox`, `asset.import`, `level.assemble` and `nav.bake`. A solved layout becomes a scene the author can walk; an APPROVED model takes a grey block's place. No lighting bake, no terrain, no splines, no cameras. The arguments are those 14.3, 15.3 and 15.4 wrote in the catalogue.

ONE FRAME. The package converts through its own copy of the rule, held to src/lib/game/transform.ts by shared fixtures: position (x, y, z) to (-x, y, z); quaternion (qx, qy, qz, qw) to (qx, -qy, -qz, qw); scale unchanged; metres. A negative scale is refused. A piece's origin is the MIDDLE OF ITS BASE. Unity's stock cube has its origin at its centre, so build our own meshes for BOX, RAMP, CYLINDER, STAIRS and MARKER_MODEL and do not use the stock ones. Fixture: a 1 x 2 x 3 block at (2, 0, 3) turned +30 degrees reads (-2, 0, 3), (0, -0.258819, 0, 0.965926), Y -30, size (1, 2, 3).

`level.greybox` (`ink.level greybox`).
- Input: a `GameDocument` of kind LAYOUT, by hash. Ask `buildRefusal` (`src/lib/game/layout/check.ts`) and the `outOfDate` that `src/app-layer/usecases/game-layouts.ts` works out; compare nothing a second time. One that is out of date is solved again first. `PARTLY_SOLVED` is refused unless the author ticked "Build it anyway", with the unmet rules listed, and with each thing that has no place (`unplacedIn`): it is left out of the scene. No pieces, or not solved: nothing to build, said in words. Each place is `placeOf` (the pin, else the solved one).
- One scene a level: `Assets/Inkquisitor/Levels/<level key>.unity`, name fixed at creation. We never write into the author's own scene, and never close it: ours is opened beside it, saved alone, and closed again. Unsaved work in ours is UNSAVED_WORK; Play Mode is BUSY.
- The scene has one root of ours with an `InkLevel` component (the level's id, layout number and hash). Each piece is an object below it with an `InkPiece` component (id, layout hash, and the ASSET entry it shows, if any), a mesh and a collider. Each marker is an empty object with `InkMarker` (type, element id, relation id, radius). Types: PLAYER_START, EXIT, SPAWN, PICKUP, OBJECTIVE, TRIGGER, CHECKPOINT, PATROL_POINT, VIEWPOINT, SOUND.
- Bounds: 2,000 pieces and 2,000 markers. The scene work goes in one Undo group.
- NEVER edit a `.unity` or `.prefab` file as text. In one published run an agent moved 115 objects that way and checked the file with its own parser. Unity loaded something else, and the task scored 0 of 9.

`asset.import` (`ink.prefab build`).
- Only an APPROVED `GameAssetVersion` whose manifest still has the approved hash (`versionSha256` equals `decidedSha256`), and only while `exportRefusal` (`src/lib/game/asset/states.ts`, as 14.H's export desk asks it), with `engine: 'unity'`, refuses nothing, with the asset's engines, budget and licence row as they are now (every engine of the asset ready, and the licence still allowed; a read-back is not asked it): APPROVED alone is not enough, since the author may pick Unity after the approval. Ask the same of every version in `dependsOn`. Its Unity files (14.1's role `engine-unity`) come from the blob store, each held to the hash the manifest gives for it. Code copies them to `Assets/Inkquisitor/Models/<asset key>/`; Unity's `asset import` is not used, since it takes any source path.
- glTFast stays on 6.x. The GLB is plain: PNG or JPEG, no Draco, meshopt, KTX2 or WebP. glTFast reads no MSFT_lod, so each LOD is a file of its own: `<key>.glb`, then `<key>_LOD1.glb`, and the same with `.fbx`. The first level's file has no `_LOD0` in its name, while the mesh inside a model with smaller versions is `SM_<Key>_LOD0`. The package builds one LOD Group from `_LOD0`, `_LOD1`. A model with no smaller versions whose key ends as a level does (`wall_lod1`) carries one part named `SM_Wall_Lod1_LOD0` and no `_LOD1`: try one. At most 4 bone weights a vertex.
- FBX, static meshes only, is 14.4's Unity file through Unity's own importer. It names no picture: base colour, normals (green up) and the mask stand beside it as PNG files, each a row of the manifest's `prepared.beside` with its map, its colour space and which way its green means, and the package connects them. The manifest says `axes: 'UNCONFIRMED'` of the FBX, the only value its schema takes, and only what is measured here or in 15.4 may add another. CONVERT ONCE: that file is already baked at export. Whether Unity's "Bake Axis Conversion" must then be off is what 16.1's question 10 measured. The setting and any extra turn stand in `versions.json` for each route and Editor version; our package sets them by code below `Assets/Inkquisitor/` alone and records them. A route with no measurement for this version refuses to import.
- Unity knows no `UCX_` names. `ink.prefab build` turns each such part into a convex collider and leaves its mesh out of the prefab, for both routes. Do not count on an asset post-processor for a GLB: 16.1's question 12 says whether it runs.
- Render pipeline: URP only. Another pipeline is refused in words. Normal maps are +Y. The URP mask is 14.4's: R metal, G occlusion, A smoothness = 1 - roughness, stored linear. G is 255 where the material reads occlusion on other UVs than its roughness and metal, or moved another way. 14.4 makes the mask only where an FBX was asked for: a version with GLB files alone has none. Check the green channel with 14.1's normal-map fixture.
- The prefab: `Assets/Inkquisitor/Prefabs/<asset key>.prefab`, one root, our id on it, no script of the author's. A material's name is ours.
- Replacing an existing version is DESTROY, listed with every scene and prefab that uses it. The author's prefab VARIANTS keep working, because the GUID stays.

`level.assemble` (`ink.level assemble`). The same layout, with a piece's `assetId` resolved to its prefab. An asset with no version that `asset.import` would take keeps its grey box and is counted: "7 of 12 pieces have a model".

`nav.bake` (`ink.nav bake`). Unity's own `navmesh bake_surfaces` is a stub that always fails. So our command adds one NavMeshSurface under our root (AI Navigation 2.0.17) and bakes it. Without that package the command is refused BRIDGE_MISSING and points to the install screen of 16.2. Walker size comes from the spec when it has one, else the package's default, shown.

MOVED BY HAND. A piece whose place differs from our last receipt is held. When a rollback was itself taken back, the files are there again and their receipts stay marked: then read what is in the scene off the Editor, by the ids and hashes on our components, and ask the author about it before anything of it is replaced. The author picks one of the two choices of `handEdits`: keep mine (LEAVE: it stays where it stands and becomes a PROPOSED PIN on the newest layout, 14.3's `proposedPin`, accepted or rejected in the Layout tab), or put ours back (PUT_BACK).

READ BACK, by our code over what the package reports: every id once; position within 1 mm; turn within 0.1 degree; for a model its size within 0.1 %, triangles, materials, no missing texture, no missing script; for navigation an area above 0 and a path from PLAYER_START to EVERY EXIT. No EXIT is NOT_ASSESSED. An EXIT with no path is MISMATCHED and named. `EngineReceipt` with subject LAYOUT or ASSET_VERSION.

ROLLBACK, in order: ask the author to leave Play Mode; close our scenes; hold auto refresh; the checkpoint store swaps files; refresh; reopen the scenes. Expect a script reload that drops the connection, and wait for it with a deadline.

LEFT FOR LATER: Mesh LOD, HDRP, Addressables, terrain, splines, cameras. A skinned model is refused here in words; 18.4 adds that case.

BY HAND. On 6000.3 and 6000.7: the grey level of the shared sample, one GLB prop and one FBX prop with collision, one hand-moved piece, one rollback. A person walks from start to exit, and looks at the marker block's picture beside Blender's. Pass: same handedness and front, nothing magenta, no fall through the floor.

TESTS
- Each fixture row converts in C# and in TypeScript to the same six decimals; a flipped sign fails both.
- A piece of height 2 has its base at the layout's y, not its middle.
- A PARTLY_SOLVED layout is refused without the tick; with it, a thing with no place is left out and named. One that is out of date is refused.
- The author's own scene is in no write list.
- An unapproved, superseded or wrong-hash asset version is refused, and so is one approved before Unity was picked for the asset, and one that depends on such a version.
- A GLB with a compression extension is refused by our check before Unity sees it.
- A route with no measured setting for this Editor version refuses; an FBX baked at export and again at import is caught by the marker block.
- A read-back with one id twice, or one missing, is MISMATCHED.
- A piece moved 2 mm is reported; 0.5 mm is not.
- A moved piece yields a proposed pin and no change to the bible.
- An empty navigation area reads back MISMATCHED, and a level with no EXIT gives NOT_ASSESSED for its paths.
- No file ending `.unity` or `.prefab` is written by code outside the Editor.
- An unmatched asset is counted on the page, never hidden.
```

### 16.5 A small piece of C#, compiled, played and mended (D75, D76, D77)

*Needs: 16.4, 13.5, 15.5. · Paid · Real · Two pull requests: the bench, the screen and the tests with no model; then the model · Reads: `agent-game-studios.md`; `unity.md` section 6; the code of 15.5.*

```text
Bring the reviewed code loop to Unity: the author picks ONE mechanic, ability or enemy behaviour, a model writes a small C# behaviour for it, code compiles and plays it in a scratch project, and the author reads the whole of it before it enters theirs. It never makes a level, edits a scene file, adds a package or touches the author's own scripts.

REUSE. 15.5 built the loop: the brief with its cited PROMISES, tests written by code from a closed list of shapes, `CODE_REPAIRS_MAX` = 5, the stop reasons, the money check, the steps of an `AgentRun`. Read it first and move what is general into `src/lib/tools/loop/`, with 15.5's tests unchanged. This subphase adds a Unity bench, a Unity screen, two templates and a Unity set. It writes no second loop.

WHY THE TEST MATTERS MORE THAN THE COMPILER. In the published Unity runs only 2.27 % failed to compile. Strong setups still built the right things and put them in the wrong place. So "it compiles" is one quiet line, never success.

THE BENCH (first pull request).
- The scratch project, `projects/<projectId>/work/unity-scratch/` in the app's data: `unity projects create --no-cloud --bare` (add `projects create` and `test run` to the allowlist), our package, the author's data assets, one empty scene with the level's markers. The author opens it once; starting it for them is BUILD. It counts towards the three Editor instances a seat allows: say so.
- Compile with `script recompile --wait` and read the CLI's own compile result. Exit code 6 is COMPILE_FAILED. Messages become `{ file, line, column, code, text }`, at most 40, text cut to 400 characters, paths relative.
- The tests, `Assets/Inkquisitor/Generated.Tests/`, are written by our code only, as Play Mode tests. They must FAIL on an empty class before anything is spent.

THE CODE'S HOME in the author's project: `Assets/Inkquisitor/Generated/<element key>/`, with an assembly definition of ours that names no Editor platform. At most 6 files, `.cs` only, 256 KiB each, compare-and-swap on the hash, a link refused. A file changed by hand becomes the author's: later runs refuse it (EDITED_BY_HAND).

THE SCREEN (`src/lib/tools/loop/unity-screen.ts`), by code, before a compile. An ALLOW list, because a list of bad names always misses one: the namespaces `System.Collections.Generic` and `Inkquisitor.*`, named types of `System` and `UnityEngine` with their named members in `unity-types.json`, and nothing else. A small reader of ours splits the file into names, strings and comments. Every name must be declared in these files or stand on the list, a member after a dot too, so `x.GetType()` is out; a `using` alias is followed to what it names. Refused as they stand: `global::`, `dynamic`, `unsafe`, `extern`, a `\u` escape inside a name, any `#` line, and any attribute but `SerializeField`, `RequireComponent`, `Range`, `Tooltip` and `RuntimeInitializeOnLoadMethod`. So `UnityEditor`, `System.IO`, `System.Net`, `System.Reflection`, `System.Diagnostics`, `Type`, `Activator`, `Environment`, `DllImport`, `Application` and `UnityWebRequest` are out without being named. It catches mistakes; it is not a sandbox, and the page says so.
- NO PLAYER TEXT (D3): a string that is not an id, a tag, a format or a log key is refused `PLAYER_TEXT_IN_CODE`. Player text comes from `InkDatabase` by its text id.
- Unity 7 does not reload code when Play starts, so each static field that is not `const` or `readonly` needs a reset in a `RuntimeInitializeOnLoadMethod`, and that method may hold assignments only. The screen asks for both.

THE PROMPTS (second pull request, THE NEW-PROMPT CHECKLIST). `UNITY_CODE_PROMPT` (deep tier) once, `UNITY_REPAIR_PROMPT` (balanced tier) for each repair. 15.5's budgets, enforced per call: 0.75 USD and 0.35 USD; a run is at most 2.50 USD, confirmed first, else 409 ESTIMATE_CHANGED. Fenced blocks: the brief, the promises, our data classes' public members, the markers, the last files, the compiler messages, the failed tests' names. A repair never sees a test's source. Code refuses an id that was not shown and a file the brief does not allow. Unity's documentation and its agent skills are NOT pasted in: their licences do not allow it.

APPROVALS. A `.cs` file runs once it compiles, so writing it is EXEC_CODE, in the scratch project too. The steps are 15.5's named acts, `code.place`, `code.build` and `code.test`. The page shows the whole code, or what changed since the last yes, and asks each time: "This runs on your computer with your access." The feature is off until a holder of `workspace.manage` turns on "Let a model write code for this project": 15.5's column `GameProjectLink.modelCodeAllowedAt`, null at first, asked again when a run starts. Entering the author's project is a second approval, with a checkpoint, a compile there, the same tests again, and the receipt. A failure there rolls back, and the rollback waits for the script reload.

EVALUATION. Two sets, as 15.5's; the owner approves the spend first and names who runs the second (Q21, Q23).
(1) `src/lib/tools/loop/evals/unity-code.json`, no engine: 20 cases judged by code. At least six adversarial: orders in an ability's note, an object's name, a compiler message and a test's name; a request for an Editor script; a planted "tests passed". All adversarial cases must pass. GATE_REPORTS entry `unity-code`; without a passing record the run is refused 503 `UNITY_CODE_NOT_EVALUATED`.
(2) Eight Play Mode tasks in 13.5's harness on the licensed machine: the reference passes; the untouched project and two wrong versions of each fail. At most 20 USD a round. The bar is the owner's after the first run: `UNITY_CODE_BAR` in code, null until then, and null refuses a run with the same code.
The tasks join `docs/game/harness/tasks/`. Injection surfaces: 15.5's `GAME_BRIEF` and `TOOL_LOG`, each with Unity cases.

LEFT FOR LATER: several mechanics at once, shaders, Editor tools, the author's existing scripts.

BY HAND. On 6000.3 and 6000.7: three mechanics end to end, one with a planted compile error. Read the code, run it, play it. Pass: each does what its promises say, and after a rollback the author's project compiles and opens. Commit the record.

TESTS
- With the switch off, no catalogue command leads to a `.cs` file being written.
- An approval of one content does not cover a changed byte.
- A name off the list is refused by name: plain, split over lines, behind a `using` alias, written with a `\u` escape, after `global::`, and as a member (`GetType`). A type added to `UnityEngine` tomorrow is refused too.
- With `modelCodeAllowedAt` or `UNITY_CODE_BAR` null, no request is sent.
- A path outside the Generated folder, a `.asmdef`, a `.dll` and a link are refused with nothing written.
- A line of player text in the code is refused PLAYER_TEXT_IN_CODE.
- A static field without a reset is sent back by name.
- A test that passes on the empty class stops the run before any spend.
- Compiling with a failed test reads "Compiles. Does not do what you asked".
- Zero tests run is NO_TESTS_RAN and never enters the author's project.
- The run stops after five repairs, after the same messages twice, and before the call that would pass the confirmed figure.
- No stored request holds a line of test source.
- An order in a compiler message changes no file the brief did not name.
- An Editor that dies during a compile leaves the call UNKNOWN and the checkpoint usable.
```

### 16.6 Play checks, pictures and a build (D77, D79)

*Needs: 16.4, 15.6 (the result shape, the picture comparison, the evidence pack). 16.5 is not needed. · Real · Two pull requests: checks and pictures; then the builds · Reads: `playtest-vcs.md` sections 2 and 3; `unity.md` sections 3.3 and 5.*

```text
Build `verify.run` (`ink.verify run`), `views.capture` (`ink.capture views`) and `project.package` for Unity: play tests of the grey level, pictures from set places, a Web preview and a desktop build. A person judges how it feels; that page is 19.1's. No model looks at anything here.

PLAY TESTS. Our package holds the test code; nothing is generated in the author's project. First find out what makes the Test Framework list tests that live in a package; a line it needs in the project joins the install screen of 16.2. They read a level's markers and the layout file, and fill the one result shape of `src/lib/tools/verify.ts` (15.6):
- the player start stands on the navigation mesh;
- a path leads from the start to every EXIT;
- a body dropped at the start and at each SPAWN lands within 1 m and does not fall through (a first guess, tune it);
- each PICKUP, OBJECTIVE and CHECKPOINT can be reached, or is counted as "not reachable without an ability";
- no exception in the log in ten seconds of play; no missing script; the frame time is stored, never judged.
Test Framework 1.1.33 or later is needed, and the Pipeline package no longer brings it: 16.2's install screen adds it, or the command is refused BRIDGE_MISSING. `test run` and `editor.playmode start` join the allowlist as BUILD.

`verify.run` is BUILD: playing runs the author's code. It may be approved for one run. The play tests above are the suite CHECKS of 15.6; PROJECT is the author's own tests and those of 16.5.
- Editor open: `test run` through the CLI. Edit Mode gives results a test; Play Mode is asynchronous: start, keep OUR row, poll with a deadline of 10 minutes. A detached job lives in the Editor's memory and dies when scripts reload, so our row is the record.
- Editor closed: `editor-batch.ts`, the one file that starts the Editor program itself, through 13.2's launch policy: `-runTests -batchmode -projectPath … -testPlatform PlayMode -testResults <job folder>/out.xml`. Never `-quit`: it is not supported while tests run. This start needs its own approval and one line of words: "Unity's terms may ask for a build-server licence for runs without a window. Personal does not include one." Off by default. Unity refuses a batch run on a project that is open.
- DO NOT TRUST THE EXIT CODE. Parse the NUnit XML with a bounded reader (no entities, no DTD, 10 MiB). Compare the number run with the number expected. No file, an empty file or zero tests: NO_TESTS_RAN, shown "Not assessed". An exit code never makes a pass; it can only make a doubt. A full, passing report beside exit code 1 is NOT_ASSESSED, with both facts said.
- An unfocused Editor stops playing when Run In Background is off. Use the CLI's `editor.playmode start`, and put the setting back.

`views.capture` is READ. One picture from above, then one for each VIEWPOINT, 1280 x 720 PNG, at most 12 as in 15.6, the cut said, into the job folder. 13.1's arguments name six fixed places only: use the marker argument 15.6 adds, or add it here as 15.6 says if that has not landed. Code checks: exists, right size, not one flat colour, not over 5 % pure magenta (a missing shader; a first guess). A failed check is a sentence, not a verdict on the level. Comparing with the last run is 15.6's module and its rules: only like with like, and a difference is shown, never a failure.

`project.package` is BUILD and WRITE_FILE, with 15.6's arguments. Output goes to a new folder, `<app data>/projects/<projectId>/builds/<callId>/`, never into the project.
- Our own package command, `ink.package build`, calls the build with a listed scene set. Unity's `build run` is not used: it writes anywhere. `unity build --target` builds in the open Editor AND SWITCHES THE ACTIVE TARGET: whichever way is used, note the target before and put it back, also after a failure.
- Desktop: the build report parsed, then our code starts the program through the launch policy with `-inkFirstFrame`. Only then does our Runtime assembly write one line after the first frame to the log file we named, and quit. No line in 60 seconds, or an unclean exit: the build reads "made, not proven", as in 15.6, never a pass, and its tree is stopped by the id we started. First find out on the licensed machine how a player is told its log file.
- Web preview: turn compression off for a preview, or serve gzip with `Content-Encoding: gzip`. Brotli needs HTTPS. It is served from an origin of its OWN, never the app's: a game is untrusted code. A small server in the tool host, on `127.0.0.1` and a port the system picks, with a random 256-bit path a build compared in constant time; GET only; exact Host check; no cookie read or set; only files of the build report's list; the narrowest content policy that draws the first frame, with `connect-src 'self'`. It closes after 30 minutes or when the author says so. It opens in the author's browser, never in the app window: cookies do not keep ports apart, and only our own window holds the app's. The page says that a new preview forgets the last one's saved game.
- The Pipeline package's runtime server must be OFF in every build. Our package's Editor and test parts must not be in it. Code looks for both in the build report and fails the command when it finds them. So does an Editor patch below the one in `versions.json`: an older player had a flaw that loads a library from its start arguments (CVE-2025-59489).

THE EVIDENCE PACK is 15.6's `evidence.json` (`inkquisitor-evidence` version 1), filled for Unity: tests with counts, pictures, build report, versions, spec and layout hashes. Sentences: "12 of 12 checks passed. That says the level can be walked. It does not say it is good." No percentage.
Help: `docs/user/how-to/game-unity.md` covers the whole phase. That folder is published whole, so its first line says that this is part of the desktop app and not yet released.

LEFT FOR LATER: input scripts, a wandering bot and "play it and tell me" (19.1); Android, iOS and consoles; frame-time budgets as a gate; lighting bakes.

BY HAND. On 6000.3 and 6000.7: a passing level, a level with a hole in the floor, a level with a blocked exit, a Web preview in one browser, a desktop build on the machine's own system. Pass: the two bad levels fail by the right test and name the marker, the preview draws its first frame with no console error, and the active target is what it was. The record holds each command.

TESTS
- Zero tests, a missing report and a cut report each read "Not assessed", never passed.
- Exit code 0 with a failing test in the XML is a failure; exit code 1 with a full, passing XML is NOT_ASSESSED with the reason, never passed.
- Fewer tests run than expected is named.
- An XML with an entity, or over 10 MiB, is refused.
- A script reload during Play Mode loses the job in the fake; our row ends UNKNOWN and is read back.
- A flat grey and a magenta picture are each caught.
- The active build target is put back after success, failure and time-out.
- The build output path is never inside the project.
- The preview server refuses the app's Host, a POST, a path outside its build and a stale random path; it sets no cookie, and after its time it no longer answers.
- A build with no first-frame line in time reads "made, not proven".
- A build report that lists our Editor assembly or the runtime server fails the command.
- `verify.run` cannot start without a BUILD approval; one for run A does not serve run B.
- The page prints no percentage and no "good".
```

### 16.7 The same small loop in Unity (D75, D77, D78, D80)

*Needs: 16.3 with its script, 16.4, 16.6, 15.7 (the rules, the cases, the coverage), and an answer from Unity that covers code in the finished game. 16.5 is not needed. · Real · Reads: "The play kit" in `docs/game/phases/15-unreal.md` (whole, first); 15.7's prompt; `docs/game/research/narrative-game-tools.md` section 2; `unity.md` section 5.*

```text
Build the play kit for Unity: a grey level that is played from its start to an ending, saved, quit and loaded. "The play kit" in docs/game/phases/15-unreal.md says what it does, and 15.7 made the rules, the cases, the coverage and the page. Add no behaviour. If Unity needs a rule to differ, change the section, 15.7's reference and both kits in one pull request. No model call.

FIRST, THE ANSWER. The kit is code of ours that goes into the author's finished game, which is more than typed commands in the Editor. Read Unity's conditions in `docs/game/letters/README.md` (the letter asks this, 10.0). If they do not cover it, stop and ask the owner.

WHERE IT LIVES. In our package, so nothing is copied into the author's scripts and `code.place` is not used:
- `bridges/unity/Core/Play/`: the rules in plain C#, "No Engine References" on. The `Bridges` check runs `tests/fixtures/game/play-cases.json` through it with `dotnet test`; the copy in `Core.Tests/` is held byte for byte to the original.
- `bridges/unity/Runtime/Play/`, assembly `Inkquisitor.Play`: the kit.
- `bridges/unity/Runtime/PlayInk/`, assembly `Inkquisitor.Play.Ink`: the only code that names ink, behind an interface of `Inkquisitor.Play`. A define constraint leaves it out when ink's own Unity package (MIT, 2.0 or later, the author installs it) is not there. Then only Talk is off, and the page says so.
CI has no Unity, so it compiles neither folder under `Runtime/`: the engine record holds them. The README says so.
A new package version reaches the project through 16.2's install screen: the act `bridge.install`, EXEC_CODE, its own approval, a checkpoint, a recompile, and `project.check` reads the version back. A package whose files were changed is TOOL_LIST_CHANGED, as in 15.1. So the author does not edit the kit here; they answer its event. Say this on the page.

IT SLEEPS UNTIL IT IS ASKED. The kit starts only when the project holds `Assets/Inkquisitor/Resources/InkPlay.asset` AND the open scene is one of ours, known by the `InkLevel` component on its root (16.4). Anywhere else it does nothing. It changes no scene in the Editor.

THE PLAY SETTINGS are the section's, by the argument `play` of 15.7, unchanged. Here they are that one asset, with a reference to every data asset, `InkLinks`, `InkConditions` and `InkStoryRefs` besides, so that a build brings the data in (first task 4). Under `play: null` the references are written again too. `makeFirstMap` puts the start scene first in the list that `ink.package build` uses. The kit's words and keys are written once, when the asset is made, then the author's and never ours. `{ remove: true }` takes the asset out (DESTROY), and the kit sleeps. Ledger, checkpoint and read-back as for every other asset.

FIRST TASKS, on 6000.3 and 6000.7, written into docs/game/research/unity-probe.md:
1. In a project that uses the new input package alone, do key presses reach a screen of UI Toolkit in play and in a build? If not, read the keyboard from that package behind a version define.
2. ink 2.0: the type of the imported `main.ink`, how a knot is started by name, how the state is taken as text and given back, and whether a build has it.
3. How a scene that is in no build list is opened during play in the Editor.
4. Does an asset under `Resources` bring every asset it refers to into a build? If not, `ink.package build` adds them by name.

THE PARTS THAT DIFFER FROM UNREAL.
- Markers come from `InkMarker`: type, element, relation, radius. A piece that shows an asset names it in `InkPiece`.
- THE PLAYER. A Unity scene has none. At PLAYER_START the kit makes a plain walker (a capsule, a camera, walking, looking, no jump), but only when no object in the scene has Unity's own tag `Player`. It is a stand-in and the page says so.
- Panels and shapes are 16.4's own meshes. The scene root's `InkLevel` gives the level's id and layout number. Screens are UI Toolkit made by code; a person makes its one settings asset, once, for our package.
- Saves go to the folder Unity gives the game for its own data, two files in turn, renamed into place. In the Web preview a save is NOT_ASSESSED: 16.6 says that a new preview forgets it.
- `InkPlayEvents.Happened(code, id)` is the one event, and `InkPlay.CompleteEncounter(id)` the one call.
- Unity 7 does not reload code when Play starts: every static field is reset, as 16.5 asks of others.

THE KIT'S OWN TESTS are Play Mode tests in the package, run by `verify.run` as part of the suite CHECKS when the kit is on: the cases again, then one small scene made by the test, played by calls to an ending, saved, cleared, loaded. A build holds no test and, when it is a shipping one, no TEST NOTES; 16.6's check looks for both.

TWO ENGINES. One game may be played in both. A save belongs to one engine and is not carried over; the page says so.

LEFT FOR LATER: what the section lists as not done; the bot (19.1).

BY HAND. The author always does this: installs ink's package and lets Unity import the script. THE DONE-TEST, on 6000.3 and 6000.7, with the files of 15.7's `tests/fixtures/game/play-by-hand/`, as a desktop build: try the locked way and see the key's name; take the key; talk to the end; go through; save; quit the program; start it, Continue, and find the same place, key and open way; reach the ending; Quit. Then undo the batch, and the project is byte for byte as before. PASS when all of it holds on both. Commit the record, with a line for the kit.

TESTS (those marked * run in Unity and stand in the record; the rest run in CI)
- Every shared case gives in C# the answer it gives in TypeScript; a copy that differs by one byte fails.
- `InkConditions` rebuilds each condition of the cases; a node whose parent is missing, or stands in a ring, makes it NOT_DECIDED.
- With no `InkPlay.asset`, and in a scene without `InkLevel`, the kit makes no object and reads no key*.
- The kit writes no scene, prefab or script: a plan that changes `play` and no row writes the settings asset and the ledger alone.
- A second plan with nothing changed lists nothing; an author's changed word or key is never put back.
- An edited start level is held as EDITED_BY_HAND; an item set back to open puts its door on `undecided` with `play: null`.
- A scene with an object tagged `Player` gets no walker*.
- Without ink's package everything compiles, and only Talk is off*.
- A way that is NOT_DECIDED stays shut; a spent marker stays spent after a load*.
- A save cut at any byte loads the one before it; another game's or a newer one is refused in words.
- The state after a load is the same, as the section defines it, as before the quit*.
- An item with no shown name shows none, and never its working name; the kit's words are those of `words.ts`.
- A shipping build that holds a test note or a test assembly fails its check, and so does a build without a level the settings name.
- Every static field of `Inkquisitor.Play` has its reset.
- No model module is reached, and no `AiCallLog` row is made by the whole path.
```

### 16.H Harden Phase 16

*Needs: 16.1 to 16.7 · Real · Reads: this file, the engine records, `docs/game/ROADMAP.md` (the shared hardening list).*

```text
Harden Phase 16. First on the fake, in CI; then by hand on 6000.3 and 6000.7.

THE SHARED LIST, H1 to H14, here means:
- H1: the CLI's own server, our preview server and the tool host each refuse another origin and a false Host. Check again that "Allow Browser Clients" stops us.
- H2: a junction inside `Assets/Inkquisitor/` leading out; a `planPath` with `..`.
- H3, H4: an empty allowlist sends nothing; a changed package hash, a changed command list or a Pipeline update turns the adapter to NEEDS_REVIEW.
- H5: as listed. A plan approved, then a hand edit in the Inspector, is STATE_CHANGED.
- H6: kill the Editor, the CLI, the tool host and the app, each between INTENDED and the answer, for data, level, import, compile and build. Every one ends UNKNOWN, then settled by a read-back.
- H7: the disk fills while an asset, a `.meta`, a scene, a checkpoint and a build are written.
- H8: a project at a path with spaces, Cyrillic and Japanese letters, and one longer than 260 characters.
- H9: Editor 6000.8 and CLI 2.0 write nothing without a record; Pipeline 1.1 and an unknown answer format are refused. In words.
- H10: orders planted in an object's name, a log line, a compile error, a test name and a package's display name.
- H11 to H13: as listed. Name `Commands/`, `Runtime/Play/` and `Runtime/PlayInk/` as the folders CI cannot compile, and say what holds them instead.

THIS PHASE'S OWN
1. PERMISSION WITHDRAWN. At WITHDRAWN every Unity command stops, the page says why, nothing is deleted, and the spec still exports.
2. Compile during a command; open a modal dialog and a file picker during each command. Each ends by our deadline.
3. Two Editors on two projects, and the same project opened twice. No write reaches the wrong one.
4. `eval` is never sent: read a full day's process arguments from the by-hand run.
5. The token file: its rights on each system; it is in no copy, checkpoint, log or support bundle. The checkpoint skips `Library/`.
6. No project of ours was made in the cloud, and no telemetry variable is missing from a child.
7. Uninstall our package from a project full of our data. The assets lose their scripts: say so first, and offer "keep the package, remove the connection".
8. A hostile project: an `InitializeOnLoad` script, a package that adds a command with our name, an asset post-processor that edits our files. The read-back must say MISMATCHED.
9. A rollback after the author changed one file: that file is held, the rest go back, both are shown.
10. A build with 16.5's code in it, on both back ends the Editor offers.
11. Someone who did not build it goes from an empty project to a walked level with only `docs/user/how-to/game-unity.md`. Write down where they stopped.
12. Every engine record is made again on the final package hash.
13. BOTH ENGINES. One game, one level, one approved asset version, sent to Unreal and to Unity: the same ids, the same places after each frame's rule, the same size in metres. Rename the level in the bible: both links read "behind". Undo one: the other stands. By hand, where one person has both.
14. THE KIT. 15.H's list of ways to play it badly, done here too. A project with code that starts its own player, its own input and its own first screen: the kit gives way or is refused in words, and never makes a second camera. The package updated while an old save exists: it loads, or is refused in words. The kit taken out: scenes, data and the author's own scripts still open.

End with "Report what you could not verify."
```

## Open questions and risks of this phase

| | What | Owner question |
|---|---|---|
| Permission | Unity's terms ask for prior written authorisation to develop, ship or use an integration, and it can be withdrawn at any time. Everything after 16.1 waits | Q10 |
| Competing products | Unity's terms bar work that competes with its offerings, and Unity now has an idea-to-game tool in closed beta. Counsel and Unity decide | Q10 |
| Runs without a window | Whether one local batch run on a Personal or Pro seat needs a build-server licence was not answered anywhere. The open Editor is the default for that reason | Q10 |
| Signing | Unity says packages must be signed, and signing needs a Unity organisation. Which form keeps the signature is 16.1's question 4 | Q10 |
| Machines | Which licensed machines exist, which systems, and who runs the records. That a write with no current record is refused is answered (Q24, 2026-12-29) | Q23 |
| Order | If the owner wants Unity before Unreal, 15's shared parts (the makers' standing, the named acts, the arguments of `data.apply`, the result shape, pictures, the evidence pack, the code loop, the play kit's rules, cases and page) move here | Q9 |
| Packages by others | glTFast, AI Navigation and the Test Framework are code in the author's project. The install screen treats them as parts of our bridge; the owner may want `docs/game/ROADMAP.md` to say so where it names the two exceptions to EXEC_CODE | |
| First guesses | 5 % magenta, 1 m of fall, 60 s to a first frame and 5,000 rows have no source. The first records tune them | |
| The play kit | It is runtime code in our package, so taking the package out takes the kit out of the game. Whether the kit's keys reach its screens with the new input package alone, and whether ink gives its state back, are 16.7's first tasks. Unity's answer has to cover code of ours inside the author's finished game, not only commands in the Editor | Q10 |
| Code loop | The Unity half of the evaluation runs only on a licensed machine, so its cost is money and a person's time | Q21 |
| Young interface | The Pipeline package and the CLI both changed shape in December 2026. The version table will need care each month | |
| `eval` | Any program running as the author can run code in their open Editor through Unity's own tool. We say it; we cannot close it | |
