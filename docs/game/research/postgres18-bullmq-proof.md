# One bundled PostgreSQL 18 and no Redis: what ran and what did not

*Researched and checked again on 2026-12-28. A dated record, not maintained. The last section lists what the check changed.*

## The answer in short

- **Database: go.** The whole integration suite passed on PostgreSQL 18.7 with pgvector 0.8.7 and the built-in `C.UTF-8` locale: 3,515 tests passed, 0 failed, 32 skipped.
- **Queue: go, with four conditions.** The web server, the worker and the exporter ran together with no Redis. BullMQ's own SQL deadlocks under load and then fails the job. A small retry wrapper of ours removed that in every run. Without the wrapper this part is a no-go.
- **Stay on 18, not 19.** PostgreSQL 19.0 came out on 2026-11-19. BullMQ is very slow on it today when jobs keep a count of finished ones, as all ours do ([issue 5444](https://github.com/taskforcesh/bullmq/issues/5444)).
- **Migration runner: go.** About 40 lines apply the same 93 files. The schema and the ledger match the Prisma CLI's exactly.
- **All of this ran on Linux x64 only.** Nothing here proves Windows or macOS. The checklist is in section 8.

The work was done in scratch copies at commit `059862f`. The repository was not changed.

## 1. The exact configuration that worked

| Part | Version and setting | Source |
|---|---|---|
| PostgreSQL | 18.7, built from source with `--without-icu --with-openssl --without-llvm`. SHA-256 `441dfae4280cae3e0425e5f876f80559fb0731c140f1aae22b3e5a54d0411bfd`, equal to the published one for the `.tar.bz2` | https://ftp.postgresql.org/pub/source/v18.7/ |
| pgvector | 0.8.7, built with `OPTFLAGS=""` so it runs on any x64 processor. SHA-256 `cf09c09624f7fc9eb31560e48539799ee516030d89b22155c36f3cc2a86fc452` | https://api.pgxn.org/dist/vector/0.8.7/vector-0.8.7.zip |
| New cluster | `initdb --encoding=UTF8 --locale-provider=builtin --locale=C.UTF-8 --auth=scram-sha-256` (0.5 s) | https://www.postgresql.org/docs/18/locale.html |
| Queue | BullMQ 6.7.7 (the lock file's version; `package.json` says `^6.7.7`), `createPostgresBackend` as the last argument of `Queue` and `Worker`, schema `bullmq` | https://docs.bullmq.io/guide/postgresql |
| Driver | `pg` 8.23.1, already in the lock file. It is only a dependency of a dependency today, so it must become a direct one | https://www.npmjs.com/package/pg |
| Runtime | Node 24.24.0, no PgBouncer, no ICU | the test machine |

Notes on these parts:

- The PGDG apt repository offers 1.0.0 and still 0.8.7 for PostgreSQL 18 (`0.8.7-2.pgdg24.04+1`), and picks 1.0.0 by default. So on Linux we need not build 0.8.7. For Windows and macOS we build it.
- pgvector 1.0.0 (2026-12-08) changes defaults for HNSW and IVFFlat indexes and compiles for any processor by default ([changelog](https://github.com/pgvector/pgvector/blob/master/CHANGELOG.md)). We use neither index. Moving to it is a separate change, for the hosted image too.
- The install is 40 MB on disk. Stripped and without headers it is 27 MB, and 6.0 MB as an `.xz` archive. That is the server and pgvector only. It does not contain OpenSSL, which it needs from the system.
- **OpenSSL can probably go.** It is built in only when asked for ([docs](https://www.postgresql.org/docs/18/install-make.html)), and is there for encrypted connections. A server on the same computer needs none. Without it PostgreSQL uses its own hash code ([source](https://github.com/postgres/postgres/blob/REL_18_STABLE/src/common/meson.build)), password sign-in is not tied to it, and our migrations create only the `vector` extension. This would remove one library to ship, sign and patch. It was not built or run this way, so 11.1 should try it first.
- These are `configure` options. With Visual Studio the build tool is Meson ([docs](https://www.postgresql.org/docs/18/installation-platform-notes.html)), so the Windows recipe is a different one. pgvector has its own `Makefile.win`.

## 2. Part 1: the database

| Question | Answer | How it was run | Result |
|---|---|---|---|
| Do the roles and the init script work? | yes | `prisma/init-roles.sh` as the superuser | `app_user` made and granted |
| Do all migrations apply? | yes | `npx prisma migrate deploy` | 93 of 93 in 3.3 s |
| Does the integration suite pass? | yes | `npm run test:integration` against 18.7, Redis kept | 151 suites: 150 passed, 0 failed, 1 skipped. 3,547 tests: 3,515 passed, 0 failed, 32 skipped. 19 minutes |
| EPUBCheck, Chromium and sandbox export tests | **not run** | They need `EXPORT_TOOLS=1` and a download from another GitHub repository | the 32 skipped tests: 29 in `export-sandbox`, 3 in `exports` |
| Does it need PgBouncer? | no | Every suite connected directly | passed |
| Row-level security, book scope, SECURITY DEFINER, deferred triggers | yes | Part of the suite above | passed |
| Is the schema the same as on version 16? | yes | `pg_dump --schema-only` of both, compared | 0 lines differ |
| Can a non-superuser create the extension? | **no** | The migrations as a plain role | `permission denied to create extension "vector"` |
| Can a non-superuser own the database? | yes, with `BYPASSRLS` | 26 suites as such an owner | see below |
| Backup into a fresh cluster | yes, if `app_user` is made first | `pg_dump -Fc`, then `pg_restore --exit-on-error` | 239,440 rows in 110 tables, every row identical. 2 s to dump, 4.5 s to restore |
| The same without the role | **no** | the same, on an empty cluster | 112 errors, `role "app_user" does not exist` |
| Does the restored database still work? | yes | 12 suites on the restored copy | 381 of 381 tests |
| Moving a version 16 database to 18 | yes | 18's `pg_dump` from 16.16, restored into 18.7 | 3,787 rows, identical |
| Opening a version 16 folder with 18 | **no** | `postgres -D` on the old folder | `database files are incompatible with server` |
| Server killed, then started again | yes, second try | `kill -9`, then `pg_ctl start` | The first start, one second later, was refused because of the old lock file. A few seconds later it started in 0.5 s with all rows |

**No failure had to be blamed on version 18, on the locale or on the machine, because there was none.** A version 16.16 control ran 14 of the suites and passed 446 of 446 tests.

A restored schema is not text-identical. PostgreSQL drops spare brackets in some CHECK rules on the way (32 diff lines). The meaning is the same. Do not compare dumps byte for byte after a restore.

### 2.1 Who must own the database

- A plain owner with no special right fails: 472 of 732 tests. The two counting functions refuse, because their owner must bypass row-level security.
- A non-superuser owner with `BYPASSRLS` passes: 729 passed, 3 skipped, 0 failed. pgvector was created first by the superuser. The tests also needed `GRANT SET ON PARAMETER session_replication_role`. Product code never uses that setting.
- So the superuser is needed only on the first start and for extension updates.
- The superuser must also run `GRANT app_user TO <owner>`. The migration tries it as the owner, and only prints a notice when it may not. Without it, no workspace query can run.

### 2.2 Names, search and order under `C.UTF-8`

Run through the product's own `listElements`, and in plain SQL.

| Case | Built-in `C.UTF-8` | Plain `C` |
|---|---|---|
| Cyrillic, Greek, Polish and accented names, any case | found | **not found** |
| Chinese name | found | not run |
| Greek final sigma (`ΟΔΥΣΣΕΥΣ` and `οδυσσευς`) | not found | not found |
| `STRASSE` and `straße` | not found | not found |
| Turkish `İSTANBUL` and `istanbul` | found | not found |

- The order is by character code: `Adam Eve Zoe adam zoe Åsa Élodie Борис`. It is the same as libc `C.UTF-8`, so nothing changes for present users.
- `PG_UNICODE_FAST`, the other built-in choice in 18, does find the final sigma. It lost the Turkish case. It was tried in SQL only. We do not recommend it now.

## 3. Part 2: the queue

### 3.1 What uses BullMQ and Redis today

Five product files import BullMQ: `src/app-layer/jobs/{queue,worker,register-schedules}.ts` and `scripts/{worker,exporter}.ts`. Three tests import it too.

| Other use of Redis | Where | With no Redis, one user |
|---|---|---|
| Read, sign-in and mutation rate limits | `src/lib/rate-limit/window-store.ts` | Already in memory unless Upstash is set. Enough |
| Sign-up and prose-check budgets | `src/lib/security/{sign-up,prose-check}-rate-limit.ts` | Memory version exists. A failing store already falls back to it. Enough |
| Presence | `src/lib/collaboration/presence-store.ts` | Memory version exists. Production picks Redis. Enough |
| The operator's switch lock | `src/lib/operations/switch-lock.ts` | Memory version exists. Production picks Redis. The feature is not needed on a desktop |
| Stream slots, model calls a minute | `src/lib/http/stream-capacity.ts`, `src/lib/security/model-call-rate-limit.ts` | Never used Redis. Nothing to do |
| Worker heartbeat | `src/app-layer/jobs/heartbeat.ts`, two health scripts | No fallback. Replaced here by "a job completed lately" in SQL |
| Readiness probe | `src/lib/health/readiness.ts` and its route | **No fallback: 503 without Redis** |
| Start-up check | `src/lib/startup-checks.ts`, `src/env.ts` | **Production refuses to start without `REDIS_URL`** |

A memory store counts in one process. The web server and the worker then count apart. For one user that is fine.

### 3.2 The runs

Each script ran on PostgreSQL. Those marked "both" also ran on Redis 7.0.15.

| Behaviour | Answer | Result |
|---|---|---|
| The job suites with Redis unreachable | yes | 8 suites, 54 of 54 tests: prose checks, long jobs, heartbeat, fail-fast, workspace deletion and three more |
| The whole app with no Redis | yes | `next start`, `worker.mjs` and `exporter.mjs` together. The repository's HTTP load test passed at 1 and at 20 authors. 21 prose checks went from a web save to the worker. Schedules fired every minute |
| Custom job ids (both) | yes, same | A held id is ignored while waiting, active or kept. Free after removal |
| Prose-check deduplication with `reschedule` and `keepLastIfActive` (both) | yes, same | 25 saves at once made 1 job. 10 saves during a run made exactly one more run, with the newest data |
| `removeWorkspaceJobs`, `relocateToOwnQueue` | yes | Their own suites passed |
| Removal among 3,000 jobs while a worker runs (both) | **no, on either** | It throws `locked by another worker` when a listed job starts first. This is an old weakness, not a PostgreSQL one |
| Worker killed mid-job, `attempts: 1` (both) | yes, same | Taken back and run once more. Killed a second time it is failed by name |
| Schedules across a restart (both) | yes, same | 14 before, 14 after, no doubles |
| A daily job missed while the app was closed (both) | **lost, by our own start-up step** | BullMQ keeps the overdue job. `registerSchedules` calls `upsertJobScheduler` at every start, which deletes that job and files the next one from now. The Redis log of the same test shows that without this call the overdue job ran 57 ms after start |
| Pick-up time by `LISTEN/NOTIFY` (both) | yes | Middle value 3 ms, highest 10 ms. Redis: 2 and 8 ms |
| Database restarted under a running worker | yes | Work went on by itself |
| **Queue or worker object made while the database is down** | **no** | It stays broken for good and says nothing. A new object works. The source agrees: it stores the first failed connection and never tries again |
| **A pool no bigger than its number of workers** | **no** | No job runs and no error appears. A pool we hand over lends one connection to `LISTEN` for good. When BullMQ makes the pool itself, `LISTEN` gets its own connection outside it ([guide](https://docs.bullmq.io/guide/postgresql)), but then our wrapper has no place |
| Own schema beside row-level security | yes | 19 relations in `bullmq`. `app_user` can neither read nor write them. The row-level security suites passed with the schema present |
| Rights | `CREATE` on the database for its migrations, even when the schema exists. `CREATE` on the schema at run time, since each new queue makes a sequence ([issue 5193](https://github.com/taskforcesh/bullmq/issues/5193)) | A non-superuser owner is enough |
| App rolled back after a queue upgrade | yes, this time | 6.7.7 ran on 6.9.3's schema (13 over 11). Each schema step names the lowest BullMQ **major** version it allows, and all 13 name 6. So no 6.x step refuses an older 6.x app: it would run on SQL it was not written for |
| Backup with the queue inside | yes | 3,756 jobs restored. A dump with `-N bullmq` restored too, and the queue schema was made again in 69 ms |

One small difference: 20 registrations of one schedule at the same moment gave 9 errors on PostgreSQL and none on Redis. The end state was right. The app registers one at a time.

### 3.3 The deadlock

BullMQ issue 5185 (https://github.com/taskforcesh/bullmq/issues/5185), filed by BullMQ's own author, was open on this day. We reproduced it.

- **Cause seen in the server log:** two workers move the same waiting-until-later jobs to "ready" at once. The statement (`UPDATE job SET state = 'waiting' …` at the top of `move_to_active`) locks rows with no fixed order. Read in the package: yes.
- **Effect:** the job's own work is done, then its finishing statement is the one cancelled. With `attempts: 1`, which most of our jobs use, the job is recorded as failed.

| Run (each about 20 to 30 s) | Jobs | Deadlocks | Jobs failed by it |
|---|---|---|---|
| 6.7.7, one worker process, about 40 added a second, four runs | about 954 to 1,162 each | 5, 0, 0, 0 | 1 event, retried |
| 6.7.7, bursts of 60 prose checks, three runs | 1,200 each | 0 | 0 |
| 6.7.7, one worker process, 338 a second | 5,841 | 7 | **7** |
| 6.7.7, four worker processes, 300 a second | 5,075 | 16 | **11** |
| 6.9.3 (the newest), four processes, 338 a second | 5,901 | 7 | **7** |
| 6.7.7 **with our retry wrapper**, four processes | 5,234 | 39 | **0** |
| 6.9.3 **with our retry wrapper**, four processes | 5,827 | 12 | **0** |
| 6.7.7 with the upstream idea applied by hand, four processes | 5,308 | 0 | 0 |

- **Our wrapper** goes around `pool.query`. On error `40P01` or `40001` it waits a few milliseconds and sends the same statement again, at most five times. BullMQ sends each action as one statement through `pool.query`, in 6.7.7 and in 6.9.3 (read in both packages), so a cancelled one left nothing behind. No job ran twice.
- **The upstream idea** is pull request 5397 (https://github.com/taskforcesh/bullmq/pull/5397): skip locked rows. It was open, not merged. Its author counted about 1,700 deadlocks a minute with eight workers, and none after the change. It adds a 100 ms wait, because without it an idle worker asked the database more than a thousand times a second. A harder run still gave one deadlock, on adding a job. So keep the wrapper even after the fix ships.
- A desktop will add far fewer jobs than these runs. The one-process result shows it can still happen.

### 3.4 Connections

Counted in `pg_stat_activity` while everything ran.

| Moment | Connections |
|---|---|
| Worker and exporter idle | 10 |
| Web, worker, exporter, 1 author | 18 at the peak |
| The same, 20 authors | 28 at the peak |
| The most the pools could open, by adding their limits | about 70, under the default 100 |

Memory at that moment: worker 369 MB, exporter 233 MB, web server 308 MB.

### 3.5 What an idle app costs

Not measured. The packages and issues show that an open app never lets the database rest:

- Each worker checks for lost jobs every 30 seconds ([issue 4632](https://github.com/taskforcesh/bullmq/issues/4632), open).
- `fact-layer-dispatch` runs every minute, and the heartbeat every two.

On a laptop this costs battery. Drop the heartbeat job on the desktop, and wake the dispatcher when something is saved.

### 3.6 pg-boss 12.43.0, tested because BullMQ deadlocks

Source: https://www.npmjs.com/package/pg-boss. SHA-256 of the package `9f48352433ce0319cfceb58da1e3046233049e9cb998cd27df0f781ecdb28a3f`.

| Point | Result |
|---|---|
| Deadlocks, 5,880 jobs added, 4 processes | 0. But only 1,122 ran in the time, so the pressure was lower |
| Our custom ids | **Refused.** An id must be a UUID |
| Prose-check pattern, 10 saves in 2 s, with `sendDebounced` | **4 runs, and the newest data was dropped.** BullMQ makes one run with the newest |
| The same with `upsert()` and a `singletonKey` | **Not tried.** It moves a waiting job and replaces its data, so it may do what we need (read in the package) |
| Worker killed mid-job | Failed by name after 10 s |
| Catch-up for missed schedules | `missed: 'once'` in its settings. Read, not run |

It is not a drop-in replacement. It would change ids, deduplication and every worker. Keep it as the fallback only. If it is ever needed, test `upsert()` first.

## 4. Part 3: a migration runner without the Prisma CLI

The prototype reads each `migration.sql`, takes the same advisory lock as Prisma (72707369), runs each file and its ledger row in one transaction, and stores the file's SHA-256.

| Check | Answer | Result |
|---|---|---|
| Same schema as the CLI | yes | `pg_dump --schema-only`: 14,945 lines, identical |
| Same ledger | yes | 93 rows: name, checksum, step count and null columns identical |
| Does Prisma accept it? | yes | `migrate status`: up to date. `migrate deploy`: nothing to apply |
| Does it accept a Prisma database? | yes | 0 applied |
| Half by the runner, half by the CLI | yes | identical schema |
| Speed | 0.8 s | the CLI took 3.3 s |
| A file that fails half way | yes | Rolled back whole. No ledger row. The next start can try again |
| Killed half way, then run again | yes | 32 kept, 61 applied, identical schema |
| Three starts at once | yes | One applied 93, two applied 0 |
| An older app on a newer database | refused by name | `DATABASE_IS_NEWER` |
| A changed file | refused by name | `CHECKSUM_CHANGED` |

- **Line endings matter.** A copy with Windows line endings was refused as changed. The repository has no `.gitattributes`. A checkout on Windows may convert these files. No tracked file has Windows line endings today.
- It works because no migration here has its own `BEGIN`, `CONCURRENTLY` or `VACUUM`. A later one that does would need a rule of its own. A new enum value used in the same file fails too, as it does today.
- It drops one 23 MB engine file per platform from the package.

## 5. Source files to change

| File | Change |
|---|---|
| `package.json` | `pg` as a direct dependency. CI's lock check holds this list |
| `src/lib/queue-db.ts` (new) | One pool per worker, `max` 3, `search_path=bullmq`, the retry wrapper |
| `src/app-layer/jobs/queue.ts` | The PostgreSQL backend. A refused connection becomes the 502 that callers expect |
| `src/app-layer/jobs/worker.ts`, `scripts/{worker,exporter}.ts` | Pools in place of Redis clients |
| `src/app-layer/jobs/register-schedules.ts` | Leave a schedule alone when its pattern, zone and template have not changed |
| `src/app-layer/jobs/heartbeat.ts`, `scripts/{worker,exporter}-healthcheck.ts` | Health from the last completed job |
| `src/lib/health/readiness.ts`, `src/lib/startup-checks.ts`, `src/env-schema.ts`, `src/env.ts` | No Redis check and no `REDIS_URL` rule in desktop mode |
| The two budgets, presence, switch lock | Choose memory by mode, not by `NODE_ENV` |
| `src/lib/observability/shutdown.ts` | No Redis client to close |
| A new start-up step | Role, extension, migrations, then `runMigrations` of BullMQ, then the processes |
| Tests | `prose-checks`, `long-jobs`, `worker-heartbeat` and `enqueue-fail-fast` read Redis directly today |

The scratch patch touched 11 files (105 lines in, 101 out) and one new file. It passed the type check. It did not touch the readiness probe or the start-up check: the web server ran with a dead `REDIS_URL`, and the probe answered 503 for Redis alone.

## 6. Repositories and packages

| Name | Licence (file opened) | Latest seen | Class | Use |
|---|---|---|---|---|
| PostgreSQL, https://www.postgresql.org | PostgreSQL licence (yes) | 19.0, 2026-11-19; 18.7 of 2026-11 used, supported to 2030-11-14 | DEPEND | Bundled server, built by us |
| pgvector, https://github.com/pgvector/pgvector | PostgreSQL licence (yes) | 1.0.0, 2026-12-08; 0.8.7 of 2026-10-01 used | DEPEND | Built with the server |
| BullMQ, https://github.com/taskforcesh/bullmq | MIT (yes) | 6.9.3, 2026-12-26 | DEPEND | Keep. PostgreSQL backend |
| node-postgres, https://github.com/brianc/node-postgres | MIT (yes) | 8.23.1, 2026-09-30 | DEPEND | Queue pool, migration runner |
| pg-boss, https://github.com/timgit/pg-boss | MIT (yes) | 12.43.0, 2026-12-17 | INSPIRE | Fallback only. DEPEND if taken up |

## 7. What this means for the roadmap

1. Record the two decisions as proven on Linux: bundled PostgreSQL 18, and BullMQ's PostgreSQL backend with no Redis.
2. **11.1** builds PostgreSQL 18 and pgvector from the checksums above. The supervisor makes the cluster, `app_user`, the extension, a `BYPASSRLS` owner that is a member of `app_user`, and the `bullmq` schema. The app never runs as the superuser after that.
3. **11.1** starts the database first and waits for a real answer. It retries a refused start for some seconds, because an old lock file can block the first try.
4. **11.1** ships our own runner. Its CI test compares the schema with the Prisma CLI's on every change. Add `*.sql text eol=lf` to a `.gitattributes`.
5. **11.2** ships the retry wrapper with a test that forces a deadlock. Alert on it in the log, by count only.
6. **11.2** makes queue objects only after the database answers, and makes them again after a failed start. A guard refuses a pool with fewer than two connections for its worker.
7. **11.2** adds catch-up. The night jobs run between 02:23 and 03:53 UTC, when most computers are off, so without this they would almost never run.
   - The small fix: at start, do not register an unchanged schedule again. Its overdue job then runs once by itself. Seen on Redis; prove it on PostgreSQL.
   - Still store each schedule's last finished run and compare it at start and on wake. That is the safety net, and it lets the app run the continuity check before the draft reading. `local-jobs-services.md`, section 8, has the full design.
   - A late run counts for the "night" that began 12 hours earlier (`continuityNightKey`). A catch-up after noon UTC therefore uses up the coming night's run. Pass the missed night's key.
8. **11.2** makes `removeWorkspaceJobs` skip a job that has just started. This is a small fix. Today the caller catches the error, logs it, and the daily purge tries again.
9. Backups leave out the `bullmq` schema. A restored book must not run old jobs.
10. A new major version of PostgreSQL needs dump and restore, or `pg_upgrade` ([docs](https://www.postgresql.org/docs/18/upgrading.html)). Either way that release must carry the **old server too**, not only its tools, to read the old folder. The new version's `pg_dump` makes the dump. This is not far off: 19.0 is already out. Do not take it before BullMQ issue 5444 is fixed.
11. Hold BullMQ at an exact version: `package.json` has `^6.7.7` today. Read its new SQL files at each bump, for the lowest client version they allow.
12. The three-platform run of section 8 is the first task of 11.1, before any other work there.

## 8. Still unproved on Windows and macOS

Nothing below was run.

- [ ] Build PostgreSQL 18.7 and pgvector 0.8.7 for Windows x64, macOS arm64 and, if wanted, macOS x64
- [ ] The same tree started from another folder, with spaces and non-English letters in the path
- [ ] `initdb` with the built-in provider, then the full integration suite
- [ ] Start as an ordinary Windows user, and as an administrator. `postgres.exe` refuses an administrator, but `pg_ctl` starts it with reduced rights ([source](https://github.com/postgres/postgres/blob/REL_18_STABLE/src/bin/pg_ctl/pg_ctl.c)). So always start through `pg_ctl`
- [ ] Virus scanners that hold database files open
- [ ] Signing and notarising the server's programs and libraries, and OpenSSL shipped beside them unless the build leaves it out
- [ ] Stop without signals: Windows has no `SIGTERM`, so the worker's clean shutdown needs another way. The server itself stops with `pg_ctl stop`
- [ ] The computer sleeping for hours with open `LISTEN` connections, then waking
- [ ] Killed worker, killed server, full disk
- [ ] The firewall prompt, and a port already in use
- [ ] The deadlock runs again, since file and lock timing differ
- [ ] `.sql` files with unchanged checksums after a Windows checkout and after packaging

## 9. Could not verify

- The export tests that need EPUBCheck and the sandbox. They were not run.
- A full integration run with the queue on PostgreSQL. Only the job suites and 13 others ran that way. One test failed there, as it must: it tests the Redis lock itself.
- A full suite on version 16 for comparison. Only 14 suites ran.
- Deadlock figures over hours. Each run was short, on one shared machine, with other work beside it.
- That the wrapper is safe for later BullMQ versions. It holds while each action is one statement.
- In the whole-app run, the worker skipped 354 pieces of workspace work with `WORKSPACE_KEY_UNAVAILABLE`, as its log shows. The likely cause is a test database with workspaces made under other keys, not PostgreSQL. But fact extraction, embedding and the question re-key were not shown to work there for those workspaces.
- Whether pull request 5397 will be merged, and when. Issue and pull request pages were read through a summarising fetcher.
- The scratch patch and scripts are not kept in the repository. They were in a temporary folder.

## Verification

Checked on 2026-12-28 by a second reader who assumed errors. Nothing was built or run again.

**Confirmed**

- The published SHA-256 of PostgreSQL 18.7 and of pgvector 0.8.7, both fetched again. 18.7 is the newest 18.
- The suite's own result file: 150 suites passed, 3,515 tests passed, 0 failed, 32 skipped (29 and 3), 19 minutes. Also the 446 tests on 16.16, the 472 failures of the plain owner, the 729 passes of the `BYPASSRLS` owner, and the two identical 14,945-line schemas.
- The repository: 93 migrations with no `BEGIN`, `CONCURRENTLY` or `VACUUM` of their own, the five BullMQ files and three tests, no `.gitattributes`, the memory fallbacks, the `REDIS_URL` rule, 17 of 24 job settings with `attempts: 1`.
- Licence files of BullMQ, `pg` and pg-boss, read in the npm packages: MIT. pgvector: PostgreSQL licence.
- BullMQ's SQL and code: the statement behind the deadlock, no retry for `40P01` in 6.7.7 or 6.9.3, one statement an action, schema 11 and 13, the stored failed connection, the borrowed `LISTEN` connection.
- Issue 5185 and pull request 5397: both open.

**Changed**

1. pgvector 0.8.7 **is** still in the PGDG repository. The report said only 1.0.0 was.
2. PostgreSQL 19.0 is out. The report did not say so. Added why to stay on 18.
3. The missed daily job is lost by our own start-up step, not by BullMQ. A smaller fix follows from it.
4. BullMQ's version guard looks at major versions only, so it does not protect a rollback inside 6.x.
5. A major upgrade needs the old server, not only the tools, and `pg_upgrade` exists.
6. OpenSSL is optional, and the Windows build with Visual Studio uses Meson.
7. `pg_ctl` does start the server for a Windows administrator.
8. The pg-boss result was for `sendDebounced` only. Its `upsert()` was not tried.
9. `removeWorkspaceJobs`: the thrown error is already caught and logged by its caller.
10. Added: the owner must be a member of `app_user`, the idle cost, the skipped work in the whole-app run.

**UNVERIFIED: only the first researcher's word**

- The deadlock counts, the retry wrapper's zero failures, the pick-up times, the connection and memory figures, the kill and restore runs. The scripts were read and do test these things, but their raw output was not kept.
- An overdue schedule running by itself on PostgreSQL. The Redis log shows it, and the SQL reads the same way.
