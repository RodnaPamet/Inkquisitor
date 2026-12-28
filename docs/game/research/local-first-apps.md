# Local-first AI desktop apps: what to copy, what to only read, and how to find the artist's tools

*Researched 2026-12-28 and checked again the same day (see "Verification"). A dated record, not maintained.*

This report looks at other people's desktop apps. The choice of shell is in `desktop-shell.md`, the database in `local-data-layer.md`, the tool protocol in `mcp-router-security.md`. Here: which code can be lifted, which ideas are worth keeping, where secrets go, and how to find Unity, Unreal, Blender and Maya on a machine.

## 1. The short answer

1. **Goose is the best source.** Apache-2.0, Electron, active (1.64.0 on 17 December). Its desktop folder holds small, clean modules for starting a local server, recording a failed start, reading the login shell's PATH, and asking before a tool runs.
2. **GitHub Desktop is the best source for finding installed programs.** MIT. One table per system, checked by name *and* publisher. Its subject is code editors. The checks and the result shape carry over. **Its fixed key names do not**: Blender's key is a code that changes with every release, and one path per program is not enough for us (3.2).
3. **Paperclip supports the plan, but does not prove it.** MIT, a Node server that starts its own PostgreSQL on a user's machine. It is started from a command line, has no desktop installer, uses beta PostgreSQL packages and has no pgvector. It also shows three mistakes to avoid.
4. **Most of the famous names cannot be copied.** Cherry Studio, Open WebUI Desktop, the new Comfy Desktop, Stability Matrix, Khoj, Reor and Logseq are AGPL. Zed is GPL. Read them, take nothing.
5. **Two are gone.** Roo Code was shut down and archived on 15 May 2026. Reor was archived on 7 March 2026.
6. **Secrets: Electron's asynchronous `safeStorage`.** The synchronous form is removed in Electron 46. `keytar` is dead.
7. **Finding tools: ask the vendor's own program first.** Unity has one. For the other three we read files and registry keys that are mostly undocumented. Always check that the program is there, and always offer "choose it myself".

The reference roadmap asks for "MCP Auto-Discovery" and "green status lights". Under that title it means finding installed *programs* with `dcc-mcp-core`, then one-click bridge installs. Both parts need care. See section 7.

## 2. The apps, one by one

"File opened" means the LICENSE file itself was read. Star counts are from the repository page on the day.

### 2.1 Code we may copy

| App | Licence (file opened) | Latest | Stars | Shell | Class |
|---|---|---|---|---|---|
| [Goose](https://github.com/aaif-goose/goose) (moved from `block/goose`; old links redirect) | Apache-2.0, [yes](https://raw.githubusercontent.com/block/goose/main/LICENSE) | [1.64.0](https://github.com/block/goose/releases), 2026-12-17 | 58.3k | Electron 45.4.1 with electron-builder 26.18.0 and electron-updater 6.8.11 ([package.json](https://raw.githubusercontent.com/aaif-goose/goose/main/ui/desktop/package.json)), Rust server | **PORT** (desktop modules) |
| [GitHub Desktop](https://github.com/desktop/desktop) | MIT, [yes](https://raw.githubusercontent.com/desktop/desktop/development/LICENSE) | [4.0.1](https://github.com/desktop/desktop/releases), 17 December | 22.3k | Electron | **PORT** (tool finder; code only, GitHub's logos and marks are [excluded](https://github.com/desktop/desktop)) |
| [Invoke launcher](https://github.com/invoke-ai/launcher) | Apache-2.0, [yes](https://raw.githubusercontent.com/invoke-ai/launcher/main/LICENSE) | [1.9.0-post.1](https://github.com/invoke-ai/launcher/releases), 2026-12-05 | 59 | Electron, React, bundled `uv` | **PORT** (small parts) |
| [Paperclip](https://github.com/paperclipai/paperclip) | MIT, [yes](https://raw.githubusercontent.com/paperclipai/paperclip/master/LICENSE) | npm 2026.1221.0 | 125k | None. A Node server and a web page. "Desktop App" is only on its roadmap | **PORT** (small parts) |
| [AFFiNE](https://github.com/toeverything/AFFiNE) | **Mixed**: `packages/backend` and `packages/common/native` have their own licence, the rest is MIT ([split](https://raw.githubusercontent.com/toeverything/AFFiNE/canary/LICENSE), [MIT text](https://raw.githubusercontent.com/toeverything/AFFiNE/canary/LICENSE-MIT)), yes | [0.27.5](https://github.com/toeverything/AFFiNE/releases), 2026-12-26 | 83.4k | Electron | **PORT** (only from `packages/frontend/apps/electron`) |
| [Jan](https://github.com/janhq/jan) | Apache-2.0, [yes](https://raw.githubusercontent.com/janhq/jan/main/LICENSE). It asks for credit in user documentation | [0.8.8](https://github.com/janhq/jan/releases), 28 October | 46.9k | Tauri 2.8.5, Rust | **INSPIRE**, by language: it is Rust and we are not |
| [LibreChat](https://github.com/danny-avila/LibreChat) | MIT, [yes](https://raw.githubusercontent.com/danny-avila/LibreChat/main/LICENSE) | [0.8.9](https://github.com/danny-avila/LibreChat/releases), 17 November; 0.9.0-rc1, 25 December (the page marks every one of them "Pre-release") | 48.7k | None (server) | **PORT** (two ideas in code) |
| [Cline](https://github.com/cline/cline) | Apache-2.0, [yes](https://raw.githubusercontent.com/cline/cline/main/LICENSE) | [4.1.30](https://github.com/cline/cline/releases), 16 December | 72.4k | VS Code, CLI and a native desktop app | **INSPIRE**: tied to its own state and messages |
| [AnythingLLM](https://github.com/Mintplex-Labs/anything-llm) | MIT, [yes](https://raw.githubusercontent.com/Mintplex-Labs/anything-llm/master/LICENSE) | [1.21.0](https://github.com/Mintplex-Labs/anything-llm/releases), 11 December | 69.7k | **No desktop source in the repository.** Only the server and page are open | **INSPIRE** |
| [VS Code](https://github.com/microsoft/vscode) | MIT, [yes](https://raw.githubusercontent.com/microsoft/vscode/main/LICENSE.txt) | not read | not read | Electron | **INSPIRE**: good code, too many internal imports to lift |

### 2.2 Ideas only, no code

| App | Licence | State | Worth knowing |
|---|---|---|---|
| [Cherry Studio](https://github.com/CherryHQ/cherry-studio) | AGPL-3.0 ([file opened](https://raw.githubusercontent.com/CherryHQ/cherry-studio/main/LICENSE)), or a paid licence | [2.2.12](https://github.com/CherryHQ/cherry-studio/releases), 2026-12-25. 54.9k stars. Electron | Nearest in feel. Code is off limits |
| [Open WebUI Desktop](https://github.com/open-webui/desktop) | AGPL-3.0 ([file opened](https://raw.githubusercontent.com/open-webui/desktop/main/LICENSE)) | [0.1.4](https://github.com/open-webui/desktop/releases), 2026-11-02. 3.5k stars. Electron, Svelte | Early |
| [Comfy Desktop, old](https://github.com/Comfy-Org/desktop) | GPL-3.0 (page) | **Archived 2026-06-26** | Replaced by the next one |
| [Comfy Desktop, new](https://github.com/Comfy-Org/Comfy-Desktop) | AGPL-3.0 or later, or paid. Its bridge-types package alone is MIT (page) | About 1.0k stars. Electron, Vue | **A snapshot before each risky change, and a rollback.** Ready-made environments instead of running an installer on the user's machine |
| [Stability Matrix](https://github.com/LykosAI/StabilityMatrix) | AGPL-3.0 source ([file opened](https://raw.githubusercontent.com/LykosAI/StabilityMatrix/main/LICENSE)); the shipped program has a **separate EULA** (page) | 9.2k stars. .NET | One data folder that can move to another drive |
| [Pinokio](https://github.com/pinokiocomputer/pinokio) | MIT (page) | 8.5k stars. Electron | **AVOID as a model.** It runs scripts from public git repositories. Its own page says the risk is a script that leaves its folder on purpose |
| [Zed](https://github.com/zed-industries/zed) | GPL-3.0-or-later, some parts Apache-2.0 (page) | 97.8k stars. Rust | Nothing for us |
| [Khoj](https://github.com/khoj-ai/khoj) | AGPL-3.0 (page) | "Maintenance mode". 38.6k stars | Its pip route needs the user to have PostgreSQL with pgvector. A first-run step most people fail |
| [Reor](https://github.com/reorproject/reor) | AGPL-3.0 (page) | **Archived 2026-03-07** | Dead |
| [Logseq](https://github.com/logseq/logseq) | AGPL-3.0 (page) | 46.1k stars | Nothing for us |
| [Roo Code](https://github.com/RooCodeInc/Roo-Code) | Apache-2.0 (page) | **Shut down, archived 2026-05-15** | Do not build on it |
| [Dive](https://github.com/OpenAgentPlatform/Dive) | MIT (page) | 1.8k stars. Electron and Tauri | A warning. See 4.3 |
| [Outerbase Studio Desktop](https://github.com/outerbase/studio-desktop) | **None shown on the page** | 186 stars | AVOID. No licence means no right to copy |
| LM Studio, Pieces | Closed | | LM Studio keeps servers in an in-app `mcp.json` editor and warns that they "can run arbitrary code" ([docs](https://lmstudio.ai/docs/app/mcp)). Pieces was not studied |
| Dify desktop | | **No official app found.** Only a third party's wrapper around `localhost` turned up | |

## 3. Modules worth lifting

All were read through a page reader, not run. Open each file again at a fixed commit before copying, and add a row to `docs/carve-manifest.md`. Apache-2.0 files need their notice kept and our changes stated; add them to `NOTICE`.

### 3.1 Goose, `ui/desktop/src/`

| File | What it does | Change before use |
|---|---|---|
| [`startupDiagnostics.ts`](https://raw.githubusercontent.com/aaif-goose/goose/main/ui/desktop/src/startupDiagnostics.ts) | One JSON file per start: steps, times, exit code, last 80 lines of error output. Keeps the newest 20. Node built-ins only | **It redacts nothing.** Put every line through `redaction.ts` first |
| [`loginShellPath.ts`](https://raw.githubusercontent.com/aaif-goose/goose/main/ui/desktop/src/loginShellPath.ts) | A Mac app started from the Dock gets a short PATH. This asks the login shell with `printenv PATH`, 5 second limit, once per run. Null on Windows and inside Flatpak | It starts an **interactive login shell** (`-l -i -c`), so the user's own profile scripts run. Use only to *find* tools. Do not pass the whole user environment to children |
| [`gooseServeLeaseRegistry.ts`](https://raw.githubusercontent.com/aaif-goose/goose/main/ui/desktop/src/gooseServeLeaseRegistry.ts) | Which window uses which server. Notices an exit nobody asked for. Cleans up once | Simplify: we have one server |
| [`gooseServe.ts`](https://raw.githubusercontent.com/aaif-goose/goose/main/ui/desktop/src/gooseServe.ts) | Finds the program (an override is refused in a packaged build), waits for `/status`, stops the tree, hard kill after 5 s | Four faults below |
| [`components/ToolCallConfirmation.tsx`](https://raw.githubusercontent.com/aaif-goose/goose/main/ui/desktop/src/components/ToolCallConfirmation.tsx), [`ToolApprovalButtons.tsx`](https://raw.githubusercontent.com/aaif-goose/goose/main/ui/desktop/src/components/ToolApprovalButtons.tsx) | Allow once, always, deny. "Always" is hidden when the call carries a warning. A request that is no longer active shows an error. Direction-changing characters are escaped **only for the path of the `write` tool**; the general argument view does not escape them ([ToolCallArguments.tsx](https://raw.githubusercontent.com/aaif-goose/goose/main/ui/desktop/src/components/ToolCallArguments.tsx)) | Rebuild on our own components. Keep the rules, and escape in **every** argument and in the tool name |

Faults in `gooseServe.ts`: it closes the port it probed before the server takes it, so another program can take it; it puts the secret in the address as `?token=`, where logs catch it; on Windows it goes straight to `taskkill /f /t`, which is a crash for a database; it never restarts anything.

Its Rust side is ideas only for us, but good ones: a stored permission is keyed on the tool name **and a hash of the exact arguments**. The end date is optional there, and without one it never ends; ours must be required. The server is not in the key either, so two servers with one tool name share a permission ([permission_store.rs](https://raw.githubusercontent.com/aaif-goose/goose/main/crates/goose/src/permission/permission_store.rs)).

### 3.2 GitHub Desktop, `app/src/lib/editors/`

| File | What it does |
|---|---|
| [`win32.ts`](https://raw.githubusercontent.com/desktop/desktop/development/app/src/lib/editors/win32.ts) | A table of programs: uninstall keys (this user, this machine, 32-bit view), a name prefix, **a publisher list**, program names to try. Takes the first path that exists. Reads with `registry-js` |
| [`darwin.ts`](https://raw.githubusercontent.com/desktop/desktop/development/app/src/lib/editors/darwin.ts) | Looks up the app by its bundle identifier with `app-path`. Finds it wherever the user put it. One failed lookup does not stop the rest |
| [`linux.ts`](https://raw.githubusercontent.com/desktop/desktop/development/app/src/lib/editors/linux.ts) | A list of paths, with snap and flatpak ones. The user's flatpak path has no leading `/` or `~`, so it probably never matches. Fix it |

**What does not carry over.** `win32.ts` looks up *fixed* uninstall key names (a product code per editor) and returns only the *first* path for each. It lists keys only for JetBrains Toolbox. For our tools: list all uninstall keys, match publisher and name, and keep every version. Unreal is not found this way at all (6.3).

The publisher check matters, but it is weak. A registry entry is a claim any program can write, the publisher text included. We will *run* what it names, so check the program's own signature too.

### 3.3 Others

| Source | File | Take |
|---|---|---|
| Invoke | [`src/main/shutdown.ts`](https://raw.githubusercontent.com/invoke-ai/launcher/main/src/main/shutdown.ts) | One function. Electron does not wait for clean-up on quit; this holds the quit until it is done. We need exactly this to stop PostgreSQL cleanly. Add a time limit: it has none, and a clean-up that hangs blocks the quit for good. It logs an error and quits anyway |
| Invoke | [`src/main/install-manager.ts`](https://raw.githubusercontent.com/invoke-ai/launcher/main/src/main/install-manager.ts) | The pattern, if we ever need Python: bundled `uv`, managed Python only, `uv sync --frozen`, a repair mode, credentials in the environment and never in the arguments |
| Paperclip | npm `@paperclipai/db` (its package has no licence file; copy the notice from the repository), `dist/embedded-postgres-error.js`, `dist/migration-runtime.js` | A buffer of PostgreSQL's last log lines, put into the error the user sees. Reading `postmaster.pid` for process and port. Also worth reading: `embedded-postgres-lifecycle.js` removes the exit hooks the `embedded-postgres` package adds on import, so one owner decides when the database stops |
| Paperclip | same, `dist/backup-lib.js` | Read only. We use `pg_dump` |
| AFFiNE | [`src/main/security-restrictions.ts`](https://raw.githubusercontent.com/toeverything/AFFiNE/canary/packages/frontend/apps/electron/src/main/security-restrictions.ts) | Blocks navigation away from the app, denies every new window. It only *defines* `checkSource`; each message handler must call it. **It is not self-contained**: port `shared/internal-origin.ts` (rewrite it for our address) and [`security/open-external.ts`](https://raw.githubusercontent.com/toeverything/AFFiNE/canary/packages/frontend/apps/electron/src/main/security/open-external.ts) (opens only `http:`, `https:` and `mailto:`) with it. Drop its `/redirect-proxy` part |
| AFFiNE | [`src/main/secure-storage.ts`](https://raw.githubusercontent.com/toeverything/AFFiNE/canary/packages/frontend/apps/electron/src/main/secure-storage.ts) | Picks the right Linux password store for GNOME or KDE |
| LibreChat | [`packages/api/src/mcp/approval.ts`](https://raw.githubusercontent.com/danny-avila/LibreChat/main/packages/api/src/mcp/approval.ts) | **An approval is tied to a fingerprint of the server's configuration.** Change the command or the address and the old "always allow" is void. The file only *builds* the fingerprint; where it is compared was not read. Rewrite it small; it leans on its own packages |
| LibreChat | [`packages/api/src/mcp/connection.ts`](https://raw.githubusercontent.com/danny-avila/LibreChat/main/packages/api/src/mcp/connection.ts) | Read only: a per-server stop after repeated failures, three retries with growing waits |

**Paperclip's three mistakes** (npm version 2026.824.1 was read first; all three still stand in the newest, 2026.1221.0): user and password are both the fixed word `paperclip` on a loopback port, so any local program can read everything; if it finds a server already running it uses it without proving it is its own (that check happens only when the process file is missing); it deletes `postmaster.pid` when it judges it stale. Do what `local-data-layer.md` says instead. Its database uses `pg_trgm` and `fuzzystrmatch`, not pgvector.

## 4. How they solve the shared problems

### 4.1 Side by side

| Problem | What good looks like | Seen in |
|---|---|---|
| Bundled runtime | Jan swaps `npx` for its own Bun and `uvx` for its own `uv`, and goes back to the user's if the start fails ([helpers.rs](https://raw.githubusercontent.com/janhq/jan/main/src-tauri/src/core/mcp/helpers.rs)). Comfy ships ready environments | Jan, Comfy |
| Dead child | Check every 30 s with a 2 s limit. Restart after 1 s, doubling to 30 s ([constants.rs](https://raw.githubusercontent.com/janhq/jan/main/src-tauri/src/core/mcp/constants.rs), [helpers.rs](https://raw.githubusercontent.com/janhq/jan/main/src-tauri/src/core/mcp/helpers.rs)). **Jan never gives up.** Ours must | Jan |
| Left-over child after a crash | A lock file with both process numbers. **Refuses to kill a process it cannot identify**, but only for one built-in server whose port is taken (`helpers.rs`). The lock file code itself ([lockfile.rs](https://raw.githubusercontent.com/janhq/jan/main/src-tauri/src/core/mcp/lockfile.rs)) only asks whether a process number is in use, so a reused number passes as alive. Store the start time and program path as well | Jan |
| Quitting | A time limit per child and one for all, shorter on quit (0.5 s each, 1.5 s in all) than on restart (2 s, 5 s). **Too short for a database**; give PostgreSQL its own, longer limit | Jan |
| Tool servers | Per-tool hiding. "Stopped by you" is marked apart from a crash. Jan ships its built-in servers off: copy that. Do not copy AnythingLLM, which starts every server unless told not to and hands it the whole shell environment ([hypervisor](https://raw.githubusercontent.com/Mintplex-Labs/anything-llm/master/server/utils/MCP/hypervisor/index.js)) | Jan, AnythingLLM |
| Big answers | Cut at 40,000 characters | Jan |
| Where data is | "Open storage" from the version number. The folder can be moved from Settings ([docs](https://docs.anythingllm.com/installation-desktop/storage)) | AnythingLLM |
| Updates | Two update addresses, one a fallback, and a signature check ([config](https://raw.githubusercontent.com/janhq/jan/main/src-tauri/tauri.conf.json)). Release candidates that are later promoted: said of Comfy, UNVERIFIED; its [settings page](https://docs.comfy.org/installation/desktop/usage/settings.md) says there is no channel to choose | Jan |
| Changing stored settings | A version number beside the file and small numbered steps ([setup.rs](https://raw.githubusercontent.com/janhq/jan/main/src-tauri/src/core/setup.rs)) | Jan |

AnythingLLM deletes the old data folder after a move. We should keep it until the new one has opened and passed a check.

### 4.2 Telemetry

| App | Default |
|---|---|
| Goose | Off until the user says yes. But setup-screen events **skip that check** and may go before the choice ([posthog.rs](https://raw.githubusercontent.com/aaif-goose/goose/main/crates/goose/src/posthog.rs)) |
| AnythingLLM | **On.** PostHog, with an opt-out ([page](https://github.com/Mintplex-Labs/anything-llm)) |
| Comfy Desktop | PostHog. The setup asks, and the switch "shows on until you turn it off" ([settings](https://docs.comfy.org/installation/desktop/usage/settings.md)) |
| Jan | Its page rules allow two PostHog addresses. Default not checked |

Our privacy page says "no analytics", and a test holds it. **Keep it so on the desktop.** Offer a "save a support file" button instead: the user sees it, and the user sends it.

### 4.3 Install links are an attack

Dive let a crafted link add a tool server and run a command. [CVE-2026-23523](https://osv.dev/vulnerability/CVE-2026-23523), severity 9.6, fixed in 0.13.0. A similar hole was found in [VS Code](https://oasis.security/blog/envade-vscode-mcp-vulnerability): its install window hid environment variables and headers (CVE-2026-41613, fixed in 1.119.1). **Have no install links.** Our tool bridges are a fixed list, shipped with the app.

Two smaller leaks to learn from: Jan prints its whole server list, keys included, at its most detailed log level. AFFiNE has one handler, `getWorkspaceLeaseProviders`, that returns the keys themselves while the others strip them ([handlers.ts](https://raw.githubusercontent.com/toeverything/AFFiNE/canary/packages/frontend/apps/electron/src/main/byok-storage/handlers.ts)). That the window can reach it is likely, not confirmed.

## 5. Where to keep secrets

| Library | Licence (file opened) | Latest | State | Class |
|---|---|---|---|---|
| Electron [`safeStorage`](https://www.electronjs.org/docs/latest/api/safe-storage) | MIT, with Electron | Electron 45.8.2 | Use `encryptStringAsync` and `decryptStringAsync`. The old calls are deprecated and "will be removed in Electron 46", which is in beta now. Old data can be read with the new calls. When `decryptStringAsync` answers `shouldReEncrypt`, write the value again | **DEPEND** |
| [@napi-rs/keyring](https://github.com/Brooooooklyn/keyring-node) | MIT, yes (npm package) | 2.1.3, 2026-12-14 | Active. 12 prebuilt targets, Windows, Mac and Linux. Has a `keytar`-shaped entry point. **On Linux it falls back to the kernel's keyring**, which does not last; ask for `linux: { store: 'secret-service' }`, which fails loudly instead | **DEPEND**, only for a program that runs without Electron |
| [keyring-rs](https://github.com/open-source-cooperative/keyring-rs) | MIT or Apache-2.0 (page and crates.io) | [4.2.0](https://docs.rs/crate/keyring/latest), 2026-08-29; 5.0.0-alpha.2, 2026-12-27 | Active. Split into `keyring-core` and one crate per store | Not needed. Rust only |
| [keytar](https://github.com/atom/node-keytar) | MIT (page) | 7.9.0 | **Archived 2022-12-15** | AVOID |
| `@github/keytar` | MIT (npm) | 7.10.6 | npm says "Package no longer supported" | AVOID |
| [cross-keychain](https://github.com/magarcia/cross-keychain) | MIT, yes (npm package) | 2.0.0, 2026-11-08 | A layer over `@napi-rs/keyring` | AVOID: adds nothing |
| [Tauri Stronghold](https://v2.tauri.app/plugin/stronghold/) | MIT or Apache-2.0 (npm) | 2.4.0; 3.0.0-alpha.3 on crates.io | **Not deprecated on its page**, against what is often said. But its engine, `iota_stronghold`, last moved on 2024-05-13 ([crates.io](https://crates.io/crates/iota_stronghold)), and it needs a password from the user | AVOID |

What `safeStorage` gives, from its page:

| System | Protected from | Trap |
|---|---|---|
| macOS | Other users **and** other apps | An unsigned or differently signed build asks again after every update |
| Windows | Other users only. **Any program of the same user can read it** | Say so. Do not promise more |
| Linux | Depends on the desktop | With no store it uses a fixed password. `getSelectedStorageBackend()` answers `basic_text` (and `unknown` before the app is ready). `isAsyncEncryptionAvailable()` alone is **not** a safe test: the page says the asynchronous calls use "a fallback provider" when there is no store, and does not say how to detect it. Check both, and **test it on a Linux machine without a store**. Refuse, or ask the user for a passphrase |

Rules:

- **Never fall back to a file in silence.** Goose does as far as the user can see: if the keychain is not available it turns it off, writes `secrets.yaml` and leaves only a log line ([base.rs](https://raw.githubusercontent.com/aaif-goose/goose/main/crates/goose/src/config/base.rs)).
- Goose keeps all secrets in one keychain entry, so the user sees one prompt, not ten. `safeStorage` gives the same: one key, our own file.
- **A key that cannot be read is not a missing key.** AFFiNE drops one it cannot decrypt, without a word (same `handlers.ts`), and by our reading the next save then loses it for good. For `DATA_ENCRYPTION_KEY` that would lose the author's work. Stop and explain.
- AFFiNE still uses the synchronous calls. VS Code uses [only the asynchronous ones](https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/encryption/electron-main/encryptionMainService.ts) to encrypt and decrypt. Follow VS Code there, but not its `setUsePlainTextEncryption(true)` option on Linux.
- A keychain entry does not move to a new computer. The data key needs a recovery key shown to the author. `local-auth-saas.md` has that design.

## 6. Finding Unity, Unreal, Blender and Maya

### 6.1 Rules for all four

1. Order: the user's own choice, the vendor's program, a file or registry key, the default folder, the PATH.
2. Every answer is a *candidate*. Check that the program exists. On Windows and macOS check its signature before running it.
3. Read a version without starting the interface where we can.
4. Keep every version found. A studio has several. The game project says which one it needs.
5. "Not found" is a fact about our search. Never say "not installed". Always offer "choose it myself".
6. Look again on request and when the app gains focus, never in a tight loop.

### 6.2 Unity

**Ask the Unity CLI.** `unity editors -i --format json` ([commands](https://docs.unity.com/en-us/unity-cli/reference/editor-project-commands)). The answer has `success`, `command`, `data`, `errors` and `warnings`; exit code 11 means not found ([formats](https://docs.unity.com/en-us/unity-cli/reference/output-formats)). The commands page itself shows the shorter `--json`; the formats page shows both. The field names inside `data` are not documented. Piped output is tab-separated unless a format is named, so always name it.

**Finding the CLI itself.** Unity says the Hub installs and updates it by default ([page](https://docs.unity.com/en-us/unity-cli/unity-cli)). It can also come from a script, Homebrew or `winget install Unity.CLI`. On Linux the script puts it in `~/.local/bin/unity`; the Windows and macOS folders are not stated ([page](https://docs.unity.com/en-us/unity-cli/use-unity-cli)). `UNITY_CLI_HOME` changes the folder. So look on the PATH and there, then ask the user. Whether listing editors needs a sign-in is not stated.

**Do not use the old Hub command.** `Unity Hub -- --headless editors -i` is deprecated from Hub 3.18.0 and does not run in Hub 4 ([page](https://docs.unity.com/en-us/hub/hub-cli)).

Fallback, when the CLI is not there:

| What | Windows | macOS | Linux | Source |
|---|---|---|---|---|
| Default editors folder | `C:\Program Files\Unity\Hub\Editor` | `/Applications/Unity/Hub/Editor` | `~/Unity/Hub/Editor` | [Unity](https://docs.unity.com/en-us/hub/settings) |
| Hub's data folder | `%APPDATA%\UnityHub` | `~/Library/Application Support/UnityHub` | `~/.config/unityhub` by Unity's log page; `~/.config/UnityHub` in the crate. **Try both** | [Unity log page](https://docs.unity.com/en-us/hub/hub-log-locations), crate below |
| Folder chosen by the user | `secondaryInstallPath.json` in the data folder: one JSON string. `""` means "not set" | same | same | `unity-hub` crate 0.6.1 |
| Editors added by hand | `editors.json` in the data folder: version, then a record with `version`, `location`, `manual`. `location` is a list; its first path is the editor program itself | same | same | same |
| The program | `<version>\Editor\Unity.exe` | `<version>/Unity.app/Contents/MacOS/Unity` | `<version>/Editor/Unity` | same |

The crate is [`unity-hub`](https://crates.io/crates/unity-hub), Apache-2.0 by its `Cargo.toml` (no licence file in the package). It dates from April 2026, **before Hub 4**. A file named `editors-v2.json` is sometimes mentioned; no source for it was found. Treat these files as hints.

### 6.3 Unreal Engine

There is no vendor command for this.

| What | Where | Source |
|---|---|---|
| Launcher installs, Windows | `%ProgramData%\Epic\UnrealEngineLauncher\LauncherInstalled.dat`. JSON: `InstallationList`, each with `InstallLocation`, `NamespaceId`, `ItemId`, `ArtifactId`, `AppVersion`, `AppName`. An engine's `AppName` is like `UE_5.5`; keep only those entries | [Epic forum post](https://forums.unrealengine.com/t/where-does-the-engine-launcher-keep-its-settings-specifically-engines-install-locations-on-windows/1168872). Epic's page confirms only the `ProgramData\Epic` folder ([page](https://dev.epicgames.com/documentation/en-us/unreal-engine/multiple-launcher-unreal-engine-installs)) |
| Machine key, Windows | `HKLM\SOFTWARE\EpicGames\Unreal Engine\<version>`, value `InstalledDirectory`. Note: **`EpicGames`, no space** | Same post; forum reports |
| Engines built from source, Windows | `HKCU\Software\Epic Games\Unreal Engine\Builds`. Name is a GUID or a chosen name, data is the folder. Note: **`Epic Games`, with a space** | [X157 notes](https://x157.github.io/UE5/Windows-Registry-Keys) |
| Launcher overrides, Windows | `…\Epic Games\EpicGamesLauncher\Overrides\UE_<version>`, value `InstallLocation`, in HKLM or HKCU, plain or under `WOW6432Node`. These are set by hand, so most machines have none | Epic's page above |
| Default folder | `%ProgramFiles%\Epic Games\UE_5.x`; macOS `/Users/Shared/Epic Games/UE_5.x` | [`ue4cli`](https://pypi.org/project/ue4cli/) 0.0.54, MIT, file opened |
| Linux | `~/.config/Epic/UnrealEngine/Install.ini`, section `[Installations]`, GUID to folder | Search result citing a third-party note |
| Editor | Windows `Engine\Binaries\Win64\UnrealEditor.exe`, and `UnrealEditor-Cmd.exe` for no window | `ue4cli` |
| Editor, macOS | `Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor` | `ue4cli` |

Match a project by `EngineAssociation` in its `.uproject`: `5.5` means `UE_5.5`; a GUID means a source build. One forum user had an engine that both registry keys and the default folder missed; only `LauncherInstalled.dat` had it. Read that file first. Even so, "choose it myself" is not optional. Do not copy `ue4cli`: its finder only looks for `UE_4.` folders, on Windows and on macOS.

### 6.4 Blender

| Install type | Where | Source |
|---|---|---|
| **Installer, Windows: try this first** | `HKLM\Software\Microsoft\Windows\CurrentVersion\Uninstall\{product code}`. The code changes with each release, so list all keys and match `Publisher` = `Blender Foundation`. `InstallLocation` is the folder, `DisplayVersion` the version | Read from Blender's [packaging file](https://raw.githubusercontent.com/blender/blender/main/build_files/cmake/packaging.cmake) and CMake's [installer generator](https://raw.githubusercontent.com/Kitware/CMake/master/Source/CPack/WiX/cmCPackWIXGenerator.cxx), which sets `InstallLocation` by default. Not seen on a live machine |
| Default folder, Windows | `C:\Program Files\Blender Foundation\Blender <x.y>\blender.exe` | Same packaging file (`Blender Foundation/Blender <major>.<minor>`) |
| Default folder, macOS | `/Applications/Blender.app/Contents/MacOS/Blender` | General knowledge. **UNVERIFIED** |
| File association, Windows | `Software\Classes\.blend` (HKCU first, then HKLM), default value names a class; that class's `shell\open\command` holds the path. It names **`blender-launcher.exe`**. Use `blender.exe` beside it | Blender's own [source](https://raw.githubusercontent.com/blender/blender/main/source/blender/blenlib/intern/winstuff.cc) (GPL: facts only, no code) |
| Microsoft Store | Path holds `\WindowsApps\`. Such an install never registers the file association | Blender's source, as above |
| Steam | Steam's folder from the registry, then `steamapps\libraryfolders.vdf`, then the app's `appmanifest_<id>.acf` | The usual way to find any Steam app, in third-party code. Blender's app number is UNVERIFIED |
| Zip, Linux package, snap, flatpak | No common record. PATH, then "choose it myself" | |

The association is only a second clue. The installer **does** register it, for all users: its [template](https://raw.githubusercontent.com/blender/blender/main/release/windows/installer_wix/WIX.template) runs the launcher with `--register-allusers`. The first version of this report said the opposite. But there is one association however many versions are installed, and uninstalling can leave it pointing at nothing ([report](https://developer.blender.org/T81251)). Flamenco, a Blender project tool, hit a machine where it failed ([issue](https://projects.blender.org/studio/flamenco/issues/99438)). A zip copy is common and leaves no trace at all. Version: `blender --version`, which opens no window.

### 6.5 Maya

| What | Where | Source |
|---|---|---|
| `mayapy`, Windows | `C:\Program Files\Autodesk\Maya<year>\bin\` | [Autodesk](https://help.autodesk.com/cloudhelp/2026/ENU/Maya-Scripting/files/GUID-D64ACA64-2566-42B3-BE0F-BCE843A1702F.htm), Maya 2026; the 2023 page says the same |
| `mayapy`, Linux | `/usr/autodesk/Maya<year>/bin/` as printed. Real folders are often written `maya<year>`: check both | same |
| `mayapy`, macOS | `/Applications/Autodesk/maya<year>/Maya.app/Contents/bin/` | same |
| Registry | `HKLM\SOFTWARE\Autodesk\Maya\<year>\Setup\InstallPath`, value `MAYA_INSTALL_LOCATION`. Read the 64-bit view | Forum posts for 2011 and 2022, which disagree on whether the last word is a key or a value ([one](https://forums.autodesk.com/t5/maya-forum/how-to-get-maya-installed-location-in-python/td-p/10912586), [two](https://facefx.com/node/1171)). **Not confirmed for 2025 or later** |
| Override | `MAYA_LOCATION`. Autodesk strongly discourages it on macOS | [Autodesk](https://help.autodesk.com/cloudhelp/2023/ENU/Maya-EnvVar/files/GUID-228CCA33-4AFE-4380-8C3D-18D23F7EAC72.htm) |

For Maya the default folder is better documented than the registry. Try it first. Found is not licensed.

### 6.6 Reading the registry from Node

| Package | Licence (file opened) | Latest | Class |
|---|---|---|---|
| [`registry-js`](https://github.com/desktop/registry-js) | MIT, yes | 1.16.1, 2025-05-21 | **DEPEND.** Lists keys and values, which we need. Native: one more file to sign. Loads only on Windows. **Its install script downloads a built file from GitHub, or compiles one, on every system**, CI included. That moves the held list in `tests/unit/ci-workflow.test.ts` (`LOCK_INSTALL_SCRIPTS`). No release since May 2025 |
| `@vscode/windows-registry` | MIT, yes | 1.3.0, 2026-09-30 | AVOID: reads one named value, cannot list |
| `winreg` | BSD-2-Clause (npm) | 1.2.5, 2023 | AVOID: old |
| Windows' own `reg.exe query` | n/a | n/a | Fallback, and worth trying first: no native file and no install script, but its text must be parsed. We only read, and only a few keys |
| [`app-path`](https://github.com/sindresorhus/app-path) (macOS) | MIT, yes | 4.0.0, 2023-06 | DEPEND, or write the few lines |

## 7. What this means for the roadmap

1. **Desktop foundation phase.** One subphase "supervisor": port `shutdown.ts`, `startupDiagnostics.ts` and the lease idea. Add what none of them has: a held port or socket, a clean stop for PostgreSQL, a time limit on quit, restarts that give up after a few tries, and redaction. PostgreSQL gets its own stop and its own time limit. Tests: kill each child, kill the shell, fill the port, start twice.
2. **Same phase, "secrets".** Asynchronous `safeStorage` in the main process only. Tests: Linux with no store refuses in words; an unreadable data key stops the app and never makes a new key.
3. **Same phase, "window rules".** Port AFFiNE's restrictions with the two small files they need. No navigation out, no new windows, sender checked, no install links.
4. **Game phase, first subphase: "find the tools".** A table per system in the shape of GitHub Desktop's, but listing uninstall keys instead of asking for fixed ones, and keeping every version. Each result has: product, version, path, how it was found, publisher checked or not, chosen by the user or not. Unity through its CLI. Tests run on made-up folders and registry exports, not on a real Maya. Before that phase closes, **a person checks sections 6.3 to 6.5 on real Windows and Mac machines.** Several rows here are forum knowledge.
5. **Same phase, "permissions".** An "always allow" holds for one tool, one set of arguments or one named scope, one bridge version, and one configuration fingerprint. It ends. It is never offered for deleting, running code or spending money.
6. **Replace "green status lights"** in the reference roadmap (Phase 1) with words: found, version, bridge installed, connected, last answer. "Not checked" is a state of its own. This is our rule 6 on a new screen.
7. **Replace "MCP Auto-Discovery".** The reference already means *programs*; keep that and rename it "find the tools". Do not use `dcc-mcp-core` for it (see `mcp-router-security.md` for that project's risks): a finder is a few small tables of our own. Never discover and trust *tool servers*. Bridges are a fixed, shipped, pinned list, and installing one into the user's editor is a named, confirmed, reversible step, not a silent click.
8. **Support, not telemetry.** A subphase for logs: "Open log folder", "Save a support file" with a preview, no author text, nothing sent by us.
9. **Local data rules**, from others' mistakes: a stored-format version, a backup before each upgrade, the old folder kept after a move, a snapshot before a tool changes a game project.
10. **Hardening subphase.** Search the lifted files against `docs/carve-manifest.md`. Attack the finder: a fake Blender in the registry, a path with a direction-changing character, a program swapped after approval.
11. **Do not add** Bun, `uv` or Python to the first version. Jan and Comfy carry them for other people's servers. Blender, Maya and Unreal each bring their own Python.

### Where this contradicts the reference roadmap

| It says | Found |
|---|---|
| Tauri with a Bun or Node sidecar as the recommended shell (Electron named as the other choice) | The strongest code we may lift (Goose, GitHub Desktop, Invoke, AFFiNE) is Electron and TypeScript. The strong Tauri app, Jan, is Rust, which we would have to rewrite |
| Keys in "OS Keychain / Credential Manager" | Right idea. But on Windows it does not stop other programs of the same user, and on Linux it can be plain text |
| Auto-discovery with status lights | Found does not mean licensed, running, connected or safe |

## 8. Could not verify

- **Registry keys and `LauncherInstalled.dat` on a live machine.** No Windows or Mac machine was used. The file's address and fields rest on forum posts; one other post names a different folder.
- Whether Hub 4 still writes `secondaryInstallPath.json` and `editors.json`. No trace of `editors-v2.json`.
- Unreal's launcher file on macOS, and its `Install.ini` on macOS.
- Blender's uninstall entry on a live machine, its macOS and Steam folders and the exact name of its file class. `docs.blender.org` and `projects.blender.org` refused the reader (403).
- Whether Maya's Windows uninstall entry gives a usable folder. Worth looking at in the same hands-on check.
- How Electron's asynchronous calls behave on Linux with no password store.
- Maya's registry layout for 2025 and later. The Autodesk forum refused the reader (403); its content is from search results.
- Licence files for most "ideas only" apps were not opened (Cherry Studio, Open WebUI Desktop and Stability Matrix were). Since no code is taken, the page's statement is enough. Outerbase Studio Desktop showed no licence, and no `LICENSE` file answered at its usual address.
- The first-run and permission screens of Cherry Studio, LM Studio and Pieces. They were not run.
- Whether a full PostgreSQL has shipped inside a signed Electron installer. No open example was found. Paperclip is started from a command line.
- Years are missing on some release pages. Where only a day and month are given, 2026 is assumed.
- Source files were read through a summarising reader. Line-level claims must be checked again when a file is lifted. The Paperclip, `unity-hub`, `ue4cli`, `@napi-rs/keyring` and `registry-js` packages were downloaded and read directly.

## Verification

Second pass on 2026-12-28, made to find errors. Pages and source files were read through a summarising reader. The npm, crates.io and PyPI packages named below were downloaded and read, never run.

**Opened again and correct**

- Licence files: Goose, GitHub Desktop, Invoke launcher, Paperclip, AFFiNE (split file and MIT text), Jan, LibreChat, VS Code, Cline, AnythingLLM, and the packages `registry-js` and `ue4cli`. The other registry packages were checked by their registry licence field.
- Versions and dates: Goose 1.64.0, GitHub Desktop 4.0.1, Invoke 1.9.0-post.1, Paperclip 2026.1221.0, AFFiNE 0.27.5, Jan 0.8.8, LibreChat 0.8.9, Cline 4.1.30, Electron 45.8.2, every registry package in sections 5 and 6.6, and the keyring and Stronghold crates.
- The archive dates of Roo Code, Reor, the old Comfy Desktop and keytar. CVE-2026-23523, its 9.6 score and its fix in 0.13.0.
- The four faults in Goose's `gooseServe.ts`, the constants in `startupDiagnostics.ts`, Goose's telemetry exception, Paperclip's three mistakes in its newest package, Jan's timings and its logged keys.
- Unity's output envelope, exit code 11, the tab-separated default, the end of the Hub command line, the default folders, and the `unity-hub` crate's file names. The Unreal override keys and `ue4cli`'s `UE_4.` limit. Maya's `mayapy` folders, now against the 2026 page.
- In this repository: rule 6 and rule 7 of `docs/ROADMAP.md`, `redaction.ts`, `NOTICE`, the no-analytics test and its privacy sentence.

**Changed**

1. **Blender on Windows.** The report missed the best source, the uninstall key, and said the installer does not register the file association. It does.
2. **GitHub Desktop's finder** does not fit our tools "exactly". It asks for fixed keys and returns one path.
3. **Jan's refusal to kill an unknown process** was credited to the wrong file and is narrower than stated. Jan also restarts without end.
4. **Goose's protection against direction-changing characters** covers one tool only. Its stored permission may have no end date.
5. **AFFiNE's window rules** need two more files, and only define the sender check.
6. **Linux secrets.** The asynchronous "available" answer is not enough, and `@napi-rs/keyring` has a silent fallback of its own.
7. **AnythingLLM** starts tool servers by default. The report's table said "off by default" for both apps; that is true of Jan only.
8. **Comfy's telemetry** default was found. Its "promoted release candidates" could not be.
9. **`registry-js`** runs an install script, which this repository's lock check holds. Windows' own `reg.exe` moved up as an option.
10. **The reference roadmap** was misread twice: its "auto-discovery" is of programs, and it names Electron as well as Tauri.
11. Paperclip "proves the plan" became "supports the plan".

**Looked for and not found:** an official Dify desktop app, a vendor command that lists Unreal installs, and an open Electron app that ships a full PostgreSQL in a signed installer.

**Not opened again:** Zed, Logseq, Pieces, `cross-keychain`'s source, the forum posts for Maya, and star counts other than Goose, GitHub Desktop, Paperclip, AFFiNE, AnythingLLM, Cherry Studio, Comfy, Pinokio and Dive.
