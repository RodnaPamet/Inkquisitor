# Workspace isolation (row-level security)

Every workspace's data is isolated twice: by PostgreSQL row-level security,
which the application cannot bypass by accident, and by a `workspaceId`
filter in every repository query (defence in depth, and a clear empty result
when the application is right). This page is the guide to the first layer.

## The model

| Piece | What it is |
|---|---|
| `app_user` | A `NOLOGIN` role. Every workspace transaction runs as it. |
| `runInWorkspaceContext(ctx, fn)` | `src/lib/db/rls-middleware.ts`. Opens a transaction, `SET LOCAL ROLE app_user`, `set_config('app.workspace_id', …, true)`, `app.book_scope` and `app.user_id` (the context's book scope and person, below) and `app.request_id`. Transaction-scoped, so safe under PgBouncer's transaction pooling. |
| `workspace_isolation` | One policy per workspace-scoped table, `USING` and `WITH CHECK` on `"workspaceId" = current_setting('app.workspace_id', true)` (`Workspace` itself on `"id"`). A row is visible, insertable and updatable only in its own workspace's transaction. One policy, not a separate insert sibling: a second permissive policy is OR'd with the first and could open it. |
| `superuser_bypass` | `USING (current_setting('role') != 'app_user')`. Every connection that has not switched role — migrations, and the plain client in sign-in, sign-up and the membership gate — sees every row. |
| `FORCE ROW LEVEL SECURITY` | The table owner is bound by the policies too, so the bypass is the policy above and nothing implicit. A superuser skips RLS whatever FORCE says, which is why the context switches ROLE. |
| `runWithoutRls({ reason }, fn)` | The explicit, logged bypass, for code that runs before a workspace is known. The reason is a closed union (`RlsBypassReason`); adding one is a review decision. |
| `bindWorkspaceInTransaction(tx, ctx)` | Switches a transaction the caller already holds into a workspace. Only sign-up uses it: it creates the user and the workspace as the owning role, then writes the membership and the audit rows as `app_user`, in one transaction. |
| RLS tripwire | A Prisma extension that logs (never blocks) a query on a workspace-scoped model made outside both a context and the bypass. |

`app_user` holds no grant on `Account`, `UserSession` or `VerificationToken`:
those are read only on the plain client. Nor on `JobCursor` (Phase 4.H-b): a
job name and the last workspace id a multi-workspace discovery served, read and
written only through that discovery's bypass (`fact-layer-discovery`,
`fact-backfill-discovery`); it holds no workspace's data. On `User` it holds SELECT on `id`,
`name` and `email` only (what a member list shows) and no write: the
`passwordHash` column (kept from before sign-in was social only; nothing reads
it) or a session version is never readable from a workspace transaction. `AuditLog` is append-only for every
role (a trigger refuses `UPDATE`, `DELETE` and `TRUNCATE`; `app_user` has no
`UPDATE`/`DELETE` grant either).

The bible's tables (Phase 1.1: `Book`, `BibleElement`, `BibleField`,
`BibleRelation`, `BibleEntryVersion`) are workspace-scoped like the rest, and
carry the workspace in every foreign key: a child references its parent by
`(workspaceId, id)`, and a relation's two ends by `(bookId, id)`, so the
database refuses an element under another workspace's book and a relation
between two books, whoever writes. `BibleEntryVersion` is append-only like the
audit trail (`app_user` has no `UPDATE`, `DELETE` or `TRUNCATE`; a trigger
refuses them for every role), except the deletion its book's cascade makes and
the clearing of `authorId` when that person is deleted.

The vector store's table (subphase 2.0: `VectorEmbedding`) carries the same
set. Its book scope is the composite `(workspaceId, bookId)`, so a vector
cannot be filed under another workspace's book, and its seam
(`src/app-layer/repositories/vector.repository.ts`) adds one check of its
own: the pgvector backend refuses a transaction that is not `app_user` bound
to the workspace the call names (`NOT_IN_WORKSPACE_CONTEXT`), so it never
runs on the plain client, where the policies would not apply.

The question engine's tables (Phase 2.2: `InterviewSession`,
`InterviewRound`, `Question`, `Answer`) carry the same set and the workspace in
every foreign key: a session's book by `(workspaceId, bookId)`, a question's
session by `(workspaceId, bookId, sessionId)` and its element by
`(bookId, elementId)`, an answer's question by `(workspaceId, sessionId,
questionId)`. `Answer` is append-only like the version table (`app_user` has
no `UPDATE`, `DELETE` or `TRUNCATE`; a trigger refuses them for every role),
except the deletion its question's cascade makes and the clearing of
`answeredById` when that person is deleted. `Question` is the vector store's
first source table: its vectors are deleted with it, and the store refuses a
vector for a question that does not exist (`vector_embedding_require_source`).

With no workspace bound, `app_user` sees nothing: the policy compares with
`NULL` and fails closed.

## Book scope (issue #111)

Row-level security isolates workspaces; a collaborator (Phase 7.3, D46) is
also held to the books its membership was granted. The application asks that
at its seams (`getWorkspaceCtx`, `requireBook` and its siblings,
`src/app-layer/policies/book-scope.policy.ts`). Every workspace context also
STATES its book scope, and every workspace transaction binds it, so the
database can hold the scope too: the policies that read the settings are the
second of two deploys (below).

### The type: a scope every context must state

`WorkspaceRequestContext.bookScope` (and the `WorkspaceScope` that
`runInWorkspaceContext` takes) is a REQUIRED `BookScope`
(`src/lib/db/book-scope.ts`), so a context built without one fails `tsc`:

| `BookScope` | Built by | `app.book_scope` |
|---|---|---|
| `{ kind: 'ALL_BOOKS', reason: 'FULL_MEMBER' }` | `fullMemberBookScope(membership)`, called ONLY by `src/app-layer/member-context.ts`, which throws for a collaborator membership; the membership is the DATABASE row (`membershipBookScope`) | `*` |
| `{ kind: 'ALL_BOOKS', reason: 'JOB' }` | `jobScope(workspaceId)` (`rls-middleware.ts`): a job acting for the workspace, never for a person | `*` |
| `{ kind: 'ALL_BOOKS', reason: 'WORKSPACE_PROVISIONING' }` | `bindWorkspaceInTransaction` (sign-up) | `*` |
| `{ kind: 'ALL_BOOKS', reason: 'WORKSPACE_RESTORE' }` | the workspace restore (`workspace-deletion.ts`) | `*` |
| `{ kind: 'BOOKS', ids }` | `booksScope(ids)`: a collaborator's grants (`membershipBookScope`), a share link's one book, an invitation's books at redemption | the ids, comma-joined; `''` for none |

`tests/guards/book-scope-construction.test.ts` holds the constructors to
those files (the `'ALL_BOOKS'` literal appears only in `book-scope.ts`, and no
context is cast into shape). `bookScopeSetting` checks the value again at run
time, BEFORE a transaction opens: a missing scope, an unknown kind or reason, a
`JOB` scope that names a user, and any id that is not a book id's shape
(`BOOK_ID_SHAPE`: no comma, no `*`, no space) are refused (`BookScopeError`),
never bound as something wider.

### The settings

`runInWorkspaceContext` binds, transaction-local, beside `app.workspace_id`:

- `app.book_scope`: what the context claims, `*` for every book, the ids
  comma-joined, `''` for none;
- `app.user_id`: the person the context acts for, `''` for none (a job, a
  share link, an invitation's redemption, which binds no person because the
  membership does not exist yet).

It also sets `jit` off for the transaction: the policies of deploy 2 add
subqueries whose estimated cost the planner multiplies by a scan's rows, and
past `jit_above_cost` PostgreSQL spends seconds compiling a statement that
runs in milliseconds. These are short statements JIT never speeds up.

`tests/integration/book-scope-binding.test.ts` holds what each kind of
context binds and every refusal above.

### Shipped in two deploys

The policies (`book_scope`, one RESTRICTIVE policy per book-scoped table,
over a scope the database computes from the claim and the acting person's
membership, so a `*` that arrives for a collaborator is narrowed to its
grants) make an unset `app.book_scope` see no book row, and the release before
#111 never sets it. Because an apply runs `prisma migrate deploy` before the
new containers start, this release binds the settings and adds no policy
(deploy 1); the migration `20261219120000_book_scope_backstop` adds them in
deploy 2, once deploy 1 is serving. Until then the application's checks are
the only layer. Rolling back past deploy 1 needs the policies dropped first,
by a forward migration in a NEW release that is applied and serving before
the rollback (a rollback runs no migration; `docs/deployment.md`, "Releasing").

## Vectors are derivatives of encrypted text (Phase 4.H-a)

Every vector in `VectorEmbedding` is computed from author text whose only
stored copy is an ENCRYPTED column of its source row: a question's text
(`Question`), an answer's (`Answer`), a source passage (`SourceChunk`), an
element's name and summary (`BibleElement`) and a fact's statement
(`StoryFact`). The vector table holds no text, only the vector, a keyed
content hash (`vectorContentHash`, under the workspace's subkey) and the key
naming the source row. A vector is therefore treated as a derivative of that
encrypted column, with its privacy and its lifetime:

- it is computed inside the deployment (the 2.0 embedding provider; no
  external embedding service exists, `docs/sub-processors.md`), never sent
  anywhere, never logged, and searched only through the vector seam inside a
  workspace transaction (`app_user`, RLS in force) with the book's allowed set
  inside the query (`within`, 4.1);
- it lives exactly as long as its source row: each source table's migration
  attaches `vector_embedding_delete_with_source('<Model>')`, so the row's
  deletion — by its usecase or by any cascade above it (an element, a source,
  a session, a book's purge, a workspace) — deletes its vectors in the same
  transaction, and `vector_embedding_require_source` refuses a vector for a row
  that is gone or being deleted. `tests/integration/embedding-deletion.test.ts`
  proves it for every model a migration attaches the trigger to (read from the
  migrations, so a new vector source model fails there until it is covered);
- an encrypted-at-rest column's re-encryption (a data-key rotation) does not
  touch its vectors: they are not ciphertext, and they carry nothing a key
  could unlock. Changing the text re-embeds it (the fact layer's
  `EmbeddingTask`, the interview's question and answer embedding).

Retrieval isolation — a book's context never holds another book's or another
workspace's text, at the query level and under RLS — is proved surface by
surface (the retriever, the stress test, the gap hunt, the question engine's
generators) in `tests/integration/retrieval-isolation.test.ts`.


## Adding a workspace-scoped model

1. Give the model a `workspaceId String` and an `@@index` that leads with it,
   in a domain file under `prisma/schema/`.
2. Create the migration with `npm run db:migrate`, then append to it, for the
   new table:
   ```sql
   ALTER TABLE "Chapter" ENABLE ROW LEVEL SECURITY;
   ALTER TABLE "Chapter" FORCE ROW LEVEL SECURITY;
   CREATE POLICY workspace_isolation ON "Chapter"
       USING ("workspaceId" = current_setting('app.workspace_id', true)::text)
       WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);
   CREATE POLICY superuser_bypass ON "Chapter"
       USING (current_setting('role') != 'app_user');
   ```
3. Reach it only through `runInWorkspaceContext` from a usecase, and filter
   by `workspaceId` in the repository as well.

`tests/guards/rls-migration-coverage.test.ts` (no database) and
`tests/integration/rls-coverage.test.ts` (the live catalogue) both fail until
the table has all four statements, EXACTLY as above: the guard compares the
whole statements, and the live test compares `pg_policies` (qual, with_check,
permissive, roles, cmd) with PostgreSQL's normalised form, then proves, per
table, that `app_user` bound to one workspace sees its own rows, none of
another's, and cannot insert one of another's. A predicate that merely
mentions `app.workspace_id` (`!=`, `IS NOT NULL`) fails both; their negative
controls prove it. A model WITHOUT a `workspaceId` fails them
too unless it is listed, with a reason, in `GLOBAL_MODELS`
(`src/lib/db/rls-tripwire.ts`): a table cannot dodge isolation by leaving the
column out.

## Proof

`tests/integration/workspace-isolation.test.ts` drives two workspaces through
the app role: reading, updating and deleting the other's rows, inserting with
the other's `workspaceId`, and moving an own row into the other workspace are
all refused by the database, with queries that carry no `workspaceId` filter
of their own.

## Triggers that hold a rule RLS cannot

Row-level security decides which rows a role may touch, not what a workspace
must keep. One rule needs the database's own backstop, beside the usecase:

- **`workspace_membership_last_owner_guard`** (Phase 0.H) refuses, with
  SQLSTATE P0001, any UPDATE or DELETE on `WorkspaceMembership` that would
  leave a workspace with no OWNER, for every role. It takes the usecase's
  advisory lock key (`hashtext('workspace-owner:' || workspaceId)`) before it
  counts, so two concurrent demotions serialise; its function must stay
  VOLATILE, or the count reads a snapshot from before the lock. A workspace's
  own deletion cascades past it. Under `app_user` the count is complete: the
  caller can only touch memberships of the workspace its context names, and
  sees every other membership of that workspace.
  `tests/integration/last-owner-guard.test.ts` holds it.
