# Audit of the owner's reference roadmap, claim by claim

*Researched and independently re-checked 2026-12-28. A dated record, not maintained. What the re-check changed is at the end.*

The document audited is the owner's "AI Game Engine Orchestration Desktop App: Local-First Architecture & Roadmap" (161 lines). `L52` means its line 52.

How to read this file:

- **TRUE**: the source says the same. **PARTLY**: right in part, with a correction. **FALSE**: the source says otherwise. **UNVERIFIED**: no good source found.
- Sources were opened on 2026-12-28 unless marked *(search extract)*. Nothing was run. No engine was available.
- "(track: x)" means the fact was checked by another report in this folder, `docs/game/research/x.md`, and not opened again here.
- Classes: PORT, DEPEND, PROCESS (a separate program we start), INSPIRE, AVOID.

## 1. The short answer

1. **The direction is right.** Local first, the user's own key, structured specs, human gates, a snapshot before every change, a bounded repair loop, headless checks. Keep all of it.
2. **Every named repository exists.** None was invented. But four of the licence and capability statements would hurt us if a builder followed them.
3. **The largest gap is legal.** Unity's terms (last updated 16 November 2026; the restriction itself is older) bar AI agents except through a route Unity operates or designates. The Unity CLI is the only one named. A second clause, 17.2(gg), bars any plugin or integration without Unity's written authorisation. **That clause reaches our own Unity package too, not only the community bridges.**
4. **The makers now ship their own bridges.** Epic (since 5.8, track: unreal), Unity (CLI and Pipeline package) and Autodesk (Maya 2027.3). The roadmap knows about none of them. This moves the community servers to second place.
5. **`mcp-for-blender` is GPL-3.0-or-later now**, sends a usage record by default, and has no login on its socket. The roadmap lists it with no licence at all.
6. **Its app stack does not fit Inkquisitor.** Bun, Mastra, Drizzle, SQLite, the Vercel AI SDK and React Flow would replace six working parts. (Tauri replaces nothing: we have no desktop shell yet.) It reads as a plan for a new app, not for this one.
7. **It leaves out what the owner asked for.** No REA. No story, world or character bible. No hardening subphases. No prompts. No evaluation. No legal gates. No tests without the engines.
8. **Ten months is believable for a narrow product, not for the one described.** See section 7.

## 2. Claims, line by line

### 2.1 Section 1: the local-first case

| Line | Claim | Verdict | Correction and source |
|---|---|---|---|
| L6 | Assets reach gigabytes; local work removes uploads | TRUE | Ordinary reasoning. No figure to check. |
| L7 | No cloud tunnel; talk over stdio, local HTTP/SSE or sockets | PARTLY | SSE is out of date: the MCP revision of 2026-07-28 lists HTTP+SSE as deprecated ([changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)); use Streamable HTTP. Epic's server offers no stdio: "The `stdio` and WebSocket transports aren't supported" ([Epic](https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor)). EngineWire has an optional tunnel ([repo](https://github.com/ChiR24/Unreal_mcp)). |
| L7 | (implied) localhost is safe | FALSE | Local is not the same as authenticated. Epic's server has no authentication. Maya's port needs "no user identification, or authorization" ([Autodesk](https://help.autodesk.com/cloudhelp/2027/ENU/Maya-Tech-Docs/Commands/commandPort.html)). The Blender add-on's socket "has no authentication or encryption" ([README](https://raw.githubusercontent.com/ahujasid/mcp-for-blender/main/README.md)). |
| L8 | Keeps art, scripts and design documents "strictly on the user's machine", with BYOK cloud models too | FALSE as written | With a cloud key, whatever is in the prompt leaves the machine. `mcp-for-blender` also sends a "minimal anonymous usage record" by default (content such as prompts and code is opt-in) ([README](https://raw.githubusercontent.com/ahujasid/mcp-for-blender/main/README.md)). Epic's server has an analytics switch that is on by default ([Epic](https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor)). |
| L8 | 100% offline with local models | PARTLY | Possible for storage, search, checks and exports. Inkquisitor's model features each need a passing evaluation record, and none exists for a local model (track: model-layer). Say "offline for these features", never "100%". |
| L9 | No hosting overhead; no multi-tenant database | PARTLY | Hosting goes. Signing certificates, an update server, licence activation, crash reports and support on three systems arrive. The schema should stay as it is with one tenant in it (track: local-data-layer). |
| L9 | One-time licence, perpetual fallback or seats | PARTLY | A business choice, not a fact. But the source is readable, so a licence check is a courtesy, not a lock. The BUSL grant also needs new wording first (section 5). |

### 2.2 Section 3.1: the shell

| Line | Claim | Verdict | Correction and source |
|---|---|---|---|
| L52 | Tauri v2 is MIT / Apache-2.0 | TRUE | `@tauri-apps/cli` 2.13.1, "Apache-2.0 OR MIT" ([npm](https://www.npmjs.com/package/@tauri-apps/cli)). |
| L52 | Uses the system WebView | TRUE | Which means WebKit on macOS and Linux, Chromium (WebView2) on Windows. |
| L52, L157 | RAM "under ~100MB" | FALSE for this app | One comparison measured the **default** Tauri app at 125 MB on Ubuntu (USS), against 118 MB for Electron. With a real page loaded Tauri used more on all three systems, for example 370 against 312 MB on Windows with vscode.dev; those tables do not state their measure ([issue 5889](https://github.com/tauri-apps/tauri/issues/5889), December 2022). Readers there called it a smoke test. Our own server alone starts at 282 MB (`docs/operations/load-test.md`). |
| L52 | Bundles a TypeScript/Bun or Node sidecar | PARTLY | Possible. Tauri's guide uses `pkg`, and says other tools work; it does not document Bun for this ([guide](https://v2.tauri.app/learn/sidecar-nodejs/)). Bun ignores the worker `resourceLimits` our file readers rely on (track: desktop-shell). |
| L53 | Electron is MIT | TRUE | `electron` 45.8.2 ([npm](https://www.npmjs.com/package/electron)); file opened (track: desktop-shell). |
| L53 | Electron is "slightly heavier" | PARTLY | Mixed evidence, by system. The shell is the small part of our memory either way. |
| L53 | Node modules without a sidecar | PARTLY | True for a small app. Ours needs a server, a worker and a database, so there are child processes in both cases. |
| — | **Tauri recommended over Electron** | Reverse it | See `desktop-shell.md`: Tauri's custom protocol cannot stream a normal web response (its script-only IPC channels can, but our pages would need rewriting), the print export needs Chromium anyway, and the canvas runs best there. |

### 2.3 Section 3.2: storage, workflow, models

| Line | Claim | Verdict | Correction and source |
|---|---|---|---|
| L60 | Mastra is Apache 2.0 | PARTLY | Everything under a folder named `ee/` has another licence. The file names `@mastra/core/auth/ee`, `@mastra/core/agent-builder/ee` and `@mastra/editor/ee`, "including but not limited to" ([LICENSE.md](https://raw.githubusercontent.com/mastra-ai/mastra/main/LICENSE.md)). The 1.91.0 package of `@mastra/core` holds four such folders: `auth`, `agent-builder`, `identity` and `vault`. npm still says Apache-2.0. |
| L60 | `@mastra/core` and `@mastra/libsql` exist | TRUE | 1.91.0 (2026-12-18) and 1.35.1 ([npm](https://www.npmjs.com/package/@mastra/core)). 48 MB unpacked for core. |
| L60 | Zod steps with suspend and resume | TRUE | Snapshots "persist across deployments and application restarts" ([docs](https://mastra.ai/docs/workflows/suspend-and-resume)). The page is silent on code that changed in between. |
| L60 | Saves straight to a local LibSQL file | PARTLY | It saves to whichever store you configure. LibSQL is one of them. |
| — | (not said) | Hazard | On 2026-06-17 an old maintainer account republished more than 140 `@mastra` packages with one added dependency, `easy-day-js`. Its install script dropped a wallet stealer and a remote access tool. Clean versions followed, `@mastra/core` 1.42.0 and later ([Snyk](https://snyk.io/blog/a-forgotten-contributor-account-compromised-the-entire-mastra-npm-package-scope/)). |
| L61 | Drizzle is Apache 2.0 | TRUE | [LICENSE](https://raw.githubusercontent.com/drizzle-team/drizzle-orm/main/LICENSE) opened; 0.45.4, 2026-10-08. |
| L61 | A database file inside the game project is a good home | FALSE for this product | Git cannot merge it, two people cannot share it, and it holds private drafts. Better: text in the project, database in app data (track: local-data-layer). |
| L62 | Vercel AI SDK is Apache 2.0 | TRUE | `ai` 7.1.21, licence in the package read. |
| L62 | Points "seamlessly" to Ollama and LM Studio | PARTLY | "The AI SDK supports Ollama through two **community** providers" ([docs](https://ai-sdk.dev/providers/community-providers/ollama)). A model that answers is also not a model that passes our checks. |

### 2.4 Section 3.3: the bridges

| Line | Claim | Verdict | Correction and source |
|---|---|---|---|
| L69 | DCC-MCP exists at `github.com/dcc-mcp` | TRUE | 145 repositories; adapters for Maya, Blender, Unreal and Unity among others ([page](https://github.com/dcc-mcp)). |
| L69 | `dcc-mcp-core` gives main-thread dispatch, many-instance routing and jobs | TRUE, modestly | It "dispatches work to the main thread when the host API requires it", and lists open instances. Workflows resume only when persistent storage is configured ([repo](https://github.com/dcc-mcp/dcc-mcp-core)). MIT, 0.22.7, 2026-12-26 ([PyPI](https://pypi.org/project/dcc-mcp-core/)). |
| L69 | It is a good single hub for all four | FALSE | One visible member, 68 PyPI releases since 4 July, 0.x. The Unreal adapter needs core below 0.21; the Maya, Blender and Unity ones need 0.22.2 or later. They cannot share an environment (PyPI metadata read). The Unity adapter has [2 stars](https://github.com/dcc-mcp/dcc-mcp-unity). |
| L98 | `dcc-mcp-core` scans install paths for the four apps | **FALSE**, as far as we can read | Its README describes sessions that **register** themselves and says nothing of finding installed programs. The Windows and Linux wheels of core 0.22.7 and server 0.22.6 were unpacked and searched: no install path, registry key or program name of the four tools. Only the separate Unity adapter guesses Unity's default folder. We must write this ourselves. |
| L70 | `ahujasid/mcp-for-blender` edits a live scene over a local socket | TRUE | Python server 2.7.0, 2026-12-21 ([PyPI](https://pypi.org/project/mcp-for-blender/)). |
| L70 | (implied) free to use and embed | **FALSE** | It is `blender-mcp` renamed. GPL-3.0-or-later from 2.4.0. MIT only up to 2.3.4 ([README](https://raw.githubusercontent.com/ahujasid/mcp-for-blender/main/README.md), [LICENSE](https://raw.githubusercontent.com/ahujasid/mcp-for-blender/main/LICENSE)). It runs any Python; its safe mode is off by default. A paid tier exists. |
| L71 | `open201miles/blender-use-mcp` starts `blender --background` | TRUE | "Each call spawns `blender --background --python <script.py>`" ([repo](https://github.com/open201miles/blender-use-mcp)). MIT. 2 stars, 0 forks, alpha. Not on PyPI. |
| L71 | FBX check and four-view renders | TRUE | Same page. |
| L71 | Polycount budgets | FALSE | Not on the page. It counts meshes, empties and materials. |
| L117 | It finds non-manifold geometry | FALSE | It checks rotation, floating parts, pivot, scale residue and stray empties. |
| L72 | `CoplayDev/unity-mcp`, "50+ tools" | PARTLY | "50 focused MCP tool entrypoints": 50, not 50+. MIT, [file opened](https://github.com/CoplayDev/unity-mcp/blob/main/LICENSE). v10.4.0, 2026-12-27, 17.1k stars ([repo](https://github.com/CoplayDev/unity-mcp)). |
| L72 | Roslyn C# validation | PARTLY | Optional. The default is a "fast structural validator". Roslyn must be installed into the project's `Assets/Plugins/Roslyn/` and Unity restarted ([guide](https://coplaydev.github.io/unity-mcp/guides/roslyn)). |
| L72, L142 | It has Autopilot playtesting | **FALSE** | Autopilot is another product, [ramenvr/autopilot](https://github.com/ramenvr/autopilot). The Unity README only advertises it. Apache-2.0, 985 stars, Windows and macOS. It covers Unreal, Unity, Godot and Roblox. It needs an Aura account or a TypeSafe API key. Whether anything can run locally is UNVERIFIED; its README does not say. |
| L72 | `funplay-unity-mcp` has a persistent broker | PARTLY | Real: [FunplayAI/funplay-unity-mcp](https://github.com/FunplayAI/funplay-unity-mcp), MIT ([file](https://raw.githubusercontent.com/FunplayAI/funplay-unity-mcp/main/LICENSE)), 338 stars. The broker is "Experimental" and **off by default**. Direct HTTP inside Unity is the default. No authentication is mentioned. It has an `execute_code` tool for C#; its checks are on by default but a client can switch them off per call. |
| L73 | EngineWire is `ChiR24/Unreal_mcp` | TRUE | MIT ([file](https://raw.githubusercontent.com/ChiR24/Unreal_mcp/main/LICENSE), track: unreal). 0.6.0 stable, 1.2k stars ([repo](https://github.com/ChiR24/Unreal_mcp)). |
| L73 | Local HTTP plus an editor plugin | TRUE | `http://127.0.0.1:3000/mcp`. |
| L73 | Folder-scoped permissions and local capability tokens | TRUE | The token is at `<YourProject>/Saved/MCP/capability-token`. "Scoped tokens can restrict access to specific folders." The best security story of the named servers. Its page says remote apps "can never run Python, C++ or a build"; it says nothing of that kind about local clients. |
| L74 | `GimbalGoats/GG_MayaMCP` drives Maya through `commandPort` | TRUE | 71 typed tools, Maya 2024 and later, MIT, 42 stars ([repo](https://github.com/GimbalGoats/GG_MayaMCP)). |
| L74 | `commandPort` is a fit channel | **FALSE** | Autodesk: "all commands (including `system(...)`) are allowed" for anyone who connects ([docs](https://help.autodesk.com/cloudhelp/2027/ENU/Maya-Tech-Docs/Commands/commandPort.html)). The tool's own caution does not close the port to others. |
| L74 | "MayaMCP" | PARTLY | Exists (`PatrickPalmer/MayaMCP`). No commit since May 2025 (track: maya). |
| L65 | All bridges are third-party, open source | Out of date | Official routes now exist. See 2.7. |

### 2.5 Section 3.4: 3D, UI, ComfyUI

| Line | Claim | Verdict | Correction and source |
|---|---|---|---|
| L77 | glTF-Transform runs in Node; Draco and Meshopt | TRUE | 4.5.1, MIT, package licence read ([functions](https://gltf-transform.dev/functions)). |
| L77 | KTX2 conversion in `core` / `functions` | **FALSE** | Read in the 4.5.1 package: `textureCompress` writes JPEG, PNG, WebP and AVIF only. KTX2 is in the **CLI** package, which calls the separate `ktx` program and stops without KTX-Software 4.4.0 or later (`src/transforms/toktx.ts`). |
| L77 | Geometry validation | FALSE | `inspect` reports counts and sizes. Nothing checks topology. For the format, its **CLI** package has a `validate` command that runs Khronos glTF-Validator; `core` and `functions` do not. Topology needs our own Blender script. |
| L77 | Runs on Bun too | UNVERIFIED | Not checked. |
| L78 | React Three Fiber shows `.glb` files | TRUE | MIT ([file](https://raw.githubusercontent.com/pmndrs/react-three-fiber/master/LICENSE)), 9.8.2, 2026-10-14. Accepts React 19 below 19.4. We are on 19.3. Pin it. |
| L79 | React Flow is `@xyflow/react` | TRUE | MIT, package licence read, 13.1.0, 2026-12-10. |
| L80 | ComfyUI local API | TRUE, licence missing | It is **GPL-3** ([file](https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/LICENSE)). A separate program the user installs. Never bundled, never copied. |
| L80 | Concept art, textures and 3D "completely offline" | PARTLY | Possible on strong hardware. Each model has its own licence. Some bar commercial use, and one well-known 3D family excludes the EU (track: asset-generation). |

### 2.6 The axis statement (L112)

"Z-up for Unreal/Blender vs. Y-up for Unity/Maya" is **TRUE but dangerous if used alone.** It leaves out handedness, forward axis and units.

| Tool | Up | Hand | Length unit | Source |
|---|---|---|---|---|
| Unreal | Z | Left. X forward, Y right | Centimetre | [axes](https://dev.epicgames.com/documentation/en-us/unreal-engine/coordinate-system-and-spaces-in-unreal-engine), [units](https://dev.epicgames.com/documentation/en-us/unreal-engine/units-of-measurement-in-unreal-engine) |
| Unity | Y | Left | "One Unity unit is one meter" | [Unity support](https://support.unity.com/hc/en-us/articles/10706367652756-Why-does-the-imported-FBX-model-look-different-from-other-applications) |
| Blender | Z | Right | UNVERIFIED here (metre, commonly; the manual refused our reader) | same page |
| Maya | Y **by default**; the user can switch to Z | Right | Centimetre by default; the user can change it (Autodesk help, *search extract*) | same page, and [Autodesk](https://help.autodesk.com/cloudhelp/ENU/MayaCRE-ManagingScenes/files/GUID-DAB331B4-7623-4810-9740-DB526F85333F.htm) |

What follows:

- Up axis is a **setting to read**, not a fact about the tool.
- Unreal and Blender share Z-up but not handedness. A bare "Z-up" rule gives mirrored levels.
- Unity and Unreal differ by a factor of 100 in length.
- Exporters and importers already convert. A "normalise" step on top turns models twice. Rigged models break worst.
- Rule: one canonical space in our own spec, one conversion a tool pair, and a test asset with a known height and three marked axes.

### 2.7 What the roadmap could not know: the official bridges

| Tool | Official route | State | Source |
|---|---|---|---|
| Unreal | "Unreal MCP" plugin, `http://127.0.0.1:8000/mcp` | **Experimental**, no authentication | [Epic](https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor) |
| Unity | Unity CLI with an MCP mode, on the Pipeline package | Supported. The older in-Editor server is deprecated | [Unity](https://docs.unity.com/en-us/unity-cli/replace-mcp-server-unity-cli) |
| Unity | Its safety | Loopback, a token on each command, web pages refused. "You can't disable the `eval` command." `unity mcp --exclude-tools script eval` hides it from the MCP client only | [Unity](https://docs.unity.com/en-us/unity-cli/unity-cli-security) |
| Unity | Its rules for others | "All third-party AI tools and MCPs are subject to Unity Core Standards", wherever distributed. Packages must be signed | [Core Standards](https://unity.com/core-standards) |
| Unity | Its own agent plugin for Claude Code, Codex and others: Unity skills plus the CLI | 0.1.12-beta in its examples. Under the Unity Companion License, so **no skill text may be copied** (INSPIRE at most) | [repo](https://github.com/Unity-Technologies/unity-agent-plugin) |
| Maya | MCP server in Maya 2027.3, Tech Preview | "Available only in an interactive Maya session": no batch, no standalone. An outside client's scripts always wait for approval | [Autodesk](https://help.autodesk.com/cloudhelp/2027/ENU/Maya-MCP/files/GUID-86CD2055-3E4A-499E-A5C7-79BBB95F2DB7.html) |
| Blender | Blender Lab server | GPL-3; runs code with no guards | track: blender |

### 2.8 Sections 4 and 5: the plan's own claims

| Line | Claim | Verdict | Correction |
|---|---|---|---|
| L92 | Mastra makes workflows survive a restart | TRUE | So does the job design we already have (claims, heartbeats, named stops). |
| L94 | Keys in the OS keychain | TRUE, keep | On Linux without a secret store it is weak. Refuse there (track: model-layer). |
| L100 | "Green status lights" for installed apps | PARTLY | Installed is not licensed, and not connected. Show each state apart. |
| L108 | Write to `/Assets/Raw/` | Risky | Unity imports everything under `Assets` at once. Write to a staging folder outside it. Move on approval. |
| L113 | "Automated retopology ... and auto-rigging" | PARTLY | UVs, decimation and LODs are dependable. Topology that bends well, and rigs on any shape, are not. |
| L117 | A vision model inspects contact sheets | PARTLY | It may raise a flag. It must never be the pass. |
| L126 | OpenUSD as the canonical level file | PARTLY | Epic's 5.9 documentation labels its USD support Beta ([docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/universal-scene-description-in-unreal-engine)). Unity's new USD Toolkit (`com.unity.usd-toolkit`, 6 October 2026) is experimental and not for production, with no skinned meshes, animation or physics ([report](https://www.moguravr.com/?p=378985), in Japanese). Use our own versioned JSON. USD may be an export. |
| L133 | Roslyn "compiler verification" through `unity-mcp` | PARTLY | It is a write-time check. The truth is Unity's own compile. |
| L133 | At most five retries | Fine | Add a spend cap. Stop when the same error repeats. |
| L142 | Unreal Functional Tests; navmesh, collision and win states | PARTLY | The test tools exist. Someone still has to write each test. No test run means "not assessed". |
| L145 | Shell out to `git`, `git-lfs`, `p4` | TRUE, keep | Arguments as a list, never a shell string. |
| L146 | "Instant one-click rollback" | PARTLY | A commit does not hold untracked files, unsaved editor state or engine caches. Rolling back under an open editor can corrupt it. |
| L148 | Delta updates by Tauri or Electron | PARTLY | Tauri's page describes whole bundles and no deltas ([updater](https://v2.tauri.app/plugin/updater/)). `electron-updater` does deltas for NSIS, the macOS zip and AppImage ([docs](https://www.electron.build/docs/features/auto-update)). |
| L148 | `.msi` with auto-update | PARTLY | With Electron, plan on NSIS: the page names no MSI, and the `electron-updater` 6.8.11 package holds no MSI updater. Tauri's updater does take MSI. |
| L149 | Skill packs with Python and C# templates, shared through Git | Hazard | That is code from strangers, run with the user's rights. Data-only packs first. Signed code packs later, or never. |
| L157 | Pause ComfyUI and Ollama | TRUE, keep | Ollama has `ollama stop` and `keep_alive: 0` ([FAQ](https://docs.ollama.com/faq)). Ask the program to free memory; do not suspend the process. |
| L158 | Unity recompiles drop in-process connections | TRUE | The official route already keeps its token and port through a reload (track: unity). A lost reply means "may have run". Read back; never resend blindly. |
| L161 | Snapshots, project-root jail, confirm deletes | TRUE, not enough | The jail means nothing while any tool can run Python or C#. Those tools must be off, or approved each time as code. |

## 3. Repositories, and what we do with each

| Repository | Licence (file opened here?) | Latest | Class | Decision |
|---|---|---|---|---|
| [electron](https://github.com/electron/electron) | MIT (yes) | 45.8.2 | DEPEND | The shell |
| [tauri](https://github.com/tauri-apps/tauri) | Apache-2.0 OR MIT (track) | 2.13.1 | INSPIRE | Its permission model |
| [mastra](https://github.com/mastra-ai/mastra) | Apache-2.0 except `ee/` (yes) | 1.91.0 | AVOID | Mixed licence, second state store, June incident |
| [drizzle-orm](https://github.com/drizzle-team/drizzle-orm) | Apache-2.0 (yes) | 0.45.4 | AVOID | Good library; we have Prisma |
| [vercel/ai](https://github.com/vercel/ai) | Apache-2.0 (yes) | 7.1.21 | INSPIRE | Would go round our one model seam |
| [dcc-mcp-core](https://github.com/dcc-mcp/dcc-mcp-core) | MIT (yes) | 0.22.7 | INSPIRE | Dispatch queue, tool metadata |
| [dcc-mcp-unity](https://github.com/dcc-mcp/dcc-mcp-unity) | MIT (yes) | 0.19.0 | PORT (rules only) | Best write rules seen: no delete, no raw code run, 256 KiB cap, compare the SHA-256 before a write. It **can** write C# source, once the operator sets `DCC_MCP_UNITY_ALLOW_SOURCE_WRITES=1`; Unity then compiles and runs it. Unity's terms still apply |
| [mcp-for-blender](https://github.com/ahujasid/mcp-for-blender) | **GPL-3.0-or-later** (yes) | 2.7.0 | AVOID | Licence, telemetry, open socket |
| [blender-use-mcp](https://github.com/open201miles/blender-use-mcp) | MIT (yes) | alpha | PORT | The checks and camera code, not the server. They import `bpy`, so they go in the GPL runner folder (below). `blender.md` found a better source for scripts and policy: `djeada/blender-mcp-server` (MIT) |
| [unity-mcp](https://github.com/CoplayDev/unity-mcp) | MIT (yes) | 10.4.0 | INSPIRE | Until Unity answers in writing |
| [funplay-unity-mcp](https://github.com/FunplayAI/funplay-unity-mcp) | MIT (yes) | 0.8.2 | INSPIRE | Same |
| [autopilot](https://github.com/ramenvr/autopilot) | Apache-2.0, copyright line left blank (yes) | no release | INSPIRE | Needs an account or a third-party model |
| [Unreal_mcp / EngineWire](https://github.com/ChiR24/Unreal_mcp) | MIT (yes) | 0.6.0 | PROCESS, optional | For engines before Epic's own server. Tunnel never on |
| [GG_MayaMCP](https://github.com/GimbalGoats/GG_MayaMCP) | MIT (yes) | 0.6.1 | PORT | Tool shapes and input checks. Not its channel |
| [glTF-Transform](https://github.com/donmccurdy/glTF-Transform) | MIT (yes) | 4.5.1 | DEPEND | Budgets and optimisation |
| [react-three-fiber](https://github.com/pmndrs/react-three-fiber) | MIT (yes) | 9.8.2 | DEPEND | One read-only viewer, loaded on demand |
| [xyflow](https://github.com/xyflow/xyflow) | MIT (yes) | 13.1.0 | DEPEND, only if needed | We have tldraw. A read-only pipeline graph may justify it |
| [ComfyUI](https://github.com/Comfy-Org/ComfyUI) | GPL-3.0 (yes) | track | PROCESS | The user's own install |
| [REA](https://github.com/morluto/rea) | MIT ([yes](https://raw.githubusercontent.com/morluto/rea/main/LICENSE)) | 7.2.0, 2026-12-17 | PROCESS | Absent from the reference roadmap. See `rea.md` |

**A licence trap the reference roadmap does not mention.** Scripts that import Blender's `bpy` must be GPL when they are shared, by the Blender Foundation's reading (track: blender). BUSL-1.1 is not GPL-compatible. So "our own Blender scripts" means one separate folder under GPL-3.0-or-later, started as its own process, exchanging files with our app. No BUSL code goes into it, and `bpy` is never imported anywhere else.

## 4. What is right and should be kept

| Idea | Lines | How it lands here |
|---|---|---|
| Local files, no asset uploads | L6 | As written |
| Key in the OS keychain | L94 | As written |
| Structured, validated design documents and an asset manifest | L95 | As new kinds in the bible, not a separate JSON file |
| Lock a milestone before production | L96 | An approved, numbered spec version. Adapters read only that |
| Human gate with approve or regenerate | L109 | Same rule as "the author decides" |
| Engine-neutral level first, then a push to one engine | L126–127 | Our own JSON. The best idea in the document |
| Headless checks before anything enters an engine | L115–117 | Before live editing, not after |
| Bounded compile and repair loop | L133 | Plus a spend cap |
| Checkpoint before each batch | L146 | From the first write, not from month 8 |
| Resource guard | L157 | One heavy tool at a time |
| Queue in our app, reconnect after a reload | L159 | Plus read back before a retry |

## 5. Where it conflicts with Inkquisitor as it exists

Checked against `docs/ROADMAP.md` sections 2 and 3, `package.json` and `LICENSE`.

| Reference roadmap | Inkquisitor today | Resolution |
|---|---|---|
| Tauri or Electron with a fresh React app | Next.js 16 server, React 19, a worker, an exporter | Keep the server. Electron starts it |
| SQLite or LibSQL with Drizzle | Prisma 7 on PostgreSQL, with row policies, triggers and pgvector that hold the product's promises | Bundle PostgreSQL. No second store |
| Mastra workflows | BullMQ jobs with claims, heartbeats, budgets and named outcomes | Extend these. "Waiting for the author" is a row, not a paused process |
| Vercel AI SDK, any provider | Rule 3: one file loads the model SDK. Guard, ledger, spend ceiling | Widen the seam by one reviewed adapter at a time |
| "Multi-agent pipeline" writes the design document (L95) | Rules 1, 2 and 5: ask first, cite the answer, the author accepts | The interview fills the game kinds. **This is the product.** An idea-to-document generator throws it away |
| Agents write content; silent on prose | D3: the AI never writes manuscript prose | The owner must decide what D3 means for dialogue, barks, quest text and item text. Default: D3 holds. Code and placement are not prose |
| No evaluation of prompts | Rule 9 and D11: a set, a budget and a real-model record for each prompt | Every new prompt, and one record for each model it may run on |
| React Flow canvas | tldraw 3.x with the watermark (D1), three maps with version locks | Reuse. A level layout is a new map kind, not a new canvas |
| `.orchestrator/` holds the state | Author text encrypted at rest (rule 4) | A text export folder, off until the author says yes |
| Failed assets "automatically loop back" (L117) | Spend ceiling, bounded repair | At most a stated number of tries, then stop and say so |
| Skill packs from other people | Packs mount only after a scan and an evaluation record | Same gate, stricter |
| A sold local product | BUSL-1.1. The grant covers "your own writing" and "internal editorial work", and bars an "embedded" competing product | A studio making a game to sell is not clearly covered. Owner and counsel, before any public build |
| Five months before the first check of a level | Rule 8: one pull request each subphase, a hardening subphase each phase | Restructure |

## 6. What is missing

| Missing | Why it matters | Where to put it |
|---|---|---|
| **REA** | The owner asked for it by name. It reads how a game is *built*, not its design; it cannot open Unreal packages (track: rea) | Its own phase, with a legal gate first |
| **Game concept dissection** | REA's facts are only one kind of evidence. Notes and captures from play are others | With the pattern engine of Phase 8 |
| **Story, world and character bible** | The owner's core request. The roadmap has one "GDD" and no cast, no lore, no canon check | First game phase |
| Unity's agent and integration terms | 17.2(ff) bars agents "unless such access is via Authorized Agentic Access". Section 26 names the Unity command line interface and authorises agents "that you operate" through it. 17.2(gg) separately bars any plugin "without Unity's prior written authorization, including through any Additional Terms ... Documentation or Policies" ([terms](https://unity.com/legal/terms-of-service)). Unity's documentation explains how to [ship commands in your own package](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/ship-commands-in-package.html): a good argument, not a ruling | Gate before any Unity code |
| Other terms: Unreal's EULA, Autodesk's General Terms 8.3 (API use for "internal business use"; commercial software may need a developer licence, track: maya), GPL for Blender scripts, reverse engineering law, AI marking and store disclosure | Can stop a release | Counsel brief in the first phase |
| Security model | Local ports, tool descriptions that change, hostile scene files, orders hidden in asset names | Before the first bridge |
| Untrusted input rule for tool output | Names and logs reach the model | Reuse the guard and the fence |
| Tests without Maya, Unity, Unreal or a GPU | CI has none, and licences limit it | Recorded answers, a fake server for each adapter, plus a signed run on a real machine as the release gate |
| Hardening subphases | House rule 8 | One a phase |
| Prompts for each subphase | The owner asked for them | Each subphase |
| Backup and restore | No server copy exists any more. A lost laptop is a lost book | Before the first beta |
| Licence activation, offline grace, second machine, refunds | L9 names the models and stops there | Late, but designed early. Must never lock an author out of their own text |
| Signing, notarisation, antivirus false alarms | Validation can take weeks | Start in the first phase; it blocks testers |
| Provenance of each asset | Tool, model, model licence, prompt, person | In the manifest from day one |
| What happens to the hosted product | Two editions or one? | Owner decision |
| Engine version drift | Each new version can rename tools | A version table and a contract test for each |
| Audio | L105 promises it. No tool is named | Drop from version one, or write it down |

## 7. Is the schedule credible?

The reference roadmap says 10 months and names no team size.

| Phase | Verdict | Why |
|---|---|---|
| 1 (months 1–2): shell, project, keys, design document, discovery of four tools | **Credible for a new, empty app. Not for this one** | Moving a server product to a desktop is a phase alone. Another track puts the sign-in and hosted-surface part at 31–53 working days, with low confidence and without the database, queue or installer (`local-auth-saas.md`) |
| 2 (months 3–4): generation, retopology, rigging, Maya and Blender, headless checks | **Not credible as written** | The exit asks for a rigged character end to end from generated meshes. One clean prop is realistic |
| 3 (months 5–7): both engines, levels, coding agents, "playable level" | **Not credible** | Two engines, three languages and a shared level format in three months. One engine, one grey-box level and one data table is realistic |
| 4 (months 8–10): playtests, version control, packaging, updates | **Wrong order** | Snapshots must come before the first write. Signed builds must come before the first tester |

Our own record is a guide, with a warning. The implementation notes run from 2026-11-18 to 2026-12-27 and cover Phases 0 to 7 plus 8.0. `docs/ROADMAP.md` section 5 had put Phases 0 to 7 at about 29 weeks. So code arrives much faster than planned. **That does not carry over to this work.** That product could be tested in CI from end to end. Here the slow parts are:

- a person sitting at a real Maya, Unreal or Unity machine;
- replies from Unity and from counsel;
- certificate checks;
- paid evaluation runs for each prompt and each model;
- engine releases that move the floor.

Do not give months in the new roadmap. Give an order, an exit test, and the outside waits for each phase.

## 8. What this means for the roadmap

1. **Use the reference document for its aims, not its stack.** State this at the top, with a table of departures, so no builder session follows the old text.
2. **Order the work so:**
   1. decisions, counsel brief, letter to Unity, signing accounts;
   2. the local edition: Electron, bundled PostgreSQL, queue, keys, backup, first signed build, with no game feature;
   3. the game bible: kinds, templates, interview packs, evaluation sets;
   4. the bridge layer: policy table, approvals, snapshots, audit, fake tools;
   5. Blender headless, then asset checks;
   6. one engine to a grey-box level;
   7. the second engine;
   8. reverse engineering of game concepts with REA and the author's own notes. It needs only 2 to 4, so it can run beside 5 to 7;
   9. Maya, optional;
   10. code and compile loop, play tests, packaging.
3. **Official bridges first, community second.** Unreal: Epic's server plus our own small toolset. Unity: the Unity CLI plus our own signed package, only once 17.2(gg) is answered; without an answer, the CLI and its built-in commands alone. Maya: our own plugin and `mayapy`, only once Autodesk's section 8.3 is answered. Blender: our own headless scripts, in a separate GPL folder.
4. **Never enable a raw code tool by default.** Where it cannot be turned off, as with Unity's `eval`, our supervisor refuses it by name, starts `unity mcp` with `--exclude-tools`, and says plainly that this does not stop other programs.
5. **Write the coordinate rule once** (section 2.6), with a test asset. Make it an exit test for every tool pair.
6. **Do not promise KTX2 without KTX-Software.** Decide: detect it, bundle it, or use WebP and let the engine compress.
7. **Do not name Autopilot as a Unity feature.** If wanted, it is a separate, optional, networked product with its own review.
8. **Ship snapshots with the first adapter.** A test must break an apply half way and restore byte for byte.
9. **Split every "exit" into what code can prove and what a person must see.** No model verdict counts as a pass.
10. **One hardening subphase a phase**, each with hostile files, wrong program on the port, killed process, full disk and version drift.
11. **Keep the "no zero is complete" rule** for assets, tests and builds: nothing run reads "not assessed".
12. **Keep one heavy tool at a time** as the default resource rule.

### Questions for the owner

1. Do you accept Electron and bundled PostgreSQL in place of Tauri and SQLite?
2. Does the hosted product go on beside the desktop one?
3. Does D3 cover game dialogue, barks, quest and item text?
4. Which engine comes first? Unity waits for a written answer. Unreal's own bridge is experimental.
5. Is Maya required for version one, or optional for people who own it?
6. Will you write to Unity for permission under 17.2(gg), or shall counsel? The same question for Autodesk under section 8.3.
7. Who has the real machines for the release checks, and how often?
8. How will the desktop product be sold, and what may a user still do when a licence ends?

## 9. Could not verify

- Whether `dcc-mcp-core` finds installed programs in some way that leaves no plain text in its compiled files. None was seen.
- Whether Autopilot can use a local model or work offline.
- Unity's position on local third-party bridges. The sources differ. The terms are quoted above. In July a Unity staff member wrote, as "an informal clarification" that is not legal guidance: "If it is driving the Unity editor, that is where the terms come into play"; "3rd party MCPs are and will continue to be allowed through authorized channels", naming the Asset Store, the Verified Partners program and tools that meet the Core Standards; and that Unity "will not be enforcing this restriction until we have vetted these 3rd parties" ([forum](https://discussions.unity.com/t/new-terms-of-service-is-unity-restricting-local-ai-tools-and-ai-training/1724661)). This is hopeful, and it predates the November text. Do not build a paid product on it. The same thread says copying Unity's documentation for AI tools breaks 17.2, so no Unity manual text goes into our prompts or packs.
- Default length unit in Blender. Its manual, licence page and Lab repository refused our reader, so the Blender rows rest on `blender.md`.
- Memory of current Tauri and Electron. The comparison is four years old.
- Unity's USD Toolkit, from Unity's own page. Only a news report was opened.
- Whether glTF-Transform runs on Bun.
- Release dates of `funplay-unity-mcp`, `blender-use-mcp` and Autopilot. Their pages showed none.
- Star counts come from pages on one day and will move.
- Rows marked "track" rest on the other reports in this folder.

## Verification

Checked again on 2026-12-28 by a second pass that assumed the report was wrong.

**Opened again and confirmed**

- LICENSE files: `mcp-for-blender` and ComfyUI (GPL-3); `dcc-mcp-core`, `dcc-mcp-unity`, `blender-use-mcp`, `unity-mcp`, `funplay-unity-mcp`, `Unreal_mcp`, `GG_MayaMCP`, REA, glTF-Transform, React Three Fiber, React Flow, Electron (MIT); Drizzle and the Vercel AI SDK (Apache-2.0); Autopilot (Apache-2.0, copyright line blank); Mastra (split licence).
- Every npm and PyPI version and date in the tables.
- In the unpacked packages: `textureCompress` writes no KTX2; the CLI's KTX step needs KTX-Software 4.4.0.
- The quoted clauses from Unity's terms, Unity's CLI security page, Epic's server page, Autodesk's `commandPort` page and the MCP changelog.
- This repository: the 282 MB start figure, the BUSL grant wording, decisions D1, D3 and D11, rules 1 to 9, the 29 weeks, the note dates, React 19.3 and tldraw 3.x. The cited lines of the reference roadmap.

**Changed**

| Was | Now |
|---|---|
| Unity's limits hit the community bridges | They reach our own Unity package too (17.2(gg)). Now quoted from the terms, not a search extract. Core Standards and package signing added |
| "Our own headless scripts" for Blender, no licence note | `bpy` scripts must be GPL when shared; a separate folder and process |
| Maya plugin with no legal condition | Waits for an answer on Autodesk's section 8.3 |
| `dcc-mcp-core` finding installed tools: unverified | No such code found in its Windows and Linux packages |
| `dcc-mcp-unity` has "no code" | No raw code run, but an operator switch lets it write C# source |
| Nothing in glTF-Transform checks a file | Its CLI has a `validate` command for the format. Still no topology check |
| Tauri "cannot stream answers" | Cannot stream a normal web response; it has script channels |
| Autopilot's model "is not local" | The README does not say: UNVERIFIED |
| Mastra's two `ee` folders; "install script" in every package | Four such folders in the core package; one added malicious dependency |
| Maya server known from a news report | Autodesk's own page opened. Interactive only, approval always on for outside clients |
| Unreal and Unity USD status from search extracts | Epic's page opened (Beta). The Unity news report opened (no animation either) |
| Unity's own agent plugin not mentioned | Added to 2.7 |
| MSI "not listed" | Confirmed in the `electron-updater` package. Tauri does support MSI updates |
| "Seven working parts" replaced | Six; there is no desktop shell today |

**Not checked again:** facts marked "track", Unreal's EULA, Autodesk's General Terms, REA's behaviour, and star counts beyond one page view.
