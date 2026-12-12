# 2026-12-12 — A database backstop for a collaborator's book scope (issue #111)

## Design

Phase 7.3 (D46) holds a collaborator to the books its membership was granted, in the application only:
`getWorkspaceCtx` answers 404 for a route naming another book, and `requireBook` and its siblings ask again. Row-level
security isolated workspaces, not books, so a usecase that read a book-keyed row by id without going through those
helpers reached an ungranted book of the same workspace. The 7.3 review found it; this change puts the scope in the
database as well.

```
ctx.bookScope ──► runInWorkspaceContext ──► SET LOCAL ROLE app_user
   null / absent        set_config('app.workspace_id', …)
   [id, …]              set_config('app.book_scope', '*' | 'id1,id2' | '', true)
   []                                │
                                     ▼
          workspace_isolation  OR  superuser_bypass      (PERMISSIVE: which workspace)
                          AND
                      book_scope                          (RESTRICTIVE: which books)
```

`book_scope` is one policy per book-scoped table, `AS RESTRICTIVE` so PostgreSQL ANDs it with the permissive pair and
it can only narrow. Three kinds of table, derived from the schema by `tests/helpers/book-scope.ts`:

- `Book`, on its own id;
- every scoped table with a `bookId` (65 of them): in scope, or NULL (a row of no book);
- every scoped table with no `bookId` reached through a REQUIRED parent (14: fields, relation fields, map snapshots,
  citations, weak points, compactions, rounds, answers, prose findings, research citations and proposal findings,
  sources, chunks, fact provenance): the parent row is visible, which the parent's own `book_scope` decides.

## Cost

Measured at the roadmap's load sizes (`npm run test:load`: 2,000 elements, 20,000 versions, a 150,000-word manuscript,
10,000 facts), each configuration on a fresh database, interleaved, twice, on a shared and noisy host. p95 in ms; the
owner runs are a full member's context, the scoped runs the same reads with `bookScope` naming the test's books (a
collaborator granted them):

| page | no policy | policy, full member | policy, collaborator | bound |
|---|---|---|---|---|
| book page | 51 / 62 | 53 / 70 | 88 / 78 | 300 |
| element page | 18 / 21 | 17 / 31 | 17 / 14 | 300 |
| continuity page | 174 / 162 | 186 / 190 | 190 / 220 | 300 |
| readiness page | 121 / 145 | 99 / 112 | 111 / 122 | 300 |
| word search (common) | 512 / 570 | 524 / 580 | 607 / 533 | 1,000 |

For a full member the difference is inside the run-to-run noise; for a collaborator the book page and the continuity
page cost a few tens of milliseconds more, well inside the bound. Per row (`count(*)` over a workspace, median of 15):
a full member pays nothing measurable (11,000 facts 3.3 → 4.0 ms, 20,000 versions 2.9 → 3.1 ms); a collaborator pays
the scope check (5.5 and 4.6 ms) and, on a child table, the parent probe (14,414 fields 3.8 → 24 ms, every field's
element visible — the worst case). The statement counts the load tests pin did not move.

## Files

| File | Role |
|---|---|
| `prisma/migrations/20261219120000_book_scope_backstop/migration.sql` | The 80 policies. |
| `src/lib/db/rls-middleware.ts` | `bookScopeSetting`, `ALL_BOOKS_SCOPE`; `runInWorkspaceContext` binds `app.book_scope`, `bindWorkspaceInTransaction` binds `*`. |
| `tests/helpers/book-scope.ts` | The population from the schema, the expected statement and the expected `pg_policies` text. |
| `tests/helpers/prisma-schema-models.ts` | A relation records `references` and whether it is optional. |
| `tests/helpers/rls-coverage.ts` | `book_scope` in the exact live comparison. |
| `tests/guards/rls-migration-coverage.test.ts` | The exact statement per book-scoped table, refused anywhere else; the derivation's own test. |
| `tests/integration/rls-coverage.test.ts` | Per table: scoped to the book sees all of its rows; scoped to another book, to none, or unbound sees none and cannot insert one. Negative controls: missing, PERMISSIVE, vacuous, no bypass term, a child without its own. |
| `tests/integration/book-scope-rls.test.ts` | A real collaborator context with a forgotten check (repositories by id, the transaction client, raw SQL), a full member, a job, a share link, the series library, the setting. |
| `docs/rls-workspace-isolation.md` | "Book scope". |

## Decisions

- **The setting comes from the context, not from the database.** A policy could have looked up the caller's grants
  itself (`app.user_id` and a subquery on `MembershipBookGrant`), independent of what the application hands it. It
  was not: a job acting for the workspace carries a requester's user id without acting as that person, a share link
  has no user at all, and a per-row grant lookup costs more than a setting. The context is built in one place
  (`memberContext`), and the same context is what `requireBook` asks, so the two layers agree by construction. The
  residual is a caller that copies a collaborator's context into a new object without `bookScope`: that object is
  every book. Every such object today is a job's or the audit writer's, which act for the workspace.
- **Unset fails closed; every book is said out loud.** `'*'` is the value for a full member and a job; an unbound
  setting matches no book row, so a path that switches to `app_user` some other way (a test, a future helper) sees
  nothing of a book rather than everything. `bindWorkspaceInTransaction` (sign-up) binds `'*'`.
- **A comma-joined list, never an array cast.** `'*'::text[]` raises, and the planner may evaluate a stable
  expression while estimating, so a cast could error even where the `'*'` term would have decided first.
  `string_to_array` never raises. An id that is not a book id's shape is refused before anything is bound.
- **The bypass term lives inside the restrictive policy.** A restrictive policy binds every role RLS binds, the owning
  role included under FORCE, so without `role != 'app_user'` the sign-in, the discoveries and the purges would have
  seen no book row.
- **NULL passes.** A row with no book is the workspace's: the series library and its facts and vectors (a co-author
  reads it, `series.view`), a workspace-wide model call, an onboarding row before a book. The application's
  permissions govern those, as they did.
- **Children are covered through their parent, not left out.** The first version scoped only the tables with a
  `bookId`, and the API authorization suite answered it: a co-author asking for an ungranted book's source got a 500,
  because the `Source` row stayed visible while its library vanished and Prisma's required relation came back null.
  A child policy that asks for its parent keeps the two consistent, and the parent's policy decides. `EmbeddingTask`
  has no parent (ids and a generation, no text) and stays workspace-level.
- **For a full member the first term decides.** `'*'` is the first disjunct, and PostgreSQL evaluates an OR left to
  right, stopping at the first true: a full member's row costs one comparison, and a child's parent subquery never
  runs (its hashed SubPlan reads "never executed").
- **The setting is read through InitPlans.** `(SELECT current_setting(…))` and `((SELECT string_to_array(…))::text[])`
  are planned once per statement; the per-row form re-read and re-split the setting on every row. Measured on the
  load database (median of 15, `count(*)` over the workspace): 11,000 facts read by a collaborator 5.9 ms → 2.9 ms,
  by a full member 2.4 → 2.0 ms, against 1.6 ms with no policy at all. The cast is not decoration: `= ANY ((SELECT
  …))` without it is the subquery form of ANY and does not parse as an array.
- **No new bypass reason.** Every owning-role path already passes the policy by its role term.
- **The live per-table proof reads rows by `ctid`, never through a join**, because several book tables have no `id`
  (a grant, a link, a choice) and a join through the parent would apply the parent's policy and hide a child table
  whose own policy is missing.
