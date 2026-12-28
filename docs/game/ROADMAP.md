# The game and desktop roadmap: Inkquisitor on your own machine, driving Blender, Unreal, Unity and Maya

*Written 2026-12-28. Status: planned, nothing built. These are Phases 10 to 19 of the product roadmap.*

[`docs/ROADMAP.md`](../ROADMAP.md) holds the decisions (D68 to D87, section 2), the hazards (13 to 24, section 1.3) and the place in the sequence (section 5). This file holds the design, the rules every builder shares, the order and the index. The full prompt for every subphase is in the ten files of [`phases/`](phases/). To build one, give a coding session its prompt from there, with this repository open. Where this file and the roadmap disagree, the roadmap's decisions win and this file is the bug.

| Phase | File | What a person can do at its end |
|---|---|---|
| 10 Ground | [10-ground](phases/10-ground.md) | Nothing new yet. The code base can hold two editions, and the riskiest guess (the window and the server) is tested |
| 11 The local app | [11-local-app](phases/11-local-app.md) | Install Inkquisitor, open it with no account and no network service, write, back up, restore |
| 12 The game bible | [12-game-bible](phases/12-game-bible.md) | Build a game's design the way a book's bible is built: by answering questions. Export it as one checked file |
| 13 The tool broker | [13-tool-broker](phases/13-tool-broker.md) | See which tools are on the machine; approve a plan; undo it. Proven on a fake tool |
| 14 Blender and assets | [14-blender-and-assets](phases/14-blender-and-assets.md) | Turn a level in the bible into a grey level in Blender; check, prepare and view a model |
| 15 Unreal | [15-unreal](phases/15-unreal.md) | Walk through that level in Unreal, with the bible's items and enemies as data |
| 16 Unity | [16-unity](phases/16-unity.md) | The same in Unity |
| 17 Study a game | [17-study-a-game](phases/17-study-a-game.md) | Take a game apart into its ideas, and turn those into questions about your own |
| 18 Maya | [18-maya](phases/18-maya.md) | Build and check a character's rig in Maya, then hand it to an engine |
| 19 Play, make, go offline | [19-play-make-offline](phases/19-play-make-offline.md) | Have a bot walk the level before you do; make a prop; run without sending text anywhere |

## The feature

The owner's request (28 December 2026): make Inkquisitor a local application, and give it a second dimension, game development, using Maya, Blender, Unreal and Unity together with its story, world and character building. Include [`morluto/rea`](https://github.com/morluto/rea) to reverse engineer game concepts. Research open source to learn from or port. Take the attached reference roadmap as a starting point and write a more detailed one.

In one paragraph: the interview stays the heart. A game's bible holds the same story kinds as a novel's, plus sixteen game kinds (mechanics, resources, items, enemies, levels, quests, assets and so on), all filled by answers the author accepts. Code turns that bible into **one file, the game spec**, in which every row names the entry and version it came from. Four thin bridges read that file and nothing else. They build grey levels, data tables, checked assets and, later, bounded pieces of code, each time behind a plan the author approves and a checkpoint that undoes it. What the tools read back is checked by code. What the game feels like is judged by the author, who plays it.

**What it does not promise.** Not a finished game from a prompt. In published 2026 tests, agents asked for a complete game reached its ending in 16 % of runs ([agent-game-studios](research/agent-game-studios.md)). So the promise is narrower and testable: *from your world to a first level you can walk through, that stays true to your bible*. The author's words stay the author's: no model writes dialogue, barks, quest text or item text (D3, D75).

## How this plan was made

Research on 28 December 2026: thirty reports, each written by one researcher and then attacked by a second one who re-opened the sources. They cover the four tools, the shell, the database, the queue, the model layer, tool protocols and their security, assets, asset generation, play testing and version control, studying games, REA (read, then run in a sandbox), the law of it, and how all of it fits this code base. The reports are in [`research/`](research/README.md): dated, not maintained. Then this plan was drafted by phase, and each phase was attacked by a fresh reviewer who checked its paths and claims against the code and the reports.

Three things were proven by running them, on Linux only:
- the present integration suite passes on PostgreSQL 18 with pgvector (3,515 passed, 0 failed, 32 skipped), and the app, the worker and the exporter run with no Redis ([postgres18-bullmq-proof](research/postgres18-bullmq-proof.md));
- Blender 5.2 LTS ran every planned first command with no screen, no graphics card and no network, inside this product's own sandbox ([blender-runner-proof](research/blender-runner-proof.md));
- REA 7.2.0 starts as a child process with no install step and opened no internet socket ([rea-live-run](research/rea-live-run.md)).

Not proven: anything on Windows or macOS, and anything in Unreal, Unity or Maya. No licensed machine was available. The plan puts those proofs first in the phases that need them.

## What the owner decided, and what is still to do

**Answered on 28 December 2026.** The owner chose the recommended option each time, and gave the go-ahead to build.

| # | Question | Decided |
|---|---|---|
| 1 | May this start while the launch gates (7.H items 1 and 12) and Phase 8 are still open? | Yes, as D51 allowed for Phase 8: built, not released (D68). The go-ahead covers the unpaid subphases up to the first slice in Blender; anything past it is asked first |
| 2 | Does the hosted product go on beside the desktop one? | Yes: one code base, two editions (D69) |
| 3 | Electron and a bundled PostgreSQL, in place of the reference roadmap's Tauri and SQLite? | Yes (D72, D73). The reasons are under "What changed from the reference roadmap" |
| 4 | Is a project a book or a game for good? Do a novel and its game share one bible? | Fixed at creation; two projects, with a copy later (D74) |

The rest have a default that stands until the owner says otherwise, confirmed when the subphase that needs it starts.

**Three letters and three accounts in the first week.** They are slower than the code. The texts and where each stands are in [`letters/`](letters/README.md) and [`accounts.md`](accounts.md):
- Unity: may we build and ship an integration (its terms, 17.2(p), (q), (ff) and (gg))? The terms name *developing* one, not only shipping it, so Phase 16 waits for the answer.
- Autodesk: does section 8.3 of its General Terms ask for a developer licence? Phase 18 may be built, not released, without the answer.
- Epic: is our plugin an "Engine Product"? Phase 15 may be built, not released, without the answer.
- Accounts: Windows signing, the Apple developer programme, a company number for both.

**[One brief for counsel](../launch-reviews/game-review.md)**, written in 10.0: studying games, the product's licence and end-user terms, the vendors' clauses, AI marks.

The other questions, Q5 to Q31, with their defaults and what each one blocks, are in [decision-ledger](research/decision-ledger-and-phase-order.md) section 5.

## The design

### The shape

```
 the author ── interview, review, canvas ──► THE BIBLE  (one PostgreSQL, versions, audit)
                                                │  code, no model
                                                ▼
              game-spec.json ◄── every row cites entry + version
              level layouts      (the author's rules and pins; code solves the positions)
              asset files        (one a designed asset; hashes, licence, origin)
                                                │  files only: a bridge never reads the database
                                                ▼
        THE BROKER   plan ► dry run ► approval ► checkpoint ► apply ► read back ► receipt
             │              │               │                │                │
          fake tool      BLENDER         UNREAL            UNITY            MAYA
         (built first)   GPL runner,     our plugin        the author's     our module,
                         no window       + batch runs      own Unity CLI    + mayapy batch
                                                           + our package
                                                │
              play it and tell me ──► the author's words ──► answers ──► the bible
```

Three rules make the picture:
1. **The bible is the one source.** Nothing flows from a tool into it. A thing moved by hand in an editor comes back as a *proposed pin* on the layout, and a remark made while playing comes back as an answer. The author accepts either.
2. **The file is the only contract.** The spec, the layouts and the asset files have published schemas. A bridge that breaks is replaced without touching the story side.
3. **A success message is not proof.** Every command has a read-back, done by our code. Nothing checked reads "not assessed" (rule 6).

### One code base, two editions (D69)

`INKQUISITOR_EDITION` is `online` unless it is set to `local`. It is read in one module, `src/lib/edition.ts`. The hosted product does not change. The local edition keeps workspaces, row-level security, encryption and the audit trail, because removing them would be a rewrite of the safety layer and keeping them costs one user nothing.

| Concern | Online, as today | Local |
|---|---|---|
| Sign-in | Google, Microsoft, Apple (D44) | One owner, made at first run, no password; the computer's own login is the boundary (D70) |
| Window to server | the internet, through the edge | one fixed loopback port, an exact Host check and a secret made at each launch, both checked before the app sees the request |
| Database | PostgreSQL, PgBouncer | PostgreSQL 18 with pgvector, bundled, started and stopped by the app (D73) |
| Queue | BullMQ on Redis | BullMQ's own PostgreSQL backend; no Redis |
| Nightly work | at 02:23 | when the app opens or the computer wakes |
| Model | our key, declared retention | the author's own key, in the system keychain; "what you send follows your own terms with the provider" (D71) |
| Embeddings | TEI | a small model inside the app |
| Billing, email, monitoring | on | off |
| Test exemptions on loopback | allowed for tests | **never**, but in the edition's own test lane: a desktop app is always on loopback (D70) |

On the desktop a small supervisor starts five processes in order: PostgreSQL, the web server, the worker, the exporter and the **tool host**. Only the tool host may start an editor or a bridge. It refuses to start online.

### The bible's game side (D74, D84)

`Book.medium` is BOOK or GAME, fixed at creation. A game keeps all sixteen story kinds and gains sixteen more. A book must not change by one byte: that is the first subphase's only success test.

| Wave | Kinds |
|---|---|
| First (12.4) | core loop, system, mechanic, resource, ability, item, enemy, level, encounter, quest, asset |
| Second (12.8) | engine target, technical budget, screen, sound cue, art style |

Near twins stay apart and are joined by a relation: a *level* is set in a *setting*; an *enemy* is, in the world, a *character*; an *item* is an *object*. That join is how the story reaches the engine: the hall that the novel's chapter describes is the hall the grey level is sized from.

Three things the bible cannot hold today are added first (12.3): numbers with units, "needs A **or** B", and a history that keeps numbers on a relation.

### The contract with the tools (D77)

The full design, with its schemas and a worked example, is [game-spec-and-bridge-contract](research/game-spec-and-bridge-contract.md). In short:

- **One frame.** Positions are metres, right-handed, Y up, front along +Z, as in glTF. Each bridge converts once, and proves it with one L-shaped block that must read back the same in all four tools.
- **Fourteen commands** with fixed ids, the same in every tool: check a project, describe a scene, take pictures, validate, import, prepare and export an asset, build a rig, apply data, build a grey level, assemble a level, bake navigation, run tests, package. A command carries typed values. None carries code, a shell line or an absolute path.
- **Eight effect classes.** The strictest one in a command wins.

| Class | Rule |
|---|---|
| READ | Runs. What comes back is untrusted |
| WRITE_SCENE, WRITE_FILE | One approval a plan, with the list of things and files; a checkpoint first |
| DESTROY | Always asked, each thing listed; a checkpoint first |
| BUILD | Compiles or plays code that is already there. Approved for one run |
| EXEC_CODE | Brings new code in. Off. The two exceptions are named: installing our own bridge, and the reviewed code loop of 15.5 and 16.5 |
| NETWORK | Named hosts only, asked |
| PUBLISH | No command has it |

- **Four outcomes, never three.** EXECUTED, PARTIAL, FAILED and UNKNOWN. A lost answer is UNKNOWN, it is never tried again by itself, and only a read-back settles it.
- **Data types ship inside the bridges.** Nothing is generated in the author's project, so the first data needs no compiler.

### The checkpoint (D78)

Before the first byte is written, the app copies the files it will touch into its own store, outside the project, by content hash. The author's branch, index, stash and changelists are never touched. It works the same with Git, Perforce or nothing. Rolling back never overwrites a file somebody changed since: it stops and shows both.

### Studying a game (D81 to D83)

The owner asked for REA "to reverse engineer game concepts". The honest shape:

- **REA reads how a program is built. It does not say what a game is about, how it plays or why it works.** For an Unreal game it can say "this looks like Unreal" and no more. It missed the main balance numbers of our own test game.
- So **the concept work is an interview.** You play; the product asks what you did, what it cost, what it gave and what you felt. Manuals and notes add to it. That works for any game you may play.
- **REA works beside it, on your own games**: a build you own, to see what is really in it. Opening other people's games with tools is not in the first version (Q15, Q30). Encrypted and protected files are refused always, with no field to type a key into.
- **Two rooms.** What you learn about someone else's game is kept apart from your project: its own tables, its own key, a second lock in the database. Only a *concept card*, in our own neutral words, crosses, after a check by code and your yes. A card becomes **questions** about your game, never content in it.

### What a model may do here

| Step | Who decides |
|---|---|
| Words a question, proposes a bible change from an answer | The model proposes, code checks the citation, the author accepts. As today |
| Spec, layout positions, checks, economy numbers, comparisons | Code alone |
| Suggests rules for a layout, a rig's settings, a small piece of gameplay code | The model proposes inside a typed plan; the author approves; code reads back |
| Looks at pictures from a run | The model writes notes. It never passes or fails anything |
| Dialogue, barks, quest, item and interface text | The author. An empty line stays empty |

## Rules every builder shares

The prompts name these and do not repeat them. `docs/ROADMAP.md` section 3 applies on top.

**THE NEW-TABLE CHECKLIST.** A Prisma file of its own under `prisma/schema/`; a migration; FORCE row-level security with `workspace_isolation` and `superuser_bypass`; the RESTRICTIVE `book_scope` policy when the table has a `bookId`; a workspace-led index and one for each foreign key; encrypted columns in the manifest, each with its sanitiser; a class for each encrypted column in the research-egress list; a class in archive coverage; deletion with the workspace by cascade, and any files by the purge; a `take` on every list; the writability seam first in every book write; audit rows last, with ids and codes only. States are TEXT under a CHECK, never a new enum.

**THE NEW-PROMPT CHECKLIST.** A `definePrompt` template; a per-call cost budget that is enforced; a Zod output inside the structured-output limits; validation by code; an evaluation set with adversarial cases; a committed record that names the provider and the model; an entry in `GATE_REPORTS`; a surface in the injection corpus; a `featureLabel`. The owner approves the evaluation spend first.

**THE NEW-PAGE CHECKLIST.** A link in `APP_ROUTES`; exact `<ClientMessages>` namespaces; the bundle budget taken from the pull request's artifact; a line in `.zap/seeds.txt`; a place in the axe list; every action by keyboard; a help guide or an EXEMPT row with its reason; permissions through `ctx.permissions`, never a role.

**THE BY-HAND RECORD.** Continuous integration cannot run Unreal, Unity or Maya. So a person with a licensed machine runs one script. It writes `docs/engine-records/<tool>-<version>-<date>.json`: tool and exact version, operating system, hash of the bridge folder, hash of the contract, PASS, FAIL or NOT_RUN for each command, hashes of the pictures, and the person's role. It lands by a reviewed pull request. `tests/guards/engine-records-current.test.ts` recomputes the hashes, so an edit to a bridge makes its record stale. With no current PASS for the author's version, a write is refused and a read is marked "not checked on this version".

**THE SHARED HARDENING LIST.** Every `N.H` says how each of these applies to its phase:

| | |
|---|---|
| H1 | A page on another origin, and a false `Host`, are refused |
| H2 | A link, a junction or `..` leading out of the project is refused |
| H3 | A changed tool list or bridge hash turns the adapter off |
| H4 | An empty allowlist blocks everything |
| H5 | An approval cannot be used twice, for other arguments, or after the state has moved |
| H6 | A killed editor, tool host or app loses no work and leaves no call reading as done. Kill it between the intent and the answer |
| H7 | The disk fills in the middle of each write |
| H8 | User folders and project paths with spaces, with non-Latin letters, and longer than 260 characters |
| H9 | Version drift: an unknown tool version is refused in words |
| H10 | Hostile text from a tool (a name, a log, an error) reaches no prompt unfenced and no log |
| H11 | Which engine records are stale |
| H12 | Which folder with code no guard reads |
| H13 | Which new check is ready to become required, and how near each job is to its time limit |
| H14 | "Report what you could not verify." |

**LICENCES OF FOLDERS (D80).** The product stays under its own licence. `bridges/blender/` is GPL-3.0-or-later, because it uses Blender's Python interface, and it runs as a separate process that shares only files. `bridges/unreal/`, `bridges/unity/` and `bridges/maya/` are MIT, because they land in other people's projects. The list of such folders is closed and a guard holds it.

**RELEASE.** All of this is built dark behind `GAME_RELEASED = false` (`src/lib/game/release.ts`), in the shape of `PATTERNS_RELEASED`. Game wording lives in files of its own (`GAME_REVIEWED_PATHS`), so that it does not reopen counsel's launch review.

## How the house rules hold

These wordings are **proposed**. They take effect with the decision named, not before.

| Rule or decision | What it has to say as well | Decision |
|---|---|---|
| 1 The author decides | A bible change may name a concept card as its source. No tool writes to a project without an approved plan and a checkpoint | D77, D81 |
| 2 Grounded | Every row of the spec cites an entry and its version | D77 |
| 3 One file loads the model SDK | One file a provider, each on a list, behind one interface | D76 |
| 4 Author text is untrusted, and private | So is every name, log, error and string read back from a tool | D77 |
| 6 Zero is never complete | "Not connected", "no tests ran", "not checked on this version" | D77 |
| 7 Licence hygiene | A folder under another licence carries its own LICENSE; the list is closed | D80 |
| 8 One pull request a subphase; hardening closes a phase | A phase waits for the hardening of the phases it depends on, not for every lower number | D68, decided |
| 9 An evaluation set for every model feature | The record names the provider and the model | D76 |
| D3 No prose by the AI | It covers dialogue, barks, quest, item and interface text. Code, placement and data are not prose | D75 |
| D5 Retention | A third mode, `user-key`, refused online | D71 |
| D13, D65 Loopback exemptions | Only in the online edition | D70 |
| D18 Three maps, dagre only | Named game maps for a game; dagre stays | D84 |
| D44 Social sign-in only | And the local owner, in the local edition only | D70 |
| D57 Whose works may be dissected | Unchanged for texts. Games follow D81 | D81 |

## Open source: what is ported, used, run or left alone

PORT: code copied with credit, a row in `docs/carve-manifest.md` and a line in `NOTICE`. DEPEND: a package. PROCESS: a separate program. INSPIRE: ideas only. The reports hold the full lists (about three hundred projects) with the licence file each verdict rests on. Each phase file repeats the rows it uses.

**Ported**

| Project | Licence | What is taken | Phase |
|---|---|---|---|
| [Goose](https://github.com/aaif-goose/goose), desktop folder | Apache-2.0 | Starting and stopping a local server, start-up diagnostics, tool permission prompts | 11, 13 |
| [Presenton](https://github.com/presenton/presenton), `electron/` | Apache-2.0 | Running a Next.js server as a child of the shell | 11.5 |
| [pixeltable-pgserver](https://github.com/pixeltable/pixeltable-pgserver) | Apache-2.0 | The build recipe for a relocatable PostgreSQL with pgvector | 11.1 |
| [AFFiNE](https://github.com/toeverything/AFFiNE), MIT part only | MIT | Window and navigation rules | 11.5 |
| [GitHub Desktop](https://github.com/desktop/desktop) | MIT | The shape of a program finder on three systems | 13.4 |
| [dcc-mcp](https://github.com/dcc-mcp) (`dcc-mcp-unity`'s write rules, one Maya probe) | MIT | Rules and one file. Not its hub | 13, 16, 18 |
| [djeada/blender-mcp-server](https://github.com/djeada/blender-mcp-server), `examples/library` | MIT | Measuring scripts: LOD drift, collision, UVs, topology | 14.4 |
| [blender-use-mcp](https://github.com/open201miles/blender-use-mcp) | MIT | Transform, pivot and four-view checks | 14.2 |
| [Khronos glTF asset auditor](https://github.com/KhronosGroup/gltf-asset-auditor) | Apache-2.0 | Its check list and UV logic | 14.1 |
| [Epic's Unreal skills plugin](https://github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin) | MIT | Working rules for an agent near Unreal | 15.5 |
| [CraftBench-UE](https://github.com/ramenvr/craftbench-ue), parts of [CEGame](https://github.com/ZexDong/CEGame) and [GameDevBench](https://github.com/waynchi/gamedevbench) | MIT; MIT; Apache-2.0 | The harness: replay saved files into a clean project, then check | 13.5 |
| [GG_MayaMCP](https://github.com/GimbalGoats/GG_MayaMCP), [ayon-maya](https://github.com/ynput/ayon-maya) | MIT; Apache-2.0 | Input checks; export and validation logic | 18 |
| [REA](https://github.com/morluto/rea), record shapes only | MIT | How a finding keeps its evidence and its limits | 17.1 |

**Used as packages**: Electron, electron-builder and electron-updater (MIT); BullMQ's PostgreSQL backend and `pg` (MIT); pgvector (PostgreSQL licence); onnxruntime-node (MIT) with a small embedding model; the MCP TypeScript SDK 2 (Apache-2.0 and MIT); glTF-Transform and meshoptimizer (MIT); glTF-Validator (Apache-2.0); three.js (MIT); ufbx (MIT or public domain, built by us); inkjs (MIT); pixelmatch (ISC); tesseract.js (Apache-2.0); c2pa-node with TrustMark (MIT).

**Run as separate programs, installed by the author or on request**: Blender 5.2 LTS (GPL); Unreal; Unity through the Unity CLI; Maya, with mGear (MIT); REA 7.2.0 (MIT, one pinned download); ComfyUI with TRELLIS.2 (GPL program, MIT weights); one local model runtime.

**Left alone, and why**

| Project | Why |
|---|---|
| `ahujasid/mcp-for-blender` (was `blender-mcp`) | Now GPL-3.0-or-later; it runs any Python it is sent |
| `dcc-mcp-core` as the hub | One author's fast-moving project; its purpose is not ours |
| CoplayDev and funplay Unity bridges; IvanMurzak's | Unity's terms name its own CLI as the route for agents; parts of the third are under a licence that bars competitors |
| Maya's `commandPort` | Any program may send it any command |
| Hunyuan3D, MoGe weights, nvdiffrast | Licences that exclude the EU or commercial use |
| Mastra, LangChain-style frameworks, the Vercel AI SDK | They would replace the parts that hold the spending limit, the guard and the audit |
| Tauri, SQLite, Drizzle, PGlite | See the next section |
| YarnSpinner's current Unreal plugin | Its licence bars making a competing dialogue tool. Builders do not open its source |
| Cherry Studio, Open WebUI Desktop, Comfy Desktop, Stability Matrix, Zed | AGPL or GPL. Read, not copied |

## What changed from the reference roadmap

Its aims are kept: local first, the author's own key, a structured spec, a person at each gate, a snapshot before each change, a bounded repair loop, headless checks. Its stack is not.

| It says | Here | Why |
|---|---|---|
| Tauri, with a Bun or Node sidecar | Electron, with stock Node beside it | The product is a server that streams. Tauri's own protocol returns whole answers and its web views differ by system |
| SQLite through Drizzle | PostgreSQL, bundled | 290 policies, 90 triggers and 72 functions in the database hold the product's rules. SQLite has no roles or policies |
| Mastra; an AI SDK as a router | Rows in our own tables; one interface, one reviewed provider at a time | Waiting for the author is a row, not a framework |
| The DCC-MCP hub for all four tools | Our own broker | No hub found knows what a plan, a checkpoint or an approval is |
| `mcp-for-blender` | Our own GPL runner, typed commands, no window | See above |
| Community Unity bridges | Unity's own CLI and our package | Unity's terms |
| EngineWire for Unreal; `commandPort` for Maya | Our own plugin and module. Epic's and Autodesk's servers optional, for looking | The vendors' servers appeared in 2026. Epic's has no login |
| "Checkpoint commit" on the author's branch, in its phase 4 | Our own store, before the first write | A commit moves the branch, runs hooks and gets pushed. In a test, `git lfs prune` destroyed the large files of a hidden checkpoint |
| Draco, Meshopt and KTX2 on engine files | A plain GLB | Engines compress again, and support at import differs |
| Compile, feed errors back, five tries | Kept, but the test that counts runs the game | Agents' code compiles. It fails at behaviour, wiring and space |
| A vision model judges the play test | It writes notes | Better at looks than at behaviour |
| "Unity-MCP Autopilot" | Our own explorer bot (19.1) | Autopilot is another firm's product |
| Rigged characters by automation | A rig from a template, in Maya, checked by a person | Generated topology is not ready to animate |
| Terrain, biomes, lit levels | A grey level | Placement and data are dependable. Good-looking levels are not |
| Green status lights | Words: found, version, connected, not checked | Found is not licensed, running or safe |
| Nothing on REA, law, evaluation or tests | Phases 17 and every `N.H` | The owner asked for them |
| Months 1 to 10 | Order, exit tests and outside waits | No report could measure the later phases |

## The order

```
10.0 ─► 10.1 ─► 10.3 ─► 11.1 … 11.8 ─► 11.H ─────────────────► first release
  │        ├──► 10.4 ────────▲              (11.1 waits for 10.2 as well)
  │        └──► 13.1 ─► 13.2, 13.3, 13.4 ─► 13.6 ─► 14.2 ─► 14.3 ─► 15.1 … 15.3 = THE SLICE
  ├──► 12.1 ─► 12.2, 12.3 ─► 12.4 ─► 12.5 … 12.10
  │                            └──► 17.1 … 17.4        17.5 waits for 11.5
  └──► letters: Unity gates 16.2 on · Autodesk gates 18's release · Epic gates 15's release
```

At most three lanes: **app** (11), **bible** (12, 17), **tools** (13 to 16). If one person drives, run them in turn: 10, then the slice, then 11. Three half-built lanes are the likeliest way for this plan to fail.

**The first slice.** One place, from bible to engine, with no model call, so it costs nothing to evaluate. The author fills in a level, its setting, two characters and an item. The draft spec cites each. The broker takes a checkpoint and shows the plan. Blender builds a grey level and a second tool reads it back: CI can prove that much. Then Unreal gets the data and the same level. The author renames the place in the bible, and the app shows what is out of date and applies it again. One click undoes the batch, byte for byte. It needs 10.0, 10.1, 10.3, 12.1 to 12.4, 13.1 to 13.4, 13.6, 14.1 to 14.3 and 15.1 to 15.3. If half fits, stop after Blender: that is still a demonstration.

**Do not widen before the slice has run on a real machine and the owner has played with it.** No second wave of kinds, no second engine, no generation.

**Releases**

| | Holds | Waits for |
|---|---|---|
| First | A signed desktop app for a book or a game: interviews, bible, exports, the draft spec. No tools (10, 11, 12.1 to 12.5) | certificates; counsel on licence words and game wording; the penetration test; 12.5's evaluation; a working way to receive and report security holes |
| Second | Blender, assets, the broker (13, 14) | the first |
| Third | Unreal (15), and studying games (17) | Epic; counsel on studying games |
| Later | Unity (16), Maya (18), play and generation (19) | Unity; Autodesk |

**Where Phase 8 meets this**: 8.2 (the loopback test must read the edition: its prompt now says so), 8.3 against 12.2 (both teach the readers new values: land 12.1 and 12.2 first if 8.3 has not started), 8.5b against 17.3 (the second to land lifts the shared review screen out of the first), and 17.7.

## Every subphase

*Real*: a person at a licensed or physical machine must look. *Paid*: an evaluation run the owner approves. *Two PRs*: readers ship first.

<!-- index:start -->
<!-- index:end -->

## Does it cover the request?

| Asked for | Where |
|---|---|
| Inkquisitor as a local application | 10, 11 |
| A game development dimension | 12 to 19 |
| Blender | 14 |
| Unreal | 15 |
| Unity | 16. Built when Unity has answered; its terms are the reason for the wait |
| Maya | 18. For authors with their own Maya licence |
| All of them together with story, world and characters | 12's joins between story and game kinds; one spec every bridge reads; one asset with one identity from Blender or Maya to either engine (14.1, 15.4, 16.4, 18.4) |
| `morluto/rea`, to reverse engineer game concepts | 17.5 for REA, 17.2 to 17.4 for the concepts. See "Studying a game" for what REA can and cannot do |
| Open-source research, for inspiration or porting | [`research/`](research/README.md) and the tables above |
| A more detailed roadmap with phases, subphases, a prompt each and hardening | [`phases/`](phases/) |

## What could not be verified

- Windows and macOS: the database build, the window and server, the sandbox and the memory limits. 10.2 and 11.1 test them first.
- Unreal, Unity and Maya: nothing was run. Each phase opens with a proof on a real machine, and each prompt marks what is only read.
- The vendors' positions. The three letters.
- Whether the agent steps are worth having. 13.5 builds the measure before any engine needs it.
- Size. There is no effort figure for Phases 12 to 19, because no report could measure one. It is a large plan: seventy-four subphases beside an unfinished Phase 8 and an unlaunched product.
