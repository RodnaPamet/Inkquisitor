# Unity automation: who drives the Editor, on what terms, and how we check the result

*Researched and checked 2026-12-28. A dated record, not maintained. Corrections are listed at the end.*

Nothing here was run. No Unity Editor was available. Facts come from pages opened on this date. Reliability ratings are judgements from documentation, not measurements.

## In short

- **Unity now ships the thing the reference roadmap wanted from third parties.** The Unity CLI (`unity`, 1.3.0) plus the Unity Pipeline package (`com.unity.pipeline`, 1.2.0) drive a local Editor over loopback, with a token, through domain reloads. It also has an MCP mode. It is free and needs no Unity AI subscription.
- **Unity's terms now name that route.** Since 2026-06-30, AI agents may reach a Unity "Offering" only through an interface Unity operates or designates. Since 2026-11-16 the Unity CLI is named as one. "Offering" includes the Editor.
- **The older official MCP server is deprecated.** It lived in `com.unity.ai.assistant`. Do not build on it.
- **CoplayDev/unity-mcp and funplay-unity-mcp are real, MIT and active.** They are now the second choice. Neither documents authentication on the local endpoint.
- **IvanMurzak/Unity-MCP is a licence trap for us.** Two parts it uses are under PolyForm Shield, which bars makers of competing AI game tools. That is what we are building.
- **Recommended design:** our own small UPM package of typed commands (`[CliCommand]`), called through the user's own Unity CLI, behind a policy layer in our app. No free C# execution by default.
- **Two things need Unity's written answer before release.** First: may a third-party desktop app ship this integration? The terms say integrations need "prior written authorization". Second: do the terms on competing products apply to us? Unity now sells a prompt-to-game tool of its own, Unity Spark (section 2.2).

## 1. Unity versions today

| Version | Status | Date | Source |
|---|---|---|---|
| 6000.7.1f1 (Unity 6.7 LTS) | Current LTS. Unity 7 removes the Mono Editor, so this is the last line with one | 6.7 on 2026-12-09, patch on 2026-12-17 | [release page](https://unity.com/releases/editor/whats-new/6000.7.1f1), [dates](https://endoflife.date/unity) |
| 6000.3.31f1 (6.3 LTS) | Supported to December 2027 | patch 2026-12-17 | [support](https://unity.com/releases/unity-6/support), [dates](https://endoflife.date/unity) |
| 6.0 LTS | Public support ended 2026-10-16 | last public patch 6000.0.85f2, 2026-11-03 | [support](https://unity.com/releases/unity-6/support) |
| 7000.0.0b2 (Unity 7 beta) | Beta. Final release placed in early 2027 (secondary source) | b1 on 2026-12-14, b2 on 2026-12-17 | [b1](https://unity.com/releases/editor/beta/7000.0.0b1), [b2](https://unity.com/releases/editor/beta/7000.0.0b2), [summary](https://ai-game.dev/blog/unity-7-beta-coreclr-csharp-14) |

Unity's own "releases" page still calls 6.3 the latest LTS. That page is stale: the [current manual](https://docs.unity.com/en-us/engine/current/manual/get-started/install-and-upgrade/licenses-and-activation/managing-your-unity-license) is for 6.7 LTS.

What Unity 7 changes for us:

- The Editor moves to CoreCLR. "Domain reload" becomes "code reload" ([summary](https://ai-game.dev/blog/unity-7-beta-coreclr-csharp-14)).
- Entering Play mode no longer reloads code by default. Static fields keep their values ([manual](https://docs.unity.com/en-us/engine/7000.0/manual/programming-environment/code-reload-serialization/code-reload/code-reloading-editor/configurable-enter-play-mode)). Generated C# must reset its own statics.
- The Built-in Render Pipeline renders black. The macOS Intel Editor is gone ([summary](https://ai-game.dev/blog/unity-7-beta-coreclr-csharp-14)).

**Target 6.3 LTS and 6.7 LTS. Test on 7.0 beta. Refuse below 6.0**, because the Pipeline package needs 6.0 or later ([docs](https://docs.unity.com/en-us/unity-cli/unity-pipeline/unity-pipeline-package)). Also refuse 6000.5.0 to 6000.5.2: the CLI will not install the package there ([notes](https://docs.unity.com/en-us/unity-cli/release-notes/2026/december)).

## 2. Licensing and terms

### 2.1 Plans

| Plan | Who | Price | Source |
|---|---|---|---|
| Personal | Total finances at or under $200,000 in the last 12 months. Above that, not even for prototypes | Free | [Software Terms 1.1](https://unity.com/legal/editor-terms-of-service/software) |
| Pro | $200,001 to $24,999,999 | $2,310 a year, or $210 a month | [terms](https://unity.com/legal/editor-terms-of-service/software), [prices](https://unity.com/products/pricing-updates) |
| Enterprise | $25,000,000 and over | Custom | same |
| Industry | Non-game or non-entertainment work, finances over $1,000,000 | Custom | same |

The user brings their own Unity licence. We never activate, store or share one.

### 2.2 Automation, headless and agents (terms of 2026-11-16)

| Rule | Text or paraphrase | Source |
|---|---|---|
| Agents need a designated route | 17.2(ff) bars any "AI agent ... command line interface, model-context-protocol (MCP) client or server ... or any other automated, machine or non-human caller, unless such access is via Authorized Agentic Access" | [Terms of Service](https://unity.com/legal/terms-of-service) |
| The CLI is that route | Section 26: agents "that you operate are authorized for access through the Unity command line interface" | same |
| ...but the agent must also qualify | The definition needs three things together: a Unity-designated route, an authorised agent, model and MCP client, and compliance with the terms and any limits Unity sets. Agents "that you operate" count as authorised through the CLI | same, section 26 |
| No competing product | 17.2(p) bars creating or distributing any "Project in connection with any product or service that is similar to or competes with, any Offering", or that "copies any ideas, features, functions" of one. "Project" means anything made by using an Offering | same |
| No use to replicate | 17.2(q) bars using Offerings, or data from them, for competitive analysis to build something that "substantially replicates any Unity Offering" | same |
| "Offerings" covers software | "Software, Online Services and Entitlements", free or paid | same |
| Integrations need permission | 17.2(gg) bars developing, distributing or using any plugin or "third-party integration that interfaces with" an Offering "without Unity's prior written authorization, including through any Additional Terms ... Documentation or Policies" | same |
| Authorisation can be withdrawn | "at any time in its discretion" | same, section 26 |
| Seats | One computer at a time, at most three Editor instances | [Software Terms 2.8](https://unity.com/legal/editor-terms-of-service/software) |
| What an instance is | Unity staff: "with or without a GUI" | [forum, 2026-11-21](https://discussions.unity.com/t/new-unity-editor-software-terms-changes-nov-17-2026/1742352) |
| Build Server | Covers automated work without the Editor window: builds, tests, agent tasks. Each instance is one machine. **Not available with Personal** | [Software Terms 2.5](https://unity.com/legal/editor-terms-of-service/software) |
| No Editor as a service | The Editor may not be offered to end users through cloud or SaaS | [Software Terms 2.1](https://unity.com/legal/editor-terms-of-service/software) |

How to read this, bluntly:

- **Unity's public statements are softer than its text.** Its support account said on Reddit that local Editor MCP use is allowed, and that the rule is for online services ([report](https://roboin.io/article/en/2026/07/02/unity-denies-concerns-over-ban-on-third-party-ai/)). A Unity advocate then wrote: "If it is driving the Unity editor, that is where the terms come into play", and that Unity will not enforce until it has vetted third parties ([forum, 2026-07-06](https://discussions.unity.com/t/new-terms-of-service-is-unity-restricting-local-ai-tools-and-ai-training/1724661/21)). He also said the replies are not legal guidance.
- **Going through the CLI very likely satisfies (ff)** when the user runs the agent on their own machine, with their own CLI. Whether an agent shipped by us is one the *user* "operates" is our reading, not Unity's statement. Ask.
- **It does not clearly satisfy (gg).** Unity's docs do explain how to [ship commands in your own package](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/ship-commands-in-package.html), and (gg) accepts authorisation through documentation. Unity's [Package Guidelines](https://unity.com/legal/terms-of-service/software/package-guidelines) (last updated 2020) also say third parties, competitors included, may offer packages from their own website or GitHub. In July Unity's advocate said third-party MCPs stay allowed "through authorized channels", and named the Asset Store and the verified partners programme ([forum, 2026-07-01](https://discussions.unity.com/t/new-terms-of-service-is-unity-restricting-local-ai-tools-and-ai-training/1724661/6)). These are good arguments, not a ruling. [Verified Solutions](https://unity.com/partners/verified-solutions) is the formal programme to apply to.
- **Unity Spark makes this harder.** It takes a game idea in plain language and has an AI agent build it ([its terms](https://unity.com/legal/unity/spark-additional-terms), effective 2026-12-02, closed beta). Inkquisitor's game side does something similar. 17.2(p) and (q) are broad. Whether Spark is an "Offering" under these terms is not certain, since it sits under Unity's Consumer Terms. Put the question to Unity and to counsel together with (gg).
- **Core Standards apply too.** Unity says all third-party AI tools and MCPs are subject to them wherever distributed, and that any package must be signed ([Core Standards](https://unity.com/core-standards)). A publisher that is itself a Unity Industry or Enterprise customer needs a custom agreement to distribute. Signing needs a Unity organisation ([signing guide](https://docs.unity.com/en-us/engine/6000.3/manual/packages-list/cus-pkg-lp/cus-pkg-development/cus-export.md)). No list of approved tools was found.
- **Headless on a developer's own seat is unclear.** The November text widened Build Server to testing and agent tasks, and its "Machine" definition to "other headless modes". The seat rule counts headless instances, which suggests they are allowed within the three. The Build Server clause describes the same work as a paid product. Unity's [announcement](https://unity.com/the-unity-cli-1.0-is-here) says the Build Server licence covers agents and automation. No staff answer for a Personal user running one local batch test was found.
- Containers need a **floating** licence. A serial or named-user licence does not work there ([CLI reference](https://docs.unity.com/en-us/unity-cli/reference/editor-project-commands)). That is stated for Unity's own container workflow, which also needs 6000.7 or later and a self-hosted Linux x64 runner ([notes](https://docs.unity.com/en-us/unity-cli/release-notes/2026/december)). So plan for no Unity in our CI on a Personal seat.

### 2.3 Batch mode

- Command-line activation is for Pro. Personal activates only by signing in to Unity Hub ([manual](https://docs.unity.com/en-us/engine/current/manual/get-started/install-and-upgrade/licenses-and-activation/managing-your-unity-license)).
- `unity build` and `unity run` are documented as batch mode. `unity test` runs through the Editor test runner ([CLI reference](https://docs.unity.com/en-us/unity-cli/reference/editor-project-commands)). One exception: since 1.0.0-beta.16, `unity build --target` builds through the Editor that already has the project open, **and switches its active build target** ([notes](https://docs.unity.com/en-us/unity-cli/release-notes/2026/november)).
- `unity command ...` drives an **open** Editor. That avoids the Build Server question. Make it the default.

### 2.4 Text and code we may not lift

- **Unity Companion License**: use only for Unity-dependent projects, never "for competitive analysis or to develop a competing product or service" ([licence](https://unity.com/legal/licenses/unity-companion-license)). It covers ProBuilder, Splines, Cinemachine, Addressables and [Unity's agent skills](https://github.com/Unity-Technologies/skills/blob/main/LICENSE.md). None of it goes in our repository. The user's project installs it.
- **Unity's docs** are CC BY-NC-ND. Code snippets are under the Companion License. AI tools may read them to help users of Unity, not to build something that replicates a Unity offering ([docs terms](https://unity.com/legal/docs-terms)). Builders may read them. They must not paste them into our prompts or code.
- `com.unity.pipeline` and `com.unity.ai.assistant` are under Unity's Terms of Service, not open source ([licence](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/license/LICENSE.html)). Do not bundle or copy them. No permission to redistribute the CLI was found.
- **For the reverse-engineering track:** the terms bar reverse engineering Unity's software (17.2(e), 17.3.1). 17.2(e) goes further: it also bars "attempting to discover, learn or study" internals, protocols and data structures. The one exception is decompiling the managed assemblies "solely to inspect their functionality for purposes of understanding or improving performance of your Projects or any editor extension" ([terms](https://unity.com/legal/terms-of-service)). It does not cover studying another studio's game. So `rea` must never be pointed at the Editor, the Unity runtime or `unity` itself.

## 3. The official route in detail

### 3.1 What it is

| Piece | Version | Date | Source |
|---|---|---|---|
| Unity CLI | 1.3.0 (1.0.0 on 2026-11-12) | 2026-12-03 | [release notes](https://docs.unity.com/en-us/unity-cli/release-notes/2026) |
| Pipeline package | 1.2.0 | 2026-12-18 | [changelog](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/changelog/CHANGELOG.html) |
| In-Editor MCP server (assistant 2.23.0-pre.2) | **Deprecated** | 2026-12-14 | [notice](https://docs.unity.com/en-us/unity-cli/replace-mcp-server-unity-cli) |
| AI Gateway | Runs outside agents inside the Editor's assistant. Paid plans. Not what we need | | [intro, old version](https://docs.unity3d.com/Packages/com.unity.ai.assistant@1.7/manual/ai-gateway-intro.html) |

CLI systems: Windows 10 21H1+, macOS 14+, Linux with glibc 2.31+ ([docs](https://docs.unity.com/en-us/unity-cli/use-unity-cli)). Unity says the CLI, its MCP server and its plugin are free with no concurrency limits ([AI page](https://unity.com/products/ai)). The [pricing page](https://unity.com/pricing) lists "Unity AI Concurrent MCP Connections" of 3 to 5, marked as needing the paid Unity AI subscription. Unity's AI page says of the CLI route: "MCP server is free, with no concurrency limits". So the limits do not apply to `unity mcp`.

### 3.2 Security

From the [security page](https://docs.unity.com/en-us/unity-cli/unity-cli-security) and [connectivity page](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/connectivity.html):

- Listens on `127.0.0.1` only, since package 0.8.0. **Earlier versions listened on every interface.** **Require 1.2.0 or later**: `unity command ... --wait`, which our design relies on, needs it. With an older package the CLI prints a warning and returns at once ([CLI reference](https://docs.unity.com/en-us/unity-cli/reference/editor-project-commands)).
- Editor port is the first free one from 7800 to 7849.
- Every request needs a 256-bit bearer token. It is written to `Library/Pipeline/.unity-pipeline-port`, readable by the user only.
- Any request with an `Origin` header is refused. (A setting, "Allow Browser Clients", admits `Origin: null`. Check that it is off.) `Host` must be exactly `127.0.0.1`. That blocks web pages and DNS rebinding.
- **`eval` runs any C# and cannot be turned off.** `unity mcp --exclude-tools` only hides it. Anything that can read the token file can run code as the user.
- Path limits have holes. `asset import` source, `build run` output and `script eval --file` accept any path ([safety page](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/safety-and-mutations.html)).
- The package does not enforce `confirm`. Each command checks it itself (same page).
- The runtime server can be put into a player build. Never enable it in a release build. It does not support Web builds ([runtime](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/runtime-setup.html)).

### 3.3 Surviving a domain reload

The reference roadmap wants a persistent broker because recompiling drops in-process connections. The official route already covers it:

- The token and port survive reloads. The descriptor file is kept through a reload and refreshed every 15 seconds. Clients treat one older than 60 seconds as gone ([connectivity](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/connectivity.html)).
- Compile, build and test status are read by run id, and compile status reports the reload until it is over ([build commands](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/commands/build-and-compilation.html)).
- `--wait` returns after the reload. Exit codes separate compile failure (6), failing tests (8), Editor exit (12) and timeout (14) ([CLI reference](https://docs.unity.com/en-us/unity-cli/reference/editor-project-commands)). A blocking dialog is exit 18 ([notes](https://docs.unity.com/en-us/unity-cli/release-notes/2026/december)).

What we must still handle:

- **Detached jobs live in Editor memory and die on reload.** Our own job row is the record, not theirs.
- `EDITOR_CONNECTION_LOST` means the command **may have run** ([notes](https://docs.unity.com/en-us/unity-cli/release-notes/2026/december)). Never blindly retry. Read the state back first.
- A modal dialog freezes everything. On 6.3 and 6.7 the CLI can name it (exit 18), but **only Unity 7 Editors have commands to answer it** (same notes). The user must close it. File pickers may not be detected (UNVERIFIED). Every call needs our own deadline.
- An unfocused Editor stops its player loop when Run In Background is off. `editor.playmode start` handles this.

**So: queue in our app, one writer per project, idempotent commands, read back after every reconnect.** No extra broker process.

### 3.4 What it already has, and the gaps

Built-in groups cover assets, scenes, GameObjects, components, prefabs, scripts, materials, animation, lighting, project settings, packages, capture, builds and tests ([reference](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/command-reference.html)). `job batch` runs up to 200 operations as one Undo step and rolls back on failure. It refuses commands that Undo cannot reverse ([batch](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/commands/batch.html)).

Gaps that our package must fill:

- No command group found for ProBuilder, Splines, Cinemachine or Addressables.
- `navmesh bake_surfaces` is a stub that always fails ([baking](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/commands/baking.html)).
- Terrain commands need Unity 7. They measure and restore; they do not sculpt ([terrain](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/commands/terrain.html)).
- `asset create` can already make a ScriptableObject, and `component set_field` can fill it ([assets](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/commands/assets-and-files.html)). What is missing is an idempotent upsert keyed by our ids.
- Nothing knows about our story data.

## 4. Repositories and packages

Stars are as shown on the page. Dates without a year on GitHub's page are read as 2026.

| Name | Licence (file opened) | Latest | Stars | Class | Use |
|---|---|---|---|---|---|
| [Unity CLI + Pipeline](https://docs.unity.com/en-us/unity-cli) | Unity Terms of Service (yes) | 1.3.0 / 1.2.0 | n/a | PROCESS | The primary route. User installs it |
| [CoplayDev/unity-mcp](https://github.com/CoplayDev/unity-mcp) | [MIT](https://raw.githubusercontent.com/CoplayDev/unity-mcp/main/LICENSE) (yes) | v10.4.0, 2026-12-27 | 17.1k | PROCESS, fallback only | Python 3.10+ server, 50 tools (only the `core` group is on by default), Unity 2021.3 to 6.x. Its site says it is sponsored and maintained by Aura, the maker of Aura Autopilot below. **Telemetry is on by default**; set `DISABLE_TELEMETRY=true`. Source of ideas for ProBuilder and Roslyn checks |
| [FunplayAI/funplay-unity-mcp](https://github.com/FunplayAI/funplay-unity-mcp) | [MIT](https://raw.githubusercontent.com/FunplayAI/funplay-unity-mcp/main/LICENSE) (yes) | 0.8.2, 2026-12-22 | 338 | INSPIRE | 185 tools, Unity 2022.3+. Its input simulation and execution journal are worth study |
| [IvanMurzak/Unity-MCP](https://github.com/IvanMurzak/Unity-MCP) | [Apache-2.0](https://raw.githubusercontent.com/IvanMurzak/Unity-MCP/main/LICENSE) (yes), but uses RQL and Code-Exec under PolyForm Shield 1.0.0 (README) | 2.3.0, 2026-12-27 | 4.9k | **AVOID** | PolyForm Shield bars competing AI game tools. Default mode also relays through the vendor's cloud |
| [isuzu-shiranui/UnityMCP](https://github.com/isuzu-shiranui/UnityMCP) | [MIT](https://raw.githubusercontent.com/isuzu-shiranui/UnityMCP/main/LICENSE) (yes) | v4.5.0, 21 December | 354 | INSPIRE | Best local security of the third-party set: loopback plus bearer token on every request |
| [CoderGamester/mcp-unity](https://github.com/CoderGamester/mcp-unity) | [MIT](https://raw.githubusercontent.com/CoderGamester/mcp-unity/main/LICENSE.md) (yes) | 1.5.0, 3 September | 2.0k | INSPIRE | WebSocket on 8090, per-project 256-bit token. Play Mode tests can drop the bridge |
| [notargs/UnityNaturalMCP](https://github.com/notargs/UnityNaturalMCP) | [MIT](https://raw.githubusercontent.com/notargs/UnityNaturalMCP/main/LICENSE) (yes) | none shown | 162 | AVOID | Archived 2026-07-01. Five tools |
| [com.unity.ai.assistant MCP server](https://docs.unity3d.com/Packages/com.unity.ai.assistant@2.23/manual/integration/unity-mcp-overview.html) | Unity Terms of Service (yes) | 2.23.0-pre.2 | n/a | AVOID | Deprecated by Unity |
| [Unity-Technologies/skills](https://github.com/Unity-Technologies/skills) | [Unity Companion License](https://github.com/Unity-Technologies/skills/blob/main/LICENSE.md) (yes) | none shown | 1.4k | INSPIRE | Do not copy into our prompts |
| [ramenvr/autopilot](https://github.com/ramenvr/autopilot) (Aura Autopilot) | [Apache-2.0](https://raw.githubusercontent.com/ramenvr/autopilot/main/LICENSE) (yes) | none shown | 985 | INSPIRE | Separate AI game tester, Unity 6.0+, Windows and macOS. Needs an Aura account or a third-party key. See `playtest-vcs.md` |
| [Unity glTFast](https://github.com/Unity-Technologies/com.unity.cloud.gltfast) | [Apache-2.0](https://raw.githubusercontent.com/Unity-Technologies/com.unity.cloud.gltfast/main/LICENSE.md) (yes) | [6.22.0](https://docs.unity3d.com/Packages/com.unity.cloud.gltfast@6.22/changelog/CHANGELOG.html), 2026-12-11; 7.0.0-exp.2 | 140 | DEPEND | Model import in the user's project. Needs Unity 6.0+ since 6.19. Pin 6.x |

### 4.1 Security of the third-party servers

| Server | Listens on | Authentication | Free C# |
|---|---|---|---|
| CoplayDev | HTTP on `localhost:8080`, loopback by default; LAN is an opt-in ([transports](https://coplaydev.github.io/unity-mcp/architecture/transports)) | None documented for local HTTP. API key only when remote-hosted ([SECURITY.md](https://raw.githubusercontent.com/CoplayDev/unity-mcp/main/SECURITY.md)). A [forum review](https://discussions.unity.com/t/is-it-just-me-or-are-developers-not-doing-enough-risk-assessment-with-using-a-mcp/1716306) says there is no auth and no origin check; its author says AI helped write it. Unverified | `execute_code`, in the `scripting_ext` group, which is off until enabled ([groups](https://coplaydev.github.io/unity-mcp/guides/tool-groups)) |
| Funplay | `127.0.0.1`, port 20000 to 29999 by project | None described | `execute_code`, with checks that are "not a complete sandbox" |
| IvanMurzak | `127.0.0.1` locally | `none` by default locally; any local process can call it | `csharp-exec` |
| isuzu-shiranui | `127.0.0.1` | Bearer token always (except OPTIONS) | Yes |
| CoderGamester | `localhost`; opt-in `0.0.0.0` | Per-project token; refuses `Origin` | None listed, but it can run any menu item |

No published advisory exists for CoplayDev ([page](https://github.com/CoplayDev/unity-mcp/security/advisories)). DNS rebinding flaws have hit several MCP libraries this year, for example [CVE-2026-34742](https://nvd.nist.gov/vuln/detail/CVE-2026-34742) in the official Go MCP SDK before 1.4.0. A local HTTP server with no token is not a safe default.

### 4.2 Unity packages the user's project would use

| Package | Version seen | Note |
|---|---|---|
| URP | 17.7 (appears to match Unity 6.7) | Unity recommends it for every new project ([strategy](https://unity.com/topics/render-pipelines-strategy-for-2026)) |
| HDRP | 17.7 | Maintenance only: "no new features are planned" (same page). Do not support first |
| Built-in pipeline | n/a | Deprecation began in 6.5; still works in 6.7 LTS. Refuse |
| [Test Framework](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/commands/build-and-compilation.html) | 1.1.33 or later | No longer installed by Pipeline 1.2. Add it ourselves |
| [ProBuilder](https://docs.unity3d.com/Packages/com.unity.probuilder@6.1/changelog/CHANGELOG.html) | 6.1.4, 2026-10-21 | Greybox geometry |
| [Splines](https://docs.unity3d.com/Packages/com.unity.splines@2.9/changelog/CHANGELOG.html) | 2.9.2, 2026-10-28 | Roads, patrol paths |
| [Cinemachine](https://docs.unity3d.com/Packages/com.unity.cinemachine@7.1/changelog/CHANGELOG.html) | 3.1.8 on 6.3; built into the Editor since 6.6 | 7.1.0 is for Unity 7000.1, not 6.7. Use the version each Editor offers |
| [Addressables](https://docs.unity3d.com/Packages/com.unity.addressables@5.0/changelog/CHANGELOG.html) | [2.10.4 on 6.3](https://docs.unity3d.com/6000.3/Documentation/Manual/com.unity.addressables.html), [4.2.0 on 6.7](https://docs.unity3d.com/6000.7/Documentation/Manual/com.unity.addressables.html), 5.0.0 on 7.0 | Three majors across our targets. Leave out of the first version |
| [AI Navigation](https://docs.unity3d.com/Packages/com.unity.ai.navigation@2.0/changelog/CHANGELOG.html) | 2.0.17, 2026-11-23 | NavMeshSurface baking needs our own command |
| [Terrain Tools](https://docs.unity3d.com/Packages/com.unity.terrain-tools@5.3/changelog/CHANGELOG.html) | 5.3.4, 2026-11-24 | Editor brushes. We would write heightmaps by script |
| [USD Importer](https://docs.unity3d.com/Packages/com.unity.importer.usd@1.0/changelog/CHANGELOG.html) | 1.0.0-pre.2, **2024-08-23** | Still pre-release and stale. Editor only. **Do not make USD the path into Unity** |
| [Version Control](https://docs.unity3d.com/Packages/com.unity.collab-proxy@2.15/changelog/CHANGELOG.html) | 2.15.0, 2026-11-26 | Seat charges removed and 25 GB free since 2026-03-01 ([post](https://discussions.unity.com/t/unity-devops-updates-in-2026/1711090)). It is a cloud service, so optional |

A separate Unity USD Toolkit appeared on 2026-10-06. A [report](https://cgworld.jp/flashnews/01-202610-USDToolkit.html) calls it experimental, without skinned meshes or animation.

## 5. Each operation: how it runs and how we prove it

"Expected" is a judgement. Measure it in the first subphase that builds it.

| Operation | Method | Expected | Proof required |
|---|---|---|---|
| Find Editors, versions, licence | `unity editors`, `unity license`, read-only | High | Parse JSON. "Not found" is not "not installed" |
| Create a project | `unity projects create --no-cloud --bare`, then ask before each package | High | Open it, compile, zero errors |
| Write C# | Write file, then `script recompile --wait` | High | Unity's own compile result. A Roslyn pre-check is a speed-up, not proof |
| ScriptableObject types and data | Two steps: types, compile, then data by our command | High | Re-read each asset; compare with the spec by field |
| Import a glTF model | `asset import` plus glTFast | High for static, medium for skinned | Mesh, bone, material and clip counts, bounds in metres, no missing textures |
| Import an FBX | Unity's own importer | High | Same counts |
| Prefabs from data | Our command over `PrefabUtility` | High | Reopen the prefab; walk its tree; no missing scripts |
| Scene assembly | `job batch` or our command | High | Hierarchy equals the plan; Undo leaves no trace |
| Greybox (ProBuilder) | Our command | Medium | Bounds, colliders, walk test |
| Splines | Our command | High | Knot count and length |
| Terrain | Our command writing heights | Medium | Sampled heights against the source map |
| Cameras (Cinemachine) | Our command | Medium | Component read-back plus a Play mode capture |
| NavMesh | Our command on NavMeshSurface | Medium | Path query between named points |
| URP setup | Template, then settings commands | Medium | Active pipeline asset; capture shows no magenta |
| Lighting bake | `lighting bake`, asynchronous | Medium, slow | Status, then capture. Never part of a quick check |
| Edit Mode tests | `test run`, results by test | High | NUnit or JSON results. Zero tests is "not assessed" |
| Play Mode tests | Asynchronous only | Medium | Same, plus a deadline |
| Playtest by input | Runtime or Editor input commands | Low to medium | Scripted goals reached. Never "it looks right" |
| Web preview build | `build run`, Web target | Medium, slow | Build report, page loads, no console error, first frame drawn |
| Desktop build | `build run` | High | Build report, process starts and exits cleanly |

Notes:

- **Undo is partial.** It covers scene objects. It does not cover assets, packages or settings ([safety page](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/safety-and-mutations.html)). A Git commit before each run is the real rollback.
- **Web preview.** Gzip is the default and works over HTTP. Brotli works natively only over HTTPS in Chrome and Firefox ([deploy docs](https://docs.unity3d.com/Manual/webgl-deploying.html)). For a local preview, turn compression off, or use gzip and send `Content-Encoding: gzip`. Serve it from its own loopback origin, never from the app's origin.

## 6. Three designs compared

| Design | For | Against |
|---|---|---|
| A. Third-party MCP server behind our policy | Many tools today | No local token in the popular ones. Terms do not name it. Python runtime for CoplayDev. Free C# in the tool list. Changes about monthly |
| B. Official CLI with built-in commands only | Named in the terms. Token. Handles reloads | No story data. No ProBuilder, Splines or NavMeshSurface. The agent falls back to `eval` |
| **C. Our own typed commands over the official CLI** | All of B, plus commands we test. Each states its effect. The bible maps to them one to one | We maintain a UPM package. Unity can change the API or the terms |

**Choose C.** Keep the driver behind one interface so A can be a fallback if Unity withdraws permission.

Shape of the package (`com.inkquisitor.bridge`, name to be cleared with counsel; Unity's guidelines bar implying affiliation):

- `Core` assembly: plain logic. No Pipeline reference. Tested without the CLI.
- `Commands` assembly: thin `[CliCommand]` methods, optional dependency by version define, as [Unity describes](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/ship-commands-in-package.html).
- Every command takes one JSON plan file inside the project, a plan hash, and `dry_run` / `confirm`.
- Every created asset carries our stable id in a ledger asset. A second run changes nothing.
- Commands: `ink.project check`, `ink.data upsert`, `ink.prefab build`, `ink.level assemble`, `ink.level greybox`, `ink.nav bake`, `ink.verify run`, `ink.capture views`.
- Licence of the package: owner's choice. It ends up inside users' game projects, so BUSL-1.1 is a poor fit there.

Policy layer in our app:

- `unity pipeline install` also installs an agent skill, and the documented steps sign in first ([docs](https://docs.unity.com/en-us/unity-cli/unity-pipeline/unity-pipeline-package)). Say both before asking for consent.
- Call the `unity` binary with an argument array. Never a shell string. Always pass `--project-path`.
- **The model never sees the CLI, the token or `eval`.** It proposes a plan. Code validates it. The author approves it. Code runs it.
- An allowlist of commands by exact name. Anything not listed is refused.
- Generated C# goes only under one folder, for example `Assets/Inkquisitor/Generated`. It is shown as a diff before it is compiled. **Compiling a script is running code**, because Editor scripts run on load.
- One Editor per project, one writer at a time, never more than one Editor started by us.
- Set `UNITY_NO_CLI_INVOKED_TELEMETRY=1` and `UNITY_NO_CRASH_REPORT=1` for child processes, and tell the user that usage analytics follow their own account setting ([privacy](https://docs.unity.com/en-us/unity-cli/data-collection-privacy-controls/turn-off-data-collection)).
- Check CLI and package versions at every session. Unity Hub updates the CLI by itself and this cannot be disabled ([docs](https://docs.unity.com/en-us/unity-cli/use-unity-cli)). With consent, write a supported range to `cli.version` in the project's `ProjectSettings/UnityCliConfig.json`. A CLI outside it only warns, except in CI, where it stops ([notes](https://docs.unity.com/en-us/unity-cli/release-notes/2026/october)).
- Set `UNITY_NO_CLOUD` for child processes as well as passing `--no-cloud`.
- **Use the `group name` command form.** Flat names such as `editor_status` stop working in the next major CLI version. Set `UNITY_CLI_DEPRECATIONS=error` in our tests.

## 7. What this means for the roadmap

**Changes to the owner's reference roadmap**

1. Line "Unity: MCP for Unity + funplay-unity-mcp": replace with the Unity CLI, the Pipeline package and our own command package. Keep CoplayDev as a named fallback.
2. "Persistent broker to survive domain reloads": not needed. Keep the queue in our app and read state back.
3. "Roslyn via unity-mcp": use Unity's real compile result. The five-try repair loop stays, each try recorded and priced.
4. "unity-mcp Autopilot": this is not a CoplayDev tool. It is a separate product, [ramenvr/autopilot](https://github.com/ramenvr/autopilot), which the CoplayDev README advertises. Replace with Play Mode tests we generate from the design, plus captures.
5. USD as an exchange format: not into Unity. Use glTF (glTFast) or FBX.
6. "No outbound" claims: the Unity licence check, sign-in and package downloads go online. Say so.

**Suggested subphases**

1. *Permission and spike.* Write to Unity. On a real machine, prove connect, compile, reload, test and capture on 6.3 and 6.7. Record timings.
2. *Discovery and connection.* Detect CLI, Editors and package. Offer each install as a separate consent. Status that says "not checked" when it was not.
3. *Policy layer and ledger.* Allowlist, plan hash, Git checkpoint, audit row per command.
4. *Bible to data.* Characters, factions, places, items and quests become ScriptableObjects with stable ids.
5. *Assets and prefabs.* glTF import, checks, prefab assembly.
6. *Levels.* Greybox, splines, placement, navigation, cameras, URP light set-up.
7. *Code.* Generated C# with diff, compile, tests, bounded repair.
8. *Play and preview.* Play Mode checks, captures, Web preview, desktop build.
9. *Hardening.* Kill the Editor mid-command, recompile mid-command, modal dialogs, hostile asset names, a hostile package, paths with non-Latin letters, two open Editors, version drift, token file permissions.

**CI.** Test the driver against a recorded fake `unity` binary. Unity itself needs a floating licence in containers. Run the real suite on the owner's machine as a dated record, like the existing launch records.

**Hazards**

- Unity may revoke agent access at its discretion. The whole feature depends on that permission.
- Personal users may not be covered for headless runs. Default to the open Editor.
- `eval` is always there for any process of the same user.
- The Pipeline API is young: breaking changes landed in the 1.2.0 package and in the 1.2.0 and 1.3.0 CLI, although Unity promises that commands stay compatible across 1.x ([announcement](https://unity.com/the-unity-cli-1.0-is-here)). Pin a tested range and refuse outside it.
- `unity projects create` makes a **cloud** project by default. Always pass `--no-cloud`.
- The CLI's install script also configures the user's AI agents unless `UNITY_CLI_SKIP_SETUP=1` is set ([security page](https://docs.unity.com/en-us/unity-cli/unity-cli-security)).
- Unity's [package guidelines](https://unity.com/legal/terms-of-service/software/package-guidelines) list changing packages or settings without consent as harm. They bind packages that use the Editor as a marketing or distribution channel, not ones merely hosted on your own site. Follow them anyway. Ask each time, and never advertise Inkquisitor inside the Editor.
- Text in the user's project can carry instructions to the model. Treat it as untrusted data, as the product does today.

**Questions for the owner**

1. Will you ask Unity in writing whether Inkquisitor may distribute this integration, whether 17.2(p) and (q) are a problem now that Unity Spark exists, and whether local headless runs are allowed on Personal and Pro seats? Release should wait for the answer.
2. Minimum Editor: 6.3 LTS and 6.7 LTS only?
3. URP only in the first version?
4. What licence for the Unity package that lands in users' projects?
5. Is a Unity organisation account available to sign the package?

## 8. Could not verify

- Any behaviour in a running Editor. All reliability ratings are judgements.
- Whether 17.2(gg) covers our package, and whether 17.2(p) and (q) reach us. No ruling or approved list was found.
- Whether one local batch run on a Personal seat breaches the Build Server clause.
- Build Server price. Only [reseller prices](https://channelxr.com/products/unity-build-server) were seen.
- PolyForm Shield on RQL and Code-Exec: read from the project's README. Their own licence files could not be found.
- Which Timeline and Input System versions 6.7 offers. Take what each Editor offers.
- Unity 7 facts marked "summary" come from a vendor blog that cites Unity's notes. The Unity page read was cut short.

## Verification

Checked on 2026-12-28 by a second reader who assumed errors. Sources were reopened. Nothing was run.

**Reopened and confirmed**

- Terms of Service (2026-11-16): 17.2(ff), 17.2(gg), 17.3.1 and the section 26 definitions, from the page text.
- Editor Software Terms (2026-11-16): plan thresholds, 2.1, 2.5, 2.8. Build Server is barred on Personal.
- CLI 1.3.0 and Pipeline 1.2.0, with every date between. The loopback fix in 0.8.0. `bake_surfaces` always failing. The 200-operation batch limit. Terrain commands needing Unity 7.
- The deprecation of the older MCP server.
- LICENSE files of CoplayDev, Funplay, IvanMurzak, isuzu-shiranui, CoderGamester, notargs, glTFast, Unity skills and Autopilot. Latest releases of the first five.
- PolyForm Shield's non-compete wording, and the Unity Companion License and docs terms.
- Prices, Editor versions and package dates in the tables, except those listed below.

**Changed**

| Was | Now |
|---|---|
| Require Pipeline 1.1.0 | 1.2.0, because `--wait` needs it |
| Only (gg) needs Unity's answer | 17.2(p) and (q), on competing products, were missed. Unity Spark makes them matter |
| CLI "satisfies" (ff) | Very likely, for an agent the user operates. The definition has three conditions |
| Decompiling managed assemblies allowed "to inspect" | Only to understand or improve your own project or an editor extension |
| No "Autopilot" found | It is a separate product, advertised in CoplayDev's README |
| CoplayDev telemetry and `execute_code` unknown | Telemetry on by default. `execute_code` sits in a group that is off by default |
| MCP connection limits unverified | They belong to the paid Unity AI plan, not to the CLI |
| `unity build` always batch mode | `--target` can build in the open Editor, and switches its target |
| Dialogs detectable | Named on 6.3 and 6.7, but answerable only on Unity 7 |
| Unity 7 beta is b1 | b2, 2026-12-17 |
| Cinemachine 7.1 and Addressables 5.0 as the versions to use | 7.1 is for Unity 7000.1. Addressables differs by Editor |
| Local web preview must turn compression off | Gzip also works over HTTP |

**A better alternative?** None found. Unity also offers a plugin for coding agents, but it wraps the same CLI. The recommendation (design C) stands.

**Not rechecked:** the Unity USD Toolkit report beyond its title, reseller prices, the CoplayDev forum review, and the AI Gateway manual page.
