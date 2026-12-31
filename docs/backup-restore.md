# Backup and restore

Phase 5.H-a (decision D36; roadmap 5.H item 6), with production's own backups and their automated drill since 7.4
(D47). Inkquisitor is backed up at the DATABASE level: one PostgreSQL
database holds every workspace, its encrypted author text, its vectors (pgvector), its row-level security and its
hash-chained audit trail. A backup is a `pg_dump` of that database; a restore is a `pg_restore` of it into a fresh
database (or a fresh instance). This page is the procedure, and `tests/integration/backup-restore-drill.test.ts` runs
it on every CI build and proves a workspace comes back intact.

> **Production backups are OFF while the service is self-hosted on the Mac Mini** (D47, owner decisions of
> 2026-12-11). No backup is taken, scheduled or kept, no heartbeat is sent; before each migration `deploy/apply.sh`
> takes a local `pg_dump` on the same disk, always encrypted, one older than 35 days deleted at the next apply and
> the newest three kept (`docs/deployment.md`, "The pre-migration dump"),
> which is not a backup: one disk failure can lose every author's data (`docs/deployment.md` says so at its top). The tooling below
> stays in the repository, tested, for the VM: on the Mac Mini `backup-now` and `restore-drill` are refused by name, and
> the `backups` check says they are off. `BACKUPS_IN_SERVICE` (`src/lib/legal/backups.ts`) is false, so the launch
> checklist's `backup-restore` gate fails `BACKUPS_NOT_IN_SERVICE`, and the privacy page says that none is kept and
> states the dump rule instead. Once backups are on, they are kept off-site for **35 days** (`BACKUP_RETENTION_DAYS`, the maximum
> `backup.sh` accepts, and the figure the privacy policy names).

## What a backup must keep, and what it needs beside it

- **The database dump.** `pg_dump --format=custom` (compressed, restorable selectively, ordered by `pg_restore`). It
  holds every table, sequence, function, trigger, policy, grant and the `vector` extension's objects.
- **The roles.** The dump names roles but does not create them. Row-level security depends on `app_user` (the role
  every request runs as) existing in the target cluster with no login and the grants the migrations gave it. Dump them
  with `pg_dumpall --roles-only` (the file holds password hashes: store it with the same care as the dump) or recreate
  them from the first migration (`prisma/migrations/20261118202649_identity_workspace_rls`).
- **`DATA_ENCRYPTION_KEY`.** Author text is sealed under each workspace's data key, which is stored WRAPPED under this
  master key (`Workspace.encryptedDek`). A dump without the master key is ciphertext nobody can read; the master key
  is never in the database and never in the dump. Keep it in the secrets store, apart from the backups, and restore
  with the same value (`DATA_ENCRYPTION_KEY_PREVIOUS` too, mid-rotation).
- **Stored objects** (`FILE_STORAGE_ROOT` or the S3 bucket, under `workspaces/<id>/`): since Phase 6.2 the built
  exports and their covers, each sealed under its own key held in the database (`file-seal.ts`), so a stored file is
  unreadable without the dump and the master key. Sources and imports are never kept as files. Production keeps them
  on the `storage` volume, and the nightly backup carries them (below).
- **Not needed:** Redis (the queue and the rate-limit counters are rebuilt; a queued job lost is retried by its
  schedule), the application image (rebuilt from the repository).

## Taking a backup

```bash
# The same major version as the server (16): run the tools from the Postgres image when the host's differ.
pg_dump --format=custom --no-password --dbname="$DIRECT_DATABASE_URL_WITHOUT_SCHEMA" --file=inkquisitor-$(date -u +%F).dump
pg_dumpall --roles-only --no-password --dbname="$SUPERUSER_URL" --file=inkquisitor-roles-$(date -u +%F).sql
```

Use the DIRECT connection (not PgBouncer: `pg_dump` needs a session) and drop Prisma's `?schema=public` parameter,
which libpq refuses. Run as the database owner or a superuser.

## Restoring

```bash
createdb --template=template0 inkquisitor_restored      # a fresh, empty database
psql -f inkquisitor-roles-YYYY-MM-DD.sql                # a fresh instance only: the roles first
pg_restore --exit-on-error --no-password --dbname=postgresql://…/inkquisitor_restored inkquisitor-YYYY-MM-DD.dump
```

`CREATE EXTENSION vector` needs a superuser (as the migration does); the image's `POSTGRES_USER` is one. Then point
`DATABASE_URL` / `DIRECT_DATABASE_URL` at the restored database, keep `DATA_ENCRYPTION_KEY` as it was, and start the
web tier and the worker: the boot-time encrypt → decrypt sentinel and `prisma migrate status` must both pass.

## Proving it (what the drill checks)

The integration test makes a workspace with encrypted bible fields, a scene with versions, an audit trail and vectors,
dumps the integration database, restores it into a fresh database, and reads the copy back through the product's own
client (`createDatabase`: the encryption extension and row-level security):

| Check | How |
| --- | --- |
| Every row came back | each workspace-scoped table (from the Prisma schema) holds the same number of the workspace's rows |
| Encrypted text is the same and readable | the same `v2:` ciphertexts, which decrypt to the original text with the workspace's data key, unwrapped from the restored row under the same `DATA_ENCRYPTION_KEY` |
| The audit chain holds | `verifyAuditChain` recomputes every hash and finds the same chain, unbroken |
| Row-level security holds | every policy (`pg_policies`) and every FORCE RLS table is there, and another workspace's context reads none of the workspace's rows |
| The append-only triggers hold | a DELETE of an audit row or a scene version is still refused |
| Vectors are the same | every embedding equal, and a nearest-neighbour search answers the same |

**The tools.** `pg_dump` and `pg_restore` must be the server's major version. CI's Test job sets
`PG_TOOLS_CONTAINER=ci-postgres`, so the drill runs them inside the Postgres container the job started (exactly the
image's); locally they are taken from `PATH` and their version is checked. Missing tools fail the test, with the
reason: an integration test never skips.

## A drill by hand

Once a quarter, and after any change to the image, the schema's extensions or the key handling: restore the newest
production backup into a scratch database on a separate host, start the application against it with production's
`DATA_ENCRYPTION_KEY`, sign in as a test OWNER, open a book and a scene (the text decrypts), and run
`verifyAuditChain` for one workspace. Record the date, the backup's age and the time the restore took.

## Production backups (7.4; the VM)

On the production VM (`docs/deployment.md`) every environment is backed up **nightly** by a systemd timer
(`inkquisitor-backup@<env>.timer`: production 01:41 UTC, staging 02:41 UTC, `Persistent=true` so a night missed while
the VM was down runs at boot) and **before every apply** (`deploy/vm-apply/remote.sh`: a failed backup stops the
apply before anything is migrated). `deploy/backup/backup.sh <env>` writes, under
`/var/lib/inkquisitor/backups/<env>/<UTC timestamp>/`:

| File | What it is |
| --- | --- |
| `db.dump.age` | `pg_dump --format=custom` of the environment's database, encrypted with [age](https://age-encryption.org) to the recipients file |
| `storage.tar.age` | the `storage` volume (exports, covers), encrypted the same way |
| `manifest.json` | counts and hashes only: each file's size and SHA-256, the applied migrations, and the row count of every table but the evidence room's (below) **in the dump's own snapshot** |

The counts are exactly the dump's rows: one session opens a REPEATABLE READ transaction, exports its snapshot, and
counts every table but the evidence room's while `pg_dump --snapshot` reads under the same snapshot. Nothing in the manifest or the output is
author text, an id or a value.

Then it copies the directory to the **S3-compatible remote** with `rclone copy --immutable`, deletes remote backups
older than `BACKUP_RETENTION_DAYS` (default and maximum **35**, at least 7: the privacy policy names 35, so the script
refuses a longer retention; `DEFAULT_BACKUP_RETENTION_DAYS` and `MAX_BACKUP_RETENTION_DAYS` in the script),
keeps the newest `BACKUP_LOCAL_KEEP` (default **3**) on the VM, and, only when the copy left the VM, calls the
environment's heartbeat URL (the monitor that alerts when a night passes without one,
`docs/operations/monitoring.md`). With no remote configured the backup stays on the VM and says so every night, and
no heartbeat is sent: a VM-only backup is not a backup.

**What the backups do not hold**, on purpose: `DATA_ENCRYPTION_KEY` and the env files (in the owner's password
manager), the roles (recreated by the image's init script and the migrations), Redis and the images.
Nor the ROWS of the evidence room's tables (`Evidence…`, a study of a game, 17.1, D82): the dump keeps their
structure and none of their rows (`EVIDENCE_DUMP_EXCLUDE` in `src/lib/game/evidence/room.ts`, spelt the same in the
script), and the manifest counts none of them. The hosted service refuses every study, so they are empty there anyway.

### Setting up

Once, on the VM, as root (`deploy/env/backup.env.example` names everything):

1. Two age key pairs. The **owner's** (`age-keygen`), made and kept OFF the VM (a password manager and a printed copy):
   it is the one that restores after the VM is lost. The **drill's**, made on the VM
   (`age-keygen -o /opt/inkquisitor/env/backup-drill-identity.txt`, mode 0600): the automated drill decrypts with it.
   Both public keys, one a line, in `/opt/inkquisitor/env/backup-recipients.txt`.
2. An S3-compatible bucket with an access key limited to it, configured as an rclone remote in
   `/opt/inkquisitor/env/rclone.conf` (mode 0600). Turn on versioning or object lock if the provider offers it, so a
   compromised VM cannot destroy the history.
3. `/opt/inkquisitor/env/backup.env` (mode 0600) from the example: the recipients and identity files, the remote,
   retention, and the heartbeat URLs from the monitoring provider.
4. Run one now: VM apply, `backup-now`, then `restore-drill`.
5. Once the drill passes, set `BACKUPS_IN_SERVICE` to true in `src/lib/legal/backups.ts` in a reviewed pull request:
   the privacy page's backup sentence and the launch checklist read it.

The VM holds the drill's secret key, so the VM can read its own backups; that is no new exposure (the VM holds the
live database and `DATA_ENCRYPTION_KEY`). What the remote holds is unreadable without one of the two keys AND, for
author text, `DATA_ENCRYPTION_KEY`.

## The automated drill (7.4)

The **VM apply** workflow's `restore-drill` action (or `deploy/backup/restore-drill.sh <env>` on the VM) proves the
newest backup can be restored, without touching anything that serves:

1. Takes the newest backup from the remote (or the VM's own copies when there is no remote) and checks every file
   against the manifest's SHA-256.
2. Decrypts the dump with the drill's key and restores it into a **scratch** Postgres: the production Postgres image,
   on its own internal network, with an anonymous volume.
3. Runs `dist/restore-verify.mjs` from the **backup's own app image** against it, with the environment's
   `DATA_ENCRYPTION_KEY`: every migration of the manifest applied; every table the manifest counts holding its count;
   for every workspace (up to `RESTORE_VERIFY_WORKSPACES_MAX`, 500, then the cut is named) its data key unwraps and
   its audit chain verifies (`verifyAuditChain`). It prints counts and `VERIFIED`, never a row.
4. Lists the stored-objects archive (it decrypts and every entry reads).
5. Destroys everything it made: the container, the volume, the network and the decrypted dump; then records the
   drill's date and calls `BACKUP_DRILL_HEARTBEAT_URL`.

**Why not into staging.** Staging runs `AI_RETENTION_MODE=standard-beta`, and people other than authors sign in to
it; a production backup restored there would send real author text to the model under standard retention and show it
to whoever can sign in. The drill proves the backup on the same VM with the same images, and serves nothing.

Run it monthly, after every change to the backup scripts, the Postgres image or the key handling, and before launch
(the launch checklist's `backup-restore` record names its date). The CI drill above still runs on every build: it
proves the procedure; this one proves production's actual backups.

## Restoring production

When the database is lost or corrupted (not for a bad deploy: that is a rollback, `docs/deployment.md`):

1. **Stop the app**, so nothing writes: on the VM, stop the `web`, `worker` and `exporter` services of the
   environment (the monitors will page; say so on the status page).
2. **Fetch** the backup to restore (`rclone copy offsite:<bucket>/production/<stamp> …`), check the SHA-256s against
   its manifest, and **decrypt** with an age key (`age -d -i <key> -o db.dump db.dump.age`): the drill's key on the
   VM, or the owner's offline key on a new VM.
3. **Restore** into a fresh database in the environment's Postgres (`createdb --template=template0 …`, then
   `pg_restore --exit-on-error` as in "Restoring" above, from inside the `postgres` container), and the storage
   archive into the `storage` volume.
4. **Point** the stack at it (rename the databases, or set the database name), keep `DATA_ENCRYPTION_KEY` exactly as
   it was, and apply the release that made the backup (its commit is in `/opt/inkquisitor/production/current-commit`,
   or the newest that only added migrations after it: migrations go forward).
5. **Verify**: `/api/readyz`, the start-up sentinel, the VM check's `health`, then run the drill against the
   restored copy's next backup. Everything written after the backup's time is lost; tell the affected authors.

After losing the VM entirely, the same with a new VM set up as in `docs/deployment.md`, "First-time setup",
restoring the env files from the owner's password manager and decrypting with the owner's offline age key.
