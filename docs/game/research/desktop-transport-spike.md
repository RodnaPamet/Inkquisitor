# Desktop transport spike: how the window talks to the local server, and how the server is packed

*Researched and checked again 2026-12-28. A dated record, not maintained. What the check changed is at the end.*

## The answer in ten lines

1. **Use option B.** One fixed loopback port, an exact Host check, and a secret made at each launch. The shell adds the
   secret to every request. The server checks it before Next.js sees the request.
2. B passed all ten checks. Option A (no port, a private socket) failed two of them.
3. A's first failure costs money. When the page cancels a request before the answer starts, A's server is never told. A
   cancelled "Ask me this differently" still ran, and still wrote a paid row in the ledger.
4. A's second failure is about safety headers. `Origin` and `Sec-Fetch-Site` never reach the server. Electron does tell the
   handler who asked (`request.initiatorOrigin`), so a bridge could fill in `Origin`. The spike did not try that.
5. A also needs cookie code we would have to write. Without it nobody can sign in.
6. **B needs one product change:** drop `upgrade-insecure-requests` in the local edition. With it, a redirect followed by
   a page `fetch` on localhost goes to `https` and fails.
7. **Package a small server file of our own inside the standalone folder.** The standalone output alone misses six
   groups of files we need. A folder with them added passed the checks we ran on it.
8. Unpacked on disk: 726 MB for the app folder, 275 MB for Electron, about 121 MB for Node. About 1.1 GB before PostgreSQL.
9. Idle: 777 MB for window and server. About 1.2 GB with worker, exporter, PostgreSQL and Redis. That is over the
   900 MB target in `desktop-shell.md`.
10. Electron can print our PDFs, but on Windows and Linux it does not hyphenate. This is a known, **open** Electron fault
    (issue 33692). Keep the current renderer for the print interior until it is fixed. `desktop-shell.md` says to drop that
    renderer: this result overrules it for now.
11. **The spike ran on Electron 45.** Electron 46 (Chromium 160, Node 26) is planned as stable for 5 January 2027. Run the
    ten checks again on it before building on them. https://releases.electronjs.org/schedule

## What was run

| Part | Version or setting |
|---|---|
| Repository | Commit 059862f, copied to a scratch folder. The repository was not changed |
| Electron | 45.8.2 (Chromium 156.0.8078.159), the latest on npm on this date |
| Server | A separate stock Node 24.24.0 process. Next.js 16.4.6, production build with webpack |
| Data | Scratch PostgreSQL 16 and Redis on loopback |
| Sign-in and model | The loopback test sign-in, and `AI_MODEL_STUB=1` answering after 6 seconds. No real model call |
| Driver | Playwright drives the real Electron window under xvfb. Test requests are made by the page itself |

Four things about the run a reader should know:

- Electron ran as root with `--no-sandbox`. The page sandbox was asked for, but Chromium's own sandbox was off.
- The npm package holds no binary. Its official installer was run. It downloads from Electron's GitHub releases and
  checks the file against the checksums shipped in the package.
- The scratch PostgreSQL used pgvector 0.6.0 from Ubuntu, not the 0.8.7 our image pins. All migrations applied.
- The container has no IPv6. Nothing here says how `::1` behaves.

## Results

The log line is what the run printed, shortened. "Server" is the server's own log.

| # | Check | A: `protocol.handle` + socket | B: loopback port + token |
|---|---|---|---|
| 1 | A stream arrives piece by piece | **PASS** `[[845…],[6931…],[7096…]]` ms | **PASS** `[[738,305],[6805,683],[6928,2374]]` ms, bytes |
| 2a | Abort, leave the page, or close the window while a stream runs | **PASS** `ABORTED_BY_CLIENT … after 1636 / 2152 / 2021 ms` | **PASS** `… after 1699 / 2082 / 2077 ms`; rounds `FAILED`; ledger `ABORTED 3` |
| 2b | Abort before the answer has started | **FAIL** page `AbortError` at 1.5 s; server `done 201 after 6232 ms`; ledger `OK interview.rephrase` | **PASS** `ABORTED_BY_CLIENT after 1500 ms`; ledger `ABORTED interview.rephrase` |
| 3 | `/` is rewritten to `/api/entry`, then 307 | **PASS** | **PASS** for navigation: `GET / -> 307 /w/workspace-c56060`, then `307 …/books`. A page `fetch` passes only without `upgrade-insecure-requests` (below) |
| 4 | Cookies set, and signed in after a restart | **PASS** only with a hand-written cookie bridge. **FAIL** without it: 0 requests carried a cookie, sign-in timed out | **PASS** `signedIn: true`; `HttpOnly`, `SameSite=lax` |
| 5 | `Origin` and `Sec-Fetch-Site` on POST | **FAIL** neither header is present | **PASS** `origin http://localhost:4332`, `sec-fetch-site same-origin` |
| 6 | 20 MB upload to a route outside the proxy | **PASS** but `transfer-encoding: chunked`, no length | **PASS** 201, `content-length 19999823`, stored `19999823 DOCX` |
| 7 | CSP on http localhost | **PASS** no violation | **PASS** no violation, no failed load; one redirect problem (below) |
| 8 | tldraw map and its files | **PASS** 37 files, all 200 | **PASS** 36 files, all 200; watermark visible; map saved at version 1 |
| 9 | Draft buffer survives a restart | **PASS** | **PASS** text typed while the server was dead was offered back and saved |
| 10 | Outsiders are refused | **PASS** no TCP port; browser `ERR_CONNECTION_REFUSED`; socket without token `403` | **PASS** `curlHealth 403`, `curlRebind 403`, `curlBadToken 403`, `otherUser 403`, `browserNav 403`, page GET `Failed to fetch` |

NOT RUN for either option: a packaged and signed app, Windows, macOS, sleep and wake.

### Three findings behind the table

**A cannot see an early abort.** The handler's `Request` never fired `abort` in any run. The handler only learns of a
cancel once it has returned a body, through that body's `cancel`. So a stream stops, but a plain JSON call does not.
Electron's page does not cover aborts. https://www.electronjs.org/docs/latest/api/protocol

The reason is in Electron 45.8.2's own code: the `Request` it gives the handler is built with no `signal`.
https://github.com/electron/electron/blob/v45.8.2/lib/browser/api/protocol.ts

**A hides who is asking, unless the bridge says so.** `src/lib/security/same-origin.ts` lets a request with neither header
through: it is taken as not coming from a browser on another site. Under A, as built here, every request looks like that, so
the check guards nothing. Electron sets `request.initiatorOrigin` to the page's origin, and the page cannot fake it (same
documentation page as above; also in the 45.8.2 types). A bridge could copy it into `Origin`, and the check would work again.
UNVERIFIED: nobody ran that. `Sec-Fetch-Site` would still be missing. A side effect was visible:
`/interviews/new` did not start by itself, because it waits for `Sec-Fetch-Site: same-origin`. Registering `http` as a
privileged scheme did not bring the headers back. Uploads with no length are charged at the full upload bound.

**`upgrade-insecure-requests` breaks redirects on localhost.** The first request to `http://localhost` is left alone. The
redirect target of a `fetch` is turned into `https://localhost`, and fails with `ERR_SSL_PROTOCOL_ERROR`. This is
Chromium, not Electron: a bare Node server and plain Chromium show it too. The standard says redirected requests are
upgraded as well (note in section 4.1). https://www.w3.org/TR/upgrade-insecure-requests/ Seen again in the check, with plain
Chromium and a bare server: `Failed to fetch` with the directive, `200` without it. With the directive removed, the same
`fetch` answered `["basic",200,true,"/w/…/books"]`. Window navigation worked either way.

### More that B was shown to do

- The token rides on everything a page starts. Scripts, images, fonts, documents, `fetch` and the keepalive save were seen
  in the app's own runs. Web workers, beacons, `EventSource` and `WebSocket` were tried in a small separate test. Its script
  was kept but its output was not, so make those four part of the test suite.
- Killing the shell with SIGKILL left no server behind (`server still alive?: false`, checked after 1.5 seconds). The
  server ends when its stdin closes.
- A taken port is reported at once: `ERROR EADDRINUSE`. The shell must say so in words, and never fall back to another
  port. Another port is another origin, so unsaved drafts (IndexedDB) and local storage would seem to vanish. Cookies would
  **not**: "Cookies do not provide isolation by port" (RFC 6265, section 8.5). https://www.rfc-editor.org/rfc/rfc6265.html

### What B does not protect against

- A program running as **the same user** can read the shell's memory, or our database files. No local transport fixes that.
- **WebSocket upgrades go around the check.** On its first request Next.js adds its own `upgrade` listener to our server
  (`node_modules/next/dist/server/next.js`, `setupWebSocketHandler`). Tried with the first version of our file: an
  outsider's upgrade was refused at first, but after one good request it reached Next.js and stayed open (`STILL OPEN
  after 3000 ms`). The code below gives Next.js a dummy server and drops every upgrade: `closed after 3 ms`.
- **If the server dies while the window is open, the port is free for anyone.** Another program could take it, and the window
  would send it the launch token and the session cookie. So when the server process ends, the shell must at once cancel all
  requests to that origin. It may let them through again only after its own new server says `READY`, with a **new** token.
  The code below does not do this yet. Not tested.
- **Redirects.** `will-navigate` is not the event for a server redirect: that is `will-redirect`. The shell must check the
  origin in both. https://www.electronjs.org/docs/latest/api/web-contents Whether a header added by the hook is also sent to
  another site after a redirect is UNVERIFIED. Test it.
- `localhost` is a name. The spike pinned it with Chromium's `host-resolver-rules` switch. Keep that, with a test.

## Recommendation, with the reason

**Take B.** It is ordinary HTTP. The browser engine, Next.js, NextAuth and our own checks all see what they were built
for. A swaps that for a bridge we must keep right through every Electron release: cookies, headers, aborts, lengths.

A has one real advantage: no port. With B an outsider can knock, and gets 403 for everything, static files included. That
is a small price beside a safety check that stops checking and a paid call that cannot be stopped.

This settles the two sibling reports. `local-auth-saas.md` said B first. `desktop-shell.md` said A "if the spike passes".
It did not pass.

Go back to A only if Electron passes on the abort signal. The headers are the smaller problem, since `initiatorOrigin` can
stand in for `Origin`. Checks 2b and 5 are the test for that.

## The minimal code of the winning option

The server file. Stock Node 24, working directory = the app folder. The version that ran the ten checks also wrote a log.
The two lines marked NEW were added after them. This exact text was then started in the packed folder and answered 200 to
the right request, 403 with no token, 403 with a wrong Host, and closed every upgrade. The check ran it again, with the same
answers. The older file again left an upgrade open.

One gap: the text removes the token from `req.headers` only. The version that ran the ten checks also removed it from
`req.rawHeaders`. Put that loop back:
`for (let i = req.rawHeaders.length - 2; i >= 0; i -= 2) if (req.rawHeaders[i].toLowerCase() === 'x-inkq-launch') req.rawHeaders.splice(i, 2);`

```js
const http = require('node:http');
const { createHash, timingSafeEqual } = require('node:crypto');
const digest = (v) => createHash('sha256').update(String(v ?? '')).digest();

require('node:readline').createInterface({ input: process.stdin }).once('line', async (line) => {
    const cfg = JSON.parse(line);                       // { port, token, env }: secrets never in argv
    Object.assign(process.env, cfg.env);
    process.stdin.resume();
    process.stdin.on('end', () => process.exit(0));     // the shell died
    const authority = `localhost:${cfg.port}`, want = digest(cfg.token);

    // A standalone folder has no next.config: hand Next.js the config the build recorded.
    process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(require(process.cwd() + '/.next/required-server-files.json').config);
    const next = require(require.resolve('next', { paths: [process.cwd()] }));
    const app = next({ dev: false, dir: process.cwd(), hostname: 'localhost', port: cfg.port,
        httpServer: new http.Server() });               // NEW: Next.js hangs its upgrade listener here
    await app.prepare();
    const handle = app.getRequestHandler();

    const server = http.createServer((req, res) => {
        if (req.headers.host !== authority || !timingSafeEqual(digest(req.headers['x-inkq-launch']), want)) {
            res.writeHead(403, { 'content-type': 'text/plain', connection: 'close' });
            return res.end('forbidden');
        }
        delete req.headers['x-inkq-launch'];            // rawHeaders too: see the gap named above
        handle(req, res);
    });
    server.on('upgrade', (_req, socket) => socket.destroy());   // NEW
    server.on('error', (e) => { process.stdout.write(`ERROR ${e.code}\n`); process.exit(1); });
    server.listen({ host: '127.0.0.1', port: cfg.port, exclusive: true }, () => process.stdout.write('READY\n'));
});
```

The shell. The order matters: the token hook first, then the server, then the window.

```js
app.commandLine.appendSwitch('host-resolver-rules', 'MAP localhost 127.0.0.1');
const TOKEN = randomBytes(32).toString('hex');
const ses = session.fromPartition('persist:inkquisitor');
ses.webRequest.onBeforeSendHeaders({ urls: [`${ORIGIN}/*`, `ws://localhost:${PORT}/*`] },
    (d, cb) => cb({ requestHeaders: { ...d.requestHeaders, 'X-Inkq-Launch': TOKEN } }));
await startServer();            // spawn Node, write one JSON line to stdin, wait for READY
const w = new BrowserWindow({ webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false } });
w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
w.webContents.on('will-navigate', (e) => { if (new URL(e.url).origin !== ORIGIN) e.preventDefault(); });
await w.loadURL(ORIGIN + '/');
app.on('will-quit', () => child.stdin.end());
```

This is a sketch, not the whole shell. It still needs `app.requestSingleInstanceLock()`, a `will-redirect` check, a
permission handler that refuses by default (Electron's checklist, item 5:
https://www.electronjs.org/docs/latest/tutorial/security ), and the rule for a dead server above.

**Only the last listener of `onBeforeSendHeaders` is used.** A second one on the same session silently removes the token.
https://www.electronjs.org/docs/latest/api/web-request One module must own it.

## Packaging

**Decision: our own server file, inside a folder built from `output: 'standalone'`.** The generated `server.js` has no
place for the check, so it cannot be used as it is. The full `node_modules` is far too large.

Next.js says a custom server file is not traced, and that the two "cannot be used together".
https://nextjs.org/docs/app/guides/custom-server They did work together here, using the same internal variable
(`__NEXT_PRIVATE_STANDALONE_CONFIG`) the generated `server.js` sets. It is a private name. The documented `conf` option is
no way round it: in 16.4.6 a custom server's `prepare()` does not pass `conf` on (`next/dist/server/next.js`). The name is
still there in 16.5.3. So pin Next.js exactly, and
boot the packed folder in CI on every bump.

| Folder | Size | Result |
|---|---|---|
| `node_modules` with development packages | 1.5 GB | |
| `npm ci --omit=dev` | 1.3 GB | |
| `standalone` plus `.next/static` | 122 MB | Starts. Upload answered 400, map files 404 |
| The same plus everything below, build-only SWC removed | **726 MB** | Upload 201, map 36 of 36, streams, aborts, restart, outsiders: all pass |

Sizes are disk use, with small files rounded up to 4 KB blocks. The files themselves add up to about 593 MB.

Most of the 726 MB is packages the worker and exporter load at run time: 42 direct, 293 in all, 645 MB before SWC was
removed. Bundling them into `dist/` is the way to shrink it. Next.js itself is 210 MB.

### What tracing missed

| Missing from `standalone` | Size | What breaks |
|---|---|---|
| `.next/static`, `public` | 7 MB | Every page. Documented: https://nextjs.org/docs/app/api-reference/config/next-config-js/output |
| `node_modules/@tldraw/assets` | 3.4 MB | Map fonts and icons (seen: 404) |
| `scripts/pdf-text-worker.mjs`, `scripts/docx-text-worker.mjs`, with `unpdf` and `mammoth` | 6 MB | Every PDF and DOCX upload (seen: 400) |
| `assets/fonts` | 12 MB | EPUB and print exports |
| `dist/` and what it imports | 6 MB plus packages | No worker, no exporter |
| `prisma/`, `prisma.config.ts`, the Prisma CLI (41 MB) | 43 MB | Migrations. The CLI is **not** in the 726 MB |
| `@next/swc-*` | 97 MB | Nothing. Build only: leave it out |
| 17 JSON and Markdown files under `src/` | small | The web ran without them. The records of continuity, the draft reading and the rephrase are among them, so check the worker's gates in the packed folder |

What tracing **did** find: the interview packs, most evaluation records, `fonts/noto-sans`, `messages`, the Prisma client
and `sharp`. There was no `.env` file in the copy, so none was packed. Next.js does copy `.env` and `.env.production`
when they exist (same page). A build check must refuse them.

### Native files, one set for each system

`sharp` with `libvips`; `@msgpackr-extract` (BullMQ); and `@rollup/rollup` and `@oxc-parser`, which look like build tools
that came in with other packages. The packed folder must be built on, or for, each target. None may sit inside an `asar`
archive, because stock Node cannot read one.

`outputFileTracingIncludes` helps only the web part. `dist/worker.mjs` and `dist/exporter.mjs` are not Next.js routes, so our
own build step must work out and copy what they import.

## Idle memory

One book board open, eight seconds after loading. PSS shares common pages fairly, so it can be added up. RSS cannot.

| Process | PSS (MB) | RSS (MB) |
|---|---|---|
| Electron main | 92 | 159 |
| Two zygotes (Linux only) | 30 | 111 |
| GPU process (software drawing here) | 101 | 150 |
| Page | 142 | 196 |
| Network service | 33 | 85 |
| Next.js server | 379 | 429 |
| **Window and server** | **777** | **1,130** |
| Worker | 233 | 282 |
| Exporter | 175 | 226 |
| PostgreSQL with no client connected | 42 | 75 |
| Redis | 5 | not kept |
| **Everything** | **about 1,230** | |

Ways to cut it, measured on a server just started and not yet used:

- `preloadEntriesOnStart: false` took it from 237 to 204 MB. A heap limit of 256 MB took it to 226 MB.
- Start the exporter only when an export is asked for. That saves 175 MB and needs no new design.
- The server took about 9 to 14 seconds to be ready. That is the app's own start-up, the same for A and B. Show a splash.

## PDF: Electron's `printToPDF` against the goldens

All ten documents in `tests/fixtures/export-golden` were printed. "Control" is today's renderer on this machine.

| Question | Electron, system fonts visible | Electron, only `fonts/noto-sans` visible |
|---|---|---|
| Page count equal to the golden | 9 of 10 (`very-long-chapter` 54, golden 55) | **10 of 10** |
| Page size equal | 10 of 10 | **10 of 10** |
| Embedded fonts equal | 7 of 10. DejaVu and Liberation leaked into `emoji-combining` | 8 of 10. `NotoSerif-Regular` is missing from two |
| Text equal, spaces ignored | 5 of 10 | 6 of 10 |

**The cause is hyphenation.** Our print style says `hyphens: auto`. Electron never split a word: the golden has `re-` /
`membered`, Electron has `remembered`. The first difference in each of the four documents is a split word. The
missing NotoSerif has the same cause: with hyphens turned off, today's renderer drops it too. Two of the four then match
it in text. The two long ones still break some pages elsewhere, and that part is not explained.

**The cause is known.** Chromium needs dictionaries from a folder that the program names, and Electron never names one. That
is why copying the folder beside the Electron binary changed nothing. The issue has been **open** since April 2022.
https://github.com/electron/electron/issues/33692 A forum post says it seems resolved
( https://forum.obsidian.md/t/hyphenation/109332 ). It is not.

A fix was proposed on 21 December 2026 and is not merged: Electron would read a `hyphen-data` folder beside `resources.pak`.
https://github.com/electron/electron/pull/56423 Its author says macOS is not affected, because the system hyphenates there.
Two cautions. If it lands, we must ship the folder ourselves. And the patterns carry many licences, LGPL-2.1 and MPL among
them, so their licence file must ship too, and someone must read it first.
https://chromium.googlesource.com/chromium/src/+/main/third_party/hyphenation-patterns/README.chromium

Two more facts for whoever builds this:

- **A hidden window prints very slowly.** `many-sections` (174 pages) took 150 seconds with `show: false`, and 3.9
  seconds with offscreen drawing. Use `offscreen: true`.
- The golden and today's renderer also differ here: 54 pages against 55 for `very-long-chapter`. The Chromium build is
  not the pinned one, and the fonts it can see change the count. Goldens need one fixed browser and one fixed font folder.

**Decision:** keep today's renderer for the print interior. Electron printing is good enough for a preview, or for books
printed without hyphens. Look again when pull request 56423 is in a stable release. A soft hyphen written by our own code
would remove the dependency. That is a separate choice, and it needs its own dictionaries with their own licences.

## Source files to change

| File | Change |
|---|---|
| new `desktop/server.cjs`, new `desktop/main.cjs` | The code above |
| `src/env-schema.ts`, `src/env.ts` | One edition setting (`local-auth-saas.md` proposes `INKQUISITOR_EDITION`) |
| `src/lib/security/csp.ts` (line 110 and `applySecurityHeaders`), **and `src/proxy.ts`** (its two calls, in `stamp` and `proxy`) | No `upgrade-insecure-requests` in the local edition. `csp.ts` reads no settings: `proxy.ts` hands it two flags from `NODE_ENV`, so the edition must be passed in there. Dropping HSTS too is tidy but not needed: browsers must ignore it over plain http (RFC 6797, section 8.1, https://www.rfc-editor.org/rfc/rfc6797.html ) |
| `next.config.mjs` | `output: 'standalone'`, `outputFileTracingIncludes` for the web part's misses. Leave its HSTS alone: `headers()` is fixed at build time, so a run-time edition setting cannot change it, and it does no harm over http. Check that the Docker image still starts |
| `src/app/api/canvas-assets/[...asset]/route.ts`, `src/lib/export/{fonts,sandbox,chromium-pdf}.ts`, `src/lib/sources/{pdf-text,docx-text,parse-worker}.ts`, `src/lib/interview/packs.ts`, `src/lib/interview/evals/coverage.ts`, `src/lib/pdf/fonts.ts` | They read from `process.cwd()`. It works while the server's working directory is the packed folder. Keep that rule, or give them one resource root |
| `src/lib/ai/model-stub.ts`, `src/lib/auth/social-providers.ts` | The desktop app always runs on loopback, so "loopback" no longer means "a test". The stub and the test sign-in must be refused in the local edition. `src/lib/interview/pack-records-config.ts` follows the stub. The planned `PATTERNS` switch (D65, `src/lib/patterns/release.ts`) uses the same loopback rule, so it needs the same care |
| The settings the shell passes | `TRUSTED_PROXY_HOPS=0`: no proxy stands in front, and the default is 1, which would trust a header the page can write |
| `scripts/build-worker.mjs` | Bundle more packages, to shrink the folder |
| new `scripts/check-desktop-bundle.mjs` | Fail on a missing file, a symbolic link, an `.env` file, or a size over the budget |
| `tests/unit` CSP tests, `tests/e2e/security-headers.spec.ts` | Both editions |

`src/lib/security/same-origin.ts` needs **no** change under B. In `src/proxy.ts` only the header flags change, not the matcher,
the gate or the rewrite.

## What Linux cannot prove: the checklist for real machines

Run the ten checks again on each machine, with a packaged and signed build. Then these.

| Check | Windows | macOS | Why Linux says nothing |
|---|---|---|---|
| Loopback bind | Does the firewall ask? It should not for 127.0.0.1 | Does macOS ask for "local network"? It should not | No such prompts here |
| Port already taken or reserved | Windows can reserve port ranges. Pick a port outside them, and see the error text | Same test | Different kernels |
| Another account on the machine | Fast user switching: the second user gets 403, and their own app says the port is taken | Same | Only `nobody` was tried |
| `localhost` and IPv6 | Another program listening on `::1` with the same port | Same | No IPv6 here |
| Named pipes | Only if A comes back: who may open the pipe | Unix socket path length | No pipes on Linux |
| Keychain | The stored key opens after an update and a reboot | The first prompt, and none after an update | No keychain was used |
| Cookies on disk | Still signed in after an update | Same | Encryption at rest was not tested |
| Signing | Every `.exe`, `.dll` and `.node`, Node included; the reputation warning | Notarised; hardened runtime for Node and each `.node` file | Nothing was signed |
| Sleep and wake | A stream open during sleep ends with a clear message | Same, and with the lid closed | Not run |
| Ending | Kill the shell in Task Manager: Node must exit through its stdin | Force Quit | Process trees differ |
| Update while open | Locked files | App moved to Applications | Not run |
| Antivirus | Time of the first start with a scanner on about 1 GB of small files | Gatekeeper's first scan | None here |
| Chromium sandbox | On, as a normal user | On | It was off here |
| Memory and disk | Measure again: no zygotes, a real GPU | Same | Numbers above are Linux |

## Parts named here

| Name | Link | Licence (file opened) | Latest seen | Use |
|---|---|---|---|---|
| Electron | https://github.com/electron/electron | MIT (yes) | 45.8.2 (18 December 2026) | DEPEND. The shell |
| Next.js | https://github.com/vercel/next.js | MIT (yes) | 16.5.3; we run 16.4.6 | DEPEND, pinned exactly |
| playwright-core | https://github.com/microsoft/playwright | Apache-2.0 (yes) | 1.66.1; ours is 1.65.1 | DEPEND. Already used. Its Electron driver is marked experimental |

Nothing was copied from another project. The code above is our own.

## What this means for the roadmap

1. **Write B down as an owner decision.** Close the open question in `desktop-shell.md` and `local-auth-saas.md`.
2. **Subphase: local edition headers.** Drop the directive (HSTS is optional), pass the edition through `src/proxy.ts`, close the
   loopback trap. Test: a page `fetch` of `/`
   follows the redirect to 200 on http localhost.
3. **Subphase: the gate.** The server file, with tests for each refusal, for an upgrade sent after a good request, for a taken port and for a
   dead shell. Add two: a server that dies while the window is open, and a redirect to another site. Every refusal must happen before Next.js runs.
4. **Subphase: the packed folder.** Trace, add, check, boot. The CI job runs an upload, a map and an export **inside the
   packed folder**. Those are the parts that failed first.
5. **Subphase: the ten checks as a test suite.** Keep them as desktop tests. They catch an Electron upgrade that changes
   header or abort behaviour.
6. **Set the memory target from these numbers.** 900 MB needs the exporter on demand and a smaller server or worker. A
   target for "writing only" and one for "everything on" would be honest. Blender, Maya, Unreal and Unity will want the rest.
7. **Do not promise PDF through Electron yet.** Ship the current renderer, or decide on soft hyphens first. That print browser
   is a further download or installer part, and its size is not in the numbers above.
8. **One day each on Windows and macOS** with the checklist, before the installer phase starts.
9. **Tool bridges need their own door.** A Blender or Unreal add-on is an outsider to this port, by design. Never hand it
   the launch token. Give each bridge its own listener and its own secret.

## Could not verify

- Anything on Windows or macOS, and any packaged or signed build.
- Behaviour with Chromium's sandbox on.
- Anything on Electron 46.
- The ten checks with the two lines marked NEW in place. Only the refusals and one good request were run with them.
- Electron's hyphenation on macOS. The author of the fix says it works there. Nobody ran it here.
- Whether `initiatorOrigin` is enough to repair A's origin check.
- Whether the token can follow a redirect to another site, or reach a program that takes the port after a crash.
- Whether the worker and exporter do all their jobs from the packed folder. The worker started and ran jobs from it. Some
  failed because the test gave it a different data key. The exporter was measured from the full folder, and built nothing.
- Memory after hours of use, and PostgreSQL with all its connections open.
- The size of PostgreSQL, pgvector, a Java runtime and a print browser. None is in the size above.
- A real model's stream. Only the stub was used.

## Verification

Checked on 2026-12-28 by a second reader who tried to prove the report wrong. The window tests were not run again. Their saved
results and scripts were read instead, and compared with the table.

**Held up:**

- The results table matches the saved runs, including the late `201` and the paid ledger row for A, and the abort for B.
- Two tests were run again. Plain Chromium fails the redirect with `upgrade-insecure-requests` and passes without it. The
  printed server file gives 200, 403, 403 and closes upgrades, while the older file leaves one open.
- The memory sums, the folder sizes, the 17 untraced files, and the page counts and fonts of all ten printed PDFs.
  The text comparison was not repeated.
- The licence files of Electron (MIT), Next.js (MIT) and Playwright (Apache-2.0). The versions, against npm.
- Next.js's words on custom servers and on `.env` files. Electron's words on the last listener.
- The named source files and lines in this repository, except those corrected below.

**Changed:**

| Was | Now |
|---|---|
| Hyphenation issue "since resolved", cause unknown | Still open. Cause known, fix proposed in pull request 56423, not merged |
| Cookies vanish when the port changes | They do not. Only drafts and local storage do |
| `src/proxy.ts` needs no change | It passes the flags to `csp.ts`, so it must pass the edition |
| HSTS must go | Optional: ignored over http, and fixed at build time in `next.config.mjs` |
| A's origin check cannot work | A bridge could use `request.initiatorOrigin`. Untested. B still wins, on the lost abort and the cookies |
| Eight things missing from the standalone folder | Six groups needed. One row is build-only, and the web part ran without another |
| Node 127 MB beside figures in another unit | About 121 MB in the same unit. The total is about 1.1 GB |
| "Each was seen" for workers, beacons, `EventSource`, `WebSocket` | A script for it exists. Its output was not kept |
| Server code said to clean `rawHeaders` | It did not. The missing line is given |

**Added:** the freed port after a server crash, redirects, `TRUSTED_PROXY_HOPS=0`, the single-instance lock, a permission
handler, the Electron 46 date, the third place the loopback trap appears, and the licences of the hyphenation patterns.

**No better option was found.** Electron's own Node, through `utilityProcess`, would save the separate Node, but its version
follows Electron's (Node 26 from Electron 46). `desktop-shell.md` weighed that and kept stock Node 24. Electron's new
`protocol.registerSource` serves folders only, so it does not help.
