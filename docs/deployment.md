# Deployment: production and staging

Subphase 7.4 (decision D47). This is the operator's guide to running Inkquisitor: what runs where, how a commit gets
there, how it is rolled back, and what the owner sets up once. It is internal: the help site publishes `docs/user/`
only (`site/manifest.json`), and nothing here is a secret: no address, account, key or token appears in this
repository. The companions are `docs/backup-restore.md` (backups and the restore drill),
`docs/operations/monitoring.md` (probes, alerts, the status page) and `docs/operations/incident-response.md`.

## What runs where

**One VM running Docker Compose** (D47). The provider is not named and nothing depends on it. The stack's structure is
one repository file, `deploy/docker-compose.prod.yml`, **canonical**: it reaches the VM only through `deploy/apply.sh`,
never by editing the host copy, and `deploy/check-drift.sh` reports any difference.

The same file runs as **two Compose projects**, production and staging, so staging mirrors production by construction:

| | Production | Staging |
| --- | --- | --- |
| Project | `inkquisitor-production` | `inkquisitor-staging` |
| Address | `https://prosveta.club` (`www.` redirects) | `https://staging.prosveta.club` (`noindex`) |
| Env file | `/opt/inkquisitor/env/production.env` | `/opt/inkquisitor/env/staging.env` |
| Data | its own volumes, database, Redis, keys | its own; never a copy of production's |
| Model retention | `zdr` (the launch checklist refuses anything else) | `standard-beta` allowed (D5) |
| Nightly backup | 01:41 UTC | 02:41 UTC |

`status.prosveta.club` is not on the VM: it is the hosted status page (`docs/operations/monitoring.md`), so it stays up
when the VM does not. Mail is sent from `noreply@prosveta.club` through the SMTP service named in each env file.

Each project runs these services (memory limits from the compose file; a project needs about 14 GB at its limits):

| Service | Image | What it is |
| --- | --- | --- |
| `web` | `ghcr.io/rodnapamet/inkquisitor:sha-<commit>` | the Next.js server; never migrates (`MIGRATE_ON_START=0`) |
| `worker` | the same image | the BullMQ worker; registers every scheduled job (there is no separate scheduler) |
| `exporter` | `ghcr.io/rodnapamet/inkquisitor-exporter:sha-<commit>` | the export builder, sandboxed (`docs/exporter-sandbox.md`) |
| `migrate` | the app image, `tools` profile | `prisma migrate deploy`, run once by an apply, never left running |
| `postgres` | `inkquisitor-postgres`, immutable tag and digest | PostgreSQL 16 with pgvector (D7) |
| `pgbouncer` | pinned by version and digest | transaction pooling for the app (`DATABASE_URL`) |
| `redis` | pinned | queues and rate-limit counters, password-protected |
| `clamav` | pinned | the upload scan |
| `tei` | pinned | the embedding model, nomic-embed-text-v1.5 at `TEI_MODEL_REVISION` (D8, D41) |
| `caddy` | pinned, `edge` profile, production project only | TLS for both environments; the only published ports (80, 443) |

Caddy reaches each environment's `web` over one external network, `inkquisitor-edge`, where they answer as
`web-production` and `web-staging`; nothing else joins it. Every other port is internal. There is **no Watchtower**:
an image changes only when an apply names a new commit, so what runs is always a commit somebody chose.

## The VM

Prerequisites, installed by the operator once (the preflight refuses without them): Docker Engine with the Compose
plugin, `curl`, `jq`, `age`, `rclone` (when backups leave the VM, which they should), `sha256sum`. A user for
deployments with passwordless `sudo` (Docker is root-equivalent; treat its key as root's). A firewall admitting 80 and 443 from
anywhere, 443/udp for HTTP/3, and SSH only from where the operator and the workflows connect.

```
/opt/inkquisitor/
  env/production.env, staging.env       each environment's env file (root, 0600; never in git)
  env/backup.env, backup-*.txt, rclone.conf  the backups' configuration and keys (docs/backup-restore.md)
  releases/<commit>/                     a release: exactly deploy/deploy-set.txt from that commit, never edited
  production/current -> releases/<sha>   what production runs; current-commit, previous, previous-commit
  staging/current    -> releases/<sha>
/var/lib/inkquisitor/backups/<env>/      the newest local backups;  /var/lib/inkquisitor/state/  last-success stamps
/var/log/inkquisitor/                    each apply's full tool output (root only)
```

The five newest releases are kept (`KEEP_RELEASES`); the current and previous of each environment are never pruned.

## The env file

Each environment's runtime configuration is one file in **Docker Compose's env-file format**, read twice by Compose
itself: as `--env-file` it fills the compose file's `${VAR:?…}` references, and as `env_file:` it is the app
containers' environment. `KEY=value` unquoted, or `KEY='value'` single-quoted and literal: no double quotes, no
`export`, no `$` or ` #` in an unquoted value. `deploy/env/production.env.example` and `staging.env.example` list every
name; copy one to the VM, `chmod 600`, owned by root, and fill it in. The preflight refuses a file that is not root
0600, that leaves a listed name empty, or that still holds a `CHANGE_ME`.

What the compose file sets itself is **not** in the env file and cannot be changed from it: the service addresses
(`DATABASE_URL`, `DIRECT_DATABASE_URL`, `REDIS_URL`, `CLAMAV_HOST`), local storage, `TRUSTED_PROXY_HOPS=1` (Caddy),
`SENTRY_ENVIRONMENT` (the environment's name) and the embedding model's five variables. The passwords written into
URLs (`POSTGRES_PASSWORD`, `REDIS_PASSWORD`) must be URL-safe: `openssl rand -hex 32`.

Judge a production env file before it is used, on a machine that holds it, never in CI:

```bash
npm run launch:check -- --env-file /path/to/production.env
```

The checklist reads the file exactly as Compose would and overlays the compose file's own `environment:` (so it judges
what the container will see), and its `compose-variables` gate refuses a missing stack secret or a password that is
not URL-safe.

## Images

The **App images** workflow (`.github/workflows/app-images.yml`) builds the app and exporter images on every push to
`main`, gates each with Trivy (CRITICAL, HIGH), and only then pushes them to GHCR tagged `sha-<40-hex commit>`. There
is no moving tag. An apply names a commit and the VM pulls that commit's images; a commit not on `main` has no images,
and `apply.sh` refuses it. If the packages are private, the VM logs in to GHCR once with a read-only token
(`docker login ghcr.io`; the token stays on the VM). The Postgres image is published by its own workflow
(`postgres-image.yml`) and pinned in the compose file by its per-build tag and digest; moving it is a reviewed diff.

## Deploying

An apply is **preflight by default**; `CONFIRM=1` acts. From a checkout with SSH to the VM:

```bash
ENVIRONMENT=staging    VM_SSH_TARGET=deploy@<vm> deploy/apply.sh                 # preflight main's HEAD on staging
ENVIRONMENT=staging    VM_SSH_TARGET=deploy@<vm> CONFIRM=1 deploy/apply.sh       # apply it
ENVIRONMENT=production VM_SSH_TARGET=deploy@<vm> COMMIT=<sha> CONFIRM=1 deploy/apply.sh
```

Or without a key on your machine: the **VM apply** workflow (`.github/workflows/vm-apply.yml`), dispatched from
`main`, with one action from a fixed list (`preflight`, `apply`, `rollback`, `backup-now`, `restore-drill`,
`retire-embeddings`) and the
environment (`staging`, `production`). It runs behind the GitHub `production` environment, whose required reviewer
(the owner) approves each run; it deploys exactly the dispatched commit (`github.sha`), and its log is public, so the
VM prints step names and states only (`APPLY_PUBLIC_LOG=1`; every tool's own output stays in `/var/log/inkquisitor/`).
A missing action is a pull request to `deploy/vm-apply/remote.sh`, never a free-text input.

What an apply does, in order, each step refusing rather than going on:

1. **Ship the release**: exactly the files of `deploy/deploy-set.txt` at the commit (`git archive`), uploaded and
   checked against its SHA-256 on the VM, unpacked once into `releases/<commit>/`.
2. **Preflight**: the tools; the env file (above); both images published; Compose accepts the configuration; what
   runs now and whether the compose file changed.
3. **Pull** the images.
4. **Back up** the environment (`deploy/backup/backup.sh`), unless it has never run. A failed backup stops the apply:
   nothing is migrated.
5. **Start the data services** (Postgres, PgBouncer, Redis) and wait for their health checks.
6. **Migrate**, forward-only: `prisma migrate deploy` in the one-off `migrate` service, BEFORE any new app container
   starts. The old containers keep serving while it runs, which is why every migration must be readable by the
   previous release (below).
7. **Roll** every service with `up --wait` (health checks), removing orphans.
8. **Verify** `/api/readyz` inside the web container, then through Caddy on the real hostname.
9. **Record** the release (`current`, and the one it replaced as `previous`), install the backup timer, prune.

**Order: staging first.** Apply a commit to staging, check it there, then apply the SAME commit to production.

## Releasing

The rules every release follows (the launch checklist's `release-procedure` gate points here):

- **Migrations only go forward.** A bad migration is fixed by the next migration, never rolled back. An apply runs
  them before the new app starts; nothing runs `migrate reset` or `db push` against a deployed database.
- **Each migration is readable by the release before it** (expand, then contract). The previous release serves while
  the migration runs, and a rollback runs the previous release against the migrated schema. So a column is added
  before code writes it, and dropped only in a later release once nothing reads it.
- **A new enum value ships in two deploys**: first the code that READS it (a client generated with it, every reader
  taught), then the code that WRITES it. A container on the previous image that meets a value its Prisma client was
  not generated with fails the whole read. Where a CHECK on a TEXT column can do the job instead, use that (7.H item
  10).
- **A rollback is the previous release's images and files, with no migration**: dispatch VM apply with `rollback`
  (or `ACTION=rollback CONFIRM=1 deploy/apply.sh`). It backs up first. It is safe exactly when the rules above were
  kept; otherwise the fix is forward. Restoring a backup is the last resort, and loses everything written since it
  (`docs/backup-restore.md`).
- **A release is a commit on `main`** with its images published, applied to staging first.

## Staging

Staging is the same compose file and images, run as its own project with its own env file, database, Redis, volumes,
keys and hostname on the same VM (the launch checklist's `staging` gate points here). Its rules:

- It holds **test data only**: never a copy of production's. It runs `AI_RETENTION_MODE=standard-beta`, which
  production refuses, and people other than authors sign in to it. The restore drill proves production's backups in a
  scratch database instead (`docs/backup-restore.md`, "The automated drill").
- Its keys are its own: a different `DATA_ENCRYPTION_KEY`, `AUTH_SECRET` and database password, Stripe in test mode,
  sign-in apps registered for its hostname.
- It is deployed first, with the same commit production will get.
- Caddy, which serves both, starts with production. Before production's first apply, staging is not reachable from
  outside (its own apply verifies readiness inside the container and says so).

## Drift

```bash
ENVIRONMENT=production VM_SSH_TARGET=deploy@<vm> deploy/check-drift.sh
```

Reads the running release's file hashes from the VM (the read-only `drift-manifest` check) and compares them with the
same files at the commit the VM says it runs; then says how far that commit is behind `main` and which deployed files
`main` has changed since. Exit 0: no drift. Exit 1: a file on the VM was edited, removed or added. Exit 2: it could not
tell. The fix for drift is never to edit the host copy back: a pull request, then an apply. The **VM check** workflow
(`.github/workflows/vm-check.yml`) runs the same read-only checks without a local key (`containers`, `health`,
`release`, `backups`, `disk`, `versions`, `drift-manifest`), behind the same `production` environment; its output is
public, so every check prints names, states and counts only (`embeddings` and `embedding-calibration` too:
revisions, counts and figures).

## Changing the configuration

An env file is the one thing on the VM edited by hand, by the owner over SSH: edit
`/opt/inkquisitor/env/<env>.env`, then apply the commit that is already running (VM apply, `apply`). Compose recreates
the containers whose configuration changed. The kill switches in `docs/operations/incident-response.md` are made this
way. Never put a value of it in an issue, a pull request or a workflow input.

## Switching the embedding model

D41, issue #89: production embeds with **nomic-embed-text-v1.5** (768 dimensions, its `search_query: ` /
`search_document: ` prefixes) in the `tei` service, at the model commit the env file pins (`TEI_MODEL_REVISION`). Its
vectors live under their own revision, which two revisions are never compared across (2.0). The switch from the stub
or an earlier model is:

1. **Deploy** with the model configured. From that moment every new row is embedded under the new revision by its
   own path, and search sees only what the new revision holds: thinner, never wrong.
2. **Backfill.** The `embedding-backfill` job (every ten minutes, bounded per tick) embeds every older row of every
   vector source model again under the new revision: questions and source chunks directly, elements, facts and
   answers through the minutely dispatcher. A workspace is VERIFIED only by a whole pass that found nothing to embed.
   Watch it with the **VM check** workflow's `embeddings` check (or `node dist/embeddings-admin.mjs status` in the
   web container), which prints the revision, how many workspaces are verified, and the vectors per revision.
3. **Retire** the old revision once that says `READY TO RETIRE`: the **VM apply** workflow's `retire-embeddings`
   action (`embeddings-admin.mjs retire-others --confirm`; by hand, `retire <old revision> --confirm` names one). It is
   refused until every live workspace is verified; each workspace's deletion is written to its own audit trail
   (`EMBEDDING_REVISION_RETIRED`, the revisions' short tags and a count). It cannot be undone, so it is its own act,
   never part of an apply. `embeddings-admin.mjs restart` starts every workspace's backfill again (after restoring a
   backup, say).
4. **Calibrate.** The near-duplicate thresholds and the retriever's top-k mean something only for the model that
   embedded them. The **VM check** workflow's `embedding-calibration` check (`node dist/embedding-calibration.mjs` in
   the web container, where TEI is reachable) embeds an original set (paraphrases that must match, near misses that
   must not, small retrieval cases) and prints, per target class, the interval of thresholds that separates the set
   (or OVERLAPS, with no proposal); recall at each k; and the p95 of a single query embedding against
   `EMBED_QUERY_P95_BUDGET_MS` (exit 1 when that gate fails). It writes nothing. A reviewed pull request turns a
   report into a `CALIBRATED_COSINE_THRESHOLDS` row (`src/lib/interview/dedupe-thresholds.ts`) with the report as its
   evidence, or the operator sets `DEDUPE_COSINE_THRESHOLDS`; until then every revision reads the uncalibrated default
   and says so, and the launch checklist's `embeddings-switch` record stays open. The retrieval cases are few, so
   their recall@k is a check that nothing is badly wrong, not a measurement of the right k: `FACTS_TOP_K` stays 24
   until a larger set says otherwise. **No number in this repository was calibrated against the production model**:
   TEI could not be run where 7.4 was built.

## First-time setup, in order

The owner's actions, once:

1. **Provision the VM** (size: "Owner questions" below), install the prerequisites, create the deployment user, set the
   firewall.
2. **DNS**: `prosveta.club`, `www.prosveta.club` and `staging.prosveta.club` to the VM (A and AAAA);
   `status.prosveta.club` as a CNAME to the status page provider. Mail: the SMTP provider's SPF, DKIM and DMARC records
   for `prosveta.club`.
3. **GitHub**: the `production` environment with the owner as required reviewer and deployment branches limited to
   `main`; in it the secret `VM_SSH_PRIVATE_KEY` (a key made for the workflows, its public half in the deployment
   user's `authorized_keys`) and the variables `VM_SSH_TARGET` (`user@host`) and `VM_SSH_KNOWN_HOSTS` (the VM's host
   key line, `ssh-keyscan`, checked against the VM's own console). The App images workflow needs `packages: write`
   only, which it asks for.
4. **GHCR access on the VM** if the packages are private: `docker login ghcr.io` with a read-only token.
5. **Env files**: `staging.env` and `production.env` from the examples, root 0600, every value filled (fresh secrets
   for each; `DATA_ENCRYPTION_KEY` also kept in the owner's password manager, apart from the backups). Judge
   `production.env` with `npm run launch:check -- --env-file …`.
6. **Backups**: `backup.env`, the age keys and rclone's remote (`docs/backup-restore.md`, "Setting up").
7. **Deploy staging**: VM apply, `preflight` then `apply`, environment `staging`.
8. **Deploy production** the same way. Caddy starts with it and obtains the certificates.
9. **Monitoring**: the monitors, heartbeats, Sentry alert rules and status page (`docs/operations/monitoring.md`), and
   a test alert of each kind.
10. **Prove the backups**: VM apply, `restore-drill`, production.
11. **The embedding switch** (above), then the launch checklist's records.

## Owner questions

Each has a conservative default in the repository, behind a named constant or a value the operator sets; the
recommendation is what 7.4 would choose.

| Question | Options | Default now | Recommendation |
| --- | --- | --- | --- |
| VM size | 8 vCPU / 32 GB (both stacks at their limits); 4 vCPU / 16 GB with staging stopped when idle | none (the operator provisions) | 8 vCPU, 32 GB, 160 GB SSD: two projects' limits add to about 28 GB, ClamAV and TEI being the large ones |
| TEI on the same VM | in each project (now); one shared TEI; a separate host | one per project, 3 GB each | keep it per project: staging cannot then load production's embedding service, and the model is small |
| Backup retention | 14, 35, 90 days off-site | `DEFAULT_BACKUP_RETENTION_DAYS` 35, `DEFAULT_BACKUP_LOCAL_KEEP` 3 | 35 days: a month plus a margin to notice a silent corruption; longer only if the privacy policy says so |
| Off-site storage | any S3-compatible provider in the EU | none named; `BACKUP_REMOTE` is the operator's | an EU provider different from the VM's, with object lock or versioning on the bucket |
| Staging and production data | staging never holds production data (now); a scrubbed copy | never | keep it: staging runs standard retention and other people sign in there |
| GHCR package visibility | public; private with a read-only token on the VM | either works | private, with the token on the VM only |
| The query-embedding latency budget | `EMBED_QUERY_P95_BUDGET_MS` | 300 ms | keep, and revisit once the calibration report has a real p95 |
| The retrieval recall target | `TOP_K_RECALL_TARGET` | 0.95 | keep |
| The backfill's pace | `EMBEDDING_BACKFILL_*` (50 workspaces, 1,024 texts a tick, every ten minutes) | as named | keep: about 150,000 texts a day on a CPU TEI, without starving the ordinary paths |
