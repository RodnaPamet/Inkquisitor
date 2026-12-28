# Autodesk Maya automation: official bridge, community servers, licence terms, and what is worth doing in Maya

*Researched and independently re-checked 2026-12-28. A dated record, not maintained. What the re-check changed is at the end.*

## 1. The short answer

1. **Autodesk now ships its own Maya MCP server.** It arrived in Maya 2027.3 (November 2026) as a Tech Preview. The owner's reference roadmap does not know about it. It changes the plan.
2. **The official server cannot run an unattended pipeline.** It needs an open Maya window. The user turns it on for each session. Every script needs a click on "Run". It does not work in batch mode or in `mayapy`.
3. **Do not build on `commandPort`.** Autodesk's own manual says it needs no user identification and allows every command, `system(...)` included. The reference roadmap builds on it (through GG_MayaMCP).
4. **Build our own small Maya plugin** with typed operations and a token, plus a `mayapy` worker for batch jobs. Add the official server later as an optional, mostly read-only path.
5. **Maya must be optional.** It is paid and proprietary. Blender does meshes, UVs, LODs and plain FBX/glTF export. Use Maya only for character rigging, skinning, HumanIK retargeting and clip export, for owners who already have a licence.
6. **Ask counsel about Autodesk's API clause before Maya ships in a paid product.** Section 8.3 of the General Terms allows API use for "internal business use" and says developing commercial software needs a separate developer licence. See section 7.
7. **CI cannot run Maya.** Autodesk documents that `maya.standalone.initialize()` checks out a licence. Public Docker images with Maya inside exist, but none shows any permission from Autodesk.

## 2. Versions, Python and platforms

| Maya | Python | Qt / PySide | macOS build target | Note |
|---|---|---|---|---|
| 2024 | 3.10 | 5.15 | 11.0 | the last Qt 5 release |
| 2025 | 3.11 | 6.5 | 11.0 | first PySide6 release |
| 2026 | 3.11.9 | 6.5.3 | 12.0 | |
| 2027 | 3.13 | 6.8.3 | 14.0 | official MCP server from 2027.3 |

Source: https://aps.autodesk.com/developer/overview/me-vfx-platform-alignment. That page says Python 3.13.3 for 2027. A search extract of Autodesk's open-source components page says 3.13.9 (https://help.autodesk.com/cloudhelp/2027/ENU/Maya-DEVHELP/files/Maya_DEVHELP_Open_Source_Components_html.html). The minor version is 3.13 either way.

- Maya 2027.3 runs on Windows 11, macOS 14.x / 15.x / 26.x, and RHEL or Rocky Linux 8.10 / 9.7. RAM: 8 GB minimum, 16 GB or more advised. https://digitalproduction.com/2026/11/30/maya-2027-3-usd-layers-arnold-rigging/
- Bundled in 2027.3: Maya USD 0.38.0 (USD 25.11, MaterialX 1.39.5), Arnold for Maya 5.6.4, Bifrost 3.3.0.16. Same source.
- Table check: Autodesk's page writes `3.10.x`, `3.11.x`, `5.15.x` and `6.5.x` for 2024 and 2025, and exact numbers for 2026 and 2027.
- **Consequence.** One plugin must run on Python 3.10, 3.11 and 3.13. Keep it pure Python with no third-party packages.

## 3. The official Autodesk Maya MCP server (Tech Preview, Maya 2027.3)

### What Autodesk documents

| Fact | Source |
|---|---|
| Local HTTP server. First free port in 27210–27219. Several Maya sessions take several ports. | [connect page](https://help.autodesk.com/cloudhelp/2027/ENU/Maya-MCP/files/GUID-02256A0B-00A7-4E7C-B62F-21C1FA1A4D2F.html) |
| Token authentication. "Connect" makes a new token per connection. "Demand" keeps it until regenerated. The user copies an `mcp.json` entry by hand. | same |
| Scripting needs a client that supports **MCP Apps**. Autodesk says it **does not work with Claude Code in the terminal**. The examples use Cursor. | same |
| Interactive session only. Not batch, not prompt mode, not standalone Maya. | same, and [overview](https://help.autodesk.com/cloudhelp/2027/ENU/Maya-MCP/files/GUID-86CD2055-3E4A-499E-A5C7-79BBB95F2DB7.html) |
| Two levels. Read-only: version, plug-ins, scene objects, undo history, available commands. Read-write adds MEL and Python scripts, undo and redo. | overview |
| Script preview is **always on** for external clients. | overview, [admin page](https://help.autodesk.com/cloudhelp/2027/ENU/Maya-MCP/files/GUID-5643FCCD-E29E-4C1A-B23F-B0B07AA3BDED.html) |
| `ADSK_MAYA_MCP_LEVEL_BRIDGE` = 0 off, 1 read-only, 2 read-write. Read at start only. | admin page |
| Safe Mode cannot be turned off. `os`, `pathlib`, `io`, `datetime`, `typing`, threads, callbacks and `evalDeferred` are blocked. Allowed: `maya`, `ufe`, `pxr`, `mayaUsd`, `mtoa`, `arnold`, `math`, `json`, `re`. | [limitations page](https://help.autodesk.com/cloudhelp/2027/ENU/Maya-MCP/files/GUID-AE4AAA74-34ED-4C2E-9986-1D864328AFA6.html) |
| A script that errors is rolled back whole. Long output is cut. A "Connect MCP server?" box appears on every connection. | limitations page |
| Folders cannot be listed, text files cannot be read, the project cannot be set. The page lists these under file handling for both the Assistant and external clients. | limitations page |
| `cmds.render` runs, but it renders with Maya Software, not Arnold. | limitations page |
| Some USD edits report an error but still apply. A new scene cannot be started once a USD stage is loaded. | limitations page |
| Autodesk advises a virtual machine or a separate account for untrusted scripts. | [sandbox page](https://help.autodesk.com/cloudhelp/2027/ENU/Maya-MCP/files/GUID-163650E7-6010-466F-A184-6D177D679AFB.html) |

### Its special terms

Summary of https://help.autodesk.com/cloudhelp/2027/ENU/Maya-MCP/files/GUID-3C6ABB05-24C1-43AC-B27C-74E2A42A1380.html

- It is treated as a "Trial Version", with the 30-day limit waived.
- Production use is allowed during a current Maya subscription.
- Autodesk may suspend or end access at any time, without notice.
- **So it can never be our only path into Maya.**

### Protocol facts from a third party

The dcc-mcp-maya project probed the server and wrote this down (https://raw.githubusercontent.com/dcc-mcp/dcc-mcp-maya/main/docs/guide/maya-2027-native-mcp.md). Autodesk does not document these. Test them on a real Maya first.

- Address `http://127.0.0.1:<port>/mcp`, with `Authorization: Bearer <token>`. It checks `Origin`.
- Stateless: no sessions, no SSE. Accepts MCP protocol 2025-03-26, 2025-06-18 and 2025-11-25.
- The script tool is `execute_mel_script_maya`.
- The bridge is off at each start and must be opened in every session. The project's code says a command opens it: `cmds.mcpBridge(open=True)`. **Never open it by script.** Opening it is the user's consent.
- The guide says no script can read the token. **Do not rely on that.** The same project's code (`_native_bridge.py`, 0.9.53) names a Maya option variable `mcpBridgeSavedToken` and flags such as `showToken`. Any script inside Maya can normally read an option variable. Whether this one holds a usable token is UNVERIFIED. Tell users to pick "Connect" (a new token each time), not "Demand".
- It claims a level **3** for the environment variable: read-write with no security check. Autodesk's admin page lists only 0, 1 and 2. **Never set or suggest it.** It would remove the only human gate.

### What it is good for here

- **Read-only checks** of the open scene: Maya version, plug-ins, objects, units.
- **"Propose a script, the artist clicks Run"**, if our desktop shell acts as an MCP Apps host. The host SDK is `@modelcontextprotocol/ext-apps` 2.2.0 (npm, December 2026). It gives an `AppBridge` and a sample host, not a finished host. A closer fit is `@mcp-ui/client` 7.1.1 (npm says Apache-2.0, last changed 2026-05-09), which has a ready React host component, `AppRenderer`. Its package holds no LICENSE file, so open the one in its repository before adding it. The sandboxed frame needs its own origin. npm says MIT; the [LICENSE file](https://raw.githubusercontent.com/modelcontextprotocol/ext-apps/main/LICENSE) says Apache-2.0 for new code, MIT for older contributions and CC-BY-4.0 for documentation.
- **Not** for overnight or multi-step pipelines.

## 4. commandPort: why not

Autodesk's own reference page (https://help.autodesk.com/cloudhelp/2027/ENU/Maya-Tech-Docs/Commands/commandPort.html):

- INET sockets need **no user identification or authorization**. Anyone who can connect can run commands.
- All commands are allowed, `system(...)` included, with the Maya user's rights.
- A `prefix` flag limits input to one named command. That is the only built-in narrowing.
- On Linux and macOS a named port is a UNIX socket under `/tmp`.
- The buffer is 4,096 characters by default. A longer command closes the connection.

More facts:

- Autodesk published advisory **ADSK-SA-2025-0008** about command execution through this port (May 2025, Low, all versions). It notes that Maya shows a "Security Warning" box and the user must choose Allow. The fix offered is to switch off the default port. It was still marked as under investigation, with no patch named. https://www.autodesk.com/trust/security-advisories/adsk-sa-2025-0008 (read through a search extract; the page refused our reader)
- That warning box is the only human gate, and it exists only when the port was opened with `securityWarning`. The GG_MayaMCP port has none. dcc-mcp-maya turns it **off** on every open port (section 5).
- "Localhost only" does not help much. Any program under the same login, a rogue npm install included, can connect. A web page can also try to send bytes to a local port; how Maya treats an HTTP request there was not tested.
- GG_MayaMCP's setup script opens `:7001` as a **Python** port and sets no `prefix` and no `securityWarning`. https://raw.githubusercontent.com/GimbalGoats/GG_MayaMCP/main/scripts/enable_commandport.py. Its own security page admits `commandPort` has no built-in authentication. https://gimbalgoats.github.io/GG_MayaMCP/spec/security/
- So GG_MayaMCP's "raw execution is off by default" protects only its own tools. **The port it opens stays open to everything else on the machine.**

## 5. Community Maya MCP servers

| Repo | Licence (LICENSE file) | Latest, activity | Channel | Class | Verdict |
|---|---|---|---|---|---|
| [GimbalGoats/GG_MayaMCP](https://github.com/GimbalGoats/GG_MayaMCP) (PyPI `maya-mcp`) | MIT, [opened](https://raw.githubusercontent.com/GimbalGoats/GG_MayaMCP/main/LICENSE) | 0.6.1, 2026-07-20 (PyPI). 42 stars, 191 commits | commandPort 7001 | PORT (tool schemas, input checks) | It exists and is the cleanest design: 71 typed tools in 15 families, Maya 2024+. Do not run it: see section 4. No FBX or USD export is mentioned in its README. Needs `fastmcp`. |
| [PatrickPalmer/MayaMCP](https://github.com/PatrickPalmer/MayaMCP) | MIT, [opened](https://raw.githubusercontent.com/PatrickPalmer/MayaMCP/main/LICENSE) | 0.2.0. **Last updated 2025-05-12** (a directory listing; GitHub's page showed us no date), 6 commits. 131 stars | default commandPort (MEL) | AVOID | It exists. Stale. Tells the user to click "Allow All" each session. Tested on Windows only. |
| [dcc-mcp/dcc-mcp-maya](https://github.com/dcc-mcp/dcc-mcp-maya) | MIT, [opened](https://raw.githubusercontent.com/dcc-mcp/dcc-mcp-maya/main/LICENSE) | 0.9.53, 2026-12-24. About 110 to 120 releases, 103 stars | HTTP inside Maya, gateway on 9765, Rust sidecar | PORT (**one or two files only**, see below); do not run it beside our plugin | The most active and complete. Has rigging, FBX and `mayapy` modes. See hazards below. |
| [dcc-mcp/dcc-mcp-core](https://github.com/dcc-mcp/dcc-mcp-core) | MIT, [opened](https://raw.githubusercontent.com/dcc-mcp/dcc-mcp-core/main/LICENSE) | 0.22.7, 2026-12-26 | the hub the reference roadmap names | INSPIRE for this track | Real and busy. Still 0.x, with breaking pins (`>=0.22.2,<0.23.0`). |
| [chadrik/maya-mcp-server](https://github.com/chadrik/maya-mcp-server) | MIT, [opened](https://raw.githubusercontent.com/chadrik/maya-mcp-server/main/LICENSE) | 0.1.0, 2026-01-05, one release. 44 stars | Python commandPort 7002 | INSPIRE | Good session discovery. Its main tool is "execute any code". |
| [Jeffreytsai1004/maya-mcp-server](https://github.com/Jeffreytsai1004/maya-mcp-server) | "MIT" in the README; a LICENSE file is listed, not opened | 16 commits, 9 stars | plugin socket 9877 | AVOID | The sample config auto-approves arbitrary code. No tests seen. |

**dcc-mcp-maya hazards** (from its README, its guides and the 0.9.53 package, read but not run):

- No authentication is described for the local HTTP gateway.
- Arbitrary Python and MEL are **on** by default. `DCC_MCP_MAYA_DISABLE_ARBITRARY_SCRIPT=1` turns them off, and must be set before Maya starts. The project says plainly: "This is not a sandbox".
- **It switches off Maya's commandPort security warning on every open port**, ports of other tools included. Its plugin does this at startup (`_maya_commandport_hygiene.py`; opt out with `DCC_MCP_MAYA_DISABLE_COMMANDPORT_WARNING=0`). With GG_MayaMCP or any other open port on the same machine, no gate is left.
- It also closes the default commandPort (50007), snoozes AutoSave and suppresses dialogs while it works.
- A force kill can leave a stale registry entry and a lock file.
- It ships several times a week. If it is ever run, pin the exact version and hash.

**What can really be lifted from dcc-mcp-maya** (record each file and commit in `docs/carve-manifest.md`):

| Part | Verdict |
|---|---|
| `_native_bridge.py`, the read-only probe of the official bridge (605 lines) | **PORT.** Standard library only. It never touches the token. |
| `_code_policy.py`, the list of code-bearing tools | Port the **idea**: an inventory plus a test that fails on an unlisted tool. The list is of its own tools. |
| `dispatcher/`, main-thread work for `mayapy` | **INSPIRE, not PORT.** It subclasses `dcc_mcp_core` classes; its own header says Core owns the queue, cancellation and timeouts. Lifting it means taking the whole hub. The design is what matters: in `mayapy` the main loop must drain the queue itself. |

GG_MayaMCP's `utils/validation.py` has no outside imports and `utils/script_validation.py` needs only its own error class. Both lift cleanly.

## 6. Better channels, compared

| Channel | Auth | Unattended | Needs a window | Use for |
|---|---|---|---|---|
| commandPort | none | yes | yes | nothing |
| Official bridge (2027.3+) | bearer token | **no**, each script is clicked | yes | read-only checks; "propose and Run" |
| **Our plugin, dialling out to the app** | our token | yes, after the user connects | yes | the artist's open session |
| **Our `mayapy` worker** | none needed: a child process, no port | **yes** | no | rig builds, export, validation |

### Design advice for our plugin

- **Maya dials the app, not the other way round.** The desktop app listens on a named pipe (Windows) or a UNIX socket with owner-only rights. Loopback TCP is the fallback. Then Maya opens no port at all.
- One token per launch, in a file only the user can read. Compare it in constant time. If TCP is used, refuse any request that carries a browser `Origin`.
- **Typed operations only.** No "run this Python" tool. Scripts are our own reviewed files, versioned and hashed. The model picks an operation and fills its parameters.
- Maya's API must run on the main thread. A socket thread hands work over with `maya.utils.executeInMainThreadWithResult`. That call **does not work in batch mode**, so the worker needs its own loop. https://help.autodesk.com/cloudhelp/2026/ENU/Maya-Scripting/files/GUID-9B5AECBB-B212-4C92-959A-22599760E91A.htm (Maya 2026)
- One undo chunk per operation. Refuse to open or replace a scene with unsaved changes. Work on a copy, never the artist's file.
- Install as a Maya module (`.mod`). By default Maya **asks for permission** before loading a plug-in from outside its trusted folders. Checks on `userSetup.py` exist but are **off by default**. Do not edit `userSetup.py`. Explain the prompt to the user. https://help.autodesk.com/cloudhelp/2026/ENU/Maya-Customizing/files/GUID-2176117C-6998-4802-9F9F-1417DF41C661.htm
- **A Maya file is code.** `.ma` and `.mb` scenes can hold script nodes. **Maya runs them by default**: the Python setting is "Execute", and `cmds.file` has `executeScriptNodes` true. Our code must pass `executeScriptNodes=False` on every open, import and reference (https://help.autodesk.com/cloudhelp/2027/ENU/Maya-Tech-Docs/CommandsPython/file.html). Test it with a hostile scene. For scenes the user opens by hand, advise the "Check before executing (secure)" setting. Exchange data as USD, FBX or glTF.

### The `mayapy` worker

- `maya.standalone.initialize()` loads the libraries and **checks out licences**. `uninitialize()` returns them. The **2027** manual still says so: https://help.autodesk.com/cloudhelp/2027/ENU/Maya-DEVHELP/files/Maya-Python-API/Maya_DEVHELP_Maya_Python_API_PythonOutsideMayaSession_html.html
- Forum users report that `mayapy` never contacts the licence server. No Autodesk answer was found there. https://forums.autodesk.com/t5/installation-licensing/licensing-requirements-for-mayapy/m-p/12961046 (search extract). **Trust the manual, not the forum.**
- One process per job. Input and output are JSON files in a job folder. Set a time limit. Call `uninitialize()` in a `finally`. Kill the process tree on timeout.
- No viewport. Turntables and playblasts need the interactive session.

## 7. Licence terms that matter

| Topic | Finding | Source |
|---|---|---|
| **AI clause** | Since 2025-12-08 the Acceptable Use Policy bars using Offerings to reverse engineer or replicate Autodesk functionality, including by training a model. The older text barred using Offerings **or their output** in any AI training. Autodesk's own notice says you may train on your own models and data, as long as you do not use its products to copy or reverse engineer them. | https://adsknews.autodesk.com/en/news/autodesk-terms-changes/ (opened), https://aecmag.com/features/rewriting-the-rules/ (opened), https://www.autodesk.com/company/terms-of-use/en/acceptable-use (search extract) |
| **Automated collection** | The policy bars collecting Autodesk content from within an Offering with robots or data mining. | same extract |
| **API use. The biggest legal question here** | General Terms, section 8.3, defines "APIs" broadly: programming interfaces, SDKs, tools, libraries, scripts and sample code that come with an Offering. That reads as covering Maya's own Python API. They may be used to build things "solely for Your internal business use". "Development of commercial software products or services, requires a separate developer license" under the Platform Services terms. | https://www.autodesk.com/company/terms-of-use/en/general-terms (search extracts, seen in three separate searches; the page refuses our reader) |
| **Batch on other machines** | The Hosted Rights terms define "Batch" as command-line or headless use. They allow up to 10 computers per licence at once, for subscribers. | https://www-pt.autodesk.com/company/legal-notices-trademarks/autodesk-terms-and-conditions/hosted-license-rights-benefits-terms-for-maya-and-3ds-max-batch (extract; a 2020 text). A later Autodesk FAQ on "Cloud Rights" (October 2023, extract) keeps the figure of 10 but limits deployment to Windows. Current force not confirmed |
| **Arnold** | No Arnold licence is needed to render in Maya's window. **Batch rendering needs one**, else a watermark. | https://help.autodesk.com/cloudhelp/ENU/AR-Core/files/arnold-setup/arnold_user_guide_arnold_setup_ac_licensing_home_html.html |
| **Arnold through the official bridge** | Starting an Arnold render from a script is blocked. Playblasts are not affected. | limitations page (section 3) |

**Editions and price**

| Edition | Price | Limits that matter |
|---|---|---|
| Maya | US$2,010 a year or $255 a month; €2,077 a year in the German store; or 6 Flex tokens a day | none |
| Maya Indie | US$330 a year in the US | Income from creative work under a limit set per country (US$100,000 on most pages, US$50,000 on the Indian page; a 2021 report gives €50,000 for "other European countries"). Check the figure for the user's own country, Bulgaria included. No project worth over $100,000. **One licence per person or company.** No freelance work for a client above the limit. Same features as full Maya, says Autodesk. |
| Maya Creative | 1 Flex token a day; $99 buys 33 tokens | **No third-party plug-ins.** Autodesk's manual: "You can load and unload only the default plug-ins in Maya Creative; you cannot create or add specialty plug-ins." ([manual](https://help.autodesk.com/cloudhelp/ENU/MayaCRE-CustomizingMayaCRE/files/GUID-6613719F-FDFD-416A-AD7A-8DFEF6B4DEC8.htm)) FBX, Game Exporter and HumanIK are in its plug-in list. Its scripting manual describes `mayapy`. Bifrost: Autodesk's own pages disagree. |

Sources: https://digitalproduction.com/2026/11/30/maya-2027-3-usd-layers-arnold-rigging/ , https://www.autodesk.com/campaigns/me-indie/maya-indie , https://www.autodesk.com/products/maya-creative/compare (the last two read through search extracts).

What follows:

- **Before Maya is a paid feature:** ask Autodesk in writing, and counsel, whether our plugin and worker need a developer licence. An ADN membership may be the route. Autodesk's page shows a yearly fee of 1,750 for one user, and start-ups can join free for up to three years (https://aps.autodesk.com/developer/overview/autodesk-developer-network-membership). Whether membership alone satisfies section 8.3 for a Maya plugin is UNVERIFIED. An Autodesk employee once told a Fusion developer that no agreement was needed; that is older and about another product.
- **Maya Creative cannot load our plugin or mGear.** Report it as "not supported", not "limited". Support full Maya and Indie.
- Our product never supplies, bundles or shares a Maya licence. The user brings one. Never run one person's Maya for another person.
- **Do not train any model on Maya output or Maya documentation** without counsel. Sending a scene summary to a model at run time is a different act, but the data still leaves the machine and must be shown to the user first.

## 8. What is worth doing in Maya

| Job | Maya or Blender | Why | Can it be automated? |
|---|---|---|---|
| Mesh cleanup, UVs, LODs, collision, props | **Blender** | free, headless, testable in CI | not a Maya job |
| Biped or creature rig from a template | **Maya with mGear** | open source, guide-based, meant for games | yes, best candidate. mGear 5.4.0 fixed crashes when building in `mayapy`, so require 5.4.2 or later ([release log](https://mgear4.readthedocs.io/en/master/releaseLog.html)) |
| MetaHuman face and body work | Maya with **Epic's MetaHuman for Maya** | official Epic plugin for Maya 2024–2027, Windows and Linux; **macOS is not listed** | not known; a user-installed option for Unreal projects only, see section 9 |
| One-click humanoid rig (Quick Rig) | Maya | fast draft rig with a HumanIK control rig | weak: a window tool. Wants a biped, Y-up, facing +Z, and a clean mesh. No scripted entry point is documented. |
| Retargeting (HumanIK) | Maya | the classic strength | **fragile**: no documented script API found. Forum code calls internal MEL, needs the HumanIK window open, and broke between versions. |
| Skin weights: transfer, mirror, layers | Maya | Maya 2027 bundles **Skin Tools**, based on ngSkinTools2, with a Python API | yes on 2027; the docs say it is meant mainly for the UI |
| FBX export | either | the FBX commands are documented and scriptable | **yes**, use the commands directly |
| Game Exporter clip lists | Maya | handy for artists | only the window is documented; do clips with the FBX take commands |
| USD export | either | Maya USD ships with Maya, Apache-2.0 | yes |
| Turntable or thumbnail | **Blender** | headless | Maya only as a playblast in an open session |
| Final render | neither | Arnold batch needs a paid licence | out of scope |

Sources: Quick Rig https://help.autodesk.com/cloudhelp/2026/ENU/Maya-CharacterAnimation/files/GUID-DC29C982-D04F-4C20-9DBA-4BBB33E027EF.htm ; HumanIK forum thread https://forums.autodesk.com/t5/maya-animation-and-rigging-forum/pythonic-mel-way-to-retarget-hik/m-p/8912745/highlight/true ; Skin Tools https://help.autodesk.com/cloudhelp/2027/ENU/Maya-DEVHELP/files/Maya-Python-API/Maya_DEVHELP_Maya_Python_API_ngSkinTools2_html.html ; FBX commands https://help.autodesk.com/cloudhelp/2026/ENU/Maya-Interoperability/files/GUID-6CCE943A-2ED4-4CEE-96D4-9CB19C28F4E0.htm

### How each result is checked

Rule: the tool that wrote a file never vouches for it. Read it back with another tool.

| Result | Checks inside Maya | Checks outside Maya |
|---|---|---|
| Rig | one root joint; joint names match the target skeleton table; no unknown or namespaced nodes; bind pose exists; rest pose has no rotation surprises | reopen in Blender headless; compare joint count, names, parents and rest transforms |
| Skin | every vertex weighted; weights sum to 1 within a tolerance; influences per vertex within the engine limit; no stray joints | same counts from the exported file |
| Animation | keys baked; frame rate and range as asked; loop start equals loop end within a tolerance; root motion only on the root | clip count, length and rate from the file |
| FBX | set **every** option each time (skins, shapes, smoothing, tangents, triangulate, `FBXExportUpAxis`, `FBXExportFileVersion`, bake start, end and step, `FBXExportSplitAnimationIntoTakes`, no embedded textures); never rely on the user's saved settings | import in Blender, then the real Unity or Unreal import report |
| USD | none | `usd-core` checks in CI-safe Python |
| Any | scene units and up axis recorded | a known-height test figure measures the right size after import |

**Axis note.** Quick Rig wants Y-up facing +Z. Unreal is Z-up. Convert once, at export or import, and record which. The reference roadmap's "scale and axis normalization" step must not also rotate rigged characters, or they are rotated twice.

## 9. Other open-source Maya code

| Repo | Licence | Latest | Class | Use |
|---|---|---|---|---|
| [mgear-dev/mgear4](https://github.com/mgear-dev/mgear4) | MIT, [opened](https://raw.githubusercontent.com/mgear-dev/mgear4/master/LICENSE) | 5.4.5 (6 November 2026), 414 stars, [releases](https://github.com/mgear-dev/mgear4/releases) | DEPEND, installed by the user | The rig system. 5.4.0 states Maya 2022–2027. PyMEL is gone since 5.0.1. Has an Unreal link (ueGear). Our code ships guide templates and a build driver, not mGear itself. Compiled solvers differ per platform: macOS solvers exist, but the RBF weight driver was missing on macOS as of 5.0.7, and is now a separate install. Test macOS. |
| Epic **MetaHuman for Maya** | proprietary, Epic terms (not opened) | documented for Maya 2024–2027 ([install page](https://dev.epicgames.com/documentation/metahuman/installing-metahuman-for-maya)) | PROCESS, optional, installed by the user from Fab | Missed by the first pass. Fits MetaHuman topology only. Needs an Unreal install. Whether its rigs may be used in Unity is UNVERIFIED: read Epic's terms first. |
| Advanced Skeleton | proprietary | listing updated 2026-07-23 | **AVOID** | [Marketplace](https://marketplace.autodesk.com/apps/0c4ed61a-df53-4950-839b-4e2de21c879d): free only for **non-commercial** use by students and independents. Commercial use is bought by quote. Never a default. (search extract) |
| [ynput/ayon-maya](https://github.com/ynput/ayon-maya) | Apache-2.0, [opened](https://raw.githubusercontent.com/ynput/ayon-maya/develop/LICENSE) | 0.6.17, 14 December 2026 ([releases](https://github.com/ynput/ayon-maya/releases); the page omits the year). 12 stars, 2,340 commits | **PORT** | The best source of checks. Dozens of publish steps: FBX, FBX animation, skeleton mesh, USD, glTF, Unreal static and skeletal mesh, UV checks. Every step inherits from `ayon_core` classes, so files do not lift whole: take the check logic and rewrite the frame. Keep the Apache notice and mark changed files. |
| [pyblish/pyblish-base](https://github.com/pyblish/pyblish-base) | **LGPL-3.0** with a linking exception, [opened](https://raw.githubusercontent.com/pyblish/pyblish-base/master/LICENSE.txt) | 1.8.12, 2024-06-24 | INSPIRE | Take the idea: collect, validate, extract, integrate. A small typed runner of our own is less work than an LGPL dependency. `pyblish-maya` is 2.1.8 from 2020. |
| [mottosso/cmdx](https://github.com/mottosso/cmdx) | BSD-2-Clause, [opened](https://raw.githubusercontent.com/mottosso/cmdx/master/LICENSE) | README: 0.6.5, June 2026, adds Maya 2027. PyPI still has 0.6.4 (2024-02-27) | PORT (optional) | A fast single-file wrapper. Take it from GitHub at a commit, not PyPI. Plain `maya.cmds` is enough to start. |
| [Autodesk/maya-usd](https://github.com/Autodesk/maya-usd) | Apache-2.0, [opened](https://raw.githubusercontent.com/Autodesk/maya-usd/dev/doc/LICENSE.md) | 0.38.0, 2026-11-18, 924 stars | DEPEND (ships with Maya) | USD export. USD version differs by Maya: 25.11 on 2027.3, 25.5 or 24.11 on 2026.3. Write plain UsdGeom and UsdSkel only. |
| [Autodesk/LiveLink](https://github.com/Autodesk/LiveLink) | MIT, [opened](https://raw.githubusercontent.com/Autodesk/LiveLink/master/LICENSE.md) | 2.6.0, 21 June (year not shown), Unreal 5.5. [Autodesk's listing](https://marketplace.autodesk.com/apps/9e6664b5-6cb1-44d4-8c44-2c465a7677f6) names **Maya 2022–2025** | INSPIRE | Live preview into Unreal. **Neither Maya 2026 nor 2027 is listed.** Do not plan on it. |
| PyMEL | BSD on PyPI, file not opened | 1.5.0, 2024-10-28 | AVOID | Slow, ageing. mGear dropped it. |
| mayatk | **MIT with Commons Clause** (PyPI) | 0.41.0, 2026-12-18 | AVOID | The Commons Clause bars selling. Not open source. |
| types-maya | MIT, LICENSE in the package opened | 0.6.1, 2026-06-01 | DEPEND (development only) | Types for `maya.cmds` and the API, so CI can type-check with no Maya. |
| "metashape" | not a Maya project | 0.0.4, 2020 | not applicable | The PyPI package has nothing to do with Maya. The other known product of that name is a commercial photogrammetry tool. |

## 10. Testing without a Maya licence

**Public images exist but are not safe to use.**

- `mottosso/maya` has tags up to 2027 (https://github.com/mottosso/docker-maya). `tahv/mayapy` has 2022 to 2025 (https://hub.docker.com/r/tahv/mayapy). The repositories are MIT, but that covers the Dockerfiles, not Autodesk's program inside the image.
- Neither page says how Maya was obtained or that Autodesk permits it. dcc-mcp-maya runs its tests in `tahv/mayapy` all the same (https://raw.githubusercontent.com/dcc-mcp/dcc-mcp-maya/main/.github/workflows/e2e.yml). Common practice is not permission.
- **Do not pull them in our public CI.** Ask Autodesk in writing if a Maya CI lane is ever wanted.

**What to do instead**

| Layer | Runs in CI | How |
|---|---|---|
| Planning, parameters, naming, axis maths | yes | pure Python with no `maya` import |
| Calls into Maya | yes | a small recording fake of `maya.cmds` that **refuses unknown commands and flags**; `types-maya` with mypy |
| Channel: token, framing, timeouts, bad input | yes | a fake Maya peer over the real socket, on Windows, macOS and Linux |
| Exported files | yes | golden FBX and USD files made once on a licensed Maya, committed, re-read by Blender and `usd-core` |
| Real Maya | **no** | a script the owner runs on a licensed machine; it writes a dated JSON record (Maya version, operation hashes, results) that lands by pull request |

A fake proves only that we call what we think we call. It cannot prove Maya accepts it. A Maya operation with no current licensed-machine record must read **"not assessed"**, never "passed" (house rule 6). This is the same pattern as the model evaluation records the repository already keeps.

`usd-core` 26.11 (2026-10-21) is on PyPI for Python 3.11 to 3.14 under `LicenseRef-TOST-1.0`. The [licence text](https://raw.githubusercontent.com/PixarAnimationStudios/OpenUSD/release/LICENSE.txt) is Apache-2.0 in substance; it states that only section 6, trademarks, differs. It is permissive, but a licence scanner may need an exception.

## 11. Where the reference roadmap is wrong or out of date

| It says | The facts |
|---|---|
| Drive Maya "directly via Maya's native `commandPort`" with GG_MayaMCP or MayaMCP | commandPort has no authentication. MayaMCP has been idle since May 2025. |
| (no mention) | Autodesk ships an official Maya MCP server since 2027.3. |
| (no mention) | Autodesk's API terms may require a developer licence for a commercial product. |
| Direct `localhost` IPC, presented as the safe choice | Local is not the same as authenticated. Every listener needs a token. |
| `dcc-mcp-core` as the unified router | Real, MIT and very active, but 0.x, arbitrary Python on by default in its Maya adapter, and no authentication described. |
| "Automated technical-artist playbooks" in Maya | Fine for mGear, skin checks and FBX. Not for Quick Rig or HumanIK until proven on a real Maya. |
| "Green status lights" for installed apps | An installed Maya is not a licensed Maya. Show: found, version, edition, plugin connected, licence unknown until a job runs. |

## 12. What this means for the roadmap

1. **Put Maya after Blender.** Define one engine-neutral "character asset" contract first: skeleton table, units, axis, limits, clip list. Prove it with Blender. Maya is then a second provider of the same contract.
2. **Support Maya 2025, 2026 and 2027**, with 2024 as best effort. Full Maya and Indie. Report Creative as "not supported". **Gate:** no paid release of the Maya path before Autodesk or counsel has answered the section 8.3 question.
3. **Maya subphase A, detection.** Find installs without starting them. Read version and Python. Install our module with consent. Uninstall cleanly.
4. **Maya subphase B, the channel.** The plugin dials the app. Token per launch. Typed operations, allow list, undo chunk, time limit, audit row. No raw script tool, and a guard test that says so.
5. **Maya subphase C, the `mayapy` worker.** Export and validate only. Always `uninitialize()`. One at a time, because each run may take a licence.
6. **Maya subphase D, mGear rigs.** Map a bible character (species, build, height, role) to a guide template and parameters. The author approves the plan before a build. The user installs mGear, 5.4.2 or later.
7. **Maya subphase E, official bridge.** Optional. Read-only first. "Propose and Run" only if the desktop shell becomes an MCP Apps host. Feature-detected, and safe to lose overnight.
8. **Time-boxed spikes with a stop rule:** Quick Rig and HumanIK by script, on Maya 2026 and 2027. If either needs a window, make it a guided manual step with a checklist and validate the result.
9. **Hardening subphase.** Hostile peers on the socket; wrong and replayed tokens; a scene with script nodes; unsaved work; Maya killed mid-job; licence not available; two Mayas open; paths with spaces and non-Latin letters; Maya in another language.
10. **Port list for `docs/carve-manifest.md`:** GG_MayaMCP input checks and tool schemas (MIT); dcc-mcp-maya's `_native_bridge.py` probe (MIT); ayon-maya export and check logic (Apache-2.0). The dcc-mcp-maya dispatcher and code-tool gate are ideas to rebuild, not files to copy. Everything else is an idea or a user-installed tool.
11. **Say it in the product.** Maya is a trademark of its owner. We are not affiliated. The user needs their own licence. No Maya file, icon or script of Autodesk's is shipped, `quickRigUI.py` included.

## 13. Could not verify

- The full current text of Autodesk's General Terms, Acceptable Use Policy, Indie and Creative pages, and the hosted batch terms. Those pages refused our reader (HTTP 403). What is here comes from search extracts and trade press. **Counsel should read the originals.**
- Whether the official bridge is offered to Indie, Creative, Flex or education users. The terms, as our reader summarised them, speak only of a current Maya subscription.
- The bridge's exact protocol, tool list and level 3. These come from one third-party guide, not Autodesk.
- Whether a `mayapy` job blocks a **second** seat when Maya is already open on the same machine. The 2027 manual says a licence is checked out; a forum thread says otherwise. Measure it on the owner's machine.
- Whether a Maya plugin sold by us needs a developer licence under section 8.3, and which Access Option would cover it.
- Whether pure Python started from a shelf button, rather than a plug-in, is allowed in Maya Creative.
- Bifrost's own licence terms, and the output terms for Maya's MotionMaker and other built-in AI features.
- ngSkinTools2 stand-alone licence and price.
- A real headless mGear build in `mayapy` on 2027 (the release log says crashes were fixed in 5.4.0; nobody here ran it), and the RBF weight driver on macOS today.
- MetaHuman for Maya: licence, scripting support, and use outside Unreal.
- Exact release years for some GitHub entries. The pages omit them.
- Package source code beyond three packages. dcc-mcp-maya 0.9.53, GG_MayaMCP 0.6.1 and types-maya were unpacked and partly read. Nothing was run.

## Verification

Second pass on 2026-12-28, done to find errors. Pages were read through a tool that summarises, so short quotes are reliable and long ones were avoided.

**Re-opened and confirmed**

- Autodesk's overview, connect, admin, limitations, sandbox and special-terms pages for the Maya MCP server; the 2027 `commandPort` page; the version table; the FBX command page; the Arnold licence page.
- LICENSE files: GG_MayaMCP, dcc-mcp-maya, dcc-mcp-core, ayon-maya, mGear, cmdx, maya-usd, LiveLink, pyblish-base, ext-apps, OpenUSD, types-maya.
- PyPI and npm versions and dates for every package named above.
- GG_MayaMCP's setup script: port `:7001`, Python, no `prefix`, no `securityWarning`.
- House rules 6 and 7 as quoted from `docs/ROADMAP.md`.

**Changed**

| Before | After |
|---|---|
| API terms "unclear", one line | Section 8.3 reads as covering Maya's API and asks for a developer licence for commercial software. Now a release gate. |
| Port the dcc-mcp-maya dispatcher and code gate | They depend on `dcc_mcp_core`. Only `_native_bridge.py` lifts cleanly. |
| dcc-mcp-maya "closes a legacy commandPort" | It also switches off the security warning on every open port. |
| "No script can read the token" | Not safe to assume. |
| Maya warns when `userSetup.py` changes | Only if turned on. Script nodes run by default. |
| Maya Creative "limited" | Third-party plug-ins cannot be loaded. Not supported. |
| `mayapy` licence checkout known only for 2022 | Confirmed in the 2027 manual. |
| Threading page from 2009 | Replaced by the 2026 page, same rule. |
| LiveLink supports Maya 2023–2026 | Autodesk's listing says 2022–2025. |
| mGear headless unknown | The log lists `mayapy` fixes in 5.4.0. |
| ayon-maya version not shown | 0.6.17. |
| MetaHuman for Maya and `@mcp-ui/client` missing | Added. |

**Still blocked:** autodesk.com legal and product pages (HTTP 403), so every quote from the General Terms, Acceptable Use Policy, Indie and Flex pages is a search extract.
