# Phase 11 — The local app

*Status: planned, nothing built. Part of [the game and desktop roadmap](../ROADMAP.md); where the two disagree that file wins, and `docs/ROADMAP.md`'s decisions win over both.*

**Goal.** A person installs Inkquisitor on a Windows computer or a Mac, opens it with no account and no service of ours, writes, closes the lid, comes back, and can restore everything on another machine. Their model key is their own.

**Depends on / Unblocks.** Depends on Phase 10 (10.H before release). The owner's go-ahead of 2026-12-28 stops at the first slice in Blender (D68), so ask before 11.1 starts. Unblocks 17.5 (11.5, 11.7), 17.6 (11.7, 11.8), 18.1 (11.5), 19.2 (11.4), 19.3 (11.4, 11.8), 19.4 (11.H) and the first release (with 12.1 to 12.5). 13.4 gains a file dialog in 11.5, beside its typed path, and 14.6 its own over the same handle; until then both take a typed path alone.

**Exit test.**
- *Code proves:* the full suite passes on the bundled database with no Redis; the packed app installs, starts, writes, quits and leaves no process on a Windows and a macOS runner; a page on another origin, a false Host and a missing launch secret are refused; a backup made on one data folder restores into another with only the recovery code.
- *A person must see:* the signed installer on two real machines, an update from the last version, a restore on a second machine, a night of sleep, and a day of ordinary writing.

## What is reused, ported and avoided

| Repo or package | Licence | Verdict | Where here | Report |
|---|---|---|---|---|
| PostgreSQL 18, pgvector | PostgreSQL licence | DEPEND, built by us | 11.1 | [postgres18-bullmq-proof](../research/postgres18-bullmq-proof.md) |
| pixeltable-pgserver, build recipe | Apache-2.0 | PORT | 11.1 | [local-data-layer](../research/local-data-layer.md) |
| theseus-rs/postgresql-binaries | PostgreSQL licence text | DEPEND, fallback | 11.1 | [local-data-layer](../research/local-data-layer.md) |
| BullMQ's PostgreSQL backend, `pg` | MIT | DEPEND | 11.2 | [postgres18-bullmq-proof](../research/postgres18-bullmq-proof.md) |
| pg-boss | MIT | INSPIRE, fallback | 11.2 | [postgres18-bullmq-proof](../research/postgres18-bullmq-proof.md) |
| Goose, desktop folder | Apache-2.0 | PORT, small parts | 11.1, 11.5 | [local-first-apps](../research/local-first-apps.md) |
| Presenton, `electron/` | Apache-2.0 | PORT, small parts | 11.5 | [desktop-shell](../research/desktop-shell.md) |
| Invoke launcher, `shutdown.ts` | Apache-2.0 | PORT, one file | 11.5 | [local-first-apps](../research/local-first-apps.md) |
| AFFiNE, `packages/frontend/apps/electron` only | MIT for that part | PORT, small parts | 11.5 | [local-first-apps](../research/local-first-apps.md) |
| Paperclip | MIT | INSPIRE | 11.1 | [local-first-apps](../research/local-first-apps.md) |
| Electron, electron-builder, electron-updater, @electron/fuses | MIT | DEPEND | 11.5, 11.8 | [desktop-shell](../research/desktop-shell.md) |
| onnxruntime-node | MIT | DEPEND | 11.7 | [local-jobs-services](../research/local-jobs-services.md) |
| nomic-embed-text-v1.5; @huggingface/tokenizers | Apache-2.0 | DEPEND | 11.7 | [local-jobs-services](../research/local-jobs-services.md) |
| EPUBCheck, with a Java runtime | BSD-3; see the report | PROCESS, on request | 11.7 | [local-jobs-services](../research/local-jobs-services.md) |
| `@likecoin/epubcheck-ts`, 0.7.0 or later | BSD-3 (0.6.5 was GPL) | DEPEND, a quick check | 11.7 | [local-jobs-services](../research/local-jobs-services.md) |
| pgserve, keytar, electron-log, PGlite, SQLite, Tauri | see the reports | AVOID | all | [desktop-shell](../research/desktop-shell.md), [local-data-layer](../research/local-data-layer.md) |

## Subphases

### 11.1 The database in the box: build, supervisor, migrations at start (D73)

*Needs: 10.2, 10.3, and the owner's word that Phase 11 may start · Two pull requests: the build and its proof; then the cluster, the migrations and the supervisor · Reads: postgres18-bullmq-proof, local-data-layer.*

```text
Build PostgreSQL 18 with pgvector for three systems, and a supervisor that makes, starts, upgrades and stops a private database, then starts the web server and the worker over it. `npm run local` uses it, with no Docker; the Electron shell (11.5) will too. The queue needs Redis until 11.2.

FIRST TASK, BEFORE ANYTHING ELSE HERE. The proof was made on Linux only. Build on Windows x64, macOS arm64 and Linux x64 runners, start the result from another folder whose path has a space and a non-Latin letter, and run the full integration suite on each. It holds the cases the report was careful about: deferred and AFTER triggers, role switching, BYPASSRLS. If Windows fails at the build, try theseus-rs/postgresql-binaries 18.7.0 as the base and build only pgvector. If a system fails the suite, stop and report: D73 rests on this.

THE BUILD, .github/workflows/postgres-desktop.yml (dispatch and on a change to its files; contents: read; not required; its own workflow test).
- PostgreSQL 18.7, https://ftp.postgresql.org/pub/source/v18.7/, .tar.bz2, SHA-256 441dfae4280cae3e0425e5f876f80559fb0731c140f1aae22b3e5a54d0411bfd. `--without-icu --without-llvm`. Try without OpenSSL first; the proof used it.
- pgvector 0.8.7, from PGXN, SHA-256 cf09c09624f7fc9eb31560e48539799ee516030d89b22155c36f3cc2a86fc452, with OPTFLAGS="" so that it runs on other processors.
- Windows: Visual Studio, Meson for PostgreSQL, nmake with Makefile.win for pgvector. Not MinGW.
- Port the relocatable recipe and the macOS library-path fix from pixeltable-pgserver, with a row in docs/carve-manifest.md and a line in NOTICE.
- Keep postgres, initdb, pg_ctl, pg_dump, pg_restore and psql, their libraries and share files; strip the rest. About 27 MB unpacked on Linux.
- Artefacts are published on a GitHub Release and fetched by scripts/fetch-desktop-postgres.mjs, which holds the version and one SHA-256 a system, as scripts/fetch-epubcheck.sh does for its tool.
Stay on 18. The report found version 19 slow with the queue's backend.

THE CLUSTER, scripts/local/postgres.ts.
- Data folder: %LOCALAPPDATA%\Inkquisitor\pg\18\data; ~/Library/Application Support/Inkquisitor/pg/18/data; $XDG_DATA_HOME/inkquisitor/pg/18/data. Refuse, in words, a folder inside OneDrive, Dropbox or iCloud, on a network share, or inside a git work tree (DATA_FOLDER_SYNCED, DATA_FOLDER_REMOTE, DATA_FOLDER_IN_REPOSITORY). On macOS exclude it from Time Machine: a copy of a running cluster is no backup.
- initdb --encoding=UTF8 --locale-provider=builtin --locale=C.UTF-8 --auth=scram-sha-256 --username=inkquisitor_admin --pwfile=<file>, the file deleted at once. A plain C locale breaks accented and Cyrillic search.
- Reach it by a socket in a short private folder on macOS and Linux (a socket path over 103 bytes fails) and by 127.0.0.1 on a random free port on Windows. Passwords are random; from source they sit in a 0600 file under .inkquisitor-local/, git-ignored; 11.4 moves them to the keychain.
- Always start through pg_ctl: postgres.exe refuses to run as an administrator, and pg_ctl drops those rights. Stop with `pg_ctl stop -m fast`. After a kill, the first start within a second is refused by the old lock file: try again for up to POSTGRES_START_RETRY_MS (10,000). Never delete postmaster.pid while its process lives. A server already running on our folder is ours only if its pid file names our folder; otherwise stop with DATABASE_FOLDER_IN_USE.

ROLES. The superuser, inkquisitor_admin, is used at first start and to update the extension, never by the app. It makes: app_user (NOLOGIN); inkquisitor_owner, not a superuser, with BYPASSRLS, which owns the database and the schema `bullmq` and is given app_user; a placeholder role `postgres` that cannot log in, as prisma/init-roles.sh makes, so the superuser must not take that name; the extension `vector`; and the grants prisma/init-roles.sh gives. A plain owner without BYPASSRLS fails: the counting functions refuse it. The test cluster alone also grants SET ON PARAMETER session_replication_role to the owner: the suite needs it, the product does not. No PgBouncer.

MIGRATIONS, scripts/local/migrate.ts, about forty lines, in place of the Prisma command line.
- Reads prisma/migrations/*/migration.sql in name order; takes advisory lock 72707369; runs each file and writes its _prisma_migrations row (SHA-256 of the file) in one transaction.
- A row the app does not know: DATABASE_IS_NEWER, and the app stops with words that say to update. An applied file whose hash differs: CHECKSUM_CHANGED.
- A test refuses a migration that holds BEGIN, CONCURRENTLY or VACUUM until the runner has a rule for it.

THE SUPERVISOR, scripts/local/supervisor.ts, plain Node, no Electron.
- Order: one lock a data folder; PostgreSQL; migrations; web server; worker; then the tool host (13.2, scripts/tool-host.ts), but only where the tools are offered (toolsOffered in src/lib/game/tools-offered.ts), since it refuses to start anywhere else. Stop in reverse. The exporter refuses to start in production without bubblewrap, EPUBCheck and a browser, so no child runs it before 11.7; an export that needs it says so in words. Each step has a deadline and a name, and events (STARTING, READY, FAILED with a code) that a caller shows.
- Each child is stock Node running dist/local-child.mjs <role>. It gets its settings as one JSON line on stdin, sets process.env, and only then imports the bundle, so that src/env.ts reads them. No secret is ever in an argument or an inherited variable: the supervisor builds each child's environment from a list. It takes the edition's variable from scripts/local-environment.ts: 10.3's guard (tests/guards/edition-single-reading.test.ts) lets no other script spell it. When stdin ends, the child runs the shutdown its SIGTERM handler runs. Windows has no SIGTERM, so this is the only clean stop. Bundle it in scripts/build-worker.mjs; tests/unit/platform/worker-bundle-imports.test.ts covers each bundle.
- A second channel (Node's ipc) carries messages defined in scripts/local/messages.ts; 11.2 and 11.4 add theirs.
- A child that dies is started again after 1, 4 and 15 seconds, then the supervisor stops trying and reports CHILD_KEEPS_FAILING with the last 80 log lines, redacted through src/lib/observability/redaction.ts. PostgreSQL's own last lines are added to a database failure.

THE SERVERS STAY ON 16. Do not touch deploy/postgres/Dockerfile, docker-compose.yml or the Test job: that Dockerfile makes the image production runs and postgres-image.yml rebuilds each week, so moving it here would end production's security rebuilds and test a version it does not run. The suite on 18 runs in postgres-desktop.yml and in Local. D73 gives the servers' move a day of its own.

LEFT FOR LATER: the queue (11.2), the listener and the owner (11.3), the keychain (11.4), backups and a major upgrade (11.6). 11.6 must exist before anyone outside writes in a build.

TESTS, each failing when the behaviour regresses:
- the runner's schema equals the Prisma command line's by pg_dump --schema-only, over every migration;
- a changed file is CHECKSUM_CHANGED; an unknown applied row is DATABASE_IS_NEWER, and nothing is written;
- the app's connection is not a superuser, and row-level security still hides another workspace from app_user;
- search finds accented and Cyrillic words in the new cluster;
- the database killed with SIGKILL starts again by itself and holds the last committed row;
- a pid file of another live process is never deleted;
- a data folder with a space and non-Latin letters works; a synced folder, and one inside a git work tree, are refused by their codes;
- no child's argument list or environment holds a password;
- closing the supervisor leaves no process and no socket;
- a worker told to stop by the end of stdin finishes as it does on SIGTERM.
```

### 11.2 The queue in PostgreSQL, no Redis, and catching up (D73)

*Needs: 11.1 · Reads: postgres18-bullmq-proof, local-jobs-services.*

```text
Run every job from PostgreSQL in the local edition, with no Redis anywhere, and run the nightly work of a computer that is asleep at night. The online edition keeps Redis and changes in one way only: an unchanged schedule is not registered again.

THE BACKEND. BullMQ has a PostgreSQL backend of its own (createPostgresBackend, given as the last argument of Queue and Worker). Hold bullmq at one exact version in package.json (it is ^6.7.7 today) and make pg 8.23.1 a direct dependency; both move the lock's held tables in scripts/check-lock.js.
- src/lib/queue-db.ts makes the pools: one a worker, max 3, search_path bullmq. A pool of ours lends one connection to LISTEN for good, so a pool of one stalls in silence: refuse fewer than two connections (QUEUE_POOL_TOO_SMALL).
- THE RETRY WRAPPER. BullMQ's own SQL deadlocks under load and then fails the job. Wrap pool.query: on 40P01 or 40001 wait a few milliseconds and send the same statement again, at most QUEUE_RETRY_MAX (5) times, counted in the log. This is safe only while each BullMQ action is one statement: a test reads the installed package's version and fails when it moves, until someone has read its SQL again.
- src/app-layer/jobs/backend.ts answers which backend the edition uses. queue.ts, worker.ts, register-schedules.ts, scripts/worker.ts and scripts/exporter.ts ask it and stop taking a Redis client by type. The workers' onCompleted hooks write the heartbeat to Redis: give the local edition its own. Make queue objects only after the database has answered, and make them again after a failed start: BullMQ keeps a failed connection for good.
- The supervisor runs BullMQ's own schema step after our migrations, into the schema `bullmq`. Keep-counts stay above zero.
- Deduplication, delays, custom ids, removal and every name in ALL_QUEUE_NAMES (five today, the tool host's among them) behave as before. The tool host (scripts/tool-host.ts) asks backend.ts too.
If the backend fails its proof on Windows or macOS, stop and report. The fallback is pg-boss, which needs UUID ids: that is a decision, not a quick swap.

NO REDIS IN THE LOCAL EDITION. Through capabilities().sharedStore (10.3): the REDIS_URL rule goes from each place it stands, which is src/lib/startup-checks.ts (both editionConfigProblems, asked whatever NODE_ENV says, and productionConfigProblems), src/env-schema.ts (which repeats it), resolveRedisUrl in src/lib/redis.ts (which throws without it in the local edition) and scripts/local-environment.ts (which sets it); src/lib/health/readiness.ts drops the check and src/lib/observability/shutdown.ts closes nothing. The sign-up and prose budgets, presence and the switch lock already use memory since 10.3: keep its tests. No `heartbeat` job: health is the time of the last completed job plus a live child. The two healthcheck scripts stay the server's.

SCHEDULES. registerSchedules calls upsertJobScheduler at each start, and that deletes an overdue job. Leave a schedule alone when its pattern, zone and template are the ones already stored.
- A table, JobScheduleState (a global model, THE NEW-TABLE CHECKLIST as far as it applies): schedule name, definition hash, last due time, last finished run, last outcome code. Written by the worker as each scheduled run settles.
- Not registered locally: heartbeat, lifecycle-email-dispatch. fact-layer-dispatch runs every ten minutes, and at once when a save commits: nudge it from the usecases that write a bible version, after the commit, never failing the save.

CATCHING UP, src/app-layer/jobs/catch-up.ts, a pure dueCatchUps(schedules, state, now) and a runner.
- At start, and one minute after the computer wakes (CATCH_UP_SETTLE_MS, 60,000), ask of each schedule: did your last run come before your last due time? Run an overdue one once, however many nights were missed. Do not use cronMatchesNow for this.
- The continuity check, then the draft reading, in that order, as one chain: they share one spending share.
- THE NIGHT'S KEY. continuityNightKey gives the UTC date twelve hours back. A catch-up after noon UTC would therefore spend the coming night's one run. Pass the missed night's key to both dispatchers. Their deps already take nightKey, but the job cannot carry one: both payloads in src/app-layer/jobs/types.ts are empty. Add an optional `nightKey` to each, checked as a date, and hand it on in executor-registry.ts.
- Paid work waits until the computer has been idle for CATCH_UP_IDLE_SECONDS (300), is on power, and no engine or build of ours is running. The limits are ours to tune; say so in the constant's comment. The two dispatchers and fact-backfill count as paid; the daily clean-ups do not.
- Never wake the computer, and register nothing with the system's own scheduler.

SLEEP. The shell sends SUSPENDING, RESUMED and POWER over the supervisor's channel. On SUSPENDING, abortRunningJobs() (src/app-layer/jobs/shutdown-signal.ts) and mark what was running resumable. That signal is made once a process and stays aborted, so every long job after a wake would end ABORTED: add rearmJobShutdownSignal() there and call it on RESUMED, once the aborted runs have settled. On RESUMED, before any stale sweep, renew or release this process's own claims: the stale bounds are 5 minutes for an interview round and a reconcile run, 20 for a stress test, 30 for ingestion, research, extraction and an export, 6 hours for the nightly runs, and BullMQ's lock is 30 seconds with one stall allowed. A closed lid must not read as a dead worker, and two sleeps in one job must not fail it.

ALSO. removeWorkspaceJobs skips a job that has just started instead of throwing. Where a page says "after 30 days", the local edition adds "the next time the app runs".

LEFT FOR LATER: a "Check my book now" button. One run a book a night is a unique key, so it needs a kind of run of its own under the same share: ask the owner. The shell's side of sleep and power is 11.5; until then the messages are sent by tests. The tool host's queue is 13.2's.

TESTS, each failing when the behaviour regresses:
- the job suites pass on both backends: prose-checks, long-jobs, worker-heartbeat and enqueue-fail-fast read the backend's own store, not Redis;
- a forced deadlock on an add and on a completion is retried, and the job runs once;
- a pool of one connection is refused by name;
- with no REDIS_URL the local web server and worker start, /api/readyz is 200, and an open-socket check finds none to 6379;
- registering the same schedule twice keeps an overdue run; changing its pattern replaces it;
- three missed nights give one continuity run and one draft reading, in that order, under the missed night's key, and the coming night's own run still happens;
- paid catch-up does not start on battery or while the author types, and a clean-up does;
- a run suspended twice resumes and finishes once, its claim is not swept as stale, and a long job queued after the wake is not ABORTED;
- a save's extraction starts without waiting for the ten-minute tick;
- the online edition with Redis passes every job test unchanged.
```

### 11.3 The local owner, and a door only our window can open (D70)

*Needs: 10.2, 10.3 · Reads: local-auth-saas, desktop-transport-spike, and 10.2's result file.*

```text
Put a listener in front of Next.js that refuses every request but our own window's, and sign in the one local owner with no password. If D70 is still open, ask first. Read docs/game/research/shell-spike-results.md: where it disagrees with this text, it wins.

THE LISTENER, scripts/local/web-server.ts, run as the supervisor's `web` child. It replaces `next start` in the local edition.
- It loads Next with hostname `localhost` and an unused http.Server that takes Next's upgrade listener, and listens on { host: '127.0.0.1', port, exclusive: true }. Never give Next a literal address: its proxy rewrites then answer 404. Every upgrade is destroyed.
- ONE FIXED PORT, LOCAL_PORT, the number 10.2 chose. Browser storage belongs to an origin, so a port that moves loses the draft buffer. When it is taken, stop with PORT_IN_USE and say which port, and that closing the other program or restarting helps. Never choose another.
- Before Next sees a request, in this order: the Host header equals `localhost:<port>` exactly (14.H added a looser check behind it, `isForeignHost` / `HOST_REFUSED` in `withApiErrorHandling`, capability `ownHostOnly`, which allows any loopback name at the port: tighten it to this, or keep it as the line behind this one); the header X-Inkq-Launch equals the launch secret (compare SHA-256 digests with timingSafeEqual). Otherwise 403 `forbidden`, `connection: close`, the body unread. Then remove the header from req.headers and from req.rawHeaders, so that no handler, log or error report can hold it.
- The secret is 32 random bytes, made by the supervisor at each launch, held in memory, sent to the child on stdin, never written, logged or put in a URL. A restarted server gets a new one.
- Refused at the listener in the local edition, 404 with no body: /api/stripe/webhook, /api/share, /api/email/unsubscribe, and the pages /share, /unsubscribe, /invite, /signup. Match the path as Next would route it (parsed, decoded once, dot segments and doubled slashes resolved), and refuse one that does not parse. This list only shortens the surface: the usecases' own refusals (11.6) are the authority. The rest of the public list (tests/helpers/api-routes.ts) stays and is behind the same secret.
- The checks run for static files and the upload routes too: they sit above the proxy, which skips both.
src/lib/security/same-origin.ts is unchanged and is the second line.

THE OWNER. NextAuth gains a credentials provider, `local-owner`, registered only when capabilities().signIn is LOCAL_OWNER.
- authorize takes a TICKET: 32 random bytes the supervisor gives the server on stdin and the window in the fragment of its first address, http://localhost:<port>/local#t=…. The page posts it. The server keeps only its hash, accepts it once, within LOCAL_TICKET_TTL_MS (60,000), and forgets it. The window may ask the supervisor for another; no route can.
- FIRST RUN: with no user in the database, the page asks for a display name and nothing else, then calls provisionAccountWithWorkspace (src/app-layer/usecases/sign-up.ts) with the address owner@local.invalid, method `local-owner` and no provider link. One transaction, one owner; a second attempt finds the first (an advisory lock, not a check). The workspace's name is asked for on the same page and may be left as offered.
- It must pass four places that know the providers by name: the provider list in src/auth.ts, the signIn callback, resolveSignInUserId, and the type SignUpMethod. The session is an ordinary UserSession with an ordinary cookie, so revocation, claims and the audit trail work as they do online. The audit rows of provisioning and signing in are written as today.
- With a live session, /local goes to `/`, and `/` to the workspace. There is no sign-out in the local edition's menu: closing the app is enough. The computer's own login is the boundary, and the first-run page says so in one sentence.
- Workspaces, memberships, row-level security, book scope, encryption and the audit chain stay exactly as they are.
Start-up: the local edition refuses to start without a launch secret (LAUNCH_SECRET_MISSING) or bound to anything but 127.0.0.1; the online edition refuses to start if either is given.

OTHER PROGRAMS. A bridge or tool never gets the launch secret or a session: from Phase 13 each has a listener and a secret of its own. Say so in the module's header.

COOKIES are shared by every port on localhost, so another local server could read ours if a browser held them. Only our own window does. Do not open the app in a browser, and offer no such command.

WHAT THIS DOES NOT STOP. A program running as the same user can read the app's memory and files. Write that plainly in docs/user/your-data.md and in the module header; do not claim more.

THE PAGE /local follows THE NEW-PAGE CHECKLIST. Online it is a 404.

LEFT FOR LATER: the header is added by the shell (11.5); until then by the tests and by `npm run local`, which opens nothing by itself. The keys move to the keychain in 11.4.

TESTS (tests/local/, a real listener on a real port), each failing when the behaviour regresses:
- a wrong Host is 403 on a page, an API GET, an upload route and a static file; a missing or wrong secret is 403 on the same four;
- `localhost:<port>.evil.test`, `127.0.0.1:<port>`, an upper-case Host and two Host headers are each refused;
- the secret reaches no handler (a test route sees neither header), no log line and no error report, as tests/integration/privacy-sinks.test.ts plants it;
- a ticket works once; used twice, or after its minute, it signs nobody in;
- two first runs at the same moment make one user and one workspace;
- the online edition does not register `local-owner`, answers 404 at /local, and refuses to start with a launch secret;
- the local edition refuses a bind to 0.0.0.0, and the test sign-in outside its lane;
- /api/share is 404 however it is spelt: encoded, with a doubled slash, with a dot segment;
- the port taken: PORT_IN_USE, and no request was sent to the other program;
- an interview streams through the listener, and closing the connection ends the call ABORTED;
- a 20 MB upload passes; a body of a refused request is never read;
- tests/unit/auth/social-sign-in.test.ts and auth-config.test.ts pass unchanged online.
```

### 11.4 Keys: the keychain, a recovery code, the author's model key (D71)

*Needs: 11.3, 10.4 · Reads: local-auth-saas, model-layer, desktop-shell.*

```text
Keep the local edition's secrets in the system's keychain, give the author one code that can bring them back, and let them bring a model key. If 11.5 has not created desktop/ yet, this subphase creates its package.json, lock and tsconfig, with only the key store in it, and the pages are tested over a stand-in for the preload's functions.

THE SECRETS, made once at first run: DATA_ENCRYPTION_KEY, AUTH_SECRET, the database passwords. 11.1's file under .inkquisitor-local/ stays for running from source; a packaged build refuses to read it.
- desktop/src/key-store.ts keeps one file, secrets.json, in the app's settings folder: each value encrypted by Electron's ASYNCHRONOUS safeStorage calls (encryptStringAsync, decryptStringAsync; the synchronous ones are going away). When a read says shouldReEncrypt, write it again. Written to a temporary name, flushed, renamed.
- A VALUE THAT CANNOT BE READ IS NOT A MISSING VALUE. Stop with KEYCHAIN_UNREADABLE, say what happened, and offer Try again and Use my recovery code. Never make a new key over an old one: that would leave every book unreadable. A new set is made only when there is no secrets.json and no data folder.
- LINUX: the backend may be plain text. Ask getSelectedStorageBackend(): `basic_text` or `unknown` is refused (KEYCHAIN_NOT_SAFE), with the choice of a passphrase the author types at each start (scrypt, at least 12 characters, passphraseRefusal in src/lib/export/passphrase.ts). isAsyncEncryptionAvailable() alone does not answer this.
- WINDOWS: any program of the same user can ask Windows to decrypt. Say so in the help guide.
- They reach a child on stdin only (11.1). Nothing else on the machine sees them: not an argument, not a variable of a tool we start, not a log.

THE RECOVERY CODE (Q26, default yes). 26 characters of a 32-character alphabet without look-alikes, shown in groups, from 130 random bits. A key is derived from it by HKDF-SHA-256 with a random salt, and wraps the three secrets with AES-256-GCM into recovery.json, which each backup carries (11.6). The code itself is stored nowhere.
- First run shows it once, with Copy and Save as a file, and asks for its last group before going on. "Not now" is allowed and keeps a notice on the Books page until it is done.
- Settings can make a NEW code after the author confirms; the old one then opens older backups only, and the page says so.
- Typing it wrong is RECOVERY_CODE_WRONG and tells nothing else.

THE MODEL KEY. Entered in Settings → Model. The window hands it to the shell through one preload function, never through an HTTP route, and the shell answers with a state, never the key: NOT_SET, SAVED with the last four characters, REFUSED_BY_PROVIDER, WORKED with a date. From source, `npm run local -- --set-model-key` reads it from the terminal without echo.
- src/lib/ai/credential-source.ts is the one place a key comes from. Online: the environment, as today. Local: `present` or `absent` is pushed to each child when it changes; the key itself is asked for over the supervisor's channel for each call, used for that client and dropped. providerForRun (10.4) is asynchronous for this.
- About twenty modules ask aiUnavailableReason (src/lib/ai/config.ts). Change what it reads, not them: in the local edition CREDENTIAL_NOT_CONFIGURED means "no key yet", and every page that shows it links to Settings → Model.
- Setting, replacing and removing it takes effect with no restart. A call already sent finishes.
- There is no "test this key" button that spends money. The state stays "saved, not used yet" until a real call answers.
- It is never exported, backed up, logged, audited, queued, or shown again. Add it to tests/integration/privacy-sinks.test.ts. A signed-in subscription of the provider is not a key: offer no such login.

RETENTION. RETENTION_MODES in src/lib/ai/config.ts gains `user-key`: the only mode in the local edition, set by the edition and not by a variable, and refused online. zdrConfirmed is false under it. src/lib/legal/retention.ts gains the statement USER_KEY. The Model page and the first interview show it: "What you send to the model goes to the provider under your own account and your own terms with them." The final words are counsel's (Q6); until they have signed, the string is marked as a draft in docs/launch-reviews/game-review.md and 11.8 will not release.

THE CEILING. Settings → Model also sets the month's limit in dollars, stored as BillingAccount.aiCeilingMicroUsd, which the ledger already reads for a self-hosted workspace; with none stored, AI_MONTHLY_CEILING_USD_DEFAULT stands. app_user may only read that table, so write it outside row-level security under a closed reason of its own, `local-ceiling`, in the local edition only. It needs `workspace.manage`, names `baseCeiling` so that two windows cannot overwrite each other, and is audited AI_CEILING_SET with both numbers. The guard of 100 model calls a minute stays.

LEFT FOR LATER: a second provider and its key (19.4); a paid service's key (19.2) and the signing key for marks (19.3) use the same store under names of their own.

BY HAND, once 11.5 has a package: after a newer build installed over it, a password change and a restart, on Windows and macOS, the app still opens its books. An unsigned macOS build asks for the keychain again after every update; note it, and repeat with the signed one in 11.8.

TESTS, each failing when the behaviour regresses:
- a secrets.json that does not decrypt stops the start, and the file and the data folder are byte-equal afterwards;
- a folder with data and no secrets.json stops and asks for the code; it makes nothing;
- the code brings back the three secrets, and a book opens; one wrong character does not;
- `basic_text` is refused; a passphrase of 11 characters is refused;
- the model key appears in no response, log, audit row, job payload, backup or export, and in no child's environment;
- with no key an interview answers CREDENTIAL_NOT_CONFIGURED and offers the page; after setting it, the next call works in the web server and in the worker with no restart;
- removing it stops the next call in both;
- `user-key` refuses to start online; a zero-retention claim is never rendered under it;
- a ceiling of 0 stops every call; two edits from one base give one refusal.
```

### 11.5 The shell: window, rules, packages (D72)

*Needs: 11.2 (the packed app has no Redis), 11.3, 11.4 (it refuses the key file from source) · Two pull requests: the shell; then the bundle, the packages and the workflow · Reads: desktop-shell, desktop-transport-spike, local-first-apps, test-ci-gates.*

```text
Build the desktop application: an Electron window, its security rules, and unsigned packages for Windows and macOS that install, start, write and quit in CI. Signing and updates are 11.8.

THE PACKAGE, desktop/, its own package.json, lock, tsconfig and tests; versions exact. Electron's newest stable major on the day (it leaves support in months, so an upgrade at least every four months is a standing task); electron-builder 26; @electron/fuses through it. The electron package fetches its program without an install script: CI fetches it in a named, cached step.
- In desktop/src/: main.ts, supervisor-host.ts (runs scripts/local/supervisor.ts with bundled stock Node 24 for the children), launch-header.ts, navigation.ts, permissions.ts, open-external.ts, preload.ts, key-store.ts (11.4), power.ts, diagnostics.ts, quit.ts, splash/.
- Ports, each with a row in docs/carve-manifest.md and a line in NOTICE: Presenton's child-server handling, Goose's start-up diagnostics, Invoke's one quit function (add a time limit), AFFiNE's navigation and external-link rules from its MIT part only. Take no code that sets sandbox to false or runs Electron as Node.

THE WINDOW.
- sandbox, contextIsolation and web security on; nodeIntegration off; one persistent partition. The preload exposes `inkquisitor`, a frozen object with only: model key functions (11.4), backup functions (11.6), openLogFolder, version, chooseToolFile. Later subphases add one each, and move the test of the exact list: chooseAssetFiles (14.6), chooseStudyFolder (17.5), chooseStudyFiles (17.6), giveMayaToken (18.1). A chosen file or folder goes on to the server or the tool host as a one-use handle; the page never gets a path. A handle is tied to the person it was issued for, and another person's is refused as an unknown one; it is good for ten minutes, once (owner, 2026-12-30; 14.6 built its rules, `src/lib/game/asset/intake/file-handle.ts`, without the tie, which this subphase adds). Each main-process handler checks that the sender is the main frame of our own origin.
- chooseToolFile is the dialog behind 13.4's "Choose it myself". The shell tells the server which path a handle stands for, over the second channel of 11.1. The page posts the handle to POST /api/w/<slug>/tools, where chooseTool (src/app-layer/usecases/tools.ts) takes one in place of the path, once, and makes every check it makes of a typed one. The typed path stays beside it. A used or unknown handle is refused.
- app.commandLine host-resolver-rules `MAP localhost 127.0.0.1`.
- launch-header.ts is the only module that uses webRequest.onBeforeSendHeaders: Electron keeps only the last listener. It adds X-Inkq-Launch to our exact origin and to nothing else, and takes it off again if a redirect leaves it. Order: header hook, server READY, window.
- When the server child dies, cancel every request to our origin at once, and let none through until a new server has said READY with a new secret. Another program may take the port meanwhile.
- will-navigate and will-redirect refuse any other origin; setWindowOpenHandler refuses all; http, https and mailto links go to the system's browser after a check of the scheme; everything else is refused. Every permission request is refused except clipboard write.
- One instance: a second start brings the first window forward. A link that opens the app, if one is ever added, carries an id and nothing else.
- Fuses: runAsNode, nodeOptions and nodeCliInspect off; onlyLoadAppFromAsar and embeddedAsarIntegrityValidation on; cookieEncryption on (it cannot be turned off later without signing people out).

WHAT THE CHILDREN ARE TOLD. NODE_ENV=production, INKQUISITOR_EDITION=local, INKQUISITOR_PACKAGED=1, TRUSTED_PROXY_HOPS=0, both addresses on http://localhost:<LOCAL_PORT>, AV_SCAN_MODE=disabled, EMAILS=off, FILE_STORAGE_ROOT in the data folder, and Node's --dns-result-order=ipv4first. 10.3's guard reads every tree, so neither desktop/ nor scripts/local/ may spell the edition's variables: take them from a function added to src/lib/edition.ts, which desktop/ may import. The list is closed: INKQUISITOR_LOCAL_TEST_LANE, AI_MODEL_STUB, AUTH_TEST_SIGN_IN, PATTERNS and every other name found in the user's own environment are never passed on.

STARTING AND STOPPING. The server took 9 to 14 seconds in the spike, so a splash window comes at once and names the step in words. A failure shows the supervisor's sentence, Try again and Open log folder. Quitting saves the window's text, stops the children in reverse, and gives up after QUIT_LIMIT_MS (20,000), ending only processes we started, by id. A tool the author opened (Blender, an engine) is never ended. power.ts sends SUSPENDING, RESUMED and POWER to 11.2.
- From 11.7 the exporter starts on the first export and stops after ten idle minutes: it holds about 175 MB.
- A download (will-download) goes to the system's save dialog, from our own origin only, and is never opened by the app.
- Two memory targets, measured in CI and written in the pull request: writing only, and everything on. The report's aim is 900 MB for the second; the spike measured about 1,230.

THE BUNDLE. next.config.mjs sets output: 'standalone' only when INKQUISITOR_BUILD_STANDALONE=1. scripts/build-desktop.mjs packs the folder outside the asar, and keeps the process's working directory there, since fonts, packs, parse workers and canvas assets are read from process.cwd(). Tracing misses these; copy each by name: .next/static, public, @tldraw/assets, scripts/{pdf,docx}-text-worker.mjs with unpdf and mammoth, fonts, assets/fonts, dist/ with its external packages, prisma/migrations, and the JSON and Markdown data under src/ (packs, evaluation records, templates). Leave out @next/swc-*. Native parts are one a system: never copy one from another runner.
- scripts/check-desktop-bundle.mjs fails on a missing named file, on any .env file (standalone copies them), on a symlink or junction, on a source map with a local path, and on a size past desktop/size-budget.json. The spike's folder was 726 MB: record what each cut saves. The Windows installer format stops near 2 GB; stay well under 1 GB.

PRIVACY. No telemetry and no crash upload. "Save a support file" writes one file the author sees first: versions, the last 20 starts, 80 log lines, redacted, no path below the home folder and no book data.

THE WORKFLOW, .github/workflows/desktop.yml, name Desktop: windows-latest x64 and macos-latest arm64; typecheck, unit tests, package, install, start, a smoke walk (first run, a book, an element, a scene, quit, start, all still there), no process left, uninstall leaves the data folder. Unsigned, no secrets, contents: read, not required. Playwright's Electron driver needs a fuse the shipped app turns off, so the walk runs on a test build and the hardened build gets start-and-quit. It has its own workflow test, and takes over the checks of windows-checkout.yml (10.1), which is deleted.
Linux is a beta (.deb, AppImage), built, not walked. No Intel Mac.

THE TOOL HOST (13.2): build it with BUILD_TOOL_HOST=1, which also makes dist/asset-check-worker.mjs (14.1), and pack both with every folder that stands under bridges/ (bridges/blender today; the others come with their phases), each with its licence and its source. It and its pages stay behind TOOLS_RELEASED.

THE SECURITY CHECKS (THE SECURITY CHECKS COVER WHAT WE ADD). The required `Security` job audits `desktop/package-lock.json` as well as the root's, at moderate and above. Electron stands among the development packages and still ships inside the application, so this audit does NOT leave development packages out. CodeQL reads `desktop/` already.

LEFT FOR LATER: backups and hosted screens (11.6), local embeddings (11.7), signing, updates and stores (11.8).

BY HAND: on Windows 11 and an Apple silicon Mac, the window at 100 % and 200 % scale, a second screen, the draft buffer after a kill, the story map, downloading the bible PDF, and the system's dark mode.

TESTS, each failing when the behaviour regresses:
- the header goes to our origin only: not to another port, not to 127.0.0.1, not after a cross-site redirect;
- with the server killed and another program on the port, that program receives no request with the secret;
- window.open, a file: link, a custom scheme and a navigation to another origin are refused, and an https link opens outside;
- the preload object has exactly its listed functions, and a call from a frame of another origin is refused;
- a used or unknown handle is refused by the tools route, and a program chosen by handle inside a linked project is refused as a typed one is;
- the shipped build's fuses read as listed; a test-lane or stub variable set in the user's environment reaches no child;
- the bundle check fails on a planted .env, a planted symlink and a deleted pack;
- quitting in the middle of a stream ends the call ABORTED and leaves no process;
- a second start opens no second database;
- the support file holds no word of a planted book, no key and no home path;
- nothing in src/ imports desktop/ or electron.
```

### 11.6 Backups that restore, and a product that fits one person (D69, D73)

*Needs: 11.1, 11.5 · Reads: local-data-layer, local-auth-saas.*

```text
Make backups the author can restore on another computer, refuse a database newer than the app, and take away the screens that belong to a hosted service. No one outside may write in a build before this exists.

THE BACKUP, scripts/local/backup.ts, run by the supervisor.
- When: after each day of use (at quit, or at the next start if the app was killed), before every migration, before every update, and on "Back up now". Never while a restore runs.
- What: pg_dump -Fc from one snapshot, leaving out BACKUP_EXCLUDED, a reviewed list of two parts; the stored files (FILE_STORAGE_ROOT); and a manifest: format 1, app version, newest migration, PostgreSQL major, row counts a table, each file's SHA-256.
- BACKUP_EXCLUDED. In the database: the schema `bullmq`, since a restored book must not run old jobs, and the data of 17.1's evidence tables. In the storage folder, which is the tool host's app data too (13.2): `evidence/` (17), and under `projects/<id>/` the folders `checkpoints/` (up to 20 GB a project), `jobs/`, `work/`, `builds/`, `previews/` (14.5) and `blobs/staging/` (half-made copies, which the tool host empties as it starts). The rest of the asset store `projects/<id>/blobs/` stays IN: those files may exist nowhere else. Out too is what belongs to this computer alone: `tool-host/` (its lock), `scratch/` and `git-marks/` (13.3). The counts leave out what the dump leaves out, and a restored checkpoint row reads PRUNED. Settings says that old undo copies are not backed up. A later subphase that makes a folder there adds it to this list or says why not.
- How: one file, inkquisitor-<date>-<time>.inkbackup, encrypted in chunks with AES-256-GCM under a key of its own, which is wrapped under a subkey of DATA_ENCRYPTION_KEY. recovery.json (11.4) travels unencrypted at the head of the file, so the recovery code alone gives that key back. An author who answered "Not now" (11.4) has no recovery.json yet: such a backup opens on this machine only, and the page and the file's own manifest say so, every time, until the code is confirmed. Chunks carry their number and a last-chunk mark, so a cut or reordered file is refused.
- Write to a temporary name, flush, rename, then read it back: open it, check each hash, run pg_restore --list. Only then does it count (BACKUP_VERIFIED). A failure keeps the older ones, and the app says so until one succeeds.
- Kept: 7 daily, 4 weekly, and the last 3 made before a migration. A backup is deleted only after a newer one is verified. Below 2 GB free, or when the disk fills, stop, delete nothing, say BACKUP_NO_SPACE.
- A second folder the author chooses, copied after verification. A finished backup is safe in a synced folder; the live database is not.

RESTORING, scripts/local/restore.ts, from Settings, and from the first-run page on a new computer.
- Choose a file; the app reads the manifest and shows date, app version and counts. On a new computer it asks for the recovery code.
- A backup from a newer app: BACKUP_IS_NEWER. An older one is restored, then migrated.
- Restore into a NEW database beside the live one: app_user and the owner first, then pg_restore --exit-on-error, then migrations, then the checks scripts/restore-verify.ts makes (counts, policies, the audit chain, a decryption). Only then switch. The database that was live is kept 30 days under another name. Any failure leaves the live one untouched and names the step.
- A restore keeps the `git-marks/` folder that is on the disk: its notes are the only way to find our marks in the author's repositories and take them away.
- The restored machine makes its own database passwords and session secret, and keeps DATA_ENCRYPTION_KEY.

THE STAMP. An app older than its database refuses to start (DATABASE_IS_NEWER, 11.1) and says which version is needed. An update backs up first; if the migration fails, the app restores that backup by itself and says so.
A MAJOR VERSION of PostgreSQL later: the release that moves must carry the OLD server too, dump with the new pg_dump, restore, verify, switch. Write this in docs/deployment.md beside the servers' own steps. No code now.

SETTINGS → BACKUPS, a page of the local edition only (404 online), under THE NEW-PAGE CHECKLIST: the last verified backup with its date, the second folder, Back up now, Restore, whether the recovery code was confirmed. It speaks to the shell through the preload, not through a route. Never "Backed up" without a verified file: with none it reads "No backup yet" (rule 6).

HOSTED SCREENS. Each asks capabilities() (10.3), on the server first; the page is only the second line.
| Off in the local edition | How |
|---|---|
| Billing, checkout, portal | no Stripe key already reads as SELFHOSTED with every plan feature; hide the pages and the payment notice |
| Invitations, collaborators, share links, presence, editor questions | their usecases refuse 403 NOT_IN_THIS_EDITION, a reason of its own, never PLAN_FEATURE_REQUIRED |
| Sessions, email settings, lifecycle and account email, unsubscribe | hidden; EMAILS=off |
| Operations and prose review | a 404, as for any other workspace online |
| /privacy, /terms, /sub-processors, /ai-use | replaced by one local page that says what stays here, what is sent to the model, and where the files are |
| The landing and sign-in pages | `/` goes to the workspace |
| Virus scan | AV_SCAN_MODE=disabled. No text may say a file was scanned |
| Deleting the workspace | stays; the row goes when the app next runs after 30 days |
Kept: comments (the author's own notes; ask the owner if they should go), notifications, the materials, the AI-use record and the rate limits. The full workspace export stays and says it is not a backup: nothing imports it.
The plain-text folder of a project is off until the author asks for it (Q26; 13.2 builds it).

HELP. docs/user/how-to/ gets one guide for backups, restore and the recovery code, and one for what the desktop app sends and does not send. Every existing guide that speaks of signing in or inviting says it is the online edition's.

LEFT FOR LATER: importing a workspace export; moving a hosted workspace to the desktop (ask the owner); updates themselves (11.8).

TESTS, each failing when the behaviour regresses:
- back up, delete the data folder and the keychain file, restore with the code alone: every count, text and audit chain equal, and a session can start;
- a backup with one byte changed, a chunk dropped or two swapped is refused, and the live database is untouched;
- killed in the middle of a backup, and of a restore: the last verified backup and the live database both stand;
- a backup made before the code was confirmed is labelled "this computer only", and one made after it is not;
- a full disk while writing gives BACKUP_NO_SPACE and deletes nothing;
- the oldest of seven dailies goes only after the eighth is verified;
- a restored database holds no old queue job;
- a migration made to fail puts the old state back;
- an app with one migration fewer refuses the database and writes nothing;
- each refused usecase answers NOT_IN_THIS_EDITION locally and works online;
- every link in the local edition's menus leads to a page that is not a 404;
- a backup of a storage folder holding a checkpoint, a job folder, a build, an evidence file, a half-made copy, a note of a Git mark and an asset blob carries the blob and none of the others, and a restore leaves the note on the disk where it was;
- no page of the local edition says "scanned", "zero retention" or a plan's name.
```

### 11.7 Embeddings on the machine, and exports without bubblewrap (D73)

*Needs: 11.2, 11.5 · Reads: local-jobs-services, desktop-transport-spike.*

```text
Give the local edition vectors without a server, and every export kind on Windows and macOS, where bubblewrap does not exist. The online edition's embedding service and its sandbox do not change.

FIRST, THE MODEL FILE'S PAPERS. The report found no LICENSE file in the model's repository, only a licence named on its card, and the parts list of 11.8 stops on a part with no text. Record where the int8 file came from, who made it and which licence text goes with it. If that cannot be shown, make our own int8 file from the licensed original and pin its hash.

EMBEDDINGS, src/lib/ai/embeddings/local-provider.ts, a third EMBEDDING_PROVIDER_IDS entry, `local`, behind the present EmbeddingProvider contract.
- onnxruntime-node 1.31.1, its postinstall skipped (--onnxruntime-node-install=skip) and entered in LOCK_INSTALL_SCRIPTS. Tokenise with @huggingface/tokenizers 0.3.0; compare its ids with the reference tokeniser on a hundred texts in five scripts first. If they differ, use @huggingface/transformers 4.4.0, which also brings an image library to account for in the parts list.
- The model: nomic-embed-text-v1.5, 768 dimensions, the int8 file, 137 MB, SHA-256 b4342336debaea79de872370664b0aaeb67dea4605513d00ee236ea871a81f27. Its document and query prefixes are part of its revision, as the service's are (embeddingRevisionOf). Its vectors are NOT the hosted model's: the revision names this file, so the two are never compared.
- It runs in a worker thread, at most two threads of work, one batch at a time, and unloads after ten idle minutes. Remote loading is off; the path is local.
- Ship it in the installer if 11.5's size budget allows, else download it when the author says yes: one file, size shown first, SHA-256 checked, resumable, removable. Without it word search works as before, vector search is absent, and nothing says it "found nothing similar" (rule 6).
- resolveEmbeddingConfig accepts `local` only in the local edition, and refuses `tei` there. `stub` stays refused in both.
- Run the calibration report (scripts/embedding-calibration.ts) for this model, and set its thresholds only if the report separates the sets. The backfill job embeds an existing bible again, at background priority, not on battery.

EXPORTS. DOCX, EPUB, Markdown and the bible PDF need no outside program and work everywhere. The supervisor starts the exporter from now on. exporterConfigProblems in src/lib/startup-checks.ts refuses production without EPUBCHECK_JAR and EXPORT_CHROMIUM_PATH: in the local edition a missing optional part is no refusal, and an export that needs it is refused before it is queued, naming the part and where to get it.
- src/lib/export/sandbox.ts is Linux: bubblewrap, /bin/sh, ulimit and /proc. Put a strategy in front of it, src/lib/export/tool-runner.ts: `bwrap` (the servers, and Linux when it works) and `child` (Windows and macOS). The server path keeps bubblewrap, with no switch to leave it: exporterSandboxCheck still refuses production online without it.
- `child` gives: an argument list, an environment built from a list, a private temporary folder, a deadline, an output cap, a process tree ended by id, and a memory and time watch written for each system. It is weaker than bubblewrap. Say so in the module's header and in docs/exporter-sandbox.md.
- PRINT PDF. Keep the present renderer: playwright-core driving the pinned headless browser. Electron's own printing did not hyphenate on Windows and Linux in the spike. The browser is an optional part, fetched on request (about 130 MB on Windows, 106 MB on Apple silicon), exact build, SHA-256 checked, with its own sandbox ON. installedHeadlessShell in src/lib/export/chromium-pdf.ts knows Linux folder names only: teach it the other two.
- Fonts: the Linux render hides system fonts with fontconfig. Elsewhere it cannot. So read the embedded font names of every finished PDF, and fail EXPORT_FOREIGN_FONT, a new member of EXPORT_FAILURE_REASONS (src/lib/export/options.ts) with its words on the page, on one we did not ship.
- EPUB CHECK. EPUBCheck needs Java. Offer it as an optional download: a Java 21 runtime and the jar with the seven patched libraries scripts/fetch-epubcheck.sh names, each by SHA-256. Until then an EPUB is READY and NOT_VALIDATED, as today without the tool. A quick check with @likecoin/epubcheck-ts, 0.7.0 or later and never the GPL 0.6.5, may show problems early, labelled "Quick check". Only EPUBCheck can make a book store-ready.
- STORAGE. LocalStorageProvider defaults to the system's temporary folder. The supervisor sets FILE_STORAGE_ROOT to the app's data folder, and the provider writes paths over 260 characters on Windows.

DOWNLOADS. One module, scripts/local/optional-parts.ts, for every optional part: a table of name, version, size, address, SHA-256, licence and what it is for. HTTPS, the listed host only, to a temporary file, checked, then moved. A wrong hash is PART_HASH_MISMATCH and the file is deleted. Settings lists what is installed and removes it. Later phases use the same table: REA (17.5), FFmpeg, language files and a speech model (17.6). The `child` runner is not a wall: a program that opens someone's untrusted build needs a fence of its own (17.5).

LEFT FOR LATER: a text model on the machine (19.4); a proof that the shell's own printing is good enough.

BY HAND: on Windows and macOS, export the ten manuscripts of tests/fixtures/export-golden to print PDF and compare page counts and embedded fonts with the committed goldens; open one EPUB in two readers.

TESTS, each failing when the behaviour regresses:
- the ids and vectors of a fixed set of texts equal the recorded ones on each system within the stated tolerance;
- with every outbound connection refused, embedding, search and every export that needs no optional part still work, and no attempt is made;
- a model file with one byte changed is refused and deleted;
- `local` is refused online and `tei` locally;
- a search never mixes the two revisions;
- without the model, search by words answers and the page says vectors are not installed;
- the online exporter still refuses to start without bubblewrap, EPUBCheck or its browser, and the local one starts with none and makes a DOCX;
- a tool that outlives its deadline or its memory is ended with its children on each system, and the export names the limit;
- a PDF holding a font we did not ship fails by name;
- an EPUB checked only by the quick check is never store-ready;
- an export whose path is over 260 characters is written and read back on Windows.
```

### 11.8 Something a stranger may install: signing, updates, papers (D85, D86)

*Needs: 11.5, 11.6 (a verified backup before an update), 11.7 (the optional-parts table), the accounts of 10.0 · Real · Two pull requests: signing and updates; then the papers and the checklist · Reads: desktop-shell, decision-ledger-and-phase-order.*

```text
Sign the packages, update them safely, ship the papers the law and the licences ask for, and teach the launch checklist about the desktop. Everything but the release itself can be built before the accounts arrive.

SIGNING, in .github/workflows/desktop-release.yml: run by a tag desktop-v* the owner pushes, behind a protected environment, every action pinned by commit SHA, permissions as small as each job needs, its own workflow test. Never on a pull request.
- Windows: Microsoft's hosted signing through electron-builder's azureSignOptions, signed in by short-lived identity (OIDC), no stored certificate. Sign every .exe, .dll and .node we ship, PostgreSQL's and the parts we fetch later included: Smart App Control blocks unsigned ones. The first weeks of downloads may still show a warning; keep one signing name.
- macOS: Developer ID, hardened runtime, notarised, each nested program signed. The JIT entitlement only for the programs that need it. notarytool with its log kept.
- After signing, a check opens the package again: every binary signed by the one name, the fuses still as 11.5 set them, the hashes of the pinned parts right.
- The release job builds from the tag, uploads to a GitHub Release, and prints each file's SHA-256.
- The Microsoft Store takes our own signed installer. Prepare the listing only if the owner asks (Q18).

UPDATES, electron-updater 6.8.
- autoDownload and autoInstallOnAppQuit are true by default: set both false and test it. The app asks before it downloads and again before it installs.
- The check is a request to a server: say so where it is switched, once a day at most, off by a switch, and nothing about the author or the book in it.
- Before installing: no running job (stop them, resumable), a verified backup (11.6), children stopped. After: migrations, and on failure 11.6's way back.
- Releases go to a few machines first (stagingPercentage), and a broken one can be withdrawn.
- An older version is never installed over a newer database: DATABASE_IS_NEWER says so.

THE PARTS LIST. scripts/build-parts-list.mjs reads both locks, the optional-parts table, the PostgreSQL build and the fonts, and writes a machine-readable list and THIRD-PARTY-NOTICES.txt into the package and on the page About. It fails on a part with no licence text, on a licence not in a reviewed table, and on a GPL or AGPL part inside the product (bridges/blender is listed apart, with its own licence). The canvas library's licence goes in word for word.
Ship the licence file and the end-user terms counsel has drafted and the owner has picked (D85). Without them the release job stops: LICENCE_WORDS_MISSING.

SECURITY CONTACT. OPERATOR in src/lib/legal/operator.ts holds a privacy address and no other. Add `securityEmail`, whose value the owner gives (ask; until then it is null, and the security-contact gate fails). SECURITY.md, a new file, the page About and the web site name it, with what to send and what to expect; a test holds the file equal to the constant. docs/operations/desktop-security.md is the runbook: who decides, how to reach the deputy, how to report within 24 hours, how to withdraw a release, how to tell users in the app. The five-year promise (Q19) is printed only once the owner has made it.

THE LAUNCH CHECKLIST, src/lib/launch/checklist.ts. Each of its 44 gates gains `editions`, and the script `--edition local` (default online, whose result must not change).
- Hold as they are: anthropic-evals-run, real-model-records, trademark-review, owner-test, injection-redteam, no-model-stub, no-test-sign-in, prose-review-off, prose-checks-on, ai-use-record, help-site.
- Hold with a desktop meaning, each with its own judge: pen-test (the desktop is in its scope), dast-and-scans, gdpr, public-pages, incident-response, release-procedure, secrets, production-starts, exporter-starts, export-sandbox-on (the strategy of 11.7).
- Replaced: zero-retention by user-key-statement; backup-restore by local-restore; embeddings-production and embeddings-switch by local-embeddings; ai-on by starts-without-a-key.
- Do not apply: every other gate, listed by id with its reason in the table. A gate with no edition decision fails a test.
- New RECORD and REPO gates: signed-installer, update-from-last-version, restore-second-machine, parts-list, security-contact, security-drill, licence-words, game-review (docs/launch-reviews/game-review.md), vendor-answers (each maker's answer gates only its own bridge), engine-records.
A RECORD gate gets a strict schema in src/lib/launch/record.ts, and only the owner signs it (D45). Regenerate the document with -- --write-doc.

NO PUBLIC BUILD while 7.H items 1 and 12 are open (Q28). The release job runs the checklist for the local edition and refuses to publish on any failure; a pre-release for named testers says so in its title and is not linked from the site.

BY HAND, on a clean Windows 11 machine and a clean Apple silicon Mac: download with a browser, install, first run, write, update from the version before, restart, uninstall, install again, books still there. Record what each system's warning said, word for word, as THE BY-HAND RECORD for the tool `desktop` (13.1's schema and script, which know that name; its two hashes are null).

LEFT FOR LATER: payment and the shop (Q18), store listings, a Linux signature.

TESTS, each failing when the behaviour regresses:
- the workflow test: no signing step on a pull request, every action pinned, the environment named, no secret printed;
- an unsigned file planted in a package fails the after-signing check;
- both updater defaults are off, and no download starts without a yes;
- an update with a running job stops it resumable; with a failed backup it does not install;
- with the check switched off, no request leaves in a day of simulated use;
- the parts list fails on a part with no licence and on a GPL part;
- every gate has a decision for each edition, and the online report is byte-equal to before;
- the local checklist fails while the licence words, the security contact or a restore record are missing;
- the update request carries the app's version and system, and nothing else.
```

### 11.H Harden Phase 11

*Needs: the whole phase · Real.*

```text
Harden Phase 11, on real machines, before anyone outside writes in it.

FROM THE SHARED HARDENING LIST.
- H1: in an ordinary browser on the same machine, a page on another origin tries GET, POST, an image, a form and a WebSocket at our port; then a false Host, and a name that resolves to 127.0.0.1. All 403.
- H2: a symlink and a junction out of the data, storage and backup folders: refused by name.
- H6: end the shell, the server, the worker, the exporter and PostgreSQL, one at a time and together, during typing, a stream, an import, a backup and a migration. No committed text is lost, and no call reads as done that is not.
- H7: the disk fills during a save, a migration, a backup, a restore, an update and a download: refused in words, the state before it stands.
- H8: a user name with a space and Cyrillic letters, a path over 260 characters, a case-insensitive disk.
- H9: a newer database and a newer backup are refused. H10 and H12: again, with desktop/ and scripts/local/. H11: the record for `desktop`. H13: the times of Desktop, Local and the PostgreSQL build. H3, H4 and H5 wait for Phase 13.

THIS PHASE'S OWN ITEMS.
1. No launch secret, ticket or key in the process list, logs, a crash, the support file, a cross-site redirect, or a request to a program that took the port.
2. A lid closed for a night, on battery and on power, during a stream, an ingestion and an export. In the morning: one check a book, under the right night; nothing paid twice; no job failed as stalled.
3. Seven days open, an hour's scripted writing a day: memory within 10 %, connections flat, logs rotated, backups as 11.6 says.
4. Restore from Windows to macOS and back, with the recovery code alone.
5. Update from every version a tester was given. The older app on newer data refuses and changes nothing.
6. The hosted suite, bundle budget, E2E run and launch report are as before Phase 11, and no hosted image holds desktop/ or scripts/local/.
7. The keychain locked, reset, or denied at the prompt: each ends in words and a way on, never in a new key.
8. A virus scanner that holds a database file, or takes a part away: what the author reads and can do.
9. Offline from the first start, everything but model calls works, and no page waits for a time-out.
10. The queue's deadlock runs on both systems: no failed job.
11. First run, recovery code, Model and Backups by keyboard alone, through axe, and with each system's screen reader.
12. Start to first word, idle memory and installed size against 11.5's targets. Say which are missed.
13. Hand the penetration tester (7.H item 1) the listener, the preload, the update path and the backup format.

BY HAND: H1, H8 and items 2, 4, 5, 7, 8, 11 and 12, by a person, on Windows 11 x64 and macOS on Apple silicon. PASS, FAIL or NOT_RUN in words, as THE BY-HAND RECORD for the tool `desktop`. 13.1 made the record's schema (src/lib/tools/records.ts), its script and tests/guards/engine-records-current.test.ts. A NOT_RUN keeps the release closed.

Report what you could not verify.
```

## Open questions and risks of this phase

- **The go-ahead** of 2026-12-28 does not reach this phase. Ask before 11.1.
- **Q5** (one owner, no password) blocks 11.3. **Q6** (the words about the author's own key) blocks the release of 11.4, not its build.
- **Q17, Q18**: licence words, price and seller. Counsel drafts, the owner picks (D85). The first public build waits.
- **Q19**: five years of fixes and a 24-hour report. A promise to make before the first sale.
- **Q26**: the recovery code. Without one, a lost computer is lost books, even with backups.
- **Q28**: no public desktop build before 7.H items 1 and 12.
- **Two versions of PostgreSQL** are tested side by side until the servers move to 18, a change of its own with a dump and a restore. A migration must run on both.
- **The database on Windows and macOS** is the largest unknown. 11.1 opens with it for that reason.
- **BullMQ's PostgreSQL backend deadlocks** and our wrapper hides it. Each version bump has to be read, not trusted.
- **Size and memory**: about 1.1 GB unpacked before PostgreSQL, and 1.2 GB in use, on Linux. Both are above what people expect of a writing tool.
- **The keychain of an unsigned Mac build** asks again after each update. Testers will meet it before 11.8.
- **The engine-record schema and its guard** are 13.1's, and built. 11.8 and 11.H write records for the tool `desktop` with them.
