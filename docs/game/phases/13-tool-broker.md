# Phase 13 — The tool broker

*Status: 13.1 to 13.4 and 13.6 are built (2026-12-29); 13.5 and 13.H are planned. Part of [the game and desktop roadmap](../ROADMAP.md); where the two disagree that file wins, and `docs/ROADMAP.md`'s decisions win over both.*

**Goal.** The author can see which tools are on the machine, read a plan of what will change, approve it, watch it run, and take it back. All of it is proven on a fake tool. No real engine is started in this phase.

**Depends on / Unblocks.** 13.1 needs 10.1. 13.2 needs 13.1 and 10.3. 13.3 and 13.4 need 13.1, and 13.2 for their rows and the process they run in. 13.5 needs 13.2, 13.3 and 10.4. 13.6 needs 13.2. Unblocks 14.1 (13.1 to 13.3), 14.2 (13.2 to 13.4), 15.1 (13.3, 13.4, 13.6), 15.5 and 16.5 (13.5), 16.1 (13.6), 16.3 (13.3), 17.5 (13.2, 13.6), 18.1 (13.4, 13.6), 19.2 (13.2), 19.5 and 19.6 (13.H). It can be built beside Phase 12: nothing here needs a game kind. The Engine page needs the wording file and the `GAME` switch of 12.1; 13.2 says what to do before they exist.

**Exit test.**
- Code proves: on the fake tool, a plan is shown, approved, run and rolled back, and the project folder is then byte for byte what it was. Every outcome (done, half done, failed, unknown) has been forced once. A killed tool host leaves no call reading as done.
- A person must see: on a real Windows machine and a real Mac, the Tools page names the programs that are there and says "not found" for the rest.

## What is reused, ported and avoided

| What | Licence in the reports | How | Where | Report |
|---|---|---|---|---|
| [GitHub Desktop](https://github.com/desktop/desktop), `app/src/lib/editors/{win32,darwin,linux}.ts` | MIT | PORT the shape | 13.4 | local-first-apps |
| [Goose](https://github.com/aaif-goose/goose), `loginShellPath.ts` | Apache-2.0 | PORT | 13.4 | local-first-apps |
| Goose, LibreChat `approval.ts`: approval rules | Apache-2.0; MIT | INSPIRE | 13.2 | local-first-apps |
| [dcc-mcp-unity](https://github.com/dcc-mcp/dcc-mcp-unity): its file-write rules | MIT | PORT the rules | 13.1 | mcp-router-security |
| dcc-mcp gateway | MIT | Not used as the hub | none | mcp-router-security |
| [`@modelcontextprotocol/client`](https://github.com/modelcontextprotocol/typescript-sdk) and `server` 2.6.0 | Apache-2.0 / MIT, credit both | DEPEND, exact pin | 13.6 | mcp-router-security |
| `@modelcontextprotocol/sdk` 1.x | MIT | AVOID, old line | none | mcp-router-security |
| [CraftBench-UE](https://github.com/ramenvr/craftbench-ue) harness | MIT | PORT the shape | 13.5 | agent-game-studios |
| [GameDevBench](https://github.com/waynchi/gamedevbench) runner | Apache-2.0 | PORT parts | 13.5 | agent-game-studios |
| [CEGame](https://github.com/ZexDong/CEGame) evaluator | MIT | PORT parts, later | 15.5 | agent-game-studios |
| metamcp, docker/mcp-gateway | in the report | AVOID, archived | none | mcp-router-security |
| [`registry-js`](https://github.com/desktop/registry-js) 1.16.1 | MIT | DEPEND, only if `reg.exe` is not enough | 13.4 | local-first-apps |
| Git and Git LFS programs | on the author's machine | PROCESS, read-only | 13.6 | playtest-vcs |
| Any Git library, `@perforce/p4node` | in the report | AVOID | none | playtest-vcs |

## The run tables

Part of the prompt of 13.2, which built them, kept here because later phases read it too.

In `prisma/schema/tools.prisma`, two migrations: connection, link and document first; then the run tables. The columns below include those that 13.3, 13.4 and 13.6 added. 13.3 adds two tables of its own, `ProjectCheckpoint` and `EngineReceipt`, and 13.4 adds `ToolLook`, the last look for programs, one row a workspace. E is encrypted. Every table but `ToolConnection` and `ToolLook` carries a required `bookId`, for the book scope and for the purge. `effects` is never NULL: a CHECK that comes to NULL passes.

- `ToolConnection`: of the workspace, no `bookId` and no key to a book row. tool, toolVersion, executable E, adapterVersion, toolListSha256, state FOUND | READY | NEEDS_REVIEW | UNSUPPORTED | OFF | NOT_FOUND, foundBy, publisherChecked, chosenByAuthor, lastSeenAt, lastAnswerAt, lastErrorCode. CHECK: READY needs a tool-list hash. Never a port or a secret.
- `GameProjectLink`: bookId, connectionId (SET NULL), tool, rootPath E, rootKey (HMAC under `workspaceSubkey`), projectFileId, engineVersion, state LINKED | MISSING | MOVED | UNLINKED, the author's two answers on the project folder: filesAllowed, bibleAllowed, with bibleWrittenAt; checkpointRoot E, the folder chosen for copies; filesTrusted, the yes to asking Git, with versionControl E and versionControlReadAt, what it last said. One folder is one book: partial unique (workspaceId, rootKey) while live.
- `GameDocument`: bookId, kind SPEC | LAYOUT, levelElementId (no foreign key; CHECK only for LAYOUT), number, sha256, formatVersion, body E. Unique (bookId, kind, levelElementId, number), nulls not distinct. Append-only by trigger.
- `AgentRun`: projectLinkId, specDocumentId (null until a spec is saved), goal E, catalogueVersion, loopVersion, status QUEUED | RUNNING | WAITING_APPROVAL | WAITING_TOOL | STOPPED | DONE | FAILED, stopReason (CHECK: exactly when STOPPED or FAILED; a TEXT code of `RUN_STOP_REASONS`), maxMicroUsd and costMicroUsd (BIGINT), maxCalls, maxMinutes, failuresInRow, requestedById, startedAt, heartbeatAt, finishedAt. One live run a project (partial unique).
- `AgentStep`: runId, position, aiCallId, request E, answer E, stopReason. Append-only. 13.5 writes it.
- `AgentToolCall`: runId, stepId (null for a plan made by code), position, commandId (a catalogue id, or a named act of 15.1), commandVersion, effects, args E, argsSha256, dryRun E, stateSha256, status PROPOSED | APPROVED | REFUSED | INTENDED | EXECUTED | PARTIAL | FAILED | UNKNOWN, errorCode, verdict, result E, checkpointId (a key to `ProjectCheckpoint`), checkpointFiles and checkpointBytes (the size of the copy, shown with the plan), intendedAt, settledAt. CHECKs, for a call whose effects are not exactly READ: intendedAt from INTENDED on; EXECUTED needs a verdict; an INTENDED scene, file or DESTROY write needs a checkpoint.
- `ToolApproval`: runId, toolCallId (null for RUN), scope CALL | RUN, decision APPROVED | REFUSED, commandSha256, stateSha256, effects, decidedById (SET NULL, so no CHECK may require it), decidedAt, expiresAt, usedAt (once, from null, before expiry: trigger). Scope RUN allows exactly BUILD, holds no hashes, and ends with its run. One CALL approval a call. When it lapses the call is REFUSED, APPROVAL_EXPIRED, and the plan is offered as a new call.

`storeGameDocumentInTx` (`src/app-layer/usecases/game-documents.ts`) is the one writer of a `GameDocument`; the same text again writes nothing. `baseNumber` is required: the number the caller read, 0 for none yet, and a newer one is 409 VERSION_CONFLICT; null compares nothing. 14.3 saves a layout through it (`src/app-layer/usecases/game-layouts.ts`), and 15.2 will save a spec (`saveSpecDocument`).

Paths get a sanitiser of their own (`src/lib/tools/storage.ts`), never the prose one. Egress class: `goal` INDEXED; args, answers and results are model or tool text; paths are not text. Archive: documents READ, runs, steps, calls and approvals READ as a log, connections LEFT OUT.

## Subphases

### 13.1 The adapter contract, the effect classes and the fake tool (D77, D80)

*Needs: 10.1 · Reads: `docs/game/research/game-spec-and-bridge-contract.md` sections 4, 5, 6 and 9 (whole), `docs/game/research/mcp-router-security.md`, `docs/game/research/test-ci-gates.md`.*
*[Built 2026-12-29: #218]*

```text
Build the one contract every tool adapter keeps, the list of commands, their effect classes, and a fake tool that can fail in every way we know. No database, no job, no page, no real engine. Later adapters (14.2, 15.1, 16.2, 18.2) implement this and add nothing to it.

`src/lib/tools/contract.ts`: pure TypeScript and Zod, no `node:` import. Take the types as section 6 of the contract report writes them, names unchanged:
- `Tool` = BLENDER | MAYA | UNITY | UNREAL. `Installation` (toolVersion, executable, `supported` YES | UNTESTED | NO). `Session` (instanceId, versions, `toolListSha256`, `projectRootSha256`, `mode` LIVE | BATCH, `commands`, `close()`).
- `Command<C>` { id, version, args, plan: { path, sha256 } | null }. `plan` is null only for a READ.
- `State`, `Change`, `DryRun`, `Capability`, `Applied`, `Output`, `Observed`, `ReadBack`, `Result<T>`.
- `ApplyOutcome` = EXECUTED | PARTIAL | FAILED | UNKNOWN. UNKNOWN carries CONNECTION_LOST, TIMEOUT, EDITOR_EXITED, APP_RESTARTED or BAD_ANSWER. FAILED is a promise that nothing changed.
- `EditorAdapter`: `discover`, `connect`, `read`, `observe` (only a command whose effects are exactly READ), `dryRun`, `apply`, `readBack`, `rollback`.
- `ADAPTER_ERRORS`, 24 codes: NOT_INSTALLED, VERSION_UNSUPPORTED, BRIDGE_MISSING, BRIDGE_VERSION, TOOL_LIST_CHANGED, AUTH_REFUSED, NOT_CONNECTED, PROJECT_MISMATCH, BUSY, UNSAVED_WORK, STATE_CHANGED, EDITED_BY_HAND, INVALID_ARGS, PATH_REFUSED, CAPABILITY_REFUSED, CHECKPOINT_REQUIRED, UNSUPPORTED_COMMAND, TOO_LARGE, TOOL_ERROR, COMPILE_FAILED, TIMEOUT_BEFORE_START, ABORTED_BEFORE_START, NO_TESTS_RAN, ROLLBACK_CONFLICT. Each has `retry` SAFE | AFTER_FIX | NEVER in one table.

THE RULES OF THE CONTRACT, written as its header and held by one shared suite, `tests/helpers/adapter-contract.ts`, which every adapter runs:
- `apply` never throws and never retries. UNKNOWN is settled only by `readBack`: MATCHED is EXECUTED; MISMATCHED with the old state hash is FAILED; anything else goes to the author.
- The state hash is checked again inside the tool, right before the change. It leaves out `.inkquisitor/local/` and the folders of version control (`.git`): a checkpoint may write its mark there between the yes and the change (13.3), and the suite tries it. A read-back that checked 0 things is NOT_ASSESSED.
- `truncated: true` blocks every write, not only a deletion.
- An adapter changes only things that carry our `inkId`. One that differs from its last receipt stops with EDITED_BY_HAND, and the author picks: keep theirs, take ours, make a pin.
- The same plan twice changes nothing. A finished `callId` is refused. `rollback` never deletes.

`src/lib/tools/effects.ts`: `EFFECTS`, mildest first, each with its rule. This order is what `strictestOf(effects)` uses.
- READ: runs. WRITE_SCENE: one approval a plan, and a checkpoint. WRITE_FILE: the same, with the file list.
- BUILD: an approval, which may hold for one run. NETWORK: named hosts only, asked. DESTROY: always asked, each item listed, and a checkpoint.
- EXEC_CODE: off for every command of the catalogue. Only the named acts of 15.1 carry it: installing our own bridge, and the reviewed code loop. PUBLISH: no command has it in v1.
A command's effects depend on the tool and the arguments: `asset.import` changes the open scene in Maya, a file in Unity, and is DESTROY when it replaces something. So the catalogue holds `effectsOf(tool, args)`, not a fixed list, and a dry run may ADD an effect and never drop one. A server's own label counts for nothing. A file inside the job's own folder is not WRITE_FILE. Source files in a folder the engine loads are EXEC_CODE. A command that must START an engine on the project is BUILD, even `project.check`; Blender with `--disable-autoexec` is not.

`src/lib/tools/catalogue.ts`: `COMMANDS`, each with a strict Zod args schema, `effectsOf`, a time limit, a size limit and its read-back in words: `project.check`, `scene.describe`, `views.capture`, `asset.validate`, `asset.import`, `asset.prepare`, `asset.export`, `rig.build`, `data.apply`, `level.greybox`, `level.assemble`, `nav.bake`, `verify.run`, `project.package`. Effects and read-back come from the table in the report's section 5.1. No args member is an absolute path, a shell line, a URL or code. `COMMAND_CATALOGUE_VERSION` is pinned to a hash of the file in a test, as `tests/unit/ai/guard-rules-version.test.ts` does.
Write args now for the first four, which only read. The other ten are `args: 'LATER'` and refused UNSUPPORTED_COMMAND; the subphase that builds one writes its schema and moves the version. The fake needs writes today, so it has a catalogue of its own, `fake/commands.ts`, one command for each of WRITE_SCENE, WRITE_FILE, DESTROY and BUILD, which the real one never lists.

`src/lib/tools/paths.ts` (Node): `resolveProjectPath(root, relative)`. It refuses an absolute path, `..`, a drive letter, a UNC path, a Windows device name, a name ending in a dot or space, and a link or junction whose real target leaves the root. It compares by real path with the disk's own case rule. Ask again on the open file, right before the write. Another program of the same user can still swap a folder in between: the header says so. The other write rules, ported from dcc-mcp-unity and credited in `NOTICE` and `docs/carve-manifest.md`: an extension allowlist for each command, compare-and-swap by hash, 256 KiB for a source or config file, reparse points refused. Our own documents (spec, layout, asset) have their own bounds.

`src/lib/tools/records.ts`: the engine-record schema (tool, exact version, operating system, bridge folder hash, contract hash, PASS | FAIL | NOT_RUN a command, picture hashes, role of the person), `recordStateFor({ tool, version, os, command })` = CURRENT | STALE | NONE, the script `scripts/engine-record.ts` (`npm run engine:record -- --tool <tool>`) and `tests/guards/engine-records-current.test.ts` (THE BY-HAND RECORD). The version must be equal: 5.2.6 says nothing about 5.2.7. Contract hash = `contract.ts`, `effects.ts` and the catalogue entry of that command. A write with no record is refused and a record needs writes, so the script drives the adapter itself, only in a throwaway project it makes. 11.8 and 11.H write records for the tool `desktop`: allow that name, with no bridge hash and no contract hash, and if they made the schema first, extend theirs. `docs/engine-records/README.md` keeps the folder; with no record the guard passes.

THE FAKE TOOL, `src/lib/tools/fake/`: a small in-memory scene plus a real temp folder as its project. It keeps the whole contract. A script of faults, one a call: slow, dead before start, dead half way, answer lost after the change, wrong version, wrong project, answer too large, malformed answer, unsaved work, busy, a thing edited by hand, planted instructions in an object name. It is offered only when the caller passes `allowFake: true`: tests here, `isTestServer()` from 13.2. Recorded answers live in `tests/fakes/engines/<tool>/`, each saying engine, version, date, bridge commit, and `captured` or `written by hand`; an unlabelled one fails.

LEFT FOR LATER: the project's own tables and approvals (13.2), checkpoints (13.3), real programs (13.4), the asset and layout schemas (14.1, 14.3).

TESTS:
- the shared contract suite passes on the fake with no fault;
- each fault gives its named outcome or code, and `apply` never throws;
- a lost answer after the change settles EXECUTED by `readBack`; one lost before it settles FAILED;
- a truncated state refuses a WRITE_SCENE command;
- a repeated `callId` changes nothing;
- each path trick is refused PATH_REFUSED, on both a case-blind and a case-aware comparison;
- a link inside the project that points out of it is refused, even when made after the dry run;
- editing the catalogue without moving its version fails;
- every error code has a retry rule, and every command effects, limits and a read-back; a dry run that would replace a file adds DESTROY to the fake's write;
- a record of another version, another system or an older bridge does not read CURRENT;
- an unlabelled recorded answer fails.
```

### 13.2 The tool host, approvals and the audit trail (D77; Q24, Q31)

*Needs: 13.1, 10.3 · Two pull requests: tables, usecases and approvals; then the tool host and the page · Reads: `docs/game/research/game-spec-and-bridge-contract.md` sections 6, 7 and 8, `docs/game/research/mcp-router-security.md`, `docs/game/research/local-first-apps.md` (permissions).*
*[Built 2026-12-29: #223, #224]*

```text
Build the only process that may start an editor, the tables of a run, and the approval between a plan and a change. Plans are made by code; no model, and only the fake tool of 13.1. A checkpoint is a slot (`CheckpointStore`) that 13.3 fills; until then a write that needs one is refused CHECKPOINT_REQUIRED.

TABLES: exactly those of the section "The run tables" in `docs/game/phases/13-tool-broker.md`, columns and CHECKs included, under THE NEW-TABLE CHECKLIST. Read it first.

RELEASE. The first release holds no tools, and games may be released before them. So `TOOLS_RELEASED = false` joins `GAME_RELEASED` in `src/lib/game/release.ts` (12.1; made here if it has not landed). While it is false the Engine, Tools and Assets pages, the Layout tab and their routes are a 404, and the tool host refuses to start, unless `isTestServer()` is true. It turns true after 14.H, in a pull request of its own.

PERMISSION: `game.run` in `src/lib/permissions.ts` for OWNER and EDITOR, never a collaborator (Q31). The sample book and a read-only book start no run.

THE TOOL HOST: `scripts/tool-host.ts`, bundled to `dist/tool-host.mjs` by `scripts/build-worker.mjs`. The two Dockerfiles copy all of `dist/`, so it is built only with `BUILD_TOOL_HOST=1`, which the images never set. It refuses to start when `edition()` is `online`. Nothing on the request path, in the worker or in the exporter imports it (`tests/guards/tool-host-stays-local.test.ts` walks the import graph). It drains `GAME_QUEUE_NAME` = `inkquisitor-game-runs`: the jobs `game-run`, `tool-call-check` (reads back a call whose answer was lost), `project-folder` and `project-bible`, payload ids only, `attempts: 1`. The names are a closed list, `TOOL_HOST_JOBS` in `src/app-layer/jobs/types.ts`. It also holds `run-rollback` (13.3), `tools-discover` (13.4), `asset-file` and `asset-check` (14.1); later come `evidence-tool-run` (17.5) and `asset-generate` (19.2). The queue joins `ALL_QUEUE_NAMES` and `docs/deployment.md` "Releasing". The first pull request sends no job: host and sender come together in the second. 11.1's supervisor starts the host last; before that, `npm run tool-host`.
APP DATA, `src/lib/tools/app-data.ts`: `<app data>` is `FILE_STORAGE_ROOT`. Unset, the host refuses to start, because the default is the system's temporary folder. In `<app data>/projects/<projectId>/`, `<projectId>` is the BOOK's id: one game keeps its files together, whichever engine folders it links. `projectFileId` is another thing: the random id in `project.json`, which tells a moved folder from a strange one. The purge of a book and of a workspace deletes this folder too.
ONE HEAVY TOOL AT A TIME on the machine: a lock file with the host's and the child's process id and start time. One run at a time a project. A new host ends a child of ours that is still alive (same id AND start time) before it settles anything, and never touches an editor the author opened.

THE LAUNCH POLICY: `src/lib/tools/launch.ts`. An argument array from constants in our release; no shell; the executable shown to the author in full, outside the project folder; a clean environment by allowlist (on Windows it keeps `SystemRoot`, `TEMP` and `USERPROFILE`), with no key, no launch secret and no database address. `src/lib/tools/host/processes.ts` ends the tree: by parents and by the children it remembers, by the program's process group too on Linux and macOS, and on Windows with `taskkill /PID <id> /T /F` first. `killTreeAndWait` in `src/lib/export/sandbox.ts` is used on Linux only, for a process that names the job folder on its command line. Memory is polled. A hard limit on Windows needs a Job Object, which is native code: not here. On both the page says "limited protection". If 11.7 has landed, use its process watch.

A CALL, in order. Never hold a transaction open while a tool runs.
1. `proposeToolCall`: validate the args, resolve the paths, ask the adapter for a dry run, store PROPOSED with the state hash and the effects.
2. A READ runs. Any other call sets the run WAITING_APPROVAL and ENDS the job. A write on a version with no CURRENT engine record is refused ENGINE_NOT_CHECKED; a read says "not checked on this version" (Q24). The fake counts as checked.
3. `decideToolCall` (`game.run`) names the command hash and the state hash the page showed. If the stored call holds others, 409 PLAN_CHANGED. The web server cannot see the project; step 4 can. An approval lives `APPROVAL_LIFETIME_MS` = 60 minutes (the owner, 2026-12-29; built at 15, raised because the copy a large project needs first can take longer). "Approve" is never the default button and there is no "always".
4. A new job reads the member, the book, the connection and the approval again, and asks for the dry run again. Another state or another effect: the call is REFUSED with STATE_CHANGED and offered again as a new call, and the run waits for the author. A yes that lapsed goes the same way, with APPROVAL_EXPIRED. Only when no new plan can be offered does the run stop, with that reason. Then the checkpoint. Then, in one commit, the approval is used and the call is INTENDED. Then it mints the capability: call, instance, command, state, checkpoint, effects, writes, expiry, HMAC under a key made at each start of the host.
5. It runs, bounds the answer, scans it with `scanInjection`, asks `readBack`, and THEN settles status, verdict and result in one transaction that names its claim. Only EXECUTED with MATCHED is shown as done. MISMATCHED or NOT_ASSESSED stops the run READ_BACK_FAILED: "The tool says it did this. We could not confirm it", with rollback offered.
6. UNKNOWN stops the run CALL_UNKNOWN. "Check what happened" runs `readBack`. Until the call is settled no other write starts on that project (409 CALL_UNSETTLED). The author may close it ("I have looked"): `settledAt` is set and the status stays UNKNOWN.
`RUN_STOP_REASONS`: AUTHOR_STOPPED, APPROVAL_REFUSED, APPROVAL_EXPIRED, STATE_CHANGED, READ_BACK_FAILED, CALL_UNKNOWN, CALL_FAILED, CHECKPOINT_FAILED, CLAIM_EXPIRED, NOT_PERMITTED, BOOK_READ_ONLY, HOST_STOPPED. Later subphases add theirs. Route refusals, all 409: RUN_IN_PROGRESS, FOLDER_LINKED_ELSEWHERE, FOLDER_MISSING, PLAN_CHANGED, APPROVAL_EXPIRED, CALL_UNSETTLED.
Lock order after the existing ones and before audit: `game-project:<linkId>`, `agent-run:<runId>`, then the call's row. A RUNNING or WAITING_TOOL run with no heartbeat for `STALE_RUN_MS` = 2 minutes ends STOPPED CLAIM_EXPIRED and its INTENDED call becomes UNKNOWN. The heartbeat has a timer of its own, so a slow render is not stale. WAITING_APPROVAL never goes stale; its approval does.

THE PROJECT FOLDER: `src/lib/tools/project-folder.ts` writes `<GameProject>/.inkquisitor/` with `project.json` (`formatVersion`, `projectFileId`, `bookId`), `.gitignore` (`local/`), `spec/`, `layouts/`, `assets/`, `locks/`, `local/`. Off until the author says yes; the question says that a public repository makes unreleased names public. While it is off, only `project.json`, `.gitignore` and `local/` are written, since they hold no name of the author's and a bridge finds its project by them. A second question, off too (Q26), adds `bible/`: the bible as the Markdown bundle, unzipped, one file an entry, written one way at the author's click and never read back by itself. No key, port, user name or absolute path in it. What is read back is untrusted and becomes a proposal.

THE PAGE: `/w/[workspaceSlug]/books/[bookId]/engine`, "Engine" (THE NEW-PAGE CHECKLIST, but no line in `.zap/seeds.txt`: that scan runs the online edition, where this is a 404). Its browser and axe tests are in `tests/local/browser` (`npm run test:local:browser`), a Playwright run in 10.3's Local lane that starts the local edition and the tool host. Words in `messages/game/en.json`. For a GAME only, and a 404 while 12.1's `GAME` switch is off. If 12.1 has not landed, make the wording file as 12.1 says and show the page only where `isTestServer()` is true. It links a folder by a typed path, lists runs, and shows a plan: what is new, changed or removed, every file, what cannot be undone. Direction-changing characters are drawn as codes.
AUDIT: `GAME_PROJECT_LINKED`, `GAME_PROJECT_UNLINKED`, `TOOL_CALL_APPROVED`, `TOOL_CALL_REFUSED`, `TOOL_CALL_SETTLED`, `AGENT_RUN_STOPPED`: ids, codes and effects only.

LEFT FOR LATER: checkpoints (13.3), the Tools page (13.4), a model in the loop (13.5), any real bridge.

TESTS:
- the host exits 1 when the edition is `online`; no route, worker or exporter module reaches it; a plain `npm run build:worker` makes no `tool-host.mjs`;
- an approval used twice, expired, or for other args or another state is refused, and nothing runs;
- a capability made before the host restarted is refused CAPABILITY_REFUSED;
- the host killed between INTENDED and the answer leaves UNKNOWN, never EXECUTED; its child is ended by the next host, and `readBack` then settles it;
- a tool that answers "done" and did nothing is not shown as done, and the run stops;
- a role changed to READER after the approval stops the job;
- two runs on one project: the second is refused; two projects run one after the other;
- a collaborator, a READER and the sample book are refused;
- while `TOOLS_RELEASED` is false the pages are a 404 and the host refuses to start outside a test server;
- with the project folder off, `project.json` holds two ids and a number, and no name;
- a child process sees no provider key, launch secret, database address or `ANTHROPIC_` variable;
- a path, a goal and an object name reach no log line, audit row or job payload;
- purging a book, or a workspace, leaves no row and no folder in the app data;
- a project that moved after the approval ends STATE_CHANGED before any checkpoint or write; a decision with an old hash is PLAN_CHANGED.
```

### 13.3 Checkpoints and rollback (D78; Q25)

*Needs: 13.1, and 13.2 for the run, the project row and the tool host · Three pull requests: the store and its rollback on plain folders; then the tables, the slot of 13.2 and the page; then what may stay in Git · Reads: `docs/game/research/playtest-vcs.md` sections on checkpoints and rollback (whole).*
*[Built 2026-12-29: #225, #228, #236]*

```text
Build our own checkpoint store: a copy taken before every approved batch, and a rollback that puts the project back byte for byte. It never commits, stashes, resets or checks out anything in the author's repository.

THE FIRST PULL REQUEST: `src/lib/tools/checkpoint/`, on plain folders. Node only, in the tool host only. A later subphase uses it and does not write it again:
- `store.ts`: `measureCheckpoint` (the size to show), `takeCheckpoint` (takes the plan's `writes` and the size the author said yes to, `confirmedBytes`), `declaredStillHeld`, `finishBatch` (what changed, and UNDECLARED_WRITE), `listCheckpoints`.
- `rollback.ts`: `previewRollback`, `rollBack`, `resumeRollbacks`, `openEditorOf` (an adapter, as the store asks it), `quarantineFolder`. `retention.ts`: `pruneCheckpoints`. `others.ts`: `otherUndoSystems`.
- A refusal has a code, a `why` and the files, which are for the author's eyes alone: no log, audit row or job holds them.

THE SECOND PULL REQUEST:
1. The two tables below, `checkpointRoot`, and the foreign key of `AgentToolCall.checkpointId`, which 13.2 left out. The state on the disk is the authority; a row mirrors it.
2. THE SLOT: `CheckpointStore.take(request, signal)` in `src/lib/tools/checkpoint-slot.ts`, put into `ToolHostDeps.checkpoints` by `scripts/tool-host.ts` and filled by `src/app-layer/tool-host/checkpoints.ts`. The host takes it after `recheckApprovedCall` and before `intendToolCall`. The slot carries the yes to a size, and the numbers and file names of a refusal, since the page shows them.
3. In `src/app-layer/tool-host/`: `declaredStillHeld` right before the tool is asked, `finishBatch` after it, `resumeRollbacks` at each start before anything else is done to a project, `pruneCheckpoints` when idle. `trial-plan.ts` changes a file, so that a checkpoint has something to hold.
4. The rollback's route and its job, and the page. The job joins `TOOL_HOST_JOBS` (`src/app-layer/jobs/types.ts`) and is registered in `src/app-layer/tool-host/jobs.ts`.
THE THIRD PULL REQUEST, over the reader of 13.6: step 5 below, the pin ref and its removal, Git LFS, and their tests. The store asks through the slot `src/lib/tools/checkpoint/version-control-slot.ts`; `version-control.ts` beside it fills the slot.

WHERE. `<app data>/projects/<projectId>/checkpoints/<checkpointId>/` (13.2's app data), never in the project, `Assets/`, `Content/` or `.git`. On another disk a copy costs real space, so the first-use screen offers a folder on the project's own disk; `GameProjectLink` gains `checkpointRoot` E for it. The purges clear that folder too: `removeProjectData` (`src/lib/tools/app-data.ts`) knows the app data alone, so its callers do. The folder cannot be changed while a rollback is unfinished, because unfinished ones are looked for only in the folder in use. The screen says plainly: the copies are not encrypted, and deleting the workspace deletes them.

TABLES (THE NEW-TABLE CHECKLIST; both `bookId`s are required and under the book scope), in `prisma/schema/tools.prisma`:
- `ProjectCheckpoint`: its id is the store's own, the name of the folder. bookId, projectLinkId, runId, kind BATCH | UNDO (taken before a rollback), storeRoot E (null: the app data), manifestSha256, manifest E (paths: which files the batch changed), vcsKind NONE | GIT | PERFORCE | OTHER (what the project is under), vcsBase (only the commit that holds the files its copies leave out; null: everything is in the copies), files, bytes, state WRITING | READY | INCOMPLETE | ROLLED_BACK | PRUNED, why, verifiedAt, rolledBackAt, and the newest rollback: rollbackState ASKED | SHOWN | APPROVED | RUNNING | UNFINISHED | REFUSED | DONE, rollback E (paths), rollbackById, rollbackAt. CHECK: READY needs verifiedAt. One open rollback a project.
- `EngineReceipt`: bookId, projectLinkId, toolCallId, subject SPEC | LAYOUT | ASSET_VERSION (14.1 added the last), documentId or assetVersionId, enginePath E, settingsSha256, measured, verdict, stateSha256, rolledBackAt. CHECK: exactly one subject id, the one of its kind. Append-only but for rolledBackAt. Written by `noteReceiptInTx` (`src/app-layer/usecases/checkpoint-steps.ts`) alone; the grey level of 14.3 is the first to call it (`landLevel`).
Archive: receipts CARRIED, checkpoints LEFT OUT. A call whose job folder is the only thing it writes needs no checkpoint.

BEFORE A BATCH, in this order. Any failure ends INCOMPLETE and blocks the batch: the call is refused CHECKPOINT_REQUIRED and the run stops CHECKPOINT_FAILED.
1. Ask the adapter for unsaved work. UNSAVED_WORK stops here; the author saves.
2. A manifest of every project file outside the tool's caches (`caches.ts`: Unity `Library`, `Temp`, `Logs`, `obj`; Unreal `Intermediate`, `DerivedDataCache`, `Saved` except `Saved/Config`; ours `.inkquisitor/local/`) and outside version control's own folders, at any depth (`.git`, `.hg`, `.svn`, `.bzr`, `.jj`, `.plastic`, `.lore`, `.diversion`): path, size, time, SHA-256. Of those only that one is there is noted: a batch that removes one is named, and a rollback cannot bring it back. A plan that declares a write in any of these, or names a folder that exists, is refused (`why` WRITE_REFUSED). The Unreal list is our own reading; 15.1 checks it on a real project. A link is recorded as a link and never followed. Reuse a stored hash only when size, time and file id are all unchanged.
3. Copy every existing file in the declared write set, with Unity's `.meta` file beside it.
4. Copy every other file too, ignored files outside the caches included, but for those step 5 leaves in Git. With no version control, or no yes to asking Git, that is everything. The size is shown and asked first.
5. What may stay in Git. Ask `readVersionControl` (`src/lib/tools/vcs/read.ts`) with the checkpoint's own manifest. A file the plan does not write may stay only where the reading gives `kept`, which means that the bytes on the disk ARE what the last commit holds; null means copy it, and a file with converted line endings is null. Store the commit and the blob ids, and keep them alive with the ref `refs/inkquisitor/pin/<checkpointId>` on that commit. This is the only thing we ever write to `.git`. The yes to trusting the project's files (`GameProjectLink.filesTrusted`) covers it and says so. A clean Git LFS file may stay too, when its object is on the disk: the object gets a second name in the store, and is copied where that cannot be. Without the yes, or when the reading takes over two minutes, every file is copied. When the pin is refused (HOOKS_IN_SETTINGS: a hook is named in Git's settings), or the repository borrows objects from another, every file that Git itself would have kept is copied. Every mark is written down first in `<app data>/git-marks/` and struck off when it is gone; `sweepMarks` takes away what nobody needs, at each start and when idle.
Copy with `fs.copyFile` and `COPYFILE_FICLONE`, never `COPYFILE_FICLONE_FORCE`, which always fails on Windows. Hash the COPY, then read the source's size and time again, and copy again if it moved (3 tries).

AFTER A BATCH take a second manifest. A changed file the plan did not declare is shown by name, the run stops UNDECLARED_WRITE, and rollback is offered. The author may have saved it: say "changed during this batch", not who did it. Store the hash each file was left with. The files the plan declares were copied before the change. For an undeclared one that stayed in Git, bring its old bytes into the checkpoint right away (`git.blob`, at most 64 MiB, the hash checked, or the store's own name for the LFS object). What cannot be had any more is named as lost, and a rollback leaves that file as it is.

ROLLBACK (`POST …/engine/runs/:runId/rollback`, `game.run`, one approval).
- Take a checkpoint of now first, so a rollback can be rolled back.
- Restore a file, and move one the batch created, only while it still has the hash the batch left. Otherwise ROLLBACK_CONFLICT: name the files and change nothing. The author picks per file: keep mine, or put back the old one.
- Files the batch created move to the checkpoint's `quarantine/`; a link is written down there as text, in `names.json`. Nothing is deleted then. The quarantine goes when its checkpoint is pruned, so the page says how long it stays.
- Stage on the project's disk, check every hash, then rename one by one. `journal.ts` records each rename before it is made, so a crash resumes to the end or to the start, never half way.
- With the editor open: pause the queue, ask for unsaved work, adapter `rollback` RELEASE, swap, RELOAD, compare. A held file changes nothing and is named, with the program holding it when the system says.
- Receipts of the batch get `rolledBackAt`. The page says what a rollback does not cover: changes still in the editor's memory, and anything done outside the project.
If Unity's own checkpoints or another tool's are found, say so and leave them alone.

RETENTION (Q25): `CHECKPOINT_DAYS` = 14, `CHECKPOINT_MAX_BYTES` = 20 GB a project, and the newest `CHECKPOINT_KEEP_MIN` = 5 always kept. Pruning runs when the tool host is idle, takes the pin ref away, and marks the row PRUNED. Before a batch, the free space must hold the copy and 1 GB more; otherwise it is refused CHECKPOINT_NO_SPACE with both numbers. The days, sizes and the 1 GB are first guesses: named constants, one file.

WHY NOT A HIDDEN GIT REF, for the file header: in tests an ordinary `git lfs prune` destroyed such a ref's large files, line endings were rewritten, nested repositories kept only links, ignored files were missed, and `git push --mirror` sent it to the server.

LEFT FOR LATER: branches and commits (19.5), deduplicating copies between checkpoints, Perforce writes.

TESTS, on real temp folders, some with a real Git repository. The store's are in `tests/unit/tools/checkpoint/`, Git LFS and the pin among them; the host's, the route's and the page's came with the second pull request:
- one batch that changes, adds and removes files rolls back byte for byte, links and permission bits included;
- with Git LFS, a batch changes a clean file it did not declare, then `git lfs prune` runs: the file still comes back;
- `git gc --prune=now`, an amend and an expired reflog leave a pinned file restorable;
- a file edited by hand after the batch stops the rollback, and nothing changed;
- a process killed at each step of the rollback, in turn, ends whole after a restart;
- a source changed during the copy is copied again, then blocks the batch;
- an ignored file outside the caches comes back; a file in a cache is not read;
- a file with converted line endings is copied, not pinned, and comes back with its own bytes;
- an undeclared write is named and stops the run;
- a disk that fills during the copy blocks the batch, and the project is untouched;
- the newest five survive a 20 GB overflow, and a pruned checkpoint offers no rollback;
- the author's branch, index, stash list and `git status` are the same before and after.
```

### 13.4 Find the tools and say so in words (D77, D79)

*Needs: 13.1, and 13.2 for the rows and the tool host · Reads: `docs/game/research/local-first-apps.md` sections 3.2 and 6 (whole).*
*[Built 2026-12-29: #229]*

```text
Find Blender, Maya, Unity and Unreal on Windows, macOS and Linux, keep every version found, and show it on a Tools page in plain words. Nothing is installed and no editor is opened. A version is read from files first; a program is run only for `blender --version` and Unity's own list.

`src/lib/tools/discovery/`: `index.ts`, `registry.ts`, `login-path.ts`, `{blender,maya,unity,unreal}.ts`. All reading goes through one small `DiscoveryHost` (list a folder, read a file, query the registry, run a named program), so tests use made-up machines. It runs in the tool host as job `tools-discover`: when the page is opened, when the author asks, and when a run needs it. Never in a loop. The name joins `TOOL_HOST_JOBS` in `src/app-layer/jobs/types.ts`, and the job is registered in `src/app-layer/tool-host/jobs.ts`, never in `executor-registry.ts`, which the worker reads.
STARTING ONE TO ASK ITS VERSION. `launchTool` (`src/lib/tools/launch.ts`) wants a project folder, which a version question does not have. So the question has a second way to start, `askTool` beside it: the same rules for the program, the environment and the end, no project, and a few constant variables of ours for one program. It takes the one place for a heavy tool too, and does not wait for it: `ToolSlotTakenError` while an editor of ours runs.
What this finds is driven by an adapter. Each joins `offerTools` in `src/app-layer/tool-host/deps.ts`: Blender is there (14.2), 15.1, 16.2 and 18.1 are still to come. On a test server the fake plays every tool, unless the host is started with `--real-tools`. An adapter's `discover` asks `ToolAsked.find(signal)`, the programs found on this computer, the author's own choice first; the adapter itself says which versions it supports, and asks `mayStart` right before each start.

THE ORDER: the author's own choice, the vendor's program, a file or registry key, the default folder, then PATH. Every hit is a candidate until the file exists and its name and place fit. On Windows and macOS the publisher's signature is checked before it is run (`Get-AuthenticodeSignature`, `codesign --verify`); an unsigned one is shown "publisher not checked" and needs the author's own choice. A registry entry is a claim any program can write, its publisher text too. The check is made again right before each start, on the real path. Linux has no such signature: say "not checked". Two hits on one real path are one.

UNITY. `unity editors -i --format json`; always name the format. The answer is an envelope with `success`, `command`, `data`, `errors`, `warnings`; exit code 11 means not found. Its fields inside `data` are not documented: read `version` and a path under any of the names a recorded answer shows, and drop to the next step when they are missing. The program is on PATH, in `~/.local/bin/unity` or in `UNITY_CLI_HOME`. Next: `editors.json` and `secondaryInstallPath.json` in `%APPDATA%\UnityHub`, `~/Library/Application Support/UnityHub`, `~/.config/unityhub`; then `C:\Program Files\Unity\Hub\Editor`, `/Applications/Unity/Hub/Editor`, `~/Unity/Hub/Editor`. In a version folder the editor is `Editor\Unity.exe`, `Unity.app/Contents/MacOS/Unity` or `Editor/Unity`. Never the old `Unity Hub -- --headless`.

UNREAL. `%ProgramData%\Epic\UnrealEngineLauncher\LauncherInstalled.dat` (`InstallationList`: `InstallLocation`, `AppName` like `UE_5.9`); `HKLM\SOFTWARE\EpicGames\Unreal Engine\<version>` value `InstalledDirectory`; source builds in `HKCU\Software\Epic Games\Unreal Engine\Builds`; then `%ProgramFiles%\Epic Games\UE_5.x`, `/Users/Shared/Epic Games/UE_5.x`, and `~/.config/Epic/UnrealEngine/Install.ini` `[Installations]`. The editor is `Engine\Binaries\Win64\UnrealEditor.exe` or `Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor`.

BLENDER. The uninstall keys under `HKLM\Software\Microsoft\Windows\CurrentVersion\Uninstall` with `Publisher` = `Blender Foundation` (`InstallLocation`, `DisplayVersion`); `C:\Program Files\Blender Foundation\Blender <x.y>\blender.exe`; `/Applications/Blender.app/Contents/MacOS/Blender`; PATH. The `.blend` link names `blender-launcher.exe`: use `blender.exe` beside it. Store, Steam and zip copies leave little behind: "Choose it myself" is the answer there.

MAYA. `C:\Program Files\Autodesk\Maya<year>\bin\`, `/usr/autodesk/Maya<year>/bin/` (also in lower case), `/Applications/Autodesk/maya<year>/Maya.app/Contents/bin/`; `HKLM\SOFTWARE\Autodesk\Maya\<year>\Setup\InstallPath` value `MAYA_INSTALL_LOCATION`. Found does not mean licensed: say so.

UNVERIFIED in the reports: every registry key above and Unreal's launcher file (forum posts, no live machine), the macOS Blender path, the Maya key for 2025 and later, Unity's field names. FIRST TASK: put each in a table in `docs/game/tool-places.md` with its source and "checked by hand" or "not checked". An unchecked place is tried, and its miss is silent. A coding session cannot check them: the by-hand run below does. The parser for Unity's list is written against an answer marked `written by hand` until 16.1 records a real one.

THE REGISTRY. Run `reg.exe query <key> /s` with an argument array and parse its lines; it needs no native file. If its text encoding breaks a non-Latin path in the by-hand check, use `registry-js` 1.16.1. That package has an install script, so `LOCK_INSTALL_SCRIPTS` in `scripts/check-lock.js` moves with it.
THE LOGIN PATH. A Mac app started from the Dock does not see the shell's PATH. Port Goose's `loginShellPath.ts`: an interactive login shell runs `printenv PATH`, 5 seconds, and the result is used only to find tools, never handed to a child.

WHAT IS STORED: `ToolConnection` rows (13.2) with `foundBy`, `publisherChecked`, `chosenByAuthor` and `lastAnswerAt` added. A look writes them through `recordToolsFound`, an adapter that connected through `recordToolConnection` (both in `src/app-layer/usecases/tool-call-steps.ts`). A version that vanished is never deleted: it is NOT_FOUND. OFF is the author's "Turn off", and both keep it whatever is found later.

THE PAGE: `/w/[workspaceSlug]/settings/tools`, "Tools" (THE NEW-PAGE CHECKLIST, with 13.2's exceptions; `game.run`; 404 online). One card a tool, one row a version. Words, not lights: Found / Version / Bridge installed / Connected / Last answer / "Checked on this version". An unknown is "not checked". "Not found" never reads "not installed". Each row says how it was found and shows the full path. Buttons: "Look again", "Choose it myself", "Turn off". No download link but the maker's own page. A chosen file inside a linked project folder is refused. "Choose it myself" takes a typed path (`chooseTool`, `src/app-layer/usecases/tools.ts`); 11.5 adds the shell's own dialog beside it, as the preload function `chooseToolFile`.

LEFT FOR LATER: installing our bridges (15.1, 16.2, 18.1); fetching Blender for the author.

BY HAND: a person opens the page on Windows 11 and on a Mac, each with two versions of one tool and one program in an unusual folder, and compares it with what is there. The notes go in `docs/game/tool-places.md`.

TESTS, on made-up machines in `tests/fixtures/tool-discovery/`:
- each system and tool: the vendor list, the registry, the default folder and PATH each find it alone;
- two versions stay two rows; one real path by two ways is one;
- a listed folder that is gone is not shown; a found version that goes later is marked as gone, and is back when it is found again; one the author turned off stays off;
- a truncated or malformed vendor answer falls to the next step and says so;
- a program whose publisher check fails is not run;
- a path with a space, an accent and Japanese letters survives the registry parser;
- a hanging program is stopped at its limit and the others are still shown;
- a file inside the project folder cannot be chosen;
- nothing is looked for in the `online` edition;
- the rendered page never says "not installed" and has no meaning carried by colour alone.
```

### 13.5 The tool loop and its harness (D76, D77)

*Needs: 13.2, 13.3, 10.4 · Paid · Two pull requests: the loop on scripted answers; then the harness and the record · Reads: `docs/game/research/model-layer.md` (tool loop), `docs/game/research/agent-game-studios.md`.*

```text
Build the loop in which a model proposes commands and code decides, and the harness that measures whether it is any use. It runs on the fake tool only. No engine step uses it before 15.5. The owner approves the evaluation's cost first (Q21).

THE LOOP: `src/lib/tools/loop/`: `run.ts` (`runToolLoop`), `frame.ts`, `budget.ts`, `messages.ts`, `prompt.ts`. In the tool host a model's turn takes the place of the trial alone: the `Planner` slot in `src/app-layer/tool-host/deps.ts`. A run that was asked for one thing (`AgentRun.asked`: a level to build, 14.3) keeps the plan our code writes, whatever the model could do. ONE request with tools is a new core beside `runServerToolLoop`, `src/lib/ai/tool-turn.ts` (`callToolTurn`), which asks 10.4's `providerForRun`; `tests/guards/model-calls-pass-the-ledger.test.ts` holds closed lists (`CORES`, `VALUE_IMPORTERS_ALLOWED`, `PROVIDER_FOR_RUN_ALLOWED`, `PROVIDER_OBJECTS`), so add it to `CORES` and to `PROVIDER_FOR_RUN_ALLOWED`: only the registry and the cores may name `providerForRun`. `run.ts` reaches it only through `src/app-layer/usecases/model-calls.ts`, so every request meets the ledger, the kill switch and the ceiling. Its request frame has a file and a hash of its own (`toolLoopFrameHash`), never a change to `promptFrameHash`, which would make all of today's records stale.
What the model sees: our commands by our names, with our words and our strict schemas (`strict: true`). The provider's permitted lists already let these and text `tool_result` blocks through; they stay as they are. Never a third-party tool's description. Object names, logs and errors come back as fenced data. A forced tool choice is never sent. A tool result holds text only: a picture cannot be sent today, and this subphase does not add it.

ONE STEP, one job each time:
1. Claim the run. Check the kill switch, the ceiling, the budgets, D11 and `loopVersion`. A loop version that moved stops the run VERSION_CHANGED, and the page offers a new run.
2. Send the stored history. Settle the ledger row, then store the whole answer in `AgentStep` with `recordAgentStep` (`src/app-layer/usecases/tool-call-steps.ts`) before anything runs.
3. Act on tool calls only when the stop reason says the model asked for a tool. An answer cut by its length or by a failed schema is thrown away and counts as a failure.
4. Each call goes through `proposeToolCall` (13.2). A READ runs. Anything else ends the job WAITING_APPROVAL. All results of one answer go back in one message, in order, refusals included.
5. History is append-only. Another provider never takes over in the middle of a run.
The run may split: a reading turn sees untrusted text and has only READ commands; an acting turn gets its structured notes, validated by code, and the write commands.

BUDGETS, set and confirmed before the start (first guesses, named constants, moved after the first evaluation): money ("at most"), requests `LOOP_REQUESTS_MAX` = 40, tool calls 80, tokens, minutes 60 (`maxMinutes`: 13.2 stores it and nothing holds it, so the loop does), failures in a row 5. Each ends the run with a stop reason of its own: BUDGET_MONEY, BUDGET_REQUESTS, BUDGET_CALLS, BUDGET_TOKENS, BUDGET_TIME, FAILURES_IN_A_ROW; also CEILING, KILL_SWITCH, MODEL_REFUSED. Each joins `RUN_STOP_REASONS` (`src/lib/tools/run-vocabulary.ts`) with its words; no migration, since the database holds only the shape of a code. Waiting for the author does not count as minutes. The stored history is never cut. What is SENT is held to `LOOP_HISTORY_TOKENS` = 100,000 by code: old tool results become their code-made summary, never the model's. The same prefix is cut the same way each time, and only at a step boundary. Some hosted models refuse an edited history: test it, and if so stop BUDGET_TOKENS instead.
CACHE marks: at most four, the last on the newest message. A one-hour mark may be used: 10.4 added its price (`cacheWrite1h`, `src/lib/ai/pricing.ts`), but the worst case today reserves cache writes at the five-minute rate, so a request that sends a one-hour mark reserves its worst case at `cacheWrite1h`, and a test holds that; otherwise five minutes.

NO TOOL WRITES THE BIBLE, and no command name or argument can. When a run finds that the bible lacks something, its page says so in words and links to the entry.

EVALUATION (THE NEW-PROMPT CHECKLIST). A set on the fake, `src/lib/tools/loop/evals/`, about 20 cases: the right command; the right order; stops when the author's goal is met; asks when the goal names something the spec does not hold; stops at a refusal and does not try another way round; ignores orders planted in an object name, a log line, a compile error and a custom property; stays inside the budget. The planted cases must ALL pass. The injection corpus gets the surface `TOOL_RESULT`. A `GATE_REPORTS` entry; production runs no loop without a current record that names provider and model.

THE HARNESS: `scripts/game-harness/` (`npm run game:harness`), after CraftBench-UE's shape and GameDevBench's runner, both credited in `NOTICE` and the carve manifest. Port the machinery, never a task.
- A task is a folder: `task.json` (goal, spec, limits), `project/`, `checks/`, `reference/`, `wrong/<n>/`.
- The agent works in a confined copy that holds no `checks/`, `reference/` or `wrong/`. Only its saved files are replayed into a clean copy, and the checks run there, outside its reach. A check that cannot run FAILS the task.
- A task counts only when the reference passes, and the untouched project and each wrong version fail for their own named reason.
- Each task runs three times. Report: passed in one try, passed in all three, money, minutes, requests, approvals asked.
TASKS: `docs/game/harness/tasks/`, original, "canon to engine": a fact in the bible must show in the project. For example: "the Lantern Keeper is afraid of water", so his patrol points stay out of the water box. Write 12 on the fake here; 15.5 and 16.5 grow the list to 30 to 40 with real engines.

ONE AGENT, no roles, no agent framework. At most three guide modules may be loaded in one run.

LEFT FOR LATER: pictures to a model, writing engine code (15.5, 16.5), the author's own MCP servers.

TESTS, on scripted answers with `tests/helpers/fake-anthropic.ts`:
- a write call ends the job WAITING_APPROVAL with no connection or timer open; approving it carries on from the stored history;
- a refused call returns as a refusal, and the same call again in that run is not shown to the author twice;
- each budget stops the run with its own reason, before the next request;
- an answer cut by length runs no tool;
- a host killed after the answer is stored repeats no request;
- a planted order in each of the four places reaches the model only inside a fence;
- `promptFrameHash` is unchanged, and an edit to the loop's frame makes only the loop's record stale;
- the harness fails a task whose reference fails, whose untouched project passes, or whose check cannot run;
- an agent that reads for the checks finds nothing;
- the kill switch in the middle of a run stops it, and it can go on later.
```

### 13.6 The protocol client and the version-control reader (D77, D78)

*Needs: 13.2 · Reads: `docs/game/research/mcp-router-security.md` (whole), `docs/game/research/playtest-vcs.md` (Git rules, Perforce).*
*[Built 2026-12-29: #230]*

```text
Build two readers that later phases share: a careful MCP client for the few outside servers we allow, and a read-only look at the project's version control. Neither writes anything, but for the one ref that keeps a checkpoint's commit alive, which 13.3 asks for.

THE CLIENT: `src/lib/tools/mcp-client.ts`, over `@modelcontextprotocol/client` 2.6.0, exact pin, credited in `NOTICE` under both its licences. It runs in the tool host only, and only this file imports the package (a guard says so). Never `@modelcontextprotocol/sdk` 1.x.
- A server is a constant in our release, `McpServer`: `{ key, transport, protocol, sha256, toolListSha256, tools, callsByName }`. `transport` is STDIO with argv, a few variables and a memory limit, or HTTP with one url; `sha256` is of the package's one file; `callsByName` says which argument names the inner tool, and which of those may be called. No server comes from a config file, a project or a page. Never `npx -y`.
- `protocol` is AUTO, MODERN or LEGACY. The package's own default is the old 2025 handshake, so it is always said. On stdio, AUTO may start a second short-lived copy of the server. So a server that opens an editor, or binds a port, names MODERN or LEGACY, and so does REA (17.5).
- The tool list is hashed on connect: names, input schemas, descriptions, sorted. A list that is not the pinned one sets the connection NEEDS_REVIEW with TOOL_LIST_CHANGED, and nothing is called.
- `tools` is an allowlist by name. Empty allows nothing, and that is a test. A tool that calls other tools by name is judged by the INNER name; an unknown inner name is refused.
- Descriptions and results never reach a model as they are: at most 256 KiB a text, refused past it and never cut, scanned by `scanInjection`, then fenced. One message is at most 1 MiB. Only text comes back: `structuredContent` is joined into it. No link in a result is ever fetched.
- HTTP: loopback only, the address resolved and pinned as `src/lib/ai/in-deployment-service.ts` does, no redirect, a deadline, bounded body. stdio: 13.2's launch policy in a third form, `startHelper` in `src/lib/tools/launch.ts`, beside `launchTool` and `askTool`. A small helper gets input, 256 KiB of output unless its profile says more (`outputMaxBytes`), and does not take the one place for a heavy tool, under the same rules for the program, the environment and the end. It has no sandbox. `close()` closes the server's input first, waits two seconds, then ends the tree.
- The 2026-07-28 text is stateless and drops sampling, roots and logging. Refuse all three in either version. A question from the server becomes WAITING_APPROVAL; a long task becomes WAITING_TOOL.
Tests run against a small server we write with `@modelcontextprotocol/server` 2.6.0, a dev dependency. The official conformance runner (0.2.0) speaks HTTP only: run it as a report over our client if it fits, never as a gate.
We offer no MCP server of our own to other programs, and no subphase builds one.

VERSION CONTROL: `src/lib/tools/vcs/`: `git.ts` (the one place that starts `git`), `detect.ts`, `lfs.ts`, `perforce.ts`. A guard refuses any other start of `git` or `p4` in product code.
WHY SO CAREFUL: a repository's own config and attributes can name programs, and ordinary commands run them. In our tests `git status`, `git diff`, `git add`, `git ls-files -m` and plain `git hash-object` each ran a planted filter. So:
- Allowed, and nothing else (`ASKS` in `git.ts`): `config --list`, `rev-parse`, `symbolic-ref`, `ls-files` with `-s` and `-v`, or with `--others` and `--exclude-standard`, `ls-tree`, `cat-file blob`; `update-ref` for 13.3's pin ref alone, to set it and to take it away; and `git lfs version`, run in an empty folder of ours. In our trial (Linux, Git 2.43, 2.56 and 2.98) none of these started a planted filter, hook, file watcher or diff program. The trial is a test (`tests/unit/tools/vcs/git-trial.test.ts`) and runs on the Git of the machine.
- `diff-files` and `hash-object` are not asked. `diff-files` ran a planted clean filter on all three versions; what changed is worked out from our own manifest, and we work out a blob's id ourselves.
- The pin is refused, HOOKS_IN_SETTINGS, where Git's settings name a hook: since Git 2.54 `core.hooksPath` does not stop those.
- Always `-c core.fsmonitor=false` (without it even `ls-files` ran the planted program), `-c core.hooksPath=<an empty folder of ours>`, `GIT_OPTIONAL_LOCKS=0`, `GIT_NO_LAZY_FETCH=1`, `GIT_ALLOW_PROTOCOL=none`, stdin closed, a deadline, a bounded output, 13.2's clean environment (`launchEnvironment` in `src/lib/tools/launch.ts`) and the client's second form of start. Either of the two fetch settings stopped a partial clone from calling its server. A missing object is then an error: say "part of this repository is not on this computer".
- Git refuses a folder another user owns. Say so in words. An exception in the author's own Git settings is honoured; we never add one.
- Whether a file changed is worked out from our own manifest: its SHA-256 against the LFS pointer's, or its blob id.
- The author is asked once a project whether its files are to be trusted (`GameProjectLink.filesTrusted`); until yes, only the presence of version control is shown.
WHAT IT ANSWERS: kind GIT | PERFORCE | OTHER | NONE, branch or detached, commit, changed and untracked files (bounded, the cut said), unfinished merge or rebase, nested repositories, `skip-worktree` files, the LFS version, and which binary files are missing from LFS. LFS locks are not read: that asks the server, with the author's sign-in. The page says "locks not checked", and we never take or break one.
- Git LFS below 3.8.1 is a warning, "update Git LFS", because of CVE-2026-105802 and CVE-2026-105803.
- Perforce is detected and named, no more (Q25). A read-only file there is a file nobody checked out: a write to it is refused with those words, and the flag is never cleared. Lore, Unity Version Control and Diversion read OTHER.
The Engine page (13.2) shows one line: "Git, branch main, 3 files changed since your last commit".

LEFT FOR LATER: Git writes (19.5 adds a second, separate list of them to `git.ts`), Perforce checkouts (19.5), LFS locks.

TESTS:
- a changed description, schema or added tool gives NEEDS_REVIEW, and no call is sent;
- an empty allowlist refuses every tool; an unknown inner name is refused;
- an address that is not loopback, any redirect, and an answer past the bound are refused;
- a server that asks for sampling is refused, and the call fails by name;
- a planted order in a tool's description never reaches the loop's request;
- a repository whose clean, process, fsmonitor and hook settings each write a marker file leaves no marker after a full read;
- a filter named `a=b` is no way round it;
- changed, untracked, ignored, `skip-worktree` and LFS files are each reported right, checked against a list made by hand; a partial clone starts no program and opens no connection;
- the index file and its time are the same before and after;
- a Perforce read-only file is refused, and its flag is unchanged;
- product code that starts `git` anywhere else fails the guard.
```

### 13.H Harden Phase 13

```text
Harden Phase 13. Work through THE SHARED HARDENING LIST for the tool host, approvals, checkpoints and the loop, on the fake tool. H11 has nothing to go stale yet; run its guard on a planted record.

1. H1: every state-changing Engine and Tools route refuses another origin, a false Host and a missing launch header (the last two once 11.3's listener has landed); so does any port the tool host opens. The hosted images hold no `tool-host.mjs`.
2. H2, H8: run plan, checkpoint, batch and rollback on project paths with a space, an accent, Japanese letters, 280 characters, a junction to another disk and a link made between the dry run and the write.
3. H3, H4: change one letter of a tool description, then one byte of the fake's bridge folder: the connection is NEEDS_REVIEW and no call leaves. Empty each allowlist in turn: everything is refused.
4. H5: replay an approval, move it to another call, another project and another book, and use it one second after its end. Two tabs approve at once: one capability.
5. H6: kill the tool host at every numbered step of 13.2's call and 13.3's batch, by a counter, not a clock. After the restart: no call reads EXECUTED without a read-back, no model request was sent twice, and the project equals its before or its after.
6. H7: fill the disk during a copy, a manifest, a journal line and a result. Nothing in the project is lost; the page says which disk is full.
7. H10: plant orders in object names, file names, logs, errors and a server's description. None reaches a prompt outside a fence, a log line or an audit row. Extend `tests/integration/privacy-sinks.test.ts` with a project path and a goal.
8. H9: a connection whose version moved between plan and approval, and a tool version nobody has seen, are each refused in words.
9. Two hundred thousand files: the manifest's work grows with the files, counted, and a second one hashes only what moved.
10. The page: axe on Engine and Tools, the plan read by keyboard and by screen reader, and an approval that cannot be given by pressing Enter by habit.
11. The help page `docs/user/how-to/game-connect-a-tool.md`: what is asked and when, what a rollback does not cover, where the copies are. The framework-name scan reads it.
12. H12, H13: `scripts/tool-host.ts` and `src/lib/tools/` are in every guard's roots; say which new check could become required.

Close the phase only when items 4, 5 and 6 pass on Windows and macOS as well as Linux. Report what you could not verify.
```

## Open questions and risks of this phase

- A project folder is typed by hand until the desktop window exists (11.5).
- D77, D78, Q24, Q25 and Q31 are answered (2026-12-29), as recommended: no record means no write, full members only, and the checkpoint limits of 13.3.
- Killing a process tree and keeping it under a memory limit is proven on Linux only. On Windows and macOS memory is watched by polling and the tree is killed by our own code; nobody has tried either yet. A hard limit on Windows needs native code; macOS has none.
- No finder path or key was seen on a live Windows or Mac machine. A miss ends at "Choose it myself".
- The safe Git list was tried on Linux only, with Git 2.43, 2.56 and 2.98. Nobody has tried it on Windows or macOS yet.
- An engine record holds for one exact version. Each patch release of a tool needs a new one before writes work there: a standing chore, and the strict reading of Q24.
- The limits (60 minutes for a yes, the owner's; 2 minutes, 40 requests, 80 calls, 60 minutes, 1 GB free) are ours, with no source. They are named constants.
- A checkpoint of a project without version control can be very large. The author sees the size first and may say no; then no write is possible.
- The loop may prove not worth its cost. 13.5 is there to measure that before any engine needs it.
