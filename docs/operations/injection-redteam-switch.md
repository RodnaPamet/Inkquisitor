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
2. **Find the operator workspace's id.** It is the workspace's database id (a cuid such as `cm…`, 25 characters), not
   its slug. On the production host, from the web container:
   `psql "$DIRECT_DATABASE_URL" -tAc "SELECT id FROM \"Workspace\" WHERE slug = '<your-slug>'"`
   (or read it from any audit row of that workspace).
3. **Set both variables** in the production env file (`deploy/env/production.env.example` lists them):
   `OPERATOR_WORKSPACE_ID=<the id>` and `GITHUB_OPERATIONS_TOKEN=<the token>`, then apply as usual
   (`docs/deployment.md`). Setting one without the other is a `[startup] WARN` naming the missing one, never a refusal.
4. Open Settings in that workspace as its OWNER: **Operations** is listed. Choose **On** or **Off**.

To run the red-team once without turning the nightly on, start the workflow by hand from the repository's **Actions**
tab (`workflow_dispatch`, with its own budget input).

## What it does, and what it never does

- **Reads** the variable (`GET …/actions/variables/INJECTION_REDTEAM_ENABLED`; a 404 reads as off) and the workflow's
  five newest runs (event, status, conclusion, time and the run's page, shown only when it is this repository's page on
  github.com).
- **Writes** the variable only when the chosen value differs from the one read (PATCH when it exists, POST when it
  does not), then writes one audit row, `OPERATIONS_INJECTION_REDTEAM_SET`, with `{ enabled }` and nothing else.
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
| `GITHUB_UNAVAILABLE` | a network failure, a timeout, a rate limit or a 5xx | try again later |

Each is a 503 from the API; the page renders and words it.

## Revoking

Delete the token on GitHub, or unset `GITHUB_OPERATIONS_TOKEN`; unsetting `OPERATOR_WORKSPACE_ID` closes the page for
everyone. The variable keeps its last value: set it on GitHub (Settings → Secrets and variables → Actions → Variables)
if the page is gone.
