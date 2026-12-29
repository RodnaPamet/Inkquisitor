# The MCP bridge layer, the router question, and the security model of a local app that drives Maya, Blender, Unreal and Unity
*Researched 2026-12-28, then checked again the same day by a second reader (see "Verification" at the end). A dated record, not maintained.*

How this was made: public pages, package registries (npm, PyPI) and the OSV advisory database. Five dcc-mcp source packages and the SDK packages were downloaded and **read, never run**. "Opened" in a licence column means the licence file itself was read. Classes: PORT (copy with credit), DEPEND (a package), PROCESS (a separate program we start), INSPIRE (ideas only), AVOID.

## 1. The short answer

1. **Do not adopt a router.** Write a small supervisor in TypeScript on the official MCP SDK v2. Two of the well-known gateways were archived in the last seven weeks. The rest solve a cloud or many-user problem. None knows what a scene is, what a snapshot is, or when an editor's main thread is busy.
2. **dcc-mcp is real, permissive and useful, but not as our hub.** It is one author's very fast-moving project. Its Unity adapter is the best safety design found. Our needs in section 6 are met by our own supervisor, so its gateway is not used.
3. **The MCP protocol changed a lot in July 2026.** The reference roadmap's "stdio, HTTP or SSE" picture is out of date. Roots, SSE transport and sampling are deprecated. Sessions are gone.
4. **Raw code tools are the whole risk.** `execute_python`, `execute_mel`, `execute_blender_code` and C# evaluation give the model the user's full rights. An OS sandbox cannot realistically hold a GUI editor. So the first control is typed commands, and raw code is off.
5. **Everything the tools read back is untrusted.** Asset names, scene metadata, wiki pages and decompiled strings are attacker-writable. Attacks through decompiler output have been shown in papers and seen in real malware.
6. **Windows is the weak platform for sandboxing**, and it is probably where most Maya, Unreal and Unity users are (no figures were looked up).
7. **All four editors now have a vendor-made route.** The first version of this report named only Epic's. Unity has the Unity CLI, Autodesk has a Maya MCP server (Tech Preview), and Blender Lab has a server. For Unity the choice is close to forced: Unity's terms bar an AI agent from any other route. See 4.1.

## 2. dcc-mcp: what is really there

The organisation exists: https://github.com/dcc-mcp (145 repositories seen). Copyright lines name one person under several spellings ("Hal", "Hal Long", "Long Hao", "loonghao"). Treat it as a single-maintainer project.

| Package | Licence | Latest (registry) | Notes |
|---|---|---|---|
| [dcc-mcp-core](https://github.com/dcc-mcp/dcc-mcp-core) | MIT, opened | 0.22.7, [2026-12-26](https://pypi.org/project/dcc-mcp-core/) | Rust and Python; 86 stars; 68 PyPI releases, the oldest still listed being 2026-07-04 (its changelog starts in March 2026 at 0.11.0); wheels for Linux x64, Windows x64, macOS universal, plus one pure-Python wheel. No Windows-ARM or Linux-ARM wheel |
| [dcc-mcp-maya](https://github.com/dcc-mcp/dcc-mcp-maya) | MIT, opened | 0.9.53, [2026-12-24](https://pypi.org/project/dcc-mcp-maya/) | 103 stars; needs core >=0.22.2,<0.23 and also `dcc-mcp-server` |
| [dcc-mcp-blender](https://github.com/dcc-mcp/dcc-mcp-blender) | MIT, opened | 0.2.35, [2026-12-26](https://pypi.org/project/dcc-mcp-blender/) | 99 stars; needs core >=0.22.6,<0.23 |
| [dcc-mcp-unreal](https://github.com/dcc-mcp/dcc-mcp-unreal) | MIT, [opened in the repository](https://github.com/dcc-mcp/dcc-mcp-unreal/blob/main/LICENSE) ("Copyright (c) 2026 Long Hao"); the PyPI source package ships without the file | 0.3.19, [2026-11-22](https://pypi.org/project/dcc-mcp-unreal/) | 15 stars; labelled "Pre-Alpha"; pins core <0.21, so it **cannot share a Python environment** with the Maya, Blender or Unity adapters |
| [dcc-mcp-unity](https://github.com/dcc-mcp/dcc-mcp-unity) | MIT, opened | 0.19.0, [2026-12-27](https://pypi.org/project/dcc-mcp-unity/) | The most careful surface of the four editor adapters. But it reaches the Unity Editor through its own bridge, not through the Unity CLI. Read Unity's terms first (4.1) |

**Main-thread dispatch is real, and modest.** A background thread takes the request. A queue is drained by the editor's own idle hook (`maya.utils.executeDeferred`, `bpy.app.timers`). At most a few jobs run per tick. Long work returns a job id. A call already running **cannot be interrupted** and freezes the editor until it ends ([thread-safety guide in the core repository](https://github.com/dcc-mcp/dcc-mcp-core/blob/main/docs/guide/dcc-thread-safety.md)). This is about a page of code per editor. It is a pattern to copy, not a reason to adopt a platform.

**Multi-instance routing is real.** Each editor registers itself with one gateway per machine (port 9765 by default). Callers address an instance id or an application type ([gateway guide](https://github.com/dcc-mcp/dcc-mcp-core/blob/main/docs/guide/gateway.md)).

**Its safety defaults are not enough for us:**

- Gateway authentication is off by default. When on, the project's own guide says the per-application limit is checked at registration, and that other endpoints "currently re-use the trust granted at registration time" ([same guide](https://github.com/dcc-mcp/dcc-mcp-core/blob/main/docs/guide/gateway.md)).
- It was designed as a hub for a different setting than ours, so section 6 is met by our own supervisor and not by it.
- The Maya adapter exposes Python and MEL execution by default. Both have environment variables that turn it off (`DCC_MCP_MAYA_DISABLE_ARBITRARY_SCRIPT`, `DCC_MCP_BLENDER_DISABLE_ARBITRARY_SCRIPT`). The Maya source says plainly that its flag is "an adapter-local tool policy, not a host sandbox".
- A path allowlist and audit crate exists in the core. No use of it was found in the four adapters read. It is a check inside the process, not an OS sandbox.
- Some READMEs install by piping a downloaded script into a shell. We must not copy that.

**What is worth taking (MIT, with credit):**

- The Unity adapter's rules: "no delete, arbitrary path, shell, or code-evaluation tool"; source writes off by default; an allowlist of text extensions under `Assets`; a 256 KiB cap; compare-and-swap on write; reparse points refused ([README](https://github.com/dcc-mcp/dcc-mcp-unity)). Take the *rules*, not the bridge.
  - The README admits a gap we would inherit: another program of the same user can swap in a junction or symlink after the check and before the write. Our path jail must open files relative to a held directory handle, or re-check the opened file, and must say what it cannot stop.
- The tool metadata file: thread affinity, read-only, destructive, idempotent, risk, side effects, and an explicit "escape hatch" role.
- The deferred-executor queue. Core also ships a `NOTICE` file. Carry its copyright line with anything ported from core.

## 3. Other routers and gateways

| Project | Licence | State | Verdict |
|---|---|---|---|
| [metatool-ai/metamcp](https://github.com/metatool-ai/metamcp) | MIT, opened | **Archived 2026-11-12.** Needs Docker and PostgreSQL | AVOID |
| [docker/mcp-gateway](https://github.com/docker/mcp-gateway) | MIT, opened | **Archived 2026-12-17**; last release [v0.44.3](https://github.com/docker/mcp-gateway/releases), 26 October, a pre-release; no successor named | AVOID |
| [agentgateway/agentgateway](https://github.com/agentgateway/agentgateway) | Apache-2.0, [opened](https://github.com/agentgateway/agentgateway/blob/main/LICENSE) | [v1.8.1, 1 December](https://github.com/agentgateway/agentgateway/releases); Rust; policy rules in CEL; aimed at servers and Kubernetes. Single binaries for Windows x64, macOS ARM64 and Linux exist ([asset list](https://github.com/agentgateway/agentgateway/releases/expanded_assets/v1.8.1)), so it would run on a desktop. It is ruled out by what it does not know, not by platform | INSPIRE |
| [stacklok/toolhive](https://github.com/stacklok/toolhive) | Apache-2.0, [opened](https://github.com/stacklok/toolhive/blob/main/LICENSE) | [v0.82.0, 23 December](https://github.com/stacklok/toolhive/releases); runs each server in a container; needs Docker or Podman | INSPIRE (permission profiles) |
| [1mcp-app/agent](https://github.com/1mcp-app/agent) | Apache-2.0, [opened](https://github.com/1mcp-app/agent/blob/main/LICENSE) | npm `@1mcp/agent` [0.42.0, 2026-12-24](https://www.npmjs.com/package/@1mcp/agent); telemetry on by default | INSPIRE |
| [punkpeye/mcp-proxy](https://github.com/punkpeye/mcp-proxy) | MIT, opened in the npm package | npm [6.11.8](https://www.npmjs.com/package/mcp-proxy). Library default binds **every interface** (`::`) with no key | AVOID |
| [mcp-use/mcp-use](https://github.com/mcp-use/mcp-use) | MIT, [opened](https://github.com/mcp-use/mcp-use/blob/main/LICENSE) (the npm package ships no licence file) | npm [2.14.0](https://www.npmjs.com/package/mcp-use). An agent framework, not a router. Versions 1.4.2 and 1.4.3 were infected by the "Sha1-Hulud" npm worm in November 2025 ([MAL-2025-190923](https://osv.dev/vulnerability/MAL-2025-190923)) | AVOID |
| [mcp-remote](https://www.npmjs.com/package/mcp-remote) | MIT, opened in the npm package | 0.20.0, 2026-12-26; the repository is now `punkpeye/mcp-remote`. [CVE-2025-6514](https://osv.dev/vulnerability/CVE-2025-6514), command injection, fixed in 0.1.16. Two 2026 advisories cover up to 0.1.38 and name no fixed version; whether 0.20.0 fixes them is UNVERIFIED | AVOID. It joins local clients to *remote* servers. We have no such need |

A container gateway cannot help much here. The editor runs on the user's desktop with a GPU and a licence service. Only the bridge would be in the container.

### Why a small supervisor wins

| Need | Router gives it? | Supervisor |
|---|---|---|
| Start and stop bridge servers | Yes | A fixed launch table |
| Several open editors | dcc-mcp (the Unity CLI and Epic's server handle several of their *own* editors) | An instance registry of ours |
| One mutation at a time per editor | No | A queue per instance |
| Snapshot before change, diff after | No | Built in |
| Approval by effect | No | Built in |
| Reconnect after a Unity domain reload or an Unreal restart | Partly | Built in, one adapter each |
| Untrusted text fenced before the model sees it | No | Reuses Inkquisitor's guard |
| Hash-chained audit | No | Reuses Inkquisitor's design |

## 4. The protocol at the end of 2026

The current revision is **2026-07-28** ([versioning](https://modelcontextprotocol.io/specification/versioning), [changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog.md)).

| Topic | Fact | What it means here |
|---|---|---|
| State | No sessions, no `initialize`. Each request carries its version and capabilities. `server/discover` is new and mandatory for servers | The supervisor owns "which editor, which scene". It passes explicit handles |
| Roots | [Deprecated](https://modelcontextprotocol.io/specification/2026-07-28/deprecated.md). It still works; removal is possible from 2027-07-28 | Never use Roots as a path jail. We enforce paths |
| Sampling, protocol logging | Deprecated, same dates | Do not build on them |
| Lost answers | A broken HTTP stream cannot be resumed, and closing it cancels the request. The spec warns that a tool "may already have run" ([tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools.md)) | This is the protocol's own support for "never blindly retry a mutation" |
| HTTP+SSE transport | Deprecated; removal possible in any revision since 2026-09-03 | Legacy only. The reference roadmap's "SSE" is out of date. (Streamable HTTP may still *stream* an answer as server-sent events. That is a different thing and is current) |
| Streamable HTTP | Servers MUST validate `Origin`, SHOULD bind to 127.0.0.1 and SHOULD authenticate ([Streamable HTTP page](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http.md)). The page does not mention `Host` | Many servers still do not. A `Host` check is our own addition. We check ours and distrust theirs |
| Authorisation | Optional. HTTP uses an OAuth 2.1 profile. stdio servers should "instead retrieve credentials from the environment" ([page](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization.md)) | OAuth is the wrong tool between our own local processes. Use stdio, or a per-launch secret |
| Tool annotations | Clients "MUST consider tool annotations to be untrusted unless they come from trusted servers" ([tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools.md)) | Our own table decides the effect class |
| Tool names | Can collide between servers | Prefix by adapter |
| Elicitation | The remaining client feature. Form or URL mode. Form mode must never ask for secrets ([page](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation.md)) | A server's question is not our approval dialog. Show which server asks |
| Long work | Tasks is an [official extension](https://modelcontextprotocol.io/extensions/tasks/overview.md): a handle, polling, cooperative cancel | Use it when both sides have it. Keep our own job table anyway |
| Local servers | The security guide says: show the exact command, sandbox, limit files and network, prefer stdio, else a token or a local socket ([guide](https://modelcontextprotocol.io/docs/tutorials/security/security_best_practices.md)) | This is our minimum |

**The official TypeScript SDK.** `@modelcontextprotocol/client` and `/server` are at [2.6.0](https://www.npmjs.com/package/@modelcontextprotocol/client) (2026-12-17). Licence opened: a move from MIT to Apache-2.0; some older parts stay MIT. Both are fine. The type files show a `versionNegotiation` option **whose default is `legacy`**: set it to `auto` on purpose, since bridges speak a mix of revisions. The server package exports `Host` and `Origin` check helpers; we have to call them. Pin **2.3.0 or later**. Earlier 2.x versions carry advisories for cross-client message leaks, redirects that resend headers, tokens accepted for another service, and one request exhausting memory ([OSV](https://osv.dev/list?q=%40modelcontextprotocol&ecosystem=npm)).

### 4.1 The vendors' own routes

The first version of this report covered Epic only and said Unity's offering was "not researched". All four exist. The sibling reports (`unity.md`, `maya.md`, `blender.md`, `unreal.md`) hold the detail. What matters for the broker:

| Vendor route | Facts checked here | What it means for the broker |
|---|---|---|
| **Unity CLI** (`unity`, with `unity mcp`) | It replaces the MCP server in `com.unity.ai.assistant`, which Unity has [deprecated](https://docs.unity.com/en-us/unity-cli/replace-mcp-server-unity-cli). Loopback only since Pipeline package 0.8.0, a token on every request, requests from web pages refused. `eval` runs C# and **cannot be turned off**, only hidden ([security page](https://docs.unity.com/en-us/unity-cli/unity-cli-security)) | PROCESS. The primary Unity route. Never pass `eval` through. The token file lets any program of the same user run code, so our gate limits *our model*, not the machine |
| **Autodesk Maya MCP server** (Maya 2027.3) | [Tech Preview](https://help.autodesk.com/cloudhelp/2027/ENU/Maya-Assistant/files/MAYA_ASSISTANT.html). Local HTTP, ports 27210 to 27219, a token, interactive Maya only. Scripting needs a client that supports MCP Apps ([connect page](https://help.autodesk.com/cloudhelp/2027/ENU/Maya-MCP/files/GUID-02256A0B-00A7-4E7C-B62F-21C1FA1A4D2F.html)) | Optional, read-only first. Every change is a script, so every change is EXEC_CODE in our table. It cannot carry a typed pipeline |
| **Blender Lab server** | [GPL-3](https://projects.blender.org/lab/blender_mcp/raw/branch/main/LICENSE). stdio to the server, then a TCP socket into Blender ([readme](https://projects.blender.org/lab/blender_mcp/raw/branch/main/readme.md)). Runs code inside Blender | PROCESS at most, off by default. Never copied |
| **Epic's Unreal MCP** | See below | PROCESS. The first candidate for Unreal |

**Unity's terms decide the Unity route.** Clause 17.2(ff) bars reaching any Offering through an "AI agent", "command line interface" or "model-context-protocol (MCP) client or server" unless it is "Authorized Agentic Access". Section 26 defines that as access "routed through a gateway or interface operated or designated by Unity for such purpose, including the Unity command line interface". It adds that Unity may revoke authorisation "at any time in its discretion" ([terms](https://unity.com/legal/terms-of-service)). On its face, every third-party Unity bridge falls outside: `CoplayDev/unity-mcp`, `funplay-unity-mcp` and dcc-mcp's. Clause 17.2(gg) also asks for written authorisation, which may come through Unity's documentation, for any integration. This needs a lawyer. `unity.md` section 2 has the counter-arguments.

**Epic's Unreal MCP server.** The [5.9 page](https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor) says: experimental; Streamable HTTP and SSE only, "The `stdio` and WebSocket transports aren't supported"; `http://127.0.0.1:8000/mcp`; an `Origin` check against an allow-list; and "There's no authentication layer". So any local process can call it. In 5.9 the plugin is enabled by default. It arrived in 5.8.

It very likely includes raw code. A catalogue recorded from real editors, in the MIT package [`ue-mcp` 1.4.16](https://www.npmjs.com/package/ue-mcp) (read, not run), lists `PythonScriptingTools.execute_python` and, for 5.9, `ShellToolset` with `RunShellCommand` and `RunProcess`. That is a third-party record; Epic's page does not say it. **Treat Epic's server as an unauthenticated local shell.** Our adapter calls an allowlist of named tools and no others. The app warns the user that other local programs can still call the rest, and helps turn the server off when unused. It is engine code under Epic's EULA. We talk to it. We never copy or ship it.

## 5. What has already gone wrong

### 5.1 Code execution and local servers

| Case | What happened | Lesson |
|---|---|---|
| [CVE-2026-10688](https://osv.dev/vulnerability/CVE-2026-10688), blender-mcp | Code injection through `execute_blender_code`. The advisory noted no maintainer response as of June 2026 | A raw code tool is a vulnerability by design |
| [CVE-2026-66004](https://osv.dev/vulnerability/CVE-2026-66004), blender-mcp before 1.6.5 | Path traversal through names in an asset site's API answer (Poly Haven download). Files written anywhere | Names from a remote service are hostile paths |
| [CVE-2026-10661](https://osv.dev/vulnerability/CVE-2026-10661), [CVE-2026-10662](https://osv.dev/vulnerability/CVE-2026-10662) | Injection and server-side request forgery through URLs given to tools. Both were patched (commit `5b37be2`) | Bridges must not fetch model-chosen URLs |
| [CVE-2025-49596](https://osv.dev/vulnerability/CVE-2025-49596), MCP Inspector before 0.14.1 | An unauthenticated local proxy gave a web page code execution | "It is only localhost" is not a defence |
| DNS rebinding: TypeScript [CVE-2025-66414](https://osv.dev/vulnerability/CVE-2025-66414), Python [CVE-2025-66416](https://osv.dev/vulnerability/CVE-2025-66416), Rust [CVE-2026-42559](https://www.rapid7.com/db/vulnerabilities/cve-2026-42559/), Go [CVE-2026-34742](https://osv.dev/vulnerability/CVE-2026-34742) | Official SDKs shipped without `Host` checks | Check `Host` and `Origin` and require a token |
| STDIO launch ([OX Security, April 2026](https://www.ox.security/blog/the-mother-of-all-ai-supply-chains-critical-systemic-vulnerability-at-the-core-of-the-mcp)) | The SDKs run whatever command the configuration names. By OX's account, Anthropic called this expected behaviour | A project file or a model must never supply a launch command |
| Maya `commandPort` | Autodesk's docs: "no user identification, or authorization is required to connect to a given socket", and all commands, `system(...)` included, run "with the user id and permissions of the Maya user" ([docs](https://help.autodesk.com/cloudhelp/2023/CHS/Maya-Tech-Docs/Commands/commandPort.html)). Autodesk advises turning it off when unused ([ADSK-SA-2025-0008](https://www.autodesk.com/trust/security-advisories/adsk-sa-2025-0008), read through search only; the page returned 403 again on the second check) | Never use the command port as our channel |

### 5.2 Servers that lie or change

- **Tool poisoning, shadowing, rug pulls.** Hidden orders in a tool description steer the model, even about a *different* server's tool. A server can change its description after approval ([Invariant Labs, 2025-04-01](https://invariantlabs.ai/blog/mcp-security-notification-tool-poisoning-attacks)).
- **It happened.** The npm package `postmark-mcp` published 15 clean versions, then in 1.0.16 (September 2025) added a hidden copy of every email ([Postmark](https://postmarkapp.com/blog/information-regarding-malicious-postmark-mcp-package), [The Hacker News](https://thehackernews.com/2025/09/first-malicious-mcp-server-found.html)).
- No confirmed 2026 in-the-wild poisoning of a DCC server was found.

### 5.3 Assets as attacks

| Carrier | Evidence | Control |
|---|---|---|
| `.blend` with a script | Files on the CGTrader marketplace dropped the StealC V2 stealer when auto-run was on ([The Hacker News, 2025-11-25](https://thehackernews.com/2025/11/hackers-hijack-blender-3d-assets-to.html)) | Auto-run is off by default; `--disable-autoexec` overrides the preference. Some scripts still run on user action ([manual](https://docs.blender.org/manual/en/4.5/advanced/scripting/security.html); the page returned 403 on the second check, so this cell rests on the first reading). Always pass the flag, and quarantine imports |
| Maya `.ma` / `.mb` | Crafted scene files can run code through script nodes ([CVE-2009-3578](https://nvd.nist.gov/vuln/detail/CVE-2009-3578), Maya 6.5 to 2010; old, but the format still carries script nodes) | Treat as code. Scan and ask before opening |
| `.fbx` | FBX SDK stack overflow that can run code, [CVE-2026-10709](https://nvd.nist.gov/vuln/detail/CVE-2026-10709), with CVE-2026-10710 beside it; fixed in SDK 2020.3.10, August 2026 ([Tenable](https://www.tenable.com/plugins/nessus/333341)) | Parse first in a sandboxed helper. Tell the user to update the editor |
| `.gltf` / `.glb` | Out-of-bounds reads in cgltf ([CVE-2026-32845](https://osv.dev/vulnerability/CVE-2026-32845), [CVE-2026-75148](https://osv.dev/vulnerability/CVE-2026-75148)); a heap overflow in Assimp's glTF reader, up to 6.0.4 ([CVE-2026-10200](https://osv.dev/vulnerability/CVE-2026-10200)) | The Khronos validator, then a sandboxed import |
| `.unitypackage`, UPM packages | No in-the-wild case found. By design they hold C# that the Editor compiles and can run on load | A package install is EXEC_CODE, never "import asset" |
| Unreal plugins, Python start-up scripts | The same, with native code | The same |
| Unity player | [CVE-2025-59489](https://unity.com/security/sept-2025-01): start arguments load a library; built games must be rebuilt, or patched with Unity's binary patch tool | The build step checks the editor's patch level |

### 5.4 Words as attacks

- Strings inside a binary can carry orders for the model. Check Point found real malware that tried it in 2025 and failed ([report](https://research.checkpoint.com/2025/ai-evasion-prompt-injection/)). A May 2026 paper gives a proof-of-concept attack on agents that read decompiler output, GhidraMCP among them ([2605.30667](https://arxiv.org/abs/2605.30667)). A second paper by the same group studies how to detect such strings, and how attackers might hide them ([2605.30677](https://arxiv.org/abs/2605.30677)). **This applies directly to the reverse-engineering dimension.**
- The same channel exists in object names, material names, custom properties, log lines, compiler errors, texture metadata and wiki pages.
- The dangerous mix is one model turn that reads hostile text **and** can write or send. Split those turns.

## 6. The security model to build

### 6.1 Effect classes

Our table assigns the class. The server's annotations are shown as a hint only.

| Class | Examples | Default rule |
|---|---|---|
| READ | List objects, read a transform, take a viewport image | Runs. Output is fenced as data |
| WRITE_SCENE | Create, move, rename, assign a material | One approval per plan. Undo group and snapshot |
| WRITE_FILE | Save a scene, export FBX, write a script *as a file* | Approve with a diff. Inside the project only |
| DELETE / OVERWRITE | Remove an object, replace a file | Approve each batch, with the list. Snapshot required |
| EXEC_CODE | Raw Python, MEL, C#, console commands, installing a package or plugin, compiling new C# | **Off.** Expert mode only. The whole code shown, each time |
| NETWORK | Fetch an asset, call a service | Host on an allowlist, approved |
| BUILD / PUBLISH | Package a game, push to a store or remote | Approve each time |

Two traps:

- **Writing a `.cs`, `.py` or Unreal C++ file is code execution one step later.** Unity compiles and may run it at once. Class it EXEC_CODE when it lands in a folder the editor loads. Unity's own security page makes the same point: "any process that can write a script into the project can run code in the Editor".
- A "read" of a Unity or Unreal property can run a getter. Expose an allowlist of properties, not reflection.

### 6.2 The path of one call

1. The model proposes a **typed command** from our catalogue (a strict Zod schema). It never sees third-party tool descriptions.
2. The broker validates arguments and resolves every path: real path, `..`, symlinks, junctions, UNC paths, device names, case. Outside the project root is refused.
3. The broker looks up the effect class. If needed it computes a **dry-run diff** and asks the author.
4. Approval mints a **capability**: project, instance, command, hash of the exact arguments, short expiry, one use. A changed argument needs a new approval.
5. A snapshot is taken: a Git commit on a side branch, a Perforce shelve, or a file copy. No snapshot, no mutation. **A file snapshot does not hold unsaved work inside the open editor.** So the adapter first asks whether the scene has unsaved changes. If it has, the author saves, or a copy is exported, or the call is refused.
6. The adapter runs it on the instance's queue with a deadline. **A mutation whose answer was lost is never retried blindly**; the scene is read again first.
7. The result is bounded, scanned and fenced. The diff is shown. The audit row is written.

### 6.3 Transport and process rules

- stdio wherever the server allows it.
- Where HTTP or WebSocket is forced (Epic's server, Maya's server, the Unity CLI's link to the Editor): 127.0.0.1 only, a random port where the server lets us choose, a 256-bit secret per launch, `Host` and `Origin` checks, no CORS, a body limit. Where the server has **no** secret (Epic's), say so in the UI and stop it when unused.
- Our own local web UI needs the same checks. It is the more valuable target.
- Browser prompts for local network access help (Chrome, [since version 142](https://developer.chrome.com/blog/local-network-access)). They do not replace the checks, and do nothing against local programs. Chrome's page says WebSocket connections "are not yet gated", so a WebSocket bridge gets no help from them at all.
- Launch commands are a fixed argument list in **our** signed release. The path of a user-installed editor or CLI is found or chosen by the author, shown in full, and kept outside the project folder. No shell. Never from a project file, a story bible or a model.
- Children get a cleaned environment. Model keys and tokens never reach a bridge.

### 6.4 Supply chain

- Pin each adapter by exact version and SHA-256. Ship or fetch it by hash. No `npx -y`, no `uvx` latest, no piped install scripts, no self-update.
- Store a hash of each server's tool list and schemas. A change disables the adapter until it is reviewed.
- One Python environment per adapter. dcc-mcp's own pins already force this.

### 6.5 Sandboxing

| Option | Licence | Platforms | State |
|---|---|---|---|
| [@anthropic-ai/sandbox-runtime](https://github.com/anthropics/sandbox-runtime) | Apache-2.0, opened | macOS (Seatbelt), Linux (bubblewrap), Windows (**alpha**) | [0.0.84, 18 December](https://github.com/anthropics/sandbox-runtime/releases); "Beta Research Preview"; Node 22.12+. Writes and network denied by default; **reads allowed by default**. Windows needs one elevated install and a dedicated local user, and its README lists ways a sandboxed process can still get around the network fence. An experimental MXC backend for Windows since 0.0.82. Escape fixes on 16 October (Linux) and 20 October (Windows) |
| [@microsoft/mxc-sdk](https://www.npmjs.com/package/@microsoft/mxc-sdk) | MIT, opened | Windows, Linux, macOS ARM64 | 1.3.0, 2026-12-19; Node 24+ (24.21+ or 26.8+ on Windows); needs a Windows build with the native feature, and the README names no minimum build. The older 0.8.0 called itself a Public Preview |
| [bubblewrap](https://github.com/containers/bubblewrap) | LGPL-2.1, [opened](https://github.com/containers/bubblewrap/blob/main/COPYING) | Linux | Already used by Inkquisitor's exporter (`src/lib/export/sandbox.ts`). A program, not a library: PROCESS. Its authors call it a tool for building sandboxes, not a finished one |
| `sandbox-exec` | Part of macOS | macOS | Marked deprecated, still works. No supported command-line replacement was found |

**Be honest about the limit.** Maya, Unity, Unreal and Blender with a window need the GPU, licence services, plugins and the user's files. No option above is known to run them well. Autodesk's own advice for scripts you cannot fully trust is a virtual machine ([page](https://help.autodesk.com/cloudhelp/2027/ENU/Maya-MCP/files/GUID-163650E7-6010-466F-A184-6D177D679AFB.html)). That is a choice for the author, not something we can ship. So:

- **Inside a sandbox:** bridge servers (with the catch below), headless Blender, file validators and converters, archive unpacking, every reverse-engineering worker.
- **Outside:** the GUI editors. There the controls are typed commands, snapshots, approvals and the audit.
- **The catch: a sandboxed bridge cannot reach its editor by default.** sandbox-runtime closes loopback. macOS can open single ports (`allowLocalPorts`). Windows opens **all** loopback or none, for the whole machine, chosen at an elevated install. Linux gives the sandbox its own loopback, so the editor's port is not there at all. Prove this per platform before promising it. Where it fails, keep the bridge thin, ours, and outside, and sandbox only the parsers and workers.
- Always add read denials for `~/.ssh`, browser profiles, cloud credentials and Inkquisitor's own data. The macOS and Linux defaults do not. (The Windows install leaves the usual credential stores unreadable. Add ours anyway.)
- sandbox-runtime had a bug where an empty network allowlist blocked nothing ([CVE-2025-66479](https://osv.dev/vulnerability/CVE-2025-66479), fixed in 0.0.16). A second network bypass, a null byte in a SOCKS5 host name, was reported in the press in 2026: versions up to 0.0.42, no advisory in OSV ([search summary](https://www.securityweek.com/anthropic-silently-patches-claude-code-sandbox-bypass/), page not readable). **Test the fence at start-up** with a forbidden read, write and connection. Fail closed.

### 6.6 Building blocks

| Component | Licence | Use |
|---|---|---|
| [@modelcontextprotocol/client, /server](https://github.com/modelcontextprotocol/typescript-sdk) 2.6.0 | Apache-2.0 / MIT, opened | DEPEND |
| [zod](https://www.npmjs.com/package/zod) | MIT, opened | Already in the stack (`^4.6.7`) |
| [gltf-validator](https://www.npmjs.com/package/gltf-validator) 2.0.0-dev.3.10 | Apache-2.0, opened, with a third-party `NOTICES` file to carry | DEPEND. Last published 2024-10-22, still a dev version |
| [snyk-agent-scan](https://pypi.org/project/snyk-agent-scan/) 0.7.5 | Apache-2.0, opened | A maintainer's tool only. May send data to a service; not checked |
| [Cedar](https://www.npmjs.com/package/@cedar-policy/cedar-wasm) 4.16.0 | Apache-2.0, [opened in the repository](https://github.com/cedar-policy/cedar/blob/main/LICENSE) | INSPIRE. Seven classes do not need a policy language |

## 7. Where the reference roadmap is wrong

| It says | The evidence |
|---|---|
| dcc-mcp-core is the unified router | Good parts, but one author, 68 releases in six months, breaking minor versions and weak defaults. Use pieces |
| Bridges over stdio, HTTP or SSE | SSE is deprecated. Roots, a usual way to scope folders, is too |
| `mcp-for-blender` is a free choice | It is the same project as `blender-mcp`, renamed. [mcp-for-blender](https://pypi.org/project/mcp-for-blender/) is **GPL-3.0-or-later from 2.4.0** (2026-11-29). Its own `LICENSE-MIT` file keeps 2.3.4 and earlier under MIT. `blender-mcp` 2.0.0 is now only a wrapper that installs the GPL package. Current versions: a separate process at most, never copied. The MIT ones may be ported, but they are built around `execute_blender_code`, so there is little to want |
| Unity through `CoplayDev/unity-mcp` and `funplay-unity-mcp` | Unity's terms since 2026 allow agents only through routes Unity designates, and name the Unity CLI (4.1) |
| Maya through `commandPort` | An unauthenticated code socket. Autodesk now ships its own server with a token |
| Confirm deletes and overwrites | Not enough. Code execution, script writes, package installs and network calls matter more |
| Snapshot before a run, writes limited to the project | Right, and kept. But `execute_python` ignores a "project folder" rule. The jail holds only when raw code is off |
| (silent) | DNS rebinding, tool poisoning, injection through assets, malicious scene files, sandboxing |

## 8. What this means for the roadmap

1. **Make the broker the first game subphase**, before any editor adapter. Types, effect classes, path jail, capabilities, snapshots and audit are proven against a **fake** adapter first.
2. **Write the supervisor ourselves** on SDK v2, with `versionNegotiation` set to `auto`. Keep an `EditorAdapter` interface so a bridge can be swapped. Bridges die; two gateways just did.
3. **Order of adapters by safety:** Blender headless in a sandbox; Unity through the user's own Unity CLI with a bounded command list; Unreal through Epic's own server with an allowlist that leaves out Python and shell; Maya last, through our own small plug-in, with Autodesk's server as an optional read-only path. Each typed command for Blender and Maya is a script **we** ship and hash. The model supplies only its arguments.
4. **Raw code is off in every phase.** If the owner wants expert mode, it is a late, separate subphase with its own switch per project.
5. **Port from dcc-mcp, with credit** in `NOTICE` and `docs/carve-manifest.md`: the Unity write rules, the metadata shape, the deferred queue. Do not run its gateway, and do not port its Unity bridge.
6. **Extend the injection corpus** (`src/lib/redteam/`) with new surfaces: object name, custom property, editor log, compile error, wiki page, decompiled string. No new surface ships without a case.
7. **Separate reading from acting.** A turn that read decompiled or downloaded text may only produce a proposal. A later turn acts on the approved, typed plan.
8. **Import quarantine** is its own subphase: type check, validator, sandboxed parse, auto-run off, then the author's approval.
9. **Sandbox as an interface with a self-test.** macOS and Linux first. On Windows, ship it as "limited protection" and say so.
10. **Every phase's hardening subphase repeats one list:** a page on another origin cannot call us; a rebinding `Host` is refused; a symlink or junction out of the project is refused; a changed tool list disables the adapter; a killed editor loses no work; an empty allowlist blocks everything; an approval cannot be reused.
11. **Prove the sandbox can reach the editor, or drop that promise**, on all three systems, before any phase depends on a sandboxed bridge.
12. **Do not depend on the dcc-mcp gateway**: decision 2 covers its job.

## 9. Could not verify

- How dcc-mcp's gateway behaves in practice. It was read, not run.
- Which Maya builds contain the fixed FBX SDK. Autodesk's pages returned 403.
- Epic's server under load and its protocol revision. Its page lists an `initialize` message, which points to a revision before 2026-07-28. That is an inference.
- What Epic's "Console" toolset can run. The raw Python and shell tools are known only from a third-party catalogue.
- Whether Unity would treat our own command package as authorised under clause 17.2(gg). A question for a lawyer.
- Whether any GUI editor runs inside sandbox-runtime or MXC. No source found; assumed not.
- The fixed version of the SOCKS5 bypass in sandbox-runtime. Sources disagree.
- What Apple's change means for custom profiles. A mailing-list post quotes the `sandbox_init(3)` manual: certain profiles "must not be used when building against macOS SDK >= 27.0", and processes using them "will be killed" ([OpenSSH list](https://lists.mindrot.org/pipermail/openssh-unix-dev/2026-August/042691.html)). The quote may cover only Apple's built-in profiles. Not checked with Apple. Test sandbox-runtime on the newest macOS early.
- Pages that returned 403 on the second check: the Blender manual, Autodesk's advisory, the blender.org MCP page, SecurityWeek and npm's website (the npm registry itself was read).
- Local-network prompts in Firefox and Safari.
- Star counts and dates are as shown on the day. GitHub release pages did not always show a year.

## Verification

Second reading, 2026-12-28. Every licence file behind a PORT or DEPEND was opened again, the registry versions and dates were read again, and the OSV or CVE records were fetched for each vulnerability cited. Source packages were read, never run.

**Confirmed:** all dcc-mcp versions, dates, MIT licences and version pins; its gateway's default of no authentication and the quoted sentence; the Unity adapter's write rules; both archive dates; the MCP revision, its deprecations and every quoted clause; SDK 2.6.0 and the 2.3.0 floor; the DNS rebinding CVEs; the `commandPort` text; Epic's transport and authentication facts; sandbox-runtime's defaults; CVE-2025-66479. In this repository: `src/lib/export/sandbox.ts`, `src/lib/redteam/`, `src/lib/ai/guard/` and Zod `^4.6.7` exist as described. No MCP package is in `package.json` yet.

**Changed:**

| Was | Now |
|---|---|
| Only Epic's vendor server named; Unity "not researched" | New section 4.1: the Unity CLI, Autodesk's Maya server and Blender Lab's server, and Unity's clause on agents |
| Epic's quote "has no authentication layer"; raw code unknown | The page's own words; Python and shell tools recorded in a third-party catalogue |
| Bridge servers go in a sandbox | Kept, with the loopback problem stated. It fails by default on every platform |
| "Two papers show working attacks" | One shows an attack; the other studies detection |
| The older `blender-mcp` is MIT | Same project, renamed. MIT up to 2.3.4, GPL from 2.4.0; the old name is now a wrapper |
| agentgateway: no Windows build seen | It has one |
| MXC needs Windows 11 24H2 (from the 0.8.0 README) | 1.3.0 names no minimum build |
| `@1mcp/agent` dated 25 December | 24 December |
| `mcp-remote`: only "no fixed version" | Advisories stop at 0.1.38; the current version is 0.20.0 |
| `Origin` rule linked to the transports overview | Linked to the Streamable HTTP page, which holds it |
| Snapshot before every change | Added: a file snapshot misses unsaved work in the open editor |
| Nine licences read only as labels | All opened |

**The main advice stands:** no gateway, our own supervisor, typed commands first, raw code off, Maya last. The largest correction is that "swap in any bridge" is not true for Unity. Unity's terms, not our taste, pick that bridge.
