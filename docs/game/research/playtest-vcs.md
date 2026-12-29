# Playtesting and version control on the local machine

*Researched and checked against sources 2026-12-28 (what changed: [Verification](#verification)). A dated record, not maintained.*

Scope: how the local application checks what an agent built (playtest), and how it can always undo what an agent did
(checkpoint and rollback) without touching the user's own version control.

Marks: **[ran]** = tried on this machine with Git 2.43.0 and Git LFS 3.8.1 in a scratch folder. **UNVERIFIED** = not
confirmed from a primary source. Everything else has a link.

## 1. The short answers

1. **The reference roadmap's "checkpoint commit" is wrong.** A commit moves the user's branch, sweeps up half-done
   work, runs hooks and signing, and ends in their pushed history. Replace it (section 4).
2. **Make the checkpoint our own.** Store file copies by content hash, outside the project, with a manifest. It is one
   mechanism for Git, Perforce, other systems and no system at all. Git is then only a helper.
3. **A hidden Git ref with a temporary index does work, but is not safe enough alone.** It left HEAD, index and stash
   untouched **[ran]**. Then a plain `git lfs prune` destroyed its large files **[ran]**.
4. **Perforce shelving is not a private checkpoint.** It writes to the shared server, other users can read it, and it
   takes only files that are already open.
5. **Unreal has a File Sandbox plugin (Beta in 5.9)** that redirects the editor's writes and can persist or drop them. It is the best
   Unreal route found. It covers content mount points only, so it adds to our checkpoint and does not replace it.
6. **"unity-mcp Autopilot" is not a unity-mcp feature.** It is a separate product, `ramenvr/autopilot`, advertised in a
   banner on that page. Its own-key mode needs a third party's key.
7. **Vision models are not a pass/fail gate for glitches.** The best figures we found are 82.8 % on "is there a glitch in this image" and 45.2 % on
   before/after comparison. Use engine tests and pixel comparison to decide. Use the model to describe and triage.
8. **Even `git status` can run a program from the project's own settings.** Turning off `core.fsmonitor` and hooks is not enough **[ran]**. Read a
   project with the safe commands in section 4.3, not with `status` or `diff`.
9. **Unity already ships agent checkpoints** in its own AI Assistant: a Git snapshot kept outside the project. Its published bugs are the best
   test list we have (section 4.6). It is prior art for the design, not something we can call.

## 2. Playtest: what exists

### 2.1 Engine-native (first choice)

| Tool | Licence | Facts | Class |
|---|---|---|---|
| Unity Test Framework | Unity Companion License ([page](https://docs.unity3d.com/Packages/com.unity.test-framework@1.4/license/LICENSE.html)) | `-runTests -batchmode -projectPath -testPlatform EditMode/PlayMode -testResults out.xml`; NUnit XML; `-quit` is not supported while tests run ([docs](https://docs.unity.com/en-us/engine/6000.3/manual/programming-environment/test-framework-introduction/reference-command-line)) | PROCESS |
| Unity Graphics Test Framework | Unity Companion License ([page](https://docs.unity3d.com/Packages/com.unity.testframework.graphics@9.0/license/LICENSE.html)) | `com.unity.testframework.graphics` 9.0.0-pre.43, a **pre-release**. `ImageAssert`, reference images by platform, heat maps, DeltaE, tiled DeltaE, PSNR and SSIM ([what is new](https://docs.unity3d.com/Packages/com.unity.testframework.graphics@9.0/manual/whats-new/whats-new-9.html)) | PROCESS, optional; it would be added to the user's project, so ask |
| Unreal Automation tests | Unreal Engine EULA | `-ExecCmds="Automation RunTest A+B;Quit" -ReportExportPath="dir"` writes JSON and HTML; `-ResumeRunTest` resumes after a crash ([docs, 5.9](https://dev.epicgames.com/documentation/unreal-engine/run-automation-tests-in-unreal-engine)) | PROCESS |
| Unreal Gauntlet | Unreal Engine EULA | `RunUAT RunUnreal -test=UE.EditorAutomation -runtest=X -project=… -build=editor`; packaged builds use `UE.TargetAutomation` ([docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/running-gauntlet-tests-in-unreal-engine)) | PROCESS |
| Unreal screenshot comparison | Unreal Engine EULA | Functional Screenshot Test actor; tolerance presets; ground truth by platform, RHI and shader model. **"Add New" is greyed out without a source control connection** ([docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/screenshot-comparison-tool-in-unreal-engine)) | PROCESS |
| Unreal MCP (Epic) | Unreal Engine EULA | Experimental; `http://127.0.0.1:8000/mcp`; can run automation tests; **no authentication** ([docs](https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor)) | PROCESS |

Traps:

- **Unity opens a project once.** "You can't open a project in batch mode while the Editor has the same project open" ([Unity 6000.6 manual](https://docs.unity.com/ko-kr/engine/6000.6/manual/unity-editor/command-line-arguments/editor)).
  With the editor open, run tests through the bridge. Use batch mode when it is closed.
- **Do not trust Unity's exit code alone.** The test page says there is no common definition; the general page gives code 1 for an exception or a failed operation. Parse the XML. A missing or
  empty XML is "not assessed", never a pass (house rule 6).
- **`-NullRHI` draws nothing.** Logic tests may use it. Screenshot tests need a real GPU. That rule is ours, from what
  the switch does. No Epic page states it in these words.
- **A name filter that matches nothing** gives "No automation tests matched" ([forum](https://forums.unrealengine.com/t/ue5-3-does-not-find-automation-tests-through-command-line/1747873)). Compare the number run with the number expected.

### 2.2 Drivers, bots and learning agents

| Repo | Licence (file opened) | Latest seen | Class | Use |
|---|---|---|---|---|
| [CoplayDev/unity-mcp](https://github.com/CoplayDev/unity-mcp) | MIT ([LICENSE](https://raw.githubusercontent.com/CoplayDev/unity-mcp/main/LICENSE)) | v10.4.0, 2026-12-27 | PROCESS | Runs tests in the open editor |
| [FunplayAI/funplay-unity-mcp](https://github.com/FunplayAI/funplay-unity-mcp) | MIT ([LICENSE](https://raw.githubusercontent.com/FunplayAI/funplay-unity-mcp/main/LICENSE)) | v0.8.2 named in README; 338 stars | PROCESS / INSPIRE | Play mode, key and mouse input, Game View capture, `run_tests`; silent MP4 on Windows and macOS. Loopback only; no token or login described |
| [ramenvr/autopilot](https://github.com/ramenvr/autopilot) | Apache-2.0 ([LICENSE](https://raw.githubusercontent.com/ramenvr/autopilot/main/LICENSE)) | 985 stars; no version shown | INSPIRE now, PROCESS later as an opt-in | Unreal 5.4–5.8, Unity 6, Godot 4.7+, Roblox Studio; Windows and macOS. Bundled fonts are OFL. See 2.3 |
| [AltTester-Unity-SDK](https://github.com/AltTester/AltTester-Unity-SDK) | **GPL-3.0** ([LICENSE](https://raw.githubusercontent.com/AltTester/AltTester-Unity-SDK/development/LICENSE)) | 2.4.2, 2026-12-16 ([PyPI](https://pypi.org/project/AltTester-Driver/), marked Proprietary there) | AVOID as a default | It is instrumented into the user's game. The Unreal SDK is a separate non-GPL product. Free Lite tier only under €500,000 yearly revenue, GUI only, one connection; Pro €75 plus VAT a seat a month; MCP and CLI are Pro, non-GPL ([pricing](https://alttester.com/pricing/)) |
| [AirtestProject/Airtest](https://github.com/AirtestProject/Airtest) | Apache-2.0 ([LICENSE](https://raw.githubusercontent.com/AirtestProject/Airtest/master/LICENSE)) | 1.4.3, 2025-12-04 ([PyPI](https://pypi.org/project/airtest/)); 9.7k stars | INSPIRE | Image-matching UI automation in Python. Wrong level: we have the engine's own state |
| [AirtestProject/Poco](https://github.com/AirtestProject/Poco), [Poco-SDK](https://github.com/AirtestProject/Poco-SDK) | Apache-2.0 (both files opened: [Poco](https://raw.githubusercontent.com/AirtestProject/Poco/master/LICENSE), [SDK](https://raw.githubusercontent.com/AirtestProject/Poco-SDK/master/LICENSE)) | 1.0.94, **2023-12-28** ([PyPI](https://pypi.org/project/pocoui/)) | INSPIRE | UI tree design. Three years without a package release. The SDK has an `Unreal` folder |
| [Unity ML-Agents](https://github.com/Unity-Technologies/ml-agents) | Apache-2.0 ([LICENSE.md](https://raw.githubusercontent.com/Unity-Technologies/ml-agents/develop/LICENSE.md)) | Release 23, published 2 September 2025; package 4.0.0 dated 2025-08-28 ([releases](https://github.com/Unity-Technologies/ml-agents/releases)); PyPI `mlagents` 1.1.0, 2024-10-05, Python 3.10.1–3.10.12 only | AVOID in the first version | Needs training per game and an old Python |
| Unreal Learning Agents | Unreal Engine EULA | **Experimental** in 5.9 ([plugin page](https://dev.epicgames.com/documentation/unreal-engine/API/PluginIndex/LearningAgents)) | AVOID in the first version | Same reason |
| [DeNA/Anjin](https://github.com/DeNA/Anjin) | MIT; the logo is CC BY-ND ([LICENSE.txt](https://raw.githubusercontent.com/DeNA/Anjin/master/LICENSE.txt)) | 165 stars | INSPIRE | One small agent per scene; a monkey agent for Unity UI |
| [nowsprinting/test-helper](https://github.com/nowsprinting/test-helper) | MIT ([LICENSE.md](https://raw.githubusercontent.com/nowsprinting/test-helper/master/LICENSE.md)) | 33 stars; no release shown | INSPIRE | Screenshot attribute for tests; notes the Game View must be visible |
| [iv4xr-project/aplib](https://github.com/iv4xr-project/aplib) | **LGPL-3.0** (README) | 13 stars; Java | INSPIRE | Goal and tactic structure for test agents |
| GameDriver | Proprietary | Starter $200 a node a month, 5-node minimum; Growth $400; Advanced (one node-locked licence) $267 a month ([pricing](https://www2.gamedriver.io/en-us/pricing)) | AVOID | Cost |
| Unity Spark playtest (Unity) | Proprietary | Closed beta; docs updated 2026-12-01 | INSPIRE | Unity's browser-based maker, **not** the Unity Editor. The assistant plays the game itself, or gives the author a checklist of 2 to 5 goals; the checklist is the default ([docs](https://docs.unity.com/en-us/unity-spark/create/test-debug/playtest/about-playtesting)). No outside control found |
| PlayGoblin | None found | Only a directory listing with 0 stars ([listing](https://mcpmarket.com/server/playgoblin)) | AVOID | No repository or licence found |

### 2.3 Aura Autopilot in plain words

The idea is good. A coding agent reads the game's source and writes a small list of legal moves for *this* game. A fast
model then picks moves in Play in Editor. The run ends in a report, and memory builds up per project
([README](https://raw.githubusercontent.com/ramenvr/autopilot/main/README.md)).

What stops us using it as it is:

- It wants an Aura account, or own-key mode with a **TypeSafe API key**. That is a second model provider. It breaks the one
  model seam, the spending ledger and the "where your text goes" statement.
- With Claude Code or Codex connected it spends the user's own subscription, outside our cost ceiling.
- The README does not say what leaves the machine. You choose at set-up whether to share your runs; the default is not stated.
- Unreal 5.9 is not on its supported list.

Take one idea from Unity Spark too: a **guided checklist** ("collect a coin", "reach the finish") that the author plays and marks. It costs no model
call and fits "the author decides".

Take the *shape*: our agent writes the move list, our code checks it, a scripted policy plays it. If code is ever
copied, Apache-2.0 allows it with NOTICE and a carve-manifest row.

### 2.4 Can a vision model find glitches?

| Benchmark | Best result | Source |
|---|---|---|
| GlitchBench (593 glitch, 330 clean images, 205 games) | GPT-4V 43.4 % (mean of its two main questions); 64.9 % when asked for a long caption | [paper](https://arxiv.org/html/2312.05291v2) |
| VideoGameQA-Bench, glitch in an image | GPT-4o 82.8 % | [paper v2, table 2](https://arxiv.org/html/2505.15952v2) |
| … glitch in a video | Gemini-2.5-Pro 78.1 % | same |
| … parametric clipping | GPT-4.1 87.8 % | same |
| … **visual regression (before / after)** | **o4-mini 45.2 %** | same |
| … visual unit test | Gemini-2.5-Pro 53.0 % | same |
| … UI unit test | Gemini-2.5-Pro 40.0 % | same |
| … needle in a haystack (long video) | Gemini-2.0-Flash 36.0 % | same |
| VideoGlitchBench (5,238 videos, 120 games), open-ended | F1 40.45 %, precision 34.31 %, recall 49.28 %, by a 7B model with the authors' own agent around it; best plain model F1 26.01 % | [paper](https://arxiv.org/html/2604.07818v1) |

- These are models of 2023 to early 2026. A newer model may do better. **Measure our own model on our own set first.**
- The authors report high false positives. The commonest is a clipping glitch that is not there. They say fully
  automatic detection may not be feasible yet.
- Why that matters (our arithmetic, with assumed rates): if 2 % of frames are bad, and the model is right 80 % of the time on both
  kinds, only about 8 in 100 alarms are real.
- VideoGameQA-Bench data is **CC BY 4.0** ([dataset](https://huggingface.co/datasets/taesiri/VideoGameQA-Bench)). The GlitchBench
  repository states **no licence** ([repo](https://github.com/GlitchBench/Benchmark)): do not copy its data.
- Text inside a screenshot is untrusted. A sign in the game can carry an instruction. Fence it like any other data.

### 2.5 Screenshot comparison

| Package | Licence | Version | Class | Use |
|---|---|---|---|---|
| `pixelmatch` | ISC (package LICENSE opened) | 8.0.0, 2026-10-06 | DEPEND | Plain JavaScript, no native binary. Enough for captures at test size. It takes raw pixels, so a PNG reader is needed too: `pngjs` 7.0.0 (MIT, LICENSE opened) |
| `odiff-bin` | MIT (`LICENSE.txt` in the [repository](https://github.com/dmtrKovalenko/odiff), seen in the list, not opened); **no LICENSE file in the npm tarball** | 4.5.1, 2026-12-08 | DEPEND, only if speed is measured short | Native binary per platform |
| `looks-same` | MIT in metadata; the tarball has a LICENSE file | 10.0.1, 2025-08-18 | INSPIRE | Human-perception tolerance idea |

Unity's own image-comparison package does exist (2.1), but it is a pre-release. Do not build the first version on it.

A capture is comparable only when these match: camera, resolution, quality level, GPU, driver, engine version, fixed time step, random
seed, and settled streaming. Store all of them beside the baseline. A mismatch reads "not comparable", never "changed".

### 2.6 Playtest design

Four layers, cheapest first:

1. **Static.** Compile, missing references, naming, budgets. No play.
2. **Structural.** Are all quest nodes reachable? Does each lock have a key before it? Is the win state reachable? Run this on
   the design graph in our own code, before any engine opens.
3. **Engine tests.** We generate Unity Play Mode tests and Unreal functional tests from the design: spawn is on the navmesh,
   the goal is reachable, no fall through the floor, win and loss fire.
4. **Scripted explorer.** A seeded bot with a bounded budget. It keeps a coarse grid of visited cells and goes to the least visited
   reachable one. It reports coverage, stuck spots, falls, exceptions and low frame rate. No training, no model.

The vision model comes last. It gets only the frames the layers above picked, and its words are "possible issue" for the author to
decide.

**Telemetry stays local.** The game-side package writes newline-delimited JSON to a run folder, or to the loopback broker with the
session token. Events: `run`, `position` (sampled), `objective`, `death`, `stuck`, `exception`, `frame_time`, `capture`. Give every
event a run id, sequence number and game time. Bound the size and name any cut. Import into the local database after the run. Remove the package
from shipping builds. If other people play, their data is personal data: off by default, and the author is told.

## 3. Version control systems

### 3.1 Which ones, and how

| System | Licence and terms | Class | Notes |
|---|---|---|---|
| Git | GPL-2.0 | PROCESS | Use the user's own `git`. Never link |
| Git LFS | MIT, with BSD-style parts from Go ([LICENSE.md](https://raw.githubusercontent.com/git-lfs/git-lfs/main/LICENSE.md)) | PROCESS | 3.8.1, 2026-10-22, fixes four CVEs. Two let a **malicious repository run programs**: CVE-2026-105802 (submodule address) and CVE-2026-105803 (`.lfsconfig`) ([release](https://github.com/git-lfs/git-lfs/releases/tag/v3.8.1)). Require 3.8.1 or later |
| Perforce P4 server | Proprietary | PROCESS | "Free for up to 5 users and 20 workspaces" ([page](https://www.perforce.com/products/helix-core/free-version-control)). Past either limit the server caps at 1,000 files ([manual](https://help.perforce.com/helix-core/helix-swarm/swarm/current/Content/Swarm/admin.license.html)). No 2026 change found |
| `p4` command line | Redistribution terms UNVERIFIED | PROCESS | Use the installed one. Do not bundle |
| [p4mcp-server](https://github.com/perforce/p4mcp-server) (Perforce) | MIT ([LICENSE.txt](https://raw.githubusercontent.com/perforce/p4mcp-server/main/LICENSE.txt)) | PROCESS, optional | 2026.4.3126709, 2026-11-02. Has shelve tools. Its README contradicts itself: "Read-only mode by default" in one place, "If missing, enables write operations" in another. Always pass `--readonly`. Usage reporting is off unless `--allow-usage` is given |
| P4Python | BSD-3-Clause text, plus notices of bundled third-party code (LICENSE.txt in the sdist opened) | INSPIRE | 2026.2, Python 3.11+. `p4 -G` or `-Mj` output is enough for us |
| `@perforce/p4node` | BSD-3-Clause in metadata | AVOID | **Empty placeholder**: the tarball holds one package.json |
| Unity Version Control | Proprietary | PROCESS, later | From 2026-03-01: no seat charge, 25 GB free storage, 100 GB free egress ([Unity](https://discussions.unity.com/t/unity-devops-updates-in-2026/1711090)). `cm shelveset create` stores pending changes on the server ([docs](https://docs.unity.com/en-us/unity-version-control/uvcs-cli/shelveset-create)) |
| Diversion | Proprietary, cloud | AVOID as a base | Indie tier free for the first 5 users (eligibility rules, 20 users at most), 100 GB; Pro $25 a user a month ([pricing](https://www.diversion.dev/pricing)). Treat its folder like any other project |
| [Lore](https://github.com/EpicGames/lore) (Epic) | MIT ([LICENSE](https://raw.githubusercontent.com/EpicGames/lore/main/LICENSE)) | INSPIRE; watch | **It is real.** Open-sourced June 2026, Rust, made for large binaries. v0.16.0, 2026-12-16; npm `@lore-vcs/sdk` 0.16.0, MIT. Pre-1.0. The [repository page](https://github.com/EpicGames/lore) says on-disk formats may change between releases; the [FAQ](https://raw.githubusercontent.com/EpicGames/lore/main/docs/faq.md) says data is meant to stay readable. Trust the stricter one. Locks inform, they do not block. Works locally from one executable. **Unreal 5.9 has a Lore plugin** for the editor ([release notes](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-5-9-release-notes)), so detect a Lore project |
| [jj](https://github.com/jj-vcs/jj) | Apache-2.0 ([LICENSE](https://raw.githubusercontent.com/jj-vcs/jj/main/LICENSE)) | INSPIRE | v0.48.0, 3 December. Calls itself experimental. Snapshots the working copy by itself; the idea is right. No LFS support mentioned |
| [Oxen](https://github.com/Oxen-AI/Oxen) | Apache-2.0 ([LICENSE](https://raw.githubusercontent.com/Oxen-AI/Oxen/main/LICENSE)) | INSPIRE | Python package `oxenai` 0.72.1, 2026-12-21. The server does not run on Windows |
| [DVC](https://github.com/iterative/dvc) (now under `treeverse`) | Apache-2.0 ([LICENSE](https://raw.githubusercontent.com/iterative/dvc/main/LICENSE)) | INSPIRE | 3.68.0, 2026-12-25. Python, for datasets. Its content-hash cache is the pattern we want |
| [restic](https://github.com/restic/restic) | BSD-2-Clause ([LICENSE](https://raw.githubusercontent.com/restic/restic/master/LICENSE)) | INSPIRE; the fallback if our own store slips | 0.20.0, 2026-11-19. A finished snapshot store in one program. See 4.1 for why it is not first choice |
| [Kopia](https://github.com/kopia/kopia) | Apache-2.0 ([LICENSE](https://raw.githubusercontent.com/kopia/kopia/master/LICENSE)) | INSPIRE | 0.23.1, 2026-06-16, fixes a rare race that could lose data. Same kind of tool |

### 3.2 Node libraries for Git

| Package | Licence (package LICENSE opened) | Version | Class | Verdict |
|---|---|---|---|---|
| none: our own `execFile('git', [...])` wrapper | — | — | — | **Recommended.** A short fixed list of commands (4.3 says which are safe), argument arrays, no shell, a timeout, an output cap |
| `simple-git` | MIT | 4.3.0, 2026-12-08 | DEPEND, if wanted | Its `strict` and `unsafe.recommended` guards are **off by default in v4** ([README](https://github.com/steveukx/git-js)). Turn `strict` on |
| `isomorphic-git` | MIT | 1.46.0, 2026-12-27 | AVOID for this | Two volunteer maintainers ([README](https://github.com/isomorphic-git/isomorphic-git)). No LFS support described. Not a safe match for the user's filters and settings |
| `dugite` | MIT | 3.3.4, 2026-12-14 | AVOID at first | Bundles Git 2.56.1. Its **postinstall script downloads a binary**, which our lock check would flag. The binaries come from `dugite-native`, **GPL-2.0** ([LICENSE.md](https://raw.githubusercontent.com/desktop/dugite-native/main/LICENSE.md)): shipping them adds notice and source duties |

### 3.3 Templates

| Need | Source | Licence |
|---|---|---|
| Unity ignore file | [github/gitignore Unity.gitignore](https://raw.githubusercontent.com/github/gitignore/main/Unity.gitignore) | CC0-1.0 ([LICENSE](https://raw.githubusercontent.com/github/gitignore/main/LICENSE)): PORT |
| Unreal ignore file | [github/gitignore UnrealEngine.gitignore](https://raw.githubusercontent.com/github/gitignore/main/UnrealEngine.gitignore) | CC0-1.0: PORT |
| Unity attributes | [gitattributes Unity.gitattributes](https://raw.githubusercontent.com/gitattributes/gitattributes/master/Unity.gitattributes) | MIT ([LICENSE](https://raw.githubusercontent.com/gitattributes/gitattributes/master/LICENSE)): PORT with notice |
| Unreal attributes | None seen in that repository | Write our own: LFS and `lockable` for `*.uasset` and `*.umap` |

Only *offer* these for a new project. Never edit an existing ignore or attributes file unasked: changing LFS rules on a live
project rewrites how every matching file is stored.

**Merging and comparing.**
- Unity: `UnityYAMLMerge` ships with the editor. It merges `.unity`, `.prefab` and `.meta`; other YAML needs `--force` ([docs](https://docs.unity.com/en-us/engine/6000.3/manual/get-started/project-configuration/version-control/smart-merge)). Run the
  installed copy; do not redistribute it.
- Unreal: `.uasset` is binary. The engine has a `DiffAssets` commandlet, made so that P4V can compare assets ([API](https://dev.epicgames.com/documentation/unreal-engine/API/Editor/UnrealEd/UDiffAssetsCommandlet)), and a `-diff` switch known from old forum posts only
  (UNVERIFIED on 5.9). **Never auto-merge a `.uasset`.** Ask the bridge for a summary of properties before and after.

**Large-file limits.** GitHub LFS: 10 GiB storage and 10 GiB bandwidth free, 250 GiB on Team ([billing](https://docs.github.com/en/billing/concepts/product-billing/git-lfs)); one file at most 2 GB on Free and Pro, 4 GB on Team, 5 GB on
Enterprise Cloud ([limits](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-git-large-file-storage)). An LFS lock is on the server; it stops others pushing a change to that path ([docs](https://raw.githubusercontent.com/git-lfs/git-lfs/main/docs/man/git-lfs-lock.adoc)).
The product must check for locks before it writes a lockable file, and never take or break one silently.

## 4. The checkpoint

### 4.1 Options compared

| Option | Leaves branch, index, stash alone? | What goes wrong |
|---|---|---|
| **Commit on the user's branch** (reference roadmap) | **No** | Moves HEAD; mixes staged, unstaged and untracked work; runs hooks and signing; fails in a merge or rebase; gets pushed, large files too; undo by `reset --hard` also deletes what the user did since |
| `git stash` | No | Takes the changes away from the open editor; skips untracked files by default; pollutes the user's list |
| `git worktree` | Mostly | The open editor is bound to its own path. A second tree is a second full checkout **[ran]** and needs its own Unity `Library` or Unreal cache. Good only for code-only work and closed-editor tests |
| Hidden ref: temporary index, `write-tree`, `commit-tree`, `update-ref refs/inkquisitor/…` | **Yes [ran]** | See 4.2 |
| Shadow Git folder: own `GIT_DIR`, the project as work tree | **Yes [ran]** | Works with no version control. Needs Git; nested repositories become empty links **[ran]**; full copy of large files, compressed |
| A backup tool as the store (restic, Kopia) | **Yes** (not tried here) | Ready-made copies, hashes, clean-up. But restic's own manual says a stopped in-place restore can leave files "in a partially restored state" ([docs](https://restic.readthedocs.io/en/stable/050_restore.html)), and it has no "changed since the batch, so stop" rule. We would still write the journal, the conflict stop and the quarantine. One more program to ship |
| **Own content-hash store and manifest** | **Yes** | We write it. Costs disk; cheap where the file system can clone |

### 4.2 What the hidden-ref test showed [ran]

The test project had a staged edit, an unstaged edit, untracked files, a stash, LFS `.uasset` files, a nested repository and hooks.

Good:
- HEAD, branch, index bytes, stash, reflog and every working file were identical before and after.
- No hook ran, with `-c core.hooksPath=/dev/null` and `GIT_OPTIONAL_LOCKS=0`.
- It also worked in the middle of a merge conflict. The user's `UU` state stayed. (`write-tree` on the *user's own* index fails there.)
- `git push --all` does not send the ref.

Bad:

| Finding | Consequence |
|---|---|
| **`git lfs prune`, default options, deleted the LFS files of checkpoints dated months back** (repeated in the check; a checkpoint made the same day survived). Restore then failed with "remote missing object" | The checkpoint looks fine and is not. The [manual](https://github.com/git-lfs/git-lfs/blob/main/docs/man/git-lfs-prune.adoc) does not mention custom refs. Setting `-c lfs.storage=<our folder>` kept the objects out of the user's store **[ran]** |
| A `.cs` file with Windows line endings came back **different** | Git's text filters rewrite bytes. Not a true copy |
| A nested repository was saved as a link only | Its uncommitted work is not saved |
| Ignored files are not saved | An agent may write an ignored file |
| A file marked `skip-worktree` kept its old text; the real edit was missed | Silent hole |
| With LFS not installed, a `.uasset` went into Git as a raw blob | The user's `.git` grows for good |
| `git push --mirror` **sends** the ref | Private work can leak. The pin ref of 4.3 goes too, but it names only the user's own commits |
| `git log --all` shows it | Clutters the user's tools |

### 4.3 Recommendation

**Own store is the authority. Git, Perforce and File Sandbox are helpers.**

*Where.* An application folder outside the project, one store per project. Put it on the project's own volume when the user agrees, because cloning
works only within a volume. Never inside `Assets/` or `Content/`, and never inside `.git`.

*What is saved before a batch:*
1. A **manifest** of every project file but caches: path, size, modified time, SHA-256. Reuse a stored hash when size, time and
   file id are unchanged.
2. A **copy of every file in the batch's declared write set** that exists, whatever its version-control state. Unity assets go with their `.meta` file.
3. A **copy of every file that differs from version control**: modified, staged, untracked, and ignored files outside the cache folders.
   With no version control, this is every file. Show the size and ask first.
4. A **baseline** for clean tracked files: the Git commit and blob id, or the Perforce depot revision. Keep the commit alive with one ref,
   `refs/inkquisitor/pin/<id>`; it survived an amend, an expired reflog and `gc --prune=now` **[ran]**. Check that the LFS object is really present; if not, copy the file.

*How copied.* Try a copy-on-write clone first. APFS, Btrfs, XFS and ReFS can do it; Windows clones natively in supported copies on ReFS from 11 24H2
([Microsoft](https://learn.microsoft.com/en-us/windows-server/storage/refs/block-cloning)). In Node use `fs.copyFile` with `COPYFILE_FICLONE`, never the `_FORCE` form: on Windows that one always fails, and the plain call uses the system copy ([libuv](https://raw.githubusercontent.com/libuv/libuv/v1.x/src/win/fs.c)). NTFS and ext4 cannot (ext4 refused **[ran]**): there it is a full copy. Hash the *copy*, check the source's size and time again, and retry if it moved.
A checkpoint that is not complete and verified blocks the batch.

*After the batch.* Make a second manifest. Every changed file outside the declared set is an **undeclared write**: show it, and offer rollback. It is recoverable because of items 3 and 4.

*Rollback, file by file:*
- A file is restored only if it still has the hash the batch left. **If the user changed it since, stop and ask.** Never overwrite.
- A file the batch created goes to quarantine, not to deletion.
- Prepare every file in a staging folder on the same volume and verify the hashes. Then rename each into place.
- Keep a journal, so a crash midway resumes. Many renames are not one atomic step; the journal is what makes it safe.
- Never run `reset`, `checkout`, `restore`, `clean` or `stash` in the user's repository.
- Take a checkpoint before the rollback too, so a rollback can be undone.

*Optional Git history.* After an accepted batch, offer "save this batch as a branch". It uses a temporary index and `commit-tree` to make
`inkquisitor/<batch>` from the changed files. The user's checkout does not move.

*The Git call itself is a risk.* A cloned project can carry a hostile `.git/config`. `git status` ran a program named in `core.fsmonitor` **[ran]**.
**Turning that off is not enough.** With `core.fsmonitor=false` and an empty `core.hooksPath`, these still ran a program named by a file filter: `status`, `diff`,
`ls-files -m`, `hash-object`, and `add`. `diff` also ran `diff.external` and a text converter **[ran]**. Rules:

1. Always pass `-c core.fsmonitor=false -c core.hooksPath=<empty>`.
2. Before the project is trusted, use only commands that ran nothing in the test: `config --list`, `rev-parse`, `ls-files -s`, `ls-tree`, `diff-files`,
   `hash-object --no-filters`. **Do not call `status`, `diff` or `add`.** Also set `GIT_NO_LAZY_FETCH=1`, so a partial clone cannot start a download with the project's own settings (from knowledge; not tested).
3. We do not need `status` to find changed files. Our manifest has a SHA-256 for each file. A Git LFS pointer holds the SHA-256 of the real file: compare the two. For
   other files compare the blob id from `hash-object --no-filters`. A line-ending difference only means one more copy. (A design proposal; not built.)
4. When a filter-running command is needed ("save batch as a branch"), read the filters with `config --get-regexp '^filter\.'`. For every one that is not Git LFS set
   `filter.<name>.clean` and `.process` to empty and `.required` to `false`; then no filter program ran **[ran]**. **Pass them through `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_n` and `GIT_CONFIG_VALUE_n`, not `-c`:** a filter named `a=b` slipped past `-c` and ran, and did not run with the variables **[ran]**. All three are needed: with `required` left on, Git stops with an error.
   Set the Git LFS filter to its standard commands ourselves; do not take them from the project. Resetting a filter changes what is stored, so say so, or stop and ask.
5. Add `--no-ext-diff --no-textconv` to every `diff`.
6. Opening someone else's project is untrusted input. Ask once whether the user trusts it.

### 4.4 While the editor is open

Files on disk are only half the state. The editor holds the other half in memory and can save it back over a restore.

1. Pause the agent queue for that editor.
2. Ask the bridge which assets have unsaved changes. The user saves or drops them. We never save for them silently.
3. Take the checkpoint.
4. To roll back: the bridge unloads the affected assets, we swap the files, the bridge reloads them.
5. Compare the reloaded state with the manifest.

| Program | Before | After |
|---|---|---|
| Unity | Leave Play Mode; close affected scenes; hold auto refresh | `AssetDatabase.Refresh`; reopen scenes; expect a script reload that drops the bridge |
| Unreal | `ResetLoaders` drops the engine's loader for the package; that this frees the file on Windows is our reading, to be tested ([API](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/CoreUObject/ResetLoaders)) | `ReloadPackages` ([API](https://dev.epicgames.com/documentation/unreal-engine/BlueprintAPI/EditorScripting/EditorLoadingAndSaving/ReloadPackages)). It returns whether anything reloaded and an error text: check both. A **2015** thread reports reload after a revert as not reliable ([thread](https://forums.unrealengine.com/t/perforce-asset-reload-upon-revert-not-reliable/296408/10)); no current report was found. Test it |
| Blender, Maya | Note unsaved changes | Reopen the file. Do not restore under an open unsaved scene |

If a file is held (a Windows sharing violation), or the bridge does not answer, **change nothing**. Say which files are held and by what. Offer to finish when the editor closes.
C++ changes in Unreal always mean a closed editor and a rebuild.

**Unreal File Sandbox.** In 5.9: one active sandbox at a time. Writes, deletes and additions under mount points (`/Game`, `/Engine`, plugin content) go to `Intermediate/Sandboxes/<name>` with a `Manifest.json`;
originals change only on persist ([ISandboxManager](https://dev.epicgames.com/documentation/unreal-engine/API/Plugins/FileSandboxCore/ISandboxManager)). It can persist all or part, and revert all or named files.
The plugin is **Beta** ([page](https://dev.epicgames.com/documentation/unreal-engine/API/PluginIndex/FileSandbox)); the user interface plugin over it is **Experimental** ([page](https://dev.epicgames.com/documentation/unreal-engine/API/PluginIndex/SandboxedEditing)).
It fits "the author decides" exactly: propose in the sandbox, then persist or drop. Spike it early. Limits to test in the spike:

- "Some engine I/O operations are sandboxed", and files in `Saved/` or `Config/` "are not affected" ([ISandboxInstance](https://dev.epicgames.com/documentation/unreal-engine/API/Plugins/FileSandboxCore/ISandboxInstance)). C++ source is not covered ([Aura](https://www.tryaura.dev/documentation/filesystem-sandbox)).
- It works on the engine's own file layer. So files written by our application, Blender or Maya should bypass it (our reading). Import them through the editor while the sandbox is on.
- It does not count changes that are only in memory. Save first.
- After a revert, the caller must hot reload and purge the packages it lists ([FRevertResult](https://dev.epicgames.com/documentation/unreal-engine/API/Plugins/FileSandboxCore/FRevertResult)).
- Everything saved goes in, the user's own edits included. Persisting all can put an older copy over a newer file, and dropping single files can fail when assets depend on each other. Both come from [Aura](https://www.tryaura.dev/documentation/filesystem-sandbox), a product that already uses it.
- Take our own checkpoint before a persist.
- Aura calls it a new experimental feature of **5.8**. Epic's 5.9 release notes do not mention it in the part read, so expect change.

### 4.5 Perforce

- `p4 shelve` takes only files already **open** in a changelist. Others can unshelve and read them ([docs](https://help.perforce.com/helix-core/server-apps/cmdref/current/Content/CmdRef/p4_shelve.html)). It uses server disk and needs the network.
- So: our own store first, always. Offer a shelf only as an extra, when the user asks.
- Before writing: find who has the file open. Open files for edit in **our own numbered changelist**, never the default one. If a file is exclusively open elsewhere, stop.
- Perforce keeps unopened files read-only. **Do not clear that flag to get past it.** A refused write means "not checked out".
- After rollback, revert only files we opened and that are unchanged.
- Offline: work from our store and say that opening for edit is still to be done.

### 4.6 Prior art: Unity's own checkpoints

Unity's AI Assistant package (`com.unity.ai.assistant`) makes a Git snapshot at every prompt, in a repository kept outside the project, and deletes it after one or two weeks
([reference](https://docs.unity3d.com/Packages/com.unity.ai.assistant@1.7/manual/checkpoints-reference.html)). It is the shadow-folder option of 4.1. Class: INSPIRE.
What it teaches, from its [manual](https://docs.unity.cn/Packages/com.unity.ai.assistant@2.0/manual/checkpoints.html) and [change log](https://docs.unity3d.com/Packages/com.unity.ai.assistant@2.11/changelog/CHANGELOG.html):

- A failed restore once left the project half changed. Ours has a journal; test it.
- The first snapshot once missed files. They now verify it and turn checkpoints off when files are missing. We block the batch.
- Restoring once reset settings that Git ignored. We copy ignored files.
- It saves all open scenes by itself, and a restore undoes the **user's** later edits too. We do neither.
- A confirmation listing files as added, modified or deleted was added later. Have it from the start.
- If the user has it on, two checkpoint systems run on one project. Detect it and say so.

## 5. What this means for the roadmap

1. **Move checkpoints to the front.** The reference roadmap has them in phase 4, months after agents start writing files. No write tool should ship before
   the checkpoint store, its rollback and its crash tests.
2. **Replace "checkpoint commit or shelved changelist"** with: "a verified checkpoint in the application's own store. The user's branch, index, stash and changelists are never touched."
3. **Subphases to plan.**
   - *Checkpoint store*: manifest, clone or copy, verify, journal, conflict stop, quarantine, retention.
   - *Version-control reader*: detect Git, LFS, Perforce, other or none; read-only state; hostile-config rules.
   - *Editor hand-shake*: unsaved state, unload, reload, held files. One adapter per program.
   - *Unreal File Sandbox spike*: with a stop rule if it is not usable on the supported version.
   - *Test runner*: one result shape over NUnit XML and Unreal JSON; "not assessed" for zero tests.
   - *Structural checks* on the design graph, before any engine.
   - *Explorer bot and local telemetry.*
   - *Capture and compare*: pixel comparison decides, the model describes.
   - *Perforce*, after Git. *Save batch as a branch*, last.
4. **Hardening tests.** Kill the process at every step of a rollback. Fill the disk. Edit a file between batch and rollback. Hold a file open on Windows. Run `git lfs prune` and `gc`, then restore. Mixed line endings.
   A nested repository. A merge in progress. A project with no version control. A hostile `.git/config` for **every** command we run: file monitor, hook, file filter, outside diff, text converter. A hostile `.lfsconfig`. Paths over 260 characters. Links that leave the project.
5. **Require a grant per batch**: declared paths and a size limit. An undeclared write stops the queue.
6. **The bible and the files are two stores.** Rolling back files must also mark the asset links in our database as rolled back. It never changes a bible entry.
7. **Drop "Autopilot" as a dependency.** Write the move-list idea ourselves. Offer Autopilot later as a clearly labelled outside tool, if at all.
8. **A vision finding needs an evaluation set** (house rule 9): report false alarms per 100 clean frames beside recall, over captures we made ourselves.
9. **Require Git LFS 3.8.1 or later** when a project uses LFS. Warn and stay read-only below it.
10. **No Git library dependency.** One wrapper module, one guard test that nothing else starts `git` or `p4`.

Questions for the owner:

- How much disk may checkpoints use, and for how long? Suggested: 14 days or 20 GB, whichever comes first, never deleting the newest five.
- Is Perforce needed in the first release? Suggested: detect it and work safely from our own store; add changelist handling later.
- May the product offer a third-party playtester that uses another model provider? Suggested: not in the first release.
- For a project with no version control, may we offer to create a Git repository? Suggested: offer once, never by default.

## 6. Could not verify

- Redistribution terms of the `p4` command-line client and the C++ P4API. P4Python and P4Java carry BSD-style text. A [2017 FreeBSD note](https://lists.freebsd.org/pipermail/svn-ports-all/2017-January/140869.html) says Perforce support confirmed BSD terms for the client; that is second-hand and old. Read the licence inside the current download before bundling anything.
- The full current Perforce free-tier agreement. The marketing page gives only users and workspaces.
- The Unreal version that first shipped File Sandbox, from Epic itself (a third party says 5.8), whether it is on by default, and how it behaves with World Partition.
- Unreal's `-diff` switch on 5.9, and whether Gauntlet runs from a launcher-installed engine.
- Unity's exit code for an ordinary failed test.
- The text of `odiff`'s licence file (seen in the file list, not opened) and of aplib's (README only). Open before use.
- What Autopilot sends, and its default for sharing runs.
- Whether `cm shelveset create` leaves the workspace as it was. The page suggests so and does not say it.
- Glitch detection by current models. All figures above are for older ones.
- Clone support was tested only on ext4, where it is refused. APFS, ReFS, Btrfs and XFS need a test on real machines, and so does every Windows file-lock case.

## Verification

Checked 2026-12-28 by a second reader who opened the sources again and tried to prove the report wrong.

**Re-checked and correct:** licence files of unity-mcp, Autopilot, AltTester, p4mcp-server, Lore, github/gitignore (CC0-1.0), gitattributes (MIT); the package licence files of `pixelmatch`, `simple-git`,
`dugite`, P4Python; every npm and PyPI version and date; the empty `@perforce/p4node`; the benchmark figures of VideoGameQA-Bench; Perforce, Unity Version Control and GitHub LFS limits; the Unreal test,
screenshot, Gauntlet and MCP pages; the quote from the reference roadmap (its subphase 4.2). Repeated on this machine: `git lfs prune` destroying an old hidden-ref checkpoint, `push --mirror` sending the ref, `push --all` not sending it.

**Wrong or incomplete, now fixed:**

| Was | Is |
|---|---|
| File monitor and hooks off, and filters read "before any `add`", make Git calls safe | `status`, `diff`, `ls-files -m` and `hash-object` also run a hostile filter. New rules in 4.3 |
| Unity's image-comparison package "not found" | It exists: `com.unity.testframework.graphics` 9.0.0-pre.43 |
| Unity's current text on opening a project twice "not found" | Found in the 6000.6 manual |
| Unity's own checkpoints and the backup tools were not mentioned | Added (4.1, 4.6). They support the own-store choice |
| File Sandbox: introduction unknown, limits thin | 5.8 according to Aura; Epic's own exclusions quoted; Aura's reported problems added |
| Unreal reload "not reliable" | That thread is from 2015 |
| `ResetLoaders` "releases the package file" | Epic's page says it removes the loader; the file release is our reading |
| `DiffAssets` "exports to text" | The page only says it serves P4V and the editor |
| GlitchBench 64.9 % was an "estimated upper limit" | It is the score with long captions; 43.4 % is a mean of two questions |
| 40.45 % F1 read as a plain model's score | It is a 7B model inside the authors' agent; the best plain model has 26.01 % |
| About 7 in 100 alarms real | 7.5, so about 8 |
| `pixelmatch` alone is enough | It needs a PNG reader |
| Several licences "by README" | Files opened: funplay, Anjin, test-helper, Poco-SDK, jj, DVC, Git LFS, dugite-native |
| Lore only as a separate tool | Unreal 5.9 also ships an editor plugin for it |

**Not re-checked:** the Airtest, Oxen and Unity Test Framework source files; the forum text on name filters; the GitHub stars; the other **[ran]** results (merge conflict, `skip-worktree`, line endings, nested repository).
