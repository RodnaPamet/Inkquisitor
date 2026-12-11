# Deployment: the Mac Mini, and the VM later

> **Read this first: there are no backups.** While Inkquisitor is self-hosted on the Mac Mini (decision D47, owner
> decisions of 2026-12-11) **no backup of the database is taken, scheduled or kept anywhere else**. A single disk
> failure, a lost or stolen machine, or a mistaken `docker volume rm` can lose **every author's data**: every book,
> bible, manuscript and answer, with no way back. The backup tooling stays in the repository, switched off on the Mac
> (`BACKUPS_IN_SERVICE` is false in `src/lib/legal/backups.ts`), and the launch checklist's `backup-restore` gate
> fails until backups are in service. A suggestion that is **not** a product claim and that nothing in the repository
> relies on: point macOS Time Machine at a disk that holds a copy of OrbStack's Docker volumes (below, "A copy of the
> volumes"). It is better than nothing; it is not a tested backup.

Subphase 7.4 (decision D47). This is the operator's guide to running Inkquisitor: what runs where, how a commit gets
there, how it is rolled back, and what the owner sets up once. It is internal: the help site publishes `docs/user/`
only (`site/manifest.json`), and nothing here is a secret: no address, account, key or token appears in this
repository. The companions are `docs/backup-restore.md` (backups, off for now, and the restore drill),
`docs/exporter-sandbox.md` (what the exporter's container must allow, OrbStack included),
`docs/operations/monitoring.md` (probes, alerts, the status page) and `docs/operations/incident-response.md`.

## What runs where

**The primary host is a Mac Mini** (Apple Silicon, arm64) running [OrbStack](https://orbstack.dev) with Docker
Compose. It publishes **no port** to the network and has no public address: a **Cloudflare Tunnel** (`cloudflared`)
dials out to Cloudflare, which terminates TLS for `prosveta.club` and forwards each request through the tunnel to the
web service. There is **one environment, production; there is no staging** while the service is self-hosted (the
launch checklist's `staging` record stays open). **A VM** running the same Compose stack is the later target: its
scripts, workflows and sections below stay in the repository and are tested, but nothing runs there today.

The stack's structure is one repository file, `deploy/docker-compose.prod.yml`, **canonical** on both hosts: it
reaches a host only through `deploy/apply.sh`, never by editing the host copy, and `deploy/check-drift.sh` reports any
difference. The Mac Mini adds one small override, `deploy/docker-compose.mac.yml`, holding only what differs there:

| | Mac Mini (now) | VM (later) |
| --- | --- | --- |
| Compose files | `docker-compose.prod.yml` + `docker-compose.mac.yml` | `docker-compose.prod.yml` |
| Projects | `inkquisitor-production` | `inkquisitor-production`, `inkquisitor-staging` |
| In front of `web` | Cloudflare's edge, then `cloudflared` (no published port) | Caddy (`edge` profile), ports 80 and 443 |
| TLS | ends at Cloudflare | Caddy's own certificates |
| TEI image | the `cpu-arm64-1.10.1` tag | the `cpu-1.10.1` tag (same release and model) |
| Root | `~/inkquisitor` (`INKQ_ROOT`), the user's own | `/opt/inkquisitor`, root's |
| Deploys | `deploy/apply.sh` run on the Mac itself | `deploy/apply.sh` over SSH, or the VM apply workflow |
| Backups | **off** (D47) | nightly, encrypted, off-site, 35 days (`docs/backup-restore.md`) |

`status.prosveta.club` is the hosted status page (`docs/operations/monitoring.md`), not on either host, so it stays up
when the host does not. Mail is sent from `noreply@prosveta.club` through the SMTP service named in the env file.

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
| `clamav` | `clamav/clamav-debian`, pinned | the upload scan (the Debian image: the Alpine one has no arm64 build) |
| `tei` | pinned | the embedding model, nomic-embed-text-v1.5 at `TEI_MODEL_REVISION` (D8, D41) |
| `cloudflared` | pinned, **Mac Mini only** | the Cloudflare Tunnel; dials out, publishes nothing |
| `caddy` | pinned, `edge` profile, **the VM's production project only** | TLS for both VM environments; the only published ports |

There is **no Watchtower**: an image changes only when an apply names a new commit, so what runs is always a commit
somebody chose.

### Why there is no Caddy on the Mac Mini

On the VM Caddy terminates TLS and is the one thing listening on the internet. On the Mac Mini Cloudflare does both:
TLS ends at its edge, and the only way in is the tunnel `cloudflared` holds open. What else Caddy did is already done
elsewhere: the app stamps its own CSP and security headers on every response (`src/lib/security/csp.ts`, the proxy and
`next.config.mjs`), each route bounds its own body (`readJsonBody`, `readBoundedBytes`), and Cloudflare compresses. A
second hop would add a container, a second certificate story and one more `X-Forwarded-For` entry to count, and
nothing it would do is not done. So the tunnel's origin is `http://web:3000` directly.

## The client's address

Every rate-limit tier keys on one client address, `clientIpFrom` (`src/lib/http/client-ip.ts`): the
`X-Forwarded-For` entry `TRUSTED_PROXY_HOPS` positions from the right. The compose file sets it to **1 on both hosts**,
and the env file cannot change it:

- **VM**: the client connects to Caddy, which appends the client's address. One hop.
- **Mac Mini**: the visitor connects to Cloudflare's edge, which appends the visitor's address to `X-Forwarded-For`;
  `cloudflared` forwards the request to `web` with the header **unchanged** (read in cloudflared 2026.11.1's source:
  its HTTP origin proxy sets only `Connection`, `User-Agent` and, with a host override, `X-Forwarded-Host`). So the
  rightmost entry is still the address Cloudflare saw. One hop.

`CF-Connecting-IP` is **not** read: on the VM nothing strips it, so any client could write it, and the hop count
already gives the right answer on both hosts. Whatever a client writes into `X-Forwarded-For` itself stays to the left
of the entry the app reads. `tests/unit/deploy/client-address-chain.test.ts` walks both chains, a forged header
included, and names the cloudflared version it was read at; moving the cloudflared pin re-reads it. In the Cloudflare
dashboard, leave **"Remove visitor IP headers"** (a Managed Transform) **off**: with it on, the header would lose the
visitor's address and every visitor would share Cloudflare's.

## The Mac Mini

Prerequisites, installed by the owner once (the preflight refuses without them):

- **OrbStack**, with Docker and the Compose and buildx plugins it ships. Give its Linux machine memory for the whole
  stack (Settings → System → Memory limit: at least 16 GB, which on a 24 GB Mac leaves 8 for macOS; "Owner questions").
- **Bash 4.4 or later**: `brew install bash`. macOS ships bash 3.2, which every script here refuses by name. The
  scripts use only BSD tools otherwise (`shasum`, `stat -f`, `df -P`), so no GNU coreutils are needed.
- `git`, `curl` (macOS has both) and a clone of this repository.
- The Mac set to stay awake and to restart after a power failure (System Settings → Energy), and OrbStack to start at
  login, so a power cut ends with the service back.

```
~/inkquisitor/                            INKQ_ROOT (the owner's own user; Docker runs as them under OrbStack)
  env/production.env                      the env file (the owner's, mode 0600; never in git)
  releases/<commit>/                      a release: exactly deploy/deploy-set.txt from that commit, never edited
  production/current -> releases/<sha>    what runs; current-commit, previous, previous-commit
  log/                                    each apply's full tool output
```

The five newest releases are kept (`KEEP_RELEASES`); the current and previous are never pruned.

### The tunnel

Once, in the Cloudflare dashboard (Zero Trust → Networks → Tunnels), with `prosveta.club`'s DNS on Cloudflare:

1. **Create a tunnel** of type Cloudflared. Copy its **token** (the long string in the install command): it goes in
   the env file as `CLOUDFLARE_TUNNEL_TOKEN` and nowhere else. Do not run the install command: `cloudflared` runs in the
   stack.
2. **Public hostname**: `prosveta.club`, path empty, service **HTTP**, URL **`web:3000`**. Add `www.prosveta.club` to the
   same service (the app redirects it), or a Cloudflare redirect rule; "Owner questions".
3. Leave "Remove visitor IP headers" off (above). The tunnel is remotely managed: its routes live in the dashboard, so
   the stack holds only the token.

### Deploying on the Mac Mini

An apply is **preflight by default**; `CONFIRM=1` acts. On the Mac Mini, from the repository checkout, with `main`
fetched (`git fetch origin`):

```bash
DEPLOY_TARGET=mac ENVIRONMENT=production deploy/apply.sh                          # preflight HEAD's commit
DEPLOY_TARGET=mac ENVIRONMENT=production CONFIRM=1 deploy/apply.sh                # apply it
DEPLOY_TARGET=mac ENVIRONMENT=production COMMIT=<sha> CONFIRM=1 deploy/apply.sh   # a named commit on main
DEPLOY_TARGET=mac ENVIRONMENT=production ACTION=rollback CONFIRM=1 deploy/apply.sh
DEPLOY_TARGET=mac ENVIRONMENT=production deploy/check-drift.sh                    # is it running its commit's files?
DEPLOY_TARGET=mac ENVIRONMENT=production deploy/vm-check/check.sh containers      # any read-only check, locally
```

There is no SSH and no workflow: GitHub's runners cannot reach the Mac Mini, which accepts no inbound connection, and the owner runs the scripts on it. The
deployed commit's own `deploy/vm-apply/remote.sh` is piped to the same bash that runs `apply.sh`, with
`INKQ_HOST=mac`, so it is the same script as on the VM with the Mac's differences: the override file, no Caddy, no
staging, no backup step, readiness checked through the tunnel. `ACTION=backup-now` and `restore-drill` are refused
(backups are off). `retire-embeddings` works as on the VM.

### A copy of the volumes

**A suggestion, not a product claim.** OrbStack keeps the Docker volumes (the database, storage, Redis) inside its
data image, in the folder under `~/Library/Group Containers/` whose name ends `.dev.orbstack` (check OrbStack's
own documentation for where your version keeps it). Time Machine can copy that image to an external disk; check in
Time Machine's options that the folder is not excluded. A copy of a running database's disk is
crash-consistent at best: it may restore, it may not, and nothing here has tested it. It does not replace backups, and
the privacy policy does not mention it.

## The VM (later)

Prerequisites, installed by the operator once (the preflight refuses without them): Docker Engine with the Compose
and buildx plugins, `curl`, `jq`, `age`, `rclone` (when backups leave the VM, which they should), `sha256sum`. A user
for deployments with passwordless `sudo` (Docker is root-equivalent; treat its key as root's). A firewall admitting 80
and 443 from anywhere, 443/udp for HTTP/3, and SSH only from where the operator and the workflows connect.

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

On the VM the same compose file runs as **two projects**, production and staging, so staging mirrors production by
construction; Caddy (`edge` profile, started with production) reaches both `web` services over the external network
`inkquisitor-edge`, where they answer as `web-production` and `web-staging`.

```bash
ENVIRONMENT=staging    VM_SSH_TARGET=deploy@<vm> deploy/apply.sh                 # preflight main's HEAD on staging
ENVIRONMENT=staging    VM_SSH_TARGET=deploy@<vm> CONFIRM=1 deploy/apply.sh       # apply it
ENVIRONMENT=production VM_SSH_TARGET=deploy@<vm> COMMIT=<sha> CONFIRM=1 deploy/apply.sh
```

Or without a key on your machine: the **VM apply** workflow (`.github/workflows/vm-apply.yml`), dispatched from
`main`, with one action from a fixed list (`preflight`, `apply`, `rollback`, `backup-now`, `restore-drill`,
`retire-embeddings`) and the environment (`staging`, `production`). It runs behind the GitHub `production`
environment, whose required reviewer (the owner) approves each run; it deploys exactly the dispatched commit
(`github.sha`), and its log is public, so the VM prints step names and states only (`APPLY_PUBLIC_LOG=1`; every tool's
own output stays in `/var/log/inkquisitor/`). The **VM check** workflow runs the read-only checks the same way. A
missing action is a pull request to the host script, never a free-text input. On the VM, apply staging first, then
the same commit to production.

## The env file

The runtime configuration is one file per environment in **Docker Compose's env-file format**, read twice by Compose
itself: as `--env-file` it fills the compose files' `${VAR:?…}` references, and as `env_file:` it is the app
containers' environment. `KEY=value` unquoted, or `KEY='value'` single-quoted and literal: no double quotes, no
`export`, no `$` or ` #` in an unquoted value. `deploy/env/production.env.example` lists every name; copy it to
`~/inkquisitor/env/production.env` on the Mac Mini (owned by the owner's user, `chmod 600`) or
`/opt/inkquisitor/env/<env>.env` on the VM (root, 0600), and fill it in. On the Mac Mini it also holds
`CLOUDFLARE_TUNNEL_TOKEN`. The preflight refuses a file with the wrong owner or mode, a listed name left empty, a
`CHANGE_ME`, or (on the Mac Mini) no tunnel token.

What the compose file sets itself is **not** in the env file and cannot be changed from it: the service addresses
(`DATABASE_URL`, `DIRECT_DATABASE_URL`, `REDIS_URL`, `CLAMAV_HOST`), local storage, `TRUSTED_PROXY_HOPS=1` (above),
`SENTRY_ENVIRONMENT` (the environment's name) and the embedding model's five variables. The passwords written into
URLs (`POSTGRES_PASSWORD`, `REDIS_PASSWORD`) must be URL-safe: `openssl rand -hex 32`.

Judge the production env file before it is used, on the machine that holds it, never in CI:

```bash
npm run launch:check -- --env-file ~/inkquisitor/env/production.env
```

The checklist reads the file exactly as Compose would and overlays the compose file's own `environment:` (so it judges
what the container will see), and its `compose-variables` gate refuses a missing stack secret or a password that is
not URL-safe.

## Images

Every image the stack runs is **public on GHCR** (the owner's decision) and built for **linux/amd64 and linux/arm64**,
so the same tags run on the Mac Mini and on the VM:

- The **App images** workflow (`.github/workflows/app-images.yml`) builds the app and exporter images on every push to
  `main`, natively on an amd64 and an arm64 runner, gates each architecture's image with Trivy (CRITICAL, HIGH), pushes
  it as `sha-<commit>-<arch>`, and only then publishes the multi-platform `sha-<40-hex commit>` index over the two,
  checking that it names exactly both. There is no moving tag. An apply names a commit and the host pulls that
  commit's images; a commit not on `main` has no images, and `apply.sh` refuses it.
- The **Postgres image** workflow (`postgres-image.yml`) builds `inkquisitor-postgres` the same way (both
  architectures, smoke test and Trivy each) and publishes a per-build tag whose index covers both. The compose file
  pins it by that tag and the index's digest; moving the pin is a reviewed diff. **The pin in the repository today is
  amd64-only** (it predates the arm64 build): until the first multi-architecture build is published and a pull request
  moves the pin to its index, the Mac Mini's preflight refuses it by name.
- Third-party images are pinned by version and digest, each a multi-platform index with an arm64 build, except TEI,
  whose arm64 build is a tag of its own (`cpu-arm64-1.10.1`, pinned in the Mac override; same release, model and
  revision, so production embeds with TEI on both hosts and never with the stub).

The preflight inspects every image with `docker buildx imagetools` and refuses one that has no build for the host's
architecture, rather than letting Docker pull an emulated one. The packages must be made public once in GitHub
(Packages → each package → Package settings → Change visibility); then no host needs a registry login.

## What an apply does

In order, each step refusing rather than going on:

1. **Ship the release**: exactly the files of `deploy/deploy-set.txt` at the commit (`git archive`), checked against its
   SHA-256 on the host, unpacked once into `releases/<commit>/`.
2. **Preflight**: the tools and their versions (bash 4.4); the env file (above); every image published with a build for
   the host's architecture; Compose accepts the configuration; what runs now and whether the compose files changed.
3. **Pull** the images.
4. **Back up** the environment (`deploy/backup/backup.sh`), on the VM only, unless it has never run. A failed backup
   stops the apply: nothing is migrated. **On the Mac Mini there is no backup step**: it says so, and the migration
   runs with no copy taken.
5. **Start the data services** (Postgres, PgBouncer, Redis) and wait for their health checks.
6. **Migrate**, forward-only: `prisma migrate deploy` in the one-off `migrate` service, BEFORE any new app container
   starts. The old containers keep serving while it runs, which is why every migration must be readable by the
   previous release (below).
7. **Roll** every service with `up --wait` (health checks), removing orphans.
8. **Verify** `/api/readyz` inside the web container, then from outside on the real hostname: through Caddy on the VM,
   through Cloudflare and the tunnel on the Mac Mini.
9. **Record** the release (`current`, and the one it replaced as `previous`), install the backup timer on the VM, prune.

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
- **A rollback is the previous release's images and files, with no migration**: `ACTION=rollback CONFIRM=1
  deploy/apply.sh` (with `DEPLOY_TARGET=mac` on the Mac Mini; the VM apply workflow's `rollback` on the VM, which backs
  up first). It is safe exactly when the rules above were kept; otherwise the fix is forward. On the Mac Mini there is
  no backup to fall back on: a migration that destroys data cannot be undone, so **read every migration in a release
  before applying it**.
- **A release is a commit on `main`** with its images published. With no staging, it is checked in CI and on the
  owner's development machine before it is applied.

## Staging

**There is no staging while the service is self-hosted on the Mac Mini** (D47): one machine, one environment. The
launch checklist's `staging` record stays open, and the default runbook above has no staging step. When the service
moves to the VM, staging is the same compose file and images run as its own project with its own env file, database,
Redis, volumes, keys and hostname (`staging.prosveta.club`, `noindex`), and these rules hold:

- It holds **test data only**: never a copy of production's. It runs `AI_RETENTION_MODE=standard-beta`, which
  production refuses, and people other than authors sign in to it.
- Its keys are its own: a different `DATA_ENCRYPTION_KEY`, `AUTH_SECRET` and database password, Stripe in test mode,
  sign-in apps registered for its hostname.
- It is deployed first, with the same commit production will get.

`deploy/apply.sh` and the host script refuse `staging` on the Mac Mini by name.

## Drift

```bash
DEPLOY_TARGET=mac ENVIRONMENT=production deploy/check-drift.sh                 # on the Mac Mini
ENVIRONMENT=production VM_SSH_TARGET=deploy@<vm> deploy/check-drift.sh         # the VM
```

Reads the running release's file hashes from the host (the read-only `drift-manifest` check) and compares them with
the same files at the commit the host says it runs; then says how far that commit is behind `main` and which deployed
files `main` has changed since. Exit 0: no drift. Exit 1: a file on the host was edited, removed or added. Exit 2: it
could not tell. The fix for drift is never to edit the host copy back: a pull request, then an apply. The read-only
checks (`containers`, `health`, `release`, `backups`, `disk`, `versions`, `drift-manifest`, `embeddings`,
`embedding-calibration`) run locally on the Mac Mini through `deploy/vm-check/check.sh`, and on the VM through the
**VM check** workflow, whose output is public, so every check prints names, states and counts only.

## Changing the configuration

The env file is the one thing on the host edited by hand, by the owner: edit it, then apply the commit that is already
running (`COMMIT=$(cat ~/inkquisitor/production/current-commit)` on the Mac Mini). Compose recreates the containers
whose configuration changed. The kill switches in `docs/operations/incident-response.md` are made this way. Never put
a value of it in an issue, a pull request or a workflow input.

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
   Watch it with the `embeddings` check (or `node dist/embeddings-admin.mjs status` in the web container), which
   prints the revision, how many workspaces are verified, and the vectors per revision.
3. **Retire** the old revision once that says `READY TO RETIRE`: `ACTION=retire-embeddings CONFIRM=1
   deploy/apply.sh` (`embeddings-admin.mjs retire-others --confirm`; by hand, `retire <old revision> --confirm` names
   one). It is refused until every live workspace is verified; each workspace's deletion is written to its own audit
   trail (`EMBEDDING_REVISION_RETIRED`, the revisions' short tags and a count). It cannot be undone, so it is its own
   act, never part of an apply. `embeddings-admin.mjs restart` starts every workspace's backfill again.
4. **Calibrate.** The near-duplicate thresholds and the retriever's top-k mean something only for the model that
   embedded them. The `embedding-calibration` check (`node dist/embedding-calibration.mjs` in the web container,
   where TEI is reachable) embeds an original set (paraphrases that must match, near misses that must not, small
   retrieval cases) and prints, per target class, the interval of thresholds that separates the set (or OVERLAPS, with
   no proposal); recall at each k; and the p95 of a single query embedding against `EMBED_QUERY_P95_BUDGET_MS` (exit 1
   when that gate fails). It writes nothing. A reviewed pull request turns a report into a
   `CALIBRATED_COSINE_THRESHOLDS` row (`src/lib/interview/dedupe-thresholds.ts`) with the report as its evidence, or
   the operator sets `DEDUPE_COSINE_THRESHOLDS`; until then every revision reads the uncalibrated default and says so,
   and the launch checklist's `embeddings-switch` record stays open. The retrieval cases are few, so their recall@k is
   a check that nothing is badly wrong, not a measurement of the right k: `FACTS_TOP_K` stays 24 until a larger set
   says otherwise. **No number in this repository was calibrated against the production model**: TEI could not be run
   where 7.4 was built. The arm64 and amd64 builds run the same model at the same revision, but their arithmetic is not
   bit-identical, so calibrate on the host that serves.

## First-time setup on the Mac Mini, in order

The owner's actions, once:

1. **Make the GHCR packages public** (`inkquisitor`, `inkquisitor-exporter`, `inkquisitor-postgres`): Packages → each
   → Package settings → Change visibility.
2. **Publish the multi-architecture Postgres image** once this change is on `main`: dispatch the Postgres image
   workflow, then merge the pull request that moves the compose file's pin to the new index (its digest is in the
   run's summary). Until then the preflight refuses the amd64-only pin on the Mac Mini.
3. **Install OrbStack**, give it memory (above), set it to start at login; set the Mac to restart after a power
   failure and never sleep. `brew install bash`.
4. **The tunnel** (above): create it, route `prosveta.club` (and `www.`) to `http://web:3000`, copy the token.
   Mail: the SMTP provider's SPF, DKIM and DMARC records for `prosveta.club`; `status.prosveta.club` as a CNAME to the
   status page provider.
5. **The env file**: `~/inkquisitor/env/production.env` from the example, the owner's user, mode 0600, every value
   filled with fresh secrets (`DATA_ENCRYPTION_KEY` also kept in the owner's password manager), plus
   `CLOUDFLARE_TUNNEL_TOKEN`. Judge it with `npm run launch:check -- --env-file …`.
6. **Deploy**: from the checkout on `main`, `DEPLOY_TARGET=mac ENVIRONMENT=production deploy/apply.sh`, read the
   preflight, then the same with `CONFIRM=1`. The apply ends by reading `/api/readyz` through the tunnel.
7. **Monitoring**: the monitors, Sentry alert rules and status page (`docs/operations/monitoring.md`), and a test alert
   of each kind. No backup heartbeat: there are no backups.
8. **Optionally, the Time Machine copy** above, knowing what it is and is not.
9. **The embedding switch** (above), then the launch checklist's records.

## First-time setup on the VM (later)

1. **Provision the VM** (size: "Owner questions"), install the prerequisites, create the deployment user, set the
   firewall.
2. **DNS**: `prosveta.club`, `www.prosveta.club` and `staging.prosveta.club` to the VM (A and AAAA), replacing the
   tunnel's records.
3. **GitHub**: the `production` environment with the owner as required reviewer and deployment branches limited to
   `main`; in it the secret `VM_SSH_PRIVATE_KEY` (a key made for the workflows, its public half in the deployment
   user's `authorized_keys`) and the variables `VM_SSH_TARGET` (`user@host`) and `VM_SSH_KNOWN_HOSTS` (the VM's host
   key line, `ssh-keyscan`, checked against the VM's own console).
4. **Env files**: `staging.env` and `production.env` from the examples, root 0600, every value filled.
5. **Backups**: `backup.env`, the age keys and rclone's remote (`docs/backup-restore.md`, "Setting up"), and
   `BACKUPS_IN_SERVICE` set to true in a reviewed pull request once the first restore drill passes.
6. **Deploy staging**, then **production** (VM apply, `preflight` then `apply`). Caddy starts with production.
7. **Move the data**: a `pg_dump` of the Mac Mini's database and a copy of its storage volume, restored as in
   `docs/backup-restore.md`, "Restoring production", with the same `DATA_ENCRYPTION_KEY`.
8. **Prove the backups**: VM apply, `restore-drill`, production. **Monitoring**: the backup heartbeats too.

## Owner questions

Each has a conservative default in the repository, behind a named constant or a value the operator sets; the
recommendation is what 7.4 would choose.

| Question | Options | Default now | Recommendation |
| --- | --- | --- | --- |
| The Mac Mini's memory | 16, 24, 32 GB | none | 32 GB: the stack's limits add to about 14 GB, and OrbStack's machine shares the Mac with macOS; on 16 GB lower TEI's and ClamAV's limits first |
| Where the Mac Mini is | the country it sits in | "not yet confirmed" on the sub-processor page | name the country: the privacy policy's transfers section and the hosting row should say where author data is stored |
| A dump before each migration on the Mac Mini | none (now); a local `pg_dump` kept on the Mac | none: backups are off (D47) | a local, unencrypted-at-rest-by-us dump is still author data on one disk; decide it with the backups question, not apart from it |
| `www.prosveta.club` | a second public hostname on the tunnel (the app redirects); a Cloudflare redirect rule | none set | a redirect rule at Cloudflare: one origin, and a request never reaches the Mac for a redirect |
| DAST target | the Mac Mini's production; none until staging exists | none | none against production: a scan writes data; run it against a local stack until there is a staging |
| VM size (later) | 8 vCPU / 32 GB (both stacks); 4 vCPU / 16 GB with staging stopped when idle | none | 8 vCPU, 32 GB, 160 GB SSD: two projects' limits add to about 28 GB |
| Backup retention (once on) | 14, 35, 90 days off-site | 35 days, which is also the maximum `backup.sh` accepts | 35 (decided, D47): the privacy policy names it |
| Off-site storage (once on) | any S3-compatible provider in the EU | none named; `BACKUP_REMOTE` is the operator's | an EU provider different from the host's, with object lock or versioning on the bucket |
| The query-embedding latency budget | `EMBED_QUERY_P95_BUDGET_MS` | 300 ms | keep, and revisit once the calibration report has a real p95 from the Mac Mini |
| The retrieval recall target | `TOP_K_RECALL_TARGET` | 0.95 | keep |
| The backfill's pace | `EMBEDDING_BACKFILL_*` (50 workspaces, 1,024 texts a tick, every ten minutes) | as named | keep |
