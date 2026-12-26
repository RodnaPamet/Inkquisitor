# Incident response

Subphase 7.4 (D47; the launch checklist's `incident-response` record). What to do when production is unwell. The
production estate is one Mac Mini running OrbStack behind a Cloudflare Tunnel, with a VM as the later target
(`docs/deployment.md`); alerts come from the uptime provider and Sentry
(`docs/operations/monitoring.md`).

## Who

The **owner** (Inflect EOOD) is on call until a rota exists: every production alert pages the owner. The rota, when
there is one, is kept in the uptime provider (who is paged) and named in the launch record (`onCallRota`), never in
this repository with phone numbers.

## The first hour

1. **Acknowledge** the alert, so it stops escalating, and say on the status page that it is being looked at (in plain
   words: what authors may notice).
2. **Look** without changing anything: on the Mac Mini, `DEPLOY_TARGET=mac ENVIRONMENT=production
   deploy/vm-check/check.sh <check>` for `health`, `containers`, `release` and `disk` (on the VM, the VM check
   workflow, `backups` too); whether OrbStack is running and the tunnel shows Healthy in Cloudflare's dashboard; Sentry's newest issues in `production`; the uptime monitor's history (when it started).
3. **Decide what kind it is**, and act:

   | It is | Do |
   | --- | --- |
   | The last deploy broke it (it started at the deploy) | **Roll back**: on the Mac Mini `DEPLOY_TARGET=mac ENVIRONMENT=production ACTION=rollback CONFIRM=1 deploy/apply.sh`; on the VM, VM apply `rollback`. The previous release, no migration. Then fix forward in a pull request. Rolling back past the release that added the long and nightly job queues leaves the jobs waiting on them unrun until a later release serves again (`docs/deployment.md`, "Releasing"). |
   | A dependency is down (readyz names Postgres or Redis) | the `containers` check; restart that service (an apply of the running commit recreates what is unhealthy). Disk full: `disk`, prune old images. |
   | Nothing answers, Cloudflare shows 502 or 530 | the Mac Mini, OrbStack or `cloudflared` is down: is the Mac on and awake, is OrbStack running, is the `cloudflared` container healthy (its log names a refused token)? An apply of the running commit starts what stopped. |
   | The model provider misbehaves, costs run away, or author text may be going where it should not | **AI kill switch**: `AI_DISABLED=1` (below). Every model feature then refuses with a worded reason; nothing else stops. |
   | Payments misbehave | In Stripe's dashboard, disable the webhook endpoint (events queue at Stripe and replay later) or roll the secret key. Do not unset `STRIPE_SECRET_KEY`: without it every workspace becomes Pro (self-hosted mode). |
   | A sign-in provider is compromised or misconfigured | Remove that provider's variables (below): it is no longer offered. At least one provider must stay configured, or production refuses to start. Revoke sessions per account if accounts were taken. |
   | Emails go wrong | `EMAILS=off` (below): nothing is queued or sent. |
   | The database is lost or corrupted | On the Mac Mini there is **no backup** (D47). A migration gone wrong: restore the newest pre-migration dump (`docs/deployment.md`, "The pre-migration dump"), which is on the same disk and no help if the disk is lost. Otherwise what is lost is lost, unless the owner's own Time Machine copy restores (`docs/deployment.md`, "A copy of the volumes"); tell the affected authors. On the VM: `docs/backup-restore.md`, "Restoring production". |
   | A suspected breach | Stop and preserve: do not delete logs or containers. Rotate what may be exposed (below), keep the audit trail, and record everything with times. GDPR: the supervisory authority must be told within 72 hours of becoming aware, and affected authors without undue delay when the risk is high. |

4. **Write it down** as you go: times, what was seen, what was done. The status page gets an update at least every
   hour until it is resolved.

## The switches

A switch is a line of the environment's env file (`~/inkquisitor/env/production.env` on the Mac Mini,
`/opt/inkquisitor/env/production.env` on the VM), edited by the owner, then made live by applying the commit that is
already running (`deploy/apply.sh` with `CONFIRM=1`, or VM apply `apply`; Compose recreates what changed). Never put a value in an issue, a pull request or a workflow input.

| Switch | Effect |
| --- | --- |
| `AI_DISABLED=1` | every model call is refused before it is sent (2.1); features say why; the bible, manuscript and exports keep working |
| `EMAILS=off` | no email is queued or sent |
| `PROSE_CHECKS=off` | no prose check is queued |
| a provider's variables removed | that sign-in provider is not offered |
| `AV_SCAN_MODE` | stays `strict`; never loosen it during an incident |

## Billing: failed payments and refunds (D48)

Nothing here needs a code change or a deploy; the webhook does the rest.

- **A failed renewal** is Stripe's to retry (its Smart Retries / dunning settings, in the dashboard). While the
  subscription is `past_due` the workspace keeps its plan and its OWNER sees the payment banner. The dashboard's
  setting for when every retry has failed MUST be "mark the subscription as unpaid" or "cancel the subscription",
  never "leave the subscription past-due", which would keep the paid plan for ever (`docs/deployment.md`, "Stripe's
  webhook and its settings"). When Stripe stops retrying it then marks the subscription `unpaid` or cancels it:
  `unpaid` moves the workspace to FREE with the subscription kept, so paying the open invoice brings the plan back;
  cancelled moves it to FREE and lets the subscription go. Books past FREE's limit are read-only either way, never
  deleted (#97). Nothing for the operator to do unless the author writes in.
- **A refund is manual, and the product does nothing on its own.** `charge.refunded` is acknowledged and recorded
  (`StripeEvent`), never acted on: the plan, the ceiling and the audit trail do not move. To refund:
  1. In the Stripe dashboard, open the customer (the workspace id is the customer's metadata; search by it, never by
     the author's address in a ticket or a log) and refund the payment (all or part).
  2. If the workspace should drop to Free as well, **cancel the subscription in the dashboard** (immediately, not at
     period end, when that is what was agreed). Stripe's `customer.subscription.deleted` then moves the workspace to
     FREE through the webhook, and the audit trail records it. A refund alone leaves the plan as it is.
  3. Never edit `BillingAccount` by hand: the next webhook event would write over it, and nothing would audit it.
  4. If the payment to refund is on an invoice that is still a **draft** (the period's invoice not yet finalised),
     there is nothing to refund yet: delete the draft invoice (or void it once finalised) in the dashboard rather
     than refunding, and cancel the subscription first if the workspace should drop, so Stripe does not finalise and
     charge a new one.
- **A dispute (chargeback)** is answered in the Stripe dashboard; the product does nothing on its own there either.

## Rotating secrets

| Secret | How | Cost |
| --- | --- | --- |
| `AUTH_SECRET` | a new value, apply | every session ends; everyone signs in again |
| `POSTGRES_PASSWORD`, `REDIS_PASSWORD` | change the role's password in the database (or Redis's `requirepass` via the env file), then the env file, then apply | a minute of errors during the roll |
| The model provider's key, Stripe's keys, SMTP, a sign-in provider's secret | issue a new one in the provider's console, revoke the old, apply | none if done in that order |
| `DATA_ENCRYPTION_KEY` | NOT during an incident without a plan: every workspace's data key is wrapped under it, and the backups need the old one. Rotation is its own change. | |
| The tunnel's token (`TUNNEL_TOKEN` in `~/inkquisitor/env/cloudflared.env`, the Mac Mini) | in Cloudflare's dashboard, refresh the tunnel's token; the new one in `cloudflared.env` (mode 0600), apply | the site is unreachable from the refresh until the apply |
| The workflows' SSH key (the VM) | a new key pair, its public half in `authorized_keys`, the private half in the GitHub `production` environment; remove the old | none |

## Afterwards

Within a week: a short write-up (what happened, the timeline, what authors saw, why, what changes), kept with the
owner's records; every follow-up as an issue; the status page incident closed with a summary. If an author's data was
affected, they are told what and what was done.
