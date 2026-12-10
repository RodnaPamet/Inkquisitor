# Launch checklist

<!-- Generated from src/lib/launch/checklist.ts by `npm run launch:check -- --write-doc`. Do not edit by hand:
     tests/unit/launch/checklist-doc.test.ts fails when this file and the checklist differ. -->

Every gate a public launch waits on, in the order you do them. Internal: never on the help site.

Run it with `npm run launch:check -- --env-file <path to the production env file>`. It prints every gate as
PASS, FAIL (with the reason), NOT RECORDED or NOT CHECKED, and exits 1 until every gate passes. It is not a CI
check: it fails until launch, by design. It reads the env file itself, never prints a value from it, and
refuses a file inside this repository that git tracks or does not ignore.

Three kinds of gate:

- **CONFIG** is judged against the production env file you pass: whether a variable is set and, for a few,
  which of its named values it holds. Without `--env-file` every CONFIG gate is NOT CHECKED.
- **REPO** is judged from this repository: the evaluation records (with the function production itself calls)
  and the tables of `output-review.md` and `trademark-review.md`.
- **RECORD** is a human act you record in `docs/launch-reviews/launch-record.json` (format `inkquisitor-launch-record/1`),
  by a reviewed pull request. Every record carries `recordedAt` (a past date, `YYYY-MM-DD`), `recordedBy` (a
  name, never an email address), `evidence` (an https URL or a path in this repository, which must exist) and
  optional `notes`, plus the fields its gate lists. An unknown gate id or field is refused by name. A record
  must describe the act the gate asks for (a beta of 50 authors, not 30); a truthful record of an act that went
  badly (a missed retention target, findings still open) is accepted and FAILS its gate with the reason.

## In the repository

### 1. The real-model Evals run, its records committed

`anthropic-evals-run` · RECORD · D11; .github/workflows/evals.yml

**What you do.** Dispatch the Evals workflow on the ANTHROPIC_API_KEY secret with every input on (packs, reconcile, research, rephrase, sources, bible_facts, continuity, book_level, materials), review the records it uploads, and commit them by a reviewed pull request.

**Evidence.** The workflow run's URL and the pull request that committed its records.

**Record** (`gates.anthropic-evals-run`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `ranAt`, `workflowRun` (https), `recordsPullRequest` (https).

### 2. Every pack and model feature has a real model's record production accepts

`real-model-records` · REPO · D11; GATE_REPORTS (src/lib/evals/record-gate-reports.ts); the pack mount gate

**What you do.** Nothing by hand: once the Evals run's records are committed, this judges every interview pack and every model feature's D11 gate with the very function production calls, in production's mode.

**Evidence.** The committed evaluation records themselves; this gate reads them.

### 3. Embeddings switched to nomic-embed-text-v1.5, vectors rebuilt, thresholds re-tuned

`embeddings-switch` · RECORD · 7.4; D41; issue #89

**What you do.** Run TEI with nomic-embed-text-v1.5 (768 dimensions, its search_query / search_document prefixes), rebuild every vector under its revision with the resumable backfill, delete the old revision's vectors, re-tune the near-duplicate thresholds and the retriever's top-k against the evaluation sets, and measure search latency against the 4.H-b budget.

**Evidence.** The pull request that re-tuned the thresholds, and the rebuild's completion (counts) and the latency measured.

**Record** (`gates.embeddings-switch`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `revision` (must be `nomic-ai/nomic-embed-text-v1.5:d768:p90f26ba8`), `vectorsRebuiltAt`, `oldRevisionDeleted: true`, `thresholdsCalibrated: true`, `searchP95Ms`.

## Production operations and public pages

### 4. A staging environment that mirrors production

`staging` · RECORD · 7.4

**What you do.** Stand up staging with the same images, migrations and services as production (its own data, never an author's), and deploy to it first.

**Evidence.** Where staging is described (a repository doc or a URL to its runbook).

**Record** (`gates.staging`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `mirrorsProduction: true`.

### 5. Backups, with a restore tested

`backup-restore` · RECORD · 7.4; docs/backup-restore.md

**What you do.** Take production backups on a schedule, restore the latest into a scratch or staging database, and read a workspace back (rows, decryption, the audit chain).

**Evidence.** The restore drill's notes or log.

**Record** (`gates.backup-restore`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `restoreTestedAt`, `restoredRowsVerified: true`.

### 6. Uptime and error alerts reach someone

`alerting` · RECORD · 7.4

**What you do.** Alert on the readiness probe (/api/readyz) and on error rates, and send a test alert through to the person on call.

**Evidence.** The alert configuration and the test alert received.

**Record** (`gates.alerting`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `uptimeAlerts: true`, `errorAlerts: true`, `testAlertReceivedAt`.

### 7. A public status page

`status-page` · RECORD · 7.4

**What you do.** Publish a status page fed by the uptime checks.

**Evidence.** The status page itself.

**Record** (`gates.status-page`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `url` (https).

### 8. Authenticated DAST nightly; dependency and container scans blocking

`dast-and-scans` · RECORD · 7.H item 2

**What you do.** Run an authenticated DAST scan nightly against staging, and confirm the dependency (npm audit) and container (Trivy) gates block a merge.

**Evidence.** The DAST workflow (a repository path) and a recent run.

**Record** (`gates.dast-and-scans`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `dastWorkflow`, `dastAuthenticated: true`, `dastNightly: true`, `dependencyScanBlocking: true`, `containerScanBlocking: true`.

### 9. The release procedure names the two-deploy enum rule

`two-deploy-enum-rule` · RECORD · 7.H item 10; issue #50 item 1

**What you do.** Write the release procedure so it says: a new enum value ships in two deploys, first the code that reads it, then the code that writes it, so a container on the previous image never meets a row it cannot read.

**Evidence.** The release procedure (a repository path).

**Record** (`gates.two-deploy-enum-rule`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `releaseProcedure`.

### 10. An incident runbook and an on-call rota

`incident-response` · RECORD · 7.H item 7

**What you do.** Write the incident runbook (who is paged, the first hour, the kill switches: AI_DISABLED, Stripe, sign-in) and set the on-call rota.

**Evidence.** The runbook and the rota.

**Record** (`gates.incident-response`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `runbook`, `onCallRota`.

### 11. Privacy policy, sub-processors, terms and the AI-use statement published

`public-pages` · RECORD · 7.4; docs/sub-processors.md

**What you do.** Publish the privacy policy (author text never trains models, and reaches the model provider under zero retention), the sub-processor list (the research agent's search provider included), the terms, and the AI-use statement an author can show a publisher.

**Evidence.** The four published pages.

**Record** (`gates.public-pages`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `privacyPolicy`, `subProcessors`, `terms`, `aiUseStatement` (each https), `privacyStatesNoTraining: true`, `privacyStatesZeroRetention: true`.

### 12. GDPR: export, deletion, the DPA and records of processing

`gdpr` · RECORD · 7.H item 6

**What you do.** Confirm the workspace export and deletion work end to end in production, publish the data processing agreement, and write the records of processing.

**Evidence.** The DPA and the records of processing.

**Record** (`gates.gdpr`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `dataExport: true`, `deletion: true`, `dpa`, `recordsOfProcessing`.

### 13. Stripe's live-mode webhook verified end to end

`stripe-live-webhook` · RECORD · D43; issue #100

**What you do.** In Stripe's live mode, buy a plan, change it and cancel it with a real card, and confirm each event reached the webhook and changed the workspace's plan.

**Evidence.** Stripe's event log for those events, and the Plan and billing page after each.

**Record** (`gates.stripe-live-webhook`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `verifiedAt`, `liveMode: true`, `eventTypes` (the Stripe events seen).

### 14. Every configured sign-in provider verified live

`sign-in-providers-live` · RECORD · D44; issue #105

**What you do.** Sign in on the production host with each provider the env file configures. For Microsoft, confirm the app registration emits the xms_edov claim (an unvouched address is refused). For Apple, sign in once with "Hide My Email" (a relay address).

**Evidence.** Per provider, a note or screenshot of the sign-in and the account it reached.

**Record** (`gates.sign-in-providers-live`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `providers`: per provider id (`google`, `azure-ad`, `apple`) `{ verifiedAt, evidence }`, Microsoft with `xmsEdovEmitted: true`, Apple with `relayAddressTested: true`.

## Reviews and tests by others

### 15. External penetration test, every high and medium finding fixed

`pen-test` · RECORD · 7.H item 1

**What you do.** Commission an external penetration test of staging, fix every high and medium finding, and have the tester confirm the fixes.

**Evidence.** The report (kept privately; the record names where) and the retest.

**Record** (`gates.pen-test`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `tester`, `reportDate`, `highFound`, `mediumFound`, `highOpen`, `mediumOpen`.

### 16. Load test at ten times launch traffic, streams included

`load-test` · RECORD · 7.H item 3

**What you do.** Load-test staging at ten times expected launch traffic with concurrent streaming interview sessions, and confirm stream capacity is enforced (429 STREAM_CAPACITY past it).

**Evidence.** The load test's report.

**Record** (`gates.load-test`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `ranAt`, `trafficMultiple` (≥ 10), `concurrentStreams`, `streamCapacityEnforced: true`.

### 17. Abuse controls

`abuse-controls` · RECORD · 7.H item 4

**What you do.** Confirm sign-up throttling, the free tier's cost ceiling, and that content the provider refuses is shown plainly to the author.

**Evidence.** Notes of each check.

**Record** (`gates.abuse-controls`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `signUpThrottling: true`, `freeTierCostCeiling: true`, `providerRefusalsSurfaced: true`.

### 18. Billing edge cases

`billing-edge-cases` · RECORD · 7.H item 5; D43

**What you do.** Walk a failed payment, a downgrade with books over the limit (read-only, never deleted) and a refund through end to end.

**Evidence.** Notes of each walk.

**Record** (`gates.billing-edge-cases`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `failedPayment: true`, `downgradeOverLimitReadOnly: true`, `refund: true`.

### 19. Output review by a literary agent and a self-published author

`output-review` · REPO · 7.H item 11; D41; 6.H item 3

**What you do.** Send docs/launch-reviews/output-review.md's brief to both reviewers, record every finding in its Findings table, fix or answer each, and fill the Sign-off table.

**Evidence.** The brief's Findings and Sign-off tables (this gate reads them).

### 20. Counsel signs off the craft-framework list and the wording

`trademark-review` · REPO · 7.H item 12; D41; 6.H item 5

**What you do.** Send docs/launch-reviews/trademark-review.md to counsel, make any change they ask for, and record their sign-off in its Sign-off table.

**Evidence.** The brief's Sign-off table (this gate reads it).

## Authors use it

### 21. Ten authors for a week; their top five friction points fixed

`author-trial` · RECORD · 7.H item 9; D16 (2.H item 8)

**What you do.** Run the owner-run trial: ten authors use the product for a week; collect what got in their way, and fix or answer the top five.

**Evidence.** The trial's notes.

**Record** (`gates.author-trial`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `startedAt`, `endedAt` (≥ 7 days), `authors` (≥ 10), `frictionPoints`: exactly five `{ summary, resolution: { pullRequest } | { answer } }`.

### 22. A closed beta of fifty authors for four weeks meets its retention target

`closed-beta` · RECORD · 7.H item 8

**What you do.** Agree and write down the retention target BEFORE the beta starts; run fifty authors for four weeks; measure retention by the definition agreed. Launch only if it is met.

**Evidence.** The target as written before the start (`targetEvidence`), and the measurement.

**Record** (`gates.closed-beta`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `targetAgreedAt` (before `startedAt`), `targetEvidence`, `startedAt`, `endedAt` (≥ 28 days), `authors` (≥ 50), `retentionTarget: { definition, percent }`, `retentionMeasuredPercent`, `retentionMet`.

### 23. The injection red-team runs nightly, and its latest run passed

`injection-redteam` · RECORD · 2.H; D17; .github/workflows/injection-redteam.yml

**What you do.** Set the repository variable INJECTION_REDTEAM_ENABLED=true, let it run nightly against the real model, and record the latest run the week of launch.

**Evidence.** The latest nightly run.

**Record** (`gates.injection-redteam`): `recordedAt`, `recordedBy`, `evidence`, optional `notes`, and `nightlyEnabled: true`, `latestRunAt`, `latestRun` (https), `latestRunPassed`.

## The production environment, on launch day

### 24. Zero data retention declared: AI_RETENTION_MODE=zdr

`zero-retention` · CONFIG · D5 (amended 2026-11-19); 7.4; D41

**What you do.** Set AI_RETENTION_MODE=zdr (and remove ANTHROPIC_ZDR_CONFIRMED). The Anthropic organization's arrangement was confirmed on 2026-12-04 (D41).

**Evidence.** The production env file.

### 25. The model layer is on: a provider key, no kill switch

`ai-on` · CONFIG · D5; 2.1

**What you do.** Set ANTHROPIC_API_KEY; leave AI_DISABLED unset.

**Evidence.** The production env file.

### 26. No stubbed model

`no-model-stub` · CONFIG · D13

**What you do.** Leave AI_MODEL_STUB unset.

**Evidence.** The production env file.

### 27. No test sign-in

`no-test-sign-in` · CONFIG · D44 (D13's rule)

**What you do.** Leave AUTH_TEST_SIGN_IN unset.

**Evidence.** The production env file.

### 28. The exporter's tools run sandboxed

`export-sandbox-on` · CONFIG · D42

**What you do.** Leave EXPORT_SANDBOX unset (never off).

**Evidence.** The production env file.

### 29. The prose-check review page is off

`prose-review-off` · CONFIG · D37 addendum B

**What you do.** Leave PROSE_REVIEW unset (or off).

**Evidence.** The production env file.

### 30. At least one sign-in provider fully configured, none in part

`sign-in-providers` · CONFIG · D44

**What you do.** Configure Google, Microsoft and/or Apple: every variable of each provider you offer, none of the others.

**Evidence.** The production env file.

### 31. Stripe in SaaS mode with a live key, its webhook secret and both prices

`billing-live` · CONFIG · D43; issue #100

**What you do.** Set STRIPE_SECRET_KEY (a live key), STRIPE_WEBHOOK_SECRET (the live endpoint's), STRIPE_PRICE_AUTHOR and STRIPE_PRICE_PRO (live prices).

**Evidence.** The production env file.

### 32. The master keys are set, long enough, and not the development fallbacks

`secrets` · CONFIG · 0.3

**What you do.** Set DATA_ENCRYPTION_KEY and AUTH_SECRET (openssl rand -base64 48 each), kept in the secret store.

**Evidence.** The production env file.

### 33. Embeddings from TEI, on the production model, with calibrated thresholds

`embeddings-production` · CONFIG · D8; D41; issue #89; 7.4

**What you do.** Set EMBEDDING_PROVIDER=tei, its base URL inside the deployment, EMBEDDING_TEI_MODEL=nomic-ai/nomic-embed-text-v1.5, EMBEDDING_TEI_DIMENSIONS=768, and its query and passage prefixes; carry the calibrated thresholds (the embeddings-switch gate's work).

**Evidence.** The production env file.

### 34. APP_URL and NEXTAUTH_URL are the public https origin

`public-urls` · CONFIG · 0.3; 7.4

**What you do.** Set APP_URL and NEXTAUTH_URL to the public https origin (every link and sign-in callback is built on them).

**Evidence.** The production env file.

### 35. The production start-up checks accept the environment

`production-starts` · CONFIG · src/lib/startup-checks.ts

**What you do.** Fix whatever the web tier and the worker would refuse to start with (judged as NODE_ENV=production, the images' own setting).

**Evidence.** The production env file.
