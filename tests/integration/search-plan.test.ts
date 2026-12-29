/**
 * Word search's reads do work in proportion to the book, whatever the planner's statistics say (issue #149).
 *
 * On a database whose statistics were taken before a book existed (rows added after the last ANALYZE: a large import
 * before autoanalyze, or a database reused across load runs), the relation-field sizing read was planned as nested
 * loops that scanned the workspace's relations and elements once per field: about 5 s for one book of 6,000 relation
 * fields, 24 million rows read and thrown away. The load tests run on fresh databases and never met it.
 *
 * So the book is seeded and searched in ONE transaction, after an ANALYZE taken while the workspace held nothing (and
 * the tables held only the dead rows of a book written and rolled back, the shape that also caught a probe taking the
 * wrong index): no
 * autoanalyze can see the rows before the search runs (they are not committed), so the statistics are stale by
 * construction, and the test first proves they are (the planner's estimate of the book's relation fields is a small
 * fraction of what is there). Then it COUNTS the work of `readSearchDocuments` — every heap tuple and index entry the
 * statements read from each table it reads, from the transaction's own statistics (`pg_stat_get_xact_*`) — and holds
 * EACH TABLE to a small multiple of the rows it is read for (`budgetOf`), so a table read once per row of another fails
 * on its own however little it holds beside the rest of the book. No wall clock decides it.
 */
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { readSearchDocuments } from '@/app-layer/usecases/book-search';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { encodeFieldValue } from '@/lib/bible/field-values';
import { BOOK_KINDS, type BibleKind } from '@/lib/bible/kinds';
import { rebalancedRanks } from '@/lib/bible/story-order';
import { getTemplate } from '@/lib/bible/templates';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

jest.setTimeout(10 * 60 * 1000);

const ELEMENTS = 400;
const SCENES = 120;
/**
 * Each table's reads at most this many times the rows it is read for: the read sizes, then reads (twice over), and an
 * index scan counts its entry and its heap tuple. The fixed reads come to 2 to 6 times (BibleField the most); the
 * quadratic plans of #149 to far more — the relation sizing read's relations over a thousand times, the scene sizing
 * read's cards about one per scene per card.
 */
const READS_PER_ROW = 8;
/**
 * Whole passes over the rows OTHER workspaces keep in a table, allowed beside it: a statement on one table that the
 * planner reads by a sequential scan (a small table) reads every workspace's rows once, which is linear and not the
 * defect. The integration database holds other suites' rows, so the allowance is counted, never assumed zero.
 */
const FULL_PASSES = 3;

const TABLES = ['BibleElement', 'BibleField', 'BibleRelation', 'BibleRelationField', 'ManuscriptScene', 'SceneCard'] as const;
type Table = (typeof TABLES)[number];

/**
 * The rows each table's reads are FOR: its own rows the book holds, and for `BibleElement` also one per relation field
 * (the relation sizing read looks up each field's declaring end by key).
 */
function readFor(held: Record<Table, number>): Record<Table, number> {
    return { ...held, BibleElement: held.BibleElement + held.BibleRelationField };
}

/** Live rows each table holds for other workspaces (as the owning role, before the book exists). */
async function othersLive(): Promise<Record<Table, number>> {
    const out = {} as Record<Table, number>;
    for (const t of TABLES) out[t] = Number((await prisma.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*) AS n FROM "${t}"`))[0].n);
    return out;
}

/** Heap tuples and index entries each table's scans have returned in this transaction so far. */
async function tuplesRead(db: PrismaTx): Promise<Record<Table, number>> {
    const rows = await db.$queryRaw<Array<{ table: Table; n: number }>>`
        SELECT t.relname AS "table",
               (pg_stat_get_xact_tuples_returned(t.oid) + pg_stat_get_xact_tuples_fetched(t.oid)
                + COALESCE((SELECT sum(pg_stat_get_xact_tuples_returned(i.indexrelid)) FROM pg_index i WHERE i.indrelid = t.oid), 0))::float8 AS "n"
          FROM pg_class t
         WHERE t.relnamespace = 'public'::regnamespace AND t.relkind = 'r' AND t.relname = ANY(${[...TABLES]}::text[])`;
    return Object.fromEntries(rows.map((r) => [r.table, Number(r.n)])) as Record<Table, number>;
}

/** The planner's row estimate for a statement (EXPLAIN, not run). */
async function estimatedRows(db: PrismaTx, sql: string, ...values: unknown[]): Promise<number> {
    const [row] = await db.$queryRawUnsafe<Array<{ 'QUERY PLAN': Array<{ Plan: { 'Plan Rows': number } }> }>>(`EXPLAIN (FORMAT JSON) ${sql}`, ...values);
    return row['QUERY PLAN'][0].Plan['Plan Rows'];
}

/** A book of elements, fields, relations with notes and fields, and scenes with cards, written in the caller's transaction. */
async function seedBook(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string): Promise<Record<Table, number>> {
    const kinds = BOOK_KINDS.filter((k) => k !== 'CUSTOM') as BibleKind[];
    const elements = Array.from({ length: ELEMENTS }, (_, i) => {
        const kind = kinds[i % kinds.length];
        return { id: `sp${String(i).padStart(6, '0')}${ctx.workspaceId.slice(-10)}`, kind, name: `${kind.toLowerCase()} harbour ${i}`, slug: `harbour-${i}` };
    });
    await db.bibleElement.createMany({ data: elements.map((e) => ({ ...e, workspaceId: ctx.workspaceId, bookId, summary: `The keeper of ${e.name}` })) });
    const fields = elements.flatMap((e) =>
        getTemplate(e.kind)
            .fields.filter((f) => f.type === 'text' || f.type === 'richtext')
            .slice(0, 3)
            .map((f) => ({ workspaceId: ctx.workspaceId, elementId: e.id, key: f.key, value: encodeFieldValue(`A line about the tide and ${e.name}` as never), order: f.order })),
    );
    await db.bibleField.createMany({ data: fields });
    const relations = elements.flatMap((e, i) =>
        [1, 2, 3]
            .filter((d) => i + d < elements.length)
            .map((d) => ({ id: `sr${String(i * 4 + d).padStart(6, '0')}${ctx.workspaceId.slice(-10)}`, workspaceId: ctx.workspaceId, bookId, fromElementId: e.id, toElementId: elements[i + d].id, type: 'related_to', symmetric: true, note: `They met at the quay ${i}` })),
    );
    await db.bibleRelation.createMany({ data: relations });
    const relationFields = relations.flatMap((r) =>
        (['nature', 'significance'] as const).map((key, n) => ({ workspaceId: ctx.workspaceId, relationId: r.id, key, value: encodeFieldValue(`A rope between them ${r.id}` as never), order: n + 1 })),
    );
    await db.bibleRelationField.createMany({ data: relationFields });

    const manuscript = await db.manuscript.create({ data: { workspaceId: ctx.workspaceId, bookId }, select: { id: true } });
    const part = await db.manuscriptPart.create({ data: { workspaceId: ctx.workspaceId, bookId, manuscriptId: manuscript.id, title: null, rank: rebalancedRanks(1)[0] }, select: { id: true } });
    const chapter = await db.manuscriptChapter.create({ data: { workspaceId: ctx.workspaceId, bookId, partId: part.id, title: 'One', rank: rebalancedRanks(1)[0] }, select: { id: true } });
    const ranks = rebalancedRanks(SCENES);
    const scenes = Array.from({ length: SCENES }, (_, i) => ({ id: `ss${String(i).padStart(6, '0')}${ctx.workspaceId.slice(-10)}`, rank: ranks[i] }));
    await db.manuscriptScene.createMany({
        data: scenes.map((s, i) => ({ id: s.id, workspaceId: ctx.workspaceId, bookId, chapterId: chapter.id, title: `Scene ${i}`, rank: s.rank, text: `<p>She rowed out past the harbour light ${i}.</p>`, wordCount: 7 })),
    });
    await db.sceneCard.createMany({ data: scenes.map((s) => ({ workspaceId: ctx.workspaceId, bookId, sceneId: s.id, goal: 'To cross the harbour', change: 'The bell rang' })) });
    return { BibleElement: elements.length, BibleField: fields.length, BibleRelation: relations.length, BibleRelationField: relationFields.length, ManuscriptScene: SCENES, SceneCard: SCENES };
}

it('reads each table a bounded number of times per row of the book, on statistics that predate the book', async () => {
    const ctx = workspaceCtx(await createAccount());
    const book = await createBook(ctx, { title: 'Stale statistics' });
    // A book written and rolled back first leaves its tables holding pages of dead rows: the ANALYZE below then
    // records pages but next to no live rows, so every probe on them is estimated at one row and its index is a tie —
    // the shape on which a probe given the workspace took a workspace-led index and filtered its key per row.
    const ghost = workspaceCtx(await createAccount());
    const ghostBook = await createBook(ghost, { title: 'Rolled back' });
    await expect(
        runInWorkspaceContext(ghost, async (db) => {
            await seedBook(db, ghost, ghostBook.id);
            throw new Error('rolled back on purpose');
        }, { timeout: 5 * 60 * 1000 }),
    ).rejects.toThrow('rolled back on purpose');
    // The statistics are taken while this workspace holds no bible, manuscript or card row.
    await prisma.$executeRawUnsafe(`ANALYZE ${TABLES.map((t) => `"${t}"`).join(', ')}`);
    const others = await othersLive();

    await runInWorkspaceContext(
        ctx,
        async (db) => {
            const held = await seedBook(db, ctx, book.id);

            // Stale by construction: the planner believes the workspace holds a small fraction of its relation fields.
            const estimate = await estimatedRows(db, 'SELECT 1 FROM "BibleRelationField" WHERE "workspaceId" = $1', ctx.workspaceId);
            expect(estimate).toBeLessThan(held.BibleRelationField / 10);

            const before = await tuplesRead(db);
            const read = await readSearchDocuments(db, ctx, { id: book.id, title: book.title, logline: null, medium: 'BOOK' });
            const after = await tuplesRead(db);

            // It read the whole book (a read that skipped the relation fields would also read little).
            expect(read.coverage.complete).toBe(true);
            expect(read.coverage.searchedElements).toBe(ELEMENTS);
            expect(read.coverage.searchedScenes).toBe(SCENES);
            const kinds = new Set(read.documents.flatMap((d) => d.sources.map((s) => s.kind)));
            for (const kind of ['field', 'summary', 'relationNote', 'relationField', 'sceneText', 'sceneCard']) expect(kinds).toContain(kind);

            const work = Object.fromEntries(TABLES.map((t) => [t, after[t] - before[t]])) as Record<Table, number>;
            const readsFor = readFor(held);
            const ratio = Object.fromEntries(TABLES.map((t) => [t, Number((work[t] / readsFor[t]).toFixed(1))]));
            process.stderr.write(`search plan: tuples read ${JSON.stringify(work)}; per row read for ${JSON.stringify(ratio)}; other workspaces' rows ${JSON.stringify(others)}\n`);
            for (const t of TABLES) {
                // Read at all (a spy of nothing proves nothing), and within its own budget.
                expect({ table: t, read: work[t] > 0 }).toEqual({ table: t, read: true });
                const budget = READS_PER_ROW * readsFor[t] + FULL_PASSES * others[t];
                expect({ table: t, work: work[t], budget, within: work[t] <= budget }).toEqual({ table: t, work: work[t], budget, within: true });
            }
        },
        { timeout: 5 * 60 * 1000 },
    );
});
