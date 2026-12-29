# The deterministic asset pipeline and QA: libraries, conventions, manifest, states and checks

*Researched 2026-12-28, then checked against primary sources the same day (see Verification at the end). A dated record, not maintained.*

How facts were checked. npm facts come from the registry and from reading the published package (nothing downloaded was run). "Opened" means the licence file itself was read. Sections marked **ours** are proposals, not findings.

## 1. The short answer

1. **Use glTF-Transform, glTF-Validator and meshoptimizer in our own Node process.** All three are MIT or Apache-2.0. They need no Blender.
2. **Keep one internal format: a plain, uncompressed GLB.** Compression is for previews. The reference roadmap wants Draco, Meshopt and KTX2 on engine-ready files. That is wrong for the import path: engines compress again, and support at import differs per engine (section 4).
3. **KTX2 needs a separate program, `ktx` 4.4.0 or newer.** `toktx` is going away. We do not need it at first.
4. **The reference roadmap's axis line is incomplete.** It has the up axes right. It leaves out handedness, forward direction and units. All three can break an import (section 5).
5. **This app's production CSP blocks WebAssembly in the browser.** It also blocks three.js's *default* way of loading textures packed in a GLB. A server-made preview copy avoids both, with no CSP change. For the textures alone, a small loader plugin should also do (section 3).
6. **Read FBX with `ufbx`** (MIT or public domain). Do not use Autodesk's FBX SDK. Write FBX only through Blender or Maya.
7. **Thresholds are data, and "not checked" is never "passed".** There is no official triangle limit per prop or character. Any such number is ours to choose.

## 2. Libraries

### Core (use these)

| Package | Version, date | Licence (file opened) | Class | What we take |
|---|---|---|---|---|
| [glTF-Transform](https://github.com/donmccurdy/glTF-Transform) `core`, `extensions`, `functions` | [4.5.1](https://www.npmjs.com/package/@gltf-transform/core), 2026-09-28; 2.2k stars | MIT, opened | DEPEND | Read, write, inspect, weld, dedup, prune, tangents, texture resize |
| [glTF-Validator](https://github.com/KhronosGroup/glTF-Validator) | [2.0.0-dev.3.10](https://www.npmjs.com/package/gltf-validator), 2024-10-22 | Apache-2.0, opened; its NOTICES file adds BSD terms for the Dart SDK | DEPEND | The official format check. Still a dev tag, two years old |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) | [1.3.0](https://www.npmjs.com/package/meshoptimizer), 2026-09-25; 9.7k stars | MIT, opened | DEPEND | LODs. Its WebAssembly is inside the JS file |
| [sharp](https://github.com/lovell/sharp) | [0.35.6](https://www.npmjs.com/package/sharp) (the lock already holds 0.35.5) | Apache-2.0, opened | DEPEND | Texture size, format and channel packing. **The prebuilt libvips packages are LGPL-3.0-or-later**, with more LGPL parts inside. A desktop build ships them to users, so keep them as separate, replaceable files and ship their notices |
| [three.js](https://github.com/mrdoob/three.js) + `@types/three` | [0.188.0](https://www.npmjs.com/package/three), 2026-12-21 | MIT, opened | DEPEND | The viewer. Pin exactly: 0.x releases can break. `@types/three` 0.188.0 also installs an older meshoptimizer (`~1.1.1`), so make sure our code resolves 1.3.0 |
| [Manifold](https://github.com/elalish/manifold) `manifold-3d` | [4.0.0](https://www.npmjs.com/package/manifold-3d), 2026-12-09 | Apache-2.0, opened | DEPEND, later | Convex hulls, closed-solid test. New major, three weeks old |
| [ufbx](https://github.com/ufbx/ufbx) | [v0.25.0](https://github.com/ufbx/ufbx/tags), 2026-12-13; 1.5k stars | [MIT or public domain](https://raw.githubusercontent.com/ufbx/ufbx/master/LICENSE), opened | DEPEND (we build it) | Read FBX. One C file. **No official npm package**, so we build a small helper program. **Never below 0.23.1:** two heap or stack overflow advisories (2026-09-25, [one](https://github.com/ufbx/ufbx/security/advisories/GHSA-6j9m-9g7j-w7vg), [two](https://github.com/ufbx/ufbx/security/advisories/GHSA-7m5m-93fx-xcf5)) are fixed there. Leave `load_external_files` off. PyPI has a `ufbx` 0.0.13 (2026-12-25), but it names no author and no licence: do not use it until that is known |
| [gltf-asset-auditor](https://github.com/KhronosGroup/gltf-asset-auditor) (Khronos) | [1.0.6](https://www.npmjs.com/package/@khronosgroup/gltf-asset-auditor), 2026-07-27; 28 stars | Apache-2.0, opened | PORT | Its check list, its schema shape, and its UV overlap, gutter and non-manifold logic. Its geometry classes import Babylon.js, so this is an adaptation onto glTF-Transform, not a copy |

**Why port the auditor instead of installing it.** The package pulls in Babylon.js and the native `canvas` module. It cannot read Draco files. Its two edge checks together can take over a minute ([README](https://raw.githubusercontent.com/KhronosGroup/gltf-asset-auditor/main/README.md)). The ideas are exactly right: a versioned JSON file of limits, and three results per check: Pass, Fail, Not Tested.

### Add when a phase needs them

| Package | Version | Licence (opened) | Class | Note |
|---|---|---|---|---|
| [watlas](https://github.com/toji/watlas) | [1.0.1](https://www.npmjs.com/package/watlas), 2025-07-03 | MIT | DEPEND | What glTF-Transform's `unwrap` is typed for. Its JS uses `new Function`, so **Node only**, never the browser |
| [xatlas-wasm](https://github.com/mode777/xatlas-wasm) | [0.2.0](https://www.npmjs.com/package/xatlas-wasm), 2026-11-09 | MIT + NOTICE | DEPEND, alternative | New, one author, no `new Function`. Keep its NOTICE file |
| [CoACD](https://github.com/SarahWeiii/CoACD) | [1.0.14](https://pypi.org/project/coacd/), 2026-08-28 | [MIT](https://raw.githubusercontent.com/SarahWeiii/CoACD/main/LICENSE) | PROCESS | Splits a shape into convex parts for collision. Python wheels for Windows x64, Linux and Apple Silicon (no Intel Mac wheel). The wheel holds only the MIT text, though the program is built with OpenVDB and TBB: read those licences before we bundle it |
| [KTX-Software](https://github.com/KhronosGroup/KTX-Software) | [4.4.2](https://github.com/KhronosGroup/KTX-Software/releases), 2025-10-04; 5.0.0-rc2 is a pre-release | [Apache-2.0, plus other licences](https://raw.githubusercontent.com/KhronosGroup/KTX-Software/main/LICENSE.md) | PROCESS | One file, `etcdec.cxx`, "is not open source" (Ericsson terms). Let the user install it. Do not bundle it before a licence review |
| [ktx2-encoder](https://github.com/gz65555/ktx2-encoder) | [0.6.0](https://www.npmjs.com/package/ktx2-encoder), 2026-07-19 | MIT; the Basis Universal encoder inside is Apache-2.0 with a NOTICE to carry | DEPEND, alternative | KTX2 in WebAssembly, no `ktx` program. Runs in Node with an image decoder we pass in (its README uses `sharp`). Has a glTF-Transform step. Small project (38 stars) |
| [draco3dgltf](https://github.com/google/draco) | [1.5.9](https://www.npmjs.com/package/draco3dgltf), 2026-10-16 | [Apache-2.0](https://raw.githubusercontent.com/google/draco/main/LICENSE) | DEPEND | Only to **read** Draco files people bring in. Never write Draco |
| [usd-core](https://pypi.org/project/usd-core/) (OpenUSD) | 26.11, 2026-10-21, Python 3.11 to 3.14 | [TOST 1.0](https://raw.githubusercontent.com/PixarAnimationStudios/OpenUSD/release/LICENSE.txt): Apache-2.0 text with a different trademark section | PROCESS | The real USD library, as an optional Python worker |
| [LightUSD](https://github.com/lighttransport/LightUSD) (was TinyUSDZ; npm `lightusd`) | [1.0.0](https://www.npmjs.com/package/lightusd), 2026-11-09 | Apache-2.0 (the LICENSE file; npm says "Apache-2.0 OR MIT") | DEPEND, trial | USD in WebAssembly, with a small validator build (1.2 MB). First stable release; 1.1.0 is a release candidate. The old npm `tinyusdz` still has 0.9.1 (2025-06) as its latest tag, with release candidates up to 0.9.10 (2026-07) |

### Do not use

| Thing | Why |
|---|---|
| [Autodesk FBX SDK](https://unity.com/legal/autodesk-fbx) (2020 terms, as published by Unity) | Proprietary. You may ship it inside a product "as is", with a set Autodesk notice in the About box (1.1.3, 1.1.5). You may not let it fall under other licence terms (2.1.5). `ufbx` removes the need |
| [assimpjs](https://www.npmjs.com/package/assimpjs) 0.0.10 (2023) | Licence is fine (MIT, over BSD assimp). The build is three years old. [assimp 6.0.5 and 6.0.6](https://github.com/assimp/assimp/releases) fix several memory bugs, one of them a buffer overflow in FBX code. Old parsers of untrusted files are a risk |
| [`fbx-parser`](https://www.npmjs.com/package/fbx-parser) 2.1.3 (2021-02) | A raw reader, not maintained |
| [model-viewer](https://github.com/google/model-viewer) 4.4.0 (Apache-2.0) | About 289 KB gzipped. Asks for three `^0.183.0`, which does not match 0.188. Its default decoders come from `gstatic.com`, which our CSP blocks |
| [Online3DViewer](https://github.com/kovacsv/Online3DViewer) 0.18.0 (MIT) | Pins three 0.176.0 exactly, so we would ship three twice. Good UI ideas: INSPIRE |
| [@needle-tools/usd](https://www.npmjs.com/package/@needle-tools/usd) 2.5.1 (MIT) | WebAssembly of 22 to 41 MB, for the browser |
| `three-usdz-loader` 1.0.9 (2024) | Stale, tied to three 0.166, and under a "Modified Apache 2.0" licence |
| `@gltf-transform/view` | Licence is fine (Blue Oak 1.0.0) but we do not need live editing |

## 3. What runs where

### Node: facts that shape the code

- glTF-Transform has one Node reader, `NodeIO`. Network reads are off by default. That is good.
- **A `.gltf` can read outside its folder.** `NodeIO.resolve` joins a file's own `uri` to the folder with `path.resolve` and does not check for `../`. A hostile `.gltf` could name any local file. **Accept `.glb` only at the door, or check every `uri` first.** (Read in the 4.5.1 source, `src/io/node-io.ts`.)
- **`simplify()` looks only at positions.** It does not weigh normals, UVs, skin weights or blend shapes. So it is fine for props and risky for characters. Call meshoptimizer's own `simplifyWithAttributes` for those, with locked vertices at face and joints, or make LODs in Blender.
- Its default error is 0.0001 of the mesh size. It can stop before it reaches the target count. The check must read the **result**, not the request.
- KTX2 writing is in the **CLI** package only, not in `functions`. It starts the `ktx` program and asks for 4.4.0 or newer ([source](https://www.npmjs.com/package/@gltf-transform/cli)). Do not install the CLI for this. It brings older copies of meshoptimizer (`~1.2.0`) and more.
- KTX-Software says the old tools, `toktx` included, are removed in the 5.0 line. `ktx create` replaces it ([releases](https://github.com/KhronosGroup/KTX-Software/releases)).
- glTF-Validator gives counts too: triangles, vertices, draw calls, skin influences. It finds format faults. It does **not** judge topology, UV overlap or budgets.

### Browser: this app's CSP

`src/lib/security/csp.ts` today: `script-src` has no `'wasm-unsafe-eval'`. `connect-src` is `'self'` plus one tldraw URL.

| Need | What happens now |
|---|---|
| Draco, Meshopt or KTX2 decoding in the page | **Blocked in production.** In development the policy adds `'unsafe-eval'`, which lets WebAssembly run, so **this works in `npm run dev` and fails in the real build**. A `script-src` without `'wasm-unsafe-eval'` stops WebAssembly ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy)) |
| Textures packed inside a GLB | **Expected to fail by default.** `GLTFLoader` turns each into a `blob:` address and `ImageBitmapLoader` calls `fetch()` on it. `connect-src` has no `blob:`. But `img-src` **does** allow `blob:`, so a loader plugin that sets `parser.textureLoader` to a plain `TextureLoader` (an `<img>`, no `fetch`) should work. Read in the 0.188 source; not run in a browser |
| three.js itself | Fine. No `eval` in the builds or loaders we need |

**Best answer: a preview copy made in Node.** Write an uncompressed `.gltf`, its `.bin` and small WebP images. Serve them from our own route by hash. The browser needs no WebAssembly and no `blob:` fetch. The policy stays as it is.

**Simpler second choice:** one uncompressed preview `.glb` with the loader plugin above. One file instead of three or more. Try both in the first viewer subphase, against the production build, and keep the one with zero violations.

### Viewer: three.js alone first

| Piece | Size, gzipped, before minifying (comments removed) |
|---|---|
| three (`core` + `module`) | about 250 to 275 KB (0.188 ships no minified build) |
| `GLTFLoader` + `OrbitControls` (comments kept) | about 35 KB |
| React Three Fiber 9.8.2 | about 145 to 160 KB more |

- The lightest routes load about 306 KB (7 of 47). The middle one loads about 405 KB, and book pages 426 to 524 KB (`scripts/bundle-budget.json`, recorded sizes), with 10 % room. So the viewer must load late, through `next/dynamic` with `ssr: false`, as tldraw does. `scripts/check-build.js` must refuse three in any first load.
- [React Three Fiber](https://github.com/pmndrs/react-three-fiber) 9.8.2 ([MIT](https://raw.githubusercontent.com/pmndrs/react-three-fiber/master/LICENSE), opened) asks for React `>=19 <19.4`. This repo has `^19.3.1`. **A normal React update to 19.4 would break the install.**
- [drei](https://github.com/pmndrs/drei) 10.7.9 (MIT, opened) brings MediaPipe, hls.js and other extras. Its `useEnvironment` presets come from a CDN, which our CSP blocks.
- One model on a turntable does not need React Three Fiber. Use plain three.js in one component. Reconsider when the app edits whole scenes.

## 4. What the engines take in

| Feature in a GLB | Unity, [glTFast 6.22](https://docs.unity3d.com/Packages/com.unity.cloud.gltfast@6.22/manual/features.html) | Unreal, built-in importer |
|---|---|---|
| Plain mesh, PNG or JPEG | yes | [yes](https://dev.epicgames.com/documentation/en-us/unreal-engine/importing-gltf-files-into-unreal-engine), `.glb` and `.gltf` |
| Draco | only with an extra package | **probably yes, from 5.4.** Epic's [parser list for 5.9](https://dev.epicgames.com/documentation/unreal-engine/API/Plugins/GLTFCore/GLTF__EExtension) has `KHR_DracoMeshCompression`, and a [forum answer](https://forums.unrealengine.com/t/googles-draco-library-integrated-into-ue-5-1-1/1315298) (2024-03-04, by `UE_FlavienP`) says it was added for 5.4. The user manual does not say so: [its page](https://dev.epicgames.com/documentation/en-us/unreal-engine/gltf-file-format-support-in-unreal-engine) covers the *exporter* only |
| Meshopt | import only, extra package | **not in the 5.9 parser list** |
| KTX2 | import only, extra package | **not in the 5.9 parser list** |
| WebP | **no**, an explicit error since 6.17 | **not in the 5.9 parser list** |
| LODs inside the file (`MSFT_lod`) | **no**, "not investigated yet" | **not in the 5.9 parser list** |
| More than 4 bone weights | up to 4 per vertex | **cut to 4** in 5.8, by a [bug report](https://forums.unrealengine.com/t/interchange-gltf-importer-truncates-skeletal-mesh-bone-influences-to-4-per-vertex/2745391) that Epic has open |

**A missed option for Unity: [UnityGLTF](https://github.com/KhronosGroup/UnityGLTF)** from Khronos. [MIT](https://raw.githubusercontent.com/KhronosGroup/UnityGLTF/main/LICENSE), opened; 2.3k stars; release 2.25.1 (27 Nov, no year shown). It reads and writes `MSFT_lod`, so one GLB can hold all LODs. It can live beside glTFast. glTFast takes the import unless a file is set to use UnityGLTF. Class: DEPEND, optional, inside the Unity project. glTFast stays the default because Unity makes it.

So an engine-ready GLB is: no compression, PNG or JPEG only, one file per LOD. Or use FBX, where both engines read LODs. Unreal's FBX path is built on FBX 2020.2 ([Epic](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-static-mesh-pipeline-in-unreal-engine)).

## 5. Axes and units (corrects the reference roadmap)

The roadmap says: "Z-up for Unreal/Blender vs. Y-up for Unity/Maya". The up axes are right. **But Blender and Unreal are not the same, and Unity and Maya are not the same.** In each pair the handedness and the unit differ. A plain rotation cannot fix handedness. One axis must be mirrored and the triangle order reversed.

| | Up | Hand | Forward | Unit | Source |
|---|---|---|---|---|---|
| glTF | +Y | right | front faces +Z, left side is +X | metre, radians | [spec](https://raw.githubusercontent.com/KhronosGroup/glTF/main/specification/2.0/Specification.adoc) |
| Blender | +Z | right | a model's front faces **-Y**. Blender's manual calls the system "Y Forward", because the front *view* looks along +Y: same fact, opposite word | metre by convention; scene unit scale can change it | up: [manual](https://docs.blender.org/manual/en/3.1/editors/3dview/navigate/viewpoint.html); front: [FBX page](https://docs.blender.org/manual/en/dev/files/import_export/fbx_legacy.html) (search extract only, the site refused the fetch) |
| Maya | +Y default, may be Z | right | none fixed; +Z is common | centimetre default | [Unity's Maya note](https://support.unity.com/hc/en-us/articles/10706367652756-Why-does-the-imported-FBX-model-look-different-from-other-applications), [Autodesk settings](https://help.autodesk.com/cloudhelp/2025/ENU/Maya-Basics/files/GUID-4D653DC9-57AA-4D8B-987A-5B7A9735CAF0.htm) |
| Unreal | +Z | **left** | +X, right is +Y | **centimetre** | [axes](https://dev.epicgames.com/documentation/en-us/unreal-engine/coordinate-system-and-spaces-in-unreal-engine), [units](https://dev.epicgames.com/documentation/en-us/unreal-engine/units-of-measurement-in-unreal-engine) |
| Unity | +Y | **left** | +Z, right is +X | metre | [axes](https://docs.unity3d.com/Manual/QuaternionAndEulerRotationsInUnity.html), [1 m = 1 unit](https://docs.unity.com/en-us/engine/current/manual/assets-and-media/asset-types/models/importing/fbximporter-model) |
| USD | Y or Z, stored in the file; default Y | right | not set by `upAxis` | stored in the file; **0.01 (cm) if missing** | [up](https://openusd.org/release/api/group___usd_geom_up_axis__group.html), [units](https://openusd.org/release/api/group___usd_geom_linear_units__group.html) |

Position maths (**ours**, worked out from the table; prove each with a test model):

| From to | Map |
|---|---|
| Blender to glTF | `(x, z, -y)` |
| Maya Y-up to glTF | `(x, y, z) / 100` |
| glTF to Unity | `(-x, y, z)`, reverse triangle order |
| glTF to Unreal, front goes to +X | `(z, -x, y) * 100`, reverse triangle order |
| glTF to Unreal, plain swap | `(x, z, y) * 100`, reverse triangle order; front ends up on +Y |

Both Unreal maps are valid. They differ by a 90 degree turn. Unity's map is confirmed: glTFast [inverts X](https://docs.unity3d.com/Packages/com.unity.cloud.gltfast@6.5/manual/UpgradeGuides) so that +Z stays the front. For Unreal, Epic's API page says only "from glTF right-handed and Y-up to left-handed and Z-up" ([5.9](https://dev.epicgames.com/documentation/unreal-engine/API/Plugins/GLTFCore/FAccessor/GetCoordArray)). It does not name the front. For FBX there is a switch: **Force Front XAxis** uses "the front X axis instead of -Y axis" ([options](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-import-options-reference-in-unreal-engine)). Set it by script and record it. Measure both routes.

- **Unreal's new "LUF" axes.** Epic is moving its Fortnite editor to Left-Up-Forward. For Unreal itself Epic says "not immediately", with no date ([FAQ](https://forums.unrealengine.com/t/left-up-forward-luf-coordinate-faq/2545512)). Store the axis system by name with the engine version. Never hard-code it.
- **FBX files differ by maker.** The ufbx manual says Blender files often carry a scale of 100 on top nodes, and Maya files bake centimetres into the mesh. It has two different modes for them ([page](https://ufbx.github.io/elements/nodes)). Record the exporter's name.
- Unity's "Bake Axis Conversion" is a per-file import setting. Set it by script and record it. Otherwise the root gets an odd rotation.
- **Convert once.** Never both at export and at import.

## 6. Naming, LODs, collision

### Names

| | [Epic's own page](https://dev.epicgames.com/documentation/unreal-engine/recommended-asset-naming-conventions-in-unreal-engine-projects) | [Allar style guide](https://github.com/Allar/ue5-style-guide) |
|---|---|---|
| Pattern | `Prefix_Name_Descriptor_Variant` | same idea |
| Static mesh | `SM_` | **`S_`** |
| Skeletal mesh / skeleton | `SK_` / `SKEL_` | `SK_` / `SKEL_` |
| Material / instance | `M_` / `MI_` | `M_` / `MI_` |
| Texture | `T_` | `T_`, then `_D _N _R _A _O _B _E _M _S` |
| Animation / physics | `AS_` / `PHYS_` | **`A_`** / `PHYS_` |

- Allar's guide: [MIT](https://raw.githubusercontent.com/Allar/ue5-style-guide/main/LICENSE), opened, copyright 2016 Gamemakin LLC, 6.4k stars. We may port its rules with credit. Its `main` branch is still about Unreal 4. The page points to a `v2` branch for 5.
- The two sources disagree on static meshes and on animations. **Default to Epic's `SM_` and `AS_`.** Names are a rule file per project, not code.
- Allar's hard rules we can lint: every mesh has UVs, lightmap UVs do not overlap, every mesh has collision, texture sides are powers of two (not UI), no side over 8192 (without "a very explicit reason").
- **Unity has no official prefix list that we found.** It says: write your own rules down and keep to them ([Unity](https://unity.com/how-to/organizing-your-project)). Use the same names in both engines, less the prefix if the owner likes.

### LODs

| Target | Way | Catch |
|---|---|---|
| Unity LOD Group | meshes named `Name_LOD0`, `Name_LOD1` in one FBX build the group on import ([manual](https://docs.unity3d.com/6/Documentation/Manual/importing-lod-meshes.html)) | name rule documented for FBX |
| Unity Mesh LOD (6.2 and later) | made on import, one vertex buffer | Triangles only. Ignores skin weights and blend shapes. Do not mix with LOD Group ([limits](https://docs.unity.com/en-us/engine/current/manual/analysis/graphics-performance-profiling/lod/mesh-lod/mesh-lod-introduction)) |
| Unreal, Nanite | static meshes: no LODs needed ([Epic](https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-virtualized-geometry-in-unreal-engine)) | DirectX 12 with SM6 class hardware. Opaque and masked only. No blend shapes. **Skeletal meshes can be Nanite too** (5.9 page), and then have no geometry LODs either |
| Unreal, classic | LODs from FBX, same pivot, same space | for mobile, blend shapes, see-through materials |

So **LODs are not always a duty**. The project's target profile must say which way applies. A missing LOD is a fault only then.

### Collision

- Unreal reads `UBX_`, `UCP_`, `USP_`, `UCX_` + exact mesh name + `_00` ([Epic](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-static-mesh-pipeline-in-unreal-engine)). `UCX_` must be closed and convex. In a GLB, a [2026-08 bug report for 5.8](https://forums.unrealengine.com/t/collisions-not-imported-with-glb-gltf-using-import-into-level/2747472) says `UCX_` works with "Import" and is lost with "Import Into Level". An older post (2023) says it did not work at all. So use "Import", and test it. Boxes, capsules and spheres must not have edited vertices.
- Unity reads no such names by default, as far as we found (a [Unity forum answer](https://discussions.unity.com/t/collision-import-naming-convention/860023) agrees; no manual page says it). It has "Generate Colliders", which Unity says to avoid on moving things. We need a small import script in the project that turns `UCX_` parts into convex colliders.
- **Name order trap.** Unreal wants `UCX_SM_Crate_00`. Unity wants `SM_Crate_LOD0`. One exporter must write both from the manifest. Never trust names typed in a scene.

## 7. Texture packing

| Target | R | G | B | A | Source |
|---|---|---|---|---|---|
| glTF metal-rough | unused | roughness | metal | unused | [spec](https://raw.githubusercontent.com/KhronosGroup/glTF/main/specification/2.0/Specification.adoc) |
| glTF occlusion | occlusion | | | | same |
| **ORM** (one file for both) | occlusion | roughness | metal | | follows from the two rows above; common in Unreal |
| Unity HDRP mask map | metal | occlusion | detail mask | **smoothness** | [HDRP](https://docs.unity3d.com/Packages/com.unity.render-pipelines.high-definition@17.3/manual/Mask-Map-and-Detail-Map.html) |
| Unity URP packed | metal | occlusion | unused | **smoothness** | [URP](https://docs.unity3d.com/Manual/urp/shaders-in-universalrp-channel-packed-texture.html) |

- Smoothness is `1 - roughness`. Convert per pixel in `sharp`. This is easy to test by byte.
- These maps and normal maps are **linear**, not sRGB. Base colour and emissive are sRGB. A wrong flag looks like a bad model.
- Normal maps: glTF is +Y (green up). Unity is +Y: "Unity uses Y+ normal maps, sometimes known as OpenGL format" ([manual](https://docs.unity.com/en-us/engine/current/manual/materials-and-shaders/built-in/shader-built-in-configure-properties/standard-shader-texture-maps/material-parameter-normal-map/map)). Unreal is -Y; for that we found only forums, for example [this one](https://forums.unrealengine.com/t/opengl-or-directx-for-normal-maps/1931367). Store +Y and flip for Unreal once, in one place.
- **ORM is the master. The mask map is made from it.** Never keep both by hand.

## 8. Pipeline systems: ideas to learn from

| System | Licence (file opened) | State | Class | Idea |
|---|---|---|---|---|
| [AYON core](https://github.com/ynput/ayon-core) | [Apache-2.0](https://raw.githubusercontent.com/ynput/ayon-core/develop/LICENSE) | active: 1.11.0, 17 Dec (no year shown); 82 stars | PORT (small parts; it is Python, so really a rewrite with credit) | **Product, then version, then representations.** One version has several files (GLB, FBX, preview). "Integrate" copies from a staging folder last |
| [OpenPype](https://github.com/ynput/OpenPype) | MIT (repo page only) | **archived 2024-09-20** | INSPIRE | Replaced by AYON |
| [Pyblish](https://github.com/pyblish/pyblish-base) | [LGPL-3.0](https://raw.githubusercontent.com/pyblish/pyblish-base/master/LICENSE.txt) | 1.8.12, 2024-06 | INSPIRE | **Collect, validate, extract, integrate**, in that order. Nothing is written until all checks ran |
| [Prism Pipeline](https://github.com/PrismPipeline/Prism) | [LGPL-3.0](https://raw.githubusercontent.com/PrismPipeline/Prism/development/license-LGPL.txt) | 400 stars | INSPIRE | Local-first project folders |
| [Kitsu](https://github.com/cgwire/kitsu) and [Zou](https://github.com/cgwire/zou) | [AGPL-3.0](https://raw.githubusercontent.com/cgwire/kitsu/main/LICENSE), [AGPL-3.0](https://raw.githubusercontent.com/cgwire/zou/main/LICENSE) | 823 and 204 stars | INSPIRE | Review words: to do, in progress, waiting, **retake**, done. "Retake" is a state of its own |
| [OpenAssetIO](https://github.com/OpenAssetIO/OpenAssetIO) | [Apache-2.0](https://raw.githubusercontent.com/OpenAssetIO/OpenAssetIO/main/LICENSE) | 355 stars | INSPIRE | Refer to an asset by **identity, not path** |
| [distill](https://github.com/amethyst/distill) | Apache-2.0 or MIT (repo page only) | last activity unknown | INSPIRE | Asset UUID kept through renames; import cache keyed by content hash; dependencies as UUIDs |
| "Nexus" | none | | AVOID | **We found no open source pipeline by this name** that fits. Hits were a paid Blender-to-Godot add-on with an MIT importer, and a hosted service |

We need none of these as a dependency. AYON expects a server and a Python launcher.

## 9. The asset manifest (**ours**)

**One small JSON file per asset, not one big `asset-manifest.json`.** The roadmap's single file will conflict on every Git merge. A database table is the working copy. The files are the portable record.

```
<project>/.inkquisitor/assets/<assetId>.json     one per asset, in Git
<project>/.inkquisitor/blobs/sha256/ab/abcd...   the bytes, out of Git or in LFS
```

| Group | Field | Rule |
|---|---|---|
| Identity | `schemaVersion`, `assetId` | the id never changes; names and paths may |
| | `key`, `kind` | `crate_large`; static mesh, skinned mesh, texture set, material, clip, audio |
| Story link | `bibleElementId`, `bibleVersionId` | **ids only.** No bible text in a file that goes to Git |
| | `briefHash` | hash of the approved brief |
| Target | `targetProfileId`, `budgetClass` | `unreal-desktop-nanite` + `prop.medium` |
| Version | `version`, `parentVersion`, `createdAt` | append only |
| Files | `representations[]`: `role`, `format`, `sha256`, `bytes`, `path` | roles: source, master, engine-unity, engine-unreal, preview, sheet |
| Space | `upAxis`, `handedness`, `forward`, `metersPerUnit` | per file. Never guessed |
| Content | `meshes[]`, `lods[]`, `collision[]`, `materials[]`, `textures[]`, `skeletonId`, `clips[]` | names and counts **as measured** |
| Depends on | `dependsOn[]`: `assetId`, `version`, `sha256`, `why` | no loops |
| Recipe | `tool`, `toolVersion`, `operation`, `parametersHash`, `inputs[]`, `recipeHash` | the build key |
| Origin | `originType`: made, generated, imported; `provider`, `modelId`, `aiCallId` | needed for store disclosure forms |
| | `licence`, `licenceUrl`, `author`, `sourceUrl`, `obtainedAt` | an imported asset with none of these cannot ship |
| Checks | `checkSetVersion`, `checkSetHash`, `results[]` | section 11 |
| Decisions | `approvedBy`, `approvedAt`, `waivers[]` with a reason | a person, never the model |

**Content addressing rules**

- `sha256` is over the exact bytes. It proves a file did not change.
- **Do not expect the same bytes twice from Blender or Maya.** Reuse a result when `recipeHash` matches: the inputs' hashes + tool and version + operation + parameters + our pipeline version.
- Our own Node steps should give the same bytes each time. Test that with golden files, as the exporter does today.
- Write to a staging folder, hash, check, then rename into place. A crash leaves no half asset.
- File names can hold story words, for example `SM_CastleOfElric`. Say so before a project folder is shared.
- C2PA (signed "content credentials") for GLB: we could not confirm the standard covers it. The [Rust C2PA library's handler list](https://docs.rs/crate/c2pa/0.84.0/source/src/asset_handlers/README.md) (0.84.0) has no GLB or glTF. It does have a sidecar file kind. Do not promise it.

## 10. Asset states (**ours**)

Two separate things. Do not mix them.

**The asset (the plan):** `DRAFT` to `LOCKED` (the author approved the brief) to `RETIRED`.

**A version (the bytes):**

| State | Goes to | Who |
|---|---|---|
| `REGISTERED` bytes stored and hashed | `CHECKING` | code |
| `CHECKING` | `CHECKED` or `CHECK_FAILED` | code |
| `CHECK_FAILED` | a **new** version, or `REJECTED` | agent or person |
| `CHECKED` | `APPROVED`, `RETAKE`, `REJECTED` | **person only** |
| `RETAKE` with a note | a new version | agent or tool |
| `APPROVED` | `SUPERSEDED` when a newer one is approved | code |

- `CHECKED` means no blocking check failed. Warnings may remain, and are shown.
- An automatic repair loop has a limit (the roadmap allows 5 tries for compile errors; the same cap is fine) and **makes a new version each time**. It never edits an old one.
- **"Stale" is worked out, not stored.** A version is stale when a dependency, the brief or the bible entry has a newer version. The app already has this idea in its stale flags.
- **"In the engine" is not a state.** It is a receipt: version, engine, project, engine path, import settings hash, measured size and counts, time. One asset may be in Unity and Unreal at once.
- An approval is for one hash. Changed bytes lose it.

## 11. The check list, with limits as data (**ours**)

One JSON file per target profile. It has a version and a content hash, as the interview packs have. Each limit carries `value`, `unit`, `severity`, `source`, `reviewedAt` and `reviewedBy`, like `genre-word-ranges.json`. The code holds none of these numbers.

Results: `PASS`, `WARN`, `FAIL`, `NOT_APPLICABLE` (with the rule that says so), `NOT_ASSESSED` (with the reason). **A version with a blocking check `NOT_ASSESSED` cannot be `CHECKED`.** An empty scene is `NOT_ASSESSED`, not a pass.

Numbers with a source:

| Limit | Value | Source |
|---|---|---|
| Whole view, mobile, Unreal | 500,000 triangles and 700 draw calls at most | [Epic](https://dev.epicgames.com/documentation/en-us/unreal-engine/performance-guidelines-for-mobile-devices-in-unreal-engine). Old: it names iPad 4 and iPad Air |
| Web product models | 100,000 triangles, 5 materials, 5,120 KB, textures 512 to 2048 | [Khronos auditor defaults](https://raw.githubusercontent.com/KhronosGroup/gltf-asset-auditor/main/README.md). For shops, not games |
| Texture side | 8192 at most | Allar |
| Unity 16-bit index | splits above 64k vertices when set to 16 bit; "Auto" picks 32 bit | [Unity](https://docs.unity.com/en-us/engine/current/manual/assets-and-media/asset-types/models/importing/fbximporter-model) |

The checks. Starting values are guesses for the owner to review, except where the table above gives a source.

| # | Check | Tool | Start value | Severity |
|---|---|---|---|---|
| 1 | Opens; format has no errors | glTF-Validator | 0 errors | fail |
| 2 | Not empty | glTF-Transform | at least 1 triangle | not assessed |
| 3 | File size, counts and texture pixels before the full read | header read | 512 MB; 5 M triangles; 16384 px | fail |
| 4 | Finite numbers, no zero-size triangles | ours | 0 NaN; under 0.1 % | fail / warn |
| 5 | Real size against the brief | ours | within 10 % per axis | fail |
| 6 | Root transform clean | ours | rotation 0.01 degree, scale 0.0001 | fail static, warn rigged |
| 7 | Pivot | ours | base centre, within 1 cm; or as the brief says | warn |
| 8 | Triangles per LOD | Validator | from `budgetClass` | fail |
| 9 | LOD chain | ours | each at most 60 % of the last; bounds within 2 % | fail if the profile uses LODs |
| 10 | Materials and draw calls | Validator | 2 per prop, 4 per character | warn |
| 11 | Open or non-manifold edges | ported logic | 0 for "solid" kinds | warn; not for cloth, leaves, cards |
| 12 | Reversed faces | ours | volume above 0, for closed meshes | fail |
| 13 | Has normals, tangents if a normal map is used | glTF-Transform | present | fail |
| 14 | UVs present; UV0 in range or marked as tiling | ours | present | fail |
| 15 | Lightmap UVs do not overlap; gutter | ported logic | 0 overlap; 2 px at 512 | fail if light is baked |
| 16 | Texel density | ported logic | 512 px per metre, plus or minus 50 % | warn |
| 17 | Texture sides | sharp | power of two; at most 2048 by default | fail |
| 18 | Texture channels and colour space | sharp + ours | matches the target's packing | fail |
| 19 | Collision | Manifold | present; closed; convex; at most 8 parts of 64 vertices | fail if solid |
| 20 | Skin | Validator + ours | at most 4 weights (both glTF importers stop at 4, section 4); sums to 1 within 0.001; skeleton names exact | fail |
| 21 | Clips | ours | length and names as listed; loop ends match | fail |
| 22 | Names | rule file | matches the project's rules; unique ignoring case | fail |
| 23 | No outside links | ours | 0 `http`, 0 absolute paths, 0 `../` | fail |
| 24 | Origin and licence present | manifest | all required fields | fail before shipping |
| 25 | **Round trip in the real engine** | engine adapter | size within 0.1 %; same counts; front marker faces the right way | fail |
| 26 | Look check on four views | picture reader | a note only | never blocks, never passes |

Check 25 is the one that proves the axis and unit work. Make a **marker model** for it: an L-shaped block, 1 x 2 x 3 m, with one arrow and one colour per side. Send it through every route in every release. Check 26 gives advice. A model's opinion must not move a state.

**Security of parsing.** Mesh and image files are untrusted, and the parsers are C and WebAssembly. Never run them on the request's thread. Use a bounded worker with a deadline and a memory watch, as `src/lib/sources/parse-worker.ts` does for documents, and a separate process for native programs such as our ufbx helper. LightUSD's own page says to isolate hostile files ([page](https://github.com/lighttransport/LightUSD)). ufbx had two memory advisories this year, which proves the point.

## 12. What this means for the roadmap

1. **Build the checks before any generator.** Order: contracts and marker model; GLB master and validator; limits as data; preview; manifest and states; then Blender, then an engine round trip.
2. **Replace "compress with Draco, Meshopt and KTX2" with "make the engine-ready GLB plain".** Keep compression as an optional web export much later.
3. **Replace the axis bullet with the table in section 5.** Add handedness, forward, units, and "convert once". Name the LUF risk.
4. **Add the preview copy.** It keeps the CSP unchanged. Add a browser test with zero CSP violations, **against the production build** (the development policy is looser and hides the fault).
5. **Use plain three.js for the viewer.** Load it late. Add a first-load ban and a budget line. No React Three Fiber until a scene editor needs it.
6. **Split the manifest** into one file per asset, with ids and hashes, no bible text.
7. **Port, do not install, the Khronos auditor.** Give it NOTICE and `docs/carve-manifest.md` rows. Do the same for any Allar rule text. The rows go in its "Third-party assets" table, which already records upstream, version or commit, and licence (it holds fonts and a seccomp profile today). Retitle it so it plainly covers code too.
8. **Pin exactly:** three, `@types/three`, meshoptimizer, glTF-Transform, glTF-Validator. Any of them can change bytes, so a move is a new pipeline version and new golden files.
9. **USD waits.** Start with our own JSON for level layout. Add `usd-core` as an optional worker when a real USD hand-off exists. A USD file with no unit means centimetres.
10. **Hardening for this phase:** hostile files (bad `uri`, zip-bomb textures, huge counts, NaN), same bytes on Windows, macOS and Linux, a crash in the middle of a publish, renamed assets, two tools writing at once, a check set changed after approval.

## 13. Could not verify

- By test: that Unreal's glTF importer reads Draco, and refuses Meshopt, KTX2 and WebP. We have Epic's parser list and forum posts, not an import. The same for `UCX_` names inside a GLB.
- Which of the two axis maps Unreal's glTF importer uses. Blender's manual pages refused our fetch, so its front direction rests on a search extract of the official page.
- Normal map direction in Unreal from an official page. Only forums were found. (Unity's is now confirmed.)
- That a `blob:` fetch fails under today's CSP, and that the `TextureLoader` plugin avoids it. The policy and the three.js source say so. No browser test was run.
- Unity's lack of `UCX_` support. We found no page that says it either way.
- Viewer sizes are from published files, gzipped but not minified. The real chunk will be smaller. Measure it in Build.
- The FBX SDK terms were read on Unity's page for the 2020 SDK, not on Autodesk's site.
- Licences of OpenPype and distill come from their repo pages. The files were not opened.
- Release years and last commits of AYON core, Prism, Kitsu, Zou, OpenAssetIO and distill. GitHub pages did not show them.
- The year of assimp 6.0.6 (the page says "09 Nov") and of KTX 5.0.0-rc2 ("17 August").
- C2PA support for GLB.
- An official triangle budget per prop or character, from Epic or Unity. We found none.

## Verification

*Second pass, 2026-12-28, by a separate checker told to assume the report was wrong. Sources were opened again. npm packages were unpacked and read, never run.*

**Wrong, now corrected**

| Was | Is |
|---|---|
| "Most routes load about 306 KB" | Only 7 of 47 do. The middle route is about 405 KB, book pages 426 to 524 KB |
| Unreal's Draco import "not documented" | Epic's 5.9 API lists `KHR_DracoMeshCompression` in the import parser. It lists no Meshopt, KTX2, WebP or `MSFT_lod` |
| Packed GLB textures need a preview copy | Only with the default loader. `img-src` already allows `blob:`, so a small plugin should do |
| WebAssembly "blocked" by the CSP | In production. The development policy lets it run, which would hide the fault |
| Unity's normal map direction known "only from forums" | Unity's manual states Y+ |
| glTFast's axis map unknown | Its upgrade guide says it inverts X |
| `fbx-parser` last released 2022 | 2021-02-12 |
| npm `tinyusdz` "stopped" in 2025-06 | Release candidates went on to 2026-07-14 |
| Unread libvips licence | LGPL-3.0-or-later. It matters for a desktop build |
| Allar names "not checked" | `SKEL_`, `A_`, `PHYS_`. Its `A_` differs from Epic's `AS_` |

**Added:** two ufbx memory advisories and a minimum version; UnityGLTF as a second Unity importer that reads LODs; Nanite skeletal meshes; the four-weight limit in both glTF importers; the "Force Front XAxis" switch; the Babylon.js tie in the auditor's code; the older meshoptimizer that `@types/three` brings; CoACD's unread OpenVDB and TBB licences.

**Checked again and right**

- Every npm and PyPI version and date in section 2, except the two above.
- Licence files: glTF-Transform, glTF-Validator, meshoptimizer, three, Manifold, ufbx, gltf-asset-auditor, watlas, xatlas-wasm, ktx2-encoder, Draco, CoACD, KTX-Software (with the `etcdec.cxx` clause), OpenUSD, LightUSD, assimpjs, drei, React Three Fiber, Allar, AYON core, Pyblish, Prism, Kitsu, Zou, OpenAssetIO.
- In source: `NodeIO.resolve` has no `../` check; `simplify()` passes positions only, default error 0.0001; the CLI needs `ktx` 4.4.0; watlas uses `new Function`.
- Epic's prefixes, collision names, FBX 2020.2, mobile limits, left hand and Z up. Unity's packed-map channels, Mesh LOD limits, 16-bit rule and `_LODn` names. glTF's axes, units and texture channels. USD's 0.01 fallback. The LUF answer ("Not immediately", no timeline).
- In this repository: the CSP lines, React `^19.3.1`, `sharp` 0.35.5 in the lock, `ssr: false` for tldraw, the 10 % headroom, the `reviewedAt` and `reviewedBy` pattern, the "Third-party assets" table.
- The axis maths in section 5: directions and mirror sign worked out again by hand. Still to be proved with the marker model.

**Not checked again:** the licences of model-viewer's and Online3DViewer's dependencies; star counts not listed above; Unity's organisation page; Autodesk's Maya page. The Autodesk FBX clauses were seen in short extracts only.
