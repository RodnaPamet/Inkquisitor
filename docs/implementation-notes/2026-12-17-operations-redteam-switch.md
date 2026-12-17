# 2026-12-17 — the operator's switch for the nightly injection red-team

**Commit:** see the pull request (branch `wip/redteam-switch`).

## Design

The Injection red-team workflow runs nightly only while the repository variable `INJECTION_REDTEAM_ENABLED` is
`true`. Two owner decisions shape this change: the switch lives IN THE APP (against the recommendation to keep it a
GitHub setting, since changing it from production means holding a GitHub token with write access there), and the
operator who may flip it is recognised as **the OWNERs of one named workspace** (`OPERATOR_WORKSPACE_ID`).

```
Settings → Operations (page)          PUT/GET /api/w/:slug/operations/injection-redteam
        │ isOperatorContext                    │ requirePermission('workspace.manage')
        ▼                                      ▼
usecases/operations.ts: assertPermission('workspace.manage') → workspace is OPERATOR_WORKSPACE_ID? else 404
        │
        ▼
lib/operations/github-variables.ts (constants: repo, host; bounded fetch; codes) ──► api.github.com
```

- **Gate.** `workspace.manage` is the OWNER-only key that no collaborator kind holds (`permissionsFor` sets it false
  for every kind), asked with `assertPermission` so an EDITOR or READER of the operator workspace leaves an
  AUTHZ_DENIED row. An OWNER of any other workspace — every workspace while the variable is unset — gets a
  `NotFoundError`, the answer a missing page gets. The route keeps the route class's shape
  (`withApiErrorHandling(requirePermission(…))`), so a READER anywhere is the generic 403 the integration guard expects
  of every route; that 403 names no key and is the same for every OWNER-only route.
- **GitHub.** One module, three calls: read the variable (404 ⇒ absent, off), write it (PATCH when it exists, POST when
  absent, PATCH after a 409 race), list the workflow's five newest runs. Only `event`, `status`, `conclusion`,
  `created_at` and `html_url` are kept, each validated; the link only for `https://github.com/RodnaPamet/Inkquisitor/…`.
- **Set.** Under the switch's lock (`switch-lock.ts`, one fixed key): read; an unchanged value writes and audits
  nothing; a change writes the variable and then audits `OPERATIONS_INJECTION_REDTEAM_SET` with `{ enabled }` only
  (after GitHub accepted the write, so the trail never claims a change that did not happen); then the variable is
  read AGAIN and that is the answer. The runs are listed after, outside the lock, and a failure there is
  `runsFailure` in the answer, never a 503.
- **Page.** A server component: a 404 unless `isOperatorContext`; a GitHub failure still renders the page with the
  failure worded (no switch shown). The client panel is a `ToggleGroup` (Off / On) that PUTs at once and shows the
  server's answer; runs are a short list with `formatDateTime`, a status badge and the run's link.

## Files

| File | Role |
| --- | --- |
| `src/lib/operations/github-variables.ts` | the one GitHub seam: constants, bounded fetch, error codes, `safeRunUrl` |
| `src/lib/operations/config.ts` | the two variables' shapes and the half-set WARN |
| `src/lib/operations/switch-lock.ts` | one change at a time: Redis `SET NX PX` and a compare-and-delete release (memory outside production) |
| `src/lib/operations/view.ts` | client-safe wire types, failure codes, run labels |
| `src/app-layer/usecases/operations.ts` | the gate, read and set, audit |
| `src/app/api/w/[workspaceSlug]/operations/injection-redteam/route.ts` | GET, PUT |
| `src/app/w/[workspaceSlug]/settings/operations/page.tsx`, `src/components/settings/InjectionRedteamPanel.tsx` | the page |
| `src/app/w/[workspaceSlug]/settings/page.tsx` | the Operations link, operator only |
| `src/env.ts`, `.env.example`, `deploy/env/production.env.example` | `OPERATOR_WORKSPACE_ID`, `GITHUB_OPERATIONS_TOKEN` |
| `src/lib/startup-checks.ts`, `src/lib/observability/redaction.ts` | the WARN; the token's name redacted |
| `src/app-layer/events/audit.ts`, `src/lib/app-routes.ts`, `src/lib/bible/api-client.ts`, `messages/en.json` | action, URLs, wording |
| `docs/operations/injection-redteam-switch.md` | the operator's setup steps |

## Decisions

- **404, not 403, outside the operator workspace** — the owner's: a non-operator must not learn the page exists.
  The route-level permission check still answers a READER 403 (the route class's contract); that answer is identical
  for every OWNER-only route and does not single this one out.
- **The token's shape is enforced** (`github_pat_…`, a fine-grained token): a classic token, which cannot be scoped to
  one repository, is refused at env validation.
- **Repository and host are constants**, so no setting or request can aim the token at another repository; a fork
  that wants the switch changes the constant in a reviewed diff.
- **GitHub failures are 503 with a code**, including 401/403: answering the browser 401/403 would read as the
  caller's own authorization failing. A 404 on a write or on the runs maps to `GITHUB_FORBIDDEN`, because GitHub
  answers a fine-grained token outside its repository access with 404.
- **A 403 or 429 with `x-ratelimit-remaining: 0` or `retry-after` is UNAVAILABLE**, not FORBIDDEN: the token is
  fine, GitHub is busy (the primary and the secondary rate limits).
- **A body that fails part-way is UNAVAILABLE with no cause** (the deadline after the headers, a dropped socket): a
  raw stream error would reach the route as a 500.
- **The value is compared exactly** (`=== 'true'`, no trim), as the workflow's shell test compares it.
- **The lock is Redis, not Postgres** (review, 2026-12-17). A transaction-scoped advisory lock would hold a
  transaction and a pooled connection across up to forty seconds of HTTP; a short check-and-record transaction
  cannot stop a second change from making its HTTP calls meanwhile; a session advisory lock is unsafe behind
  PgBouncer in transaction mode (the lock and its unlock can land on different server connections). There is no
  generic lock helper to reuse, so it follows the presence store's and the rate windows' shape: a token per holder, a
  TTL longer than the worst hold (four GitHub calls at their deadline), release only of one's own token. It fails
  closed: a store that cannot be reached is 503 `LOCK_UNAVAILABLE` and nothing is written; a change waiting past 15
  seconds is 409 `SWITCH_BUSY`.
- **The answer is the re-read value**, so a page shows what GitHub holds, not what was asked; if the re-read fails
  after an accepted write the written value is answered rather than a 503 for a change that was made.
- **The gate is asked before the body is read** in the PUT route, so another workspace's OWNER is 404 whatever it
  sends, never a 400 or 413 that tells it the route exists.
- **A write that times out after GitHub applied it leaves no audit row**: the outcome is unknown to the server, and
  the page says GitHub could not be reached; a reload shows the true state. Auditing an unknown outcome as a change
  would make the trail claim something it cannot know.
- **No storage, no job.** The state lives in GitHub; nothing is cached, so the page always shows the variable's
  current value.
- **DAST seeds.** The page and route are not in `.zap/seeds.txt`: the scan's seeded author is not the operator, so
  both answer 404, and every seed must answer 200.
- **Bundle budget.** The new page's budget was recorded locally; CI's `bundle-budget-measured` artifact is the
  authority and replaces it if it differs.
