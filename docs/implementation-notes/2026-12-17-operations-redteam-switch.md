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
- **Set.** Read first; an unchanged value writes and audits nothing; a change writes the variable and then audits
  `OPERATIONS_INJECTION_REDTEAM_SET` with `{ enabled }` only (after GitHub accepted the write, so the trail never
  claims a change that did not happen).
- **Page.** A server component: a 404 unless `isOperatorContext`; a GitHub failure still renders the page with the
  failure worded (no switch shown). The client panel is a `ToggleGroup` (Off / On) that PUTs at once and shows the
  server's answer; runs are a short list with `formatDateTime`, a status badge and the run's link.

## Files

| File | Role |
| --- | --- |
| `src/lib/operations/github-variables.ts` | the one GitHub seam: constants, bounded fetch, error codes, `safeRunUrl` |
| `src/lib/operations/config.ts` | the two variables' shapes and the half-set WARN |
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
- **A 403 with `x-ratelimit-remaining: 0` is UNAVAILABLE**, not FORBIDDEN: the token is fine, GitHub is busy.
- **No storage, no job.** The state lives in GitHub; nothing is cached, so the page always shows the variable's
  current value.
- **DAST seeds.** The page and route are not in `.zap/seeds.txt`: the scan's seeded author is not the operator, so
  both answer 404, and every seed must answer 200.
- **Bundle budget.** The new page's budget was recorded locally; CI's `bundle-budget-measured` artifact is the
  authority and replaces it if it differs.
