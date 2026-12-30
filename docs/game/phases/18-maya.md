# Phase 18 — Maya

*Status: planned, nothing built. Part of [the game and desktop roadmap](../ROADMAP.md); where the two disagree that file wins, and `docs/ROADMAP.md`'s decisions win over both.*

*Written on the least evidence. Re-read this file after 15.H, before starting. Nothing was run in Maya for the research, and no measure of how well models work with Maya was found.*

**Goal.** An author who already has Maya can build a character's rig from a template, have its skin and clips checked by code, and hand it to Unreal or Unity as one asset with one identity. Everybody else loses nothing: Maya is optional.

**Depends on / Unblocks.** 18.1 to 18.4 need 14.H, 13.6 and 10.3. 18.1 uses the makers' standing of 15.1, and 18.2 its channel. 18.3 also needs 14.2, 14.4 and 14.6, and takes over 15.4's FBX reader. 18.4 needs one engine, 15.4 or 16.4; its first pull request needs no Maya and may be built after 14.H. **The release waits for Autodesk's written answer, or counsel's** (Q11), on section 8.3 of its General Terms. Building does not wait. Nothing depends on this phase.

**Exit test.**

| Code proves, in CI with no Maya | A person must see, on a licensed machine |
|---|---|
| The channel against a fake peer on Windows, macOS and Linux | Maya 2026 and 2027 each PASS every command in an engine record |
| Our Python against a `maya.cmds` that refuses unknown commands and flags, on Python 3.10, 3.11 and 3.13 | A rig built from the template bends without tearing at the shoulder, elbow, hip and knee |
| Exported golden files re-read by Blender and by a second reader | The same character moves the right way, at the right height, in one engine |
| No `commandPort`, no raw script and no unsafe file open anywhere | A scene with a planted script node opens and nothing runs |

## What is reused, ported and avoided

| Project | Licence (as recorded) | Class | Used here | Report |
|---|---|---|---|---|
| GG_MayaMCP 0.6.1: `utils/validation.py`, `utils/script_validation.py`, tool schemas | MIT | PORT | 18.2 input checks. Never run it: it opens an open port | maya |
| dcc-mcp-maya 0.9.53: `_native_bridge.py` (605 lines) | MIT | PORT | 18.1, the look at Autodesk's own server | maya |
| dcc-mcp-maya: main-thread queue, list of code-bearing tools | MIT | INSPIRE | 18.2, 18.3. `dcc-mcp-core` is not used as the hub | maya |
| ayon-maya 0.6.17: export and check logic | Apache-2.0 | PORT | 18.3, 18.4. Keep its notice, mark changed files | maya |
| pyblish-base 1.8.12 | LGPL-3.0 with a linking exception | INSPIRE | Collect, check, extract, deliver | maya |
| mGear 5.4.2 or later (5.4.5 seen) | MIT | DEPEND, installed by the author | 18.4 rigs | maya |
| types-maya 0.6.1; ruff, mypy, pytest | MIT (types-maya) | DEPEND, development | `Bridges` check | maya, test-ci-gates |
| ufbx 0.25.0, never below 0.23.1 | MIT or public domain | DEPEND, one C file that we build | 18.3 second reader | asset-pipeline |
| Autodesk's Maya MCP server (2027.3, Tech Preview) | Autodesk's terms, a Trial Version | PROCESS, optional | 18.1, looking only | maya |
| Maya's `commandPort` | part of Maya | AVOID | Any program may send it any command | maya |
| Advanced Skeleton; mayatk; PyMEL; PatrickPalmer/MayaMCP | Non-commercial; MIT with Commons Clause; BSD; MIT | AVOID | Licence, or stale | maya |
| Autodesk/LiveLink; MetaHuman for Maya | MIT; Epic's terms, not opened | AVOID in this phase | Neither 2026 nor 2027 listed; scope and terms unknown | maya |
| Public Docker images with Maya inside | No permission seen | AVOID | Never in our CI | maya, test-ci-gates |

## Subphases

### 18.1 Find Maya, install our module, look at Autodesk's own server (D77, D79, D80)

*Needs: 14.H, 13.4, 13.6, 10.3 (`isTestServer`), 11.5, 15.1 (the makers' standing, the named acts). · Real · Two pull requests: find and install; then the look at Autodesk's server · Reads: `docs/game/research/maya.md` sections 2, 3, 6, 7 and 10; `mcp-router-security.md`.*

```text
Build the first part of the Maya adapter: find installs without starting them, install and remove our module with consent, and say plainly what is known. No scene is changed. No session is driven yet.

THE RELEASE GATE. Autodesk's General Terms, section 8.3, may ask for a developer licence before its programming interface is used in a product that is sold. So this phase is built dark: `MAYA_RELEASED = false` in `src/lib/game/release.ts`, in the shape of `PATTERNS_RELEASED` (src/lib/patterns/release.ts). It is reachable only where `isTestServer()` lets unreleased switches run. A test refuses `true` unless the outcome word for Autodesk in `docs/game/letters/README.md` (10.0) is ALLOWED or ALLOWED_WITH_CONDITIONS and AUTODESK, a new row, is ALLOWED in `src/lib/tools/vendor-standing.ts` (15.1 made it: WAITING | ALLOWED | REFUSED | WITHDRAWN). While it waits, building and testing go on; at REFUSED or WITHDRAWN nothing connects.

FINDING. 13.4's `src/lib/tools/discovery/maya.ts` finds the programs without starting them. Add the exact version (2027.3, not 2027), the edition and the state of our module. The adapter's `discover` asks 13.4's `ToolAsked.find(signal)` (`src/app-layer/tool-host/deps.ts`), which answers every version UNTESTED; which ones we support is the table below. Right before every `launchTool`, `ToolAsked.mayStart` (13.4's `mayStartNow`) is asked about the very file that is started, `mayapy` too. `src/lib/tools/adapters/maya/versions.ts`:

| Maya | Python | Ours |
|---|---|---|
| 2025, 2026, 2027 | 3.11, 3.11, 3.13 | supported |
| 2024 | 3.10 | best effort: UNTESTED until a record exists |
| older, or unknown | | refused in words |
| Maya Creative | | "Not supported: it cannot load add-ons" |

How the edition can be told from disk is UNVERIFIED. First task: look on a real machine. If it cannot be told, the module reports it at 18.2's first connect and the page says "Edition not known yet".

THE WORDS ON THE TOOLS PAGE (13.4) are separate facts, never one light: "Found: Maya 2027.3", "Bridge: in place / not there / changed / not checked", "Session: connected / not connected", "Licence: not known until a job runs". One line below: "Maya is made by Autodesk. We are not connected with Autodesk. You need your own licence." No Autodesk logo, icon, file or script is shipped.

THE MODULE, `bridges/maya/` (MIT, its own LICENSE):
- `inkquisitor.mod`; `plug-ins/inkquisitor_bridge.py` (a stub that loads nothing until asked); `python/ink_core/` (protocol, plans, comparison, the transform: imports no `maya`); `python/ink_maya/` (the thin shell that does).
- Pure Python, no packages, one source for 3.10, 3.11 and 3.13. ruff, mypy with types-maya 0.6.1, pytest, pinned by hash, in the `Bridges` check of 14.2, which runs with no Maya. Ubuntu 26.04 brings 3.11 and 3.13; get 3.10 through setup-python, and choose each by name.
- NEVER touch `userSetup.py` or `Maya.env`.

INSTALLING is EXEC_CODE, the "own bridge" exception, by 15.1's named acts `bridge.install` and `bridge.remove`: one screen, every file with its full path, the package hash, one approval. It writes OUTSIDE any game project, so `resolveProjectPath` and 13.3's checkpoint do not cover it. `src/lib/tools/adapters/maya/install.ts` has rules of its own: two places and no other, a versioned folder in the app's data and one `inkquisitor.mod` in the author's Maya modules folder; no link followed; a file there that is not ours is never written over; the list of files and hashes kept in `installed.json` beside our folder. FIRST TASK: find out, on the real machine and for each version, which modules folder Maya reads. Maya asks before it loads an add-on from outside its trusted folders. Say so BEFORE: "Maya will ask whether to allow our add-on. That question is right. Choose Allow only if you started this." Never switch that question off. "Remove" deletes the `.mod` file and our folder, only while their hashes are ours.

AUTODESK'S OWN SERVER (2027.3), optional and for LOOKING. Port the checks of `_native_bridge.py` from dcc-mcp-maya (MIT; the commit in docs/carve-manifest.md, the credit in NOTICE) into `src/lib/tools/adapters/maya/native-look.ts`, on `src/lib/tools/mcp-client.ts`. It says whether something answers on 127.0.0.1, ports 27210 to 27219. If the author pastes the token of a "Connect" entry, it may read version, add-ons, objects and units, through a list of exact tool names taken from a real session.
- 13.6's client takes a server only from a constant, `McpServer`. Add one, `autodesk-maya`: 127.0.0.1, `/mcp`, a pinned tool list. Its HTTP transport is one `url` and sends no token, so add two members to it: the ports to try, these ten and no other, and `bearer: 'ASKED'`, which says that the author is asked for a token at each look. The token itself is never part of the constant. A tool list that differs is NEEDS_REVIEW and nothing is called.
- THE TOKEN goes from the window to the tool host by the shell's channel, as 11.4's model key does: one new preload function, `giveMayaToken`, which moves 11.5's test of the exact list. Never an HTTP route, a job payload, a row, a file or a log. It lives in the tool host's memory until the look ends. With `npm run local` this part is not offered.
- These protocol facts come from a third party, not from Autodesk: test them first, and drop the feature if they are wrong.
- Never open the server by script, never call its script tool, never set or name a level above 2 of `ADSK_MAYA_MCP_LEVEL_BRIDGE`. Advise "Connect", which makes a new token each time, not "Demand".
- It is a preview Autodesk may end at any time. Nothing of ours may need it.

A SCENE FILE IS CODE. `.ma` and `.mb` files can hold script nodes, and Maya runs them unless told not to. So in 18.1 the app reads no scene. It shows one piece of advice for scenes the author opens: set Maya's preference for script nodes to "Check before executing (secure)".

SECURITY CHECKS (THE SECURITY CHECKS COVER WHAT WE ADD): the module's Python is read by CodeQL, and its package lock by 14.2's Python audit, which finds it by itself. Show both in the pull request.

LEFT FOR LATER: "propose a script, the artist clicks Run" through Autodesk's server. It needs our shell to host MCP Apps in a frame with its own origin. Written down in the implementation note, not built.

BY HAND. On Windows 11 with 2026 and 2027 (macOS 14 or later when there is one): find both, install, see Maya's question, load, remove. Try the look at Autodesk's server on 2027.3. Pass: removal leaves no file of ours, `userSetup.py` has its first bytes, and Maya starts clean. `npm run engine:record -- --tool maya --role <role>` writes the record (add a Maya recorder to `RECORDERS` in `src/lib/tools/record-run.ts`). As in 15.1, it works only in a new scene and a temporary project it makes itself, because a write with no record is refused everywhere else.

TESTS
- Finding starts no process (spy on spawn) and reads no scene.
- A folder of the right name with no Maya inside is not found.
- Creative reads "Not supported", never "limited".
- A found install never makes the page say "licensed" or "ready".
- Install writes exactly the listed files; remove takes exactly those and stops at a changed one.
- No file under bridges/maya/ names `userSetup`, `commandPort`, `mcpBridge(open` or level 3.
- A foreign `inkquisitor.mod`, or a modules folder that is a link, stops the install with nothing written.
- The native look sends only names on its list; an empty list and a changed tool list send nothing; the token is in no log, row, file, payload or HTTP request to our server.
- MAYA_RELEASED cannot be true while Autodesk's outcome word is NOT_SENT, SENT, REFUSED or WITHDRAWN.
- ink_core imports no `maya` module on 3.10, 3.11 and 3.13.
```

### 18.2 The channel: Maya calls us (D77, D78)

*Needs: 18.1, 14.4 (the FBX export), 15.1 (its channel module). · Real · Two pull requests: the channel and the reading commands; then the import · Reads: `maya.md` sections 4 to 6; `game-spec-and-bridge-contract.md` sections 4 to 6.*

```text
Connect the author's OPEN Maya to the tool host, with typed commands and nothing else: `project.check`, `scene.describe`, `views.capture`, `asset.validate` and `asset.import`. Batch work is 18.3, rigs are 18.4.

MAYA DIALS US. It opens no port. Use `src/lib/tools/bridge-channel.ts` (15.1): a named pipe on Windows, a UNIX socket on macOS and Linux, loopback TCP on a random port as the fallback; one 256-bit secret a launch in a file only the user can read; each side proves itself with 15.1's HMAC over its role, both nonces and the link's `projectFileId`, compared in constant time, before anything private is sent; HTTP-like openings and any `Origin` closed; one JSON object a line, at most 4 MiB. If 15.1 left something Unreal-only in it, take it out here. The adapter itself is built over the shared `ChannelAdapter` of `src/lib/tools/channel.ts` and joins `offerTools` with `ours: false`, as 15.1's does.
- 15.1's plugin finds its channel file by the project folder it stands in. Maya stands in none. So "Connect Maya" on the Engine page writes `maya.json` in 15.1's `channels/` folder, for this user only: address, secret, `projectFileId`. The game's title crosses after the handshake, never in the file. Our module finds it by that folder's fixed place. It is deleted when the host stops.
- WHICH PROJECT. A run reads its tool and its connection from its `GameProjectLink`, so a Maya run on a link made for Unreal or Unity is refused. Decide first, and write it down: the author links a folder for Maya, as for Blender (one folder holds one live link, so it is another folder than the engine's), or the run names its own tool and connection, in new columns of `AgentRun`. With no link the page asks for a folder first.
- Never `commandPort`: Autodesk's manual says it needs no user identification and allows every command.
- The author starts it: a shelf button of ours, "Connect to Inkquisitor". It shows the app's name, the project's name and "Disconnect". Nothing connects when Maya starts.
- Check early, on the real machine: can Python in Maya read and write one pipe handle at the same time from two threads? If not, use loopback TCP on Windows and write it down.

THREADS. Maya's interface must be used on the main thread. The socket thread hands work over with `maya.utils.executeInMainThreadWithResult`, one job at a time. It beats every 5 s and says how long ago the main thread last ran. Beats with a silent main thread for 15 s: `busy: DIALOG_OPEN`, worded "Maya is waiting for you: look for an open window". No beat for 20 s: NOT_CONNECTED.

TYPED COMMANDS ONLY.
- `python/ink_maya/commands/<id>.py`: one reviewed file a command, a registry of exact ids, each with its hash. The hello message sends the registry's hash; a difference from the shipped one is TOOL_LIST_CHANGED and the adapter is off.
- Arguments are parsed by our own strict checks, with ideas and code from GG_MayaMCP's `validation.py` (MIT; NOTICE and docs/carve-manifest.md).
- `tests/guards/bridges-run-typed-commands.test.ts` (10.1) refuses `exec`, `eval`, `compile` and `os.system`. Add for bridges/maya/: `maya.mel.eval`, `cmds.evalDeferred` with a string, `cmds.python`, `subprocess`, `commandPort`, and `cmds.file` anywhere but in `python/ink_maya/files.py`. A MEL-only command (the FBX ones of 18.3) goes through one wrapper with a closed list of names and typed values, the one named exception.

READ THE FRAME FIRST. `project.check` reads up axis, linear unit, angular unit, frame rate, version, edition, loaded add-ons, unsaved state. Our position in metres (x, y, z) is (x, y, z) x 100 in a Y-up, centimetre scene, with the same quaternion. A Z-up scene, or another unit, is refused for a write, with both values named. We never change the author's scene settings. Fixture: the marker model (1 x 2 x 3 m, `src/lib/game/marker-model.ts`) at (2, 0, 3) turned +30 degrees reads (200, 0, 300) cm, (0, 0.258819, 0, 0.965926), +30 degrees, size (100, 200, 300) cm, and its three named ends where `MARKER_ENDS` puts them.

`scene.describe`: at most 2,000 objects with our ids, a state hash, `truncated` said. Where that hash takes in the linked folder, it leaves out `.inkquisitor/local` and the folders of version control (`.git` and the others of `src/lib/tools/checkpoint/caches.ts`): a checkpoint writes a mark there between the author's yes and the change. The shared suite checks it. `views.capture`: a playblast from a fixed camera, PNG, 1280 x 720, needs this open session; one flat colour fails. 13.1 takes at most six named places; use 15.6's marker argument for up to 12 if it has landed. `asset.validate`: the checks of 14.1 that can be read in a scene. In 13.1 it needs a model file: let `file` be null for the open scene, and move the command's version and `COMMAND_CATALOGUE_VERSION`.

`asset.import` is WRITE_SCENE. It brings an approved asset version, or the marker model, into the open scene:
- refused with UNSAVED_WORK while the scene has unsaved changes. We never save for the author. Our own import leaves the scene unsaved, so a second one waits until they save or undo: the page says so after the first;
- the checkpoint is still taken. The dry run's `writes` names the scene's own file when it lies in the linked folder, as 13.1's contract asks, though the import itself writes nothing on the disk; otherwise it is empty. The way back is Maya's own undo; the plan says that;
- one undo chunk, named "Inkquisitor: <asset key>", closed in a `finally`;
- everything under one group in a namespace of ours, with `inkId` and the version hash as attributes;
- FBX and GLB never as a Maya scene. EVERY open, import and reference goes through `files.py`, which always passes `executeScriptNodes=False`. Maya's own default is to run them.
- Which GLB importer a plain Maya brings is UNVERIFIED: look first. The fallback is an FBX of the same version: a third preset, MAYA (Y up, centimetres), in the runner's `export.fbx` (14.4), `UNCONFIRMED` until the marker reads back. A Blender FBX may carry a scale of 100 on its top node: look for that first.
- The read-back compares size, place, turn, ids and triangle count. One undo takes all of it away; that is checked too.

A CHANGED SCENE since the dry run is STATE_CHANGED. A lost answer is UNKNOWN and only a read-back settles it. The last 200 `callId`s are kept in the module; a repeat is refused.

WHAT LEAVES THE MACHINE. Nothing here calls a model. If a scene summary is ever sent to one, the author sees it first; that needs a prompt and a decision of its own.

THE FAKES. `tests/fakes/engines/maya/`: a peer over the real socket, on all three systems, with the usual bad modes. `bridges/maya/tests/fake_maya/`: a recording `maya.cmds` that REFUSES an unknown command or flag, its list taken from types-maya and marked as such. A green fake proves what we send, not that Maya takes it.

LEFT FOR LATER: `level.greybox` in Maya; a live link that follows the author's edits.

BY HAND. On 2026 and 2027, English and one other interface language: connect, look, import the marker, compare its picture with Blender's, undo, try an import with unsaved work, open a dialog during a call. Pass: the numbers above, one undo removes all, and nothing of ours is left. Commit the record.

TESTS
- A wrong HMAC, a replayed nonce, a second peer for the same session and an HTTP opening are each closed with nothing run.
- An id not in the registry is UNSUPPORTED_COMMAND, on both sides.
- One byte changed in a command file turns the adapter off.
- The adapter passes `tests/helpers/adapter-contract.ts` on the fake peer.
- The guard catches a planted `eval(`, a `cmds.file(` outside `files.py` and a MEL string; every call `files.py` makes carries `executeScriptNodes=False`.
- The fake refuses a flag that types-maya does not know.
- A Z-up scene and an inch scene are refused for a write, and still described.
- Unsaved work refuses the import before anything is made.
- An exception in the middle of an import closes the undo chunk and leaves an empty group list.
- A silent main thread with beats reads DIALOG_OPEN; no beats read NOT_CONNECTED.
- The marker's numbers come out equal from Python and from src/lib/game/transform.ts, on 500 random turns.
- With no channel file, or one left by a host that stopped, the button says "Inkquisitor is not waiting for Maya" and nothing is sent.
- The secret is in no log, table row, job file or checkpoint.
```

### 18.3 The batch worker: export and check with no window (D77, D78)

*Needs: 18.2, 14.2, 14.4, 14.6; 15.4's FBX reader, if it was built. · Real · Two pull requests: the two outside readers and the FBX comparison, with no Maya; then the worker · Reads: `maya.md` sections 6 to 8 and 10; `asset-pipeline.md` sections 5 and 11; `blender-runner-proof.md`.*

```text
Build the `mayapy` worker: it takes a copy of one Maya scene, checks it, and writes one FBX. It never builds, cleans or renders. Mesh cleaning, UVs, LODs, collision and pictures stay with Blender, which is free and runs in CI.

THE PROCESS (`src/lib/tools/adapters/maya/batch.ts`, in the tool host only; the shape is 14.2's runner, started through `src/lib/tools/launch.ts`).
- The `mayapy` of a found install, an argument array, no shell, an environment of our own, `python/ink_maya/batch/run.py <job folder>`. One job a process.
- ONE AT A TIME on the machine (`MAYA_BATCH_CONCURRENCY = 1`): `maya.standalone.initialize()` checks out a licence, as Autodesk's 2027 manual says. `uninitialize()` runs in a `finally`. The page says before the first job: "This uses your Maya licence while it runs."
- `mayapy` may load the author's own start-up script, modules and preferences. Nobody checked. FIRST TASK: look, then start it with an empty private `MAYA_APP_DIR` and only our module, or whatever really keeps them out. Plant a `userSetup.py` that writes a file; if it runs, stop and report.
- UNVERIFIED: whether a job blocks the author when Maya is already open. Forum posts and the manual disagree. Measure it on the licensed machine (Q23), with a named-user licence and any other kind there is. If it blocks, the job waits until Maya is closed and says so. No licence: LICENCE_UNAVAILABLE in the result, shown as TOOL_ERROR with its own words, never tried again by itself.
- The main loop drains its own queue: `executeInMainThreadWithResult` does not work in batch.
- Limits, first guesses to tune with the first records: 10 minutes (the script stops itself at 9, so that the licence goes back), 8 GB of memory watched, 512 MiB of input, 2 million triangles. On a limit the whole process tree is killed by the ids we started, never by the name "maya".
- The job folder is new and empty: `job.json` (strict, at most 1 MiB), `in/`, `out/`, `result.json` written last through a rename. `inkquisitor-maya-job` version 1, a strict schema on both sides, in the shape of 14.2's. Trust the result file and the hashes, not the exit code. No result file: UNKNOWN when it ran, and nothing is taken from `out/`.

THE INPUT is the author's scene, chosen as 14.6 chooses a file (a handle, never a path from the page) with its three answers on origin and licence, and COPIED into `in/`; the original is only read. `.ma`, `.mb` or `.fbx`. Opened with `executeScriptNodes=False`, no references followed outside `in/` (each missing one is listed by name), no unknown add-on loaded. A scene saved by a newer Maya is refused in words. A file whose bytes change between copy and open is refused by its hash.

In 13.1 the `file` of `asset.validate` takes `.glb`, `.gltf` and `.fbx` only: add `.ma` and `.mb` and move the command's version and `COMMAND_CATALOGUE_VERSION`, or do not name the copied input by this argument.

`asset.validate` in batch, each PASS, WARN, FAIL, NOT_APPLICABLE or NOT_ASSESSED, with the object, the value and the limit:
- up axis Y, unit centimetre, frame rate;
- no unknown nodes, no leftover namespaces, no script nodes (named, not run), no missing textures;
- triangles, open edges, zero-size faces, loose points, frozen scale;
- size within 10 % of the asset's brief.
Take the check LOGIC from ayon-maya (Apache-2.0, at a recorded commit) and write our own frame. Its files inherit from its core and do not lift whole. NOTICE, the manifest and a "changed" line in each file.

`asset.export` to FBX, through the documented FBX commands. SET EVERY OPTION, EACH TIME: skins, shapes, smoothing groups, tangents, triangulate, input connections off, embedded textures off, `FBXExportUpAxis y`, `FBXExportFileVersion` (one pinned value), bake on with start, end and step, `FBXExportSplitAnimationIntoTakes` with the clip list. Then read each option back and store it. The author's own saved export settings must not change the file. Clips are takes with typed names, first and last frame; the Game Exporter window is not used. Masters keep their skin weights; no constraint, no camera, no light goes out.
- NOT Autodesk's FBX SDK. NOT USD in version 1.
- Two exports of one scene need not have the same bytes. Reuse goes by `recipeSha256` (input hashes, tool and exact version, options, our version).

THE TOOL THAT WROTE A FILE NEVER VOUCHES FOR IT. The first pull request builds two other readers, tested on FBX files that Blender wrote:
- `desktop/native/fbx-read/`: the small program around ufbx that 15.4's last pull request makes. If that was left out, make it here as 15.4 describes it. It now reads rigs too. FBX in, bounded JSON out: objects, triangles, materials, joints with parents, clips, sizes, the maker's name. External files off, a memory limit of its own, counts before it loads. A separate process through the launch policy, since hostile files have overflowed older versions. CI builds it for the three systems and 11.5's package carries it.
- The Blender runner: `asset.import` learns an FBX it did not write (static files may be there from 15.4) with its joints, and `export.gltf` learns a skeleton and its clips, each a new command version. Today `export.gltf` leaves every animation out and says so. No report shows that a skeleton survives this road, so prove it first; if it does not, stop and report before the worker is built. The edit makes the Blender records stale. A rigged model does not go through `asset.prepare` (14.4), which refuses one under `RIGGED_MODEL`, in the app and in the runner: nothing here lifts that.
Compare both with the Maya report: objects, triangles, materials, joints, clip count, length and rate, size in metres within 0.1 %. Maya writes centimetres into the mesh and Blender's files often carry a scale of 100, so a wrong scale is looked for first. A known-height figure of 1.80 m goes through once a version.
THE VERSION. 14.1's checks read `.glb` alone, so the runner makes one. Any other file that this version's own job did not make beside a GLB is `opens` NOT_ASSESSED (`src/lib/game/asset/checks/judge.ts`) and holds the whole version back. One that it did (14.4: an FBX or a PNG listed in the manifest's `prepared.beside`, by its path and its hash) passes `opens` as MEASURED_AS_GLB and is held to the GLB it names by `figures_of_glb`. `FILE_FORMATS` has no `ma` or `mb`. A path's level is read as `_LOD<n>` in capitals alone (`levelOf` in the same file). So first teach the checks what is asked of a source scene and of an FBX that no job of ours made beside a GLB, building on what 14.4 did for its own, and add the two formats to `inkquisitor-asset`: a new format version if 15.4 or 16.4 has written a file into a project by then, with version 1 still read. A file nobody looked at still holds the version back. A new `GameAssetVersion` holds the scene's copy as `source`, the GLB as `master`, and for a rigged model the FBX as `engine-unity` and `engine-unreal`; a static one goes on through 14.4. Origin IMPORTED, or EDITED with `parentId` when it began as one of our versions. Code takes it to CHECKED or CHECK_FAILED. A person approves it.

GOLDEN FILES. Three small scenes of our own (a crate, a jointed arm, a 2-clip pendulum), made once on a licensed Maya, exported and committed with their reports. CI re-reads the FBX on every pull request.

LEFT FOR LATER: USD, glTF from Maya, playblast in batch (there is no viewport), Arnold (batch rendering needs a paid licence).

BY HAND. On 2026 and 2027: the three golden scenes and one real scene of the author's; one with a planted script node that would write a file; Maya open while a job runs; no licence. Pass: nothing was written by the planted node, the counts agree in all three readers, and the licence question has an answer in the implementation note. Commit the record.

TESTS
- A second job waits for the first.
- `uninitialize()` runs when the job throws, when it is refused and when it stops itself at its own time limit (on the fake).
- A killed worker leaves UNKNOWN, no asset version, and a free slot.
- An `out/` file with no line in `result.json`, or with another hash, is refused.
- `job.json` with an unknown member, an absolute path or `..` is refused before Maya starts.
- The script-node scene is listed as FAIL and our open call carries the flag.
- An export with one option not set, or read back with another value, is refused.
- The golden files give the same counts, names, parents and sizes in Blender and in ufbx.
- A file 100 times too large or too small is a FAIL that names the scale.
- An FBX past the triangle bound, one cut in half and one that names an outside file are each refused by the ufbx program, and the host lives.
- An asset version from here can never be APPROVED by code, and one with no licence answer cannot be approved for an engine.
- A read-back that looked at nothing is NOT_ASSESSED.
- The author's original scene keeps its hash and its modified time.
```

### 18.4 A rig from a template, its skin and its clips (D74, D77)

*Needs: 14.4 and 14.6 for the first pull request; 18.3 and 15.4 or 16.4 for the second. · Real · Two pull requests: the contract, the form and the checks with no Maya; then the build and the engine · Reads: `maya.md` sections 8 and 9; `asset-pipeline.md` sections 4, 9 and 11.*

```text
Build `rig.build` in the Maya worker: a two-legged character's rig from OUR template, driven by mGear, which the author installs. Then check skin and clips, and hand the character to one engine. No model is called: a person fills a short form, code builds, a person approves.

A CHARACTER CONTRACT FIRST, with no Maya in it. Work in `src/lib/game/asset/` (14.1). Use the members 14.1 already has; a member that is missing makes `inkquisitor-asset` format version 2, with version 1 still read:
- `skeletons/ink-biped-1.json`: our own skeleton table: joint name, parent, side, whether it bends. One root on the floor under the hips. At most 80 joints (a first guess). Names are ours and plain (`root`, `hips`, `spine_01`, `upper_arm_l`). A test-only script in `bridges/blender/tests/` builds a fixture from it and proves the table before Maya sees it.
- `skeletonId`, `clips[]` (name, first and last frame, rate, loop, root motion), `influencesMax` 4, since both engines' glTF importers stop at four.
- Nobody looked up the joint names the engines' own skeletons want. `mapsTo` stays empty until someone does.
- WHO MADE THE RIG DOES NOT MATTER. This first pull request needs no Maya, no Autodesk answer and not 18.3: only 14.4 and 14.6. It also takes a rigged GLB the author made in Blender, or bought, through 14.6, and judges it by the same table and the checks below that a GLB can show. So an author with no Maya can still give a character a body. Such a file goes to an engine only after the second pull request, or 15.4 or 16.4, has measured a rigged GLB route there: no report has. Until then it can be checked, looked at and kept.

THE FORM ("Plan a rig"), on the asset's page (THE NEW-PAGE CHECKLIST). Its values are the typed args of the `rig.build` call and go into the version's recipe; there is no new table. 13.1 lists `rig.build` with `args: 'LATER'`: write the schema here and move `COMMAND_CATALOGUE_VERSION`. The ASSET entry has `skeleton` = `rigged` and `depicts` a CHARACTER. Beside it, read only: the character's `physical_presence`. Typed: height in metres (from the ASSET entry's `height_metres` when it has one), build (slight, average, heavy), shoulder width, arm and leg length as a percentage of the template, neck, hands (five fingers, three, mitten), tail yes or no. Each has a range. Four legs, wings and faces: "Not yet." The plan shows the joints as a line drawing. The author approves the plan by its hash.

THE TEMPLATE, `bridges/maya/templates/ink-biped-1/`: a guide in mGear's own template format, drawn by us, plus `driver.py`, which sets the guide from the form's values, builds, and renames the joints to the table. mGear itself is never shipped or copied. Require 5.4.2 or later: 5.4.0 fixed crashes when building in `mayapy`, by its release log. 18.3 keeps the author's modules out, so mGear's own folder is let in by name, for this job alone. FIRST TASK: build the template in `mayapy` on 2026 and 2027. If it crashes, the build runs in the open session through 18.2, and the page says a window is needed. On macOS test the RBF weight driver too: it has been a separate install.
mGear missing or too old: "This needs mGear 5.4.2 or later, a free add-on by others. Get it from its own page." We do not install it.

`rig.build` works in the job folder, on a copy: import the approved mesh, place the guide, build, bind the skin with at most 4 influences, delete the guide, save a new `.mb`, export through 18.3. The result is a new version, EDITED, with the mesh's version as `parentId`. Its effect on the project is none. The author may finish the master by hand; it is checked the same way when it comes back. Clips are the author's own, made in Maya. We ship one short walk of ours for the tests.

CONVERT ONCE. Y up, front +Z, centimetres in Maya. Units and axes change once, at export or at import, and the record says which. The Blender steps that make a static model ready (14.4's `asset.prepare`) refuse a skinned one, and one with moving shapes or any animation in the file, under `RIGGED_MODEL`: before Blender starts (`skinned` and `moves` of the pre-read, `src/lib/game/asset/prefilter.ts`) and again in the runner (`flesh.still_meshes`). Keep that refusal on both sides, or the character is turned twice.

CHECKS, in Maya and then outside it:
| What | Pass |
|---|---|
| Joints | one root; names, parents and sides as in the table; no unknown or namespaced node; a bind pose |
| Skin | every point weighted; sums to 1 within 0.001; at most 4 influences; no weight on a joint outside the table |
| Rest pose | no joint turned by surprise: compared with the table within 0.1 degree |
| Clips | keys baked; rate and range as asked; a loop's last pose equals its first within 0.1 degree and 1 mm; root motion only on the root |
| Bends | shoulder, elbow, hip, knee, spine to fixed angles: no triangle inside out, volume at the joint above 60 % of rest (a first guess, tune it) |
Then Blender and ufbx read the file again: joint count, names, parents, rest places, clip lengths. A sheet of ten poses is drawn in Blender for a person's eyes.

INTO ONE ENGINE. The skinned asset goes through 15.4 or 16.4, whichever stands. Read back there: joint count, names, clip count and lengths, height within 0.1 %, one clip played to its end. Both take Maya's own FBX: Unreal by 15.4's rigged route; Unity by its own importer, a skinned route added to 16.4 with an axis setting measured for it, never the one of static files. The other engine is a second record.

TWO TRIES WITH A STOP RULE, on 2026 and 2027, a written result each: can Quick Rig, and can a HumanIK retarget, be run by script with no window? Autodesk documents no script entry for either. If one needs a window or an undocumented call, STOP: write a guided step instead (what to click, what to save) and let the same checks judge the file. No file of Autodesk's is copied, `quickRigUI.py` included. The Skin Tools bundled with 2027 have a Python interface: try a weight mirror with it.

LEFT FOR LATER: faces, four legs, MetaHuman, cloth, sharing clips between characters.

BY HAND. Two characters of different height and build, on 2026 and 2027. A person who rigs looks at the ten poses, moves the controls, and plays the walk in the engine. Pass: no tearing, feet on the floor, right way round, right height, and the person writes one sentence on what they would mend. Commit the record.

TESTS
- The form's bounds are held on the server; a height of 0 and of 40 m are refused.
- The same form gives the same plan hash; one changed value gives another.
- A plan approved, then changed, does not build.
- A mesh version that is not APPROVED does not build.
- mGear 5.4.1, or none, is refused in words before the licence is taken.
- A planted skeleton with a renamed, extra, missing or re-parented joint fails and names it.
- Weights that sum to 0.98, five influences and one unweighted point each fail.
- A loop that ends 2 degrees off is a FAIL; a clip not marked as a loop is not judged as one.
- 14.4's straightening refuses a skinned file.
- An asset file of format version 1 still parses.
- No character name from the bible is in a joint name or a log line, and `physical_presence` is in no job file.
- A rigged GLB from Blender that fits the table is CHECKED with no Maya on the machine; it goes to no engine whose rigged GLB route is unmeasured.
- A build that never ran in a real Maya of that version reads "not checked on this version".
```

### 18.H Harden Phase 18

*Needs: 18.1 to 18.4 · Real · Reads: this file, the engine records, `docs/game/ROADMAP.md` (the shared hardening list).*

```text
Harden Phase 18. First on the fakes, in CI; then by hand on Maya 2026 and 2027.

THE SHARED LIST, H1 to H14, here means:
- H1: only on the TCP fallback and on Autodesk's optional server. A page's request to either is closed.
- H2: a `.mod` file, a job folder and a texture path that lead out through a link or junction.
- H3: a changed command file, a changed module and a changed tool list of Autodesk's.
- H4: an empty registry runs nothing; an empty tool list asks Autodesk's server nothing.
- H5: as listed. A plan approved, then an object moved in the viewport, is STATE_CHANGED.
- H6: kill Maya, `mayapy`, the tool host and the app between INTENDED and the answer, for an import, an export and a rig.
- H7: the disk fills while an FBX, a master scene and a result file are written.
- H8: job, project and user folders with spaces, Bulgarian and Japanese letters, and over 260 characters. A UNIX socket's path has a shorter limit: measure it.
- H9: Maya 2028, 2023, and a future minor version.
- H10: orders planted in a node name, a namespace, a file comment, an add-on's name and an error.
- H11 to H13: as listed. Check that `ink_maya/` is held by the fake alone, and say so on the page.

THIS PHASE'S OWN
1. A hostile peer: wrong secret, right secret after a restart, a second session with the first one's nonce, 10,000 openings a minute, a half message held open.
2. A set of hostile scenes: script nodes of each kind, a reference to a network path, an expression that starts a program, a callback, and a `userSetup.py` that writes a file. Open each through every path we have. Nothing runs, nothing is fetched.
3. Unsaved work, a scene locked by another program, and a scene saved while a job copies it.
4. The licence is given back after each kind of end, a killed process included. Measure how long Autodesk's service keeps it.
5. Two Maya sessions of two versions, both connected. No command reaches the wrong one.
6. Maya in two interface languages: no check reads a translated name or message.
7. Autodesk's server vanishes overnight, or answers in another shape: the page says so and nothing else changes.
8. Autodesk says no. With AUTODESK at REFUSED, the module is off, the author keeps every file made, and "Remove" still works.
9. No Maya at all: every page, plan and export of Phases 12 to 16 reads the same as before this phase.
10. `git grep` over the packaged app: no file, icon or text of Autodesk's or mGear's.
11. Every engine record is made again on the final hashes. Help page: `docs/user/how-to/game-maya.md`; that folder is published whole, so its first line says the feature is not yet released.

End with "Report what you could not verify."
```

## Open questions and risks of this phase

| | What | Owner question |
|---|---|---|
| Developer licence | Section 8.3 of Autodesk's terms may reach a module that is sold with a product. The text was read only in extracts. Counsel should read the original | Q11 |
| Is it wanted? | Maya is not in the first releases. If few authors have it, stop after 18.3: checking and exporting a scene is useful alone | Q13 |
| Machines | Which licensed machine, which versions, and a person who can judge a rig | Q23 |
| No current record | A write is refused, a read is marked: answered (2026-12-29). Two Maya versions double the work each time the module changes | Q24 |
| The licence and a second program | Whether a batch job blocks an open Maya is not known. 18.3 measures it first | |
| First guesses | 10 minutes, 8 GB, 80 joints and 60 % of volume have no source. The first records tune them | |
| mGear in batch | Its release log says the crashes are mended. Nobody here saw it. The fallback needs an open window | |
| Quality | Placement of joints on a mesh of unknown shape is the weak point. A person finishes the rig; we do not promise a ready character | |
| A skeleton through Blender | FBX from Maya to GLB through Blender was never tried with joints and clips. 18.3 proves it before anything rests on it | |
| Preview server | Autodesk's own server is a preview it may end. Nothing here rests on it | |
