# The injection red-team switch (Settings → Operations)

Owner decisions of 2026-12-17. The nightly **Injection red-team** workflow (`.github/workflows/injection-redteam.yml`)
runs on its schedule only while the repository variable `INJECTION_REDTEAM_ENABLED` is exactly `true`; each night it
runs it spends model credit (at most $2 a run by default, the workflow's `budget_usd`). The owner chose to flip that
variable from inside the app, and chose who may: the **OWNERs of one named workspace**, the operator.

## Who sees it

- Settings → **Operations** (`/w/<slug>/settings/operations`) and its API route
  (`/api/w/<slug>/operations/injection-redteam`) open only for a full OWNER of the workspace named by
  `OPERATOR_WORKSPACE_ID`. An EDITOR, a READER or a collaborator there is refused like any other OWNER-only page.
- Every other workspace — and every workspace while `OPERATOR_WORKSPACE_ID` is unset — gets a 404, exactly as a
  missing page, and its Settings page shows no Operations link.

## Setting it up

1. **Create the token.** On GitHub: Settings → Developer settings → Personal access tokens → **Fine-grained tokens** →
   Generate new token. Resource owner: the organisation that holds the repository. Repository access: **Only select
   repositories** → `RodnaPamet/Inkquisitor`. Repository permissions: **Variables: Read and write**, **Actions:
   Read-only** (Metadata: Read-only is added by GitHub). Nothing else. Give it an expiry and note the date.

   The repository belongs to an organisation, so the organisation must **allow fine-grained personal access tokens**
   (organisation Settings → Personal access tokens), and if it requires approval, an organisation owner must
   **approve the token's request** before it reaches anything. Until then GitHub answers the token as if the
   repository were not there, and the page shows `GITHUB_FORBIDDEN`.
2. **Find the operator workspace's id.** It is the workspace's database id — a cuid of 25 characters starting with
   `c` (such as `cm…`) — **not its slug**. Pasting the slug (the name in the address, `/w/<slug>`) is the likely
   mistake, and it refuses start-up (step 3). The web image carries no `psql`; ask the `postgres` service, as
   `deploy/vm-apply/remote.sh` does. On the Mac Mini:

   ```bash
   R=~/inkquisitor; C=$(cat "$R/production/current-commit")
   cd "$R/production/current/deploy"
   DEPLOY_ENVIRONMENT=production INKQUISITOR_IMAGE_TAG="sha-$C" INKQUISITOR_ENV_FILE="$R/env/production.env" \
     INKQUISITOR_TUNNEL_ENV_FILE="$R/env/cloudflared.env" INKQUISITOR_MOUNTS_DIR="$R/production/mounts" \
     docker compose --project-name inkquisitor-production --project-directory . --env-file "$R/env/production.env" \
       --file docker-compose.prod.yml --file docker-compose.mac.yml \
       exec -T postgres psql -U postgres -d inkquisitor -tAc "SELECT id FROM \"Workspace\" WHERE slug = '<your-slug>'"
   ```

   On the VM the same, with `R=/opt/inkquisitor`, `--profile edge` and without the `docker-compose.mac.yml` file.
   It prints the id alone; an empty answer means the slug is wrong. (A workspace made before its slug was renamed to a
   neutral `workspace-<6 hex>` answers to the new slug, the one its address shows now; the old one is only an alias.)
3. **Set both variables** in the production env file (`deploy/env/production.env.example` lists them):
   `OPERATOR_WORKSPACE_ID=<the id>` and `GITHUB_OPERATIONS_TOKEN=<the token>`, then apply as usual
   (`docs/deployment.md`).

   **A malformed value refuses to start every process** — the web tier, the worker and the exporter all read the
   environment schema (`src/env.ts`): an id that is not a 25-character cuid (a slug, a quoted value, a stray space
   inside it), or a token that is not a fine-grained `github_pat_…` token. Check both before you apply. Only the
   half-set case is softer: setting one without the other is a `[startup] WARN` naming the missing one, never a
   refusal, and the page says why it cannot act.
4. Open Settings in that workspace as its OWNER: **Operations** is listed. Choose **On** or **Off**.

To run the red-team once without turning the nightly on, start the workflow by hand from the repository's **Actions**
tab (`workflow_dispatch`, with its own budget input).

## What it does, and what it never does

- **Reads** the variable (`GET …/actions/variables/INJECTION_REDTEAM_ENABLED`) and the workflow's five newest runs
  (event, status, conclusion, time and the run's page, shown only when it is this repository's page on github.com).
  A 404 for the variable reads as off only once the repository's variable list (`GET …/actions/variables?per_page=1`)
  answers the token: GitHub answers a token that cannot reach the repository 404 too, and that is `GITHUB_FORBIDDEN`,
  never a switch shown off while the variable may still be `true`.
- **Writes** the variable only when the chosen value differs from the one read (PATCH when it exists, POST when it
  does not), then writes one audit row, `OPERATIONS_INJECTION_REDTEAM_SET`, with `{ enabled }` and nothing else, then
  **reads the variable again** and shows that, never the value it asked for. The value is compared exactly as the
  workflow compares it: only `true` is on (`true ` with a space, or `TRUE`, is off).
- **One change at a time.** The whole read → write → audit → re-read runs under one lock (Redis in production), so two
  OWNERs choosing On and Off at once never interleave: the second reads what the first wrote. A change that waits
  more than 15 seconds for another is refused `SWITCH_BUSY`; reload to see where the switch stands.
- If the runs cannot be listed, the switch still answers and the runs section says the runs could not be listed: a
  change that was made is never reported as failed because of the list.
- The repository (`RodnaPamet/Inkquisitor`) and the host (`https://api.github.com`) are code constants in
  `src/lib/operations/github-variables.ts`: no setting or request can point the token elsewhere. Every call has a
  10-second deadline, follows no redirect and reads at most 512 KiB.
- The token is never logged, audited, returned to a browser or quoted in an error; its variable name is on the log
  redaction list.

## When it says it cannot

| Shown as | Meaning | What to do |
| --- | --- | --- |
| `TOKEN_NOT_CONFIGURED` | `GITHUB_OPERATIONS_TOKEN` is not set | step 3 |
| `GITHUB_UNAUTHORIZED` | GitHub refused the token (401): expired or revoked | make a new token |
| `GITHUB_FORBIDDEN` | the token cannot reach the repository's variables or runs (403, or 404 for a repository outside its access) | check its repository and the two permissions |
| `GITHUB_UNAVAILABLE` | a network failure, a timeout (also one part-way through a response), a rate limit (a 403 or 429 with no requests left or with `retry-after`) or a 5xx | try again later |
| `SWITCH_BUSY` | another change of the switch held its lock for more than 15 seconds (409) | reload, then choose again |
| `LOCK_UNAVAILABLE` | the lock's store (Redis) could not be reached, so the change was not made | check Redis, try again |

Each but `SWITCH_BUSY` is a 503 from the API; the page renders and words it.

**An audit row that cannot be written after GitHub accepted the change** (the database unreachable for a moment) does
not turn the answer into a failure: the page shows the variable as GitHub now holds it. The missing row is an error
log line, `operations.injection_redteam_audit_failed` with the code `OPERATIONS_AUDIT_FAILED`, naming the workspace,
the person and the new value, and the counter `operations.injection_redteam.audit_failed` rises.

**A write that times out after GitHub applied it** leaves no audit row: the deadline fired before GitHub's answer
arrived, so the page cannot tell that the variable changed, and says GitHub could not be reached. A reload reads the
variable and shows the true state; choose again only if it is not what you wanted.

## Revoking

Delete the token on GitHub, or unset `GITHUB_OPERATIONS_TOKEN`; unsetting `OPERATOR_WORKSPACE_ID` closes the page for
everyone. The variable keeps its last value: set it on GitHub (Settings → Secrets and variables → Actions → Variables)
if the page is gone.
