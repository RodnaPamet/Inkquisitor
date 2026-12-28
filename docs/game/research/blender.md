# Blender: how to drive it, what to take, and what it costs in licence and risk

*Researched 2026-12-28. A dated record, not maintained.*

## In short

- Drive Blender as a **separate process**, headless first, with **our own small GPL runner and a closed list of typed commands**. Do not build on an existing MCP server.
- The reference roadmap's main pick, `ahujasid/mcp-for-blender`, is `blender-mcp` renamed. It **changed from MIT to GPL-3.0-or-later** around version 2.4.0 (2026-11-29). Its current code is not portable. It also executes arbitrary Python over an open socket and has four public CVE records on its old name.
- The roadmap's headless pick, `open201miles/blender-use-mcp`, exists. It is a **2-star alpha**. It does **not** check non-manifold geometry, which the roadmap says it does. Its transform, pivot and four-view checks are MIT and worth porting.
- **The best source to port from is `djeada/blender-mcp-server` (MIT).** It holds reviewed `bpy` scripts for LODs, collision, UVs, baking, game-readiness checks (topology included) and engine export. The first version of this report missed them. Take the scripts, not the server: its recipes need its "allow Python" setting. Its CI stops at Blender 5.0, so each script must be proved on 5.2.
- There is an **official Blender Lab MCP server**. It is GPL, needs Blender 5.1 or newer, and its own page warns that it runs generated code with no guards. Offer it as a power-user option at most.
- Current stable is **Blender 5.3** (5.3.1 on PyPI). The version to build on is **Blender 5.2 LTS** (5.2.6), supported until July 2028.
- The Blender FAQ describes our intended split as safe: a product outside Blender, with no Blender code or API calls, that writes data and launches Blender to read it, may have any licence. The scripts that import `bpy` must be GPL when shared.

How this was read: web pages, LICENSE files and source files at tag `v5.3.0`. **Nothing was run.** An attempt to download the `blender-mcp` package archive was blocked by the session's permission policy, so no package archive was read. blender.org and docs.blender.org refused page fetches (HTTP 403), so facts from them come from search extracts or from the raw files on projects.blender.org. Fetched pages are read through a summariser, so re-read the original before quoting any licence text in a contract.

## 1. Blender versions at the end of 2026

| Line | Latest seen | Released | Python | Support | Source |
|---|---|---|---|---|---|
| 5.3 (stable, not LTS) | 5.3.1 (2026-12-08) | 2026-11-10 | 3.13 | until the next release | [5.3 notes](https://projects.blender.org/blender/blender-developer-docs/raw/branch/main/docs/release_notes/5.3/index.md), [PyPI](https://pypi.org/project/bpy/) |
| **5.2 LTS** | **5.2.6 (2026-12-15)** | 2026-07-14 | 3.13 | **until July 2028** | [5.2 page](https://www.blender.org/download/releases/5-2/), [PyPI JSON](https://pypi.org/pypi/bpy/5.2.6/json) |
| 4.5 LTS | 4.5.18 (2026-12-15) | 2025-07-15 | 3.11 | until July 2027 | [release index](https://developer.blender.org/docs/release_notes/), [PyPI JSON](https://pypi.org/pypi/bpy/4.5.18/json) |

The "latest seen" column is the version of the `bpy` wheel. We assume the desktop build has the same number.

**Platform gap.** Blender 5.0 removed Intel Mac support ([5.0 notes](https://projects.blender.org/blender/blender-developer-docs/raw/branch/main/docs/release_notes/5.0/index.md)). An Intel Mac user stays on 4.5 LTS.

### Python API breakages that hit our commands

| Version | Change | What it breaks |
|---|---|---|
| 5.0 | New C++ FBX importer is the default. Use `bpy.ops.wm.fbx_import`; `import_scene.fbx` is legacy ([I/O notes](https://projects.blender.org/blender/blender-developer-docs/raw/branch/main/docs/release_notes/5.0/pipeline_io.md)) | Older import scripts |
| 5.0 | Collada import and export removed (same) | Any `.dae` path |
| 5.0 | Old Action API removed: `action.fcurves`, `action.groups`, `action.id_root` ([API notes](https://projects.blender.org/blender/blender-developer-docs/raw/branch/main/docs/release_notes/5.0/python_api.md)) | Most animation snippets on the web |
| 5.0 | EEVEE's engine id is `BLENDER_EEVEE` again, not `BLENDER_EEVEE_NEXT` (same) | Render scripts written for 4.2 to 4.5 |
| 5.0 | `scene.node_tree` removed; `use_nodes` always true; `media_type` must be set before `file_format` (same) | Compositor and output setup |
| 5.0 | USD options renamed; `export_textures` replaced by `export_textures_mode` (same) | USD export |
| 5.1 | Python moved to 3.13 ([5.1 notes](https://projects.blender.org/blender/blender-developer-docs/raw/branch/main/docs/release_notes/5.1/python_api.md)) | Compiled wheels built for 3.11 |
| 5.2 | Geometry Nodes modifier inputs are reached through `modifier.properties.inputs`; Compare and Random Value socket identifiers changed ([5.2 notes](https://projects.blender.org/blender/blender-developer-docs/raw/branch/main/docs/release_notes/5.2/python_api.md)) | Setting node-group parameters from a script |
| 5.3 | Vulkan is the default GPU backend on Linux and Windows (not ARM); `--gpu-backend opengl` goes back ([5.3 EEVEE notes](https://projects.blender.org/blender/blender-developer-docs/raw/branch/main/docs/release_notes/5.3/eevee.md)) | Workbench and EEVEE sheets; a possible difference between 5.2 and 5.3 |
| 5.3 | `PropertyGroup.name` default is read-only; `bpy.data.all_ids` order not guaranteed ([5.3 compatibility](https://projects.blender.org/blender/blender-developer-docs/raw/branch/main/docs/release_notes/5.3/index.md), [5.3 API](https://projects.blender.org/blender/blender-developer-docs/raw/branch/main/docs/release_notes/5.3/python_api.md)) | Small |

Model-written `bpy` code will often target the wrong version, because most public examples predate 5.0. This is a second reason for typed commands.

## 2. The two repos the reference roadmap names

| Claim in the roadmap | What we found |
|---|---|
| `ahujasid/mcp-for-blender` for live work | Exists. It is `blender-mcp` renamed; the old URL shows the new name ([repo](https://github.com/ahujasid/mcp-for-blender)). 42.2k stars. Version 2.7.0, 2026-12-21 ([PyPI](https://pypi.org/project/mcp-for-blender/)) |
| (implied: free to embed) | **GPL-3.0-or-later now.** The README says since 2.4.0, with 2.3.4 and earlier staying MIT. PyPI disagrees by one release: 2.4.0 is still labelled MIT there, and 2.4.1 (2026-12-01) is the first labelled GPL. Treat 2.4.0 as GPL. The LICENSE file on `main` is GPL-3 ([LICENSE](https://github.com/ahujasid/mcp-for-blender/blob/main/LICENSE)) |
| No outbound traffic | False for this tool. It sends a "minimal anonymous usage record" **by default**. Content collection is opt-in and may be used "to train AI models". `DISABLE_TELEMETRY=true` turns all of it off ([README](https://github.com/ahujasid/mcp-for-blender/blob/main/README.md)). It also makes a daily update check |
| `open201miles/blender-use-mcp` for headless QA | Exists. 2 stars, 0 forks. npm name `ellmos-blender-use-mcp`, `0.1.0-alpha.10`. MIT, file opened ([repo](https://github.com/open201miles/blender-use-mcp), [LICENSE](https://github.com/open201miles/blender-use-mcp/blob/main/LICENSE)). Copyright Lukas Geiger. The npm link `ellmos-ai/ellmos-blender-use-mcp` leads to this same repo. It also has a `blender_run_script` tool that runs any Python file |
| It "detects non-manifold geometry" | **No.** It checks rotation and scale residue, pivot, floating parts, height and stray empties, and renders four views ([script](https://github.com/open201miles/blender-use-mcp/blob/main/scripts/verify_asset_visual.py)). It imports with the **legacy** `import_scene.fbx`, so a port must switch to `wm.fbx_import`. djeada's `game_readiness.py` does have topology checks |

`mcp-for-blender` also wires in many outside services: Poly Haven, Sketchfab, Poly Pizza, Meshy, Tripo, Hyper3D Rodin, Hunyuan3D, World Labs, fal.ai and RenderBoy, plus a paid Premium tier. Each has its own terms for generated or downloaded assets. None belongs in our default path. The Tencent Hunyuan licence needs its own check for EU use (another track).

## 3. All candidates

| Repo | Licence (file opened?) | Latest | Notes | Class |
|---|---|---|---|---|
| [Blender](https://projects.blender.org/blender/blender) | GPL as a whole ([COPYING](https://github.com/blender/blender/blob/v5.3.0/COPYING)): yes | 5.3.1 / 5.2.6 LTS | The user's own install, launched by us | PROCESS |
| [Blender Lab `blender_mcp`](https://projects.blender.org/lab/blender_mcp) (official) | GPL-3 ([LICENSE](https://projects.blender.org/lab/blender_mcp/raw/branch/main/LICENSE)): yes | v1.0.3, 2026-09-11 (third-party report) | 26 tools, two of them run arbitrary code. Needs 5.1+ | PROCESS (optional) |
| [ahujasid/mcp-for-blender](https://github.com/ahujasid/mcp-for-blender) | GPL-3.0-or-later: yes | 2.7.0, 2026-12-21 | 42.2k stars. See section 2 | AVOID |
| [open201miles/blender-use-mcp](https://github.com/open201miles/blender-use-mcp) | MIT: yes | alpha.10; npm record 2026-11-01 | Port the checks, not the server | PORT |
| [djeada/blender-mcp-server](https://github.com/djeada/blender-mcp-server) | MIT: yes ([LICENSE](https://github.com/djeada/blender-mcp-server/blob/main/LICENSE)) | 0.5.0, 2026-12-22 | 46 stars. **Best source found.** Policy file, token on each request, headless mode, and about 90 reviewed `bpy` scripts in `examples/library/`. CI: Blender 3.6, 4.5.3, 5.0.0. See below | PORT (scripts and policy ideas) |
| [EL4CTEO/rust-blender-mcp](https://github.com/EL4CTEO/rust-blender-mcp) | Apache-2.0: yes, but the copyright line is an unfilled template | 0.7.0, 2026-12-23 | 1.8k stars. 21 typed tools, `--exec off`, `--read-only`. Loads a **native bridge inside Blender**, downloaded by hash | INSPIRE |
| [dcc-mcp/dcc-mcp-blender](https://github.com/dcc-mcp/dcc-mcp-blender) | MIT: yes; its extension zip is GPL-3.0-or-later | 0.2.35, 2026-12-26 | 99 stars. 200+ tools. HTTP on 127.0.0.1:9765, no authentication described. **`execute_python` is on by default**; `DCC_MCP_BLENDER_DISABLE_EXECUTE_PYTHON` turns it off. CI: 4.5.13 and 5.2.1 | INSPIRE |
| [sandraschi/blender-mcp](https://github.com/sandraschi/blender-mcp) | MIT: yes | not shown | 83 stars. Headless by default. README says 48+ tools | INSPIRE |
| [HKUDS/CLI-Anything](https://github.com/HKUDS/CLI-Anything) | Apache-2.0: yes | not checked | Generates command-line harnesses, one for Blender | INSPIRE |
| [glTF-Blender-IO](https://github.com/KhronosGroup/glTF-Blender-IO) | Apache-2.0: yes | 5.3.43 inside Blender 5.3.0 | Already in Blender | PROCESS |
| [glTF-Transform](https://github.com/donmccurdy/glTF-Transform) | MIT: yes | 4.5.1, 2026-09-28 | GLB checks and budgets in our own process, no Blender | DEPEND |
| [glTF-Validator](https://github.com/KhronosGroup/glTF-Validator) | Apache-2.0: yes | npm `2.0.0-dev.3.10`, npm record 2024-10-22 | Official format check. Slow-moving, still a dev tag | DEPEND |
| [meshoptimizer / gltfpack](https://github.com/zeux/meshoptimizer) | MIT: yes | 1.3.0, 2026-09-25 | LODs and packing without Blender | DEPEND |
| [CoACD](https://github.com/SarahWeiii/CoACD) | MIT: yes | 1.0.14, 2026-08-28 | Convex decomposition for collision. Wheels: Windows x64, Linux x64/arm64, macOS arm64; none for Intel Mac or Windows arm64. **No official JavaScript build** (npm has a small third-party WASM wrapper, `@autarkis/chitin-lite` 0.1.2, not reviewed): it needs a Python (ours, or Blender's own) or its command-line program built by us. Licences of what it links (OpenVDB, TBB) UNVERIFIED | DEPEND (after a hull-only version) |
| [trimesh](https://pypi.org/project/trimesh/) | MIT: yes ([LICENSE](https://github.com/mikedh/trimesh/blob/main/LICENSE.md)) | 5.2.6, 2026-12-21 | Second-opinion mesh checks. Python only | DEPEND (later) |
| [fake-bpy-module](https://github.com/nutti/fake-bpy-module) | MIT: yes | [`fake-bpy-module-5.2`](https://pypi.org/project/fake-bpy-module-5.2/) 20260730 | Type stubs for `bpy`, one package per Blender version. Catches removed API names in CI without Blender | DEPEND (dev only) |
| [bpy on PyPI](https://pypi.org/project/bpy/) | GPL-3.0 (PyPI metadata) | 5.3.1, 5.2.6, 4.5.18 | For our CI only. See section 6 | PROCESS |
| [pymeshlab](https://pypi.org/project/pymeshlab/) | GPL-3 (PyPI metadata) | 2025.7.post1 | No gain over Blender | AVOID |

npm also lists many small Blender MCP packages from late 2026. None is established. Beware names: the PyPI and npm packages called `blender-mcp` are not the official Blender server.

### What `djeada/blender-mcp-server` already has

All are plain scripts that read an `args` dictionary and answer a result. The repo LICENSE is MIT (Copyright 2026 Adam Djellouli) and the add-on manifest says MIT. The scripts we opened carry no licence line of their own.

| Script in `examples/library/` | What it does |
|---|---|
| `game_readiness.py` | Read-only checks against a profile: triangles, loose parts, zero-area faces, open or non-manifold edges, n-gons, UVs, transforms, naming, LODs, rig. No helper files. Uses `bmesh` |
| `generate_lods.py` | Up to five LODs by collapse decimation, with the distance each one drifts from the source |
| `collision_proxy.py` | Box, sphere, capsule, convex and simplified colliders, each measured |
| `uv_unwrap.py`, `uv_inspect.py` | Unwrap; islands, overlap, stretch, texel density |
| `bake_maps.py` | Normal, AO, base colour, roughness, with Cycles on the CPU |
| `game_export.py` | GLB for Godot (its docs say tested in Godot); FBX for Unity and Unreal, **"not verified"** in either engine |
| `level_layout.py` | Dungeon or village as JSON, built from kit pieces, with a walk check |
| `review_sheet.py`, `rig_inspect.py`, `rig_pose_test.py` | Seen by name only |

Sources: [folder](https://github.com/djeada/blender-mcp-server/tree/main/examples/library), [game readiness](https://github.com/djeada/blender-mcp-server/blob/main/docs/game-readiness.md), [texturing](https://github.com/djeada/blender-mcp-server/blob/main/docs/texturing-recipes.md), [compatibility](https://github.com/djeada/blender-mcp-server/blob/main/docs/compatibility.md).

Port into the GPL runner, one script a command, with the MIT notice kept and a row in the carve manifest. The project is young (0.1.0 in February 2026, one author), so pin a commit and do not depend on the package.

### The official Blender Lab server

- Two parts: an add-on inside Blender and a stdio MCP server, joined by a TCP socket ([readme](https://projects.blender.org/lab/blender_mcp/raw/branch/main/readme.md)).
- Tools read the scene, search the API docs and manual, take screenshots, render, and run code. The `_for_cli` tools start a background Blender ([tool list](https://projects.blender.org/lab/blender_mcp/raw/branch/main/readme_tools.rst)). There are **no asset-pipeline tools**: no typed export, LOD, UV or bake.
- Its page says it "will execute LLM generated code in Blender without any guards in place to protect your data" ([page](https://www.blender.org/lab/mcp-server/), search extract).
- Its `weak_sandbox.py` says of itself "this isn't really a sandbox". It blocks `sys.exit()` and four operators ([file](https://projects.blender.org/lab/blender_mcp/raw/branch/main/addon/blender_mcp_addon/weak_sandbox.py)).
- The bridge has no password, by a third-party integration page ([Hermes](https://hermesagent.com/marketplace/blender)). It uses port 9876, the **same default port as `mcp-for-blender`**, with a different protocol. We must never use that port.
- It is listed as a Claude connector since April 2026 ([listing](https://claude.com/connectors/blender)).

## 4. Security

### What is wrong with "execute code" servers

Blender's own manual says "Python does not restrict what a script can do" ([manual](https://projects.blender.org/blender/blender-manual/raw/branch/main/manual/advanced/scripting/security.rst)). Code in Blender has the user's full rights: files, network, processes, saved keys. Text in a bible entry, a file name or a downloaded asset can steer a model. With an execute tool, that text becomes code.

Public records against `blender-mcp`:

| Record | Problem | State |
|---|---|---|
| [CVE-2026-10688](https://osv.dev/vulnerability/CVE-2026-10688) | Code injection through `execute_blender_code` | No fix recorded; it is the tool's purpose |
| [CVE-2026-10662](https://osv.dev/vulnerability/CVE-2026-10662) | Server-side request through a ZIP URL | **Fix is in a fork.** The upstream pull request (#205) was closed unmerged. Upstream state UNVERIFIED |
| [CVE-2026-66004](https://osv.dev/vulnerability/CVE-2026-66004) | Path traversal in the Poly Haven download; writes any file | Fixed in `30a3308` |
| [CVE-2026-10661](https://osv.dev/vulnerability/CVE-2026-10661) | Injection through `input_image_url`; the same pull request calls it an arbitrary file read | Same as above |

Three of these are in the **outside asset service** code, not the execute tool. Outside asset services are their own attack surface.

`BLENDER_MCP_SAFE_MODE=1` checks scripts before running. It is off by default. The project has no documented way to remove the execute tool. A source-code filter on Python is a speed bump, not a boundary.

### What restriction is really possible

1. **No code crosses the wire.** The app sends a command name and typed values. The runner holds a fixed table from name to function. An unknown name or key is refused. This is the only strong control.
2. **Never turn a string into a name.** No free operator name, property path, node type, driver expression or format template. Blender drivers are Python expressions, so a "set driver" command is an execute command.
3. **Paths.** The app gives a job folder. The runner resolves links, then refuses any path outside it. Copy inputs in, publish outputs after checks. djeada's policy does this well: output roots, script roots, links resolved first, a staging folder ([policy](https://github.com/djeada/blender-mcp-server/blob/main/docs/policy.md)).
4. **Budgets.** Time, memory, render pixels, frames, queue length. Kill the whole process tree on a breach.
5. **Launch flags** ([manual](https://projects.blender.org/blender/blender-manual/raw/branch/main/manual/advanced/command_line/arguments.rst)): `--background`, `--factory-startup`, `--disable-autoexec`, `--offline-mode`, `--python-exit-code`. Set the exit code **before** `--python`; the default is not to fail on a script error.
6. **An operating system boundary**, when we can. `--offline-mode` is not a firewall: add-ons are asked to check `bpy.app.online_access` ([extensions guide](https://projects.blender.org/blender/blender-manual/raw/branch/main/manual/advanced/extensions/getting_started.rst)), and Python can still open a socket. `--factory-startup` does skip the user's own startup scripts, but Blender also reads `BLENDER_*` environment variables, so start it with a cleaned environment. Inkquisitor already has a bubblewrap policy for Linux (`src/lib/export/sandbox.ts`), but **it cannot be reused as it stands**: its tools answer over a pipe, their directory is a private tmpfs, and nothing written there is read back. A Blender job must write files we keep, so it needs a writable bound job folder, GPU devices for Workbench, and larger caps. Windows and macOS need their own answer.

Treat every imported file as hostile too. Importers parse complex binary formats. One process per file limits the damage.

## 5. GPL: four questions

*Engineering reading, not legal advice. Counsel should confirm.*

| Case | Answer | Basis |
|---|---|---|
| A Blender **add-on we ship** | GPL, or a GPL-compatible licence (`djeada` ships its add-on as MIT). For the Blender Extensions platform, exactly **GPL-3.0-or-later**, and bundled assets must be CC0 | [Extension licences](https://projects.blender.org/blender/blender-manual/raw/branch/main/manual/advanced/extensions/licenses.rst) |
| **`bpy` scripts we ship** | GPL. Blender's FAQ says shared scripts that use the Blender Python API must be GPL; its licence page says "GPL-compliant". This is the Foundation's reading and is not settled in court. Selling is allowed. GPL-3.0-or-later is the safe choice | [FAQ](https://www.blender.org/support/faq/) (search extract) |
| **`bpy` scripts a model writes** on the user's machine | No duty while private. When the user shares one, the FAQ's rule applies. Say so in the UI. We propose no such feature in version 1 | same |
| **A separate process** over files, stdio or a socket | Our app can stay BUSL. The FAQ allows any licence for a product that runs outside Blender, uses none of its code or API, produces data for it, and executes it. The FSF warns that exchanging "complex internal data structures" can still join two programs | [FAQ](https://www.blender.org/support/faq/), [FSF FAQ](https://www.gnu.org/licenses/gpl-faq.html) (search extracts) |
| **Bundling Blender** in our installer | Legal side by side as separate programs, but we become a distributor: GPL text, exact matching source, every security update, and the download size. No benefit | [FSF FAQ on aggregation](https://www.gnu.org/licenses/old-licenses/gpl-2.0-faq.en.html) |
| **`import bpy` inside our app or worker** | **Never.** It joins our program to GPL code. BUSL-1.1 is not GPL-compatible | PyPI: GPL-3.0 |
| **Models, renders and .blend files** | Free to use as the user likes | [Blender licence page](https://www.blender.org/about/license/) (search extract) |

House rules that follow:

- `import bpy` appears in one folder only. That folder has its own GPL-3.0-or-later `LICENSE` and is a separate download or a clearly separate component.
- Nothing under BUSL is copied into it. Inflect may license its own code twice, but outside contributions may not be.
- Put the command schema under a permissive licence so both sides can use it. Keep it plain JSON.
- A test fails when `bpy`, `bmesh` or `mathutils` is imported anywhere else.
- MIT and Apache-2.0 code may go into the GPL runner. GPL code may not come out into the app.

## 6. `bpy` as a pip package, or the Blender program?

| | Blender program | `bpy` wheel |
|---|---|---|
| Python | its own | exactly 3.13 for 5.x, exactly 3.11 for 4.5 |
| Size | user's own install | 5.2.6 wheels are about 210 to 402 MB |
| Platforms | per Blender | 5.2.6: Windows x64/arm64, Linux x64, macOS arm64. 4.5.18 adds macOS x64 |
| Crash log | yes | none written |
| Cancelling | normal signals | Control-C cannot cancel a render |
| Source | [arguments](https://projects.blender.org/blender/blender-manual/raw/branch/main/manual/advanced/command_line/arguments.rst) | [module docs](https://github.com/blender/blender/blob/v5.3.0/doc/python_api/rst/info_advanced_blender_as_bpy.rst), [PyPI](https://pypi.org/project/bpy/) |

Use the **program** in the product: the user has it, can open our output in it, and carries its licence. Use the **wheel in CI**, pinned to `bpy==5.2.6`, to test the runner's commands. **The wheel does not test the launch**: flags, exit codes, crash handling and process killing belong to the program. So CI also needs a job that runs the real 5.2 LTS binary. Note that PyPI drops versions outside the LTS window; older ones move to `download.blender.org/pypi`.

## 7. Technical-art operations, headless

"Verified" means we read the operator in Blender source at `v5.3.0`. "Known" means general knowledge, not checked here. **No operation was run. The first build session must prove each one on 5.2 LTS.**

Every check below is made on a **fresh re-import in a new process**, never on the scene that wrote the file.

| Operation | How | Trust | Check after |
|---|---|---|---|
| glTF export | `export_scene.gltf`, GLB, +Y up on by default. Verified | High | glTF-Validator has no errors; bounds, triangle, material and clip counts match |
| FBX export | `export_scene.fbx`, a Python add-on. Verified: default forward -Z, up Y, `add_leaf_bones` **on**, `use_tspace` off, smoothing "Normals Only" | Medium. The source of most scale and axis faults | Re-import with `wm.fbx_import`; bounds within 0.1 %; bone names exact; then the real engine import |
| USD export | `wm.usd_export`. Verified: axis conversion **off**, unit is metres | Medium | Read `upAxis`, `metersPerUnit`; compare bounds |
| OBJ | `wm.obj_export`, `wm.obj_import`. Verified: forward -Z, up Y | High, static only | Counts and bounds |
| Import FBX, glTF, USD, OBJ | `wm.fbx_import`, `import_scene.gltf`, `wm.usd_import`, `wm.obj_import`. Verified | Medium: file quality varies | Record what arrived before changing it |
| Scale and axis | Apply rotation and scale, set units, set origin | High for static meshes. **Risky for rigged or animated** ones | Rotation and scale residue near zero; height in the asset's stated range |
| Decimate, LODs | Decimate modifier. Ratio counts triangles, so triangulate first ([manual](https://projects.blender.org/blender/blender-manual/raw/branch/main/manual/modeling/modifiers/generate/decimate.rst)) | High for props. Medium for skinned faces and hands | Each LOD under budget; bounds shift small; UVs and materials kept; silhouette difference per view |
| Voxel remesh | `object.voxel_remesh`. Verified. Settings live on the mesh, not the operator. No Multires, not in Edit Mode | High, but destroys UVs and hard edges | Not empty; closed; triangle ceiling |
| QuadriFlow | `object.quadriflow_remesh`, default 4,000 faces. Verified. Blocks when called from a script. **Refuses** a non-manifold mesh, flipped faces, loose edges and zero-length edges | Medium. Can fail; needs a time limit | Look at the operator's result, not only the exit code; quad share; distance from source |
| UV unwrap | `uv.smart_project`, default 66 degrees; `uv.unwrap`. Verified. Need Edit Mode and selected faces | High for props and lightmaps. Low for hero characters | UVs exist, inside 0 to 1, overlap area, stretch, island margin in pixels |
| Bake | `object.bake`. Refused by any render engine without bake support; use Cycles ([manual](https://projects.blender.org/blender/blender-manual/raw/branch/main/manual/render/cycles/baking.rst)). djeada's docs say EEVEE cannot bake. Needs a UV map and an active image node. Default margin 16 px | Medium. Cage errors are common | Image not blank; no ray-miss colour; normal map in range; a render compare |
| Rigify | `pose.rigify_generate`. Verified: runs only on a metarig | Low as "auto-rig". Generation is scriptable; **fitting the metarig is the hard part** | Every vertex weighted; at most 4 or 8 weights; deform bones match a named skeleton; test poses |
| Materials | Principled BSDF with image maps only | High within that limit. Node effects do not export | Each map exists, right colour space, power-of-two size |
| Collision | Hull with `bmesh` (known), or CoACD outside Blender | High | Closed and convex; hull count under budget. Unreal reads names: `UBX_`, `UCP_`, `USP_`, `UCX_` ([Epic](https://dev.epicgames.com/documentation/unreal-engine/fbx-static-mesh-pipeline-in-unreal-engine)) |
| Thumbnails, turntable, contact sheet | Workbench or Cycles, fixed cameras | High with a GPU. See below | Files exist, right size, subject fills the frame, not one flat colour |
| Geometry validation | `bmesh` counts (known) | High | Non-manifold and boundary edges, loose parts, zero-area faces, n-gons, flipped normals, duplicates, negative scale |
| Blockout from data | `bmesh` boxes, ramps and stairs, with named collections and custom properties | High. **Best first feature**: pure data in, no art judgement | Every named place is present once; sizes match; doors pass the player capsule; JSON round trip |

**Automatic retopology, UVs and rigging of characters is not production quality.** The reference roadmap promises it in one line. Plan it as "a draft for an artist", with props first.

**Non-manifold is a warning, not always a fault.** A cape, a leaf card or a flag is open on purpose. The asset's own type sets the rule.

### Rendering without a screen

- EEVEE is GPU-only, and "Headless rendering is not supported on headless Windows systems" ([manual](https://projects.blender.org/blender/blender-manual/raw/branch/main/manual/render/eevee/limitations/limitations.rst)).
- Linux gained a headless OpenGL path in a Blender commit ([commit](https://projects.blender.org/blender/blender/commit/3195a381200), search extract). It is from August 2022 and is for OpenGL (EGL). Vulkan has been the default since 5.3; its headless behaviour is UNVERIFIED. Test `--gpu-backend opengl` too.
- On a user's desktop, a signed-in session with a GPU is the normal case and should work. Services and CI are the problem.
- So: Workbench first, **Cycles on the CPU at low samples as the fallback**. Record which engine drew each sheet. Never compare images from different engines.

## 8. Design options

| | A. Our runner and typed commands | B. An existing server behind a policy layer | C. The official server as is |
|---|---|---|---|
| Code from a model | none | must be blocked in someone else's code | yes |
| Licence | ours to set, GPL runner | GPL or MIT, changes under us (it just did) | GPL |
| Fit to game assets | exact | djeada: close. LOD, UV, bake, collision and export exist as recipes, but only with Python allowed | none |
| Work | medium | small now, steady later | almost none |
| Breaks when | Blender changes | Blender or the project changes | same |

**Take A, filled with djeada's scripts.** Port its scripts and policy ideas, and the transform, pivot and floating-part checks of `blender-use-mcp`. The runner's table then calls our own fixed copies, so no code crosses the wire. Offer C later as an advanced, off-by-default link for people who want free chat with Blender. In that mode, our app must not send bible text on its own.

### Shape

```
Inkquisitor (BUSL)                      | Blender process (GPL-3.0-or-later runner)
asset plan -> typed command list        |
validate, budgets, author approves      |
write job.json + inputs to a job folder |
spawn blender, no shell  -------------> | read job.json, check version and schema
progress lines on stdout <------------- | run commands from a fixed table
read result.json         <------------- | write outputs, metrics, renders
second process: re-import and verify    |
publish to the project folder           |
```

Example launch, as an argument list and never through a shell:

```
blender --background --factory-startup --disable-autoexec --offline-mode
        --python-exit-code 3 --python runner.py -- --job <job folder>
```

Trust only `result.json` with its job id, plus exit code 0. A Blender operator can answer "cancelled" and leave exit code 0.

### Commands for version 1

`scene.describe`, `asset.import`, `asset.validate`, `transform.normalise`, `mesh.clean`, `mesh.lods`, `mesh.collision`, `uv.auto`, `material.assign_maps`, `export.gltf`, `export.fbx`, `render.sheet`, `blockout.build`.

Later: `texture.bake`, `mesh.remesh`, `rig.humanoid_draft`, `render.turntable`, `export.usd`.

Each command has: a version, a strict schema, a budget, a list of checks, and a statement of what it destroys. `mesh.remesh` destroys UVs, so it may not follow `uv.auto`.

### Live editing

Start with "Open in Blender" and "Send this back". A live add-on comes second. When it does:

- Blender **connects out** to our app; it opens no port. Use a local pipe or socket file, else loopback on a random port.
- A new secret for each session, on every message. Never port 9876.
- The same command table as headless. Work runs on Blender's main thread through a timer.
- Each command is one undo step. A command refuses when the user has changed the scene since the plan was made.
- The user's `.blend` is never overwritten. We write a copy.

## 9. What this means for the roadmap

1. **Strike `mcp-for-blender` as a dependency.** Record the licence change in the hazards list. Do not port from its old MIT versions either. PyPI does label 2.3.4 MIT with a LICENSE file, so it is allowed; but it is an execute-code bridge with the CVEs above, and it has nothing we need.
2. **Replace "connect blender-use-mcp" with "port its checks"**, and add **"port djeada's asset scripts"**, topology checks included. Both need rows in `docs/carve-manifest.md` and a NOTICE entry.
3. **First Blender subphase: find, probe, refuse.** Find installs, read the version, accept 5.2 LTS and 5.3, accept 4.5 LTS only if Intel Macs matter. Show a clear reason for any other version.
4. **Second: the GPL runner**, its own licence file, the import guard, the job folder and the result contract. CI runs the commands on `bpy==5.2.6` and the launch on the real program.
5. **Third: validate and render only.** It is read-only, useful at once, and becomes the gate for everything later.
6. **Fourth: blockout from the bible.** Settings, places and links become a grey level. It needs no generated art. djeada's `level_layout.py` is prior art for the building half (random dungeons and villages from JSON); driving it from a story bible is what we saw nowhere else.
7. **Then** normalise, LODs, collision, UVs, exports. Then bake. Then rigging drafts, last.
8. **Do budgets in our own process where we can.** glTF-Transform, glTF-Validator and meshoptimizer need no Blender. Make GLB the internal format. Export FBX only at the edge.
9. **Hardening subphase:** hostile `.blend`, FBX and GLB files; path escape through links; a planted instruction in a bible name and in a file name; a job over time, memory and disk; Blender killed mid-write; two jobs at once; every command against 5.2 and the newest stable; a test that no string reaches `exec`, `eval`, a driver or an operator lookup.
10. **Do not bundle Blender.** Link to the official download.
11. **Do not promise automatic characters.** Exit criteria should name a prop pack and a blockout. A rigged humanoid is a stretch goal with artist review.
12. **One Blender job at a time by default.** Unreal and Blender together can exhaust memory.

## 10. Questions for the owner

- May we publish the Blender runner as GPL-3.0-or-later in a separate folder or repository?
- Must Intel Macs work? If yes, we carry 4.5 LTS and Python 3.11 until July 2027.
- Is a free-chat "run any code" mode wanted at all, given the warnings?
- Which engine is first? It decides FBX or glTF, and the skeleton names.

## Could not verify

- Any operation's real behaviour. No Blender was run.
- The text on blender.org and docs.blender.org beyond search extracts. Re-read the [FAQ](https://www.blender.org/support/faq/) and [licence page](https://www.blender.org/about/license/) in a browser before relying on section 5.
- The current FSF FAQ page (HTTP 503). Quotes come from a search extract and the GPL-2.0 version of the FAQ.
- The official server's v1.0.3 date and licence suffix from its own release page. `pyproject.toml` on `main` says 1.0.2 and the add-on manifest says 1.0.0. The manifest does say GPL-3.0-or-later.
- The text of the LICENSE file in `mcp-for-blender` 2.3.4 and 2.4.0. PyPI lists a LICENSE file and the label MIT for both.
- Whether CVE-2026-10661 and CVE-2026-10662 were ever fixed upstream.
- Last-commit dates for most repos. GitHub pages did not show them. Star counts are as shown on 2026-12-28.
- Headless EEVEE and Workbench on Linux with Vulkan, on macOS without a signed-in user, and on Windows services.
- Whether the FBX exporter add-on is enabled under `--factory-startup`. The runner should check it at start.
- Whether `examples/library/` in djeada's repo was written in-house or adapted. Its README does not say. Read each script's origin before a port.
- Licences marked "PyPI metadata only". Open the file before adding the dependency.
- OS sandbox options for Blender on Windows and macOS.

## Verification

*Second pass, 2026-12-28, by a separate checker. Nothing was run. Pages were read through a summariser.*

**Opened again and confirmed:** LICENSE files of `mcp-for-blender` (GPL-3), `blender-use-mcp`, `djeada/blender-mcp-server`, CoACD, glTF-Transform, meshoptimizer, trimesh, fake-bpy-module (all MIT), glTF-Validator (Apache-2.0), Blender (GPL) and the Lab server (GPL-3; its manifest says GPL-3.0-or-later and 5.1.0 minimum). PyPI and npm versions, dates, wheel platforms and sizes. Blender release dates and LTS ends. The 5.0 to 5.3 API changes. FBX, USD, voxel, QuadriFlow, UV and bake defaults in the `v5.3.0` source. The launch flags. The Lab server's 26 tools and its "isn't really a sandbox" line. All four CVE records. Epic's collision name prefixes. `src/lib/export/sandbox.ts`.

**Corrected:**

1. "djeada has no LOD, bake or UV tool" was wrong. It has all three, plus collision, topology checks and engine export, as MIT scripts. This changes the main recommendation from "write our own" to "port, then prove on 5.2".
2. The licence change date: README and PyPI differ by one release.
3. CVE-2026-10662 and CVE-2026-10661: the fix sits in a fork, and the upstream pull request was closed unmerged. Three of four records concern outside asset services, not two.
4. The bubblewrap policy in this repository cannot be reused unchanged.
5. The `bpy` wheel in CI does not cover the launch contract.
6. `blender-use-mcp` uses the legacy FBX importer. A port must change it.
7. CoACD has no official JavaScript build, so "in our own process" is not true for it.
8. "The feature no other tool has" was too strong for blockout.
9. The cited manual page does not say baking is Cycles-only. The `PropertyGroup.name` change is on a different 5.3 page than the one cited.
10. Added: Vulkan default in 5.3, `execute_python` on by default in `dcc-mcp-blender`, `fake-bpy-module`.

**Not re-checked:** star counts and versions of the INSPIRE rows other than djeada's; the Hermes page; the blender.org FAQ in full (HTTP 403, search extracts agree with section 5).
