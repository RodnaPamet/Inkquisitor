/**
 * The book scope's population and its exact policies (issue #111), derived from the Prisma schema — never a hand list.
 *
 * A workspace-scoped table (a `workspaceId`, or `Workspace`) is BOOK-SCOPED, and must carry the RESTRICTIVE
 * `book_scope` policy, when it is one of:
 *
 *   BOOK    `Book` itself, scoped on its own id;
 *   DIRECT  a table with a `bookId` column (NULL — a series library, a workspace-wide model call, an onboarding
 *           row, a row whose book was deleted and its key SET NULL — passes: no book holds it), EXCEPT where
 *           `NULL_BOOK_PLACED_BY` names the row that places a NULL-book row in a book (`StoryFact`, whose book
 *           library facts all carry `bookId` NULL: its source), where it passes only while that row is visible;
 *   GRANT   `MembershipBookGrant`, the table the effective scope is READ from, held by the membership instead;
 *   PARENT  a table with no `bookId` whose rows belong to a book through a REQUIRED relation to a book-scoped table
 *           (a field through its element, an answer through its question, a chunk through its source through its
 *           library): its policy asks that the parent row is visible, and the parent's own `book_scope` decides that.
 *           The parent is the first such relation in field order, joined on the column that references its `id`.
 *
 * Every other workspace-scoped table is workspace-level (a membership, the audit trail, the ledger's month, a queue of
 * ids such as `EmbeddingTask`) and carries no `book_scope`. Both coverage tests read this module: the migration guard
 * (tests/guards/rls-migration-coverage.test.ts) and the live catalogue (tests/integration/rls-coverage.test.ts).
 */
import { parseSchemaModels, type SchemaModel } from './prisma-schema-models';

export type BookScopeKind = 'BOOK' | 'DIRECT' | 'PARENT' | 'GRANT';

/**
 * The table the scope itself is read from. It carries a `bookId`, but its policy cannot ask `app_book_scope()` (which
 * reads it: the policy would recurse), so it is held by the membership instead: a person reads their own grants, and
 * every grant only a context that acts for no person or for a full member, within the books it claims.
 */
export const GRANT_TABLE_MODEL = 'MembershipBookGrant';

export interface BookScopedTable {
    model: string;
    table: string;
    kind: BookScopeKind;
    /** PARENT only: the parent's table and this table's column that references the parent's `id`. */
    parentTable?: string;
    parentColumn?: string;
    /**
     * DIRECT with a NULLABLE `bookId` whose NULL does not mean "of no book" (`NULL_BOOK_PLACED_BY`): the book-scoped
     * row that places a NULL-book row in a book. Such a row passes only while that row is visible — a book library's
     * source fact carries `bookId` NULL (CHECK `StoryFact_kind_columns`) and its book only through its source, so a
     * NULL alone must never pass.
     */
    nullGuards?: ReadonlyArray<{ table: string; column: string }>;
}

/**
 * The nullable-`bookId` tables that link to another book-scoped table, classified: either the column whose row places
 * a NULL-book row in a book (`NULL_BOOK_PLACED_BY`), or the reason a NULL there does mean "of no book"
 * (`NULL_BOOK_MEANS_NO_BOOK`). `nullableBookIdLinkers` is the population; the migration guard fails for one in
 * neither map, and for a stale entry.
 *
 * One column, not every link: each guard is a subquery the planner expands with its target's own policy, for every
 * statement that reads the table or a child of it. Guarding all eleven of `StoryFact`'s links cost about 10 ms of
 * PLANNING per such statement (36 of them on the Continuity page), and the estimated cost of the per-row subqueries
 * crossed `jit_above_cost`, so a member's scan of 11,000 facts spent 2.3 s compiling (measured, 2026-12-12).
 */
export const NULL_BOOK_PLACED_BY: Readonly<Record<string, string>> = {
    // CHECK StoryFact_kind_columns: bookId is NULL exactly on a SOURCE_CHUNK fact, which always names its source, and a
    // source's book is its library's. A series fact naming another book's element stays the series library's.
    StoryFact: 'sourceId',
};

/** Nullable-`bookId` tables with links whose NULL means "of no book", each with its reason. None today. */
export const NULL_BOOK_MEANS_NO_BOOK: Readonly<Record<string, string>> = {
    // CHECK Notification_kind_shape (#110): bookId is NULL exactly on an INVITE_ACCEPTED notification, which is about a
    // membership and names no thread, comment or editor question; COMMENT and EDITOR_QUESTION_ANSWERED carry their book.
    Notification: 'an INVITE_ACCEPTED notification is about the workspace, not a book (CHECK Notification_kind_shape)',
};

/** DIRECT tables with a nullable `bookId` that link to another book-scoped table (never itself, never `Book`). */
export function nullableBookIdLinkers(models: readonly SchemaModel[] = parseSchemaModels()): string[] {
    const tables = bookScopedTables(models);
    const scoped = new Set(tables.map((t) => t.model));
    const direct = new Set(tables.filter((t) => t.kind === 'DIRECT').map((t) => t.model));
    return models
        .filter((m) => direct.has(m.name) && m.fields.some((f) => f.name === 'bookId' && f.isOptional))
        .filter((m) => m.relations.some((r) => r.target !== m.name && r.target !== 'Book' && scoped.has(r.target)))
        .map((m) => m.name);
}

function isWorkspaceScoped(m: SchemaModel): boolean {
    return m.name === 'Workspace' || m.scalarFieldNames.includes('workspaceId');
}

function column(m: SchemaModel, field: string): string {
    return m.fields.find((f) => f.name === field)?.dbColumn ?? field;
}

/** The book-scoped tables of a parsed schema (the default: the repository's), in schema order. */
export function bookScopedTables(models: readonly SchemaModel[] = parseSchemaModels()): BookScopedTable[] {
    const byName = new Map(models.map((m) => [m.name, m]));
    const out = new Map<string, BookScopedTable>();
    for (const m of models) {
        if (!isWorkspaceScoped(m)) continue;
        if (m.name === 'Book') out.set(m.name, { model: m.name, table: m.tableName, kind: 'BOOK' });
        else if (m.name === GRANT_TABLE_MODEL) out.set(m.name, { model: m.name, table: m.tableName, kind: 'GRANT' });
        else if (m.scalarFieldNames.includes('bookId') && m.fields.some((f) => f.name === 'bookId' && !f.isList && f.type === 'String')) {
            out.set(m.name, { model: m.name, table: m.tableName, kind: 'DIRECT' });
        }
    }
    // PARENT, to a fixpoint (a chunk's source is itself a PARENT table).
    for (let changed = true; changed; ) {
        changed = false;
        for (const m of models) {
            if (!isWorkspaceScoped(m) || out.has(m.name)) continue;
            const via = m.relations.find((r) => !r.isOptional && out.has(r.target) && r.references.includes('id'));
            if (!via) continue;
            const parent = byName.get(via.target);
            if (!parent) continue;
            out.set(m.name, {
                model: m.name,
                table: m.tableName,
                kind: 'PARENT',
                parentTable: parent.tableName,
                parentColumn: column(m, via.fields[via.references.indexOf('id')]),
            });
            changed = true;
        }
    }
    // A nullable bookId whose NULL is placed by another row: that one link, joined on the column that references its `id`.
    for (const m of models) {
        const t = out.get(m.name);
        const placedBy = NULL_BOOK_PLACED_BY[m.name];
        if (!t || t.kind !== 'DIRECT' || !placedBy || !m.fields.some((f) => f.name === 'bookId' && f.isOptional)) continue;
        const via = m.relations.find((r) => r.fields.includes(placedBy) && out.has(r.target) && r.references.includes('id'));
        if (!via) continue;
        t.nullGuards = [{ table: (byName.get(via.target) as SchemaModel).tableName, column: column(m, placedBy) }];
    }
    return models.filter((m) => out.has(m.name)).map((m) => out.get(m.name) as BookScopedTable);
}

/**
 * Workspace-scoped models that link to a book-scoped table and are not book-scoped themselves: the guard requires
 * none (each would be a way to a book's rows the scope does not hold). Empty today.
 */
export function unclassifiedBookLinks(models: readonly SchemaModel[] = parseSchemaModels()): string[] {
    const scoped = new Set(bookScopedTables(models).map((t) => t.model));
    return models
        .filter((m) => isWorkspaceScoped(m) && !scoped.has(m.name))
        .filter((m) => m.relations.some((r) => scoped.has(r.target)))
        .map((m) => m.name);
}

/** The column a BOOK, DIRECT or GRANT table's policy reads: `id` on `Book`, `bookId` everywhere else. */
export function bookScopeColumn(t: Pick<BookScopedTable, 'kind'>): string {
    return t.kind === 'BOOK' ? 'id' : 'bookId';
}

/**
 * The predicate as a migration writes it (USING and WITH CHECK alike). The effective scope is `app_book_scope()` (the
 * migration's function: the claimed `app.book_scope`, narrowed by the database for the acting `app.user_id`), read
 * through a scalar subquery, which PostgreSQL plans as an InitPlan: evaluated once per statement, not once per row.
 * `'*'` in the array is every book; a row's book passes when the array holds it or the marker (`&&`, exact element
 * equality: never a prefix or pattern match).
 */
export function bookScopePredicateSql(t: BookScopedTable, part: 'USING' | 'CHECK' = 'USING'): string {
    const owner = `current_setting('role') != 'app_user'`;
    const scope = `(SELECT app_book_scope())`;
    if (t.kind === 'PARENT') {
        return `'*' = ANY (${scope}::text[]) OR ${owner} OR EXISTS (SELECT 1 FROM "${t.parentTable}" p WHERE p."id" = "${t.table}"."${t.parentColumn}")`;
    }
    if (t.kind === 'GRANT') {
        // Written (WITH CHECK) only by a context that acts for no person or for a full member, within the books it
        // claims — never by the collaborator the grant is for; read (USING) by that, or by the person it belongs to.
        const claimed = `((SELECT app_book_scope_actor()) IN ('NONE', 'MEMBER') AND ARRAY["bookId", '*'::text] && (SELECT app_book_scope_claimed()))`;
        if (part === 'CHECK') return `${owner} OR ${claimed}`;
        return `${owner} OR "membershipId" IN (SELECT m."id" FROM "WorkspaceMembership" m WHERE m."workspaceId" = current_setting('app.workspace_id', true) AND m."userId" = NULLIF(current_setting('app.user_id', true), '')) OR ${claimed}`;
    }
    const col = `"${bookScopeColumn(t)}"`;
    if (t.kind === 'BOOK') return `ARRAY[${col}, '*'::text] && ${scope} OR ${owner}`;
    if (t.nullGuards) {
        const guards = t.nullGuards.map((g) => `("${g.column}" IS NULL OR EXISTS (SELECT 1 FROM "${g.table}" p WHERE p."id" = "${t.table}"."${g.column}"))`);
        return `ARRAY[${col}, '*'::text] && ${scope} OR ${owner} OR (${col} IS NULL AND ${guards.join(' AND ')})`;
    }
    return `${col} IS NULL OR ARRAY[${col}, '*'::text] && ${scope} OR ${owner}`;
}

/** The one `book_scope` statement a book-scoped table's migration may carry, whitespace collapsed. */
export function expectedBookScopeStatement(t: BookScopedTable): string {
    return `CREATE POLICY book_scope ON "${t.table}" AS RESTRICTIVE USING (${bookScopePredicateSql(t, 'USING')}) WITH CHECK (${bookScopePredicateSql(t, 'CHECK')})`;
}

/** An identifier as `pg_get_expr` prints it: bare when it needs no quotes. */
function printed(name: string): string {
    return /^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name}"`;
}

/** The predicate as PostgreSQL 16 prints it in `pg_policies` (`qual` for USING, `with_check` for CHECK). */
export function expectedBookScopePrinted(t: BookScopedTable, part: 'USING' | 'CHECK' = 'USING'): string {
    const owner = `(current_setting('role'::text) <> 'app_user'::text)`;
    const scope = `( SELECT app_book_scope() AS app_book_scope)`;
    if (t.kind === 'PARENT') {
        return `(('*'::text = ANY (${scope}::text[])) OR ${owner} OR (EXISTS ( SELECT 1\n   FROM ${printed(t.parentTable as string)} p\n  WHERE (p.id = ${printed(t.table)}.${printed(t.parentColumn as string)}))))`;
    }
    if (t.kind === 'GRANT') {
        const claimed = `(((( SELECT app_book_scope_actor() AS app_book_scope_actor) = ANY (ARRAY['NONE'::text, 'MEMBER'::text])) AND (ARRAY["bookId", '*'::text] && ( SELECT app_book_scope_claimed() AS app_book_scope_claimed))))`;
        if (part === 'CHECK') return `(${owner} OR ${claimed.slice(1, -1)})`;
        const own = `("membershipId" IN ( SELECT m.id\n   FROM "WorkspaceMembership" m\n  WHERE ((m."workspaceId" = current_setting('app.workspace_id'::text, true)) AND (m."userId" = NULLIF(current_setting('app.user_id'::text, true), ''::text)))))`;
        return `(${owner} OR ${own} OR ${claimed.slice(1, -1)})`;
    }
    const col = printed(bookScopeColumn(t));
    const has = `(ARRAY[${col}, '*'::text] && ${scope})`;
    if (t.kind === 'BOOK') return `(${has} OR ${owner})`;
    if (t.nullGuards) {
        const guards = t.nullGuards.map(
            (g) => `((${printed(g.column)} IS NULL) OR (EXISTS ( SELECT 1\n   FROM ${printed(g.table)} p\n  WHERE (p.id = ${printed(t.table)}.${printed(g.column)}))))`,
        );
        return `(${has} OR ${owner} OR ((${col} IS NULL) AND ${guards.join(' AND ')}))`;
    }
    return `((${col} IS NULL) OR ${has} OR ${owner})`;
}

/**
 * The rows the effective scope is computed FROM, besides the grants (the security review of #111, SF1):
 * `app_book_scope_actor()` reads the acting person's `WorkspaceMembership`, and a redemption grants the books a
 * `WorkspaceInvite` names. Each carries RESTRICTIVE `book_scope_insert` / `_update` / `_delete` policies admitting a write
 * only from a context that acts for no person or for a full member, so a collaborator's own transaction can neither
 * promote itself, add an accomplice nor forge an invitation's books. Reads are untouched.
 */
export const BOOK_SCOPE_SOURCE_TABLES: readonly string[] = ['WorkspaceMembership', 'WorkspaceInvite'];

/** Each writer policy's command, and which clauses it carries. */
export const BOOK_SCOPE_WRITER_POLICIES = {
    book_scope_insert: { cmd: 'INSERT', using: false, check: true },
    book_scope_update: { cmd: 'UPDATE', using: true, check: true },
    book_scope_delete: { cmd: 'DELETE', using: true, check: false },
} as const;

export type BookScopeWriterPolicy = keyof typeof BOOK_SCOPE_WRITER_POLICIES;

const WRITER_PREDICATE = `(SELECT app_book_scope_actor()) IN ('NONE', 'MEMBER') OR current_setting('role') != 'app_user'`;

/** A writer policy as a migration writes it, whitespace collapsed. */
export function expectedWriterStatement(table: string, policy: BookScopeWriterPolicy): string {
    const p = BOOK_SCOPE_WRITER_POLICIES[policy];
    return [
        `CREATE POLICY ${policy} ON "${table}" AS RESTRICTIVE FOR ${p.cmd}`,
        ...(p.using ? [`USING (${WRITER_PREDICATE})`] : []),
        ...(p.check ? [`WITH CHECK (${WRITER_PREDICATE})`] : []),
    ].join(' ');
}

/** The writer predicate as PostgreSQL 16 prints it in `pg_policies`. */
export const WRITER_PREDICATE_PRINTED = `((( SELECT app_book_scope_actor() AS app_book_scope_actor) = ANY (ARRAY['NONE'::text, 'MEMBER'::text])) OR (current_setting('role'::text) <> 'app_user'::text))`;
