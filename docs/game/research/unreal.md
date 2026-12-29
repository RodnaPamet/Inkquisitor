# Unreal Engine automation: what to build on, and what the licence allows

*Researched and independently re-checked 2026-12-28 (see Verification at the end). A dated record, not maintained.*

Nothing here was run. We read web pages, licence files and two npm packages. "Search extract" means the page itself refused us (`unrealengine.com` answers 403) and we saw it only through a search index.

## 1. The short version

- **Unreal Engine 5.9 is current.** It shipped 10 December 2026 ([announcement](https://forums.unrealengine.com/t/unreal-engine-5-9-released/2880274)). A 5.9.1 is mentioned there as a coming fix; we found no release of it.
- **Epic now ships its own MCP server.** It arrived in 5.8 (June 2026) and in 5.9 it starts with the editor. It is **Experimental**, listens on `127.0.0.1:8000/mcp`, and has **no authentication** ([docs](https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor)). The reference roadmap does not know about it. This changes the plan.
- **A Python-only plugin can add tools to Epic's server.** No C++ and no compiler on the user's machine. This is the thin adapter we want.
- **The EULA was rewritten on 10 December 2026.** It allows AI agents by name, has no generative AI clause left, and lets engine source be shared. Older engine versions keep older terms, except that Epic says it lifted the generative AI ban for **all** versions (7.2).
- **`ChiR24/Unreal_mcp` really is called EngineWire.** MIT, active, UE 5.0 to 5.9. It is a good optional second route, not the base.
- **Recommendation:** Epic's server plus our own small Python toolset, both behind our policy layer. Use Epic's command-line tools (UBT, UAT, automation) as separate processes for every build and test. Support floor: **UE 5.9**.

## 2. Engine versions

| Version | Date | Note | Source |
|---|---|---|---|
| 5.8 | 17 June 2026 | First with Epic's MCP plugin | [forum](https://forums.unrealengine.com/t/unreal-engine-5-8-released/2729274) (search extract) |
| 5.8.4 | 20 October 2026 | Last 5.8 hotfix we saw | [patchbot](https://patchbot.io/games/unreal-engine/articles/1855-584-hotfix-released) (search extract) |
| 5.9 | 10 December 2026 | Current. New EULA, new public GitHub repository | [forum](https://forums.unrealengine.com/t/unreal-engine-5-9-released/2880274) |
| 6 early access | target: end of 2027 | A goal, not a promise. Merges UE5 and the Fortnite editor, with Verse at the core | [report](https://thisweekinvideogames.com/news/unreal-engine-6-to-launch-in-early-access-at-the-end-of-2027/) (search extract) |

Facts that matter for a local app:

- Windows: 32 GB RAM and 8 GB of GPU memory recommended. Visual Studio 2026 for general work ([requirements](https://dev.epicgames.com/documentation/en-us/unreal-engine/hardware-and-software-specifications-for-unreal-engine)). Visual Studio 2022 must be 17.14 or later ([5.9 notes](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-5-9-release-notes)).
- Embedded Python: the 5.9 notes say **3.13.17**, with 3.11 retired. Epic's [Python page](https://dev.epicgames.com/documentation/en-us/unreal-engine/scripting-the-unreal-editor-using-python) still says 3.11.8. Read the version at run time.
- macOS has no Live Coding, and a Mac cannot package a Windows game ([community 5.9 guide](https://github.com/chongdashu/unreal-5.9-skill/blob/main/.claude/skills/unreal-5-9/SKILL.md)).
- 5.8 to 5.9 took six months and **renamed or removed two thirds of Epic's tools**. See 3.3.

## 3. Epic's own server ("Unreal MCP", plugin id `ModelContextProtocol`)

### 3.1 Facts

All from [Epic's page](https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor) unless noted.

| Point | Value |
|---|---|
| Status | Experimental. APIs and data formats may change |
| Transport | Streamable HTTP and SSE. No stdio, no WebSocket |
| Address | `http://127.0.0.1:8000/mcp` by default |
| Authentication | **None.** Only an Origin check (localhost, 127.0.0.1, `[::1]`, plus what the user adds) |
| Concurrency | One call at a time, on the game thread. "Clients should not send overlapping calls" (paraphrase) |
| Discovery | By default `tools/list` returns four meta-tools: `list_toolsets`, `describe_toolsets`, `describe_tools`, `call_tool`. With the setting **Enable Tool Search** off, it lists every tool |
| What a call looks like | `call_tool` takes `toolset_name`, `tool_name` and `arguments` ([field guide](https://github.com/chongdashu/unreal-5.9-skill/blob/main/.claude/skills/unreal-5-9/SKILL.md)). **A policy that looks only at the MCP tool name sees `call_tool` every time.** It must read the inner names |
| Which tools exist | Only the enabled toolset plugins. In a new project they are **off**, and nothing says so; enable "All Toolsets" or single ones, in the editor or as an Editor-only entry in the `.uproject` (known issue in preview 2, and the 5.9 page still lists the step: [UE-412135](https://forums.unrealengine.com/t/preview-2-unreal-engine-5-9-preview/2852840)) |
| Start flags | `-ModelContextProtocolStartServer`, `-ModelContextProtocolPort=N` |
| Headless | A commandlet does not start it alone; the flag above does |
| Long calls | Some clients give up (Epic names Claude Code, about 120 s). Progress messages and cancel exist |
| Which editor answered | `_meta["com.epicgames.unrealengine/instance"]` in the `initialize` result |
| Analytics | `ModelContextProtocol.EnableAnalytics` is **true** by default |
| Tool labels | `AIAccessMode` Read, Write or Execute; the default is Execute |

### 3.2 Adding our own tools

- **Python:** a class derived from `unreal.ToolsetDefinition`, each method marked `@toolset_registry.tool_call` and `@staticmethod`, registered from the plugin's `Content/Python/init_unreal.py`. No compile. Pass `mode=unreal.ToolAccessMode.<Mode>`, or the tool counts as Execute. A module reload plus `RefreshTools` picks up a change.
- **C++:** a `UToolsetDefinition` with `UFUNCTION(meta = (AICallable))`. Needs a compile and an editor restart.

### 3.3 What the shipped tools cover

A catalogue recorded from real 5.8 and 5.9 editors is inside the MIT package [`ue-mcp` 1.4.16](https://www.npmjs.com/package/ue-mcp) (`dist/tools/epic/*.generated.js`). We read it; it is third-party. Its docs count [125 toolsets and 2,432 tools on 5.9](https://ue-mcp.com/docs/native-tools). Another project counts [137](https://www.vibeue.com/tools/engine-toolsets). Treat every count as approximate.

| Need | Toolset (5.9) | Note |
|---|---|---|
| Actors, levels, Data Layers | `EditorToolset.LevelToolset`, `ActorToolset` | Also `Engine.WorldPartitionBlueprintLibrary` to pin and unpin actors |
| Import mesh, skeletal mesh, texture, sound | `ImportFile` in the matching toolset | `bSave` and `bReplaceExisting` are false by default |
| Data tables, data assets, structs, enums | `DataTableToolset`, `DataAssetToolset`, `UserDefinedStructToolset`, `UserDefinedEnumToolset` | JSON or CSV columns must match the row struct |
| Materials and instances | `MaterialToolset`, `MaterialInstanceToolset` | |
| Blueprint graphs as text | `BlueprintToolsets.BlueprintDslToolset` | Transactional: "A failure leaves the asset unchanged". New in 5.9 |
| C++ patch compile | `LiveCodingToolset` | New in 5.9. Three tools. Not on macOS |
| Tests | `AutomationTestToolset` | Discover, list, run, status, results, stop |
| Pictures | `SceneCaptureToolset` | Editor camera, fixed camera, or the running game with its interface |
| Any Python | `editor_toolset.toolsets.python_scripting.PythonScriptingTools.execute_python` | Full editor Python. New in 5.9 |
| **Any shell command** | **`ShellToolset`** (`RunShellCommand`, `RunProcess`) | "Runs a command through Windows PowerShell." `RunProcess` starts any executable. New in 5.9 |
| **Any console command** | **`Engine.ConsoleSubsystem.RunConsoleCommand`** | The plugin is called ConsoleToolset; the name on the wire is this one. It refuses Python |
| Editor and project settings | `ConfigSettingsToolset` | Writes and saves settings, which can include the server's own allowed origins |
| Undo list | `EditorToolset.UndoHistoryToolset` | Reads the list only. It does not undo |
| Files and downloads | `FileSystemToolset` | Reads, writes, edits and **deletes** files; downloads an HTTPS URL to disk. We saw no statement that it stays inside the project |

There is **no packaging toolset** we could find. Packaging stays with UAT.

**Hazards.**

1. No password plus a shell tool means that any local program can run commands as the user through the editor. Epic also names browser pages from an allowed origin. Never let our app widen the allowed origins.
2. Tool names are not stable. In 5.8 `editor_toolset.toolsets.scene.SceneTools`, in 5.9 `EditorToolset.LevelToolset`. We counted the recorded catalogue: of 832 names in 5.8, 281 are unchanged in 5.9, 278 have a named successor and 273 have none. `ProgrammaticToolset` exists only in 5.8. Our adapter must keep one name table per engine version and check it at connect.
3. Success can lie. A [5.9 field guide](https://github.com/chongdashu/unreal-5.9-skill/blob/main/.claude/skills/unreal-5-9/SKILL.md) reports: a delete returned True and deleted nothing; imports return empty lists on success; saves can skip silently; level edits during play fail quietly; a hidden dialog freezes the game thread while the HTTP server still answers. **Read back after every write.**

### 3.4 Unreal Assistant and Unreal Canvas

Unreal Assistant is an in-editor chat panel that connects to an outside agent (Claude Code, Codex, Cursor, OpenCode). Unreal Canvas makes images, meshes and video with the user's own provider keys. Both Experimental ([5.9 notes](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-5-9-release-notes)). Do not integrate them: they would send the author's words to a model outside our one seam (house rule 3). They are also the competition. Our difference is the bible and the record of who decided what.

## 4. Community servers

| Repository | Licence (file opened?) | Latest seen | Stars | UE | How it works | Class |
|---|---|---|---|---|---|---|
| [ChiR24/Unreal_mcp](https://github.com/ChiR24/Unreal_mcp) = **EngineWire** | MIT ([yes](https://raw.githubusercontent.com/ChiR24/Unreal_mcp/main/LICENSE)) | 0.6.0, 27 Oct 2026; 0.6.1-beta-d, 25 Dec ([releases](https://github.com/ChiR24/Unreal_mcp/releases), npm dates) | 1.2k | 5.0–5.8 stable, 5.9 on the dev branch | C++ editor plugin, HTTP on port 3000, token required, npm stdio proxy | PROCESS (optional), INSPIRE |
| [db-lyon/ue-mcp](https://github.com/db-lyon/ue-mcp) | MIT ([yes](https://raw.githubusercontent.com/db-lyon/ue-mcp/main/LICENSE)) | 1.4.16, 11 Dec 2026 (npm) | 563 | 5.4–5.9 | C++ bridge over WebSocket plus Node server; wraps Epic's tools | PORT (its catalogue and token code), else INSPIRE |
| [kevinpbuckley/VibeUE](https://github.com/kevinpbuckley/VibeUE) | MIT ([yes](https://raw.githubusercontent.com/kevinpbuckley/VibeUE/master/LICENSE)) | branches for 5.8 and 5.9 | 871 | 5.8, 5.9 | Adds tools and skills **to Epic's server** | INSPIRE: proof that our design works |
| [dcc-mcp/dcc-mcp-unreal](https://github.com/dcc-mcp/dcc-mcp-unreal) | MIT ([yes](https://raw.githubusercontent.com/dcc-mcp/dcc-mcp-unreal/main/LICENSE)) | 0.3.19, 22 Nov 2026 ([PyPI](https://pypi.org/project/dcc-mcp-unreal/)) | 15 | 4.18+ claimed | Embedded Python server behind a gateway on port 9765 | INSPIRE |
| [IvanMurzak/Unreal-MCP](https://github.com/IvanMurzak/Unreal-MCP) | Apache-2.0, **with two parts (RQL and Code-Exec) under PolyForm Shield 1.0.0** ([main file](https://raw.githubusercontent.com/IvanMurzak/Unreal-MCP/main/LICENSE) opened and does not mention them; the README does) | not shown | 75 | 5.5–5.9 preview | Plugin, .NET sidecar, local or cloud relay | AVOID: a field-of-use licence that bars competitors, and a cloud default |
| [remiphilippe/mcp-unreal](https://github.com/remiphilippe/mcp-unreal) | Apache-2.0 ([yes](https://raw.githubusercontent.com/remiphilippe/mcp-unreal/main/LICENSE)) | no release shown | 83 | **5.7 only** | Go server. Runs build, cook and automation tests **without an open editor** and returns structured errors | INSPIRE for our batch side. A PORT candidate for its log parsing once someone reads the code; we did not |
| [GenOrca/unreal-mcp](https://github.com/GenOrca/unreal-mcp) | Apache-2.0 ([yes](https://raw.githubusercontent.com/GenOrca/unreal-mcp/main/LICENSE.txt)) | after 2.2.0 | 154 | 5.6+ | C++ plugin plus Python tools | INSPIRE |
| [runreal/unreal-mcp](https://github.com/runreal/unreal-mcp) | MIT ([yes](https://raw.githubusercontent.com/runreal/unreal-mcp/main/LICENSE)) | 0.1.4, **June 2025** (npm) | 122 | 5.4+ | Python Remote Execution, no plugin | INSPIRE; stale |
| [chongdashu/unreal-mcp](https://github.com/chongdashu/unreal-mcp) | README says MIT; **no LICENSE file found** (404) | no release, 33 commits | 2.2k | 5.5+ | Python server to a C++ TCP plugin | AVOID copying. "EXPERIMENTAL", "Production use is not recommended" |
| [flopperam/unreal-engine-mcp](https://github.com/flopperam/unreal-engine-mcp) | README says MIT; **no LICENSE file found** (404) | no release, 97 commits | 1.1k | 5.5+ | Same family. Now owned by a company; the main product is a hosted service with a key | AVOID |
| [kvick-games/UnrealMCP](https://github.com/kvick-games/UnrealMCP) | MIT text inside the README; no LICENSE file in the listing | no release, 71 commits | 615 | 5.5 | TCP on port 13377 | AVOID: "VERY WIP REPO", "accepts connections from any client by default" |

"File not found" means the usual path on the main branch answered 404. Without the file we do not copy.

### 4.1 EngineWire in detail

From its [0.6.0 README](https://www.npmjs.com/package/unreal-engine-mcp-server).

- One tool, `unreal`, with `search`, `describe`, `execute`, `configure`. Its README says both "over 400" and "nearly 400" capabilities; the repository page says 453.
- The project's token is in `<Project>/Saved/MCP/capability-token` and goes in the `X-MCP-Capability-Token` header.
- 62 capabilities (all destructive ones, plus some writes) need a `consentGrant` taken from `describe`. Every `execute` returns a **receipt** of what changed. These two ideas are worth taking.
- It covers tests, packaging, Python and screenshots.
- The npm package holds only the stdio proxy. The editor plugin comes separately, from Fab, a prebuilt zip per engine minor, or a source build that needs a C++ project. Pin both to the same version. The Fab build ships with the server **off**.
- Cautions: the 0.6.1 betas have breaking changes, add 5.9 support, and add a **public remote tunnel** (off by default). Pin 0.6.0, which stops at 5.8. Never turn the tunnel on. Version 0.6 replaced 23 tools with one, so an integration written for 0.5 breaks.

### 4.2 `ue-mcp` in detail

- Best catalogue of Epic's tools, with a per-tool read or write label. That is data we can port, with a carve-manifest row and a NOTICE line.
- Its bridge writes a session token to a file only the user can read. Good pattern.
- Not a dependency. It is 34 MB unpacked, depends on the Anthropic SDK (`package.json`, 0.133.0), and holds code that files reports to `feedback.ue-mcp.com`. The SDK alone breaks house rule 3.

## 5. Epic's older, steadier interfaces

| Interface | What it gives | Limits | Use |
|---|---|---|---|
| **UnrealBuildTool** | Compiles C++ | Epic's [page](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-build-tool-in-unreal-engine) gives no command line | The compile check. Always |
| **UAT `BuildCookRun`** | Build, cook, stage, package ([docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/build-operations-cooking-packaging-deploying-and-running-projects-in-unreal-engine)) | Content loaded by a path string is not cooked unless its folder is listed (from the field guide, not Epic's page) | Packaged builds |
| **Automation tests** | `-ExecCmds="Automation RunTest <name>;Quit" -ReportExportPath="<dir>"` writes JSON and HTML ([docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/run-automation-tests-in-unreal-engine)) | Exit codes undocumented there. `-ResumeRunTest` picks up after a crash | Judge by the JSON, never by the exit code alone |
| **Gauntlet** | `RunUAT RunUnreal -test=UE.EditorAutomation` or `UE.TargetAutomation` or `UE.BootTest` ([docs](https://dev.epicgames.com/documentation/unreal-engine/running-gauntlet-tests-in-unreal-engine)) | Heavier to set up | Boot test of the packaged game |
| **Functional tests** | An actor in a map: `PrepareTest`, `IsReady`, `OnTestStart`, `FinishTest` ([docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/functional-testing-in-unreal-engine)) | Someone must write them | Playability checks from the bible's goals |
| **Python commandlet** | `-run=pythonscript -script=…` headless ([docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/scripting-the-unreal-editor-using-python)) | "Does not load levels automatically" (paraphrase). No pixels without a GPU | Bulk import with the editor closed |
| **World Partition builders** | `-run=WorldPartitionBuilderCommandlet -Builder=…` for HLOD, navigation, minimap, PCG and more ([docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/world-partition-builder-commandlet-reference)) | Slow | After a large level assembly |
| **Remote Control API** | HTTP on port 30010, off until started, bound to 127.0.0.1 ([docs](https://dev.epicgames.com/documentation/unreal-engine/remote-control-quick-start-for-unreal-engine)) | **Beta.** Can call any Blueprint function (known behaviour, not re-checked) | Skip. Epic's server replaces it |
| **Python Remote Execution** | Runs Python in an open editor. Found by UDP multicast (Epic's page gives no default address) | A bind address of 0.0.0.0 listens on every network card ([settings](https://dev.epicgames.com/documentation/unreal-engine/python-settings-in-the-unreal-engine-project-settings)). We found no documented authentication | Avoid |
| **Interchange import** | glTF and MaterialX into a level; Python pipelines ([docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/importing-assets-using-interchange-in-unreal-engine)) | FBX through Interchange is Experimental; the export half does not work | **glTF (GLB)** for props; FBX by the older importer for skeletal animation; USD later |
| **PCG** | Rule-based placement; tools exist in Epic's server | A graph is an asset the user must own and tune. A claim that Python cannot call `PCGComponent.Generate` is UNVERIFIED | Later phase, optional |
| **UEFN and Verse** | Its own MCP since August 2026, beta ([Epic](https://www.fortnite.com/news/unreal-mcp-is-now-available-in-uefn), search extract) | Different editor, different terms, Fortnite only | Out of scope. Look again when UE6 early access is real |

## 6. Which operations to trust, and how each is proved

"Trust" is our judgement from the documents, not a measurement. The first Unreal subphase must measure it on a fixture project.

| Operation | Trust | Do it with | Proof (never the tool's own "ok") |
|---|---|---|---|
| Import a prop | High | `ImportFile`, or Python with Interchange | Asset exists on disk; read back size, triangle count, material slots. Compare with the approved source's numbers |
| Import a rigged character | Medium | FBX by the older importer | Skeleton, bone count, clip lengths. Then one picture |
| Scale and axis | High when tested once | One set of rules per source tool | A calibration cube and arrow in the fixture. Imported parts at their export position doubled their offset in the field guide: test this |
| Material instance | High | `MaterialInstanceToolset` | Read each parameter back |
| New material graph | Medium | `MaterialToolset` | Compiles with no error, plus a picture |
| Data table from the bible | **High. Start here** | A struct asset first (no compiler needed), later a C++ row struct (from `FTableRowBase`); JSON import | Export the table again and compare every row |
| Data assets | High | `DataAssetToolset` or Python | Read back |
| Level assembly from data | High for placement, low for beauty | Our Python tool over a level spec | Read every actor back by our id tag and compare transforms. Overlap and floor checks. Then pictures |
| World Partition | Medium | Data Layers and actors, then builders | Reload the map in a fresh process and count |
| C++ class | High with the compile loop | Write files, then **UBT with the editor closed** | UBT ends clean, then the editor boots |
| C++ function body edit | Medium | Live Coding | A later full UBT build must also pass |
| Blueprint creation | Medium | `BlueprintDslToolset` (5.9), small graphs | Compile state, text read back, and a functional test |
| Large Blueprint logic | **Low. Refuse** | Write C++ and a thin Blueprint child | — |
| Functional test | High to run, medium to write | Automation, `-ReportExportPath` | JSON says passed **and more than zero ran** (house rule 6) |
| Pictures | High with a GPU | `SceneCaptureToolset` with a fixed camera | Not one colour; same camera each time |
| Packaged build | Medium, slow | UAT `BuildCookRun` | Files exist, then `UE.BootTest` on the package |

**Live Coding or UBT?** Live Coding is for quick body edits. Epic warns of stale constructor values and shutdown crashes ([docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/using-live-coding-to-recompile-unreal-engine-applications-at-runtime)), and forum answers say new or changed `UFUNCTION` and `UPROPERTY` lines need a full rebuild (Epic's page does not say so). A new class, a header change, or the final check is always UBT with the editor closed.

**Blueprint limits.** They are binary assets. They do not merge. Text diffs exist in 5.9 only through Epic's tools. Our rule: game logic in C++, content in data tables, Blueprints as thin children.

## 7. The Unreal Engine EULA

We read the current text in Epic's [public repository `LICENSE.txt`](https://raw.githubusercontent.com/UnrealEngine/UnrealEngine/release/LICENSE.txt) (last updated 10 December 2026). Quotes are short because our reader returns short quotes. **This is a reading, not legal advice. [COUNSEL] marks what must be asked.**

### 7.1 What it says now

| Topic | Text or meaning | Section |
|---|---|---|
| AI agents allowed | "You may exercise the License, including to download or use the Licensed Technology, through an AI Agent." | 8(e) |
| Who answers for the agent | "You are responsible for the actions of any such AI Agent as if you took such actions yourself." | 8(e) |
| Agents and seats | The person needs a seat if one is due. The agent does not | 19(a) |
| Generative AI ban | **Gone.** "Training", "generative AI", "machine learning" and "prompt" do not appear. The bans were removed by update 22, 30 October 2026 ([change log](https://www.unrealengine.com/eula-change-log/unreal)), announced the day before ([post](https://www.unrealengine.com/ue-devs-can-now-choose-to-train-ai-models-on-their-projects)); both search extracts | was 6(e) |
| Copyleft | You may not combine, distribute or use the engine so as to "require the Licensed Technology to be licensed under any terms other than those of this Agreement". No licence is named now | 6 |
| Your own code | "Code you write is not Modified Code merely because it calls or links to Licensed Technology." | 1 |
| Your own licence | "the rest of your Product remains yours to license as you choose" | 2 |
| Source sharing | Allowed to anyone, with the EULA included and no added restrictions | 3 |
| Engine Product | "any Product that is designed or made available to enable others to (a) create, build, package, or export their own Products…", and any Product that includes Epic's editors and tools, or code "from the Developer or Editor directories of Unreal Engine". No exception for plugins or scripts is written | 7 |
| Duties of an Engine Product | Must say it is an independently maintained **fork of Unreal Engine**, in its interface, readme, release notes, download page and documents; a Release Form before distribution | 7, 20 |
| Seats | Free under **$10,000,000** gross revenue in 12 months, whole corporate group, funds raised included | 19(b) |
| Royalty | 5% after a product's first $1 million, minus quarters under $10,000 and sales through Fab or the Epic Games Store. Epic may offer programs with a lower rate | 21, 22 |
| Hosted use | "on a hosted basis in an environment where others create or operate Products": those products count as yours for royalty | 18 |

### 7.2 Older engines keep older terms

"Each version of the Licensed Technology is governed by the…" agreement that came with it (8(a)). If a product uses several versions, the newest version's agreement governs all of it.

**One exception to know.** Epic's October announcement says the two generative AI bans were deleted for all versions of Unreal Engine, and that existing users can choose to accept the new text (search extract). So "5.8 forbids sending engine text to a model" is out of date for a user who has accepted update 22. A user who has not may still be bound. **[COUNSEL]**

We did not find the agreement that shipped with 5.8. A 2023 copy ([PDF, version 18.1](https://cdn2.unrealengine.com/unreal-engine-end-user-license-agreement-18-1-a8e14000e547.pdf)) shows the stricter wording:

> "you may not combine the Licensed Technology with code or content that is licensed under any of the following licenses: GNU General Public License (GPL), Lesser GPL (LGPL) (unless you are merely dynamically linking a shared library), or Creative Commons Attribution-ShareAlike License."

> "Any public Distribution of Engine Tools … must take place through a marketplace operated by Epic such as the Unreal Engine Marketplace … or through a fork of Epic's GitHub UnrealEngine Network."

There, "Engine Tools" covered compiled code from the Editor folders **and** "other software that may be used to develop standalone products based on the Licensed Technology". So for 5.8 or earlier a **compiled** editor plugin handed out from our own site is doubtful, and the last phrase could be read to reach a Python one too. This is the strongest reason for a 5.9 floor.

### 7.3 What it means for us

1. **Our desktop app holds no engine code and must stay so.** It drives the user's own installed editor. It never downloads, bundles or copies the engine, an engine tool, engine headers or Epic sample content.
2. **Is our plugin an "Engine Product"?** Read literally, yes, it might be: a "Product" is anything "made using any Licensed Technology", and an Engine Product is one that helps others make their own. Python and no Epic code avoids the second test in section 7, not the first. The same reading could reach our desktop app. The duty to call it "a fork of Unreal Engine" would be absurd for a Python plugin. Ask Epic. **[COUNSEL]**
3. **Lower the risk now:** Python only, original code, no compiled part, free of charge, shipped as readable source, with its own permissive licence.
4. **Text sent to the model.** The EULA no longer forbids engine text in a prompt. But the 5.8 plugin's own log said: "You are responsible for ensuring your LLM provider does not use it as training input" ([forum copy](https://forums.unrealengine.com/t/2729403)). Whether 5.9 still prints it: UNVERIFIED. Keep zero retention as the target, and send the user's project files and compiler messages, not engine source files.
5. **Fab content tagged "NoAI"** is restricted, but how far is unsettled. The Fab EULA says "as training inputs"; the Epic Content License and the Fab terms say "inputs". An Epic moderator said on 13 October 2026 that the EULA wording is binding ([thread](https://forums.unrealengine.com/t/noai-content-inputs-or-training-inputs/2838630)). Whether an assistant may read such a project or see a screenshot was asked on [24 December](https://forums.unrealengine.com/t/using-noai-fab-content-game-animation-sample-mutable-sample-with-an-ai-coding-assistant-during-game-development/2887463) and has no answer from Epic. Until it does: ask the user per project, and send no pictures or data of NoAI assets by default. **[COUNSEL]**
6. **GPL tools stay outside.** Blender is a separate process that hands over a file. No GPL code goes in the plugin or in a game project.
7. **The author owes Epic, not us.** Say so once, when an Unreal project is first connected: EULA link, seats, royalty.
8. Epic's repository now holds an `AGENTS.md` telling coding agents to inform their user about the EULA before using engine source. It also says the agent's use counts as the user's acceptance. So a Claude Code build session must **not** open or clone the engine source: that would accept the EULA for the owner. We do not need the source.

## 8. Security notes

- Epic's port 8000 has no password. Our app cannot add one. What we can do: check the instance answer matches the project we connected; warn when the bind address is not loopback; offer to turn auto start off when we are not using it.
- Our policy layer is an **allowlist per engine version, matched on the inner toolset and tool names of `call_tool`**, and unknown means refused. Never allowed to the model: `ShellToolset`, `execute_python`, all of `FileSystemToolset`, `Engine.ConsoleSubsystem` and `CheatsToolset`, `ConfigSettingsToolset`, `PluginToolset`, `SlateInspectorToolset`, and `ProgrammaticToolset` on 5.8.
- An allowlist in our app is a rule for **our** model, not a lock on the port. Any other local program can still call the shell tool. The real lock is to leave those toolset plugins **disabled in the project**, never "All Toolsets". One catch: by its name, `execute_python` sits in the same plugin as Epic's level, actor and import tools (`EditorToolset`), so enabling those probably enables it too (UNVERIFIED). The safest set-up enables our own toolset alone and none of Epic's; test in the first subphase whether that is workable.
- Only our fixed scripts use Python, with data as arguments.
- Text read back from a project (asset names, notes, logs) is untrusted input to the model, like author text today.
- **CVE-2026-14765:** the `LaunchURL` Blueprint node starts local files by default, up to 5.8.0 ([INCIBE](https://www.incibe.es/en/incibe-cert/early-warning/vulnerabilities/cve-2026-14765), CVSS 7.7). We found no fixed version named. Set an http/https allowlist in projects we create.
- We found no CVE for Epic's MCP plugin or for EngineWire. That is not proof there is none. Godot's and Blender's MCP servers have had code injection CVEs this year.

## 9. What this means for the roadmap

**Design.**

```
bible → approved game spec (versioned JSON, our ids)
      → adapter contract (validate, preview, apply, read back, undo)
          ├─ live:  Epic's MCP server → our Python toolset + a short allowlist of Epic's tools
          ├─ batch: UBT, UAT, automation, commandlets (separate processes)
          └─ optional: EngineWire 0.6.0, for engines before 5.9
```

**Do.**

1. Make the Unreal adapter a set of **about 12 high-level tools of our own** (`apply_level_spec`, `import_approved_asset`, `apply_data_table`, `read_back`, `capture_views`…), in a Python plugin with no modules. The model never sees Epic's 2,400 tools.
2. Install the plugin into the project only after the user agrees. List it in the `.uproject` with an Editor-only target (`TargetAllowList`), since a plugin with no code modules has no module entry to carry it. Prove by a packaged build that nothing of it ships: Epic's plugin page does not describe this field.
3. Tag every actor and asset we make with our element id and spec version. That gives safe re-runs, read back and undo.
4. Require source control or take a copy before the first write. Each apply is one change list the author can revert.
5. First Unreal deliverable: **data tables and a grey-box level** from the bible. Characters, props and Blueprints come after. **Order trap:** a C++ row struct needs a compiler, which only arrives in step (e). So the first tables must use a struct asset (`UserDefinedStructToolset`), made or shipped without a compile, and move to a C++ struct later. Whether plain Python can make such a struct without Epic's toolset is UNVERIFIED: test it first.
6. C++ loop: write, close the editor with the user's consent, UBT, parse errors, at most a few repairs with a spend cap, reopen, run tests. The reference roadmap's five retries is a fair ceiling.
7. A test with zero tests run is "not assessed", never "passed".
8. Keep one table of tool names per engine version, and a contract test per version. Budget one adapter update for each engine release, about twice a year.
9. CI cannot hold the engine. Unit tests use a fake MCP server replaying recorded answers. A manual or self-hosted run on a real 5.9 machine is the release gate, recorded like the evaluation records.

**Change in the reference roadmap.**

| It says | Found |
|---|---|
| Unreal through EngineWire | Epic has its own server now. EngineWire becomes the optional route |
| `dcc-mcp-core` as the hub for all four tools | The Unreal adapter has 15 stars and no stable label. Write our own small contract |
| One MCP hub gives control | Epic's server has no login and includes a shell. Control must live in our allowlist |
| "Playable level" and working mechanics in one phase | Placement and data are dependable. Good-looking levels and large Blueprints are not. Split the phase |
| Unreal, Blender, Maya and a local model together | Epic recommends 32 GB for Unreal alone. Run one heavy tool at a time |
| Nothing on the EULA | A gate is needed: counsel on section 7, NoAI content, and the notice to authors |

**Phase order.** (a) find the engine and read a project, read only; (b) data tables; (c) grey-box level with read back and undo; (d) approved asset import from Blender or Maya; (e) C++ and compile loop; (f) tests, pictures, packaging; (H) hardening: hostile project text, wrong editor on the port, engine crash mid-apply, version drift, disk full.

## 10. Could not verify

- Epic's EULA web page, change log, 5.9 EULA article and `ai-info` page: all 403. The licence text came from Epic's GitHub repository through a reader that gives short quotes. Counsel must read the original.
- Whether Epic treats a third-party Python plugin as an Engine Product.
- Whether 5.9 still logs the "training input" warning, and what the MCP plugin's analytics send.
- Exit codes of UAT, the cook commandlet and the automation run.
- Whether the MCP server works fully in a commandlet, and whether pictures work with `-RenderOffscreen`. One project says pictures need a GPU-backed editor.
- Tool counts, and every "trust" rating in section 6. Nothing was run.
- LICENSE files of chongdashu, flopperam and kvick-games (none in their file listings), and IvanMurzak's separate PolyForm files.
- The agreement that shipped with 5.8, and whether `FileSystemToolset` is limited to the project folder.
- Last commit dates of most repositories: the pages did not show them. Dates above are npm, PyPI or release dates.
- `sam-david/unreal-mcp` and `ZigZagBoi1/unreal-mcp` appeared in searches. We did not open them. A PyPI package `unreal-engine-mcp` (MIT stated, 0.10.0, 31 July 2026, beta) also builds and packages by UAT; its licence file was not opened.
- The UE6 date and the UEFN server come from search extracts.

## Verification

Second pass, 2026-12-28, by a separate reader who tried to refute the report. Nothing was run. The three npm packages were unpacked and read, never executed.

**Opened again and held up.** Epic's MCP page (Experimental, `127.0.0.1:8000/mcp`, no authentication, origin check, auto start on, one call at a time, Execute as default, analytics on). The 5.9 announcement and date. The EULA in Epic's repository: sections 1, 2, 3, 6, 7, 8(a), 8(e), 18 to 22. The 2023 EULA PDF, both quoted clauses. LICENSE files of EngineWire, `ue-mcp`, VibeUE, dcc-mcp-unreal, runreal (MIT) and GenOrca, IvanMurzak (Apache-2.0). npm and PyPI versions and dates. EngineWire's token path, header, 62 consent-gated capabilities and receipts. Remote Control, Gauntlet, automation, functional test, World Partition and Interchange pages. CVE-2026-14765. No 5.9.1 release was found.

**Corrected.**

| Was | Now |
|---|---|
| "Older engines keep older terms", with no exception | Epic says the generative AI bans were lifted for all versions (update 22) |
| Only a compiled plugin was doubtful on old engines | The old text's last phrase can reach a Python plugin too |
| `ConsoleToolset` as a tool name to block | On the wire it is `Engine.ConsoleSubsystem`. A block on the old name would have missed it |
| Only downloads of `FileSystemToolset` refused | It also writes and deletes files. All of it refused. `ConfigSettingsToolset`, `CheatsToolset` and `ProgrammaticToolset` added |
| Allowlist by tool name | Must read the names inside `call_tool`, and is no lock against other local programs. Keep dangerous toolsets disabled |
| "Renamed most tools" | Counted: 281 of 832 names unchanged |
| NoAI content "may not be given to a generative model" | Epic's own documents disagree on "inputs" and "training inputs"; no answer on screenshots |
| `ue-mcp` "carries its own copy" of the Anthropic SDK | It depends on it |
| EngineWire read as one package | The npm part is only a proxy; the plugin is separate |
| Uncooked path-string content cited to Epic | It comes from the community field guide |
| Live Coding and `UFUNCTION`, as a fact from Epic | Forum answers only |
| Data tables first, but on a C++ struct that needs the later compile step | Start with a struct asset |
| `execute_python` treated as separable | It probably shares a plugin with Epic's level tools |
| Multicast address, and the PCG Python limit | No source found; removed or marked UNVERIFIED |

**Added.** `remiphilippe/mcp-unreal`, whose editor-free build, cook and test tools match our batch route. A warning that a build session must not open the engine source.

**Better official route missed?** None found. Epic's MCP server is still the best base, and no official packaging tool turned up.

**Read only through a search index:** the EULA change log, the October announcement, the UE6 date and the UEFN server.
