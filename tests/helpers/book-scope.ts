/**
 * The book scope's population and its exact policies (issue #111), derived from the Prisma schema — never a hand list.
 *
 * A workspace-scoped table (a `workspaceId`, or `Workspace`) is BOOK-SCOPED, and must carry the RESTRICTIVE
 * `book_scope` policy, when it is one of:
 *
 *   BOOK    `Book` itself, scoped on its own id;
 *   DIRECT  a table with a `bookId` column (NULL — the series library, its facts and vectors, a workspace-wide model
 *           call, an onboarding row — passes: no book holds it);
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

export type BookScopeKind = 'BOOK' | 'DIRECT' | 'PARENT';

export interface BookScopedTable {
    model: string;
    table: string;
    kind: BookScopeKind;
    /** PARENT only: the parent's table and this table's column that references the parent's `id`. */
    parentTable?: string;
    parentColumn?: string;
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
    return models.filter((m) => out.has(m.name)).map((m) => out.get(m.name) as BookScopedTable);
}

/** The column a BOOK or DIRECT table's policy reads: `id` on `Book`, `bookId` everywhere else. */
export function bookScopeColumn(t: Pick<BookScopedTable, 'kind'>): string {
    return t.kind === 'BOOK' ? 'id' : 'bookId';
}

/**
 * The predicate as a migration writes it (USING and WITH CHECK alike). The setting is read through scalar subqueries,
 * which PostgreSQL plans as InitPlans: evaluated once per statement, not once per row (measured: a scoped read of
 * 11,000 facts in half the time of the per-row form).
 */
export function bookScopePredicateSql(t: BookScopedTable): string {
    const all = `(SELECT current_setting('app.book_scope', true)) = '*'`;
    const owner = `current_setting('role') != 'app_user'`;
    if (t.kind === 'PARENT') {
        return `${all} OR ${owner} OR EXISTS (SELECT 1 FROM "${t.parentTable}" p WHERE p."id" = "${t.table}"."${t.parentColumn}")`;
    }
    const col = `"${bookScopeColumn(t)}"`;
    return `${all} OR ${col} IS NULL OR ${col} = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR ${owner}`;
}

/** The one `book_scope` statement a book-scoped table's migration may carry, whitespace collapsed. */
export function expectedBookScopeStatement(t: BookScopedTable): string {
    const pred = bookScopePredicateSql(t);
    return `CREATE POLICY book_scope ON "${t.table}" AS RESTRICTIVE USING (${pred}) WITH CHECK (${pred})`;
}

/** An identifier as `pg_get_expr` prints it: bare when it needs no quotes. */
function printed(name: string): string {
    return /^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name}"`;
}

/** The predicate as PostgreSQL 16 prints it in `pg_policies` (qual and with_check alike). */
export function expectedBookScopePrinted(t: BookScopedTable): string {
    const all = `(( SELECT current_setting('app.book_scope'::text, true) AS current_setting) = '*'::text)`;
    const owner = `(current_setting('role'::text) <> 'app_user'::text)`;
    if (t.kind === 'PARENT') {
        return `(${all} OR ${owner} OR (EXISTS ( SELECT 1\n   FROM ${printed(t.parentTable as string)} p\n  WHERE (p.id = ${printed(t.table)}.${printed(t.parentColumn as string)}))))`;
    }
    const col = printed(bookScopeColumn(t));
    return `(${all} OR (${col} IS NULL) OR (${col} = ANY (( SELECT string_to_array(current_setting('app.book_scope'::text, true), ','::text) AS string_to_array)::text[])) OR ${owner})`;
}
