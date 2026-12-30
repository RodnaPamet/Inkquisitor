/**
 * WHAT A SPEC'S REQUEST AND THE RECORDED GAME READ, ON A GAME THE PLANNER KNOWS NOTHING OF (12.4; the fault of 2026-12-30).
 *
 * `readSpecProblems` asked for every condition of a game through a join from the fields to their entries, and from the
 * links' fields to their links. Over a game written a minute ago (rows added since the last ANALYZE) that join was planned
 * as nested loops that read the entries once per field: 12.7's page had the same fault. `readGameSnapshot` asked by ids,
 * two hundred at a time, and the same planner answered each two hundred by a pass over every field the workspace holds.
 * Both now read the entries and the links first and ask for their fields once, by all those ids.
 *
 * So the game is written and read in ONE transaction, after an ANALYZE taken while its workspace held nothing (and the
 * tables the dead rows of a game written and rolled back): nothing can analyse rows that are not committed, so the
 * statistics are stale by construction, and the test first shows that they are. Then the WORK is counted, from the
 * transaction's own statistics: every heap tuple and index entry read from each table, held to a small multiple of the
 * rows it is read for. No wall clock decides it (`search-plan.test.ts` is the same proof for word search).
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { BibleFieldRepository, BibleRelationFieldRepository, BibleRelationVersionRepository, BibleVersionRepository } from '@/app-layer/repositories/bible.repository';
import { BUNDLE_MAX_ELEMENTS, BUNDLE_MAX_RELATIONS } from '@/app-layer/schemas/bible-transfer';
import { createBook } from '@/app-layer/usecases/books';
import { readGameSnapshot, readSpecProblems } from '@/app-layer/usecases/game-snapshot';
import { encodeFieldValue, type FieldValue } from '@/lib/bible/field-values';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { snapshotProblems } from '@/lib/game/spec/refuse';
import { countStatements } from '../helpers/statement-count';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(10 * 60 * 1000);

const before = process.env.GAME;
beforeAll(() => {
    process.env.GAME = 'on';
});
afterAll(async () => {
    if (before === undefined) delete process.env.GAME;
    else process.env.GAME = before;
    await prisma.$disconnect();
});

const LEVELS = 500;
const QUESTS = 600;
const ITEMS = 200;
/** Quests and doors that need an entry nobody made. */
const BROKEN_QUESTS = 3;
const BROKEN_DOORS = 2;
/**
 * A table's reads per row it is read for, and whole passes over other workspaces' rows (`search-plan.test.ts` says why
 * those are allowed). Either read passes over a table twice at the worst, once to size it and once to read it; in batches
 * of two hundred the recorded game read its links' fields ten times over here, and the join the entries hundreds of times.
 */
const READS_PER_ROW = 4;
const FULL_PASSES = 2;

const TABLES = ['BibleElement', 'BibleField', 'BibleRelation', 'BibleRelationField'] as const;
type Table = (typeof TABLES)[number];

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

async function estimatedRows(db: PrismaTx, sql: string, ...values: unknown[]): Promise<number> {
    const [row] = await db.$queryRawUnsafe<Array<{ 'QUERY PLAN': Array<{ Plan: { 'Plan Rows': number } }> }>>(`EXPLAIN (FORMAT JSON) ${sql}`, ...values);
    return row['QUERY PLAN'][0].Plan['Plan Rows'];
}

interface Seeded {
    held: Record<Table, number>;
    /** The quests and doors whose condition names an entry that is not there, in id order. */
    brokenQuests: string[];
    brokenDoors: string[];
}

/** A game of rooms in a line, three doors on from each, a quest for most rooms and a key for some, in the caller's transaction. */
async function seedGame(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string): Promise<Seeded> {
    const ws = ctx.workspaceId;
    const tail = bookId.slice(-10);
    const id = (letter: string, i: number) => `g${letter}${String(i).padStart(6, '0')}${tail}`;
    const entries = [
        ...Array.from({ length: LEVELS }, (_, i) => ({ id: id('l', i), kind: 'LEVEL' as const, name: `Room ${i}`, slug: `room-${i}` })),
        ...Array.from({ length: QUESTS }, (_, i) => ({ id: id('q', i), kind: 'QUEST' as const, name: `Errand ${i}`, slug: `errand-${i}` })),
        ...Array.from({ length: ITEMS }, (_, i) => ({ id: id('i', i), kind: 'ITEM' as const, name: `Key ${i}`, slug: `key-${i}` })),
    ];
    await db.bibleElement.createMany({ data: entries.map((e) => ({ ...e, workspaceId: ws, bookId })) });
    const has = (entryId: string): FieldValue => ({ all: [{ is: 'HAS', id: entryId, atLeast: 1 }] });
    const gone = id('x', 0);
    const field = (elementId: string, key: string, value: FieldValue, order: number) => ({ workspaceId: ws, elementId, key, value: encodeFieldValue(value), order });
    const fields = [
        ...Array.from({ length: LEVELS }, (_, i) => [field(id('l', i), 'goal', `Cross room ${i}.`, 2), field(id('l', i), 'pacing', 'Slow, then quick.', 4)]).flat(),
        ...Array.from({ length: QUESTS }, (_, i) => [field(id('q', i), 'goal', `Carry the lamp to room ${i}.`, 3), field(id('q', i), 'needs', has(i < BROKEN_QUESTS ? gone : id('i', i % ITEMS)), 6)]).flat(),
        ...Array.from({ length: ITEMS }, (_, i) => field(id('i', i), 'use', `Opens door ${i}.`, 3)),
    ];
    await db.bibleField.createMany({ data: fields });
    const doors = Array.from({ length: LEVELS }, (_, i) => [1, 2, 3].filter((d) => i + d < LEVELS).map((d) => ({ id: id('d', i * 4 + d), from: id('l', i), to: id('l', i + d) }))).flat();
    await db.bibleRelation.createMany({ data: doors.map((d) => ({ id: d.id, workspaceId: ws, bookId, fromElementId: d.from, toElementId: d.to, type: 'leads_to' })) });
    const found = Array.from({ length: ITEMS }, (_, i) => ({ id: id('f', i), workspaceId: ws, bookId, fromElementId: id('i', i), toElementId: id('l', i), type: 'found_in' }));
    await db.bibleRelation.createMany({ data: found });
    const linkFields = doors.flatMap((d, n) => [
        { workspaceId: ws, relationId: d.id, key: 'needs', value: encodeFieldValue(has(n < BROKEN_DOORS ? gone : id('i', n % ITEMS))), order: 1 },
        { workspaceId: ws, relationId: d.id, key: 'why_it_matters', value: encodeFieldValue('It is the only way on.'), order: 2 },
    ]);
    await db.bibleRelationField.createMany({ data: linkFields });
    return {
        held: { BibleElement: entries.length, BibleField: fields.length, BibleRelation: doors.length + found.length, BibleRelationField: linkFields.length },
        brokenQuests: Array.from({ length: BROKEN_QUESTS }, (_, i) => id('q', i)),
        brokenDoors: doors.slice(0, BROKEN_DOORS).map((d) => d.id),
    };
}

it('reads each table a bounded number of times per row of the game, on statistics that predate the game', async () => {
    const ctx = workspaceCtx(await createAccount());
    const game = await createBook(ctx, { title: 'Written a minute ago', medium: 'GAME' });
    const ghost = workspaceCtx(await createAccount());
    const ghostGame = await createBook(ghost, { title: 'Rolled back', medium: 'GAME' });
    await expect(
        runInWorkspaceContext(ghost, async (db) => {
            await seedGame(db, ghost, ghostGame.id);
            throw new Error('rolled back on purpose');
        }, { timeout: 5 * 60 * 1000 }),
    ).rejects.toThrow('rolled back on purpose');
    // The statistics are taken while this workspace holds no entry, field or link.
    await prisma.$executeRawUnsafe(`ANALYZE ${TABLES.map((t) => `"${t}"`).join(', ')}`);
    const others = await othersLive();

    await runInWorkspaceContext(
        ctx,
        async (db) => {
            const { held, brokenQuests, brokenDoors } = await seedGame(db, ctx, game.id);
            // Stale by construction: the planner believes the workspace holds a small fraction of its links' fields.
            expect(await estimatedRows(db, 'SELECT 1 FROM "BibleRelationField" WHERE "workspaceId" = $1', ctx.workspaceId)).toBeLessThan(held.BibleRelationField / 10);

            const within = (what: string, work: Record<Table, number>, readsFor: Record<Table, number>) => {
                const ratio = Object.fromEntries(TABLES.map((t) => [t, Number((work[t] / readsFor[t]).toFixed(1))]));
                process.stderr.write(`${what}: tuples read ${JSON.stringify(work)}; per row read for ${JSON.stringify(ratio)}; other workspaces' rows ${JSON.stringify(others)}\n`);
                for (const t of TABLES) {
                    // Read at all (a count of nothing proves nothing), and within its own budget.
                    expect({ what, table: t, read: work[t] > 0 }).toEqual({ what, table: t, read: true });
                    const budget = READS_PER_ROW * readsFor[t] + FULL_PASSES * others[t];
                    expect({ what, table: t, work: work[t], budget, within: work[t] <= budget }).toEqual({ what, table: t, work: work[t], budget, within: true });
                }
            };
            const counted = async <T>(read: () => Promise<T>): Promise<{ answer: T; work: Record<Table, number> }> => {
                const start = await tuplesRead(db);
                const answer = await read();
                const end = await tuplesRead(db);
                return { answer, work: Object.fromEntries(TABLES.map((t) => [t, end[t] - start[t]])) as Record<Table, number> };
            };

            // What the request asks: it found every broken condition and no other, the entries' before the links', each in id order.
            const asked = await counted(() => readSpecProblems(db, ctx, game.id));
            expect(asked.answer.total).toBe(BROKEN_QUESTS + BROKEN_DOORS);
            expect(asked.answer.problems.map((p) => p.linkId ?? p.entryId)).toEqual([...brokenQuests, ...brokenDoors]);
            expect(asked.answer.problems[0]).toMatchObject({ code: 'BROKEN_CONDITION', entry: 'Errand 0', linkId: null, to: null, field: 'needs', label: 'What it needs to start' });
            expect(asked.answer.problems[BROKEN_QUESTS]).toMatchObject({ entryId: `gl000000${game.id.slice(-10)}`, entry: 'Room 0', to: 'Room 1', field: 'needs', label: 'What it needs' });
            // The entries are read for themselves, for the two ends of each door, and for what the conditions name.
            within('spec problems', asked.work, { ...held, BibleElement: held.BibleElement + 2 * held.BibleRelation + held.BibleRelationField });

            // What the exporter records: the whole game, and the same problems found in it.
            const whole = await counted(() => readGameSnapshot(db, ctx, { id: game.id, title: game.title }));
            expect([whole.answer.entries.length, whole.answer.links.length]).toEqual([held.BibleElement, held.BibleRelation]);
            expect(snapshotProblems(whole.answer).map((p) => p.linkId ?? p.entryId).sort()).toEqual([...brokenQuests, ...brokenDoors].sort());
            within('game snapshot', whole.work, { ...held, BibleElement: held.BibleElement + 2 * held.BibleRelation });
        },
        { timeout: 5 * 60 * 1000, isolationLevel: 'RepeatableRead' },
    );
});

it('asks for the conditions by the ids it read, never through a join, in the same statements for a small game and a large one', async () => {
    const ctx = workspaceCtx(await createAccount());
    const make = async (title: string, seeded: boolean) => {
        const game = await createBook(ctx, { title, medium: 'GAME' });
        if (seeded) await runInWorkspaceContext(ctx, (db) => seedGame(db, ctx, game.id), { timeout: 5 * 60 * 1000 });
        else {
            await runInWorkspaceContext(ctx, async (db) => {
                const tail = game.id.slice(-10);
                await db.bibleElement.createMany({
                    data: [
                        { id: `gq0${tail}`, workspaceId: ctx.workspaceId, bookId: game.id, kind: 'QUEST', name: 'One errand', slug: 'one' },
                        { id: `gl0${tail}`, workspaceId: ctx.workspaceId, bookId: game.id, kind: 'LEVEL', name: 'Hall', slug: 'hall' },
                        { id: `gl1${tail}`, workspaceId: ctx.workspaceId, bookId: game.id, kind: 'LEVEL', name: 'Yard', slug: 'yard' },
                    ],
                });
                const needs = encodeFieldValue({ all: [{ is: 'REACHED', id: `gl1${tail}`, atLeast: 1 }] });
                await db.bibleField.create({ data: { workspaceId: ctx.workspaceId, elementId: `gq0${tail}`, key: 'needs', value: needs, order: 6 } });
                await db.bibleRelation.create({ data: { id: `gd0${tail}`, workspaceId: ctx.workspaceId, bookId: game.id, fromElementId: `gl0${tail}`, toElementId: `gl1${tail}`, type: 'leads_to' } });
                await db.bibleRelationField.create({ data: { workspaceId: ctx.workspaceId, relationId: `gd0${tail}`, key: 'needs', value: needs, order: 1 } });
            });
        }
        return game.id;
    };
    const [few, many] = [await make('Three entries', false), await make('Many rooms', true)];
    const problems = (id: string) => countStatements(() => runInWorkspaceContext(ctx, (db) => readSpecProblems(db, ctx, id)));
    const [small, large] = [await problems(few), await problems(many)];
    expect(small.result.total).toBe(0);
    expect(large.result.total).toBe(BROKEN_QUESTS + BROKEN_DOORS);
    for (const { statements } of [small, large]) {
        // The quests' conditions and the doors': one statement each, by ids.
        const fields = statements.filter((s) => /"BibleRelationField"|"BibleField"/.test(s));
        expect(fields).toHaveLength(2);
        for (const s of fields) expect(s).not.toMatch(/\bJOIN\b/i);
    }
    expect(large.statements.length).toBe(small.statements.length);

    // The recorded game: one moment, and each table's fields and version numbers asked for once, however many there are.
    const recorded = (id: string) => countStatements(() => runInWorkspaceContext(ctx, (db) => readGameSnapshot(db, ctx, { id, title: 'A game' }), { isolationLevel: 'RepeatableRead', timeout: 60_000 }));
    const [one, other] = [await recorded(few), await recorded(many)];
    expect([one.result.entries.length, other.result.entries.length]).toEqual([3, LEVELS + QUESTS + ITEMS]);
    for (const { statements } of [one, other]) {
        expect(statements.filter((s) => /ISOLATION LEVEL REPEATABLE READ/i.test(s))).toHaveLength(1);
        for (const table of ['BibleField', 'BibleRelationField', 'BibleEntryVersion', 'BibleRelationVersion']) {
            // The sizing read sums both kinds of field in one statement of its own, before anything is decrypted.
            const asked = statements.filter((s) => new RegExp(`FROM "public"\\."${table}"`).test(s));
            expect({ table, asked: asked.length }).toEqual({ table, asked: 1 });
            for (const s of asked) expect(s).not.toMatch(/\bJOIN\b/i);
        }
    }
    expect(other.statements.length).toBe(one.statements.length);
});

it('one statement takes as many ids as a game at its bounds has entries and links', async () => {
    const ctx = workspaceCtx(await createAccount());
    const ids = (letter: string, count: number) => Array.from({ length: count }, (_, i) => `g${letter}${String(i).padStart(22, '0')}`);
    const [entries, links] = [ids('e', BUNDLE_MAX_ELEMENTS), ids('r', BUNDLE_MAX_RELATIONS)];
    // Ids of nothing: what is asked is that the database takes each statement whole, not what it finds.
    const { result, statements } = await countStatements(() =>
        runInWorkspaceContext(
            ctx,
            async (db) => [
                (await BibleFieldRepository.listForElements(db, ctx.workspaceId, entries, 200)).length,
                (await BibleFieldRepository.valuesOfKeys(db, ctx.workspaceId, entries, ['needs'])).length,
                (await BibleVersionRepository.latestNumbers(db, ctx.workspaceId, entries)).size,
                (await BibleRelationFieldRepository.listForRelations(db, ctx.workspaceId, links, 4)).length,
                (await BibleRelationFieldRepository.valuesOfKeys(db, ctx.workspaceId, links, ['needs'])).length,
                (await BibleRelationVersionRepository.latestNumbers(db, ctx.workspaceId, links)).size,
            ],
            { timeout: 60_000 },
        ),
    );
    expect(result).toEqual([0, 0, 0, 0, 0, 0]);
    expect(statements.filter((s) => /FROM "public"\."Bible/.test(s))).toHaveLength(6);
});
