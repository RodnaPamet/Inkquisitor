/**
 * A LEVEL'S LAYOUT, SAVED (14.3), over a real database: made from the bible by code, kept as numbered documents, refused over
 * a number that is not the newest, out of date when its level says something else, and never a write to the bible. And its
 * routes: where they answer, and where they are the 404 of a page that does not exist.
 */
const session: { userId: string | null } = { userId: null };
jest.mock('@/auth', () => ({
    auth: async () => (session.userId ? { user: { id: session.userId, email: 'x@example.test', name: null }, expires: '' } : null),
}));

import { NextRequest } from 'next/server';
import * as layoutRoute from '@/app/api/w/[workspaceSlug]/books/[bookId]/elements/[elementId]/layout/route';
import * as pinsRoute from '@/app/api/w/[workspaceSlug]/books/[bookId]/elements/[elementId]/layout/pins/route';
import * as startRoute from '@/app/api/w/[workspaceSlug]/books/[bookId]/elements/[elementId]/layout/start/route';
import { createElement, deleteElement, updateElementFields } from '@/app-layer/usecases/bible-elements';
import { addRelation, saveRelationFields } from '@/app-layer/usecases/bible-relations';
import { createBook } from '@/app-layer/usecases/books';
import { createGameAsset } from '@/app-layer/usecases/game-assets';
import { storeGameDocumentInTx } from '@/app-layer/usecases/game-documents';
import { decideLayoutPin, getLevelLayout, saveLevelLayout, startLevelLayout, type LevelLayoutView } from '@/app-layer/usecases/game-layouts';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { authorsRow, LAYOUT_FORMAT_VERSION, type LevelLayout } from '@/lib/game/layout/schema';
import { layoutText, readLayout } from '@/lib/game/layout/storage';
import { seedGame, type SeededGame } from '../helpers/game-bible';
import { LOCAL_LANE, ONLINE, runInLocalLane } from '../helpers/edition';
import { piece, placed, rule } from '../helpers/random-layouts';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

let owner: Awaited<ReturnType<typeof createAccount>>;
let ctx: ReturnType<typeof workspaceCtx>;
let game: SeededGame;

runInLocalLane();
beforeAll(async () => {
    owner = await createAccount();
    ctx = workspaceCtx(owner);
    session.userId = owner.userId;
});
beforeEach(async () => {
    game = await seedGame(ctx);
});
afterAll(() => prisma.$disconnect());

const read = (levelId = game.levelId) => getLevelLayout(ctx, game.gameId, levelId);
const start = (body: object = { baseNumber: 0 }, levelId = game.levelId) => startLevelLayout(ctx, game.gameId, levelId, body);
/** What the page sends: the author's part of what it shows. */
const sent = ({ layout, number }: LevelLayoutView, change: (l: LevelLayout) => Partial<LevelLayout> = () => ({})): object => {
    const { pieces, markers, rules, solver } = { ...layout!, ...change(layout!) };
    return { baseNumber: number, seed: solver.seed, pieces: pieces.map(authorsRow), markers: markers.map(authorsRow), rules };
};
const save = (view: LevelLayoutView, change?: (l: LevelLayout) => Partial<LevelLayout>) => saveLevelLayout(ctx, game.gameId, game.levelId, sent(view, change));
const refusal = (work: Promise<unknown>) => work.then(() => 'nothing', (e: { httpStatus?: number; status?: number; details?: { reason?: string } }) => e.details?.reason ?? (e as Error).constructor.name);
const documents = () => prisma.gameDocument.findMany({ where: { bookId: game.gameId, kind: 'LAYOUT' }, orderBy: { number: 'asc' } });
const versions = () => prisma.bibleEntryVersion.count({ where: { bookId: game.gameId } });
const markerFor = (view: LevelLayoutView, elementId: string) => view.layout!.markers.find((m) => m.elementId === elementId)!;

it('nothing is there until the author starts it; then it is the level, worked out, as document 1', async () => {
    const before = await read();
    expect(before).toMatchObject({ number: 0, layout: null, sizeUsable: true, size: { width: 18, length: 42, height: 9.5 }, outOfDate: null });
    const bible = await versions();
    const view = await start();
    expect(view).toMatchObject({ number: 1, outOfDate: false, update: null, layout: { layoutNumber: 1, bookId: game.gameId, levelId: game.levelId, solver: { state: 'SOLVED', unmet: [] } } });
    expect(view.layout!.markers.map((m) => [m.type, m.elementId, m.solved !== null])).toEqual([['PLAYER_START', null, true], ['EXIT', game.beyondId, true], ['PICKUP', game.itemId, true]]);
    expect(view.subjects).toMatchObject([
        { type: 'EXIT', name: 'The Bell Gallery', relationId: game.doorId, needs: 'Bell Key or Deep Breath' },
        { type: 'PICKUP', name: 'Bell Key', amount: 1, needs: null },
    ]);
    expect(view.names).toEqual({ [game.beyondId]: 'The Bell Gallery', [game.itemId]: 'Bell Key' });
    expect(await read()).toEqual(view);
    expect(await versions()).toBe(bible);

    const [stored, ...more] = await documents();
    expect([more, stored]).toMatchObject([[], { number: 1, levelElementId: game.levelId, formatVersion: LAYOUT_FORMAT_VERSION }]);
    // Encrypted where it lies, and the trail holds counts and ids.
    const [raw] = await prisma.$queryRaw<Array<{ body: string }>>`SELECT "body" FROM "GameDocument" WHERE "id" = ${stored!.id}`;
    expect(raw!.body).toMatch(/^v2:/);
    const [row] = await prisma.auditLog.findMany({ where: { workspaceId: owner.workspaceId, entityId: stored!.id } });
    expect(row).toMatchObject({ action: 'GAME_LAYOUT_SAVED', entityType: 'GameDocument' });
    expect(row!.detailsJson).toEqual({ bookId: game.gameId, levelId: game.levelId, number: 1, state: 'SOLVED', pieces: 5, markers: 3, rules: 0, unmet: 0 });
});

it('a level with no size is asked for one: nothing is written, and what is typed goes into the layout and not the bible', async () => {
    expect(await read(game.beyondId)).toMatchObject({ sizeUsable: false, size: { width: null, length: null, height: null } });
    expect(await refusal(start({ baseNumber: 0 }, game.beyondId))).toBe('LEVEL_SIZE_MISSING');
    expect(await refusal(start({ baseNumber: 0, size: { width: 0, length: 20, height: 4 } }, game.beyondId))).toBe('LEVEL_SIZE_OUT_OF_RANGE');
    expect(await documents()).toEqual([]);
    const bible = await versions();
    const view = await start({ baseNumber: 0, size: { width: 20, length: 20, height: 4 } }, game.beyondId);
    expect(view).toMatchObject({ number: 1, outOfDate: false, sizeUsable: false, size: { width: null } });
    expect(view.layout!.pieces[0]!.size).toEqual([20, 0.25, 20]);
    expect(await versions()).toBe(bible);
});

it('a save is worked out and kept as the next number; the same again writes nothing; an older page is refused', async () => {
    const first = await start();
    const key = markerFor(first, game.itemId);
    const second = await save(first, (l) => ({
        pieces: [...l.pieces, piece('ownjar00001', [1, 1.00004, 1], { what: { shape: 'CYLINDER' }, pin: placed(2.00001, 0, 3) })],
        rules: [rule('ownrule0001', 'NEAR', key.id, 'ownjar00001', 2)],
    }));
    expect(second).toMatchObject({ number: 2, layout: { layoutNumber: 2, solver: { state: 'SOLVED' } } });
    // A tenth of a millimetre is what the file holds.
    expect(second.layout!.pieces.at(-1)).toMatchObject({ size: [1, 1, 1], pin: placed(2, 0, 3), solved: null });
    expect(await save(second)).toEqual(second);
    expect(await refusal(save(first))).toBe('VERSION_CONFLICT');
    await expect(save(first)).rejects.toMatchObject({ details: { currentNumber: 2, baseNumber: 1 } });
    expect((await documents()).map((d) => d.number)).toEqual([1, 2]);
    // Another seed is another arrangement, and the pin stays.
    const third = await save(second, (l) => ({ solver: { ...l.solver, seed: 2 } }));
    expect([third.number, third.layout!.pieces.at(-1)!.pin]).toEqual([3, placed(2, 0, 3)]);
});

it('two saves at once: one of them is refused, by the store itself', async () => {
    const first = await start();
    const moved = (x: number) => save(first, (l) => ({ pieces: [...l.pieces, piece('ownjar00001', [1, 1, 1], { pin: placed(x, 0, 0) })] }));
    const both = await Promise.all([refusal(moved(1)), refusal(moved(2))]);
    expect(both.sort()).toEqual(['VERSION_CONFLICT', 'nothing']);
    expect((await documents()).map((d) => d.number)).toEqual([1, 2]);
});

it('the store compares the base under its own lock, and only when one is named', async () => {
    const store = (baseNumber: number | null, n: number) =>
        runInWorkspaceContext(ctx, (db) => storeGameDocumentInTx(db, ctx.workspaceId, game.gameId, { kind: 'LAYOUT', levelElementId: game.levelId, formatVersion: 1, body: JSON.stringify({ n }), baseNumber })).then((r) => r.document.number);
    expect(await store(0, 1)).toBe(1);
    expect([await refusal(store(0, 2)), await refusal(store(2, 2))]).toEqual(['VERSION_CONFLICT', 'VERSION_CONFLICT']);
    expect([await store(1, 2), await store(null, 3)]).toEqual([2, 3]);
    // What another release stored, or nobody can read, is said so, and can be begun again over.
    expect(await read()).toMatchObject({ number: 3, layout: null });
    expect(await refusal(saveLevelLayout(ctx, game.gameId, game.levelId, { baseNumber: 3, seed: 1, pieces: [], markers: [], rules: [] }))).toBe('LAYOUT_NOT_STARTED');
    expect((await start({ baseNumber: 3 })).number).toBe(4);
});

it('out of date when the level says something else, and brought up to date with every pin where it was', async () => {
    const first = await start();
    const door = first.layout!.markers.find((m) => m.type === 'EXIT')!;
    const pinned = await save(first, (l) => ({ markers: l.markers.map((m) => (m.id === door.id ? { ...m, pin: placed(0, 0, -20) } : m)) }));

    // Another entry, and the level's own words: nothing a place was worked out from.
    await updateElementFields(ctx, game.gameId, game.itemId, { baseVersion: 1, fields: [{ key: 'weight_kg', value: 3 }] });
    await updateElementFields(ctx, game.gameId, game.levelId, { baseVersion: 1, fields: [{ key: 'goal', value: 'Another goal.' }] });
    expect((await read()).outOfDate).toBe(false);

    await updateElementFields(ctx, game.gameId, game.levelId, { baseVersion: 2, fields: [{ key: 'width_metres', value: 20 }] });
    await deleteElement(ctx, game.gameId, game.itemId);
    const lampId = (await createElement(ctx, game.gameId, { kind: 'ITEM', name: 'A lamp' })).id;
    const link = await addRelation(ctx, game.gameId, { fromElementId: lampId, toElementId: game.levelId, type: 'found_in' });
    await saveRelationFields(ctx, game.gameId, link.id, { baseVersion: 1, fields: [{ key: 'amount', value: 3 }] });

    const old = await read();
    const key = first.layout!.markers.find((m) => m.type === 'PICKUP')!;
    expect(old).toMatchObject({ number: 2, outOfDate: true, update: { resized: true, removed: [key.id], added: [{ type: 'PICKUP', name: 'A lamp', amount: 3 }] } });
    expect(old.names[game.itemId]).toBeUndefined();
    // An entry that went does not stop the author from saving the rest.
    expect((await save(old, () => ({ rules: [rule('ownrule0001', 'NEAR', key.id, door.id, 5)] }))).number).toBe(3);

    const next = await start({ baseNumber: 3 });
    expect(next).toMatchObject({ number: 4, outOfDate: false, update: null });
    expect(next.layout!.pieces[0]!.size[0]).toBe(20);
    expect([next.layout!.markers.map((m) => m.elementId).includes(lampId), next.layout!.rules]).toEqual([true, []]);
    expect(next.layout!.markers.find((m) => m.id === door.id)!.pin).toEqual(pinned.layout!.markers.find((m) => m.id === door.id)!.pin);
});

it('a proposed place is decided one at a time, each a new number, and a save can neither make nor hide one', async () => {
    const first = await start();
    const [door, key] = [first.layout!.markers[1]!, first.layout!.markers[2]!];
    const proposedPin = { position: [1, 0, 2], rotation: [0, 0, 0, 1], receiptId: 'ckrcpt0000000000000000001' };
    // As a read-back of a tool will write one (15.3).
    const body: LevelLayout = { ...first.layout!, layoutNumber: 2, markers: first.layout!.markers.map((m) => (m.id === door.id || m.id === key.id ? { ...m, proposedPin } : m)) };
    await runInWorkspaceContext(ctx, (db) => storeGameDocumentInTx(db, ctx.workspaceId, game.gameId, { kind: 'LAYOUT', levelElementId: game.levelId, formatVersion: 1, body: layoutText(body), baseNumber: 1 }));
    const asked = await read();
    expect([asked.number, asked.outOfDate, markerFor(asked, game.itemId)]).toMatchObject([2, false, { pin: null, solved: key.solved, proposedPin }]);

    // The page's own save keeps it, and may not send one.
    const kept = await save(asked, (l) => ({ solver: { ...l.solver, seed: 9 } }));
    expect(markerFor(kept, game.itemId).proposedPin).toEqual(proposedPin);
    const forged = sent(kept) as { markers: object[] };
    await expect(saveLevelLayout(ctx, game.gameId, game.levelId, { ...forged, markers: forged.markers.map((m) => ({ ...m, proposedPin })) })).rejects.toThrow();

    const yes = await decideLayoutPin(ctx, game.gameId, game.levelId, { baseNumber: 3, id: key.id, decision: 'ACCEPT' });
    expect([yes.number, markerFor(yes, game.itemId)]).toMatchObject([4, { pin: { position: [1, 0, 2], scale: [1, 1, 1] }, solved: null, proposedPin: null }]);
    expect(yes.layout!.markers.find((m) => m.id === door.id)!.proposedPin).toEqual(proposedPin);
    const no = await decideLayoutPin(ctx, game.gameId, game.levelId, { baseNumber: 4, id: door.id, decision: 'REJECT' });
    expect([no.number, no.layout!.markers.find((m) => m.id === door.id)]).toMatchObject([5, { pin: null, proposedPin: null }]);
    expect(await refusal(decideLayoutPin(ctx, game.gameId, game.levelId, { baseNumber: 5, id: door.id, decision: 'ACCEPT' }))).toBe('NotFoundError');
});

it('a model is offered where an asset is what an entry is shown by, as high as the asset’s entry says', async () => {
    const make = async (name: string, height: number | null) => (await createElement(ctx, game.gameId, { kind: 'ASSET', name, fields: [{ key: 'asset_type', value: 'prop' }, ...(height ? [{ key: 'height_metres', value: height }] : [])] })).id;
    const [modelled, flat, unmade] = [await make('Key model', 0.3), await make('Flat model', null), await make('Nobody made it', 1)];
    for (const a of [modelled, flat, unmade]) await addRelation(ctx, game.gameId, { fromElementId: game.itemId, toElementId: a, type: 'shown_by' });
    const asset = await createGameAsset(ctx, game.gameId, { elementId: modelled });
    await createGameAsset(ctx, game.gameId, { elementId: flat });
    const view = await start();
    expect(view.assets.map((a) => [a.name, a.heightMetres, a.modelOf])).toEqual([['Key model', 0.3, [game.itemId]], ['Flat model', null, [game.itemId]]]);

    const next = await save(view, (l) => ({ pieces: [...l.pieces, piece('ownmodel001', [0.15, 0.3, 0.15], { what: { assetId: asset.id } })] }));
    expect(next.layout!.solver.state).toBe('SOLVED');
    // Its height moves the layout; that of an asset it does not name does not.
    await updateElementFields(ctx, game.gameId, unmade, { baseVersion: 1, fields: [{ key: 'height_metres', value: 2 }] });
    expect((await read()).outOfDate).toBe(false);
    await updateElementFields(ctx, game.gameId, modelled, { baseVersion: 1, fields: [{ key: 'height_metres', value: 0.6 }] });
    expect((await read()).outOfDate).toBe(true);
    expect((await start({ baseNumber: 2 })).layout!.pieces.at(-1)!.size).toEqual([0.3, 0.6, 0.3]);
});

it('a layout names this level’s things and nothing else, and what the start made stays what it is', async () => {
    const view = await start();
    const other = await seedGame(ctx, 'Another game');
    const door = view.layout!.markers.find((m) => m.type === 'EXIT')!;
    const own = { radius: 0, pin: null, solved: null, proposedPin: null } as const;
    const refusals = await Promise.all(
        ([
            (l) => ({ pieces: [...l.pieces, piece('ownmodel001', [1, 1, 1], { what: { assetId: 'casset0000000000000000009' } })] }),
            (l) => ({ markers: [...l.markers, { ...own, id: 'ownmark0001', type: 'PICKUP', elementId: other.itemId, relationId: null }] }),
            (l) => ({ markers: [...l.markers, { ...own, id: 'ownmark0001', type: 'EXIT', elementId: other.beyondId, relationId: other.doorId }] }),
            (l) => ({ markers: [...l.markers, { ...own, id: 'ownmark0001', type: 'SOUND', elementId: game.maraId, relationId: null }] }),
            (l) => ({ markers: l.markers.map((m) => (m.id === door.id ? { ...m, type: 'SOUND' as const } : m)) }),
            (l) => ({ pieces: l.pieces.map((p, i) => (i === 0 ? { ...p, size: [5, 0.25, 5] } : p)) }),
            (l) => ({ markers: [...l.markers, { ...own, id: `from${'0'.repeat(24)}`, type: 'SOUND', elementId: null, relationId: null }] }),
        ] as Array<(l: LevelLayout) => Partial<LevelLayout>>).map((change) => refusal(save(view, change))),
    );
    expect(refusals).toEqual(Array(7).fill('LAYOUT_NAMES_UNKNOWN'));
    expect(await refusal(save(view, () => ({ rules: [rule('ownrule0001', 'NEAR', door.id, 'nobody00001', 1)] })))).toBe('LAYOUT_REFUSED');
    // A second door on one link is the author's to add, and so is a place that stands for nothing; a wall may go.
    const next = await save(view, (l) => ({ pieces: l.pieces.slice(0, 4), markers: [...l.markers, { ...own, id: 'ownmark0001', type: 'EXIT', elementId: door.elementId, relationId: door.relationId }, { ...own, id: 'ownmark0002', type: 'SOUND', elementId: null, relationId: null }] }));
    expect([next.number, next.layout!.pieces.length, next.layout!.markers.length]).toEqual([2, 4, 5]);
    expect((await documents()).length).toBe(2);
});

describe('the routes', () => {
    const FILES = { layout: layoutRoute, start: startRoute, pins: pinsRoute };
    async function call(file: keyof typeof FILES, method: 'GET' | 'PUT' | 'POST', body?: object, at: { bookId?: string; elementId?: string } = {}) {
        const handler = (FILES[file] as unknown as Record<string, (r: NextRequest, c: { params: Promise<Record<string, string>> }) => Promise<Response>>)[method]!;
        const res = await handler(new NextRequest('http://localhost/x', { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.92' }, body: body && JSON.stringify(body) }), {
            params: Promise.resolve({ workspaceSlug: owner.workspaceSlug, bookId: game.gameId, elementId: game.levelId, ...at }),
        });
        return { status: res.status, body: (await res.json()) as LevelLayoutView & { error?: { details?: { reason?: string } } } };
    }
    const everyOne = async (at: { bookId?: string; elementId?: string } = {}) => [
        (await call('layout', 'GET', undefined, at)).status,
        (await call('start', 'POST', { baseNumber: 0 }, at)).status,
        (await call('layout', 'PUT', { baseNumber: 0, seed: 1, pieces: [], markers: [], rules: [] }, at)).status,
        (await call('pins', 'POST', { baseNumber: 0, id: 'ownmark0001', decision: 'ACCEPT' }, at)).status,
    ];

    it('answer for a level of a game', async () => {
        expect((await call('start', 'POST', { baseNumber: 0 })).body.number).toBe(1);
        const { status, body } = await call('layout', 'GET');
        expect([status, body.number, readLayout(layoutText(body.layout!))]).toEqual([200, 1, body.layout]);
        expect(await call('layout', 'PUT', sent(body, (l) => ({ solver: { ...l.solver, seed: 4 } })))).toMatchObject({ status: 200, body: { number: 2 } });
        expect(await call('layout', 'PUT', sent(body))).toMatchObject({ status: 409, body: { error: { details: { reason: 'VERSION_CONFLICT' } } } });
        expect((await call('pins', 'POST', { baseNumber: 2, id: 'ownmark0001', decision: 'ACCEPT' })).status).toBe(404);
        expect((await call('start', 'POST', { baseNumber: 2, surprise: 1 })).status).toBe(400);
    });

    it('are a 404 for a novel, for an entry that is no level, and for a level of another game', async () => {
        const novel = await createBook(ctx, { title: 'A novel' });
        const other = await seedGame(ctx, 'Another game');
        for (const at of [{ bookId: novel.id }, { elementId: game.itemId }, { elementId: other.levelId }]) expect(await everyOne(at)).toEqual([404, 404, 404, 404]);
        expect(await documents()).toEqual([]);
    });

    it('are a 404 wherever the tools are not offered, and nothing is written', async () => {
        const kept = { ...process.env };
        for (const e of [{ ...ONLINE }, { ...LOCAL_LANE, GAME: 'off' }, { ...LOCAL_LANE, INKQUISITOR_LOCAL_TEST_LANE: undefined, NODE_ENV: 'production', APP_URL: 'http://localhost:3000', NEXTAUTH_URL: 'http://localhost:3000' }] as Array<Record<string, string | undefined>>) {
            for (const [k, v] of Object.entries(e)) {
                if (v === undefined) delete process.env[k];
                else Object.assign(process.env, { [k]: v });
            }
            expect(await everyOne()).toEqual([404, 404, 404, 404]);
            for (const k of Object.keys(e)) {
                if (kept[k] === undefined) delete process.env[k];
                else Object.assign(process.env, { [k]: kept[k] });
            }
        }
        expect(await documents()).toEqual([]);
    });
});
