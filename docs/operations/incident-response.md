# Incident response

Subphase 7.4 (D47; the launch checklist's `incident-response` record). What to do when production is unwell. The
production estate is one VM (`docs/deployment.md`); alerts come from the uptime provider and Sentry
(`docs/operations/monitoring.md`).

## Who

The **owner** (Inflect EOOD) is on call until a rota exists: every production alert pages the owner. The rota, when
there is one, is kept in the uptime provider (who is paged) and named in the launch record (`onCallRota`), never in
this repository with phone numbers.

## The first hour

1. **Acknowledge** the alert, so it stops escalating, and say on the status page that it is being looked at (in plain
   words: what authors may notice).
2. **Look** without changing anything: the VM check workflow's `health`, `containers`, `release`, `disk` and
   `backups`; Sentry's newest issues in `production`; the uptime monitor's history (when it started).
3. **Decide what kind it is**, and act:

   | It is | Do |
   | --- | --- |
   | The last deploy broke it (it started at the deploy) | **Roll back**: VM apply, `rollback`, production. The previous release, no migration. Then fix forward in a pull request. |
   | A dependency is down (readyz names Postgres or Redis) | VM check `containers`; restart that service (an apply of the running commit recreates what is unhealthy). Disk full: `disk`, prune old images. |
   | The model provider misbehaves, costs run away, or author text may be going where it should not | **AI kill switch**: `AI_DISABLED=1` (below). Every model feature then refuses with a worded reason; nothing else stops. |
   | Payments misbehave | In Stripe's dashboard, disable the webhook endpoint (events queue at Stripe and replay later) or roll the secret key. Do not unset `STRIPE_SECRET_KEY`: without it every workspace becomes Pro (self-hosted mode). |
   | A sign-in provider is compromised or misconfigured | Remove that provider's variables (below): it is no longer offered. At least one provider must stay configured, or production refuses to start. Revoke sessions per account if accounts were taken. |
   | Emails go wrong | `EMAILS=off` (below): nothing is queued or sent. |
   | The database is lost or corrupted | `docs/backup-restore.md`, "Restoring production". |
   | A suspected breach | Stop and preserve: do not delete logs or containers. Rotate what may be exposed (below), keep the audit trail, and record everything with times. GDPR: the supervisory authority must be told within 72 hours of becoming aware, and affected authors without undue delay when the risk is high. |

4. **Write it down** as you go: times, what was seen, what was done. The status page gets an update at least every
   hour until it is resolved.

## The switches

A switch is a line of the environment's env file (`/opt/inkquisitor/env/production.env`), edited over SSH by the
owner, then made live by applying the commit that is already running (VM apply, `apply`; Compose recreates what
changed). Never put a value in an issue, a pull request or a workflow input.

| Switch | Effect |
| --- | --- |
| `AI_DISABLED=1` | every model call is refused before it is sent (2.1); features say why; the bible, manuscript and exports keep working |
| `EMAILS=off` | no email is queued or sent |
| `PROSE_CHECKS=off` | no prose check is queued |
| a provider's variables removed | that sign-in provider is not offered |
| `AV_SCAN_MODE` | stays `strict`; never loosen it during an incident |

## Rotating secrets

| Secret | How | Cost |
| --- | --- | --- |
| `AUTH_SECRET` | a new value, apply | every session ends; everyone signs in again |
| `POSTGRES_PASSWORD`, `REDIS_PASSWORD` | change the role's password in the database (or Redis's `requirepass` via the env file), then the env file, then apply | a minute of errors during the roll |
| The model provider's key, Stripe's keys, SMTP, a sign-in provider's secret | issue a new one in the provider's console, revoke the old, apply | none if done in that order |
| `DATA_ENCRYPTION_KEY` | NOT during an incident without a plan: every workspace's data key is wrapped under it, and the backups need the old one. Rotation is its own change. | |
| The workflows' SSH key | a new key pair, its public half in `authorized_keys`, the private half in the GitHub `production` environment; remove the old | none |

## Afterwards

Within a week: a short write-up (what happened, the timeline, what authors saw, why, what changes), kept with the
owner's records; every follow-up as an issue; the status page incident closed with a summary. If an author's data was
affected, they are told what and what was done.
