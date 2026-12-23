# Monitoring, alerts and the status page

Subphase 7.4 (decision D47). Who is told when production is unwell, and how. The accounts (the uptime provider and
Sentry) are the OWNER's: this repository holds the configuration to enter and these runbooks, and **no API token**.
Nothing here is applied by code; the owner sets it up once and the launch checklist's `alerting` and `status-page`
records name the date a test alert was received.

## What is watched

| Signal | Source | Alerts when |
| --- | --- | --- |
| The app is up | uptime monitor on `https://prosveta.club/api/livez` | it does not answer 200 within 10 s, twice in a row |
| The app can serve | uptime monitor on `https://prosveta.club/api/readyz` | it answers anything but 200 (a 503 names the failed dependency: Postgres or Redis), twice in a row |
| TLS | the same monitors | the certificate is within 14 days of expiry (Cloudflare's edge certificate on the Mac Mini; Caddy's, renewed at 30, on the VM) |
| Staging (the VM only) | the same two monitors on `https://staging.prosveta.club` | as above, at a lower priority (no page at night) |
| The nightly backup reached off-site (once backups are on) | a heartbeat monitor, called by `deploy/backup/backup.sh` | no call for 26 hours |
| The restore drill passed (once backups are on) | a heartbeat monitor, called by `deploy/backup/restore-drill.sh` | no call for 35 days |
| Errors | Sentry, from the web tier, the worker and the exporter | a new issue, a regression, or an error rate past the rule below |

The probes are unauthenticated, uncached and outside the rate limits (`src/app/api/livez`, `src/app/api/readyz`):
`livez` says the process answers; `readyz` checks PostgreSQL and Redis within 2 s each and names a failure by a fixed
code, never a driver message. Probe from at least two regions; the provider's check interval is 1 minute (3 on a
free tier is acceptable).

**On the Mac Mini** (D47) the monitors reach the app the way authors do: through Cloudflare and the tunnel. So a
failing `livez` means the Mac, OrbStack, `cloudflared` or the web service is down, and Cloudflare answers a 502 or 530
of its own when the tunnel has no connection; the monitor does not need to tell which, the owner looks
(`docs/operations/incident-response.md`). There is **no staging** and **no backup**, so there are no staging monitors
and no heartbeats: set up only the production pair and Sentry. A heartbeat is added when backups are switched on.

**ClamAV's daily reload on the Mac Mini** is not a monitored signal: `readyz` does not ask ClamAV, and the reload is
expected. Its signature reload is not concurrent there (owner decision 9; `docs/deployment.md`, "Memory"), so clamd
scans nothing for about a minute each day while it loads the new signatures. An upload sent in that minute waits for
its scan, and one whose scan gets no answer for 30 seconds is refused ("The virus scan is unavailable; try again
shortly", a 503 `SCAN_UNAVAILABLE`, which Sentry receives as a 5xx); an export scanned in it fails `SCAN_UNAVAILABLE`.
A few of those once a day are that minute. Many, or any outside it, mean ClamAV is down or restarting: look at
`docker ps` (the clamav container's health) and its log.

**A clamd the kernel killed is not restarted.** The image starts clamd and freshclam in the background and then waits
on nothing (its `/init` ends in `exec tail -f /dev/null`), and nothing in the container watches either process. So when
the kernel's out-of-memory killer takes clamd (the cap's risk on the Mac Mini: freshclam's test load beside clamd's
engine, `docs/deployment.md`, "Memory"), the container keeps running and only turns unhealthy, and
`restart: unless-stopped` does nothing, because the container never exits. Every upload is then refused
`SCAN_UNAVAILABLE` until somebody runs `docker restart inkquisitor-production-clamav-1` (on the VM, the environment's
own container), after which scanning resumes once clamd has loaded its signatures. The container's own record says
whether this was the cause: `docker exec inkquisitor-production-clamav-1 cat /sys/fs/cgroup/memory.events` counts the
processes the kernel killed in it (`oom_kill`, above 0 since the container started), and on the VM the kernel's log
names the process in an "Out of memory: Killed process" line. A freshclam killed the same way leaves scanning on but
stops the signature updates (its log ends); the same restart brings it back.

**The worker's health check sees its short jobs only.** The worker process runs three job workers, each on a Redis
connection of its own: the main one (every short job), the long one (reading a source, a research run, a stress test)
and the nightly one (the continuity check and the draft reading). Only the main one refreshes the heartbeat the
container's health check reads (`dist/worker-healthcheck.mjs`), so a healthy worker container proves the short queue
drains and says nothing of the other two: a long or nightly queue that stops moving is seen as rows that end
CLAIM_EXPIRED (a source, a research run, a stress test) or a night's run still queued, never as an unhealthy container.

## The uptime provider

D47 names a hosted free tier: **Better Stack** (Uptime) or **UptimeRobot**. Either provides HTTP monitors, heartbeat
monitors and a public status page. Set up, in the owner's account:

1. Monitors: `production-livez`, `production-readyz` (URLs above; expect status 200; a keyword check on `"ready"` for
   `readyz`), and on the VM `staging-livez`, `staging-readyz`.
2. Heartbeats, once backups are on (the VM): `backup-production` (period 24 h, grace 2 h), `backup-staging` (the same, low priority),
   `restore-drill` (period 31 days, grace 4 days). Put their URLs in `/opt/inkquisitor/env/backup.env`
   (`BACKUP_HEARTBEAT_URL_PRODUCTION`, `BACKUP_HEARTBEAT_URL_STAGING`, `BACKUP_DRILL_HEARTBEAT_URL`). A heartbeat URL
   is a write-only secret: it lives on the VM only, never in this repository.
3. Who is told: the on-call person (`docs/operations/incident-response.md`) by push and email; production monitors
   at any hour, staging and the drill in working hours.

## The status page

`status.prosveta.club` is the uptime provider's public status page, NOT served by the host, so it stays up when the
Mac Mini (or the VM) does not:

- DNS: a CNAME from `status.prosveta.club` to the provider's status-page host (the provider shows it); the provider
  obtains the certificate.
- Components: "Inkquisitor" (the production `readyz` monitor) and, if wanted, "Sign-in" and "Exports" as manual
  components. Staging and the heartbeats are not shown.
- Incidents are written there by the on-call person (`docs/operations/incident-response.md`): plain words, what
  authors can and cannot do, no internal detail.

## Sentry

Errors reach Sentry when `SENTRY_DSN` is set in the env file (`src/lib/observability/sentry.ts`; off otherwise). The
web tier (`src/instrumentation-node.ts`), the worker (`scripts/worker.ts`) and the exporter (`scripts/exporter.ts`)
each call `initSentry`. The compose file sets `SENTRY_ENVIRONMENT` to the deployment (`production`, `staging`), so
one Sentry project holds both and alert rules filter on the environment. What is sent is redacted
(`src/lib/observability/redaction.ts`): no request body, no query string or fragment, no author text, and
`tests/integration/privacy-sinks.test.ts` holds that.

Alert rules, in the owner's Sentry project:

1. **A new issue** in `production`: notify the on-call person at once.
2. **A regression** (a resolved issue seen again) in `production`: at once.
3. **An error spike**: more than 50 events in 5 minutes in `production`: at once. Revisit the number after a month of
   real traffic.
4. `staging`: a daily digest, never a page.

Set the project's data retention to the shortest the plan allows, and turn off IP-address collection and source-code
context ("scrub data" on), which the app does not need.

## A test alert of each kind

Before launch, and after any change to who is on call:

1. **Uptime**: pause the production `readyz` monitor's expected keyword (or point a test monitor at
   `https://prosveta.club/api/does-not-exist`) and wait for the alert; restore it.
2. **Heartbeat** (once backups are on): send nothing to a test heartbeat with a 5-minute period, wait for the alert, delete it.
3. **Sentry**: the project's "Send test notification" on each rule.

Record the date the person on call received each in the launch record (`alerting`: `testAlertReceivedAt`).

## What the repository does not hold

No uptime-provider or Sentry API token, no heartbeat URL, no DSN, no on-call phone number. Monitors and rules are
configured in the providers' own consoles from this page; if they are ever managed as code, the token goes in the
GitHub `production` environment as a secret and the configuration in a pull request.
