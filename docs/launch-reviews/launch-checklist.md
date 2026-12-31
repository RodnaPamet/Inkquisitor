# Launch checklist

<!-- Generated from src/lib/launch/checklist.ts by `npm run launch:check -- --write-doc`. Do not edit by hand:
     tests/unit/launch/report-and-script.test.ts fails when this file and the checklist differ. -->

Every gate a public launch waits on, in the order you do them. Internal: never on the help site.

Run it with `npm run launch:check -- --env-file <path to the production env file>`. It prints every gate as
PASS, FAIL (with the reason), NOT RECORDED or NOT CHECKED, and exits 1 until every gate passes. It is not a CI
check: it fails until launch, by design. It reads the env file itself, never prints a value from it, and
refuses a file inside this repository that git tracks or does not ignore (judged by its real path, links
resolved). The env file is Docker Compose's env-file format, the one production reads (`deploy/apply.sh` hands
it to Compose as `--env-file` and as each app service's `env_file:`): `KEY=value` unquoted, or `KEY='value'`
single-quoted and literal. What Compose would read differently from the text (a double-quoted value, whitespace
around the value, a `$` or a ` #` in an unquoted value, `export `, a name with no `=`, a variable set twice) is
refused by line and name, never guessed at. CONFIG gates are judged on the env file with the compose file's own
`environment:` for the web service laid over it, as the container sees them (docs/deployment.md).

The launch record and the trademark brief are read AS COMMITTED at HEAD, never the working copy, and repository
evidence counts only as a regular file committed at HEAD: a record is judged as it was reviewed and merged.

Three kinds of gate:

- **CONFIG** is judged against the production env file you pass: whether a variable is set and, for a few,
  which of its named values it holds. Without `--env-file` every CONFIG gate is NOT CHECKED.
- **REPO** is judged from this repository: the evaluation records (with the function production itself calls)
  and counsel's Sign-off table in `trademark-review.md`, whose commit must be in HEAD's history with nothing
  counsel reviewed changed since.
- **RECORD** is a human act you record in `docs/launch-reviews/launch-record.json` (format `inkquisitor-launch-record/1`),
  by a reviewed pull request. Every record carries `recordedAt` (a past date, `YYYY-MM-DD`), `recordedBy` (a
  name, never an email address), `evidence` (an https URL or a path to a file committed in this repository) and
  optional `notes`, plus the fields its gate lists. An unknown gate id or field is refused by name. Only the
  owner signs a record (D45): `recordedBy` must be the name in `src/lib/launch/owner.ts`, and any other name is
  refused. A truthful record of an act that went badly (pen-test findings still open, a red-team run that
  failed) is accepted and FAILS its gate with the reason.

`npm run launch:check -- --no-config` judges the REPO and RECORD gates alone, with no env file: every CONFIG
gate is NOT CHECKED, and the run says so and never says the product is ready for launch. It exits 0 when every
REPO and RECORD gate passes. The dispatch-only **Launch check** workflow (`.github/workflows/launch-check.yml`)
runs exactly that; it is not a required check and holds no secret.

## In the repository

### 1. The real-model Evals run, its records committed

`anthropic-evals-run` · RECORD · D11; .github/workflows/evals.yml

**What you do.** Dispatch the Evals workflow on the ANTHROPIC_API_KEY secret with every input on (packs, reconcile, research, rephrase, sources, bible_facts, continuity, book_level, materials), review the records it uploads, and commit them by a reviewed pull request.

**Evidence.** The workflow run's URL and the pull request that committed its records.

**Record** (`gates.anthropic-evals-run`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `ranAt`, `workflowRun` (https), `recordsPullRequest` (https).

### 2. Every pack and model feature has a real model's record production accepts

`real-model-records` · REPO · D11; GATE_REPORTS (src/lib/evals/record-gate-reports.ts); the pack mount gate

**What you do.** Nothing by hand: once the Evals run's records are committed, this judges every interview pack and every model feature's D11 gate with the very function production calls, in production's mode.

**Evidence.** The committed evaluation records themselves; this gate reads them, and only from a working tree that matches HEAD where they live.

### 3. Embeddings switched to nomic-embed-text-v1.5, vectors rebuilt, thresholds re-tuned

`embeddings-switch` · RECORD · 7.4; D41; issue #89

**What you do.** Follow docs/deployment.md, "Switching the embedding model": deploy with TEI serving nomic-embed-text-v1.5 at a pinned revision; let the embedding-backfill job verify every workspace (`node dist/embeddings-admin.mjs status` says READY TO RETIRE); retire the old revision (`retire <old> --confirm`, audited per workspace); run `node dist/embedding-calibration.mjs` and land a reviewed CALIBRATED_COSINE_THRESHOLDS row (or record why the default stands) from its report; its latency gate must pass.

**Evidence.** The status and retire output (counts), the calibration report, and the pull request that recorded the thresholds.

**Record** (`gates.embeddings-switch`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `revision` (must be `nomic-ai/nomic-embed-text-v1.5:d768:p90f26ba8`), `vectorsRebuiltAt`, `oldRevisionDeleted: true`, `thresholdsCalibrated: true`, `searchP95Ms`.

## Production operations and public pages

### 4. The deployment is in the repository: the compose file, the deploy set, apply, drift and the VM workflows

`deployment-files` · REPO · 7.4; D47

**What you do.** Nothing by hand: this checks HEAD holds every file the deploy set lists, the apply and drift scripts and the three dispatch workflows, and that the compose file reads.

**Evidence.** The committed files themselves; this gate reads them.

### 5. The web container holds the source readers at their worst, beside its own heap, on every host

`web-memory` · REPO · A-40 and its review

**What you do.** An owner decision. A source upload is read in the web process, so its readers' memory is the web container's: its stated V8 heap, Node's memory outside the heap and the readers at their worst (one read running, its upload and its worker or archive, and the reads allowed to wait) must fit under the web service's mem_limit, or one hostile upload can have the kernel kill the web tier. The readers' bounds are sized to read a 150,000-word Word manuscript, so make the room in the deployment: raise the web mem_limit (on the Mac Mini within the 12 GB OrbStack is given, which may mean lowering another service), lower the web's V8 heap, or run the source readers in a container of their own with its own limit. This gate reads the compose files as committed and passes once the sum fits on both hosts.

**Evidence.** The committed compose files and the readers' bounds; this gate computes the sum.

### 6. A staging environment that mirrors production

`staging` · RECORD · 7.4

**What you do.** There is no staging while the service is self-hosted on the Mac Mini (D47, 2026-12-11), so this stays open. Once on the VM, follow docs/deployment.md, "Staging": the same compose file and images as production, its own project, env file, data and hostname (standard-beta retention only there), deployed first with the VM apply workflow (environment staging).

**Evidence.** docs/deployment.md and the VM apply run that deployed staging.

**Record** (`gates.staging`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `mirrorsProduction: true`.

### 7. Backups, with a restore tested

`backup-restore` · RECORD · 7.4; docs/backup-restore.md

**What you do.** Backups are off while the service is self-hosted on the Mac Mini (D47, 2026-12-11), so this fails BACKUPS_NOT_IN_SERVICE whatever the record says. To pass it: turn backups on (BACKUPS_IN_SERVICE in a reviewed pull request), follow docs/backup-restore.md, "Production backups" (backup.env, the age keys, the nightly encrypted dump off-site, kept 35 days), then run the restore drill, which restores the newest backup into a scratch database and verifies rows, every workspace key and every audit chain.

**Evidence.** The restore-drill run's log (counts and VERIFIED, no data).

**Record** (`gates.backup-restore`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `restoreTestedAt`, `restoredRowsVerified: true`.

### 8. Uptime and error alerts reach someone

`alerting` · RECORD · 7.4

**What you do.** Follow docs/operations/monitoring.md: monitors on /api/livez and /api/readyz for production (through the tunnel on the Mac Mini), Sentry alert rules on new issues and error rate, the backup heartbeat once backups are on, and a test alert of each kind received by the person on call.

**Evidence.** The monitor and alert-rule list (names only) and the test alerts received.

**Record** (`gates.alerting`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `uptimeAlerts: true`, `errorAlerts: true`, `testAlertReceivedAt`.

### 9. A public status page

`status-page` · RECORD · 7.4

**What you do.** Follow docs/operations/monitoring.md, "The status page": publish status.prosveta.club from the uptime provider, fed by the production monitors.

**Evidence.** The status page itself.

**Record** (`gates.status-page`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `url` (https).

### 10. Authenticated DAST nightly; dependency and container scans blocking

`dast-and-scans` · RECORD · 7.H item 2

**What you do.** Confirm the nightly DAST workflow (.github/workflows/dast.yml, docs/operations/dast.md: this commit's production build booted in CI, signed in as an author, an OWASP ZAP baseline scan of the workspace pages and the API's reads; an unlisted alert or any High fails it) ran green, and that the dependency (npm audit, CI's Security job) and container (Trivy, CI's Docker job) gates block a merge. Production is never scanned (owner decision 2026-12-11).

**Evidence.** The DAST workflow (.github/workflows/dast.yml) and a recent green run's URL.

**Record** (`gates.dast-and-scans`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `dastWorkflow`, `dastAuthenticated: true`, `dastNightly: true`, `dependencyScanBlocking: true`, `containerScanBlocking: true`.

### 11. The release procedure: migrations forward-only, and the two-deploy enum rule

`release-procedure` · RECORD · 7.4 (migrations as forward-only); 7.H item 10; issue #50 item 1

**What you do.** Read docs/deployment.md, "Releasing": migrations only go forward (a bad one is fixed by the next migration, never rolled back; apply runs them before the new app starts); a new enum value ships in two deploys, first the code that reads it, then the code that writes it. Record that file as the procedure.

**Evidence.** The release procedure (docs/deployment.md, committed in this repository).

**Record** (`gates.release-procedure`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `releaseProcedure`, `forwardOnlyMigrations: true`, `twoDeployEnumRule: true`.

### 12. An incident runbook and an on-call rota

`incident-response` · RECORD · 7.H item 7

**What you do.** Read docs/operations/incident-response.md (who is paged, the first hour, the kill switches: AI_DISABLED, Stripe, sign-in, a rollback) and set the on-call rota.

**Evidence.** The runbook and the rota.

**Record** (`gates.incident-response`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `runbook`, `onCallRota`.

### 13. Privacy policy, sub-processors, terms and the AI-use statement published

`public-pages` · RECORD · 7.4; docs/sub-processors.md

**What you do.** Publish the privacy policy (author text never trains models, and reaches the model provider under zero retention), the sub-processor list (the research agent's web search, through Anthropic, included), the terms, and the AI-use statement an author can show a publisher.

**Evidence.** The four published pages.

**Record** (`gates.public-pages`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `privacyPolicy`, `subProcessors`, `terms`, `aiUseStatement` (each https), `privacyStatesNoTraining: true`, `privacyStatesZeroRetention: true`.

### 14. The per-book AI-use record: exportable, and true to the ledger

`ai-use-record` · RECORD · 7.4 (the AI-use statement's exportable per-book record)

**What you do.** On the production host, export one book's AI-use record (what the product did and did not write, drawn from AiCallLog and the version sources) and check it against that book's own calls and versions.

**Evidence.** The exported record and a note of what it was checked against.

**Record** (`gates.ai-use-record`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `verifiedAt`, `perBookExportAvailable: true`, `matchesCallLogAndVersionSources: true`.

### 15. The help site published: a guide per page, and the how-tos

`help-site` · RECORD · 7.4 (help site)

**What you do.** Publish the help site (docs-site.yml), written for authors, with a guide for every page of the product and the how-tos.

**Evidence.** The published site.

**Record** (`gates.help-site`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `url` (https), `guidePerPage: true`, `howTosPublished: true`.

### 16. GDPR: export, deletion, the DPA and records of processing

`gdpr` · RECORD · 7.H item 6

**What you do.** Confirm the workspace export and deletion work end to end in production, publish the data processing agreement, and write the records of processing.

**Evidence.** The DPA and the records of processing: the drafts are docs/legal/dpa.md and docs/legal/records-of-processing.md (7.H-a), each pending legal review.

**Record** (`gates.gdpr`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `dataExport: true`, `deletion: true`, `dpa`, `recordsOfProcessing`.

### 17. Stripe's live-mode webhook verified end to end

`stripe-live-webhook` · RECORD · D43; issue #100

**What you do.** In Stripe's live mode, buy a plan, change it and cancel it with a real card, and confirm each event reached the webhook and changed the workspace's plan.

**Evidence.** Stripe's event log for those events, and the Plan and billing page after each.

**Record** (`gates.stripe-live-webhook`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `verifiedAt`, `liveMode: true`, `eventTypes` (the Stripe events seen).

### 18. Every configured sign-in provider verified live

`sign-in-providers-live` · RECORD · D44; issue #105

**What you do.** Sign in on the production host with each provider the env file configures. For Microsoft, confirm the app registration emits the xms_edov claim (an unvouched address is refused). For Apple, sign in once with "Hide My Email" (a relay address).

**Evidence.** Per provider, a note or screenshot of the sign-in and the account it reached.

**Record** (`gates.sign-in-providers-live`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `providers`: per provider id (`google`, `azure-ad`, `apple`) `{ verifiedAt, evidence }`, Microsoft with `xmsEdovEmitted: true`, Apple with `relayAddressTested: true`.

## Reviews and tests by others

### 19. External penetration test, every high and medium finding fixed

`pen-test` · RECORD · 7.H item 1

**What you do.** Commission an external penetration test of staging, fix every high and medium finding, and have the tester confirm the fixes.

**Evidence.** The report (kept privately; the record names where) and the retest.

**Record** (`gates.pen-test`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `tester`, `reportDate`, `highFound`, `mediumFound`, `highOpen`, `mediumOpen`.

### 20. Load test at ten times launch traffic, streams included

`load-test` · RECORD · 7.H item 3

**What you do.** Follow docs/operations/load-test.md: run `npm run load:http` with 100 authors (ten times the expected launch concurrency of about ten, owner decision 2026-12-11), streaming interview rounds included, on the Mac Mini itself (the figures in that doc are a Linux VM's) BEFORE production takes traffic or in a maintenance window with production stopped, never beside the live service: the published web image of the launch commit in the scratch Compose project `scripts/load-test/docker-compose.load-test.yml` (PgBouncer, the Mac's 2,112 MB limit and 896 MB heap, a scratch database named in DATABASE_URL, no tunnel connector), with the stubbed model at a real model's latency, and confirm stream capacity is enforced: every refusal named (429 STREAM_CAPACITY past it), every accepted stream completed, nothing failed or hung.

**Evidence.** The load test's JSON report (`--out`) and its summary.

**Record** (`gates.load-test`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `ranAt`, `trafficMultiple` (≥ 10), `concurrentStreams`, `streamCapacityEnforced: true`.

### 21. Abuse controls

`abuse-controls` · RECORD · 7.H item 4

**What you do.** Confirm sign-up throttling, the free tier's cost ceiling, and that content the provider refuses is shown plainly to the author.

**Evidence.** Notes of each check. Built in 7.H-a: tests/integration/sign-up.test.ts (throttling), tests/integration/billing.test.ts and tests/guards/model-calls-pass-the-ledger.test.ts (the ceiling), tests/rendered/model-refusal.test.tsx (refusals).

**Record** (`gates.abuse-controls`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `signUpThrottling: true`, `freeTierCostCeiling: true`, `providerRefusalsSurfaced: true`.

### 22. Billing edge cases

`billing-edge-cases` · RECORD · 7.H item 5; D43

**What you do.** Walk a failed payment, a downgrade with books over the limit (read-only, never deleted) and a refund through end to end.

**Evidence.** Notes of each walk. Built (D48, 7.H-a): tests/integration/billing.test.ts and book-writability.test.ts; the refund runbook in docs/operations/incident-response.md.

**Record** (`gates.billing-edge-cases`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `failedPayment: true`, `downgradeOverLimitReadOnly: true`, `refund: true`.

### 23. Counsel signs off the craft-framework list and the wording

`trademark-review` · REPO · 7.H item 12; D41; 6.H item 5

**What you do.** Send docs/launch-reviews/trademark-review.md to counsel, make any change they ask for, and record their sign-off in its Sign-off table by a merged pull request. The commit they reviewed must be in the history of what ships, and nothing they reviewed (the framework-name list and its scan, the packs, templates, readiness model, materials vocabulary, sample book, message catalogue and help site) may change after it, or the sign-off no longer covers what ships. The pattern wording is not part of it: it is reviewed in its own brief, docs/launch-reviews/pattern-review.md, before the pattern feature is released.

**Evidence.** The brief's Sign-off table as committed (this gate reads it, and asks git about its commit).

## The owner tests it

### 24. The owner's own end-to-end test of the product, exports and readiness checklists included

`owner-test` · RECORD · D45 (replaces 7.H items 8, 9 and 11: the closed beta, the author trial, the output review)

**What you do.** Use the product end to end as an author would: sign in, the first session, the bible, the maps, interviews, the manuscript, every export format (DOCX, EPUB, print PDF, Markdown) and the readiness checklists on both publishing paths. Fix or answer what you find. docs/launch-reviews/output-review.md is a brief you may still use.

**Evidence.** Your notes, or the list of issues found and how each was fixed or answered. There is no minimum count.

**Record** (`gates.owner-test`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `exportsTested: true`, `readinessChecklistsTested: true`, optional `issues`: `{ summary, resolution: { pullRequest } | { answer } }`.

### 25. The injection red-team runs nightly, and its latest run passed

`injection-redteam` · RECORD · 2.H; D17; .github/workflows/injection-redteam.yml

**What you do.** Set the repository variable INJECTION_REDTEAM_ENABLED=true, let it run nightly against the real model, and record the latest run the week of launch.

**Evidence.** The latest nightly run.

**Record** (`gates.injection-redteam`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `nightlyEnabled: true`, `latestRunAt`, `latestRun` (https), `latestRunPassed`.

## The production environment, on launch day

### 26. Zero data retention declared: AI_RETENTION_MODE=zdr

`zero-retention` · CONFIG · D5 (amended 2026-11-19); 7.4; D41

**What you do.** Set AI_RETENTION_MODE=zdr (and remove ANTHROPIC_ZDR_CONFIRMED). The Anthropic organization's arrangement was confirmed on 2026-12-04 (D41).

**Evidence.** The production env file.

### 27. The model layer is on: a provider key, no kill switch

`ai-on` · CONFIG · D5; 2.1

**What you do.** Set ANTHROPIC_API_KEY; leave AI_DISABLED unset.

**Evidence.** The production env file.

### 28. No stubbed model

`no-model-stub` · CONFIG · D13

**What you do.** Leave AI_MODEL_STUB unset.

**Evidence.** The production env file.

### 29. No test sign-in

`no-test-sign-in` · CONFIG · D44 (D13's rule)

**What you do.** Leave AUTH_TEST_SIGN_IN unset.

**Evidence.** The production env file.

### 30. The exporter's tools run sandboxed

`export-sandbox-on` · CONFIG · D42

**What you do.** Leave EXPORT_SANDBOX unset (never off).

**Evidence.** The production env file.

### 31. The prose-check review page is off

`prose-review-off` · CONFIG · D37 addendum B

**What you do.** Leave PROSE_REVIEW unset (or off).

**Evidence.** The production env file.

### 32. Game projects are off

`game-off` · CONFIG · D68, D74

**What you do.** Leave GAME unset (or off): the launch is of books. Games have a release of their own.

**Evidence.** The production env file.

### 33. Story patterns are off

`patterns-off` · CONFIG · D51, D65

**What you do.** Leave PATTERNS unset (or off): story patterns have a release of their own (8.H).

**Evidence.** The production env file.

### 34. The catalogue review page is off

`pattern-catalogue-review-off` · CONFIG · D111

**What you do.** Leave PATTERN_CATALOGUE_REVIEW unset (or off).

**Evidence.** The production env file.

### 35. Rate limits on

`rate-limits-on` · CONFIG · 0.4 (the three rate-limit tiers); 2.H (model calls a minute)

**What you do.** Leave RATE_LIMIT_ENABLED unset (or 1).

**Evidence.** The production env file.

### 36. Virus scanning strict

`av-scan-strict` · CONFIG · 0.4 (ClamAV); 1.3; 6.2

**What you do.** Leave AV_SCAN_MODE unset (or strict).

**Evidence.** The production env file.

### 37. Emails on, and delivered

`emails-on` · CONFIG · D44

**What you do.** Leave EMAILS unset (or on), and set SMTP_HOST so mail leaves the process (unset, it goes to the console sink).

**Evidence.** The production env file.

### 38. Prose checks on

`prose-checks-on` · CONFIG · D34

**What you do.** Leave PROSE_CHECKS unset (or on).

**Evidence.** The production env file.

### 39. Errors reported (Sentry)

`error-reporting` · CONFIG · 7.4 (uptime and error alerts); 0.4

**What you do.** Set SENTRY_DSN, so errors are reported and the error alerts have something to read.

**Evidence.** The production env file.

### 40. The exporter's start-up checks accept the environment

`exporter-starts` · CONFIG · D39; D42; src/lib/startup-checks.ts (exporterConfigProblems)

**What you do.** Fix whatever the exporter would refuse to start with, judged over its image's own settings (deploy/exporter/Dockerfile) with the env file on top, as the container sees them.

**Evidence.** The production env file.

### 41. At least one sign-in provider fully configured, none in part

`sign-in-providers` · CONFIG · D44

**What you do.** Configure Google, Microsoft and/or Apple: every variable of each provider you offer, none of the others.

**Evidence.** The production env file.

### 42. Stripe in SaaS mode with a live key, its webhook secret and both prices

`billing-live` · CONFIG · D43; issue #100

**What you do.** Set STRIPE_SECRET_KEY (a live key), STRIPE_WEBHOOK_SECRET (the live endpoint's), STRIPE_PRICE_AUTHOR and STRIPE_PRICE_PRO (live prices).

**Evidence.** The production env file.

### 43. The master keys are set, long enough, and not the development fallbacks

`secrets` · CONFIG · 0.3

**What you do.** Set DATA_ENCRYPTION_KEY and AUTH_SECRET (openssl rand -base64 48 each), kept in the secret store.

**Evidence.** The production env file.

### 44. Embeddings from TEI, on the production model, with calibrated thresholds

`embeddings-production` · CONFIG · D8; D41; issue #89; 7.4

**What you do.** Set EMBEDDING_PROVIDER=tei, its base URL inside the deployment, EMBEDDING_TEI_MODEL=nomic-ai/nomic-embed-text-v1.5, EMBEDDING_TEI_DIMENSIONS=768, and its query and passage prefixes; carry the calibrated thresholds (the embeddings-switch gate's work).

**Evidence.** The production env file.

### 45. APP_URL and NEXTAUTH_URL are the public https origin

`public-urls` · CONFIG · 0.3; 7.4

**What you do.** Set APP_URL and NEXTAUTH_URL to the public https origin (every link and sign-in callback is built on them).

**Evidence.** The production env file.

### 46. The env file holds what the production compose file requires

`compose-variables` · CONFIG · 7.4 (D47); deploy/docker-compose.prod.yml

**What you do.** Set every variable the compose file requires: the two service passwords (letters, digits, - and _, at least 24), the data key, the auth secret and TEI_MODEL_REVISION (the model repository's commit, docs/deployment.md).

**Evidence.** The production env file.

### 47. The production start-up checks accept the environment

`production-starts` · CONFIG · src/lib/startup-checks.ts; src/env-schema.ts (the schema src/env.ts validates at load)

**What you do.** Fix whatever the web tier, the worker and the exporter would refuse to start with: the start-up checks, and the schema every process validates its environment against when it loads (judged as NODE_ENV=production, the images' own setting).

**Evidence.** The production env file.
