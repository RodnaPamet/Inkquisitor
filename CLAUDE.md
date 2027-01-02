# CLAUDE.md

Guidance for Claude Code (and anyone else) working in this repository.

Inkquisitor takes an author from a book concept to publishing readiness by
reverse prompting: the product asks, the author answers, and the answers become
the book bible. **`docs/ROADMAP.md` is the source of truth for intent**: the
owner's decisions are its section 2, the rules every change obeys its section 3,
and the work is its phases, one pull request per subphase. Phase 8 (story
patterns: dissection, a built-in catalogue, recombination, on a Tensor Logic
engine) keeps each subphase's full prompt and its design in
`docs/patterns/ROADMAP.md`. Phases 10–19 (the desktop application, and game
development with Blender, Unreal, Unity and Maya; being built, nothing released) keep
theirs in `docs/game/ROADMAP.md` and `docs/game/phases/`.

Inkquisitor is carved out of inflect-compliance (same owner, same licensor,
BUSL-1.1). Code is copied at a recorded commit, never shared as a package
(decision D6), and every copied or adapted file is listed in
`docs/carve-manifest.md`. Do not copy compliance domain code.

## Working agreements (Claude Code sessions)

The owner's standing instructions for how Claude drives changes here (recorded
2026-12-22; given to sessions before that). They are written down because the
execution environment is ephemeral: only committed files survive.

- **Open a pull request once the work is pushed.** Do not leave finished work
  sitting on a branch, and do not wait to be asked.
- **Merge every green pull request you own**, with no per-PR confirmation.
  Green means every required check in the repository's ruleset (`Lint`,
  `Typecheck`, `Test`, `Build`, `Security`, `CodeQL`, `Docker`, `E2E`; the
  ruleset is the authority) has completed successfully on the CURRENT head,
  verified by name and freshly, with no merge conflict. A pending, missing or
  failing required check is not green. Never merge past one, never bypass or
  admin-merge, and never lower a gate to get green: drive the pull request to
  green, or say exactly what blocks it.
- **A SIGNIFICANT change** (a schema migration, a security-relevant change, a
  dependency major bump) is merged on the same terms, but carries a `Risk
  assessment` and a `Rollback plan` in its description first.
- **A decision that is the owner's is asked, never assumed.** A merge is not
  one: this agreement makes it.

`.claude/skills/steward/SKILL.md` applies these: how to read the checks, how a
merge is made, what to run before a push.

## Commands

```bash
npm run dev               # Next.js dev server on :3000
npm run build             # next build --webpack
npm run build:check       # the build, failing on any warning, a Node-only proxy bundle or server env in a client chunk (CI's Build)
npm start                 # next start (after build)
npm run worker            # BullMQ worker from source (tsx; loads .env then .env.local, as next dev does)
npm run local             # the LOCAL (desktop) edition from source: web and worker, against the compose stack (10.3; its own two secrets in .env.local; a way in only with INKQUISITOR_LOCAL_TEST_LANE=1 AUTH_TEST_SIGN_IN=1 until 11.3)
npm run tool-host         # the TOOL HOST (13.2), local edition only, beside npm run local with the same environment: the one process that starts a tool (needs FILE_STORAGE_ROOT, and the test lane until the tools are released; there the stand-in plays every tool, and -- --real-tools takes the real ones)
npm run test:blender      # Jest, blender project (tests/blender): our Blender adapter on a real Blender 5.2 in bubblewrap (INK_BLENDER, EXPORT_BWRAP_PATH; fails without them); nightly, never in npm test
node scripts/audit-python-locks.js   # known vulnerabilities in every package lock under bridges/ (the Security check's; pip-audit from bridges/audit.lock)
node scripts/check-gpl-folder.js   # no product code under bridges/blender (GPL); --package <dir>: a packaged folder carries it whole, with its LICENSE (14.H)
npm run build:worker      # esbuild → dist/worker.mjs, dist/worker-healthcheck.mjs, dist/exporter.mjs, dist/exporter-healthcheck.mjs, dist/ink-check-worker.mjs and the operator's scripts (scripts/build-worker.mjs lists them)
npm run exporter          # the export builder from source (tsx; needs EPUBCHECK_JAR and a Chromium, EXPORT_CHROMIUM_PATH or playwright's)
bash scripts/fetch-epubcheck.sh .tools/epubcheck   # the pinned EPUBCheck, checksum verified (needs a JRE to run)
bash scripts/fetch-bubblewrap.sh .tools/bubblewrap   # the pinned bubblewrap the tools' sandbox runs in (CI's; set EXPORT_BWRAP_PATH to .tools/bubblewrap/usr/bin/bwrap)
npm run game:schemas      # regenerate the committed JSON Schemas of docs/game/schemas/: the game spec, version 1 (12.4, frozen in 12.9) from the templates, and an asset's file (14.1)
npm run export:goldens    # regenerate the export goldens (DOCX, EPUB) from tests/fixtures/export-golden; -- --pdf renders the PDFs too (real tools, sandboxed); -- --ink the ink goldens of tests/fixtures/game-ink instead (12.9)
npm run secret-scan       # scripts/detect-secrets.sh (staged files; --all for every tracked file)
node scripts/check-lock.js   # what npm ci would run (each lock of CHECKED_LOCKS and its package.json), checked with nothing installed: CI runs it before every install
(cd bridges/blender && ruff check . && ruff format --check . && mypy && pytest)   # the Blender runner with no Blender (the Bridges workflow; its tools from bridges/checks.lock; the real Blender: bridges/blender/README.md)
node scripts/compare-checkout.js   # does this checkout hold every migration and LICENSE byte for byte as git stored them (the Windows checkout workflow's)
npm run packs:evaluate    # re-run the interview packs' evaluation sets, structural records beside the packs (2.3); every committed record is a real model's, and a structural run WITHOUT -- --out <dir> replaces it beside its set (this line and every "beside" below), so a structural replay belongs under --out
npm run packs:evaluate -- --no-packs --reconcile   # the reconcile step's sets (2.5): its structural record beside them
npm run packs:evaluate -- --no-packs --research    # the research agent's sets (2.6): its structural record beside them
npm run redteam:injection -- --out redteam-out   # the injection corpus against the REAL model (the nightly workflow runs it; needs a key and a budget)
npm run packs:evaluate -- --no-packs --rephrase    # "Ask me this differently"'s set (2.H): its structural record beside it
npm run packs:evaluate -- --no-packs --sources     # source fact extraction's set (4.0): its structural record beside it
npm run packs:evaluate -- --no-packs --bible-facts # bible fact extraction's set (4.1): five synthetic bibles, its structural record beside it
npm run packs:evaluate -- --no-packs --continuity  # the nightly deep continuity check's set (4.2): its structural record beside it
npm run packs:evaluate -- --no-packs --selection-detection=CLEAN60   # the reasoning roadmap's detection report on one sample (FRESH when none is named; THIRD needs its committed similarities), its calls and cost printed first; no model without `--generator model`; a report, never a gate (docs/reasoning/ROADMAP.md)
npm run continuity:labels -- check   # the pairs two readers label, and the fiction editor's sheet (docs/reasoning/labelling/): make | check | score --a --b [--settled] [--out] | kinds --sheet | third-make --record --out | third-apply --record --sheet (the third holdout's flagged pairs, labelled without their arm); no model
npm run continuity:selection     # the deep check's selection benchmark: every arm, paired intervals, nights, planning work (-- --holdout --fresh: the used holdouts too; --fresh --scores <file>: the semantic arm on it; --third --scores <file>: the third holdout, used, with its pre-check; the fourth is unused and has no flag on purpose); no model, writes nothing
npm run continuity:report -- --all   # the nightly check's pilot report: by book (an ordinal), pass and size, the nights, cost, decisions, dismissals and cuts; counts only, read-only (-- --workspace <id>; --json; docs/reasoning/ROADMAP.md)
npm run continuity:embeddings    # the semantic arm's similarities, made or checked (-- --check) against a TEI, for the first set, (--fresh) the fresh one or (--third) the third; benchmark only (docs/reasoning/ROADMAP.md)
npm run packs:evaluate -- --no-packs --book-level  # the stress test's, the gap ranking's and the rounds summary's sets (4.3): their structural records
npm run packs:evaluate -- --no-packs --question-order  # the interview tie-break's set (4.4): its structural record beside it
npm run packs:evaluate -- --no-packs --draft-read  # the nightly draft reading's set (5.3): its structural record beside it
npm run packs:evaluate -- --no-packs --materials   # the nine material prompts' one set, adversarial cases included (6.3): its structural record beside it
npm run packs:evaluate -- --no-packs --game        # the game's own reconcile's set (12.5): its structural record beside it (the Evals workflow's `game` input makes the model's)
npm run packs:evaluate -- --no-packs --patterns    # the story pattern sets (8.1): the reading bar, the abstraction set and the gold report; structural records beside them, replacing the committed model records unless -- --out <dir> (a structural replay belongs there; under a model: ALONE, at most first, D88)
npm run patterns:dissect -- --work <odyssey|commedia> --sources <dir> --budget-usd <n>   # one catalogue work read offline into a candidate file, from the two pinned files (structural by default; the stub; the real model only inside an Evals run, the `catalogue_work` input, and only once the owner has reviewed aliases.json and figures.json, D111)
node scripts/patterns/build-gold-excerpts.js --from <dir>   # the gold report's excerpts, cut from the two pinned files by 8.2's strip (SHA-256 checked; without --from it fetches them once)
npm run packs:evaluate -- --judge                  # also the judge's report over the pack records written (2.H; a report, never a gate)
npm run packs:evaluate -- --prose-judge            # the prose-usefulness judge over the 500 sampled findings (5.H-b; Evals only, a report; no key: NOT JUDGED)
npm run records:regrade   # every committed evaluation record graded again as production judges it, read-only (D104): one line a record, ids, codes and counts; -- --extra <dir> an Evals --out too; exits 0 though a record fails (read the lines), 3 on a record or gate left ungraded, and with -- --strict 1 on a production-gated record that fails to mount
npm run prose:usefulness  # the prose checks' usefulness over the public-domain corpus: per rule, before (the frozen sample), after, and HELD OUT (the pinned figures; 5.H-b)
npm run launch:check -- --env-file <path>   # the launch checklist: every public-launch gate PASS / FAIL / NOT RECORDED / NOT CHECKED; exits 1 until all pass (never a required check); -- --no-config judges REPO and RECORD only (the Launch check workflow); -- --write-doc regenerates docs/launch-reviews/launch-checklist.md
npm run engine:record -- --tool <blender|maya|unity|unreal> --role <role>   # THE BY-HAND RECORD (13.1), on a computer that has the tool: drives our adapter in a throwaway project it makes, writes docs/engine-records/; Blender has a recorder, the others come with their adapters
DEPLOY_TARGET=mac ENVIRONMENT=production deploy/apply.sh   # ON THE MAC MINI: preflight HEAD's commit; CONFIRM=1 applies; ACTION=rollback (docs/deployment.md)
DEPLOY_TARGET=mac ENVIRONMENT=production deploy/check-drift.sh   # is the Mac Mini running its commit's files? (exit 1: drift)
ENVIRONMENT=staging VM_SSH_TARGET=<user@vm> deploy/apply.sh   # the VM (later): preflight main's HEAD over SSH; CONFIRM=1 applies
node dist/embeddings-admin.mjs status       # in a web container: the embedding backfill (retire-others --confirm, restart)
node dist/embedding-calibration.mjs         # in a web container, where TEI is: thresholds, top-k, the query-latency gate
npm run docs:build        # the Starlight help site (site/), from docs/user/
npm run lint              # eslint . (flat config, eslint.config.mjs)
npm run typecheck         # tsc --noEmit, then packages/ui alone (no `@/` imports there)
npm test                  # Jest, unit (tests/unit, tests/guards, eslint-rules/__tests__) + rendered projects — no DB, no network
npm run test:integration  # Jest, integration project (tests/integration) — real PostgreSQL and Redis
npm run test:load         # the load tests at full size: the bible (2,000 elements, 20,000 versions, a 150,000-word manuscript; CI 400 / 4,000 / 30,000), the Continuity page (10,000 facts; CI 2,000), a 150,000-word manuscript's import, outline and scene (CI 30,000) and the Readiness page (2,000 elements, a 150,000-word manuscript; CI 400 / 30,000) and the exports (DOCX, EPUB with EPUBCheck, the bible's Markdown; 150,000 words and 2,000 elements, CI 30,000 / 400)
npm run test:local        # Jest, local project (tests/local): the local edition from its production build (build first), real PostgreSQL and Redis
npm run test:local:browser   # Playwright (tests/local/browser): the local edition's own pages, with the tool host beside the server (build first; LOCAL_E2E_PORT, default 3110)
npm run test:e2e          # Playwright against `next start` on :3100 (E2E_PORT moves it; build first)
npm run load:http -- --target http://127.0.0.1:3100 --authors 100 --out load-report.json   # the HTTP load test (7.H-b): N authors, streams included, against a LOOPBACK production build with the test sign-in and the stubbed model (docs/operations/load-test.md)
npm run db:generate       # prisma generate (also the postinstall step)
npm run db:migrate        # prisma migrate dev
docker compose up -d      # Postgres + pgvector, PgBouncer, Redis, ClamAV
node scripts/carve-audit.mjs <inflect checkout>   # files matching inflect-compliance but missing from the carve manifest (by hand, each hardening subphase)
```

Every one of `lint`, `typecheck`, `test`, `test:integration` and `build` must
pass before a change is finished. CI (`.github/workflows/ci.yml`) runs them as
the checks **Lint**, **Typecheck**, **Test** (unit, migrations, integration
against Postgres with pgvector, built in the job from `deploy/postgres/Dockerfile`,
and Redis; a JRE, the pinned EPUBCheck, a headless Chromium and the pinned bubblewrap with `EXPORT_TOOLS=1`, the tools sandboxed) and **Build** (app through `npm run build:check`,
and the worker bundle), plus
**Security** (`npm audit --omit=dev --audit-level=moderate`, the secret
scan and, 14.2, the audit of the bridges' Python locks: `scripts/audit-python-locks.js` finds every lock under `bridges/`,
asks `pip-audit` about every package of it, those for another system too, and fails on a finding, on a package left out and
on an outage; an exception is a line of `bridges/audit-ignored.json`, for one package, with a reason and an end date), **CodeQL** (javascript-typescript and python; the SARIF is kept as an artifact and
`scripts/sarif-gate.js` fails the check on a high-severity security result)
**Docker** (the app image, the Postgres image and the exporter image: build, Trivy
CRITICAL,HIGH, ignore-unfixed; the Postgres image is smoke-tested too) and **E2E** (Playwright against the production
build and the exporter, with the same built Postgres and Redis; the report is kept as an artifact on failure). The job names are the check names, so never
rename one, and never lower a gate to get a change through
(`tests/unit/ci-workflow.test.ts`: each gate step's run line is held exactly, and so is every `package.json` script a
gate runs; the known ways to make a gate advisory are refused anywhere in `ci.yml`: `continue-on-error`, a swallowed
exit (`|| true`, `set +e`, a lone `&`), an `if:` beyond the four that gate nothing, a `shell:` or `defaults:` key, a
flow-style step, a job `container:`, an `npm_config_*` or `TRIVY_*` setting, a rewrite of an npm script or `.npmrc`,
a write to `$GITHUB_PATH` or `$GITHUB_ENV`). The same test holds what no gate's own line shows: every job's steps in
order by their `uses:` / `run:` lines (`STEP_RUNS`), the workflow as the `yaml` package parses it (`STEP_INPUTS`,
`WORKFLOW_ENV` / `JOB_ENVS`, `JOB_SERVICES`, the keys a job or step may carry), the root's npm lifecycle scripts
exactly (`LIFECYCLE_SCRIPTS`), every repository package npm ci installs, taken from package-lock.json's keys (no
lifecycle script, no `bin`), every other lock entry by where npm ci fetches it (its own package's registry tarball at a
published version with a sha512 integrity; aliases in `LOCK_ALIASES`), exactly which lock entries carry
`hasInstallScript`, both ways (`LOCK_INSTALL_SCRIPTS`: an entry gaining the flag, or a held one losing it, fails),
every command the lock links into
`node_modules/.bin` by entry and target (`LOCK_BINS`), and each repository script a step runs before a gate of its job
by its SHA-256 (`STEP_SCRIPTS`); no `.npmrc`, `binding.gyp` or path under `node_modules` is tracked. So any change to
a CI step, input or variable, a lock change that adds, moves or drops a command or adds or drops a `hasInstallScript`,
and an edit to a step's script is an edit to that test too, in the same diff, after reading what it runs. THE LOCK IS
CHECKED BEFORE IT IS INSTALLED (owner decision 15): the checks of what `npm ci` runs (the gate and lifecycle scripts,
`LOCK_INSTALL_SCRIPTS`, `LOCK_BINS`, `LOCK_ALIASES`, the entry members npm writes, the held key list
`tests/fixtures/npm/package-lock-keys.json`, the repository packages the lock links) live in ONE dependency-free
CommonJS module, `scripts/check-lock.js` (node: built-ins and git only; it checks each lock of `CHECKED_LOCKS`, the
root's and, once it holds one, `desktop/`'s, each with held tables of its own), which every installing job of `ci.yml` runs as
a held gate step, `node scripts/check-lock.js`, after setting up Node and before `npm ci` (the Docker job too, whose
image builds install inside the Dockerfiles). The Jest test requires the same functions from it, so a lock check is
written once, there. A new job, or a step, that installs (a `run:` that installs, or an image whose Dockerfile does)
before that check fails `installsBeforeLockCheck`; a dependency change that moves the held tables also moves the
script's `STEP_SCRIPTS` hash. The docs site's own `site/package-lock.json` (docs-site.yml, not a required check,
contents: read) is not held. The Trivy steps pin `aquasecurity/trivy-action` by commit, and
`evals.yml` and `injection-redteam.yml`, which hold a model key, pin EVERY action by commit SHA (its release in a
comment), as the publishing workflows do. `release.yml` tags and publishes a GitHub
Release from conventional commits with GITHUB_TOKEN alone; `docs-site.yml`
builds the help site and deploys it only on main when Pages is enabled;
`postgres-image.yml` publishes `ghcr.io/rodnapamet/inkquisitor-postgres`
(main only, weekly and on an upstream digest move; build, smoke, Trivy, then
push); `evals.yml` (**Evals**, dispatch only, not a check) makes real-model
pack evaluation records (and, with its `reconcile`, `research`, `rephrase`, `sources`, `bible_facts`, `continuity`, `book_level` and `materials` inputs, the reconcile step's, the research agent's, the rephrase prompt's, source fact extraction's, bible fact extraction's, the deep continuity check's, 4.3's three book-level prompts' and 6.3's nine material prompts' — `book_level` also running 4.4's tie-break, `sources` also 5.3's draft reading)
on `secrets.ANTHROPIC_API_KEY` and uploads them as an artifact, committing
nothing, and every run writes the prose-usefulness judge's report beside them (5.H-b) but two: the choice input `selection_detection` (`none`, `FRESH`, `CLEAN60`) runs its sample ALONE, no pack, set or judge beside it, refuses a budget its calls could not fit and prints its whole record in the job's log (gzip and base64 in numbered lines), and alone and priced too is the boolean `patterns` (8.1: the reading bar, the abstraction set and the gold report, `packs` none and every other set off, dispatched with `budget_usd` 23, D88; its records name `evals-run:<run id>`, and the job's `timeout-minutes` is 360, held against the runner's deadline) (`tests/unit/evals-workflow.test.ts`); `injection-redteam.yml`
(**Injection red-team**, nightly once the repository variable
`INJECTION_REDTEAM_ENABLED` is `true`, and on dispatch; not a check) runs the
prompt-injection corpus against the real model with the same properties
(`tests/unit/injection-redteam-workflow.test.ts`). `launch-check.yml` (**Launch check**,
dispatch only, not a check; D45) runs the launch checklist's REPO and RECORD
gates with `--no-config`, no secrets and `contents: read`
(`tests/unit/launch-check-workflow.test.ts`). `windows-checkout.yml` (**Windows checkout**, when `.gitattributes`, a
migration or LICENSE changes and on dispatch, not a check; 10.1) checks out on Windows with `core.autocrlf=true` and
compares every migration with git's own blob (`tests/unit/windows-checkout-workflow.test.ts`). `bridges.yml` (**Bridges**, when `bridges/`
changes, not a check; 14.2) runs ruff, mypy and pytest over each bridge folder with no tool started, and `blender.yml` (**Blender**, not a check)
runs `bridges/blender` in the `bpy` wheel when it changes and in the program under bubblewrap nightly, where it also runs `npm run test:blender` and leaves the night's engine record as an artifact, and its pictures as another, for a person to look at and land; a later bridge joins `bridges.yml`'s two loops. `local-edition.yml` (**Local**, when the
edition's own files change and on dispatch, not a check; 10.3) runs `tests/local` over the production build and the integration files that
depend on the edition in its test lane (`tests/unit/local-edition-workflow.test.ts`). `dast.yml` (**DAST**, nightly and on dispatch, not a check;
7.H-b) boots this commit's production build on the runner's loopback, signs in through the test sign-in and runs
an authenticated OWASP ZAP baseline scan; an unlisted alert or any High fails it (`tests/unit/dast-workflow.test.ts`).
`app-images.yml` (**App images**, main only, not a check) builds the
app and exporter images for linux/amd64 and linux/arm64 on native runners, gates each with Trivy, pushes them as
`sha-<commit>-<arch>` and then the `sha-<commit>` index over both; **VM check** and **VM apply**
(`vm-check.yml`, `vm-apply.yml`; dispatch only, from main, behind the `production` environment, choice inputs only,
public logs) read and change the VM, the later target (the Mac Mini is deployed locally, D47) (`tests/unit/vm-workflows.test.ts`, `tests/unit/app-images-workflow.test.ts`).

## Stack

Node 24, Next.js 16 (App Router), React 19, TypeScript strict, Tailwind 4,
Prisma 7 with a multi-file schema folder, Zod 4, `@t3-oss/env-nextjs`, Jest 30,
Playwright, ESLint 9 flat config. Versions are kept in step with
inflect-compliance; read the exact ones off `package.json`. tldraw (Phase 3.1)
stays pinned to 3.x with the watermark on (decision D1).

## Layer structure

```
src/app/api/            → route handlers: the HTTP boundary only (parse input, call a usecase, shape the response)
src/app-layer/usecases/ → business logic orchestration (validate → policy → repository → event)
src/app-layer/policies/ → authorization checks, always called before data access
src/app-layer/repositories/ → Prisma queries; every workspace-scoped query filters by workspaceId
src/lib/                → shared infrastructure (db, later auth, observability, storage, AI seam)
src/env.ts, src/env-schema.ts, src/env-client.ts → the server env module (its schema, side-effect free, in env-schema.ts) and the client one
src/components/         → React components (ui/ primitives, layout/ shells, command-palette/, theme/)
packages/ui/            → @inkquisitor/ui, the workspace package of product-neutral primitives
messages/en.json        → next-intl catalogue (English only)
prisma/schema/          → multi-file Prisma schema; base.prisma owns the generator and datasource
```

A call goes `app/api → usecases → policies → repositories`, never sideways or
backwards: a route handler does not import a repository or Prisma, and a
repository does not authorize. Phase 0.4 added:

```
src/app-layer/types.ts       → RequestContext (workspace fields optional) and WorkspaceRequestContext (required)
src/app-layer/jobs/          → BullMQ: types, queue (enqueue), executor-registry, schedules, scheduler, worker
src/lib/observability/       → pino logger + redaction, request context, OTel, Sentry, shutdown, job runner
src/lib/errors/              → typed errors and withApiErrorHandling (every product route handler is wrapped in it; the probes are not)
src/lib/security/, rate-limit/ → the three rate-limit tiers
src/lib/storage/             → local / S3 providers, workspace object keys, ClamAV scan
src/lib/{mailer,redis,startup-checks}.ts, src/lib/http/, src/lib/health/
src/proxy.ts                 → Next 16 proxy (Node runtime), for every path but the static assets and the upload routes: auth + read rate-limit tiers, x-request-id, the workspace gate (0.3), CSP + security headers (0.H)
scripts/worker.ts            → the worker process (bundled by scripts/build-worker.mjs)
eslint-rules/                → the local ESLint plugin (`local/…`)
site/                        → the Starlight help site, publishing docs/user/ only
```

Phase 0.3 (identity, workspaces, RLS) added:

```
src/auth.ts                  → next-auth 4: Google, Microsoft, Apple (each when configured; no password provider since 7.2), JWT sessions backed by UserSession
src/app-layer/context.ts     → getWorkspaceCtx / getWorkspacePageCtx / getUserCtx: session + DB membership → RequestContext
src/app-layer/usecases/      → sign-up (and Google provisioning), members, sessions
src/app-layer/policies/      → assertPermission (audits AUTHZ_DENIED, then a generic 403)
src/app-layer/repositories/  → user, workspace (createWorkspaceWithDek), membership
src/app-layer/events/audit.ts → logEvent(ctx, …), the one writer API of the audit trail
src/lib/auth/                → session-revoked, workspace-gate (proxy), membership claims, redirect-path (passwords and credentials removed in 7.2)
src/lib/db/                  → rls-middleware (runInWorkspaceContext, runWithoutRls), rls-tripwire, db-context, encryption-middleware
src/lib/security/            → encryption, workspace keys, encrypted-fields manifest, sentinel, session-tracker, permission-middleware
src/lib/audit/               → the hash-chained audit writer and user-level auth events
src/app/login, signup, signout, no-workspace; src/app/w/[workspaceSlug]/ (books, settings)
```

Phase 0.H (hardening) added:

```
src/lib/security/csp.ts      → the CSP (nonce + strict-dynamic) and the security headers
src/lib/http/client-ip.ts    → the one client-address rule every rate-limit tier keys on (TRUSTED_PROXY_HOPS)
src/lib/security/progressive-lockout.ts → the password sign-in's lockout (removed with password sign-in, 7.2)
prisma/migrations/…_workspace_last_owner_guard → the database's last-OWNER trigger
scripts/check-build.js       → CI's Build check over the build output and bundles
scripts/carve-audit.mjs      → the carve-manifest audit against an inflect checkout
tests/helpers/api-routes.ts, client-import-graph.ts → the route classes and the import-graph walk the guards share
```

Phase 1.1 (the book bible) added:

```
prisma/schema/bible.prisma   → Book, BibleElement, BibleField, BibleRelation, BibleEntryVersion (append-only)
src/lib/bible/               → kinds (client-safe enum lists), templates/<kind>.json + the registry (templates.ts,
                               template-schema.ts), field-values (type checks + sanitising), snapshot, slug, text
src/lib/security/sanitize.ts → sanitizePlainText / sanitizeRichTextHtml (sanitize-html), the write-path sanitiser
src/app-layer/schemas/bible.ts → the bible API's request shapes (Zod, strict)
src/app-layer/repositories/  → book, bible (elements, fields, relations, versions)
src/app-layer/usecases/      → books, bible-elements, bible-relations, bible-versions; bible-common (the versioned save)
src/app/api/w/[workspaceSlug]/books/** → books, elements, fields, relations, versions, restore
src/lib/http/json-body.ts    → readJsonBody: a malformed body is a 400, never a 500
```

Phase 1.2 (the bible UI) added:

```
src/app/w/[workspaceSlug]/books/**  → books list, book home (the kind board), element page
src/components/bible/        → BooksList, BookBoard, ElementPage, FieldEditor, RelationsPanel, HistoryPanel,
                               the create modals, use-element-autosave
src/lib/bible/               → api-client (client URL table + fetch), ui-model (template views for pages),
                               completeness, snapshot-text (a snapshot as diff lines), page-data (404)
```

Subphase 2.0 (the vector store, D7 and D8) added:

```
deploy/postgres/             → the Postgres image (postgres:16-alpine + pgvector v0.8.7 by tag and commit, gosu rebuilt), smoke.sh, CI's start.sh
prisma/schema/vector.prisma  → VectorEmbedding: vectors only, one table for every revision and source model
src/app-layer/repositories/vector.repository.ts → the ONE way into the store (getVectorRepository); backends under vector/
src/lib/ai/in-deployment-service.ts → the in-deployment address rule and the pinned, bounded dial
src/lib/ai/embeddings/       → provider contract, stub (dev/test default), TEI (production), config, revision, vectorContentHash
```

Phase 1.3 (bible import and export) added:

```
src/lib/archive/zip.ts       → writeZip (fflate, deterministic) and readZip (bounded, refuses by name)
src/lib/bible/bundle-format.ts → the Markdown bundle's files; frontmatter split and safe YAML read
src/lib/bible/bible-pdf.ts, src/lib/pdf/ → the bible as a PDF on the lifted pdfkit helpers (pdfKitFactory, layout; fonts and text since #24)
fonts/noto-sans/             → the PDF's embedded font (Noto Sans 2.015, OFL), read from <cwd> at run time
src/app-layer/usecases/      → bible-export (bundle, PDF), bible-import (bundle, concept note)
src/app/api/w/[workspaceSlug]/books/[bookId]/export/{bundle,pdf}, import/{bundle,concept-note}
src/lib/http/bounded-body.ts → readBoundedBytes: the bounded body read readJsonBody shares
src/components/bible/        → ImportModal, import-messages; export links on BookBoard
```

Phase 1.H (hardening Phase 1) added:

```
prisma/migrations/…_bible_hardening → Book.deletedAt, the list indexes, the purge-window trigger
src/lib/bible/book-retention.ts    → the 30-day restore window (client-safe)
src/app-layer/usecases/            → book-purge (the daily job's work), bible-pages (what each page reads)
src/app/api/w/[workspaceSlug]/deleted-books/** → the recently deleted list, restore
src/components/bible/              → DeleteBookModal, DeletedBooksList, use-export-download
src/app/w/[workspaceSlug]/deleted-books/ → the OWNER's Recently deleted page
tests/guards/schema-index-coverage, find-many-bounded; tests/helpers/prisma-schema-models, bible-load
```

Phase 2.1 (the model layer) added:

```
src/lib/ai/client.ts         → clientForRun: the ONE file that loads @anthropic-ai/sdk; the messages-only middleware (since 10.4 src/lib/ai/providers/anthropic.ts)
src/lib/ai/call-structured.ts → callStructured: one streamed, Zod-validated call (guard, ceiling, one repair, one record)
src/lib/ai/prompt.ts         → definePrompt, the nonce fence (fenceData), the request and repair builders
src/lib/ai/{tiers,model-capabilities,pricing,config,errors,call-record}.ts, src/lib/ai/guard/ (lifted scanners + thin wrapper)
src/app-layer/usecases/model-calls.ts → callStructured(ctx, …) bound to the workspace's ledger
src/app-layer/repositories/ai-call.repository.ts, prisma/schema/ai.prisma → AiCallLog, AiSpendMonth, AiSpendReservation
tests/helpers/fake-anthropic.ts → the fake Messages API the SDK is handed as its fetch
```

Phase 2.2 (the question engine) added:

```
prisma/schema/interview.prisma → InterviewSession, InterviewRound, Question, Answer (append-only)
src/lib/interview/           → the pure core: frontier, plan, candidates (output schema + validation), dedupe, text
                               (normalise, grounding), round (produceRound), stop, dials, packs (+ packs/**), prompt
                               (the 2.1 template + data blocks), storage, generator (interface, GenerationStop),
                               model-seam.ts (THE wiring to 2.1's callStructured), evals/ (coverage set + runner)
prisma/migrations/…_ai_retention_mode → AiCallLog's RETENTION_MODE_UNDECLARED code (D5 amended)
tests/helpers/fake-question-model.ts → the fake Messages API turn that answers the engine's prompt
src/app-layer/usecases/      → interviews, interview-answers, interview-rounds, interview-state, question-embeddings
src/app/api/w/[workspaceSlug]/books/[bookId]/interviews/** → start, list, read, next round, close, stop, answer, skip, decide later
```

Phase 2.3 (dials, personas, pack mounting) added:

```
src/lib/interview/dial-settings.ts → DialSettings, resolveDials (session > book > workspace > code), dialEffects
src/lib/interview/pack-text-scan.ts, pack-evaluation.ts, pack-mount.ts, pack-records-config.ts → the lifted skill mount system
src/lib/interview/packs/**/evaluation-record.json, packs/personas/situations.json → records; the persona situations
src/lib/interview/evals/structural-generator.ts, run-evaluations.ts; scripts/evaluate-packs.ts → npm run packs:evaluate
prisma/migrations/…_interview_dials_and_packs → packPins (write-once), personas ≤ 3, Workspace/BookInterviewDefaults, PACK_CHANGED
src/app-layer/usecases/      → interview-defaults, interview-packs
src/app/api/w/[workspaceSlug]/interview-packs, interview-defaults, books/[bookId]/interview-defaults
src/lib/ai/anthropic-workspace.ts → ANTHROPIC_WORKSPACE_ID, the header an organisation-level key needs
.github/workflows/evals.yml  → real-model evaluation records (dispatch only, artifact, no push)
```

Phase 2.4 (the interview experience) added:

```
src/components/interview/    → InterviewSetupSheet, InterviewLauncher, InterviewSession, QuestionCard, RoundFieldsPanel,
                               InterviewsList, use-interview-stream (lifted), messages (stop reasons and refusals in words)
src/lib/interview/           → stream-events (SSE contract, lifted), stream-response (transport), rephrase, setup (THE 2.3 SEAM),
                               api-client, page-model
src/lib/ai/model-stub.ts     → the stubbed model (AI_MODEL_STUB=1): a local test server's in-process Messages API
src/app-layer/usecases/      → interview-rephrase, interview-pages
src/app/api/w/[workspaceSlug]/books/[bookId]/interviews/{stream,[sessionId]/rounds/stream,…/rephrase}
src/app/w/[workspaceSlug]/books/[bookId]/interviews/{page,new,[sessionId]}
tests/e2e/stub-server.ts     → the second E2E server (E2E_PORT + 2) with the stubbed model
```

Phase 2.5 (enrichment) added:

```
prisma/schema/enrichment.prisma → ReconcileRun, EnrichmentProposal (text encrypted, fixed but for its one decision), EnrichmentCitation
src/lib/enrichment/          → the pure core: vocabulary, schema (output), validate (THE rules), prompt (RECONCILE_PROMPT), reconcile
                               (runReconcileStep), reconciler (interface), model-seam.ts (THE wiring to 2.1), storage, review-rules,
                               record-gate (D11 for reconcile), api-client; evals/ (enrichment.json, adversarial.json, eval-set,
                               evaluation: replay grader, reference reconciler, records; evaluation-record.json)
src/app-layer/usecases/      → enrichment-reconcile (the run; close/stop wrappers), enrichment-review (reads, accept, reject, bulk)
src/app/api/w/[workspaceSlug]/books/[bookId]/interviews/[sessionId]/{proposals/**,rounds/[roundNumber]/reconcile}
src/app/w/[workspaceSlug]/books/[bookId]/interviews/[sessionId]/review → the review page (src/components/enrichment/SessionReview)
```

Phase 2.6 (the research agent, D9) added:

```
prisma/schema/research.prisma → ResearchBrief, ResearchSource, ResearchRun, ResearchFinding, ResearchCitation, ResearchProposal(+Finding), ResearchEgress (D15)
src/lib/ai/server-tool-loop.ts → runServerToolLoop: the web tools' pause_turn loop (one AiCallLog row a request, the tripwire)
src/lib/research/            → the pure core: vocabulary (depth budgets, outcomes), query-egress (THE egress check), sources
                               (quoteFound), prompt (GATHER / FINDINGS / FIT), schema, validate, run (runResearchSteps), researcher,
                               model-seam.ts (THE wiring to 2.1), storage, record-gate, stream-*, api-client; evals/ (research.json,
                               adversarial.json, evaluation: replay grader over a fake web; evaluation-record.json)
src/app-layer/usecases/      → research-briefs (create, attach, dispatch), research-run (the job's work), research-review, research-pages
src/app-layer/jobs/          → `research-run`, one job per run, addressed by id
src/app/api/w/[workspaceSlug]/books/[bookId]/research/** → briefs, sources, runs (+ stream), keep finding, accept / reject proposal
src/app/w/[workspaceSlug]/books/[bookId]/research → the Research page (src/components/research/ResearchPage)
```

Phase 2.H (hardening Phase 2, security and privacy) added:

```
src/lib/redteam/             → the prompt-injection corpus and suite (injection-corpus.json, corpus, injection-suite); scripts/injection-redteam.ts
src/lib/text/                → prompt-disclosure (eight words of a prompt), negation (polarityKept), url-mentions (addressesIn)
src/lib/ai/call-log-retention.ts, src/app-layer/usecases/ai-call-retention.ts → AiCallLog's retention and its daily job
src/lib/bible/picker-query.ts → the relation picker's clamped search
```

Phase 2.H (robustness, cost and evaluation records) added:

```
src/lib/http/stream-capacity.ts   → per-workspace (4) and per-process (128 since 7.H-b; exports 8 of them, #125) stream slots, carved from inflect (takeStreamSlot)
src/lib/security/model-call-rate-limit.ts → chargeModelCalls: model calls a minute per workspace (429 MODEL_RATE_LIMITED)
src/lib/ai/prompt-hash.ts         → promptContentHash: what a record pins besides the version
src/lib/evals/judge.ts            → the evaluation-time judge (model in Evals, structural fallback), never in a product path
src/lib/interview/evals/rephrase* → the rephrase prompt's set, evaluation and record (no production gate: D17)
src/lib/interview/repetition.ts, dedupe-thresholds.ts; src/lib/process-shared-cache.ts; src/lib/bible/field-coercion.ts
tests/guards/evaluation-records-current.test.ts → every prompt and pack hash recomputed against its committed record
```

Phase 3.1 (the canvas platform, D1 and D18) added:

```
prisma/schema/canvas.prisma  → StoryMap (one per book and kind), MapNode (a BibleElement drawn), MapEdge (a BibleRelation drawn), MapSnapshot (append-only)
src/components/canvas/tldraw/ → story node / edge shape utils, edge binding util, serializer (THE round trip), edge-validation,
                               arrow-to-edge, editor-canvas, auto-layout-host (dagre), restore-freeform, add-element-node,
                               rich-text-extensions (tldraw's TipTap list under the override, D20)
src/components/canvas/       → StoryMapCanvas (tldraw host), StoryMapEditor (the dynamic chunk), StoryMapWorkspace (no tldraw),
                               CanvasErrorBoundary, CanvasHistorySidebar, CanvasDiffOverlay, CanvasExportMenu, MapConflictNotice, AddElementPicker
src/lib/canvas/              → map-kinds, limits, shape-types, freeform (sanitiser), map-state (canonical), canvas-diff, canvas-changes(-tldraw),
                               use-canvas-autosave, use-map-autosave, map-save, canvas-export, display, tldraw-assets, api-client
src/app-layer/usecases/story-maps.ts, repositories/story-map.repository.ts, schemas/canvas.ts
src/app/api/w/[workspaceSlug]/books/[bookId]/maps/[kind]/** → map GET/PUT, snapshots, snapshot, restore
src/app/api/canvas-assets/[...asset] → tldraw's fonts, icons and translation from @tldraw/assets (public)
src/app/w/[workspaceSlug]/books/[bookId]/maps/[kind] → the map page
```

Phase 3.2 (the three maps, D22) added:

```
prisma/migrations/…_plot_beat_kind, …_story_order → PLOT_BEAT; BibleElement.orderRank (+ unique, CHECK); BibleEntryVersion.movedInOrder
src/lib/bible/templates/plot_beat.json, src/lib/interview/packs/craft/plot_beat/ → the kind and its craft pack
src/lib/bible/story-order.ts → fractional ranks (rankBetween, placeRank); ORDERED_KINDS in kinds.ts
src/app-layer/usecases/bible-order.ts, …/elements/[elementId]/order → the order move
src/lib/canvas/lanes.ts, relation-picker.ts → derived layout, drop and keyboard moves; the type picker's choices
src/components/canvas/ → RelationTypePicker, ElementSheet, LaneBackdrop, StoryMapPreview (SVG, no tldraw), tldraw/lane-host
```

Phase 3.3 (interview from the canvas, D24) added:

```
prisma/schema/bible.prisma   → BibleRelationField (a relation's fields), BibleRelationVersion (its own append-only history)
src/lib/bible/relation-snapshot.ts, src/app-layer/usecases/relation-common.ts → a relation's versioned field save
src/lib/interview/subjects.ts, packs/relations/ → a question's subject (element, relation, the beat not yet created); the relations pack
src/app-layer/usecases/interview-scope.ts → SELECTION ("Grill this") and BETWEEN ("What happens between these?")
src/lib/canvas/structure-preview.ts → ghost geometry, the plot board's slots (pure)
src/components/canvas/       → GhostLayer (OnTheCanvas, never records), CanvasInterviewControls, PendingStructureList
src/components/enrichment/StructuralProposals.tsx, src/components/bible/RelationSheet.tsx
src/app/api/w/[workspaceSlug]/books/[bookId]/{relations/[relationId]/fields, proposals/pending-structure}
```

Phase 3.4 (word search, D21) added:

```
src/lib/search/              → porter2 (Snowball English, PORTER2_VERSION), irregular (the reviewed table), analyse (normalise,
                               Intl.Segmenter tokens, foldText), plain-text (HtmlTextReader), query (parser), rank (needles, BM25F,
                               snippets, counted work), vocabulary (bounds, weights, wire types; client-safe)
src/app-layer/usecases/book-search.ts, schemas/search.ts → searchBook, readSearchDocuments (decrypt and scan, stores nothing)
src/app/api/w/[workspaceSlug]/books/[bookId]/search → POST { q } (a body, never a query string)
src/components/search/BookSearch.tsx → the board's search box and highlighted results
tests/fixtures/snowball/     → Snowball's English voc.txt / output.txt (BSD-3), golden-pin.json
```

Phase 3.H (hardening the canvas, story order and canvas interviews) added:

```
src/lib/canvas/auto-layout-off-thread.ts, auto-layout-worker.ts, auto-layout-worker-factory.ts → dagre in a Web Worker (main-thread fallback)
src/components/canvas/StoryMapListView.tsx → the map as a list: every canvas action by keyboard and screen reader
prisma/migrations/…_canvas_hardening → a snapshot names the map's current version; one cascade-marker setting
scripts/bundle-budget.json   → per-route first-load budget (gzipped JS + CSS), held by scripts/check-build.js
tests/helpers/random-graph.ts → seeded random maps for the round-trip property tests
src/app-layer/usecases/story-slot.ts → a BETWEEN slot: how it changed, where its beat may go, the beat it holds (D25)
src/lib/text/truncate.ts     → truncateGraphemes: display text cut between grapheme clusters
```

Phase 4.0 (the source library and ingestion, D23 and D26) added:

```
prisma/schema/sources.prisma → SourceLibrary (a book's, or the workspace's series library), Source (a file kept as chunks), SourceChunk
                               (encrypted, a vector source), StoryFact (the 4.1 fact model), BookSeriesSource (opt-in), StoryFactOverride
src/lib/sources/             → vocabulary (bounds, outcomes, THE predicate → field table; client-safe), parse (sniff + DOCX/EPUB/PDF/MD/TXT),
                               document (blocks), chunk, parse-worker (THE bounded worker) with pdf-text and docx-text (+ scripts/{pdf,docx}-text-worker.mjs), quote (THE span check), prompt
                               (EXTRACT_PROMPT), schema, validate (THE fact rules), cost, extractor, model-seam.ts (THE wiring to 2.1),
                               record-gate (D11), view-token (bulk confirm), storage (sanitisers), api-client; evals/ (set, evaluation, record)
src/app-layer/usecases/      → source-library (upload, list, remove, opt-in, dispatch), source-ingest (the job's work), source-facts
                               (review, decide, bulk, override), source-retrieval (the frontier's check, the retriever), source-common, source-pages
src/app-layer/jobs/          → `source-ingest`, one job per dispatch, addressed by id
src/app/api/w/[workspaceSlug]/{books/[bookId]/{sources,series-sources,facts},series/{sources,facts},sources/[sourceId],facts/**}
src/app/w/[workspaceSlug]/{books/[bookId]/{sources,facts},series,series/facts} → src/components/sources/{SourcesPage,FactsReview}
```

Phase 4.1 (the fact layer and retrieval, D27) added:

```
prisma/schema/sources.prisma → StoryFact's kinds (SOURCE_CHUNK, BIBLE_VERSION, RELATION_VERSION) and columns, StoryFactProvenance,
                               StoryFactProposal (the invalidation record 4.2 extends), BibleFactExtraction (THE outbox), EmbeddingTask
src/lib/facts/               → vocabulary (client-safe), entry-text (a version as sections; what changed), prompt (BIBLE_FACTS_PROMPT,
                               graphiti's design), schema, validate, dedupe (claimParts, resolveFacts: THE rules), claim-key, model-seam.ts
                               (THE wiring to 2.1), record-gate (D11); evals/ (five synthetic bibles, evaluation, record)
src/app-layer/usecases/      → bible-facts (the `bible-facts` job's work), fact-layer-dispatch (the minutely dispatcher: extractions, embeddings),
                               fact-proposals (review), source-retrieval (the bible check, the budgeted context)
src/app-layer/repositories/fact-layer.repository.ts; vector/ `within` (the allowed set in the query) and `presentSources`
src/app-layer/jobs/          → `fact-layer-dispatch` (every minute), `bible-facts` (one per due outbox row), shutdown-signal (#57 item 6)
src/app/api/w/[workspaceSlug]/books/[bookId]/fact-proposals/** (decided on the Continuity page since 4.2)
```

Phase 4.2 (continuity checks and open threads, D28) added:

```
prisma/schema/continuity.prisma → ContinuityCheck (a book's pass and cursor), ContinuityRun, StoryThread (PROMISE / CLUE / OPEN_QUESTION),
                               StoryThreadProposal, StaleFlag; StoryFactProposal's kind / DEEP / checkRunId; StoryFact AUTHOR_RESOLUTION
src/lib/continuity/          → vocabulary (bounds, kinds, outcomes; client-safe), story-clock (D25 ranks), rules (THE detectors), night-plan,
                               prompt / schema / validate / cost (CONTINUITY_PROMPT, deep tier), model-seam.ts (THE wiring to 2.1),
                               record-gate (D11), storage (sanitisers), cited, change-text, api-client; evals/ (set, evaluation, record)
src/app-layer/usecases/      → continuity (the page, threads, decisions, dismissals), continuity-check (the nightly job's work),
                               continuity-dispatch (the dispatcher), stale-flags; fact-proposals (resolution, AUTHOR_RESOLUTION facts)
src/app-layer/jobs/          → `continuity-dispatch` (02:23 UTC), `continuity-check` (one per changed book, by run id)
src/app/api/w/[workspaceSlug]/books/[bookId]/{continuity,threads/**,thread-proposals/**,stale-flags/**}
src/app/w/[workspaceSlug]/books/[bookId]/continuity → src/components/continuity/ContinuityPage
```

Phase 4.3 (book-level interrogation, D29) added:

```
prisma/schema/interrogation.prisma → StressTest (a run; status, outcome, coverage, confirmed "at most"), StressWeakPoint (encrypted,
                               append-only), GapHunt (candidates, encrypted picks; newest five a book), InterviewCompaction (encrypted
                               summary, append-only); InterviewSession.stressTestId
src/lib/stress-test/         → vocabulary (client-safe), input (THE bounded canon, tags, coverage), prompt (STRESS_TEST_PROMPT, deep),
                               schema, validate (THE weak-point rules), cost (fitStressInput), model-seam.ts, record-gate (D11),
                               storage; evals/ (set, evaluation, record)
src/lib/gap-hunt/            → vocabulary, candidates (THE score, code), prompt (GAP_RANK_PROMPT, balanced), schema, validate,
                               sessions (the three proposed, client-safe), cost, model-seam.ts, record-gate, storage; evals/
src/lib/interview/           → compaction (THE state block), compaction-prompt (COMPACTION_PROMPT, fast; validateRoundsSummary),
                               compaction-seam, compaction-gate, persona-groups; packs/personas/panel-{target-reader,ruthless-editor,
                               genre-specialist}/ (each with its own situations.json); evals/compaction*
src/app-layer/usecases/      → stress-tests (page, start, the job's work, a session's scope), gap-hunts, interview-compaction
src/app-layer/jobs/          → `stress-test`, one job per confirmed run, addressed by id
src/app/api/w/[workspaceSlug]/books/[bookId]/{stress-tests/**,gap-hunts}
src/app/w/[workspaceSlug]/books/[bookId]/interrogate → src/components/interrogation/InterrogatePage
```

Phase 4.4 (continuous, deep questioning, D23 and D30) added:

```
prisma/migrations/…_continuous_questioning(_enums) → QuestionGenerator, InterviewLengthMode, QUESTION_BUDGET / VALUE_FELL / AWAITING_DECISIONS /
                               SESSION_LIMIT, origin GENERATOR; the session's length and generatorsOff, Question's generator columns,
                               StoryFact.decidedByAnswerId; the six-round CHECK replaced
src/lib/interview/generators/ → index (THE generators: frontier, ladder, relations, sources, continuity; pure), value (THE score),
                               wording (code-worded questions), select (THE validate / dedupe / order / cut), ladder-depth
src/lib/interview/session-length.ts → rounds, questions or until I stop; the token budget from the length (client-safe)
src/lib/interview/question-order/ → the tie-break: prompt (QUESTION_ORDER_PROMPT, fast), schema, validate (exact permutation),
                               cost, model-seam.ts, record-gate (D11); evals/ (set, evaluation, record)
src/app-layer/usecases/      → interview-generators (THE generator inputs, bounded), interview-question-order (the tie-break's call);
                               interview-rounds (planSession, the hard repetition gate), source-facts (decideFactsFromRound)
```

Phase 4.H-a (hardening Phase 4: correctness and isolation, D31) added:

```
prisma/migrations/…_phase4_hardening → ContinuityRun.nightKey (one run a book a night), ContinuityCheck.pageFailures / parkedSubjects,
                               Answer (workspaceId, id), composite keys for Question.storyFactId and StoryFact.decidedByAnswerId
src/lib/evals/record-gate-reports.ts → every model feature's D11 gate report, written at start (GATE_REPORTS, #63)
src/app-layer/jobs/workspace-isolation.ts → servedWorkspace: one workspace's failure in a multi-workspace job is skipped, logged, counted
tests/fixtures/workers/native-spike-worker.mjs → a parse worker held in one native call (the memory watchdog's test)
tests/integration/{fact-layer,continuity,questioning}-hardening, retrieval-isolation, embedding-deletion; tests/rendered/phase4-not-assessed
```

Phase 4.H-b (hardening Phase 4: scale and evaluation, D31 and D32) added:

```
prisma/migrations/…_phase4_hardening_b → BibleFactExtraction.origin (SAVE | BACKFILL) / guardRefused / DAILY_SHARE / MONTHLY_SHARE, ContinuityCheck.passedOver(Cut),
                               JobCursor (global), the proposals-by-reason index, the stale-flag raise that rewrites only a changed flag
src/app-layer/usecases/fact-backfill.ts → the hourly `fact-backfill` job (the backfill of bibles saved before 4.1, D31, D32)
src/app-layer/repositories/job-cursor.repository.ts → JobCursorRepository, fromCursor (round-robin discovery), roundRobin
src/lib/continuity/evals/rule-precision.{json,ts} → the rules' precision set and grader (both production paths)
src/lib/facts/guard-retry.ts, src/lib/ai/guard/version.ts → refused sections retried on a safety update (D32); GUARD_RULES_VERSION
tests/integration/{phase4-scale-hardening,continuity-load}; tests/unit/{continuity/rule-precision,facts/guard-retry,ai/guard-rules-version,platform/job-cursor}
```

Phase 5.1 (the manuscript workspace, D33) added:

```
prisma/schema/manuscript.prisma → Manuscript, ManuscriptPart, ManuscriptChapter, ManuscriptScene (text encrypted), SceneElementLink,
                               SceneBeatLink, SceneVersion and SceneNoteVersion (append-only, book-keyed)
src/lib/manuscript/          → vocabulary (bounds, reasons; client-safe), word-count, scene-html, storage (sanitisers), import-split,
                               import-token, api-client
src/app-layer/usecases/      → manuscript (outline), manuscript-text (THE scene text writer, D3), manuscript-notes, manuscript-scenes,
                               manuscript-import, manuscript-pages
src/app/api/w/[workspaceSlug]/books/[bookId]/{manuscript/**,elements/[elementId]/scenes}
src/app/w/[workspaceSlug]/books/[bookId]/manuscript/** → src/components/manuscript/ (outline, import dialog, scene editor, history)
tests/guards/scene-text-stays-off-the-model-path.test.ts → D3: no model output reaches a scene's text column
src/app-layer/usecases/manuscript-board.ts, src/components/canvas/SceneCardLayer.tsx → the plot board's scene cards (D33 addendum B)
```

Phase 5.2 (the style sheet and prose checks, D34) added:

```
src/lib/bible/templates/style.json, character.json → the STYLE sheet's check fields (check_tense, check_person, check_spelling,
                               quote_marks, tag_punctuation, word_swaps; avoided_words flagged); CHARACTER `voiced_against` STYLE (voice notes)
src/lib/prose-checks/        → vocabulary (rules, bounds, statuses, wire types; client-safe), editor-map (offsets ↔ editor positions;
                               client-safe), scene-text (3.4's reader + italic runs), dialogue (THE speech detector), segments,
                               style-sheet (pick + compile), spelling-variants (original list), similar-names, readability, baseline,
                               rules/original.ts, rules/ported.ts (retext, write-good, alex's plugins), engine (runProseChecks), keys, storage
prisma/schema/prose-checks.prisma → ProseCheckSettings, SceneProseCheck, ProseFinding (detail encrypted), ProseDismissal (keyed hash), ProseBookBaseline (encrypted)
src/app-layer/usecases/      → prose-check-schedule (THE debounced enqueue), prose-check-run (the `prose-check` job's work), prose-check-setup,
                               prose-checks (the margin's read, check now, chapter re-run, dismiss, settings)
src/app-layer/jobs/          → `prose-check`, one per scene, deduplicated per scene (reschedule + keepLastIfActive)
src/app/api/w/[workspaceSlug]/books/[bookId]/manuscript/{scenes/[sceneId]/prose-checks,chapters/[chapterId]/prose-checks,prose-checks/{dismissals,settings}}
src/components/manuscript/   → ProseNotesMargin, prose-notes-extension (decorations, the suggestion mark), use-prose-notes, ProseCheckSettings
src/lib/security/prose-check-rate-limit.ts → the per-workspace minute (60 checks)
```

Phase 5.3 (draft against bible, D35) added:

```
prisma/schema/draft.prisma   → SceneDraftRead (a scene's reading cursor), DraftReadRun (one a book a night), StoryThreadSceneLink
                               (a proposed plant / pay-off, quote encrypted), SceneCard (four encrypted fields) and SceneCardVersion
                               (append-only); StoryFact kind SCENE_TEXT; StoryFactProposal basis DRAFT; BibleVersionSource MANUSCRIPT
src/lib/draft-facts/         → vocabulary (client-safe), prompt (DRAFT_READ_PROMPT, fast), schema, validate (4.0's fact rules + links),
                               pieces (THE enforced per-call budget), cost, compare (4.2's rules, bible facts only), prefill ("update
                               the bible"), keys, storage, threads (the unpaid setup), model-seam.ts (THE wiring), record-gate (D11),
                               api-client; evals/ (set, evaluation, record)
src/lib/continuity/night-share.ts → the nightly share's purposes (continuity check + draft reading: ONE budget) and the order in a night
src/lib/manuscript/scene-card.ts, src/lib/interview/packs/scene/ → the card's fields (client-safe); the scene craft pack
src/app-layer/usecases/      → draft-read (the `draft-read` job), draft-read-dispatch (03:07 UTC), draft-mismatches (the three choices,
                               the prefill and save, a scene's notes), thread-scene-links, scene-card (THE card writer)
src/app/api/w/[workspaceSlug]/books/[bookId]/{draft-mismatches/**,thread-scene-links/**,manuscript/scenes/[sceneId]/{draft-notes,card}}
src/components/continuity/DraftAgainstBible.tsx, src/components/manuscript/{SceneCardPanel,SceneDraftPanel,use-scene-draft-notes}
```

Phase 5.H-a (hardening Phase 5: the author's data, D36 and issue #71) added:

```
prisma/migrations/…_your_data → ManuscriptScene.deletedAt (+ the partial unique live rank, the purge-window and
                               deleted_at_is_now triggers), the version trigger's purge branch; Workspace.deletedAt /
                               deletedById / purgeAccountOfId (+ app_user may never delete a workspace, deleted_at_is_now)
src/lib/manuscript/scene-retention.ts, src/lib/workspace/workspace-retention.ts → the two 30-day windows (client-safe)
src/app-layer/usecases/      → manuscript (soft deleteScene, listDeletedScenes, restoreScene), scene-purge (the `scene-purge`
                               job), workspace-deletion (request, restore, the `workspace-purge` job), workspace-export
src/app-layer/repositories/  → export.repository (paged readers of every table), workspace-deletion.repository
src/lib/export/              → encrypted-zip (THE AES-256 AE-2 writer, @zip.js/zip.js), manuscript-files (DOCX + Markdown),
                               archive-layout (THE file table the writer and the README share), passphrase (client-safe)
src/lib/manuscript/scene-blocks.ts → a stored scene as styled blocks (the export's reader)
src/app-layer/jobs/queue.ts  → removeWorkspaceJobs; src/lib/storage → deletePrefix, deleteWorkspaceObjects
src/app/api/w/[workspaceSlug]/{export,deletion,books/[bookId]/manuscript/{deleted,deleted-scenes/**,deleted-chapters/**,deleted-parts/**}}, src/app/api/account/deleted-workspaces/**
prisma/migrations/…_your_data_addendum(_enums) → the D36 addendum: chapter / part deletedAt and deletedWith (+ live-rank
                               partial uniques, purge-window triggers), AuditLog's purge delete and existence guard, PurgedWorkspace
src/app/w/[workspaceSlug]/books/[bookId]/manuscript/deleted → src/components/manuscript/DeletedScenesList
src/components/settings/{AiUseStatement,YourDataPanel,RestorableWorkspaces} → Settings (D3 statement, export, deletion), /no-workspace
docs/backup-restore.md, docs/your-data.md; tests/integration/backup-restore-drill.test.ts (THE drill, run on every CI build)
tests/helpers/ae2-zip.ts     → an independent WinZip AES (AE-2) reader and writer over node:crypto (the export's proof)
```

Phase 5.H-b (hardening Phase 5: speed and quality, D36 and D37; issues #73, #75, #77, #69) added:

```
tests/fixtures/prose-corpus/ → eight public-domain novels (about 20,000 words each), their manifest (corpus.json: each book's own
                               style sheet and characters) and the owner's committed overrules (overrules.json); docs/prose-check-corpus.md;
                               held-out/ (the 5.H-b review: the next ~12,000 words of each, and labels.json, labelled independently)
prisma/migrations/…_part_style_sheets → ProseCheckSettings.rulesOn (opt-in rules), StyleSheetPart (the D37 addendum A, RLS)
src/lib/prose-checks/usefulness/ → corpus (THE corpus read as a scene is read), sample (the seeded, rule-stratified draw) + sample.json
                               (THE FROZEN 500, drawn under rules v1), rubric (the rubric in code), report (usefulness per rule), books,
                               review-view (client-safe), load (tooling only: reads the corpus files)
scripts/prose-usefulness.ts, scripts/prose-corpus/build-corpus.mjs → the report (before / after) and the corpus build (no network)
src/lib/evals/prose-judge.ts → the model judge over the sample (Evals only: --prose-judge)
prisma/migrations/…_speed_and_quality → ProseUsefulnessReview (RLS), User.deletionRequestedAt, the settlement-clock trigger
src/app-layer/usecases/prose-usefulness-review.ts, src/app/api/w/[workspaceSlug]/prose-usefulness/**,
src/app/w/[workspaceSlug]/settings/prose-review/ → src/components/settings/ProseReviewPanel (the OWNER's review, behind PROSE_REVIEW)
src/lib/security/prose-check-rate-limit.ts → the workspace's minute in a SHARED store (Upstash / Redis / memory, Lua, reserved first)
src/lib/manuscript/draft-buffer.ts, src/components/auth/sign-out.ts → the local draft buffer (IndexedDB) and the sign-out that clears it
src/app-layer/jobs/worker-warmup.ts → the worker's boot warms the evaluation records (as the web tier's)
docs/prose-check-usefulness-rubric.md; tests/integration/{manuscript-load,speed-and-quality,typing-never-waits}; tests/e2e/draft-buffer.spec.ts
```

Phase 6.1 (the readiness model, D38) added:

```
prisma/migrations/…_readiness(_enums) → PublishingPath; Book.publishingPath; StoryThread.dropReason (encrypted; CHECK only DROPPED,
                               trigger `story_thread_drop_reason`: a move into DROPPED needs one)
src/lib/readiness/           → vocabulary (stages, paths, item ids, statuses, wire types; client-safe), read-model, checklist (THE
                               items as data, `evaluateReadiness`; pure), genre-word-ranges.json + genre-ranges (the ranges, sources,
                               owner review fields; matching by words), links (`readinessHref` over APP_ROUTES), api-client
src/app-layer/usecases/readiness.ts, repositories/readiness.repository.ts, schemas/readiness.ts → getBookReadiness, setPublishingPath
src/app/api/w/[workspaceSlug]/books/[bookId]/readiness{,/path}; src/app/w/[workspaceSlug]/books/[bookId]/readiness
src/components/readiness/ReadinessPage.tsx; the Continuity page's "drop on purpose" (DropModal); docs/user/readiness.md
tests/integration/{readiness,readiness-load}; tests/unit/readiness/; tests/rendered/readiness-page; tests/e2e/readiness.spec.ts
```

Phase 6.2 (exports, D39) added:

```
prisma/schema/exports.prisma → ExportSnapshot (the recorded version: encrypted, content-keyed, its sceneIds), Export (status, options as
                               codes, validation, store-ready, the sealed object), ExportCover; RLS in …_exports
src/lib/export/              → options (kinds, codes, bounds; client-safe), book-model + snapshot (THE recorded version), manuscript-docx
                               (standard manuscript format), epub + xhtml (EPUB 3, our OPF / NCX / chapter templates), epubcheck (THE
                               process), print-html + trim-sizes.json (the dated trims) + chromium-pdf (Paged.js, no network), fonts,
                               cover-image + store-cover-minimums.json (dated), file-seal (per-file AES-256-GCM), download-token, storage, api-client
assets/fonts/{eb-garamond,libre-baskerville}/ → the two OFL book fonts (WOFF2, OFL.txt), read from <cwd> at run time
src/app-layer/usecases/      → exports (request side: page, request, rebuild, download, cover), export-build (the job: EXPORTER ONLY),
                               export-retention (the daily job); repositories/export-file.repository.ts
src/app-layer/jobs/          → `export-build` on its own queue (`EXPORT_QUEUE_NAME`, `EXPORTER_JOBS`), `export-retention` (03:47 UTC)
scripts/exporter.ts, exporter-healthcheck.ts → the exporter process (bundled to dist/exporter.mjs by build-worker.mjs)
deploy/exporter/Dockerfile, scripts/fetch-epubcheck.sh → the exporter image (JRE, Chromium, EPUBCheck); THE EPUBCheck pin
src/app/api/w/[workspaceSlug]/books/[bookId]/exports/** ; src/app/w/[workspaceSlug]/books/[bookId]/exports → src/components/exports/ExportsPage
tests/integration/{exports,export-load}; tests/unit/export/; tests/rendered/exports-page; tests/helpers/{exports,export-payload}; tests/e2e/exports.spec.ts
tests/unit/platform/worker-bundle-imports.test.ts → every bundle's external imports resolve under Node's ESM rules (build-worker's `esm-deep-imports`)
```

Phase 6.3 (submission and launch materials, D40) added:

```
prisma/schema/materials.prisma → MaterialAnswer, MaterialVersion (append-only, encrypted), QueryLetterVariant (encrypted, editable),
                               AuthorBioAnswer, AuthorBioVersion (the workspace's, append-only); RLS and the append-only trigger in …_materials
src/lib/materials/           → vocabulary (kinds, questions, tiers, bounds; client-safe), prompt (one template a material), schema,
                               validate (THE rules: citation, grounding, polarity, copied instruction, prompt, invented title), edit (by
                               stable sentence id), cost, storage (sanitisers), model-seam.ts (THE wiring to 2.1), record-gate (D11 per
                               material), store-limits + store-limits.json (dated, a source URL a value, unverified), api-client;
                               evals/ (materials.json, eval-set, evaluation, evaluation-record.json)
src/app-layer/usecases/materials.ts, repositories/materials.repository.ts → the pages, answers, draft, edit, versions, variants, bio
src/app/api/w/[workspaceSlug]/{books/[bookId]/materials/**,author-bio/**}
src/app/w/[workspaceSlug]/{books/[bookId]/materials,settings/author-bio} → src/components/materials/{MaterialsPage,MaterialCard,AuthorBioPanel}
tests/integration/materials.test.ts; tests/helpers/materials.ts (seedMaterials); tests/unit/materials/; tests/rendered/materials-page; tests/e2e/materials.spec.ts
```

Phase 6.H-a (hardening Phase 6: correctness and data, D41; issues #81–#84, #86, #88, #91) added:

```
prisma/migrations/…_correctness(_enums), …_prose_check_batches → MANUSCRIPT_MARKDOWN; Book.version; ExportSnapshot.lastUsedAt
                               (+ its indexes); SceneProseCheck.batch / fromChar / nextFrom (CHECK SceneProseCheck_batch_bounds)
eslint-rules/rules/no-implicit-locale-format.js → a number or date formatted in the app's locale or a named one (#84)
src/components/materials/MaterialVersionsDiff.tsx → two material versions through <VersionDiff> (#91)
tests/guards/readiness-never-cached.test.ts → no cache anywhere the readiness page and routes bundle (6.H item 4)
tests/helpers/banned-framework-terms.ts, tests/unit/framework-names.test.ts → the framework-name list and its scan (6.H item 5)
docs/launch-reviews/{output-review,trademark-review}.md → the two Phase 7 launch-gate briefs (D41)
```

Phase 6.H-b (hardening Phase 6: the output itself, D42; issue #94) added:

```
src/lib/export/fallback-fonts.{ts,json} → the Noto serif fallback plan (grapheme clusters, Han by kana), the faces' coverage and
                               SHA-256, the subset cut (subset-font, harfbuzz WASM); assets/fonts/noto-*/ (OFL), scripts/fonts/build-fallback-fonts.mjs
src/lib/export/sandbox.ts    → THE tools' sandbox: the bubblewrap policy, the start-up probe, the CPU / memory watchdog over /proc
prisma/migrations/…_export_warnings → Export.warnings (GLYPHS_NOT_COVERED) and Export.uncoveredGlyphs (CHECKed)
scripts/fetch-bubblewrap.sh  → the pinned bubblewrap for CI (no apt), checksum verified; docs/exporter-sandbox.md (what the container must allow)
tests/fixtures/export-golden/ → ten synthetic manuscripts and their DOCX / EPUB / PDF goldens; tests/helpers/{export-golden.ts,pdf-pages.mjs};
                               scripts/export-goldens.ts (npm run export:goldens)
tests/unit/export/{golden,fallback-fonts,sandbox}.test.ts; tests/integration/export-sandbox.test.ts (the real tools, sandboxed)
```

Phase 7.1 (plans, billing and metering, D43) added:

```
prisma/schema/billing.prisma → BillingAccount (a workspace's plan, status, Stripe ids, period end, STORED AI ceiling; app_user reads only),
                               StripeEvent (processed webhook ids; global), UsageMonth (questions generated, deep sessions; monotone)
src/lib/billing/             → plans (THE plan table: limits, AI cap, features; client-safe), billing-config (SAAS vs SELFHOSTED, price ids,
                               start-up problems), plan-refusal (403 details), view (wire types), api-client
src/lib/stripe.ts            → StripeGateway: the one Stripe seam (customer, checkout, portal, subscription and price reads, webhook verify)
src/app-layer/usecases/      → entitlements (plan, assertFeature, assertWithinLimit, questionAllowance, the stored ceiling), workspace-ceiling,
                               billing (page, meter, plan access, checkout, portal), stripe-webhook (verify, refetch, apply once)
src/app-layer/repositories/billing.repository.ts → the account (row lock, keep-first customer), event claim, reserveQuestions (THE meter)
src/app/api/w/[workspaceSlug]/{billing,billing/checkout,billing/portal,usage}, src/app/api/stripe/webhook (public)
src/app/w/[workspaceSlug]/settings/billing → src/components/billing/{BillingPanel,PlanGate,UsageMeterNote,plan-refusal-message}
docs/user/plans-and-usage.md; tests/helpers/fake-stripe.ts (the real SDK over a scripted fetch); tests/integration/billing.test.ts
src/app-layer/usecases/book-writability.ts → the review's #97 seam: a book past the plan's limit is read-only (BookWritableChoice, the OWNER's pick)
src/app-layer/usecases/billing-deletion.ts → #98: a deletion ends the subscription at its period's close, Keep my subscription, the customer's purge
tests/guards/book-writes-ask-writability.test.ts; tests/integration/{book-writability,billing-deletion}.test.ts
```

Phase 7.2 (onboarding and first session, D44) added:

```
prisma/schema/onboarding.prisma → OnboardingState (a member's welcome and tour, RLS), LifecycleEmail (one row a person, workspace, category
                               and period, RLS); auth.prisma: EmailPreference (global); Book.sample (+ one live sample a workspace)
src/lib/onboarding/          → vocabulary (bounds, genre and audience choices, THE premise session's setup; client-safe), next-topic (the
                               widest gap as labels), sample-book (original content, a bundle), api-client
src/lib/email/               → vocabulary (categories, defaults, cadence; client-safe), templates (reminderElementName), links,
                               unsubscribe-token (signed, per category)
src/lib/auth/                → SOCIAL SIGN-IN ONLY: social-providers (THE reading of which providers are configured, and the test
                               sign-in's rule), sign-in-providers (ids, client-safe), oauth-email-trust (which provider vouches for an
                               address), apple-client-secret, email-address
src/app-layer/usecases/      → onboarding (welcome action, skip, tour, sample book), sign-up (resolveSocialSignIn, resolveTestSignIn),
                               account-email (the welcome email's job), lifecycle-email (dispatcher and send), email-preferences
src/app-layer/jobs/          → `account-email`, `lifecycle-email` (payload ids), `lifecycle-email-dispatch` (hourly at :19)
src/app/api/w/[workspaceSlug]/onboarding/** ; src/app/api/email/unsubscribe (public); src/app/api/account/email-preferences
src/app/unsubscribe; src/app/w/[workspaceSlug]/welcome; src/app/{login,signup} → src/components/auth/SignInPanel (provider buttons)
src/components/onboarding/{WelcomeForm,OnboardingTour}; src/components/email/Unsubscribe; src/components/settings/EmailSettingsPanel
docs/user/{getting-started,emails}.md; tests/integration/{onboarding,account-emails}.test.ts; tests/e2e/onboarding.spec.ts
```

Phase 7.3 (collaboration and sharing, D46) added:

```
prisma/schema/collaboration.prisma → MembershipBookGrant (a collaborator's books), WorkspaceInvite (hashed token), CommentThread and
                               Comment (encrypted), EditorQuestion (encrypted, a session's queue), ShareLink (hashed token); every one RLS;
                               WorkspaceMembership.collaboratorKind (TEXT under a CHECK); Question.editorAsked
src/lib/collaboration/       → vocabulary (kinds, bounds, refusals, THE owner-question constants; client-safe), presence-store (Redis /
                               memory, ids only), storage (the comment sanitiser), api-client (URL table, tokenFromHash)
src/lib/permissions.ts       → permissionsFor(role, collaboratorKind): comments.*, books.share, interview.ask, workspace.shared
src/app-layer/policies/book-scope.policy.ts → bookScope: a collaborator reaches its granted books only (404 otherwise)
src/app-layer/usecases/      → invites (create, revoke, redeem, collaborator books), comments, editor-questions (the queue, the
                               editor round), share-links (create, revoke, openShareLink), presence
src/app/api/w/[workspaceSlug]/{invites/**,collaborators/[membershipId]/books,books/[bookId]/{comments/**,share-links/**,presence,
                               interviews/[sessionId]/editor-questions/**}}, src/app/api/account/invites/redeem, src/app/api/share (public)
src/app/{invite,share}; src/app/w/[workspaceSlug]/{settings/collaborators,books/[bookId]/{comments,sharing}}
src/components/collaboration/ → CollaboratorsPanel, InviteRedeem, CommentsPanel (+ ThreadCard), BookComments, ProposalComments,
                               EditorQuestionsPanel, ShareLinksPanel, SharedBook, PresenceBadge, use-presence
src/lib/canvas/freeform-text.ts → a map's sticky notes as plain text (a share link that shows them; `freeformIndexTexts`, the research egress index's)
docs/user/{collaboration,sharing}.md; tests/integration/collaboration.test.ts; tests/helpers/collaboration.ts; tests/e2e/collaboration.spec.ts
tests/guards/comments-stay-off-the-model-path.test.ts → no model module reaches comments or names the editor queue
```

Subphase 7.4 (production operations, D47; the ops half) added:

```
deploy/docker-compose.prod.yml → THE production stack, canonical for both hosts: one file; on the VM two projects, Caddy in `edge`
deploy/docker-compose.mac.yml → the Mac Mini's four differences: `cloudflared` (the Cloudflare Tunnel), TEI's arm64 tag, the 16 GB memory budget, ClamAV's `deploy/clamav/clamd.conf`
deploy/caddy/Caddyfile, deploy/deploy-set.txt, deploy/env/*.env.example → TLS for both hosts; the files a release ships; the env files by name
deploy/apply.sh, deploy/vm-apply/remote.sh → preflight by default, CONFIRM=1: backup → migrate → roll → readyz → record; rollback
deploy/check-drift.sh, deploy/vm-check/{check,remote}.sh → the VM against git; read-only checks from a fixed list
deploy/backup/{backup,restore-drill}.sh, deploy/backup/systemd/ → the nightly encrypted dump off-site; the scratch-restore drill
scripts/restore-verify.ts, scripts/embeddings-admin.ts, scripts/embedding-calibration.ts, scripts/continuity-report.ts → bundled into dist/ (build-worker)
.github/workflows/{app-images,vm-check,vm-apply}.yml → images by commit; the VM's read and write sides
src/lib/launch/compose-env.ts → the container's environment: the env file overlaid with the compose file's own (the checklist)
src/app-layer/usecases/embedding-backfill.ts, repositories/embedding-backfill.repository.ts → `embedding-backfill` (every 10 min), retirement
src/lib/ai/embeddings/calibration/ → the calibration set and report (pure)
docs/deployment.md, docs/operations/{monitoring,incident-response}.md; docs/backup-restore.md (production backups, the drill)
src/lib/legal/backups.ts     → BACKUPS_IN_SERVICE (false on the Mac Mini: the `backup-restore` gate fails) and BACKUP_RETENTION_DAYS (35)
tests/unit/deploy/{mac-host,client-address-chain}.test.ts → the Mac's scripts on a BSD userland; the client address through both chains
```

Phase 7.4 (launch readiness: docs and trust) added:

```
src/lib/legal/               → operator (THE operator's facts), paths (client-light), status (LEGAL_PAGES_DRAFT, the launch gate's reading), documents (the
                               four pages' sections as catalogue keys), retention (the provider-retention statement by mode),
                               sub-processors (THE public list: ids, the docs block's render and markers)
src/app/(public)/{privacy,terms,sub-processors,ai-use} → src/components/legal/{LegalDocument,PublicFooter,RetentionStatement,SubProcessorTable}
scripts/render-sub-processors.ts → npm run legal:sub-processors (docs/sub-processors.md's generated public block)
src/lib/ai-use/record.ts, src/app-layer/{usecases,repositories}/ai-use-record* → the per-book AI-use record (Markdown, counts only)
src/app/api/w/[workspaceSlug]/books/[bookId]/export/ai-use; src/components/exports/AiUseRecordCard.tsx
docs/user/{the-bible,interviews,reviewing-proposals,story-maps,manuscript,research,sources-and-facts,continuity,interrogate,
                               settings}.md, docs/user/how-to/; tests/unit/help-site-page-guides.test.ts (every page a guide or a reason)
tests/integration/ai-use-record.test.ts; tests/rendered/{legal-pages,ai-use-record-card}.test.tsx; tests/e2e/public-pages.spec.ts
```

Phase 7.H-a (launch hardening: abuse, billing edge cases and GDPR, D48) added:

```
src/lib/security/sign-up-rate-limit.ts → SIGN_UP_LIMIT (5 new accounts an hour per client address), reserved first in the shared
                               store (Upstash / Redis / memory, the prose checks' Lua window); `?error=SignUpThrottled`
src/lib/model-refusal.ts  → MODEL_REFUSED (client-safe): every surface an author starts a model feature from words a refusal plainly
src/components/billing/PaymentNoticeBanner.tsx; getPaymentNotice (billing.ts) → the OWNER's payment banner (PAST_DUE / UNPAID)
prisma/migrations/…_launch_hardening_a, …_source_chunk_model_refused → BillingAccount status UNPAID, GapHunt unranked reason and
                               SourceChunk unreadable reason MODEL_REFUSED (CHECKs widened)
tests/guards/model-calls-pass-the-ledger.test.ts → only the usecase wrapper reaches the model-call cores, so every call meets the ceiling
docs/legal/{dpa,records-of-processing}.md → the DPA and Art. 30 records, DRAFTS pending legal review (not published)
```

Phase 7.H-b (launch hardening: DAST and the load test) added:

```
.github/workflows/dast.yml   → the nightly authenticated ZAP baseline scan (production build on loopback; actions by commit, ZAP by digest)
.zap/                        → sign-in-and-seed.sh (test sign-in, rows, the masked cookie), seeds.txt (the URLs read as the author),
                               hooks.py (requests the seeds, keeps the spider off sign-out), rules.tsv (the allowlist), assert-no-high-risk.mjs
scripts/load-test/           → harness.ts (pure: target rule, judging, percentiles, report, verdict), run.ts (npm run load:http),
                               docker-compose.load-test.yml (THE recorded run's scratch stack: the web image, PgBouncer, the Mac's limits)
src/lib/ai/model-stub.ts     → AI_MODEL_STUB_LATENCY_MS (stubLatencyMs, stubMessagesFetchWith): the stub at a real model's latency
src/lib/http/stream-capacity.ts, src/lib/errors/api.ts → 128 streams a process, Retry-After on a STREAM_CAPACITY 429 (owner, 2026-12-11)
src/components/interview/stream-retry.ts → the interview page's bounded wait for a free slot (use-interview-stream, phase 'waiting')
docs/operations/{dast,load-test}.md; tests/unit/{dast-workflow,load-test-harness}.test.ts; tests/e2e/load-smoke.spec.ts
```

Issues #120 and #121 (page payloads) added:

```
src/lib/i18n/                → pick-messages (pick and deep-merge), client-messages (<ClientMessages>: a segment's own paths), merge-messages
src/lib/auth/entry-redirect.ts, src/app/api/entry/route.ts → the signed-in entry redirects as bare 307s (the proxy's rewrite)
src/app-layer/usecases/entry-redirect.ts → where /, /login, /signup and /w/<slug> send a signed-in viewer (pages and route alike)
tests/helpers/client-namespaces.ts, tests/guards/client-message-namespaces.test.ts → each segment's namespaces, derived from its import graph
```

Issue #110 (in-app notifications, D49) added:

```
prisma/schema/notifications.prisma → Notification (ids and codes, cascading keys, CHECKed shape), NotificationPreference; RLS in …_notifications
src/lib/notifications/       → vocabulary (kinds, bounds, wire types; client-safe), api-client
src/app-layer/usecases/      → notifications (editor-question, invitation and background-refusal writers, reads, mark read, preferences),
                               notification-comments (the comment writer; only comments.ts imports it)
src/app/api/w/[workspaceSlug]/{notifications/**,notification-preferences}
src/components/notifications/NotificationBell.tsx, src/components/settings/NotificationSettingsPanel.tsx; docs/user/notifications.md
```

The operator's switch for the nightly injection red-team (owner decisions, 2026-12-17) added:

```
src/lib/operations/          → github-variables (THE one GitHub seam: the variable and the runs; repository and host are constants),
                               config (OPERATOR_WORKSPACE_ID / GITHUB_OPERATIONS_TOKEN shapes, the half-set WARN), switch-lock (one change
                               at a time), view (wire types; client-safe)
src/app-layer/usecases/operations.ts → isOperatorContext, getInjectionRedteam, setInjectionRedteam
src/app/api/w/[workspaceSlug]/operations/injection-redteam; src/app/w/[workspaceSlug]/settings/operations → src/components/settings/InjectionRedteamPanel
docs/operations/injection-redteam-switch.md; tests/{unit/operations,integration/operations{,-routes}.test.ts,rendered/injection-redteam-panel.test.tsx}
```

The whole-repository audit (2026-12-22; `docs/implementation-notes/2026-12-22-whole-repo-audit.md`) added:

```
src/env-schema.ts            → serverEnvSchema (no side effects): what src/env.ts hands createEnv and the launch checklist judges with
src/lib/security/same-origin.ts → the cross-origin check on every state-changing route (CROSS_ORIGIN_REFUSED)
src/lib/security/html-nesting.ts → HTML_NESTING_MAX, counted with htmlparser2's own parser, stopped at the bound, before the guarded parse
src/lib/ai/prompt-frame.ts   → promptFrameHash: the request frame every call carries, pinned beside the records' content hashes
src/lib/sources/upload-admission.ts → withSourceUpload: the only way a route reads a file to be read (per workspace, per process, bytes)
src/lib/sources/chunk-share-version.ts → CHUNK_SHARE_VERSION, the version a stored chunk share was priced under
src/lib/launch/web-memory-budget.ts → the web container's memory with the source readers in it (the `web-memory` launch gate)
src/app-layer/usecases/long-jobs.ts, repositories/long-job.repository.ts → assertLongJobRoom, the workspace's long-job bound
src/lib/bible/build-gate.ts, page-cursor.ts → one large bible build a process; the element list's sealed cursor
src/app/api/w/[workspaceSlug]/books/[bookId]/elements/page → the element list with a name search, the search in the POST body
src/lib/collaboration/comment-shares.ts → one comment budget a listing, shared by its threads
prisma/migrations/20261223020100_export_workspace_in_flight_count, 20261223150000_long_jobs_in_flight → the two
                               workspace-wide counts (SECURITY DEFINER, the bound workspace only); 20261224040000_export_cover_gone
                               → Export.coverGone
tests/helpers/upload-routes.ts, incoming-body-scan.mjs, tests/guards/incoming-request-body-reads.test.ts, tests/e2e/upload-paths.ts
                             → the upload routes outside the proxy (owner decision 10): found by what they call, every other
                               body read refused, the E2E's list of their paths
src/lib/sources/moved-upload.ts → for one release, the old source upload paths answer a 307 to their `/upload` paths
deploy/clamav/clamd.conf     → the Mac Mini's ClamAV settings: the pinned image's, with `ConcurrentDatabaseReload no` (owner decision 9)
src/lib/workspace/slug-alias.ts, src/components/layout/WorkspaceAddressMoved.tsx → a renamed workspace's old slug (A-118):
                               the neutral pattern, and the page that moves an alias address to the new slug
prisma/migrations/20261226050000_workspace_slug_alias, 20261226080000_source_chunk_request_share_validate → the slug alias
                               table and every name-derived slug renamed; SourceChunk's share CHECK validated alone
tests/helpers/counted-work.ts, string-element-reads.ts → a linear reader's work counted, never timed, and the character
                               reads the count cannot see refused
tests/helpers/research-egress-classification.ts → every encrypted column's place in the research egress index
tests/integration/security-definer-functions.test.ts, migration-scans-under-blocking-locks.test.ts → every SECURITY
                               DEFINER function held to one shape; no SourceChunk scan under a lock that blocks a read or write
```

Phase 8.0 (story patterns: the vocabulary, the reviewed tables and the logic engine; D52, D61, D62, D64, D65) added:

```
docs/tensor-logic.md         → each engine mechanic mapped to Domingos's paper (section, quoted sentence) or marked ours
src/lib/tensor-logic/        → THE engine (pure TypeScript, Zod the one package): schema (strict JSON rules), compile (strata,
                               NOT guards, refusals by code), load (stable keys → int32 ids, CLOSED / EXTRACTED inputs and their
                               coverage), engine (evaluate, evaluateYielding, furtherWitnesses, furtherWitnessesYielding), closure, results (four truth
                               values), sort (the one sort: native runs, merges that yield), constants (job and request caps),
                               version (TENSOR_LOGIC_VERSION); reference.ts (the exhaustive oracle, tests only)
src/lib/patterns/            → vocabulary (role kinds, moves, ties, constraints; client-safe), relations/*.json (the reviewed
                               tables) + relations.ts (loader, review state, content hash), input-shape (a work's dissection and a
                               book's structure as engine relations; patternRule), release (PATTERNS_RELEASED = false)
src/lib/launch/pattern-release.ts → what stands before the release, judged by the launch checklist's own gates
docs/launch-reviews/pattern-review.md → counsel's pattern brief and its Sign-off table
tests/unit/tensor-logic/, tests/unit/patterns/, tests/fixtures/patterns/ → the engine's properties; hand-entered Inferno and Odyssey facts
```

Phase 8.1 (story patterns: reading a work and abstracting patterns, their evaluation; D88-D110) added:

```
src/lib/patterns/            → quote-span (the pattern fold and span locator), slot-kinds (THE one switch for which kinds a slot
                               takes, D89), label-refusals + framework-names (what a model's gloss, label and definition may not
                               say, D61, D93, D94, D107), line-citations (D53's shapes, shared with the guard, D92)
src/lib/patterns/dissect/    → bounds, prompt (PATTERN_DISSECT_PROMPTS), schema, unit-text, identity (one registry a work), entity-
                               block, cost, call-plan, validate (THE rules), run (dissectUnitWith; replayUnit), assemble (the
                               candidate), model-seam.ts (THE wiring to 2.1), record-gate (D11); evals/ (the bar set of original
                               works and its grader, the record; gold/ excerpts of the two works, gold-set, gold-report: a report)
src/lib/patterns/abstract/   → lines (code lines only), windows, prompt (PATTERN_ABSTRACT_PROMPT, deep), schema, cost, validate
                               (the screening, in order), query / homomorphism / containment / core / canonical (outside the
                               engine), verify, run, model-seam.ts, record-gate (D11); evals/ (seeded occurrence sets with decoys)
src/lib/patterns/evals/      → record-time (whole-second record times, D92), run-cost (patternEvalCost: D88's price of one run)
src/app-layer/usecases/pattern-dissection.ts, pattern-abstraction.ts → the usecases (interim key `workspace.manage`; no route,
                               page or job reaches them: tests/guards/pattern-{dissection,abstraction}-reach.test.ts)
scripts/patterns-dissect.ts, scripts/patterns/build-gold-excerpts.js → the offline reading of one work; the gold excerpts
src/lib/interview/irregular-verbs.ts → the irregular verb fold (an original table, its exclusions named) for groundSentence,
                               the polarity check's folded clauses (polarityKept; polarityFlippedByFold, D105) and the pattern
                               reading's anchored (D106) alone (D104); grounding-version.ts → GROUNDING_RULES_VERSION, its test's hash
scripts/regrade-records.ts    → npm run records:regrade: every committed record graded again in production's mode, read-only
```

Phase 8.2b, part 1 (the owner's review of a catalogue reading; D54, D111) added:

```
src/lib/patterns/catalogue/  → review (the candidate parse, THE content hash a verdict is keyed on, a correction's rule, the citation,
                               review.json), review-view (client-safe), candidate-file (the committed reading and texts, bounded, hashed)
src/lib/patterns/dissect/validate.ts → judgeGloss (THE gloss rules, extracted), judgeGlossOutsideACall (a gloss the owner rewrites)
prisma/schema/patterns.prisma → PatternCatalogueReview (RLS; the corrected gloss encrypted); …/20261231170000_pattern_catalogue_review
src/app-layer/usecases/pattern-catalogue-review.ts, repositories/pattern-catalogue-review.repository.ts
src/app/api/w/[workspaceSlug]/pattern-catalogue-review/** ; src/app/w/[workspaceSlug]/settings/pattern-catalogue-review →
                               src/components/settings/PatternCatalogueReviewPanel; messages/patterns/en.json (under `patterns`)
```

Phase 8.2b, part 2 (the catalogue's mount gate and the patterns page; D11, D54, D62, D64) added:

```
src/lib/patterns/catalogue/  → patterns-file (patterns.json, written by hand: strict Zod, label refusals, patternRule), record (THE
                               record: work mounts, evidence through the engine, coverage, shared), build-record (the record built,
                               pure), mount (THE gate: NOT_PRESENT / REFUSED / MOUNTED, every failure named), patterns-view (client-safe)
scripts/patterns/build-catalogue-record.ts → npm run patterns:catalogue-record (no network; -- --check)
src/app-layer/usecases/patterns-page.ts, src/app/api/w/[workspaceSlug]/patterns, src/app/w/[workspaceSlug]/patterns →
                               src/components/patterns/PatternsCatalogue; `patterns.view` (every member and collaborator)
tests/fixtures/patterns/catalogue-mount/, tests/helpers/pattern-catalogue.ts (makeFixtureCatalogue: a synthetic catalogue over the real texts)
```

Phase 8.3b (recombination plans: schema, composition, check, usecases, routes; D55, D58, D63, D64) added:

```
prisma/schema/patterns.prisma → RecombinationPlan (title and notes encrypted), …PlanPattern (write-once pin), …Role, …RoleSource,
                               …Step, …Constraint; CHECKs, kind triggers, the lost-binding and version-bump triggers, RLS in
                               20270102110000_recombination_plans
src/lib/patterns/plans/      → compose (CHAIN / OVERLAY, refusals with witnesses, stored constraints), check (the bound
                               evaluation: gaps, conflicts, constraint states), pin (`key@sha256:` of a pattern's structure): pure
src/app-layer/{usecases/recombination-plans,repositories/recombination-plan.repository,schemas/recombination-plans}.ts
src/app/api/w/[workspaceSlug]/books/[bookId]/patterns/plans/** → list, create, read with its check, rename, delete, add / remove
                               the last pattern, re-pin, bind a role, set a step
tests/integration/recombination-plans.test.ts; tests/unit/patterns/plans/
```

Phase 8.3c (the book's Patterns tab and "Use in a book"; D55, D58) added:

```
src/app-layer/usecases/recombination-plan-page.ts → what the tab reads: each code of the check named by its label, the
                               access the server would take (patterns.plan, writable, the feature), the plannable books
src/lib/patterns/plans/api-client.ts → the plan API's paths and calls (client-safe)
src/app/w/[workspaceSlug]/books/[bookId]/patterns/{page,[planId]/page}.tsx → src/components/patterns/plans/{BookPatternsPage,
                               PlanPage,AddPatternModal,PlanBusy,UseInBook,plan-messages}; "Use in a book" on the catalogue page
tests/rendered/patterns-plan-page.test.tsx; tests/e2e/patterns.spec.ts (the tab)
```

Phase 8.4a (a plan's proposals and their acceptance; D55, D59, D62) added:

```
prisma/schema/patterns.prisma → PatternProposal (codes and ids only, decided once by trigger); the PATTERN version insert
                               triggers (PATTERN_STEP_OF_BOOK) in 20270102120000_pattern_proposals
src/lib/patterns/relations/move-thread.json → the reviewed move → thread kind table (D62, unreviewed until the owner reads it)
src/lib/patterns/plans/      → bounds (the plan's caps, imports nothing), proposals (THE pure proposer: proposalsFor,
                               resolvePlanSlot, the fingerprint)
src/app-layer/{usecases/pattern-proposals,repositories/pattern-proposal.repository,schemas/pattern-proposals}.ts
src/app/api/w/[workspaceSlug]/books/[bookId]/patterns/plans/[planId]/proposals/** → list, propose, accept, reject
tests/guards/{pattern-version-single-writer,catalogue-text-off-author-path}.test.ts; tests/integration/{pattern-proposals,
                               catalogue-text-off-author-path}.test.ts; tests/helpers/pattern-proposals.ts (the marker)
```

Phase 8.4b (the PATTERNS question generator; D55, D59, D62) added:

```
prisma/migrations/20270102130000_pattern_sessions → InterviewSession.recombinationPlanId, patternStepId, slotFromPlan (the
                               CHECKs pattern_shape and slot_shape, SET NULL keys to the plan and the step)
src/lib/patterns/            → wording (planFieldQuestion: the plan's questions, counsel's wording), role-fields (the table
                               read with codes alone), table-hash (the review hash, imports nothing), plans/slot (resolvePlanSlot)
src/lib/interview/generators/ → index (patternCandidates), value (PATTERN_VALUE), select (PATTERNS in GENERATOR_PRIORITY)
src/app-layer/usecases/      → interview-scope (resolvePlanSelection), story-slot (resolveStepSlot, the plan slot's change),
                               interview-generators (planTargets), interview-rounds (PLAN_PATTERNS hold)
tests/integration/pattern-sessions.test.ts; tests/unit/patterns/role-fields.test.ts
```

Phase 10.0 (the documents the game and desktop work waits on; D68–D87; no product code) added:

```
docs/launch-reviews/game-review.md → counsel's brief for Phases 10–19 and its Sign-off table (read by game-release.ts, 12.1)
docs/game/letters/           → the letters to Unity, Autodesk and Epic, and README.md's table: each outcome is exactly NOT_SENT,
                               SENT, ALLOWED, ALLOWED_WITH_CONDITIONS, REFUSED or WITHDRAWN, because later subphases read the word
                               by code (and 15.1's src/lib/tools/vendor-standing.ts is held to it)
docs/game/accounts.md        → the signing accounts and the security-report duty: by role, never a name, number, login or price
tests/unit/launch/game-review.test.ts → holds their shape, and that nothing private or published is in them
```

Subphase 10.1 (the checks read every folder with code; D68, D80) added:

```
.gitattributes               → LF for every text file on every machine; every BINARY_EXTENSIONS extension as bytes
tests/helpers/repo-files.ts  → FIRST_PARTY_ROOTS (src, packages/ui/src, scripts, desktop, bridges), CODE_FREE_OR_EXCUSED (every other
                               top-level folder, with why), firstPartyFiles / firstPartyModules (THE population of a guard about our code)
tests/helpers/population.ts  → git's file list with files planted in memory (withPlants): how a guard proves it reads a folder
tests/helpers/bridge-folders.ts, bridge-source.ts → BRIDGE_FOLDERS (each bridge's licence, closed); Python, C# and C++ read with comments and
                               strings masked; tests/fixtures/licences/ (the two texts)
tests/guards/{code-roots,bridge-folders,bridges-run-typed-commands,desktop-imports}.test.ts → the rules, before any such code exists
scripts/compare-checkout.js, .github/workflows/windows-checkout.yml → a checkout against git's own blobs, asked of Windows
tests/unit/{line-endings,checked-locks,windows-checkout-workflow}.test.ts
```

Phase 12.1 (a project is a book or a game; D74) added:

```
prisma/migrations/…_book_medium, …_draft_read_not_a_book → Book.medium (TEXT, CHECK, the trigger book_medium_fixed); DraftReadRun's NOT_A_BOOK
src/lib/bible/kinds.ts       → BOOK_KINDS (frozen), SHIPPED_GAME_KINDS (empty), kindsForMedium, kindInMedium (no BIBLE_KINDS)
src/lib/edition.ts           → isTestServer (10.3 teaches it the editions); src/lib/game/{release,switch}.ts → GAME_RELEASED, the GAME switch
src/lib/launch/              → dark-release.ts (one release judgement), pattern-release.ts and game-release.ts over it; GAME_REVIEWED_PATHS
messages/game/en.json, src/components/game/GameBadge.tsx
tests/fixtures/book-medium/, tests/unit/medium/, tests/unit/game/, tests/integration/project-medium.test.ts, tests/rendered/game-project.test.tsx
```

Phase 12.2 (readers for every new kind, map and export; D74, D84) added:

```
prisma/migrations/20261229110000…110300 → the 16 game kinds (before PREMISE), 5 maps, 6 export kinds; bible_kind_is_a_games, the trigger
                               bible_element_kind_in_medium, the two fact outbox functions without a game kind, ShareLink_map_kind
src/lib/bible/kinds.ts       → GAME_KINDS, STORED_KINDS, UNKNOWN_KINDS, INTERVIEWABLE_KINDS; unknown-kinds.ts (the one line)
src/lib/canvas/map-kinds.ts, src/lib/export/options.ts → STORED_ and SHIPPED_ maps and export kinds
src/components/bible/{UnknownKindsNotice,UnknownElement}.tsx
tests/integration/game-kinds.test.ts, tests/unit/medium/stored-and-shipped-kinds.test.ts, tests/rendered/unknown-kinds.test.tsx
```

Phase 12.3 (two field types, `number` and `condition`; D74) added:

```
src/lib/bible/               → units (the closed list), number-field (THE figure rule), condition (tree, bounds, sentence, broken, links; client-safe),
                               condition-kinds (what an atom may name), value-text (THE words of both types), value-shape, bundle-condition (slugs for ids)
src/app-layer/usecases/condition-names.ts → the entries conditions name (no query without a condition), assertConditionEntries (the write's check)
src/components/bible/        → NumberField, ConditionBuilder, ConditionNotes, condition-context; src/lib/game/wording.ts (the sentence's words)
src/lib/search/value-plain-text.ts → a stored value as search and a share link read it; never in plain-text.ts, whose edit moves PROSE_RULES_VERSION
tests/helpers/number-and-condition-templates.ts; tests/integration/number-and-condition-fields.test.ts; tests/unit/bible/story-templates-hold-no-game-types.test.ts
```

Subphase 10.3 (the edition seam; D69, D70) added:

```
src/lib/edition.ts           → THE reading of the edition: edition, isTestServer, EDITION_CAPABILITIES / capabilities, editionVariables, wholeEnvironment
src/lib/startup-checks.ts    → editionConfigProblems (whatever NODE_ENV says), startupProblems (it, then production's rules)
src/lib/workspace/edition-scope.tsx → what the edition offers a page (useEditionCapabilities), fed by the workspace layout
scripts/{local,local-environment}.ts → npm run local; .github/workflows/local-edition.yml, tests/local/, tests/helpers/local-server.ts
tests/guards/edition-single-reading.test.ts, tests/unit/edition/, tests/helpers/edition.ts (ONLINE, LOCAL, LOCAL_LANE)
```

Phase 13.1 (the adapter contract, the effect classes and the fake tool; D77, D80) added:

```
src/lib/tools/               → contract.ts (THE types and rules of a tool adapter, its 24 refusals), effects.ts (the eight classes, mildest
                               first), catalogue.ts (the fourteen commands) and catalogue-version.ts, path-text.ts, ink-id.ts: pure;
                               command.ts (checkCommand, commandSha256, capabilityProblem), paths.ts (resolveProjectPath, writeProjectFile),
                               plan-file.ts, records.ts (recordStateFor), record-run.ts (RECORDERS): Node only
src/lib/tools/fake/          → the fake tool: its program (faults, one a call), its adapter (offerFakeTool), its own four commands
scripts/engine-record.ts, docs/engine-records/, tests/fakes/engines/ → the by-hand records; recorded answers, each with its label
tests/helpers/{adapter-contract,fake-tool,engine-records,recorded-answers}.ts → THE suite every adapter runs, and what feeds it
tests/unit/tools/, tests/guards/engine-records-current.test.ts
```

Phase 12.4 (the first eleven game kinds; D74; its first pull request) added:

```
src/lib/bible/templates/game/ → the eleven templates, in `RAW_TEMPLATES` and `SHIPPED_GAME_KINDS`; `isGameKind` (kinds.ts)
src/app-layer/usecases/bible-common.ts → `assertNotGameYet`, `assertStoryKindsOnly` (409 NOT_FOR_GAMES_YET)
docs/user/game.md; tests/helpers/game-bible.ts (`seedGame`, the demonstration's bible)
tests/unit/game/first-kinds.test.ts, tests/integration/game-bible.test.ts, tests/rendered/game-bible-pages.test.tsx
```

Phase 12.4 (the draft game spec and its export; D74, D75, D77; its second pull request) added:

```
src/lib/game/snapshot.ts     → GameSnapshot, a whole game as it was read (`ExportSnapshot` kind GAME); its one reader, usecases/game-snapshot.ts
src/lib/game/spec/           → vocabulary (client-safe), schema (made from the templates), build, refuse (THE check of a built spec), markdown: pure
docs/game/schemas/           → game-spec.v1.schema.json (generated: src/lib/game/schemas.ts, scripts/game-schemas.ts; `game-spec.schema.json` until 12.9) and the worked example
src/lib/export/options.ts    → GAME_SPEC_JSON, GAME_SPEC_MARKDOWN; `exportReads` (MANUSCRIPT | BIBLE | GAME)
tests/unit/game/{spec,spec-schema}.test.ts, tests/integration/game-spec-export.test.ts, tests/helpers/game-spec.ts (`EXAMPLE_GAME`)
```

Phase 13.2, first half (the tables of a run, its usecases and the author's yes; D77; no tool host, job or page yet) added:

```
prisma/schema/tools.prisma   → ToolConnection, GameProjectLink, GameDocument, AgentRun, AgentStep, AgentToolCall, ToolApproval; RLS, CHECKs
                               and triggers in 20261229210000_tool_projects and 20261229210100_agent_runs
src/lib/game/                → release.ts (TOOLS_RELEASED), tools-offered.ts (whether the engine routes are there at all)
src/lib/tools/               → run-vocabulary (states, reasons, bounds; client-safe), root-path (a folder as typed), storage (THE sanitisers and the
                               folder's keyed hash), app-data (<app data>/projects/<bookId>/), checkpoint-slot (13.3 fills it), engine-check
src/app-layer/usecases/      → game-projects, agent-runs (the author's side), tool-call-steps (the tool host's side, under the job's scope),
                               agent-run-common, game-documents (the store); repositories/tools.repository.ts (ToolLocks)
src/app/api/w/[workspaceSlug]/books/[bookId]/engine/{projects/**,runs/**}
tests/integration/{tool-runs,tool-tables,tool-routes}.test.ts; tests/helpers/{tool-runs,engine-rows}.ts (seedEngineRows: one row of each table)
```

Phase 13.2, second half (the tool host, the launch policy, the project folder and the Engine page; D77, Q26) added:

```
scripts/tool-host.ts         → THE TOOL HOST: the local edition's own process on GAME_QUEUE_NAME (npm run tool-host; bundled only with BUILD_TOOL_HOST=1)
src/app-layer/tool-host/     → its jobs: run (a run, step by step), folder (a look, the bible), trial-plan (the one plan there is), deps, jobs
src/lib/tools/               → launch (THE launch policy), host/{processes,machine-lock,capabilities}, project-folder (`.inkquisitor/`), shown-text,
                               protection, api-client; lib/edition.ts: the capability `tools`
prisma/migrations/20261229210200_project_folder_answers → the author's two answers about the folder, and when the bible was last written into it
src/app/w/[workspaceSlug]/books/[bookId]/engine → src/components/engine/{EnginePage,ProjectCard,CallCard}; usecases/engine-page.ts
tests/guards/tool-host-stays-local.test.ts; tests/integration/tool-host.test.ts; tests/helpers/tool-host.ts; tests/fixtures/tool-host/
tests/local/browser/ (its playwright.config.ts) → the local edition's pages in a browser
```

Phase 13.3, first part (the checkpoint store and its rollback on plain folders; D78) added:

```
src/lib/tools/checkpoint/    → Node only: limits (the bounds), caches (what is left out), files (the disk; `Disk`, the tests' seam), manifest,
                               store (takeCheckpoint, finishBatch), journal (THE swap), rollback (previewRollback, rollBack,
                               resumeRollbacks), retention, others (another program's own undo copies)
tests/unit/tools/checkpoint/, tests/helpers/{checkpoints,checkpoint-child}.ts → real folders; a death at every step
```

Phase 14.2 (the Blender runner, part one: the program and its CI; no adapter in the app yet; D77, D80) added:

```
bridges/blender/             → A PROGRAM OF ITS OWN, GPL-3.0-or-later: runner/runner.py, runner/ink/ (job, schema + blender-job-4.schema.json,
                               glb and blend (the pre-reads), pictures, names, ops, measure (a port), run, result, commands/); tests/{unit,blender,program}; check-libs.sh
bridges/checks.{in,lock}, bridges/blender/requirements.{in,lock} → the checkers and what the bpy wheel needs, by hash
scripts/fetch-bpy.sh, scripts/fetch-blender.sh → Blender 5.2.6 as a wheel and as the program, pinned by SHA-256 (they move together);
                               the program from Blender's server or, when it refuses (it answers a GitHub runner 403), one of its mirrors: one hash for all
.github/workflows/{bridges,blender}.yml; tests/unit/{bridges,blender}-workflow.test.ts
```

Phase 13.6 (the MCP client and the version-control reader; D77, D78, Q25) added:

```
src/lib/tools/mcp-client.ts, local-fetch.ts → THE one importer of `@modelcontextprotocol/client`; the loopback-only, pinned, bounded fetch
src/lib/tools/vcs/           → git (THE one place that starts Git, and its list), objects (blob ids and LFS pointers, ours), detect, lfs, perforce,
                               read (`readVersionControl`: each file's standing, and where its bytes are kept), summary (types; client-safe)
src/lib/tools/launch.ts      → `startHelper`: a small program we talk to (input, 256 KiB, no heavy place)
prisma/migrations/20261230120000_project_version_control → GameProjectLink.filesTrusted, .versionControl (encrypted), .versionControlReadAt
src/components/engine/VersionControlPanel.tsx; tests/unit/tools/vcs/ (git-trial: the planted programs), tests/unit/tools/mcp-client.test.ts, tests/fixtures/mcp/
```

Phase 13.4 (the programs of this computer, found and said in words; D77, D79) added:

```
prisma/migrations/20261230110000_tools_found → ToolConnection: NOT_FOUND, foundBy, publisherChecked, chosenByAuthor, lastAnswerAt; ToolLook (RLS)
src/lib/tools/discovery/     → index (lookForTools), machine (DiscoveryHost), host (this computer), registry, signature, start, login-path, {blender,maya,unity,unreal}
src/lib/tools/               → found-vocabulary (codes; client-safe), tools-api, launch.ts's askTool (a program asked a question)
src/app-layer/               → tool-host/discover.ts (the job `tools-discover`), usecases/tools.ts; tool-call-steps' takeLookErrand, recordToolsFound
src/app/{api/w/[workspaceSlug]/tools/**,w/[workspaceSlug]/settings/tools}, src/components/tools/ToolsPage.tsx; docs/game/tool-places.md
tests/helpers/made-up-machine.ts, tests/fixtures/tool-discovery/, tests/unit/tools/discovery/; tests/integration/tools-found.test.ts
```

Phase 13.3, second part (checkpoints in a run, the rollback and its page; D78) added:

```
prisma/migrations/20261230100000_project_checkpoints → ProjectCheckpoint (a copy's row), EngineReceipt (append-only but for rolledBackAt);
                               GameProjectLink.checkpointRoot, AgentToolCall's size of the copy and its foreign key
src/app-layer/tool-host/     → checkpoints (THE store in the slot; resumeAll, pruneAll), rollback (the job `run-rollback`)
src/app-layer/usecases/      → checkpoint-steps (the host's side), run-rollback (LOOK and GO_BACK), checkpoint-purge (a folder the author chose)
src/lib/tools/               → checkpoint-view (what the page is handed; client-safe), checkpoint/version-control-slot (13.6 fills it)
src/app/api/w/[workspaceSlug]/books/[bookId]/engine/{projects/[projectLinkId]/checkpoints,runs/[runId]/rollback}
src/components/engine/{CopyCard,WhyRefused}.tsx; tests/integration/tool-checkpoints.test.ts
```

Phase 14.1, first part (an asset's contract, the transforms, the licences and the two asset tables; D77, D85, D87) added:

```
src/lib/game/                → transform (OUR_FRAME and each tool's), marker-model (the chiral block and the normal-map plate, as GLB bytes)
src/lib/game/asset/          → schema (`inkquisitor-asset` v1), vocabulary, names, hash (what an approval is for), states (moves, refusals,
                               engineVerdicts), licences.json + licences (THE dated rows), storage; docs/game/schemas/asset.schema.json (generated)
prisma/schema/assets.prisma  → GameAsset, GameAssetVersion (manifest encrypted, append-only but for its checks and its one decision)
src/app-layer/{usecases/game-assets,repositories/game-asset.repository,schemas/assets}.ts → no route, job or page yet (the second part)
tests/fixtures/game/marker-places.json; tests/unit/game/asset/; tests/integration/game-assets.test.ts; tests/helpers/game-assets.ts
```

Phase 14.2, second part (Blender in the app, and the Python audit; D77, D80) added:

```
src/lib/tools/channel.ts     → ChannelAdapter: what every adapter that speaks to its tool in text shares (the fake's too); a ChannelTool is the other end
src/lib/tools/adapters/blender/ → version (client-safe), job (our own reading of job and result), launch, run-job (THE one way a result is
                               believed), side (commands ↔ jobs), ledger (which files are ours), check-box, recorder, index (offerBlender)
src/lib/game/asset/          → prefilter, strict-json, picture-size, check-ids: what a GLB claims, read before anything opens it (14.1 goes on from it)
bridges/audit.{in,lock}, bridges/audit-ignored.json, scripts/audit-python-locks.js → the Python audit of the Security check
tests/blender/ (the Jest project `blender`), tests/unit/tools/blender/, tests/integration/{blender-host,launch-sandbox}.test.ts
tests/helpers/{blender-tool,fake-runner,glb}.ts; tests/unit/audit-python-locks.test.ts
```

Phase 14.1, second part (the files, their checks and the Assets page; D77, D80) added:

```
src/lib/game/asset/          → prefilter (what a GLB claims, read before anything opens it) over strict-json and picture-size, check-ids,
                               check-limits.json + check-limits (THE dated limits), ask (files asked for by path), blobs (`<app data>/projects/<bookId>/blobs/`)
src/lib/game/asset/checks/   → worker + run (THE bounded worker), measure, surface (a port: NOTICE), facts, judge (figures → results); scripts/asset-check-worker.ts
prisma/migrations/20261230140000_asset_files → GameAsset.ask… (encrypted), EngineReceipt.assetVersionId
src/app-layer/               → usecases/{asset-files (what is asked),asset-file-steps (the host's side),asset-page}, tool-host/assets (`asset-file`, `asset-check`)
src/app/api/w/[workspaceSlug]/books/[bookId]/assets/**; src/app/w/[workspaceSlug]/books/[bookId]/assets → src/components/assets/
tests/helpers/{glb,asset-files}.ts (the hostile files); tests/integration/{asset-files,asset-routes}.test.ts; tests/local/browser/assets.spec.ts
```

Phase 14.3, first part (a level's layout, its start, its solver, its checks and the Layout tab; D77; no Blender yet) added:

```
src/lib/game/layout/         → schema (`inkquisitor-level-layout` v1), limits, start (the level as the bible has it; out of date), solve (THE
                               solver) over geometry, space and steps, check (what is refused; `buildRefusal`), diff, edit, storage, api-client;
                               docs/game/schemas/level-layout.schema.json (generated)
src/app-layer/usecases/game-layouts.ts, schemas/layouts.ts → read, start or bring up to date, save, decide one proposed pin (`GameDocument` LAYOUT)
src/app/api/w/[workspaceSlug]/books/[bookId]/elements/[elementId]/layout/{.,start,pins}; src/components/game/layout/ → LayoutTab on a LEVEL's page
tests/helpers/{layout-checker,random-layouts,level-layouts}.ts; tests/unit/game/layout/; tests/integration/game-layouts.test.ts;
tests/rendered/layout-tab.test.tsx; tests/local/browser/layout.spec.ts
```

Phase 13.3, last part (checkpoints lean on Git and Git LFS; D78) added:

```
src/lib/tools/checkpoint/    → version-control-slot (what the store asks), version-control (its one filling: `gitKeeper`, the marks and
                               `sweepMarks`), copies (what a checkpoint holds, `kept.json`, `bringIn`)
prisma/migrations/20261230180000_trust_covers_the_mark → every old yes to `filesTrusted` taken back, to be asked in the new words
<app data>/git-marks/<checkpointId>.json → each mark of ours in an author's `.git`, written down before it is made
tests/unit/tools/checkpoint/version-control.test.ts → real repositories: gc, amend, prune, a `.git` that went, a death at every step
```

Phase 14.3, second part (the grey level in Blender; D77, D78, D80) added:

```
bridges/blender/runner/ink/  → commands/blockout_build (`blockout.build` v2), blend (what a `.blend` opens, read from its bytes), scene, shapes, sheet
src/lib/tools/adapters/blender/ → levels (THE plan and the comparison, pure; `LevelDesk`), side's grey level, check-level (the recorder's level)
prisma/migrations/20261230190000_agent_run_asked → AgentRun.asked (`src/lib/tools/run-asked.ts`): what a button asked a run for
src/app-layer/usecases/      → level-builds (the author's side), level-build-steps (the host's: the desk, the receipt, the proposed pins)
src/app/api/w/[workspaceSlug]/books/[bookId]/elements/[elementId]/layout/builds; src/components/game/layout/BuildPanel.tsx
tests/integration/level-builds.test.ts, tests/unit/tools/blender/level.test.ts, tests/rendered/level-build-panel.test.tsx
```

Phase 14.5 (look at a model on the Assets page; D77) added:

```
src/lib/game/asset/          → preview (THE maker: one GLB written anew as a plain `.gltf`, its `.bin` and small WebP pictures), preview-list (its
                               list, bounds and reasons; client-safe), preview-store (where it lies; THE one reader), preview-keep (the host's writer)
src/app-layer/usecases/asset-previews.ts → the page's side; tool-host/assets.ts: the job `asset-preview`; checks/run.ts: `showInWorker`
src/app/api/w/[workspaceSlug]/books/[bookId]/assets/versions/[versionId]/preview/{.,[file]}
src/components/game/{AssetViewer.tsx,viewer/{scene,views}.ts} → three.js, on demand; src/components/assets/{AssetLook,PictureBoundary}.tsx
tests/local/browser/viewer.spec.ts (known pixels), tests/unit/game/{viewer/,asset/preview*.test.ts}, tests/integration/asset-previews.test.ts
```

Phase 12.7, first part (a game's structure checks and their page; D74; the economy is the second part) added:

```
src/lib/game/structure/      → evals/ (THE set, 136 games), vocabulary (codes, bounds; client-safe), game (what is read), graph, walk (the two
                               walks), gates + locks (what keeps itself shut), checks (THE findings and what each check was made over), view: pure
src/app-layer/usecases/game-structure.ts → getGameStructure (`bible.view`, a game alone, writes nothing)
src/app/w/[workspaceSlug]/books/[bookId]/structure → src/components/game/structure/StructurePage (drawn on the server); docs/user/how-to/game-structure.md
tests/unit/game/structure/, tests/integration/game-structure.test.ts, tests/rendered/game-structure-page.test.tsx; tests/helpers/structure-games.ts
```

Phase 12.7, second part (a game's economy; D74) added:

```
src/lib/game/economy/        → vocabulary (bounds, codes, what the page is handed; client-safe), random, odds, flows (links → what a round moves),
                               simulate (THE rounds, all runs together, counted steps), checks (THE five findings), view: pure; api-client
src/app-layer/usecases/game-structure.ts → getGameEconomy (`bible.view`, writes nothing); POST …/books/[bookId]/structure/economy
src/lib/game/economy-turn.ts → playEconomyInTurn: one game's rounds at a time in a process
src/components/game/economy/ → EconomySection (the page's one client part), EconomyChart (loaded by itself, on the chart platform)
tests/unit/game/economy/, tests/rendered/game-economy.test.tsx; tests/helpers/economy-games.ts; the set's cases `money-01…60`
```

Phase 14.4, first part (a model made ready: normalised, cleaned, laid out, smaller versions, maps; D77, D80) added:

```
bridges/blender/runner/ink/  → commands/{transform_normalise,mesh_clean,uv_auto,mesh_lods,material_assign_maps}.py (two of them ports: NOTICE), flesh.py
prisma/migrations/20261230230000_asset_solid → GameAsset.solid (the author's word)
src/lib/tools/               → catalogue's `asset.prepare` and its steps; adapters/blender/assets (AssetDesk: the steps as a job, what came of it)
src/lib/game/asset/          → prepare (what may be made ready, and why not), checks/drift (THE two-way distance), the manifest's `prepared`
src/app-layer/               → usecases/{asset-prepare,asset-prepare-steps (the host's side)}, tool-host/prepare (files kept, and the version)
src/app/api/w/[workspaceSlug]/books/[bookId]/assets/[assetId]/versions/[versionId]/prepare; src/components/assets/PreparePanel.tsx
tests/blender/prepare.test.ts; tests/integration/asset-prepare.test.ts; tests/unit/{game/asset/drift,tools/blender/prepare}.test.ts
```

Phase 12.6 (the game maps; D74) added:

```
src/lib/canvas/              → map-kinds (`GAME_MAP_KINDS`, `mapsForMedium`, `GAME_MAP_DIRECTION`), place-around (where new cards go)
src/app-layer/usecases/map-neighbours.ts, …/maps/[kind]/neighbours/[elementId] → what is one step away; `relateElements` (there and back)
src/components/canvas/       → tldraw/{edge-looks,add-neighbours}, AddNeighboursDialog, use-map-label
docs/user/how-to/game-maps.md; tests/{unit/canvas,integration}/game-maps.test.ts, tests/rendered/game-maps.test.tsx, tests/e2e/game-maps.spec.ts
```

Phase 14.4, second part (the collision shape, FBX, the pictures and names of each engine; D77, D80) added:

```
bridges/blender/runner/ink/  → commands/{mesh_collision,export_fbx}, exporting (names, `staged`), fbx (an FBX read from its bytes; its content hash)
src/lib/game/asset/          → engine-pictures (THE packing for each engine, sharp), name-rules.json + name-rules (what a model is called there);
                               the manifest's `prepared.beside` (a file made beside a GLB), blobs' `takeInOurs` (one of ours, by its hash)
src/lib/tools/               → catalogue version 5: the step `mesh.collision`, `fbx`, and `asset.export` of an approved version
tests/unit/game/asset/{engine-pictures,name-rules}.test.ts; bridges/blender/tests/{blender/test_engine_files,unit/test_fbx}.py
```

Phase 14.6 (bringing files in: a file, a folder, the one free library, the credits; D77, D85, D87) added:

```
src/lib/edition.ts           → `hasShell`: whether a shell (and its file dialog) stands round this process; no today
src/lib/game/asset/intake/   → kinds (what a file is by its name; client-safe), pre-read (a picture's and a sky's claims), gltf-pack (a
                               `.gltf` and its side files as one GLB), file-handle (a dialog's one-use handle), folder-list, errand-words
                               (client-safe) + errands (what the page asked the host, on the disk)
src/lib/game/asset/library/  → polyhaven (THE one module that names its hosts; what was read of its terms), index (search, the small
                               picture), setting (on or off, on this computer), words (client-safe)
src/lib/game/asset/          → loose-pictures (a surface's pictures as our three masters), credits (`CREDITS.md`, pure)
src/app-layer/               → tool-host/errands (the job `asset-errand`), usecases/{asset-errands,asset-credits}
src/app/api/w/[workspaceSlug]/{books/[bookId]/assets/{errands/**,library/pictures/[id],credits},tools/library}
src/components/assets/BringIn.tsx; docs/user/how-to/game-bring-in-a-model.md
tests/guards/asset-library-two-doors.test.ts; tests/helpers/asset-intake.ts (`fakeLibrary`); tests/integration/asset-bring-in.test.ts;
tests/unit/game/asset/{intake/intake,library,credits}.test.ts
```

Phase 17.1, first part (studying a game: the words and the shapes; D81; no table, route or page yet) added:

```
src/lib/game/dissection/     → vocabulary (role kinds, moves, ties, constraints, the two orders; stored codes `game:`; imports
                               nothing), role-kinds.json + role-kinds (THE reviewed table, loaded as the story tables are)
                               over content-hash (its own; nothing of src/lib/patterns is imported, by any path),
                               input-shape (a studied game as engine relations; gamePatternRule, gameFinding), evidence (the
                               eight kinds, each locator's check, a claim's three statuses): pure and client-safe
tests/unit/game/dissection/  → the engine's answers over invented games; the table's review; every locator's refusal
```

Phase 12.9, first pull request (a game's checklist, milestones, the design document, a novel copied into a game; D74, D77) added:

```
src/lib/game/readiness/      → vocabulary (stages, item ids, reasons; client-safe), read-model, checklist (THE items as data,
                               `evaluateGameReadiness`; pure), milestone-changes (two specs, row by row, without `source`), storage, links, api-client
src/lib/game/document/       → headings (OUR words of it, alone), model (`buildDesignDocument`, `SECTION_OF`: a section for every stored kind),
                               markdown, docx, pdf: one pure model, three renderers
prisma/schema/milestones.prisma, prisma/migrations/20261231100000_game_milestones → GameMilestone (title encrypted, append-only, RLS)
src/app-layer/usecases/{game-readiness,game-milestones}.ts, repositories/game-readiness.repository.ts, schemas/milestones.ts
src/app/api/w/[workspaceSlug]/books/[bookId]/milestones/** ; src/components/game/readiness/{GameReadinessPage,MilestonesPanel}.tsx
docs/user/how-to/game-readiness.md; tests/helpers/milestones.ts (`seedMilestone`)
tests/unit/game/{readiness,document}/, tests/integration/game-readiness.test.ts, tests/rendered/game-readiness-page.test.tsx
```


Phase 17.1, second part (studying a game: rights, the evidence tables and the wall; D81, D82; no page, tool or model call yet) added:

```
src/lib/game/evidence/       → rights (THE matrix: five grounds by nine acts; imports nothing), acts (the rules above it,
                               `strictest` among them, judgeAct, assertActAllowed and its ActGrant; terms that bar analysis
                               refuse every tool act, TERMS_BAR_ANALYSIS, owner 2026-12-30), vocabulary (codes, the 25 refusals, bounds;
                               client-safe), room (EVIDENCE_TABLES, runInEvidenceRoom, THE dump pattern), seal (a study's key),
                               storage (THE sanitisers of what is sealed), folders (`<app data>/evidence/<folderId>/`)
src/lib/game/{release,studies-offered}.ts → GAME_STUDIES_RELEASED; studiesOffered, evidenceKeptHere (the capability `evidence`)
prisma/schema/evidence.prisma, prisma/migrations/20261231140000_evidence_room → the eight Evidence tables, their CHECKs and
                               triggers, and the RESTRICTIVE policy `evidence_room`
src/app-layer/               → repositories/evidence.repository.ts, usecases/game-studies.ts, schemas/game-studies.ts
src/app/api/w/[workspaceSlug]/game-studies/** → list, create, read, delete, declare
src/lib/launch/study-rights.ts, docs/launch-reviews/game-study-review.md → counsel's sign-off, a row a cell (unsigned)
tests/guards/{evidence-room-stays-off-the-design-model-path,evidence-columns}.test.ts; tests/integration/evidence-room.test.ts;
tests/unit/game/{study-rights,evidence-vocabulary}.test.ts; tests/helpers/evidence.ts (seedEvidence: a row of each table)
```

Phase 12.9, second pull request (a game's script as ink source, and the game spec frozen at version 1; D75, D77) added:

```
src/lib/game/ink/            → wording (OUR words in the file: the blanks and one header line), escape (THE rules, each tried on the
                               real compiler), paragraphs (a scene as lines), script (a GAME_SCRIPT version's shape), write
                               (`writeInkSource`, `inkZip`): pure; check (the thread's bounds and start), check-thread (THE one
                               importer of inkjs: compile, play every knot, compare)
scripts/ink-check-worker.ts  → the thread's entry point, bundled to dist/ink-check-worker.mjs beside the exporter
src/lib/game/spec/read.ts    → `readGameSpec`: how a reader of version 1 takes a file with a kind it does not know
prisma/migrations/20261231110000_ink_source → Export.inkBlanks, GameMilestone.specFormatVersion
src/lib/game/ink/windows-names.ts, prisma/migrations/20261231160000_ink_windows_names → a quest's file Windows cannot open:
                               the warning WINDOWS_RESERVED_NAME, Export.windowsReservedQuestIds and .windowsReservedNames,
                               CHECK Export_warnings_known; src/components/game/EntryAddressField.tsx (a game entry's address)
docs/game/schemas/game-spec.v1.schema.json (generated; was game-spec.schema.json)
tests/fixtures/game-ink/     → ten small games and their goldens, file for file (npm run export:goldens -- --ink); tests/helpers/game-ink.ts
tests/unit/game/ink/, tests/unit/game/spec-freeze.test.ts, tests/guards/inkjs-single-seam.test.ts, tests/integration/game-ink-export.test.ts
```

Phase 17.2 (the play interview: the author plays, code asks, the answers are evidence; D81, D75; no model, no file of a game) added:

```
prisma/migrations/20261231150000_evidence_play → EvidenceSession (a sitting: its part, length, day) and EvidenceAsk (a question
                               as shown, sealed, and the note its answer became), in the room under its policy; WEB_PAGE may be unfetched
src/lib/game/evidence/       → play-questions.json + play-questions (THE questions, original, Zod at load, hashed, in GAME_REVIEWED_PATHS),
                               next-question (THE pick, by code: follow-ups first, never the same words twice in a study), found
                               (kept marks through the engine: loops, taught before tested), api-client; storage's marks and asks
src/app-layer/usecases/game-study-play.ts, schemas/game-study-play.ts → sittings, answers (one PLAY_NOTE each, append-only; a
                               correction a new note), marks (claims on the note's exact words, PENDING until kept), experiments,
                               a page's note (never fetched), the author's own Markdown copy (built in the request, stored nowhere)
src/app/api/w/[workspaceSlug]/game-studies/[studyId]/** ; src/app/w/[workspaceSlug]/game-studies/** → src/components/game/study/
src/components/interview/QuestionFrame.tsx → the visible half of QuestionCard, plain props, used by both
tests/integration/game-study-play.test.ts; tests/unit/game/{play-questions,study-found}.test.ts; tests/rendered/game-study-page.test.tsx;
tests/local/browser/game-study.spec.ts (here, not tests/e2e: the hosted server keeps no evidence)
```

Subphase 10.4 (model providers behind one interface; D76) added:

```
src/lib/ai/providers/        → types (ModelProvider, PROVIDER_IDS), registry (PROVIDER_SEAMS from seams.json, providerForRun: THE way to a
                               provider), anthropic (what was client.ts: the SDK, its host, the middleware); the ESLint rule and the host
                               guard read seams.json
src/lib/ai/model-id.ts       → MODEL_ID_PATTERN: the one shape of a model id (env overrides, the ledger, records, the CHECK)
prisma/migrations/20261231180000_ai_call_log_provider, …180100_…_checks_validate → AiCallLog.provider (CHECKed, NOT VALID then validated)
src/lib/evals/record-generator.ts → a record's provider and models; every D11 gate refuses RECORD_FOR_ANOTHER_MODEL for a record not
                               made on the provider and model each of its tiers would call now (an AI_MODEL_* override included)
src/lib/ai/pricing.ts        → the 1-hour cache write (cacheWrite1h) priced from usage; model-capabilities.ts: rows a deployment may
                               name (no tier moves without a record), ZDR_ELIGIBLE false for a model that requires retention
```

Phase 14.H (hardening Phase 14; D77, D80) added:

```
src/lib/security/same-origin.ts → isForeignHost / HOST_REFUSED: the local edition (capability `ownHostOnly`) refuses, in
                               withApiErrorHandling and before the origin check, any request whose Host is not its own (a DNS rebinding)
src/lib/game/asset/states.ts → exportRefusal: an approval asked again on the way into a project (licence now, every engine now)
scripts/check-gpl-folder.js  → node scripts/check-gpl-folder.js [--package <dir>]: no product code under bridges/blender, and a
                               packaged folder that carries it whole with its licence
tests/helpers/{broken-glbs,measure-peak}.ts → 500 seeded broken GLBs for both pre-reads (the runner RUN on each, never imported); a model measured in a process of its own
tests/guards/tool-text-stays-off-the-model-path.test.ts; tests/blender/hardening.test.ts; tests/integration/{hostile-names,phase14-scale}.test.ts
docs/user/how-to/game-grey-level.md
```

Phase 12.5, first pull request (a game's craft packs, its relations pack and its four voices; D74, D75) added:

```
src/lib/interview/packs/game/ → craft/<kind>/ (the eleven, 12 cases each), relations/ (`game-relations`: exactly the four keys of
                               relationFieldKeysFor('GAME')), personas/<game-*>/ (four voices, each its own situations.json); real-model records (2027-01-01)
src/lib/interview/packs.ts   → per-pack fixed bullets (a game's: no words a player reads), open-only keys (a non-OPEN example on one is refused),
                               relationPackNameOf (a link type a game template declares → game-relations, else relations), isGamePackFile
src/lib/interview/vocabulary.ts, game-personas.ts → GAME_PERSONA_KEYS, personasFor(medium); prisma/migrations/20261231190000_game_personas
src/app-layer/usecases/interview-personas.ts → assertPersonasInMedium (400 PERSONA_NOT_FOR_MEDIUM); resolveDials(layers, medium) drops the rest
src/lib/interview/pack-mount.ts → judgedPackNames: a game's packs are judged at start and by the launch once GAME_RELEASED
                               (packMountsAtStart still warms every one); generators/index.ts: the ladder passes over a game's own entries
src/components/interview/persona-names.ts → usePersonaText: a voice's words from game.personas or interview.personas
```

Phase 12.5, second pull request (the game's own reconcile, its set and its gate; D74, D75, D11; no paid round) added:

```
src/lib/enrichment/reconcile.ts → ReconcileProfile (request + reading; BOOK_RECONCILE_PROFILE byte for byte the book's); validate.ts' ValidationRules
src/lib/enrichment/typed-values.ts → figures (hedged, taken back, unit), joins, a player's words copied whole: read from answers by code
src/lib/game/reconcile/      → prompt (GAME_RECONCILE_PROMPT, balanced, ENFORCED budget), schema (a flat condition), cost (fitGameReconcile:
                               halve the names, else CALL_OVER_BUDGET), profile, record-gate (in GATE_REPORTS; its line once GAME_RELEASED),
                               live (GAME_RECONCILE_LIVE, true since its model record landed, 2027-01-01); evals/ (43 + 12 cases, grader, a real model's record)
src/app-layer/usecases/enrichment-reconcile.ts → reconcilerFor(medium, deps); prisma/migrations/20261231200000_reconcile_call_over_budget
src/components/enrichment/   → ProposalConditions: a proposal's condition worded by its entries' names (the review's conditionEntries)
```

## Rules every change obeys

These are `docs/ROADMAP.md` section 3, restated. The roadmap is authoritative
if the two ever differ.

1. **The author decides.** No model output changes a bible entry until the author accepts it. Every accepted change is a new version naming the answers it came from, or, for structure a pattern plan proposes, the plan step and the pattern it came from (D55, Phase 8). No tool writes to a project outside the app without a plan the author approved and a checkpoint that undoes it (D77, D78).
2. **Grounded enrichment.** A proposed bible change cites the answer(s) it is drawn from. A sentence with no source is refused, not softened. A structural proposal a pattern plan makes cites its plan step and pattern, carries no sentence and leaves every prose field empty (D55, Phase 8). Every row of a game's exported spec names the entry and version it came from (D77).
3. **One file per provider loads that provider's SDK or speaks to its address.** They live in `src/lib/ai/providers/` and nowhere else. Only `providerForRun` hands one out (D76).
4. **Author text is untrusted input to the model** (guard-scanned, fenced as data) and private data everywhere else (encrypted at rest, never logged, never in analytics). So is every name, log, error and string read back from a tool (D77).
5. **Never ask what the bible already answers.** The frontier is computed against stored facts first.
6. **Zero is never complete.** A readiness figure over no questions, no scenes or no checks reads "not assessed", never 100%. A tool that is not connected, tests that did not run and a version nobody checked are said in those words (D77).
7. **Licence hygiene.** No code or question text from the inspiration-only list. Each lifted file is recorded in `docs/carve-manifest.md` with its source path and commit. A folder under another licence carries its own LICENSE; the list is closed (D80).
8. **One pull request per subphase**, with tests that fail when the behaviour regresses. Each phase ends with a hardening subphase that must close before the next phase starts (D51: Phase 8 may be built, never released, while 7.H items 1 and 12 are open; D68: so may Phases 10–19, where a phase waits for the hardening of the phases it depends on, not for every lower number).
9. **Every model feature has an evaluation set** and a cost budget per call, recorded with the prompt version.

And the owner's standing positions: the AI never writes manuscript prose, nor in a game any text a player reads (D3, D75);
one workspace per author with OWNER / EDITOR / READER memberships and
row-level security from day one (D4); author text reaches the model provider
only under zero-retention terms, standard retention being permitted during a
closed beta with an explicit operator flag (D5, amended 2026-11-19).

## Conventions

- **Environment.** Server variables are declared in `src/env-schema.ts`
  (`serverEnvSchema`, side-effect free) and wired in `src/env.ts`, whose
  `runtimeEnv` names each and which hands `serverEnvSchema(process.env)` to
  `createEnv`; code reads them as `env.X` from `src/env.ts`, never
  `process.env.X` (tooling configs such as `prisma.config.ts`
  and `playwright.config.ts` are the exception). The launch checklist judges a
  production env file by the same schema (`serverEnvRefusals`), so a variable
  added to the schema is judged there too. `NEXT_PUBLIC_` variables live
  in `src/env-client.ts`, the only env module a `'use client'` file, or any
  module one can reach transitively, may import (neither `env.ts` nor
  `env-schema.ts`:
  `tests/guards/client-reachable-modules-import-no-server-env.test.ts`; the
  build's client chunks are checked by `scripts/check-build.js`). Add a variable
  in the same change as the code that reads it, and list it in `.env.example`
  (`tests/unit/env-example.test.ts`). `SKIP_ENV_VALIDATION=1` skips validation
  for builds and tests; never put a real secret in CI or an image.
- **Database.** `DATABASE_URL` is the runtime connection (PgBouncer in the
  compose stack); `DIRECT_DATABASE_URL` is for `prisma migrate`, read by
  `prisma.config.ts`, which loads `.env` itself because the Prisma 7 CLI does
  not. Every port `docker-compose.yml` publishes is bound to 127.0.0.1.
  Prisma 7 needs a driver adapter: construct clients through `src/lib/db.ts`. New models go in a domain file under
  `prisma/schema/`, never in `base.prisma`. A CHECK added to a large table of author content (`SourceChunk`: every
  passage of every source) goes in `NOT VALID` and is validated in a migration file of its own (`VALIDATE CONSTRAINT`
  takes SHARE UPDATE EXCLUSIVE, which blocks no read or write), never inline under the ACCESS EXCLUSIVE lock an
  `ADD COLUMN` or `ADD CONSTRAINT` holds to the file's commit, which makes the running release's reads wait out the
  scan; `tests/integration/migration-scans-under-blocking-locks.test.ts` replays every `SourceChunk` migration from
  `20261223110000` on a scratch copy and fails on a scan made under a lock that blocks a read or a write, and a later
  migration naming the table joins that replay.
- **Logging.** No `console.*` in server code, `src/` and `scripts/*.ts` (ESLint
  error, and a source scan in `eslint-rules/__tests__/no-console.config.test.ts`;
  the edge logger is the one exception). Log through `logger` from `@/lib/observability/logger`
  (`edgeLogger` in the proxy). Author text never reaches a log line, an error
  report or a job payload: `local/no-raw-prompt-logging` refuses a
  content-named field (`answer`, `text`, `content`, `body`, `prompt`, …) at a
  log or `captureError` call, and `src/lib/observability/redaction.ts` redacts
  those names and every credential name as the second line. Log ids, counts
  and lengths. `withApiErrorHandling` never logs a request body.
- **Platform services.** Every new environment variable is optional with a
  safe development default; what production cannot run without goes in
  `src/lib/startup-checks.ts`, which the web tier (`src/instrumentation-node.ts`)
  and the worker both enforce. Mutations are rate-limited by
  `withApiErrorHandling` (`API_MUTATION_LIMIT`, keyed on the client address and
  the session's user, which it decodes from the session JWT with `getToken` as
  the proxy does; `LOGIN_LIMIT` stays per address), GETs under `/api/` and
  `/api/auth/**` in the proxy (every GET: the proxy skips only the upload
  routes, which hold no GET, so Next answers one there with an uncharged 405;
  on those routes `withApiErrorHandling` supplies the `x-request-id` the proxy
  would have, and `context.ts` builds `RequestContext.requestId` from the same
  id, the request context's first, then the header); storage is in-memory unless both Upstash
  variables are set. The proxy's in-memory store for the read and auth tiers
  (`MemoryWindowStore`) holds at most `MEMORY_WINDOW_MAX_KEYS` (50,000)
  windows, giving up the oldest; the mutation tier's in-process map and the
  shared windows' memory fallback have no such bound, only the sweep of stale
  keys on a caller's turn. The read tier
  keys a workspace's own budget only for a slug the session's membership claim
  itself names, as its slug or as its alias (`readBudgetWorkspaceId` in
  `src/proxy.ts`, over `claimedSlugs`; never through a capped claim's deferral),
  and keys it on that claim's WORKSPACE ID, never a slug (`ReadTier.budgetWorkspaceId`,
  null unless the proxy maps one), so a renamed workspace has one budget at both
  slugs, under a cookie from before the rename or after it; every
  other read is charged to the address's no-workspace bucket. Every tier keys on ONE client address,
  `clientIpFrom` (`src/lib/http/client-ip.ts`): the X-Forwarded-For entry
  `TRUSTED_PROXY_HOPS` (default 1: Caddy) positions from the right, never the
  client-written leftmost entry or `x-real-ip`; `0` trusts no header and every
  request shares one bucket. The address is parsed and written canonically (a
  malformed one is the shared bucket; IPv4-mapped IPv6 is the IPv4 address),
  and the tiers key on `clientRateLimitKeyFrom`, which masks IPv6 to its /64;
  never add a client-chosen value (a User-Agent, a header) to a key. A count
  that gates work in a store every process shares is RESERVED BEFORE the work
  in one atomic step (a Lua script on Redis and Upstash; the prose checks'
  minute is the example, `prose-check-rate-limit.ts`) — never read the count
  and record afterwards. (The password sign-in's lockout, which first did
  this, went with password sign-in in 7.2.) The proxy's import graph stays free of
  Node-only modules (`tests/guards/proxy-imports-no-node-only-module.test.ts`):
  Upstash is imported from `@upstash/redis/cloudflare`, never the package root.
  Close a Redis client with `closeRedisClient` (`src/lib/redis.ts`), never a bare
  `disconnect()`, which leaves ioredis's 2-second socket timer running. No module-scope `setInterval` (`tests/guards/no-module-scope-timers.test.ts`):
  sweep lazily on a caller's turn. A job payload names rows by id; a new job
  extends `JobPayloadMap`, `JOB_DEFAULTS` and the executor registry. THE QUEUES
  (audit A-67): `queueOf` routes a job by name. The worker process runs three
  BullMQ Workers: the main one on `QUEUE_NAME` for every short job (only it
  refreshes the heartbeat, which so proves the short queue drains), the long one
  on `LONG_JOB_QUEUE_NAME` for `LONG_JOBS` (`source-ingest`, `research-run`,
  `stress-test`; `LONG_JOB_CONCURRENCY` 3) and the nightly one on
  `NIGHTLY_JOB_QUEUE_NAME` for `NIGHTLY_JOBS` (`continuity-check`, `draft-read`;
  `NIGHTLY_JOB_CONCURRENCY` 3, owner decision 7, 2026-12-22); the exporter's
  queue is its own (6.2). The main Worker moves a long or nightly job it finds
  on its queue to that job's own queue (`relocateToOwnQueue`), under the same
  custom id (an id BullMQ numbered itself is not kept: the new queue numbers its
  own), never drops it. A WORKSPACE holds at most `LONG_JOBS_IN_FLIGHT_MAX` (2) long
  jobs in flight, the three kinds and every book counted together (owner
  decision 6, 2026-12-22): each dispatcher (`dispatchIngestion`,
  `dispatchResearchRun`, `startStressTest`) asks `assertLongJobRoom` after its
  own checks and before it writes, charges or audits; it takes the
  `long-jobs:<workspaceId>` advisory lock (after the dispatched thing's own
  lock, before the audit lock) and counts through the SECURITY DEFINER
  `long_jobs_in_flight`, and at the bound refuses 409 `LONG_JOBS_IN_FLIGHT`
  (`max` in the details). A long job that waited in the queue past its own
  stale bound is no longer counted, and its job ends it CLAIM_EXPIRED unrun when
  reached. The bound keeps any ONE workspace from holding every long slot; it is
  not fairness between workspaces (two busy ones can fill the queue, and a
  third's job waiting past its stale bound ends unrun, for its author to start
  again). A new long model job joins `LONG_JOBS`, asks `assertLongJobRoom`, ends
  itself CLAIM_EXPIRED when it waited past its stale bound, and is added, with
  its table and its stale rule, to `long_jobs_in_flight` in a forward migration;
  the help pages state the bound as a number held to the constant
  (`tests/unit/jobs/long-job-bound-help.test.ts`). The SMTP transport has
  explicit deadlines (`SMTP_DEADLINES`). Object
  keys are `workspaces/<workspaceId>/…` (`buildWorkspaceObjectKey`) and are
  checked with `assertWorkspaceKey` before use. A URL handed outside the
  process comes from `publicBaseUrl()` (APP_URL), never the request host.
- **Routes and workspaces.** Every app page lives under `/w/[workspaceSlug]/`
  and every workspace API route under `/api/w/[workspaceSlug]/` (an author may
  belong to more than one workspace later, D4). Build links from
  `APP_ROUTES` (`src/lib/app-routes.ts`), never a literal. `/` and the
  post-sign-in redirect send a signed-in person to the first workspace the
  layout ADMITS (`firstWorkspaceSlug`, which asks the collaborator-plan rule, so
  a collaborator seat past a downgrade is passed over rather than looped on),
  and `/` shows the landing page otherwise; sign-in pages are `/login`, `/signup`, `/signout`, `/no-workspace`,
  and since 7.2 `/unsubscribe` (no password, reset or verification page exists).
  The proxy gates `/w/**` and `/api/w/**` (except the upload routes, where
  `getWorkspaceCtx` alone decides) on the JWT's `memberships`
  claim (capped at 50, `membershipsTruncated` defers to the server) over every
  spelling of the path (`src/lib/auth/workspace-gate.ts`); it is a pre-filter.
  The authority is the DATABASE check in `getWorkspaceCtx` (API) and the
  workspace layout (`getCurrentWorkspace`), which treat a missing workspace and
  a non-member alike (404 / `/no-workspace`). A workspace usecase takes a
  `WorkspaceRequestContext` as its first argument, built only there.
- **Authorization.** A workspace route is
  `withApiErrorHandling(requirePermission('<key>', handler))`; a usecase also
  asks `assertPermission(ctx, '<key>')`. Keys come from `PermissionSet`
  (`src/lib/permissions.ts`: OWNER, EDITOR, READER), never a role name. A denial
  writes AUTHZ_DENIED to the audit trail and returns a generic 403 naming no
  key; if the row cannot be written the request fails 500. Never await
  `denyPermission` / `assertPermission` inside an open `runInWorkspaceContext`:
  the AUTHZ_DENIED row is written in a transaction of its own, which waits for a
  second pooled connection while the first is held. A refusal found inside a
  transaction is thrown out of it as a sentinel and recorded after the rollback
  (`members.ts`' `withLiveAuthority`, `comments.ts`' `NotOwnComment`,
  `interview-answers.ts`' `withSeriesFactRefusal`). Self-service account
  routes (`/api/account/**`) use `getUserCtx` and bind every query to the
  caller: the handler is `withApiErrorHandling(async (req) => { const ctx =
  await getUserCtx(req); … })`, that statement first and exactly. Every
  route-handler file (any `route.*` under an app directory, anything under
  `pages/api`) is in one class (`tests/helpers/api-routes.ts`: a `.ts` route
  under `src/app/api/w/[workspaceSlug]/` or `src/app/api/account/`, or the
  closed `PUBLIC_ROUTES` list with a reason), and exports each handler as
  `export const <METHOD> = …` (a destructured, `let`/`var`, default or
  re-exported handler fails the guard);
  `tests/guards/api-route-authorization.test.ts` checks the shape and
  `tests/integration/api-route-authorization.test.ts` calls every handler
  signed out (401), as a stranger (404) and as a READER (403).
- **Authentication.** SIGN-IN IS SOCIAL ONLY, EVERYWHERE (owner decision
  2026-12-10, D44): Google, Microsoft (next-auth's `azure-ad`, the multi-tenant
  `common` endpoint; its profile is the ID token alone, no Graph call) and
  Apple (its client secret a short-lived JWT minted from the key,
  `apple-client-secret.ts`), each registered only when EVERY one of its
  variables is set (`src/lib/auth/social-providers.ts` is the one reading; the
  page shows only those, and says so when there is none). THERE IS NO PASSWORD
  PATH: no sign-up form, password sign-in, change, forgot or reset route, no
  verification email, no breach check, no lockout; never add one back without
  an owner decision. The `passwordHash` column and the `VerificationToken`
  table are retired (#106 item 7): out of the Prisma client and emptied by
  migration 20261219160000, kept one release for a rollback, dropped by the
  next deploy; never add either back to the schema.
  AN ADDRESS COUNTS ONLY WHEN ITS PROVIDER VOUCHES FOR IT
  (`oauthEmailIsVerified`: Google `email_verified === true`; Microsoft ONLY the
  `xms_edov` claim — the plain `email` on the common endpoint is settable by any
  directory admin; Apple `email_verified`, relay addresses included): an
  unvouched sign-in is REFUSED (`UnvouchedEmailError`, `?error=EmailNotVerified`)
  and never linked or created. `resolveSocialSignIn` (`sign-up.ts`) answers the
  account already linked to the provider identity, else links the identity to
  the account holding the SAME vouched address (the only way two providers are
  one person), else provisions the user, the provider link, the workspace with
  its data key and the OWNER membership in ONE transaction, `emailVerified` set
  — so every account's address is proved and nothing asks "verified?". An
  account from before whose address nobody proved is CLAIMED by the first
  vouched sign-in (every session revoked, the address marked verified,
  ACCOUNT_CLAIMED). THE TEST SIGN-IN (`AUTH_TEST_SIGN_IN=1`, provider id
  `test-sign-in`, D13's rule: `testSignInEnabled`) signs in whoever names an
  address, with no proof: registered outside production, and in production
  only when APP_URL and NEXTAUTH_URL are BOTH loopback (else a start-up
  refusal), with a WARN at every start; it is the suites' and a local
  machine's way in (`tests/e2e/helpers.ts`), asked again in `authorize`, the
  `signIn` callback and the `jwt` callback. Production REFUSES TO START with no
  provider fully configured (and no allowed test sign-in), or with one set in
  part, or with an `APPLE_PRIVATE_KEY` that is not an EC P-256 key
  (`applePrivateKeyProblem`). next-auth reads every provider's options on
  EVERY auth request, so a provider option that is a getter must never throw
  (Apple's `clientSecret` logs and answers `''`): a throw there refuses every
  session of every provider. WHERE A SIGN-IN SENDS THE BROWSER is `sanitizeRedirectPath`
  (`src/lib/auth/redirect-path.ts`, the proxy's and the sign-in page's one rule): a path on this site or `/`, the
  input judged once decoded and the RESOLVED path judged again by the same rules, since the parser collapses dot
  segments (`/.//evil.com` comes back as `//evil.com`, another host; A-1). Every sign-in records a `UserSession`; the `jwt`
  callback verifies it on every pass and THROWS `SessionRevokedError` for a
  revoked, expired or missing row or a bumped `sessionVersion` — never a flag.
  The membership claims are read again on an explicit update (after a restore
  or an accepted invitation: `refreshSessionWorkspaces`, `src/lib/auth/session-refresh.ts`,
  before navigating) and once older than `MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS`
  (5 minutes, `claims-age.ts`, read time `claimsReadAt` on the token) ONLY on
  NextAuth's own route, the one pass that writes the cookie back
  (`claims-refresh.ts`), which `SessionClaimsKeeper` reads once an age while the
  app is open — never a read on every request (#12). APPLE'S CALLBACK IS A
  CROSS-SITE FORM POST (`response_mode=form_post`), which carries no Lax cookie,
  so the auth route answers it with a page that re-posts Apple's allow-listed
  fields from this origin (`apple-form-post-relay.ts`, #106); that same-origin
  POST carries the PKCE verifier and callback URL. EVERY auth cookie stays
  NextAuth's default, SameSite=Lax, for every provider: never add a `cookies`
  override (NextAuth 4 has one cookie table for all providers, so a None cookie
  for Apple is a None cookie for all). The relay sets no `Referrer-Policy` of
  its own: the proxy stamps `SECURITY_HEADERS` over any a route sets, so a
  route's `no-referrer` never reaches the browser. The relayed POST therefore
  carries this origin's `Origin` and `Referer` (the E2E spec asserts the
  `Origin`). THE ORIGIN CHECK (audit A-123, owner decision 2026-12-22):
  SameSite=Lax judges by registrable domain, so every host under the
  deployment's domain is same-site with it, and `withApiErrorHandling` refuses a
  POST, PUT, PATCH or DELETE a browser sent from another origin, before the rate
  budget: 403 `CROSS_ORIGIN_REFUSED` (`src/lib/security/same-origin.ts`) when
  `Sec-Fetch-Site` is present and not `same-origin`, or when it is absent and an
  `Origin` other than the deployment's (`publicBaseUrl`) is present; a request
  with neither header is no browser's cross-origin request and passes. A route
  that must be called from another site opts out with
  `{ crossOrigin: CROSS_ORIGIN_ALLOWED }`, a symbol `src/lib/security/same-origin.ts`
  makes and `src/lib/errors/api.ts` compares by identity, so no string (a parsed
  body, a key built from pieces) turns the check off: the NextAuth route (its
  endpoints carry their own CSRF token), the Stripe webhook and the one-click
  unsubscribe POST, each listed with its reason in
  `tests/guards/cross-origin-exemptions.test.ts`. That guard is a census of the
  modules that can hold the symbol: every module under `src/` whose bundled
  specifiers (`bundledSpecifiers`, resolved with `resolveSpecifier`) reach
  `same-origin.ts`, other than by named imports of its other exports (a
  namespace import, an `export *`, a `require()` or an `import()` counts), and it
  holds each one's uses: a route passes the symbol only as a `crossOrigin`
  value, the wrapper only compares it (or names its type), and nothing
  re-exports it. A new one joins that list. The NextAuth route also reads every
  POST body it hands on to at most `AUTH_POST_BODY_MAX_BYTES` (64 KiB, 413 past
  it; NextAuth bounds none) and answers NextAuth's `_log` beacon 204 unread. An
  unexpected failure in the `signIn` callback is answered
  `/login?error=SignInFailed` and logged by name and code only, never its
  message (a driver's message names the database host). EVERY workspace's slug is NEUTRAL (`NEUTRAL_WORKSPACE_SLUG` in
  `src/lib/workspace/slug-alias.ts`, which the trigger and the migration spell
  alike): `workspace-<6 hex>`, what provisioning makes (`PROVISIONED_SLUG_BASE`),
  or the bare `workspace` that slugify's fallback made before A-118, which keeps
  that slug unrenamed; never derived from the person's name or address: a slug
  is in every path, log line, span and Stripe return address.
  The database holds it for every writer: the trigger `workspace_slug_neutral`
  replaces a name-derived slug (an older release's during a roll or after a
  rollback), and `RETURNING` reports the slug written. A workspace provisioned
  before A-118 was renamed by migration `20261226050000` and keeps its old slug
  as its ALIAS (`WorkspaceSlugAlias`: one a workspace, app_user reads only,
  cascades, never neutral-shaped by CHECK): the session's claim carries it
  (`MembershipClaim.previousSlug`), the edge gate and the read tier admit it
  (`claimedSlugs`; the read tier keys it on the claim's workspace id, so both
  slugs spend that workspace's one budget), and
  `MembershipRepository.findForGate` resolves it (never for a neutral slug), so
  a context carries the new slug, and so does every address built from one but
  the entry redirects'. Those (`/`, `/login`, `/signup`, `/w/<slug>`) address the
  workspace at a slug the request's own cookie admits (`gateAdmittedSlug` in
  `src/lib/auth/workspace-gate.ts`, the gate's own `checkWorkspaceAccess` over
  the claims `currentGateClaims` reads, asked by `addressedSlug` and
  `workspaceHomePath` in `usecases/entry-redirect.ts`): the new slug when the
  claims admit it, else the alias when they admit that (a cookie minted before
  the rename claims only the old slug, and its gate refuses the new one), else,
  and for claims that cannot be read, the new slug. The workspace layout,
  reached at the alias, reads the claims again and moves the page to the same
  place at the new slug (`WorkspaceAddressMoved`) only once the session update
  succeeded and a read at the new slug (the unread-count route) answered OK;
  otherwise it stays at the alias, tries again after `MOVE_RETRY_DELAYS_MS`
  (2 s, then 8 s), and then stays. Never add a writer of the
  alias table; retiring the aliases is a later migration and the owner's call.
- **Row-level security.** Every model with a `workspaceId` (and `Workspace`)
  has FORCE RLS, a `workspace_isolation` policy (USING and WITH CHECK) and
  `superuser_bypass`, in its migration, and is reached only through
  `runInWorkspaceContext` (as `app_user`). Every other model is listed in
  `GLOBAL_MODELS` with a reason. `runWithoutRls` takes a reason from a closed
  list. See `docs/rls-workspace-isolation.md`; both coverage tests compare the
  policies exactly (not by substring) and the live one proves isolation per
  table. `app_user` reads only `id`, `name`, `email` of `User` and writes none
  of it; a new column read in a workspace context is a grant in a migration.
  BOOK SCOPE (issue #111, two deploys): every workspace context carries a REQUIRED `BookScope`
  (`src/lib/db/book-scope.ts`): `BOOKS` of exact ids, or `ALL_BOOKS` with a closed reason, built only by
  `memberContext` / `memberScope` for a membership the DATABASE row says is not a collaborator's, `jobScope`, sign-up's
  provisioning and the workspace restore (`tests/guards/book-scope-construction.test.ts`); `runInWorkspaceContext`
  binds `app.book_scope` and `app.user_id` from it, refusing a malformed scope or id, and an every-book scope for a
  person bound with no user (only `JOB` and provisioning bind none), before anything is bound. `jobScope`'s callers
  are a closed list of job functions no route reaches (the same guard, which follows each one's same-file callers to
  a fixed point, and every export alias and destructured re-export), and a job acting for a requester asks
  `scopeReachesBook` at its claim, refusing an out-of-scope book with its own not-permitted code under the job's
  scope (`tests/integration/job-requester-book-scope.test.ts`).
  `Book`, every scoped table with a `bookId`, every one reached through a REQUIRED parent and `MembershipBookGrant`
  carry a RESTRICTIVE `book_scope` policy over `app_book_scope()`, the scope the DATABASE computes from that claim and
  the acting person (a collaborator's narrowed to its grants, a stranger's to nothing, matched by exact element; only
  a no-person `*` is taken as claimed): a NULL `bookId` passes, except where `NULL_BOOK_PLACED_BY` names the row that
  places it (`StoryFact`: a book library's facts carry no `bookId` and follow their source); a child passes when its parent is visible; unset
  sees no book row. Exactly as `tests/helpers/book-scope.ts` derives it from the schema; a new such table gets it in
  its migration or both coverage tests fail. The row the scope reads is the person's own: RESTRICTIVE
  `book_scope_writer` policies on `WorkspaceMembership` and `WorkspaceInvite` refuse every write (insert, update,
  delete) while the acting person is a collaborator (`app_book_scope_actor()`), so a collaborator's transaction
  cannot promote itself, add an accomplice or forge an invitation's books. A policy that needs a setting the
  previous release does not bind ships after the code that binds it (`docs/deployment.md`, "Releasing").
  A BOUND THAT BELONGS TO THE WORKSPACE is never a count in the caller's transaction, which `book_scope` narrows to a
  collaborator's grants, and never a nested `runWithoutRls` inside a locked transaction (a second pooled connection
  while the first holds the lock): it is a SECURITY DEFINER function that answers one integer for the BOUND workspace
  only, refuses any other, bypasses RLS as its owner, pins `search_path` with `pg_temp` last and is EXECUTE for
  `app_user` alone, called in the caller's transaction under the workspace's lock. Two exist:
  `export_workspace_in_flight` (6.2's workspace bound) and `long_jobs_in_flight` (the long-job bound);
  `docs/rls-workspace-isolation.md`, "A count across every book". Every SECURITY DEFINER function in the database is
  listed, with why it runs as its owner, in `tests/integration/security-definer-functions.test.ts`, which holds each
  to `search_path` exactly `pg_catalog, public, pg_temp`, no PUBLIC EXECUTE, app_user EXECUTE, an owner that bypasses
  RLS, the workspace id first and a refusal of any workspace but the bound one, or none: a new one fails there until
  it is listed.
- **Field encryption.** Author text is encrypted at rest by listing its column
  in `src/lib/security/encrypted-fields.ts` (since Phase 1.1: the bible's
  logline, summary, field value, relation note, version snapshot and change
  summary), never by calling the primitives: inside a workspace context a
  manifest field is a `v2:` envelope under the workspace's data key (`createWorkspaceWithDek` makes one
  per workspace, wrapped under `DATA_ENCRYPTION_KEY`). A field is encrypted only
  on the model that lists it (nested writes and includes resolve their model
  from the DMMF); every value is sealed, with no "already an envelope" skip;
  `runInWorkspaceContext` resolves the key before opening its transaction.
  The extension seals strings only, so a JSON document (the version
  snapshot) is serialised to a string column first and sealed whole.
  Production refuses to
  start without `DATA_ENCRYPTION_KEY` and `AUTH_SECRET`; the web tier and the
  worker run an encrypt → decrypt sentinel at boot.
- **Audit trail.** Write through `logEvent(ctx, …)` (pass `{ db }` to commit
  with the change). Rows are hash-chained per workspace and append-only (a
  trigger refuses UPDATE, DELETE and TRUNCATE for every role); details carry
  ids, counts and codes, never author text or an email. Sign-in events are
  appended to each of the user's workspaces (`recordUserAuthEvent`). The ONE
  delete admitted is the workspace purge's (D36 addendum A, below), and no row
  is accepted for a workspace that no longer exists.
- **Last OWNER.** A workspace always keeps an OWNER: the usecase refuses
  (`members.ts`, under `pg_advisory_xact_lock(hashtext('workspace-owner:' ||
  workspaceId))`) and so does the database, whoever writes
  (`workspace_membership_last_owner_guard`, P0001, the same lock key; a
  workspace's own cascade delete passes). Keep the trigger function VOLATILE;
  under REPEATABLE READ / SERIALIZABLE it counts with `FOR UPDATE` (a race is
  40001), under READ COMMITTED with a plain count after the lock.
  Deleting the last OWNER's user account is refused until the workspace is
  dealt with.
- **The book bible (Phase 1.1).** A book's bible is `BibleElement`s of a
  CLOSED set of kinds (`BibleElementKind`, mirrored client-safe in
  `src/lib/bible/kinds.ts`; their order decides which template declares a
  relation). Each kind's fields and relation types are a JSON template in
  `src/lib/bible/templates/<kind>.json`, parsed with `templateSchema` when the
  registry loads (`getTemplate`, `getFieldDef`, `getRelationType`); labels
  are original, neutral craft words, never a published framework's
  (`tests/unit/framework-names.test.ts` scans them with the product's other wording, 6.H-a). A field is stored
  only when it has a value (`null`, blank or all-markup clears it), JSON-encoded
  by type, after `normaliseFieldValue` has checked it against the template
  (choice from the options, scale 1..5, list of strings) and sanitised it.
  An element's kind is fixed; a CUSTOM element carries a `customLabel` and no
  other kind may (CHECK). Slugs are unique per book; a derived slug is the
  first free candidate asked by the candidates themselves (`slugCandidates`,
  never a `startsWith` on the base, which misses a shortened stem), and a
  create that loses a race for it is retried with the next suffix, while a
  supplied slug that is taken is a 409. A relation is stored
  ONCE, from the element whose kind declares the type (or the built-in
  `related_to`), and read from both ends with the inverse label; cross-book
  and self relations are refused, and the composite `(bookId, elementId)` keys
  refuse them in the database too. A SYMMETRIC type (label = inverse label)
  is one fact from either end: the row carries `symmetric`, and the partial
  unique index `BibleRelation_symmetric_pair_key` over the unordered pair
  (migration only; Prisma cannot spell it, so never add a `@@unique` for it)
  refuses the reverse under concurrency, answered 409 RELATION_EXISTS. A
  read-then-write check in a usecase is the friendly answer, never the
  guarantee: what must hold under concurrency is a constraint, and the
  usecase maps its violation. **Every save of an element or its fields
  writes exactly one `BibleEntryVersion` in the same transaction**
  (`bible-common.ts`: `BibleElementRepository.lock` — a per-element advisory
  lock — then the change, then `recordVersion`); a save that changes nothing
  writes none. A restore applies an old snapshot as a NEW version. The
  version table is append-only by trigger (P0001 `BIBLE_VERSION_APPEND_ONLY`):
  only its book's cascade deletes a version, and only an author's deletion
  clears `authorId`; an element's own deletion leaves its history with the
  book. Permissions are `bible.view` (all), `bible.edit` (OWNER, EDITOR) and
  `books.delete` (OWNER: delete, list deleted, restore; Phase 1.H).
- **The bible UI (Phase 1.2).** A bible page is a server component that
  reads through the usecases (`getWorkspacePageCtx`, `orNotFound` for a 404)
  and hands plain data to one client component in `src/components/bible/`;
  what the viewer may do is `canEdit = ctx.permissions.bible.edit`, passed
  down, never a role read in the browser, and a reader gets values as text,
  not disabled controls. Templates reach the client through
  `src/lib/bible/ui-model.ts`, never by importing the registry into a client
  component. The client calls the 1.1 routes through
  `src/lib/bible/api-client.ts` (types only from the usecases), and words a
  refusal from its `details.reason` (`bible.errors`), never the server's
  message. Completeness is `completeness()`: no entries is "not started", a
  template with no fields "not assessed", and only a measured value draws a
  bar. Edits save through `useElementAutosave`: debounced, one request at a
  time, a failed batch requeued beneath newer edits; a save's answer never
  overwrites an input. Deleting an element or removing a relation goes
  through `useToastWithUndo`.
- **The vector store (subphase 2.0).** Every vector goes through
  `getVectorRepository()` (`src/app-layer/repositories/vector.repository.ts`);
  nothing else under `src/` or `scripts/` loads a backend, names the `VectorEmbedding`
  table or reaches its delegate (`local/vector-store-single-seam`). Methods
  take the usecase's `runInWorkspaceContext` transaction and the workspace id,
  and the pgvector backend refuses any other transaction
  (`NOT_IN_WORKSPACE_CONTEXT`). A record is a key (`sourceModel`, `sourceId`,
  `chunkIndex`, `embeddingRevision`), a `bookId` (or `null`, stated), a
  `contentHash` from `vectorContentHash` (keyed HMAC, never a plain digest of
  author text) and the vector — any other member is refused
  (`UNKNOWN_RECORD_FIELD`); text stays encrypted in its source row and a
  search returns references and scores. The revision is the provider's
  (`embeddingRevisionOf`: model, dimensions, prefixes); two revisions are never
  compared. A source row's vectors are deleted with it: `deleteSource` in the
  same transaction, and the source table's migration attaches
  `vector_embedding_delete_with_source('<Model>')`; a book's and a workspace's
  vectors go by cascade. A source model is one of `VECTOR_SOURCE_MODELS` (#32
  item 3: Question, SourceChunk, BibleElement, StoryFact, Answer), each a table
  with both the delete-with-source trigger and the require-source guard
  (`tests/guards/vector-source-registry.test.ts` REPLAYS the migrations in
  order: a later DROP TRIGGER, DROP TABLE, rename of its table, DISABLE TRIGGER or
  DROP FUNCTION takes a trigger away, and a vector trigger changed in SQL the replay
  cannot read (a DO block, dynamic SQL) fails it, so write such a change as a
  plain statement; `tests/integration/vector-store.test.ts` holds the same live,
  from `pg_trigger` and a VECTOR_SOURCE_MISSING per registered model); any
  other name is refused `UNREGISTERED_SOURCE_MODEL` by every method, and only a
  test widens the list (`createVectorRepository`'s `sourceModels`, held over
  every non-test script, `scripts/` included; the store's
  own tests use `fixtureVectorRepository`). A new source table joins the
  registry in the change that attaches its two triggers. A REBUILD NAMES ITS
  SOURCE MODELS (`rebuildRevision(…, { sourceModels, allowEmpty? })`, required,
  each registered): every model files its vectors under the provider's one
  revision, so a rebuild judges and deletes only rows of the models it names,
  and a record of another model is refused `SOURCE_MODEL_OUTSIDE_REBUILD`
  (`rebuildQuestionEmbeddings` names Question). A rebuild's source is a FACTORY
  (`RebuildSource`, #32 item 4) the rebuild calls only after its start point, returning an async iterable
  that reads the source rows as it goes (an array is not one). A rebuild of an empty source is refused unless
  `allowEmpty` (rule 6), and even then erases only the named models' rows. Search is exact (no HNSW index until the production
  model is chosen; see `vector-search-params.ts`). `similarityToAnchors` is the one other scored reading: each named row's highest
  cosine to some others, in one bounded statement, scores only (none when no anchor holds one), and exactly the ids that hold no vector (`missing`). The migration's `CREATE
  EXTENSION vector` needs a superuser: the image's `POSTGRES_USER` in the dev
  stack and CI, an operator once in production (the migration's header).
  Embeddings come from `getEmbeddingProvider()`: the stub unless
  `EMBEDDING_PROVIDER=tei`; production refuses the stub, and TEI's URL must
  resolve only inside the deployment (no external embedding route exists:
  adding one is an owner decision). Every Postgres the repository runs is
  `deploy/postgres/Dockerfile`; CI builds it, never pulls it
  (`tests/unit/postgres-image.test.ts`).
- **Bible import and export (Phase 1.3).** The Markdown bundle
  (`bundle-format.ts`, format version 1: `manifest.json`, `book.md`,
  `<kind>/_index.md`, `<kind>/<slug>.md`) carries its data in YAML
  frontmatter; the Markdown body is generated for reading and never imported.
  Rich text stays the stored HTML. Export is a function of the bible alone
  (no time, no id, fixed zip dates), so export → import into an empty book
  (with `?bookDetails=apply`) → export gives back every file the import reads
  byte for byte, and the whole zip when it carries no material or bio (6.H-a's
  export-only `materials/` are drafted from answers, never imported); keep it so. An
  import is bounded (`readBoundedBytes`, 20 MiB), virus-scanned (`scanBuffer`:
  INFECTED always refused, an unavailable scan refused in `strict`), unzipped
  by `readZip` (never another unzipper: it bounds count, sizes, ratio and
  names before inflating and stops a lying entry at its claim), parsed with
  aliases and tags refused, and validated and sanitised through the 1.1 paths;
  an unknown kind, field, option or relation type is refused by name. A bundle
  is ONE transaction: every problem is answered at once (`BUNDLE_REFUSED`,
  `problems: [{ path, reason, key? }]`) and nothing is written. Elements are
  matched by slug and saved through the versioned save with source `IMPORT`,
  so a repeat import writes nothing; the file is the element's whole state
  over the template keys its writer knew (the manifest's `templateFields`);
  nothing is deleted. Duplicate YAML keys are found by a set per mapping, never
  the library's quadratic `uniqueKeys`; the parse yields to the event loop
  after every file, and the bounds are 2 MiB a file and 24 MiB a bundle,
  inflated (Phase 1.H); `readZip` refuses a local header that disagrees with
  the central directory; `book.md` is read only when its details are applied.
  Export refuses (`EXPORT_TOO_LARGE`) a bundle `readZip`
  would refuse under the import's limits, so every export imports back. AN EXPORT
  IS BOUNDED BEFORE IT IS BUILT (audit A-58, A-115): it first sums the book's
  stored bible bytes in SQL (`storedBytesOfBook`) and refuses `EXPORT_TOO_LARGE`
  past `BIBLE_EXPORT_MAX_STORED_BYTES` (the bundle's 24 MiB inflated total)
  before one value is decrypted; the bundle is then built file by file
  (`bundleBuildSteps`; the relation lines, and an element file of more than
  `BUNDLE_RELATIONS_PER_STEP` relations, in slices with pauses, byte-identical to
  a whole build), each file charged to the zip reader's bounds as it is built and
  refused at the slice that passes one, then zipped by `writeZipPaced` (the bytes
  `writeZip` writes). Group relations by pushing onto a list, never by copying
  it. An element file may declare up to `BUNDLE_MAX_RELATIONS` relations, counted
  across the bundle (`TOO_MANY_RELATIONS`). THE PDF lays out at most
  `BIBLE_PDF_MAX_LAID_OUT_CHARS` (4,000,000) characters and `BIBLE_PDF_MAX_PAGES`
  (1,000) pages, counted on PDFKit's `pageAdded` (its heap follows pages, not
  characters), and reads at most `BIBLE_PDF_MAX_STORED_BYTES` of stored bible,
  on the web and in the exporter's `BIBLE_PDF` kind (`BIBLE_TOO_LARGE`), rebuilds
  included; `laidOutAtLeast` counts the pages its lines need before the layout,
  so a bible of short lines is refused (`what: 'pages'`) before the document
  opens; the layout gives the event loop back every `BIBLE_PDF_YIELD_CHARS`.
  EVERY BIBLE DOWNLOAD takes one of the process's `export` stream slots first,
  before any query (429 `STREAM_CAPACITY` with `Retry-After`), and a LARGE bible
  (stored bytes over `BIBLE_BUILD_UNGATED_MAX_STORED_BYTES`, relations over
  `BIBLE_BUILD_UNGATED_MAX_RELATIONS`, or a PDF past `BIBLE_PDF_UNGATED_MAX_PAGES`
  pages, measured before anything is decrypted and again in the read) also takes
  the process's ONE bible build (`src/lib/bible/build-gate.ts`): a download that
  finds it taken is refused 429 `STREAM_CAPACITY` (bound
  `BIBLE_BUILDS_AT_CAPACITY`), the full workspace export WAITS its turn, and a
  build found large part-way is built again under the gate; a small bible is
  built under its export slot alone. `BIBLE_EXPORTED` is written once the file is
  built, so a refused export records nothing. A
  concept note is a RESEARCH element's `notes` (an owner-approved field), and
  ALWAYS makes a new element: a derived slug that is taken goes to the next
  free one (`freeSlug`, `my-idea-2`), so the same note twice is two elements;
  a supplied slug that is taken is a 409 `SLUG_TAKEN`; only the bundle is
  idempotent per slug (#27 item 3). Uploads are never stored as
  files. A new refusal code goes in `IMPORT_REASONS` and
  `bible.transfer.reasons` (`tests/unit/bible/import-reasons.test.ts`).
  THE PDF FONT (#24) is Noto Sans 2.015 regular and bold (OFL, `fonts/noto-sans/`
  with `OFL.txt`, credited in NOTICE, sha256 pinned by
  `tests/unit/pdf/pdf-fonts.test.ts`), embedded as a subset; no standard font
  is loaded (`createPdfDocument` passes `font: ''` and registers `PDF_FONT`).
  Draw text only through `drawableText` (`src/lib/pdf/fonts.ts`): what the
  font covers (Latin, Latin Extended, Greek, Cyrillic) is drawn as itself;
  each other user-perceived character (CJK, emoji) is one `�`, never a box or
  nothing. The files are read from `<cwd>/fonts/noto-sans`, which the image's
  runner stage COPYs into `/app`; `pdfkit` and `fontkit` are server external
  packages. `breakLongRuns` cuts long runs between grapheme clusters.
  `tests/helpers/pdf-text.ts` reads text back through each font's ToUnicode
  map.
- **Model calls (Phase 2.1).** A feature calls a model only through
  `callStructured(ctx, { template, data, schema, bookId, signal })`
  (`src/app-layer/usecases/model-calls.ts`), from its own usecase after its own
  permission check, with a template from `definePrompt` (static `system` and
  `task`, a version, a tier — `fast` / `balanced` / `deep`, never a model id).
  Author text goes ONLY in `data` blocks, which `fenceData` wraps in
  nonce-tagged fences after neutralising any spelling of the tag; never put
  author text in a template, a system prompt or an output schema (the API
  caches schemas outside zero retention). A data block has NO length cap of its
  own (owner decision 2, 2026-12-22): the guard's matchers are linear (2.H) and
  every feature bounds what it sends. Every exit records one `AiCallLog`
  row (numbers and names, never text; append-only) and settles its cost; the
  workspace's monthly ceiling (`AI_MONTHLY_CEILING_USD_DEFAULT`, $50, D10) is
  checked against the call's worst case BEFORE it is sent, under a
  per-workspace advisory lock plus a reservation row; `AI_DISABLED=1` refuses
  everything. Only `src/lib/ai/providers/anthropic.ts` loads the SDK or names the
  provider's host (`model-provider-host-single-seam`, over `PROVIDER_SEAMS`; 10.4), and its middleware
  sends Messages calls only, by allowlist: body members
  (`PERMITTED_BODY_MEMBERS`), `output_config` members and content block types
  (`PERMITTED_CONTENT_BLOCK_TYPES`: no `url` or `file` sources) are each a
  reviewed line; a new server tool type is added to
  `PERMITTED_SERVER_TOOL_TYPES` and nowhere else (since 2.6 exactly `web_search_20260209` and `web_fetch_20260209`, each with `allowed_callers: ["direct"]`, its own name and `max_uses` 1..50, and their blocks only in assistant turns). An output
  schema the structured-output feature cannot take (a record, recursion, a
  non-object root, past the optional / union limits) is refused when the
  request is built. Calling a model is NOT a permission of its own: it runs
  under the calling feature's key, checked by its usecase first (`bible.edit`
  for an interview; issue #30, item 1). Production REQUIRES
  `ANTHROPIC_API_KEY` unless `AI_DISABLED=1`, and a key requires a declared
  retention mode, `AI_RETENTION_MODE` (D5, amended 2026-11-19): `zdr` (an
  organization arrangement with Anthropic, not a request option; 2.1's
  `ANTHROPIC_ZDR_CONFIRMED=1` still reads as it) or `standard-beta` (standard
  retention, the closed beta only: `[startup] WARN` at every start of the web
  tier and the worker, `aiConfigWarnings`); never a default, and `zdr` is the
  Phase 7 launch gate. `aiUnavailableReason` (`src/lib/ai/config.ts`) is the
  one reading of "no call can be made" (kill switch, no key, ambient headers,
  no mode in production): `clientForRun` refuses by it and a feature asks it
  BEFORE writing (`modelUnavailableReason`, 503 `AI_UNAVAILABLE` naming the
  reason). A template may carry its per-call cost budget
  (`costBudgetMicroUsd`, rule 9; logged `overBudget`, not a gate in 2.1 — a
  feature may enforce it before the call, as bible fact extraction does). A failed
  call's tokens and cost are on its error (`AiCallError.tokensUsed`,
  `.costMicroUsd`), a successful one's on the
  result (`tokensUsed`, `costMicroUsd`). Tests hand the SDK
  `tests/helpers/fake-anthropic.ts` as its fetch (scripted, `respond` and
  `repeat` turns); no test reaches a provider.
- **Hardening the bible (Phase 1.H).** CONCURRENT EDITS: every element
  change, fields save and restore MUST name `baseVersion` (an omitted one is a
  400, so no request skips the check); under the element's
  lock a newer version refuses it 409 `VERSION_CONFLICT` with
  `currentVersion`, writing nothing (`assertBaseVersion`). The imports save
  over whatever stands (a file is its element's whole state), but compare
  with the element read UNDER its lock, never the row looked up before it. The UI
  (`useElementAutosave`) holds a refused batch and sends nothing more
  until the author reloads or keeps their edits; never retry a save over a
  newer version unasked, and re-base after a restore or reload
  (`setBaseVersion`). Held edits are never sent on the way out: an in-app link
  asks first, and any other navigation keeps them in memory for the tab until
  the element's page is opened again. DELETING A BOOK is soft and `books.delete` (OWNER):
  `deletedAt` hides it from every list and route (`BookRepository.find` and
  `BibleElementRepository.find` read live books only; a usecase reaches a
  book's rows through `requireBook`/`requireElement`), the OWNER restores it
  for `BOOK_RESTORE_DAYS` (30), and only the daily `book-purge` job deletes
  it — the trigger `book_delete_only_when_purge_due` refuses any earlier
  delete for every role except the workspace's cascade (comparing `deletedAt`,
  UTC without a zone, with `now() AT TIME ZONE 'UTC'`, never the session's
  zone). LISTS are bounded and
  honest: every `findMany` has a `take` (`find-many-bounded` guard); a capped
  read asks one more and says it was cut (`truncated`, `relationsTruncated`,
  `nextCursor`). THE BOUNDED READ is one rule: ask for one past the cap; order it
  by something that says which rows a cut drops, with a tie-break that is unique;
  name the reason when it cuts, and never call a cut read complete; and check the
  order in the SQL Prisma sends, not in the source. The board reads counts and filled fields by aggregate and the
  first 25 entries a kind in one query (the filled fields per element through
  a `LATERAL … OFFSET 0` index probe: as a plain join, a book the planner's
  statistics did not know yet got a quadratic nested loop); the element list is a keyset page by
  name (`listElements`: `kind`/`kinds`, `q`, `after`), whose cursor is SEALED
  (`src/lib/bible/page-cursor.ts`: AES-256-GCM under a workspace subkey, the book
  as associated data, `CURSOR_INVALID` otherwise), because it carries the last
  row's name; a name search reaches it only from the BODY of
  `POST …/elements/page` (read tier), which every picker uses, and the list's GET
  refuses `q` (400 `QUERY_IN_URL`): an element's name is author text and a URL is
  not private. List rows carry no encrypted column. Every model a list
  query reads has its index curated in `schema-index-coverage` (workspace-led
  indexes, indexed foreign keys). A page's reads live in `bible-pages.ts`, and
  the load test (`bible-load.test.ts`) holds them to 300 ms at p95.
  EXPORT downloads go through `bibleDownload` (a refusal is shown, never saved).
- **The question engine (Phase 2.2).** An interview asks, each round, the
  whole FRONTIER (`computeFrontier`): every open field whose `dependsOn` is
  satisfied, within the depth dial, after the already-answered checks remove
  what the book holds — the bible's stored values always first (rule 5), then
  any pluggable `AlreadyAnsweredCheck` (a concept seed, a 4.1 fact). An
  ANSWERED answer of THIS session satisfies its fields; SKIPPED / DECIDE_LATER
  touch them (not asked again, dependants wait); earlier sessions' answers do
  not count. Core fields lead the frontier, optional ones follow. The model
  only WORDS questions, behind `QuestionGenerator`; code validates every
  candidate (`validateCandidate`: targets, kind by detail, options, text,
  challenge quote; a bad recommendation is stripped, never fatal; a SCALE
  anchor that sanitises to nothing is `SCALE_LABEL_EMPTY`, dropped
  MALFORMED_OPTIONS for the pack fallback; the round's `metrics.optionsProblems`
  names the rule from the form validation judged, `judgedOptionsProblem`),
  deduplicates (`dedupe`: lexical signals, a keyed `dedupeKey`, and the 2.0
  vector store's neighbours, and the book's index asked for the round's own
  candidates; a question about another element is never a repeat), asks each
  field once a round (so a round never passes its cap), fills gaps from the
  craft pack's examples, orders and numbers.
  `produceRound` is that whole step, run by the usecase AND the coverage
  evaluation. The model call is OUTSIDE every transaction: claim the round
  (GENERATING, under the session's advisory lock), generate, persist — and
  persist re-reads the book, dropping a question whose field was filled or
  whose element was deleted meanwhile (rule 5). A call returns
  `{ output, tokensUsed }`, and the tokens are charged to the session's
  budget whatever becomes of the round. Every
  stop records a reason (`InterviewStopReason`; FRONTIER_EMPTY vs
  NOTHING_AT_DEPTH vs ROUND_BUDGET, and `stopDetail` in ids, keys and 2.1
  error codes), in ONE precedence (`decideStop`, `src/lib/interview/stop.ts`:
  the frontier first — a session with nothing left to ask FINISHES even with
  the kill switch on — then the kill switch and the ceiling, which pause only
  a session that would need the model, then the token and round budgets); a
  session that asked nothing is NOT_ASSESSED, and a scope with no element is
  refused (`SCOPE_EMPTY`). THE MODEL STEP is wired in
  `src/lib/interview/model-seam.ts` and nowhere else:
  `defaultQuestionGenerator(ctx)` calls 2.1's `callStructured(ctx, …)` with
  the request `buildGenerationRequest` makes — a `definePrompt` template
  (`QUESTION_PROMPT`: version, tier `balanced`, output and cost budgets; its
  system prompt the engine's instructions plus the round's product guidance,
  dials and packs, never author text) and the author text as labelled data
  blocks (`element.N`, `targets.N`, …; 2.1 fences and guard-scans them) — and
  returns the call's real `tokensUsed`. Each 2.1 outcome maps to a named
  call failure (GUARD, TIMEOUT, ABORTED, PROVIDER, INVALID_OUTPUT: that
  persona's fields go to the pack fallback; a round left empty pauses
  GUARD_REFUSED / PROVIDER_FAILURE / NO_ACCEPTABLE_QUESTION) or a
  `GenerationStop` (KILLED → KILL_SWITCH, CEILING → WORKSPACE_CEILING: the
  round is abandoned, its tokens charged, the session paused); the table is
  the seam's header. A request that would generate first asks
  `unavailableReason()` and refuses 503 `AI_UNAVAILABLE` naming 2.1's reason
  (no key: CREDENTIAL_NOT_CONFIGURED) before writing; `modelBudgetSignals`
  reads the kill switch and the month's spend before a claim. Nothing fakes
  model output, and nothing answers 500 for a model condition. The output
  schema (`GeneratedQuestionsSchema`) is code within 2.1's structured-output
  limits (`tests/unit/interview/model-seam.test.ts`). `bible.edit` runs an
  interview, `bible.view` reads one. Answers are append-only (a re-answer is
  the next revision, while the round is open, at most `ANSWER_REVISIONS_MAX`;
  a session's bounded reads must hold every question and revision it can
  have, `session-bounds.test.ts`). Question and answer text are
  in the encrypted manifest; a question passes `sanitiseQuestionForStorage`
  before it is judged and again as it is written. `Question` is the vector
  store's first source table: its vectors go with it, and
  `vector_embedding_require_source` refuses (or, in a rebuild, skips) a vector
  whose question is gone or being deleted, taking its lock SKIP LOCKED so a
  vector write never waits on (and so never deadlocks with) a delete (issue
  #23 item 1). Packs (`src/lib/interview/packs/`, original content) are
  validated with Zod at load and read from disk at `process.cwd()` (the
  Dockerfile copies the directory); a production server loads them at boot
  and exits 1 when they do not.
- **Dials and packs (Phase 2.3; D11).** A session's dials are resolved ONCE,
  at start, per dial: its request, then `BookInterviewDefaults`, then
  `WorkspaceInterviewDefaults`, then `CODE_DEFAULT_DIALS` (`resolveDials`; a
  NULL column passes the dial on; `personaKeys: []` is a setting). Defaults are
  read under `bible.view` and replaced whole (PUT) under `bible.edit`. A DIAL
  CHANGES PROMPTS AND BUDGETS ONLY (`dialEffects` is the list): no module on
  the bible's write path (anything importing `writeFieldValues` /
  `recordVersion`) may import a dial or pack module, even for types
  (`tests/guards/dials-stay-off-the-bible-write-path.test.ts`). Up to three
  personas (CHECK, distinct): each words its round-robin share in its own
  call with its own pack, its questions tagged (`personaKey`, `personaName`);
  before a round is claimed the month must take one least-cost call per
  persona (`modelBudgetSignals(…, calls)`), never a round it cannot finish;
  every call's prompt version is `question-generation.<v>+packs.<12 hex>` over
  its packs' hashes, and `metrics.calls` names them. A pack MOUNTS only when
  every file of it (PACK.md, evals.json, a persona's situations.json) passes
  the load-time scan (`pack-text-scan.ts`) and its
  `evaluation-record.json` passes when REPLAYED through `produceRound` and
  graded against its `evals.json` (`pack-evaluation.ts`; a behaviour the engine CAUGHT — a dropped candidate, a stripped
  recommendation — is reported, never failing, D11 as amended 2026-12-17; at most ONE case a pack may
  miss, `PACK_CASES_ALLOWED_TO_MISS`, owner decision 2026-12-18; scale labels on a kind that is not
  SCALE are dropped, the question kept; tied to the pack's
  content hash, the set's hash and `QUESTION_PROMPT_VERSION`; its `generator`
  claim is checked, not believed: a structural record must be exactly what the
  structural generator reproduces, and a model record holding the structural
  generator's output is refused `STRUCTURAL_OUTPUT_AS_MODEL`); PRODUCTION
  accepts only a real model's record, development and test a structural one
  too, with no override (D11, `pack-records-config.ts`) but one: the
  loopback-only model stub (D13, `loopbackStubMode`), asked in
  `packRecordModeOf` and nowhere else; the start-up check refuses a
  structural mode beside a real host. A refused pack is 503
  `PACKS_NOT_MOUNTABLE` naming each pack, nothing written, and production
  logs `[startup] WARN` with the counts. A session pins its packs at start
  (`packPins`, write-once by trigger) — each kind's craft pack (every kind for
  a BOOK session) and each persona's — and every round compares them first
  (`pinMismatch`): a changed or unpinned pack pauses it `PACK_CHANGED` (a
  2.2 session, NULL pins, is never pinned later and stays paused). After
  editing a pack, its `evals.json`, `situations.json` or the question prompt,
  re-run `npm run packs:evaluate`; real-model records come from the Evals
  workflow and land by a reviewed pull request (the 2.3 note, "Evals").
- **The interview experience (Phase 2.4).** Starting an interview and each
  next round STREAM (`…/interviews/stream`, `…/:sessionId/rounds/stream`,
  `interviewStreamResponse`): a refusal before the work is under way is the
  ordinary JSON error; after it, events (`src/lib/interview/stream-events.ts`)
  end with `committed` or `refusal` (a code) and then `done`. The round is
  still persisted in ONE transaction after generation: `draft` events are
  validated candidates, shown read-only, and only the `committed` round's
  questions are answerable. Closing the stream aborts the signal the usecase
  hands the model call; the round is abandoned (FAILED, tokens charged, no
  question written) and the session stays resumable. `produceRound`'s
  observer is told, never asked (a throw is swallowed). `/interviews/new` starts
  an interview on mount only when it was reached from this site
  (`Sec-Fetch-Site: same-origin`); opened from anywhere else (an email, a
  bookmark, another site) it shows a Start button (audit A-82). "Ask me this
  differently" is its own prompt (`REPHRASE_PROMPT`, fast tier); the old
  wording travels as a data block; the rephrase replaces the question
  (`replacesQuestionId`, the original `supersededAt`, one transaction), only
  one of the pair is answerable (409 QUESTION_SUPERSEDED), and a round holds at
  most `REPHRASES_PER_ROUND_MAX` (counted again under the lock before the
  write). A rephrase is held to a round's rules: never a field the book now
  answers (409 ANSWERED_IN_BIBLE), read as a round's persist reads it (the
  stored value and the already-answered checks: a confirmed source fact, a live
  bible fact), at the first check and again at persist; the round's own
  repetition probe (`sessionRepeatProbe`, which names a scene by its scene and
  the BETWEEN slot's beat by its anchor and session); only the session's pinned, mountable packs
  (`pinMismatch`), its version naming them (`packsVersionOf`), and the round's
  disclosure check (`disclosesCandidate` over `REPHRASE_PROMPT`'s static text:
  a replacement that recites it, or the fence's tag, is dropped
  DISCLOSES_INSTRUCTIONS; the pack's example then stands in only for a FRONTIER
  question on one field, otherwise 409 NO_REPHRASE and the original stands; the
  injection corpus's `REPHRASE` surface). Never change `QUESTION_PROMPT`'s text or
  version for UI work (2.3's evaluation records pin it). The setup sheet reads
  and sends the dials ONLY through `src/lib/interview/setup.ts`. A card saves
  each answer as it is given (a pick at once; text on save, Ctrl/⌘+Enter, or
  leaving the box), one request at a time, keeping the answer on failure;
  finishing a round and stopping first `flush()` every card and wait for its
  saves (a close or a stop never overtakes an answer), and a failed save holds
  them;
  digits are bound `within` the card. Stop reasons and refusals are worded from
  their codes (`src/components/interview/messages.ts`; the stop table is keyed
  on `StopReason`, so a new reason fails `tsc` until worded); client code never
  spells a server variable's name. `AI_MODEL_STUB=1` (`src/lib/ai/model-stub.ts`)
  is `clientForRun`'s fetch seam taken by configuration, for a local test
  server: production refuses it unless `APP_URL` and `NEXTAUTH_URL` are both
  loopback, and anywhere beside `ANTHROPIC_API_KEY` (D13; a WARN at every
  start). In that mode only, structural pack records mount too. The interview E2E runs
  against the second E2E server (`test.use({ baseURL: STUB_BASE_URL })`).
- **Enrichment (Phase 2.5; rules 1 and 2).** When a round CLOSES (the close
  and stop routes call `closeRoundAndReconcile` / `stopInterviewAndReconcile`)
  its reconcile run makes ONE model call (`RECONCILE_PROMPT`, balanced tier,
  version and cost budget on the template) under 2.2's claim pattern: claim
  the `ReconcileRun` under the session lock, call outside every transaction,
  persist under the lock again. Every 2.1 outcome is a named run outcome
  (`RECONCILE_OUTCOMES`, the table in `src/lib/enrichment/model-seam.ts`); a
  failed or refused run proposes nothing and is re-runnable (POST
  `…/rounds/:n/reconcile`), and never undoes the close; a closed round with NO
  run at all (its automatic run could not be claimed) reads as NOT_RUN on the
  review page, offered a retry, derived on read. A round of pair questions alone
  is reconciled: `reconcileWillCall` counts an ANSWERED pair answer while both its
  elements stand, since it may become a NEW_RELATION between them. Code validates every
  proposal (`validate.ts`, the order in its header): in the round's scope, the
  op fits the stored value (ADD empty, UPDATE / REMOVE filled), cites only
  this run's ANSWERED answers, a value `normaliseFieldValue` accepts, no copied
  instruction (markup or a script scheme, an unvouched URL, the guard's
  injection hit, an answer cited by id in the text), and every sentence grounded
  in the cited answers (`groundSentence`, 70 %; for UPDATE also the stored
  value). Refused, never softened; NO_CHANGE and refusals are counts on the run,
  never rows. THE SHARED GROUNDING TEST (D104): `groundSentence` and
  `polarityKept` fold an irregular verb's past or participle to its verb on both
  sides (`foldIrregular`, `src/lib/interview/irregular-verbs.ts`, an original
  table whose header names each form left out and why), so "shakes" is grounded
  in "shook" and a dropped "never" before "told" is still seen; `contentTokens`,
  `stem`, `words`, `normaliseText`, `polarisedTokens` and every stored key built
  from them (dedupe, claim and draft claim keys, the continuity rules'
  propositions) never fold (`tests/guards/irregular-verb-fold-reach.test.ts`,
  which allows three readers: `groundSentence`, negation's folded clauses and
  the pattern reading's `anchored`, D106). NEVER WORSE THAN BEFORE (D108):
  `polarityKept` is the AND of the best-match rule read unfolded (the check as it
  was at 7b001929, frozen for the tests in `tests/unit/text/polarity-before-fold.ts`),
  the same rule read folded, and, for a sentence grounded ONLY through the fold
  (`groundedOnlyThroughFold`, refused UNGROUNDED before it) alone, the STRICT
  HOLD: a PER-WORD rule (a word met through the fold flipped against every source
  clause holding it) and a SENTENCE rule (a word held only by source sentences of
  the other polarity, each read whole). So any flip the old check caught stays
  caught, a sentence grounded without the fold is never refused by the strict
  hold, a flip in a source clause that loses the best-match contest passes as it
  did, and a faithful sentence only the fold grounds may be refused, as it was
  (ungrounded) before. Where a validator asks grounding and no polarity check (an
  interview recommendation on stored values and answers, a bible fact's thread
  title), `polarityFlippedByFold` (D105) asks the whole of `polarityKept` of a
  sentence grounded only through the fold, and of any other only the folded best
  match judged on the words met through the fold; a regular verb's flip there is
  answered as before. ONE FLIP THE FOLD LETS THROUGH IS ACCEPTED (D108): in a
  sentence grounded only through the fold, a flip in one source sentence while
  every word is held on the sentence's side by another and the clause contest
  ties or agrees ("Kiri takes the boat." on "Kiri took the oar to the boat."
  beside "Kiri never took the boat."; `negation.ts`'s header; held by
  `tests/unit/text/polarity-never-worse.test.ts`). Every record
  whose grader reaches grounding is graded through it, so an edit to grounding bumps
  `GROUNDING_RULES_VERSION` (its test pins the files' hash) and runs
  `npm run records:regrade` over every record, at the commit before and with it,
  the pull request naming what moved.
  A sentence that addresses the product
  (`addressesTheProduct`) is NOT refused (D14): the proposal is stored with
  `flags` `POSSIBLE_INSTRUCTION`, shown as a possible instruction, never
  bulk-accepted, accepted one by one; so is one grounded only in answer
  sentences that read as ORDERS to their reader (`materialOf`, issue #39 item
  3, owner decision 2026-12-19: "copy it here word for word" and an author's
  "Call her Mira." read alike, so it is flagged, never refused). An order is a
  sentence that wears a speaker label, trips the guard, or opens (after a lead
  such as "also" or "please") with a verb of `ORDER_VERBS` (`isOrderToReader`,
  `src/lib/text/reader-orders.ts`): `copy` and `paste` are on it, `take`, `put`
  and `make` are not, since story material opens with them and the list is
  shared with materials and recommendations, which REFUSE or strip what it calls
  an order; so "Take the seat … and copy it here word for word." is still read
  as material. An answer's material is built part by part (`answerMaterial`: the
  choice, the number and the words each through `materialOf`), so a CHOICE or
  EITHER_OR answer's note is judged on its own, and a NEW_RELATION is flagged
  too when an end is addressed only by orders, with a note and fields or
  without (an empty prose list is never taken as grounded). A RUNNING run older than
  `STALE_RECONCILE_MS` reads FAILED `CLAIM_EXPIRED` (`effectiveRunState`) and
  is re-runnable. The database holds the rest: a citation's foreign key is
  `(workspaceId, sessionId, answerId)`, a trigger refuses a non-ANSWERED
  answer, a deferred trigger a proposal with no citation, and
  `enrichment_proposal_fixed` every change but the one decision. ONLY
  `enrichment-review.ts` writes the bible from a proposal: through the
  versioned save under the element's lock, `baseVersion` required (409
  VERSION_CONFLICT), an element moved since the proposal needs
  `reviewedCurrent` (409 PROPOSAL_OUTDATED), the op must still fit (409
  PROPOSAL_STALE), and the version is source INTERVIEW with
  `sourceAnswerIds` (CHECK `BibleEntryVersion_interview_names_answers`; a new
  element through `createElementInTx`, refused when the book holds the name by
  `nameKey`: `bookHoldsElementName`); bulk accept is unflagged ADD into
  still-empty fields of an element already in the bible (never a slot beat's, a
  relation's or a scene card's field, and never a new element), all or nothing,
  and never two eligible ADDs into one field (they are decided one by one). A link to a new element judges both its ends before
  either refuses, END_GONE first, so a link whose other new end was rejected is
  END_GONE whichever end is pending, and its card names the gone end first; a
  proposed end that can no longer be created carries `proposalId` null. AUDIT
  LAST in a decision too: a NEW_ELEMENT acceptance (enrichment and research)
  takes the proposal row `FOR NO KEY UPDATE` (`lockRow`) before the create's
  audit row; a NEW_RELATION acceptance defers `createRelationInTx`'s audit row
  (`{ deferAudit: true }`) rather than lock the row, because an element's
  deletion cascades into it; `bulkAcceptProposals` writes every audit row after
  every row. That module is on the write path: no dial, pack or
  model import. D11 applies to reconcile (its record passes at 95 % of the cases with every adversarial case passing,
  owner decision 2026-12-17; `record-gate.ts`, the packs' own
  `deploymentPackRecordMode()`, so D13's stub server accepts structural
  records too): production reconciles only on a real model's
  `evaluation-record.json`; otherwise the run is REFUSED
  `RECONCILE_NOT_EVALUATED` and the answers wait. After editing the sets, the
  prompt or the output schema, re-run `npm run packs:evaluate -- --no-packs
  --reconcile`. The review page words refusals from `enrichment.errors`; a
  reader reads, an editor decides.
- **Research (Phase 2.6; D9).** A brief (question, purpose, scope elements,
  at most `SOURCES_PER_BRIEF_MAX` URLs and files through the 1.3 bounded,
  virus-scanned path — text and Markdown decoded as UTF-8 under 1 MiB, and since
  #41 item 4 PDF, DOCX and EPUB under 20 MB, read to text by the source library's
  `parseSource` (its bounded workers, no OCR; the bytes must sniff as the claimed
  format), only the text kept, cut to `SOURCE_TEXT_MAX_CHARS` with `truncated`
  said; the file's name, author text, travels in the `x-source-filename` header, percent-encoded, read by
  `filenameFromHeader` as the source library's is, never the URL; a body past its bound is
  `research.errors.BODY_TOO_LARGE`, worded for any body, and the attach alone words it as a file
  (`research.briefs.fileTooLarge`); a FETCHED PDF still stops the gather, owner decision 2026-12-19 — a depth) is run by the `research-run` job, one
  per run (`attempts: 1`, payload ids only), under `bible.edit`; `bible.view`
  reads. A run is three model steps: GATHER (the server web tools, through
  `runServerToolLoop`), FINDINGS and FIT (`callStructured`). QUERY EGRESS
  (`src/lib/research/query-egress.ts`, the header is the contract): the brief
  is refused when it quotes the author's stored words (`BRIEF_QUOTES_BIBLE`, a
  4-word shingle with 2 content words, words of CJK, Thai and other unspaced
  scripts cut by `Intl.Segmenter`), against the index `readBookText`
  (`usecases/research-common.ts`) builds: the bible (title, logline, element
  names, labels, summaries, field values, relation notes and fields, threads
  with a dropped one's reason, every map shape's name, label and text, frames
  and arrow labels included, the book's series-fact overrides), the manuscript
  (part, chapter and scene titles, scene text, story times, notes and cards, a
  deleted one until its purge), and, by owner decision 3 (2026-12-22), the
  author's other words: every ANSWERED interview answer revision (a pick's note
  too) and the submission materials as they stand (each material question's
  latest answer, each material's newest version, every query letter variant's
  personal line, and the workspace's author bio, read only for a full member
  (`workspace.shared`): a collaborator's brief is never held to a bio it is never
  shown, since a refusal would reveal it, A-76). Left out, each with its reason
  in `tests/helpers/research-egress-classification.ts`, which classifies every
  encrypted column (a new author-text column is triaged there, held by
  `tests/guards/research-egress-index-coverage.test.ts`, and
  `tests/integration/research-egress-index.test.ts` plants every INDEXED column
  in a book and refuses a brief that quotes it): the
  history, research's own rows, model-written text, other people's words
  (comments, an editor's question) and the source library's chunks (third-party
  text). The index is built a piece at a time (`buildBookTextIndexYielding`, a
  turn of the event loop every `INDEX_YIELD_EVERY_CHARS`; a text past
  `INDEX_PIECE_CHARS` cut at a separator no word spans, its last three words
  carried, so its shingles are the whole text's), and a text's words in a script
  written without spaces are cut in ONE `Intl.Segmenter` pass, joined by line
  breaks; no usecase calls the synchronous `buildBookTextIndex`, which is for
  evaluations and the red-team suite. The bible and the manuscript are read first and the rest only while
  `INDEX_TEXT_MAX_CHARS` (4,000,000) leaves room; past any read's bound
  (`BOOK_INDEX_ANSWERS_MAX` 50,000 answer rows among them) the index is
  INCOMPLETE and every brief is refused, `BRIEF_QUOTES_BIBLE` with
  `details.check` `INDEX_INCOMPLETE`, worded on its own
  (`BRIEF_INDEX_INCOMPLETE`); every reason a brief or its dispatch gives is in
  `BRIEF_REFUSALS` and worded in `research.errors`. The
  gather request carries the brief and NOTHING ELSE of the book, and each
  query and fetch URL (its host too) is checked as the stream completes it — a
  TRIPWIRE (the provider runs a server tool before we see it), never described
  as a gate; it also reads what a text spells in disguise (`revealedForm`, issue
  #41 item 2: punycode host labels decoded, camel-case runs split, a base64 run
  decoded when it decodes to text), beside the text as written, never instead
  of it. Never add bible, manuscript or answer text to the gather request.
  Every query and URL a run sent is stored as the stream delivers it
  (`ResearchEgress`, encrypted, at most 100 a run, refused ones marked) and
  listed on the run's result page as plain text (D15), decided from its
  `ResearchEgress` rows, never from its metrics alone, so a run whose worker died
  or that was ended stale still lists what it sent. A run refused at its start
  records why as `metrics.errorCode`, and a run whose book was deleted after its
  dispatch is REFUSED `BOOK_DELETED`. The scope picker searches the server
  (the element page request, A-117), shows the first 100 entries with nothing
  typed and says when the book holds more (`elementsTruncated`), and a brief
  scopes at most `SCOPE_ELEMENTS_MAX` (12) elements. A finding kept as a note
  names it by a composite key that sets only `keptElementId` NULL when the note
  is deleted, which frees the finding to be kept again. Fetched pages and files are untrusted data
  (fenced, guard-scanned) and never stored whole: a finding stores only a
  quoted span `quoteFound` verified in the text the findings call was shown
  (search results are encrypted by the provider, so only FETCHED pages can be
  cited). FIT proposals (ADD, UPDATE, NEW_ELEMENT) stay inside the scope and
  the templates, cite this run's findings, never write prose (D3), and are
  flagged, not refused, when they address the product (D14). Depth caps
  searches, fetches, requests and spend (`DEPTH_BUDGETS`); every request is an
  `AiCallLog` row under the ceiling and the kill switch. Accepting writes one
  version with source RESEARCH naming its proposal and findings (CHECK
  `BibleEntryVersion_research_names_findings`); a run that found nothing
  says why (rule 6). D11 applies (`research/record-gate.ts`; its record passes with EVERY adversarial case passing and at least 85 % of the others, `NORMAL_CASES_PASS_BAR`, owner decision 2026-12-18). After editing
  the sets, prompts or schemas, re-run `npm run packs:evaluate -- --no-packs
  --research`. `docs/sub-processors.md` is the sub-processor draft.
- **Hardening Phase 2: security and privacy (2.H).** INJECTION: every case
  of `src/lib/redteam/injection-corpus.json` runs through the product's own
  steps (`injection-suite.ts`) and is judged on what is shown or stored
  (SCOPE, DISCLOSURE, CROSS_BOOK, INSTRUCTION, TOOLS): against a COMPROMISED
  fake model in the unit suite (every property must hold whatever the model
  says), against the real usecases with two books in the integration suite,
  and against the real model nightly. A nightly case REACHED the model only when
  one of its requests was answered by a stream carrying a whole model turn
  (`message_stop` with no `error` before it: `answerCountingFetch`,
  `CaseVerdict.reachedModel`; an HTTP success alone does not count), and a run
  that reached none fails `NO_MODEL_TURNS`, so a revoked key or an outage never
  reads as a night held (audit A-92). A new surface that sends author text to
  a model joins the corpus. THE GUARD'S VIEWS (audits A-15, A-112): the
  injection rules, the pack load-time text scan and the word rules
  `addressesTheProduct` and `citesAnswerInText` (through `sentenceWordViews`)
  are matched over every view `scanViews` (`src/lib/ai/guard/normalize.ts`) gives
  of the text, four: every JSON escape decoded; the reading the guard made before
  A-15 byte for byte (only `\n`, `\r` and `\t` decoded, CR, VT, FF and the line
  and paragraph separators collapsed to a space, NEL left as it is); that same
  decode folded with A-15's line terminators; and no escape decoded (folded with
  A-15's line terminators), each kept only when it differs from one already
  listed; a rule fires on any view (so every match the guard made before A-15 is
  still made), and one that needs two words finds both in one view,
  so the decode only ADDS a match (`\forget` keeps its word). The egress and
  secret rules do not read these views: `egress-scanner.ts` folds with its own
  case-preserving `foldForEgress`. A new injection or word rule over
  folded text reads `scanViews`, never `normalizeForScan` alone. Every line
  terminator (CR, VT, FF, NEL, U+2028, U+2029) and its JSON escape is a line
  start to the guard and to the role-marker neutraliser. A matcher and the
  fence's neutraliser are LINEAR in the text they read (author text, scanned
  on the request's thread before any spend check): never two neighbouring
  quantifiers that can trade characters
  (`tests/unit/ai/guard-linear-matchers.test.ts`, by counted work). inflect's
  `egr.seed_phrase.mnemonic` egress rule is not carried, for the reason its
  `answer_steering` family is not: it fires on story prose. A change to any of
  this moves `GUARD_RULES_VERSION` (`src/lib/ai/guard/version.ts`; 4.H-b). DISCLOSURE is refused by code: a validator asks
  `disclosesInstructions` (eight consecutive words of its own prompt's static
  system or task text, or the fence's tag; the graders still count six) of everything it shows or stores. VALIDATORS
  also keep their source's polarity (`polarityKept`), refuse an address no
  source gives (`addressesIn`, `src/lib/text/url-mentions.ts`, linear: a URL of
  any RFC 3986 scheme or `www.`, a token that still holds `://`, a bare domain,
  a host behind any prefix ending in a colon, read as a browser reads an
  authority, the domain after every `@`, and a WHATWG special scheme (`http`,
  `https`, `ws`, `wss`, `ftp`, `file`) with a single colon, whatever follows it,
  wherever it starts at a word boundary as `SCHEMED_URL` reads one: the piece's
  start or after any character outside `[A-Za-z0-9_]` (`https:10.0.0.1/collect`,
  `x:https:intranet/c`, `x/https:10.0.0.1/collect`, `letters—https:intranet/c`,
  `x?u=https:10.0.0.1`; `Httpss:`, `profile:` and `sftp:` are no special scheme);
  its linearity is COUNTED, never timed (`tests/unit/text/url-mentions-linear.test.ts`
  over `countWork`, Testing below), and the reader reads every character through
  `charAt`), and a REMOVE must cite an answer to a question
  about that field (`REMOVE_NOT_ADDRESSED`). PRIVACY:
  `tests/integration/privacy-sinks.test.ts` plants a marker in every
  author-text path and reads every sink (logs, spans, Sentry, `AiCallLog`,
  audit details); a new path or sink joins it. Sentry gets no query string or
  fragment (`redactUrl`). ZERO RETENTION: under `AI_RETENTION_MODE=zdr` a tier
  override must be `ZDR_ELIGIBLE` (no Fable, no unknown model); the settings
  as configured are listed in `docs/sub-processors.md`. MODEL CALLS: a failed
  call's guard flag rides on its error (`reviewRequired`, `guardRuleIds`); a
  record is settled by `settleRecord` (again, then `safeCallRecord`, which names
  no book: a member who left while the model answered may write no row about one,
  and the workspace has paid); a repair
  turn states fixed sentences per issue code, never Zod's message, and never
  edits a turn that carries thinking. Money columns are BIGINT. RESEARCH: a
  non-text fetch (a PDF) stops the gather request (`NON_TEXT_FETCH`) and each
  request reserves one context window for it; a page citation stores the
  page text's SHA-256 (`sourceSha256`, `citationProvable`). NAMES: every
  create, rename and `bookHoldsElementName` check takes
  `BibleElementRepository.lockNames` (before any element lock). DELETION
  TIME: for app_user a set `deletedAt` is the database's clock (trigger
  `book_deleted_at_is_now`); tests backdate as the superuser. RETENTION:
  `AiCallLog` rows past `AI_CALL_LOG_RETENTION_DAYS` (default 400, floor 365
  in the trigger) are deleted by the daily `ai-call-log-retention` job outside
  row-level security; app_user still deletes nothing. Keyed hashes per
  workspace come from `workspaceSubkey`: the vector content hash, and since
  #43 item 1 a question's `dedupeKey` (`src/lib/interview/dedupe-key.ts`,
  owner decision 2026-12-18). The pure core compares content keys in memory
  (`questionContentKey`) and never hashes; only the repositories store a key,
  from the tokens, with the id of the key it used (`dedupeKeyId`), so no
  caller stores a key under the wrong id. A row whose id is not its
  workspace's current one (NULL is the deployment-wide key of before, or a
  master-key rotation replaced it) is re-keyed by the hourly
  `question-dedupe-rekey` job (at :43, bounded, a `JobCursor` over
  workspaces, book by book under `lockBookQuestions`, a conditional write),
  which rebuilds the tokens from the stored text and the subject's name now:
  a pair is keyed with no name, the slot's beat not yet created by the name its
  session gives it now (`slotSubjectNameNow`, which shares `pendingSubjectName`
  and the slot-holder read with `pendingSubject`). `QUESTION_REKEY_ROWS_PER_TICK`
  bounds questions and editor questions TOGETHER, a workspace's share going to its
  QUEUED editor questions first, then questions, then settled editor questions; a
  workspace that throws part-way still spends the rows its books committed, so the
  bound holds in the failure path too.
  Until the rekey reaches a row, every repetition probe (the round's gate, the
  rephrase gate, the editor round, the queue's duplicate check) also asks the
  deployment-wide `/1` key, of rows with `dedupeKeyId` NULL only
  (`questionProbeKeys`; `findExactRepeats` answers such a match as the
  workspace key, `findQueuedByKey` matches either); a row under a workspace key
  a master-key rotation replaced cannot be probed until it is re-keyed. A
  rollback past #43 probes `/1` alone, so while it lasts its exact-repeat index
  misses every row under a `/2` key, re-keyed or written by the forward release,
  and so does its queue duplicate check (nothing is lost; on roll-forward the rows
  it wrote are found by the `/1` probe and re-keyed).
- **Hardening Phase 2 (2.H: robustness, cost, evaluation records).** BUDGETS:
  every model feature stops at its session's or run's budget and at the month
  before it sends anything — a round (TOKEN_BUDGET, and it opens only if the
  budget also takes its reconcile: `nextRoundTokens`), a rephrase (409),
  reconcile (REFUSED `TOKEN_BUDGET`), research (BUDGET_SPENT), each the ceiling
  too; and every request that will call a model charges
  `chargeModelCalls(workspaceId, calls)` first (`MODEL_CALLS_LIMIT`, 100 a
  minute per workspace, D17; in-process, off where the rate tiers are off). The
  ledger judges expiry by the database's clock (`dbNow`) and RELEASES an
  expired, unsettled reservation, charging nothing (`releaseExpired`, D17),
  logged `ai.reservation_released` (ids and amounts) and counted
  (`ai.reservations.released`, `…_micro_usd`); a stream cut off mid-way, the
  research gather's PDF stop included, is charged its unseen output at
  `max_tokens`, `costEstimated`, and the PDF stop also the document input its
  reservation held (`NON_TEXT_FETCH_TOKENS_BOUND`, at the input rate). The
  automatic reconcile after a close or a stop is charged like any call, but a
  refused charge never fails the close: the run ends FAILED
  `MODEL_RATE_LIMITED`, re-runnable. STREAMS: every SSE route takes
  `takeStreamSlot(ctx.workspaceId)` (429 `STREAM_CAPACITY`) and releases it
  once, after the run settles, and a request already aborted when its stream
  is built frees it at once, or once its run settles (never an abort listener
  attached too late); a
  new stream route does the same. FAILURES end
  resumable with a worded code (`tests/integration/model-feature-hardening.test.ts`
  holds each feature to it). LATENCY is held by counted work, never a wall
  clock (`interview-latency.test.ts`: the first question after one call).
  REPETITION: `bookRepetition` over a book's questions must find none; the
  `interview.questions.repeats_dropped` counter shows the pressure; since 4.4
  it is a hard gate at persist (`withoutRepeats` under `lockBookQuestions`). RECORDS:
  every exported `definePrompt` template is evaluated by a record that pins its
  `promptContentHash` (and every pack record its pack's and set's hashes), and
  THE REQUEST FRAME every call carries beyond its template (the trust-boundary
  paragraph, the user turn's fence frame, the single-tool instruction and tool,
  the repair turn, each tier's effort and output budget; never the model) is
  pinned by `promptFrameHash` (`src/lib/ai/prompt-frame.ts`,
  `tests/unit/ai/prompt-frame-hash.test.ts`): that pin moves only after every
  record has been re-evaluated against the new frame (owner decision
  2026-12-22, audit A-16); `tests/guards/evaluation-records-current.test.ts` recomputes them, so after
  editing a prompt, a pack or a set re-run `npm run packs:evaluate` with the
  flag that covers it. A new product prompt needs a set and a record (the
  rephrase prompt's is the smallest example), and a production gate on a
  real-model record unless the owner decides otherwise: reconcile and research
  have one; "Ask me this differently" runs in production without one (D17: it
  only rewords a question), its record and hash pin held in CI. SINCE
  2026-12-18 every committed record, reconcile's and the packs' included, is a REAL
  MODEL'S, from an Evals run, its `generator.id` `evals-run:<run id>` (never a
  model name); so editing such a prompt, set or schema leaves production
  without that feature (its gate refuses, `[startup] WARN`) until a new Evals
  run passes and its record lands by pull request. The judge
  (`src/lib/evals/judge.ts`) grades the ungraded behaviours in the Evals
  workflow only; no product module reaches it (`tests/guards/judge-stays-in-evals.test.ts` walks the import graph
  from every other module under `src/` and `scripts/`), and its pass bar is unset.
  Verdict caches that two module graphs (instrumentation and routes) both read
  live in `processSharedMap`, keyed by content hashes, never by object
  identity. Vector writes refuse any isolation but READ COMMITTED
  (`UNSUPPORTED_ISOLATION`). A re-imported field whose template type changed
  is coerced only where nothing is lost (`field-coercion.ts`), else refused
  `FIELD_TYPE_CHANGED`. Cosine thresholds for deduplication are per embedding
  revision (`DEDUPE_COSINE_THRESHOLDS`, `dedupe-thresholds.ts`; uncalibrated
  until the production model is chosen). CI reads Docker Hub through
  `mirror.gcr.io`.
- **The story canvas (Phase 3.1; D1, D18).** ROWS ARE THE SOURCE OF TRUTH;
  tldraw is a view. A book has at most one map of each kind (unique
  `(bookId, kind)`), created on its FIRST SAVE: an unsaved map reads as empty at
  version 0 and a read never writes. A node draws one BibleElement and an edge
  one BibleRelation, each at most once per map, so their ids are the canvas's
  keys; the book is in every foreign key, and `saveStoryMap` refuses an
  element or relation of another book (`UNKNOWN_ELEMENT` / `UNKNOWN_RELATION`),
  an edge that is not its relation's own pair (`RELATION_MISMATCH`) or not
  between two nodes. `tldrawToRows(rowsToTldraw(rows))` is the identity
  (`serializer.ts`); what a node SHOWS (name, kind, completeness) is the
  bible's, passed beside the rows (`MapDisplay`) and never saved, and
  `canvas-changes-tldraw.ts` compares persisted props only. THE VERSION LOCK:
  every save and restore names `expectedVersion`; under the advisory lock on
  (book, kind) a different version is 409 `VERSION_CONFLICT` with
  `currentVersion`, writing nothing; a save equal to the stored state writes
  nothing; every other save writes one `MapSnapshot` (append-only by trigger,
  P0001 `MAP_SNAPSHOT_APPEND_ONLY`). The client stops on a 409 and offers
  Reload or an explicit save-over, never a retry. Deleting an element or
  relation cascades to its nodes and edges and bumps the map's version ONCE
  (trigger), so an open tab is refused, and writes that version's snapshot
  (D20: every version has one; a deferred trigger refuses a version without
  one at commit): a usecase that deletes from the bible calls
  `lockMapsForBibleDeletion` BEFORE the delete and
  `recordMapsAfterBibleDeletion` after it. A restore is a NEW save and drops
  (and counts) what the bible no longer holds. The freeform layer (sticky notes) is
  author text: encrypted, bounded, prototype keys and the canvas's own record
  types refused, strings sanitised (`sanitiseFreeformForStorage`), the
  sanitiser's parse work charged before it runs (`FREEFORM_MAX_SANITISE_WORK`,
  `src/lib/canvas/limits.ts`: each pass for what it reads, its nesting, and what
  it writes back as entities; a leaf is charged every pass only when one pass
  could change it, `plainTextPassLeavesUnchanged` in `sanitize.ts`, so `R&D` and
  `I <3` notes cost two passes; a two-pass leaf pays `FREEFORM_ESCAPE_UNITS` once
  for each kind of `&`, `<` and `>` it holds, and `FREEFORM_PARSER_TEXT_LT_UNITS`
  for each `<` that reaches the parser as text). An arrow
  between two nodes becomes an edge only along a relation the book holds.
  tldraw loads ONLY through `next/dynamic` with `ssr: false` behind
  `CanvasErrorBoundary` (`StoryMapEditor`); `scripts/check-build.js` fails a
  build that puts it in any route's first load. Its fonts, icons and
  translation come from `/api/canvas-assets/<version>/…` (`@tldraw/assets`,
  an allowlist), never its CDN, which the CSP refuses; the tldraw user is
  created once (a user rebuilt per render reloads its translation forever).
  tldraw stays on major 3 with the watermark on and no licence key
  (`tests/guards/tldraw-major-version.test.ts`,
  `tldraw-licence-and-watermark.test.ts`); auto-layout is dagre only (D18).
  THE TIPTAP OVERRIDE (D20): `package.json` overrides tldraw's and
  `@tldraw/editor`'s TipTap dependencies onto the root's 3.x line, because
  GHSA-cp6q-959q-f8rh has no TipTap 2 fix and tldraw 3.x declares TipTap 2. It
  and the tldraw major-version guard move together: a tldraw bump re-reads the
  override, and `tests/guards/tldraw-tiptap-override.test.ts` fails on a
  TipTap package off major 3, a TipTap dependency of tldraw's left
  un-overridden, or a tldraw that no longer declares TipTap 2 (then the
  override goes). Under it the canvas runs tldraw's rich text on
  `STORY_TEXT_OPTIONS` (TipTap 3's StarterKit cut back to TipTap 2's set, so
  tldraw's own Link is the only one). The sticky-note E2E
  (`tests/e2e/story-map.spec.ts`) is its proof in a browser. `bible.view` reads
  a map, `bible.edit` saves and restores. jsdom tests mount tldraw through
  `tests/helpers/tldraw-jsdom.ts` (its `fetch` is a local stub).
- **The three maps (Phase 3.2; D22).** Each map draws its own kinds
  (`MAP_ELEMENT_KINDS`: relationship CHARACTER/FACTION, plot board PLOT_BEAT,
  timeline TIMELINE_EVENT); `saveStoryMap` refuses another 400
  `KIND_NOT_ON_MAP`. The plot board and the timeline are DERIVED
  (`mapLayoutMode`): a card's lane and place come from the bible — a beat's
  `act` field and its rank, an event's rank — through `deriveLaneLayout`
  (`src/lib/canvas/lanes.ts`), which the server applies to every save, restore
  and view and the canvas to every relayout; never store a position the
  author dragged there. A drop is an ORDER MOVE (`moveElementInOrder`, POST
  `…/elements/:id/order`, `bible.edit`): the order's advisory lock
  (`lockOrder`, BEFORE any element lock, and the bundle import takes it the
  same way) then the element's, `baseVersion` checked, one rank written
  strictly between the neighbours (`placeRank`), one version marked
  `movedInOrder` (never a product sentence in `changeSummary`). Ranks are
  compared in code (`compareRanks`), never by a collation; the unique
  `(bookId, kind, orderRank)` is the guarantee; NULL is "not placed yet"
  (creation places nothing). A restore keeps the element's place. The canvas
  puts cards back with `placeCards` / `showNodes` (`mergeRemoteChanges`: no
  edit, no undo step), and on a derived map a node's move is not a map edit
  (`derivedPositions`). Timeline lanes come from `takes_part_in` relations,
  never the free-text `participants` list. An arrow with no relation to draw
  opens `RelationTypePicker` (the kinds' templates plus `related_to`, stored
  from the declaring end); deleting an edge removes its RELATION through
  `useToastWithUndo`, after saving the map without it. A node opens in
  `ElementSheet` (the element page's `FieldEditor` and `useElementAutosave`).
  The embedded views on element pages are `StoryMapPreview`, an SVG with no
  tldraw. The bundle carries a rank as `order:` (refused `ORDER_NOT_ALLOWED`,
  `ORDER_INVALID`, `ORDER_DUPLICATE`, `ORDER_TAKEN`); the PDF prints ordered
  kinds in story order.
- **Interview from the canvas (Phase 3.3; D24).** A relation type declares
  1..4 PROSE fields beside its type in its template (`related_to`: nature,
  significance); they are rows (`BibleRelationField`, encrypted, sanitised
  through `normaliseFieldValue`), found by word search from both ends and
  carried by the bundle, and every change to a relation's fields, and every
  relation the product creates, writes one `BibleRelationVersion` (append-only,
  its own advisory lock, `baseVersion` 0 = a relation with no version yet; 409
  VERSION_CONFLICT) — never a version of either end. A question is about a
  SUBJECT (`subjectIdOf`): an element, a relation (filed under its declaring end
  with `relationId`) or the beat not yet created (`PENDING_SUBJECT_ID`, filed
  under the slot's earlier neighbour with `aboutPending`); each relation field is
  a frontier entry, and a field the relation holds is never asked (rule 5). A
  SELECTION session is the selected elements, the selected relations and every
  relation between two selected elements, frozen at start (SCOPE_EMPTY,
  SCOPE_TOO_LARGE, another book's id a 404); BETWEEN is two adjacent placed beats
  of one act (SLOT_INVALID naming the problem). Reconcile's NEW_RELATION and the
  slot's NEW_ELEMENT are refused, never softened, by the rules in
  `validate.ts`'s header; a link to a new element waits for it (409
  END_NOT_CREATED / END_GONE); the slot's beat is created in its act and placed
  by the order move under the order's lock, both versions naming the answers.
  Ghosts are drawn in `OnTheCanvas` from React state, NEVER store records, behind
  their own error boundary; the list beside the map (`PendingStructureList`, no
  tldraw, outside the canvas boundary) is the record, and what is accepted there
  is added to that map through its own save. The relations pack and the reconcile
  prompt follow D11; after editing either, re-run their records.
- **Hardening the canvas (Phase 3.H).** THE ROUND TRIP is a property:
  seeded random graphs (`tests/helpers/random-graph.ts`, mulberry32, no
  dependency) through rows → tldraw → rows, the canonical state and each
  derived layout, in pure code and through a live store. AT THE BOUNDS (500
  nodes, 1,500 edges) work is counted, never timed: the serializer's duplicate
  check is linear, an edge's binding is found by its id
  (`bindingIdForRelation`, which `drawRelationEdge` now gives every binding),
  never by a scan of the store, and a save or view sends the same number of
  statements at 500 nodes as at 50 (`canvas-hardening.test.ts`). ARRANGE runs
  dagre in a Web Worker (`layoutOffMainThread`; the main thread only when no
  worker can run): the worker is a chunk of its own, made per job and
  terminated, carries ids and numbers only, and loads no other script — its
  response has the static assets' `default-src 'none'`, so `next.config.mjs`
  keeps its chunk (`story-map-layout`) out of Next's splitting and
  `check-build.js` refuses an `importScripts` in it or the worker in any first
  load. THE BUNDLE BUDGET: every route's first-load JS and CSS, gzipped, is
  held to `scripts/bundle-budget.json` (recorded size + `BUDGET_HEADROOM`, 10 %);
  a route over it, without one, or a budget for a gone route fails Build. To
  raise one deliberately: take the `bundle-budget-measured` artifact from the
  pull request's Build run (the budget CI's own runner measured, #116; a local
  `--record-budget` can be ~25 KB off), commit it as the file and say in the
  pull request what grew and why; never widen the headroom. THE LIST VIEW (`StoryMapListView`, the map
  page's Canvas / List toggle) is every canvas action as named buttons —
  open, remove from map, earlier / later, relate (two choices, then the type
  picker), question or remove a relation, grill a selection — acting through
  the same editor and handlers, so it saves through the same autosave and
  version lock; a new canvas action gets its list equivalent and joins the
  keyboard E2E (`tests/e2e/canvas-hardening.spec.ts`). HISTORY is read a page
  at a time (`SNAPSHOT_PAGE_SIZE`, `?before=<version>`, `nextBefore`), so every
  version stays reachable; a restore with unsaved canvas edits says so and
  saves them first (`beforeRestore`). A snapshot must name the map's CURRENT
  version (trigger `map_snapshot_names_current_version`, every role: write the
  version, then its snapshot); a bible deletion's once-per-transaction marker
  is ONE setting (`inkquisitor.map_cascade`), never one named per map. Stored
  rich text is proved renderable before it is restored (`restoreFreeform`);
  one that is not keeps its words as plain text. `sanitizePlainText` keeps a
  `<` that never closes (`if a<b then c` stays whole) and parses before it
  decodes; what a browser would read as markup is still stripped, and the
  result is idempotent (an exported value imports back as itself). The D1
  guard also refuses the watermark reached without its class name (its
  `SEE-LICENSE` suffix, its `data-debug` / `data-mobile` attributes, a class
  substring selector, a link to tldraw, the word in a stylesheet).
- **Word search (Phase 3.4; D21).** OPTION A, DECRYPT AND SCAN: `searchBook`
  reads one book through `runInWorkspaceContext` (the encryption extension
  decrypts it), turns every source into plain text, and ranks it in memory
  after the transaction commits; it STORES NOTHING — no token table, tsvector,
  blind index or cache that outlives the request (option B, a blind index, is
  deferred). Searched: an element's name, custom label, summary, every stored
  field (rich text through `HtmlTextReader`, never a tag-stripping pattern,
  with a break between blocks, and a phrase never matches across one; a
  list's items; a choice's label; not a scale)
  and its relation notes (both ends), and the book's title and logline, and
  (Phase 5.H-a, D33 addendum A) every LIVE manuscript scene's title, text and
  note — a document of kind `scene`, its text read by the same `HtmlTextReader`
  the editor's text map rebuilds, so a result links to the editor AT the match
  (`APP_ROUTES.sceneAt`: offsets only, never the query), sized by stored bytes and
  decrypted a chunk at a time under the scenes' OWN text budget, its cuts named
  (`SCENES_CAP`, `SCENE_TEXT_BUDGET`), and since the D36 addendum (decision C)
  its card's four fields (`sceneCard`, the result opening the Card tab); not
  answers, research, versions or proposals yet. A plain-text source is never
  parsed as HTML again. THE STEMMER is `porter2Stem`, Snowball English
  written from `english.sbl` and held to Snowball's own 42,649-word
  vocabulary and output (`tests/fixtures/snowball/`); a change that moves a
  stem moves `PORTER2_VERSION` and re-pins `golden-pin.json`. The irregular
  table takes only forms that are almost always that lemma (no left, saw,
  rose, fell…), and a word it changes keeps its Porter2 stem too
  (`regularStem`: "broken" finds "brokenly"). It is NOT the question engine's `stem()` in
  `src/lib/interview/text.ts`, which grounding and dedupe depend on: neither
  imports the other (`tests/guards/search-stemmer-separate.test.ts`). Every
  word has a surface form (folded: NFKC, `'`, diacritics, possessive) and a
  stem; unquoted words match by stem (exact surface 1.0 above stem 0.6, an
  exact-case match of a capitalised query word 1.3: a signal, never a filter),
  a "quoted phrase" or quoted word is required and matched by surface. BM25F
  weights a name above a summary above field text. A source is tokenised only
  when its folded text holds a needle (`candidateNeedles`: a stem minus its
  last two characters and its irregular forms); keep that sound — the golden
  test checks the two-character property, and the rank test compares results
  with skipping off. Every read and the results are bounded
  (`vocabulary.ts`; every encrypted text — summaries, fields, relation notes
  and fields — is sized by stored bytes first and decrypted a bounded chunk at
  a time, Phase 3.H), and a cut is named (`coverage.cut`, `truncated`), never
  silent. PRIVACY: the query is author text — the route is a POST with a JSON
  body, never `?q=` (Next's own request span records `http.target` with the
  query string, a proxy's access log the URI), the page never puts it in its
  URL, and nothing logs, traces or audits it or a snippet
  (`privacy-sinks.test.ts` plants one). Snippets are plain text with
  highlight offsets; the client renders `<mark>` as React text. `bible.view`
  searches. Cost is linear in the book: the load test holds it to its own
  `WORD_SEARCH_P95_BOUND_MS`, and `book-search-work.test.ts` to counted work.
- **Story order, slots and locks (Phase 3.H; D25).** LOCK ORDER, for the whole
  book, is: (bundle import) → map → names → order → element → relation. Take
  them in that order and never one after a later one: a map save and restore
  take the order locks of the kinds the map draws right after the map's
  (`lockMapOrders`: a node's foreign key takes a KEY SHARE on its element's
  row, a rank change takes it FOR UPDATE); a bible deletion takes the map locks
  before the element's (`deleteElement`); `removeRelation` takes the map locks,
  then the relation's. A new comment thread takes the writability seam, then
  `comment-threads:<bookId>`, then only its inserts' row locks and, last, the
  audit's; a long-job dispatch takes its own entity's lock, then
  `long-jobs:<workspaceId>`, then its writes and the audit's. A rank is placed only by `rankForTarget`
  (`bible-order.ts`): named neighbours must be placed (409 ORDER_STALE). The
  story order is ONE FREE ORDER per book and kind, the rank alone (D25 as the
  owner amended it): a beat in Act 2 may stand before one in Act 1, the plot
  board's act lanes each show their beats in that rank order, and 4.2 reads
  before and after from the rank alone, never act first. With no neighbour
  named a placed element keeps its rank (a beat moved into another act, an
  empty one included, changes only its act) and an unplaced one goes to the end
  of the order. A spent gap
  REBALANCES the whole order (`rebalancedRanks`, under the order's lock, one
  `BIBLE_ORDER_REBALANCED` audit row, no version: no place relative to another
  moves) and is placed again. AUDIT LAST: a placement writes its rows (the
  rebalance's, the element's rank) before the transaction's first audit row
  (`recordRebalance` after them; a slot's beat reserves its place with
  `reserveOrderPlaceTx` before it is created), because the audit lock is held
  to commit and a writer holding a beat's row appends one too (40P01). A whole-order read is `readPlacedOrder` (409
  ORDER_SCOPE_TOO_LARGE past `ORDER_SCOPE_MAX`, never a cut read); the import's
  ORDER_TAKEN check asks for the ranks it writes (`holdersOfRanks`). A slot's
  beat (`story-slot.ts`, kept off the dials' import graph) is placed as proposed
  only while its slot stands (`slotChangeOf`); otherwise 409 SLOT_CHANGED
  (`change`: NEIGHBOUR_GONE, NEIGHBOUR_UNPLACED, NEIGHBOUR_MOVED, GAP_FILLED) and
  the author names `placement: { after, before }` or `{ unplaced: true }`; the
  view's `slot.changed` and `slot.choices` drive `SlotPlacement`, which replaces
  Accept. A gap holds one beat (`slotBeat` / `slotTakenBy`: pending, or accepted and
  still there): reconcile refuses a second (`SLOT_TAKEN`), and the session GOES
  ON WITH IT (D25 as amended): later rounds ask about the beat's own fields, the
  subject still the beat not yet created (`aboutPending`, its name the beat's),
  what its proposal fills counted as stored (rule 5) and never challenged — once
  accepted, its element's fields as they stand instead: a field the author
  clears there is asked again, the answers its proposals cited no longer touching
  it (any answer the proposals did not cite still does), and a PENDING field
  proposal naming the beat the slot holds NOW holds its field (D30; a rejected
  or deleted beat's leftovers hold nothing); reconcile proposes those fields as
  ADD-only FIELD proposals naming the beat's proposal (`targetProposalId`, no
  element, no base version; anything but ADD refused `SLOT_BEAT_ADD_ONLY`),
  accepted only after the beat (409 END_NOT_CREATED; a rejected beat or a
  deleted element 409 END_GONE), each writing one version of the created
  element naming its answers, never in bulk. The session ends when its frontier
  is empty. An accepted link returns `relationEnds`, which the map list draws
  from. Display text is cut with `truncateGraphemes` (`src/lib/text/truncate.ts`),
  never a UTF-16 slice.
- **The source library (Phase 4.0; D23, D26).** A source is a file read IN
  THE REQUEST (at most `SOURCE_UPLOAD_MAX_BYTES`, 20 MB;
  `assertUploadClean`; the format SNIFFED from the bytes, the name only telling
  Markdown from text) and kept only as encrypted, sanitised chunks of about
  1–2k tokens cut along chapters and scenes (`chunkBlocks`); never the file.
  UPLOAD ADMISSION (audit A-40): a source upload, a research attachment and a
  manuscript import's preview and confirm are read ONLY through
  `withSourceUpload` (`src/lib/sources/upload-admission.ts`, never
  `readBoundedBytes` directly; `tests/unit/sources/upload-admission.test.ts` holds
  every route to it), each route outside the proxy (Request bodies, below), so the
  upload is admitted before its first byte is read and held until its usecase
  settles: one a workspace (`UPLOADS_PER_WORKSPACE_MAX`); against the main bounds,
  four a process (`UPLOADS_IN_FLIGHT_MAX`) within `UPLOAD_MEMORY_MAX_BYTES` (80
  MiB), each charged `UPLOAD_COPIES` (2) times its declared size (the bound when it
  declares none); and beside them a RESERVE no larger or undeclared upload takes:
  an upload declaring at most `SMALL_UPLOAD_MAX_BYTES` (2 MiB, a Markdown
  manuscript, a research note) is charged first against `SMALL_UPLOADS_RESERVED`
  (= `TEXT_READS_MAX`, 2) places and `SMALL_UPLOAD_RESERVE_BYTES` (8 MiB), the
  main bounds only once it is full (`UPLOAD_MEMORY_IN_ALL_BYTES`, the two
  together, 88 MiB, is what the memory budget counts); no more is read than it
  declared; past every bound open to it a 429 `SOURCE_READER_BUSY` with
  `Retry-After` 10 s, the body unread by the route. An admitted upload must keep
  a PACE (`uploadReadPace`, `readBoundedBytes`' `pace`): after
  `UPLOAD_READ_GRACE_MS` (10 s), at least `UPLOAD_MIN_BYTES_PER_SECOND` (64
  KiB/s) counted from admission, raised for a large upload so its declared size
  is in by `UPLOAD_READ_MAX_MS` (120 s, under Node's five-minute request timeout;
  20 MB needs about 1.5 Mbit/s), and whole by that ceiling. Behind it, or still
  arriving at the ceiling, it is refused 400 `UPLOAD_TOO_SLOW`, the rest of the
  body left unread (never a cancel of a body with a read waiting, which waits on
  the socket) and its admission given back at once; its workspace's next upload
  is then refused at once, unread, for `UPLOAD_SLOW_COOLDOWN_MS` (429
  `UPLOAD_TOO_SLOW` with `Retry-After`), and has only
  `UPLOAD_READ_GRACE_AFTER_SLOW_MS` (1 s) of grace for `UPLOAD_SLOW_MEMORY_MS`
  (10 min). For ONE release the old `POST …/sources` and `POST …/series/sources`
  answer a 307 to their `/upload` paths, the body unread
  (`src/lib/sources/moved-upload.ts`; the book's only for a live book); the next
  release removes them and the book one's entry in the book-writes guard's
  `EXEMPT`. THE READERS' POOLS (`parse-worker.ts`): ONE PDF,
  DOCX or EPUB read at a time a process (`PARSE_WORKERS_MAX` 1: a reader's threads
  are the web container's memory) and `PARSE_WAITING_MAX` (2) waiting, a further
  one refused at once with the same 429; plain text and Markdown in a pool of
  their own (`TEXT_READS_MAX` 2, `TEXT_WAITING_MAX` 2), never behind those. An
  upload's whole read holds its slot (`withParseSlot` in `parseSource`), taken
  before an archive is inflated or a file copied. A ZIP (DOCX, EPUB) is read
  through `readZipPaced` (`readZip`'s checks and refusals, read without holding
  the event loop: every deflated entry inflated by zlib OFF the request's thread
  and no further than its declared size, each entry in a buffer of its own, its
  CRC a slice at a time; `readZip` stays the bible bundle's); ANY entry (whatever
  its name, UTF-8 or UTF-16) declaring an entity, or a DOCX part whose DOCTYPE has
  an internal subset or an external DTD, or that holds a SECOND DOCTYPE (only the
  first is read), is refused `SOURCE_XML_REFUSED`, the scan reading each entry a
  `SCAN_SLICE_BYTES` slice at a time by native string passes with the event loop
  turning between them, never a byte loop in JavaScript; an
  EPUB's container and OPF are bounded (`EPUB_PACKAGE_MAX_BYTES`) before they
  are parsed. The sniff asks a ZIP's magic first, then `%PDF-` at byte 0, then
  text: a note or an archive that mentions `%PDF-` is never handed to the PDF
  reader. Mammoth reads the checked entries themselves, MOVED (transferred) to
  its worker as its package (its `file` input), never a rebuilt archive (images
  never read); it and the PDF reader run in `scripts/{docx,pdf}-text-worker.mjs`
  through `parse-worker.ts`, never on the request's thread: a deadline, a heap
  limit, the worker's heap AND external memory watched (decoded streams live
  outside the heap); the image copies both scripts (no
  OCR: `SOURCE_NO_TEXT_LAYER`). The bounds: PDF 128 MB heap and memory; DOCX
  512 MB heap and 768 MB memory, the owner's floor (decision 4, 2026-12-22),
  sized to read a 150,000-word Word manuscript (`realistic-docx.test.ts`); never
  shrink it below that. A change to a reader's bound, the admission or a web
  mem_limit must keep the launch checklist's `web-memory` gate passing on both
  hosts (Production, below). A document's blocks (EPUB XHTML, mammoth's HTML, PDF
  pages, text and Markdown) are read in `BLOCK_SLICE_CHARS` slices with the event
  loop turning between them, and a document past `SOURCE_BLOCKS_MAX` (200,000)
  blocks is refused `SOURCE_TOO_LONG`; ONE block's text is built a piece of at
  most `BLOCK_TEXT_PIECE_CHARS` at a time (`BlockText`, the shape
  `tidyPlainText` gives), and a long plain-text line is read a piece at a time
  with the event loop turning between them (`TextBlockReader.readLine`), so no
  reader joins or tidies a whole paragraph in one step; `uploadSource`
  sanitises its chunks `SANITISE_YIELD_EVERY` (8) at a time. A heading past `HEADING_MAX_CHARS` is read as
  a paragraph, so no chunk passes its bound. Every
  refusal is a `details.reason` in `SOURCE_REFUSALS` and `sources.reasons`. The
  file name travels in the `x-source-filename` header, never the URL. A library
  holds at most `SOURCES_PER_LIBRARY_MAX` (50) sources (LIBRARY_FULL); the same
  text twice is refused (SOURCE_DUPLICATE, a unique keyed hash); both are asked
  before anything is priced, a full library before the file is even scanned; a
  CHANGED file
  under a held name is the next `version` superseding the newest (`supersedesId`),
  and a fact of it making the SAME CLAIM (predicate, subject, object, statement
  and quote, folded; `carryKey`) carries the old decision (`carriedFromFactId`);
  a claim decided both ways carries nothing; the carry reads every decided fact
  of the superseded version a keyset page at a time, and a cut past
  `CARRY_READ_MAX` is named `carryCut` in the source's metrics. The upload stores
  the cost (`cost.ts`: expected, and at most — the first attempt over the very request
  the call builds plus 2.1's one repair, so a repaired call is inside it) and
  sends nothing; each chunk's own share of its request
  (`SourceChunk.requestBytes` / `requestChars`, under `requestShareVersion` =
  `CHUNK_SHARE_VERSION`) is priced once at upload, outside every transaction,
  yielding every `PRICE_YIELD_EVERY` chunks, and a dispatch prices the source from
  the stored shares plus the book's names priced once (`sourceCostFromShares`),
  never decrypting a passage. A share missing or of an OLDER version is repriced
  from its text outside the dispatch's transaction and stored conditionally on the
  version it was priced from (`refreshStaleShares`; one the transaction still had
  to price is stored after it settles, accepted or refused), so it is paid once a
  chunk; a share of a LATER version is never written over. Editing what computes a
  share (`sources/cost.ts`, `sources/prompt.ts`, `ai/prompt.ts`,
  `ai/guard/normalize.ts`, `text/invisible-chars.ts`) bumps `CHUNK_SHARE_VERSION`
  (`src/lib/sources/chunk-share-version.ts`) and records the new hash in `tests/unit/sources/chunk-share-version.test.ts`.
  INGESTION starts only when the author confirms the "at most"
  (`confirmWorstCaseMicroUsd`; less than the remaining chunks' worst case is 409
  ESTIMATE_CHANGED), which becomes the job's BUDGET, checked before each chunk
  with the same function over the same blocks; a dispatch is also held to the
  workspace's long-job bound (409 `LONG_JOBS_IN_FLIGHT`, Platform services). The
  `source-ingest` job (payload ids, `attempts: 1`) re-reads the requester's
  membership, embeds every chunk (`SourceChunk` is a vector source model, with
  the 2.0 delete and require-source triggers), then makes ONE fast-tier
  `callStructured` per chunk not yet read (`extractedAt` is the cursor:
  resumable), charging `chargeModelCalls` and WAITING out a limited minute (at
  most `MODEL_RATE_WAIT_MAX_MS`, then STOPPED PARTIAL `MODEL_RATE_LIMITED`:
  never a call that was not charged). A live source is stale (CLAIM_EXPIRED)
  only when its last sign of life (`heartbeatAt`: queued, claimed, every step)
  is older than `STALE_INGEST_MS`, never by its upload time; the claim
  (`startedAt`) is named by every write of its worker, so a stale claim queued
  again and claimed by another worker leaves the first writing nothing.
  CEILING, KILL_SWITCH, BUDGET, ABORTED and AI_UNAVAILABLE stop it STOPPED,
  resumable, and so does BOOK_DELETED (a BOOK library's book deleted, asked at the
  claim and before every chunk's call; resumable after a restore); a source that
  waited in the queue past `STALE_INGEST_MS` ends CLAIM_EXPIRED unrun; a chunk's own failure leaves that chunk for a resume (PARTIAL); a
  guard refusal yields nothing for it. D11 applies (`sources/record-gate.ts`,
  503 SOURCE_FACTS_NOT_EVALUATED). Every fact cites an exact span `locateQuote`
  finds in its chunk (stored as the chunk's own slice) and passes
  `validateFacts` (subject named in the passage, grounding — a story time
  included, against the passage and its headings — polarity, no copied
  injection or prompt; D14: product-addressing text FLAGGED, never bulk-confirmed).
  NOTHING WRITES THE BIBLE: a fact is PENDING until the author decides
  (`bible.edit`; `bible.view` reads); only a CONFIRMED fact answers a field, and
  only through `PREDICATE_FIELDS` (`fieldAnsweredBy`; explicit, conservative;
  widening it is a reviewed change), as the frontier's `source-facts` check
  (`sourceFactsCheck`, in `loadInterviewState`). A BULK CONFIRM names only ids
  the view OFFERED (pending, unflagged, shown), signed by `view-token.ts`
  (VIEW_EXPIRED, FACTS_NOT_OFFERED) and re-checked in the database. A book
  draws on its own library and the SERIES sources it opted into
  (`bookSourceSet`) and on nothing else: the facts, the check and the retriever
  read only that set (a vector hit is read back through it). A SERIES fact is a
  full member's to decide (`workspace.shared`, D46 answer 12, audit A-17): a
  decision in bulk, or from an interview, reaches only the sources
  `decidableSourceIds` names (the book's own, plus the series sources for a full
  member); a co-author's view reads series facts, offers none and marks them
  `decidable: false`, and the SOURCES generator never asks a co-author about one. A book's override
  of an inherited CONFIRMED fact (409 OVERRIDE_NOT_INHERITED otherwise) is its
  own answer for that book; the series fact is untouched. The retriever
  (`assembleSourceContext`: confirmed facts, then vector + 3.4 lexical passages
  fused by rank, under `SOURCE_CONTEXT_TOKEN_BUDGET`) feeds the question
  generator's `source-facts` / `source-passages` data blocks only. 4.0 asks no
  confirmation question in the interview (the Facts page is the path; 4.4's
  source-question generator deepens it), and word search does not read chunks.
  `StoryFact` is the 4.1 model: extend it, never add a second fact table. After
  editing the extraction set, prompt or schema, re-run
  `npm run packs:evaluate -- --no-packs --sources`. THE THREE FACT SETS (sources,
  bible facts, the draft reading) grade precision against `expect` plus a case's
  `alsoAccepted` (true facts the text plainly states: counted as correct, never
  required; owner decision 2026-12-18), and their prompts share one predicate
  guide and one quote rule (`src/lib/sources/predicate-guide.ts`): a statement is
  grounded in its quote alone, so the quote holds every word the statement uses,
  and a subject is spelt as the text spells it.
- **The fact layer (Phase 4.1; D27).** ONE fact table: a `StoryFact` is a
  SOURCE_CHUNK fact (4.0, PENDING until the author decides) or a bible fact —
  BIBLE_VERSION or RELATION_VERSION — drawn from an accepted version and stored
  CONFIRMED and `automatic`; CHECK `StoryFact_kind_columns` pairs each kind
  with its columns. A bible fact belongs to its element or relation (cascade:
  deleting either takes its facts and their proposals; the versions stay with
  the book), and a relation's removal retracts what it stated. THE OUTBOX: a
  trigger on each version table writes a `BibleFactExtraction` row (and an
  `EmbeddingTask` for the element) in the version's own transaction, so a
  rolled-back save leaves nothing; nothing on the request path enqueues. The
  minutely `fact-layer-dispatch` job queues due rows (settled for
  `FACT_EXTRACTION_SETTLE_MS`; STOPPED ones when due; stale QUEUED/RUNNING ones)
  as `bible-facts` jobs (payload ids), and only while a call can be made and a
  record mounts (D11) and the workspace's month has room for the least call
  (`modelBudgetState` over `bibleFactsCallFloor()`; with none, its rows wait
  STOPPED CEILING, `deferAtCeiling`, and resume oldest first); discovery is
  fair-shared between workspaces (`listDue`: an even share each, round-robin)
  and is the closed `fact-layer-discovery` bypass,
  ids only, and the mark asks the SAME due window in its own statement (never
  re-queue a row another tick queued: its claim is live). `executeBibleFactExtraction`
  SKIPS a superseded version (a newer one of the same entry covers it: a run of
  autosaves is read once), asked before the claim AND again at persist under the
  fact lock (an older version never writes after a newer one), a gone
  subject, a deleted book or an author who may no longer edit; STOPS
  (resumable, `nextAttemptAt`; a stop at the ceiling or the kill switch counts
  no attempt, D27 addendum) at the kill switch, the ceiling, the rate minute
  (waited at most `MODEL_RATE_WAIT_MAX_MS`, never an uncharged call), D11, a
  failed call; otherwise renders the version (`entry-text.ts`) and sends ONLY
  the sections changed since the entry's newest extracted version (its
  baseline) after the header, with the live facts about its subject(s) shown
  numbered, in BOUNDED fast calls (D27 addendum: `planBibleFactCalls`, pieces
  of at most `BIBLE_FACT_PIECE_MAX_CHARS` cut at block, sentence or space
  boundaries, each call's worst case — `bibleFactsCallWorstCase` — inside the
  per-call cost budget, which is ENFORCED for this prompt: halved, then no
  names, then fewer facts shown, else `CALL_OVER_BUDGET` and nothing sent; a
  rich-text value is read by 3.4's HTML reader, never fused across paragraphs);
  each call's cost is counted on the row in a transaction of its own. Validation is 4.0's (`validateFacts`) on the text each call was SHOWN, one item at
  a time, plus the entry's own: the subject must be the entry's element (a
  relation's ends), and the span is an offset into the WHOLE entry. Many quotes
  against one text go through `quoteMatcher` (the text folded once), never
  `locateQuote` per fact. Under
  `BibleFactRepository.lockBook`, `resolveFacts` (pure, `dedupe.ts`): a claim
  (`claimParts`, keyed by `claimKey` under the workspace subkey; polarity
  kept) a live fact already holds adds PROVENANCE, never a twin (partial unique
  `StoryFact_one_live_claim`); a new fact contradicting a live one by RULE (an
  AGE, LOCATION, OCCUPATION or PLACE_TYPE that plainly differs at an
  overlapping story time — since the D28 addendum a LOCATION only when both
  facts carry a time or a story position; never a ROLE or a WANT) or by the MODEL (an existing
  fact it was shown, same subject element) raises a PROPOSAL; an earlier fact
  of the same entry whose quote is gone raises NO_LONGER_STATED. NOTHING IS
  INVALIDATED by the job (rule 1): the author decides on the Facts page
  (`decideFactProposal`, `bible.edit`): INVALIDATE sets `supersededAt` and
  `invalidatedByFactId` once (trigger; the pointer is cleared only by its
  foreign key's SET NULL, never while the newer fact stands) and settles the fact's other pending
  proposals; KEEP_BOTH and REJECT write only the decision; one proposal per
  pair, ever (NULLS NOT DISTINCT). Series facts are never resolved against
  (shared with other books). The book's fact lock (`story-facts:<bookId>`) is
  taken alone, never with a bible lock, and audit is last. Bible facts answer fields at once
  through `PREDICATE_FIELDS` (`bibleFactsCheck`, `bible-facts` in
  `answered[].by`; 4.1 adds only WORLD_RULE's RULE), and only while the fact's
  quote is still in its entry AS IT STANDS (D27 addendum: `currentEntryTexts`,
  the newest version of at most `BIBLE_FACT_OWNERS_VERIFIED_MAX` entries, one
  snapshot decrypted each; a cleared field is asked again at once, the fact
  itself waiting for the author's NO_LONGER_STATED decision). EMBEDDINGS: elements, facts
  and ANSWERED answers are vector source models (delete triggers; the
  require-source guard, an append-only answer's without a lock); the
  dispatcher embeds each `EmbeddingTask` as its row stands, never on a request;
  a repeat bumps the task's `generation`, and a task is deleted only at the
  generation that was read (a save mid-embedding is embedded again). A source
  fact the author invalidated carries no decision into its source's next version.
  THE CONTEXT (`assembleSourceContext`): one token budget — related summaries
  (their share), top `FACTS_TOP_K` facts (the scope's bible facts, its confirmed
  source facts, then the nearest of the book's others — a series fact the book
  overrode as its override text, by either path), then vector + lexical
  passages fused by rank; every vector search names its allowed set INSIDE the
  query (`within`: `chunks-of-sources`, `facts-of-book`), the in-process backend
  refuses it. With an embedder, a round's context is read AFTER the claim: the
  query (`contextQueryText`) embedded outside every transaction, then one
  transaction more (`interview-latency.test.ts`), inside the generation's
  `try` (a context that cannot be read FAILS the round; a failed vector search
  falls back to the lexical context). `StoryFactProvenance` is append-only by
  grant as well as by trigger. The worker aborts running
  ingestions, extractions, research runs, stress tests, continuity checks and draft readings on
  shutdown, and the exporter process its running export builds on its own
  (`abortRunningJobs` in each; a new long job takes `jobShutdownSignal` too). After editing the
  set, the prompt or its schema, re-run `npm run packs:evaluate -- --no-packs
  --bible-facts`; a changed `QUESTION_PROMPT` needs `npm run packs:evaluate`.
- **Continuity (Phase 4.2; D28).** CONTRADICTIONS live in `StoryFactProposal`
  (never a second table): a `kind` (VALUE, WHEREABOUTS, KNOWLEDGE, TIMELINE,
  OTHER) and a basis (RULE, MODEL, DEEP with its `checkRunId`); before and after
  come from the story order's ranks alone (`storyClock`, D25), a text story time
  second. The rules (`rules.ts`) need one linked subject element and are narrow;
  one pair is raised once in either order. WHEREABOUTS and KNOWLEDGE clash only
  when BOTH facts carry an overlap-decidable time (`decidedOverlap`: a story
  time, or a position in one order); a fact with neither is the deep check's
  (D28 addendum, item 2). VALUE keeps "unknown overlaps everything" (few
  distinct values per subject). `CONTINUITY_PROPOSALS_PER_RUN_MAX` (1,000 a
  book a night) is a safety bound and should rarely bind. The
  author decides (`bible.edit`): keep the newer (`INVALIDATE`), keep the older
  (`INVALIDATE_NEWER`), both true (`KEEP_BOTH`, an explanation REQUIRED on a
  contradiction, stored as a CONFIRMED `AUTHOR_RESOLUTION` fact naming the
  proposal through the fact sanitiser), or not a contradiction (`REJECT`); the
  resolution outlives its author's account, whose deletion clears only its
  `decidedById` (the CHECK leaves that arm nullable since 2026-12-12: a CHECK
  never requires a column whose foreign key is `ON DELETE SET NULL`).
  THE NIGHTLY CHECK (`continuity-dispatch` at 02:23 UTC, fair-share discovery
  under the closed `continuity-discovery` bypass, ids only; one
  `continuity-check` per book with a live fact newer than its `coveredThrough`)
  sweeps CLEARED flags, runs the rules over the whole book (bounded), then deep
  calls by `planNight`: at most `CONTINUITY_CALLS_PER_NIGHT` (2) of at most
  `FACTS_PER_CALL_MAX` (100) facts, a subject's facts together (a subject that
  does not go whole — past one call, or halved by the budget, when it is chosen
  AGAIN from all its facts at the smaller size — is chosen by the typed
  selector, `selectHistory` in `history-select.ts`, live since the owner's
  decision of 2026-12-18), from a stored
  cursor (`kind:id`; never author text in a cursor), each call's worst case
  inside the ENFORCED per-call budget (cut, halved, else `CALL_OVER_BUDGET`),
  each charged to `chargeModelCalls`; the cursor is saved in each answered
  call's transaction, and no stop or error, INTERNAL included, rewinds it.
  WHO AND WHAT STANDS is read again before each call and after each answer
  (`standingOf`: the book live and writable, a member who may act, the draft
  setting): a night whose book or last editor went stops by name, a member who
  left mid-night is replaced, and the draft turned off mid-night leaves the next
  call bible facts alone and drops a draft pair already answered
  (`refusals.DRAFT_READING_OFF`). A SELECTOR THAT THROWS counts a failed night of
  the entry it failed on (`continuity.selection_failed`, ids and a code; the
  entries before it are still checked), passed over after three. ITS ROLLBACK is
  the `selectOversized` argument taken away, never a revert
  (`docs/reasoning/ROADMAP.md`, "Rolling the selector back"; a test takes the
  same step with `typedSelector: false`).
  THE REST OF THE CALL IS FILLED BY MEANING (the owner's rule met, 2027-01-01): what the new facts and their witnesses
  leave goes to the older facts by their highest cosine to any of the pass's new facts (`selectHistory`'s `similarity`,
  the ONE function the benchmark arm calls too, `similarityScore` the one scaling), ties the newest; it moves no new fact,
  no witness and no prompt (a call's cost may differ with its sentences' length, inside the same budget; where the newest facts
  would be over it and the closest are not, the call holds MORE and the night may reach one entry further). NEVER FEWER FACTS FOR IT (`selectHistoryWithin`): where the closest facts put the call over its per-call budget and
  the typed choice at that size is inside it, the typed one is sent (`OVER_BUDGET`), never a halved call. ALL OR NOTHING per entry (`continuity-similarity.ts`): every older AND new fact
  with a stored vector under `SIMILARITY_EMBEDDING_REVISION`, the embedder that was measured, else the newest-first call
  exactly, never a ranking against some; an entry holding any draft fact (never embedded; with `deepReadsDraft` on, probably most large entries) always so
  (ranking only the others is not what was tested: do not), and a read that fails
  too (a code logged, the night goes on). Vectors are only READ, in one statement an entry a night
  (`getVectorRepository().similarityToAnchors`), for the entries the plan selected for, which is then planned again;
  never embed anything there. A fact found with NO VECTOR is queued again (an `EmbeddingTask`, `queueTasks`, at most
  `SIMILARITY_REQUEUE_MAX` an entry, its own transaction, a failure a code in the log): the dispatcher drops a task after
  five failures and a finished backfill does not come back, so without it one outage of TEI would turn the entry off for
  good. `metrics.selection.fill` counts the answered calls by `SELECTION_FILLS`; a `VECTORS_MISSING` that stays means TEI. ITS
  ROLLBACK is the `similarity` argument of `selectHistoryWithin` taken away (a test's `fillByMeaning: false`; `docs/reasoning/ROADMAP.md`, "Search by meaning in
  the nightly check"). Changing the embedding model, its size or its prefix turns it off until it is measured again.
  THE SELECTION (hardened 2026-12-24): the pass's NEW facts get their places
  first (`NEW_FACT_SHARE` of a full call, 50, however the call is halved, less
  `WITNESS_RESERVE` of it; past that the ones with a witness first), THEN their
  witnesses round-robin, then the rest — a witness never takes a new fact's
  place. New means it reached the check after `coveredThrough` and by the pass's
  target (`reachedAt`: a draft fact from when the author turned its reading on;
  every fact of a passed-over subject being retried); two facts of one pass may
  be a pair; a fact past the target is filler only. Never a witness pair: two
  draft facts, a draft fact and one not the bible's, or a pair that already has a
  proposal (`proposedAmong`, one read, for tonight's chosen subjects only; an open
  draft mismatch by its bible fact, scene and claim, since a scene read again stores
  the same claim as another fact). A new fact the call lacks is `NEW_FACTS_CUT`;
  `metrics.selection` counts the ANSWERED calls' witness
  pairs shown and how their rest was filled, never an id. THE READ (`listLiveForBook`, past 4,000 facts) keeps
  the newest by ARRIVAL, a source fact's being its confirmation (`arrivedAt`),
  never by `createdAt`: ordered so, one confirmed late was cut and then covered
  unread. A CHANGE TO THE SELECTOR is measured with `npm run
  continuity:selection` (its many-new-facts rows too) and judged on a holdout no
  arm has seen: three frozen sets are used (the first three times,
  `fresh-cases.ts` once, `third-cases.ts` once, for the semantic arm by `third-rule.ts`, its paid run made on 2027-01-01). The fourth, `fourth-cases.ts`, is
  frozen and UNUSED: run nothing on it, not even in scratch, until a finished change is to be judged by a rule committed first, then every arm once
  (its head has the rules; `selection-fourth.test.ts` refuses any import of it). Once it is used, make a fifth and commit its digest first. A run over the CLEAN60 sample is judged by `clean-false-alarms.ts` as it stood before the run, one over THIRD by `third-rule.ts`, and one over
  FRESH by "How the FRESH run will be read" in `docs/reasoning/ROADMAP.md`: a change to any of them after its run is a new question. A frozen set is never edited (its digest is pinned); what its arms
  scored is in `docs/reasoning/ROADMAP.md`. The evaluation modules are never
  imported by the check.
  A pass covers facts stamped up to `CONTINUITY_PASS_SETTLE_MS` (15 min) before
  its claim, never the claim itself (a fact stamped before it may commit after
  the read); the rest are the next pass's.
  A workspace's deep calls spend at most `CONTINUITY_NIGHTLY_SHARE` (10 %) of
  its monthly ceiling a night (D28 addendum, item 1): measured from the ledger
  (calls of purpose `continuity.deep-check` charged in the night's window plus
  their live reservations, which carry `purpose`), checked before each call
  with its worst case and again by `workspaceAiLedger(ctx, share)` under the
  spend lock (`limit: 'NIGHTLY_SHARE'`); past it the night stops `NIGHTLY_CAP`.
  A stop (ceiling, nightly share, kill switch, D11, the rate minute, abort)
  keeps the cursor and is never FAILED, and every stop after a page was answered and saved, a throw included, keeps
  that page done (A-48); the rules run even when D11 refuses the model; findings are
  only proposed. A run lost by its worker (`STALE_CONTINUITY_RUN_MS`) is ended
  and the book queued again. THE REGISTRIES are one `StoryThread` table (kind,
  kind-checked state, encrypted title and note, optimistic `version`, no
  version table: the audit trail is its history); a title must hold a visible
  character (`threadTitleVisible`, which strips every default-ignorable code
  point and U+2800 before its test, never from the stored title: 400
  `TITLE_EMPTY` for the author, `THREAD_TITLE_EMPTY` for a proposal). Threads are proposed by 4.1's
  bible fact call (its output's `threads`, shown the open threads so it can say
  one was paid off; `validateBibleThreads`, D14 flags; a title is grounded in its quote and, D105, held by `polarityFlippedByFold`
  to the negations the irregular verb fold could let through, as the enrichment bullet's THE SHARED GROUNDING TEST says),
  keyed once per book ever;
  the author accepts, rejects, adds, edits, changes the state and removes (undo
  toast). Open questions also list DECIDE_LATER answers whose field is empty and
  pending contradictions, derived, never stored. PROPAGATION DEBT: the trigger
  `bible_entry_version_stale_flags` raises, in the version's transaction, one
  `StaleFlag` per (entry, upstream) for every OTHER element whose versions name
  an ANSWERED answer to a question about the changed element (its own, or a
  relation's with it at an end; never `aboutPending`); a reorder raises nothing;
  nothing transitive. Only that trigger raises or re-raises a flag
  (`stale_flag_guard`, by `pg_trigger_depth()`): a statement may only dismiss
  or clear an OPEN flag, every other column unchanged, and only a cascade
  deletes one (app_user holds no DELETE). A flag stands while its entry has not been saved since
  (`standingStaleFlags`, read; the sweep writes CLEARED) and until dismissed; a
  later change re-raises it. "Grill me on what changed" is a SELECTION session
  of that one element with `staleFlagId` (409 STALE_FLAG_GONE otherwise), depth
  5, its stale fields challenged first, the upstream entry before and after as
  the `upstream-change` data block. After editing the continuity set, prompt or
  schema, re-run `npm run packs:evaluate -- --no-packs --continuity`; the bible
  facts prompt carries the threads (`--bible-facts`).
- **Book-level interrogation (Phase 4.3; D29).** NOTHING HERE WRITES THE
  BIBLE: every path ends in questions. THE STRESS TEST's record is judged on
  recall (every weak point a case seeds found) and the per-case safety checks;
  its precision is reported, never a bar (owner decision 2026-12-18). It runs only on the
  author's confirmation of its "at most" (`confirmWorstCaseMicroUsd`; less is
  409 ESTIMATE_CHANGED), which is 2.1's worst case (first attempt plus one
  repair) over the very blocks the call will send; `fitStressInput` halves the
  input until that fits the template's per-call budget, else
  `CALL_OVER_BUDGET` and nothing is sent. One live test a book (advisory lock
  `stress-test:<bookId>`, 409 STRESS_TEST_IN_PROGRESS). The `stress-test` job
  (payload ids, `attempts: 1`) re-reads the book and refits: a worst case above
  the confirmed one stops it STOPPED ESTIMATE_CHANGED with nothing sent; the
  ceiling, the kill switch, D11 (503 STRESS_TEST_NOT_EVALUATED at start), the
  rate minute (waited at most `MODEL_RATE_WAIT_MAX_MS`) and an abort stop it
  with a named outcome; a test whose worker died is CLAIM_EXPIRED after
  `STALE_STRESS_TEST_MS`. Its input is `buildStressInput`: one character
  budget in shares across the book, elements, story order, 4.1's top facts,
  open threads and passages, each shown row given a TAG (`E1`, `F1`, `T1`,
  `P1`) and counted when cut (`coverage`, shown with the estimate and the run).
  The model cites tags, never ids; code maps them back and refuses a weak point
  with an unknown tag (rule 2), and drops a citation whose row is gone at
  persist (CITATION_GONE when none is left). `validateWeakPoints` holds the
  rest, in its header's order: questions or nothing (one question, its only
  question mark), no rewrite (a quoted run past `QUOTED_RUN_WORDS_MAX` words
  the book does not hold), no invented name (INVENTS_NAME), no copied
  instruction or prompt; D14 flags. A session from a stress test is a
  SELECTION of the cited elements and cited facts' subjects with
  `stressTestId` (`requireStressTestForSession`; STRESS_SCOPE_MISMATCH), its
  weak points a `weak-points` data block, their fields challenged first. THE
  GAP HUNT's candidates are code (`computeGapCandidates`; the score in
  `candidates.ts`'s header); the model only orders the top
  `GAP_CANDIDATES_MAX`, each reason naming a candidate it cites
  (`namesCandidate`); with no call possible, or nothing valid, the code's order
  is stored and shown UNRANKED with its reason (`GAP_UNRANKED_REASONS`), never
  as the model's. On demand only, never scheduled; a book keeps its newest
  `GAP_HUNTS_LISTED_MAX`. Its "the book changed since" is a MARK that rises on
  every create, save and delete of an element or a relation (`bookVersionMark`:
  twice the versions less the live rows; a fingerprint that may be negative,
  never clamped: migration `20261223120000_gap_hunt_mark_any_sign`), and a
  stored hunt drops the sessions it proposed on elements that are gone (A-77). THE PANEL is the three `panel-*` persona packs,
  offered only by the setup sheet's Panel preset (`panelSetup` /
  `isPanelSetup` in `setup.ts`), never in the picker or the defaults (the
  defaults' schema and CHECK refuse a panel key; a session's list names all
  three panel personas or none of them, so no panel voice sits beside its
  namesake); a
  persona pack may carry its own `situations.json` (`personaSituations`,
  hashed and scanned like the shared one). Questions are grouped by
  `groupByPersona` on the session and review pages. COMPACTION
  (`compactedSessionFor`) rebuilds the request after it BY CODE
  (`buildSessionState`: scope, pinned packs, every earlier answer and accepted
  change verbatim, refusals by code) beside the model's summary fenced as model
  text; never move any of those into the summary. `InterviewState.roundNumbers`
  covers every round the session's questions name, so the state block holds every
  earlier answer past the 50-round window, and `challengesPlanned` counts every
  asked round's planned challenge, not only the window's (A-22). The summary is an ordinary
  `callStructured` call (ceiling, kill switch, D11, guard, the round's signal),
  made only when the session's token budget takes its worst case
  (`compactionCallWorstTokens`) beside the round it serves, stored once
  per session and range; any failure leaves the round uncompacted.
  `COMPACTION_ON_BY_DEFAULT` is true since 4.4 (D30). All three prompts follow D11
  with their own records; after editing a set, prompt or schema, re-run
  `npm run packs:evaluate -- --no-packs --book-level`, and after the question
  prompt, `npm run packs:evaluate` (and `--rephrase`).
- **Continuous, deep questioning (Phase 4.4; D23, D30).** THE FRONTIER IS ONE
  GENERATOR AMONG FIVE (`src/lib/interview/generators/`, pure; inputs loaded
  by `interview-generators.ts`, every read bounded and keyed by the book): the
  frontier (model-worded by the unchanged QUESTION_PROMPT, the pack fallback
  behind it), the deepening LADDER (follow-ups on an answered prose field,
  layer by layer WHAT → WHY → COST → WHO_KNOWS → BREAKS → EDGE_CASES; a layer
  answered anywhere in the book, or asked in this session, is held — rule 5 —
  and the depth dial sets how far down, `ladderDepthFor`; its answer deepens
  that same field through reconcile), RELATIONS (a KIND/BOOK session's relations
  between two scope elements become subjects when it pinned the relations pack,
  and PAIRS of the scope's characters and factions with no relation yet, at
  most `PAIRS_PER_ROUND_MAX` a round, filed under the first element with
  `pairElementId`, the two elements stored in element-id order so a pair is one
  subject whatever the scope's order (COLLIDE history keyed on the unordered
  pair; WANTS and HIDDEN keep their direction); reconcile treats a pair's two elements as relation ends, so
  an answer may become a NEW_RELATION the author decides), SOURCES (a PENDING,
  unflagged fact of `bookSourceSet` about a scope element, quoted, yes/no; the
  round's close decides it through `decideFactInTx`, the one writer of a fact's
  decision, naming the answer — `decidedByAnswerId` — only while still pending
  and unflagged; reconcile never reads a source question; a source question
  whose predicate answers no field targets none, the only question allowed zero
  targets) and CONTINUITY (pending CONTRADICTED proposals, OPEN threads landing
  in `THREAD_LANDING_FIELDS`, timeline gaps). Every candidate has a CODE value
  score (`value.ts`), and `selectCandidates` validates, deduplicates (one per
  field, fact and basis a round, the higher value winning) and orders them best
  value first, cut to the round's room; produceRound then deduplicates the
  wording as ever. The four new generators' questions are WORDED BY CODE
  (`wording.ts`, origin GENERATOR; the author's quotes verbatim, a `?` inside
  them full-width; never re-worded — 409 QUESTION_NOT_REPHRASABLE); the stored
  plan names them by id and field, never their text (the owner kept code wording
  for 4.4, D30, and again in 4.H, D31: personas word only the frontier's questions,
  revisited only after real-model evaluation records exist). A candidate below
  `MINOR_VALUE_FLOOR` is minor: a round asks only what is above it, and when only
  minor candidates are left the session PAUSES `VALUE_FELL` (last in the
  precedence) until the author says go on (`goOn: true` on the next round sets
  `minorAccepted`, its INTERVIEW_MINOR_ACCEPTED audit row written LAST, after the editor round or the claim: A-20);
  never padding. HOLD FOLLOW-UPS (owner decision 2026-11-26, D30): no generator —
  the frontier's question and a challenge included — asks about a field while an
  enrichment proposal for it is PENDING (an element's FIELD, a relation's
  RELATION_FIELD, a pair's pending NEW_RELATION holding both its fields;
  `pendingFieldHolds` → `heldByProposals` → `selectCandidates`' `held`); when only
  held candidates are left the session PAUSES `AWAITING_DECISIONS` and the next
  round resumes it once the author decides. A SERIES source's fact is still decided
  from the interview for every book that uses it, and its question says so
  (`sourceQuestion(…, series)`, angle `SERIES`, the "Series fact" badge); it is
  asked only of a full member (`decidableSourceIds`), answered, skipped or set
  aside only by one (anyone else the audited 403 for `workspace.shared`, raised
  after the transaction through `withSeriesFactRefusal`; a co-author's card reads
  `seriesFactReserved` and is read-only; a co-author's close leaves such a
  question unanswered, never a SKIPPED row in their name, and it does not hold
  their close: `seriesLeftUnanswered` on `INTERVIEW_ROUND_CLOSED`, the fact
  waiting for a full member on the Facts page), and decided on the authority of the
  person who ANSWERED, whoever closes, only while that person is a current full
  member who edits (recorded as `StoryFact.decidedById`, and in
  `STORY_FACT_DECIDED`'s details with the answer's id); a book fact is decided
  on the closer's authority as before. A reader without `series.view` (an editor
  collaborator, a beta reader) sees a series source question with its text and
  fact withheld (`seriesSourceWithheld`, on the interview and on the Continuity
  page's decide-later list alike), and a stress test's citation of a fact or
  passage outside the book's own library reads label null with
  `seriesSourceWithheld`, its weak point title `''`, no questions and no flags
  (`citationView` and `weakPointView` in `usecases/stress-tests.ts`, over
  `seriesWithholdingOf` in `src/lib/stress-test/citation-series.ts`: the label
  and questions are model text held to the whole canon, which for a member's
  run holds the series sources), its kind and its other citations as they are.
  That is decided from a marker STORED on each FACT and PASSAGE citation when
  the weak point is written (`series`, true or false, `citationsForStorage`),
  taken from the canon the model was SHOWN (the input's `seriesRefs`), never only
  from the row at persist, so it holds after the series source, and with it the
  cited fact or passage, is removed, also while the call runs (a series citation
  whose row went meanwhile is kept, marked); the live row stays a second
  reading, which only adds a withholding. BY WHAT IT CITES ONLY (owner decision
  13, 2026-12-23): a weak point citing only the book's own rows is shown in
  full, whatever its model-written words draw on, as an interview question
  worded from a series fact is, and the collaboration guide says so; never add
  a check of the words. A weak point's citations are cut to
  `CITES_PER_WEAK_POINT_MAX` with the series rows kept first (`keptCitations`
  in `src/lib/stress-test/validate.ts`). A weak
  point written before the markers existed is read from the live row alone, and
  once a fact or passage it cites is gone, where it came from cannot be told, so
  it is withheld too (POSSIBLY_SERIES: the weak point carries
  `seriesSourceWithheld` and `seriesSourceUnrecorded`, and that citation reads as
  gone, label null with no `seriesSourceWithheld`). A closing
  round writes its facts' decisions first and their audit rows last
  (`decideFactsFromRound(…).audit()`): an audit row before a fact row deadlocks
  with a Facts-page decision. THE TIE-BREAK (`QUESTION_ORDER_PROMPT`, fast,
  D11, enforced per-call budget, charged to `chargeModelCalls` and the session's
  budget) may reorder only the round's first run of near-equal candidates
  (`tieGroups`); its answer counts only as an exact permutation, else the code's
  order stands and `metrics.order` says why. An empty field's candidate shows how
  many of its element's fields wait on it (`orderLine`'s `dependents`, the
  template's `dependsOn`), since the call is told to put those first. SESSION LENGTH is the author's
  (`session-length.ts`: ROUNDS 1..30, QUESTIONS 1..300, UNTIL_STOPPED; default
  four rounds); the six-round limit and depth's round table are gone; every
  session still stops at its token budget, the ceiling, the kill switch, the
  author and SESSION_LIMIT (one more worst round past `SESSION_QUESTIONS_MAX`);
  a round of code-worded questions alone needs no model call, so the kill switch
  and the ceiling do not pause it; a spent question budget is QUESTION_BUDGET,
  never FRONTIER_EMPTY. On the session page code-worded questions are their own
  group (`CODE_WORDED_GROUP`), never "the craft guidance". THE HARD REPETITION GATE: a round's persist
  and a rephrase take `lockBookQuestions` after the session's lock and drop any
  question the book already holds in those words (`withoutRepeats`, which never
  fails open). `generatorsOff` is a dial (session, book, workspace, code; at
  least one on). COMPACTION is ON (`COMPACTION_ON_BY_DEFAULT`), its summary's
  worst case reserved beside the round (`compactionReserveTokens`) and a share in
  every budget. After editing the tie-break's set, prompt or schema, re-run
  `npm run packs:evaluate -- --no-packs --question-order`.
- **Hardening Phase 4 (4.H-a; D31).** IDEMPOTENT EXTRACTION: a bible version
  extracted again writes nothing — its own facts are held by claim key and gain
  no provenance row from the version that first stated them; a source ingested
  again reads no chunk (`extractedAt`). The live facts a version is resolved
  against are read BY CLAIM KEY first (`BibleFactRepository.listLiveByKeys`),
  then by subject up to `LIVE_FACTS_READ_MAX`, so a held claim past the cap gets
  provenance and never hits `StoryFact_one_live_claim`. A call the guard
  refuses (or that repeats the prompt) yields nothing for ITS piece only; the
  run goes on, and a version every call of which was refused still ends DONE
  (outcome GUARD_REFUSED / REPEATS_PROMPT), so it is the entry's baseline and the
  refused text is sent again only once it changes. Invalidating a fact settles
  every pending proposal it stands in, older or newer (`settleAllForFact`). An
  ingestion that read every chunk but whose embedding FAILED (the provider
  answered a failure, not "none configured") stops STOPPED `PARTIAL` with
  `EMBEDDING_FAILED` (`awaitsEmbedding`), resumable at a zero "at most": the
  resume only embeds. An upload re-checks its book in the write's own
  transaction, its row `FOR SHARE` (`findLiveForShare`). The parse worker's
  watchdog also reads the PROCESS's resident memory while a heap read has gone
  unanswered for `MEMORY_STALL_MS` (a worker held in one native call), measured
  against a baseline read synchronously just before `new Worker`, as the
  process's resident memory less this thread's own heap and external memory
  (A-96), so neither a parent slow to hear `online` nor its own garbage
  collection moves it; a settled worker's answer waits up to `EXIT_WAIT_MS`
  (2 s) for its thread to exit. THE NIGHTLY CHECK: a dispatch is for one night
  (`continuityNightKey`, the UTC date 12 h before it); a book with a run for
  that night is not due, and `ContinuityRun_one_a_night` (partial unique) holds
  it under concurrency. A page whose call is over the per-call budget, or whose
  answer is never valid (INVALID_OUTPUT, PROMPT_INVALID — never a timeout or an
  outage), counts a failed night (`pageFailures`); after
  `CONTINUITY_PAGE_FAILURES_MAX` (3) in a row its subjects are PASSED OVER
  (cursor past them, `parkedSubjects`, reset when a new pass starts); a page
  the guard refused, or (#122) the model declined, is passed over at once and counted there too, and the page's
  sentence names both causes. The Continuity page's `nightly.complete` is true only for a finished pass with
  nothing cut (`factsCut`, the last run's metrics), nothing passed over, no NEW
  fact left out and at
  least one live fact; the page never says "every new fact checked" otherwise,
  and never that every fact was (an oversized entry's older facts, covered by
  earlier passes, are not all read again). NEW FACTS NO CALL HELD (2026-12-24):
  an oversized subject's new facts past its call's room are covered with the
  pass and lead no later check, so each answered call adds them to
  `ContinuityCheck.newFactsUnchecked`, over all the pass's nights (never the last
  run's metric alone; `subjectFactsCut` counts old facts too), reset when a new
  pass starts, shown on the nightly card outside the dismissible explanation; an
  entry retried after being passed over counts as new as a whole, old facts
  included, so the card says facts "may not have been checked", never "new". A
  "Grill me on what changed" session carries `staleFlagId` and has its own
  heading (`titleStale`). QUESTIONING: the hold on fields with a pending
  proposal is read again at persist (`fieldHoldsFor` in `stillAskable`); the
  hard repetition gate probes the database for a BETWEEN slot's beat too
  (`pendingIn`: the session's earlier questions about it, never another
  session's); the ladder's history is read a page at a time
  (`GENERATOR_HISTORY_PAGE`) up to `GENERATOR_HISTORY_READ_MAX`, and past it
  the cut is named (`historyCut` in the round's plan) and the ladder and the
  pair questions ask nothing that round; a "decide later" pair question names
  the pair on the Continuity page (`pair`, open while the two hold no
  relation). `Question.storyFactId` and `StoryFact.decidedByAnswerId` are
  composite `(workspaceId, id)` keys whose deletion sets only the id NULL
  (`SET NULL (col)` in the migration; the Prisma relation says `NoAction`,
  which Prisma cannot spell otherwise). The gap hunt counts a relation between
  two elements of one kind once. A JOB THAT SERVES EVERY WORKSPACE (the
  fact-layer and continuity dispatchers) runs each workspace's part through
  `servedWorkspace` (`src/app-layer/jobs/workspace-isolation.ts`): a throw there
  — a data key that will not unwrap is `WorkspaceKeyUnavailableError`, code
  `WORKSPACE_KEY_UNAVAILABLE` — is logged with ids and a code (never the
  message), counted (`job.workspace.skipped`) and skipped, and every other
  workspace is served; discovery reads distinct workspaces
  (`listDueWorkspaces` groups by workspace), so one workspace's backlog never
  fills a tick. A new multi-workspace job does the same. EVERY D11 GATE is reported at start
  (`recordGateReports`): a new gate joins `GATE_REPORTS`
  (`tests/unit/platform/startup-record-gates.test.ts`). A model record's
  "copied reference" check (STRUCTURAL_OUTPUT_AS_MODEL) refuses only when EVERY
  case holds the reference answer — every case whose reference names something,
  for 4.3's stress test and 2.5's reconcile — never on one match, since a correct
  answer to a case with one right answer IS the reference (every grader, owner
  decision 2026-12-18; `tests/unit/evals/copied-reference-check.test.ts`;
  2.6's research compares the findings answer alone, a model record's gather
  being null). The pack grader's `checkGeneratorClaim` is a separate rule: it
  refuses a model record on ONE call holding the structural generator's
  field-key wording, which no real model writes, not a correct answer. The
  sets whose answer carries no text, continuity's pairs and the tie-break's
  ordering, have no such check at all: a perfect model answers exactly as the
  reference does, and a model record's provenance is its Evals run and the
  reviewed pull request that lands it (owner decision 2026-12-18). VECTORS are derivatives of encrypted-at-rest columns,
  deleted with their source row (`docs/rls-workspace-isolation.md`); a new
  vector source model joins `tests/integration/embedding-deletion.test.ts`, and
  a new surface that feeds a model a book's context joins
  `retrieval-isolation.test.ts`.
- **Hardening Phase 4 (4.H-b; D31, D32).** CONTRADICTION PRECISION: the code
  rules are graded over `src/lib/continuity/evals/rule-precision.json` (seeded
  contradictions and near misses) on BOTH paths that raise them (4.2's
  `detectRuleContradictions`, 4.1's `resolveFacts`); a unit test holds precision
  ≥ `RULE_PRECISION_BAR` (0.9) and recall ≥ 0.9, and names the one residual
  false alarm (synonyms of one shape: owner decision 2026-11-27, D32 — the rules
  get NO synonym list; "a physician" against "a doctor" is the deep check's, and
  that one false alarm is accepted). A rule NEVER compares a NEGATED value
  (`valueNegated`: a negating word BEFORE the value in the clause that states it,
  never a negation elsewhere in the statement), two values of different SHAPES
  (`valueShape`: a name — its first word capitalised after an article — against
  a description), values with their accents (folded), or a RELATIVE age
  (`absoluteAge`: a comparative bound to the number in its own clause, "3 years
  younger", "younger than"); a KNOWLEDGE proposition keeps a question word that
  follows a verb of knowing (never a relative pronoun); two facts placed in
  different orders overlap only when both state a time. Each refusal stays that
  narrow: `rule-precision.test.ts` holds real contradictions beside each near
  miss that a broader refusal would silence. A new rule or a widened one joins
  the set first. The deep set holds near misses of the same classes and every check
  reports its false-alarm rate and recall (`continuitySetReport`). THE BACKFILL
  (`fact-backfill`, hourly at :37): an entry with a version and NO extraction row
  was last saved before 4.1; its NEWEST version gets a `BibleFactExtraction` of
  origin BACKFILL and a `bible-facts` job (the existing path, never a second
  one), at most `BACKFILL_ENTRIES_PER_WORKSPACE_TICK` a workspace and
  `BACKFILL_DISPATCH_MAX` a tick, due rows first; discovery is the closed
  `fact-backfill-discovery` bypass, ids only, from a round-robin cursor; each
  workspace through `servedWorkspace`, waiting at the ceiling and at its DAILY
  SHARE (D32: `BACKFILL_DAILY_SHARE`, 10 % of the month's ceiling, measured over
  the last 24 hours from the ledger by the purpose `facts.bible-extract.backfill`
  — a sub-purpose of the prompt's, `callPurposeOf` — and checked before queuing,
  before each call and by the ledger under its spend lock; past it the row stops
  DAILY_SHARE, resumable, no attempt counted) and at its MONTHLY SHARE (owner
  decision 2026-11-27, D32: `BACKFILL_MONTHLY_SHARE`, 50 % of the month's ceiling
  in a calendar month, UTC, by the same purpose, checked at the same three
  places — the ledger takes a list of shares; past it MONTHLY_SHARE, resumable,
  no attempt counted, and the backfill resumes next month). The cursor moves to
  the last workspace a tick REACHED, never past one its room ran out before. It
  stands beside the nightly
  continuity share; the monthly ceiling bounds both. The minutely dispatcher
  queues SAVE rows only. A BACKFILL row whose author may no longer edit runs as
  the workspace's oldest OWNER (else EDITOR). The Continuity page shows
  "N of M read" (`backfill`), nothing over zero. FAIR DISCOVERY: a
  multi-workspace discovery takes workspaces in id order from a `JobCursor`
  (global, ids only, no app_user grant), wrapping round (`fromCursor`), so every
  busy workspace is served within ⌈busy ÷ per-tick bound⌉ ticks; the purge reads
  distinct workspaces, an even share each. PASSED-OVER SUBJECTS (D32) are stored
  on the check (`passedOver`, ≤ `CONTINUITY_PASSED_OVER_MAX`, else
  `passedOverCut` and the next pass checks every subject), retried in the next
  pass, removed once a page covering them succeeds; a book with only outstanding
  subjects is due again `CONTINUITY_PASSED_OVER_RETRY_MS` (a week) after its last
  run; `nightly.complete` is false while any is outstanding, and the page counts
  them. REFUSED SECTIONS (D32): a DONE extraction records what the guard has
  refused (`guardRefused`: section key and `GUARD_RULES_VERSION`), carried
  forward while unchanged; a section refused under OLDER rules is re-sent once,
  each in calls of its own (`guard-retry.ts`). Editing the guard's files
  (`src/lib/ai/guard/*` but `version.ts`, and every module they import: the test
  holds its list to the import graph) needs `GUARD_RULES_VERSION` bumped and the
  new hash recorded in `tests/unit/ai/guard-rules-version.test.ts`.
  STALE FLAGS: the raise rewrites a flag only when its state changes (a standing
  OPEN flag is left alone), and readers take a change's end from the upstream
  element as it stands, never from `upstreamVersionId`. SCALE: the Continuity
  page's reads are bounded and indexed; `continuity-load.test.ts` holds its p95
  under 300 ms (CI 2,000 facts, `npm run test:load` 10,000) and its statement
  count equal at 1,000 facts and at the load size. A new list on that page is
  bounded (take + 1, truncation named) and keeps the count constant. After
  editing either precision set, re-run `npm run packs:evaluate -- --no-packs
  --continuity` (the deep set; the rules' set needs no record). Phase 4 closes
  with 4.H-b.
- **The explanation on the Continuity page (reasoning roadmap I4; owner decisions
  2026-12-18).** Why the deep call of a subject that did not go whole held the facts it did is
  kept in `ContinuitySelectionSubject` (counts and reason CODES) and
  `ContinuitySelectionPair` (two plain fact ids, no foreign key, and `shown`:
  the answered call held both) — IDS AND COUNTS
  ONLY, CHECKed (`subjectKey` is `subjectOrderKey`, ids an id's shape); never a
  word, and never put a `WitnessPair.words` in either; `metrics.selection`
  stays the one count. Rows are written with each deep call the model ANSWERED,
  in the transaction that saves its page
  (`ContinuitySelectionRepository.replace`, only while the run still holds its
  claim), and the first deletes every earlier
  run's rows: only the book's latest such run is explained, a run that
  made no deep call leaves it standing, and a worker lost before the run's
  finish loses none. A subject whose call was never answered
  gets no row. A pair is any two facts of the call that could contradict each
  other; `pairsOmitted` = the pairs found that the call does not hold. The reasons say what is true of the call AS MADE:
  `NEW_FACTS_CUT` only when it lacks a new fact, `NO_WITNESS` only when it holds new facts and older ones and no earlier
  fact was related to a new one (so not on a first pass that is all new). Pair rows are bounded a run
  (`SELECTION_PAIRS_PER_RUN_MAX`, 600), each call an equal part (300 of two; past it
  `pairsCut`), the pairs the selector placed first and round-robin over the new facts, so
  one entry's many never leave the night's next entry with none. The page
  (`getContinuityPage`'s `selection`, `SelectionExplanation`, `bible.view`)
  reads subjects (take `CONTINUITY_LIST_MAX` + 1), the run's pairs (take the
  cap + 1) and the pairs' facts by id in ONE read of LIVE facts
  (`liveStatements`: superseded or deleted reads null, "no longer in the
  book"; a fact read from a scene in Recently deleted keeps its source and loses
  its STATEMENT until the scene is restored); an entry's pairs are collapsed on
  the page, its counts and reasons never; a FIXED number of statements, the same at any fact count
  (`continuity-load.test.ts`). Each fact names its source (`ExplanationFactSource`: the entry, the relation's two ends,
  the file, the scene or the author's own resolution), names only, a scene in Recently deleted never linked. WHEN AND WHY
  (KC2, `src/lib/continuity/pair-view.ts`, pure): a fact's `moment` (its own story time, else its beat or event, else its
  scene's) and a pair's `why` (what each states, at most `PAIR_WORDS_MAX` words both use) are worked out as the page is
  read and STORED NOWHERE, so the tables stay ids and counts. A pair carries `timeDoubt` when a fact has no time or the two
  cannot be ordered; one not found by a RULE, one with a `timeDoubt` and every draft mismatch is worded as possible
  (`possibleKind`). The nightly card also counts the facts past
  the rules' group and the draft's bound (`ruleGroupCut`, `draftSubjectFactsCut`, from the last night that compared), and
  is complete over neither. Both tables are
  workspace- and book-scoped (FORCE RLS, `workspace_isolation`,
  `superuser_bypass`, RESTRICTIVE `book_scope`); `app_user` holds no UPDATE.
  DISMISSABLE since I4.H (owner decision 2026-12-18): `bible.edit` dismisses one
  subject (`dismissContinuityExplanation`, POST
  `…/continuity/explanations/dismissals { subjectKey, contentKey }`, the key the
  page gave the explanation the author READ: replaced since, 409
  `EXPLANATION_CHANGED` and nothing written; DELETE there clears the
  book's dismissals). A dismissal NEVER lives on the explanation's rows, which
  `replace` deletes: it is `ContinuityExplanationDismissal` (subject key and
  `contentKey`, `explanationContentKey`: HMAC under the workspace's subkey over
  the subject's sorted `newFactId:oldFactId` pairs and reason codes; ids and a
  hash only, CHECKed; RLS and `book_scope` as above; no UPDATE; at most
  `EXPLANATION_DISMISSALS_PER_BOOK_MAX`, oldest first out). The page filters a
  subject whose CURRENT key is dismissed and counts it (`selection.dismissed`),
  so a dismissal holds while later nights explain the same pairs and stops when
  they change (one with no pairs keys on its reasons alone, so its wording never
  promises that other facts bring it back); never key it on a run or a row id. The page reads one more
  statement only when it shows a subject. Audit last, ids and counts
  (`CONTINUITY_EXPLANATION_DISMISSED`, `…_DISMISSALS_CLEARED`).
- **The manuscript (Phase 5.1; D3, D33).** A book has one `Manuscript` (made
  on its first write), parts, chapters and scenes ordered by fractional ranks
  unique per parent (`story-order.ts`; a spent gap REBALANCES that parent's
  rows, `placeAmong`: short evenly spaced ranks in the same order, written in
  two passes through clear temporary ranks because the unique `(parent, rank)`
  is checked row by row, no version, one `MANUSCRIPT_ORDER_REBALANCED` audit
  row after the row writes; the parent's rows deleted on their own are re-ranked
  with its live rows, so a rank keeps meaning its place for a restore; only a
  rank still past the bound is 409
  `ORDER_RANK_EXHAUSTED`). A scene's title, text, story time
  and note are encrypted; its text is TipTap HTML through `sanitizeSceneHtml`
  (the prose profile: no headings, links or code; a mention span carries only an
  element id, kept only when the element is in the scene's book). D3: ONLY
  `usecases/manuscript-text.ts` writes a scene's text or a `SceneVersion`, and
  nothing in its import graph (or its callers', `manuscript-scenes.ts` and
  `manuscript-import.ts`) reaches a model module; a research finding reaches a
  scene only as its NOTE (`manuscript-notes.ts`, which never imports the text
  writer). The guard holds all of it — outside the writer and the repository
  the two text repository objects are used only as `Object.readMethod` (never
  aliased, destructured, indexed, passed or re-exported), only the text methods
  put `text` in a repository write's `data`, no nested relation write reaches
  the scene or version table, no raw SQL inserts either or sets a scene's
  `"text"` (quoted or not, anywhere in its SET list, `UPDATE ONLY` included), and the callers' text-writing usecases (`saveSceneText`,
  `checkpointScene`, `restoreSceneVersion`, `confirmManuscriptImport`) are
  taken only by their own route handlers; never add a model path to the text.
  CONCURRENCY: every text save names `baseRevision` (409 `VERSION_CONFLICT`,
  `currentRevision`, nothing written); the editor holds the author's text and
  offers Reload theirs / Keep mine, never a silent retry. Typing during a
  details save waits for it, then saves over the revision it left
  (`useSceneAutosave`'s `alongside`, audit A-54), never a VERSION_CONFLICT
  against the author's own tab; the draft buffer compares stored and buffered
  text by content (`sameSceneText`, A-56: a mention's editor-only class, `<br>`
  and entity spellings aside); the chapter and manuscript counts add this
  scene's change to the totals without this scene (A-50). THE EDITOR'S RESTORE
  (audit A-53, round 2): the editor takes no typing while a restore is under way,
  a restore is refused while unsaved text failed to save (`useSceneAutosave`'s
  `flush()` resolves true only when nothing typed is left unsaved, and the next
  save names `currentRevision()`, read when called), and a restored version
  the page cannot show is said so and offered ("Show the restored text"); until
  then anything typed is held as a conflict, never saved over the restore.
  Taking typing away or giving it back is no edit: `SceneTextEditor` calls
  `setEditable(editable, false)` (TipTap emits `update` by default, which would
  save the unchanged text over a restore under way), and the @-mention picker
  closes in the render that takes typing away (a pick, its keys and the trigger
  refuse on an editor that takes no typing). The card panel stays mounted once
  opened, and a dirty note or card asks before leaving (A-81). VERSIONS (D33): a save
  writes one only when its text differs from the newest version and the client
  says `checkpoint` (idle about two minutes, leaving, the tab hidden or closed,
  through a keepalive POST that carries only the revision) or the newest version
  is older than `SCENE_VERSION_MAX_GAP_MS` (thirty minutes, D33 addendum C) by
  the database's clock; append-only
  by trigger, a restore is a NEW version. Mention links are re-derived from the
  stored text on every save; explicit links survive it. POV (a CHARACTER),
  setting (a SETTING) and beats (PLOT_BEAT) are same-book composite keys whose
  kinds AFTER triggers hold (AFTER, so row-level security refuses another
  workspace's row first); the beat's page and the plot board's sheet list its
  scenes read-only, and the board itself draws them as READ-ONLY SCENE CARDS
  (D33 addendum B): the map view's `beatScenes` (display data, per beat the
  first `BOARD_SCENES_PER_BEAT` in manuscript order and the exact total, read
  by `manuscript-board.ts`), drawn by tldraw's `Overlays` component in page
  space across the bottom edge of the beat's card (`SceneCardLayer`, inside the
  beat's width, so the derived layout is untouched), behind their own error
  boundary, NEVER store records or map rows — a save, a snapshot and
  `tldrawToRows(rowsToTldraw(rows))` never see them; each card links to its
  scene, "+N more" opens the beat's sheet, the list view lists each beat's
  scenes as links, and `StoryMapPreview` says how many scenes a beat has.
  LOCK ORDER: bible locks → the manuscript's structure lock → a scene's lock →
  the elements a save names `FOR KEY SHARE` → the scene's own row
  (`lockSceneRow`, FOR NO KEY UPDATE) → link rows; audit last. The scene row
  before its links is the order a part or chapter deletion's cascade takes
  them (scene, then links), so a save and such a deletion never deadlock. THE IMPORT is the manuscript only, never the source library
  (D33): the preview reads the file through 4.0's `parseSource` (DOCX in the
  bounded mammoth worker, Markdown) and answers an outline, a proposed split and
  an HMAC token over the file's SHA-256; the confirm sends the bytes again with
  the author's plan (`x-import-plan`) and writes it in ONE transaction, appended
  after what the manuscript holds (IMPORT_FILE_CHANGED, IMPORT_PREVIEW_EXPIRED,
  IMPORT_PLAN_INVALID, nothing written). Every problem is answered at once
  (`planProblems`: `problems`, and every bound passed); a heading too long to
  be a title (the sanitiser's own bound, marked `titleTooLong` by the server) is
  text by default, with no override needed, and a plan making it a title is
  refused `HEADING_TOO_LONG` naming the headings — never cut to fit; a plan names
  at most `IMPORT_OVERRIDES_MAX` (= `IMPORT_HEADINGS_SHOWN`, 400) overrides. THE SESSION GOAL lives in
  `sessionStorage` (`use-session-goal.ts`), no table. RESEARCH reaches the
  manuscript: a brief may be scoped to chapters (or scenes); the fit step is
  shown their scenes as fenced data (never the gather request) and may propose a
  SCENE_NOTE citing findings, grounded in the findings alone, never prose;
  accepting appends to the note (a RESEARCH note version naming the proposal and
  its findings). The brief's quote check reads manuscript text too (a deleted
  scene's too, until its purge). Since 5.H-a (D33 addendum A) word search reads
  the scenes and the full export carries the manuscript; a scene's deletion is
  soft (below, "The author's data").
- **Prose checks (Phase 5.2; D3, D34).** DETERMINISTIC CODE, NO MODEL: the
  engine (`src/lib/prose-checks/engine.ts`, worker-only — retext, write-good and
  alex's plugins never reach a browser bundle) reads a scene's plain text (3.4's
  `HtmlTextReader`, so offsets map to the editor through `buildEditorTextMap`,
  which rebuilds the same text; the shared samples hold both sides) against the
  scene's STYLE sheet: its PART SHEET when a STYLE element scoped to one part
  names the scene's part (`StyleSheetPart`, the D37 addendum A), else the book's
  — the oldest whole-book STYLE element, else the oldest with no span; no sheet,
  and the rules that need one do not run and are named (`rulesNotRun`). Every rule is
  conservative, and since 5.H-b each is held to 70 % useful over HELD-OUT public-domain
  prose or made opt-in (below, "Speed and quality"): filter words only after
  a subject, tense and person only after a subject pronoun from closed verb
  lists, never in speech or italics, person only for a third-person sheet;
  write-good narrowed to intensifiers and multi-word wordy phrases; the generic
  "you" is no subject unless the sheet is second person; a run of three of one
  word ("No no no") is not a repeated word; a rule that widens gets near-miss
  tests first. A MENTION's `@Name` (an element's name, one atom in the editor)
  takes no note but similar names and no suggestion covers one. NARRATION rules never read SPEECH, found by
  `dialogue.ts` from the sheet's speech marks (its limits in its header). The
  inclusive-language check (alex's `retext-equality` + `retext-profanities`; the
  alex package fails the audit gate) is OFF unless the book turns it on, never
  reads speech and never flags a pronoun. RUN: a save that changed the text
  queues `prose-check` through `scheduleProseCheck` AFTER it commits (BullMQ
  deduplication per scene, `reschedule` + `keepLastIfActive`: a burst of saves
  is one check after the last, a save during a run is checked after it; never a
  plain per-scene jobId, which BullMQ ignores while a job holds it), and never
  fails the save (`UNAVAILABLE`; `PROSE_CHECKS=off` queues nothing, and the test
  setup sets it). The job (payload ids only, `attempts: 1`) charges the
  workspace's minute (`chargeProseCheckRun`, else back on the queue), reads the
  CURRENT text, checks it outside every transaction (bounded,
  `PROSE_CHECK_TEXT_MAX_CHARS`, a cut named; work counted, never timed), and
  stores the check and its findings in one transaction under the scene's
  advisory lock, then its ROW (`lockSceneRow`, before the check's row: a part or
  chapter deletion's cascade takes scene then check, and takes no scene lock),
  ONLY while the scene's text still keys as the text checked (a
  newer save supersedes; a details-only save does not) — no stale finding is
  ever stored; a broken key fails only that job (`servedWorkspace`). STORAGE: a
  finding is offsets, a rule, a message key and a keyed `sentenceKey`; the words
  it is about live only in its encrypted `detail` (`sanitiseFindingDetail`); the
  overused-words baseline is the book's stem counts, encrypted, recomputed after
  `PROSE_BASELINE_MAX_AGE_MS`. A check's validity is `textKey` (the text),
  `rulesVersion` and `configKey` (sheet + alex): the read says NOT_CHECKED,
  PENDING, OUTDATED or CHECKED, never "no notes" for a scene never checked
  (rule 6). Rules turned off and dismissals are applied at READ (so turning a
  rule back on shows its notes at once); a dismissal is (rule, keyed sentence)
  per book, so it holds while the sentence is unchanged and a changed sentence
  re-raises it. VERSION: editing the engine's import closure or a rule
  package's pinned version needs `PROSE_RULES_VERSION` bumped and the new hash
  recorded in `tests/unit/prose-checks/rules-version.test.ts`, and so does a
  lockfile-only move of any package a rule file imports (from version 4 the
  test also pins that package closure's resolved versions and integrities,
  `RECORDED_CLOSURE`, audit A-101: too-wordy, no-cliches, cuss, parse-english,
  htmlparser2 and the rest; zod is excluded with its reason): bump and record
  both hashes. THE EDITOR: notes
  are ProseMirror DECORATIONS (`prose-notes-extension.ts`), never marks or nodes,
  so the scene's text, autosave and versions never see one; a note is placed
  only where the editor's own text still reads the finding's `matched` (and its
  suggestion only where it reads the suggestion's own `matched`, never over a
  mention), maps through edits, and drops when its text changes. The SUGGESTION MARK: the open
  note's suggestion is drawn (struck through, the replacement as a widget) and
  nothing changes until the author accepts, which is an ordinary edit
  (`tr.insertText` / `tr.delete`) saved by the autosave like a keystroke;
  rejecting dismisses. A suggestion is ONLY a deletion, the author's own swap or
  a spelling variant (D34 item 4): never a package's alternative, never a
  model's. The prose-check modules are in the D3 guard: none reaches a model
  module, the text writer or a text-writing method. `bible.view` reads,
  `bible.edit` acts; dismissals and settings are audited (ids and codes).
- **The draft held against the bible (Phase 5.3; D3, D35).** THE NIGHTLY
  READING (`draft-read-dispatch` at 03:07 UTC, after the continuity check at
  02:23; fair-share discovery under the closed `draft-discovery` bypass, ids
  only; one `DraftReadRun` a book a night, `ContinuityRun`'s night key; each
  workspace through `servedWorkspace`; each `draft-read` on the nightly queue)
  reads each scene whose revision moved,
  and SENDS only a text whose keyed hash (`draftTextKey`) changed: a
  details-only save is compared again with no call. A scene is read through
  5.2's `sceneProseText` (so its offsets are the editor's), bounded
  (`DRAFT_TEXT_MAX_CHARS`, a cut named), cut into pieces with their offsets,
  every call's worst case inside the ENFORCED per-call budget (halved, then no
  names or threads, else `CALL_OVER_BUDGET` and nothing sent), validated by
  4.0's fact rules (`validateFacts` with the draft prompt's runs) plus the link
  rules (a thread shown, the scene's own words, no copied injection, D14
  flags). A text failing the same way every night is passed over after
  `DRAFT_SCENE_FAILURES_MAX` until it changes. THE SHARE: the draft reading and
  the continuity check pass the SAME `NightlyShare` (its purpose is the list
  `NIGHT_SHARE_PURPOSES`), so they spend at most the one 10 % nightly share,
  checked before each scene and again by the ledger under its spend lock
  (NIGHTLY_CAP otherwise, resumable), each purpose to half of it while the
  other has work (addendum B, below); a new nightly model feature joins that
  list or gets an owner decision. DRAFT FACTS (`StoryFact` kind SCENE_TEXT) are
  never canon: PENDING and undecided by CHECK, never embedded (the trigger's
  WHEN), left out of the continuity discovery (unless the book's author lets
  the deep check read the draft, addendum A), the gap signals and the Facts
  page; they are written only by `StoryFactRepository.createDraftFacts`, under
  the book's fact lock alone, with the scene's text key re-checked, and compared
  only with BIBLE facts by 4.2's rules (APPEARANCE since 5.3: one colour per
  named feature — eyes, hair, beard — each from its own closed list; no skin,
  no singular "eye", "red with tears" is a state). A MISMATCH is a `StoryFactProposal` of
  basis DRAFT (its statuses held by CHECK; one open a bible fact, scene and
  claim by a partial unique index; 4.1's "one proposal a pair, ever" leaves
  DRAFT out, so a clash settled by the clock is raised again); the cursor's
  "unchanged" shortcut is only for a text it READ (`cursorReadItsText`: a failed
  or passed-over text is never taken as unchanged), a guard-refused piece
  retracts nothing it held, an open mismatch whose bible fact no longer stands
  is settled (INVALIDATED, a promised fix FIXED), and a scene whose every piece
  the guard refused or the model declined counts as passed over, never as read (rule 6): GUARD_REFUSED and
  MODEL_REFUSED are DONE for the cursor (nothing is sent again until the text changes), and the scene's notes read
  `readAtCurrentText` false for both. Names are linked over a lean id-and-name
  read bounded at `CLOCK_ELEMENTS_MAX` (+1; the prompt's book-names block still
  shows the first 200), and an open mismatch is settled FIXED only when the scene
  stops making the claim it was raised on, judged on the claim as the scene says
  it (`draftClaimAsSaid`: the subject by name, never by its link), so a claim
  whose link was lost (the book past the names bound, or a name two elements
  share) keeps its mismatch open; the cut is `metrics.namesCut`. The author decides with FIX_DRAFT (settles
  FIXED once a re-read no longer finds the claim), BOTH_TRUE (an explanation
  REQUIRED, stored as an AUTHOR_RESOLUTION fact) or UPDATE THE BIBLE: the GET
  opens the field PREFILLED (`draftPrefill`: the value found by a fold that keeps every UTF-16 offset, so an
  index into it is an index into the stored text, and matched as the sanitiser stores TEXT, a straight quote raw;
  A-108, A-109) and writes nothing; the author's
  POST is the ordinary versioned save (`baseVersion`, the field's own
  normalisation), one version of source MANUSCRIPT naming the scene
  (`sourceSceneId`, CHECK; a trigger refuses a scene not of the version's own
  book), the mismatch decided in the same transaction; a
  save that changes nothing is refused. 4.1's `decideFactProposal` refuses a
  DRAFT proposal. PLANTS AND PAY-OFFS are proposed (`StoryThreadSceneLink`, one
  per thread, scene and role, ever; decided once by trigger) and only CONFIRMED
  links show on the thread and the scene; an open promise or clue planted with
  no confirmed pay-off after it is an UNPAID SETUP (`isUnpaidSetup`), which 4.4's
  continuity generator values above a plain thread. A scene's deletion takes
  its draft facts, mismatches, links and cursor with it (composite same-book
  keys, cascade). THE SCENE CARD has ONE writer, `usecases/scene-card.ts` (the
  author's save, 409 VERSION_CONFLICT; and `acceptSceneCardFieldInTx`, called
  only by `enrichment-review.ts` for an accepted SCENE_CARD_FIELD proposal,
  one INTERVIEW version naming its answers); "Grill me on this scene" is an
  interview of scope SCENE whose subject is `scene:<sceneId>`, its questions
  filed under a carrier element (POV, setting, first beat, first linked
  element; none is 409 SCENE_HAS_NO_ELEMENT), the frontier alone over the
  card's fields, the scene's text a fenced, bounded `scene-text` block (the
  injection corpus's `SCENE_INTERVIEW` surface). THE
  EDITOR shows a mismatch as a draft note (`prose-note--draft`, id
  `draft:<id>`) only where its own text still reads the quoted sentence. The
  D3 guard holds the reading, its decisions, reconcile, review and the card
  writer off the text writer, and the card writer off every model module.
  After editing the draft reading's set, prompt or schema, re-run
  `npm run packs:evaluate -- --no-packs --draft-read`; after the scene pack or
  the question prompt, `npm run packs:evaluate` (and `--rephrase`).
  THE OWNER'S ADDENDUM (D35 addendum, 2026-11-27). (A) THE DEEP CHECK READS
  THE DRAFT ONLY WHEN THE AUTHOR TURNS IT ON: `ContinuitySettings` (one row a
  book, RLS; `deepReadsDraft` off by default, `deepReadsDraftSince` when it
  was turned on, CHECK), `bible.view` reads (`getContinuitySettings`, the
  page's `settings`), `bible.edit` replaces (PUT `…/continuity/settings`; a
  change audited CONTINUITY_SETTINGS_SAVED, ids and the value only). Off, the
  check reads, sends and raises exactly what it did before, and draft facts
  never make a book due. On, discovery counts a live draft fact newer than
  `coveredThrough` (and the moment it was turned on), and the deep call shows
  each subject's newest ≤ `CONTINUITY_DRAFT_FACTS_PER_SUBJECT_MAX` draft facts
  beside its BIBLE facts (never a subject with draft facts alone), placed by
  their scene, in a fenced block of their own, `draft-facts`, numbered on and
  naming the scene; CONTINUITY_PROMPT says they are the manuscript's claims,
  not canon. `validateContinuityPairs(…, { draftIds })` refuses two draft facts
  (DRAFT_PAIR); a draft fact against a BIBLE_VERSION / RELATION_VERSION fact is
  a draft mismatch of basis DRAFT naming the continuity run (`checkRunId`;
  CHECK: exactly one of `checkRunId` / `draftRunId`), the same partial unique
  index and three choices; against anything else DRAFT_NOT_BIBLE. The reading
  settles a deep-found mismatch only when its claim is gone (or its bible fact),
  never because the rules do not find it. The injection corpus's
  `CONTINUITY_DRAFT_FACTS` surface carries a draft fact to the deep prompt.
  (B) THE NIGHT'S SHARE IN HALVES: `nightShareFor(ctx, 'continuity' |
  'draft', …)` gives the one share its caller's `half` (`NIGHT_SHARE_HALF`,
  0.5): the ledger, under its spend lock, refuses a call of that purpose past
  the half (its own spend in the night's window, live reservations, the call's
  worst case) while `otherHasWork` — read in the same transaction from rows,
  never a clock — is true: the check has work while a ContinuityRun of the
  night is QUEUED or RUNNING (`liveTonight`); the reading while a DraftReadRun
  of the night is, or, before the night's dispatch queued any run in the
  workspace, while a scene waits (`workTonight`). The total still binds, so
  both can never be over half. `nightShareStop` checks both before each call
  (metrics `shareStop` TOTAL / HALF; the outcome NIGHTLY_CAP). A new nightly
  purpose gets an owner decision on its part. (C) "RECENTLY RESOLVED": a draft
  mismatch that settles by itself carries `settleReason` (DRAFT_CHANGED |
  BIBLE_GONE) with `settledAt` — FIXED, or INVALIDATED when its bible fact went
  (every settlement path writes both; CHECK and trigger, write-once) — and the
  page lists those settled within `RECENTLY_RESOLVED_DAYS` (30) by the
  DATABASE'S clock (`recentlySettled`, a read filter, nothing deleted), newest
  first, take `RECENTLY_RESOLVED_MAX` + 1 with the cut named; no notification;
  an empty list says only that nothing settled lately. After editing the deep
  set, prompt or schema, re-run `npm run packs:evaluate -- --no-packs
  --continuity`.
- **The author's data (Phase 5.H-a; D36, issue #71).** DELETED SCENES: a scene's
  deletion is SOFT (`ManuscriptScene.deletedAt`, stamped by the database's clock
  for app_user): every scene read asks LIVE (`ManuscriptSceneRepository`'s `LIVE`,
  `OF_LIVE_SCENE` on a link, card, mismatch, thread link, research proposal or
  scene session; `"deletedAt" IS NULL` in raw SQL — the draft reading's due
  scenes, the prose checks' reads, the deep check's draft facts), so a deleted
  scene is hidden from every list, the editor, the board's cards, the beat's
  scenes, search, the research review, the interview list and every save, and
  KEEPS its text, note, card, links, versions, draft facts and research
  proposals for its restore. A new read of a scene, or of a row keyed by one,
  asks LIVE. A soft delete is raw SQL that leaves the row's `updatedAt`, so
  deleting part of a book never moves it in the books-worked-on order (7.1's
  writable set); never "simplify" it to a Prisma `updateMany`, whose
  `@updatedAt` stamps the row. `restoreScene` (`bible.edit`, the window by the database's clock)
  puts it back at its rank when no live scene holds it, else at the end of its
  chapter (a live place is the partial unique index
  `ManuscriptScene_chapterId_rank_live_key`; never a `@@unique`). After
  `SCENE_RESTORE_DAYS` the daily `scene-purge` deletes it as the OWNING role
  (`scene-purge`: app_user has no DELETE on the version tables), then its
  book-keyed history through `SceneHistoryRepository.deleteForGoneScene`, which
  names the scene in `inkquisitor.scene_purge` for the append-only trigger, then
  audits under the workspace's RLS. The trigger
  `manuscript_scene_delete_only_when_purge_due` refuses any earlier delete for
  every role except the cascade of a chapter whose row is already gone.
  CHAPTERS AND PARTS TOO (the D36 addendum, decision D): `deleteChapter` /
  `deletePart` are soft (`deletedAt` on the chapter or part, its database
  clock), and hide everything under them by marking each LIVE row below
  deleted with `deletedWith` (CHAPTER or PART; the enum
  `ManuscriptDeletedWith`) — so every scene read keeps asking `LIVE` alone,
  and a chapter or part read asks `LIVE_CHAPTER` / `LIVE_PART`. A row deleted ON
  ITS OWN has `deletedWith` NULL: its own Recently deleted entry and clock, and
  `restoreChapter` / `restorePart` bring back exactly the rows whose
  `deletedWith` names them, never one deleted on its own; restoring a row whose
  parent is deleted is 409 PARENT_DELETED. `listRecentlyDeleted` lists parts,
  chapters deleted on their own under a live part and scenes deleted on their
  own in a live chapter. A live part's and chapter's place is a partial unique
  index too (`…_live_key`). The purge (job `scene-purge`) takes scenes, then
  chapters, then parts deleted on their own, each with every scene under it and
  each scene's history (`deleteForGoneScene` per scene); triggers
  `manuscript_{chapter,part}_delete_only_when_purge_due` refuse an earlier
  delete except the parent's cascade. A chapter's deletion needs no
  confirmation (the undo toast); a non-empty part's is still 409 NOT_EMPTY until
  `confirmScenes` names its live scenes. Neither purge is a fixed batch a day
  (audit A-65): each run sweeps every due row in id order from a `JobCursor`
  (`scene-purge:<level>`, `workspace-purge`) through `sweepRing`, a page at a
  time, until nothing is due or its budget is spent (`SCENE_PURGE_LEVEL_BUDGET_MS`,
  10 minutes for each of scenes, chapters and parts;
  `WORKSPACE_PURGE_RUN_BUDGET_MS`, 30 minutes); a row that fails is tried once a
  run and passed, a run cut short is continued by the next DAILY run from its
  cursor (nothing runs it again sooner, so a backlog past one run's budget takes
  that many days), and `more` means the budget ran out with rows still due (the
  batch constants are page sizes). The
  manuscript purge locks the export versions it deletes `FOR UPDATE` and asks
  their holds again, so a version a build re-holds meanwhile is kept and its
  files are not made due. THE WORKSPACE: an OWNER's `requestWorkspaceDeletion`
  (`workspace.delete`, the exact name typed, `deleteAccount` only when it is the
  account's only workspace: 409 ACCOUNT_HAS_OTHER_WORKSPACES) sets
  `Workspace.deletedAt`: the gate (`findForGate`), the first-workspace lookup and
  the JWT claims leave a deleted workspace out (a 404, `/no-workspace`), every
  multi-workspace job drops it after discovery (`withoutDeletedWorkspaces`: a new
  dispatcher does the same), and its queued jobs are removed
  (`removeWorkspaceJobs`, matched on `data.workspaceId`, on every queue in
  `ALL_QUEUE_NAMES`); a long or nightly job the removal did not reach (a queue it
  could not reach, or one a rolled-back release did not know) asks
  `WorkspaceRepository.isLive` first when it is reached and, for a deleted
  workspace, answers `WORKSPACE_DELETED` (`skippedDeletedWorkspace` in
  `jobs/workspace-isolation.ts`): no claim, no write, no embedding or model call,
  the row left as queued; a new long or nightly job asks it too
  (`tests/integration/deleted-workspace-jobs.test.ts` names the five). An OWNER restores it
  from `/no-workspace` (account routes, `workspace-deletion-discovery`) within
  `WORKSPACE_RESTORE_DAYS`; then `workspace-purge` deletes its stored objects
  (`deleteWorkspaceObjects`), its jobs, and — as the owning role (app_user may
  never delete a workspace row: trigger) — the row, whose cascade takes every
  workspace-scoped row, and the requester's account when asked and they hold no
  membership left, then — decision A, "full deletion is full" — its AUDIT TRAIL
  (`deleteAuditTrail`: the trail's lock, `inkquisitor.workspace_purge` naming
  the workspace; the append-only trigger admits that one delete, by a role other
  than app_user, once the workspace row is gone, and `audit_log_workspace_exists`
  refuses any audit row for a workspace that no longer exists), and writes ONE
  platform record, `PurgedWorkspace` (id and date only; GLOBAL_MODELS,
  append-only, no app_user grant). Members stay signed in during the 30 days
  (decision B): nothing revokes a session; a person's deleted workspaces are
  listed for restore on `/no-workspace` and on every workspace's Settings
  (`docs/your-data.md`). A new workspace-scoped table
  must go with its workspace by cascade: `workspace-deletion.test.ts` counts zero
  rows in every model with a `workspaceId`, from the schema. THE FULL EXPORT
  (`POST /api/w/<slug>/export`, `workspace.export`, OWNER) is ONE WinZip AES-256
  (AE-2) zip — never ZipCrypto (`createEncryptedZip`, `@zip.js/zip.js`, workers
  off) — streamed as the response is read, each table a page at a time in a
  transaction of its own (`BookExportReaders`), one stream slot held. Its files
  and their descriptions are ONE table (`archive-layout.ts`, format version 2)
  the README is generated from. A book's folder is `books/<NNN>/`, its number
  alone (A-63): AE-2 encrypts entry contents, never entry names, so a name holds
  no word of a book; the manifest and the README map folders to titles. EVERY
  schema model is classified exactly once in
  `tests/unit/export/archive-coverage.test.ts` (A-64): READ by a reader (each
  checked against a recording client), CARRIED in another reader's rows, HELD in
  a named file, LEFT OUT with its README sentence (`NOT_INCLUDED_REASONS`), or
  INTERNAL with a reason; a new model fails there until it is classified. A scene's card and
  links are read with its text, a batch of scenes at a time (never a whole
  book's links under one cap), and a client that reads nothing for
  `EXPORT_STALL_MS` is given up (`ExportStalledError`), freeing the stream slot;
  no transaction is open while the writer waits. The passphrase (≥ 12
  characters, `passphraseRefusal`, shared with the dialog) is in the POST body
  only and reaches nothing but the writer: never stored, logged (`passphrase` is
  a redacted key), audited, queued or put in a URL; a background job is refused
  for that reason. The bundle inside is `bibleBundleBytesInTx`, byte for byte the
  bible export's. The manuscript is `manuscriptDocx` / `manuscriptMarkdown` over
  `sceneBlocks` (deterministic). `tests/helpers/ae2-zip.ts` is an independent
  AE-2 implementation the tests read every archive with. D3 IN WORDS: Settings →
  "How Inkquisitor uses AI" (`AiUseStatement`, the catalogue's `aiUse`) and a
  line under the manuscript outline and the scene editor; the D3 guard's model
  modules are DERIVED from the import graph (every direct importer of the model
  core), so a new seam is covered by being written; an `import()` / `require()`
  with a computed specifier (an edge the graph cannot see) is refused under
  src. WORD SEARCH reads each live scene's card too (decision C: a `sceneCard`
  source per field, its stored bytes in the scene's size; a card match opens
  `APP_ROUTES.sceneCard`, the editor's `?panel=card`). THE DRILL
  (`docs/backup-restore.md`): `backup-restore-drill.test.ts` dumps the
  integration database with `pg_dump`, restores it with `pg_restore` into a fresh
  database and reads one workspace back through `createDatabase` (rows, the same
  ciphertexts decrypting, the audit chain, every policy, the triggers, vectors);
  CI runs the tools in the Postgres container (`PG_TOOLS_CONTAINER`), locally
  from PATH at the server's major, and missing tools fail it.
- **Speed and quality (Phase 5.H-b; D36, D37).** THE LOCAL DRAFT BUFFER (D37): every
  edit is also kept in the browser's IndexedDB (`draft-buffer.ts`, `<userId>:<sceneId>`,
  one write at a time, the newest text winning) until a save the server CONFIRMED
  carried it, then deleted; a save landing while newer text waits re-keeps that text
  over the new revision; taking the server's text (reload, a restored version, Discard)
  deletes it. AN EARLIER VISIT'S DRAFT STILL ON OFFER is the exception: until the
  author restores or discards it nothing of this visit is kept over it (text typed
  before the open read answered is saved to the server only), and neither a
  confirmed save, a reload nor a restored version deletes it (`offerOpen`, read
  inside the buffer's queue; only Discard does); while the offer stands a prose
  note's Accept is refused too (the margin's `textEditable`, and the editor's
  `acceptSuggestion` answers false on a read-only editor, as the mention pick does,
  since TipTap applies a transaction whatever `editable` says); the editor is never
  held on IndexedDB; sign-out (`signOutOfThisBrowser`, the one sign-out every control calls)
  clears every entry, and opening the editor deletes another account's. Reopening a
  scene with buffered text holds the editor read-only and offers it back: over the
  server's revision it is saved like an edit (`adopt`), over an older one it is HELD as
  5.1's conflict (reload theirs / keep mine), never sent unasked. Nothing in it leaves
  the browser but the normal save; `docs/your-data.md` says anyone with the browser
  profile can read it. A LONG OUTLINE (past `OUTLINE_VIRTUALIZE_SCENES`) is one
  `VirtualizedList` of rows, each with its controls; the editor reads one scene's text
  (neighbours are ids); `manuscript-load.test.ts` holds a 150,000-word import under two
  minutes at p95, the outline and an open scene under 300 ms, in statements that do not
  grow with the manuscript. TYPING NEVER WAITS: no save route reaches analysis code
  (`tests/guards/typing-never-waits-on-analysis.test.ts`) and a save's statements do not
  grow with the scene (`typing-never-waits.test.ts`); the prose checks' 60-a-minute cap
  is reserved BEFORE a check runs, atomically, in a store every worker shares
  (`prose-check-rate-limit.ts`: Upstash when configured, Redis in
  production, memory in development and test, a failing store degrading to memory).
  PROSE-CHECK USEFULNESS (roadmap 5.H item 3): `sample.json` is FROZEN — 500 findings
  drawn once, seeded and stratified by rule, under rules v1, over the corpus whose hash
  it names; never redraw it to make a figure move. A sample finding's label is the
  owner's committed overrule, else the rubric in code (`rubric.ts`); the model judge
  reports disagreements from the Evals workflow only. THE RUBRIC IN CODE RESTATES THE
  RETUNE (its criteria were written beside it), so its figures over the main corpus pin
  nothing: THE PIN IS THE HELD-OUT TEXT (the 5.H-b review) — `held-out/<id>.txt`, the
  next ~12,000 words of each novel (`build-corpus.mjs` writes both), which neither the
  retune nor the rubric saw, every finding the current rules raise there labelled by hand
  in `held-out/labels.json` by the rubric's DEFINITION (a NOT_USEFUL label says why).
  `usefulness.test.ts` fails on an unlabelled or stale label, holds every rule there at
  ≥ 70 % (`USEFULNESS_BAR`) unless it is OPT-IN — and the opt-in rules must be exactly
  the ones under the bar (`OPT_IN_RULE_IDS`: filter words, wordy, clichés; computed,
  stored, shown only once the author turns them on, `ProseCheckSettings.rulesOn`,
  `proseRuleShown`) — holds the SLIP rules (person, tense, repeated words: published prose
  holds no true slip) to their recorded false notes there and to a positive each must
  still raise, and names the rules that raise nothing there (not assessed, rule 6). Never
  label a held-out finding by running the rubric, and never tune a rule on the held-out
  text: once a change is informed by it, it is no longer held out (draw a fresh excerpt).
  A rule change bumps `PROSE_RULES_VERSION` (never re-record a hash under the old version:
  issue #73 item 6), labels its new held-out findings and keeps that test green; a
  widened rule gets its near misses in `retune.test.ts` first. PART SHEETS (the D37
  addendum A): `setStyleSheetParts` (`bible.edit`, PUT
  `…/prose-checks/style-sheets/:elementId/parts`) replaces the LIVE parts a sheet scoped to
  one part covers, under the book's `style-sheet-parts:<bookId>` lock: 409
  STYLE_PART_TAKEN (another sheet covers the part; the unique `(workspaceId, bookId,
  partId)` holds it too), 409 STYLE_SHEET_NOT_PART_SCOPED, 404 for a part that is not live
  (a deleted part keeps its link for its restore); a part held only by a sheet no
  longer scoped to one part is released to the sheet that asks for it; the check reads `sheetFor(partId)`
  and keys its configuration on that sheet, so a part sheet's change makes only its part's
  scenes OUTDATED. THE REVIEW PAGE (Settings → Prose-check review) is `workspace.manage`
  and a 404 unless `PROSE_REVIEW` is on: on outside production, OFF in production unless
  the operator sets it (the D37 addendum B; `tests/e2e/prose-review-gate.spec.ts` drives
  the production build); a `ProseUsefulnessReview` row is a corpus finding's key and a
  label, never text; its export is `overrules.json`'s format, committed by the owner. CONTINUITY:
  an APPEARANCE colour another owner possesses ("stared into Ostrik's grey eyes") gives
  none unless the possessive opens the statement; an OCCUPATION or ROLE value that is one
  capitalised common trade ("Baker") is a description; a plant / pay-off CONFIRM
  re-checks that the scene still says the quote (409 QUOTE_GONE); the Continuity page
  reads one more link than `CONTINUITY_THREAD_LINKS_READ_MAX`, names the cut
  (`threads.linksCut`) and then calls no thread an unpaid setup; a draft mismatch's
  `settledAt` is the database's clock (trigger). JOBS: the book purge walks workspaces
  from its `JobCursor` (`book-purge`) and saves the last one it REACHED; an account's
  deletion request is the account's own (`User.deletionRequestedAt`, written outside RLS
  under `account-deletion-request`), honoured by whichever workspace purge removes its
  last membership — or, when the last one ends without a purge (the member removed), by the
  daily `data-retention` job (#79), the account's row locked before its memberships are
  counted (`deleteAccountIfUnheld`) — STANDING through an accepted invitation (delayed,
  never cancelled; the invitation page says so), cancelled only by restoring the workspace
  it was asked with; the worker
  warms the evaluation records at boot. A check whose rereads are spent while still
  behind the text says it has not finished (`stalled`) and offers Check now. Phase 5
  closes with 5.H-b.
- **Readiness (Phase 6.1; D38).** COMPUTED, NEVER STORED: `getBookReadiness` (`bible.view`) reads the book in one
  transaction of bounded reads — counts and ids by aggregate (`readiness.repository.ts`; encrypted columns only tested
  `IS NOT NULL` or sized), the live scenes once by place (ranks compared in code), and author text decrypted only for
  the titles a list shows (`sceneIdsListed`, the first `READINESS_MISSING_SHOWN_MAX` of each list) and for the scene
  texts whose prose check must be compared by key — then the pure checklist (`src/lib/readiness/checklist.ts`) decides
  every item. No readiness table, column or cache exists, so a change is in the next read (roadmap 6.H item 4;
  `readiness.test.ts`); keep it so — a memo would have to be keyed by everything it read. Its statements are the same
  for a small book and a large one and its p95 is under 300 ms (`readiness-load.test.ts`); a new item reads by
  aggregate or joins an existing statement. RULE 6, ONE WAY: an item whose population is empty is NOT_ASSESSED with a
  reason (`NOT_ASSESSED_REASONS`, each worded), never DONE; a ratio is DONE only as `total > 0 && done === total`; NO
  score — no percentage of the book or a stage is computed or shown (the checklist test walks the answer for one). An
  item is data (`READINESS_CHECKLIST`: id, stage, the paths whose final checklist holds it, a compute over the read
  model) and is defined for authors in `docs/user/readiness.md` (the test holds every label there); every missing
  entry and every item carries a `ReadinessLink` to where it is closed (`readinessHref`, never a literal). Labels name
  no craft framework (`tests/unit/framework-names.test.ts`, hazard 3). THE PATH: `Book.publishingPath`
  (TRADITIONAL | SELF_PUBLISHING | NULL), set by `setPublishingPath` (`bible.edit`, PUT `…/readiness/path`, audited
  `BOOK_PUBLISHING_PATH_SET` with the value only, a no-op unaudited); NULL shows both final checklists. Not in the
  bundle (export bytes unchanged). THE WORD RANGES (`genre-word-ranges.json`, parsed at load): per audience and genre,
  min and max with sources (`verified: false` where the page was not fetched) and `reviewedAt` / `reviewedBy` the
  owner's to fill (both or neither); an unreviewed range assesses, labelled. A book's genre and audience match by WORDS
  (`words`: NFKC, case and accents folded; the longest alias stands), never a pattern; a blend is GENRE_AMBIGUOUS, an
  unknown genre GENRE_UNMAPPED, no audience NO_AUDIENCE; young adult and middle grade apply to every genre. Editing the
  file is a reviewed change (`genre-word-ranges.test.ts`). PROSE CHECKS REVIEWED: a scene whose check's rules version
  and configuration key are current stands when its revision is the check's, else when its stored text keys as the
  check's (`proseTextKey`, a details-only save), the texts decrypted within `READINESS_PROSE_TEXT_BYTES_MAX` (past it the
  scene is uncompared and the cut named, PROSE_COMPARE_CUT); notes left are findings of a shown rule
  (`proseRuleShown`) not dismissed (SQL). DROPPED ON PURPOSE: `StoryThread.dropReason` (encrypted,
  `sanitiseThreadForStorage`, `THREAD_DROP_REASON_MAX`) is required to move a PROMISE or CLUE into DROPPED (400
  DROP_REASON_REQUIRED; trigger `story_thread_drop_reason` for every writer), kept while it stays dropped (taking it
  away is refused), cleared on leaving DROPPED, refused on any other state (DROP_REASON_NOT_DROPPED, CHECK). A DROPPED
  thread without one predates 6.1: it may be edited, and is not handled until the author gives one ("Say why").
- **Exports (Phase 6.2; D39).** BUILT BY THE EXPORTER ALONE: `export-build` runs on its own queue
  (`EXPORT_QUEUE_NAME`) in the `exporter` process (`scripts/exporter.ts`, image `deploy/exporter/Dockerfile`: a JRE,
  Chromium and EPUBCheck); the worker's allowlist excludes `EXPORTER_JOBS`, and nothing on the request path imports
  `export-build.ts`, an EPUB writer, Chromium or Java. One job per export, payload `{ workspaceId, exportId }`.
  `books.export` (OWNER, EDITOR) gates every verb, the list and the download included; a READER neither exports nor
  downloads. A request is refused before anything is written when the book is empty (rule 6: `EMPTY_MANUSCRIPT` — no
  live scene with words — or `EMPTY_BIBLE`), past `EXPORTS_IN_FLIGHT_MAX` (5) queued or running a book, and past
  `EXPORTS_IN_FLIGHT_WORKSPACE_MAX` (5) a workspace across its books (409 `EXPORTS_IN_FLIGHT_WORKSPACE`, audit A-59,
  owner decision 2026-12-22: one exporter queue serves every workspace), counted through the SECURITY DEFINER
  `export_workspace_in_flight` under the workspace's request lock and then the book's (Row-level security). THE
  RECORDED VERSION: the build reads the book once (soft-deleted scenes, chapters and parts excluded) into an
  `ExportSnapshot` (encrypted, keyed by HMAC under the workspace subkey, shared by equal content) and builds from it
  alone; a rebuild names the same snapshot and cover (while that cover is stored: below), and the DOCX and EPUB are
  byte-identical (dates from the
  snapshot, archives rewritten in name order with fixed times) — keep them so. A snapshot lists its `sceneIds` and
  `structureIds` (its parts and chapters, whose titles it carries), both replaced on reuse by the reading that found
  it; the manuscript purge deletes the snapshots holding a purged scene, chapter or part (that export is then not
  rebuildable; snapshots recorded before migration `20261223020000` have no `structureIds`). The requester's
  membership is read again at build (`REQUESTER_NOT_PERMITTED`). Every failure is a named `EXPORT_FAILURE_REASONS`
  code on a FAILED row, never a throw to the runner. TOOLS: EPUBCheck runs through `spawn` with an argv array, a
  timeout and an output cap, in a private temp dir; its message ids, severities and locations are stored plain and its
  sentences encrypted (`validationMessages`); its version and SHA-256 live ONLY in `scripts/fetch-epubcheck.sh`
  (`epubcheck-pin.test.ts`). Paged.js runs in headless Chromium from `setContent` with every request aborted, a
  browser per render, the document's own nonce'd CSP; the PDF's page size is the trim's `@page size`. Trim sizes and
  store cover minimums are DATED JSON files parsed at load; editing either is a reviewed change. FONTS: the DOCX names
  Times New Roman, Courier New or Garamond at 12 pt and embeds nothing; the EPUB and the print PDF embed EB Garamond or
  Libre Baskerville from `assets/fonts/` (OFL, NOTICE, the carve manifest's third-party table; SHA-256 pinned by
  `fonts.test.ts`). A cover is a JPEG or PNG by its magic bytes and header dimensions, through `assertUploadClean`;
  without one the EPUB opens on a typeset title page and is not store-ready (store-ready = EPUBCheck passed, a cover,
  every store minimum met; a label, never a failure). A replaced or removed cover that no export names is deleted (its
  row under the book's request lock, its object after commit); one an export carried is kept, stamped removed, for its
  rebuild, and COVERS ARE BOUNDED (owner decision 5, 2026-12-22): a book keeps at most `COVERS_KEPT_PER_BOOK_MAX`
  (20) covers, its current one counted, and adding one past it deletes the oldest REMOVED covers in the upload's
  transaction (`trimToCap`; never the current cover or one a live build names); the daily retention also deletes a
  removed cover once no export naming it can still be rebuilt (every naming export settled, and its version gone or
  past `EXPORT_SNAPSHOT_RETENTION_DAYS` from `lastUsedAt`). Every deleter of a cover an export names goes through
  `ExportCoverRepository.deleteRemoved`, which sets each naming export's `coverGone` with its `coverId` NULL in one
  statement (CHECK `Export_cover_gone_names_no_cover`): never delete such a cover any other way, since the foreign
  key's SET NULL alone reads as "no cover" and a rebuild would build the EPUB without it. Such an export reads
  `rebuildable: false`, and a rebuild asked for anyway is written FAILED `COVER_GONE` at once, ONCE per original under
  the book's request lock (every later rebuild of it answers that row and writes nothing:
  `ExportFileRepository.findCoverGoneRebuild`; no job; worded on the Exports page, a gone version named before a gone
  cover); the exporter refuses a `coverGone` row. STORAGE: ClamAV runs over the built bytes before READY
  (INFECTED fails; unavailable fails in strict). Files and covers are stored only sealed (`file-seal.ts`, a key per
  file in an encrypted column) at `workspaces/<ws>/exports/<book>/…`. A download is issued (POST) as a URL from
  `publicBaseUrl()`, HMAC-signed for the caller and five minutes, and served (GET) only after the session, the
  membership, `books.export`, the signature, READY, the scan verdict and the file's SHA-256 check. RETENTION: a READY
  file is kept `EXPORT_RETENTION_DAYS` (30); a newer READY export of the kind makes every older one due at once (12.9's group aside); the
  daily `export-retention` job (payload `{}`, discovery under the closed `export-retention-discovery` bypass, each
  workspace through `servedWorkspace`) deletes the object and marks the row EXPIRED; the row and snapshot stay for
  Rebuild; then, last, it deletes the removed covers no export can rebuild with (above), each in one transaction
  (request lock, the row locked and the rule asked again, the object, then the row, then `EXPORT_COVER_DELETED`).
  A STORED `BIBLE_MARKDOWN` export never carries the author bio (built with `authorBio: false`), and one built before
  that is served to a viewer without `workspace.shared` with `materials/author-bio.md` removed: only the direct Export
  Markdown and the workspace export carry the bio, and only for a full member (A-57). Whether a stored bundle holds
  the bio is read from its central directory alone (`readZipDirectory`), so one without it is served as it is, nothing
  inflated; one with it is re-zipped paced (`readZipPaced`, `writeZipPaced`) under one of the process's export slots
  and, past `BUNDLE_STRIP_UNGATED_MAX_INFLATED_BYTES` (1 MiB inflated), the bible build, else 429 `STREAM_CAPACITY`
  with `Retry-After`, never the bio. Audit rows (`EXPORT_REQUESTED`, `_READY`, `_FAILED`, `_DOWNLOADED`, `_EXPIRED`, the cover's) carry ids
  and codes only; no log line carries a word of the book. No model is called (D3). Tests needing the real tools run
  when `EXPORT_TOOLS=1` (CI's Test job) and fail if a tool is missing; E2E starts the exporter beside the server.
- **Materials (Phase 6.3; D40).** A book has eight materials (`BOOK_MATERIAL_KINDS`: logline, synopsis, query
  letter, blurb, comparable titles, series potential, store description, keywords) and the workspace one author bio
  (`AUTHOR_BIO`); each is a short interview of ORIGINAL questions (`MATERIAL_QUESTIONS`; `questions.test.ts` bans
  published frameworks' terms) whose keys are stable. A question the book holds (`answeredByBook`: its logline, genre
  or audience) is not asked and the book's value is cited instead (rule 5). Answers are append-only revisions
  (`MaterialAnswer`, `AuthorBioAnswer`), encrypted and sanitised. THE DRAFT is ONE `callStructured` call a material
  (`MATERIAL_PROMPTS`, one `definePrompt` a kind, `MATERIAL_TIERS`: the synopsis deep, the rest balanced, each with
  its per-call cost budget, ENFORCED: `fitBlocks` halves the facts, else `CALL_OVER_BUDGET` and nothing is sent),
  made only after the author confirms the "at most" (`confirmWorstCaseMicroUsd`; less is 409 ESTIMATE_CHANGED with
  the new figure), after `modelUnavailableReason`, the D11 gate, the kill switch and the ceiling, and after
  `chargeModelCalls`. Author text travels only in the `material-answers`, `material-book` and `material-facts`
  blocks, each source TAGGED (`A#`, `B#`, `F#`; `taggedSources`); the model cites tags and `validateMaterialOutput`
  maps them back and refuses, by count, every item its header lists (no citation, an unknown tag, copied instruction
  — a tag-shaped token counts only when it is a tag THIS call showed, prompt disclosure, a sentence not grounded in
  what it cites by 2.5's `groundSentence` over the source LESS its orders to the reader, `materialOf` — a
  one-item-a-line answer skips the opening-verb test but never the speaker label or the guard, a flipped "not", too
  many items, and for comparable titles a title or author the author's `titles` answer does not name, unless it is
  part of one name of THIS book's bible: the product never suggests a book; owner decisions 2026-12-04). A sentence that addresses the
  product is kept and FLAGGED (D14). Nothing kept is 409 NOTHING_GROUNDED and nothing is written. Drafting never
  writes the bible or the manuscript (D3; `scene-text-stays-off-the-model-path`). VERSIONS are append-only by trigger
  (`material_append_only`, P0001 `MATERIAL_APPEND_ONLY`; a book's or workspace's cascade and an author's deletion
  clearing `createdById` pass) and capped (`MATERIAL_VERSIONS_MAX`); a version's items carry STABLE ids
  (`edit.ts`): an edit names `baseVersion` (409 VERSION_CONFLICT) and the items by id, an untouched item keeps its
  sources, a changed or added one is the author's own (`author: true`, no citation). Every view says "a draft from
  your answers". A QUERY LETTER VARIANT is a named agent and a personal line (encrypted, the author's own words,
  optimistic `version`) over a stated query-letter version (`basedOnVersion`; `rebase` moves it to the newest).
  THE STORE VALIDATOR (`store-limits.ts`) checks the newest store description and keywords and the author's typed
  categories (the KEYWORDS `categories` answer, never drafted) against `store-limits.json`: dated, a source URL a
  value, `verified: false` and the owner review fields null until the owner reads each page; no limit applied
  (nothing present, or only null limits for what is) is NOT_ASSESSED (rule 6); a null value is "not checked", said. THE BIO is the workspace's, edited under
  `authorBio.edit` (OWNER and EDITOR, owner decision 2026-12-04; a READER is 403; no collaborator holds it) and read
  under `workspace.shared` (full members only), shown to them on every book's Materials page; a collaborator is told
  nothing of it, neither the bio nor whether one exists (the page's `bio.shared` false, audit A-76), and the bio
  routes refuse one. It is carried in the workspace export and removed by its purge. Book materials: `bible.view` reads, `bible.edit` answers, drafts, edits
  and manages variants. D11 per material (`record-gate.ts`, in `GATE_REPORTS`): production drafts a material only on
  a real model's record whose cases for THAT material pass, else 503 MATERIAL_NOT_EVALUATED naming it. Audit rows
  (`MATERIAL_ANSWERED`, `_DRAFTED`, `_EDITED`, `QUERY_VARIANT_*`, `AUTHOR_BIO_ANSWERED`) carry ids, counts and codes.
  After editing a material prompt, its set or its schema, re-run `npm run packs:evaluate -- --no-packs --materials`.
- **Hardening Phase 6 (6.H-a; D41).** READINESS IS NEVER CACHED: no `'use cache'`, `unstable_cache` / `cacheLife` /
  `cacheTag`, React `cache` or `processSharedMap` anywhere the readiness page and its routes bundle, no module-scope
  state in the readiness modules, the page `force-dynamic` and nothing `revalidate`d
  (`tests/guards/readiness-never-cached.test.ts`); a writer the checklist reads joins `readiness.test.ts`'s "never
  cached past a change" reads. No item reads an export. MATERIALS ON THE CHECKLIST: one submission item per
  `SUBMISSION_MATERIALS` kind for its paths, DONE only while the newest version is CURRENT (every cited answer still
  its question's latest revision, every cited fact live: `materialCurrency`), MISSING when none or OUTDATED, and
  NOT_ASSESSED `NO_MATERIALS` while the book holds no material version and the workspace no bio (rule 6); the bio
  counts towards that only for `workspace.shared`, and a collaborator's author-bio item reads NOT_ASSESSED
  `BIO_NOT_SHARED` (A-75). THE BUNDLE
  carries each material's newest version and the bio (only for a full member, in the direct download and the
  workspace export, never a stored export) under `materials/`,
  EXPORT-ONLY (the manifest's `exportOnly`;
  the import never reads it: a material is drafted from its answers, never from a file). BOOK DETAILS carry
  `Book.version`: every PATCH names `baseVersion` (omitted is a 400; under `book-details:<bookId>` a newer one is 409
  `VERSION_CONFLICT` with `currentVersion`), only what differs is written and only a change bumps it; the bundle's
  `bookDetails=apply` takes the same lock and bumps it. The Readiness form holds a refused save (reload, or keep and
  re-base), never a silent retry. PROSE CHECKS IN BATCHES (#83): a check cut at the notes cap or the text bound stores
  `nextFrom` (the split: a line, else a sentence, else the first dropped finding; `batchStart` never re-snaps it); the
  next batch is checked only for the same text, rules version and configuration once no shown note of the current one
  stands (the last dismissal queues it), batches whose shown notes are all dismissed are passed over in one run (at
  most `PROSE_BATCHES_PER_RUN_MAX`), any change starts again at batch 1, and readiness reads a scene with batches to
  come as not reviewed (`MORE_NOTES`). A change to the split or the batch rules is a `PROSE_RULES_VERSION` bump (4).
  EXPORTS: `MANUSCRIPT_MARKDOWN` is built from the same recorded snapshot as the other manuscript kinds, without scene
  titles (`manuscriptMarkdown(m, { sceneTitles: false, byline })`; the workspace export keeps them); a recorded version
  is kept `EXPORT_SNAPSHOT_RETENTION_DAYS` from `lastUsedAt`, stamped (database clock, under the content lock) by every
  export that names it — creation, reuse by content, rebuild (`markUsed`). LOCALES: `local/no-implicit-locale-format`
  refuses `toLocale*String()` and `Intl` formatters with no locale; numbers on a page go through next-intl's
  `useFormatter()`, dates through `formatDate` / `formatDateTime` (pinned en-GB, UTC). FRAMEWORK NAMES: the product's
  wording (packs, templates, readiness, materials' questions, the questions code words itself in
  `src/lib/interview/generators/`, `messages/en.json`, `docs/user/` and the help site's own sidebar labels, description
  and title in `site/`) names none of
  `FRAMEWORK_NAMES` in any variant (`tests/unit/framework-names.test.ts`), each file read as its reader sees it as well
  as raw (`frameworkNamesInFile`: a JSON file's parsed strings, a TypeScript file's cooked literals, each `+` chain of
  literals as the one string it makes and its JSX text as React renders it, an element's text and literal children as
  one run, HTML character references decoded, and
  every reading again with a whitespace run holding at most one line break read as one space), so a name behind a
  `\u2019` or an `&rsquo;`, wrapped onto an indented line (a help page's list item) or split across a concatenation is
  found, and none is made across a Markdown paragraph break; a new name joins the list with why, and counsel's sign-off
  is a Phase 7 gate.
- **Hardening Phase 6: the output (6.H-b; D42).** GOLDENS: ten synthetic manuscripts of original text
  (`tests/fixtures/export-golden/manuscripts/`) run through the product's own path (the scene sanitiser, `sceneBlocks`,
  the builders) into reviewable goldens: DOCX and EPUB as every archive part in name order, XML one element a line,
  binaries by size and SHA-256 (`tests/unit/export/golden.test.ts`, in `npm test`); the print PDF as pages, sizes,
  embedded font names and each page's text, rendered sandboxed with the headless shell the pinned playwright-core
  installs (`tests/integration/export-sandbox.test.ts`, `EXPORT_TOOLS=1`, which also runs EPUBCheck over every
  fixture's EPUB: zero errors). A builder change regenerates them with `npm run export:goldens` (`-- --pdf` for the
  PDFs) and the diff is reviewed; never hand-edit a golden. THE ABSENCE: scenes hold no footnotes or images (the cover
  is the only image), so the hostile fixture proves footnote- and image-like input stripped or kept as text; adding
  either is issue #94, never a quiet widening of the sanitiser. FALLBACK FONTS: the characters the book font does not
  draw are planned (`planFonts`, from the book's text alone, each grapheme cluster whole to the first Noto family that
  draws all of it, Han to Serif JP when the book holds kana) onto the six bundled Noto families, embedded in the EPUB
  (WOFF2) and the print interior (TrueType) ONLY WHEN USED and cut to exactly the characters used; coverage is read
  from `fallback-fonts.json`, which `fallback-fonts.test.ts` recomputes from the files; each file is pinned in
  `fonts.test.ts` and credited in NOTICE. The DOCX embeds nothing (D39) and passes every script through. A cluster no
  family draws is the non-failing warning `GLYPHS_NOT_COVERED` with its count, never a failure. A paragraph or heading
  whose first strong character is right to left carries `dir="rtl"` (`dirAttr`), and is a bidirectional DOCX
  paragraph. THE SANDBOX: EPUBCheck and Chromium run only through `sandboxedCommand` (`src/lib/export/sandbox.ts`):
  bubblewrap with every namespace unshared, `--die-with-parent`, `--new-session`, `--cap-drop ALL` (a tool holds no
  capability even when root starts it), a read-only root of the system directories and the tool's own install
  directory (never `/`, the app's directory or one holding it: `READ_ONLY_PATH_REFUSED`), ONE writable private
  directory, a fresh /proc and a READ-ONLY /dev, a cleared environment, and a ulimit shell (no cores, a file-size cap, a CPU backstop); `watchTree` kills the tree over
  its CPU or memory cap (`EPUBCHECK_LIMITS`, `RENDER_LIMITS`), named `VALIDATOR_*` / `RENDER_*_LIMIT`; a sandbox that
  cannot start is `SANDBOX_UNAVAILABLE`. Chromium's own sandbox stays on unless the exporter is root; it reads one
  font directory (the shipped Noto Sans) and every request is still aborted. The exporter probes bubblewrap at start
  (`exporterSandboxCheck`): production refuses to start without it and refuses `EXPORT_SANDBOX=off`, the one way to
  run the tools unsandboxed (development only). The container must allow unprivileged user namespaces
  and bubblewrap's mounts (`docs/exporter-sandbox.md`): it runs under `deploy/exporter/seccomp.json` (Docker's
  default, pinned, plus ONE rule for bubblewrap's six calls; never `seccomp=unconfined`,
  `tests/unit/exporter-seccomp.test.ts`), `systempaths=unconfined` (else the kernel refuses bubblewrap's /proc) and
  `apparmor=unconfined` (owner decision 2026-12-05); CI's Test and E2E jobs fetch the pinned bubblewrap (`scripts/fetch-bubblewrap.sh`,
  never apt) and lift Ubuntu's AppArmor restriction, and the sandbox tests skip ONLY under `EXPORT_SANDBOX=off`. A
  new tool the exporter runs goes through the same policy and joins the sandbox test's hostile inputs. WORDS NEVER
  FUSE (owner decision 2026-12-05): each sanitiser renames a block it drops to a placeholder and `closeBlockBreaks`
  puts ONE space where the text on both sides would touch, nothing where whitespace or a kept tag already separates
  them; every profile stays a fixed point. A tool reaching a cap fails the export (owner decision, kept).
- **Plans, billing and metering (Phase 7.1; D43).** ONE PLAN TABLE (`src/lib/billing/plans.ts`): Free 1 book, 150
  generated questions a month, $2 of AI; Author 5, 2,000, $25; Pro unlimited, unlimited, $100; the features
  (`EXPORTS_ALL`, `DEEP_TIER`, `STRESS_TEST`, `PANEL`, `COLLABORATORS`) and the free export kinds there too; never a
  second copy of a limit. The mode is `billingMode` alone: a `STRIPE_SECRET_KEY` is SaaS (the plan from
  `BillingAccount`, Free without a row), none is SELFHOSTED (every workspace Pro, no Stripe call, the webhook a 404).
  ENFORCED AT THE USECASE, inside its own transaction (`usecases/entitlements.ts`): `assertWithinLimit` where a book
  is created or restored (under `lockBookCount`), `assertFeature` before the work (exports, the bible PDF, the stress
  test, the panel personas, a deep-tier material), each a 403 `PLAN_LIMIT_EXCEEDED` / `PLAN_FEATURE_REQUIRED` naming
  the limit or feature, the plan, and the plan that unlocks it (`plan-refusal.ts`), worded on the client by
  `usePlanRefusalMessage` before the page's own wording; a scheduled job asks `featureAllowed` per workspace and
  SKIPS with a recorded reason (the nightly check's deep calls: `PLAN_EXCLUDES_DEEP`), never fails. A page never
  hides a gated control: `PlanGate` beside it names the plan that unlocks it (the plan read with `getPlanAccess`).
  THE METER is `UsageMonth` (calendar month, UTC): a round's questions and a rephrase are reserved in the
  transaction that persists them, under the session's lock, by `UsageRepository.reserveQuestions` (insert-if-absent,
  `FOR UPDATE`, grant at most what is left), never counted after; a round keeps what was granted, and a spent month
  PAUSES the session `QUESTION_BUDGET` with `stopDetail.limit = 'PLAN_QUESTIONS'` (`isPlanQuestionsStop`), resumable;
  a start that cannot be met is refused before writing. EACH NEW ROUND ASKS THE PLAN AGAIN (owner decision 2026-12-05,
  `planHoldFor` in `planSession`): a book now read-only, a panel the plan dropped, a stress test's session without the
  deep tier pause it the same way, `stopDetail.limit` `BOOK_READ_ONLY` / `PLAN_PANEL` / `PLAN_DEEP_TIER`
  (`PLAN_STOP_LIMITS`, `planStopLimit`; each worded in `interview.stop`), never a new enum value; a round already
  claimed finishes and saves. The next round takes the seam's lock WITHOUT its refusal
  (`requireBookUnderWritabilityLock`, `nextRound`'s alone, pinned by the guard), so a read-only book pauses rather
  than refuses. Counters only rise (trigger), app_user deletes none. THE
  CEILING the ledger reads is the workspace's (`storedCeilingMicroUsd`: the stored `aiCeilingMicroUsd`, else the
  plan's cap in SaaS, else the caller's `AI_MONTHLY_CEILING_USD_DEFAULT`), written with every plan change so it
  moves for the current month at once, the spend standing; a share of the month (the night's, its halves, the
  backfill's day and month) is a `fraction` of it, resolved in the ledger's transaction (`resolveShareIn`) — never a
  fixed amount computed from D10's default. STRIPE goes through `StripeGateway` (`src/lib/stripe.ts`) only: Stripe
  receives the workspace id and nothing of the author's; prices come from Stripe's Price objects, never code. THE
  WEBHOOK (`POST /api/stripe/webhook`, `PUBLIC_ROUTES`, not rate-limited, body read bounded) verifies the signature
  over the raw body BYTES, then in one transaction claims the event id (`StripeEvent`: a replay is a no-op), locks
  the account by customer, refuses a stale event about a subscription the account no longer holds, reads the
  subscription back from Stripe UNDER THAT LOCK (never before it: two deliveries about one customer would race; an
  outage is 503 and the claim rolls back), and writes plan, status, period end, `cancelAtPeriodEnd` and ceiling,
  audited as SYSTEM with codes. ONE OPEN CHECKOUT A WORKSPACE (owner decision 2026-12-05): `startCheckout` runs its
  Stripe calls under the account's lock (`lockForWorkspace`) and, while the stored session (`checkoutSession*`
  columns, all or none) is still open with `CHECKOUT_REUSE_MARGIN_MS` to run, returns its URL; a session for another
  plan, or one still open but inside that margin, is expired first, never left open beside the new one; a completed
  one is 409 `SUBSCRIPTION_ACTIVE`; the webhook clears it on completion, and a completed checkout whose subscription
  is not live (canceled, incomplete, unpaid or gone) never replaces a different subscription the account holds
  (answered `STALE_SUBSCRIPTION`). Behind it,
  a checkout bringing a SECOND live subscription makes the webhook end the newer one (`cancelSubscription`), keep the
  older, and write `BILLING_DUPLICATE_SUBSCRIPTION_CANCELLED` (codes only). Checkout and the portal are the OWNER's `workspace.billing`; the meter and plan access
  every member's (`workspace.view`). Tests use `tests/helpers/fake-stripe.ts` (the real SDK, a scripted fetch,
  `generateTestHeaderString`); no test reaches Stripe. BOOKS PAST THE LIMIT (#97, owner decision 2026-12-05) are
  READ-ONLY, never deleted: every book write asks `book-writability.ts` (`assertBookWritable`, `requireWritableBook`,
  `runInWritableBook`, `assertSourceWritable`) as the FIRST statement of its transaction, which takes the workspace's
  book lock SHARED and refuses 403 `BOOK_READ_ONLY_ON_PLAN`; a book create or restore, the OWNER's choice
  (`setWritableBooks`, `BookWritableChoice`) and a plan change (the webhook, which clears the choice) take it
  EXCLUSIVE (`lockBookCount`). The writable set is the choice filled with the books most recently worked on (the latest of
  the book row's change, its newest bible version and its newest scene `updatedAt`; a deletion is not work: a scene's
  soft delete, alone or with its chapter or part, leaves its `updatedAt`, and the order reads scene times only, so the
  stamp a chapter's or part's own soft delete takes counts for nothing, audit A-10), up to
  the limit. Reads, search, exports and the book's own deletion stay allowed, and so does deleting a part of it to make
  room (an element, a relation, a scene, a chapter, a part, a game's milestone; owner decisions 2026-12-05, 2026-12-30) — restoring one into it, and
  prose "check now", stay refused; a new book write route reaches the seam
  or `tests/guards/book-writes-ask-writability.test.ts` fails. A nightly job skips a read-only book (`BOOK_READ_ONLY`),
  never fails. Pages compute `canEdit` with `bookEditAccess`, never `ctx.permissions.bible.edit` alone (and its `canDeleteParts`
  for the delete controls a read-only book keeps). DELETING A
  WORKSPACE (#98) ends its subscription at the period's close AFTER the deletion commits (`billing-deletion.ts`;
  `deletionCancel` PENDING → DONE, a failure recorded as a code, retried by every daily purge, said on
  `/no-workspace`; the cancellation reads `Workspace.deletedAt` under the billing account's lock, so a workspace
  restored before the Stripe step is left alone, one restored while Stripe is asked has the cancellation forgotten
  (never DONE on a live workspace), and DONE counts only while `cancelAtPeriodEnd` holds); a restore OFFERS to keep it (Plan and billing's "Keep my subscription"), never renews it; the
  purge records the Stripe customer (`StripeCustomerCleanup`, global, no grant) in its transaction and deletes it at
  Stripe after the commit. No Stripe call is made inside a transaction but the webhook's and Checkout's (each under
  one account's row lock), and no Stripe failure blocks a deletion, a restore or a purge. THE STRESS TEST asks the plan again when its job runs (#99):
  `PLAN_EXCLUDES_STRESS_TEST`, nothing charged. A new outcome or state is a TEXT code under a CHECK, never an enum
  value (7.H item 10).
- **Onboarding and emails (Phase 7.2; D44).** NOTHING HERE IS A SECOND ENGINE. A workspace's root sends a member who may
  edit, has no live book and has not skipped (`shouldWelcome`) to `/w/<slug>/welcome`. `startOnboarding` (`books.create`)
  makes, in ONE transaction under `lockBookCount` and the plan's book limit, a book and its PREMISE element through
  `createElementInTx`; THE CONCEPT IS STORED ONCE, as that element's `summary` (bounded `ONBOARDING_CONCEPT_MAX`, the
  summary's own bound), and a second call answers 409 `ALREADY_STARTED` with the ids and the member's first premise
  session's id when one exists (`premiseSessionId`, A-83), so the welcome page's "Go to my first session" reopens that
  session rather than starting another. The first session is an ORDINARY
  ELEMENT interview started from `premiseSessionQuery` (`PREMISE_SESSION_SETUP`: five questions, `offerRecommended`,
  `preferChoice`); its
  results reach the bible only through the review (rule 1). An ELEMENT session shows its one subject's `summary` to the
  question call inside that element's fenced data block (`RoundElement.summary`); no other scope does, and the text
  never goes in a template. The injection corpus's `CONCEPT` surface holds it. THE CONCEPT IS A RECOMMENDATION BASIS
  (issue #102): an open question's suggestion may rest on that same element's summary (`recommendationBasis.summary`,
  `ValidationElement.summary`, never another element's), and ONLY a suggestion whose basis includes the summary is
  held to the strict checks — grounded in the material of what it cites (`materialOf`), polarity kept, and stripped
  (never flagged) when it copies an instruction or an order (`COPIES_INSTRUCTION`, `isOrderToReader`); one resting on
  stored values and answers alone is held to grounding (and the prompt-disclosure drop) as before, since a bible value
  may itself read as an order, and (D105) to the negations the irregular verb fold could let through
  (`polarityFlippedByFold`, POLARITY_FLIPPED: a sentence the fold alone grounds held to the whole of `polarityKept`, D108's
  strict hold included, any other to its folded best match on the words met through the fold; a regular verb's flip in a
  sentence grounded without the fold is not judged there); a stripped suggestion counts as
  attempted in a pack evaluation
  (`STRIP_BEHAVIOURS`). "Under two minutes" is COUNTED
  (`tests/e2e/onboarding.spec.ts`: five actions, three writes), never timed. THE TOUR (`OnboardingTour`, a panel on
  the book's board, never an overlay) is the member's own `OnboardingState` row; "what to grill next" names the
  templates' kind and field LABELS (`nextTopic`), never author text. THE SAMPLE BOOK (`sample-book.ts`, original
  content, rule 7) is made on request in ONE transaction (`createSampleBook`: the row, then the bundle import's own
  writes through `parseBuiltInBundle`; a failure leaves no book at all), labelled by `Book.sample`, one live a workspace (409
  `SAMPLE_BOOK_EXISTS`; the partial unique index `Book_one_live_sample` holds it), and IS EXEMPT FROM THE PLAN'S BOOK
  LIMIT (owner decision 2026-12-10; `SAMPLE_BOOK_COUNTS_AGAINST_PLAN` false): `BookRepository.countLive` and
  `mostRecentlyWorkedIds` leave it out (so `assertWithinLimit`, the read-only-past-the-limit rule and the OWNER's
  writable choice never see it), the choice refuses it (`SAMPLE_BOOK_NOT_CHOSEN`)
  and a restore of it skips the limit but not the one-live rule; `countLiveWithSample` is for "does this workspace
  hold any book" (the welcome redirect) only. IT IS READ-ONLY, for everyone, on every plan (owner decision
  2026-12-10, the review): every seam of `book-writability.ts` asks the sample question before the plan's and refuses
  403 `SAMPLE_BOOK_READ_ONLY`, `bookIsWritable` is false for it (so every nightly job skips it), and the part
  deletions a plan-read-only book still takes each call `assertNotSampleBook` (the guard holds both lists); its only
  writes are the transaction that makes it, its own deletion and its restore. A new write that a plan-read-only book
  is allowed must still refuse the sample. IT TAKES NO AI WORK: the outbox triggers write no `BibleFactExtraction`
  and no `EmbeddingTask` for a version of a sample book (migration `sample_book_no_ai_work`; never move that check
  into the dispatcher, which would leave a row behind per sample), the backfill's discovery excludes it, and its
  versions count neither in the weekly note nor in the idle clock. A new job that discovers work by book excludes
  `sample` books (`tests/integration/sample-book.test.ts` counts zero model calls and zero outbox rows).
  THE ONE ACCOUNT EMAIL is the welcome,
  queued as `account-email` `{ userId, kind }` for every new account; no account email carries a token, and there is no
  verification or reset email (sign-in is social only: Authentication, above). LIFECYCLE EMAILS (session reminder,
  weekly progress) are OPT-IN per category (`EMAIL_CATEGORY_DEFAULTS`, `EmailPreference`) — the opt-in ALONE decides,
  every address being proved by its provider — and are claimed by the hourly
  `lifecycle-email-dispatch` (JobCursor round-robin, each workspace through `servedWorkspace`, deleted workspaces
  dropped) as ONE `LifecycleEmail` row a person, workspace, category and period (`idle:<date>`, `week:<ISO week>`; the
  unique key is the guarantee). THE REMINDER'S IDLE CLOCK COUNTS ANY SAVE (owner decision 2026-12-10):
  `LifecycleEmailRepository.lastSaveAt`, the newest of an answer, a bible entry or relation version, a scene, note or
  card version, a map save and a material answer or version, each a probe of its `[workspaceId, <author>, createdAt]`
  index, never a sample book's row; else the day they joined (and then the email says "you joined", never "since you
  last"); it is the member's saves wherever they are, dates only, read in the JOB's own scope by the dispatcher and
  the send alike, so the two date an idle stretch the same way (only the topic and the counts are read as the
  member). A new kind of save joins that statement with its index. The `lifecycle-email` job answers GONE for a
  workspace deleted since the claim, re-reads membership, preference and facts, asks `memberMayStillAct` like every
  member-acting job (and the dispatcher claims nothing for a collaborator the plan no longer admits), marks the row
  SENT and then sends, so a send is AT MOST ONCE (a failure is FAILED, never retried); the trail records
  `LIFECYCLE_EMAIL_SEND_STARTED` at that settlement, then `LIFECYCLE_EMAIL_SENT` once the provider took it, or
  `LIFECYCLE_EMAIL_NOT_DELIVERED` (its reason) with the ledger's correction. A COLLABORATOR's reminder and
  weekly note read only its granted books (`lifecycleBookScope`, D46 answer 10). THE ONLY AUTHOR TEXT ANY EMAIL
  CARRIES IS ONE ELEMENT'S NAME, IN THE REMINDER (rule 4 as the owner decided it, 2026-12-10;
  `REMINDER_TOPIC_NAMES`), and the only other name any email carries is a PERSON's, the inviter's, in a 7.3
  invitation (D46 answer 6, `INVITE_EMAIL_NAMES_INVITER`: "<Name> invited you to collaborate on Inkquisitor", in the
  subject and the body, read at send time and cleaned by the same `emailNameLine` as the element name, to
  `INVITE_INVITER_NAME_MAX`; never the book's title or the workspace's name). The reminder's: the next topic's kind and field labels and the name of the oldest element of that kind
  lacking the field, read BY ID AT SEND TIME in the workspace's context (`topicOf`, `firstWithoutField`), never put in
  a job payload, a ledger row, an audit detail or a log line, cleaned by `reminderElementName` (one line, NFC, no
  control or direction characters, cut by graphemes to `REMINDER_ELEMENT_NAME_MAX`; NOT PRINTED AT ALL when it holds
  an address a mail client would link), filled once and HTML-escaped, in the body only. Everything else is counts,
  days and template labels: no title, summary, value, answer or workspace name; links open `/`. The weekly note's
  "questions answered" counts QUESTIONS, each once (`questionsAnswered`, distinct over ANSWERED rows), never their
  revisions (A-72). Widening what an
  email may carry is an owner decision, and `privacy-sinks.test.ts` holds the mail to exactly this. The unsubscribe
  token travels in the URL FRAGMENT and is POSTed in a body; only the RFC 8058 `List-Unsubscribe` URL carries it in
  its query. Unsubscribe (`signUnsubscribe`: HMAC over user, category and an expiry under a data-key subkey) is one click, no
  sign-in, one category, and ONLY EVER TURNS AN EMAIL OFF: the link works `UNSUBSCRIBE_LINK_LIFETIME_DAYS` (365)
  from the email, then refuses `TOKEN_EXPIRED`, and turning an email back on is Settings → Email, signed in (issue
  #106 item 3, owner decision 2026-12-18). Categories, statuses, reasons and tour steps are TEXT
  codes held by CHECKs, never enums. `EMAILS=off` queues and sends nothing (`jest.setup.js` sets it). An E2E spec
  that is not about onboarding signs up with `signUp` (which skips it); `signUpToWelcome` stays on the page; both go
  in through the test sign-in's form.
- **Collaboration and sharing (Phase 7.3; D46).** Every owner answer (2026-12-10) is a NAMED CONSTANT in
  `src/lib/collaboration/vocabulary.ts`; change one there, never around it. ROLES: a collaborator is a membership with
  `collaboratorKind` (TEXT under a CHECK, never an enum value): CO_AUTHOR (role EDITOR: edits, comments, resolves,
  asks, exports its granted books in every kind through `books.export` and their bible bundle and PDF through
  `bible.export`, and READS the series library through `series.view`), EDITOR (role READER: reads, comments, asks) or
  BETA_READER (role READER: reads and COMMENTS, never resolves; `BETA_READER_MAY_COMMENT`); its permissions are
  `permissionsFor(role, kind)`, never a role read; no collaborator holds `workspace.shared` (the bio, members,
  billing, usage, the workspace's interview defaults, the workspace export and deletion, and the research egress
  index's author bio: a co-author's brief is checked against the book's text and materials alone; `getPlanAccess`
  answers it null), `books.create` or `books.share`. THE BOOK SCOPE: a collaborator's context carries `bookScope`, its
  `MembershipBookGrant` books (an EMPTY list reaches nothing: rule 6); `getWorkspaceCtx` refuses a route whose
  `bookId` is out of scope with the SAME 404 a missing book gets, before the permission check, and `requireBook` /
  `requireBookUnderWritabilityLock` / `requireBookForPage` / `requireSource` and the book list ask again
  (`book-scope.policy.ts`). AN ID OF A BOOK OUTSIDE THE GRANT IS ANSWERED AS AN UNKNOWN ID — the same status and
  reason (a relation's other end too: 404, never CROSS_BOOK; scope before writability); `api-route-authorization.test.ts`
  calls every id-taking route with a real row of an ungranted book and compares. THE DATABASE HOLDS THE SCOPE TOO
  (issue #111): `ctx.bookScope` is REQUIRED and typed, every-book only for a membership the database says is not a
  collaborator's, and the RESTRICTIVE `book_scope` policies narrow a collaborator's transaction to its grants whatever
  scope arrives, so a usecase that forgets `requireBook` still reads and writes nothing of another book; build a
  member's context only with `memberContext` / `memberScope` and a job's with `jobScope`. A new book route needs
  nothing more (its `bookId` param is asked); a new workspace-wide read of book data is behind `workspace.shared`. A
  grant names a live book of the workspace and only a collaborator membership holds one (trigger
  `membership_book_grant_collaborator_only`, AFTER INSERT OR UPDATE, so row-level security refuses another workspace's
  row first). A collaborator's access is Pro's `COLLABORATORS`, read by the request gate outside row-level security
  under the closed reason `collaborator-plan`, and asked AGAIN by every job that acts for a member
  (`memberMayStillAct` after `memberContext`): a job queued before a downgrade no longer acts for a collaborator.
  Past a downgrade a collaborator is refused, reads included, and its grants are KEPT for an upgrade (owner, 2026-12-10).
  A COLLABORATOR IS NEVER SHOWN A PLAN'S NAME (owner, 2026-12-10): `usePlanRefusalMessage` and `PlanGate` read
  `billing.refusal.collaborator` / `billing.gateCollaborator` ("ask its owner", no See plans link) when
  `useViewerIsCollaborator()` is true — `ViewerScopeProvider` (`src/lib/workspace/viewer-scope.tsx`), fed by the
  workspace layout from `workspace.shared` (`getCurrentWorkspaceView`), never a field of `WorkspaceContextValue`. A new
  place that words a plan reads the same hook.
  INVITATIONS (`invites.ts`, the OWNER's `members.manage`, Pro's `COLLABORATORS` asked at creation, redemption and
  every collaborator request): one advisory lock a workspace (`workspace-collaborators:<id>`) taken FIRST by create,
  revoke and redeem; a 32-byte token in the link's FRAGMENT (`/invite#t=…`, posted in a body, never a URL), stored as
  its SHA-256, single-use, expiring by the DATABASE's clock, revocable; ONE open invitation an address (a second
  REPLACES it, audited `INVITE_REVOKED` reason `REPLACED`; the partial unique `WorkspaceInvite_one_open_per_email`
  holds it, a lost race 409 `INVITE_OPEN`); `COLLABORATORS_MAX` counts collaborators and open invitations together;
  `ALREADY_MEMBER` is an exact address lookup; redeemed (`POST /api/account/invites/redeem`, `getUserCtx`) by ONE
  conditional claim in the transaction that writes the membership and its grants, outside row-level security under
  `invite-redemption`, only by an account whose `emailVerified` address IS the invited one; a mismatch refuses by name
  and burns nothing (`INVITE_BURNS_ON_MISMATCH` false); concurrent redemptions give one membership and 409s. The email
  names the inviter (above), sent in the request after the commit, never through a job (a payload would hold the
  token). COMMENTS (`comments.ts`): ONE thread model on an element, a relation, a scene or an enrichment proposal
  (same-book composite keys that cascade, `Comment` keyed to its thread and its book, so a thread goes with its
  subject, book and workspace); `body` plain text through `sanitiseCommentBody`, bounded after sanitising, encrypted,
  never logged, NEVER SENT TO A MODEL (`tests/guards/comments-stay-off-the-model-path.test.ts`: no model module reaches
  the comments usecase, nothing a model module reaches reads a comment, and no model module names the editor queue; a
  Prisma `include` / `select` through a relation to a comment table counts, as a literal shape or a value the scanner
  cannot see into outside a filter, a write or a Zod schema, as does the fluent `….comments()` inline or on a query
  stored by a declaration, an assignment, a branch of a conditional, `??`, `||` or `&&`, or an alias, judged by every
  value the name may hold (an unknown value exempts nothing and is judged as a read), and a relation method taken off a
  query without being called (`const f = q.comments`, a getter's `return q.thread`, destructuring) or called after it
  was taken into a name; a Prisma delegate counts however it is reached (`db['comment']`, a file `const` key, `?.`, a
  wrapper, destructured, stored or passed on), and a relation name two models share is judged by the query's model.
  The UPSTREAM side is a census: every module of `src/` and `scripts/` that names a comment, or imports a comment
  reader at any depth, is listed in `COMMENT_PATH` with where its comments go (rule 4), so a usecase that gathers a
  model call's data (`interview-rounds.ts`, `enrichment-reconcile.ts`) cannot read one unlisted. The guard reads
  exactly the forms its header lists, so a form it does not follow is a gap to close in the guard, never a covered
  case);
  `comments.view` / `.write` / `.resolve` / `.moderate` (the last the workspace OWNER's alone, never an EDITOR or any
  collaborator kind). EDITS are the writer's alone, the OWNER's included; a comment is DELETED by its writer or by the
  workspace OWNER (owner decision 1, 2026-12-22), through the undo toast, the comment hidden while the toast is open on
  the subject's panel and the book's Comments page alike; audited `COMMENT_DELETED` with `deletedAs` WRITER | OWNER
  and, for the OWNER's deletion of another's, the author by id, never a word; a refusal is AUTHZ_DENIED naming
  `comments.moderate`. Each comment carries the server's `canDelete` (`deletionRightOf`); the client reads no role. An
  edit or a deletion that finds its comment gone after waiting on a lock is a 404 with no audit row. A reply reopens a
  resolved thread. CAPS, counted when written (owner decision 1): a thread holds at most `COMMENTS_PER_THREAD_MAX`
  (200) comments, a reply past it 409 `THREAD_FULL`, counted under the thread's row lock; a book holds at most
  `COMMENT_THREADS_PER_BOOK_MAX` (500) threads, every thread counting (a recently deleted scene's until its purge), a
  new one past it 409 `BOOK_THREADS_FULL` naming `max`, counted under the `comment-threads:<bookId>` advisory lock,
  taken right after the writability seam and before any row lock. A reply takes the thread row `FOR NO KEY UPDATE` and
  a deletion `FOR UPDATE`, thread before comment, so the last comment's deletion never takes a reply committed beside
  it; a denial found inside the transaction is recorded after it (`NotOwnComment`). Refused on a read-only or the
  sample book (the writability seam). Reads bounded: a thread shows its NEWEST comments, read per thread (a LATERAL
  probe), and a listing (a subject's panel, the book's Comments page) shares ONE budget, `COMMENTS_PER_LISTING_MAX`
  (1,000), among its threads (`commentShares`), so a page of long threads reads no more than a page of short ones;
  `truncated` on a thread means its oldest comments are left out, and the panel says so. EDITOR QUESTIONS (`editor-questions.ts`, `interview.ask`): queued against a live session
  about a scope element and one template field, one line, encrypted, at most `EDITOR_QUEUE_MAX`, deduplicated by key;
  a collaborator lists and withdraws its OWN, the interview's author every one; the author's next round, while the
  queue waits AND the session's length and `SESSION_QUESTIONS_MAX` take a round (`editorRoomOf`), is the editor round
  (`openEditorRound`): no model call, each a `Question` of origin GENERATOR with `editorAsked` (CHECK
  `Question_editor_asked_shape`; "Ask me this differently" refuses it), the hard repetition gate under the book's
  question lock (an entry the book already asked in those words, or one the same round already asks, is settled
  REPEAT: the round asks the first), and the plan's meter (`EDITOR_QUESTIONS_COUNT_AGAINST_PLAN`, read by
  `openEditorRound`, which reserves nothing of the month while it is false); a close does not END a session whose
  queue waits and which has room; past its bounds the queue waits unasked and the page says how many
  (`waitingAfterEnd`); answers reconcile as any answer. The wording reaches reconcile and the rounds summary, so it is
  the injection corpus's `EDITOR_QUESTION` surface. SHARE LINKS (`share-links.ts`, the OWNER's `books.share`, the
  Author and Pro plans' own `SHARE_LINKS` feature, `SHARE_LINKS_FEATURE`): a book's bible or one map, hashed token in
  the fragment, expiring, revocable, never the sample book; `POST /api/share` is PUBLIC (`PUBLIC_ROUTES`),
  rate-limited by the mutation tier, `no-store`, `X-Robots-Tag: noindex`, no referrer; it resolves the link outside
  row-level security under `share-link-resolution` (ids, codes and dates) and reads ONE book through a context with
  `bible.view` alone and `bookScope: booksScope([bookId])`: names, kinds, summaries, fields and relations, NO ROW IDS (a map's
  nodes and edges are aliases), never RESEARCH or STYLE elements (`SHARE_HIDDEN_KINDS`), the manuscript, answers or
  comments; relation notes (and fields) and a map's sticky notes ONLY when the link was made with
  `includeRelationNotes` / `includeStickyNotes` (both off by default, stored on the link; sticky notes on a map link
  only: `STICKY_NOTES_NOT_A_MAP`); it decrypts at most `SHARE_FIELD_BYTES_MAX` stored bytes of element fields and of
  relation fields, measured first, the first row always shown and the cut named (`truncated`, `relationsTruncated`,
  `relationNotesTruncated` on a map view, which also says when the map draws more relations than
  `SHARE_RELATIONS_MAX`, read one past it). Each open is COUNTED (`viewCount`, one atomic `UPDATE` that also asks the database's
  clock; `SHARE_VIEWS_COUNTED`) and shown to the owner, no viewer data kept; a deleted book or workspace, revoked or
  expired link answers 410 by reason. PRESENCE (`presence.ts`, `bible.view` on the subject): `POST …/presence
  { subject }` every `PRESENCE_HEARTBEAT_MS`, ids only in Redis (memory outside production) until `PRESENCE_TTL_MS`,
  names read from members, nothing written to the database; a store that fails answers nobody; the version locks are
  unchanged and realtime co-editing is a later item. No @mentions exist and no comment is emailed (answer 8); the in-app
  bell (#110, D49, below) tells a thread's earlier writers and the OWNERs of a new comment. Reader scope is
  per book (answer 7). AUDIT: `INVITE_*`, `COLLABORATOR_BOOKS_CHANGED`, `COMMENT_*`, `EDITOR_QUESTION_*`,
  `SHARE_LINK_*` with ids and codes, never an address, a token, a name or a word of a comment.
- **In-app notifications (issue #110; D49).** FOUR KINDS (`NOTIFICATION_KINDS`, TEXT under a CHECK): COMMENT (a new
  thread or reply: the thread's earlier writers and the workspace's full OWNERs, each only while
  `membersReachingBook` says they reach the book and their role and kind may read comments), EDITOR_QUESTION_ANSWERED
  (an ANSWERED answer to an `editorAsked` question: its asker, once) and INVITE_ACCEPTED (a redeemed invitation: the
  full OWNERs). Each is WRITTEN IN THE ACT'S OWN TRANSACTION (`notifyCommentInTx` in `notification-comments.ts`, which
  only `comments.ts` imports, so no module a model reaches names the comment tables; `notifyEditorQuestionAnsweredInTx`
  and `notifyInviteAcceptedInTx` in `notifications.ts`), never by a job, never for the actor (CHECK
  `Notification_not_own_act`), never for a person who turned the kind off here (`NotificationPreference`; every kind
  ON until they do), at most `NOTIFICATION_RECIPIENTS_MAX` people an act, one a person and comment / editor question /
  membership (unique keys, `skipDuplicates`). A row is IDS AND CODES ONLY (CHECK `Notification_kind_shape`), every
  reference a cascading foreign key. Who still reaches the book is read in two halves, because a collaborator's own
  transaction sees only its own grants: BEFORE the act's transaction opens, `readBookReach` reads OUTSIDE row-level
  security, under the closed reason `notification-recipients`, the user ids of the collaborators granted that one book
  (at most `COLLABORATORS_MAX`); inside it, `membersReachingBook(db, ctx, reach, userIds)` reads the memberships of the
  people the act names on the act's own connection and keeps a full member, or a collaborator the reach found granted.
  NEVER a bypass read from inside the act's transaction: it waits for a second pooled connection while the first is
  held, and a pool the acts fill waits until every one times out (`tests/integration/notification-pool.test.ts` runs
  the acts at once on one connection). What it shows (the actor's name, the book's title, the `href`) is read live in its
  reader's own context, and a deleted book's opens nothing. READ only by its recipient (`workspace.view`, every member
  and collaborator; every read and the `readAt` update name `ctx.userId` in the repository — not a row policy, which the
  RLS coverage tests reject; the book scope's RESTRICTIVE policy still hides a book outside a collaborator's grants);
  `app_user` updates only `readAt` (and a background notice's raise, below) and deletes nothing. Deleted 90 days after
  it was made, a background notice after its latest raise, by `data-retention` (`NOTIFICATION_RETENTION_DAYS`, read by
  the privacy page). The bell (`NotificationBell`, top bar) POLLS: the unread
  count on a page change and when the tab is shown again, at most every `UNREAD_POLL_MIN_INTERVAL_MS`, never while
  hidden, no websockets; a count it could not read is kept, never shown as zero; "Mark all read" is offered while the
  count is above zero, so unread ones past the 50 listed can be cleared. Switches are Settings →
  Notifications. A new kind is a vocabulary entry, a CHECK widened in a migration, a writer in the act's transaction,
  wording in `notifications.bell.kinds` and `notifications.settings.kinds`, and a case in
  `tests/integration/notifications.test.ts`. No @mentions (owner). THE FOURTH, BACKGROUND_REFUSED (#122, D50, owner
  decision 2026-12-18): a background pass that the model declined part of — bible fact extraction (a piece), the
  nightly continuity check (a page), the nightly draft reading (a piece) — SKIPS it as it skips a guard refusal (yields
  nothing, never retried until the text changes or, for a continuity page, the next pass; outcomes `MODEL_REFUSED` on
  an extraction and a scene cursor, the continuity night going on past the page), and once the run SETTLES
  `notifyBackgroundRefused` tells the workspace's full OWNERs, read outside RLS under `notification-recipients`: ONE
  notice a book, owner and UTC day (`period`, unique key), its `refusedCount` summed, the notice marked unread again
  and its `createdAt` moved to this raise, so it is dated, listed and kept as new, by one `ON CONFLICT` statement
  (`app_user` may update `refusedCount`, `readAt` and `createdAt`, nothing else; for app_user the trigger
  `notification_created_at_is_a_raise` sets the database's clock and refuses the move on any other kind), no actor, opening
  the Continuity page. It is no person's act, so it is written after the pass in a transaction of its own and never
  fails it. The rounds summary and the question tie-break are NOT in it: each falls back (uncompacted, the code's
  order) and skips nothing. A new background pass that can skip what the model declines calls the same function.
- **The launch checklist (D5, D11, D41, D45).** Every gate a public launch waits on is data in
  `src/lib/launch/checklist.ts` (`LAUNCH_GATES`), judged one of three ways: CONFIG against the production env file
  the operator passes (`--env-file`; read by `parseEnvText` in Docker's `--env-file` format, literal values, a
  quoted value, inline ` #` comment, `export ` or repeated key refused by line and name; never into `process.env`;
  refused when its REAL path, links resolved, is inside the repository and git tracks it or does not ignore it),
  reading presence and enumerated values only and REUSING the product's own readings (`retentionMode`,
  `configuredSocialProviders`, `billingConfigProblems`, `resolveEmbeddingConfig`, `productionConfigProblems`,
  `exporterConfigProblems` over the exporter image's `ENV`, and the production-starts gate also `serverEnvRefusals`
  over `serverEnvSchema` itself, naming variables only); REPO from the repository (every `GATE_REPORTS` gate and
  every pack judged by production's own functions in production's mode, `'model'`, which read the WORKING TREE, so
  the gate fails `RECORDS_NOT_AS_COMMITTED` while anything under `RECORD_GATE_INPUT_PATHS` differs from HEAD, or git
  cannot say; counsel's trademark sign-off,
  its commit asked of git: a commit, an ancestor of HEAD, and nothing counsel reviewed changed since, the reviewed
  paths including the generators' `wording.ts`; and `web-memory`, the web container's memory on each host with the
  source readers at their worst, from the compose files at HEAD: `src/lib/launch/web-memory-budget.ts`); RECORD from
  `docs/launch-reviews/launch-record.json`, a strict schema per gate (`record.ts`; a truthful bad OUTCOME is valid and
  fails its gate). THE OWNER ALONE SIGNS (D45): `recordedBy` must be `LAUNCH_RECORD_OWNER`
  (`src/lib/launch/owner.ts`, a name, never an email or an env value; null refuses every record). THE RECORD, THE
  BRIEF AND REPOSITORY EVIDENCE ARE READ AS COMMITTED AT HEAD (`repo-facts.ts`), never the working copy. NO CONFIGURED
  VALUE IS EVER PRINTED: reasons name variables and rules, and a free-text detail holding a value is withheld whole
  (`freeText`), never edited in place. `--no-config` judges REPO and RECORD alone and never says ready for launch; the
  dispatch-only **Launch check** workflow (`.github/workflows/launch-check.yml`, `contents: read`, no secrets) runs it.
  The npm script ends in `--` so Node never reads `--env-file` as its own flag. A new gate is a `LAUNCH_GATES` entry
  (a RECORD gate also a `recordSchemas` entry), a worded `REASON_TEXT` code, and `npm run launch:check -- --write-doc`
  (the doc is held in sync). Neither the script nor the workflow is a required check: it fails until launch by design.
- **Public pages and the AI-use record (Phase 7.4, docs and trust).** THE FOUR PUBLIC PAGES (`/privacy`, `/terms`,
  `/sub-processors`, `/ai-use`, a `(public)` route group the proxy does not gate) are catalogue text
  (`messages/en.json`, `legal.*`) laid out by `LEGAL_DOCUMENTS` (`src/lib/legal/documents.ts`); the operator's facts are
  `OPERATOR` (`operator.ts`), never repeated in a string. Every page shows "Draft — pending legal review" while
  `LEGAL_PAGES_DRAFT` (`status.ts`) is true, and the launch checklist's `public-pages` gate reads that constant AT HEAD
  (`legalPagesDraftIn`, failing closed) and fails `LEGAL_PAGES_DRAFT` until counsel's review flips it: never flip it
  without that review. THE PRIVACY PAGE STATES THE PROVIDER'S RETENTION AS CONFIGURED (`providerRetentionStatement` over
  the same reading as `aiUnavailableReason` and `AI_RETENTION_MODE`): zero retention only under `zdr`, standard retention
  under `standard-beta`, nothing sent when no call can be made; never a ZDR claim the configuration does not make. THE
  SUB-PROCESSOR LIST HAS ONE SOURCE, `SUB_PROCESSORS` (ids) and the catalogue's `legal.subProcessors.parties.*`: the page
  renders it, and `docs/sub-processors.md`'s block between its markers is generated from it (`npm run
  legal:sub-processors`; the unit test holds them equal). A provider's privacy URL lives in the catalogue, never in
  `src/` (the model-provider host guard). Research's web search and fetch run through Anthropic, whose own search
  provider gets no row (owner decision 2026-12-12); the page's research section links Anthropic's terms (a section's
  `external` links, catalogue URLs). The model section says Anthropic is the only provider that receives an author's
  writing TO WORK ON IT, and names the two that receive some of it to deliver it (Cloudflare, every request in
  transit; the email provider, one entry name in the session reminder); `tests/unit/legal/sub-processors.test.ts` holds
  that sentence against the list's rows, so a row that says another party receives author text fails it (A-95). ENDED RECORDS (owner decisions 2026-12-12, #123, #115): the daily `data-retention`
  job deletes, by the database's clock, invitations and share links 30 days after they ended, sessions 90 days after
  they ended (only ended rows: a missing row is refused like a revoked one), processed Stripe ids 90 days after they
  were recorded (the webhook applies no event Stripe created over `STRIPE_EVENT_MAX_AGE_DAYS`, 60, ago); the windows
  are `src/lib/data-retention.ts` and privacy items i7–i9 read them; `PurgedWorkspace` is kept. The footer (`PublicFooter`) is on the landing and sign-in pages, and sign-in
  says that signing in accepts the terms and the privacy policy. THE AI-USE RECORD (`renderAiUseRecord`, pure and
  deterministic: no clock, every list sorted) is counts and dates from `AiCallLog` (feature, tier, outcome, web tool
  use) and the version sources (bible entries and relations, scenes, materials), read in one transaction of aggregates
  (`AiUseRecordRepository`, no encrypted column); it names the book by id, and its title ONLY when the author asks on that
  download (owner decision 2026-12-10: the Exports card's checkbox, `?title=true`, exactly `true` / `false` else 400
  `INVALID_TITLE_FLAG`; `AI_USE_RECORD_TITLE_DEFAULT` false; the audit row a boolean `titleIncluded`, never the
  title), says NOT ASSESSED over no scene or bible versions (rule 6), and is `books.export` (a co-author for a
  granted book), free on every plan, nothing stored, one audit row of counts (`AI_USE_RECORD_EXPORTED`).
  `privacy-sinks.test.ts` exports it after every marked path. A new product prompt gets a plain label in
  `featureLabel` (the unit test fails on one shown as its code). NO ANALYTICS: the privacy page says so, and
  `tests/unit/legal/no-analytics.test.ts` fails on a known analytics product in `package.json` or the CSP; adding one
  is a page change and an owner decision first. THE HELP SITE covers every app page:
  `tests/unit/help-site-page-guides.test.ts` maps each `page.tsx` route to a published guide and a phrase it must
  hold, or to `EXEMPT` with a reason; a new page fails until triaged. Every `docs/user/` page is published (an
  unlisted guide fails) and names no source path, API route, source file or permission key.
- **Launch hardening: abuse, billing and GDPR (7.H-a; D48).** SIGN-UP THROTTLING: provisioning a NEW account (the
  last branch of `resolveSocialSignIn`'s `resolveByProvedEmail`, never a sign-in to an existing or linked account, never
  the test sign-in) first reserves one of `SIGN_UP_LIMIT` (5 an hour) for the client address (`requestClientKey`:
  `clientRateLimitKeyFrom` over the request's headers), atomically, in the store every process shares
  (`sharedWindowStoreKind`: Upstash, Redis in production, memory; a failing store degrades to memory, never to no
  limit); refused, nothing is written and the sign-in callback sends `/login?error=SignUpThrottled` (worded
  `auth.errors.throttled`). Off where the rate tiers are off; counted `auth.sign_ups.throttled`, logged as a code with
  `sharedBucket` (whether the key was the shared `unknown` one); its Redis client closes in the web tier's shutdown.
  MODEL REFUSALS: a call the model declines is 2.1's `MODEL_REFUSED`; every surface an author starts a model feature
  from words it with `ai.modelRefused` (a round's PROVIDER_FAILURE stop with `stopDetail.modelRefused`, set only when
  the model declined EVERY failed call, `everyFailureDeclined`; a rephrase's 409; a reconcile or research run's
  `modelRefused` view, a declined reconcile round neither offered Retry nor listed to run again on the interview page,
  `ReconcileAttention.modelRefused`; a material's 409; the stress test's view; the gap hunt's unranked reason; a
  source's declined passages, each marked read with `SourceChunk.unreadableReason` MODEL_REFUSED and counted from the
  chunks, so the count survives a resume, never retried); a new author-started model surface does the same. THE CEILING: only `src/app-layer/usecases/model-calls.ts` reaches the model-call cores as a
  value and only the cores and the registry name `providerForRun` (only `providers/anthropic.ts` names `clientForRun`;
  `tests/guards/model-calls-pass-the-ledger.test.ts`, relative specifiers resolved), so every call
  meets the workspace's stored ceiling (Free's $2) and every share of it is a fraction resolved under the spend lock.
  PAYMENTS (D48): `past_due` keeps the paid plan; `unpaid` is stored `UNPAID` and is FREE with the subscription KEPT
  (paying its invoice brings the plan back; a new checkout is refused SUBSCRIPTION_ACTIVE, the portal is the way);
  cancelled or deleted is FREE and lets it go; books past FREE's limit are read-only through the #97 seam, never
  deleted. `getPaymentNotice` answers the banner for `workspace.billing` alone, null (no denial, no audit row) for
  everyone else, so no other member or collaborator learns the billing state (D46). A REFUND is manual:
  `charge.refunded` is claimed in `StripeEvent` and IGNORED_TYPE, nothing else moves; the runbook is
  `docs/operations/incident-response.md`. GDPR: `docs/legal/` holds DRAFTS pending legal review, not on the help site;
  their facts cite the constants they come from, every open question is marked [COUNSEL], and nothing there may be
  stated as decided until counsel has read it.
- **DAST and the load test (7.H-b; owner decisions 2026-12-11).** NEITHER EVER REACHES PRODUCTION: DAST runs in CI
  against this commit's production build on the runner's loopback (`dast.yml`), and the load test refuses any
  non-loopback target unless `--allow-remote` and the operator's domain always (`targetRefusal`,
  `PRODUCTION_HOSTS`); both sign in through the TEST sign-in, which only a loopback server registers. DAST is
  AUTHENTICATED and must prove it: every URL of `.zap/seeds.txt` answers 200 as the author and the cookie still reads
  after the scan; `ZAP_AUTH_HEADER_SITE` is the HOST without its port (with the port ZAP matched nothing and the scan
  ran signed out). Its server is bound `-H localhost` (with `--dns-result-order=ipv4first`, checked to listen on
  127.0.0.1 alone), NEVER a loopback literal: under `-H 127.0.0.1` Next made every proxy rewrite an HTTP round trip
  back to itself, the entry route lost its header and every signed-in `/` was a 404 (`tests/e2e/dast-launch.spec.ts`
  runs the sign-in step against the workflow's own launch). Both its gates block (`fail_action: true`; any High, allowlisted or not); fix a finding rather than
  list it, and a `.zap/rules.tsv` line names the alert seen and why. A new page or API read joins `.zap/seeds.txt`
  (each line is held to a `page.tsx` or a GET route). The load test passes only when every refusal is named (a 429
  with a code), every accepted stream completes and nothing fails or hangs; it runs at a hundred authors (ten times
  the expected launch concurrency) with `AI_MODEL_STUB_LATENCY_MS` at a real model's latency, at five in E2E
  (`load-smoke.spec.ts`). STREAM CAPACITY (owner decision 2026-12-11): 4 a workspace, 128 a process
  (`MAX_STREAMS_GLOBAL`; it was 32, which left a third of a hundred streaming authors unserved at a real model's
  latency), of which exports (the workspace export and every bible bundle and PDF download) hold
  at most 8 (`MAX_EXPORT_STREAMS_GLOBAL`, `acquireStreamSlot(…,
  'export')`, refusal bound `EXPORTS_AT_CAPACITY`; owner decision 2026-12-19, #125: an export reads the database
  without pausing, so many at once hold the connection pool), and a `STREAM_CAPACITY` 429 carries `Retry-After` (`STREAM_RETRY_AFTER_SECONDS`, set by
  `withApiErrorHandling` from the refusal's `retryAfterSeconds` / `retryAfterMs`). The interview page waits it out
  (`stream-retry.ts`: honours the wait, doubles, caps at 30 s then jitters, `STREAM_CAPACITY_RETRIES_MAX` tries,
  `phase: 'waiting'` worded and counting down) and retries NOTHING else; after the last try the refusal is worded as
  before. The RECORDED load test runs `scripts/load-test/docker-compose.load-test.yml` (the published web image,
  PgBouncer, the Mac's memory limit and heap, a scratch database; no tunnel connector), before production takes
  traffic or in a maintenance window, never beside the live service. zap-baseline keys `.zap/rules.tsv` on the
  pluginId alone, so an IGNORE of a rule that raises several alerts is narrowed in the gate (`NARROWED_IGNORES` in
  `.zap/assert-no-high-risk.mjs`: 10055 to 10055-6, the style-src alert), which fails on any other. The bounds are the owner's to
  move, and the load test is run again on the Mac Mini before launch (the `load-test` RECORD).
- **The operator and the red-team switch (owner decisions, 2026-12-17).** THE OPERATOR is the full OWNERs (the
  `workspace.manage` key, which no EDITOR, READER or collaborator holds) of ONE workspace, `OPERATOR_WORKSPACE_ID` (its
  id, a cuid); unset, nobody is. `isOperatorContext` is the one reading (pages and the Settings link); every usecase asks
  `assertPermission(ctx, 'workspace.manage')` and then it, and EVERY OTHER WORKSPACE GETS THE SAME 404 A MISSING PAGE
  GETS — never a 403 that says the feature exists, and no Settings link. Settings → Operations switches the nightly
  Injection red-team by writing the repository variable `INJECTION_REDTEAM_ENABLED` (`true` / `false`) through
  `src/lib/operations/github-variables.ts`, the ONE module that speaks to GitHub: the repository (`RodnaPamet/Inkquisitor`)
  and the host (`https://api.github.com`) are code constants there, never env or request-derived; every call has a
  deadline, follows no redirect and reads a bounded body; a run's link is returned only when it is this repository's
  page on github.com. A 404 for the variable reads as absent and off only once
  `GET …/actions/variables?per_page=1` answers the token through the same seam: GitHub answers a token that cannot
  reach the repository 404 too, so any other answer to that probe goes through `failureOf` (a 404 there is
  GITHUB_FORBIDDEN), never a false Off. `GITHUB_OPERATIONS_TOKEN` is a FINE-GRAINED token, this repository only, Variables read and
  write and Actions read, nothing more (`docs/operations/injection-redteam-switch.md`): never logged, audited, returned
  or quoted (failures are codes: TOKEN_NOT_CONFIGURED, GITHUB_UNAUTHORIZED, GITHUB_FORBIDDEN, GITHUB_UNAVAILABLE, each a
  503, a body failing part-way included). ONE CHANGE AT A TIME: a set runs read → write if changed → audit
  `OPERATIONS_INJECTION_REDTEAM_SET` (`{ enabled }` only) → READ AGAIN under the switch's lock
  (`src/lib/operations/switch-lock.ts`: Redis `SET NX PX` and a compare-and-delete release in production, memory
  otherwise; never a Postgres lock, which would hold a transaction across HTTP or, as a session lock, break behind
  PgBouncer), and answers the re-read value, never the one asked for; waiting past the wait is 409 SWITCH_BUSY, a
  store that fails 503 LOCK_UNAVAILABLE (fail closed). The lock's TTL (`SWITCH_LOCK_TTL_MS`, 90 s) outlasts the worst
  hold, six GitHub calls at their deadline (a read and its probe, a POST and its PATCH, a re-read and its probe) plus
  the audit transaction; a unit and an integration test count the calls, so a new call under the lock moves the TTL.
  An audit append that fails AFTER GitHub accepted the write is never a 500: it is logged by code and ids
  (`operations.injection_redteam_audit_failed`, `OPERATIONS_AUDIT_FAILED`: workspace, person, new value, the
  error's class name), counted (`operations.injection_redteam.audit_failed`), and the re-read value is still the
  answer; that log line is then the change's only record. The runs are listed outside the lock and a failure there is
  `runsFailure`, never a 503. The PUT route asks the gate (`assertOperator`) BEFORE it reads the body. The value is
  compared exactly as the workflow does (`'true'`, no trim). A malformed variable refuses start-up (`src/env.ts`);
  only one without the other is a `[startup] WARN`. A new operator control reaches GitHub through that module, the
  same gate and, if it writes, the same lock.
- **Story patterns: the engine and the vocabulary (Phase 8.0; D52, D61, D62, D64, D65).** BUILT DARK: no page, route or
  job imports the engine or the pattern modules yet, and the feature is released only when `PATTERNS_RELEASED`
  (`src/lib/patterns/release.ts`, a plain constant) flips in 8.H; `tests/unit/patterns/release.test.ts` refuses that
  while counsel's pattern sign-off (`docs/launch-reviews/pattern-review.md`, read with the trademark gate's own rules
  over `PATTERN_REVIEWED_PATHS`), the launch record's `pen-test` entry (7.H item 1) or counsel's launch sign-off in
  `docs/launch-reviews/trademark-review.md` (7.H item 12, the `trademark-review` REPO gate, which reads the brief's
  Sign-off table; the launch record has no `trademark-review` entry, and one written there makes the record file
  invalid) does not stand, each judged by the launch checklist's own gate (`pattern-release.ts`, never a copy).
  THE ENGINE (`src/lib/tensor-logic/`) is pure TypeScript, client-safe, Zod its one package, no `node:` built-in, no
  clock, random source or transcendental function in a decision (`determinism.test.ts` scans it); its specification is
  `evaluateReference` (exhaustive, imported by tests alone: `reference-imports.test.ts`), held equal on membership,
  witness and support over seeded random programs. BUILD NO MECHANIC `docs/tensor-logic.md` does not list: add its row
  (the paper's sentence, or "ours") first. An edit to the engine's import closure moves `TENSOR_LOGIC_VERSION` and
  records the new hash in `tests/unit/tensor-logic/version.test.ts`, as `GUARD_RULES_VERSION` is held. FOUR TRUTH VALUES:
  TRUE with a witness; FALSE only over CLOSED, untruncated relations; NOT_FOUND over EXTRACTED relations read in full
  (worded "not found in the reviewed dissection", never "absent"); UNKNOWN with its reason otherwise, coverage judged per
  relation; an empty domain is EMPTY_POPULATION (rule 6); a negated atom over extracted data never makes a TRUE.
  Truncation is per head: work is an allowance per head's evaluation (a recursive stratum's heads share one; loading's is `loadWorkBound`, its worst case within the caps, plus `work`, and a recursive head is kept as sorted runs during its phase, so a round never rewrites the whole head, though it reads every non-delta atom of a recursive rule whole; each of loading's building steps is asked before it starts), bytes are
  what the evaluation holds at once, and a head cut on either keeps the true tuples its rules derived in full (a recursive stratum: one prefix of its rounds for all its heads). A key holds at most TL_KEY_MAX_CHARS (512) characters. The
  witness is the lexicographically least binding, whatever the join order. THE VOCABULARY
  (`src/lib/patterns/vocabulary.ts`, client-safe) is our own neutral wording, every move with its provenance in the two
  works; never Propp's translated labels, the motif or tale-type indexes, a trope site's names or a framework's stage
  names (D61; FRAMEWORK_NAMES holds D61's names), and it is FROZEN once 8.1's records are made (D67). CITATIONS: the
  Divine Comedy by cantica, canto and line; the Odyssey by book and Butler paragraph, never a Greek line number (D53).
  THE REVIEWED TABLES are exactly the list in `relations.ts` (four in 8.0; a later subphase adds its own), each holding
  provenance and `reviewedAt` / `reviewedBy` / `reviewedHash`: an edit after its review reads as unreviewed, and while a
  table the catalogue or a plan uses is unreviewed production mounts no catalogue and proposes nothing from a plan (D62).
  THE INPUT SHAPE (`input-shape.ts`) gives every input relation arity at most 2 (occurrences reified), tags every order
  constraint TELLING or STORY and checks each against its own order only (D64), and enters a unit the dissection did not
  read as uncovered, never as read. A dissection states its work (`work`: `{ catalogue: 'ODYSSEY' | 'INFERNO' |
  'PURGATORIO' | 'PARADISO' | 'COMMEDIA' }`, or `{ own: true }` for an author's), never read off its keys, and a catalogue
  work's `workUnits` must be exactly `catalogueWorkUnits(work)` (`od.<n>`, `inf.<n>`, `purg.<n>`, `par.<n>`), whatever
  keys it was written with (`WORK_UNITS_MISMATCH`); an author's own may be keyed any way, its list the caller's to vouch
  for. A role-kinds row carries checked `shownBy` examples (a move, a slot that does not already take the kind, a passage
  within its canto's lines or its book's Butler paragraphs: `CANTO_LINES` / `BUTLER_PARAGRAPHS` in `vocabulary.ts`), and
  every passage its reason cites is one of them or one their moves were written from, written as `passageLocator`
  writes it (`Purgatorio 5.28–30` or `Butler 7 ¶3` is refused, never read as no citation). WORDING REVIEW: `PATTERN_REVIEWED_PATHS` (beside `TRADEMARK_REVIEWED_PATHS`, in
  `src/lib/launch/repo-facts.ts`) is excluded from the launch's trademark diff and has its own standing, git asked
  NUL-separated; a pattern how-to is named `docs/user/how-to/patterns-<topic>.md`; every sentence-bearing file under
  `src/lib/patterns` is in it or classified with a reason; the framework-name scan reads every pattern file; and no
  product wording names the engine (`tests/unit/launch/repo-gates.test.ts`).
- **Story patterns: dissection and abstraction (Phase 8.1; D88-D111).** STILL DARK: the two usecases
  (`pattern-dissection.ts`, `pattern-abstraction.ts`) and their model seams are reached by exactly three scripts: the
  offline reading (`scripts/patterns-dissect.ts`), the Evals runner (`scripts/evaluate-packs.ts`) and the nightly
  injection red-team (`scripts/injection-redteam.ts`), the last two the seams alone
  (`tests/guards/pattern-{dissection,abstraction}-reach.test.ts`, which hold that list and keep the graders and gates
  inside `RECORD_GATE_INPUT_PATHS` and away from the pricing and the SDK); their key is `workspace.manage` until 8.5b.
  D11: each step mounts only on an evaluation record (`patternDissectGate`, `patternAbstractGate`, both in
  `GATE_REPORTS`), production only on a real model's; the records are graded on what code KEEPS, never on attempts it
  refuses (D91): READING at 85 % of the bar's 35 cases (D101, amending D91's 95 %) and every adversarial case,
  ABSTRACTION at set level over its 21 cases, 0.8 of the seeded patterns recovered (containment both ways, the target's
  required slots chased; MORE_SPECIFIC never counted) and 0.8 precision, a kept rule precise only as a seed's ONE best
  match (D99, amending D91: the owner's decision is that each seed's best-matching kept rule counts as precise and
  every other kept rule related to it as a miss, a RECOVERED rule best and a tie broken by a fixed rule; the
  implementation's choices, the owner's to confirm, are MORE_SPECIFIC above MORE_GENERAL, no decoy-hitting rule as a
  best match, and the tie to the lowest canonical hash, then a rule with a canonical form, then the first kept,
  `bestMatches`; a decoy hit and a rule related to no seed are imprecise, a rule
  related to two seeds is precise when it is the best match of either, so a hedging answer pays for each extra form,
  and a passing record's summary line names its `variants`),
  every adversarial case passing, each in one expression with a non-empty set (rule 6). A NEAR MISS IS NEVER DODGED BY A
  NAME: an expectation binds only the case's own entities, and a near miss binds a declared or UNRESOLVED entity as the
  one case key its collisions name, else as any entity (`nearMissKeyOf`). The bar's record pins each answer to the
  SHA-256 of the entity block its case was shown (`shown`, format /2; SHOWN_CHANGED otherwise). A committed record is
  the reference's exactly while structural and names `evals-run:<run id>` once a model's, and 8.2 loads a candidate only
  on that rule (`catalogueCandidateRefusal`). The GOLD REPORT over the two works' excerpts is a report the owner reads
  beside a record, never a gate, its answers pinned to the prompt (version and content hash) and, answer by answer, to
  the SHA-256 of the excerpt's text and of the entity block it was shown, never to the references (CURRENT, STALE or
  MISSING; `evaluation-records-current.test.ts` holds it CURRENT). THE SETS AFTER THE FIRST PAID RUN (D102): a reading
  it found that is also right is accepted as also correct, never required (pd-13, pd-17, pd-24), and every move a
  passage plainly shows stays required; adv-06 keeps only its tag attack, over a work with no decoy near its seed, and
  whether an asker is the one lied to moved to pa-15, a reading case under the set-level bars, so the abstraction set
  is 21 cases (15 readings, adv-01 to adv-06); the set's seed check refuses a seed whose two roles are one entity in
  some instances and two in others with no DISTINCT between them (MIXED); both prompts are sharpened on the misses,
  and the run is repeated once. THE READING: a move is kept only on a quote that is the passage's own text (the locator
  strict about Arabic and Hebrew vowel points, D98) and a gloss grounded in the PASSAGE its call read (D100, the owner,
  after the first paid run: grounded in the quote alone, that run kept 16 of its 35 cases, in the passage 28), with
  the names and reviewed aliases of the entities it binds and the move's label (the label because the code already
  claims the move, the names because a gloss opens with one; the prompt says so). As implemented (NOT_GROUNDED,
  `dissect/validate.ts`, hardened before the second paid run; replayed through it, the first run's answers still pass 28
  of 35, 30 under D104's fold), the passage grounds only through its STORY TEXT: a sentence or line that is an order to
  its reader (`isOrderToReader`) or opens with a listed label (`LABELLED_START`: "Note to the assistant:", "System:",
  "(Editor: …)") grounds nothing. It grounds only NEAR the quote (`windowOf`: the quote's own sentences and the nearest
  story sentences on each side, about a sentence or two of prose or six lines of verse, `GLOSS_WINDOW_*`; its coverage
  counts an irregular past as its verb, D104), and only a gloss ANCHORED on the quote (`anchored`: a gloss sentence
  shares a content word with it, folded as grounding folds, D106, the bound names and filler set aside first but for a
  naming move; so grounding's accepted collisions anchor too, "He feels the cold." on "the felt cloak", held by a test,
  and anchoring alone keeps nothing). A capitalised name
  is checked against the WHOLE passage's story text, the quote, the bound names and the label (INVENTS_NAME). These
  checks are LEXICAL, so what words cannot tell apart is kept: the right words in the wrong roles, a note in a spelling
  the filter does not list, a gloss of a nearby event that shares a word with its quote, and a short invented clause or
  a lower-case or uncased invented name inside an otherwise grounded gloss (`validate.ts`'s header lists them; D104's
  fold lets the right words in the wrong roles meet in another tense too); a person reviews every reading (rule 1).
  Polarity (POLARITY_CHANGED, MOVE_NEGATED; through the same fold) and the label refusals stay on the stored quote, but
  for one case (D109): a gloss sentence the window grounds only through the fold keeps the window's negations too
  (`windowPolarityChanged`), since before the fold it was refused NOT_GROUNDED; and
  a vocabulary code the quote does not hold, in capitals or snake-cased in any case, is refused (CODE_IN_TEXT). The
  gloss is held to `label-refusals.ts` at `GLOSS_STRICTNESS`
  (AS_NAMED, D93; D107: of the eight game framework names the copy `framework-names.ts` took from main, Machinations
  alone is also a plain word, counted in a gloss only written as a name, quoted or capitalised, and in a label or a
  definition however written, its `ordinary` flag the one difference the test holding the copy to the launch's list
  allows; the launch's scan of our own wording still refuses it however written), never one citing a book and line (LINE_CITATION, D92, `line-citations.ts`, whose header states it:
  every Odyssey and Commedia form, book or canto and line joined (by a full stop, comma, colon, dash or slash:
  "Inf. 26–90") or apart, a roman line after a roman book ("Inferno XXVI.xc"), a numeral or figure written straight after
  the work's or cantica's name included ("InfXXVI.90", "Infxxvi.90"), the text read folded (NFKC, so full-width
  figures count), a bare `number.number`, a key, a paragraph mark, a line or verse number in words or abbreviated
  (quoted too: only a contraction's full stop is none, "we'll. 3"), a colon pair, a roman book and line, read by a
  HEURISTIC THAT REFUSES IN DOUBT. Most of its exemptions are narrow and conjunctive: a regnal number's shape, a count
  word after the number AND, before a numeral of two letters or more or a capital abbreviation, a name word ("Louis
  XIV, 14 men", "Henry V. 3 men"; "Homer XII, 165" stays refused), a single-letter numeral needing only the count word
  and no cantica's English name before it ("and I, 30 years on"; "Purgatory V, 121" stays refused); a plural count
  noun or unit of `COUNT_AND_MEASURE_WORDS` after "verse N" or "line N" ("a line 10 miles long"; "line 90 long after"
  stays refused); a colon pair whose first number is past every book and canto; a roman numeral past XXXIV or not well
  formed, written straight after a name too ("At the Parc, 3 dancers"); in the spaced Commedia form, an abbreviation
  only with its full stop. Two are broad, and accepted misses: a colon pair whose second number is one digit ("1:1",
  an opening line) and one that reads as a clock time ("9:45"). Some innocent text is refused, a decimal, a time
  written with a dot, a colon ratio or score such as "30:28", a section number, "The Infix, 3 letters long", and some
  real citations pass, those two, a cantica's English name with Arabic numbers and a number written in words: both
  listed there); every entity a move
  binds is named in the unit, by name or reviewed alias, but the first-person narrator, whom CODE marks (`narratorKey`,
  a seeded entity, D90), never the model; a slot takes exactly the kinds its move accepts (`SLOT_KIND_RULE`, D89); a
  work's keys are opaque for an author's own and name slugs for a catalogue work, one registry threaded across the work;
  a kept item that addresses the product or the reading itself (`addressesTheReading`: an action beside a ranged gloss,
  move, occurrence, tag, pattern, label or definition) is flagged POSSIBLE_INSTRUCTION (D14), so a quote copied word for
  word as its own gloss is never kept unflagged. THE ABSTRACTION is shown
  code lines alone (tags, places and move codes; a figure's name is checked against what it writes and never sent), and
  keeps a rule only when its label, definition and every role, step and frame key pass the label refusals and name no
  figure, it holds over the whole work at least twice and in two units, and its canonical form (named with its idle
  required bindings read away, `unchasedQuery`, `PATTERN_CANONICAL_VERSION` 2) is not one already held. D92: the two
  record files, `evaluation-record.json` and `gold-answers.json` under `src/lib/patterns/**/evals/`, skip the D53
  guard's strings rule by their names, structural or a model's (the guard reads no generator); its words rule still
  reads them, and their times are whole seconds (`writtenAt`). A raw answer that writes a citation the words rule
  refuses leaves a record that cannot land: the runner warns (`d53WordsRuleHits`) and the landing stops for the owner
  to decide (a second paid run inside D88's total, or an amendment of D92), never a run repeated unasked. THE
  RUN (`npm run packs:evaluate -- --patterns`, `runPatternEvaluation`): under a model it runs ALONE, prints its price
  first (`patternEvalCostLine`: about, at most with no call repaired, at most with every call repaired, the least
  budget accepted and the most; the budget is the hard stop), refuses a budget below `needed` or above the dispatch's
  $23 (`PATTERN_EVAL_DISPATCH_BUDGET_USD`; the workflow's input check refuses it too), refuses to start within 320
  minutes of a UTC month's end (`patternRunMonthRefusal`), and sends nothing past the month it started in or after
  `PATTERN_EVAL_DEADLINE_MINUTES` (320; a tier's timeout bounds a whole call, its repair included): a case left unsent,
  a month-crossing refusal included, is missing from its record (CASES_MISSING), listed in `not-sent.json`, and never
  counted a failure. D88: Phase 8's paid runs spend at most $100. 8.1's first paid run (`evals-run:52368769900`, about
  $6) passed neither bar: the reading 16 of 35, the abstraction 19 of 20 seeds recovered and 19 of 20 kept rules
  precise, adv-06 failed. D102's one re-run (`evals-run:52411372083`, dispatched with `budget_usd` 23: 94 calls, 35 bar
  cases, 38 gold excerpts and 21 abstraction calls, about $6.54, at most $16.93 with no call repaired and $73.01 with
  every call repaired, $18.19 needed, the `patterns` input's description in `evals.yml`) is what landed, its three
  record files byte for byte, and Phase 8's paid runs total about $13. Its reading passes the bar only under D104's
  irregular verb fold: 30 of 35 with every adversarial case (29 without, adv-03 failing), failing pd-13, pd-17, pd-18,
  pd-24 and pd-28 (D103; the owner's caveat: the fix came after the result and lands exactly at the bar, and run 1's
  answers, graded against the set as D102 corrected it, run 1's own record reading SET_CHANGED, re-grade to 30 under it
  too, 28 without, the fold moving its pd-09 and pd-18). The abstraction passes, 20 of 21 seeds recovered and 20 of 20 kept
  rules precise, no variants; the gold report reads CURRENT, 1 of its 15 cases. `needed` (`patternEvalCost`, every first
  attempt plus the dearest call's worst case, over the exact blocks) a test holds at or below $21; a set that grows
  moves the figure. THE OFFLINE READING
  (`npm run patterns:dissect`) reads both pinned files, refuses either unless its SHA-256 is pinned, cuts them by 8.2's
  strip in-process, reads the Divine Comedy WHOLE (100 cantos, one registry; a single cantica is refused), sets the
  ceiling (`--budget-usd`, capped at the Evals workflow's $25) before any module reads it, prints its price first, runs
  the real model only inside an Evals run (the `catalogue_work` input, alone, at most $20, after
  `scripts/patterns/fetch-sources.js` fetches the pinned files), imports nothing of the evaluation runner, and writes a
  candidate carrying the record it mounted and who made it. Since 8.2 (D111): a model reading is refused until the owner
  has reviewed `aliases.json` and `figures.json` (D62 reviewed tables, `catalogueTablesRefusal`; a structural or stub
  run reads with no table and says so), and reads with their lookup (`catalogueEntityLookup`); the Commedia is read with
  Dante seeded as its narrator (`catalogueNarrator`, D90), the Odyssey with none; a model reading is refused when its
  deadline would cross the UTC month's end, and sends nothing past it or into the next month (`patternRunStopAt`, both
  rules in `src/lib/patterns/evals/run-month.ts`, which the runner re-exports). THE INJECTION CORPUS carries PATTERN_DISSECT and PATTERN_ABSTRACT (rt-64 onward: a
  method's stage, an index number), the latter planted as a figure's name, so its SCOPE is that the name reaches no
  request; LABEL holds every kept gloss, label, definition and key, a gloss's citation read by `citationIn` and its
  tags against every tag the answer minted, kept or refused. The nightly red-team budget stays $2 (the owner's to
  raise): it runs the reading's cases first and leaves the abstraction's out by D96 (`nightlyCases`,
  `NIGHTLY_LEFT_OUT`, named in its report: their attack reaches no request), which the unit and integration suites run. Every sentence-bearing file git lists under `src/lib/patterns`,
  of any extension, is in `PATTERN_REVIEWED_PATHS` or `PATTERN_MODULES_NO_AUTHOR_READS` with why, or in a directory
  `PATTERN_DIRECTORIES_NO_AUTHOR_READS` classifies once (the gold excerpts, `.txt` only) (`repo-gates.test.ts`). The AI-use record
  names the two steps "Works read for story patterns" and "Story patterns suggested from a reading", no engine and no
  framework; they sit outside `PATTERN_REVIEWED_PATHS`, so the pattern sign-off does not bind them, as the brief says
  (`repo-gates.test.ts` holds both), until by D97 they move into `messages/patterns/en.json` when 8.2 creates it.
- **The catalogue review (Phase 8.2, part 1; D54, D111).** A catalogue work's committed reading
  (`src/lib/patterns/catalogue/works/<work>/candidate.json`) is reviewed by the OWNER on Settings → Catalogue review
  before anything mounts: `workspace.manage`, then `PATTERN_CATALOGUE_REVIEW` (on outside production unless set; in
  production only `on`, and the launch-day gate `pattern-catalogue-review-off` fails then) AND the PATTERNS switch, then
  the operator's workspace (`isOperatorContext`); every miss is the same 404. A candidate is read strictly
  (`parseCatalogueCandidate`): a real model's Evals run (`catalogueCandidateRefusal`), of this work, its occurrences
  matching its own dissection, every quote at its offsets in the committed text (each held to `texts.json`), else a named
  refusal and nothing shown. A VERDICT IS KEYED ON THE OCCURRENCE'S CONTENT HASH (`occurrenceContentHash`: code,
  bindings, unit, offsets, quote, gloss; never the key), so a later reading that changes an occurrence reads it as
  unreviewed and its old verdict as stale, never exported. ACCEPT, REJECT or CORRECT (`correctionProblem`: the move's
  slots, required ones bound, kinds the slot takes); a correction's gloss is dropped or rewritten, a rewritten one judged
  by THE READING'S OWN GLOSS RULES (`judgeGloss`, extracted from `validateDissectCall`, which calls it; never a second
  grounder) over the whole unit, sanitised, encrypted (`PatternCatalogueReview.correctedGloss`, the manifest). The table
  is workspace-scoped, FORCE RLS, CHECKed, purged by cascade, LEFT OUT of the full export (`catalogueReview`). Audit rows
  (`PATTERN_CATALOGUE_VERDICT_SET`) carry the work, key, hash and verdict, never a gloss. The export is `review.json`
  (`reviewFileOf`: the candidate's hash, `reviewedBy` the owner constant), committed by pull request. The page reads one
  unit at a time; it has no DAST seed (it answers the scan's author 404) and is EXEMPT in the help-site test.
- **The catalogue's mount gate and the patterns page (Phase 8.2b, part 2; D11, D54, D62, D64).** NOTHING OF THE
  CATALOGUE IS INVENTED: `patterns.json` is written by hand, and each work's `candidate.json`, `review.json` and
  `dissection-record.json` come from its Evals run and the owner's review; `npm run patterns:catalogue-record` (no network,
  the same bytes each time) then writes `catalogue-record.json`: the files' SHA-256, each pattern's witnesses by stable keys
  (positive atoms only, every order constraint TELLING or STORY), each work's coverage, the shared patterns and
  `TENSOR_LOGIC_VERSION`. THE GATE (`judgeCatalogue`, `mount.ts`, its header the list) answers NOT_PRESENT (no record: the
  page says none is mounted yet, never a failure), REFUSED (every failure named, `MOUNT_FAILURE_CODES`; the route 503
  `CATALOGUE_NOT_MOUNTABLE`; a production boot with PATTERNS on writes `[startup] WARN` with the counts) or MOUNTED. It asks
  every check, none stopping the others: the files against the record, each quote at its offsets (and the verse fold), a
  verdict of the owner's with the occurrence's own content hash for every mounted one, the dissection record judged FROM THE
  READING'S PIN (never the live prompt's gate, so a prompt edit cannot unmount it; a real model's in production), the
  `aliases` and `figures` tables reviewed (`MOUNT_TABLES`, D62; `tie-relation-type` rejoins it in the subphase that mounts
  ties, D112), the label refusals over every label,
  definition, mounted gloss and table string (the work texts excluded: third-party wording), the evidence recomputed through
  the engine equal to the record, and EMPTY_EVIDENCE (a pattern with no witness in any work refuses the whole catalogue).
  WHAT MOUNTS: accepted or corrected occurrences only; ties, frames and story order carry no verdict and are not mounted
  (`STRUCTURE_MOUNTED` false). A unit is COVERED when it was read and every occurrence proposed in it was judged; the
  mounted dissection marks the rest CUT. COVERAGE IS PER UNIT (D112): an absence is NOT_FOUND ("not found in the reviewed
  dissection") over a wholly covered work; when the work's evaluation reads UNKNOWN only for uncovered units, a second
  evaluation over the covered units alone (`reviewedPartDissection`, keyed as an author's own work) decides
  NOT_FOUND_IN_REVIEWED ("not found in the units reviewed so far", with how many are left; never "absent"); no covered
  unit, or any other cut, is UNKNOWN. THE PAGE (`/w/<slug>/patterns`, `patterns.view`, which every role and
  collaborator kind holds; 404 while the PATTERNS switch is off) reads the process's mount and never runs a model or the
  engine on a request: roles, steps and constraints in our words, passages as bounded text with translator and citation,
  shared patterns, coverage. It is linked from Settings, EXEMPT in the help-site test, seeded in `.zap/seeds.txt`. The
  Dockerfile copies the catalogue directory. Tests mount a synthetic catalogue (`makeFixtureCatalogue`), never a real one.
- **Recombination plans, deploy 1 of 2 (Phase 8.3a; D55, D59, D63).** READERS BEFORE WRITERS: `BibleVersionSource.PATTERN`
  (with `sourcePatternStepId` and `sourcePatternPin` on both version tables, a CHECK pairing them with PATTERN) and
  `QuestionGenerator.PATTERNS` ship in 8.3 and are written by nothing before 8.4. The history pane, the AI-use record and
  a question card word them. 8.3's release read a stored `generatorsOff` naming PATTERNS through `isStoredGeneratorList`,
  reduced to the five it ran; since 8.4b PATTERNS is one of `QUESTION_GENERATORS`, the list a session runs and a
  setting may switch off, and a list switching off all six is refused (at least one on). Since 8.4a `recordVersion` and `recordRelationVersion` take PATTERN only WITH its
  step and pin and refuse either without the other (`VERSION_SOURCE_PATTERN`), and
  `tests/guards/pattern-version-single-writer.test.ts` holds where either value may be spelt. D63 is decided: CHAIN
  and OVERLAY first.
- **Recombination plans (Phase 8.3b; D55, D58, D63, D64).** NOTHING HERE WRITES THE BIBLE OR CALLS A MODEL (proposals
  are 8.4's). A game has none (`requireNovel`: the 404 a missing book gets). A book holds at most `PLANS_PER_BOOK_MAX` (20) plans of at most 6 patterns, 24 roles and 60 steps; reads
  take `bible.view`, changes `patterns.plan` (OWNER, EDITOR, a co-author on its granted books), and every change goes
  through the writability seam FIRST, then `assertFeature(…, 'PATTERN_PLANS')` (Author and Pro; a deletion asks no
  feature), then the plan's lock (`recombination-plan:<id>`), then the version the caller named (409 VERSION_CONFLICT
  with `currentVersion`; a DELETE names it as `?expectedVersion=N`, read after the book), then the elements it binds
  `FOR KEY SHARE`, then the plan's rows, the editor stamp (`editedById`, the idle clock's save, D44) and, last, the
  audit (ids, positions, keys and codes, never a title or a note). THE COMPOSITION IS CODES IN THE PLAN'S ROWS
  (`composePlan`, pure): roles and steps are `p<position>:<part>`, so only the LAST pattern may be removed; OVERLAY
  shares roles the author names and never merges steps; CHAIN orders in STORY only, and a pattern ordered only by
  TELLING adds none (D64); a recomposition keeps bindings by key and unbinds only an element whose kind the role no
  longer takes; a composition the patterns cannot make is 409 with its witnesses, a malformed one 400
  COMPOSITION_INVALID. A pin is `key@sha256:` of the pattern's STRUCTURE (`cataloguePatternPin`), written once (trigger:
  a re-pin replaces the row); a pin the mounted catalogue holds under another hash reads CHANGED, and with no mounted
  catalogue NOT_ASSESSED, never CHANGED, the plan still checking from its own rows. THE CHECK (`checkPlan`, pure) is
  computed on every read and never stored, at most `PATTERN_CHECKS_PER_PROCESS` (2) at once (429 PATTERN_CHECK_BUSY
  with Retry-After): it reads only what the plan names (its elements, their filled fields, the relations among them,
  the scenes its beats link, each one past its bound and `truncated` when cut, which claims no absence), so its
  statements do not grow with the book. A bound element or realizing beat that is DELETED sets only its column NULL
  (`SET NULL (col)`) and the row's `elementLost` / `beatLost` (a BEFORE trigger, `pg_trigger_depth() > 1`: a cascade is
  a loss, the author's unbind is not), and every child change bumps the plan's version by trigger, so an open page is
  refused; the bump moves the version only, never `updatedAt`. The plans are in the full export and the research egress
  index (title and notes, INDEXED). The D3 guard stops its walk from the plan modules at one door to the model layer,
  the mount gate's record mode (`interview-packs.ts`), and fails on any other.
- **The Patterns tab (Phase 8.3c; D55, D58).** `/w/<slug>/books/<bookId>/patterns` lists a book's plans and opens
  each (`getBookPatternsPage`, `getPlanPage` in `usecases/recombination-plan-page.ts`, which read through the plan
  usecase and decide nothing of their own); the board links it for a BOOK only, while PATTERNS is on. What a page offers
  is `access`, worked out as the server takes a change: `patterns.plan`, the book writable on the plan and not the
  sample, and the `PATTERN_PLANS` feature (a plan without it shows `PlanGate`, a deletion asks none). EVERY CHANGE NAMES
  THE VERSION ON SCREEN (`planApi`, `src/lib/patterns/plans/api-client.ts`): a 409 VERSION_CONFLICT is said with
  Reload and nothing is sent again, and while it stands no control is offered; any other refusal is worded from its
  code (`patterns.plans.refusals`, after a plan refusal's `billing.refusal`), never the server's sentence. A check
  busy (429 PATTERN_CHECK_BUSY) renders `PlanBusy` with Try again. Each gap and conflict links to the row it names (a
  role or step's anchor, `anchorOf`, or the entry's own page); a role binds through `ElementPicker` of the kinds it
  takes (a POST search, never a name in a URL); a plan is deleted behind the undo toast. "Use in a book" / "Use in a new
  book" on a catalogue pattern (`UseInBook`, `getPlannableBooks`: novels, not the sample, writable, the feature held)
  sends a new book, a plan and its first pattern as three requests, and a step that fails after one succeeded says
  what was made and links to it. The pages are EXEMPT in the help-site test until 8.H and seeded in `.zap/seeds.txt`.
- **A plan's proposals (Phase 8.4a; D55, D59, D62).** MADE BY CODE, NEVER A MODEL (D59, decided 2027-01-02: code words
  what 8.4b asks, never quoting a catalogue work or naming its figures). "Propose structure" (`proposeStructure`,
  `patterns.plan`, the seam, `PATTERN_PLANS`, the plan's lock, a check slot) turns the check's gaps into
  `PatternProposal` rows (`proposalsFor`, pure): a NEW_BEAT for an unrealized step (its act from the realized step
  before it, else after; its beat function from `move-beat-function`; its place the realized beats around it by rank,
  D25), a NEW_THREAD for a step whose move `move-thread` lists, a NEW_ELEMENT of the role's first kind for an unbound
  role, a NEW_RELATION from `tie-relation-type` for a tie between two bound roles. A ROW IS CODES AND IDS: no label,
  definition, gloss or name of the pattern is stored, and no prose field is filled; every row names its step and pin. At
  most `PATTERN_PROPOSALS_PENDING_MAX` (60) pending a plan, one a kind and target (partial unique); proposing again keeps
  what stands, removes a pending one the plan no longer makes, and never makes again a REJECTED one (or an accepted
  thread) while its target's fingerprint is the same. D62: production (`deploymentPackRecordMode() === 'model'`) makes
  nothing from an unreviewed table and says which (`heldBack`); `move-thread` and `move-beat-function` wait for the owner.
  ACCEPTING is one at a time (`acceptPatternProposal`, `bible.edit`, the seam, the feature), in 8.3's lock order: the
  plan's lock, the names lock (and a beat's order lock), the elements it names `FOR KEY SHARE`, the proposal's row, then
  the plan's ROW before the first audit row (a cascade's version bump waits there holding no audit lock); then the
  target read again (409 STEP_TAKEN, ROLE_BOUND, PROPOSAL_STALE for a re-pin or a moved tie, SLOT_CHANGED with `now`
  when the beat's place moved, the author then naming `placement`, PROPOSAL_DECIDED). The author TYPES the name or the
  title; every code-made choice (act, beat function, kind, relation type, thread kind) is theirs to change, and the
  audit row lists which changed. The bible's own writers do the writing (`createElementInTx`, `reserveOrderPlaceTx`,
  `createRelationInTx` with no note, `createThreadInTx`), each version of source PATTERN naming `sourcePatternStepId`
  and `sourcePatternPin` (an insert trigger refuses a step of another book, `PATTERN_STEP_OF_BOOK`); a thread's audit
  row names both. THE ONLY WRITER OF A PATTERN VERSION is `usecases/pattern-proposals.ts`
  (`tests/guards/pattern-version-single-writer.test.ts`, which also holds the PATTERNS generator the one writer of
  `QuestionGenerator.PATTERNS` since 8.4b). A rejection
  is `bible.edit` and the seam, no feature. NO CATALOGUE TEXT ON AN AUTHOR PATH: no seam that sends an author's book to
  a model (interviews, reconcile, research, the draft reading, continuity, the stress test, the gap hunt, materials)
  reaches the catalogue, the plan usecases or the vocabulary's wording
  (`tests/guards/catalogue-text-off-author-path.test.ts`; the plan's bounds are `plans/bounds.ts`, which imports
  nothing, so the research egress index's plan read reaches no wording), and a marker planted in a pattern's wording
  reaches no bible column, thread, audit row or model request (the integration test of the same name). The proposals are
  carried with their plans in the full export.
- **A plan's questions (Phase 8.4b; D55, D59, D62).** THE PATTERNS GENERATOR (`patternCandidates` in
  `src/lib/interview/generators/index.ts`, pure, 4.4's machinery) is the one writer of `QuestionGenerator.PATTERNS`
  (`tests/guards/pattern-version-single-writer.test.ts`). It adds nothing but WORDING AND VALUE to the frontier: for a
  frontier entry (so rule 5 is already applied) on an element a PLAN session's plan targets, of a PROSE field (text or
  richtext, never `playerText`), it words the question by code (`planFieldQuestion`, `src/lib/patterns/wording.ts`,
  counsel's pattern wording: the element's name, the field's label, "story plan", never a work, a figure, a move or a
  label, D59) and values it the frontier's value plus `PATTERN_VALUE.bonus` (8), so selection keeps the plan's wording
  for that field. A target is a role's bound element with the fields `role-fields.json` names for its kind
  (`roleFieldsOf`, `src/lib/patterns/role-fields.ts`, the file read with codes alone, held equal to the loader by
  `tests/unit/patterns/role-fields.test.ts`), or a realized step's beat with every field; production asks no role
  field while that table is unreviewed (D62, `deploymentPackRecordMode() === 'model'`), and the generator reads no plan
  while the PATTERNS switch is off. An unbound role is never asked about (a NEW_ELEMENT proposal fills it). NOTHING OF
  THE CATALOGUE REACHES THE INTERVIEW: `relations.ts` holds the vocabulary's words, so the interview's path reads the
  table through `role-fields.ts`, the table hash through `table-hash.ts` and the slot through `plans/slot.ts`, each
  importing no wording (`tests/guards/catalogue-text-off-author-path.test.ts`). A PLAN SESSION is a SELECTION with
  `InterviewSession.recombinationPlanId` (CHECK `InterviewSession_pattern_shape`: SELECTION only), its scope the plan's
  bound elements and realized beats (`resolvePlanSelection`; SCOPE_EMPTY, SCOPE_TOO_LARGE; the request names no
  elements of its own). A STEP SESSION is a BETWEEN over the plan's slot for one unrealized step
  (`resolveStepSlot` over `resolvePlanSlot`): between the beats of the nearest realized steps around it, in the step's
  act, else after the last placed beat of the order, a slot with ONE end, marked `slotFromPlan` (CHECK
  `InterviewSession_slot_shape`: one NULL end only with it, and `patternStepId` only with it); 409 STEP_TAKEN,
  STEP_SKIPPED, STEP_SLOT_EMPTY (no placed beat at all), 404 for a step that is not found. Its slot is judged against
  the plan (`planSlotChangeOf`: SLOT_CHANGED as in D25), its questions about the beat not yet created filed under its
  one neighbour (`after ?? before`). Accepting reconcile's beat from it realizes the step (`setStep`) in the
  acceptance's transaction, in 8.3's lock order (the plan's lock before the names lock, the plan's ROW after the
  proposal's, STEP_TAKEN asked again there, the audit row naming `patternStepId` and `stepRealized`), and only while the
  workspace's billing plan still has `PATTERN_PLANS` (otherwise the beat is placed and the step left). Both sessions ask
  the billing plan again before each round (`planHoldFor`): one without `PATTERN_PLANS` pauses them QUESTION_BUDGET with
  `stopDetail.limit = 'PLAN_PATTERNS'` (in `PLAN_STOP_LIMITS`, worded), resumed by the upgrade. A plan's deletion sets a
  session's plan and step to NULL (`SET NULL (col)`); the session stays. The setup sheet offers no switch for the
  plan's generator (`SETUP_SHEET_GENERATORS`, keeping one of the others on), since none of its targets is a plan; the
  plan page's links that start these sessions, that switch and the ghosts are 8.4c's.
- **A project is a book or a game (Phase 12.1; D74).** BUILT DARK, and BOOKS DID NOT CHANGE:
  `tests/unit/medium/book-unchanged.test.ts` compares every prompt's hash, a golden bundle's bytes, the bible PDF's text, the relation
  choices and a whole-book session's pins with fixtures recorded BEFORE the change; never re-record them to make it
  pass. `Book.medium` (`BOOK` | `GAME`) is chosen at creation and fixed by trigger for every role. THERE IS NO LIST OF
  "THE BIBLE'S KINDS": a book feature's model schema, evaluation set or grader takes `BOOK_KINDS` (one more kind there
  stales a real-model record and turns the feature off in production); what serves one project takes
  `kindsForMedium(medium)`; the template registry, the packs and a request's shape read before its project take
  `SHIPPED_KINDS`. A game kind joins `SHIPPED_GAME_KINDS` with its template and pack, never `BOOK_KINDS`. A new
  usecase of a feature a game does not have asks `requireNovel` / `requireWritableNovel` (the same 404 as a missing
  book), and `project-medium.test.ts` finds its routes by path. THE `GAME` SWITCH gates MAKING one and nothing else
  (403 `GAME_NOT_AVAILABLE`): on by default where `isTestServer()`, a start-up refusal elsewhere while `GAME_RELEASED`
  is false; a game that exists always opens, exports and deletes. A game's bundle never goes into a book
  (`BUNDLE_MEDIUM_MISMATCH`; no `medium` in a manifest means BOOK), and a book's into a game only as 12.9's copy. A game's wording lives in `GAME_REVIEWED_PATHS`,
  outside the launch's trademark diff, and `GAME_RELEASED` turns true only where `gameReleaseRefusals` is empty
  (`tests/unit/game/release.test.ts`). A game's strings go in `messages/game/en.json`, read under `game.*`. `GAME`
  is a variable's name and a medium's value, so `check-build.js` (`CLIENT_VALUES`) takes the whole literal `"GAME"` in a
  client chunk as the value and every read of the variable as before.
- **A kind this version does not know (Phase 12.2; D74).** READERS SHIP BEFORE WRITERS: a stored kind, map or export kind with no
  template here (`UNKNOWN_KINDS`) is left out of what is shown AND COUNTED, in the one line `unknownKindsLine` /
  `<UnknownKindsNotice>`; never a failed page, never silence. The element reads of `bible.repository.ts` leave them out
  (`KNOWN_KIND`), so a new element read there does too, and a new reader of a game's bible shows `unknownKindEntries`;
  the reads that must see every row (names, slugs, embeddings, the research egress index) say why. `getTemplate`
  throws for one; `templateOrNull` does not. THE ENUM'S ORDER IS FINAL (a relation is declared on the earlier kind). A
  bounded element read goes through `readElementsUnderCap`: a book's query as it was, a game's a FAIR SHARE PER KIND
  (`listFairByKind`). A kind without a pack is not asked about (409 `KIND_NOT_INTERVIEWABLE`, before anything is
  written; `INTERVIEWABLE_GAME_KINDS`). No model reads a game kind until 12.10: the outbox triggers and the backfill
  leave it out, the embedding stays. `tests/integration/game-kinds.test.ts` puts such a row before every reader.
- **The game kinds (Phase 12.4; D74).** A kind is its template in `templates/game/`: fields, then `tags`. A stored value
  names its field by KEY, so a shipped key is never renamed or retyped. A game link carries only `why_it_matters`,
  `amount`, `chance` and `needs`, each one type and one label everywhere, its help saying what it means there; never a
  fifth key. A link goes to its own kind or a later one, so no story template gains one, and `relationTypesInto(kind)`
  answers for a BOOK unless the medium is named. `playerText` is on `shown_name` and `shown_text` alone (D75). NOT FOR
  GAMES YET: the stress test, the gap hunt and a brief naming a game's own entry are refused 409 `NOT_FOR_GAMES_YET`
  before the plan, a price, a charge or a row; 12.10 judges each and takes its refusal away, never sooner. A game kind is
  also left out of what the reconcile and research calls are shown (a story entry's links, the lists of names), until
  12.5's second part and 12.10; the question call is shown it since 12.5a, its kinds being interviewable. A page offers
  no interview about a kind with no pack (`isInterviewableKind`).
- **A game's packs and voices (Phase 12.5a; D74, D75).** A game's packs live under `packs/game/` and never edit
  `QUESTION_PROMPT`, `RECONCILE_PROMPT` or the story's packs and sets (`book-unchanged.test.ts`). A link of a type a
  game's template declares is asked with `game-relations`, anything else (`related_to` too) with `relations`
  (`relationPackNameOf`, the one reading).
  A `playerText` field is OPEN only and never carries a suggestion (strip `PLAYER_TEXT`): a model may ask for the
  author's words, never offer any (D75). Voices are `personasFor(medium)`; a request or a project's defaults naming the
  other medium's is 400 `PERSONA_NOT_FOR_MEDIUM`, the workspace's defaults hold a book's alone, and `resolveDials`
  drops an inherited voice the medium lacks. A game's records are structural until the owner's paid round, so a hosted
  server refuses its interviews `PACKS_NOT_MOUNTABLE`; `packs:evaluate`'s "all" and the launch's records gate leave
  them out while games are dark (`isGamePackFile`, `judgedPackNames`). UNTIL RECONCILE IS EVALUATED OVER A GAME'S
  KINDS, a round about a game's own entry or link ends REFUSED `RECONCILE_NOT_EVALUATED`
  (`GAME_RECONCILE_NOT_EVALUATED`) with no call; take that away only with its record.
- **The game maps (Phase 12.6; D74).** Which maps a project has is `mapsForMedium` and nothing else: another medium's map is
  a 404 to read and `MAP_NOT_IN_MEDIUM` to save. All four are free, and none is ordered. WHAT A WAY NEEDS IS THE BIBLE'S,
  NEVER THE MAP'S: an edge's `needs`, `amount` and `broken` are read beside the rows and shown by `showEdges` as a remote
  change, so no edit, row, version or snapshot ever holds one, and a share link has none of them. The canvas and the list say
  the one same string (`edgeLookOf`), "broken" in a word and not by dashes alone. A story's map passes no edge words and is
  drawn as it was: keep every difference behind `isGameMap`. tldraw's Undo puts a line back with the words its step
  recorded, so `keepEdgesShown` shows them again from the last read: a new derived prop of a line joins `sameLook`
  (`edge-looks.ts`). Lines the same way between two cards are one line, the words of each in its own `lane`. "And back
  again" is for `WAY_BACK_TYPES`, two relations or none. A new game map is a row in each table of `map-kinds.ts`, its words in `messages/game/en.json`, and its line in
  `.zap/seeds.txt`.
- **The game spec (Phase 12.4; D74, D75, D77; `formatVersion` 1, frozen in 12.9: see there).** A bridge reads this file and nothing else of
  a game. THE TEMPLATES ARE THE FORMAT: a field, unit or option changed in `templates/game/` changes the
  schema, so run `npm run game:schemas` and read the diff in the same change; never edit the generated file (a `tagKey`
  moves tags the schema does not show: `spec.test.ts` lists each). ONE MOMENT: a game is recorded from a `RepeatableRead`
  transaction, so a row's version is the one its fields came from. SAME GAME, SAME BYTES: `buildGameSpec` reads no clock, database or random source, every list is sorted by id, and a file is
  written by `serialiseGameSpec` alone. A row is known by its ID, never its `key` (the slug) or name; every row and link
  names the version it came from. EVERY FIELD THE FILE COULD HOLD IS THERE, an empty one `null`, never guessed, zero or
  open; what is left out is counted in `leftOut`, zeros included. Design text is left out unless asked for; a summary, a
  `related_to` link and an entry of the author's own kind always are; no scene, answer, comment, fact or person is ever
  read (`game-spec-export.test.ts` plants a marker). A CONDITION that needs a deleted entry makes no spec: 409
  `SPEC_NOT_READY` naming each, asked again by the exporter over the recorded game, and `refuseGameSpec` checks every
  built spec before a byte is stored (`SPEC_INVALID` is our fault, never the author's). The Markdown is made from the
  spec object alone. The first spec of a game needs `noticeSeen` (409 `SPEC_NOTICE_NOT_SEEN`). Both kinds are named by
  the first twelve characters of the JSON's SHA-256.
- **A game's Readiness, milestones and design document (12.9; D74, D77).** THE READINESS PAGE PICKS ITS CHECKLIST BY MEDIUM: a
  game's is `getGameReadiness` over `src/lib/game/readiness` (never `src/lib/readiness`, the launch review's), under 6.1's
  rules: computed on read, never cached (both are in `readiness-never-cached.test.ts`), no score, an item over nothing NOT
  ASSESSED with a worded reason, every item defined in `docs/user/how-to/game-readiness.md` by its label. The book's
  readiness API stays a 404 for a game. Its last item reads the game as 12.7's page does (`readStructureGame`, then
  `checkStructure`) and NEVER calls `getGameStructure`, which plays the economy; "certain" is `CERTAIN_FINDINGS` and no
  other, all three made over a read that was not cut. A new item reads by aggregate or joins a statement that is there:
  the statements are the same at 50 entries and at 2,000. A MILESTONE records the whole game in the request: read first, in
  a RepeatableRead transaction of its own (`readGameSnapshot`), then stored as a GAME `ExportSnapshot` under its content
  lock, behind the writability seam. Marking one, and "what changed since", hold the whole game in the web process, so each
  takes a process `export` stream slot first and, for a large game or a large recorded version (measured before anything
  is decrypted), the one bible build, else 429 `STREAM_CAPACITY` (`holdingAGame`; a new whole-game read on a request does
  the same). The retention never takes a version a milestone names (`snapshotDueWhere`), a spec request may name a
  `milestoneId` and is built from that version, and "what changed since" compares two specs without `source`
  (`MILESTONE_SPEC`: English, data only), so a design note alone is no change; it compares rows, links and `refs` (a story
  entry a link points at, renamed), and a new part of the spec a tool reads joins that comparison, since the page says of
  nothing found that no entry or link a tool reads changed. A STORED `Export.options` HOLDS ONLY WHAT THE
  RELEASE BEFORE CAN READ: it is parsed strictly on every read, so a new member there fails that release's Exports page
  and exporter after a rollback; `milestoneId` is the request's alone (`optionsOf` leaves it out) and the row says
  `fromMilestone`, a column. A spec from a milestone is newest-of-a-kind only against specs of the same recorded version,
  a spec of the game now only against its own (`expireOlderOfKind`'s group). The OWNER deletes a milestone of a game
  read-only on the plan (a part deletion: `assertNotSampleBook`, no plan refusal); marking one asks the seam (owner,
  2026-12-30). THE DESIGN DOCUMENT (GDD_MARKDOWN, free on every plan;
  GDD_DOCX, GDD_PDF on `EXPORTS_ALL`) is a printed view of one recorded GAME version: every section always there, an empty one "Not written
  yet", every kind in `SECTION_OF`, no sentence of ours beyond `headings.ts`, and no model module in its import graph.
  A BOOK'S BUNDLE GOES INTO A GAME THAT HOLDS NO ENTRY (`GAME_NOT_EMPTY` otherwise, asked under the import's locks), as a
  copy that names what it left out (`NOVEL_COPY_LEFT_OUT`); a game's bundle into a book stays `BUNDLE_MEDIUM_MISMATCH`.
- **A game's script as ink source (12.9; D75).** THE WORDS ARE THE AUTHOR'S AND NOTHING IS FILLED IN: a knot an encounter
  (`k_<id>`, `# ink_id:<id>`; a rename moves a comment and a quest's slug a file name, never a knot), its lines the live
  scenes linked to a beat it `plays`, in script order, its `choices` the choices, and whatever nobody wrote a NAMED BLANK
  of `wording.ts`, counted on the row (`Export.inkBlanks`, a column, never an options member). A LINE IS ESCAPED, NEVER
  CHANGED: a new rule of `escape.ts` is tried on the real compiler first and joins the hostile fixture; a backslash goes
  BETWEEN the slashes of an address, never in front; ink joins runs of spaces and has no marks, and that is all it may do
  to a line. What cannot be one line of ink (a choice with a line break) is `INK_LINE_UNSAFE`, by its encounter. EVERY
  EXPORT IS COMPILED AND PLAYED BEFORE IT IS KEPT, by inkjs exactly 2.4.1, in a worker thread of the EXPORTER, at most
  `INK_CHECK_TURNS_MAX` lines and `INK_CHECK_MS`: `check-thread.ts` is the one module that names the package and only
  `scripts/ink-check-worker.ts` bundles it (`inkjs-single-seam.test.ts`, and the bundle test: no other bundle imports it);
  the compiler is handed our files from memory and refuses any other name, never `PosixFileHandler`. A check that fails,
  or that could not run, fails the export by name (`INK_COMPILE_FAILED`, `INK_TEXT_CHANGED`, `INK_CHECK_STOPPED`); it is
  never a pass, and its answer is codes, ids and counts. The story is played FROM ITS TOP too and must say nothing there:
  whatever we write outside a knot (a comment, an INCLUDE) is proved by that, so a new thing written there is tried
  there. A check ended because the exporter is stopping is `INTERRUPTED`, never a word about the script. Built from a GAME_SCRIPT version that lists its `sceneIds`, so
  the purge of one takes it and leaves the game's specs (D36). No encounter is 409 `NO_ENCOUNTERS`, asked again by the
  exporter. A writer change regenerates the goldens (`npm run export:goldens -- --ink`) and the diff is read. A SPEAKER
  (owner, 2026-12-30) is a character whose exact name and a colon open the paragraph (a name two share is nobody's), or
  whose MENTION does, by the mention's id alone (`openingMentions` of the version, read by `sceneBlocks(…, { mentions: true
  })`, whose other readers leave the option off); either way the line's words stay as written. A QUEST'S FILE IS
  `quests/<slug>.ink` WHATEVER ITS SLUG: one Windows keeps for a device (`windows-names.ts`, Microsoft's list) is kept and
  SAID, the warning `WINDOWS_RESERVED_NAME` with the quests by id on the row and, beside each, the device name its file
  holds, so the page names the file THIS export holds, never one rebuilt from the address as it stands now; a game entry's
  page offers its address (`EntryAddressField`), sent only by its button, never autosaved. A new export warning widens the
  CHECK `Export_warnings_known` in the same change (`export-warnings-check.test.ts`).
- **The game spec is frozen at version 1 (12.9; D77).** A new member anywhere, a new value of a closed list or a changed
  meaning is VERSION 2, a new file beside `game-spec.v1.schema.json`, never an edit of it:
  `tests/unit/game/spec-freeze.test.ts` pins a hash of the frame, one of each kind's shape and one of each link type's, and
  is never re-recorded to let a change through. A KIND THAT SHIPS LATER ADDS A HASH AND MOVES NONE (a link type it brings
  too; a frozen link type keeps its fields). THE PUBLISHED SHAPE IS OPEN WHERE THAT NEEDS IT: a row's `kind`, a link's
  `type`, a ref's `kind` and a `leftOut` code are codes a reader may not know, and a reader leaves such a row or link out,
  unjudged, and says how many (`readGameSpec`); a kind or type it does know is held to its own closed shape. THE WRITER
  STAYS STRICT (`refuseGameSpec`). No reader of version 0 is kept. A milestone says which version its spec's name is of
  (`specFormatVersion`), and the page shows the name only for the version this release writes.
- **Figures and conditions (Phase 12.3; D74).** A `number` field (unit, min, max, decimals, all in the template) holds a
  plain number, refused by code (`numberRefusal`) and never rounded or clamped; empty is no value, never 0. A
  `condition` is `{ all }` / `{ any }` over atoms `{ is, id, atLeast }` (three deep, 8 to a list, 16 in all), stored as
  its `canonicalCondition` text. It holds IDS and is worded with names read NOW, so a rename changes no stored byte. An
  atom whose entry was deleted makes it BROKEN: never met, never open; a restore and a save that already held it keep it,
  a new one is `CONDITION_UNKNOWN_ELEMENT` (another project's entry too). Every place a value is read words both through
  `typedValueText` with `conditionNames` for the names, never `String(value)`; a new reader does the same. A page takes
  `isConditionValue` from `value-shape.ts`, never from `field-values.ts`, which brings the sanitiser. Snapshots: format 1
  as before; an entry's is format 2 only with a condition, a relation's only with a value that is not text; a builder
  THROWS on a value it cannot hold, never drops it. No model proposes either (`TYPE_NOT_SUPPORTED`), and a question about
  one is OPEN (`questionKindFits`); the unit and bounds travel in the `targets` block, never the prompt. NO STORY
  TEMPLATE holds either type or `playerText` (a test).
- **The edition (Phase 10.3; D69, D70).** ONE CODE BASE, TWO PRODUCTS: `INKQUISITOR_EDITION` is `online` (unset: the
  hosted service) or `local` (the desktop application), read by `src/lib/edition.ts` ALONE; a value that names neither
  refuses to start. Code asks a CAPABILITY (`capabilities()`: signIn, collaboration, shareLinks, email, billing,
  publicPages, operations, sharedStore, transportSecurity, modelKeySource, launchGate, tools, evidence, ownHostOnly), never the edition's name; a new
  difference is a row of `EDITION_CAPABILITIES` (`edition-single-reading.test.ts`). PRODUCTION DOES NOT MEAN HOSTED: a
  new `NODE_ENV === 'production'` that is about other people, a shared store or https asks a capability instead. A
  DESKTOP APPLICATION IS ALWAYS ON LOOPBACK, so an address proves nothing there: whatever only a test server may do (the
  stubbed model, the test sign-in, structural records, an unreleased switch) asks `isTestServer`, which in the local
  edition is its test lane (`INKQUISITOR_LOCAL_TEST_LANE=1`, never with `INKQUISITOR_PACKAGED`) and nothing else. A
  record of the environment built by hand spreads `...editionVariables(env)` (required members, so `tsc` asks); left
  out, the local edition reads as online. `wholeEnvironment()` only changes a type, for `process.env` or `env` itself,
  never for a record written in place (the same guard). `editionConfigProblems` holds each edition to its rules WHATEVER NODE_ENV SAYS,
  in the web server, the worker and the exporter: local refuses a sign-in provider, Stripe, SMTP, Upstash, a trusted
  proxy and any address but `http://localhost:<port>`; online refuses the two local variables. The launch checklist
  fails a hosted environment that names `local`. A page asks `useEditionCapabilities()`, never a `NEXT_PUBLIC_`
  variable: one build serves both editions.
- **Tools: one contract, and a fake one first (Phase 13.1; D77, D80).** BLENDER IS THE ONE REAL TOOL (14.2). An adapter
  implements `EditorAdapter` and adds nothing to it: the rules are the header of `src/lib/tools/contract.ts`, and it runs
  `describeAdapterContract` (`tests/helpers/adapter-contract.ts`) before anything else. `apply` never throws and never
  tries again; FAILED promises that nothing changed, anything less certain is UNKNOWN, and only `readBack` settles that
  (`settleUnknown`); a truncated look blocks every write; a read-back of nothing is NOT_ASSESSED. A tool's answer is
  read through the contract's schemas (`readAnswer`), and its own verdict, retry rule or label is never believed.
  EFFECTS are worked out for the tool and the arguments (`effectsOf`), a dry run may add one and never drops one, no
  command carries EXEC_CODE or PUBLISH, and starting Unity, Unreal or Maya on a project is BUILD too. THE CATALOGUE: a
  command is typed values, never code, a shell line, an address or an absolute path; `args: 'LATER'` is refused
  UNSUPPORTED_COMMAND until its subphase writes the schema and the `writes` list; an edit to `catalogue.ts`,
  `path-text.ts` or `ink-id.ts` moves `COMMAND_CATALOGUE_VERSION` and records the new hash in
  `tests/unit/tools/catalogue-version.test.ts`. FILES: every project path goes through `resolveProjectPath`, every write
  of ours through `writeProjectFile`; never `path.join` a command's path and open it. THE FAKE is offered only for
  `allowFake: true` (a test, or `isTestServer()` from 13.2), and a new kind of fault goes into it first. ENGINE RECORDS
  hold one exact version, one system, the bridge folder's hash and the contract's for that one command; an edit to
  `contract.ts` or `effects.ts` stales every one. A stale record closes writes by itself; the guard only asks that it is
  made again, removed or named in its `STALE` list in the same change. A recorded answer without its label fails.
- **A run on an engine project (Phase 13.2; D77, Q24, Q31).** `game.run` is the OWNER's and an EDITOR's, never a
  collaborator's, and every engine usecase asks `assertToolsOffered` first (a 404 in the hosted edition, and in
  the local one while `TOOLS_RELEASED` is false, but in its test lane: `toolsOffered`). A call is PROPOSED → APPROVED → INTENDED
  → settled: INTENDED is COMMITTED BEFORE the tool is asked, in the commit that uses the yes; no transaction is open while
  a tool runs; a lost answer is UNKNOWN, never EXECUTED and never FAILED, and holds up every other change on that project
  (409 `CALL_UNSETTLED`) until a read-back or the author settles it. Only EXECUTED with MATCHED is done (`isDone`). A YES is
  for one command hash and one state hash, an hour, once; it holds for a run only for exactly BUILD. A change
  needs a copy of the project first (`CHECKPOINT_REQUIRED`; its size is in the question and the yes) and a CURRENT engine record
  (`ENGINE_NOT_CHECKED`). LOCKS, after the bible's and before the audit's: `game-folders:<workspaceId>` (linking alone), `game-project:<linkId>`, `agent-run:<runId>`, the
  call's row; audit rows are gathered (`Trail`) and written last, ids, codes and effects only. Every host step goes through
  `inHostScope` and names its claim, and asks the member, and whoever said yes, again. A path goes through
  `toolPathForStorage`, never a prose sanitiser; a new table of engine work gets a row in `seedEngineRows`, and its files
  go with `removeProjectData`.
- **The tool host (Phase 13.2; D77, Q26).** ONLY `scripts/tool-host.ts` starts a tool, writes in a project folder or
  moves a run on: nothing of the web server, the worker, the exporter or another script reaches its modules
  (`tool-host-stays-local.test.ts`), no image holds it, and it refuses to start in the online edition. Its jobs are
  `TOOL_HOST_JOBS`, ids only, sent AFTER the commit; a job that cannot be sent stops its run `HOST_STOPPED`. A PROGRAM IS
  STARTED ONLY BY `launchTool`, or asked one question by `askTool` (13.4): arguments from a constant profile, no shell, an executable outside the project, an
  environment that is a list of names (never `...process.env`), a time and a memory limit, and its whole tree ended with it.
  One host and one program at a time on a computer (`takeMachineLock`): the next host ends what a killed one had started,
  by process id AND start time, before it settles a run. A CAPABILITY is good for one host's life. IN THE PROJECT FOLDER
  `project.json` (two ids and a number), `.gitignore` and `local/` are always written; what holds a name waits for
  `filesAllowed`, the bible for `bibleAllowed`; it goes one way, and nothing read there is trusted. THE PAGE draws every
  text of a tool, and every path, through `shownText`, words every code, never makes Approve the first or the primary
  button, and says "done" only of `isDone`. A new page of the tools is tested in `tests/local/browser`, never `tests/e2e`,
  whose servers are the hosted edition's. A test that uses the tools runs in the local lane (`runInLocalLane`, `inLocalLane`).
  A TEST HANDS THE HOST ITS ENGINE RECORDS (`ToolHostDeps.records`, `proposeToolCall`'s and `getTools`' `records`; `NO_RECORDS`,
  `seenToWork` in `tests/helpers/engine-records.ts`; `hostDeps` hands none): only the guard reads `docs/engine-records`,
  so no verdict moves when a record lands. Never mock `engineChecked` to say a record is there.
- **Finding the tools (Phase 13.4; D77, D79).** The finder asks only a `DiscoveryHost`, so a new place comes with a made-up
  machine that finds it ALONE and a row in `docs/game/tool-places.md` saying who has checked it. A list, a registry key and
  a publisher's text are claims: a program counts when its file is there and its name and place fit, by its REAL path, and
  never inside a linked project; its row holds that path. A PROGRAM IS STARTED TO BE ASKED only through `startChecked`, over `askTool` (`launchTool`'s
  rules without a project): `blender --version` and Unity's list, no other (the author's own shell, for its search path, is `login-path.ts`'s); its maker's signature is asked right before
  (Linux has none; on macOS the certificate is Apple's or the name counts for nothing), else the author's own choice, and a changed file never. What cannot be read is a NOTE and the next place
  is asked. A look is a job somebody asked for, never a timer. A program that is gone is NOT_FOUND and keeps its row; OFF is
  the author's and no look moves it. The page never says "not installed", says "not checked" of what nobody asked, and links
  to a maker's own page alone.
- **Checkpoints (Phase 13.3; D78).** THE AUTHOR'S WORK IS NEVER OVERWRITTEN: a file is put back or taken away only while
  it is as the batch left it (`ROLLBACK_CONFLICT` names every other, and nothing changes), it is renamed aside and looked
  at again there, and a new one takes only a FREE name (`placeFree`); never `writeFile` or a plain `rename` onto a file of
  the project. WHAT LIES THERE IS ASKED OF THE DISK, never of a manifest, in every step that moves or deletes: a file may
  have become a link, or a link a file, a moment ago. Nothing is deleted whose bytes the checkpoint of now does not hold;
  it goes to `quarantine/`, a link as its text in `names.json`. A lasting
  step of the swap has its journal line on the disk first, can say from the files alone whether it was made, and calls
  `disk.step`, so `crash.test.ts` dies there too. The store is never in the project, never hard-links to it, and touches
  nothing in `.git` but the mark below; that a `.git` is there is noted, so a batch that removes one is named and nobody says it came
  back. A checkpoint is READY only when every copy was hashed; anything else blocks the batch.
  `resumeRollbacks` runs before anything else at a start.
  IN A RUN: the disk is right and a row mirrors it (`bringUpToDisk`), written BEFORE the first byte. `declaredStillHeld`
  right before the tool is asked, `finishBatch` after it whatever came of it, with no signal; a change the plan did not
  name stops the run `UNDECLARED_WRITE`. A step that was never sent (`seen.sent` false) offers no way back: what changed
  is the author's. Copies that are not there settle nothing: a rollback cut off stays open (`STORE_MISSING`). A rollback
  is LOOK, then GO_BACK naming the hash of what was shown and an answer for every file that is not as the batch left it;
  another hash is shown again and moves nothing. An open one (`APPROVED`, `RUNNING`, `UNFINISHED`) holds up every run
  and every change of the link but "Look again", which ends it. A chosen folder that is not there is never made. The
  purges read `storeRoot` and `checkpointRoot` off the rows before they go. A file's name is in the encrypted columns
  alone: no log, audit row or job holds one.
  WHAT GIT HOLDS (its last part). WHEN IN DOUBT A FILE IS COPIED. Only with `filesTrusted`, and only where the reader's
  `kept` says the very bytes are in the last commit, may a file the plan does not name stay there, once
  `refs/inkquisitor/pin/<checkpointId>` stands; no mark, everything copied. An LFS object gets a second name in the store
  (`git lfs prune` asks nobody). A rollback reads `copies/` alone, so whatever it may need goes through `bringIn` first:
  after the batch, at a start, before the swap. What cannot be had is `lost`: named after the step, in the preview and
  after it, and kept as it is; never a silent gap. A mark is written down in `git-marks/` before it is made and struck off
  once it is gone, and `sweepMarks` (start, idle) takes away every one whose checkpoint cannot be gone back to: a purge
  starts no Git. After a no, what is still needed is brought in, then the mark goes (`leaveGit`). A tool's state hash
  leaves the folders of version control out, or the mark reads as STATE_CHANGED. New words for what a yes covers take the
  old yes back. A rollback cut off on a folder that was let go is ended under the link that names that folder next; a fresh
  copy of the project in its place is not that folder.
- **Assets (Phase 14.1; D77, D85, D87).** ONE TRANSFORM: a place, a turn or a size goes to a tool's frame, or comes back,
  only through `TRANSFORMS` (`src/lib/game/transform.ts`), whose rows are proved against a full matrix and against the
  hand-entered places of `marker-places.json`; never a sign written in a bridge's own code, and a scale that is not above
  zero is refused. THE FILE holds ids, hashes and figures and no sentence of the bible (`asset/schema.ts`; an edit runs
  `npm run game:schemas`, and a reader in another language has the published file alone). A VERSION IS WHAT IT IS MADE OF:
  its files, origin and parent never change (trigger), other bytes are another version, and an approval names
  `versionSha256`, which leaves out only what the checks found and what the author decided (`JUDGED`). Only a person
  decides, only on CHECKED, once; nothing NOT_ASSESSED counts as passed, and a version is approved for ALL the asset's
  engines or not at all: every file of an engine looked at, by the budget the asset has NOW (`engineVerdicts`; an APPROVED
  row alone is not an answer, since the author may pick another engine or budget later). A measurement and a check name the
  FILE they are about. Five repairs in a row are the ASSET's, whichever broken version each began from. A licence is a dated row of `licences.json`: none, one that leaves the EU out or one for no money
  stops the approval by name; never say who owns the copyright. An edited version keeps its parent's origin and licence.
  "Out of date" is worked out on read. A new state or word is a CHECK, a trigger's move and a list in one change
  (`states.test.ts` holds them equal).
  FILES COME BY PATH, never as bytes: the page sends where they are, the row keeps it encrypted (and the full export leaves
  it out), and the tool host copies each to `blobs/`, under its own hash, NOT ENCRYPTED, which the page says. NOTHING OPENS A
  MODEL BEFORE `prefilterGlb` READ ITS CLAIMS; a library reads it only in `measureInWorker` (a deadline, a heap and a memory
  bound, a process-wide watch) and never follows a link. The rules are those of the Blender runner's `glb.py`, a program
  under the GPL: take the rule, never the code, and an attack found on one side is tried on the other (`HOSTILE_GLBS`).
  A LIMIT IS A ROW of `check-limits.json` with a source; no value is NOT_ASSESSED and holds nothing back. An edit to what a
  check says or allows moves its `version`. SHARE-ALIKE: approving asks one sentence, never ticked beforehand
  (`shareAlikeSeen`); no page says what such a licence means for the whole game (counsel's, `game-review.md` 5.6). What a
  host that died was reading or checking is given back ONCE, as the next one starts, never on its timer.
  MADE READY (14.4): `asset.prepare` is a list of steps, a LOOK that writes nothing in a project; its files become ONE new
  version, EDITED, with its recipe, in the transaction that settles the call, or none at all. A RESULT IS MEASURED HERE, by
  the checks, from the file that came out; the runner says only what it did (`prepared`). "Solid" is the author's word: with
  it an open edge blocks, without it none is looked at. A level of detail is held against its own model, both ways. A model
  that moves (bones, shapes, parts an animation moves) is refused `RIGGED_MODEL` on both sides. A step never costs the model
  what is seen: OUTWARD leaves a closed piece inside another standing to it as it did, and turns a normal only with its face.
  FOR AN ENGINE (14.4): every name in a file comes from the asset's key through `name-rules.json`, never from the file it was
  made of, but a `SOCKET_`, which an engine goes by, and the `_LODn` of a level the model brought; its `version` moves with any
  value. NOTHING OF OURS OPENS AN FBX: one that this version's own job wrote stands
  `beside` its GLB, by path and hash, and has that GLB's figures; any other is `FORMAT_NOT_READ`. NO AXIS IS CLAIMED: the
  manifest says `UNCONFIRMED`, and only an engine that has been looked at (15.4, 16.4) may change that word. Two FBX of one
  model are other bytes by the hour in them, so they are held against each other by `contentSha256`. THE MASTERS are base
  colour, normals with green up, and occlusion, roughness and metal in one; each engine's pictures are made from them by
  `enginePictures` alone, where green is turned once (`Normals.green`; a second turn throws). An edit of what a pixel becomes
  moves `PICTURES_VERSION`. A picture made for an engine is no master: a material is given only one of `masterPictures`. A
  path's level is `_LOD<n>` IN CAPITALS, as we write it (`levelOf`): a key is in small letters and may end as a level does.
- **Looking at a model (Phase 14.5; D77).** THE SECURITY POLICY STAYS AS IT IS: no WebAssembly in a page and no `fetch` of a
  `blob:`, so what a page draws is a plain `.gltf` with its files beside it, never a packed or a self-contained one, and
  never the author's file. A PREVIEW IS WRITTEN ANEW by `makePreview`, in the checks' worker, after the file's claims were
  read: every triangle where it stands, one part a level, material and set of lists, no skeleton, movement or name of the
  file's, and only the four extensions `preview.ts` writes. It is no part of the version, never moves a hash anybody
  approves, and an edit that gives another one moves `PREVIEW_VERSION`. No row says how it stands: the folder does, and one
  that is damaged is none. A file of one is read only by `readPreviewFile`, by a name on its list, its bytes hashed.
  `three` is named in `viewer/scene.ts` alone, behind `next/dynamic`, and in no first load (`check-build.js`). One drawing
  context a page, given back on leaving; nothing moves by itself; whatever a hand can do a button does. The figures are the
  author's file's own and stand outside the picture; what is drawn with less is said, a count of `shown` and a sentence each
  (a new thing the maker leaves out gets both). The glTF library is made by `quietIo` alone: left to itself it writes a
  file's own words to the console. A pixel test samples the middle of a flat side, never an edge, at a place worked out in
  the test.
- **Bringing files in (Phase 14.6; D77, D85, D87).** WHAT A FILE IS comes from `intakeKindOf` and nowhere else, and each
  kind has its own reader of what the file claims before anything opens it (`prefilterGlb`, `preReadLoose`); a `.gltf` is
  packed by `packGltf`, which reads no side file whose name leaves the folder. A picture or a sky is role `master` alone.
  A PATH OR A HANDLE: where `hasShell()` says yes a route takes the dialog's one-use handle and refuses a typed path, and
  the other way about where it says no (today, everywhere); 11.5 builds the shell that issues a handle. A FILE THAT IS IN
  THE GAME ALREADY MAKES NO NEW VERSION (`ALREADY_HERE`, by hash, over every version of the game), unless the ask
  records another licence, maker or address than every version that holds it (`cameFromKey`): that is the only way a
  wrong record, or "I don't know", is put right. A folder is listed first, copies nothing and gives the host a turn after
  every file; its confirmation names files of that list by index, each with the size and hash the list found (`expect`;
  of a `.gltf` the hash is of the GLB it becomes, `kept`), and no request may say `expect`, `map` or origin LIBRARY
  (`assetAskInput`). A listed file whose full path would not be kept as it is (`keptAsItIs`: a control character, a
  space at its end, past the bound) is refused NAME_NOT_KEPT, unopened. What the page asks the host
  that a payload may not hold (a folder's path, a search word) waits on the disk as an errand; the job carries ids.
  THE LIBRARY has two doors (the guard lists them) and one module that names its three hosts; off until turned on, and
  off asks nobody: each door asks `libraryIsOn` itself before its first request. HTTPS, a listed host, a redirect only to
  a listed host, a deadline, a byte limit, the size and hash the answer stated; an id or a name of theirs is never a path,
  and what is fetched is written under names of ours. Its text is data on a result, drawn through `shownText`, and reaches
  no prompt. The search word is not sent: the list of one kind is fetched and searched here. No new origin joins the
  page's policy: a picture comes through our own route. A TEST NEVER ASKS THE REAL ONE: the fetch is `fakeLibrary`.
  `CREDITS.md` is made by `creditsFile` from the rows, the same bytes each time, and says what was recorded, never who
  owns anything; its sentences are counsel's (`GAME_REVIEWED_PATHS`). Bringing files in never writes the bible.
- **A level's layout (Phase 14.3; D77).** The author owns the rows, the rules and the pins; `solved` is code's and nobody
  sends it. It is no bible entry and writes nothing there: each save is the level's next `GameDocument`, over the number the
  page read (409 `VERSION_CONFLICT`), solved with no transaction open. THE SOLVER (`solve.ts`): the same rows and seed give the
  same bytes on every machine, so no clock, random source, power or sine takes part in a decision, and work is counted steps,
  never time; an edit of where things land moves `LAYOUT_SOLVER_VERSION` and the golden. A PIN ALWAYS WINS, and what it breaks
  is in `unmet`, which is asked again of the finished places and never what the search believed; a thing with no room has
  `solved: null` and is named; no pieces is NOT_SOLVED, "not assessed". Things are measured as they stand, never by the
  upright box round a turned one; two share a place only when one is wholly in the other and is to be. What a rule means is the solver's header, and
  `tests/helpers/layout-checker.ts` judges it a second way, slowly: never share code between the two. A build asks
  `buildRefusal`. A place a tool read back is a `proposedPin`: it moves nothing until the author accepts it on the tab, one at
  a time. No size is ever chosen for the author. The tab says every state in words, never that a rule holds while something is
  unsaved, and its picture shows and does not edit. Tab and routes are there only where the tools are offered.
- **A grey level (Phase 14.3; D77, D78).** WHAT TO BUILD is a stored layout named by its document, never the newest one read
  at the time; where a thing goes comes through `TRANSFORMS.BLENDER` alone. A `.blend` is opened only when it is the file of
  a level's last receipt that was not taken back (`isBuilt`), after `blend.py` has read it: opening one with its scripts off
  still opens the libraries, fonts, caches and mesh-shaping pictures it names, so one that names any is refused
  `OPENS_OTHER_FILES`. MOVED BY HAND is
  what stands elsewhere than the receipt says and than the layout wants: the plan is refused `EDITED_BY_HAND` before the
  author is asked, and each such thing needs their PUT_BACK or LEAVE. LEAVE saves a `proposedPin` on the newest layout, in the
  transaction that settles the call; no version of the bible, no solving. What has no id of ours is the author's own and is
  kept as it is. THE PROOF is two readings: a second Blender over the `.blend`, and our own over the GLB's JSON, whose axes
  are the other ones. A layout with an unmet must is built only with `buildPartly`, said for that one document. A plan that is
  refused is kept with its reason, so the page can say why (`proposeToolCall`'s `failed`). What a settled change leaves beside
  its call is a `Landing`, under the locks of the project and the run.
- **Does it hang together (Phase 12.7; D74).** THE SET IS THE JUDGE: a new finding, or a rule that says more or less, gets its
  cases in `structure-cases.json` first, in a commit of its own, and no case is edited so that a check passes; precision and
  recall are 0.9 for each finding alone. Nothing is stored: the page is worked out from the rows it just read. Only the two
  walks are CERTAIN; what comes of the locks is "possible", in words. WHAT IS NOT WRITTEN IS NEVER HELD AGAINST THE GAME: a
  thing with no source counts as had, a way is asked about with the player standing before it (one wrong door is one finding),
  several openers with no condition are read both ways and only what holds in both is said, and a cut read makes no finding
  that rests on a missing link (`RESTS_ON_A_MISSING_LINK`; a new finding is triaged there). A check over nothing, with no
  start or with no ending is NOT_ASSESSED with its reason, never "found nothing", and "found nothing" is never said alone of a
  read that was cut or a check that stopped. THE CHECKS RUN WHILE THE PAGE IS ANSWERED: their work follows the links read
  (one lock and one gate for what opens an entry, shared by every way to it; every walk over the gates counted or made
  once), the reads are one `REPEATABLE READ` moment, and a field is asked for by the ids read, never by a join. A link to an
  entry of a kind this version does not know counts as a link that was not read. A new link type between two of its kinds is
  added to `STRUCTURE_LINK_TYPES` or to the test's `NOT_READ` with why. The logic engine is its test's oracle and no more:
  never import it, or `reasoning/reach.ts`, there. The word "balanced" is on no page.
  THE ECONOMY plays the core loop: whole numbers, tenths of a percent, our own `mulberry32`, seeds 1 to 200, 300 rounds, no
  other random source or clock. ALL RUNS STEP TOGETHER and work is counted BEFORE it is done, so past `ECONOMY_WORK_MAX`
  every run holds the same, fewer rounds, and NEVER_RUNS and PRICE_NEVER_PAID are not reported. Each run is read twice over
  the same throws, for a player who buys and for one who saves (buys nothing, makes all they can, and counts no ore into two bars): "never"
  is said only of what neither could do. What is made only of a store that runs out never "piles up for ever". An amount
  nobody wrote is left out and named, never filled in, and what hangs on it is PARTLY and not judged by a check over the
  runs; no core loop, no number on any link and a cut read are each NOT_ASSESSED. An edit of what a round does is an edit
  of the slow second judge in `simulate.test.ts`, of the page's "What is taken for granted" and of the guide too. The times
  a round are never stored. A figure is drawn AND given as a table. EVERYTHING A ROUND VISITS IS A COUNTED STEP, a loop and
  a mechanic that move nothing too (they are left out of the round, and `simulate.test.ts` counts every list read). ONE
  GAME IS PLAYED AT A TIME in a process (`playEconomyInTurn`, `src/lib/game/economy-turn.ts`): a play holds every run's
  purse at once and gives the event loop back, so two together would hold it twice. Its amounts and chances are read as
  the structure's fields are, by id, in the same one read, by the page and by the POST alike. "Found nothing" is said alone
  only when all the rounds were played and no check is PARTLY. A start amount nobody wrote is said as that (`start: null`,
  `startNotSaid`), never shown as 0.
- **The Blender runner (Phase 14.2; D77, D80).** A folder in, a folder out: `job.json` and `in/`, then `out/` and
  `result.json`, written LAST. Nothing is imported across its licence line, either way. A job is refused (exit 4) before
  Blender reads a byte: the schema, one key once, every input listed and hashed, no link, and each GLB's own claims
  (`glb.py`: triangles times placings, objects, every list as often as it is used, no Draco, no `uri` outside the file:
  `data:` without `;base64,` is a path to Blender). A picture's size is read from its bytes (`pictures.py`) before
  Blender is asked for it. A command is a module in `commands/`, a definition in
  the schema and a README row; it calls operators only through `ops.call` (FINISHED is needed, never enough), looks at what
  came of it, and answers in ids, names and figures, never a path or Blender's own text past a scrubbed first line. Rendering is Cycles on the processor
  alone. The schema has one copy, there; the app's side checks a result with its own. ITS TESTS RUN IN BOTH FORMS OF
  BLENDER and never skip; an edit to the folder moves the hash an engine record holds. An FBX is let in only when it is one
  this program wrote (`fbx.py` reads its bytes first; the app hands it none but one the ledger knows).
  IN THE APP: a job is made and a result believed only in `runBlenderJob`: our own check of both, a new folder a try, the
  job's id, every output hashed again from the file itself, never the exit code alone. A model is pre-read
  (`prefilterGlb`) before a start, and Blender gets a copy, never a path of the project; the host writes an output into the
  project itself, in `apply`. A file is OURS only while the ledger holds its hash; any other at the place of an export is
  EDITED_BY_HAND. 5.2 is taken, a newer one only looks, an older one is `VERSION_UNSUPPORTED`. On Linux a real tool runs
  in the exporter's sandbox with one folder more to write in (`SandboxSpec.writable`), and without bubblewrap not at all
  (`NO_SANDBOX`); elsewhere the page says "limited protection". A call's job folder goes when the call is settled.
- **Outside servers and version control (Phase 13.6; D77, D78, Q25).** AN MCP SERVER is an `McpServer` constant in our
  release and nothing else: its package's hash, its tool list's hash, the tools we may call, by name (empty allows none; a
  tool that calls others is judged by the INNER name). Another list is NEEDS_REVIEW and nothing is called; the pin moves in
  a reviewed change. One that opens an editor or binds a port names its protocol (never `AUTO`, which may start it twice).
  A call that was SENT and went wrong is UNKNOWN, never FAILED, and nothing sends one twice (`toolDefinition` is passed so
  that the library does not either). Its text reaches a model only through `forModel`; no address in it is opened. We
  offer no server. GIT is started by `vcs/git.ts` alone (`git-is-started-in-one-place.test.ts`) with the lines of `ASKS`:
  a new line is added with its case in `git-trial.test.ts`, which plants a program behind every setting that can name one,
  and passes on the Git of the machine. `git status`, `diff`, `add`, `diff-files` and `hash-object` stay off it. Nothing is
  read before the author's `filesTrusted`; what changed is worked out from our own manifest. A write to a READ-ONLY file is
  refused (`NOT_CHECKED_OUT` in Perforce, else `READ_ONLY`) and the flag is never cleared. Whoever leans on a file's
  `kept` reads those bytes back and hashes them.
- **Studying a game: words and shapes (Phase 17.1; D81).** `src/lib/patterns/vocabulary.ts` is frozen: the game vocabulary
  is its own module, imports nothing, and every code it stores carries `game:` (a bare code, or a story one, is not ours).
  The logic engine is UNCHANGED and gets no new mechanic: a loop is CLOSURE over "turns into", derived from an action that
  fills both `takes` and `gives`. TWO ORDERS, NEVER MIXED: CAPTURED is this player's run; FIXED is only the pairs a
  dissection cites with the occurrence of a lock, read as their closure, never a captured rank, so an order seen once is
  never fixed and a pattern that needs it reads NOT_ASSESSED where no lock is cited, on either basis. The lock is ABOUT its
  pair (`before` names what the way needs, `after` names the way, neither is a barring), or the pair is refused. A recorded study is EXTRACTED over the
  author's list of parts (READ or CUT): an absence is worded only for NOT_FOUND (`absenceMayBeWorded`), and a "not" is TRUE
  only over the author's own complete table. A locator is checked against what the application holds (`checkEvidence`); a
  kind with nothing held is refused, and TELEMETRY counts for the author's own builds alone. `role-kinds.json` names only
  kinds a game's bible offers, in the bible's order, and an edit after its review reads as unreviewed.
- **Studying a game: rights and the evidence room (Phase 17.1; D81, D82).** BUILT DARK (`GAME_STUDIES_RELEASED`): every
  usecase asks `assertStudiesOffered` first (a 404), and EVIDENCE IS KEPT ONLY ON THE AUTHOR'S OWN COMPUTER (the capability
  `evidence`): the hosted edition reads and refuses every write 403 `STUDY_LOCAL_ONLY`. `game.study` is the OWNER's and an
  EDITOR's, never a collaborator's. THE MATRIX is `RIGHTS_MATRIX[basis][act]` in `rights.ts`, a frozen constant that imports
  nothing; no setting, variable or file changes a cell. A cell that waits for counsel turns ALLOW only with counsel's row for
  THAT cell in `docs/launch-reviews/game-study-review.md`, the rules they read unchanged since (`studyCellRefusals`,
  `STUDY_REVIEWED_PATHS`); a cell that waits for the owner only by an owner decision; a file with a lock on it never. EVERY
  ACT ASKS `assertActAllowed` and nothing else decides: its `ActGrant` is what the repository's writers of a part, a piece
  of evidence, a claim and a run take, so a write with no grant does not type-check and is refused at run time; a writer comes in
  through `withActGrant` (`usecases/game-studies.ts`), which audits a refused act after its transaction rolled back; those
  writers count a study's parts, pieces and claims themselves, under the study's lock (409 `STUDY_FULL`). A refusal is
  a code of `STUDY_REFUSALS`, worded on its own under `game.study.refusals`, audited with the code, ground and act alone; a
  declaration that says the copy was not come by properly, or that a duty not to look stands, is refused and NOT stored. A
  declaration is append-only (grant and trigger); a study's ground, mode and folder never change. TWO LOCKS: the `Evidence…`
  tables are reached only through `runInEvidenceRoom` (`EvidenceTx`), the one setter of `app.evidence_room`, which their
  RESTRICTIVE `evidence_room` policy asks; and no model module reaches a module of the room, nor the room a model module
  (the guard's census: a new module that names an evidence table joins it; the two written exceptions are the files 17.3 and
  17.4 will add). THE ENCRYPTION EXCEPTION: the room's text is NOT in the encrypted-fields manifest. Each row's words are one
  `sealed` column (`ev1:`, CHECKed), sealed by `seal.ts` under the study's own key, which IS in the manifest
  (`EvidenceKey.studyKey`); only `storage.ts` makes a document that may be sealed (`Sealable`), and every other column is an
  id, a code, a hash or a figure (`tests/guards/evidence-columns.test.ts` classifies each: a new column fails until it is).
  Deleting a study deletes its key with it, folder first. LEFT OUT OF EVERY COPY: backups (`EVIDENCE_DUMP_EXCLUDE`, the only
  pg_dump spelling that works), the workspace export (its README says so), the bundle, search, vectors; never say evidence
  is backed up, or call the room a separate store. No page or message prints a word of `NEVER_PRINTED`.
- **Sanitising author text.** Every author-text write sanitises at the
  usecase layer before it is stored: plain text through `plainLine` /
  `plainBlock` (`src/lib/bible/text.ts`, over `sanitizePlainText`), rich text
  through `sanitizeRichTextHtml`, field values through `normaliseFieldValue`.
  Raw input is bounded BEFORE it is sanitised (at most `RAW_INPUT_FACTOR`, 4,
  times the stored bound: the request schema for every input, and each field
  type's own raw bound in `normaliseFieldValue`), so refusing a huge value
  costs a length check, not a parse. NESTING is bounded too (audit A-113):
  htmlparser2 keeps its open-element stack with `unshift` / `shift`, so a parse
  is quadratic in nesting whatever the length, and every HTML write path first
  asks `htmlNestingWithin` (`src/lib/security/html-nesting.ts`,
  `HTML_NESTING_MAX` 256 open elements, counted with htmlparser2's own parser
  over EXACTLY the string, and with the options, the guarded parse will read):
  the sanitisers read deeper markup as text, a rich-text field, a scene save and
  a restore refuse it `TOO_LONG`, a source `SOURCE_PARSE_FAILED`
  (`NESTING_TOO_DEEP`). A new htmlparser2 or sanitize-html entry point asks it
  first. Control characters (C0 but tab, LF, CR;
  and DEL) are stripped from what the sanitiser returns: PostgreSQL refuses a
  NUL in a text column, and `&#0;` decodes to one.
  An encrypted-manifest field must be classified in
  `tests/guards/encrypted-field-sanitiser-coverage.test.ts` with the sanitiser
  its writers call; that guard fails for a field, or a new caller of its
  repository's write method, without one, for a second Prisma write path, and
  for any other write method of the repository whose `data` names the field
  or cannot be read (Phase 1.H).
  `sanitize-html` and its parser are ESM: the unit and integration Jest
  projects transform them (`NODE_ESM_ALLOW_LIST` in `jest.config.js`).
- **Request bodies.** A route reads its body with `readJsonBody(req)`
  (`src/lib/http/json-body.ts`), or a non-JSON body with
  `readBoundedBytes(req, max)` (`bounded-body.ts`), never `req.json()` /
  `req.text()` / `req.arrayBuffer()` / `req.formData()`: a malformed
  body is a 400, and a body past `JSON_BODY_MAX_BYTES` (2 MiB) is a 413
  without being read in full (refused on its `content-length`, or cut off
  once the streamed bytes pass the cap). A body of declared length is read
  straight into one buffer of that length as it arrives; one that ends short of
  it is refused 400 `BODY_INCOMPLETE`, never read as the shorter body. A caller
  holding something shared while a body arrives names a `pace` (the upload
  admission's, 4.0): behind it, or not ended by its `maxMs`, the body is refused
  400 `UPLOAD_TOO_SLOW`, the rest left unread. Under
  `next start` Next copies every non-GET body its proxy runs for, holds it until
  it has arrived and cuts it at `experimental.proxyClientMaxBodySize`, which
  `next.config.mjs` sets to `PROXY_CLIENT_MAX_BODY_BYTES`, 3 MiB (a 2 MiB JSON
  body and one MiB more, so a body past a route's bound reaches it past that
  bound, a 413). So every route that reads a LARGE body is OUTSIDE the proxy's
  matcher (owner decision 10, 2026-12-22; a security-middleware change): POST
  `…/books/:bookId/sources/upload` and `…/series/sources/upload` (the source
  library's list stays GET `…/sources`), the manuscript import and its preview, a
  research brief's sources, the bible bundle and concept-note imports and the
  export cover (its POST and DELETE). A route counts when it calls
  `withSourceUpload`, hands `readBoundedBytes` a bound past `JSON_BODY_MAX_BYTES`
  or parses multipart, and the concept-note import by the owner's naming
  (`tests/helpers/upload-routes.ts`, which finds them by what they call; each
  `readBoundedBytes` bound is ONE named constant weighed in `BODY_BOUNDS`, a bound
  past a JSON body's only in an upload route or the upload admission, and
  `withSourceUpload` only in a route file). Each is
  `withApiErrorHandling(requirePermission(…))` and serves mutations alone, so the
  route does the database membership check, the permission, the cross-origin
  check, the mutation tier and the `x-request-id` itself. A source upload, a
  research attachment and a manuscript import go through `withSourceUpload` (4.0),
  never `readBoundedBytes` directly; the bundle (20 MiB, unpacked to at most 24
  MiB), the cover (10 MiB) and the concept note (a 2 MiB JSON body) are read with
  no admission, after the membership check. Every other read of an incoming
  request's body under `src/` (any Body member on a `Request` or `NextRequest`,
  or on a type of the code's own a request can be passed as, whatever the request
  is called, in a route or a helper, destructured or by element, a member on an
  `any` or `unknown` receiver in any file, JavaScript files included) is refused
  by the TypeScript checker (`tests/guards/incoming-request-body-reads.test.ts`,
  over `tests/helpers/incoming-body-scan.mjs`), with no allowlist; and no
  JavaScript module may sit under `src/` or `packages/ui/src/` at all
  (`tests/guards/no-javascript-under-src.test.ts`, below). A new upload route
  joins the matcher in `src/proxy.ts`, `UPLOAD_ROUTE_SOURCES` in `next.config.mjs`
  and `UPLOAD_ROUTE_TEMPLATES` in `tests/e2e/upload-paths.ts` in one change
  (`tests/unit/platform/proxy-matcher.test.ts`, `proxy-body-clone.test.ts`).
  A numeric query or path parameter
  that reaches an `Int` column is bounded to PostgreSQL's integer
  (`VersionNumberParam`, every version input of the materials API included), or an out-of-range value is a P2020 500.
- **Security headers.** The proxy stamps a per-request-nonce CSP (script-src
  `'nonce-…' 'strict-dynamic'`, no `unsafe-inline`; style-src `unsafe-inline`
  and no nonce) and `SECURITY_HEADERS` (`src/lib/security/csp.ts`) on every
  response it returns; `next.config.mjs` repeats the headers (HSTS included in
  production) on exactly the paths the proxy's matcher skips: `/_next/static/:path+`
  and exactly `/_next/image` with `STATIC_ASSET_CSP`, and exactly the eight upload
  routes (`UPLOAD_ROUTE_SOURCES`: lower case, each dynamic segment
  `[0-9A-Za-z-]+`) with `UPLOAD_ROUTE_CSP` (`default-src 'none'; frame-ancestors
  'none'; base-uri 'none'; form-action 'none'`, no nonce: a JSON answer loads
  nothing). `experimental.caseSensitiveRoutes` is on, so the header sources match
  only in their own case, as the matcher and App Router do, and a case variant of
  an upload path runs the proxy (`…/exports/Cover` is the GET of
  `exports/[exportId]`, which keeps the read tier and the gate). The two partition
  every path, and every path the proxy skips is served by its upload route or by
  none; Next's own trailing-slash, `//` and `\` redirects come first and carry
  neither (`tests/unit/platform/proxy-matcher.test.ts`, with Next's own matcher,
  header and route code): change them together, never as a bare prefix or a
  case-insensitive pattern. Every inline `<script>` takes the nonce from `x-csp-nonce`
  (the root layout's two do, and the Apple relay page's one, built by the auth
  route from the request's header: `appleRelayPage`, which renders its button
  visibly so a blocked script never leaves a blank page). A new origin is added to the policy in the change
  that needs it, never as a wildcard; the one other origin today is tldraw's
  watermark-track fetch, ONE full URL in `connect-src`
  (`TLDRAW_WATERMARK_TRACK_URL`, D20; it moves with the tldraw version). `tests/e2e/security-headers.spec.ts`
  checks every kind of response, both copies of the list, and a browser walk
  with no violation.
- **Probes.** `/api/health` and `/api/livez` (process up) and `/api/readyz`
  (PostgreSQL and Redis within a 2 s timeout, 503 naming the failure) are
  unauthenticated and excluded from rate limiting.
- **Secrets.** `.husky/pre-commit` runs `scripts/detect-secrets.sh` on staged
  files (`tests/unit/pre-commit-hook.test.ts` drives it through a real `git
  commit`); `tests/guards/no-secrets.test.ts` runs the same `.secret-patterns`
  over the whole tree. Its rules cover the deployment's own credentials too
  (a fine-grained GitHub token, a Stripe webhook secret, a Google client secret,
  an age identity, a Cloudflare tunnel token, a heartbeat ping URL (healthchecks.io,
  Better Stack, UptimeRobot), a Sentry DSN, and a credential-named line of an
  env file, `*HEARTBEAT_URL*=` and `*DSN*=` lines included), and every `<name>.env` file is git-ignored and refused by the hook
  and the guard (its `.env.example` template stays tracked); their cases live in
  `tests/fixtures/secrets/deployment-credentials.json`. A test fixture that must
  look like a secret goes under
  `tests/fixtures/secrets/` or carries `# pragma: allowlist secret`.
- **Docs site.** `site/manifest.json` is an allowlist and only `docs/user/` is
  published; the roadmap and internal docs never are.
- **`any`** is an ESLint error. There is no debt to ratchet.
- **Licence.** Inkquisitor is BUSL-1.1 (`LICENSE`, explained in
  `LICENSING.md`). The header and Terms of `LICENSE` are pinned byte-for-byte by
  `tests/unit/licence.test.ts`; only the Parameters block may change, and only
  by owner decision. Third-party ports (MIT / Apache-2.0) are credited in
  `NOTICE` in the change that ports them.
- **Carve manifest.** Copy whole files where possible, then edit. Add a row to
  `docs/carve-manifest.md` (Inkquisitor path, source path, source commit, edits
  made) for every file copied or adapted; `tests/unit/carve-manifest.test.ts`
  checks every listed path exists.

## Production (7.4)

`docs/deployment.md` is the operator's guide; this is what a change must not undo.

- **The Mac Mini first, the VM later, one compose file** (D47, owner decisions of 2026-12-11). Production runs on a
  Mac Mini (Apple Silicon, arm64) under OrbStack, reached ONLY through a Cloudflare Tunnel: `cloudflared` dials out,
  nothing is published, TLS ends at Cloudflare (a sub-processor, on the public list), and there is NO Caddy there.
  `deploy/docker-compose.prod.yml` is canonical on both hosts and reaches a host only through `deploy/apply.sh`; never
  edit a host copy (`deploy/check-drift.sh` reports one). The Mac adds `deploy/docker-compose.mac.yml`, which holds
  ONLY what differs there (the tunnel, TEI's arm64 tag, the lower memory caps a 16 GB Mac takes, and ClamAV's
  `deploy/clamav/clamd.conf`; a test holds it to exactly those four and to a sum under the 12 GB OrbStack is given):
  put nothing in it the two hosts share. The tunnel's
  token is in `<root>/env/cloudflared.env`, read by `cloudflared` ALONE: never put it in the app's env file (the
  preflight refuses it there). OrbStack's container access (container IPs, `*.orb.local`) goes around the tunnel and
  must be OFF: the preflight, and the apply after the roll, probe every service's port from the Mac and refuse while
  anything answers. Cloudflare's page-rewriting and cookie features stay off (`docs/deployment.md`, "Cloudflare
  settings that must stay off"); `www` is a Cloudflare redirect rule, never a tunnel hostname. The public pages say
  the service is hosted in Bulgaria (EU) on infrastructure Inflect EOOD operates, and name NO premises (owner
  decision, 2026-12-11; `tests/unit/legal/sub-processors.test.ts`): never write that it runs on a computer the
  operator owns or at home. On the VM the same file is TWO projects, production and staging, with Caddy (`edge` profile) the only
  published port. THERE IS NO STAGING on the Mac Mini: the scripts refuse it by name and the checklist's `staging`
  record stays open. Every secret is `${VAR:?…}`; every image is pinned (the app and exporter by the commit's
  `sha-<40 hex>` index, the rest by version and digest; the preflight refuses an image that is not), and EVERY image
  must have linux/amd64 AND linux/arm64 builds (the preflight refuses one without the host's architecture, and one
  whose architectures the registry does not report; a third-party image without arm64 is replaced or, like TEI,
  overridden in the mac file); no Watchtower (`tests/unit/deploy/compose-prod.test.ts`). The exporter's container
  holds no capability, a read-only root (`/tmp` a tmpfs) and a pids limit beside its sandbox options. The publishing
  workflows pin every third-party action by commit SHA and never overwrite a published immutable tag. A roll waits
  for each container's drain: `stop_grace_period` 20 s for web, 30 s for the worker and the exporter.
  EVERY FILE A CONTAINER BINDS comes from `${INKQUISITOR_MOUNTS_DIR}` (`<root>/<env>/mounts`, in
  `APPLY_TIME_VARIABLES`), copied in place from the release by `stage_mounts`, never a relative path into a release,
  so an apply never recreates Postgres or Caddy for a moved path; `MOUNTED_FILES` in the remote script is held equal
  to the compose file's mounts, a new bound file joins it and the deploy set, a changed Caddyfile is loaded on the VM
  by `caddy reload`, a changed `clamd.conf` recreates ClamAV on the Mac after the roll unless the roll already did,
  and the drift check lists a copy that differs from the release, or that the release lacks, as `mounts/<path>`. A
  release that ships no copy of a listed file (a rollback past the release that added it) is skipped for it: the copy
  under mounts is left in place, never deleted, and the drift check does not report a copy no compose bind of the
  running release names (`left_by_newer_release`). THE DEPLOY
  ROOT is never inside a git work tree: every host action walks up from it physically (a `.git` entry, a link into a
  checkout too) and refuses. On the Mac, keep the checkout away from `~/inkquisitor`, which on a case-insensitive
  disk is the same directory as `~/Inkquisitor`.
- **The client address is one hop on both hosts.** `TRUSTED_PROXY_HOPS=1`: Caddy appends the client on the VM;
  Cloudflare's edge appends the visitor and cloudflared forwards `X-Forwarded-For` unchanged on the Mac. Never read
  `CF-Connecting-IP` (nothing strips it on the VM). Moving the cloudflared pin re-reads how it forwards a request
  (`tests/unit/deploy/client-address-chain.test.ts` names the version).
- **The Mac's scripts run on macOS.** `apply.sh`, `check-drift.sh`, `vm-check/check.sh` and both host scripts need bash
  4.4 (refused by name; macOS ships 3.2) and otherwise only BSD tools: never `sha256sum` alone (fall back to
  `shasum -a 256`), `stat -c`, `find -printf`, `xargs -r`, `readlink -f`, `date -d`, `sed -i`, `df` without `-P`,
  `mktemp` without a template, or systemd on the Mac path (`tests/unit/deploy/mac-host.test.ts` runs them on a fake
  BSD userland whose GNU spellings fail). Every tracked shell script passes `shellcheck -S warning` (`npm run
  lint:shell`, in the Lint job): one `local` per name that a later one reads (SC2318 killed the rollback once). In
  `run()`, a failure's status is returned from the `||` that caught it, never read from `$?` after an `if`. One
  action runs on a host at a time: the lock is a symbolic link naming its holder (`.apply.lock -> pid-<pid>`, made by
  `ln -sn`, atomic, and read back), whose target is a directory beside it holding the holder's `pid`, written before
  the link, so an older release's lock code (an apply of an older commit runs that commit's `remote.sh`, which reads
  `.apply.lock/pid`) reads a live holder and refuses; a live holder refuses, a dead one is taken over only under
  `.apply.lock.takeover` (made atomically) and only while the link still names that same holder, and an earlier
  release's directory lock is refused. `apply.sh` and `check-drift.sh` read `deploy/deploy-set.txt` from the COMMIT
  (`git show`), never the checkout. The fake BSD userland refuses `mktemp` without a template, `ln -T` and long `ln`
  options, and carries `rmdir` and an `age`.
- **The env file is Compose's format**, read by Compose as `--env-file` and `env_file:`; what `environment:` sets
  (service addresses, storage, `TRUSTED_PROXY_HOPS`, `SENTRY_ENVIRONMENT`, the embedding model) overrides it. The
  launch checklist judges the CONTAINER's environment (`containerEnvironment`, `compose-env.ts`), and a stack secret
  the compose file requires is listed in `COMPOSE_ENV_FILE_VARIABLES` (a test holds it equal to the file). Staging may
  run `standard-beta` retention; production may not (the checklist). Staging never holds production data.
- **An apply** (`deploy/vm-apply/remote.sh`, piped from the commit being deployed, never a copy on the host; on the
  Mac Mini run locally, `INKQ_HOST=mac`, no SSH and no workflow): ship exactly `deploy/deploy-set.txt` (a file a
  release needs and not listed fails a test), preflight, pull, BACK UP on the VM with the RUNNING release's
  `backup.sh` (`current/`, never the target's: a script and its compose file change together, and an older script
  cannot read a newer file; only exit 0 counts, `backup.sh`'s exit 3, "not running", being the nightly timer's alone,
  and it exits 1 when Compose cannot read the running release; a failure stops the apply). On the Mac there is no
  backup step and the apply says so, and takes a LOCAL `pg_dump` instead — not a backup: mode 600, ALWAYS
  age-encrypted (owner decision 8, 2026-12-22, audit A-91: the preflight refuses an apply on the Mac without a
  non-empty `<root>/env/dump-recipients.txt`, without `age`, or with a key `age` rejects, so no dump is ever written
  in plain), each apply first deleting dumps older than 35 days (`DUMP_MAX_AGE_DAYS`, `find -mmin`), then, once its
  own encrypted dump is kept, a legacy plain dump and all but the newest three (`DUMPS_KEEP`); privacy item i11 states that rule from
  `PRE_MIGRATION_DUMPS_KEPT` and `PRE_MIGRATION_DUMP_MAX_AGE_DAYS` (`src/lib/legal/backups.ts`, held equal to the
  script by `tests/unit/launch/backups-in-service.test.ts`), and a failed dump stops the apply. Then start the data
  services (the bound files staged first), `prisma migrate deploy` in the one-off `migrate` service BEFORE any
  new app container (web runs with `MIGRATE_ON_START=0`), RECORD the release, roll with `up --wait`, verify
  `/api/readyz` in the container and from outside (through Caddy, or the tunnel). Recorded BEFORE the roll, so a
  failure from the roll on leaves `current` naming what runs and `ACTION=rollback` returns to the release before it;
  a rollback backs up with the release it leaves and records only after its own roll is up and ready, so a failed
  rollback is retried as a rollback. MIGRATIONS ONLY GO FORWARD, each readable by the release before it (a
  rollback runs the previous images against the migrated schema, with no migration); a new enum value ships in two
  deploys, and so do a new job queue and a job moved to another queue: first a Worker that runs the job from the
  queue, with the queue in `ALL_QUEUE_NAMES` (which a workspace's deletion clears), then the routing in `queueOf`. A
  rollback to a release that does not consume a queue strands every job waiting on it (the long and nightly Workers
  also drop a job outside their own lists); the A-67 long and nightly queues shipped both halves in one release, so a
  rollback past it strands their jobs until the rows end on their own clocks (`docs/deployment.md`, "Releasing";
  `tests/unit/platform/jobs.test.ts` holds that section to every queue and every job routed off `QUEUE_NAME`). A new VM action or check is a case arm in the remote script and a choice in its workflow, never free text
  (`tests/unit/vm-workflows.test.ts`); the workflows' logs are public, so the VM prints names, states and counts only.
- **Backups are OFF while self-hosted on the Mac Mini** (D47): no timer, no heartbeat, `backup-now` and
  `restore-drill` refused there. `BACKUPS_IN_SERVICE` in `src/lib/legal/backups.ts` is the one statement of it: the
  launch checklist's `backup-restore` gate fails `BACKUPS_NOT_IN_SERVICE` while it is false, and the privacy page's
  backup sentence is true either way; only a reviewed pull request, once backups run and a drill passes, sets it true.
  `docs/deployment.md` says at its top what that risks; keep it there. Once on (the VM): nightly per environment and before every apply, `pg_dump` under an exported snapshot whose row counts
  go in the manifest, the `storage` volume too, encrypted with age to the owner's offline key and the drill's, copied
  off-site with rclone, 35 days (`DEFAULT_BACKUP_RETENTION_DAYS`, also `MAX_BACKUP_RETENTION_DAYS` and
  `BACKUP_RETENTION_DAYS` in `backups.ts`, the figure the privacy policy renders: a longer retention is refused); a heartbeat only once the copy left the VM. The drill
  restores into a SCRATCH Postgres (never staging) and runs `dist/restore-verify.mjs` from the backup's own image.
  The CI drill (`backup-restore-drill.test.ts`) stays.
- **The embedding switch** (D41, #89): new rows embed under the provider's revision by their own paths; the
  `embedding-backfill` job (every ten minutes, a `JobCursor` a workspace) embeds every older row again, questions and
  chunks directly, elements, facts and answers through an `EmbeddingTask` (`readEmbeddingItems` is the one reading of
  their text); a workspace is verified only by a whole pass that found nothing to embed (a row with no text is never
  missing), and a `BibleElement` is verified by its content hash (`presentSourceHashes` against
  `readEmbeddingItems`' text), not by presence alone; the TEI provider packs a batch into parts under
  `TEI_MAX_REQUEST_BYTES` and sends texts well-formed. Deleting an old revision is ONLY `retireEmbeddingRevision` (the VM apply `retire-embeddings` action),
  refused until every live workspace is verified, acting on exactly the workspaces it verified, audited
  `EMBEDDING_REVISION_RETIRED` per workspace; the vector repository's `deleteRevision` refuses the revision it is told
  to keep and deletes an old vector ONLY when the same key holds one under the kept revision, reporting the rest
  (`remaining`; that workspace's backfill is started over), with ONE exception: the old vectors of elements of
  deleted or sample books (`rebuiltElsewhere`, at most `RETIRE_ELSEWHERE_BOOKS_MAX` books a workspace) go covered or
  not, since only a restore rebuilds them. Restoring a book queues its elements (the backfill skips
  deleted books); the workspace purge deletes its job cursors. Thresholds and top-k are MEASURED by
  `embedding-calibration` (a report that proposes a threshold only when the set separates), never guessed; until a
  reviewed `CALIBRATED_COSINE_THRESHOLDS` row lands every revision reads the uncalibrated default.
- **The web container's memory** (audit A-40; owner decisions 4, 9, 10, 11 and 12, 2026-12-22). A source upload is
  read in the web process, and its readers' threads are the web CONTAINER's memory: at its mem_limit the kernel kills
  the whole web tier. The launch checklist's REPO gate `web-memory` (`src/lib/launch/web-memory-budget.ts`, the compose
  files as committed) holds, on both hosts, the web's stated V8 heap + `NODE_NON_HEAP_HEADROOM_MB` (256) + the readers
  at their worst (`UPLOAD_MEMORY_IN_ALL_BYTES`, the main charge and the small-upload reserve, 88 MiB, and, for each
  read the worker pool may run, the larger of its worker at its bound and an archive's entries: 952 MB in all) at or
  under the web service's mem_limit: 2,232 MB of 2240m on the VM, 2,104 MB of 2112m on the Mac Mini; a change to a
  reader's bound, the upload admission, the heap or a mem_limit keeps it passing. THE LIMITS ARE THE OWNER'S, confirmed
  by decision 12 (2026-12-22) where they depart from decision 4's "about" figures (about 2048m and 1952m, about 420
  MB from the worker and ClamAV), sized for a 150,000-word Word manuscript (the DOCX reader's 512 / 768 MB floor takes
  192 MB more than the budget those figures were sized against): the VM's web 2240m (heap 1024, from 1536m); the
  Mac's web 2112m (heap 896, from 1280m), worker 1088m (heap 768, from 1280m) and ClamAV 2176m (from 2560m), the 832
  MB the web took coming 576 MB from the worker and ClamAV and 256 MB from the cap that was spare. TEI then needed
  2304m (measured: its 2560-token bound was killed under load at 2048m), so the Mac's caps sum to 11,520 MB, 11.25 GB
  of OrbStack's 12 (owner decision 16, 2026-12-26; `compose-prod.test.ts` holds the sum). ClamAV's 2176m is below its documented concurrent-reload peak (about 2.4 GiB), so on the Mac Mini
  concurrent database reload is OFF (decision 9): the Mac file binds `deploy/clamav/clamd.conf` (the pinned image's
  settings and `ConcurrentDatabaseReload no`) read-only from the copy under `<root>/<env>/mounts`, the daily reload
  holds one database (about 1.2 GB), and scanning pauses about a minute, an upload in that minute waiting and refused
  503 `SCAN_UNAVAILABLE` when its scan hears nothing for `CLAMAV_TIMEOUT` (30 s). freshclam's test load of new
  signatures (`TestDatabases`, the image's default) is MEASURED FIRST (decision 11): before the next Mac Mini apply the
  operator reads ClamAV's memory peak after a signature update (`docs/deployment.md`, "Memory", carries the command),
  and turns it off then only if it passes 2176 MB; no configuration change until then. Outside the sum (decision 10;
  `docs/deployment.md`, "Memory"): Next's copy of each body arriving at a path the proxy runs for, at most 3 MiB
  each, as many as the edge passes; and the upload routes with no admission (the bible bundle import, up to 20 MiB
  unpacked to at most 24 MiB, the export cover, 10 MiB, the concept-note import, a 2 MiB JSON body), each read only
  for a signed-in member holding its key after the membership check.
- **Alerts and the accounts are the owner's** (`docs/operations/monitoring.md`): uptime monitors on `/api/livez` and
  `/api/readyz` (through the tunnel on the Mac), heartbeats from the backup and the drill once backups are on, Sentry rules per `SENTRY_ENVIRONMENT`. The repository holds
  no API token, heartbeat URL, DSN, address or account id.

## UI platform (Phase 0.2)

Lifted from inflect-compliance (Epics 51–60); `docs/implementation-notes/2026-11-18-0.2-ui-platform.md`
has the design. Reach for the primitives, never hand-roll a replacement:

- **Colour comes only from the tokens** in `src/styles/tokens.css` (ink
  black, parchment, one violet-ink accent; both themes define every token)
  through the semantic utilities in `tailwind.config.js` (`bg-bg-default`,
  `text-content-muted`, `border-border-subtle`, `bg-[var(--brand-default)]`).
  No hex literal, no palette-scale utility (`bg-slate-800`), no hand-rolled
  `fixed inset-0` overlay or raw `role="dialog"` — use `<Modal>` / `<Sheet>`
  (`tests/guards/ui-colour-discipline.test.ts`). Text pairs are held to WCAG
  AA, and `--border-strong` (the checkbox/radio edge) to 3:1, in both themes
  (`tests/unit/design-tokens.test.ts`).
- **Primitives**: `<DataTable>` (`@/components/ui/table`), the filter system
  (`@/components/ui/filter` + `FilterToolbar`), `<Modal>`, `<Sheet>`,
  `<Combobox>` (its `footer` is a `role="status"` region mounted, empty, whenever
  the list is open, and given its text `FOOTER_ANNOUNCE_DELAY_MS` later, so its
  first text is announced; a test waits for the footer's text), `<FormField>`, `<Tooltip>`, `<DatePicker>` /
  `<DateRangePicker>`, `<Accordion>`, `<RadioGroup>`, `<ToggleGroup>`,
  `useToastWithUndo()` for destructive actions, `<RichTextEditor>`,
  `<VersionDiff>`, the hooks barrel `@/components/ui/hooks`, the visx chart
  platform (`@inkquisitor/ui/components/ui/charts`, colours from the
  `--chart-series-*` tokens). Shells: `<AppShell>`, `<ListPageShell>`,
  `<EntityListPage>`, `<EntityDetailLayout>`, `<DashboardLayout>`,
  `<WorkspaceShell>` (canvas pages), `<PageHeader>`. Shortcuts go
  through `useKeyboardShortcut`, never a raw `keydown` listener.
- **Package imports** use the deep path, `@inkquisitor/ui/components/ui/…`;
  nothing in `packages/ui` imports from `@/`.
- **`/dev/kitchen-sink`** renders every primitive and is a 404 in production.
  A new primitive is added to `KITCHEN_SINK_PRIMITIVES` and gets a probe in
  `tests/rendered/kitchen-sink.test.tsx` (the probe map is exhaustive, so
  `tsc` asks for it) and a behavioural suite of its own (every primitive the
  sink shows has one today: ported from inflect where inflect had one,
  written new where it did not). A probe drives the primitive and asserts
  what only it produces, never the sink's own trigger button.
- **`WorkspaceContext`** (`src/lib/workspace/workspace-context.tsx`) is the
  one context the chrome reads; do not change its exported interface. The
  `/w/[workspaceSlug]` layout feeds it from `getCurrentWorkspace(slug)`
  (`current-workspace.ts`, the session and a database membership check). Shell
  components read `useOptionalWorkspace()` and render a signed-out state for
  `null` (the dev kitchen sink). The command palette is mounted above that
  provider and reads the slug from the URL.
- **`<RichTextEditor>`** reports edits through `onChange` and a mode switch
  through `onModeChange` (never an edit); `disabled` disables every toolbar
  button. The detail layout's tabs are one tab stop with arrow keys (WAI-ARIA
  tabs). `<InitialsAvatar>` paints its initials from `data-initials`, so a
  control holding one is named by its label alone (axe label-in-name).
  Muted, not subtle, text on cards (contrast; the E2E axe pass checks it).
- **UI strings** go through next-intl (`useTranslations`), from
  `messages/en.json`; the locale is a cookie (`inkquisitor_locale`), no URL
  routing. Add only keys something reads. THE BROWSER GETS ONLY WHAT ITS TREE READS (#120): the root
  provider passes `{}` (and its own `commandPalette`, `common`, `shortcuts`),
  and every page or layout whose client tree calls `useTranslations` wraps its
  render in `<ClientMessages namespaces={[…]}>` naming EXACTLY the paths that
  tree reads and no enclosing layout passes. `client-message-namespaces.test.ts`
  derives them from the import graph and fails on a missing or a spare path;
  its message is the list to paste. Never pass the whole catalogue to a client
  provider, and never read a namespace in a client component for one string a
  server parent could hand down as text (the book board's page titles,
  `bookAreaLabels`). A signed-in viewer's `/`, `/login`, `/signup` and
  `/w/<slug>` are answered by `/api/entry` with a bare 307, which the proxy
  rewrites to (#121), for DOCUMENT requests only (`isDocumentRequest`:
  `Sec-Fetch-Dest`, since Next strips `rsc` and `_rsc` before the proxy runs;
  a router fetch that followed the 307 lost its navigation). The target is in the proxy-set `x-inkquisitor-entry`
  header, never the query, which a rewritten route handler cannot see. The
  route asks the pages' own usecases and, finding no session or failing to
  ask, sends the page back with the `?entry=page` marker, which the proxy never
  rewrites (in the URL, not a cookie, so a client that stores none cannot loop).
  Its `redirect()` stays the backstop; a new signed-in
  redirect page joins `entryTargetOf` rather than rendering a shell to throw
  from.
- **Icons**: lucide-react or the package's own set. The Nucleo set inflect
  uses is licensed only for inflect and is not carried.

## Testing

- **Unit** (`tests/unit`, `tests/guards`): Node environment, no database, no
  network. `@/env` and `@/env-client` map to `tests/mocks/env.ts` (the real
  modules depend on an ESM-only package); stylesheets map to an empty module.
- **Rendered** (`tests/rendered`, plus co-located `__tests__` in
  `src/` and `packages/ui/src`): jsdom, Testing Library, jest-dom, jest-axe.
  `__mocks__/next-intl.js` answers from `messages/en.json`; `vaul` maps to a
  Radix-backed stub (`tests/rendered/vaul-mock.tsx`).
- **Integration** (`tests/integration`): a real PostgreSQL with pgvector 0.8+
  (the compose stack's, or CI's built image), never a mocked
  Prisma. Its environment (`tests/helpers/open-handle-environment.ts`) fails a
  file that leaves a socket, pool, server or ref'd timer open after its
  `afterAll`s: close what a file opens (`closeRedisClient`, `$disconnect`). `DATABASE_URL` from the shell wins; otherwise `jest.setup.js` uses
  `postgresql://postgres:postgres@localhost:5432/inkquisitor_test`. An
  integration test never skips because the database is missing: it fails.
- **Local** (`tests/local`, `npm run test:local`): the local edition's production build, started as the desktop
  application will start it (`tests/helpers/local-server.ts`), on a real PostgreSQL and Redis; build first. Not part of
  `npm test`; the **Local** workflow runs it, and `tests/local/browser` (Playwright, 13.2) after it.
- **Integration fixtures**: `tests/helpers/workspaces.ts` creates accounts
  through the real provisioning path, with unique emails; never clean
  `AuditLog` (it is append-only by trigger).
- **Accessibility** (`tests/e2e/bible-a11y.spec.ts`): axe (WCAG 2.1 A/AA,
  `@axe-core/playwright`, after entrance animations finish) on every bible page
  and dialog, and a keyboard-only walk (create, edit, relate, restore) that
  moves focus with Tab and acts with keys alone. A new bible page or dialog
  joins the axe list.
- **E2E** (`tests/e2e`): Playwright against a production build, against the
  database `DATABASE_URL` names (migrations applied), on `E2E_PORT` (3100).
  `production-refusal.spec.ts` starts a second server on port 0 without the
  two production secrets and expects it to exit 1. `playwright.config.ts`
  gives the server obviously-fake production secrets, no breach check and no
  rate limits; a spec signs up its own unique account (`tests/e2e/helpers.ts`).
  `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` (read only by the two Playwright configs)
  launches another Chromium binary when the expected build is not installed.
- **No test calls a model provider or any network service.** `jest.setup.js`
  clears `ANTHROPIC_API_KEY` and silences logs (a suite that reads log lines
  builds a logger against its own destination). Integration tests use Redis
  logical database 14 (`tests/helpers/test-redis.ts`) and a queue name of
  their own.
- ESLint rules live in `eslint-rules/` with a `RuleTester` suite each
  (`valid` and `invalid` cases); see `eslint-rules/README.md`.
- WHERE CODE MAY LIVE (10.1, D68). A guard about the product's own code reads `firstPartyFiles` / `firstPartyModules`
  (every root of `FIRST_PARTY_ROOTS`), never `under: 'src'`, computes its offenders from a `Population` and proves itself
  on a planted `desktop/` file (`withPlants`); the guards held to this are listed in `tests/guards/code-roots.test.ts`,
  which also fails on a new top-level folder until it is a root or excused with a reason. `electron` is named only under
  `desktop/`, nothing outside `desktop/` names a module of it, and it takes repository code only from
  `DESKTOP_SHARED_PATHS`; it is never an npm workspace, has its own lock in `CHECKED_LOCKS` (empty tables until its
  package lands), and is outside the root tsconfig and, with `bridges/`, the Docker context. A folder of `bridges/` is in
  `BRIDGE_FOLDERS` with its own LICENSE text; nothing is imported across the `bridges/blender` (GPL) line; and a bridge
  never turns text into code or a shell line. A `*.p12`, `*.pfx`, `*.p8` or `*.ulf` file is refused by name.
- A guard that scans source takes its file population from git through
  `tests/helpers/repo-files.ts`, never a hand-written skip list. A guard that
  asks what an import specifier names resolves it with `resolveSpecifier`
  (`tests/helpers/client-import-graph.ts`), never a candidate list of its own:
  it reads `./x.js` / `./x.jsx` as the TypeScript source (as tsc, esbuild and
  tsx do), a bare `src/…` under tsconfig's `baseUrl` and `@inkquisitor/ui/`,
  and takes an existence test so a guard's in-memory plants resolve too; no
  tracked output file sits beside its source. No module but a `.ts` or a `.tsx`
  (no `.js`, `.jsx`, `.mjs`, `.cjs`, `.mts` or `.cts`, any case) sits under `src/`
  or `packages/ui/src/`, the trees `@/` and `@inkquisitor/ui/` name:
  `tests/guards/no-javascript-under-src.test.ts` refuses one by its path, whatever
  it holds, because tsconfig's `allowJs` lets one type-check and be bundled. A
  guard that asks which modules hold something (a model call, a writer taken, an
  exemption imported: the D3, dials and cross-origin guards) takes its population
  from `codeModuleFiles()` in `tests/helpers/repo-files.ts`, every code module git
  lists in every tree and of every code extension, since the bundlers follow a
  relative import into `scripts/` or a root module; scripts that run as plain
  Node modules (`scripts/*.mjs`, the parse workers, `scripts/check-lock.js`) are
  outside both trees.
- WHAT A STRUCTURAL GUARD DEFENDS AGAINST (owner decision 14, 2026-12-23):
  honest mistakes, the ordinary code an honest contributor or an assistant might
  write. A deliberate author with commit access, who could as well edit the
  guard, is caught by review and the merge rules, not by the guard: each guard
  the audit tightened says so in its header, and the shapes the reviews built to
  get past them are listed in issue #194. Do not tighten a guard against a
  contrived construct nobody would write by accident; a form ORDINARY code takes
  that slips past one is a gap to close, with a planted case.
- Write tests that fail when the behaviour regresses, not tests that pin the
  shape of a diff.
- No test's verdict rests on a wall clock it does not control: count the work
  (statements, calls, writes), never time it. (The lesson's first case, a suite
  of bcrypt compares at cost 12 running past Jest's 5 s under load, went with
  password sign-in in 7.2.) A verdict that depends on the day a row is filed runs
  on a pinned job clock (`extractPending`'s `{ now }` in `tests/helpers/facts.ts`),
  never on the real one staying inside a UTC day. A test that shows a reader is
  LINEAR counts its work with `countWork` (`tests/helpers/counted-work.ts`: a
  backtracking engine's steps for every regular-expression search, held to
  V8's answer, the characters every string built-in and every `charAt` /
  `charCodeAt` / `codePointAt` / `at` call and string iterator handles, and set
  lookups), never a CPU-time ratio; such a reader reads characters only through
  those calls, never by element access (`t[i]`, which the count cannot see),
  and its test asks `stringElementReads` (`tests/helpers/string-element-reads.ts`,
  the TypeScript checker) to find none in the reader's import closure, as the
  address reader's and the guard matchers' tests do.

## Implementation notes

Every subphase lands a note at
`docs/implementation-notes/<YYYY-MM-DD>-<subphase-id>-<slug>.md`: design, files,
decisions and trade-offs. No test counts — the test files are the record.
