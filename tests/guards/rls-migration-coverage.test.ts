/**
 * A workspace-scoped model cannot ship without its row-level security.
 *
 * No database: this reads the Prisma schema files and the migration SQL from
 * git. Every model with a `workspaceId` field (and `Workspace` itself, scoped
 * on its own id) must have, somewhere in the migrations:
 *
 *   ALTER TABLE "<T>" ENABLE ROW LEVEL SECURITY
 *   ALTER TABLE "<T>" FORCE ROW LEVEL SECURITY
 *   CREATE POLICY workspace_isolation ON "<T>" … USING (…app.workspace_id…) WITH CHECK (…app.workspace_id…)
 *   CREATE POLICY superuser_bypass ON "<T>" …
 *
 * and every other model must be a declared global model (`GLOBAL_MODELS`).
 * `Book` and every scoped model with a `bookId` field must also carry, exactly,
 * the RESTRICTIVE `book_scope` policy (issue #111), and no other table may.
 * The live-database twin is tests/integration/rls-coverage.test.ts; this one
 * fails before a migration is ever applied. The checker is proved against a
 * synthetic schema at the bottom.
 */
import fs from 'node:fs';
import path from 'node:path';
import { repoRelativeFiles } from '../helpers/repo-files';
import { GLOBAL_MODELS, workspaceScopedModelNames } from '@/lib/db/rls-tripwire';
import { bookScopedTables, expectedBookScopeStatement, type BookScopedTable } from '../helpers/book-scope';

const ROOT = path.resolve(__dirname, '../..');

interface ModelInfo {
    name: string;
    table: string;
    hasWorkspaceId: boolean;
    hasBookId: boolean;
}

/** Models from schema text: name, mapped table name, and whether a `workspaceId` field exists. */
export function parseModels(schema: string): ModelInfo[] {
    const models: ModelInfo[] = [];
    const re = /^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm;
    let m: RegExpExecArray | null;
    while ((m = re.exec(schema))) {
        const body = m[2];
        const map = /@@map\(\s*"([^"]+)"\s*\)/.exec(body);
        models.push({ name: m[1], table: map ? map[1] : m[1], hasWorkspaceId: /^\s*workspaceId\s+\S/m.test(body), hasBookId: /^\s*bookId\s+\S/m.test(body) });
    }
    return models;
}

function escapeRe(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The column a table is scoped on: `Workspace` on its own id, everything else on `workspaceId`. */
export function isolationColumn(table: string): string {
    return table === 'Workspace' ? 'id' : 'workspaceId';
}

/** Whitespace collapsed, so a reflowed statement compares equal. */
function normaliseSql(stmt: string): string {
    return stmt.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();
}

/** The one isolation statement a scoped table's migration may carry, exactly. */
export function expectedIsolationStatement(table: string): string {
    const pred = `"${isolationColumn(table)}" = current_setting('app.workspace_id', true)::text`;
    return `CREATE POLICY workspace_isolation ON "${table}" USING (${pred}) WITH CHECK (${pred})`;
}

/** The one bypass statement a scoped table's migration may carry, exactly. */
export function expectedBypassStatement(table: string): string {
    return `CREATE POLICY superuser_bypass ON "${table}" USING (current_setting('role') != 'app_user')`;
}

/** The LAST statement of the given policy on the table, normalised (a later CREATE replaces an earlier one). */
function lastPolicyStatement(policy: string, t: string, sql: string): { stmt: string; index: number } | null {
    const re = new RegExp(`CREATE POLICY ${policy} ON "${t}"[^;]*;`, 'g');
    let last: { stmt: string; index: number } | null = null;
    for (const m of sql.matchAll(re)) last = { stmt: normaliseSql(m[0].slice(0, -1)), index: m.index ?? 0 };
    return last;
}

/**
 * What the migrations lack for one scoped table. The policies are compared
 * as whole statements (whitespace aside), never searched for a substring:
 * "mentions app.workspace_id" is true of an inverted (`!=`) or vacuous
 * (`IS NOT NULL`) predicate too. The live-database twin compares what
 * PostgreSQL stored and proves the policies isolate.
 */
export function migrationProblems(table: string, sql: string, book: BookScopedTable | null = null): string[] {
    const t = escapeRe(table);
    const problems: string[] = [];
    if (!new RegExp(`ALTER TABLE "${t}" ENABLE ROW LEVEL SECURITY`).test(sql)) problems.push(`${table}: RLS never enabled`);
    if (!new RegExp(`ALTER TABLE "${t}" FORCE ROW LEVEL SECURITY`).test(sql)) problems.push(`${table}: RLS never forced`);
    if (new RegExp(`ALTER TABLE "${t}" (NO FORCE|DISABLE) ROW LEVEL SECURITY`).test(sql)) {
        problems.push(`${table}: RLS is disabled or un-forced by a later statement`);
    }
    const wanted: Array<readonly [string, string]> = [
        ['workspace_isolation', expectedIsolationStatement(table)],
        ['superuser_bypass', expectedBypassStatement(table)],
        ...(book ? [['book_scope', expectedBookScopeStatement(book)] as const] : []),
    ];
    for (const [policy, expected] of wanted) {
        const last = lastPolicyStatement(policy, t, sql);
        if (!last) {
            problems.push(`${table}: no ${policy} policy`);
            continue;
        }
        if (last.stmt !== expected) problems.push(`${table}: ${policy} is \`${last.stmt}\`, expected \`${expected}\``);
        const droppedAfter = new RegExp(`DROP POLICY (IF EXISTS )?${policy} ON "${t}"`, 'g');
        for (const m of sql.matchAll(droppedAfter)) {
            if ((m.index ?? 0) > last.index) problems.push(`${table}: ${policy} is dropped after it is created`);
        }
        if (new RegExp(`ALTER POLICY ${policy} ON "${t}"`).test(sql)) problems.push(`${table}: ${policy} is altered after it is created`);
    }
    const other = new RegExp(`CREATE POLICY (\\w+) ON "${t}"`, 'g');
    for (const m of sql.matchAll(other)) {
        if (!wanted.some(([policy]) => policy === m[1])) problems.push(`${table}: unexpected policy ${m[1]}`);
    }
    return problems;
}

function read(rel: string): string {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

const files = repoRelativeFiles();
const schema = files.filter((f) => /^prisma\/schema\/.*\.prisma$/.test(f)).map(read).join('\n');
const migrations = files.filter((f) => /^prisma\/migrations\/.*\.sql$/.test(f)).sort().map(read).join('\n');
const models = parseModels(schema);
const scoped = models.filter((m) => m.hasWorkspaceId || m.name === 'Workspace');
const bookTables = bookScopedTables();

it('reads a schema with models in it (zero models is never full coverage)', () => {
    expect(models.length).toBeGreaterThan(0);
    expect(scoped.map((m) => m.name)).toEqual(
        expect.arrayContaining([
            'Workspace',
            'WorkspaceMembership',
            'AuditLog',
            'Book',
            'BibleElement',
            'BibleField',
            'BibleRelation',
            'BibleEntryVersion',
            'VectorEmbedding',
            'AiCallLog',
            'AiSpendMonth',
            'AiSpendReservation',
        ]),
    );
});

it('agrees with the runtime list the tripwire uses', () => {
    expect(scoped.map((m) => m.name).sort()).toEqual([...workspaceScopedModelNames()].sort());
});

it.each(scoped.map((m) => [m.name, m.table]))('%s has its row-level security in the migrations (and book_scope on a book-scoped table)', (name, table) => {
    expect(migrationProblems(table, migrations, bookTables.find((t) => t.model === name) ?? null)).toEqual([]);
});

it('the book-scoped tables are Book, every scoped model with a bookId and every one reached through a required parent (issue #111)', () => {
    const names = (kind: string) => bookTables.filter((t) => t.kind === kind).map((t) => t.model);
    expect(names('BOOK')).toEqual(['Book']);
    // Every scoped model with a bookId column is DIRECT, read off this file's own parse of the schema.
    expect(names('DIRECT').sort()).toEqual(scoped.filter((m) => m.hasBookId).map((m) => m.name).sort());
    expect(names('DIRECT')).toEqual(expect.arrayContaining(['BibleElement', 'ManuscriptScene', 'StoryFact', 'VectorEmbedding', 'MembershipBookGrant']));
    expect(names('PARENT')).toEqual(expect.arrayContaining(['BibleField', 'Answer', 'Source', 'SourceChunk', 'InterviewRound']));
    expect(bookTables.find((t) => t.model === 'SourceChunk')).toMatchObject({ parentTable: 'Source', parentColumn: 'sourceId' });
    expect(bookTables.filter((t) => !scoped.some((m) => m.name === t.model))).toEqual([]);
});

it('every model without a workspaceId is a declared global model', () => {
    const unclassified = models.filter((m) => !m.hasWorkspaceId && m.name !== 'Workspace' && !(m.name in GLOBAL_MODELS)).map((m) => m.name);
    expect(unclassified).toEqual([]);
});

it('no declared global model carries a workspaceId (it would be scoped and global at once)', () => {
    expect(models.filter((m) => m.name in GLOBAL_MODELS && m.hasWorkspaceId).map((m) => m.name)).toEqual([]);
});

describe('the checker (negative controls)', () => {
    const synthetic = `model Chapter {\n  id String @id\n  workspaceId String\n  title String\n}\n`;

    it('finds the workspaceId of a new model', () => {
        expect(parseModels(synthetic)).toEqual([{ name: 'Chapter', table: 'Chapter', hasWorkspaceId: true, hasBookId: false }]);
    });

    it('flags a scoped model whose migration has no policy', () => {
        expect(migrationProblems('Chapter', 'CREATE TABLE "Chapter" ("id" TEXT);')).toEqual([
            'Chapter: RLS never enabled',
            'Chapter: RLS never forced',
            'Chapter: no workspace_isolation policy',
            'Chapter: no superuser_bypass policy',
        ]);
    });

    const complete = (isolation: string, bypass = `CREATE POLICY superuser_bypass ON "Chapter" USING (current_setting('role') != 'app_user');`) =>
        ['ALTER TABLE "Chapter" ENABLE ROW LEVEL SECURITY;', 'ALTER TABLE "Chapter" FORCE ROW LEVEL SECURITY;', isolation, bypass].join('\n');
    const isolationProblem = (problems: string[]) => problems.filter((p) => p.startsWith('Chapter: workspace_isolation is `'));

    it('flags an isolation policy without WITH CHECK, or limited to one command', () => {
        expect(
            isolationProblem(
                migrationProblems(
                    'Chapter',
                    complete(`CREATE POLICY workspace_isolation ON "Chapter" FOR SELECT USING ("workspaceId" = current_setting('app.workspace_id', true)::text);`),
                ),
            ),
        ).toHaveLength(1);
    });

    it('flags an INVERTED isolation predicate (= written as !=)', () => {
        const inverted = `"workspaceId" != current_setting('app.workspace_id', true)::text`;
        const problems = migrationProblems('Chapter', complete(`CREATE POLICY workspace_isolation ON "Chapter" USING (${inverted}) WITH CHECK (${inverted});`));
        expect(isolationProblem(problems)).toHaveLength(1);
    });

    it('flags a VACUOUS isolation predicate (IS NOT NULL), though it reads app.workspace_id', () => {
        const vacuous = `current_setting('app.workspace_id', true) IS NOT NULL`;
        const problems = migrationProblems('Chapter', complete(`CREATE POLICY workspace_isolation ON "Chapter" USING (${vacuous}) WITH CHECK (${vacuous});`));
        expect(isolationProblem(problems)).toHaveLength(1);
    });

    it('flags a widened bypass, a later drop and a third policy', () => {
        const ok = `"workspaceId" = current_setting('app.workspace_id', true)::text`;
        const sql = [
            complete(`CREATE POLICY workspace_isolation ON "Chapter" USING (${ok}) WITH CHECK (${ok});`, `CREATE POLICY superuser_bypass ON "Chapter" USING (true);`),
            'DROP POLICY workspace_isolation ON "Chapter";',
            'CREATE POLICY open_reads ON "Chapter" FOR SELECT USING (true);',
        ].join('\n');
        const problems = migrationProblems('Chapter', sql);
        expect(problems).toContain(
            `Chapter: superuser_bypass is \`CREATE POLICY superuser_bypass ON "Chapter" USING (true)\`, expected \`CREATE POLICY superuser_bypass ON "Chapter" USING (current_setting('role') != 'app_user')\``,
        );
        expect(problems).toContain('Chapter: workspace_isolation is dropped after it is created');
        expect(problems).toContain('Chapter: unexpected policy open_reads');
    });

    it('a complete set passes', () => {
        const sql = [
            'ALTER TABLE "Chapter" ENABLE ROW LEVEL SECURITY;',
            'ALTER TABLE "Chapter" FORCE ROW LEVEL SECURITY;',
            `CREATE POLICY workspace_isolation ON "Chapter" USING ("workspaceId" = current_setting('app.workspace_id', true)::text) WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);`,
            `CREATE POLICY superuser_bypass ON "Chapter" USING (current_setting('role') != 'app_user');`,
        ].join('\n');
        expect(migrationProblems('Chapter', sql)).toEqual([]);
    });

    describe('book_scope (issue #111)', () => {
        const base = [
            'ALTER TABLE "Chapter" ENABLE ROW LEVEL SECURITY;',
            'ALTER TABLE "Chapter" FORCE ROW LEVEL SECURITY;',
            `CREATE POLICY workspace_isolation ON "Chapter" USING ("workspaceId" = current_setting('app.workspace_id', true)::text) WITH CHECK ("workspaceId" = current_setting('app.workspace_id', true)::text);`,
            `CREATE POLICY superuser_bypass ON "Chapter" USING (current_setting('role') != 'app_user');`,
        ].join('\n');
        const pred = `(SELECT current_setting('app.book_scope', true)) = '*' OR "bookId" IS NULL OR "bookId" = ANY ((SELECT string_to_array(current_setting('app.book_scope', true), ','))::text[]) OR current_setting('role') != 'app_user'`;
        const exact = `CREATE POLICY book_scope ON "Chapter" AS RESTRICTIVE\n    USING (${pred})\n    WITH CHECK (${pred});`;
        const direct: BookScopedTable = { model: 'Chapter', table: 'Chapter', kind: 'DIRECT' };

        it('derives a PARENT table through its first required relation to a book-scoped table, to a fixpoint', () => {
            const parsed = [
                { name: 'Book', tableName: 'Book', scalarFieldNames: ['id', 'workspaceId'], fields: [], relations: [] },
                { name: 'Shelf', tableName: 'Shelf', scalarFieldNames: ['id', 'workspaceId', 'bookId'], fields: [{ name: 'bookId', type: 'String', isList: false, isOptional: false, dbColumn: 'bookId' }], relations: [] },
                { name: 'Slot', tableName: 'Slot', scalarFieldNames: ['id', 'workspaceId', 'shelfId', 'shelf'], fields: [], relations: [{ field: 'shelf', target: 'Shelf', fields: ['workspaceId', 'shelfId'], references: ['workspaceId', 'id'], isOptional: false, onDelete: 'Cascade' }] },
                { name: 'Tag', tableName: 'Tag', scalarFieldNames: ['id', 'workspaceId', 'slotId', 'slot'], fields: [], relations: [{ field: 'slot', target: 'Slot', fields: ['slotId'], references: ['id'], isOptional: false, onDelete: 'Cascade' }] },
                { name: 'Note', tableName: 'Note', scalarFieldNames: ['id', 'workspaceId', 'slotId', 'slot'], fields: [], relations: [{ field: 'slot', target: 'Slot', fields: ['slotId'], references: ['id'], isOptional: true, onDelete: 'SetNull' }] },
            ] as unknown as Parameters<typeof bookScopedTables>[0];
            expect(bookScopedTables(parsed)).toEqual([
                { model: 'Book', table: 'Book', kind: 'BOOK' },
                { model: 'Shelf', table: 'Shelf', kind: 'DIRECT' },
                { model: 'Slot', table: 'Slot', kind: 'PARENT', parentTable: 'Shelf', parentColumn: 'shelfId' },
                { model: 'Tag', table: 'Tag', kind: 'PARENT', parentTable: 'Slot', parentColumn: 'slotId' },
            ]);
        });

        it('finds the bookId of a new model', () => {
            expect(parseModels('model Chapter {\n  id String @id\n  workspaceId String\n  bookId String\n}\n')[0].hasBookId).toBe(true);
        });

        it('flags a book table with no book_scope, and passes it with the exact statement (reflowed)', () => {
            expect(migrationProblems('Chapter', base, direct)).toEqual(['Chapter: no book_scope policy']);
            expect(migrationProblems('Chapter', `${base}\n${exact}`, direct)).toEqual([]);
        });

        it('flags a PERMISSIVE book_scope, a vacuous one, and one without its bypass term', () => {
            const permissive = `CREATE POLICY book_scope ON "Chapter" USING (${pred}) WITH CHECK (${pred});`;
            const vacuous = `CREATE POLICY book_scope ON "Chapter" AS RESTRICTIVE USING (current_setting('app.book_scope', true) IS NOT NULL) WITH CHECK (current_setting('app.book_scope', true) IS NOT NULL);`;
            const noBypass = exact.split(" OR current_setting('role') != 'app_user'").join('');
            for (const wrong of [permissive, vacuous, noBypass]) {
                expect(migrationProblems('Chapter', `${base}\n${wrong}`, direct).filter((p) => p.startsWith('Chapter: book_scope is `'))).toHaveLength(1);
            }
        });

        it('flags a book_scope on a table that is not a book table, and one dropped after it is created', () => {
            expect(migrationProblems('Chapter', `${base}\n${exact}`, null)).toEqual(['Chapter: unexpected policy book_scope']);
            expect(migrationProblems('Chapter', `${base}\n${exact}\nDROP POLICY book_scope ON "Chapter";`, direct)).toEqual(['Chapter: book_scope is dropped after it is created']);
        });
    });
});
