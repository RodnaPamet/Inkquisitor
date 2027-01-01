/**
 * A game's four maps, as pure code (12.6, D74): which maps a project has, what each draws and how it is arranged; that a
 * condition and a figure are shown and never saved; what an arrow between two levels, and between a level and a quest,
 * may become; and where a card's neighbours go. A book's three maps are named beside them wherever a change here could
 * reach one.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { rowsToTldraw, tldrawToRows, type GraphRows } from '@/components/canvas/tldraw/serializer';
import { edgeLookFor } from '@/components/canvas/tldraw/edge-looks';
import { EDGE_WORDS_HEIGHT, PLAIN_EDGE, edgeDrawing, edgeLineGeometry, freeLane } from '@/components/canvas/tldraw/story-edge-shape';
import { BOOK_KINDS, INTERVIEWABLE_GAME_KINDS, SHIPPED_GAME_KINDS, isInterviewableKind, isOrderedKind, kindInMedium } from '@/lib/bible/kinds';
import { getTemplate } from '@/lib/bible/templates';
import { relationOptionsFor } from '@/lib/bible/ui-model';
import { jobOf } from '@/lib/canvas/auto-layout-worker';
import { computeAutoLayout } from '@/lib/canvas/canvas-auto-layout';
import { buildMapDisplay, edgeLookOf } from '@/lib/canvas/display';
import { MAX_MAP_EDGES, MAX_MAP_NODES, NODE_DEFAULT_H, NODE_DEFAULT_W } from '@/lib/canvas/limits';
import {
    GAME_MAP_DIRECTION,
    GAME_MAP_KINDS,
    GAME_MAP_RANK_GAP,
    MAP_ELEMENT_KINDS,
    SHIPPED_MAP_KINDS,
    isGameMap,
    mapInMedium,
    mapKindFromSlug,
    mapKindSlug,
    mapLayoutMode,
    mapsDrawingKind,
    mapsForMedium,
} from '@/lib/canvas/map-kinds';
import { canonicalMapState, parseMapState, serialiseMapState } from '@/lib/canvas/map-state';
import { placesAround, type PlacedBox } from '@/lib/canvas/place-around';
import { offersWayBack, relationPickerChoices, sameFromBothEnds } from '@/lib/canvas/relation-picker';
import { randomGraph, rng } from '../../helpers/random-graph';

const WORDS = { needs: (what: string) => `needs ${what}`, broken: 'broken' };
const BADGE = { notAssessed: 'Not assessed', percent: (n: number) => `${n}%` };

describe('which maps a project has', () => {
    it('a book exactly its three, a game those three and its own four', () => {
        expect(mapsForMedium('BOOK')).toEqual(['RELATIONSHIP', 'PLOT', 'TIMELINE']);
        expect(mapsForMedium('GAME')).toEqual(['RELATIONSHIP', 'PLOT', 'TIMELINE', 'LOOP', 'PROGRESSION', 'LEVEL_FLOW', 'QUEST_FLOW']);
        for (const kind of SHIPPED_MAP_KINDS) expect([kind, mapInMedium(kind, 'BOOK'), mapInMedium(kind, 'GAME')]).toEqual([kind, !isGameMap(kind), true]);
    });

    it('each has its URL, its kinds and its direction, and every kind it draws is a shipped game kind with no story order', () => {
        const table = GAME_MAP_KINDS.map((k) => [k, mapKindSlug(k), MAP_ELEMENT_KINDS[k], GAME_MAP_DIRECTION[k], mapLayoutMode(k)]);
        expect(table).toEqual([
            ['LOOP', 'loop', ['CORE_LOOP', 'SYSTEM', 'MECHANIC', 'RESOURCE'], 'LR', 'free'],
            ['PROGRESSION', 'progression', ['ABILITY', 'ITEM', 'LEVEL', 'QUEST'], 'TB', 'free'],
            ['LEVEL_FLOW', 'level-flow', ['LEVEL', 'ENCOUNTER'], 'LR', 'free'],
            ['QUEST_FLOW', 'quests', ['QUEST', 'ENCOUNTER'], 'TB', 'free'],
        ]);
        for (const k of GAME_MAP_KINDS) {
            expect(mapKindFromSlug(mapKindSlug(k))).toBe(k);
            for (const kind of MAP_ELEMENT_KINDS[k]) {
                expect((SHIPPED_GAME_KINDS as readonly string[]).includes(kind)).toBe(true);
                expect([kindInMedium('BOOK', kind), isOrderedKind(kind)]).toEqual([false, false]);
            }
        }
        // No story kind is on a game's map, so a book's entry page asks for the maps it always did.
        for (const kind of BOOK_KINDS) expect(mapsDrawingKind(kind).filter(isGameMap)).toEqual([]);
        expect(mapsDrawingKind('LEVEL')).toEqual(['PROGRESSION', 'LEVEL_FLOW']);
    });

    it('its name, what it is about and its empty line are in the game’s catalogue, and in no other', () => {
        const game = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'messages/game/en.json'), 'utf8')) as { maps: Record<string, Record<string, string>> };
        const story = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'messages/en.json'), 'utf8')) as { canvas: { kinds: Record<string, string> } };
        for (const part of ['kinds', 'about', 'emptyOf']) expect(Object.keys(game.maps[part])).toEqual([...GAME_MAP_KINDS]);
        expect(Object.keys(story.canvas.kinds)).toEqual([...mapsForMedium('BOOK')]);
    });

    it('every kind its maps draw can be asked about (12.5: each game kind has its craft pack), so Grill this waits on none', () => {
        expect(GAME_MAP_KINDS.flatMap((k) => [...MAP_ELEMENT_KINDS[k]]).filter((k) => !isInterviewableKind(k))).toEqual([]);
        expect([...INTERVIEWABLE_GAME_KINDS]).toEqual([...SHIPPED_GAME_KINDS]);
    });
});

describe('the words of lines that go the same way', () => {
    /** The box a line's words take, as the shape draws it: held at `label`, the whole of it on `side`. */
    const box = (d: ReturnType<typeof edgeDrawing>, w: number, h: number) => {
        const [cx, cy] = [d.label.x + (d.side.x * w) / 2, d.label.y + (d.side.y * h) / 2];
        return { left: cx - w / 2, right: cx + w / 2, top: cy - h / 2, bottom: cy + h / 2 };
    };
    const apart = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => a.right <= b.left + 1e-9 || b.right <= a.left + 1e-9 || a.bottom <= b.top + 1e-9 || b.bottom <= a.top + 1e-9;

    it('never share a place, at any angle and any length of line, however much each says', () => {
        for (let degrees = 0; degrees < 360; degrees += 5) {
            for (const length of [1, 40, 180, 900]) {
                const [dx, dy] = [Math.cos((degrees * Math.PI) / 180) * length, Math.sin((degrees * Math.PI) / 180) * length];
                const boxes = [0, 1, 2, 3].flatMap((lane) => [[180, EDGE_WORDS_HEIGHT], [40, 16]].map(([w, h]) => ({ lane, box: box(edgeDrawing({ dx, dy, directed: true, lane }), w, h) })));
                for (const a of boxes) for (const b of boxes) if (a.lane !== b.lane) expect([degrees, length, a.lane, b.lane, apart(a.box, b.box)]).toEqual([degrees, length, a.lane, b.lane, true]);
            }
        }
    });

    it('the first is where every one-way line’s words were, the line itself is the same for all of them, and a line with no direction has no lanes', () => {
        const first = edgeDrawing({ dx: 300, dy: 0, directed: true });
        expect(edgeDrawing({ dx: 300, dy: 0, directed: true, lane: 0 })).toEqual(first);
        const second = edgeDrawing({ dx: 300, dy: 0, directed: true, lane: 1 });
        expect({ ...second, label: first.label }).toEqual(first);
        // Running right the words are under the line and go on down; running left they are over it and go on up, away from the way back.
        expect(second.label).toEqual({ x: first.label.x, y: first.label.y + EDGE_WORDS_HEIGHT });
        const left = [0, 1].map((lane) => edgeDrawing({ dx: -300, dy: 0, directed: true, lane }).label);
        expect(left[1]).toEqual({ x: left[0].x, y: left[0].y - EDGE_WORDS_HEIGHT });
        // Running down or up they go on towards the line's end.
        expect(edgeDrawing({ dx: 0, dy: 300, directed: true, lane: 1 }).label.y - edgeDrawing({ dx: 0, dy: 300, directed: true }).label.y).toBe(EDGE_WORDS_HEIGHT);
        expect(edgeDrawing({ dx: 0, dy: -300, directed: true, lane: 1 }).label.y - edgeDrawing({ dx: 0, dy: -300, directed: true }).label.y).toBe(-EDGE_WORDS_HEIGHT);
        expect(edgeDrawing({ dx: 300, dy: 40, directed: false, lane: 3 })).toEqual(edgeDrawing({ dx: 300, dy: 40, directed: false }));
        expect(PLAIN_EDGE.lane).toBe(0);
    });

    it('the next lane is the first one free', () => {
        expect([freeLane([]), freeLane([0]), freeLane([0, 1]), freeLane([1]), freeLane([0, 2]), freeLane([2, 0, 1, 0])]).toEqual([0, 1, 2, 0, 1, 3]);
    });
});

describe('the round trip, for each new map', () => {
    const SEEDS = Array.from({ length: 12 }, (_, i) => 0x126 + i);

    it.each(GAME_MAP_KINDS.flatMap((k, i) => SEEDS.map((s) => [k, s + i * 100] as const)))('%s, seed %i: rows → tldraw → rows is the identity, whatever its edges show', (kind, seed) => {
        const next = rng(seed);
        const { rows: drawn, freeform } = randomGraph(next);
        // A free map's nodes carry no lane (`drawnNodes`).
        const rows: GraphRows = { nodes: drawn.nodes.map((n) => ({ ...n, lane: null })), edges: drawn.edges };
        const facts = rows.edges.map((e) => ({ relationId: e.relationId, label: 'leads to', ...(next() < 0.5 ? { needs: `Key ${Math.floor(next() * 99)}` } : {}), ...(next() < 0.2 ? { broken: true as const } : {}), ...(next() < 0.3 ? { amount: '3' } : {}) }));
        const kinds = MAP_ELEMENT_KINDS[kind];
        const display = buildMapDisplay(
            rows.nodes.map((n, i) => ({ elementId: n.elementId, element: { name: `Entry ${i}`, kind: kinds[i % kinds.length], customLabel: null, filledFieldCount: 1, fieldCount: 4 } })),
            facts,
            {},
            BADGE,
            WORDS,
        );
        const graph = rowsToTldraw(rows, display, freeform);
        expect(tldrawToRows(graph)).toEqual(rows);
        // Nothing an edge shows is in what a save sends, or in a snapshot: one with other words is the same map.
        expect(JSON.stringify(tldrawToRows(graph))).not.toMatch(/needs|broken|leads to/);
        const other = rowsToTldraw(rows, buildMapDisplay([], facts.map((f) => ({ ...f, needs: 'something else' })), {}, BADGE, WORDS), freeform);
        const snapshot = serialiseMapState({ ...tldrawToRows(graph), freeform });
        expect(serialiseMapState({ ...tldrawToRows(other), freeform })).toBe(snapshot);
        expect(parseMapState(snapshot)).toEqual(canonicalMapState({ ...rows, freeform }));
    });

    it('at 500 nodes and 1,500 edges the work is linear in the map, looks and all', () => {
        const mapOf = (n: number, m: number): GraphRows => ({
            nodes: Array.from({ length: n }, (_, i) => ({ elementId: `el${i}`, x: i * 10, y: 0, w: 220, h: 88, lane: null })),
            edges: Array.from({ length: m }, (_, i) => ({ relationId: `rel${i}`, sourceElementId: `el${i % n}`, targetElementId: `el${(i % n + 1 + Math.floor(i / n)) % n}` })),
        });
        const work = (rows: GraphRows) => {
            const adds = jest.spyOn(Set.prototype, 'add');
            const sets = jest.spyOn(Map.prototype, 'set');
            const gets = jest.spyOn(Map.prototype, 'get');
            try {
                const display = buildMapDisplay([], rows.edges.map((e) => ({ relationId: e.relationId, label: 'leads to', needs: 'a key' })), {}, BADGE, WORDS);
                const back = tldrawToRows(rowsToTldraw(rows, display));
                for (const e of rows.edges) edgeLookFor(display, e.relationId);
                const calls = adds.mock.calls.length + sets.mock.calls.length + gets.mock.calls.length;
                adds.mockRestore();
                sets.mockRestore();
                gets.mockRestore();
                expect(back).toEqual(rows);
                return calls;
            } finally {
                jest.restoreAllMocks();
            }
        };
        const half = work(mapOf(MAX_MAP_NODES / 2, MAX_MAP_EDGES / 2));
        const full = work(mapOf(MAX_MAP_NODES, MAX_MAP_EDGES));
        expect(full / half).toBeLessThan(2.5);
        expect(full).toBeLessThan(20 * (MAX_MAP_NODES + MAX_MAP_EDGES));
    });
});

describe('what an edge shows', () => {
    it('says what it needs, how many, and "broken" in a word; nothing for a relation with nothing written', () => {
        expect(edgeLookOf({ needs: 'Grapple Hook' }, WORDS)).toEqual({ note: 'needs Grapple Hook', broken: false, bothWays: false });
        expect(edgeLookOf({ amount: '3' }, WORDS)).toEqual({ note: '3', broken: false, bothWays: false });
        expect(edgeLookOf({ needs: 'something that was deleted', broken: true }, WORDS)).toEqual({ note: 'broken · needs something that was deleted', broken: true, bothWays: false });
        expect(edgeLookOf({}, WORDS)).toEqual({ note: '', broken: false, bothWays: false });
    });

    it('a relation that says the same from either end has no head, since an arrow would claim a direction the bible does not hold', () => {
        const display = buildMapDisplay([], [{ relationId: 'near', type: 'related_to', label: 'related to' }, { relationId: 'door', type: 'leads_to', label: 'leads to' }], {}, BADGE, WORDS);
        const line = (id: string) => edgeDrawing({ dx: 400, dy: 0, ...edgeLookFor(display, id) });
        expect(line('near').head).toBeNull();
        expect(line('door').head).toHaveLength(3);
        // Otherwise it runs as the others do, so the card under it is still the card.
        expect({ ...line('near'), head: null }).toEqual({ ...line('door'), head: null });
        // The built-in type is the only one: a template that declared another would have to be named beside it.
        const types = SHIPPED_GAME_KINDS.flatMap((k) => getTemplate(k).relationTypes);
        expect(types.length).toBeGreaterThan(20);
        expect(types.filter((r) => r.label === r.inverseLabel).map((r) => r.key)).toEqual([]);
        expect(['related_to', 'leads_to', undefined].map(sameFromBothEnds)).toEqual([true, false, false]);
    });

    it('a story’s edge has no look and is drawn exactly as it was: centre to centre, the label in the middle, no head', () => {
        const display = buildMapDisplay([], [{ relationId: 'r1', label: 'loves' }], {}, BADGE);
        expect(display.edgeLooks).toBeUndefined();
        expect(edgeLookFor(display, 'r1')).toEqual(PLAIN_EDGE);
        expect(edgeDrawing({ dx: 400, dy: -60, directed: false })).toEqual({ start: { x: 0, y: 0 }, end: { x: 400, y: -60 }, label: { x: 200, y: -30 }, side: { x: 0, y: 0 }, head: null });
    });

    it.each([
        [400, 0],
        [0, 300],
        [-250, 180],
    ])('a way there and the way back (%i, %i) are two lines, with two labels, each with its head pointing on', (dx, dy) => {
        const there = edgeDrawing({ dx, dy, directed: true });
        const back = edgeDrawing({ dx: -dx, dy: -dy, directed: true });
        // The way back is drawn from the other card: put both on one page.
        const onPage = (p: { x: number; y: number }) => ({ x: p.x + dx, y: p.y + dy });
        const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
        expect(apart(there.start, onPage(back.end))).toBeCloseTo(10);
        // Each label lies on its own line's outer side, so neither covers the other line.
        expect(there.side.x * back.side.x + there.side.y * back.side.y).toBeCloseTo(-1);
        const outward = (p: { x: number; y: number }) => p.x * there.side.x + p.y * there.side.y;
        expect(outward(there.label)).toBeGreaterThan(outward(there.start));
        expect(outward(onPage(back.label))).toBeLessThan(outward(onPage(back.start)));
        const [tip, left, right] = there.head!;
        const forward = (p: { x: number; y: number }) => p.x * dx + p.y * dy;
        expect(forward(tip)).toBeGreaterThan(forward(left));
        expect(forward(tip)).toBeGreaterThan(forward(right));
        // Two cards in one place: nothing is divided by nothing.
        expect(edgeDrawing({ dx: 0, dy: 0, directed: true }).head).toBeNull();
    });
});

describe('where an edge runs', () => {
    const card = (x: number, y: number, w = 220, h = 88) => ({ center: { x, y }, w, h });

    it('a story’s from centre to centre; a game’s from border to border, so neither card’s words are crossed and a card taken by its middle is the card', () => {
        expect(edgeLineGeometry(card(0, 0), card(500, 0))).toEqual({ x: 0, y: 0, dx: 500, dy: 0 });
        expect(edgeLineGeometry(card(0, 0), card(500, 0), true)).toEqual({ x: 110, y: 0, dx: 280, dy: 0 });
        expect(edgeLineGeometry(card(0, 0), card(0, 300, 220, 100), true)).toEqual({ x: 0, y: 44, dx: 0, dy: 206 });
        const slant = edgeLineGeometry(card(0, 0), card(400, 300), true);
        expect(Math.max(Math.abs(slant.x) / 110, Math.abs(slant.y) / 44)).toBeCloseTo(1);
        expect(slant.dx / slant.dy).toBeCloseTo(4 / 3);
    });

    it('cards that touch or overlap, or stand in one place, keep the centres', () => {
        expect(edgeLineGeometry(card(0, 0), card(150, 0), true)).toEqual({ x: 0, y: 0, dx: 150, dy: 0 });
        expect(edgeLineGeometry(card(5, 5), card(5, 5), true)).toEqual({ x: 5, y: 5, dx: 0, dy: 0 });
    });
});

describe('what an arrow may become', () => {
    const vault = { id: 'vault', kind: 'LEVEL' };
    const gallery = { id: 'gallery', kind: 'LEVEL' };
    const quest = { id: 'ring-it', kind: 'QUEST' };
    const choicesFor = (a: { id: string; kind: string }, b: { id: string; kind: string }, held: Array<{ type: string; sourceElementId: string; targetElementId: string }> = []) =>
        relationPickerChoices({ a, b }, relationOptionsFor(a.kind as 'LEVEL', 'GAME'), held);

    it('between two levels: a way through first, then what opens it; and back again only for the way through', () => {
        const choices = choicesFor(vault, gallery);
        const outgoing = choices.filter((c) => c.fromElementId === 'vault').map((c) => c.type);
        expect(choices[0]).toMatchObject({ type: 'leads_to', fromElementId: 'vault', toElementId: 'gallery' });
        expect(outgoing.slice(0, 2)).toEqual(['leads_to', 'opens']);
        expect(choices.filter((c) => offersWayBack(c, choices)).map((c) => [c.type, c.fromElementId])).toEqual([
            ['leads_to', 'vault'],
            ['leads_to', 'gallery'],
        ]);
    });

    it('is not offered once either way is there: the pair would be one new link, not two', () => {
        const choices = choicesFor(vault, gallery, [{ type: 'leads_to', sourceElementId: 'gallery', targetElementId: 'vault' }]);
        expect(choices[0]).toMatchObject({ type: 'leads_to', fromElementId: 'vault' });
        expect(choices.some((c) => offersWayBack(c, choices))).toBe(false);
    });

    // A relation is kept once, on the level's side (12.4), so the two directions are two types there and two sentences here.
    it.each([
        ['from the level', vault, quest, { opens: 'opens', opened_by: 'opened by' }],
        ['from the quest', quest, vault, { opens: 'opened by', opened_by: 'opens' }],
    ])('between a level and a quest, drawn %s: both directions, each in its own words', (_from, a, b, words) => {
        const opens = choicesFor(a, b).filter((c) => c.type !== 'related_to');
        expect(Object.fromEntries(opens.map((c) => [c.type, c.label]))).toEqual(words);
        for (const c of opens) expect([c.fromElementId, c.toElementId]).toEqual(['vault', 'ring-it']);
    });

    it('a book has no type that goes back, so its picker is what it was', () => {
        for (const kind of ['CHARACTER', 'FACTION', 'PLOT_BEAT', 'TIMELINE_EVENT'] as const) {
            const choices = relationPickerChoices({ a: { id: 'a', kind }, b: { id: 'b', kind } }, relationOptionsFor(kind, 'BOOK'), []);
            expect(choices.some((c) => offersWayBack(c, choices))).toBe(false);
        }
    });
});

describe('arrange: one direction for each', () => {
    it('leaves room between two ranks for what a way needs; a story’s map is laid out as before', () => {
        const nodes = ['a', 'b'].map((id) => ({ id, position: { x: 0, y: 0 }, width: 220, height: 88 }));
        const gap = (...room: [number?]) => {
            const { positions } = computeAutoLayout(nodes, [{ source: 'a', target: 'b' }], 'LR', undefined, ...room);
            return positions.b.x - positions.a.x - 220;
        };
        expect([gap(), gap(GAME_MAP_RANK_GAP.LR)]).toEqual([80, 220]);
        // The worker is handed it, and refuses one that is no size.
        const job = { id: 1, nodes, edges: [], direction: 'LR' };
        expect(jobOf({ ...job, rankGap: 220 })).toMatchObject({ rankGap: 220 });
        expect([jobOf({ ...job, rankGap: 'wide' }), jobOf({ ...job, rankGap: Infinity })]).toEqual([null, null]);
    });

    it.each(GAME_MAP_KINDS)('%s runs the way its table says', (kind) => {
        const nodes = ['a', 'b', 'c'].map((id) => ({ id, position: { x: 0, y: 0 }, width: 220, height: 88 }));
        const { positions } = computeAutoLayout(nodes, [{ source: 'a', target: 'b' }, { source: 'b', target: 'c' }], GAME_MAP_DIRECTION[kind]);
        const axis = GAME_MAP_DIRECTION[kind] === 'LR' ? 'x' : 'y';
        expect(positions.a[axis]).toBeLessThan(positions.b[axis]);
        expect(positions.b[axis]).toBeLessThan(positions.c[axis]);
    });
});

describe('where the entries one step away go', () => {
    const from: PlacedBox = { x: 100, y: 100, w: NODE_DEFAULT_W, h: NODE_DEFAULT_H };
    const apart = (a: PlacedBox, b: PlacedBox) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
    const boxes = (places: Array<{ x: number; y: number }>) => places.map((p) => ({ ...p, w: NODE_DEFAULT_W, h: NODE_DEFAULT_H }));

    it.each([0x1, 0x2, 0x3, 0x4])('seed %i: on no card that is there, on no other, and the same for the same map', (seed) => {
        const next = rng(seed);
        const taken = Array.from({ length: 120 }, () => ({ x: Math.floor(next() * 4000) - 2000, y: Math.floor(next() * 3000) - 1500, w: 220, h: 88 }));
        const placed = boxes(placesAround(from, taken, 50));
        expect(placed).toHaveLength(50);
        placed.forEach((p, i) => {
            for (const other of [from, ...taken, ...placed.slice(0, i)]) expect(apart(p, other)).toBe(true);
        });
        expect(boxes(placesAround(from, taken, 50))).toEqual(placed);
    });

    it('starts beside the card; and where nothing is free in reach, goes below everything rather than looking for ever', () => {
        expect(boxes(placesAround(from, [from], 8)).every((p) => Math.abs(p.x - from.x) <= 340 && Math.abs(p.y - from.y) <= 160)).toBe(true);
        const wall: PlacedBox = { x: -50_000, y: -50_000, w: 100_000, h: 100_000 };
        const placed = boxes(placesAround(from, [wall], 3));
        expect(placed.every((p) => p.y >= 50_000)).toBe(true);
        expect(new Set(placed.map((p) => p.y)).size).toBe(3);
        expect(placesAround(from, [], 0)).toEqual([]);
    });
});
