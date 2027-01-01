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
web service. It runs in Bulgaria (EU) on infrastructure the operator, Inflect EOOD, operates itself: no hosting
company processes the data, and nothing leaves the European Economic Area for hosting (the public pages say so and
name no premises). There is **one environment, production; there is no staging** while the service is self-hosted (the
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
| Memory caps | 11.25 GB in all (the Mac file; "Memory" below; owner decision 16) | about 14.3 GB a project |
| ClamAV's `clamd.conf` | `deploy/clamav/clamd.conf`, bound read-only: the signature reload is not concurrent (owner decision 9; "Memory") | the image's own: the concurrent reload |
| Deploys | `deploy/apply.sh` run on the Mac itself | `deploy/apply.sh` over SSH, or the VM apply workflow |
| Backups | **off** (D47); a local dump before each migration, not a backup | nightly, encrypted, off-site, 35 days (`docs/backup-restore.md`) |

`status.prosveta.club` is the hosted status page (`docs/operations/monitoring.md`), not on either host, so it stays up
when the host does not. Mail is sent from `noreply@prosveta.club` through the SMTP service named in the env file.

Each project runs these services (memory limits from the compose file: a VM project needs about 14.3 GB at its limits;
the Mac Mini's own lower limits are in "Memory" below):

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

- **OrbStack**, with Docker and the Compose and buildx plugins it ships. Give its Linux machine **12 GB** (Settings →
  System → Memory limit) on the 16 GB Mac Mini; "Memory" below. Turn its **container access off** ("OrbStack's
  container access" below): the preflight refuses to go on while it is on.
- **Bash 4.4 or later**: `brew install bash`. macOS ships bash 3.2, which every script here refuses by name. The
  scripts use only BSD tools otherwise (`shasum`, `stat -f`, `df -P`), so no GNU coreutils are needed.
- `git`, `curl`, `nc` (macOS has all three) and a clone of this repository **outside the deploy root**: for example
  `~/src/Inkquisitor`, never `~/Inkquisitor`. A plain `git clone` in the home directory makes `~/Inkquisitor`, which
  macOS's case-insensitive disk treats as `~/inkquisitor`, the deploy root, and there the env files, the tunnel's
  token and the dumps would be untracked files in a public repository's checkout. Every action refuses a deploy root
  inside a git work tree. A host set up before that rule, with the checkout and the root in one directory, moves the
  CHECKOUT out (clone afresh elsewhere, then remove `.git` and the tracked files from `~/inkquisitor`, keeping `env/`,
  `releases/`, `production/`, `dumps/` and `log/`: the release links name absolute paths, so the root itself stays put).
- `age` (`brew install age`) and your age public key in `~/inkquisitor/env/dump-recipients.txt`: the pre-migration
  dump is always encrypted, and the preflight refuses an apply without either (below).
- The Mac set to stay awake and to restart after a power failure (System Settings → Energy), and OrbStack to start at
  login, so a power cut ends with the service back.

```
~/inkquisitor/                            INKQ_ROOT (the owner's own user; Docker runs as them under OrbStack)
  env/production.env                      the app's env file (the owner's, mode 0600; never in git)
  env/cloudflared.env                     the tunnel's token alone (the owner's, mode 0600; never in git)
  env/dump-recipients.txt                 the age public key(s) every pre-migration dump is encrypted to (required)
  dumps/production/                       the pre-migration dumps, encrypted (mode 600; not backups; "The pre-migration dump")
  releases/<commit>/                      a release: exactly deploy/deploy-set.txt from that commit, never edited
  production/current -> releases/<sha>    what runs; current-commit, previous, previous-commit
  production/mounts/                      the files a container binds (Postgres's init script, ClamAV's clamd.conf;
                                          the Caddyfile is copied too), copied from the release at each apply to a path
                                          no release moves
  log/                                    each apply's full tool output
```

The five newest releases are kept (`KEEP_RELEASES`); the current and previous are never pruned.

### The tunnel

Once, in the Cloudflare dashboard (Zero Trust → Networks → Tunnels), with `prosveta.club`'s DNS on Cloudflare:

1. **Create a tunnel** of type Cloudflared. Copy its **token** (the long string in the install command): it goes in
   `~/inkquisitor/env/cloudflared.env` as `TUNNEL_TOKEN` (from `deploy/env/cloudflared.env.example`, mode 0600) and
   nowhere else. Only the `cloudflared` container reads that file, so the app's containers never hold the token, and
   the preflight refuses an app env file that carries it. Do not run the install command: `cloudflared` runs in the
   stack.
2. **Public hostname**: `prosveta.club`, path empty, service **HTTP**, URL **`web:3000`**. That is the tunnel's only
   hostname.
3. **`www.prosveta.club` is a Cloudflare redirect rule**, never a second hostname on the tunnel (owner decision,
   2026-12-11): a proxied DNS record for `www` (its target is never asked: the rule answers first, so Cloudflare's
   documented placeholder target will do), and Rules → Redirect Rules → a single redirect from `www.prosveta.club/*` to
   `https://prosveta.club/${1}`, status 301, query string kept. The app does not redirect `www` itself: a request for
   it never reaches the Mac Mini.
4. Leave "Remove visitor IP headers" off (above). The tunnel is remotely managed: its routes live in the dashboard, so
   the stack holds only the token.

### Cloudflare settings that must stay off

The privacy page says there are no analytics or tracking cookies, and that the pages are the app's own. Some of
Cloudflare's features, several of them on by default on a new zone, would make that untrue by changing pages at the
edge or setting cookies. In the dashboard for `prosveta.club`, keep each of these **off**:

| Setting (dashboard location may move) | Why it stays off |
| --- | --- |
| **Web Analytics / Real User Monitoring** (Analytics & Logs → Web Analytics; Speed → "RUM") | injects a beacon script from `static.cloudflareinsights.com` into every page; the CSP would refuse it, and the no-analytics guard refuses its host in the CSP |
| **Rocket Loader** (Speed → Optimization) | rewrites every page's scripts; breaks the CSP's nonces |
| **Email Address Obfuscation** (Scrape Shield) | rewrites addresses in the HTML and adds a script |
| **Bot Fight Mode** and **Super Bot Fight Mode** (Security → Bots) | sets cookies and may answer visitors with a JavaScript challenge |
| **JavaScript detections** (Security → Bots) | injects a script into pages |
| **Browser Integrity Check**, **"I'm Under Attack" mode**, and any WAF or rate-limiting rule whose action is a **challenge** (Security → Settings, WAF) | a challenge sets `cf_clearance`; keep challenges off, or a rule's action at Block |
| **Automatic HTTPS Rewrites**, **Mirage**, **Polish**, **Zaraz** and any **Snippet** or **Worker** on the zone | each rewrites a response or adds a script or cookie |
| **Caching** beyond the default (Cache Rules, "Cache Everything") | a page or a download of an author's would be kept at the edge |

Even with all of them off, Cloudflare may still set its security cookie `__cf_bm`, and `cf_clearance` if any challenge
is ever answered; the privacy page names both as strictly necessary security cookies (7.4 review, owner's wording
choice: name them rather than claim they cannot appear). Check the zone against this table after any Cloudflare plan
change.

### OrbStack's container access

By default OrbStack lets the Mac itself reach every container directly: by its IP address, and by a name of the form
`<service>.<project>.orb.local` (or `<container>.orb.local`). That goes around the tunnel: from the Mac, or from
anything running on it, the web service would accept a request with a forged `X-Forwarded-For` (bypassing the rate
limits' client address), and TEI and ClamAV, which have no authentication at all, would answer anyone. Publishing no
port does not prevent it.

Turn it off, once, in OrbStack's settings (Settings → Network; the wording varies between versions): untick the
**container domains** (`.orb.local`) and the **direct access to containers by IP address** options, then restart
OrbStack. Keep port forwarding off as well: the stack publishes no port and needs none.

`deploy/apply.sh` checks the effect rather than the setting: the preflight, and the apply again after the roll, probe
every running service's port (`web` 3000, `tei` 8080, `clamav` 3310, `postgres` and `pgbouncer` 5432, `redis` 6379)
from the Mac by container IP and by both `.orb.local` names (`nc -z`), and refuse to go on, naming what answered, if
anything does. The first apply, before anything runs, says it will check after the roll.

### Memory

The Mac Mini has **16 GB** (owner, 2026-12-11). Give OrbStack's Linux machine **12 GB**; macOS keeps 4. The base
file's limits sum to about 14.3 GB, which does not fit, so `deploy/docker-compose.mac.yml` lowers five of them (web,
worker, Postgres, ClamAV and TEI) and adds the tunnel's, to a total of **11.25 GB** of caps (owner decision 16,
2026-12-26), leaving about 768 MB for OrbStack's own Linux if every container sat at its cap at once (they do not;
caps are not reservations):

| Service | VM | Mac Mini | What was cut |
| --- | --- | --- | --- |
| web | 2240m | 2112m | V8 heap 1024 → 896 MB; the source readers sit beside it (below) |
| worker | 1536m | 1088m | V8 heap 1024 → 768 MB |
| exporter | 2048m | 2048m | — |
| postgres | 2048m | 1024m | room for one author's data; `shared_buffers` stays the image's 128 MB |
| pgbouncer | 128m | 128m | — |
| redis | 512m | 512m | — |
| clamav | 3072m | 2176m | one engine at a time: its signature reload is not concurrent (below) |
| tei | 3072m | 2304m | `--max-batch-tokens` 3072 → 2560 (below) |
| cloudflared | — | 128m | — |

**What this costs, plainly.** ClamAV's own documentation ("Docker", "Memory (RAM) Requirements") puts its engine at
upwards of 1.2 GiB and a signature reload, which builds the new engine beside the old one, at upwards of 2.4 GiB for a
short period each day, with freshclam's test load of new signatures beside it; it recommends 3 to 4 GiB. The Mac Mini's
2176m is below that concurrent reload, so on the Mac Mini **the reload is not concurrent** (owner decision 9,
2026-12-22): `deploy/clamav/clamd.conf`, bound read-only over the image's own file, holds the image's settings and
`ConcurrentDatabaseReload no`. clamd then frees its engine before it loads the new signatures, so the daily reload holds
one engine, about 1.2 GiB, and **scanning pauses while it loads, for about a minute each day** (whenever freshclam has
fetched new signatures). An upload sent in that minute waits for its scan; the app gives a scan 30 seconds in which
clamd answers nothing (`CLAMAV_TIMEOUT`, `src/lib/storage/av-scan.ts`) and then refuses the upload, "The virus scan is
unavailable; try again shortly" (scanning is strict), so a sender tries again a minute later. An export whose file is
scanned in that minute fails the same way (`SCAN_UNAVAILABLE`) and is built again from the Exports page. The VM keeps
ClamAV's default, the concurrent reload, within its 3072m. The worker's heap is 768 MB (a prose check of 120,000
characters, the most one job reads, was measured holding about 30 MB of heap while it ran): a job that needs more fails
and is retried. TEI cuts one input to 2,560 tokens (3,072 on the VM); what a longer bible entry says after that is in
no vector, and word search still finds it. If the worker or ClamAV is killed more than rarely, the next things to drop
are: stop the exporter while no export is running (exports then wait), or move to a larger machine. TEI's 2304m is
256 MB more than the 2048m this budget first gave it, measured necessary (below), so the caps sum to 11.25 GB rather
than 11 (owner decision 16).

**What the reload that is not concurrent leaves open.** freshclam still test-loads each signature database it
downloads, in its own process inside the same container, before it replaces the old one (`TestDatabases`, on in the
image), and it does so while clamd still holds its engine: the day's peak is clamd's engine and that test load, not
clamd's engine alone. The image's own `freshclam.conf` says this "uses a lot of RAM" and that a system with limited RAM
running clamd "may need to set `TestDatabases no`". Owner decision 11 (2026-12-22) is to **measure it first**: before
the next Mac Mini apply, read ClamAV's peak after a day on which freshclam fetched new signatures (its log says which
databases it updated), and turn the test load off then (`FRESHCLAM_CONF_TestDatabases=no`, or a mounted
`freshclam.conf`) only if the peak passes the 2176 MB cap; until then nothing is changed. A peak read while the
concurrent reload is still on (a release before `clamd.conf`) holds that reload too, so it can only overstate what the
test load needs. The command: `docker exec inkquisitor-production-clamav-1 cat /sys/fs/cgroup/memory.peak`, in bytes
(read it again once the release with `clamd.conf` has run such a day). That figure is the
most the container has used since it started, every process in it together: clamd's first load, each of freshclam's
test loads beside clamd's engine (the one freshclam's first check makes at start-up included) and each daily reload. It
is therefore the day's real peak, the figure the `TestDatabases` question below needs, and never clamd's reload alone.
To watch clamd's reload by itself, keep `docker stats inkquisitor-production-clamav-1` open, ask clamd to reload
(`docker exec inkquisitor-production-clamav-1 clamdscan --reload`) while freshclam is between checks, and read the
highest use it shows until clamd's log says "Database correctly reloaded"; `memory.peak` is no help for that minute
alone, being the high-water mark of the container's whole life.

`clamd.conf` reaches the Mac Mini as every file a container binds does: in the deploy set, copied in place to
`<root>/production/mounts/` at each apply. clamd reads it only when it starts, so an apply that changes it recreates
the clamav container once the roll is done (unless the roll already did), and scanning waits while the new container
loads its signatures.

The exporter's Chromium may use up to 3 GB inside its sandbox
(`docs/exporter-sandbox.md`), which the container's 2 GB cap reaches first: a very large print interior fails as a
killed render rather than a named memory cap, on both hosts.

**The web container also reads source uploads, and is sized for them at their worst** (owner decision 4, 2026-12-22). A
source upload, a research attachment and a manuscript import are read in the web process: the PDF and Word readers are
threads of it, so their memory is the web container's, beside its V8 heap and Node's memory outside it. Each upload is
admitted before its route reads it: one at a time a workspace, and four in the process as long as their sizes, each
counted twice, stay within 80 MB (a further one is refused at once, "another file is being read just now"). Twice,
because the route copies the upload into a buffer of its own as it arrives, and the pieces it arrived in are freed only
when the runtime next collects them. Beside those, two small uploads (2 MB or less, such as a Markdown manuscript or a research note) have places and 8
MB of their own that no larger upload can take, so slow large uploads from other accounts never refuse a small one; a
small upload uses the main places only once its own are full. An admitted upload must keep arriving: after 10 seconds
its bytes must keep up with 64 KiB a second, and it must be in whole within two minutes of being admitted (a large one
therefore faster: a 20 MB file needs about 186 KiB a second, 1.5 megabits), or it is refused ("the file arrived too
slowly") and its place given back at once. So a sender trickling a byte every few seconds holds a place for seconds,
and one keeping the pace for at most two minutes, never for Node's five-minute request timeout, and holding a large
upload's place for long takes sending it: two accounts sending 20 MB files one after another at that pace (about 3
megabits a second between them) still fill the main bounds while their files arrive, which is the capacity itself. A
workspace whose upload was refused as too slow cannot send another upload for 10 seconds, and for ten minutes its
uploads have a one-second grace, so sending again at once does not buy the place back: a sender that sends nothing
holds a place about one second in eleven. One PDF, Word or EPUB read runs at a time and two may
wait; plain text and Markdown are read in a small pool of their own, so they never wait behind those. The readers'
bounds are sized to read a 150,000-word Word manuscript. At their worst they take 952 MB (two uploads of 20 MB held
twice, the 8 MB kept for small ones, and one Word reader at its bound with the entries it was handed), which with the
heap and Node's own memory is 2,232 MB on the VM (2240m) and 2,104 MB on the Mac Mini (2112m). The launch checklist's
`web-memory` gate computes this sum from the compose files and fails if either host stops fitting; the room on the Mac
Mini came from the worker and ClamAV. Owner decision 4 named about 2048m and 1952m, and about 420 MB from the worker and
ClamAV; keeping the Word reader's bound, as the same decision required, took 192 MB more, so the figures above are
larger, and owner decision 12 (2026-12-22) confirmed them as they stand: the VM's web 2240m, the Mac Mini's web 2112m,
worker 1088m and ClamAV 2176m (decision 9 had accepted ClamAV's, with the reload that fits inside it).

**What the web container's budget cannot count, and what it no longer has to** (owner decision 10, 2026-12-22). Under
`next start`, Next copies the body of every request the proxy runs for that is not a GET, before the proxy or the route
runs, and holds all of it until it has arrived. The routes that read a large body (a source upload, a research
attachment, a manuscript import and its preview, a bible bundle or concept-note import, an export cover) are outside
the proxy, so Next copies nothing of theirs: each route checks the session, the membership and the permission as soon
as the request's head has arrived, before its first byte is read, and a refused request's body is never gathered.
Each of those routes keeps its own checks (the session and the membership in the database, of which the proxy's
workspace gate was only a pre-filter; the permission; the cross-origin check; the mutation rate limit, which was
always the route's) and supplies its own request id, and `next.config.mjs` gives its answers the security headers with
a fixed policy, on exactly those paths in exactly their own case (`experimental.caseSensitiveRoutes`): a path spelt in
another case is the proxy's, as `…/exports/Cover` must be, since the app serves it by the read of `exports/[exportId]`.
Every other route reads at most a 2 MiB JSON body, so Next's copy is now limited to 3 MiB
(`experimental.proxyClientMaxBodySize`, where it was 21 MiB). The upload routes are found by what they call, and that
finds every one because a request's body is read by `readBoundedBytes` alone: a test checks every source file with the
TypeScript compiler and fails on any other read of a request's body (`req.formData()`, `r.arrayBuffer()`, `req.body`,
in a route or in a helper it calls), so a new route cannot read a large body behind the proxy, where its upload would
be cut at 3 MiB, without a failing check. The source library's uploads moved to paths of their own for this
(`…/sources/upload`, `…/series/sources/upload`); for one release the old `POST …/sources` and `POST …/series/sources`
answer a page loaded before the move with a 307 to the new path, the route reading nothing of the body (Next's copy of
it is at most 3 MiB, as on every path the proxy runs for), and the browser sends the file again there. The release
after removes them.

Three things still sit outside the sum above. The source uploads, the research attachments and the manuscript import
are admitted (`withSourceUpload`) and counted in it; these are not:

- Next's copy, 3 MiB at most per request arriving at a path the proxy runs for, as many as the edge lets connect at
  once.
- The bible bundle import (a body of up to 20 MiB read whole, then unpacked to at most 24 MiB of files) and the export
  cover (a body of up to 10 MiB), which have no admission. Each is read only for a signed-in member holding the key
  (`bible.edit`, `books.export`), after the database's membership check; how many at once is bounded only by the
  memberships, the mutation tier (60 a minute per address and signed-in person) and the connections the edge passes.
- The concept-note import, a JSON body of at most 2 MiB, read the same way.

**What the embedding service needs, measured on the amd64 build with this model** (scratch runs under Docker with no swap,
25 December 2026). "Load" is one long text, then 64 short ones:

| Cap | `--max-batch-tokens` | Warm-up | Peak under load |
| --- | --- | --- | --- |
| 3072m | none (TEI's 16384) | killed | — |
| 2048m, 3072m and 7000m | 8192 | killed | — |
| 3072m | 4096 | ready, at the cap | not tried |
| **3072m** | **3072** | ready, 2.1 GB | **2.5 GB** |
| 2560m | 2560 | ready, 1.7 GB | 2.2 GB |
| **2304m** | **2560** | ready, 1.6 GB | **2.2 GB** |
| 2048m | 3072 | ready, 1.9 GB | 1.9 GB |
| 2048m | 2560 | ready, 1.8 GB | killed |
| 2048m | 2048 | ready, 1.4 GB | not tried |

The bold rows are what the two files now set. One run each, so a margin under 200 MB means little: at 2048m one bound passed
and a smaller one did not. The Mac's own row has less than that to spare, so it is a starting point and not a proven value. **The Mac Mini runs the arm64 build, which has not been measured.** `web` and `worker` wait for
`tei` to be healthy, so if it is killed at warm-up neither starts: watch it start before the first deployment there. If it
is killed, raise its limit and lower another, by pull request. When choosing a bound:

- **Keep it above a whole source passage.** An uploaded source is cut into passages of about 1,000 to 2,000 tokens,
  estimated at four characters a token (`CHUNK_MIN_TOKENS`, `CHUNK_MAX_TOKENS`), and the model may count more, for names
  above all. With `--auto-truncate`, which both files pass, TEI cuts a longer text to the bound with no error, so the end
  of many passages would be in no vector, in any uploaded source, and only the interview's word match would find it. A test
  refuses a bound under a passage's size (`tests/unit/deploy/compose-prod.test.ts`).
- **Settle it before anything is embedded.** The embedding revision names the model, its dimensions and its prefixes, not
  this bound. Lowered later, it puts cut and whole vectors side by side under one revision; raised later, it embeds nothing
  again, and neither does `embeddings-admin.mjs restart`, which looks only for rows with no vector.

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
staging, no backup step but a local dump before each migration, readiness checked through the tunnel, and the exposure
check. One action runs at a time on a host: a second waits for nothing, it refuses, naming the first one's process. `ACTION=backup-now` and `restore-drill` are refused
(backups are off). `retire-embeddings` works as on the VM.

### A copy of the volumes

**A suggestion, not a product claim.** OrbStack keeps the Docker volumes (the database, storage, Redis) inside its
data image, in the folder under `~/Library/Group Containers/` whose name ends `.dev.orbstack` (check OrbStack's
own documentation for where your version keeps it). Time Machine can copy that image to an external disk; check in
Time Machine's options that the folder is not excluded. A copy of a running database's disk is
crash-consistent at best: it may restore, it may not, and nothing here has tested it. It does not replace backups, and
the privacy policy does not mention it.

### The pre-migration dump

Before every migration on the Mac Mini (every apply but the first, which has no database yet), the apply takes a
local `pg_dump` of the running database (owner decisions, 2026-12-11 and 2026-12-22):
`~/inkquisitor/dumps/production/<time>-before-<commit>.dump.age`, the directory mode 0700 and each file mode 0600.
It is **always encrypted** with `age` to the public key(s) in `~/inkquisitor/env/dump-recipients.txt` (one a line;
the owner's own key, kept off the Mac, is the one to use): the preflight refuses an apply with that file missing or
empty, with `age` not installed, or with a key `age` refuses, so no dump is ever written plain. Each apply first
deletes every dump older than **35 days**, then takes the new one, then keeps only the newest **three**; a plain dump
an earlier release left goes once an encrypted one is kept. The pruning runs only when an apply runs, so a dump
outlives 35 days until the next apply: the privacy policy states exactly that rule (`DUMPS_KEEP` and
`DUMP_MAX_AGE_DAYS` in `deploy/vm-apply/remote.sh`, the figures in `src/lib/legal/backups.ts`, held equal by a test).
**A failed or empty dump stops the apply**: nothing is migrated or rolled.

It is **not a backup**: it sits on the same disk as the database it copies, so it is no help when that disk fails, and
`BACKUPS_IN_SERVICE` stays false. What it is for is a migration that goes wrong: decrypt it where your identity is
(`age -d -i <your identity>`), restore it into the stopped database (`pg_restore --clean --if-exists -d inkquisitor`)
and roll back.

**The evidence of a studied game is in no dump** (17.1, D82): this dump and the VM's nightly backup
(`deploy/backup/backup.sh`, whose row counts leave the same tables out) keep the `Evidence…` tables' structure and none
of their rows (`EVIDENCE_DUMP_EXCLUDE` in `src/lib/game/evidence/room.ts`, spelt the same in both scripts and held
equal by a test), so going back to a dump loses every study. The hosted service refuses every study
(`STUDY_LOCAL_ONLY`), so on both hosts those tables are empty and this is the second line.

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
  <env>/mounts/                          the files a container binds (Postgres's init script, the Caddyfile), copied
                                         from the release at each apply; a changed Caddyfile is loaded by `caddy reload`
                                         (the Mac Mini's clamd.conf is copied too, and bound by nothing here)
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
nothing of the tunnel: its token is in `cloudflared.env` alone (above). The preflight refuses a file with the wrong
owner or mode, a listed name left empty, a `CHANGE_ME`, or (on the Mac Mini) a tunnel token in it, or a
`cloudflared.env` that is missing, not the owner's with mode 0600, or empty.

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
  pins it by that tag and the index's digest; moving the pin is a reviewed diff. The pin is the first multi-architecture
  build's index (2026-12-11); the Mac Mini's preflight refuses a pin with no arm64 build by name.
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
2. **Preflight**: the tools and their versions (bash 4.4); the env file and, on the Mac Mini, the tunnel's own file
   (above); every image pinned to one build (our `sha-<commit>` tags, every other image by version and digest),
   published, and built for the host's architecture (an image whose architectures the registry does not report is
   refused, not waved through); Compose accepts the configuration (on a public log, only the names of unset
   variables are printed); on the Mac Mini, that no container answers from the Mac around the tunnel; what runs now
   and whether the compose files changed.
3. **Pull** the images.
4. **Back up** the environment (`deploy/backup/backup.sh`), on the VM only, unless it has never run. Only a backup that
   ran counts: one that failed, or found the database not running (its exit 3, which the nightly timer reads as "a
   stack not yet started"), stops the apply, and nothing is migrated; start a stopped database first. The script is
   the RUNNING release's, as the nightly timer's is, never the release being applied or rolled back to: it reads the
   running release's compose file, and a script and its compose file change together. **On the Mac
   Mini there is no backup step**: it says so, and takes the encrypted pre-migration dump above instead (not a
   backup); a failed dump stops the apply.
5. **Start the data services** (Postgres, PgBouncer, Redis) and wait for their health checks. The files a container
   binds come from `<root>/<env>/mounts/`, copied from the release, so an apply never recreates Postgres (or, on the
   VM, Caddy) just because the release directory moved.
6. **Migrate**, forward-only: `prisma migrate deploy` in the one-off `migrate` service, BEFORE any new app container
   starts. The old containers keep serving while it runs, which is why every migration must be readable by the
   previous release (below).
7. **Record** the release (`current`, and the one it replaced as `previous`), BEFORE the roll: from here the new
   release's containers may be running, so a failure from now on leaves `current` naming what runs and `previous` the
   release before it, and `ACTION=rollback` returns to that one.
8. **Roll** every service with `up --wait` (health checks), removing orphans. Each container is given its drain
   before it is stopped (`stop_grace_period`: 20 s for web, 30 s for the worker and the exporter), so a roll can take
   that long a container. On the VM a changed Caddyfile is loaded by
   a graceful `caddy reload`. On the Mac Mini a changed `clamd.conf` recreates the clamav container after the roll,
   unless the roll already recreated it ("Memory").
9. **Verify** `/api/readyz` inside the web container, then from outside on the real hostname: through Caddy on the VM,
   through Cloudflare and the tunnel on the Mac Mini, where the exposure check runs again on the running stack. Then
   install the backup timer on the VM, and prune. A rollback records the release it went to only once it is up and
   ready, so a rollback that fails part way is run again as a rollback.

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
- **A policy that needs a setting the previous release does not bind ships in two deploys** too: first the code that
  binds it, then the migration that adds the policy. The book scope (issue #111) is the case: deploy 1 binds
  `app.book_scope` and `app.user_id` in every workspace transaction and adds no policy; deploy 2 is the migration
  `20261219120000_book_scope_backstop`, whose policies show an unset `app.book_scope` no book row. Ship deploy 2 only
  once deploy 1 is the release serving. **Rolling back past deploy 1 needs the policies dropped first, by a NEW
  release**: a rollback runs no migration, so the forward migration that drops them (as the owning role:
  `DROP POLICY book_scope ON` every table that has one, the membership and invitation write policies, and the three
  `app_book_scope*` functions) ships in a release of its own, applied and serving, BEFORE `ACTION=rollback` takes the
  release before deploy 1; otherwise that release sees no book at all.
- **A new job queue ships in two deploys** too, and so does moving a job to another queue: first the code that
  CONSUMES it (a Worker on the queue that runs the job, and the queue in `ALL_QUEUE_NAMES`, which a workspace's
  deletion clears of its jobs), then the code that ROUTES the job there (`queueOf`). A worker that does not consume a
  queue leaves every job on it waiting, and the long and nightly Workers skip, and so drop, a job outside their own
  list; a rollback runs exactly such a worker. **The long and nightly queues broke this rule** (audit A-67): they were
  added in the same release that routes jobs to them, `inkquisitor-long-jobs` (`source-ingest`, `research-run`,
  `stress-test`) and `inkquisitor-nightly-jobs` (`continuity-check`, `draft-read`), so a release from before it
  consumes neither: its worker reads `inkquisitor-jobs` and its exporter `inkquisitor-exports` (`export-build`), the
  only two queues it knows. **Rolling back past that release strands what waits on the two queues**: nothing runs it
  until a release that consumes the queues serves again. Nothing is corrupted; each row ends on its own clock, as when a
  worker dies. A source, a research run or a stress test reads queued and then CLAIM_EXPIRED (half an hour for a source
  or a research run, twenty minutes for a stress test), and its author starts it again (a source resumes where it
  stopped); a night's continuity check or draft reading is ended by a later night's dispatch, which queues the book
  again. A workspace deleted while rolled back is the exception: that release's deletion clears only the two queues it
  knows, so its long and nightly jobs stay on theirs (ids only), and no dispatch reaches a deleted workspace, so its
  nightly runs stay queued too. **Rolling forward again**, the worker takes every job still waiting. A long job whose
  row has passed its stale bound ends it CLAIM_EXPIRED rather than running it. A nightly run is reached with no stale
  bound of its own: unless a later night's dispatch has ended it already, it runs, late, once. A job whose work was
  started again finds nothing to do. And a job of a workspace deleted meanwhile does nothing at all: every long and
  nightly job asks whether its workspace is live before it reads, claims, writes or calls anything, and answers
  `WORKSPACE_DELETED`, leaving the row as it was queued (restored, the workspace's rows end on their clocks as above).
  The main Worker moves a long or nightly job the older release queued on `inkquisitor-jobs` to its own queue. A
  rollback to that release or a later one strands nothing on them.
- **The tool host's queue is not a hosted one** (Phase 13.2). `inkquisitor-game-runs` (`game-run`, `tool-call-check`,
  `project-folder`, `project-bible`, `run-rollback`, `tools-discover`, `asset-file`, `asset-check`, `asset-preview`, `asset-errand`) is drained by `scripts/tool-host.ts`, a process of the desktop application alone:
  no image holds it and it refuses to start in the online edition, where the tools are not offered, so the hosted
  service sends nothing there. A workspace's deletion clears it like the others. Never add a consumer of it here.
- **A rollback is the previous release's images and files, with no migration**: `ACTION=rollback CONFIRM=1
  deploy/apply.sh` (with `DEPLOY_TARGET=mac` on the Mac Mini; the VM apply workflow's `rollback` on the VM, which backs
  up first, with the release it leaves). It is safe exactly when the rules above were kept; otherwise the fix is
  forward. On the Mac Mini there is no backup to fall back on: a migration that destroys data cannot be undone, so
  **read every migration in a release before applying it**. The rollback is run by the checkout's own host script,
  and a file it binds that the previous release does not ship (`clamd.conf`, rolling back past owner decision 9) is
  skipped: its copy under `mounts/` is left as it was, the previous release's compose files bind none of it, and the
  drift check does not report it. The next release that ships it copies it again.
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
could not tell. The copies containers bind (`<root>/<env>/mounts/`) are held to the release too: one that differs from
the release's own, and a file added there (inside a directory a container binds, such as Caddy's, at any depth, or
anywhere the release has a directory), is reported as `mounts/<path>`. The one copy left out is one a newer release
left after a rollback (above): the running release ships no such file, has no directory where it sits, and none of its
compose files binds it or a directory holding it. The fix for drift is never to edit the host copy back: a pull
request, then an apply. The read-only checks (`containers`, `health`, `release`, `backups`, `disk`, `versions`,
`drift-manifest`, `embeddings`, `embedding-calibration`) run locally on the Mac Mini through `deploy/vm-check/check.sh`,
and on the VM through the **VM check** workflow, whose output is public, so every check prints names, states and counts
only.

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
   answers through the minutely dispatcher. A workspace is VERIFIED only by a whole pass that found nothing to embed;
   a bible element counts only when its vector's content hash matches the element's text as it stands, never by
   presence alone. TEI is sent batches packed into parts under `TEI_MAX_REQUEST_BYTES`.
   Watch it with the `embeddings` check (or `node dist/embeddings-admin.mjs status` in the web container), which
   prints the revision, how many workspaces are verified, and the vectors per revision.
3. **Retire** the old revision once that says `READY TO RETIRE`: `ACTION=retire-embeddings CONFIRM=1
   deploy/apply.sh` (`embeddings-admin.mjs retire-others --confirm`; by hand, `retire <old revision> --confirm` names
   one). It is refused until every live workspace is verified; each workspace's deletion is written to its own audit
   trail (`EMBEDDING_REVISION_RETIRED`, the revisions' short tags and a count). An old vector goes only where the same
   key holds one under the new revision, the rest reported and that workspace's backfill started over, with one
   exception: the old vectors of elements of deleted or sample books (at most `RETIRE_ELSEWHERE_BOOKS_MAX`, 500 books a
   workspace) go whether covered or not, since only a restore rebuilds them, and restoring a book queues its elements.
   It cannot be undone, so it is its own act, never part of an apply. `embeddings-admin.mjs restart` starts every workspace's backfill again.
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
5. **The nightly check's search by meaning** was measured with one embedding model (`src/lib/continuity/similarity.ts`).
   With another, a large entry's call is filled newest first again, and `npm run continuity:report` counts
   `OTHER_EMBEDDER`. Nothing breaks; it stays so until the new model is measured (`docs/reasoning/ROADMAP.md`).
   The same report counts `VECTORS_MISSING`: an entry with a fact that has no stored vector. The night queues such facts to be
   embedded again, so a few after an outage clear by themselves, each at the entry's next check. **A count that stays means TEI is not answering**:
   look at it first (its container's log and memory; `facts.embedding_failed` and `facts.embedding_tasks_dropped` in the worker's log
   name the reason). Once it answers, `node dist/embeddings-admin.mjs restart` in a web container looks through every workspace
   for rows with no vector, and need not wait for the nights.

## Stripe's webhook and its settings

In Stripe's dashboard (Developers → Webhooks), the endpoint is `https://prosveta.club/api/stripe/webhook`; its signing
secret is `STRIPE_WEBHOOK_SECRET`. Enable exactly these events: the six the product applies
(`APPLIED_EVENT_TYPES` in `src/app-layer/usecases/stripe-webhook.ts`) — `checkout.session.completed`,
`customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`,
`invoice.payment_failed` — and `charge.refunded`, which is recorded and never acted on (D48). Any other type is
acknowledged and recorded too, so enabling more costs nothing but noise.

Under Billing → Revenue recovery (retries), the setting for when every retry has failed must be **mark the
subscription as unpaid** or **cancel the subscription**, never **leave the subscription past-due**: a past-due
subscription keeps its paid plan (D48), so "leave past-due" would keep it for ever. Unpaid moves the workspace to Free
until the invoice is paid; cancel moves it to Free and ends the subscription (`docs/operations/incident-response.md`).

## First-time setup on the Mac Mini, in order

The owner's actions, once:

1. **Make the GHCR packages public** (`inkquisitor`, `inkquisitor-exporter`, `inkquisitor-postgres`): Packages → each
   → Package settings → Change visibility.
2. **The multi-architecture Postgres image** is published and pinned (2026-12-11); nothing to do. A later rebuild is
   moved into the compose file by a reviewed pull request (the digest is in the workflow run's summary).
3. **Install OrbStack**, give it 12 GB (above), turn its container access off (above), set it to start at login; set
   the Mac to restart after a power failure and never sleep. `brew install bash` and `brew install age`, with your
   public key in `~/inkquisitor/env/dump-recipients.txt` (the pre-migration dump is always encrypted; the preflight
   refuses without it). Clone this repository OUTSIDE `~/inkquisitor` (above).
4. **The tunnel** (above): create it, route `prosveta.club` to `http://web:3000`, put the token in
   `~/inkquisitor/env/cloudflared.env`; the `www` redirect rule; the Cloudflare settings that must stay off.
   Mail: the SMTP provider's SPF, DKIM and DMARC records for `prosveta.club`; `status.prosveta.club` as a CNAME to the
   status page provider.
5. **The env file**: `~/inkquisitor/env/production.env` from the example, the owner's user, mode 0600, every value
   filled with fresh secrets (`DATA_ENCRYPTION_KEY` also kept in the owner's password manager); the tunnel's token is
   not in it. Judge it with `npm run launch:check -- --env-file …`.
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
recommendation is what 7.4 would choose. Answered on 2026-12-11 and no longer listed: the Mac Mini's memory (16 GB;
"Memory"), where it is (Bulgaria, EU; the hosting line names no premises), the pre-migration dump (yes; above) and
`www` (a Cloudflare redirect rule; "The tunnel"). Answered on 2026-12-22: ClamAV's concurrent signature reload on the
Mac Mini (off, through a mounted `clamd.conf`; owner decision 9, "Memory"); bounding the uploads that arrive at
once (the upload routes are outside the proxy, so Next no longer copies their bodies, and every other body it copies is
held to 3 MiB; owner decision 10, "Memory", which also names the bundle and cover imports, read without an admission);
freshclam's test load beside clamd's engine on the Mac Mini (measure first: read the peak before the next Mac Mini
apply and turn `TestDatabases` off then only if it passes 2176 MB, no change until then; owner decision 11, "Memory");
and the Mac Mini's web and worker caps (the committed figures stand: web 2112m, worker 1088m, ClamAV 2176m, and the
VM's web 2240m; owner decision 12, "Memory").

| Question | Options | Default now | Recommendation |
| --- | --- | --- | --- |
| DAST target | the Mac Mini's production; none until staging exists | none | none against production: a scan writes data; run it against a local stack until there is a staging |
| VM size (later) | 8 vCPU / 32 GB (both stacks); 4 vCPU / 16 GB with staging stopped when idle | none | 8 vCPU, 32 GB, 160 GB SSD: two projects' limits (14,656 MB each) and Caddy's (256 MB) add to 29,568 MB, about 28.9 GB, leaving about 3 GB for the host |
| Backup retention (once on) | 14, 35, 90 days off-site | 35 days, which is also the maximum `backup.sh` accepts | 35 (decided, D47): the privacy policy names it |
| Off-site storage (once on) | any S3-compatible provider in the EU | none named; `BACKUP_REMOTE` is the operator's | an EU provider different from the host's, with object lock or versioning on the bucket |
| The query-embedding latency budget | `EMBED_QUERY_P95_BUDGET_MS` | 300 ms | keep, and revisit once the calibration report has a real p95 from the Mac Mini |
| The retrieval recall target | `TOP_K_RECALL_TARGET` | 0.95 | keep |
| The backfill's pace | `EMBEDDING_BACKFILL_*` (50 workspaces, 1,024 texts a tick, every ten minutes) | as named | keep |
