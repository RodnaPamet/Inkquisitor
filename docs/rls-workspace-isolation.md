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
| `book_scope` | One RESTRICTIVE policy on every book-scoped table (issue #111): ANDed with the pair below, it narrows a collaborator's transaction to its granted books, whatever scope the context claims. See "Book scope". |
| `workspace_isolation` | One policy per workspace-scoped table, `USING` and `WITH CHECK` on `"workspaceId" = current_setting('app.workspace_id', true)` (`Workspace` itself on `"id"`). A row is visible, insertable and updatable only in its own workspace's transaction. One policy, not a separate insert sibling: a second permissive policy is OR'd with the first and could open it. |
| `superuser_bypass` | `USING (current_setting('role') != 'app_user')`. Every connection that has not switched role — migrations, and the plain client in sign-in, sign-up and the membership gate — sees every row. |
| `FORCE ROW LEVEL SECURITY` | The table owner is bound by the policies too, so the bypass is the policy above and nothing implicit. A superuser skips RLS whatever FORCE says, which is why the context switches ROLE. |
| `runWithoutRls({ reason }, fn)` | The explicit, logged bypass, for code that runs before a workspace is known. The reason is a closed union (`RlsBypassReason`); adding one is a review decision. |
| `bindWorkspaceInTransaction(tx, ctx)` | Switches a transaction the caller already holds into a workspace. Only sign-up uses it: it creates the user and the workspace as the owning role, then writes the membership and the audit rows as `app_user`, in one transaction. |
| RLS tripwire | A Prisma extension that logs (never blocks) a query on a workspace-scoped model made outside both a context and the bypass. |

`app_user` holds no grant on `Account`, `UserSession` or the retired
`VerificationToken` (empty, out of the client, dropped in the next deploy):
the first two are read only on the plain client. Nor on `JobCursor` (Phase 4.H-b): a
job name and the last workspace id a multi-workspace discovery served, read and
written only through that discovery's bypass (`fact-layer-discovery`,
`fact-backfill-discovery`); it holds no workspace's data. On `User` it holds SELECT on `id`,
`name` and `email` only (what a member list shows) and no write: the
retired `passwordHash` column (emptied and out of the client since #106 item 7,
dropped in the next deploy) or a session version is never readable from a workspace transaction. `AuditLog` is append-only for every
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
`NULL` and fails closed. With no book scope bound, it sees no row of any book
(below), for the same reason.

## Book scope (issue #111)

Row-level security isolates workspaces; a collaborator (Phase 7.3, D46) is
also held to the books its membership was granted. The application asks that
at its seams (`getWorkspaceCtx`, `requireBook` and its siblings,
`src/app-layer/policies/book-scope.policy.ts`); the database asks it too, so
a usecase that reads or writes by id without asking reaches nothing of
another book. Both layers FAIL CLOSED.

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

### The database: a claim it does not take on trust

`runInWorkspaceContext` binds, transaction-local, beside `app.workspace_id`:

- `app.book_scope`: what the context CLAIMS (above). Unset reaches no book.
- `app.user_id`: the person the context acts for, `''` for none (a job, a
  share link, an invitation's redemption, which binds no person because the
  membership does not exist yet).

It also sets `jit` off for the transaction. A restrictive policy's
subqueries multiply a scan's estimated cost by its rows (the planner counts
every arm of an OR, the ones a full member's first term short-circuits
included), and past `jit_above_cost` PostgreSQL spends seconds compiling a
statement that runs in milliseconds. These are short statements JIT never
speeds up.

Three functions in the migration `20261219120000_book_scope_backstop` turn
the claim into the EFFECTIVE scope:

| Function | Answers |
|---|---|
| `app_book_scope_actor()` | `NONE` (no person bound), `MEMBER` (a full member of the bound workspace), `COLLABORATOR`, or `STRANGER` (a person with no membership of it) |
| `app_book_scope_claimed()` | `{'*'}` for exactly the setting `*`; otherwise the comma list with every `*` and empty entry removed |
| `app_book_scope()` | `NONE` / `MEMBER`: the claim. `COLLABORATOR`: its `MembershipBookGrant` books, intersected with the claim. `STRANGER`: no book |

So a `*` that reaches the database for a collaborator (a context spread
without its scope, a forged `ALL_BOOKS`, a job built for a collaborator by
hand) is narrowed to its grants there; a stranger's claim reaches nothing.
A row passes by EXACT element equality, `ARRAY["bookId", '*'] && (SELECT
app_book_scope())`: never a prefix, pattern or substring match, and `x,*`,
`*,x`, ` *` or `**` mean no book. The only claim the database cannot check is a
no-person `*`: it is what a job is, and it is reached only by the job and
provisioning constructors above.

The three functions name every relation and function by schema and pin
`search_path = pg_catalog, public, pg_temp`. A SQL function's body is resolved
when it runs, under the CALLER's search path, where `pg_temp` comes first
unless it is placed: without the pin, a transaction as `app_user` could create
a temporary `"WorkspaceMembership"` saying "full member" and have the scope
read it.

### The policies

`book_scope` is one policy per book-scoped table, `AS RESTRICTIVE`, so
PostgreSQL ANDs it with the permissive `workspace_isolation` OR
`superuser_bypass`: it can only narrow. A restrictive policy binds every role
row-level security binds, the owning role included (FORCE), so it carries the
bypass's own term (`role != 'app_user'`): the owning role's paths (migrations,
sign-in, the discoveries, the purges) are unchanged. USING and WITH CHECK are
one predicate (bar the grant table), so a scoped transaction can neither read,
insert into, update into nor delete from another book. The effective scope is
read through a scalar subquery, which PostgreSQL plans as an InitPlan: once
per statement, not once per row.

The book-scoped tables are derived from the schema
(`tests/helpers/book-scope.ts`), four kinds:

- **`Book`**, on its own id;
- **every scoped table with a `bookId`**: the row passes when its `bookId` is
  in scope, and when it is NULL — a row of no book: a series library, a
  workspace-wide model call, an onboarding row, and a row whose book was
  deleted and its key set NULL (`AiCallLog`, `OnboardingState`; ids, numbers
  and codes, no text, so they pass for every member and collaborator of the
  workspace — accepted). EXCEPT where NULL does not mean "of no book":
  `StoryFact`, whose CHECK `StoryFact_kind_columns` forces `bookId` NULL on
  EVERY source fact, a book library's included. Its NULL-book row passes only
  while its SOURCE row is visible, so a book library's facts follow their
  source's book. Every nullable-`bookId` table that links to another
  book-scoped table is classified in the helper (`NULL_BOOK_PLACED_BY`, the one
  column that places it, or `NULL_BOOK_MEANS_NO_BOOK`, with a reason), and a
  new one fails the guard until it is. One column, not every link: each guard
  is a subquery planned, with its target's own policy, into every statement on
  the table or a child of it (guarding all eleven of `StoryFact`'s links cost
  about 10 ms of planning per statement, and pushed a large scan's estimated
  cost past `jit_above_cost`). A new model with a relation to a book-scoped
  table that is not itself book-scoped fails the guard
  (`unclassifiedBookLinks`);
- **every scoped table reached through a REQUIRED parent** (a field through
  its element, an answer through its question, a chunk through its source
  through its library): the row passes when its parent row is visible
  (`EXISTS (SELECT 1 FROM "<Parent>" p WHERE p."id" = "<T>"."<fk>")`), and the
  parent's own `book_scope` decides that, since a policy's subquery is itself
  under row-level security. Without it the parent vanishes and the child
  stays, which a read that includes the parent turns into a 500 rather than
  the 404 an unknown id gets;
- **`MembershipBookGrant`**, where the effective scope is READ from, so its
  policy cannot ask `app_book_scope()` (it would recurse). A grant is READ by
  the person it belongs to (the scope's own lookup) or by a context that acts
  for no person or a full member, within the books it claims, and WRITTEN only
  by the latter: a collaborator cannot grant itself a book.

Every other scoped table is workspace-level and carries no `book_scope`: a
membership, the audit trail, the ledger's month, the invitations, and
`EmbeddingTask` (a queue of ids with no parent; it carries no text).

```sql
CREATE POLICY book_scope ON "BibleElement" AS RESTRICTIVE
    USING ("bookId" IS NULL OR ARRAY["bookId", '*'::text] && (SELECT app_book_scope()) OR current_setting('role') != 'app_user')
    WITH CHECK (…the same…);
CREATE POLICY book_scope ON "Answer" AS RESTRICTIVE
    USING ('*' = ANY ((SELECT app_book_scope())::text[]) OR current_setting('role') != 'app_user' OR EXISTS (SELECT 1 FROM "Question" p WHERE p."id" = "Answer"."questionId"))
    WITH CHECK (…the same…);
```

Both coverage tests hold every policy exactly (the migration guard as
statements, the live test as `pg_policies` prints it), refuse it on any other
table, and the live test proves, per table, that `app_user` scoped to a book
sees its rows and, scoped to another book, to none, unbound, or claiming `*`
or the book by id as a collaborator without the grant or as a stranger, sees
none and cannot insert one; NULL-book rows of another book's parent are seeded
where a table has guards. Negative controls prove both checkers catch a
missing, a PERMISSIVE, a vacuous and a setting-trusting policy and a child
table without its own. `tests/integration/book-scope-rls.test.ts` drives a real
collaborator context through repositories that take an id, a stripped and a
forged scope, and holds a full member, a job, a share link and the series
library to what they were.

### The rows the scope is computed from

`app_book_scope_actor()` reads the acting person's `WorkspaceMembership`, and
an invitation's redemption (which binds no person) grants the books its
`WorkspaceInvite` names. Both tables carry three more RESTRICTIVE policies,
`book_scope_insert`, `book_scope_update` and `book_scope_delete`, each limited
to its command, admitting a write only while `app_book_scope_actor()` is
`NONE` or `MEMBER`: a collaborator's own transaction cannot promote its
membership to a full OWNER (and then read every book), insert one for an
accomplice, change or remove anybody else's, or write an invitation naming
books it was never granted. Reads are untouched. The standing is read as the
statement began, so a statement cannot pass by changing the row it is judged
by. The owner's flows (inviting, moving a collaborator's books, changing a
role, removing a member, revoking) act as a full member, and a redemption as
no person, and are unchanged; `BOOK_SCOPE_SOURCE_TABLES` in
`tests/helpers/book-scope.ts` names the tables and both coverage tests hold
the policies exactly.

### A count across every book

A bound that is the WORKSPACE's cannot be counted in a collaborator's
transaction: there the book scope hides every book outside its grants. Two
such bounds are counted by `SECURITY DEFINER` functions of one shape: the
exports' in-flight bound (A-59) by `export_workspace_in_flight` (migration
`20261223020100`) and the long-jobs bound (A-67) by `long_jobs_in_flight`
(migration `20261223150000`). Each runs as its owner, the migrating role,
which bypasses row-level security (it refuses to count under an owner that
does not, rather than count fewer), filters by the bound workspace itself,
answers one integer, and refuses a call naming any workspace but the bound
one, or none. Its `search_path` is pinned with `pg_temp` last, `PUBLIC` holds
no `EXECUTE` and `app_user` does. Each is called in the caller's own
transaction, under the workspace's lock: a nested `runWithoutRls` there would
need a second pool connection while every request queued on the lock holds
one. A new workspace-wide bound follows the same shape, one integer for the
bound workspace, never rows. `tests/integration/security-definer-functions.test.ts`
lists every `SECURITY DEFINER` function in the database and holds each to
that shape (the pinned `search_path`, the grants, the refusals); a new one
fails there until it is listed with why it runs as its owner.

### What it does not cover

- `app_user` can call `set_config` itself: the policies are a backstop
  against a FORGOTTEN check, not against SQL an attacker writes.
- A vector row (`VectorEmbedding`) with a NULL `bookId` (a series fact's)
  passes; it carries a reference and a score, no text, and reading its source
  row is scoped.
- A series fact (its source the series library's) that names an element of a
  book the collaborator is not granted stays visible to it, as the series
  library is (`series.view`); the element row itself is not.

### Shipped in two deploys

The policies make an unset `app.book_scope` see no book row, and the release
before #111 never sets it. Because an apply runs `prisma migrate deploy` before
the new containers start, the code that binds the settings (deploy 1) ships
and is serving before the migration that adds the policies (deploy 2). Rolling
back past deploy 1 needs the policies dropped first, by a forward migration in
a NEW release that is applied and serving before the rollback (a rollback runs
no migration; `docs/deployment.md`, "Releasing").

## The evidence room: a second lock (Phase 17.1, D82)

What an author records of a game they study (the `Evidence…` tables: a study, its declarations, its parts, its pieces
of evidence, its claims, their citations, its runs and its key) is kept apart from everything the design side reads.
Each of those tables has the two policies every workspace table has, and a third, RESTRICTIVE one:

```sql
CREATE POLICY evidence_room ON "EvidenceItem" AS RESTRICTIVE
    USING (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user')
    WITH CHECK (current_setting('app.evidence_room', true) = 'open' OR current_setting('role') != 'app_user');
```

`runInEvidenceRoom` (`src/lib/game/evidence/room.ts`) is the only place that sets `app.evidence_room`: it is
`runInWorkspaceContext` with the setting made `open` for that one transaction. So an ordinary workspace transaction
that names one of these tables, by mistake, reads no row and can insert none, in its own workspace as in any other.
The second term is there for the tables' owner: without it a purge that runs as the owning role would see no rows
either. A bound workspace is still needed inside the room; the room widens nothing.

What the lock does not bind is what no policy binds: `runWithoutRls` and the plain client. The main proof is therefore
the import guard, `tests/guards/evidence-room-stays-off-the-design-model-path.test.ts`, which lists every module that
names an evidence table or reaches one and refuses a model module among them; the lock is the backstop. Both coverage
tests hold the policy exactly, on every table whose name starts `Evidence` and on no other, and the live one proves per
table that a transaction with the room shut sees nothing and writes nothing.

The room is a logical wall in the same PostgreSQL, and is called that. Its rows are left out of every copy: the dump
pattern is `EVIDENCE_DUMP_EXCLUDE` (`--exclude-table-data="Evidence"*`, the one spelling pg_dump honours; the two
natural ones match nothing and print no error), and the workspace export, the bible bundle, word search and the
vector store never read them. A new table of the room starts `Evidence`, joins `EVIDENCE_TABLES`, and gets the three
policies in its migration.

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
4. If the model has a `bookId`, or any relation to a book-scoped table, it is
   book-scoped (issue #111): append its `book_scope` policy, exactly as
   `expectedBookScopeStatement` (`tests/helpers/book-scope.ts`) spells it
   (a nullable `bookId` with links is classified in `NULL_BOOK_PLACED_BY` or
   `NULL_BOOK_MEANS_NO_BOOK`; a model with no `bookId` and no required link to
   a book fails the guard until it is book-scoped).

`tests/guards/rls-migration-coverage.test.ts` (no database) and
`tests/integration/rls-coverage.test.ts` (the live catalogue) both fail until
the table has all four statements (five on a book-scoped table), EXACTLY as above: the guard compares the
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
