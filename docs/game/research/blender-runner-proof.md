# Blender runner proof: what the headless route does, and what to port
*Researched 2026-12-28, then checked by a second reader the same day (see Verification at the end). A dated record, not maintained.*

## In short

- **The route works.** Blender 5.2.6 LTS ran with no screen, no GPU and no network, inside bubblewrap, and did all 13 planned v1 commands. The runner that did it is about 360 lines of our own scratch code.
- **The candidate MIT scripts were read, not run.** The task asked to test them and also said never to run downloaded code. The attempt to run them was blocked by the session's permission check. We did not go around it. So "it works" below is about the *operations*, not about their files. See section 2.
- **The axis table is right, with two corrections and four traps** (section 3). Only a real Unity and a real Unreal import can close the last step.
- **The exit code cannot be trusted.** An operator can answer CANCELLED with exit 0. An export with nothing selected answers FINISHED, exits 0 and writes a valid empty file. Trust `result.json`, written last, plus the file hashes. **The scratch runner did not delete an old `result.json`, so a crashed second try would show the first try's success.** Every try needs a new, empty job folder.
- **Two GLB files of 436 and 416 bytes used up the machine's memory.** A memory cap is a v1 need, not hardening. With a cap both failed cleanly in under 5 seconds.
- **No GPU: use Cycles for the contact sheet.** Four 256 px views took 0.7 seconds. Workbench and EEVEE kill the whole process when `libEGL` is missing.
- **The LOD drift check, as measured here and in the candidate script, can pass a broken LOD** (section 6). It looks one way only.
- **Output can be repeated byte for byte** for GLB and PNG. FBX needs one setting (`PYTHONHASHSEED=0`) and a comparison that skips its time stamp.

## 1. What was run

| Item | Value | Source |
|---|---|---|
| Program | Blender 5.2.6 LTS (15 December 2026; 5.2 is supported until July 2028; 5.3.1 is newer but not LTS), Linux x64, 384,196,244 bytes, 1,198 MB unpacked, 29 s to unpack | [download folder](https://download.blender.org/release/Blender5.2/), SHA-256 checked: `cb46b4a3f2cb033e4a1813d024ca5b184bd8738194e5aca8e6d313cd8a4cde4e` |
| Wheel | `bpy` 5.2.6 for Python 3.13, 402,867,855 bytes, 969 MB with its packages | [PyPI](https://pypi.org/project/bpy/5.2.6/), SHA-256 checked: `8b84fe817b768d90c6065fdb89d6010807e50094b90d6ced3cb863b9567f7cbf` |
| Sandbox | bubblewrap 0.9.0, from this repository's `scripts/fetch-bubblewrap.sh` | [Ubuntu pool](https://archive.ubuntu.com/ubuntu/pool/main/b/bubblewrap/) |
| Readers | glTF-Transform 4.5.1; Khronos validator 2.0.0-dev.3.10; ufbx through a Python binding 0.0.13 | [npm](https://www.npmjs.com/package/@gltf-transform/core), [npm](https://www.npmjs.com/package/gltf-validator), [PyPI](https://pypi.org/project/ufbx/) |
| Machine | 4 cores, 15 GB memory, no GPU, Ubuntu 24.04 | this session |

The launch line. Order matters: `--python-exit-code` must stand **before** `--python`. After it, a Python error exits 0. Blender's own help says "Arguments are executed in the order they are given" ([source](https://projects.blender.org/blender/blender/raw/branch/main/source/creator/creator_args.cc)).

```
bwrap --unshare-all --die-with-parent --new-session --cap-drop ALL --ro-bind /usr /usr \
  --symlink usr/lib /lib --symlink usr/lib64 /lib64 --symlink usr/bin /bin --ro-bind /etc/ld.so.cache /etc/ld.so.cache \
  --ro-bind <blender> /blender --ro-bind <runner> /runner --proc /proc --dev /dev \
  --perms 0700 --size 536870912 --tmpfs /tmp --bind <job folder> /job --remount-ro / --clearenv \
  --setenv PATH /usr/bin --setenv HOME /tmp --setenv TMPDIR /tmp --setenv LANG C.UTF-8 --setenv TZ UTC \
  --setenv PYTHONHASHSEED 0 --chdir /job -- \
  /blender/blender --background --factory-startup --disable-autoexec --offline-mode --python-use-system-env \
  --python-exit-code 3 --python /runner/runner.py -- --job /job
```

What this line does not do, and what to watch:
- **It holds no memory cap and no timeout.** The tests added those outside it (`ulimit -v`, `timeout`). The saved launcher also leaves out `PYTHONHASHSEED` and `--python-use-system-env`. Only the repeat runs used those two. So the line as printed is a sum of what was tested, not one tested command.
- **`--python-use-system-env` opens more than one variable.** It lets in `PYTHONPATH`, and Blender says it "also enables user environment", which means the user's own Python packages. It is safe only with an emptied environment, as `--clearenv` gives here. On macOS and Windows the host must pass a closed list of variables and a private home folder.
- **`/dev` stays writable here.** This repository's own sandbox makes it read-only, for its memory-backed `/dev/shm`. On Linux, build on `sandboxedCommand` and `watchTree` in `src/lib/export/sandbox.ts` instead of a second policy. Bubblewrap is Linux only: macOS and Windows have **no sandbox** in this design yet.

### Results

| Test | Result | Time / size |
|---|---|---|
| Start with nothing to do, in the sandbox | exit 0 | 2.3 to 3.0 s. This is the cost of every job |
| Add-ons under `--factory-startup` | the FBX and glTF exporters **are on** (this was open in blender.md) | |
| Network, and writing outside `/job` | both refused | |
| System libraries | nothing missing here. Both forms need the same 17 files beyond the C and C++ runtime (X11, xcb, GL, ICE, SM, xkbcommon and so on) | the count of 17 is UNVERIFIED; not proved on `ubuntu-latest` |
| Head, 15,744 triangles: import, clean, move pivot, UV, 3 LODs, 2 colliders, 2 checks, GLB, 2 FBX, sheet | exit 0 | 8.4 to 9.6 s; 393 MB peak memory; GLB 455,088, FBX 972,476 and 519,388, PNG 153,508 bytes |
| Grey-box from a 1 KB JSON: 3 places, 5 doors | exit 0; 300 triangles; validator 0 errors, 0 warnings | 4.9 s; GLB 17,432, FBX 17,148 and 17,212 bytes |
| Grid, 1,500,000 triangles: import, GLB, FBX | exit 0 | 13.7 s; 1,461 MB peak; GLB 42 MB, FBX 19 MB |
| Same grid: one LOD | exit 0 | 22.4 s; **2,179 MB peak** |
| Same grid: our topology and UV check | exit 0, but **103 s** | UNVERIFIED time, no log kept. Python loops are too slow here. Use numpy or the C++ side |
| Bake at 1024 px, 16 samples, CPU | all FINISHED | normal 1.5 s, AO 5.5 s, base colour 3.4 s, roughness 4.9 s |
| Material with three maps, then GLB | exit 0; validator 0 errors | the material comes out **double-sided** unless backface culling is set |
| Same runner on the `bpy` wheel, no sandbox | exit 0; GLB and PNG byte-equal to the program's | 6.5 s |

Not in the grey-box: ramps, stairs, collections, and custom properties (ours sets `place_id` but the glTF exporter only writes it with `export_extras`). Object names and sizes did arrive.

## 2. Candidate scripts: origin and port list

**Status: READ, NOT RUN.** The owner can allow a run. It should be the first step of the porting pull request, in the sandbox.

| Repo | Pin | Licence (file opened) | Origin notes |
|---|---|---|---|
| [djeada/blender-mcp-server](https://github.com/djeada/blender-mcp-server) | 0.5.0, commit `28867c7bdf9f48116d62e9b56c3196c7c4e54d24`; [sdist](https://pypi.org/project/blender-mcp-server/0.5.0/) SHA-256 `eb4dbc5b79cbac30d3caad89ee4dd21a5d2e1d3f83578e90d7d1536cfc7609f0` | [MIT](https://raw.githubusercontent.com/djeada/blender-mcp-server/main/LICENSE), 2026 Adam Djellouli | No sign of copying: no "adapted from", no link, no other copyright line. GitHub names `djeada` and `claude` as authors of these files. They are new: 2 to 22 December 2026. Its own tests ran on Blender 4.5.3 and 5.0.0. It does not claim 5.2 |
| [open201miles/blender-use-mcp](https://github.com/open201miles/blender-use-mcp), whose package names its home as [ellmos-ai/ellmos-blender-use-mcp](https://github.com/ellmos-ai/ellmos-blender-use-mcp) (same project) | npm **`ellmos-blender-use-mcp`** 0.1.0-alpha.10 (2026-11-01; there is no npm package called `blender-use-mcp`), `31b1d03bca2223449d6af90f634799c730889bca` | [MIT](https://raw.githubusercontent.com/open201miles/blender-use-mcp/main/LICENSE), 2026 Lukas Geiger | `THIRD_PARTY_LICENSES.md` says no code was copied from four MIT projects, djeada's among them. The `NOTICE` file says "All rights reserved" and then "Licensed under the MIT License": keep both texts with a port. First commit of the file is by a bot and an AI assistant. Comments are in German |

GitHub's file history showed one commit for each djeada file checked (two for `sprite_io.py`) and two for the other. The pages also said "Loading", so older commits are possible.

**Every file below imports `bpy`. It goes in the GPL runner in `bridges/blender/`, never in the app.** MIT allows that. Keep the MIT text and add each file to `docs/carve-manifest.md` and `NOTICE`.

| File | Commit | Verdict | Take | Fix first |
|---|---|---|---|---|
| `examples/library/collision_proxy.py` (533 lines) | `8be6d0e1f51ddda0e3868b907308923dae62b4e4` | PORT, adapted | box, sphere, capsule and hull fits; the "closed, convex, coverage, overshoot, volume" numbers | its default cap is 128 triangles; ours is 124, which is 64 vertices (**our number**: no engine page we opened states a limit); test `_01` naming in Unreal |
| `examples/library/uv_inspect.py` (299) | `effefa6dc9b5da253072900ce77af9a652565e84` | PORT, adapted | texel density, distortion, coverage | Overlap **inside** one island is not counted. Loops are pure Python |
| `examples/library/uv_unwrap.py` (209) | `effefa6d...` (same) | PORT, small parts | method choice and limits | Checks no operator answer |
| `examples/library/generate_lods.py` (136) | `effefa6d...` | PORT, adapted | deviation from the source surface | **Deviation is one way: LOD points to source only** (section 6). No bounds check. Source is not named `_LOD0`, the name Unity's page [gives for the first level](https://docs.unity3d.com/6/Documentation/Manual/importing-lod-meshes.html). A missing argument crashes |
| `examples/library/bake_maps.py` (289) | `effefa6d...` | PORT, later | high to low bake set-up | Checks no operator answer. Normals are OpenGL style: flip green for Unreal |
| `examples/library/game_export.py` (982) | `8be6d0e1...` | PORT, parts | staging folder then rename; hash list; read-back check | Its Unreal and Unity presets leave a node rotation (section 3) |
| `examples/library/review_sheet.py` (421) and `_shared/sprite_io.py` (645) | `8be6d0e1...` for both; `sprite_io` also has an earlier commit, `9e25e07bccc0589e0a426d71549397627350a36c` | PORT, parts | the topology findings, the best of the set | Weld a GLB first, or every hard edge reads as a hole |
| `scripts/verify_asset_visual.py` (463) | `407fb743de857734e0abba1c8a88b8bca35f189d`, first `420f1e3b88e2c5ee4b4a00271ff290186dac89d0` | PORT, three functions | pivot outside the box, leftover transforms, floating parts | Two islands of two parts each pass. Uses the old FBX importer. Needs a GPU library to render |
| `examples/library/apply_transforms.py` (46) | not looked up | do not port | | a thin call to one operator |
| `examples/library/game_readiness.py` (387) | `effefa6d...` | INSPIRE | the idea of profiles | An empty mesh passes topology. Quaternion rotation is never checked, and **the glTF importer makes every object quaternion**. No flipped-face check. A user-written pattern can hang it |
| `examples/library/level_layout.py` (1,951) | `8be6d0e1...` | INSPIRE | read in part only | needs `modular_kit.py` (1,246), not read |

What we did check about them: every operator option these files pass to glTF export, FBX export, bake, unwrap, pack and decimate **still exists in 5.2.6**. `Material.use_nodes` still works but warns that it goes in Blender 6.0.

**A plain view of the value.** Our own scratch runner did LODs, hulls, UVs, clean, pivot, export and sheets in about 360 lines. Port for the *measurements*, not for the operator calls.

**The option this report first missed: measure outside Blender.** The other tracks (`asset-pipeline.md` sections 2 and 11, `blender.md` point 8) already plan glTF-Transform, meshoptimizer and Manifold in our own Node process. Open edges, facing, volume, UV overlap and LOD drift can all be worked out there from the exported GLB. That code would be ours, outside the GPL runner, and it would check what was *exported*, not what Blender had in memory. Leave in Blender only what a GLB cannot show: loose points, leftover transforms before export, and the pivot before the move. **Decide this once, before porting five modules.** Not tried here.

## 3. Axes and units: proved, corrected, open

The marker is 1 x 2 x 3 m, not symmetric, with named points for front, left and up, and a volume of 2.5. Each file was read back by a program that is not Blender.

| Row in asset-pipeline.md section 5 | Verdict | Evidence |
|---|---|---|
| glTF: +Y up, front +Z, left +X, metres | **Confirmed** | front (0,-1,0.5) in Blender became (0,0.5,1); size 1 x 3 x 2 |
| Blender: a model's front faces -Y | **Confirmed as our rule** | nothing in the file enforces it |
| Blender to glTF is `(x, z, -y)` | **Confirmed** on all three points | volume stays +2.5 |
| glTF to Unity is `(-x, y, z)`, reverse triangle order | **Confirmed as maths** | volume turns to -2.5, so the order must be reversed. Unity itself: open |
| glTF to Unreal, `(z, -x, y) * 100` and `(x, z, y) * 100` | **Both confirmed as maths**: front on +X, and front on +Y. Both flip the volume | Which one Unreal's importer uses: open |
| "Blender FBX files often carry a scale of 100" | **Confirmed, and more**: by default every top node has scale 100 **and** -90 degrees on X | |
| ufbx has two modes for that | **Confirmed**: one moves the 100 out of the node, the other scales the mesh and leaves the node alone | |
| USD axis and unit are stored in the file | **Confirmed**: Blender writes `upAxis = "Z"`, `metersPerUnit = 1` | |
| Maya rows | **Not tested** | |

**Correction 1.** FBX `axis_forward` in Blender names the direction the *viewer* looks, not where the model faces. The front ends up on the **opposite** side. `axis_forward="-Y", axis_up="Z"` turns the model by 180 degrees.

**Correction 2.** "Bake" is not only for Unity. It is the one setting that gives clean nodes for both engines.

| FBX settings | File says | Top nodes | Model front |
|---|---|---|---|
| default | cm, Y up | -90 X, scale 100 | +Z |
| `FBX_SCALE_ALL` | m, Y up | -90 X, scale 1 | +Z |
| `FBX_SCALE_ALL`, bake (**our Unity preset**) | m, Y up | **none, scale 1** | +Z |
| `FBX_SCALE_NONE`, forward `Y`, up `Z`, bake (**our Unreal preset**) | cm, Z up | **none, scale 1** | -Y, Epic's [default front](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-import-options-reference-in-unreal-engine) |
| `FBX_SCALE_NONE`, forward `-X`, up `Z`, bake | cm, Z up | none, scale 1 | +X |

A child object kept its right place with bake on. Without bake, its own node is plain, but it sits under a parent scaled by 100, so its offset is in metres in a centimetre file. Blender's own text for the bake option says "experimental option, use at own risk, known to be broken with armatures/animations". **So use bake for static meshes only.** Characters need another route, and none is proved here. Treat both presets as candidates until an engine confirms them.

**Traps**
1. **Blender's own FBX re-import cannot check this.** All 13 variants, the 180-degree one included, came back at the same size with the same points. Use ufbx. It is still not the engines' own reader, so it does not replace the engine test.
2. **The validator cannot check it either.** A GLB written with Z up (`export_yup=False`) had 0 errors.
3. **After re-import into Blender, a baked FBX shows leftovers that are not in the file.** Our Unity preset shows 90 degrees and scale 1. Our Unreal preset shows no rotation and scale 0.01. So check leftover transforms on the *source*, never on a re-imported FBX.
4. **The pivot command keeps the object where it stood.** The exported root then has an offset. Epic says the pivot "is always located at the origin (0,0,0)" ([page](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-static-mesh-pipeline-in-unreal-engine)). Single assets must be moved to the origin before export.

**What only the engines can prove:** which map each importer uses; whether the root is clean; that front is +Z in Unity and +X in Unreal with Force Front XAxis; that `UCX_` hulls bind and keep their shape (the import option "One Convex Hull per UCX" changes it; users [report](https://forums.unrealengine.com/t/prevent-auto-simplification-of-ucx-collision/462072.md) hulls being simplified) (Epic's page gives `UCX_Tree_01_00` for a mesh called `Tree_01`); that a LOD Group is built; tangents; skeletons. Ship the marker as the fixture for that test and read back three points and the volume sign.

## 4. Robustness

| Test | What happened | Rule for the runner |
|---|---|---|
| Delete, join or separate with nothing to do | `{'CANCELLED'}`, **exit 0** | Every operator call goes through one wrapper that needs `{'FINISHED'}`. **Needed, not enough**: see the next two rows |
| glTF and FBX export with an empty selection | `{'FINISHED'}`, **exit 0**, a valid GLB of 132 bytes | Read the selection back before export. Count triangles in the output |
| `uv.unwrap` on a mesh with no seams | warned "Unwrap failed to solve 1 of 1 island(s)" and still answered `{'FINISHED'}` | Keep every operator warning in the result. Measure the outcome, never the answer |
| A second try in the same job folder (found by reading the runner) | an old `result.json` stays until the new one is written. The kill test deleted it by hand first | A new, empty folder for each try. The runner refuses a folder that already holds `result.json` or `out/` |
| Python error, or a syntax error | exit 3 with the flag before `--python`; **exit 0 with the flag after it, or without it** | One fixed argument list, tested |
| Missing script | exit 3 | |
| `sys.exit(7)` | exit 7 | we use 0 done, 2 usage, 3 Python, 4 refused, 5 failed |
| Unknown flag | taken as a file to open; exit 1 | |
| Crash in native code | exit 139, no result | no result file means FAILED |
| Kill during the FBX write, then during the GLB write (old result removed first) | no `result.json`; a cut file of exactly 2,097,152 bytes in `out/`; no process left | The host ignores `out/` unless the result says SUCCEEDED and every hash matches |
| Timeout at 4 s | exit 124; no process left | `--die-with-parent` and the process space clear the tree |
| 17 hostile job files: not JSON, NaN, deep nesting, 2 MB, unknown command, a `code` parameter, `../`, absolute path, link, wrong hash and so on | all 17 refused with a code, exit 4, about 3 s each | validate on the host **first**, so a bad job costs no start |
| Cut, empty, random or bit-flipped GLB and FBX; node loop; path in a buffer | 11 of 14 ended with a named failure; the other three are the next two rows | first line of the message only: Blender's text holds folder paths |
| `hugecount.glb` (436 bytes, says 2 billion points) and `zeroacc.glb` (416 bytes, 100 million) | **memory ran out; killed after 14 and 24 s**. With a 3,000 MB address-space cap: named failure in under 4 s | a memory cap always. `BUDGET_EXCEEDED` is no help here: the runner counts triangles only after the import |
| `nan.glb` | **Blender imported it, the job SUCCEEDED, and the bad numbers were gone from the mesh**, so a check inside Blender can never see them | refuse before Blender |

The Khronos validator, run first, stops most of these in 2 to 15 ms. **It gave 0 errors for `zeroacc.glb` and for a file with 50,000 nested brackets.** So also add up every accessor's `count` in the GLB header and refuse past the triangle budget. For FBX, let ufbx count first with its own memory limit.

**UNVERIFIED by the second reader**, because no log was kept: exit codes 124, 134 and 139, the missing-script case, the exact cut-file size, the 14 and 24 s, and the validator's times and its two 0-error answers. The rules in the right-hand column do not depend on the exact numbers.

Not tested: a disk that fills up, two jobs at once, `.blend` input, a real FBX bomb, animation.

### Same bytes twice

| Output | Two runs, other settings | How to compare |
|---|---|---|
| GLB | same bytes over 3 runs, and program = wheel | SHA-256 |
| PNG, Cycles, fixed seed | same bytes over 3 runs, with 1 or 4 threads, and program = wheel. One machine only | SHA-256 on the same machine. Across machines use a pixel tolerance |
| PNG, Workbench | same over 2 runs | as above |
| FBX | **different**: time stamp, and ids made from Python's random string hash | `PYTHONHASHSEED=0` with `--python-use-system-env` leaves only the time stamp. Then hash the parsed nodes without it. Program and wheel gave the same digest |
| `.blend` | not tested | do not promise it |

## 5. Contact sheet with no GPU

Head model, four views of 256 px, in the sandbox.

| Engine | No GPU libraries | With Mesa's software driver added |
|---|---|---|
| **Cycles, CPU, 8 samples** | **works: 0.14 to 0.24 s a view; 3.9 s with the start** | not needed |
| Workbench | **aborts the process, exit 134**: `libEGL.so.1` not found | OpenGL: first view 1.2 s, then 0.09 s. Vulkan: 2.3 s, then 0.11 s |
| EEVEE | **aborts the process, exit 134** | OpenGL 30 to 47 s a view; Vulkan 19 to 57 s. Too slow |

The Mesa files were 19 Ubuntu packages, 28.9 MB, 138 MB unpacked, put in scratch and not installed. An abort is not a Python error. Nothing can catch it, so the runner cannot fall back from inside. **Ask for Cycles by default.** Allow Workbench only after a separate probe process has passed.

Our light setting burned out on a white model. Use a mid-grey material and a weaker sun. A face-direction view is worth more than a pretty one.

## 6. Pass marks for each check

"Seen" is from our runs. Where it says *start*, the number is a judgement to tune on real assets.

| Check | Pass | Else | Seen |
|---|---|---|---|
| Any triangles | at least 1 | NOT_ASSESSED, never PASS | |
| Numbers are finite | all | FAIL, before Blender | NaN file |
| Zero-size triangles | under 0.1 % | FAIL | bad cube 7.7 % |
| Weld before topology | join points within 1/1,000,000 of the size, on a copy. Count triangles before the weld | | **A good GLB cube showed 24 open edges until welded, then 0** |
| Open edges | 0 if the kind is solid | FAIL if solid, WARN if not | a clean head model has 168: eyes and mouth. So "solid" must be stated per asset |
| Edges with 3 or more faces | 0 | FAIL if solid, else WARN | found |
| Neighbours that face opposite ways | 0 | FAIL | found |
| Faces outward | signed volume over 0, only if closed | FAIL; not closed is NOT_ASSESSED | inside-out cube -1.0 |
| Loose points | 0 | WARN | GLB drops them, FBX keeps them |
| Leftover rotation / scale | 0.01 degrees / 0.0001; mirrored is a FAIL | FAIL on the source | exact on GLB |
| Size | within 10 % on each axis | FAIL | |
| Pivot | within 1 cm of the base centre, or as the kind says | WARN | |
| Floating parts | 0 groups beyond a gap of 1 % of the diagonal, grown from one part | WARN | finds "two pairs apart", which the candidate misses |
| UV overlap | under 0.2 % by raster for a fresh unwrap; under 1 % on LODs (*start*) | FAIL for a lightmap, WARN for tiling | 0.07 % after Smart UV Project, 0.11 % on LOD3. A strict 0 is wrong |
| UV range | 0 to 1 | WARN | |
| LOD size | each at most 60 % of the last, and **no LOD below 64 triangles** (*start*) | skip, with a reason | a 60-triangle table gave LOD2 = LOD3 = 14 triangles |
| LOD drift | at most 1 % of the size, **measured both ways**; bounds within 2 % | FAIL | one way only: head 0.05, 0.14, 0.31 %; ball 0.12, 0.24, 0.56 %; 4-triangle marker 10 %. **The 60-triangle table cut to 14 triangles scored 0.0 %** |
| Collider | closed; convex error under 0.01 %; nothing outside; at most 124 triangles, which is 64 points | FAIL | all passed |
| Collider fit | hull volume at most 1.5 times the mesh's (*start*) | WARN: use parts | marker 1.6; **table 8.5**, the hull fills the space under it |
| Hull cut to the limit | grown by under 10 % (*start*) | WARN | head 9.8 %, ball 5.8 %. This is growth in *length*: 9.8 % is about 32 % more volume |

**Why both ways.** The run measured from each LOD point to the source surface. Points that remain mostly lie on the source, so a part that vanished costs nothing. Also sample points on the source and measure to the LOD. The candidate `generate_lods.py` has the same fault.

These marks replace the start values in `asset-pipeline.md` section 11 where they differ (UV overlap there is 0; here a strict 0 is wrong for a fresh unwrap). The scratch runner gave FAIL, not WARN, for pivot and floating parts.

## 7. Job and result schema (v1)

The scratch runner used these rules, written out in full. The short form below was made from them. The second reader expanded it back and got the same schema, and the same verdict on all 47 readable job files and every result. First it had `$id` marks inside `job` and `result` and kept both outside `$defs`, where a strict validator does not accept unknown words. Both are fixed here. **Compile it as this document plus `"$ref": "#/$defs/job"` or `"#/$defs/result"`.** Ajv 8.21.0 and the runner's own small checker agreed on every job file whose fault is one of shape. All results passed. Bad paths and wrong hashes are caught by the runner after the schema.

**Known gap: names.** `Cube.001`, `Left Arm` and `mixamorig:Hips` do not fit the `id` pattern. `asset.import` must give each object a safe id and return the map from id to old name. The scratch runner does not do this.

```json
{"$schema":"https://json-schema.org/draft/2020-12/schema","$defs":{
 "id":{"type":"string","pattern":"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$"},
 "in":{"type":"string","pattern":"^in/[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$"},
 "out":{"type":"string","pattern":"^out/[A-Za-z0-9][A-Za-z0-9_-]{0,80}\\.(glb|fbx|png)$"},
 "names":{"type":"array","items":{"$ref":"#/$defs/id"},"minItems":1,"maxItems":64,"uniqueItems":true},
 "sha":{"type":"string","pattern":"^[0-9a-f]{64}$"},
 "limits":{"type":"object","additionalProperties":false,"required":[],"properties":{"triangles":{"type":"integer","minimum":1,"maximum":5000000},"openEdges":{"type":"integer","minimum":0,"maximum":1000000},"nonManifoldEdges":{"type":"integer","minimum":0,"maximum":1000000},"flippedEdges":{"type":"integer","minimum":0,"maximum":1000000},"looseVertices":{"type":"integer","minimum":0,"maximum":1000000},"zeroAreaFraction":{"type":"number","minimum":0,"maximum":1},"rotationDeg":{"type":"number","minimum":0,"maximum":180},"scaleError":{"type":"number","minimum":0,"maximum":1},"pivotMetres":{"type":"number","minimum":0,"maximum":1000},"sizeTolerance":{"type":"number","minimum":0,"maximum":1},"floatingGapFraction":{"type":"number","minimum":0,"maximum":1},"uvOverlapFraction":{"type":"number","minimum":0,"maximum":1}}},
 "check":{"type":"object","additionalProperties":false,"required":["id","result"],"properties":{"id":{"$ref":"#/$defs/id"},"result":{"enum":["PASS","WARN","FAIL","NOT_APPLICABLE","NOT_ASSESSED"]},"object":{"$ref":"#/$defs/id"},"value":{"type":["number","null"]},"limit":{"type":["number","null"]},"reason":{"$ref":"#/$defs/id"}}},
 "command":{"oneOf":[{"$ref":"#/$defs/scene.describe"},{"$ref":"#/$defs/asset.import"},{"$ref":"#/$defs/asset.validate"},{"$ref":"#/$defs/transform.normalise"},{"$ref":"#/$defs/mesh.clean"},{"$ref":"#/$defs/mesh.lods"},{"$ref":"#/$defs/mesh.collision"},{"$ref":"#/$defs/uv.auto"},{"$ref":"#/$defs/material.assign_maps"},{"$ref":"#/$defs/export.gltf"},{"$ref":"#/$defs/export.fbx"},{"$ref":"#/$defs/render.sheet"},{"$ref":"#/$defs/blockout.build"}]},
 "scene.describe":{"type":"object","additionalProperties":false,"required":["id","name","version","params"],"properties":{"id":{"$ref":"#/$defs/id"},"name":{"const":"scene.describe"},"version":{"const":1},"params":{"type":"object","additionalProperties":false,"required":[],"properties":{}}}},
 "asset.import":{"type":"object","additionalProperties":false,"required":["id","name","version","params"],"properties":{"id":{"$ref":"#/$defs/id"},"name":{"const":"asset.import"},"version":{"const":1},"params":{"type":"object","additionalProperties":false,"required":["file"],"properties":{"file":{"$ref":"#/$defs/in"}}}}},
 "asset.validate":{"type":"object","additionalProperties":false,"required":["id","name","version","params"],"properties":{"id":{"$ref":"#/$defs/id"},"name":{"const":"asset.validate"},"version":{"const":1},"params":{"type":"object","additionalProperties":false,"required":["objects","limits"],"properties":{"objects":{"$ref":"#/$defs/names"},"limits":{"$ref":"#/$defs/limits"},"sizeMetres":{"type":"array","items":{"type":"number","minimum":0.001,"maximum":10000},"minItems":3,"maxItems":3},"solid":{"type":"boolean"}}}}},
 "transform.normalise":{"type":"object","additionalProperties":false,"required":["id","name","version","params"],"properties":{"id":{"$ref":"#/$defs/id"},"name":{"const":"transform.normalise"},"version":{"const":1},"params":{"type":"object","additionalProperties":false,"required":["objects"],"properties":{"objects":{"$ref":"#/$defs/names"},"pivot":{"enum":["KEEP","BASE_CENTRE"]}}}}},
 "mesh.clean":{"type":"object","additionalProperties":false,"required":["id","name","version","params"],"properties":{"id":{"$ref":"#/$defs/id"},"name":{"const":"mesh.clean"},"version":{"const":1},"params":{"type":"object","additionalProperties":false,"required":["objects"],"properties":{"objects":{"$ref":"#/$defs/names"},"mergeMetres":{"type":"number","minimum":0,"maximum":0.01},"recalcNormals":{"type":"boolean"}}}}},
 "mesh.lods":{"type":"object","additionalProperties":false,"required":["id","name","version","params"],"properties":{"id":{"$ref":"#/$defs/id"},"name":{"const":"mesh.lods"},"version":{"const":1},"params":{"type":"object","additionalProperties":false,"required":["object","ratios"],"properties":{"object":{"$ref":"#/$defs/id"},"ratios":{"type":"array","items":{"type":"number","minimum":0.01,"maximum":0.95},"minItems":1,"maxItems":4}}}}},
 "mesh.collision":{"type":"object","additionalProperties":false,"required":["id","name","version","params"],"properties":{"id":{"$ref":"#/$defs/id"},"name":{"const":"mesh.collision"},"version":{"const":1},"params":{"type":"object","additionalProperties":false,"required":["object","shape","engine"],"properties":{"object":{"$ref":"#/$defs/id"},"shape":{"enum":["BOX","CONVEX"]},"engine":{"enum":["UNREAL","UNITY"]},"maxTriangles":{"type":"integer","minimum":8,"maximum":255}}}}},
 "uv.auto":{"type":"object","additionalProperties":false,"required":["id","name","version","params"],"properties":{"id":{"$ref":"#/$defs/id"},"name":{"const":"uv.auto"},"version":{"const":1},"params":{"type":"object","additionalProperties":false,"required":["object"],"properties":{"object":{"$ref":"#/$defs/id"},"angleDeg":{"type":"number","minimum":1,"maximum":89},"marginFraction":{"type":"number","minimum":0,"maximum":0.1}}}}},
 "material.assign_maps":{"type":"object","additionalProperties":false,"required":["id","name","version","params"],"properties":{"id":{"$ref":"#/$defs/id"},"name":{"const":"material.assign_maps"},"version":{"const":1},"params":{"type":"object","additionalProperties":false,"required":["object","material"],"properties":{"object":{"$ref":"#/$defs/id"},"material":{"$ref":"#/$defs/id"},"baseColour":{"$ref":"#/$defs/in"},"normal":{"$ref":"#/$defs/in"},"orm":{"$ref":"#/$defs/in"}}}}},
 "export.gltf":{"type":"object","additionalProperties":false,"required":["id","name","version","params"],"properties":{"id":{"$ref":"#/$defs/id"},"name":{"const":"export.gltf"},"version":{"const":1},"params":{"type":"object","additionalProperties":false,"required":["objects","file"],"properties":{"objects":{"$ref":"#/$defs/names"},"file":{"$ref":"#/$defs/out"}}}}},
 "export.fbx":{"type":"object","additionalProperties":false,"required":["id","name","version","params"],"properties":{"id":{"$ref":"#/$defs/id"},"name":{"const":"export.fbx"},"version":{"const":1},"params":{"type":"object","additionalProperties":false,"required":["objects","file","engine"],"properties":{"objects":{"$ref":"#/$defs/names"},"file":{"$ref":"#/$defs/out"},"engine":{"enum":["UNREAL","UNITY"]}}}}},
 "render.sheet":{"type":"object","additionalProperties":false,"required":["id","name","version","params"],"properties":{"id":{"$ref":"#/$defs/id"},"name":{"const":"render.sheet"},"version":{"const":1},"params":{"type":"object","additionalProperties":false,"required":["objects","file"],"properties":{"objects":{"$ref":"#/$defs/names"},"file":{"$ref":"#/$defs/out"},"cellPixels":{"type":"integer","minimum":64,"maximum":512},"samples":{"type":"integer","minimum":1,"maximum":64}}}}},
 "blockout.build":{"type":"object","additionalProperties":false,"required":["id","name","version","params"],"properties":{"id":{"$ref":"#/$defs/id"},"name":{"const":"blockout.build"},"version":{"const":1},"params":{"type":"object","additionalProperties":false,"required":["places"],"properties":{"places":{"type":"array","minItems":1,"maxItems":500,"items":{"type":"object","additionalProperties":false,"required":["id","position","size"],"properties":{"id":{"$ref":"#/$defs/id"},"position":{"type":"array","items":{"type":"number","minimum":-10000,"maximum":10000},"minItems":3,"maxItems":3},"size":{"type":"array","items":{"type":"number","minimum":0.001,"maximum":10000},"minItems":3,"maxItems":3},"wallMetres":{"type":"number","minimum":0.05,"maximum":2},"doors":{"type":"array","maxItems":8,"items":{"type":"object","additionalProperties":false,"required":["side","offset","width","height"],"properties":{"side":{"enum":["NORTH","SOUTH","EAST","WEST"]},"offset":{"type":"number","minimum":-10000,"maximum":10000},"width":{"type":"number","minimum":0.5,"maximum":100},"height":{"type":"number","minimum":0.5,"maximum":100}}}}}}}}}}},
 "job":{"type":"object","additionalProperties":false,"required":["schema","jobId","budget","inputs","commands"],"properties":{"schema":{"const":"blender-job/1"},"jobId":{"$ref":"#/$defs/id"},"budget":{"type":"object","additionalProperties":false,"required":["seconds","inputBytes","triangles"],"properties":{"seconds":{"type":"integer","minimum":1,"maximum":3600},"inputBytes":{"type":"integer","minimum":1,"maximum":536870912},"triangles":{"type":"integer","minimum":1,"maximum":5000000}}},"inputs":{"type":"array","maxItems":64,"items":{"type":"object","additionalProperties":false,"required":["file","sha256","bytes"],"properties":{"file":{"$ref":"#/$defs/in"},"sha256":{"$ref":"#/$defs/sha"},"bytes":{"type":"integer","minimum":0,"maximum":536870912}}}},"commands":{"type":"array","minItems":1,"maxItems":64,"items":{"$ref":"#/$defs/command"}}}},
 "result":{"type":"object","additionalProperties":false,"required":["schema","jobId","status","blender","commands","outputs","error"],"properties":{"schema":{"const":"blender-result/1"},"jobId":{"anyOf":[{"$ref":"#/$defs/id"},{"type":"null"}]},"status":{"enum":["SUCCEEDED","REFUSED","FAILED"]},"blender":{"type":"string"},"commands":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["id","name","status","seconds"],"properties":{"id":{"$ref":"#/$defs/id"},"name":{"enum":["scene.describe","asset.import","asset.validate","transform.normalise","mesh.clean","mesh.lods","mesh.collision","uv.auto","material.assign_maps","export.gltf","export.fbx","render.sheet","blockout.build"]},"status":{"enum":["DONE","FAILED"]},"seconds":{"type":"number","minimum":0,"maximum":1000000000.0},"metrics":{"type":"object"},"checks":{"type":"array","items":{"$ref":"#/$defs/check"}},"warnings":{"type":"array","items":{"type":"string"}}}}},"outputs":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["file","sha256","bytes"],"properties":{"file":{"$ref":"#/$defs/out"},"sha256":{"$ref":"#/$defs/sha"},"bytes":{"type":"integer","minimum":1,"maximum":1000000000000.0}}}},"error":{"anyOf":[{"type":"null"},{"type":"object","additionalProperties":false,"required":["code"],"properties":{"code":{"enum":["JOB_UNREADABLE","JOB_TOO_LARGE","JOB_INVALID","INPUT_MISMATCH","PATH_REFUSED","BUDGET_EXCEEDED","OPERATOR_CANCELLED","OPERATOR_ERROR","OBJECT_NOT_FOUND","NOTHING_IMPORTED","OUTPUT_MISSING","INTERNAL"]},"commandId":{"$ref":"#/$defs/id"},"detail":{"type":"string","maxLength":500}}}]}}}}}
```

Rules the schema cannot say: `budget.seconds` is the host's to enforce, since the runner never reads it; no two keys in one JSON object (Python keeps the last, silently); every `in/` file a command names must be in `inputs`; LOD ratios must fall; two place ids may not differ only by case; a door must fit its wall; the file ending must match the export; `out/` names must not repeat. Later commands: `texture.bake`, `mesh.remesh`, `rig.humanoid_draft`, `render.turntable`, `export.usd`.

`transform.normalise`, `mesh.clean` and `uv.auto` change the mesh. Each job works on a copy. The author's file is never opened for writing.

One fact changed from older advice: in 5.2.6 `transform_apply` **does** turn the faces of a mirrored object the right way round (volume -8 became +8). It still refuses a mesh that two objects share.

## 8. CI job

| | Pull request job | Nightly job |
|---|---|---|
| Form | `bpy` wheel | the program |
| Download | 403 MB, plus about 30 MB of packages | 384 MB, plus bubblewrap |
| Disk | 969 MB | 1,198 MB |
| Runs | schema cases, 13 commands, marker axes, validator, ufbx, bad meshes, repeat digest | the same through the real launch line, plus sandbox, kill, timeout, memory cap, hostile files |
| Time measured here | 6.5 s for the full head job | about 3 s a start; 29 s to unpack |
| Time guess on GitHub | 3 to 5 minutes, first run 1 to 2 more. **Not run** | 8 to 12 minutes. **Not run** |

```yaml
# bridges/blender, not a required check at first. Pin the actions by commit SHA, as the workflows that publish or hold a key do (`ci.yml` itself pins only Trivy that way).
- uses: actions/cache            # key: blender-5.2.6-<sha256>, path: the wheel file, not the installed folder
- run: bash scripts/fetch-bpy.sh .tools/bpy          # new: pinned address and SHA-256, like fetch-epubcheck.sh
- run: python3.13 -m venv .tools/venv && .tools/venv/bin/pip install --require-hashes -r bridges/blender/requirements.lock
- run: bash bridges/blender/check-libs.sh            # ldd over the wheel; fails and names any missing library
- run: PYTHONHASHSEED=0 .tools/venv/bin/python -m pytest bridges/blender/tests
```

- GitHub's cache is [10 GB a repository by default (more can be bought), and drops files unused for 7 days](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching). Cache the two downloads, about 0.8 GB. Do not cache the 2.2 GB unpacked.
- A standard runner has [2 cores and 8 GB for a private repository, 4 and 16 for a public one, on Ubuntu 24.04](https://docs.github.com/en/actions/reference/runners/github-hosted-runners), with 14 GB of disk. This repository is public today. Keep the 1.5-million-triangle case nightly.
- Ubuntu 24.04 blocks the sandbox until the job lifts one kernel setting, as the Test job already does.
- The house rule is no `apt` in CI. This job needs none, if the library check passes.

## What this means for the roadmap

1. **Build the runner first, as one subphase**: launch line, schema, atomic result, wrapper, codes, five commands (`asset.import`, `asset.validate`, `transform.normalise`, `export.gltf`, `render.sheet`). It is proven to be small: about 360 dense lines. Expect more once it is readable, tested and runs on Windows (the scratch one imports `resource`, which Windows lacks).
2. **Put these in the first subphase, not in hardening**: memory cap, timeout, pre-read of counts, the FINISHED wrapper, the empty-selection check, hash-checked outputs, a fresh folder for each try. **The memory cap differs by system.** Linux: `ulimit -v` worked here, or watch the real memory as `watchTree` does. Windows: a Job Object. macOS: **no agreed hard limit.** One Apple engineer says there is "no good way for a process to opt in to a physical memory limit on macOS"; another suggests `RLIMIT_RSS` ([thread](https://developer.apple.com/forums/thread/860168)). So on macOS plan to poll the process's memory and kill it, with the count pre-read as the first guard. Windows and macOS are not tested.
3. **Set the memory cap at 4 GB** and the default budget at 1,000,000 triangles. These are two different measures. One LOD of 1.5 million triangles took 2.2 GB of *real* memory, with no cap. The full head job passed under a 4,000 MB *address-space* cap, on 4 cores. Address space usually grows with the number of threads, so a machine with 16 or more cores may fail a good job under that cap (our reasoning, not tested). Prefer a cap on real memory, and test 1,000,000 triangles under it.
4. **Make the marker model the shared fixture** of the Blender, Unity, Unreal and Maya phases. Each phase exits only when that engine has read back three points, the size and the volume sign.
5. **Use ufbx (C source, MIT or public domain, 0.23.1 or newer because of two memory advisories: see asset-pipeline.md) for the outside check of FBX.** Do not use the Python binding: its package states no licence and no source.
6. **First decide where to measure (section 2). If inside Blender, port five measuring modules**: collision, UV inspection, topology findings, LOD deviation, and the three functions of `verify_asset_visual.py`. Give each its own pull request. First step: run it in the sandbox, once the owner agrees.
7. **Hold one Blender version**, 5.2.x LTS (until July 2028). Run the marker and repeat tests before any move. The FBX exporter is still a Python add-on in 5.2.6, and the [5.3 import and export notes](https://projects.blender.org/blender/blender-developer-docs/raw/branch/main/docs/release_notes/5.3/pipeline_io.md) do not mention FBX.
8. **Start one process for each job.** 2.3 to 3 s is a fair price for no left-over state. Group commands in one job instead of keeping Blender open.
9. **Do the 103-second check in numpy or C++**, or cut it off above 200,000 triangles and say so.
10. **Cycles for sheets.** No EEVEE without a GPU.

## Questions for the owner

1. May we run the two MIT repositories' scripts in the sandbox, with no network? Until then they stay "read, not run".
2. Is AI-assisted MIT code fine to port? The licence is clear. Who holds copyright in machine-written lines is not. We suggest yes, with credit, and with our own tests.
3. Is a 1.2 GB Blender download on the user's machine fine, or must the user install Blender? We suggest: find an installed 5.2, else offer the pinned download with its hash.

## Could not verify

- **Whether any candidate script works on 5.2.6.** None was run.
- Anything inside Unity, Unreal or Maya. No engine was available.
- That the wheel starts on `ubuntu-latest` with no extra package. It did on this Ubuntu 24.04 machine.
- CI minutes. They are guesses.
- Windows and macOS: start time, limits, sandbox, Metal and DirectX rendering.
- A clean FBX route for skeletons, shape keys or animation. Blender itself warns against bake there.
- That Cycles gives the same bytes on another processor.
- Full history of each candidate file. A web search for distinctive words found no older source. That is weak evidence.
- Licence of the `ufbx` Python package. It was used only to measure.
- Blender's own licence page (the site refused the fetch). See blender.md section 5 for the GPL position.
- The kill, timeout, start-time and validator figures: no log of them was kept.
- That a macOS memory limit can be made to hold.
- Any hull vertex or triangle limit in Unity or Unreal. The pages opened state none.
- The scratch runner lives in a temporary folder and will be lost. The schema, settings and pass marks here are what is kept.

## Verification

Second reading, 2026-12-28. Blender and the candidate scripts were **not** run again: the rule for this pass was to read, never to run downloaded code. The first reader's scratch files were still there and were read instead.

**Checked again and right**
- Blender 5.2.6 and `bpy` 5.2.6: sizes, dates and SHA-256, against blender.org and PyPI. djeada 0.5.0 likewise. The version numbers of glTF-Transform, the Khronos validator and Ajv.
- The LICENSE files of both candidates and of ufbx: MIT, MIT, and MIT or public domain. The commit hashes of seven candidate files, all line counts, and the faults listed for them.
- Every row of the FBX table, with a new reader written for this check that shares no code with ufbx. Also the GLB axis points, the 180-degree case, the double-sided material and the USD header.
- Equal bytes for GLB and PNG over five runs, the wheel included. FBX digests: different without the fixed seed, equal with it, and equal between program and wheel.
- The 17 bad jobs and 14 hostile files, the render times, the peak memory of three jobs, and the measured values in section 6, from their saved results.
- The bake warning, the option order and the environment option, in Blender's own text.
- This repository: `fetch-bubblewrap.sh`, the kernel setting in the Test job, the sandbox module.

**Changed**
- Added the stale `result.json` fault. It breaks the rule "no result means failed".
- Added the one-way LOD drift fault. A table cut from 60 to 14 triangles scored zero.
- Added that `uv.unwrap` can fail and still answer FINISHED.
- Corrected the memory advice for macOS, and split real memory from address space.
- Wrote the sandbox line out in full, and said what it lacks and which parts were not run together.
- Repaired the schema's form. Its rules did not change.
- Corrected trap 3 (the two presets show different leftovers) and the note on child objects.
- Corrected the npm name and the home of the second candidate, and where its "no code copied" text stands.
- Corrected "actions pinned as elsewhere", the GitHub cache limit, and "Unity needs `_LOD0`": Unity's page shows the name but does not say it is required.
- Marked the 64-vertex hull limit as our own number.
- Added the choice to measure in our own Node process, which two other tracks already plan.
