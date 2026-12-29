# Tests, CI and gates: how the quality machine carries over to a desktop app and four game tools

*Researched and independently re-checked 2026-12-28 (see Verification at the end). A dated record, not maintained.*

Read at commit `059862f`. Nothing downloaded was run. Run times come from green CI runs on `main`, mostly one of that day (run 52243476574). "Read, not run" means a file was unpacked and its headers were read. "Page summary" means the page was read through a summariser, so check the wording before quoting it.

## 1. The short answer
1. **Keep the eight required checks as they are.** Put every new kind of work in its own workflow file. Nothing new is required on day one. Each new check is promoted by name, by the owner, once it has been green long enough.
2. **This repository is public.** That decides four things. Standard Windows and macOS runners are free. A self-hosted runner on it is unsafe. Anything a run uploads can be downloaded by others. And no secret may sit in a job a pull request can start.
3. **Blender is the only real tool that can run in this CI.** It fits: a 403 MB wheel, or a 384 MB archive.
4. **Unity, Unreal and Maya should not run here.** Unity has an official GitHub Actions route, but it needs a paid serial or a floating licence server, and Unity bars its Personal tier from Unity Build Server. Unreal very likely does not fit the disk, and needs an Epic-linked token. Maya needs a licence. All three get fakes in CI, and a dated record made on a licensed machine.
5. **The bigger risk is not guards that refuse. It is guards that do not look.** Most of them read `src/` and `scripts/` only. A `desktop/` or `bridges/` folder would be outside the model seam, the no-console rule, the spend ledger and the timer rule, and every check would be green.
6. **No C++ is needed in the first version.** The Unreal track recommends a Python-only plugin on Epic's own server ([unreal.md](unreal.md)). Do not build a C++ lane until something needs one.
7. **There is no `.gitattributes`.** Git for Windows normally turns LF into CRLF on checkout, which breaks pinned hashes. This is a small first pull request.
8. **Two of the required jobs are already near their limits.** Docker once took 26 of its 30 minutes this week. Test grew from 17 to 32 minutes in three days. Fix that before adding work.

## 2. What the machine is today
### The eight checks

The ruleset requires exactly these names (read from the ruleset on 2026-12-28).

| Check | Time | What it proves | Limit |
|---|---|---|---|
| Lint | 1m13 | ESLint, shellcheck | 15 min |
| Typecheck | 1m26 | `tsc` over the whole tree, then `packages/ui` | 15 min |
| **Test** | **31m39** | unit 766 s, integration 1,048 s, real Postgres and Redis | **45 min** |
| Build | 1m35 | the build, zero warnings, client chunks, bundle budget, the worker bundle | 20 min |
| Security | 2m43 | `npm audit` on production packages, the secret scan | 15 min |
| CodeQL | 3m20 | JavaScript and TypeScript only | 20 min |
| Docker | 20m45 | three images, Trivy on each | 30 min |
| E2E | 13m24 | Playwright against the production build | 35 min |

About 76 runner minutes a run. All on `ubuntu-latest`, which is now **Ubuntu 26.04** (the job log says so; [GitHub moved the label](https://blog.github.com/changelog/2026-09-17-ubuntu-26-generally-available-and-latest-migration/) between 19 October and 19 November 2026).

One run is not the whole picture. The last eight green runs on `main` (25 to 28 December):

| Job | Shortest | Longest | Longest as a share of the limit |
|---|---|---|---|
| Test | 17.2 min | 31.8 min | 71 % |
| Docker | 10.8 min | **26.0 min** | **87 %** |
| E2E | 9.9 min | 14.6 min | 42 % |

**Test has about 13 minutes left, and the file notes that a runner one third slower already hit the old 30-minute limit.** A second edition's suite must not go inside it. Docker is already past the 80 % line this report proposes in section 10.

### How the machine holds itself
`tests/unit/ci-workflow.test.ts` (1,689 lines) does not just read `ci.yml`. It holds it:

- the exact set of jobs, each job's steps in order, every input, variable and service;
- each gate's run line exactly, and the `package.json` script behind it;
- the SHA-256 of each repository script that runs before a gate (`STEP_SCRIPTS`, five today);
- refusal of `continue-on-error`, a swallowed exit, a new `if:`, `shell:` or `defaults:`.

So a new job in `ci.yml` means an edit to at least four tables in that test. A new workflow file means none, but it needs its own test. The house pattern exists: `evals-workflow.test.ts`, `app-images-workflow.test.ts`, `dast-workflow.test.ts`.

`scripts/check-lock.js` runs before every `npm ci`. It holds every package key, every linked command, every install script and every download address. It reads the **root** lock only. `site/package-lock.json` is not held.

`scripts/check-build.js` fails on any build warning, a Node-only module in the proxy, a server variable in a client chunk, tldraw in a first load, or a route over its budget. A new page with no budget line fails.

**Evaluation records** (rule 9): every prompt has a set, a committed record and a hash. `evaluation-records-current.test.ts` recomputes them. Production refuses a feature whose record is not a real model's, with one exception: "Ask me this differently" has a record but no production gate (decision D17).

## 3. Runners: what they cost and what fits
Source: [runner reference](https://docs.github.com/en/actions/reference/runners/github-hosted-runners), [prices](https://docs.github.com/en/billing/reference/actions-runner-pricing), [limits](https://docs.github.com/en/actions/reference/limits) (page summaries).

| Runner, public repository | CPU / RAM / disk | Price here | Price if the repository went private |
|---|---|---|---|
| `ubuntu-latest`, `ubuntu-26.04-arm` | 4 / 16 GB / 14 GB | free | $0.006, $0.005 a minute (2 cores) |
| `windows-latest`, `windows-11-arm` | 4 / 16 GB / 14 GB | free | $0.010 (2 cores) |
| `macos-latest` (Apple silicon) | 3 / 7 GB / 14 GB | free | **$0.062** |
| `macos-15-intel` | 4 / 14 GB / 14 GB | free | $0.062 |
| Larger runners, GPU runners | up to 96 cores | **never free**, also for public repositories | $0.052 a minute for the Linux GPU one, $0.102 for the Windows GPU one |

- Cache: 10 GB for the whole repository. The Docker layers and the Next cache already live there.
- Artifact storage: 500 MB on the Free plan, 1 GB on Pro, 2 GB on Team. **A few installers fill it.** Keep them for days, not weeks. UNVERIFIED: whether a public repository's artifacts count. The limits page makes no exception; the [billing page](https://docs.github.com/en/billing/concepts/product-billing/github-actions) only describes storage under private repositories.
- Released installers belong on a GitHub Release, not in artifacts: each file under 2 GiB, "no limit on the total size of a release, nor bandwidth usage" ([releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)).
- `macos-15-intel` is not the last Intel label: `macos-26-intel` is listed too.
- At most five macOS jobs at once on Free and Team.
- `macos-latest` has 7 GB of memory. Next, Postgres and Electron together will be tight. Measure before promising a macOS end-to-end run.
- Worked example, if private: one desktop round of 20 minutes on Windows and 20 on macOS is $0.20 + $1.24. Today's whole CI run would be about $0.46 at listed rates, more in practice because private runners have half the cores.

**Public-repository rules that bind every lane below**

| Fact | Source | Rule |
|---|---|---|
| "self-hosted runners should almost never be used for public repositories on GitHub" | [secure use](https://docs.github.com/en/actions/reference/security/secure-use) | No self-hosted runner on this repository, ever |
| "With the exception of `GITHUB_TOKEN`, secrets are not passed to the runner when a workflow is triggered from a forked repository." The same holds for Dependabot runs | [secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets) | A check that needs a secret cannot be required: a fork could never pass it |
| `pull_request_target` must not check out untrusted code | [secure use](https://docs.github.com/en/actions/reference/security/secure-use) | Do not use that trigger at all |
| Artifacts need only read access | [artifacts](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts) | Never upload anything holding engine files |
| Required reviewers work on public repositories on every plan. On Free, Pro and Team they do **not** work on a private one | [environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) | Signing sits behind one. Going private on those plans would remove this guard |
| A workflow skipped by a path filter leaves its check "Pending" and blocks the merge. A job skipped by a condition reports "Success" | [required checks](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks) | A required check has **no path filter and no `if:`**. It always runs in full |

**A newer way to pin actions, missed at first.** GitHub now has [workflow lockfiles](https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles), generally available since [28 October 2026](https://blog.github.com/changelog/2026-10-28-github-actions-workflow-lockfiles-are-generally-available/) on Free, Team and Enterprise Cloud.

- The file is `.github/workflows/actions.lock`. The `gh actions-lock` extension writes it. Never edit it by hand.
- It records the exact commit of every action **and of the actions those actions use**. A commit pin in the workflow file does not cover the second kind.
- GitHub's own guidance: "This is the strongest protection available, and supersedes SHA pinning for repositories that adopt it."
- Workflows can join one at a time. It does not cover calls to reusable workflows.
- **Recommendation:** the signing workflow keeps its commit pins (the house rule, readable in the diff) **and** joins the lockfile. Moving `ci.yml` onto it is a separate, later choice, since `ci.yml` uses version tags today and its test holds them.

## 4. What each new kind of work needs
### 4.1 The desktop package

| Item | Recommendation |
|---|---|
| Place | `desktop/`, its own `package.json` and its own lock. Not under `packages/*`: that glob would put Electron's packages into the root lock, the server image's install and the root audit |
| Workflow | `.github/workflows/desktop.yml`, name `Desktop`, a matrix of Windows x64 and macOS arm64; Linux later |
| On a pull request | type check, unit tests, **unsigned** package, install, start, one smoke walk, quit, no process left, data still there |
| Required? | **No at first.** Promote after about 20 green runs in a row on `main`, and a known flake rate |
| Release | `.github/workflows/desktop-release.yml`: from a tag on `main`, behind a protected environment, actions pinned by commit and in the lockfile. **The owner pushes the tag.** A tag pushed with `GITHUB_TOKEN` starts no other workflow ([rule](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)) |
| Signing on Windows | Azure Artifact Signing. The [action](https://github.com/Azure/artifact-signing-action) takes OpenID Connect, so no long-lived key is stored. Windows x64 runners only ("We currently do not support Windows Arm runners"). Costs and waiting time are in [desktop-shell.md](desktop-shell.md) |
| Signing on macOS | A Developer ID certificate (`.p12`) and a notary key (`.p8`). These are long-lived secrets. Environment secrets only |
| Never | sign or notarise on a pull request |

Facts that change the plan:

- `electron` 45.8.2 has **no install script** (package opened, 2026-12-28). `npm ci` does not fetch the program. It has a second command, `install-electron`. If nobody runs it, the first `require('electron')` downloads it then, outside any named step. CI must fetch it in a named, cached step. In `check-lock.js` terms, that means new `LOCK_BINS` rows and no `LOCK_INSTALL_SCRIPTS` row for it.
- Playwright's Electron support is ["experimental"](https://playwright.dev/docs/api/class-electron). It wants the `nodeCliInspect` fuse left on. A hardened build turns it off. So run the walk on a test build, and a start-and-quit smoke on the shipped one.
- Do **not** run the whole Jest suite on Windows and macOS. It assumes bash, Docker and Linux paths. Make a small third set, `tests/local/**`, and run only that.

### 4.2 The bridges
One folder each. Pure logic is kept apart from the few lines that touch the engine. The pure part is tested here, for real.

| Bridge | Path | Language | Tested in CI without the engine | Style and types |
|---|---|---|---|---|
| Contract | `bridges/contract/` | JSON Schema and fixtures | both sides validate the same good and bad examples | `ajv` or Zod, one source |
| Blender | `bridges/blender/`, its own GPL `LICENSE` | Python 3.13 (5.x), 3.11 (4.5) | plan, parameters, path rules; then real `bpy` (section 5) | ruff, mypy, `fake-bpy-module` |
| Maya | `bridges/maya/` | Python 3.10, 3.11 and 3.13, no packages | a recording fake of `maya.cmds` that refuses unknown commands and flags | ruff, mypy, `types-maya` |
| Unreal | `bridges/unreal/` | Python 3.13 (Unreal 5.9, the support floor in unreal.md), plugin with no C++ module | the core imports no `unreal`; a fake `unreal` for the shell | ruff, mypy |
| Unity | `bridges/unity/` (a UPM package) | C# | `Core` assembly compiled and tested by plain `dotnet test` | `dotnet format`, warnings as errors |

- **Unity.** Unity has a switch for this: with *No Engine References* on, Unity "does not add references to UnityEditor or UnityEngine assemblies when it compiles the assembly" ([manual](https://docs.unity.com/en-us/engine/6000.3/manual/programming-environment/script-compilation/assembly-definition-files/class-assembly-definition-importer)). A test project beside the package compiles the same files. The thin command assembly is **not** compiled in CI. Say so in its record.
- A UPM package also needs a `.meta` file for every asset. A test should fail when one is missing. Unity's tracker shows the result: a file without one in an installed package is ignored, with an error ([issue](https://issuetracker.unity3d.com/issues/asset-x-has-no-meta-file-but-its-in-an-immutable-folder-the-asset-will-be-ignored-dot-errors-are-thrown-when-importing-package-with-files-not-listed-in-package-dot-jsons-files-property), search extract).
- **Three Pythons.** The Ubuntu 26.04 image has 3.11, 3.13 and .NET 8 to 11 already ([image list](https://raw.githubusercontent.com/actions/runner-images/main/images/ubuntu/Ubuntu2604-Readme.md)). Its plain `python3` is 3.14, so always choose a version by name. 3.10 is not on the image; `actions/setup-python` can fetch 3.10.22 for Ubuntu 26.04 ([manifest](https://raw.githubusercontent.com/actions/python-versions/main/versions-manifest.json)). Python 3.10 is past its end of life, so expect it to vanish from tools first (mypy 2.5 and pytest 9.2 still take it).
- **Suggested check:** one job named `Bridges`, Linux, no secret, no engine, under five minutes. It is cheap and stable, so it is the **first one to promote to required**.
- **CodeQL** today reads JavaScript and TypeScript. It takes C# and C++ [without a build](https://docs.github.com/en/code-security/reference/code-scanning/codeql/codeql-build-options-and-steps-for-compiled-languages). Add `python`, `csharp` and `actions` to the existing `CodeQL` job's `languages`, with the matching edit to the held inputs. The name stays. The gate script already reads a folder of results. Three things to settle in that pull request:
  - set `build-mode: none` by name. GitHub makes it the default only for its default setup, and does not say what happens without it in a workflow like ours;
  - the job's `category` is fixed to `/language:javascript-typescript`. With several languages it must change;
  - UNVERIFIED: GitHub's example uses one job entry a language. If one step will not take four languages with `none`, use several steps in the same job, never a matrix, which would change the check's name.
- Python tools are pinned by exact version and hash (`pip install --require-hashes`). A pinned version alone does not hold the file.

### 4.3 Fake engine servers
Put them in `tests/fakes/engines/`. They run on loopback or as a child process, so the rule "no test calls a network service" still holds. The repository already does this for the model (`tests/helpers/fake-anthropic.ts`) and for payments (`fake-stripe.ts`).

| Fake | Shape |
|---|---|
| Unity | a small program that acts as the `unity` command line tool: same arguments, exit codes and JSON |
| Unreal | an MCP server on a random loopback port, answering as Epic's does |
| Blender | a child process that reads a job folder and writes a result; can hang, crash or write half a file |
| Maya | a socket peer, on all three systems |
| REA | an MCP server over stdio with a fixed tool list |

**Rules that keep a fake honest**

1. Every recorded answer says where it came from: engine, exact version, date, bridge commit, and `captured` or `written by hand`. A hand-written one is allowed and labelled.
2. A fake refuses what it does not know. It never answers "ok" by default.
3. Each fake has bad modes: slow, dead mid-write, wrong version, wrong project on the port, too large, planted instructions in a name.
4. Recordings are cleaned of tokens, user names and home paths before commit. The secret scan reads them too.
5. **A green fake proves what we send, never what the engine does.** The screen must not say "works with Maya 2027" on that basis (rule 6).

For our own MCP servers, use the official [conformance runner](https://github.com/modelcontextprotocol/conformance). It has a file for known failures, and it also fails when a listed failure starts passing. Pin the version. Never `npx` it unpinned. **Limit:** its server mode takes a `--url`, so it tests servers over HTTP only; its page does not mention stdio. A server of ours that speaks stdio needs an HTTP test entry, or its own contract tests.

## 5. Real engines
| Engine | In this CI? | Why |
|---|---|---|
| Blender | **Yes** | free, headless, fits |
| Unity | **No** | licence cost and terms. An official route exists |
| Unreal | **No** | token, licence, very likely disk |
| Maya | **No** | licence |

### Blender
Measured on 2026-12-28 from [PyPI](https://pypi.org/project/bpy/5.2.6/) and [download.blender.org](https://download.blender.org/release/Blender5.2/):

| | Download | Unpacked |
|---|---|---|
| `bpy` 5.2.6 wheel, Linux x64 | 403 MB | 901 MB, 2,760 files |
| wheel, Windows x64 | 339 MB | 671 MB |
| wheel, Windows arm64 | 211 MB | not measured |
| wheel, macOS arm64 | 245 MB | 709 MB |
| Blender 5.2.6 program, Linux x64 `.tar.xz` | 384 MB | about 1,180 MiB, 6,500 entries |

- The wheel needs Python 3.13 exactly, plus numpy, requests, cattrs, cython and zstandard. Its licence field is GPL-3.0.
- **System libraries it needs and does not carry** (headers read, not run). The first list was too short: the main library loads its own `libusd_ms` and MaterialX files at start, and those need more.
  - main library: `libX11`, `libXrender`, `libXfixes`, `libXi`, `libxkbcommon`;
  - USD and MaterialX files: also `libGL`, `libICE`, `libSM`, `libXext`, `libXt`.
  - The house rule is no `apt` in CI. The runner image ships Chrome and `xvfb`, whose own dependencies probably bring all ten. That is an inference. Make the first step an `ldd` check **over the main library and everything in `bpy/lib` it loads**, failing by name. The GPU plug-ins there (`libcuda`, `libamdhip64`, `libze_loader`) are optional and must be left out of the check.
- **Use both.** The wheel for fast unit tests on each pull request. The real program for the shipped path (`--background --factory-startup`), nightly, because the wheel is not what the user runs.
- Fetch the program with a script like `fetch-epubcheck.sh`: exact version, SHA-256 in the script, cached on the script's hash. Blender publishes a `.sha256` file for each release. For 5.2.6 Linux x64 it is `cb46b4a3f2cb033e4a1813d024ca5b184bd8738194e5aca8e6d313cd8a4cde4e`, and the file we downloaded matches.
- Check geometry and files, not pictures. A hosted runner has no GPU. If a picture is needed, use Cycles on the CPU at a tiny size and compare loosely.
- Cache cost: about 0.8 GB of the 10 GB.
- Start as `Blender` on pull requests that touch `bridges/blender/**`, not required. Before it becomes required, the path filter must go.

### Unity
- Unity's terms, 2.5, dated 16 November 2026: "You may not use Unity Build Server with the Unity Personal tier of the Unity Software." Build Server is the paid product for "running automated processes on your Projects, including builds, testing, and tasks performed by AI agents" with no Editor window ([Software Terms](https://unity.com/legal/editor-terms-of-service/software), quoted through a page reader).
- **There is an official CI route, missed at first.** `unity ci init` writes a GitHub Actions workflow. It uses Unity's own action, `Unity-Technologies/setup-unity-cli@v1`, whose [page](https://github.com/Unity-Technologies/setup-unity-cli) lists **GitHub-hosted** Linux, macOS and Windows runners. The licence is a serial key (activate, then return in an `always()` step) or, since CLI 1.2.0, a floating licence server ([release notes](https://docs.unity.com/en-us/unity-cli/release-notes/2026/december)).
- Its container form is narrower: `unity/editor-base`, Unity 6000.7 or later, a **self-hosted** Linux x64 runner and a floating server. "A serial or a named-user license doesn't work in a container" ([reference](https://docs.unity.com/en-us/unity-cli/reference/editor-project-commands)). That rules it out on this public repository.
- So the hosted, non-container form is possible **with a paid licence**, on a schedule or by hand, never on a fork's pull request (it needs a secret). Whether a Pro serial on a hosted runner also needs a Build Server subscription is not stated: **ask Unity**.
- **[GameCI](https://game.ci/docs/github/activation/) offers a Personal route.** It documents Personal activation with `UNITY_LICENSE`, `UNITY_EMAIL` and `UNITY_PASSWORD`. It is well made and MIT. Its page says nothing about Unity's terms. **Its way is common, not cleared.** It also stores a person's account password as a secret.
- The images fit: `unityci/editor` 6000.3.31f1 is 5.0 GB compressed for the base ([Docker Hub](https://hub.docker.com/v2/repositories/unityci/editor/tags?page_size=25&name=ubuntu-6000.3)). Size is not the blocker. The licence is.
- Decision: no Unity in CI unless the owner buys a licence that allows it, or Unity answers in writing. If that day comes, start from Unity's own action, not GameCI.

### Unreal
- Epic's images are at `ghcr.io/epicgames/unreal-engine`. Pulling needs an account linked to Epic and a token with `read:packages` ([quick start](https://dev.epicgames.com/documentation/unreal-engine/quickstart-guide-for-using-container-images-in-unreal-engine)).
- We found no official size. An unofficial Docker Hub copy lists about 22.6 GB compressed for a 5.7.4 slim image, but 0.2 GB for 5.8.1 slim, so its figures are not reliable (search extract). The free runner promises 14 GB of disk. A 2025 forum answer agrees: "You'll need a self-hosted runner", "because storage is limited on GH actions runners" ([thread](https://forums.unrealengine.com/t/unreal-tests-on-github-actions-with-test-reporter/2763115)).
- 5.8.1's slim image had a file that [reports as 1 TB when unpacked](https://forums.unrealengine.com/t/5-8-1-dev-slim-container-includes-a-uba-file-that-decompresses-to-1tb-file-on-disk/2742819). A reply says 5.8.3 fixed it.
- **Do not use the unofficial copies on Docker Hub.** No permission from Epic was seen.

### Maya
No CI. The public images do not show that Autodesk allows them ([maya.md](maya.md), section 10).

### The replacement: engine records
This is the evaluation-record pattern, used again. A person with a licensed machine runs one script. It writes a JSON file. That file lands by a reviewed pull request in `docs/engine-records/`.

| Field | Why |
|---|---|
| engine, exact version, system, GPU | support is claimed for these and no others |
| hash of the bridge folder, hash of the contract | an edit makes the record stale |
| one line an operation: `PASS`, `FAIL` or `NOT_RUN` | never one word for everything |
| SHA-256 of each output, and what the independent re-read found | the engine does not mark its own work |
| date, and the run's log hash | provenance |

A test recomputes the hashes, as `evaluation-records-current.test.ts` does. The app reads the record. An operation with no current `PASS` for the user's version is shown as **"not checked on this version"**. Whether it is refused or only marked is the owner's decision.

**If a real nightly lane is wanted later:** make a separate **private** repository with one self-hosted machine. It checks out a named commit of `main`, by hand or on a schedule, and never a pull request. GitHub recommends self-hosted runners only with private repositories ([docs](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/add-runners)). Check each engine's licence for that use first.

## 6. Guards that would refuse the obvious way, and the honest extension
Rule for all of these: add a listed entry with a reason and a planted bad case. Never loosen the pattern.

| Guard | What it refuses | Honest extension |
|---|---|---|
| `no-javascript-under-src` | an Electron preload or a helper `.js` under `src/` or `packages/ui/src/` | write TypeScript in `desktop/`, bundle to `dist/`. No change to the guard |
| `anthropic-client-single-seam` (lint), `model-provider-host-single-seam`, `model-calls-pass-the-ledger` | a second model SDK, a second provider, a tool loop that calls the client itself | keep one file that loads any provider. Replace the single host with a **list of provider hosts, one seam each**. Read the whole tree, C# and Python included |
| `prompt-frame-hash` | a multi-tool loop added to today's request frame | **Give the loop its own frame file and its own pin.** Moving today's pin means re-running every record first |
| `find-many-bounded` | reading all assets or all actors | `take` plus one, and say it was cut. Nothing to change |
| `rls-migration-coverage`, `book-scope-construction` | a game table with no policies, or "local has one user, skip it" | write the policies. The local data track keeps row-level security. **These should fail** |
| `schema-index-coverage`, `encrypted-field-sanitiser-coverage`, `research-egress-index-coverage`, `archive-coverage`, `workspace-deletion` | a new table or author-text column nobody classified | classify it in all five. Budget half a day for each new group of tables |
| `api-route-authorization` | `/api/local/…`, `/api/bridge/…` | keep bridge routes under `/api/w/[workspaceSlug]/`. A launch-token route joins `PUBLIC_ROUTES` with a reason |
| `incoming-request-body-reads`, `upload-routes` | a large asset upload read with `req.formData()` | `readBoundedBytes` with one named bound, and a matcher line. Better: pass a **path**, not bytes, on a local disk |
| `cross-origin-exemptions` | an engine plug-in calling in from a page | a program sends no `Origin` and passes. A web page does not. Leave it |
| `no-module-scope-timers` | a heartbeat to an engine started at import | start it from the supervisor, stop it on shut-down |
| `tldraw-licence-and-watermark` | **the words `licenseKey`, `license_key` or `LICENSE_KEY` on their own, anywhere outside docs, tests and `.md` files** | this will hit a plain licence key setting. A longer name such as `UNITY_LICENSE_KEY` or `productLicenseKey` passes, because the pattern needs a word edge in front. Do not rely on that: call it something else. Do not add an exception |
| `tldraw-major-version` | tldraw 4 for a node graph | stay on 3.x, or use another library for that one screen |
| `no-secrets`, `.secret-patterns` | tokens in recordings | add file-name rules: `.p12`, `.pfx`, `.p8`, `.ulf`. `.p12` and `.pfx` are binary and a `.ulf` has no pattern, so today's rules cannot see them. A `.p8` is PEM text and is caught already. `scripts/detect-secrets.sh` has a file-name guard for `.env` files to extend |
| `binary-extensions` helper | nothing yet; it does not know `.glb`, `.fbx`, `.blend`, `.usdc`, `.uasset`, `.mb` | add them in the change that commits the first one. Keep fixtures small and made by us |
| `check-lock.js` | a workspace with `postinstall` or `bin`; a package from Git | teach it to check a named second lock (`desktop/`) with its own tables. **Do not copy the `site/` exception**: that job will hold signing rights |
| `Typecheck` | `desktop/**/*.ts`, because root `tsconfig.json` takes `**/*.ts` and Electron is not installed there | exclude `desktop` at the root; check it with its own `tsconfig` in the Desktop job. The guard helpers still read it |
| `.dockerignore`, `dockerignore-tests` | a desktop or bridge test inside the image context | add `desktop/` and `bridges/` to `.dockerignore`. This also keeps GPL files out of the server image |
| `bundle-budget.json` | every new game page | take the measured file from the pull request's Build run |
| `client-message-namespaces`, `help-site-page-guides`, `framework-names`, `env-example` | a new page with no wording list, guide or variable line | do each in the same pull request |
| `licence.test.ts`, `carve-manifest.test.ts` | BUSL everywhere, and unlisted ports | one new test: each folder in `bridges/` has its own `LICENSE`, and the folder list is closed. Rows and NOTICE for each port |
| `evals-workflow.test.ts` | a new evaluation set with no input; it allows 25 and 12 are used | add at most one input a feature |

### Guards that would stay green and miss everything
Counted from the file patterns in the guards themselves.

| Reads only | Guards |
|---|---|
| `src/` | `find-many-bounded`, `encrypted-field-sanitiser-coverage`, `evaluation-records-current`, `schema-index-coverage` (and the Prisma schema) |
| `src/` and `packages/ui/src/` | `incoming-request-body-reads` |
| `src/` and `scripts/` | `model-calls-pass-the-ledger`, `model-provider-host-single-seam`, `judge-stays-in-evals`, `no-module-scope-timers`, `book-scope-construction`, `no-tag-stripping-pattern`, and the lint rules for console, prompt logging and the SDK |
| every code module | the manuscript-text, dials and cross-origin guards. **JavaScript and TypeScript only**; no Python or C# |

**Fix it once, before the first desktop file.** Make one shared list, `FIRST_PARTY_ROOTS`, in `tests/helpers/repo-files.ts`. Move the model, console, logging and timer guards onto it. Add a test: every top-level folder that holds code is in the list or excused with a reason. Then a new folder fails until someone decides.

**New guards worth writing**

1. `bpy`, `bmesh` or `mathutils` imported only under `bridges/blender/`. `import electron` only under `desktop/`, never `src/`.
2. No `exec`, `eval`, `compile`, MEL `eval`, `Process.Start` or reflection loader in a bridge.
3. No shell string: every engine start uses an argument array. `epubcheck.ts` already does it that way.
4. No listener on any address but loopback, and none without a token.
5. The model-visible tool list equals a committed list. A new tool fails until it is reviewed.

## 7. Keeping the web edition green
1. **One codebase, one edition switch, hosted by default** ([local-auth-saas.md](local-auth-saas.md)). Unset means today's behaviour. Existing tests then need no change.
2. **Every desktop pull request runs all eight checks.** No path filter on `ci.yml`, ever.
3. **A second lane, not a second copy.** `local-edition.yml`, name `Local`: the local suite plus the few integration files whose behaviour depends on the edition, against the desktop's own database build. Run it on Linux first.
4. **Do not split `Test` quietly.** To move tests out: add the new check, let the owner add its name to the ruleset, then move the files. In the other order there is a gap in which nobody runs them.
5. **Promotion is a written step.** The owner changes the ruleset. The same pull request updates `CLAUDE.md` and the steward skill, which name the required set.
6. **Release trains stay apart.** `release.yml` tags the web product from commits. The web's tags are `v<version>` (`.releaserc.json`). The desktop needs its own prefix, such as `desktop-v`, and its workflow must listen for that alone.

## 8. Evaluation of model features (rules 8 and 9)
- Each new prompt needs a set, a record, a budget, a gate in `GATE_REPORTS` and a case in the injection corpus. Text read back from an engine or from REA is a **new untrusted surface**, so it joins that corpus.
- Judge tool loops on a fake engine: right tool, right order, stops when told, refuses planted text, stays in budget. No engine is needed for this.
- **A record belongs to a prompt and the model that made it.** The committed ones say nothing about a small local model a user brings. Show "not evaluated with this model", or run a short self-check on the user's machine and store it as their own local record. Never let it write into the committed ones.
- Each real-model run costs money and needs the owner's go-ahead (steward skill). Put the cost in the subphase text.

## 9. Repositories and packages
"Opened" means the licence file was read.

| Name | Licence | Latest | Class | Use |
|---|---|---|---|---|
| [electron](https://www.npmjs.com/package/electron) | MIT, opened | 45.8.2, 2026-12-18 | DEPEND | shell, in `desktop/` only |
| [electron-builder](https://github.com/electron-userland/electron-builder) | MIT, opened | 26.18.0, **2026-10-20** (npm `latest`); 26.18.1, 2026-10-26, under the tag `v26` | DEPEND | packaging in CI |
| [playwright](https://playwright.dev/docs/api/class-electron) | Apache-2.0, opened | 1.66.1, 2026-12-17 | DEPEND | already here, locked at **1.65.1**; Electron driver is experimental |
| [bpy](https://pypi.org/project/bpy/) | GPL-3.0 (registry) | 5.3.1, 5.2.6 | PROCESS | CI tests of the GPL runner only |
| [fake-bpy-module](https://github.com/nutti/fake-bpy-module) | MIT, opened | 20261228 | DEPEND (dev) | types for Blender |
| [types-maya](https://pypi.org/project/types-maya/) | MIT, opened | 0.6.1, 2026-06-01 | DEPEND (dev) | types for Maya |
| [ruff](https://github.com/astral-sh/ruff) | MIT, opened | 0.17.8, 2026-12-17 | DEPEND (dev) | Python lint and format |
| [mypy](https://pypi.org/project/mypy/), [pytest](https://pypi.org/project/pytest/) | MIT, opened (mypy also carries typeshed, Apache-2.0) | 2.5.0, 2026-12-16; 9.2.0, 2026-10-27 | DEPEND (dev) | types and tests. Both need 3.10+ |
| [MCP conformance](https://github.com/modelcontextprotocol/conformance) | Apache-2.0 / MIT by contribution, opened | 0.2.0, 2026-12-17 | DEPEND (dev) | tests of our own MCP servers, over HTTP |
| [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) | Apache-2.0 / MIT by contribution, opened | server 2.6.0, 2026-12-17 | DEPEND | fakes are built on it |
| [zizmor](https://github.com/zizmorcore/zizmor) | MIT, opened | 1.33.1, 2026-11-22 | DEPEND (dev) | security lint of workflow files |
| [actionlint](https://github.com/rhysd/actionlint) | MIT, opened | 1.7.12, 2026-03-30 | DEPEND (dev) | syntax lint of workflow files |
| [Azure artifact-signing-action](https://github.com/Azure/artifact-signing-action) | MIT, opened | v2.0.0, 14 May (year not shown) | PROCESS | Windows signing, release only, pinned by commit |
| [GameCI unity-test-runner](https://github.com/game-ci/unity-test-runner) | MIT, opened | v4.4.1, 11 December | INSPIRE | good workflow shape. Not used until Unity's terms allow our seat |
| [Unity setup-unity-cli](https://github.com/Unity-Technologies/setup-unity-cli) | Unity Companion License, opened (only for Unity-dependent projects) | v1 | PROCESS | the official action, **if** Unity is ever allowed in CI. Never port it |
| [gh-actions-lock](https://github.com/github/gh-actions-lock) | UNVERIFIED | not checked | PROCESS | writes the workflow lockfile |
| `unityci/editor` images | Unity's terms | 6000.3.31f1 | AVOID | same reason |
| `ghcr.io/epicgames/unreal-engine` | Epic's EULA | not listed | AVOID here | private machine only |
| Docker Hub copies of Unreal, public Maya images | no permission seen | | AVOID | |
| [usd-core](https://pypi.org/project/usd-core/) | LicenseRef-TOST-1.0, opened. It says it differs from Apache-2.0 only in section 6, trademarks | 26.11, 2026-10-21 | DEPEND (dev) | independent check of USD files. Permissive; a licence scanner may need an entry |

## 10. What this means for the roadmap
**Before any desktop or bridge code (one phase-zero subphase each)**

| # | Work | Done when |
|---|---|---|
| Q1 | `.gitattributes` with `* text=auto eol=lf` and the binary types. All tracked text is LF already, so the diff is one file | a Windows runner checks out the tree and `licence.test.ts` passes there |
| Q2 | `FIRST_PARTY_ROOTS` and the widened guards | a planted `desktop/x.ts` that calls a model fails three guards |
| Q3 | `check-lock.js` for a second lock; the root `tsconfig` and `.dockerignore` exclusions | a planted install script in the desktop lock is refused before `npm ci` |
| Q4 | Folder licences, the closed list of `bridges/`, secret file names, binary types | a `bridges/new` with no `LICENSE` fails |

Also in phase zero, before new work lands: bring Docker back under 80 % of its limit, or have the owner raise it by a stated number.

**With the first desktop phase**

| # | Work | Done when |
|---|---|---|
| Q5 | `Desktop`, unsigned, Windows and macOS, not required | install, start, walk, quit and uninstall on clean runners |
| Q6 | `Local`, the edition lane on Linux | the hosted suite is untouched and still green |
| Q7 | Signed release, protected environment, its own tags | a fork's pull request cannot reach it, and a test holds that |

**With the first game-tool phase**

| # | Work | Done when |
|---|---|---|
| Q8 | Contract, fakes, the `Bridges` check | every bad mode in section 4.3 has a test on our side |
| Q9 | `Blender`: the wheel on pull requests, the program nightly | a grey-box level is built, exported and re-read by a second tool |
| Q10 | Engine records and their guard | editing a bridge file makes its record stale, and the screen says so |

**In each hardening subphase, add these four questions**

1. Which new check is ready to become required? Write the numbers.
2. Which engine records are stale? Name the versions no longer claimed.
3. Is there a folder with code no guard reads?
4. How close is each job to its time limit, over the last ten runs and not just one? Over 80 % is a task.

**Against the reference roadmap**

| It says | Here |
|---|---|
| Signed installers in the last phase (months 8 to 10) | Unsigned packaging must be in the **first** desktop phase. Signing accounts take weeks: start them now |
| Automated playtests through "unity-mcp Autopilot" | cannot run in this CI today. A record from a licensed machine |
| Nothing on tests or CI | the ten items above |

## 11. Questions for the owner
1. Does the repository stay **public** when the desktop edition arrives? Private macOS time costs $0.062 a minute, and larger or private use changes section 3.
2. Which licensed machines exist for Unity, Unreal and Maya records, on which systems, and who runs them?
3. Is an operation with no current engine record **refused** or **marked**?
4. Will you ask Unity in writing about CI (does a Pro serial on a GitHub-hosted runner need Build Server?), or buy a licence that allows it?
5. Do you want a private engine lab repository with one self-hosted machine, later?
6. Who may approve the signing environment?

## 12. Could not verify
- That `bpy` 5.2.6 imports on `ubuntu-latest` with no extra packages. The ten libraries are inferred to be there through Chrome and `xvfb`. Nothing was run.
- The official size of any Epic image, and Epic's EULA text on CI use. The size quoted is from an unofficial copy.
- Unity's Software Terms were read through a page reader. Counsel should read section 2.5. It does not settle whether a hosted runner of our own needs a "Build Server" subscription.
- Whether Chrome-less Windows and macOS runners need anything more for Blender.
- Memory use of Next, Postgres and Electron together on a 7 GB macOS runner.
- The release year of the Azure signing action's v2.0.0 (the page shows 14 May only).
- Which packages with install scripts `electron-builder`'s full tree brings. Only the top packages were looked up.
- How much of the 10 GB Actions cache is in use. The session could not read that endpoint.
- The GameCI release year (the page shows a day and a month only).
- Unity's rule on missing `.meta` files, from a manual page. Only its issue tracker was seen, in a search extract.
- Whether a public repository's artifacts count against the storage limit.
- Whether one CodeQL step takes four languages with `build-mode: none`.
- Licence and version of the `gh-actions-lock` extension.
- Whether workflow lockfiles accept actions kept inside this repository.

## Verification

Second pass, 2026-12-28, by a separate reader who tried to refute the report. Packages were unpacked and read, never run.

**Opened again and held up**

- *This repository:* the ruleset's eight names; the repository is public; every job limit; the run's times; 1,689 lines and five `STEP_SCRIPTS`; the root-only lock check; 12 of 25 Evals inputs; no `.gitattributes`, and all tracked text in LF; the root `tsconfig` pattern; `.dockerignore`; the `packages/*` glob; the file patterns of the guards named in section 6 (one correction below).
- *GitHub:* runner sizes, prices, the macOS job limit, cache size, and the quoted rules on self-hosted runners, fork secrets, artifacts, reviewers and skipped checks.
- *Packages:* versions and dates on npm and PyPI. Licence files of electron, electron-builder, playwright, both MCP packages, ruff, mypy, pytest, types-maya, zizmor, usd-core, fake-bpy-module, actionlint, the Azure action and GameCI's test runner.
- *Engines:* wheel sizes, the Linux wheel's 901 MB and 2,760 files, Blender's archive and checksum, Unity's `unityci/editor` size, both Unreal forum threads, Epic's token rule.

**Corrected**

| Was | Now |
|---|---|
| Runner facts read from the Ubuntu **24.04** list | `ubuntu-latest` is **26.04**, as this repository's own log shows. Plain `python3` there is 3.14 |
| "Test already uses 31m39", as the only pressure | Eight runs read: Docker reached 26 of 30 minutes (87 %); Test went from 17 to 32 minutes in three days |
| Pin actions by commit, as the best there is | Workflow lockfiles, generally available since 28 October 2026, also cover the actions inside actions |
| "Unity cannot run here" | Unity has an official action for hosted runners. It needs a paid serial or a floating server, and a clear answer on Build Server |
| electron-builder 26.18.0 dated 2026-12-18 | 2026-10-20. (18 December is Electron 45.8.2's date) |
| `bpy` needs five system libraries | Ten. The files it loads at start need five more |
| The conformance runner tests "our own MCP servers" | Over HTTP only |
| `incoming-request-body-reads` reads `src/` only | It also reads `packages/ui/src/` |
| The tldraw guard hits "any" licence key setting | Only the bare name. Prefixed names pass |
| A `.p8` file is unseen by the secret scan | It is PEM text, which the scan catches. `.p12`, `.pfx` and `.ulf` are not |
| Every prompt is gated in production | One is not (D17) |
| CodeQL: add three languages to one input | Also set the build mode and the category; one step for all is unproven |
| Unpacked Blender about 1,186 MiB | 1,180 MiB counted from the archive |
| Playwright 1.66.1 "already here" | 1.65.1 is locked here |
| Licences "registry" or "not opened" for eight packages | Files opened |

**Still open:** section 12.
