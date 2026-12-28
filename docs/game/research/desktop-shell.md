# Desktop shell: which wrapper runs Inkquisitor as a local app

*Researched and verified 2026-12-28 (see "Verification" at the end). A dated record, not maintained.*

## The answer

**Use Electron.** Run the existing Next.js server and the worker as separate processes on a **bundled stock Node 24**, not inside Electron and not on Bun. Package with electron-builder 26 and update with electron-updater 6.

**Which Electron:** use the newest stable major on the day the work starts. That is 45 today. Electron 46 is planned for 2027-01-05, a week from now, and 45 stops getting fixes on 2027-04-27. The bundled Node 24 makes this choice free.

Five facts decide it:

1. **This app is a server.** Pages are rendered on the server, answers stream, and a proxy sits in front. Every shell must carry a Node server. Tauri's small size comes from not carrying one.
2. **Tauri cannot stream a normal web response without an open port.** Its custom protocol answers with one whole byte buffer: `respond(self, response: Response<T>)` where `T: Into<Cow<'static, [u8]>>`. https://docs.rs/tauri/2.13.1/tauri/struct.UriSchemeResponder.html Tauri does have a streaming path, its IPC Channels, used for "download progress, child process output and WebSocket messages". https://v2.tauri.app/develop/calling-frontend/ But that is a script API, not HTTP: every streaming `fetch` in our pages, and Next's own streamed page loads, would have to be rewritten or bridged. The simple way is an open localhost port, and Tauri's own localhost plugin says it "brings considerable security risks". https://v2.tauri.app/plugin/localhost/
3. **We need Chromium anyway.** The print export lays a book out with Paged.js in Chromium (`src/lib/export/chromium-pdf.ts`). Electron already is Chromium. With Tauri we would ship a second browser beside the system one.
4. **One browser engine everywhere.** tldraw says "Safari has the most workarounds". https://tldraw.dev/sdk-features/environment Tauri means WebKit on macOS and Linux.
5. **The RAM claim fails.** See "Memory". The shell is the small part of our footprint.

Two reference-roadmap claims are wrong for this app: "Tauri keeps RAM under ~100MB" and "Bun sidecar".

## What the repository looks like today

Read at commit `059862f`.

| Fact | Where | Why it matters |
|---|---|---|
| The server starts with `next start`. There is no `output: 'standalone'` | `scripts/entrypoint.sh`, `next.config.mjs` | The whole `node_modules` ships today |
| Production `node_modules`: about **1.03 GB (Apple silicon), 1.06 GB (Windows x64) or 1.18 GB (Linux x64) unpacked, about 77,700 files** each | Summed from `package-lock.json` and each package's registry `unpackedSize` (35 of 1,026 entries report none, so it is a floor) | Not shippable as is. Many small files also make installs and virus scans slow |
| Node is pinned `>=24 <25` | `package.json` `engines` | Conflicts with Electron 46, below |
| A stream that closes must cancel the model call | `src/lib/interview/stream-response.ts` | Money. The shell must pass "client gone" through |
| File readers rely on worker `resourceLimits` | `src/lib/sources/parse-worker.ts` | Bun ignores that option |
| 11 source files name `process.cwd()` (packs, fonts and worker scripts are read from there) | `src/`, `Dockerfile` | The working directory must be the bundled app folder |
| The export tools run in bubblewrap | `src/lib/export/sandbox.ts` | bubblewrap is Linux only. Windows and macOS need another answer |
| Binding to `127.0.0.1` breaks the proxy's own rewrites | `src/proxy.ts` header | Bind by the name `localhost`, or use no port |
| Ordinary JavaScript mostly. Native parts: Next's SWC, sharp, Prisma's engine, msgpackr | lock file | Every native file must be signed on macOS and Windows |

## The shells compared

Versions from npm, crates.io or the release page on 2026-12-28.

| Shell | URL | Licence (file opened) | Latest | Engine | Class | Verdict |
|---|---|---|---|---|---|---|
| **Electron** | https://github.com/electron/electron | MIT (yes, npm tarball) | 45.8.2, 2026-12-18 | Own Chromium 156 | **DEPEND** | Chosen |
| Tauri 2 | https://github.com/tauri-apps/tauri | Apache-2.0 OR MIT (yes, CLI tarball) | 2.13.1, 2026-12-12 | System webview | INSPIRE | Its capability model is good. Wrong fit for a server app |
| Tauri 3 with CEF | same | Apache-2.0 OR MIT | 3.0.0-alpha.7, 2026-12-13; `tauri-runtime-cef` 3.0.0-alpha.8 | Bundled Chromium | AVOID now | Alpha. Look again when stable: it would remove the WebKit problem, but also the size advantage |
| Deno desktop | https://docs.deno.com/runtime/desktop/ | MIT (yes) | Deno 2.9.10, 2026-12-22 | System webview, or CEF | AVOID now | The strongest newcomer. See below |
| Electrobun | https://github.com/blackboardsh/electrobun | MIT (yes, tarball) | 2.0.8; beta 2.0.9-beta.63 on 2026-12-28. 13.2k stars | System webview, or CEF | AVOID | Main process is Bun by default. Windows 11 only, macOS 14+ |
| Wails | https://github.com/wailsapp/wails | MIT (yes) | 3.2.0, 23 December | System webview | AVOID | Adds Go. Same WebKit and sidecar problems as Tauri |
| Neutralino | https://github.com/neutralinojs/neutralinojs | MIT core (yes) | Framework 6.11.0, 30 November; CLI 11.8.0, 2026-10-06. 8.7k stars | System webview | AVOID | Too thin: we would write the supervisor and more ourselves |
| Local server plus the user's browser | n/a | n/a | n/a | Any | Fallback | Good for development and support. No tray, no keychain, shared cookie jar, open port |
| PWA | n/a | n/a | n/a | Any | AVOID | Cannot start a server, a database or Blender |

**Deno desktop.** Since Deno 2.9.0 it finds a Next.js project by its `next.config` file, embeds `.next/` and runs Next's production server. App Router works, the page says. https://docs.deno.com/runtime/desktop/frameworks/ It builds `.msi`, `.dmg`, `.AppImage`, `.deb` and `.rpm` and has binary-diff updates. https://docs.deno.com/runtime/desktop/distribution/ A failed launch rolls back to the version before. https://docs.deno.com/runtime/desktop/auto_update/ Why not: it first shipped in Deno 2.9.0 this summer (2.9.1 is dated 1 July), 2.9.1 to 2.9.7 are full of desktop fixes, the server would run on Deno's Node layer rather than Node, and Windows signing and notarisation are left to us. https://github.com/denoland/deno/releases

### What other teams did

| Project | Move | Reason given |
|---|---|---|
| OpenCode | Tauri to Electron, 2026-04-19 | WebKit had "worse performance than Chromium when rendering our app". The bundled CLI slowed the start and "occasionally just failed". Their server is TypeScript, so Node inside Electron fitted. https://dev.to/brendonovich/moving-opencode-desktop-to-electron-4hip |
| OpenCode, again | Electron to its own Rust runtime ("Rune"), December 2026 | Claims "up to 100 times faster" and installers up to 40% smaller. Not independently checked. A full rewrite, not a shell swap. https://alternativeto.net/news/2026/12/opencode-desktop-replaces-electron-with-rust-based-rune/ |
| Paseo (Node daemon plus web UI) | Tauri to Electron, 2026-05-28 | WebKitGTK broke across distributions, GPUs and Wayland. Sidecars meant extra packaging, permissions and paths. It gives no memory figures. https://paseo.sh/blog/i-was-wrong-about-electron |

Paseo is the closest match to us: a Node daemon that drives other programs, behind a web UI.

## Next.js inside each shell: real examples

| Repo | URL | Licence (file opened) | State | Class | Use |
|---|---|---|---|---|---|
| **Presenton** | https://github.com/presenton/presenton (`electron/`) | Apache-2.0 (yes) | electron-v0.9.13-beta, 16 December. 12.5k stars. Electron 42.11.16, electron-builder 26.15.0 | **PORT** (small parts) | The best precedent. It starts Next's standalone `server.js` and a Python server as children, waits for each, stops the tree on quit, and holds a single-instance lock. Files: `electron/app/main.ts`, `electron/app/utils/servers.ts` |
| next-electron-rsc | https://github.com/kirill-konshin/next-electron-rsc | MIT in `package.json`, **no LICENSE file in the 0.6.0 tarball** | 0.6.0, 2026-11-14. 131 stars | INSPIRE | Proves server components and streams with no open port. It runs Next in Electron's main process. We must not |
| spa5k/nextjs_approuter_electron | https://github.com/spa5k/nextjs_approuter_electron | Apache-2.0 (yes) | "no longer maintained" | AVOID | Standalone server on a free port. Presenton does it better |
| nextron | https://github.com/saltyshiomix/nextron | MIT (yes, tarball) | 10.4.0, 2026-11-28 | AVOID | A scaffolder. We have an app already |
| LobeHub desktop | https://github.com/lobehub/lobehub/tree/main/apps/desktop | **LobeHub Community License** (yes): derivative works need a commercial licence | Electron, with a Vite renderer | AVOID as code | Do not copy |
| Paseo | https://github.com/getpaseo/paseo (`packages/desktop`) | Apache-2.0 (yes) | 29.1k stars. Release not shown on the page | INSPIRE | Desktop shell around a Node daemon. Read it for the supervisor. The licence would allow a port, if recorded |
| Tauri plus a full Next.js server | none found | | | | The Tauri templates we could read use static export, which removes server components, routes and the proxy. One repo pairs a Next.js UI with a Node sidecar (https://github.com/codeforreal1/local-first-desktop-app-rust-nodejs); how was not checked |

What to change when porting from Presenton: its window runs with `sandbox: false`; ours must be sandboxed. It sets `ELECTRON_RUN_AS_NODE`, which needs a fuse we want off. It does not restart a crashed child. It picks a random free port, which would lose our IndexedDB drafts at each start (storage is per origin).

## Which Node runs the server

| Option | For | Against | Verdict |
|---|---|---|---|
| **Stock Node 24, bundled** | The runtime CI tests with. Same `worker_threads`, OpenSSL and heap flags. REA can use it too (needs 24.22.1 or later). The server's Node moves when we choose | One more binary to sign: 38 MB zipped, 91 MB `node.exe` for 24.24.0. https://nodejs.org/dist/v24.24.0/ | **Use** |
| Electron `utilityProcess` | No extra binary. Clean `exit` events | The server's Node follows Electron's. Electron 45.8.2 has Node 24.24.0; **46 has Node 26**, stable planned 2027-01-05; 45 ends 2027-04-27. https://releases.electronjs.org/schedule Our `engines` says `<25`. stdin cannot be piped. https://www.electronjs.org/docs/latest/api/utility-process | Second choice |
| Electron as Node (`ELECTRON_RUN_AS_NODE`) | What Presenton does | Needs the `runAsNode` fuse on, which lets any local program use our signed app as a Node. https://www.electronjs.org/docs/latest/tutorial/fuses | Avoid |
| Bun 1.5.0 | One file | `Worker` **ignores `resourceLimits`**, heap figures come from another engine, and `createHook` is a stub. https://bun.com/docs/runtime/nodejs-compat This removes the memory guard on uploaded files. Next's own Bun adapter is marked private. https://github.com/nextjs/adapter-bun A Vercel forum thread (August 2026) reports Next 16.3 builds failing on Bun 1.3.12 and, for one user, 1.3.14. Nobody there tried 1.5.0, so this is weak evidence. https://community.vercel.com/t/next-js-16-3-bun-runtime-1-3-12-build-failure-on-vercel-while-bun-1-3-14-works-locally/47139 Bun also links LGPL-2 code (JavaScriptCore) statically, and says a program that does so must offer a way to relink. https://github.com/oven-sh/bun/blob/main/LICENSE.md | **Avoid** |
| Node SEA | One file, official | Stability 1.1. One CommonJS script; `require()` finds built-ins only. macOS is tested on arm64 alone. https://nodejs.org/docs/latest-v24.x/api/single-executable-applications.html Next reads hundreds of files from disk | Avoid for the server. Fine for a tiny helper |
| `@yao-pkg/pkg` 6.27.0 (MIT, opened) | Tauri's guide recommends it. https://v2.tauri.app/learn/sidecar-nodejs/ | A patched Node and a virtual file system. Bad for `cwd` reads, workers and signing | Avoid |

Can Bun run Next 16 standalone plus Prisma 7? Each half is documented on its own. No source shows both together with a Node proxy and BullMQ. The `resourceLimits` gap settles it for us either way.

## Memory

The reference roadmap says Tauri keeps the app "under ~100MB". Here is what third parties and our own records show.

| Measurement | Tauri | Electron | Source |
|---|---|---|---|
| vscode.dev in a shell, Windows 10 | 370 MB | 312 MB | https://github.com/tauri-apps/tauri/issues/5889 (Dec 2022) |
| vscode.dev, macOS 12.6 | 429 MB | 332 MB | same |
| vscode.dev, Ubuntu 22.04 | 572 MB | 222 MB | same |
| Empty app, Ubuntu (USS, memory only it uses) | 125 MB | 118 MB | same |
| Empty app, Ubuntu (PSS, shared memory split fairly) | 185 MB | 207 MB | same |
| Six simple windows, macOS, one run | 172 MB | 409 MB | https://dev.to/gethopp/tauri-vs-electron-performance-bundle-size-and-the-real-trade-offs-1el4 (Jul 2025) |

These figures disagree, and a Tauri member called the first set a "smoke test" to be taken "with a good handful of salt". The safe reading: Tauri can win on macOS with small pages. On Windows both run Chromium, so expect little gain. Windows is where most Unreal and Maya users are likely to be.

Our own processes, which every shell must carry:

| Process | Memory | Source |
|---|---|---|
| Next.js server at start | 282 MB resident | `docs/operations/load-test.md` |
| Same, 128 streams, heap capped | 638 MB peak | same |
| Print render (Chromium tree) | 510 MiB peak | `src/lib/export/chromium-pdf.ts` |
| PostgreSQL 16, idle, no data | 28 MB (PSS, 6 processes) | Measured here, Linux |
| Redis, idle | 5 MB (PSS) | Measured here, Linux |
| Bare Node 22 HTTP server | 37 MB (PSS) | Measured here, Linux |

**So the server alone is nearly three times the claimed total before any window opens.** The worker, a virus scanner and an embedding server come on top. In production the last two are allowed about 2.2 GB each, so they cannot come along unchanged.

Write an honest target instead: **at most 900 MB idle with one project open, everything counted**, checked in CI on each platform. Then use the reference roadmap's good idea, a resource guard. When Unreal or Maya starts, stop what is idle: the exporter, the embedding model, spare windows.

## Webview differences

| Topic | Electron | WebView2 (Tauri, Windows) | WKWebView (Tauri, macOS) | WebKitGTK (Tauri, Linux) |
|---|---|---|---|---|
| Version | We ship it | Updates itself | Tied to the macOS version | Whatever the distribution has. https://v2.tauri.app/reference/webview-versions/ |
| tldraw 3.x | Same engine as our E2E | Same family | "most workarounds" | Same engine family as Safari. No tldraw support statement found |
| WebGL for three.js | Yes | Yes | Yes | Yes. Claim that GPU process defaults moved during 2.51: UNVERIFIED, no source given |
| WebGPU for three.js | Chromium's | Chromium's | Shipped in Safari 26.0. https://webkit.org/blog/17333/webkit-features-in-safari-26-0/ That page does not say whether WKWebView has it: UNVERIFIED | **No implementation in the GTK port.** https://bugs.webkit.org/show_bug.cgi?id=335316 (Dec 2026) |
| Plain `http://localhost` with our CSP | Fine | Fine | `upgrade-insecure-requests` is applied to localhost; bug still open. https://bugs.webkit.org/show_bug.cgi?id=250776 | Same bug |
| End-to-end tests | Playwright's Electron driver, marked experimental, Electron 32+. https://playwright.dev/docs/api/class-electron | WebdriverIO service | WebdriverIO's embedded server | WebdriverIO service. https://v2.tauri.app/develop/tests/webdriver/ |

Our tests are Playwright. With Electron most carry over. Use the WebGL renderer in three.js first, whatever the shell.

## How the window should talk to the server

The sibling report `local-auth-saas.md` recommends no TCP port: the server listens on a private socket, and Electron's `protocol.handle` forwards one fixed `http://localhost` origin to it. This track agrees, **if the spike passes**. Electron's page on `protocol.handle` says nothing about cookies or cancelling for this use, so nothing here is promised by Electron. Things to know first:

- **Cookies probably do not work by themselves. This is the biggest risk to the plan.** On Electron 25.5 a developer showed that a handler's `Set-Cookie` was ignored and that the `Cookie` header never reached the handler. https://gist.github.com/XieJiSS/470b405869692f85972ee14f11d28133 In 45.8.2 the native code that takes our response still has no cookie handling. https://github.com/electron/electron/blob/v45.8.2/shell/browser/net/electron_url_loader_factory.cc `next-electron-rsc` 0.6.0 copies cookies by hand in both directions. Our sign-in is a cookie. So plan for the bridge to read and write `session.cookies` itself, and test it on the version we ship.
- **Socket paths are short.** At most about 103 bytes on macOS and 107 on Linux, and the file stays after a crash. https://nodejs.org/docs/latest-v24.x/api/net.html A long user name inside `~/Library/Application Support/…` can pass that. Use a short private folder, and remove a stale socket after taking the lock. On Windows the "socket" is a named pipe.

- **No abort signal arrives.** In Electron 45.8.2 the `Request` given to `protocol.handle` is built with no `signal`. https://github.com/electron/electron/blob/v45.8.2/lib/browser/api/protocol.ts One project tested it: `abort` never fired, but Electron does cancel the **response body**. https://github.com/skint007/wikistow/issues/148 (October 2026; the Electron version is not stated.) So the bridge must destroy the socket request when the body is cancelled. If it does not, a closed window keeps a paid model call running. This needs a test.
- **A request that is aborted before headers** gives no body to cancel. The bridge needs a deadline.
- **`net.fetch` used to hang** when a request body failed part-way. Fixed on 2026-11-09 and backported. https://github.com/electron/electron/issues/55372 It is a warning about this path all the same. Forward with Node's `http.request({ socketPath })`, which a socket needs anyway.
- **Standalone `server.js` takes only `PORT` and `HOSTNAME`.** https://nextjs.org/docs/app/api-reference/config/next-config-js/output A socket needs our own small server file (`next({ … })` plus `http.createServer().listen(path)`). Next does not trace that file, so we copy it.
- **The proxy's rewrite to `/api/entry`** depends on the host name Next believes it has. Test `/` in the spike.

Fallback: bind the name `localhost` on one **fixed** port, with a token on every request.

## Child processes and crash safety

| Risk | Fact | Rule for us |
|---|---|---|
| Shell crashes, children live on (Windows) | Node puts each spawned, non-detached child in a job that is killed on close. `SILENT_BREAKAWAY_OK` means **grandchildren are not included**. https://github.com/libuv/libuv/blob/v1.x/src/win/process.c | The shell starts every long-lived child directly. No shell scripts in between. Run `postgres` itself, not `pg_ctl start`, which would make it a grandchild |
| Same, macOS and Linux | No such job | Give each child **we write** a stdin pipe. When it closes, the child stops itself. **Postgres and Redis do not do this**: Postgres stops only on a signal or `pg_ctl`. https://www.postgresql.org/docs/16/server-shutdown.html So start them under a tiny watcher of ours, which waits on stdin and then stops them properly |
| Tauri here | A restart may exit before the app's exit event fires, so clean-up code there may not run (search summary of https://github.com/tauri-apps/tauri/issues/12310). A change that added clean-up before exit was merged 2026-09-18 and **reverted 2026-09-25**, after a deadlock report. https://github.com/tauri-apps/tauri/pull/14443 | One more reason against it |
| Postgres killed hard | It recovers from its log at next start | Stop with `pg_ctl stop -m fast`. Check for a stale `postmaster.pid`. Never delete it while that process lives |
| A child dies in a loop | Presenton only logs it | Restart with growing waits, three times, then a plain error page with "Open log folder" |
| Two copies of the app | `app.requestSingleInstanceLock()` | Take it before touching the database |
| Children of the app that are not ours (Blender, Maya, Unreal) | They hold the artist's unsaved work | Start them **detached**. Never kill them on quit or on update |

Start order: lock, Postgres, migrations, Redis (if kept), server, worker, window. Stop in reverse. Show a splash window from the shell itself, so a slow first start is never a blank screen.

Deep links (`inkquisitor://`) and the tray are built into Electron. A deep link is input from any web page: accept an id only, never a path or a command, and ask before acting.

## Installers

- **NSIS stops near 2 GB.** The compiler's limit is about 2 GB, and more RAM does not help. (Search summary of https://nsis.sourceforge.io/I_get_an_error_when_compiling_large_installers ; the page itself refused us, twice.) Keep the installer well below 1 GB.
- **Standalone first.** `output: 'standalone'` copies only traced files. `public` and `.next/static` are not copied. Files we read by path (packs, fonts, `scripts/*-text-worker.mjs`, evaluation records, the Prisma folder) need `outputFileTracingIncludes` or our own copy step.
- **Standalone copies `.env` and `.env.production` into its output**, and `outputFileTracingExcludes` does not stop it. https://nextjs.org/docs/app/api-reference/config/next-config-js/output A build on a developer's machine could ship our secrets to every user. Build only from a clean checkout, and fail the package if any `.env*` file is inside.
- **Do not build Windows output through symlinks.** Next warns that a junction stores an absolute path and "is not relocatable". Our `packages/ui` is a linked workspace. Check the output for links and fail if any exist.
- **The server must sit outside the ASAR archive.** Stock Node cannot read ASAR. Put it in `extraResources`. ASAR integrity then does not cover the server. On macOS the app signature does. On Windows nothing does, so sign each `.exe`, `.dll` and `.node`. This matters twice: Windows 11's Smart App Control blocks unsigned files that have no good reputation, and it checks every executable, not only downloads. https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation That covers the parts we download later too (Java, REA's native files).
- **Big optional parts are downloads, not installer content:** the Java runtime for EPUBCheck, an embedding model, REA (over 200 MB). Each is fetched on first use from our own host, checked by SHA-256, and can be removed.
- **Drop the exporter's Chromium.** `webContents.printToPDF` has `preferCSSPageSize`. https://www.electronjs.org/docs/latest/api/web-contents Render in a hidden, sandboxed window with its own session and all requests blocked. The PDF goldens must be compared again, since the engine version differs. Three things this does **not** give us for free:
  - The exporter is a separate Node process and cannot call Electron. The shell must offer it a small private "print this" request.
  - Today a Linux font setting lets the render see only the fonts we ship. Windows and macOS have no such switch, so a missing character could pull in a system font and embed it in the author's PDF. Check the embedded font names after every render and fail on a stranger.
  - Today's caps (15 minutes, 10 CPU-minutes, 1 GiB) are enforced from outside the browser. The shell must watch that window and close it itself.

## Signing and notarisation

### Windows

| Option | Cost | Open to a Bulgarian company? | Notes |
|---|---|---|---|
| **Azure Artifact Signing** (was Trusted Signing) | About $9.99 a month | **Yes on paper.** The page of 2026-11-20 lists organisations in the European Union | Validation takes 1 to 30 business days. Needs a paid Azure subscription and a named person with ID. No EV. https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart |
| OV certificate | $150 to $300 a year | Yes | Key must sit in hardware or a cloud HSM |
| EV certificate | $400 or more a year | Yes | **No benefit.** Microsoft: "EV certificates no longer bypass SmartScreen" |
| Microsoft Store, MSIX | Free signing | Yes | No warnings, but a poor fit for an app that runs a database and drives other programs |
| **Microsoft Store, our own `.exe`** (missed at first) | Needs one of the certificates above | Yes | **No SmartScreen prompt when installed from the Store.** Same NSIS installer, hosted by us at a fixed address per version. It must install silently, download nothing during setup, and every program inside must be signed. https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msi/app-package-requirements Worth doing beside our own download. Store policy on an app that later fetches Java or REA was not checked |

Costs: https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options (2026-11-10).

- Every new signed app still shows a SmartScreen warning at first. It can take "several weeks and hundreds of clean installs". https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation Keep one signing identity for good.
- Certificates issued since 2026-03-01 last at most 460 days. https://cabforum.org/2025/11/17/ballot-csc-31-maximum-validity-reduction
- **A weak source disagrees.** An AI-written answer on Microsoft's forum (2026-03-06), posted 14 seconds after the question, says new customers are limited to US and Canadian organisations with three years of history. It contradicts itself: it also lists the EU. https://learn.microsoft.com/en-us/answers/questions/5810735/cant-create-a-new-trusted-signing-individual-ident Two newer Microsoft pages list EU organisations. Believe those, but only applying will settle it. Individuals in the EU cannot use it, so the company must apply.
- Electron's signing page still says EV is needed, and electron-builder's v26 page still says EV "works immediately without any warnings". Microsoft's pages overrule both.
- electron-builder 26 signs this way through `win.azureSignOptions`. https://www.electron.build/v26/docs/features/code-signing/code-signing-win

### macOS

- The Apple Developer Program is **99 USD a year**. An organisation needs a D-U-N-S number and a real legal entity. https://developer.apple.com/support/enrollment/
- An app sold outside the App Store is signed with a Developer ID, hardened and notarised, or Gatekeeper stops it. https://www.electronjs.org/docs/latest/tutorial/code-signing
- Every nested program is signed one by one: Node, Postgres and all its libraries, Redis, each `.node` file. Only programs with a JIT (Electron's helpers, Node) get `com.apple.security.cs.allow-jit`.
- Notarisation time varies. A 99 MB Electron and Python app hung for 10 to 13 hours and never finished; Apple's engineer said the **upload was probably incomplete**, not slow. Run `notarytool` with `--verbose` when this happens. https://developer.apple.com/forums/thread/860255 A 100 GB app took about four to six hours. https://developer.apple.com/forums/thread/813586 A limit of 75 a day is quoted from a forum post (UNVERIFIED, the page refused us). https://developer.apple.com/forums/thread/706413 So never notarise on every pull request.
- Tauri has an open report (since 2024-12-17) of a sidecar failing notarisation. The reporter got past it by changing keychain settings, so treat it as one person's case. https://github.com/tauri-apps/tauri/issues/11992

### Linux

No signing gate. Offer `.deb` and AppImage, marked beta. Maya, Unreal and Unity users are mostly elsewhere.

## Updates

| | electron-updater 6.8.11 (MIT, opened) | tauri-plugin-updater 2.14.1 (MIT OR Apache-2.0) |
|---|---|---|
| Partial downloads | Yes. The code reads block maps for NSIS, macOS zip and AppImage | None described. Full bundle each time |
| Trust | Checks the Windows publisher and the macOS signature | Own signing key. Lose it and installed users can never update |
| Staged release | `stagingPercentage` | Do it on your server |
| Formats | NSIS, DMG plus zip, AppImage, deb, rpm, pacman | MSI, NSIS, app archive, AppImage |
| Source | https://www.electron.build/v26/docs/features/auto-update | https://v2.tauri.app/plugin/updater/ |

A signed update list (Ed25519) exists only in the version 7 alpha (7.0.0-alpha.17). The documents at `electron.build/docs` describe **that alpha**. Read `/v26/docs`.

Rules:

- Never update on quit without asking. Someone may have a 40-minute bake running. **electron-updater does the opposite by default**: `autoDownload` and `autoInstallOnAppQuit` are both `true` in 6.8.11. Set both to `false`, and test that they are.
- Before an update: finish or stop jobs, stop the children, back up the database, then install.
- Database migrations go forward only. An older app must refuse a newer database, in words, not crash.
- A new Postgres major version cannot open the old data folder. Treat it as its own project.
- electron-updater asks our host for updates. That is a network call from a "local" app. Say so, and allow turning it off.

## Supporting packages

| Package | URL | Licence (file opened) | Latest | Class | Use |
|---|---|---|---|---|---|
| electron-builder | https://github.com/electron-userland/electron-builder | MIT (yes) | 26.18.0, 2026-10-20 (26.18.1 of 2026-10-26 sits under the `v26` tag) | DEPEND | Installers, signing |
| electron-updater | same | MIT (yes) | 6.8.11, 2026-10-20 (6.8.12 of 2026-10-26 under `v26`) | DEPEND | Updates. **No release of either 26 or 6 since October**: the work has moved to the 27 and 7 alphas. Expect that upgrade within the year |
| @electron/fuses | https://github.com/electron/fuses | MIT (yes) | 2.1.3, 2026-06-29 | Through electron-builder | Turn off `runAsNode`, `nodeOptions`, `nodeCliInspect` with electron-builder's `electronFuses` option. It brings its own 1.8. Also turn on `onlyLoadAppFromAsar` and `embeddedAsarIntegrityValidation` |
| @electron/notarize | https://github.com/electron/notarize | MIT (yes) | 3.1.2, 2026-10-09 | Through electron-builder | electron-builder 26.18.0 pins its own 2.5.0. Do not add a second one |
| electron-log | https://github.com/megahertz/electron-log | MIT (yes) | 5.5.0, 2026-12-28 | AVOID | We have pino and redaction. A second logger would skip it |
| Electron Forge | https://github.com/electron/forge | MIT (yes) | 8.1.2, 2026-12-17 | AVOID | Good, but its update path is weaker for NSIS and block maps |
| Velopack | https://github.com/velopack/velopack | MIT in `package.json`, **no LICENSE file in the npm tarball** | 1.3.39, 2026-10-17 | INSPIRE | Another updater. Look only if electron-updater stalls. Not studied |
| embedded-postgres | https://github.com/leinelissen/embedded-postgres | MIT (yes, wrapper only) | 19.0.0-beta.20, 2026-11-23 | INSPIRE | All builds are tagged beta. 115 MB unpacked on Windows, 353 MB on Apple silicon. pgvector is not known to be inside. The database track decides |

## What this means for the roadmap

**Decisions for phase one, in order**

1. Electron (newest stable major), with stock Node 24 beside it. Windows and macOS (Apple silicon) first. Linux beta. Intel Mac only if someone asks.
2. Apply for Azure Artifact Signing, the Apple programme and a D-U-N-S number **now**. They take weeks and block nothing until release.
3. Correct the reference roadmap in writing: no "<100MB", no Bun, no Tauri.

**Suggested subphases**

| Step | Work | Done when |
|---|---|---|
| 1. Spike (throwaway) | Electron window, socket bridge, server on Node 24. One day each on Windows and macOS | A written yes or no for: SSE arriving bit by bit; closing the window stops the model call; a 20 MB upload; the `/` redirect; **sign in, stay signed in after a restart, sign out** (cookies both ways); `Origin` and `Sec-Fetch-Site` as our server needs them; tldraw; IndexedDB after a restart |
| 2. Slim server | `output: 'standalone'`, traced extras, no links | A check fails the build when a file read by path is missing, when a link exists, when any `.env*` file is inside, or over a set size. The hosted Docker image still works |
| 3. Supervisor | `desktop/` package: lock, start order, health, restart, stdin stop, logs | Tests kill the shell, the server and Postgres in turn. No process is left. No data is lost |
| 4. Shell security | Sandbox, context isolation, fuses, blocked navigation, deep links, permission requests refused | One test per rule, run on the packaged app |
| 5. PDF by the shell | `printToPDF` in place of Playwright's Chromium | Page count and page size match the goldens; only our fonts are embedded; a runaway render is stopped |
| 6. Packaging | electron-builder, unsigned, on Windows and macOS runners | An install, a run and an uninstall on a clean machine. The user's data stays |
| 7. Signing and updates | Signing in a protected CI environment, update from N-1 to N | A real update on both systems keeps the project and its database |
| 8. Hardening | Idle and peak memory, start time, sleep and wake, full disk, no network, non-Latin user folder names, a second user account | Numbers written down. Limits checked in CI |

**Rules to write into the new roadmap**

- Never import `electron` from `src/`. The shell lives in its own package and speaks HTTP plus a small typed bridge. The hosted app must build without it.
- Electron supports about three major versions at a time, and one lasts about six months. Plan a shell upgrade at least every four months, as named work.
- Playwright's Electron driver may need the `nodeCliInspect` fuse on. Test a build with it on, and run a short smoke test on the hardened build.
- CI today is Linux only. This adds Windows and macOS runners and a signing step with secrets. No pull request from outside may reach that step.
- Port only from Presenton (Apache-2.0), unless a session opens another licence and records it. Record it in `docs/carve-manifest.md` and `NOTICE`.
- Stay on Prisma 7. Version 8.0.1 is out. Do not mix that upgrade into this work.

**When to look again at this choice.** If Tauri 3 with CEF is stable, or Deno desktop has a year behind it, and memory is a real complaint. The rule "never import `electron` from `src/`" keeps that move cheap.

## Could not verify

- Any complete Tauri app that runs a full Next.js server with server components. None found, which is not proof.
- Next 16 standalone, Prisma 7 and BullMQ together on Bun. No source.
- That Microsoft will accept Inflect. See the conflict above.
- Apple's own text on notarisation limits. The page did not load for us. The 75 a day comes from a forum post.
- NSIS's exact limit. The page answered 403.
- A current third-party memory test that counts every process on Windows 11. The good one is from 2022.
- Our app's real memory in Electron. Nothing was run. Measure it in step 1.
- The size of our standalone output. `node_modules` was not installed here; only registry sizes were summed.
- Whether an intercepted request carries `Origin` and `Sec-Fetch-Site`. The security code depends on them.
- WebGL speed of tldraw or three.js in WebKitGTK.
- Whether Ubuntu's limits on user namespaces affect Electron's sandbox in an AppImage. Not looked up.
- Whether `Set-Cookie` works through `protocol.handle` on Electron 45 or 46. The evidence says no, but it was not run.
- Paseo's and Presenton's release years (the pages show day and month only).
- The "GPU process defaults moved" remark about WebKitGTK.

## Verification

Checked again on 2026-12-28 by a second session that tried to prove this report wrong. Nothing was run on Windows or macOS.

**The main choice stands:** Electron, stock Node 24 beside it, electron-builder and electron-updater.

**Opened again**

- LICENSE files: Electron, electron-builder, electron-updater, @electron/fuses, @electron/notarize (npm tarballs); Presenton, Paseo, LobeHub, spa5k, Bun (GitHub). All as stated. Paseo's file adds that third-party parts keep their own licences, so check a file's origin before porting it.
- Versions and dates: npm, crates.io, nodejs.org and Electron's own release list.
- Source: Electron 45.8.2 `protocol.ts` and `electron_url_loader_factory.cc`, electron-updater 6.8.11, `next-electron-rsc` 0.6.0, libuv's `process.c`, and Presenton's `servers.ts` and `main.ts`.
- This repository at `059862f`: every row of "What the repository looks like today" except the native-parts row holds as written or as corrected. The size of `node_modules` was summed again from the registry.
- Not opened again: Tauri, Deno, Electrobun, Wails, Neutralino, nextron, electron-log, Electron Forge and embedded-postgres licence files, and the idle memory figures measured here for Postgres, Redis and Node.

**Corrected**

| Was | Now |
|---|---|
| electron-builder 26.18.0 and electron-updater 6.8.11 dated 2026-12-18 | 2026-10-20. December was the alphas. The stable line has been quiet since October |
| "Every child stops when its stdin closes" | Only children we write. Postgres and Redis need a small watcher |
| Tauri "cannot stream through its own safe channel" | It can, by IPC Channels, but not as a web response |
| Notarisation took 10 to 13 hours | It never finished. Apple blamed the upload |
| Only the memory measure that favoured Electron was shown for the empty app | Both are shown. By the other one Tauri is lower |
| A quote about Tauri's updater and sidecars | Not found at its source, so removed |
| Bun failures shown as general | They are about Bun 1.3.12 and 1.3.14 |
| @electron/fuses and @electron/notarize as our own dependencies | electron-builder brings its own versions |

**Added**

- Cookies very likely need hand copying in the bridge. This is the first thing the spike must prove.
- Standalone output copies `.env` files.
- electron-updater installs on quit unless told not to.
- The Microsoft Store takes our own signed `.exe`, with no SmartScreen prompt.
- Smart App Control, short socket paths, and three gaps in the `printToPDF` plan.
- Electron 46 arrives in about a week.
