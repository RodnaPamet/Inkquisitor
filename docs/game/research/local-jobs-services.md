# The other services on a desktop: queues, embeddings, exports, scanning, schedules

*Researched 2026-12-28, checked again the same day (see Verification at the end). A dated record, not maintained.*

Scope: every service the hosted product runs beside its web process and its database, and what a one-person desktop
app needs instead. The database itself (native PostgreSQL or an embedded build) belongs to another track. The
repository was read at commit `059862f`. Nothing was run. Package licences were read from the LICENSE file inside the
npm tarball, unless a row says otherwise. "UNVERIFIED" means what it says.

## 1. The short answer

| Service today | Desktop answer | Size of the change |
|---|---|---|
| Redis + BullMQ | Keep BullMQ. Use its PostgreSQL backend, already inside the pinned 6.7.7. No Redis | Small to medium: 5 source files import BullMQ, and about 14 name a Redis client |
| PgBouncer | Nothing. Connect directly | None; it would break the queue's LISTEN |
| ClamAV | Nothing by default. Keep the parser bounds | A setting that exists, plus honest words |
| TEI (embeddings) | An ONNX model inside the app | One new provider behind an existing interface |
| S3 | The local disk provider that exists | Set the root folder; check Windows path length |
| SMTP | Off (`EMAILS=off`) | None |
| Chromium via Playwright | Electron's own `printToPDF`; or a bundled headless shell if the shell is Tauri | Medium |
| Java + EPUBCheck | A JavaScript quick check built in; the real EPUBCheck as an optional download | Medium |
| bubblewrap | Does not exist off Linux. A different design per system | Medium, and a real loss |
| Caddy, cloudflared | Nothing. Loopback only | Needs a per-launch secret instead |
| Sentry, OpenTelemetry | Off. Crash reports only if the user says yes | Small |
| Upstash | Nothing | None |
| Stripe | Nothing. No key already means "self-hosted, every feature on" | None in code; an owner decision on how it is sold |
| Nightly schedules | Catch up at launch and on wake, not at 02:23 | Medium, and easy to get wrong |

The hosted stack caps add up to about 11.5 GB on the Mac Mini (`CLAUDE.md`, "The web container's memory"). That
cannot be asked of a desktop that also runs Unreal or Maya. ClamAV and TEI alone are about 4.4 GB of it.

## 2. What blocks a desktop start today

"Production" in this code means "the hosted server". A packaged desktop app is also a production build. It would refuse
to start. `src/lib/startup-checks.ts` demands, in production:

- a Redis URL with a password; `CLAMAV_HOST` unless `AV_SCAN_MODE=disabled`; a storage root;
- at least one social sign-in provider, and `NEXTAUTH_URL`;
- `AUTH_SECRET` and `DATA_ENCRYPTION_KEY`, which the desktop app must make itself on first run and keep safe;
- **an Anthropic key with a declared retention mode (`AI_RETENTION_MODE`), or `AI_DISABLED=1`.** A fresh install has no
  key yet. The profile must let the app start without one and take it later. `standard-beta` is worded for the closed
  beta (decision D5), so what a user's own key declares is an owner decision;
- in the exporter process: a Java checker, a Chromium path and a working bubblewrap.

An unset embedding provider is allowed. The stub is refused. `src/lib/redis.ts` throws without a URL. The first four
stores below pick Redis because `NODE_ENV` is `production`. The fifth never does: it uses memory unless Upstash is set.

| Store | File | Memory version exists |
|---|---|---|
| Presence | `src/lib/collaboration/presence-store.ts` | Yes |
| Operator switch lock | `src/lib/operations/switch-lock.ts` | Yes (the feature has no meaning on a desktop) |
| Sign-up window | `src/lib/security/sign-up-rate-limit.ts` | Yes (no sign-up on a desktop) |
| Prose-check minute | `src/lib/security/prose-check-rate-limit.ts` | Yes |
| Read and mutation tiers | `src/lib/rate-limit/window-store.ts` | Yes; also `RATE_LIMIT_ENABLED=0` |
| Readiness probe | `src/lib/health/readiness.ts` | No: it pings Redis |
| Worker heartbeat | `src/app-layer/jobs/heartbeat.ts` | No: it writes to Redis |

So the first change is a named deployment profile (server or desktop), read in one place. Do not run the desktop with
`NODE_ENV=development`: that turns on the embedding stub and structural evaluation records, and drops other guards.

Memory stores are per process. They are correct only while one process owns each window. If the web tier and the worker
stay two processes, the prose-check minute (worker only) and presence (web only) are each still in one process.

## 3. The job queue

### What this code uses from BullMQ
`src/app-layer/jobs/queue.ts`, `worker.ts`, `register-schedules.ts`, `scripts/worker.ts` and `scripts/exporter.ts` are the
only source files that import BullMQ (three integration tests do too). There are 24 job kinds on 4 queues. More files
hold a Redis client: `heartbeat.ts`, both health-check scripts, `readiness.ts` and the four stores of section 2.

| Feature | Where |
|---|---|
| Add with custom id (a repeat is ignored) | `fact-layer-dispatch`, `fact-backfill`, exports |
| Delay + deduplication with `reschedule` + `keepLastIfActive` | `prose-check-schedule.ts`: one check 4 s after the last save; a save during a run is checked after it |
| Attempts, fixed and exponential backoff, "never retry" error | `types.ts`, `worker.ts` |
| Keep the last N finished jobs | all queues |
| Cron schedules, upserted at each start | `register-schedules.ts` (UTC) |
| List by state and remove | workspace deletion |
| Concurrency per queue, lock renewal, stalled-job recovery, clean close | `worker.ts` |

### Candidates
| Name | Latest | Licence | Class | Fit |
|---|---|---|---|---|
| [BullMQ, PostgreSQL backend](https://docs.bullmq.io/guide/postgresql) | 6.9.3, 2026-12-26 (repo pins 6.7.7) | MIT | DEPEND (already) | Best. Same API, same tests |
| [pg-boss](https://github.com/timgit/pg-boss) | 12.43.0, 2026-12-17 | MIT | DEPEND (fallback) | Good. Names embedded PGlite as a supported profile |
| [graphile-worker](https://github.com/graphile/worker) | 0.18.1, 2026-12-02 | MIT | INSPIRE | Good engine; no "once, however many were missed" rule |
| [liteque](https://registry.npmjs.org/liteque) 0.10.0, [bunqueue](https://registry.npmjs.org/bunqueue) 2.10.2 | see left | MIT | AVOID | SQLite: a second database. bunqueue also needs Bun; its PostgreSQL mode needs 17 to 19 |
| Our own `scheduler.ts` | in the repository | ours | reuse | `runAll` is a catch-up; not a durable queue |

### BullMQ on PostgreSQL: what was checked in the 6.7.7 tarball
- The backend is present: `dist/esm/postgres/`. It is passed as the last argument of `Queue` and `Worker`, or set once
  with `setDefaultBackendFactory` ([guide](https://docs.bullmq.io/guide/postgresql)).
- It needs PostgreSQL 13 or newer, 14 recommended. It keeps its own schema, `bullmq`. No extension is needed.
- The debounce is there in the code (read, not run). `deduplicate_job` in its SQL handles `reschedule` (moves the delayed job's time) and
  `keepLastIfActive` (keeps the newest request and runs it after the active one).
- It needs the `pg` package. The repository gets `pg` only through `@prisma/adapter-pg`. Make it a direct dependency.
- Migrations are explicit: `runMigrations(client)` or `migrate: true`. A schema downgrade is not supported, so an app
  rollback past a BullMQ schema change must be planned.
- One extra connection per backend is held for LISTEN. It must be a plain session, so not through PgBouncer in
  transaction mode. It is also why a single-connection embedded database is a risk: PGlite's socket server says
  "[not all use cases are guaranteed to work](https://pglite.dev/docs/pglite-socket)" with several connections.
- An idle worker can stay quiet for up to an hour (`maximumBlockTimeout` 3600 s), instead of polling. Good on battery.

Hazards, from its [issue list](https://github.com/taskforcesh/bullmq/issues?q=is%3Aissue+postgres):

- It is five months old (6.0.0, 2026-07-30). The guide itself says Redis "remains the default and the most battle-tested".
- [#5185](https://github.com/taskforcesh/bullmq/issues/5185), open: a deadlock while promoting delayed jobs under several
  workers. Seen once, not reproducible on demand. A job ended failed. A fix is proposed
  ([#5397](https://github.com/taskforcesh/bullmq/pull/5397), open, a new migration), not released. No deadlock retry exists in
  the JavaScript of 6.7.7 or 6.9.3. Jobs here with `attempts: 1` would not be retried.
- [#5160](https://github.com/taskforcesh/bullmq/issues/5160), open: a keep-count of 0 deletes every finished job.
  This code uses 30 or more, so it is not hit. Keep it so.
- [#5193](https://github.com/taskforcesh/bullmq/issues/5193), open: the database role needs CREATE on the schema, because
  each new queue makes a sequence.
- [#5189](https://github.com/taskforcesh/bullmq/issues/5189), open: eight ways the PostgreSQL backend differs from Redis
  (list order, bulk adds, `retryJobs`, `obliterate`, event trimming). This code calls none of the affected methods except
  `getJobs`, whose pages may come in another order; `removeWorkspaceJobs` still reads every page. Keep it so.
- [#5444](https://github.com/taskforcesh/bullmq/issues/5444), open: about 74 jobs a second on PostgreSQL 19 with keep-counts,
  against 1,075 on 18. Stay on 18 or lower. (The database track proposes 18.)
- [#5303](https://github.com/taskforcesh/bullmq/issues/5303) proposes an embedded SQLite backend. Backlog only. Do not plan on it.

**A schedule missed while the app is closed is lost.** `registerSchedules` runs at every worker start, before the
workers. In the PostgreSQL backend, `add_job_scheduler` then deletes the previous pending occurrence (delayed or waiting)
and files the next one from now. The Redis script in the same package does the same. So a computer shut at 02:23 every night never runs the nightly check. Sleep with the app
left open is different: the overdue job is still filed and runs once on wake. Section 8 is the fix.

### Why not the others
- pg-boss is closer than it looks. `missed: 'once'` sends one job for the most recent missed time (default `skip`;
  `dist/types.d.ts`, 12.43.0). It has a [`pglite` profile](https://pgboss.io/database-backends) marked "Tested". Its `upsert()` with a `singletonKey`
  and `startAfter` moves a waiting job, and adds a new one when the old one is already running
  (`updateJob` in `dist/plans.js`). That does the prose check's debounce; a `stately` queue keeps it to one running job.
  What counts against it is cost: every queue call is rewritten, and the hosted and desktop products run two
  queues. It is a real fallback on native PostgreSQL too, not only on PGlite, if BullMQ's backend fails its tests.
- graphile-worker: a new job with the same key replaces a waiting one, but if the old one is running
  [both can run](https://worker.graphile.org/docs/job-key). The scene check's lock would have to cover that. Its cron has
  a [backfill option](https://worker.graphile.org/docs/cron) worth copying as an idea.
- Redis: 7.4 is [RSALv2 or SSPLv1](https://redis.io/legal/licenses/), 8 adds AGPLv3. The compose file pins 7.4. Redis has no
  native Windows build of its own; its page points to [Memurai or WSL](https://redis.io/docs/latest/operate/oss_and_stack/install/archive/install-redis/install-redis-on-windows/).
  Do not bundle it.

## 4. Embeddings inside the app

`src/lib/ai/embeddings/` has a clean interface (`EmbeddingProvider`). Its rule is that author text goes only to a service
inside the deployment. A model in the app's own process keeps the rule better than TEI does. It is not an external route.
It still needs a new provider id and a new branch in the config, so say it in the decision record.

### Runtime
| Name | Latest | Licence | Class | Notes |
|---|---|---|---|---|
| [@huggingface/transformers](https://registry.npmjs.org/@huggingface/transformers) | 4.4.0, 2026-12-28 | Apache-2.0 | DEPEND | Tokeniser, pooling, model loading. Pins onnxruntime-node 1.31.1. Imports `sharp`, whose libvips binary is LGPL-3.0 (already in our lock file through Next) |
| [@huggingface/tokenizers](https://registry.npmjs.org/@huggingface/tokenizers) | 0.3.0, 2026-12-22 | Apache-2.0 | DEPEND, try first | Pure JavaScript, 0.5 MB, no dependencies. With onnxruntime-node alone it avoids `sharp`, the model loader and its remote defaults. We write the pooling. Not tried |
| [onnxruntime-node](https://registry.npmjs.org/onnxruntime-node) | 1.31.1, 2026-10-26 | [MIT](https://github.com/microsoft/onnxruntime/blob/main/LICENSE) (no LICENSE in the tarball) | DEPEND | Native. Node 16+, Electron 15+ |
| [onnxruntime-web](https://registry.npmjs.org/onnxruntime-web) | 1.31.1 | MIT (metadata) | DEPEND (fallback) | WASM. Slower, runs anywhere |
| [fastembed](https://registry.npmjs.org/fastembed) | 3.0.0, 2026-09-24 | MIT | AVOID | Pins onnxruntime-node 1.21.0 and an old tokeniser |

**Intel Macs.** The README and the [docs](https://onnxruntime.ai/docs/get-started/with-javascript/node.html) list macOS x64. The
1.31.1 tarball holds no `darwin/x64` binary: only `darwin/arm64`, `linux/x64`, `linux/arm64`, `win32/x64` and
`win32/arm64`. 1.23.2 still had it; 1.24.3 and 1.26.0 do not. On an Intel Mac use the WASM runtime, or drop Intel Macs.

Per platform the native part is about 26 to 91 MB. (The macOS folder holds the same 45 MB library under two names.) The full package is about 308 MB unpacked, so prune it when packing. It has a
`postinstall` script, and so touches `LOCK_INSTALL_SCRIPTS` in `scripts/check-lock.js`. On Linux x64 that script
fetches CUDA files unless told `--onnxruntime-node-install=skip`. Skip it.

### Models
Sizes are the ONNX files on Hugging Face, in MB (10^6 bytes). None of these model repositories holds a LICENSE file: the
licence is the model card's own field. The `Xenova` conversions of bge-small and e5-small state no licence at all. So
take the ONNX file from the original repository. `BAAI` publishes the full file only; `intfloat` also has a 118 MB
int8 file, but it is built for AVX-512 processors. Otherwise make our own int8 file from the licensed original.

| Model | Licence | Dims | Languages | Full | int8 | Class |
|---|---|---|---|---|---|---|
| [nomic-embed-text-v1.5](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5) | Apache-2.0 | 768 | English | [547](https://huggingface.co/api/models/nomic-ai/nomic-embed-text-v1.5/tree/main/onnx) | 137 | DEPEND, default |
| [bge-small-en-v1.5](https://huggingface.co/BAAI/bge-small-en-v1.5) | MIT | 384 | English | [133](https://huggingface.co/api/models/Xenova/bge-small-en-v1.5?blobs=true) | 34 | DEPEND, small option |
| [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) | MIT | 384 | about 93 tagged | [470](https://huggingface.co/api/models/Xenova/multilingual-e5-small/tree/main/onnx) | 118 | DEPEND, if not English only |
| [gte-base-en-v1.5](https://huggingface.co/Alibaba-NLP/gte-base-en-v1.5) | Apache-2.0 | 768 | English | [556](https://huggingface.co/api/models/Alibaba-NLP/gte-base-en-v1.5/tree/main/onnx) | 147 | No gain over the default |
| [gte-multilingual-base (ONNX)](https://huggingface.co/onnx-community/gte-multilingual-base) | no licence stated on the conversion | 768 | many | 1,256 | 340 | AVOID |
| [embeddinggemma-300m (ONNX)](https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX) | Gemma terms | 768 | many | 1,235 | 309 | AVOID: not an open licence |

Rules to carry over:

- The default is the model production already uses. The prefixes, the 768 dimensions and the text rules stay.
- **int8 vectors are not TEI's vectors.** The revision name today is model, dimensions and prefixes. It does not name the
  precision or the runtime. The desktop build must carry its own model id (for example, a suffix for ONNX int8), or two
  kinds of vector are compared as one.
- A project moved between the hosted product and the desktop is embedded again. `embedding-backfill` does that already.
- Deduplication thresholds are per revision. The desktop's revision needs its own `embedding-calibration` run.
- Turn off remote loading: [`env.allowRemoteModels = false` and `env.localModelPath`](https://huggingface.co/docs/transformers.js/custom_usage).
  The library's defaults reach Hugging Face and a CDN. Both defaults would break "nothing leaves the machine".
- Ship the model in the installer, or download it once on the user's click, checked against a pinned SHA-256. The int8
  nomic file is `b4342336debaea79de872370664b0aaeb67dea4605513d00ee236ea871a81f27`.
- Run it in a worker thread or a helper process. Never on the thread that answers the page.
- With no model the product still works on word search. Keep that path tested.

## 5. The print PDF

`src/lib/export/chromium-pdf.ts` starts Chromium through Playwright, inside bubblewrap. It loads the HTML from memory,
refuses every request, runs Paged.js, and prints with the CSS page size.

| Route | Verdict |
|---|---|
| [Electron `printToPDF`](https://www.electronjs.org/docs/latest/api/web-contents) | Best. Has `preferCSSPageSize`, `printBackground`, margins and `generateTaggedPDF` (marked experimental). Same engine family as today |
| Bundled Chromium headless shell + playwright-core (Apache-2.0) | Works with any shell. A second browser to ship and patch. [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json) 159: zip of 130 MB on Windows, 106 MB on Apple silicon (216 MB unpacked), 112 MB on Intel Mac, 132 MB on Linux. Its licence file is Chromium's BSD text plus third parties |
| Tauri's web view | Not one answer. Tauri 2.13.1's [print script](https://docs.rs/crate/tauri/2.13.1/source/src/webview/scripts/print.js) only calls its internal webview print command. No official print-to-PDF call was found. Windows has a silent [PrintToPdf](https://learn.microsoft.com/en-us/dotnet/api/microsoft.web.webview2.core.corewebview2.printtopdfasync). WebKitGTK [lacks the API](https://bugs.webkit.org/show_bug.cgi?id=212814). Three engines give three page layouts |

This contradicts the reference roadmap, which recommends Tauri to save memory. A print interior whose page breaks
depend on the user's system is not a print interior. If Tauri is chosen, bundle a browser for exports, and most of the
saving is gone.

Things to rebuild for Electron:

- A hidden window with the sandbox on, no preload, its own throw-away session, and a request filter that cancels all.
- A new session and window for each render, so one book cannot reach the next. (An old bug where one rejected
  `printToPDF` call [broke every later one](https://releases.electronjs.org/pr/51174) was in the whole process, so a new window did not help. It is fixed since
  40.9.3, 41.3.0 and 42; use Electron 45.)
- The font isolation is a fontconfig file, which works only on Linux. On Windows and macOS the page can see the user's
  fonts. The plan embeds the fallback fonts it uses, so the risk is small, but a missed glyph would silently borrow a
  system font. Test for it.
- `installedHeadlessShell` knows Linux folder names only.
- PDF goldens: one set per system, or compare text, page count and page size only.

DOCX, EPUB and the bible PDF (PDFKit) need no browser. Nothing changes there.

## 6. EPUB checking without Java

| Name | Latest | Licence | Class | Notes |
|---|---|---|---|---|
| [EPUBCheck](https://github.com/w3c/epubcheck) | 5.4.0, 2026-09-15 | [BSD-3-Clause](https://raw.githubusercontent.com/w3c/epubcheck/main/LICENSE.md) | PROCESS, optional | The reference checker. Needs Java |
| [@likecoin/epubcheck-ts](https://github.com/likecoin/epubcheck-ts) | 0.7.1, 2026-11-13 | BSD-3-Clause since 0.7.0; **0.6.5 and older are GPL-3.0** | DEPEND, quick check | Pure JS and WASM. 6 stars |
| Eclipse Temurin JRE 21 | 21.0.13.1+2 | GPL-2.0 with Classpath Exception ([Adoptium FAQ](https://adoptium.net/docs/faq/)) | PROCESS, optional | [40 to 52 MB](https://api.adoptium.net/v3/assets/latest/21/hotspot?image_type=jre&vendor=eclipse) compressed per platform. Windows on ARM is still at 21.0.12.1+1 |

What the JavaScript checker can claim. Its own [status page](https://github.com/likecoin/epubcheck-ts/blob/master/PROJECT_STATUS.md) (measured 2026-09-17) reports the same valid or invalid
verdict as EPUBCheck 5.4.0 on 95.9 % of 763 packaged test books, and the same list of errors on 87.5 %. On 5 real books it
agreed on **none** with 5.4.0, but on all 5 with 5.3.0: it had not caught up with one new rule (an `aria-label` on the contents
list). So it lags each EPUBCheck release. It also reports false errors, and its XHTML and SVG schema checks are off. Its
README says to use the Java tool for formal certification. Run it over our own export goldens before trusting it.

So:

- Build it in as "Quick check". Never label it EPUBCheck, and never let it make a book "store-ready".
- Offer "Download the full validator": a JRE and the pinned EPUBCheck, both checksum-checked, into the app's data folder.
- The code already has the right middle state: with no validator the EPUB is built and marked NOT_VALIDATED.
- The Java download must carry over the seven patched jars of `scripts/fetch-epubcheck.sh` (a bash script).
- Pin the JavaScript checker at 0.7.0 or later, and ship its `THIRD_PARTY_NOTICES.md`.

## 7. Sandboxing and virus scanning

### bubblewrap has no twin
[bubblewrap](https://github.com/containers/bubblewrap) (LGPL) uses Linux user namespaces. `src/lib/export/sandbox.ts` also uses `/bin/sh`,
`ulimit` and `/proc`. Even `EXPORT_SANDBOX=off` keeps the shell and `/proc`, so that switch does not make it run on
Windows, and the memory watch does not work on macOS.

| Option | Systems | Verdict |
|---|---|---|
| [Chromium's own sandbox](https://www.electronjs.org/docs/latest/tutorial/sandbox) | Windows, macOS, Linux | Use for the PDF render. On by default since Electron 20 |
| [@anthropic-ai/sandbox-runtime](https://registry.npmjs.org/@anthropic-ai/sandbox-runtime) 0.0.84, Apache-2.0 | macOS (`sandbox-exec`), Linux (bubblewrap), Windows "alpha" | INSPIRE. Calls itself a beta research preview. Windows needs one elevated install and a local user account. That is much for a writing app |
| `sandbox-exec` directly | macOS | Works but marked deprecated; Apple's support engineer says its profile language is undocumented and "not considered API" ([thread](https://developer.apple.com/forums/thread/777509), read through a search result) |
| Job Object + restricted token | Windows | Right shape for memory and process limits. Needs native code. Not researched further |
| No child process at all | all | Best. The JS checker and `printToPDF` remove the reason for the sandbox |

The threat is also smaller. On the server, strangers' books meet on one machine. On a desktop, the user's own book is
built by the user. What stays dangerous is a file from elsewhere: an imported DOCX, EPUB, PDF, a game asset, a binary
to analyse. The import readers run in bounded worker threads already. Keep those bounds. **Reverse-engineering tools and
engine processes are a different and larger risk.** Do not present this section as covering them.

### Virus scanning
- [ClamAV](https://docs.clamav.net/) is GPL-2.0, wants 3 GB of memory and 5 GB of disk. Not on a desktop.
- `AV_SCAN_MODE=disabled` exists. It answers CLEAN with engine "disabled". On a desktop the page must not say "scanned".
- Windows and macOS scan files with their own tools when files are written or opened. Windows also lets an app ask the
  installed scanner through [AMSI](https://learn.microsoft.com/en-us/windows/win32/amsi/antimalware-scan-interface-portal).
  That needs native code. Later, if at all.

## 8. Nightly work on a machine that sleeps

The schedules are UTC cron times (`schedules.ts`): the continuity check at 02:23, the draft reading at 03:07, six daily
clean-ups between 03:17 and 03:53. A laptop is closed then. Others run all day: a dispatcher every minute, a heartbeat
every two, the embedding backfill every ten, and three hourly jobs. One of those, `fact-backfill`, can spend money.

### What is already safe
- One continuity run and one draft reading per book per night, held by a unique key. The "night" is the UTC date twelve
  hours before now. So the dispatcher may be run many times and a second call finds nothing due.
- The spend share is measured from rows, not from the clock.
- Every clean-up acts on what is due. Late is harmless.
- Long jobs stop on the shutdown signal and resume.

### What breaks
| Problem | Why | Change |
|---|---|---|
| A missed schedule is lost | Section 3 | Store the last completed run per schedule in the database |
| `cronMatchesNow` needs the exact minute | `scheduler.ts` | Do not use it as the catch-up rule |
| A sleep looks like a dead worker | Stale bounds are wall-clock: 5 min for an interview round and reconcile, 20 min for a stress test, 30 min for ingestion, research, extraction and a running export, 6 h for the nightly runs | On suspend, abort running calls and mark them resumable. On wake, renew or release claims before any stale sweep |
| The queue calls the job stalled | Lock 30 s; one stall is allowed, then the job fails (a scheduled job is put back, never failed) | Same fix as above; test two sleeps in one job |
| A "check now" button does nothing | One run a book a night is a unique key (`ContinuityRun_one_a_night`), so a second press the same "night" finds nothing due | An owner decision: a manual run of its own kind, under the same money cap |
| A call in flight at sleep fails, and is paid for | The connection dies | Abort at suspend; the ledger charges a cut stream at its worst case |
| Draft reading before the check | Two missed schedules catch up in any order | Run them as one ordered chain |
| A one-minute dispatcher keeps the disk and processor busy | `fact-layer-dispatch`, `heartbeat` | Nudge it when a save commits; poll slowly otherwise. No heartbeat job on a desktop |
| "Deleted after 30 days" is no longer exact | The app may be closed | Say "after 30 days, the next time the app runs" |

Timers: macOS counts sleep in the clock libuv uses, since [a fix that moved it to `mach_continuous_time`](https://github.com/libuv/libuv/pull/2894).
An [older copy](https://fuchsia.googlesource.com/third_party/cmake/+/9f7ec4c297b80079d0f39de48e55453cdcc987e4/Utilities/cmlibuv/src/unix/darwin.c)
used a clock that stops. Do not depend on either. On wake, compare the wall clock with the stored last run.

### The design
1. At launch and on Electron's [`resume`](https://www.electronjs.org/docs/latest/api/power-monitor), wait about a minute for the network, then ask
   each schedule "was your last run before your last due time?". Run each overdue one once, never once per missed night.
2. Paid work waits for idle time. `getSystemIdleTime()` is there on all systems. `isOnBatteryPower()` lets it wait for power.
   The `on-ac` and `on-battery` events exist only on macOS and Windows.
3. Hold paid work while a game engine, a build or a render is running. The user bought the machine for that.
4. A visible "Check my book now" button. On a desktop this matters more than any schedule. It needs a change to the
   one-run-a-night rule (table above).
5. Do not wake the machine. Do not register system tasks in the first release. If wanted later: Windows
   [`StartWhenAvailable`](https://learn.microsoft.com/en-us/windows/win32/taskschd/tasksettings-startwhenavailable) runs a missed task late, while macOS launchd runs it after sleep but
   [not after power-off](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/ScheduledJobs.html).
   The app would still need its own catch-up.
6. The lifecycle emails, the operator's red-team switch and the sign-up jobs are not registered on a desktop.

## 9. The rest

| Service | Used in | Desktop |
|---|---|---|
| PgBouncer | compose only | Gone. Keep a small pool, since each worker holds one LISTEN connection |
| S3 | `src/lib/storage/` (loaded only when set) | `LocalStorageProvider`. Set the root to the app's data folder; the default is the system temp folder, which is cleaned. Keys are deep and end in a file name of up to 200 characters: over 260 in all on Windows is likely |
| SMTP | `src/lib/mailer.ts`; account, invite and lifecycle emails | `EMAILS=off`. Hide the settings and the invitations |
| Caddy, cloudflared | compose only | Gone. Bind by the name `localhost`, **not** the literal `127.0.0.1`: under the literal, Next sends the proxy's own rewrites back over HTTP and a signed-in `/` answers 404 (`src/proxy.ts` header). Start Node with `--dns-result-order=ipv4first` and check that it listens on 127.0.0.1 alone, as `dast.yml` does. A random port, and a secret per launch that every request must carry. Any local program or web page can reach a loopback port, so the origin check alone is not enough |
| Sentry, OpenTelemetry | `src/lib/observability/` | Off. No address set means nothing is sent. [`@sentry/electron`](https://docs.sentry.io/platforms/javascript/guides/electron/) (8.6.0, MIT) collects IP and request bodies by default, and [uploads native crash dumps](https://docs.sentry.io/platforms/javascript/guides/electron/features/native-crash-reporting/) at the next start. If added: opt-in, bodies and IP off, no memory dumps, since a dump holds the author's text |
| Upstash | rate-limit stores | Gone. It is a third party |
| Stripe | `src/lib/stripe.ts` | No key is SELFHOSTED: every workspace is Pro and the webhook is a 404. The desktop has no payment step until the owner decides |

Process count: the hosted app runs web, worker and exporter. On a desktop, run the web server and one worker as two
child processes. [`utilityProcess`](https://www.electronjs.org/docs/latest/api/utility-process) ties them to Electron's Node: 24 in Electron 45, but 26 in Electron 46 (due January 2027),
while this repository requires `<25`. The desktop-shell track therefore picks a bundled Node 24, and that choice should stand. Fold the export queue into the worker at concurrency 1. The page
print must go through Electron's main process, because only it can open a window. If the exporter is folded in, its
start-up demands (Java, Chromium, bubblewrap) must not come with it.

## 10. Where the reference roadmap is wrong for this product

- **SQLite or LibSQL in a project folder.** The code depends on PostgreSQL row-level security, triggers, advisory locks and
  pgvector. A second store beside it means two truths.
- **Mastra for durable steps.** The product already has durable, resumable, budgeted jobs. A second engine means two retry
  rules, two approval models and two places money is spent.
- **Tauri as the recommended shell.** See section 5. Electron 45 carries [Node 24.22 and Chromium 156](https://www.electronjs.org/blog/electron-45-0),
  and this repository is on Node 24.
- **"100 % offline".** Embeddings, search, checks and exports can be. The interview and every other model feature call a
  hosted provider. Offline text models would need a new provider and a new set of evaluation records.

## What this means for the roadmap

1. **First subphase: the desktop profile.** One setting, one reader. Start-up checks, store choice, schedules and page
   wording follow it. Acceptance: the production build starts with no Redis, no ClamAV, no SMTP, no sign-in provider and no
   model key, makes its own secrets once, and the server profile's refusals are unchanged.
2. **Queue on PostgreSQL.** One backend factory used by all five files. Add `pg` directly. Run the job integration suite
   on both backends in CI. Add a retry for deadlock errors around queue calls. Prove the prose-check debounce, the removal of
   a workspace's jobs and a killed worker on the new backend. Remove the Redis heartbeat and probe on the desktop.
3. **Catch-up scheduler.** Last-run rows, ordered nightly chain, suspend and resume handling. Test with a fake clock:
   closed for nine days; asleep for eight hours in the middle of a call; clock set back; time zone changed.
4. **Local embeddings.** New provider, own revision, pinned model file, no remote loading, helper thread. A test that fails on
   any outbound request. Calibrate. Decide on Intel Macs first. Settle the int8 file's source and
   licence.
5. **Exports.** `printToPDF` renderer behind the present interface. JavaScript quick check with honest wording. Optional full
   validator. Remove bubblewrap from the desktop path, never from the server's.
6. **Hardening subphase.** Loopback secret, path lengths on Windows, virus-scan wording, no outbound traffic at rest,
   memory at rest and during an export measured on an 8 GB and a 16 GB machine, uninstall and data folder.
7. Record each new dependency in NOTICE, and each lifted file in `docs/carve-manifest.md`. This track found nothing that must be
   ported. Every item is a dependency, a process or an idea.

Order: 1 before all; the database choice before 2; the shell choice before 5.

## Could not verify

- BullMQ's PostgreSQL backend on PGlite. No statement found, and nothing was run.
- How libuv counts suspend on Linux and Windows today.
- Memory and page-break equality of Electron's `printToPDF` with Paged.js on a 150,000-word book. Must be measured.
- Speed and memory of the int8 embedding model on a common laptop, and its retrieval quality against TEI's.
- Licence text inside a Temurin build (the FAQ was read, not the file).
- `sandbox-exec` on the newest macOS; silent PDF output from macOS's own web view; bubblewrap's licence files (its page
  says LGPL-2.1).
- Whether onnxruntime-node with `@huggingface/tokenizers` gives the same vectors as transformers.js for this model.
- Rows marked "metadata" rest on the registry's licence field alone. Stars are given only where a page showed them.

## Verification

Second pass, 2026-12-28, by a different reader who tried to refute the report. Nothing was run except registry and
file reads.

**Opened again.** The npm tarballs of BullMQ 6.7.7 and 6.9.3, pg-boss, graphile-worker, transformers.js, onnxruntime-node,
fastembed, liteque, bunqueue, epubcheck-ts (0.6.5, 0.7.0, 0.7.1), sandbox-runtime and PGlite, with their licence files. The six
BullMQ issues. The BullMQ, PGlite, graphile, pg-boss, Electron, Tauri, WebView2, onnxruntime, Sentry, Redis, ClamAV,
Microsoft and Apple pages linked above. The Hugging Face file lists. In this repository: the job files, start-up
checks, stores, proxy, storage, export and embedding modules.

**Held.** BullMQ's backend, its debounce, its missing deadlock retry and its lost missed schedules. All package licences. The model
sizes and the SHA-256. The missing Intel Mac binary. The stale bounds, the queue count and the schedule times.

**Changed.**

| Was | Now |
|---|---|
| Bind to `127.0.0.1` | Bind by the name `localhost`. The literal breaks this app's proxy |
| pg-boss has no twin of the debounce | It has: `upsert()` with a key |
| "Check my book now" just works | The one-run-a-night key blocks it |
| Start-up needs four things | It also needs a model key or the kill switch, two secrets and a sign-in URL |
| All five stores pick Redis in production | Four do. The read and mutation tiers never do |
| About 26 job kinds | 24 |
| Stay on PostgreSQL 16 | 18 or lower. Only 19 is slow |
| onnxruntime-node dated 2026-11-12 | 2026-10-26 (the other date was a registry edit) |
| Native part 25 to 74 MB | 26 to 91 MB |
| epubcheck-ts fails on real books | It fails on one new rule of 5.4.0; it passed all five against 5.3.0 |
| Its status page advises the Java tool | The README does. The status page link was dead and is fixed |
| Quiet about `sharp` and the `Xenova` files | LGPL library named; conversions without a licence named |
| The Electron print bug is avoided by a new window | It was in the whole process. Fixed since version 40.9.3 |
| `utilityProcess` for the server | A bundled Node 24, as the shell track says |

**New.** BullMQ issue #5189 and fix #5397; the tokeniser-only route; headless-shell sizes; the EPUBCheck year; the Redis
backend's schedule behaviour, now read.

**Not re-checked.** The older libuv copy, the Adoptium sizes of builds not listed, and every item under "Could not
verify". Apple's forum thread 661939 refused two reads, so another thread replaced it.
