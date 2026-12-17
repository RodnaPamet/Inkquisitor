# 2026-12-12 — A database backstop for a collaborator's book scope (issue #111)

## Design

Phase 7.3 (D46) holds a collaborator to the books its membership was granted, in the application only:
`getWorkspaceCtx` answers 404 for a route naming another book, and `requireBook` and its siblings ask again. Row-level
security isolated workspaces, not books, so a usecase that read a book-keyed row by id without going through those
helpers reached an ungranted book of the same workspace. The 7.3 review found it; this change puts the scope in the
type system and in the database, and both FAIL CLOSED.

The first version (9075133) bound `app.book_scope` from an optional `ctx.bookScope`, `'*'` when absent, and the
policies took the setting on trust: a collaborator's context spread into a new object without its scope, or a job
built for one by hand, read every book. The owner asked (2026-12-12) for the scope to fail closed in two layers, and
an independent review of 9075133 found two blocking defects; all of it is folded in here.

```
membership row (DB) ──► memberContext ──► ctx.bookScope : BookScope (REQUIRED)
                                              ALL_BOOKS { reason: FULL_MEMBER | JOB | WORKSPACE_PROVISIONING | WORKSPACE_RESTORE }
                                              BOOKS     { ids }
                                    │
                runInWorkspaceContext: bookScopeSetting (refuses a malformed scope or id; no transaction opens)
                                    │
             SET LOCAL ROLE app_user; app.workspace_id, app.book_scope ('*' | 'id1,id2' | ''), app.user_id ('' = none)
                                    │
   workspace_isolation OR superuser_bypass   AND   book_scope (RESTRICTIVE) over app_book_scope():
                                                     no person / full member → the claim
                                                     collaborator           → its grants ∩ the claim
                                                     a stranger             → no book
```

**Layer 1, the type.** `WorkspaceRequestContext.bookScope` and `WorkspaceScope.bookScope` are a required
discriminated `BookScope` (`src/lib/db/book-scope.ts`), so a context built without one fails `tsc`. Every-book is
constructed in exactly four places — `memberContext` (via `membershipBookScope`, which calls `fullMemberBookScope`
only for a membership row with no `collaboratorKind`, and that function throws for one), `jobScope`,
`bindWorkspaceInTransaction` (sign-up) and the workspace restore — and `tests/guards/book-scope-construction.test.ts`
holds them there. Every dispatcher's `{ workspaceId, requestId }` became `jobScope(workspaceId)`; the two jobs that
acted as a borrowed OWNER or EDITOR (the continuity check's actor, the bible-facts backfill) now build that member's
context through `memberContext`; the lifecycle email reads the reminder's element name under the member's own
`memberScope`; the invitation's redemption binds no person and exactly the invitation's books (the membership it
writes does not exist yet). `bookScopeSetting` checks the value again at run time, so a scope assembled around the
constructors (a cast, a JSON body) is refused before a transaction opens.

**Layer 2, the database.** `app_book_scope()` is the EFFECTIVE scope: the claim narrowed by the acting person's
membership of the bound workspace, read from `app.user_id`. A `'*'` arriving for a collaborator is narrowed to its
`MembershipBookGrant` rows; a person who is no member reaches nothing; only a no-person `'*'` (a job) is taken as
claimed. The claim's list is exact: `'*'` means every book only as the whole setting, every `'*'` and empty entry is
removed from a list, and a row passes by exact element equality (`ARRAY[book, '*'] && scope`), never a prefix,
pattern or substring. The function is read through a scalar subquery, an InitPlan, once per statement.

`book_scope` is one RESTRICTIVE policy per book-scoped table, four kinds derived from the schema by
`tests/helpers/book-scope.ts`: `Book`; every table with a `bookId` (NULL passes, except where guards apply); every
table reached through a REQUIRED parent (the parent row must be visible); and `MembershipBookGrant`, which cannot read
`app_book_scope()` without recursing, so it is held by the membership (readable by its own person or a no-person /
full-member context within its claim; writable only by the latter).

**Two deploys.** The policies make an unset `app.book_scope` see no book row, and the release before this never sets
it; an apply runs `prisma migrate deploy` before the new containers start. So deploy 1 (`wip/book-scope-rls`) is the
code and its tests, binding the settings, with no migration; deploy 2 (`wip/book-scope-rls-policies`, cut from it) is
the migration `20261219120000_book_scope_backstop` and the tests that need it, shipped once deploy 1 is serving. A
rollback past deploy 1 needs the policies dropped first, by a forward migration in a NEW release applied before the
rollback, since a rollback runs no migration (`docs/deployment.md`, "Releasing").

## The security review's fixes (deploy 1)

- **A no-person every-book scope has a closed population (SF2).** `jobScope()` binds `'*'` with no person, which the
  database trusts. Its callers are listed by file AND by the job function each call sits in
  (`tests/guards/book-scope-construction.test.ts`), and no module reachable from `src/app/**` other than the job's own
  file names one of those functions (two job modules, `stress-tests.ts` and `bible-facts.ts`, share a file with
  request-side code, so the rule is on the function, not the module). `bookScopeSetting` refuses `FULL_MEMBER` and
  `WORKSPACE_RESTORE` bound with no user: only `JOB` and sign-up's `WORKSPACE_PROVISIONING` bind no person.
- **A job acting for a requester asks the requester's book scope at its claim (SF3).** The export build, research run,
  source ingestion, stress test and bible fact extraction each built the requester's `memberContext` and claimed the
  row in it. A co-author whose grant had moved off the book could not see the row there: on deploy 1 the build failed
  INTERNAL_ERROR, and on deploy 2 the claim's UPDATE is hidden and the row stays QUEUED, re-queued until its attempts
  are spent. Each now asks `scopeReachesBook(ctx.bookScope, row.bookId)` in the look-up transaction, run under the
  job's scope, and refuses with its existing code (REQUESTER_NOT_PERMITTED, AUTHOR_NOT_PERMITTED, NO_ACTOR), recorded
  under the job's scope. The nightly actor (`actorFor`) and the fact backfill's fallback skip collaborator memberships:
  they act for the workspace, on any of its books. `tests/integration/job-requester-book-scope.test.ts` holds all five.
- **Scoped aggregates under-count** for a collaborator's context (`purposeSpendSince`, `nightlyShareSpent`, as
  `bookWritability`'s count); the comments say so beside them. Their callers act as full members.

## The security review's fixes (deploy 2)

- **The rows the scope is computed from are held too (SF1).** `app_book_scope_actor()` trusted the acting person's
  `WorkspaceMembership` row, and app_user may write that table: as a CO_AUTHOR claiming `'*'`,
  `UPDATE "WorkspaceMembership" SET "collaboratorKind" = NULL, role = 'OWNER'` on its own row succeeded and the next
  statement read every book; the same for a membership inserted for an accomplice, and for a `WorkspaceInvite` naming
  ungranted books (a redemption binds no person and grants what the invitation names). Both tables now carry
  RESTRICTIVE `book_scope_insert` / `_update` / `_delete` policies admitting a write only while the actor is `NONE` or
  `MEMBER`, read as the statement began. `book-scope-rls.test.ts` runs each attack raw as app_user and drives the
  owner's flows through the usecases.
- **The functions pin `search_path` (nit, and a real hole).** A SQL function's body is resolved under the caller's
  search path, where `pg_temp` comes first unless placed, and app_user may create temporary tables by default: a
  temporary `"WorkspaceMembership"` could stand in for the real one. The three functions name every relation and
  function by schema and `SET search_path = pg_catalog, public, pg_temp`; the migration guard holds both, and a live
  test shadows the two tables and is still narrowed. A function with a `SET` clause is never inlined; each policy reads
  it through a scalar subquery once per statement, so that costs nothing measurable.
- **A child table's policy is an EXISTS per row.** A full count of 14,414 `BibleField` rows took 4.3 ms (median) for a
  full member and 24.3 ms for a collaborator (whose scope is not `'*'`, so each row asks its element). Pages read a
  child by its parent's id, a few rows each; the collaborator columns below include the element page, which reads
  every field of one element.

## Cost

Measured at the roadmap's load sizes (`npm run test:load`'s sizes: 2,000 elements, 20,000 versions, a 150,000-word
manuscript, 10,000 facts), as a full member (the load tests' OWNER) and as a CO_AUTHOR made through the product's own
invitation and redemption and granted the tests' books, so every read takes the collaborator's path (its membership
and grants looked up once per statement). Each run on a FRESH database, interleaved, twice; the no-policy runs are the
same code against a database whose `book_scope` policies and functions were dropped. p95 in ms, run 1 / run 2, host
load about 1 on 4 cores:

| page | no policy, member | policies, member | no policy, collaborator | policies, collaborator | bound |
|---|---|---|---|---|---|
| book page | 62 / 50 | 59 / 62 | 55 / 69 | 82 / 87 | 300 |
| element page | 14 / 14 | 20 / 25 | 17 / 18 | 21 / 24 | 300 |
| Continuity page | 159 / 188 | 200 / 219 | 191 / 193 | 220 / 230 | 300 |
| Readiness page | 117 / 148 | 141 / 126 | 108 / 117 | 205 / 215 | 300 |
| word search (common) | 533 / 511 | 534 / 555 | 520 / 543 | 538 / 545 | 1,000 |
| word search (scenes) | 653 / 1,980 (one outlier) | 630 / 658 | 670 / 717 | 664 / 692 | 1,000 |

The statement counts the load tests pin did not move (Continuity 36 at 1,000 and 10,000 facts, Readiness 35 at 4 and
60 scenes, member and collaborator). A full member pays a few milliseconds a page; a collaborator pays the grant lookup
and, on a child table, the parent probe per row: about 25 ms on the book page and 70 ms on the Readiness page, inside
every bound.

Two things the measurement found on the way, recorded because both would have shipped:

- **The first fix of the book-library leak guarded all eleven of `StoryFact`'s links.** Planning a statement on
  `StoryFact` or a child then took about 10 ms (each guard is a subquery the planner expands with its target's own
  policy), and the Continuity page makes 36: +55 ms for a full member. Worse, a member's scan of 11,000 facts was
  estimated past `jit_above_cost` and spent 2.3 s compiling (14 ms with JIT off). The guard is now the source alone,
  and JIT is off in a workspace transaction (Decisions).
- **A slow word search that is not this change's.** On a database reused across many load runs, word search took about
  4 s with the policies in place. The cause is the relation-field sizing read in `book-search.ts`: with statistics
  taken before the book exists (the load test's deliberate worst case) the planner joins `BibleElement` by workspace
  and filters the relation's element per row (6,000,000 rows removed). The same plan and time come back as the
  superuser with row-level security off entirely, so it is a statistics-dependent plan of the existing query, worth an
  issue of its own (a `LATERAL … OFFSET 0` probe, as the board's read has); the fresh-database runs above do not meet it.

## Files

| File | Role |
|---|---|
| `src/lib/db/book-scope.ts` | `BookScope`, its constructors, `bookScopeSetting` (the run-time check), `BookScopeError`. |
| `src/lib/db/rls-middleware.ts` | `WorkspaceScope.bookScope` required; `jobScope`; binds `app.book_scope` and `app.user_id`. |
| `src/app-layer/types.ts`, `member-context.ts` | The required field; `membershipBookScope`, `memberScope`, `memberContext` from the membership row. |
| `src/app-layer/usecases/*` | Every job scope through `jobScope`; the borrowed-member jobs through `memberContext`; the lifecycle email, the redemption, the restore, the share link, the audit writer. |
| `src/app-layer/usecases/book-writability.ts` | The Pro-only assumption behind its plan-wide counts, beside the code. |
| `tests/guards/book-scope-construction.test.ts` | Every-book built only where it may be. |
| `tests/integration/book-scope-binding.test.ts` | Deploy 1: what each context states and binds, and every refusal before a transaction opens. |
| `tests/unit/billing/plans.test.ts` | A plan with collaborators has no book limit. |
| `prisma/migrations/20261219120000_book_scope_backstop/migration.sql` | Deploy 2: the three functions and 80 policies. |
| `tests/helpers/book-scope.ts`, `prisma-schema-models.ts`, `rls-coverage.ts` | Deploy 2: the population, guards and exact statements from the schema. |
| `tests/guards/rls-migration-coverage.test.ts`, `tests/integration/rls-coverage.test.ts`, `book-scope-rls.test.ts` | Deploy 2: the exact policies, the per-table proof, the forgotten-check and forged-scope suites. |

## Decisions

- **The claim comes from the context, the verdict from the database.** The context still says which books it means
  (a share link its one book, a redemption the invitation's), because a job and a share link have no person whose
  grants the database could read. But a person's claim is checked against that person's membership, so the
  application can no longer widen a collaborator by forgetting or forging its scope. The cost is one probe of the
  membership's `(workspaceId, userId)` key per statement, and of its grants for a collaborator.
- **A job's every-book claim is the residual.** With no person bound, the database cannot tell a real job from a
  context that forgot its person; `jobScope` refuses a user id, and the construction guard holds who may build one.
- **Unset fails closed, and so does every malformed value.** A missing scope, an unknown kind or reason, a job scope
  with a person, an id with a comma or `*`: refused before a transaction opens. In SQL, `x,*`, `*,x`, ` *`, `**` and a
  prefix of an id reach nothing.
- **`StoryFact` guards its NULL rows.** Its CHECK forces `bookId` NULL on every source fact, a book library's
  included, so "NULL passes" leaked one book's source facts to another book's collaborator (the review's second
  defect). Its NULL-book row now passes only while its SOURCE is visible. Every nullable-`bookId` table that links to
  another book-scoped table is classified (`NULL_BOOK_PLACED_BY` or `NULL_BOOK_MEANS_NO_BOOK`), and
  `unclassifiedBookLinks` fails the guard for a new model that links to a book and is not book-scoped.
- **One guard, not one per link.** The first fix guarded all eleven of `StoryFact`'s links. Each guard is a subquery
  the planner expands with its target's policy into every statement on `StoryFact` and its children: about 10 ms of
  planning per statement (the Continuity page makes 36), and a member's scan of 11,000 facts estimated past
  `jit_above_cost`, spending 2.3 s compiling. Only the source places a NULL-book fact (the CHECK), so only the source
  is asked; a series fact naming another book's element stays the series library's, as it was.
- **JIT is off in a workspace transaction** (`set_config('jit', 'off', true)` beside the scope). A restrictive policy
  with subqueries multiplies a scan's estimated cost by its row count, and the planner counts every arm of an OR, the
  ones a full member's first term short-circuits included; past `jit_above_cost` (100,000 by default) PostgreSQL
  compiles the expression, which on these predicates takes seconds for a scan that runs in milliseconds. These are
  short OLTP statements that JIT never speeds up.
- **Rows whose book was deleted and their key SET NULL pass for everyone** (`AiCallLog`, `OnboardingState`): ids,
  numbers and codes, no author text. Accepted and documented rather than guarded.
- **The grant table is held by the membership, not the scope.** Its policy cannot call `app_book_scope()` (the
  function reads it), and a collaborator must never write a grant: USING and WITH CHECK differ there, and only there.
- **The plan-wide book counts are left in the caller's scope**, with the reason beside the code: collaborators exist
  only on plans with no book limit (`plans.test.ts` holds it), so the counts a collaborator's scope would narrow are
  never read for one.
- **Two deploys, not one migration with a permissive fallback.** A policy that read an unset setting as every book
  would have let the release before it serve, and would have been fail-open for ever after.
- **The setting is read through InitPlans**, `(SELECT app_book_scope())`; a per-row call would re-read the membership
  per row. The child policies keep `'*' = ANY (…)` first, so a full member's child row never runs its parent probe.
- **The live per-table proof reads rows by `ctid`**, never through a join, because several book tables have no `id`
  and a join through the parent would hide a child table whose own policy is missing.
