/**
 * THE STRUCTURE CHECKS OVER A REAL GAME (12.7, D74), through the ordinary usecases:
 *
 *   - what the author wrote is what the checks read: a ring made of real entries, links and conditions is found and named,
 *     and the next reading after a change says something else;
 *   - a book is the 404 a missing one is, and so is a game outside a collaborator's grant; a reader may look;
 *   - looking writes nothing: no row in any table that belongs to the workspace, and no audit row;
 *   - one link past what may be read: nothing that rests on a missing link is said, and the cut is named;
 *   - the economy is read from the amounts and chances as they are stored, for the times a round that were asked for;
 *   - the statements it sends are the same for a small game and for one of hundreds of entries.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { createElement, deleteElement } from '@/app-layer/usecases/bible-elements';
import { addRelation, removeRelation, saveRelationFields } from '@/app-layer/usecases/bible-relations';
import { createBook } from '@/app-layer/usecases/books';
import { getGameEconomy, getGameStructure } from '@/app-layer/usecases/game-structure';
import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { memberContext } from '@/app-layer/member-context';
import type { EconomyView } from '@/lib/game/economy/vocabulary';
import { STRUCTURE_LINKS_MAX, type StructureFindingId, type StructureView } from '@/lib/game/structure/vocabulary';
import { seedGame, type SeededGame } from '../helpers/game-bible';
import { parseSchemaModels } from '../helpers/prisma-schema-models';
import { countStatements } from '../helpers/statement-count';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(180_000);

const before = process.env.GAME;
let ctx: WorkspaceRequestContext;
let game: SeededGame;
beforeAll(async () => {
    process.env.GAME = 'on';
    ctx = workspaceCtx(await createAccount());
    game = await seedGame(ctx);
});
afterAll(async () => {
    if (before === undefined) delete process.env.GAME;
    else process.env.GAME = before;
    await prisma.$disconnect();
});

const make = async (gameId: string, kind: string, name: string, fields: Record<string, unknown> = {}) =>
    (await createElement(ctx, gameId, { kind, name, fields: Object.entries(fields).map(([key, value]) => ({ key, value })) })).id;
const link = async (gameId: string, fromElementId: string, type: string, toElementId: string, needs?: unknown) => {
    const id = (await addRelation(ctx, gameId, { fromElementId, toElementId, type })).id;
    if (needs !== undefined) await saveRelationFields(ctx, gameId, id, { baseVersion: 1, fields: [{ key: 'needs', value: needs }] });
    return id;
};
/** A link that moves a resource, with its amount and its chance in percent as the author types them. */
const flow = async (gameId: string, fromElementId: string, type: string, toElementId: string, values: { amount?: number; chance?: number } = {}) => {
    const id = await link(gameId, fromElementId, type, toElementId);
    const fields = Object.entries(values).map(([key, value]) => ({ key, value }));
    if (fields.length > 0) await saveRelationFields(ctx, gameId, id, { baseVersion: 1, fields });
    return id;
};
const newGame = async (title: string) => (await createBook(ctx, { title, medium: 'GAME' })).id;
const said = (view: StructureView, finding: StructureFindingId) => view.findings.filter((f) => f.finding === finding);
const shortly = (view: StructureView) => view.findings.map((f) => `${f.finding} ${f.entry.name}`);

it('reads the demonstration game: its door may be opened by the key, and only the ability’s source is missing', async () => {
    const view = await getGameStructure(ctx, game.gameId);
    expect(shortly(view)).toEqual(['SOURCE_NOT_SAID Deep Breath']);
    expect(view.unknownKindEntries).toBe(0);
    expect(view.checks.find((c) => c.id === 'LOCKED_BEHIND_ITSELF')).toEqual({ id: 'LOCKED_BEHIND_ITSELF', state: 'RAN', reason: null, over: 1, found: 0 });
});

it('finds a key in its own vault through the saved condition, names each step, and says otherwise once a second key lies outside', async () => {
    const id = await newGame('The locked vault');
    const hall = await make(id, 'LEVEL', 'Hall', { flow_role: 'start' });
    const vault = await make(id, 'LEVEL', 'Vault', { flow_role: 'ending' });
    const key = await make(id, 'ITEM', 'Iron key');
    await link(id, hall, 'leads_to', vault, { is: 'HAS', id: key, atLeast: 1 });
    await link(id, key, 'opens', vault);
    await link(id, key, 'found_in', vault);

    const view = await getGameStructure(ctx, id);
    expect(shortly(view)).toEqual(['LOCKED_BEHIND_ITSELF Iron key']);
    const { ring } = said(view, 'LOCKED_BEHIND_ITSELF')[0]!;
    const ref = (entryId: string, kind: string, name: string) => ({ id: entryId, kind, name });
    expect(ring).toEqual({
        first: [
            { node: { entry: null, way: { from: ref(hall, 'LEVEL', 'Hall'), to: ref(vault, 'LEVEL', 'Vault') } }, waits: 'NEEDS' },
            { node: { entry: ref(key, 'ITEM', 'Iron key'), way: null }, waits: 'FOUND_IN' },
            { node: { entry: ref(vault, 'LEVEL', 'Vault'), way: null }, waits: 'REACHED_BY' },
        ],
        leftOut: 0,
        last: [],
    });

    // Computed on each reading: a change to the bible is in the next one.
    const outside = await link(id, key, 'found_in', hall);
    expect(shortly(await getGameStructure(ctx, id))).toEqual([]);
    await removeRelation(ctx, id, outside);
    expect(shortly(await getGameStructure(ctx, id))).toEqual(['LOCKED_BEHIND_ITSELF Iron key']);
    await deleteElement(ctx, id, key);
    expect(shortly(await getGameStructure(ctx, id))).toEqual(['BROKEN_CONDITION Vault']);
});

it('reads a quest’s condition, a resource’s figures and an empty figure as not said', async () => {
    const id = await newGame('The full purse');
    const hall = await make(id, 'LEVEL', 'Hall', { flow_role: 'start' });
    const yard = await make(id, 'LEVEL', 'Yard', { flow_role: 'ending' });
    await link(id, hall, 'leads_to', yard);
    const coin = await make(id, 'RESOURCE', 'Coin', { start_amount: 5, cap: 20 });
    const wood = await make(id, 'RESOURCE', 'Wood', { start_amount: 0 });
    const debt = await make(id, 'QUEST', 'Pay the debt', { needs: { all: [{ is: 'HAS', id: coin, atLeast: 21 }, { is: 'HAS', id: wood, atLeast: 1 }] } });
    await link(id, coin, 'opens', debt);
    await link(id, wood, 'opens', debt);
    const view = await getGameStructure(ctx, id);
    expect(shortly(view)).toEqual(['NOT_DECIDED Pay the debt', 'SOURCE_NOT_SAID Wood', 'ABOVE_CAP Pay the debt']);
    expect(said(view, 'ABOVE_CAP')[0]).toMatchObject({ figures: { asked: 21, cap: 20 }, others: { shown: [{ id: coin, name: 'Coin' }], leftOut: 0 } });
    expect(said(view, 'NOT_DECIDED')[0]).toMatchObject({ detail: 'NEEDS_NO_SOURCE', others: { shown: [{ id: wood }] } });
});

describe('the economy', () => {
    const last = (view: EconomyView, id: string) => view.resources.shown.find((r) => r.entry.id === id)?.points.at(-1);
    const findings = (view: EconomyView) => view.findings.map((f) => `${f.finding} ${f.entry.name}`);

    it('is played from the amounts, chances and limits as they are stored, for the times a round that were asked for', async () => {
        const id = await newGame('The long shift');
        const round = await make(id, 'CORE_LOOP', 'Dig, sell, rest');
        const dig = await make(id, 'MECHANIC', 'Dig');
        const rat = await make(id, 'ENEMY', 'Rat');
        const lamp = await make(id, 'ITEM', 'Lamp');
        const coin = await make(id, 'RESOURCE', 'Coin', { start_amount: 5, cap: 9_000 });
        const bread = await make(id, 'RESOURCE', 'Bread', { start_amount: 2, lost_on_failure: 'some' });
        const tail = await make(id, 'RESOURCE', 'Tail');
        await link(id, round, 'runs_through', dig);
        await flow(id, dig, 'consumes', bread, { amount: 1 });
        await flow(id, dig, 'produces', coin, { amount: 3 });
        await flow(id, round, 'pays_out', bread, { amount: 1 });
        await flow(id, tail, 'earned_from', rat, { amount: 1, chance: 100 });
        await flow(id, lamp, 'earned_from', rat, { amount: 1, chance: 1.5 });
        const price = await flow(id, coin, 'pays_for', lamp, { amount: 2_000 });

        const { economy } = await getGameStructure(ctx, id);
        expect(economy).toMatchObject({ state: 'RAN', times: 1, rounds: 300, runs: 200, chanceNotSaid: 0 });
        // Three coins a round, and five to begin with; bread is lost on failure, so it is not said to pile up.
        expect(last(economy, coin)).toMatchObject({ round: 300, low: 905, middle: 905, high: 905 });
        expect(findings(economy)).toEqual(['NO_DRAIN Tail', 'PRICE_NEVER_PAID Lamp']);
        expect(economy.findings[1]).toMatchObject({ figures: { price: 2_000, most: 905 }, others: { shown: [{ id: coin, kind: 'RESOURCE', name: 'Coin' }] } });
        expect(economy.drops.shown).toMatchObject([{ thing: { id: lamp }, from: { id: rat }, chance: 15 }]);

        // Another number of times a round is another answer, and the page's own is what it was: nothing was kept.
        const thrice = await getGameEconomy(ctx, id, { times: 3 });
        expect([last(thrice, tail)!.middle, last(economy, tail)!.middle]).toEqual([900, 300]);
        expect((await getGameStructure(ctx, id)).economy).toEqual(economy);
        expect(await getGameEconomy(ctx, id, { times: 1 })).toEqual(economy);

        // Without its amount, the price is no longer judged, and the link is named as left out.
        await saveRelationFields(ctx, id, price, { baseVersion: 2, fields: [{ key: 'amount', value: null }] });
        const after = await getGameEconomy(ctx, id, { times: 1 });
        expect(findings(after)).toEqual(['NO_DRAIN Tail']);
        expect(after.noAmount.shown).toMatchObject([{ from: { id: coin }, type: 'pays_for', to: { id: lamp } }]);
    });

    it('takes a whole number from 1 to 20 and nothing else', async () => {
        for (const raw of [{}, { times: 0 }, { times: 21 }, { times: 1.5 }, { times: '3' }, { times: 3, seed: 9 }, null]) await expect(getGameEconomy(ctx, game.gameId, raw)).rejects.toMatchObject({ name: 'ZodError' });
    });
});

it('is a game’s alone: a book, another workspace’s game and a game outside a grant are the 404 a missing one is', async () => {
    const book = (await createBook(ctx, { title: 'A novel' })).id;
    const refusal = async (as: WorkspaceRequestContext, id: string) =>
        Promise.all(
            [getGameStructure(as, id), getGameEconomy(as, id, { times: 2 })].map((look) =>
                look.then(
                    () => null,
                    (e: { status?: number; message: string }) => [e.status, e.message],
                ),
            ),
        );
    const missing = await refusal(ctx, 'cmissingmissingmissingmis');
    expect(missing).toEqual([[404, expect.any(String)], [404, expect.any(String)]]);
    expect(await refusal(ctx, book)).toEqual(missing);
    expect(await refusal(workspaceCtx(await createAccount()), game.gameId)).toEqual(missing);
    const reviewer = await createBareUser();
    await addMember(ctx.workspaceId, reviewer.id, 'READER');
    await runWithoutRls({ reason: 'test' }, (db) => db.workspaceMembership.updateMany({ where: { workspaceId: ctx.workspaceId, userId: reviewer.id }, data: { collaboratorKind: 'BETA_READER' } }));
    const collaborator = memberContext({ requestId: 'r', userId: reviewer.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, { role: 'READER', collaboratorKind: 'BETA_READER', bookGrants: [] });
    expect(await refusal(collaborator, game.gameId)).toEqual(missing);
});

it('a reader may look, and looking writes nothing', async () => {
    const reader = await createBareUser();
    await addMember(ctx.workspaceId, reader.id, 'READER');
    const as = workspaceCtx({ userId: reader.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, 'READER');
    const rows = () =>
        runWithoutRls({ reason: 'test' }, async (db) => {
            const out: Record<string, string> = {};
            // How many rows, and when the newest was last changed where the table says.
            for (const m of parseSchemaModels().filter((x) => x.scalarFieldNames.includes('workspaceId'))) {
                const changed = m.scalarFieldNames.includes('updatedAt') ? 'max("updatedAt")::text' : 'NULL';
                out[m.name] = JSON.stringify((await db.$queryRawUnsafe<object[]>(`SELECT count(*)::int AS n, ${changed} AS changed FROM "${m.tableName}" WHERE "workspaceId" = $1`, ctx.workspaceId))[0]);
            }
            return out;
        });
    const held = await rows();
    expect(held.AuditLog).not.toContain('"n":0,');
    expect(shortly(await getGameStructure(as, game.gameId))).toEqual(['SOURCE_NOT_SAID Deep Breath']);
    expect((await getGameEconomy(as, game.gameId, { times: 2 })).times).toBe(2);
    expect(await rows()).toEqual(held);
});

/** A game of `levels` rooms in a line and `ways` ways among them, written as the owner: too many to make one by one. */
async function seedWide(title: string, levels: number, ways: number): Promise<string> {
    const id = await newGame(title);
    await runWithoutRls({ reason: 'test' }, async (db) => {
        await db.$executeRaw`
            INSERT INTO "BibleElement" ("id", "workspaceId", "bookId", "kind", "slug", "name", "createdAt", "updatedAt")
            SELECT ${id} || '-l' || i, ${ctx.workspaceId}, ${id}, 'LEVEL', 'l' || i, 'Room ' || i, now() + i * interval '1 millisecond', now() FROM generate_series(1, ${levels}::int) AS i`;
        await db.$executeRaw`
            INSERT INTO "BibleRelation" ("id", "workspaceId", "bookId", "fromElementId", "toElementId", "type", "createdAt", "updatedAt")
            SELECT ${id} || '-w' || n, ${ctx.workspaceId}, ${id}, ${id} || '-l' || a, ${id} || '-l' || b, 'leads_to', now() + n * interval '1 millisecond', now()
            FROM (SELECT a, b, row_number() OVER (ORDER BY abs(a - b), a, b) AS n FROM generate_series(1, ${levels}::int) AS a, generate_series(1, ${levels}::int) AS b WHERE a <> b) AS pairs
            WHERE n <= ${ways}::int`;
    });
    await link(id, `${id}-l1`, 'opens', `${id}-l2`);
    return id;
}

it('one link past what may be read: no “nothing leads here”, and the cut is named', async () => {
    const attic = async (id: string) => {
        await make(id, 'LEVEL', 'Cellar', { flow_role: 'start' });
        return getGameStructure(ctx, id);
    };
    // The `opens` link is the last of them, so the ways alone are one short of the bound, then the bound itself.
    const whole = await attic(await seedWide('As much as may be read', 102, STRUCTURE_LINKS_MAX - 1));
    expect(said(whole, 'UNREACHABLE').length).toBeGreaterThan(0);
    expect(whole.checks.find((c) => c.id === 'UNREACHABLE')).toMatchObject({ state: 'RAN', reason: null, over: 103, found: 102 });
    const cut = await attic(await seedWide('One too many', 102, STRUCTURE_LINKS_MAX));
    expect(cut.findings).toEqual([]);
    expect(cut.checks.find((c) => c.id === 'UNREACHABLE')).toMatchObject({ state: 'NOT_ASSESSED', reason: 'CUT' });
});

it('reads the game at one moment, and asks for the fields by the ids it read, never through a join', async () => {
    const { statements } = await countStatements(() => getGameStructure(ctx, game.gameId));
    // One moment: a link is never read without the entry it ends at because somebody saved in between.
    expect(statements.filter((s) => /ISOLATION LEVEL REPEATABLE READ/i.test(s))).toHaveLength(1);
    // A join from the fields to the entries is the plan that went quadratic over a game the planner knew nothing of.
    const fields = statements.filter((s) => /FROM "public"\."Bible(?:Relation)?Field"/.test(s));
    expect(fields).toHaveLength(2);
    for (const s of fields) expect(s).not.toMatch(/\bJOIN\b/i);
});

it('reads the economy’s amounts and chances the same way, on the page and when the rounds are played again', async () => {
    const id = await newGame('Ways and wages');
    const [hall, yard] = [await make(id, 'LEVEL', 'Hall', { flow_role: 'start' }), await make(id, 'LEVEL', 'Yard', { flow_role: 'ending' })];
    const [round, coin, key, rat] = [await make(id, 'CORE_LOOP', 'A day'), await make(id, 'RESOURCE', 'Coin', { start_amount: 1 }), await make(id, 'ITEM', 'Key'), await make(id, 'ENEMY', 'Rat')];
    await link(id, hall, 'leads_to', yard, { all: [{ is: 'HAS', id: key, atLeast: 1 }] });
    await flow(id, round, 'pays_out', coin, { amount: 2 });
    await flow(id, coin, 'earned_from', rat, { amount: 1, chance: 12.5 });
    const looks: Array<() => Promise<unknown>> = [() => getGameStructure(ctx, id), () => getGameEconomy(ctx, id, { times: 2 })];
    for (const look of looks) {
        const { statements } = await countStatements(look);
        expect(statements.filter((s) => /ISOLATION LEVEL REPEATABLE READ/i.test(s))).toHaveLength(1);
        // The entries' fields, the way's condition, and the amounts and chances of the links that give and take: each by ids.
        const fields = statements.filter((s) => /FROM "public"\."Bible(?:Relation)?Field"/.test(s));
        expect(fields).toHaveLength(3);
        for (const s of fields) expect(s).not.toMatch(/\bJOIN\b/i);
        // And nothing else of the bible is read through a join to the fields either.
        expect(statements.filter((s) => /"BibleRelationField"|"BibleField"/.test(s))).toHaveLength(3);
    }
    // What was read is what was written: twelve and a half in a hundred is 125 in a thousand.
    const again = await getGameEconomy(ctx, id, { times: 2 });
    expect(again.drops.shown).toMatchObject([{ thing: { id: coin }, from: { id: rat }, chance: 125 }]);
    expect(again.resources.shown.find((r) => r.entry.id === coin)).toMatchObject({ state: 'COUNTED', start: 1 });
});

it('sends the same statements for a small game and a large one', async () => {
    const large = await seedWide('Many rooms', 300, 900);
    const count = (id: string) => countStatements(() => getGameStructure(ctx, id));
    const [a, b] = [await count(game.gameId), await count(large)];
    // The demonstration's one condition names entries, which is one statement more.
    expect(a.count - 1).toBe(b.count);
});
