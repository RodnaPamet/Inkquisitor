/**
 * A game's four maps against a real PostgreSQL (12.6, D74):
 *
 *   - which project has which: a book asked for a game's map is answered the 404 an unknown map gets and its save is
 *     refused by name, and no map row is ever made; a game has all seven;
 *   - a map takes its own kinds alone;
 *   - where the author puts a node is where it stays (these maps are free);
 *   - what a way needs, how many, and that it is broken are read from the bible beside the rows: changing one changes the
 *     words and no row, no version and no snapshot;
 *   - "and back again" writes two relations or none;
 *   - what is one step away: counted whole, given fifty at a time, never another project's;
 *   - a share link shows no row id, and not what a way needs;
 *   - a full map saves and reads in the statements a small one takes.
 */
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createElement, deleteElement, getElement, updateElement } from '@/app-layer/usecases/bible-elements';
import { loadElementPage } from '@/app-layer/usecases/bible-pages';
import { addRelation, relateElements, saveRelationFields } from '@/app-layer/usecases/bible-relations';
import { getMapNeighbours } from '@/app-layer/usecases/map-neighbours';
import { recordPresence } from '@/app-layer/usecases/presence';
import { createShareLink, openShareLink } from '@/app-layer/usecases/share-links';
import { getMapSnapshot, getStoryMap, listMapSnapshots, restoreMapSnapshot, saveStoryMap } from '@/app-layer/usecases/story-maps';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { MAP_NEIGHBOURS_MAX, MAX_MAP_EDGES, MAX_MAP_NODES } from '@/lib/canvas/limits';
import { GAME_MAP_KINDS, MAP_ELEMENT_KINDS, mapKindSlug, mapsForMedium } from '@/lib/canvas/map-kinds';
import { seedGame, type SeededGame } from '../helpers/game-bible';
import { countStatements } from '../helpers/statement-count';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(300_000);

const gameWas = process.env.GAME;
let ctx: WorkspaceRequestContext;
let game: SeededGame;
let bookId: string;
let characterId: string;

beforeAll(async () => {
    process.env.GAME = 'on';
    ctx = workspaceCtx(await createAccount({ workspaceName: 'Game maps' }));
    game = await seedGame(ctx);
    bookId = (await createBook(ctx, { title: 'A novel' })).id;
    characterId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ilse' })).id;
});
afterAll(async () => {
    if (gameWas === undefined) delete process.env.GAME;
    else process.env.GAME = gameWas;
    await prisma.$disconnect();
});

async function refusal(p: Promise<unknown>): Promise<{ status: number; reason?: string }> {
    try {
        await p;
    } catch (err) {
        const e = err as { status?: number; details?: { reason?: string } };
        return { status: e.status ?? 0, ...(e.details?.reason ? { reason: e.details.reason } : {}) };
    }
    throw new Error('expected a refusal');
}

const node = (elementId: string, x = 0, y = 0) => ({ elementId, x, y, w: 220, h: 88, lane: null });
const save = (project: string, slug: string, expectedVersion: number, nodes: unknown[], edges: unknown[] = []) => saveStoryMap(ctx, project, slug, { expectedVersion, nodes, edges, freeform: [] });
/** Everything a map stores, as rows: its version, its nodes and edges with their stamps, and its snapshots. */
async function stored(project: string) {
    const where = { map: { bookId: project } };
    return {
        maps: await prisma.storyMap.findMany({ where: { bookId: project }, orderBy: { kind: 'asc' } }),
        nodes: await prisma.mapNode.findMany({ where, orderBy: { id: 'asc' } }),
        edges: await prisma.mapEdge.findMany({ where, orderBy: { id: 'asc' } }),
        snapshots: await prisma.mapSnapshot.findMany({ where, orderBy: { id: 'asc' }, select: { id: true, version: true, snapshot: true } }),
    };
}

describe('which project has which map', () => {
    it.each(GAME_MAP_KINDS)('%s: a book is told there is no such map, on every read, and its save and restore are refused by name', async (kind) => {
        const slug = mapKindSlug(kind);
        for (const read of [getStoryMap(ctx, bookId, slug), listMapSnapshots(ctx, bookId, slug), getMapSnapshot(ctx, bookId, slug, 1), getMapNeighbours(ctx, bookId, slug, characterId)]) {
            expect((await refusal(read)).status).toBe(404);
        }
        expect(await refusal(save(bookId, slug, 0, []))).toEqual({ status: 400, reason: 'MAP_NOT_IN_MEDIUM' });
        expect(await refusal(restoreMapSnapshot(ctx, bookId, slug, 1, { expectedVersion: 1 }))).toEqual({ status: 400, reason: 'MAP_NOT_IN_MEDIUM' });
        expect(await refusal(createShareLink(ctx, bookId, { subject: 'MAP', mapKind: kind }))).toEqual({ status: 400, reason: 'MAP_KIND_INVALID' });
        expect((await refusal(recordPresence(ctx, bookId, `map:${kind}`))).status).toBeGreaterThanOrEqual(400);
        expect(await prisma.storyMap.count({ where: { bookId, kind } })).toBe(0);
    });

    it('a book keeps its three; a game has them and its own four, each empty at version 0 until its first save', async () => {
        const made = (await createBook(ctx, { title: 'Seven maps', medium: 'GAME' })).id;
        for (const kind of mapsForMedium('BOOK')) expect(await getStoryMap(ctx, bookId, mapKindSlug(kind))).toMatchObject({ kind, version: 0, nodes: [] });
        for (const kind of mapsForMedium('GAME')) expect(await getStoryMap(ctx, made, mapKindSlug(kind))).toMatchObject({ kind, version: 0, nodes: [], edges: [] });
        expect(await prisma.storyMap.count({ where: { bookId: made } })).toBe(0);
        expect((await refusal(getStoryMap(ctx, made, 'asset-use'))).status).toBe(404);
        await recordPresence(ctx, made, 'map:PROGRESSION');
    });

    it('a map takes its own kinds: a character on “what opens what” is refused, and nothing is written', async () => {
        expect(await refusal(save(game.gameId, 'progression', 0, [node(game.levelId), node(game.maraId, 300)]))).toEqual({ status: 400, reason: 'KIND_NOT_ON_MAP' });
        expect(await refusal(save(game.gameId, 'level-flow', 0, [node(game.itemId)]))).toEqual({ status: 400, reason: 'KIND_NOT_ON_MAP' });
        expect(await prisma.storyMap.count({ where: { bookId: game.gameId } })).toBe(0);
    });
});

describe('where the author puts a node is where it stays', () => {
    it('a node moved on a game’s map comes back where it was let go, in the next read and from its history', async () => {
        const g = await seedGame(ctx, 'Moved');
        const first = await save(g.gameId, 'level-flow', 0, [node(g.levelId, 10, 20), node(g.beyondId, 400, 20)], [{ relationId: g.doorId, sourceElementId: g.levelId, targetElementId: g.beyondId }]);
        const moved = await save(g.gameId, 'level-flow', first.map.version, [node(g.levelId, -731, 1204), node(g.beyondId, 400, 20)], [{ relationId: g.doorId, sourceElementId: g.levelId, targetElementId: g.beyondId }]);
        expect(moved.map.nodes.find((n) => n.elementId === g.levelId)).toMatchObject({ x: -731, y: 1204, lane: null });
        expect((await getStoryMap(ctx, g.gameId, 'level-flow')).nodes.find((n) => n.elementId === g.levelId)).toMatchObject({ x: -731, y: 1204 });
        // The bible holds no place: no order, no version of the level.
        expect(await prisma.bibleElement.findUniqueOrThrow({ where: { id: g.levelId }, select: { orderRank: true } })).toEqual({ orderRank: null });
        await restoreMapSnapshot(ctx, g.gameId, 'level-flow', 1, { expectedVersion: 2 });
        expect((await getStoryMap(ctx, g.gameId, 'level-flow')).nodes.find((n) => n.elementId === g.levelId)).toMatchObject({ x: 10, y: 20 });
    });
});

describe('what a way needs is the bible’s, never the map’s', () => {
    let g: SeededGame;
    const door = async () => (await getStoryMap(ctx, g.gameId, 'level-flow')).edges.find((e) => e.relationId === g.doorId)!;
    beforeAll(async () => {
        g = await seedGame(ctx, 'Doors');
        await save(g.gameId, 'level-flow', 0, [node(g.levelId), node(g.beyondId, 400)], [{ relationId: g.doorId, sourceElementId: g.levelId, targetElementId: g.beyondId }]);
    });

    it('is shown with the names as they stand, on the map and in the picture on the level’s page; a figure is shown as it is written', async () => {
        const shown = await door();
        expect(shown.needs).toContain('Bell Key');
        expect(shown.needs).toContain('Deep Breath');
        expect(shown).not.toHaveProperty('broken');
        const page = await loadElementPage(ctx, g.gameId, g.levelId);
        const picture = page.maps.find((m) => m.map.kind === 'LEVEL_FLOW')!.map;
        expect(picture.edges[0].needs).toBe(shown.needs);
        expect(picture.relations).toEqual([]);
        const found = await prisma.bibleRelation.findFirstOrThrow({ where: { bookId: g.gameId, type: 'found_in' } });
        const p = await save(g.gameId, 'progression', 0, [node(g.itemId), node(g.levelId, 400)], [{ relationId: found.id, sourceElementId: g.itemId, targetElementId: g.levelId }]);
        expect(p.map.edges).toEqual([expect.objectContaining({ relationId: found.id, amount: '1' })]);
        expect(p.map.edges[0]).not.toHaveProperty('needs');
    });

    it('changing it, or the name of what it needs, changes the words and no row: no version, no snapshot', async () => {
        const before = await stored(g.gameId);
        const { versionNumber } = await prisma.bibleRelationVersion.findFirstOrThrow({ where: { relationId: g.doorId }, orderBy: { versionNumber: 'desc' } });
        await saveRelationFields(ctx, g.gameId, g.doorId, { baseVersion: versionNumber, fields: [{ key: 'needs', value: { all: [{ is: 'HAS', id: g.itemId, atLeast: 1 }] } }] });
        expect((await door()).needs).not.toContain('Deep Breath');
        await updateElement(ctx, g.gameId, g.itemId, { baseVersion: (await getElement(ctx, g.gameId, g.itemId)).versionNumber, name: 'Green Key' });
        expect((await door()).needs).toContain('Green Key');
        expect((await door()).needs).not.toContain('Bell Key');
        expect(await stored(g.gameId)).toEqual(before);
        // A save of the same map after the change is still no change.
        const again = await save(g.gameId, 'level-flow', 1, [node(g.levelId), node(g.beyondId, 400)], [{ relationId: g.doorId, sourceElementId: g.levelId, targetElementId: g.beyondId }]);
        expect([again.saved, again.map.version]).toEqual([false, 1]);
        expect(JSON.stringify((await stored(g.gameId)).snapshots)).not.toContain('Key');
    });

    it('deleting what a door needs shows the door broken on the next read, and the map it is on does not move', async () => {
        const before = await prisma.storyMap.findFirstOrThrow({ where: { bookId: g.gameId, kind: 'LEVEL_FLOW' } });
        await deleteElement(ctx, g.gameId, g.itemId);
        const shown = await door();
        expect(shown.broken).toBe(true);
        expect(shown.needs).toBeTruthy();
        expect(shown.needs).not.toContain('Green Key');
        expect(await prisma.storyMap.findFirstOrThrow({ where: { bookId: g.gameId, kind: 'LEVEL_FLOW' } })).toEqual(before);
        // The item WAS on the other map: that one moved, once, as any deletion moves the map it is drawn on.
        expect((await prisma.storyMap.findFirstOrThrow({ where: { bookId: g.gameId, kind: 'PROGRESSION' } })).version).toBe(2);
    });
});

describe('and back again', () => {
    const levels = async (title: string) => {
        const id = (await createBook(ctx, { title, medium: 'GAME' })).id;
        const make = async (name: string) => (await createElement(ctx, id, { kind: 'LEVEL', name })).id;
        return { id, a: await make('Nave'), b: await make('Crypt') };
    };
    const written = async (id: string) => ({
        relations: (await prisma.bibleRelation.findMany({ where: { bookId: id }, orderBy: { createdAt: 'asc' } })).map((r) => [r.type, r.fromElementId, r.toElementId]),
        versions: await prisma.bibleRelationVersion.count({ where: { bookId: id } }),
    });

    it('writes two relations, one each way, each with its first version and its audit row', async () => {
        const { id, a, b } = await levels('Both ways');
        const made = await relateElements(ctx, id, { fromElementId: a, toElementId: b, type: 'leads_to', andBack: true });
        expect([made.relation.fromElementId, made.back!.fromElementId, made.back!.toElementId]).toEqual([a, b, a]);
        expect(await written(id)).toEqual({ relations: [['leads_to', a, b], ['leads_to', b, a]], versions: 2 });
        const audits = await prisma.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, entityId: { in: [made.relation.id, made.back!.id] } }, orderBy: { createdAt: 'asc' } });
        expect(audits.map((r) => r.entityId)).toEqual([made.relation.id, made.back!.id]);
        // Each way keeps its own condition.
        const key = (await createElement(ctx, id, { kind: 'ITEM', name: 'Rope' })).id;
        await saveRelationFields(ctx, id, made.back!.id, { baseVersion: 1, fields: [{ key: 'needs', value: { all: [{ is: 'HAS', id: key, atLeast: 1 }] } }] });
        const edges = [made.relation, made.back!].map((r) => ({ relationId: r.id, sourceElementId: r.fromElementId, targetElementId: r.toElementId }));
        const { map } = await save(id, 'level-flow', 0, [node(a), node(b, 400)], edges);
        expect(map.edges.map((e) => [e.sourceElementId === a, e.needs !== undefined]).sort()).toEqual([[false, true], [true, false]]);
    });

    it('or none: a way back that is there already refuses both, and so does a type that is not made both ways', async () => {
        const { id, a, b } = await levels('Neither');
        await addRelation(ctx, id, { fromElementId: b, toElementId: a, type: 'leads_to' });
        const before = await written(id);
        const audits = () => prisma.auditLog.count({ where: { workspaceId: ctx.workspaceId } });
        const auditsBefore = await audits();
        expect(await refusal(relateElements(ctx, id, { fromElementId: a, toElementId: b, type: 'leads_to', andBack: true }))).toEqual({ status: 409, reason: 'RELATION_EXISTS' });
        expect(await refusal(relateElements(ctx, id, { fromElementId: a, toElementId: b, type: 'opens', andBack: true }))).toEqual({ status: 400, reason: 'RELATION_TYPE_NOT_ALLOWED' });
        expect(await written(id)).toEqual(before);
        expect(await audits()).toBe(auditsBefore);
    });

    it('two people drawing it at once make two relations, not four', async () => {
        const { id, a, b } = await levels('At once');
        const both = await Promise.allSettled([
            relateElements(ctx, id, { fromElementId: a, toElementId: b, type: 'leads_to', andBack: true }),
            relateElements(ctx, id, { fromElementId: b, toElementId: a, type: 'leads_to', andBack: true }),
        ]);
        expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
        const lost = both.find((r) => r.status === 'rejected') as PromiseRejectedResult;
        expect((lost.reason as { status: number }).status).toBe(409);
        expect((await written(id)).relations).toHaveLength(2);
    });
});

describe('what is one step away', () => {
    it('counts every entry the map draws and does not hold, gives the first fifty by name with their links, and never one the map does not draw', async () => {
        const id = (await createBook(ctx, { title: 'A hub', medium: 'GAME' })).id;
        const hub = (await createElement(ctx, id, { kind: 'LEVEL', name: 'Hub' })).id;
        const fights: string[] = [];
        for (let i = 0; i < MAP_NEIGHBOURS_MAX + 5; i++) {
            const e = (await createElement(ctx, id, { kind: 'ENCOUNTER', name: `Fight ${String(i).padStart(2, '0')}` })).id;
            await addRelation(ctx, id, { fromElementId: hub, toElementId: e, type: 'holds' });
            fights.push(e);
        }
        const item = (await createElement(ctx, id, { kind: 'ITEM', name: 'Aardvark' })).id;
        await addRelation(ctx, id, { fromElementId: item, toElementId: hub, type: 'opens' });
        // Two steps away, and unrelated: neither is offered.
        await createElement(ctx, id, { kind: 'LEVEL', name: 'Alone' });

        await save(id, 'level-flow', 0, [node(hub), node(fights[0], 400)]);
        const near = await getMapNeighbours(ctx, id, 'level-flow', hub);
        expect(near.total).toBe(MAP_NEIGHBOURS_MAX + 4);
        expect(near.entries.map((e) => e.id)).toEqual(fights.slice(1, MAP_NEIGHBOURS_MAX + 1));
        expect(new Set(near.relations.map((r) => r.targetElementId))).toEqual(new Set(near.entries.map((e) => e.id)));
        // On the other map the item is the one step, and the fights are not that map's.
        expect((await getMapNeighbours(ctx, id, 'progression', hub)).entries.map((e) => e.name)).toEqual(['Aardvark']);
        // The count does not grow the work.
        const [many, one] = [(await countStatements(() => getMapNeighbours(ctx, id, 'level-flow', hub))).count, (await countStatements(() => getMapNeighbours(ctx, id, 'progression', hub))).count];
        expect(many).toBe(one);
    });

    it('is a 404 for an entry of another project, one the map does not draw, and a story’s map', async () => {
        expect((await refusal(getMapNeighbours(ctx, game.gameId, 'level-flow', characterId))).status).toBe(404);
        expect((await refusal(getMapNeighbours(ctx, game.gameId, 'level-flow', game.itemId))).status).toBe(404);
        expect((await refusal(getMapNeighbours(ctx, game.gameId, 'relationship', game.maraId))).status).toBe(404);
        expect((await refusal(getMapNeighbours(ctx, game.gameId, 'asset-use', game.levelId))).status).toBe(404);
    });
});

describe('a share link to a game’s map', () => {
    it('shows names and links, no row id, and not what a way needs; made with relation notes it says so there', async () => {
        const g = await seedGame(ctx, 'Shared');
        await save(g.gameId, 'level-flow', 0, [node(g.levelId), node(g.beyondId, 400)], [{ relationId: g.doorId, sourceElementId: g.levelId, targetElementId: g.beyondId }]);
        const open = async (over: Record<string, unknown> = {}) => {
            const { url } = await createShareLink(ctx, g.gameId, { subject: 'MAP', mapKind: 'LEVEL_FLOW', ...over });
            const view = await openShareLink('anon', new URL(url).hash.slice(3));
            if (view.subject !== 'MAP') throw new Error('expected a map');
            const text = JSON.stringify(view);
            for (const id of [g.gameId, g.levelId, g.beyondId, g.itemId, g.abilityId, g.doorId, ctx.workspaceId]) expect(text).not.toContain(id);
            return { view, text };
        };
        const plain = await open();
        expect(plain.view.mapKind).toBe('LEVEL_FLOW');
        expect(plain.view.map.nodes.map((n) => n.element.name).sort()).toEqual(['The Bell Gallery', 'The Drowned Vault']);
        expect(plain.view.map.edges).toEqual([{ relationId: 'e1', sourceElementId: expect.any(String), targetElementId: expect.any(String), type: 'leads_to', label: 'leads to' }]);
        expect(plain.text).not.toContain('Bell Key');
        expect((await open({ includeRelationNotes: true })).text).toContain('Bell Key');
    });
});

describe('at the map’s bounds', () => {
    it.each(GAME_MAP_KINDS)('%s: 500 nodes and 1,500 edges save and read back, in the statements 50 take', async (kind) => {
        const kinds = MAP_ELEMENT_KINDS[kind];
        const slug = mapKindSlug(kind);
        const fill = async (n: number, m: number) => {
            const id = (await createBook(ctx, { title: `${kind} ${n}`, medium: 'GAME' })).id;
            const at = `${id}-`;
            await prisma.bibleElement.createMany({ data: Array.from({ length: n }, (_, i) => ({ id: `${at}${i}`, workspaceId: ctx.workspaceId, bookId: id, kind: kinds[i % kinds.length], name: `Entry ${i}`, slug: `entry-${i}` })) });
            const pair = (i: number) => ({ from: `${at}${i % n}`, to: `${at}${((i % n) + 1 + Math.floor(i / n)) % n}` });
            await prisma.bibleRelation.createMany({ data: Array.from({ length: m }, (_, i) => ({ id: `${at}r${i}`, workspaceId: ctx.workspaceId, bookId: id, fromElementId: pair(i).from, toElementId: pair(i).to, type: 'related_to', symmetric: true })) });
            const nodes = Array.from({ length: n }, (_, i) => node(`${at}${i}`, i * 10, i * 7));
            const edges = Array.from({ length: m }, (_, i) => ({ relationId: `${at}r${i}`, sourceElementId: pair(i).from, targetElementId: pair(i).to }));
            const { count: saved } = await countStatements(() => save(id, slug, 0, nodes, edges));
            const { result: view, count: read } = await countStatements(() => getStoryMap(ctx, id, slug));
            expect([view.nodes.length, view.edges.length]).toEqual([n, m]);
            expect(view.nodes.find((x) => x.elementId === `${at}3`)).toMatchObject({ x: 30, y: 21 });
            return { saved, read };
        };
        const small = await fill(50, 150);
        expect(await fill(MAX_MAP_NODES, MAX_MAP_EDGES)).toEqual(small);
    });
});
