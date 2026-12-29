# The local data layer: what replaces the server database on a desktop

*Researched 2026-12-28, then checked again the same day by a second reader (see Verification at the end). A dated record, not maintained.*

## The answer in short

- **Bundle a native PostgreSQL 18 with pgvector.** The app starts it, owns it and stops it. No user ever sees it.
- **Do not use PGlite for the author's data.** Version 0.6.4 never syncs writes to disk, does not lock its folder and allows one connection. We have three processes.
- **Do not port to SQLite.** The database itself enforces our rules: 290 policies, 90 triggers, 72 functions. SQLite has none of the roles or policies, and different triggers. It is a rewrite of the safety layer, not a driver swap.
- **The reference roadmap's `.orchestrator/state.db` is the wrong shape.** Keep the live database in the user's app-data folder. Put a text snapshot (`.inkquisitor/`) in the game project.
- **No ready package is good enough to ship as is.** Build PostgreSQL + pgvector in our own CI, from a published recipe. It adds about 9 to 14 MB compressed.
- **Do not create the database with a plain C locale.** It breaks name search for every non-English author. Use the built-in `C.UTF-8` (section 4.5).
- The reference roadmap picks LibSQL partly for Mastra. That reason falls away: Mastra also ships a PostgreSQL store (`@mastra/pg` 1.41.1; licence file opened: Apache-2.0, except anything under an `ee/` folder, which has its own licence).

## 1. How this was checked

- The repository was read at commit `059862f`.
- All 93 migrations were run against a scratch PostgreSQL 16.16 on Linux. pgvector was not installed there, so `vector` was replaced by a stand-in type with two stand-in functions. Every migration applied. The counts in section 2 come from that live catalogue, not from a text search. The scratch cluster was then deleted.
- npm and PyPI packages were downloaded and **read, not run**.
- Web pages were read through a summarising fetcher. Quotes and numbers from issues are second hand for that reason.

## 2. What the replacement must support

The task text says 94 migrations. There are **93**. The 94th entry in the folder is `migration_lock.toml`.

### 2.1 The live schema (after all 93 migrations)

| Feature | Count | Notes |
|---|---|---|
| SQL to replay | 11,022 lines, 6,707 without blanks and comments | `prisma/migrations/` |
| Tables | 109 | 108 Prisma models and `VerificationToken`, which is retired and waits to be dropped |
| Tables with row-level security | 100, all FORCE | |
| Policies | 290: 200 permissive, 90 RESTRICTIVE | 100 `workspace_isolation`, 100 `superuser_bypass`, 90 `book_scope*` |
| Roles | 1 created (`app_user`, NOLOGIN), entered with `SET LOCAL ROLE` | plus default privileges, `REVOKE`s and column grants |
| Transaction settings read by policies | `app.workspace_id`, `app.book_scope`, `app.user_id`, `app.request_id` | bound with `set_config(…, true)` |
| Functions | 72: 66 PL/pgSQL, 6 SQL | 2 are SECURITY DEFINER: `export_workspace_in_flight`, `long_jobs_in_flight` |
| Triggers | 90: 63 BEFORE, 14 per statement (all on TRUNCATE), 9 with WHEN | append-only history, last owner, purge windows |
| Deferred constraint triggers | 5, `DEFERRABLE INITIALLY DEFERRED` | citations, map snapshots |
| CHECK constraints | 283; 66 use a regular expression, 27 use array functions | |
| Foreign keys | 238: 180 cascade, 58 set null; 136 have several columns | 8 use `ON DELETE SET NULL (column)`, which needs PostgreSQL 15+ |
| Indexes | 500: 108 primary, 143 unique, 11 partial, 1 expression, 1 GIN, 1 NULLS NOT DISTINCT | |
| Enums | 39 types, 179 values | |
| Array columns | 32 | Prisma has no scalar lists on SQLite |
| JSONB / BIGINT / DATE columns | 28 / 21 / 3 | |
| Timestamps without time zone | 205 | compared in UTC by triggers |
| Extension | `vector` only, 0.8.0 or later | needs a superuser to create |
| Vector index | **none** | search is exact, so index changes do not affect us |

### 2.2 What the application code relies on

| Feature | Count | Why it matters |
|---|---|---|
| Raw SQL templates | 172 in 36 files, about 634 lines | 139 use something only PostgreSQL has |
| Advisory locks | 40-odd mentions in 21 files | a fixed lock order for the whole book |
| Row locks (`FOR UPDATE`, `FOR NO KEY UPDATE`, `FOR SHARE`, `FOR KEY SHARE`) | 13 files | |
| `LATERAL`, `ON CONFLICT`, `= ANY(…)`, casts | 3, 9, 10 and 22 files | |
| Isolation | READ COMMITTED assumed; vector writes refuse any other | `vector/pgvector-store.ts` |
| Workspace transactions | 374 lines name `runInWorkspaceContext(` in 74 files | each is an interactive transaction, 10 s limit |
| Bypass transactions | 90 lines in 31 files | run as the owning superuser role |
| `LISTEN` / `NOTIFY` | none | |
| Collation (sort order) | already defended: ranks are compared in code, keys use `COLLATE "C"` | a new sort order is safe |
| Letter case | **not defended**: `bible.repository.ts` searches names with `mode: 'insensitive'` (ILIKE), `readiness.repository.ts` sorts by `lower(name)` | the database must know Unicode letters. See 4.5 |
| Processes that open the database | 3: web, worker, exporter. Also the migration step | |

### 2.3 Two facts about connections

- The code already avoids taking a second connection inside a transaction. Three suites run at a pool of one (`notification-pool`, `encryption-key-pool`, `authz-denial-pool`). So one connection is survivable for *those* paths only. It is not proven for the rest.
- One connection still means one transaction at a time. A nightly job, an export and a save would queue. A transaction waits 5 s for its turn (`WORKSPACE_TX_OPTIONS`), then fails.

## 3. Option A: PGlite

PGlite is PostgreSQL compiled to WebAssembly, running inside the Node process.

| Fact | Value | Source |
|---|---|---|
| Version | 0.6.4, 2026-12-21 | [npm](https://www.npmjs.com/package/@electric-sql/pglite) |
| PostgreSQL inside | 19.0, 32-bit wasm | string in the package's `pglite.wasm` |
| pgvector | 1.0.0, separate package `@electric-sql/pglite-pgvector` 0.2.0 | its `vector.control` |
| Licence | Apache-2.0, file opened | [LICENSE](https://github.com/electric-sql/pglite/blob/main/LICENSE) |
| Maintainer | Neon, part of Databricks | the package's `AGENTS.md` |
| Size | about 28 MB unpacked, all platforms the same | package |
| Roles, RLS, PL/pgSQL, triggers | present, since it is the real engine. **Not run against our migrations** | |

### Why it is refused

1. **It does not sync to disk.** Its default start flags include `-F`, which turns fsync off (read in `dist/`). Removing the flag does not help: the Node file layer has no sync call. A user's test on 0.6.3 counted 200 commits and zero syncs. SQLite in the same test made 200. No maintainer has answered. A killed process lost nothing, but a power cut can. ([issue 1107](https://github.com/electric-sql/pglite/issues/1107), open)
2. **It does not lock its folder.** Two processes can open the same data and destroy it. A reporter got an unreadable database in 6 of 6 runs, on 0.5.8. A contributor answered that a good lock "is not trivial". ([issue 1106](https://github.com/electric-sql/pglite/issues/1106), open)
3. **One connection.** The project says so itself ([README](https://github.com/electric-sql/pglite)). `pglite-socket` 0.3.5 lets several clients share it by queueing. Its README says not all uses are guaranteed to work. A client idle in a transaction blocks everyone ([issue 985](https://github.com/electric-sql/pglite/issues/985), open, reported on socket 0.1.5).
4. **A reported endless loop** in multi-row `INSERT … ON CONFLICT`, with only `kill -9` as a way out ([issue 1068](https://github.com/electric-sql/pglite/issues/1068), open, reported on 0.4.3). We use `ON CONFLICT` in 9 source files.
5. **The Prisma adapter is thin.** `pglite-prisma-adapter` 0.7.2 dates from 2026-01-17 and pins Prisma's adapter library at 7.2.0. Its README says `migrate deploy` is not supported. Reading its code: it sets the isolation level *before* the transaction opens, so the setting is lost. Its npm package has no licence file, and the repository's `LICENSE` address answered 404.
6. **It moves majors fast.** 0.6.0 jumped to PostgreSQL 19 on 2026-11-23, four days after PostgreSQL 19 itself. A data folder from an older major does not open in a newer one.

Points 1 and 2 alone settle it. This is an author's only copy of years of work.

PGlite is still useful for quick throwaway tests. That is not needed here: the integration suite already has a real server.

## 4. Option B: a bundled native PostgreSQL

### 4.1 Which major

| Major | Current | End of support | Comment |
|---|---|---|---|
| 16 | 16.16 | 2028-11-09 | what the repository and CI run today |
| 17 | 17.12 | 2029-11-08 | |
| **18** | 18.7 | 2030-11-14 | **pick this**: page checksums on by default, a year of fixes |
| 19 | 19.0 | 2031-11-19 | five weeks old on the day of writing |

Source: [versioning policy](https://www.postgresql.org/support/versioning/).

**Move the server image, CI and the desktop to 18.** Two majors in one product doubles the testing. But **the hosted server is not a tag change**:

- A 16 data folder does not open in 18. Production needs its own dump and restore, with downtime.
- The official image moved its data folder in 18, to `/var/lib/postgresql/18/docker`, and its volume to `/var/lib/postgresql` ([Docker Hub](https://hub.docker.com/_/postgres)). Our compose files mount `pgdata` at `/var/lib/postgresql/data`. That line must change too.
- Backups are off on the Mac Mini (decision D47). There is only the local dump taken by each apply.
- The release scripts can roll back to the release before. After a major upgrade the old release cannot open the new folder. Keep the old volume.
- Several files and guards name `16-alpine`: CI, `postgres-image.yml`, three compose files, `postgres-image.test.ts`, `compose-prod.test.ts`.

So do it in two steps: CI, development and desktop first; production as its own change with a written plan. Two known changes in 18 to check ([release notes](https://www.postgresql.org/docs/18/release-18.html)):

- AFTER triggers now run as the role that was active when they were *queued*, not at commit. Three flows switch role in mid-transaction (`bindWorkspaceInTransaction` in `sign-up.ts`, `scene-purge.ts`, `stripe-webhook.ts`), and five triggers are deferred. Test those first.
- NOT NULL rules now appear in `pg_constraint`. Guards that read the catalogue may count them.

### 4.2 Where the binaries come from

| Source | Class | Licence (file opened) | Latest | Platforms | pgvector | Verdict |
|---|---|---|---|---|---|---|
| [pixeltable/pixeltable-pgserver](https://github.com/pixeltable/pixeltable-pgserver) | PORT (the build recipe) | Apache-2.0, yes | 0.7.2, 2026-11-03 | mac arm64 and x64, linux x64 and arm64, win x64; the "win_arm64" wheel holds an **x64** program | 0.8.7 | **Best recipe on mac and Linux. Not good enough on Windows as it is** (see below). Ships 16.15 and 18.6 side by side, with `pg_dump`, `pg_restore`, `pg_upgrade`. Its Makefile checks no hashes. 10 stars: small project |
| [theseus-rs/postgresql-binaries](https://github.com/theseus-rs/postgresql-binaries) | DEPEND (fallback base) | PostgreSQL licence text, yes | 18.7.0 on 12 Nov; 19.0.0 on 22 Nov 2026 | mac, linux, windows, each x64 and arm64 | no | Checksums, SBOM and provenance files on 19.0.0. Large: 85.8 MB for mac arm64. We would add pgvector. **The only source found with a real Windows ARM64 build** (MSVC). 84 stars |
| [conda-forge postgresql](https://anaconda.org/conda-forge/postgresql) and [pgvector](https://anaconda.org/conda-forge/pgvector) | DEPEND (second fallback, missed by the first pass) | PostgreSQL licence (package metadata; file not opened) | 18.7 and 19.0; pgvector 0.8.6 | mac arm64 and x64, linux x64 and arm64, win x64 | separate package | Well maintained, about 5 to 7 MB each, but split into many library packages, and paths are fixed up at install time. **On Windows the newest pgvector build is for PostgreSQL 16 only** |
| [leinelissen/embedded-postgres](https://github.com/leinelissen/embedded-postgres) | INSPIRE | MIT, yes | 19.0.0-beta.20, 2026-11-23; 18.7.0-beta.19, 2026-11-19 | mac, linux, win x64 | **no** | See 4.3 |
| [zonkyio/embedded-postgres-binaries](https://github.com/zonkyio/embedded-postgres-binaries) | INSPIRE | Apache-2.0, yes | tracks 19.0 | mac, linux, windows | no (PostGIS only) | The base of the one above |
| [theseus-rs/postgresql-embedded](https://github.com/theseus-rs/postgresql-embedded) | INSPIRE | Apache-2.0 or MIT, yes (MIT file opened) | crate 0.22.0 | rust library | its extensions crate can fetch from three outside sources; pgvector is not named | Only useful if the shell is Rust |
| [boomship/postgres-vector-embedded](https://github.com/boomship/postgres-vector-embedded) | INSPIRE | MIT, yes (in the npm package) | 0.3.1, 2026-09-07 | mac, linux, win x64 | 0.8.6 | PostgreSQL 18.6 and all tools. Its README calls its code an example, not for production. Downloads with no checksum test in the code read |
| [vectorize-io/pg0](https://github.com/vectorize-io/pg0) | INSPIRE | README and PyPI say MIT; `LICENSE` address 404 | PyPI `pg0-embedded` 0.18.1, 2026-11-26 | mac, linux, win x64 | 0.8.5 | Its web page is open to all interfaces by default |
| [allfuel/lpg](https://github.com/allfuel/lpg) | AVOID | none seen | 18.1 default | mac, linux, win x64 | 0.8.1 | No licence seen, 3 stars |
| `pgserve` (npm) | **AVOID** | MIT (npm field) | 2.6.10, 2026-05-12 | mac, linux, win x64 | 0.8.1 (from a search result) | Sells itself for Electron, so a builder session may find it. Versions 1.1.11 to 1.1.14 were **malware** in April 2026 and stole credentials ([OSV](https://osv.dev/vulnerability/MAL-2026-2991)). It still runs a post-install script |
| [Ladybug-Memory/pgembed](https://github.com/Ladybug-Memory/pgembed) | INSPIRE | page says Apache-2.0, npm says MIT; file not opened | npm 0.2.4, 2026-11-15 | mac, linux, win x64 | separate package | PostgreSQL 17 |
| [andreiramani/pgvector_pgsql_windows](https://github.com/andreiramani/pgvector_pgsql_windows/releases) | AVOID for shipping | not seen | 1.0.0, 8 Dec; 0.8.7, 21 Oct | win x64, PostgreSQL 15 to 19 | itself | Unofficial. Handy to compare our own Windows build against |
| [pgvector/pgvector](https://github.com/pgvector/pgvector) | DEPEND | PostgreSQL licence, yes | 1.0.0, 2026-12-08; repository pins 0.8.7 | builds with `make`, or `nmake` on Windows x64 | itself | Stay on 0.8.7 (2026-10-01). We have no vector index, so 1.0.0 gives us nothing yet |

**The Windows recipe has a hole.** The pixeltable Windows program was built with MinGW, not with Microsoft's compiler. Its `postgres.exe` asks for `libwinpthread-1.dll`, and that file is nowhere in the wheel. It works where MinGW is on the path, as on a build machine. On an author's clean PC it should fail to start. (Read from the import table, not run.) pgvector documents only Microsoft's compiler for Windows. **So build Windows with Visual Studio**, PostgreSQL through Meson and pgvector through `nmake`. Take only the mac and Linux steps from pixeltable. If MinGW is used anyway, ship that file and test on a clean machine.

### 4.3 Why not simply `npm install embedded-postgres`

The package was unpacked and read. Its binaries are fine. Its fit is not:

- No pgvector. No header files in the Windows or the mac package, so pgvector cannot be built against it.
- Only `postgres`, `initdb` and `pg_ctl` are there. **No `pg_dump`, `pg_restore` or `psql`.** No backup path.
- On Windows it stops the server with `taskkill /f`. That is a crash on every quit, repaired on every start.
- It writes the password to a temp file during setup, and defaults to password `password` on port 5432.
- It leaves the encoding and sort order to the operating system. We must force UTF-8.
- The two mac packages hold the same universal binary, 128 MB compressed and 338 MB unpacked for 18.7.0-beta.19 (353 MB for 19.0.0-beta.20), because links are stored as copies.
- npm runs a post-install script to restore links. An installer must do that itself.

### 4.4 Size and speed, measured

| Item | Measured |
|---|---|
| PostgreSQL 18.6 + pgvector, `bin`, `lib`, `share`, gzip | 8.6 MB mac arm64, 13.6 MB windows x64 (from the pixeltable wheels) |
| Same, unpacked with headers | 37 MB and 52 MB |
| Create a cluster | 0.45 s |
| Start | 0.12 s; 0.32 s after a forced stop |
| Memory at rest, 32 MB buffers, 20 connections | about 23 MB in total |
| All 93 migrations on a new database | 4.9 s |
| Dump and restore of the empty schema | 0.18 s and 1.2 s |

Speed figures are Linux, 4 cores, PostgreSQL 16.16. Windows and a real book will be slower. The 4.9 s is a reason to ship a template: a ready dump of the current schema for a first start.

### 4.5 Hazards to plan for

- **Signing.** Every `.dylib`, `.so`, `.exe` and `.dll` needs our signature. On macOS notarisation fails otherwise. This is another reason to build them ourselves.
- **Administrators on Windows.** PostgreSQL refuses to run with administrator rights. `pg_ctl` starts it with a cut-down token ([mailing list](https://www.postgresql.org/message-id/CABUevEwK%2BRV39OLE9RS1dxywvaNV9UJY0wHqwLdd8a%2BGS7KRsw%40mail.gmail.com)). Always start through `pg_ctl`, never `postgres.exe`.
- **Clean stop.** Use `pg_ctl stop -m fast`, which is also the default ([docs](https://www.postgresql.org/docs/18/app-pg-ctl.html)). Never kill it.
- **A crashed app leaves a running server.** On start, read `postmaster.pid`, check it is ours, and reuse or stop it.
- **Other programs on the machine.** A database on localhost is reachable by every local program, and a game studio machine runs many plugins. Use a socket in a private folder on mac and Linux. On Windows use 127.0.0.1, a random port, `scram-sha-256` and a random password from the OS key store. Never `trust`.
- **Socket paths are short.** The limit is 107 bytes on Linux and 103 on macOS ([Node docs](https://nodejs.org/api/net.html)), and it counts bytes, so a Cyrillic user name costs double. `~/Library/Application Support/…` can pass it. Put the socket in a short runtime folder.
- **Locale: not plain `C`.** The first version of this report said `--locale=C`. That is wrong for us. In a C database, PostgreSQL folds the case of English letters only. Tested on 16.16: `'ЖЕНА' ILIKE 'жена'` and `'É' ILIKE 'é'` are both false, and `lower('ЖЕНА')` changes nothing. With a Unicode character type all are right. So an author with Cyrillic, Greek or accented names would find that search misses them. Use the provider built into PostgreSQL 17 and later: `initdb --encoding=UTF8 --locale-provider=builtin --locale=C.UTF-8` ([initdb](https://www.postgresql.org/docs/18/app-initdb.html), [locales](https://www.postgresql.org/docs/18/locale.html)). It sorts by code point, knows Unicode case, needs no ICU and does not depend on the operating system. Add a test that finds a Cyrillic and an accented name in the other case. Today's server image sets `en_US.utf8`.
- **Default login is open.** `initdb` uses `trust` unless told otherwise. Always pass `--auth=scram-sha-256` and `--pwfile`, and delete that file at once.
- **Root.** PostgreSQL does not run as root. It only matters for Linux containers.

### 4.6 Upgrades

- **Minor** (18.7 to 18.8): replace the files, restart. No data change.
- **Major** (18 to 19): the data folder does not open. The new app version carries **both** sets of binaries for one release (about 10 MB more). It starts the old server, dumps with the new `pg_dump`, restores into a *new* folder, checks row counts and the audit chain, then switches. The old folder stays until the author has used the new one for 30 days.
- Do not use `pg_upgrade`. It is made for large databases and its Windows steps ask for an administrator ([docs](https://www.postgresql.org/docs/18/pgupgrade.html)). Ours are small.
- **App rollback.** Migrations only go forward. Take a dump before each migration. An older app must refuse a newer schema by name, never run on it.

## 5. Option C: SQLite or libSQL

| Package | Version | Licence | Note |
|---|---|---|---|
| `better-sqlite3` | 13.2.0, 2026-11-14 | MIT (npm field) | |
| `@libsql/client` | 0.18.0, 2026-09-02 | MIT (npm field) | |
| `@prisma/adapter-better-sqlite3`, `@prisma/adapter-libsql` | 7.10.1 | Apache-2.0 (npm field) | |
| `sqlite-vec` | 0.1.9, 2026-03-31 | MIT or Apache-2.0 (both files in the repository) | says "pre-v1, expect breaking changes" ([README](https://github.com/asg017/sqlite-vec)) |

What the port costs, from section 2:

| Today | On SQLite |
|---|---|
| 290 policies on 100 tables, one role, 2 SECURITY DEFINER functions | gone. Every rule moves into application code |
| 72 functions, 90 triggers | rewritten by hand. SQLite triggers have no procedural language and no TRUNCATE |
| 5 deferred constraint triggers | gone. Only foreign keys can be deferred |
| 32 array columns | new join tables, or JSON |
| 39 enums | text, not enforced by the database ([Prisma](https://www.prisma.io/docs/orm/core-concepts/supported-databases/sqlite)) |
| 66 regular-expression checks | gone, unless a function is registered on each connection |
| 139 PostgreSQL-only raw queries | rewritten |
| Advisory and row locks | replaced by one writer at a time ([SQLite](https://www.sqlite.org/wal.html)) |
| 93 migrations | thrown away, one new schema, and **two schemas for ever** if the hosted service stays |
| 151 integration test files | most assert PostgreSQL behaviour and would need a second version |

SQLite is a fine database. It has better single-file storage and it syncs to disk properly. The cost is that everything proven here would have to be proven again. It buys about 10 MB and a portable file. The portable file is better solved in section 7.

It also cannot live safely on a studio's network drive: its fast mode "does not work over a network filesystem" ([SQLite](https://www.sqlite.org/wal.html)).

## 6. The decision

**Bundled PostgreSQL 18, pgvector 0.8.7, built and signed in our CI.**

The deciding argument: *the database is where Inkquisitor's promises are kept*. History cannot be edited, a proposal cannot lack a citation, a deleted book cannot vanish early. Those are triggers, checks and policies. Native PostgreSQL is the engine the 93 migrations and 151 integration files were written for, so they carry over (18 still has to be proven, section 9). It is also the only option that both syncs to disk and lets three processes in. The price is one child process, about 23 MB of memory and about 10 MB of download.

| | PGlite | Native PostgreSQL | SQLite |
|---|---|---|---|
| Schema and SQL reuse | likely all, unproven | all (same engine) | almost none |
| Survives a power cut | **no** | yes | yes |
| Several processes | **no** | yes | one writer |
| Extra process to manage | no | **yes** | no |
| Per-platform build and signing | no | **yes** | small native module |
| Vector search | yes | yes | pre-v1 add-on |

**Keep row-level security on the desktop.** Taking it out means editing 100 tables and 74 files, and proving isolation again. Its run-time cost on a desktop was not measured. One install has one workspace. The policies then simply always pass.

**This is a decision about today's schema, not a law.** If the owner ends the hosted service and later drops the multi-tenant rules, the case for SQLite gets stronger. It is still a rewrite.

## 7. Where things live

### 7.1 The live database

| System | Folder |
|---|---|
| Windows | `%LOCALAPPDATA%\Inkquisitor\pg\18\data` |
| macOS | `~/Library/Application Support/Inkquisitor/pg/18/data` |
| Linux | `$XDG_DATA_HOME/inkquisitor/pg/18/data` (default `~/.local/share`) |

- The major is in the path, so an upgrade never overwrites.
- **Electron's default is wrong for this.** `userData` sits under `%APPDATA%` on Windows and `~/.config` on Linux. Electron itself warns against large files there because some systems copy it to the cloud ([docs](https://www.electronjs.org/docs/latest/api/app)). Set the path ourselves.
- Refuse a folder inside OneDrive, Dropbox, iCloud Drive, a network share or a version-controlled project. A syncing tool copies files at different moments, and the copy is broken.
- On macOS leave the live folder out of Time Machine and leave the backups folder in.

### 7.2 Backup and restore

1. A `pg_dump --format=custom` after each day of use, before every migration and before every major upgrade. Keep 7 daily, 4 weekly and the last 3 pre-migration ones.
2. Write to a temp name, sync, rename. Then check it with `pg_restore --list`. A backup is good only after that.
3. The author picks a second folder (another disk, a NAS, a synced folder). A finished dump file is safe to sync. A live folder is not.
4. Restore goes into a **new** database, is checked, then swapped in. The old one is kept. **Create the `app_user` role first.** `pg_dump` does not carry roles. Tested on 16.16: without it, the restore printed 112 errors, still produced all 290 policies, and left `app_user` with no rights at all. So treat any restore error as a failure (`--exit-on-error`), or the new database looks fine and serves nothing.
5. The repository already has a restore check (`scripts/restore-verify.ts`) and a CI drill (`tests/integration/backup-restore-drill.test.ts`). Reuse both on Windows, macOS and Linux runners.

**The key is the trap.** Author text is encrypted under `DATA_ENCRYPTION_KEY`. On a desktop that key sits in the OS key store. A dead disk or a new laptop takes the key with it, and then a perfect dump cannot be read. So: a recovery code shown once at first run, and each backup carries the key wrapped by that code. A restore on a second machine must be a release gate.

**Dumps are not fully private.** Book titles, element names, labels and slugs are stored readable on purpose (`src/lib/security/encrypted-fields.ts`). Encrypt the whole dump file too.

### 7.3 The portable project folder

The reference roadmap wants the state inside the game project. The wish is right: the story should travel with the game, in Git, to the whole team. A live database file cannot do that. Git cannot merge it, two people cannot share it, and Perforce marks it read-only.

So the folder holds **text**, and the database stays home.

```
<GameProject>/.inkquisitor/
  project.json        format version, a random project id, the book's id
  bible/              the existing Markdown bundle, unzipped, one file an element
  game/               the game design documents and the asset manifest, one file each
  locks/              hash of each file at the last export or import
  .gitignore          keeps local/ out
  local/              logs, previews, caches; safe to delete
```

- **It mostly exists.** The bible bundle (`src/lib/bible/bundle-format.ts`) has fixed output, one file an element, and imports back in one transaction. Same bible, same bytes: a clean diff.
- **Text only, both ways on request.** Export is a button or a rule. Import shows the changes and the author accepts them. Files changed on both sides are a conflict to show, never to guess.
- **What does not travel:** interview answers, histories, the audit trail, vectors, costs. Say so in the README of the folder. **The full workspace export has no importer.** To move a whole library, use a backup (7.2), not this folder.
- **It is plain text, and so are the secrets in it.** An unreleased story goes into the studio's repository. Ask the author at first export, and default to off.
- **Dot folders are safe in Unity**: files and folders starting with `.` are skipped on import, except under `StreamingAssets` ([manual](https://docs.unity.com/en-us/engine/6000.0/manual/get-started/project-configuration/special-folders)). Put it at the project root anyway.
- **Never put keys, ports, passwords or absolute paths in it.** Treat it as untrusted input when read: a cloned repository can hold anything.
- Call it `.inkquisitor/`. `.orchestrator` is a common word, and another tool could own it.

Jobs, locks on assets and tool runs stay in PostgreSQL. **Do not add a second database** beside it. Two stores cannot commit together.

## 8. What this means for the roadmap

1. **First data subphase: PostgreSQL 18 in CI, development and on the desktop.** Move `deploy/postgres`, CI and the development compose file to 18. Run every suite. Look at the three role-switching flows and the five deferred triggers. **Production moves in a separate change**, with its own dump, volume change, downtime and way back (section 4.1).
2. **Then a build workflow, `postgres-desktop.yml`.** Pin the PostgreSQL source by SHA-256 and pgvector by tag and commit. (`deploy/postgres/Dockerfile` pins pgvector that way; its PostgreSQL base is a moving tag, and the pixeltable recipe checks nothing.) Targets: win x64, mac arm64, mac x64, linux x64, and linux arm64 if wanted. Without ICU. Port the mac and Linux recipe and the mac path fix from pixeltable-pgserver, with a row in the carve manifest and a line in `NOTICE`. Build Windows with Visual Studio. Sign in the same workflow. Smoke test on a **clean** machine with no compiler tools: create, start, `CREATE EXTENSION vector`, dump, restore, stop.
3. **A small supervisor module.** States: absent, creating, starting, ready, stopping, upgrading, broken. Owns the port or socket, the password, the log and the stale-process check. Our own code: a few hundred lines. Take ideas from `embedded-postgres`, no dependency.
4. **Replace `prisma/init-roles.sh`** with SQL the supervisor runs. A desktop has no bash. Drop PgBouncer: `DATABASE_URL` and `DIRECT_DATABASE_URL` become the same address.
5. **Migrations at start-up.** The Prisma 7.10.1 CLI is 42 MB unpacked, and also fetches an engine for each platform. Write a small runner that reads the same `migration.sql` files and the same `_prisma_migrations` table, with checksums. A test runs both and compares the schemas.
6. **Pin Prisma at 7.** npm's `latest` tag for `prisma` is already 8.0.1, while `@prisma/client` is still 7.10.1. A plain `npm install prisma` would mix them. `prisma-client-js` with `@prisma/adapter-pg` 7.10.1 is what we have. Prisma 8.0.1 is a real stable release for PostgreSQL (2026-12-22). Prisma 7 gets fixes for 18 months after it ([release](https://github.com/prisma/prisma/releases/tag/v8.0.1)), so until about mid 2028. In Prisma 8, SQLite is only Early Access, one more reason against SQLite. The move to 8 is a separate piece of work.
7. **Redis is the next server to remove.** BullMQ needs it. With a real PostgreSQL inside, `pg-boss` (12.43.0, MIT, licence file opened, 2026-12-17, needs Node 22.12 or later) can hold the queue in the same database. The jobs track should decide.
8. **Backup, recovery code and restore come before the first beta.** Not in the last phase. No author should type a word into a build that cannot restore.
9. **The project folder comes after the data layer is stable**, in the phase that adds game projects. It extends the bundle format to version 2.
10. **Hardening list for this phase:** pull the power during a save (a virtual machine reset), fill the disk, open the app twice, kill the app, an administrator account on Windows, a user name with spaces and non-Latin letters, a virus scanner holding a file, a roaming profile, sleep and wake, a clock change, a restore on another machine, an older app on a newer schema.

### Where this departs from the reference roadmap

| Reference | Here | Why |
|---|---|---|
| Drizzle + SQLite in `.orchestrator/state.db` | Prisma + PostgreSQL in app data | section 5 |
| Portable database file | Portable text folder | section 7.3 |
| LibSQL for Mastra's saved steps | the same PostgreSQL, if Mastra is used at all | one store, one commit |
| "No multi-tenant database" | the schema stays multi-tenant, one tenant used | no rewrite, and one code base for both products |
| `better-sqlite3` as a reason for Electron | gone; starting a child process still matters | |

### Questions for the owner

1. PostgreSQL 18 for the hosted product too? (Recommended: yes, but as its own change with planned downtime, not in the same step.)
2. Does the hosted service go on beside the desktop app? If it does, one schema is a must. If not, the argument still holds on cost.
3. May the project folder hold the story in plain text by default, or only after asking? (Recommended: ask, default off.)
4. Is a recovery code, shown once, acceptable to authors? Without one, a lost laptop means lost books even with backups.
5. Windows on ARM: accept the x64 build under emulation at first? pgvector's instructions name x64 only. PostgreSQL itself does have a native build there (theseus).

## 9. Could not verify

- Whether our 93 migrations run on PostgreSQL 18, or on PGlite. Only 16.16 was run, with a stand-in for `vector`.
- Speed, memory and start time on Windows and macOS.
- PGlite's behaviour on a real power cut. The evidence is missing sync calls, not an observed loss.
- Whether PGlite's `ON CONFLICT` loop still happens in 0.6.4. The report is on 0.4.3.
- The licence file of `pglite-utils`, `pg0`, `lpg`, `pgembed` and the conda-forge packages. The licence of `better-sqlite3`, `@libsql/client` and the two Prisma adapters is from npm only.
- That the built-in `C.UTF-8` provider passes our suites. The C-locale fault was tested on 16.16; the fix was tested there with the system's `C.UTF-8`, not with the provider in 18.
- The full tool list and the sizes of the theseus 18.7.0 files. The release page did not load its assets.
- That the pixeltable Windows build really fails on a clean machine. The missing file is a fact; the failure is what it implies. They were not run, and are not proposed for shipping.
- What Prisma 8 does with existing migration files and the `_prisma_migrations` table. Its release page does not say.

## Verification

Checked again on 2026-12-28 by a second reader told to assume mistakes.

**Checked and correct:** the 93 migrations and every catalogue count in 2.1 (rebuilt from zero on PostgreSQL 16.16, with the same stand-in for `vector`; two counts, checks with a regular expression and with array functions, depend on how one searches), the transaction limits, the three role-switching flows, the pool suites, the PostgreSQL support dates, the 18 trigger-role change, all PGlite package facts (version, 19.0, 32-bit, `-F`, no sync in the Node layer, no lock) and its four issues, the Prisma adapter's lost isolation level (read in its code), what is inside `embedded-postgres`, the pixeltable versions and sizes, the x64 program inside its "win_arm64" wheel, the Unity, SQLite, Electron and `pg_upgrade` statements, and the npm versions. The licence files of pixeltable-pgserver, theseus (both), zonky, embedded-postgres, PGlite, pgvector, pg-boss and `@mastra/pg` were opened.

**Changed:**

1. `--locale=C` was wrong. It breaks search for non-English names. Now the built-in `C.UTF-8`.
2. The pixeltable recipe is no longer called good for Windows: its server needs a file the package lacks.
3. "PostgreSQL 18 everywhere together" hid a production data move. Split in two.
4. Prisma 8 is out and stable; Prisma 7 has 18 months of fixes.
5. A restore needs the `app_user` role first. Tested.
6. `sqlite-vec` 0.1.9 dates from 2026-03-31, not May. The `embedded-postgres` mac sizes were too low.
7. The Dockerfile does not pin a PostgreSQL source tarball.
8. Added: conda-forge, pgembed, a Windows pgvector build, and a warning about `pgserve`.

**Not changed:** the main decision. Nothing found makes PGlite or SQLite the better choice, and no ready package was found that has PostgreSQL 18, pgvector, all tools and all our systems without a fault.
