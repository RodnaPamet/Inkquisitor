/**
 * A game's maps in the browser's parts (12.6): the picker's way back, the list view's words and buttons, the picture on
 * an entry's page, "Add everything one step away", and the editor itself over a live tldraw store — where what an edge
 * needs is shown, refreshed and never an edit. A story's map is mounted beside it and has none of it.
 *
 * jsdom proves wiring, never pixels (`tests/helpers/tldraw-jsdom.ts`).
 */
import { installTldrawJsdomShims } from '../helpers/tldraw-jsdom';

installTldrawJsdomShims();

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/maps/level-flow',
}));
// The real module, watched: the editor component keeps its tldraw editor to itself, and this is where it hands it over.
jest.mock('@/components/canvas/tldraw/edge-looks', () => {
    const real = jest.requireActual<typeof import('@/components/canvas/tldraw/edge-looks')>('@/components/canvas/tldraw/edge-looks');
    return { ...real, showEdges: jest.fn(real.showEdges) };
});

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';
import type { Editor, TLShapeId } from 'tldraw';

import { AddNeighboursDialog, type AddNeighboursDialogProps } from '@/components/canvas/AddNeighboursDialog';
import { RelationTypePicker } from '@/components/canvas/RelationTypePicker';
import { StoryMapCanvas } from '@/components/canvas/StoryMapCanvas';
import StoryMapEditor from '@/components/canvas/StoryMapEditor';
import { StoryMapListView, type StoryMapListViewProps } from '@/components/canvas/StoryMapListView';
import { StoryMapPreview } from '@/components/canvas/StoryMapPreview';
import type { StoryEdgeShapeUtil } from '@/components/canvas/tldraw/StoryEdgeShapeUtil';
import { drawRelationEdge } from '@/components/canvas/tldraw/arrow-to-edge';
import { keepEdgesShown, showEdges } from '@/components/canvas/tldraw/edge-looks';
import { serializeEditorCanvas } from '@/components/canvas/tldraw/editor-canvas';
import type { GraphRows, MapDisplay } from '@/components/canvas/tldraw/serializer';
import { EDGE_WORDS_HEIGHT, STORY_EDGE_SHAPE_TYPE, edgeDrawing, shapeIdForRelation, type StoryEdgeShapeProps } from '@/components/canvas/tldraw/story-edge-shape';
import { shapeIdForElement } from '@/components/canvas/tldraw/story-node-shape';
import { fieldDefsFor, relationOptionsFor } from '@/lib/bible/ui-model';
import type { MapNeighbours, StoryMapView } from '@/lib/canvas/api-client';
import { buildMapDisplay } from '@/lib/canvas/display';
import { MAX_MAP_EDGES, MAX_MAP_NODES } from '@/lib/canvas/limits';
import { canonicalMapState } from '@/lib/canvas/map-state';
import { relationPickerChoices } from '@/lib/canvas/relation-picker';
import { API, BOOK, SLUG, mockFetch } from '../helpers/bible-ui';
import { randomGraph, rng } from '../helpers/random-graph';

jest.setTimeout(60_000);

const LABELS = { LEVEL: 'Level', ENCOUNTER: 'Encounter' };
const WAITS = 'These entries cannot be asked about yet. Interviews about the game’s own entries are still to come.';

const element = (name: string, kind: 'LEVEL' | 'ENCOUNTER' = 'LEVEL') => ({ name, kind, customLabel: null, filledFieldCount: 1, fieldCount: 14, orderRank: null, act: null, storyTime: null, versionNumber: 1 });
function mapView(over: Partial<StoryMapView> = {}): StoryMapView {
    const edges = [
        { relationId: 'door', sourceElementId: 'vault', targetElementId: 'gallery', type: 'leads_to', label: 'leads to', needs: 'Bell Key or Deep Breath' },
        { relationId: 'back', sourceElementId: 'gallery', targetElementId: 'vault', type: 'leads_to', label: 'leads to', needs: 'something that was deleted', broken: true as const },
    ];
    return {
        kind: 'LEVEL_FLOW',
        version: 3,
        nodes: [
            { elementId: 'vault', x: 0, y: 0, w: 220, h: 88, lane: null, element: element('The Drowned Vault') },
            { elementId: 'gallery', x: 400, y: 0, w: 220, h: 88, lane: null, element: element('The Bell Gallery') },
        ],
        edges,
        freeform: [],
        relations: edges,
        relationsTruncated: false,
        excludedNodes: 0,
        acts: [],
        participants: [],
        participantsTruncated: false,
        beatScenes: [],
        ...over,
    } as StoryMapView;
}

describe('the type picker between two levels', () => {
    const choices = relationPickerChoices({ a: { id: 'vault', kind: 'LEVEL' }, b: { id: 'gallery', kind: 'LEVEL' } }, relationOptionsFor('LEVEL', 'GAME'), []);
    const made = (id: string, from: string, to: string) => ({ id, fromElementId: from, toElementId: to, type: 'leads_to', label: 'leads to', inverseLabel: 'reached from', note: null });
    const picker = (over: { onCreated?: jest.Mock } = {}) => {
        const onCreated = over.onCreated ?? jest.fn();
        render(<RelationTypePicker open workspaceSlug={SLUG} bookId={BOOK.id} names={{ a: 'The Drowned Vault', b: 'The Bell Gallery' }} choices={choices} onCreated={onCreated} onCancel={jest.fn()} />);
        return onCreated;
    };

    it('starts on the way through; ticked, it asks for both in one request, says which second one, and hands both back', async () => {
        const { requests } = mockFetch({ [`POST ${API}/relations`]: { status: 201, json: { relation: made('r1', 'vault', 'gallery'), back: made('r2', 'gallery', 'vault') } } });
        const onCreated = picker();
        expect(screen.getAllByRole('radio')[0]).toHaveAttribute('aria-checked', 'true');
        const box = screen.getByRole('checkbox', { name: 'And back again' });
        expect(box).toHaveAccessibleDescription(/The Drowned Vault reached from The Bell Gallery/);
        const user = userEvent.setup();
        box.focus();
        await user.keyboard(' ');
        expect(box).toHaveAttribute('aria-checked', 'true');
        expect(await axe(document.body)).toHaveNoViolations();
        fireEvent.click(screen.getByRole('button', { name: 'Relate them' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
        expect(requests.filter((r) => r.method === 'POST').map((r) => r.body)).toEqual([{ fromElementId: 'vault', toElementId: 'gallery', type: 'leads_to', andBack: true }]);
        expect(onCreated.mock.calls[0].map((r: { id: string }) => r.id)).toEqual(['r1', 'r2']);
    });

    it('the box goes away with another choice, and a tick left behind asks for nothing', async () => {
        const { requests } = mockFetch({ [`POST ${API}/relations`]: { status: 201, json: { relation: { ...made('r3', 'vault', 'gallery'), type: 'opens', label: 'opens' } } } });
        const onCreated = picker();
        fireEvent.click(screen.getByRole('checkbox', { name: 'And back again' }));
        fireEvent.click(screen.getByRole('radio', { name: 'The Drowned Vault opens The Bell Gallery' }));
        expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Relate them' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
        expect(requests.find((r) => r.method === 'POST')!.body).toEqual({ fromElementId: 'vault', toElementId: 'gallery', type: 'opens' });
        expect(onCreated.mock.calls[0]).toHaveLength(1);
    });
});

describe('the list view of a game’s map', () => {
    const NODES = [
        { elementId: 'vault', name: 'The Drowned Vault', kindLabel: 'Level', badgeLabel: '40%', detail: '' },
        { elementId: 'gallery', name: 'The Bell Gallery', kindLabel: 'Level', badgeLabel: '10%', detail: '' },
    ];
    const EDGES = [
        { relationId: 'door', sourceElementId: 'vault', targetElementId: 'gallery', label: 'leads to', note: 'needs Bell Key' },
        { relationId: 'back', sourceElementId: 'gallery', targetElementId: 'vault', label: 'leads to', note: 'broken · needs something that was deleted' },
        { relationId: 'plain', sourceElementId: 'vault', targetElementId: 'gallery', label: 'opens', note: '' },
    ];
    const list = (over: Partial<StoryMapListViewProps> = {}) => {
        const props = { nodes: NODES, edges: EDGES, groups: null, canEdit: true, onOpen: jest.fn(), onRemoveNode: jest.fn(), onRemoveEdge: jest.fn(), onRelate: jest.fn(), onGrill: jest.fn(), onNeighbours: jest.fn(), cannotAsk: () => WAITS, ...over };
        const view = render(<main><h1>Ways through</h1><StoryMapListView {...props} /></main>);
        return { props, view };
    };

    it('says what a way needs and that it is broken in the canvas’s own words, and passes axe', async () => {
        const { view } = list();
        const rows = screen.getAllByTestId('map-list-relation');
        expect(rows[0]).toHaveTextContent('needs Bell Key');
        expect(rows[1]).toHaveTextContent('broken · needs something that was deleted');
        expect(within(rows[2]).queryByTestId('map-list-relation-note')).not.toBeInTheDocument();
        expect(await axe(view.container)).toHaveNoViolations();
    });

    it('what is one step away is a named button for each entry; asking about any of it waits, and says so', async () => {
        const user = userEvent.setup();
        const { props } = list();
        screen.getByRole('button', { name: 'Add one step away: The Bell Gallery' }).focus();
        await user.keyboard('{Enter}');
        expect(props.onNeighbours).toHaveBeenCalledWith('gallery');
        expect(screen.getByText(WAITS, { selector: 'p' })).toBeInTheDocument();
        const ask = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-disabled') === 'true' || (b as HTMLButtonElement).disabled);
        expect(ask.length).toBeGreaterThanOrEqual(EDGES.length + 1);
        for (const b of ask) fireEvent.click(b);
        expect(props.onGrill).not.toHaveBeenCalled();
    });

    it('a story’s map has neither the button nor the sentence', () => {
        list({ onNeighbours: undefined, cannotAsk: undefined });
        expect(screen.queryByTestId('map-list-neighbours')).not.toBeInTheDocument();
        expect(screen.queryByText(WAITS)).not.toBeInTheDocument();
    });
});

describe('the picture on an entry’s page, and on a share link', () => {
    it('names the map in its own words, dashes a broken way and says what each needs; a share link says neither', async () => {
        const { rerender } = render(<StoryMapPreview workspaceSlug={SLUG} bookId={BOOK.id} mapKind="LEVEL_FLOW" map={mapView()} currentElementId="vault" kindLabels={LABELS} />);
        expect(screen.getByRole('heading', { name: 'On the map “Ways through”' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Open “Ways through”' })).toHaveAttribute('href', `/w/${SLUG}/books/${BOOK.id}/maps/level-flow`);
        const lines = [...document.querySelectorAll('line')];
        expect(lines.map((l) => l.getAttribute('stroke-dasharray'))).toEqual([null, '6 6']);
        expect(lines.map((l) => l.querySelector('title')!.textContent)).toEqual(['leads to: needs Bell Key or Deep Breath', 'leads to: broken · needs something that was deleted']);
        expect(await axe(document.body)).toHaveNoViolations();
        // What the server sends a share link holds no fact of an edge (`edgeDetails`), so the picture has only its label.
        rerender(<StoryMapPreview workspaceSlug={SLUG} bookId={BOOK.id} mapKind="LEVEL_FLOW" map={mapView({ edges: [{ relationId: 'e1', sourceElementId: 'vault', targetElementId: 'gallery', type: 'leads_to', label: 'leads to' }] })} currentElementId="gone" kindLabels={LABELS} />);
        expect(screen.getByText('Not on “Ways through” yet.')).toBeInTheDocument();
        expect(document.querySelector('line title')!.textContent).toBe('leads to');
        expect(document.querySelector('line')!.hasAttribute('stroke-dasharray')).toBe(false);
    });
});

describe('add everything one step away', () => {
    const NEAR = `${API}/maps/level-flow/neighbours/vault`;
    const found = (n: number, total = n): { json: MapNeighbours } => ({
        json: {
            total,
            entries: Array.from({ length: n }, (_, i) => ({ id: `e${i}`, name: `Fight ${i}`, kind: 'ENCOUNTER' as const, customLabel: null, filledFieldCount: 0 })),
            relations: Array.from({ length: n }, (_, i) => ({ relationId: `h${i}`, sourceElementId: 'vault', targetElementId: `e${i}`, type: 'holds', label: 'holds' })),
        },
    });
    const dialog = (over: Partial<AddNeighboursDialogProps> = {}) => {
        const props: AddNeighboursDialogProps = {
            workspaceSlug: SLUG,
            bookId: BOOK.id,
            kindSlug: 'level-flow',
            from: { elementId: 'vault', name: 'The Drowned Vault' },
            beforeLook: jest.fn(async () => true),
            drawn: () => ({ elementIds: new Set(['vault']), edges: 0 }),
            onAdd: jest.fn(),
            onClose: jest.fn(),
            ...over,
        };
        render(<AddNeighboursDialog {...props} />);
        return props;
    };
    const status = () => screen.getByTestId('map-neighbours-found');
    const add = () => document.querySelector<HTMLButtonElement>('#map-neighbours-add');

    it('saves first, says how many before anything is added, and adds on the press', async () => {
        const { requests } = mockFetch({ [`GET ${NEAR}`]: found(2) });
        const props = dialog();
        await waitFor(() => expect(status()).toHaveAttribute('data-state', 'found'));
        expect(props.beforeLook).toHaveBeenCalledTimes(1);
        expect(requests.map((r) => r.url)).toEqual([NEAR]);
        // (The test catalogue does not expand plurals; the figure itself is read in the browser, tests/e2e/game-maps.spec.ts.)
        expect(status()).toHaveTextContent('not on this map yet');
        expect(status()).not.toHaveTextContent('At most');
        expect(props.onAdd).not.toHaveBeenCalled();
        expect(await axe(document.body)).toHaveNoViolations();
        fireEvent.click(add()!);
        expect((props.onAdd as jest.Mock).mock.calls[0][0].entries.map((e: { id: string }) => e.id)).toEqual(['e0', 'e1']);
    });

    it('past fifty it says that these are the first of them', async () => {
        mockFetch({ [`GET ${NEAR}`]: found(50, 130) });
        dialog();
        await waitFor(() => expect(status()).toHaveTextContent('At most 50 are added at a time.'));
        expect(add()).not.toBeNull();
    });

    it.each([
        ['entries', { elementIds: new Set(Array.from({ length: MAX_MAP_NODES - 1 }, (_, i) => `n${i}`)), edges: 0 }, `a map holds at most ${MAX_MAP_NODES} entries, and this one has ${MAX_MAP_NODES - 1}`],
        ['links', { elementIds: new Set(['vault']), edges: MAX_MAP_EDGES - 1 }, `a map holds at most ${MAX_MAP_EDGES} links, and this one has ${MAX_MAP_EDGES - 1}`],
    ])('past the map’s bound of %s it refuses in words, and offers nothing to press', async (_what, now, words) => {
        mockFetch({ [`GET ${NEAR}`]: found(2) });
        dialog({ drawn: () => now });
        await waitFor(() => expect(status()).toHaveTextContent(words));
        expect(add()).toBeNull();
    });

    it('says when there is nothing, when the map could not be saved, and when the look failed', async () => {
        mockFetch({ [`GET ${NEAR}`]: found(1) });
        dialog({ drawn: () => ({ elementIds: new Set(['vault', 'e0']), edges: 1 }) });
        await waitFor(() => expect(status()).toHaveTextContent('Nothing is linked to The Drowned Vault'));
        expect(add()).toBeNull();
        cleanup();

        const { fn } = mockFetch({});
        dialog({ beforeLook: async () => false });
        await waitFor(() => expect(status()).toHaveTextContent('could not be saved'));
        expect(fn).not.toHaveBeenCalled();
        cleanup();

        dialog();
        await waitFor(() => expect(status()).toHaveTextContent('could not be read'));
    });
});

describe('what an edge shows, in a live store', () => {
    const WORDS = { needs: (what: string) => `needs ${what}`, broken: 'broken' };
    const BADGE = { notAssessed: 'Not assessed', percent: (n: number) => `${n}%` };
    const view = mapView();
    const rows = { nodes: view.nodes.map(({ elementId, x, y, w, h }) => ({ elementId, x, y, w, h, lane: null })), edges: view.edges.map(({ relationId, sourceElementId, targetElementId }) => ({ relationId, sourceElementId, targetElementId })) };
    async function mount(game: boolean): Promise<{ editor: Editor; dirty: jest.Mock }> {
        const dirty = jest.fn();
        let editor: Editor | undefined;
        await act(async () => {
            render(
                <div style={{ width: 1000, height: 700 }}>
                    <StoryMapCanvas rows={rows} display={buildMapDisplay(view.nodes, view.edges, LABELS, BADGE, game ? WORDS : undefined)} relations={() => []} onDirty={dirty} onEditorReady={(e) => (editor = e)} />
                </div>,
            );
        });
        return { editor: editor!, dirty };
    }
    const props = (editor: Editor, id: string) => editor.getShape(shapeIdForRelation(id))!.props as unknown as StoryEdgeShapeProps;

    it('is drawn beside the label, dashed when broken; and a change in the bible is shown with no edit, no undo step and the same rows', async () => {
        const { editor, dirty } = await mount(true);
        expect(props(editor, 'door')).toMatchObject({ note: 'needs Bell Key or Deep Breath', broken: false, directed: true });
        // jsdom has no viewport to draw into, so the shape's own component is rendered by itself.
        const util = editor.getShapeUtil(STORY_EDGE_SHAPE_TYPE) as unknown as StoryEdgeShapeUtil;
        const drawn = render(util.component(editor.getShape(shapeIdForRelation('back')) as never)).container;
        expect(drawn.querySelector('[data-story-edge-note="back"]')).toHaveTextContent('broken · needs something that was deleted');
        expect(drawn.querySelector('line')).toHaveAttribute('stroke-dasharray', '6 6');
        expect(drawn.querySelectorAll('polygon')).toHaveLength(1);
        const before = serializeEditorCanvas(editor).rows;
        const undoable = editor.getCanUndo();
        await act(async () => {
            showEdges(editor, buildMapDisplay([], [{ relationId: 'door', label: 'leads to', needs: 'Lantern' }], LABELS, BADGE, WORDS));
        });
        expect(props(editor, 'door').note).toBe('needs Lantern');
        // The other was not read this time: it keeps what it shows.
        expect(props(editor, 'back').broken).toBe(true);
        expect(serializeEditorCanvas(editor).rows).toEqual(before);
        expect([dirty.mock.calls.length, editor.getCanUndo()]).toEqual([0, undoable]);
    });

    it('a card moved takes its ways with it, still from border to border', async () => {
        const { editor } = await mount(true);
        await act(async () => {
            editor.updateShapes([{ id: shapeIdForElement('gallery') as TLShapeId, type: 'story-node', x: 600, y: 0 }]);
        });
        expect(props(editor, 'door')).toMatchObject({ dx: 380, dy: 0 });
        expect(editor.getShape(shapeIdForRelation('door'))).toMatchObject({ x: 220, y: 44 });
        expect(props(editor, 'back')).toMatchObject({ dx: -380, dy: 0 });
    });

    it('a story’s map shows none of it, and nothing here touches its edges', async () => {
        const { editor } = await mount(false);
        expect(props(editor, 'door')).toMatchObject({ note: '', broken: false, directed: false });
        const util = editor.getShapeUtil(STORY_EDGE_SHAPE_TYPE) as unknown as StoryEdgeShapeUtil;
        const drawn = render(util.component(editor.getShape(shapeIdForRelation('back')) as never)).container;
        expect([drawn.querySelectorAll('polygon').length, drawn.querySelector('[data-story-edge-note]'), drawn.querySelector('line')!.hasAttribute('stroke-dasharray')]).toEqual([0, null, false]);
        const update = jest.spyOn(editor, 'updateShapes');
        act(() => showEdges(editor, buildMapDisplay([], view.edges, LABELS, BADGE)));
        expect(update).not.toHaveBeenCalled();
    });
});

describe('rows to the canvas and back, on a game’s map', () => {
    const WORDS = { needs: (what: string) => `needs ${what}`, broken: 'broken' };
    const BADGE = { notAssessed: 'Not assessed', percent: (n: number) => `${n}%` };
    const canonical = (rows: GraphRows) => canonicalMapState({ ...rows, freeform: [] });
    /** Every edge with something to say, as a game's map has it: what it needs, a figure, some of them broken. */
    const said = (rows: GraphRows, needs: string) =>
        buildMapDisplay([], rows.edges.map((e, i) => ({ relationId: e.relationId, label: 'leads to', needs: `${needs} ${i}`, ...(i % 7 === 0 ? { broken: true as const } : {}), ...(i % 3 === 0 ? { amount: '3' } : {}) })), LABELS, BADGE, WORDS);
    async function mount(rows: GraphRows, display: MapDisplay): Promise<Editor> {
        let editor: Editor | undefined;
        await act(async () => {
            render(
                <div style={{ width: 1000, height: 700 }}>
                    <StoryMapCanvas rows={rows} display={display} relations={() => []} onEditorReady={(e) => (editor = e)} />
                </div>,
            );
        });
        return editor!;
    }

    it.each([0x1261, 0x1262, 0x1263, 0x1264, 0x1265, 0x1266])('seed %i: what a live canvas gives back is the rows it was seeded from, whatever its ways say', async (seed) => {
        // The random graph draws two relations between one pair, both directions, and cards in one place.
        const { rows: drawn } = randomGraph(rng(seed), { maxNodes: 40 });
        const rows: GraphRows = { nodes: drawn.nodes.map((n) => ({ ...n, lane: null })), edges: drawn.edges };
        const editor = await mount(rows, said(rows, 'Key'));
        expect(canonical(serializeEditorCanvas(editor).rows)).toEqual(canonical(rows));
        // Every way is a line of its own, one way, with its words.
        const lines = editor.getCurrentPageShapes().filter((s) => s.type === STORY_EDGE_SHAPE_TYPE);
        expect(lines).toHaveLength(rows.edges.length);
        for (const l of lines) expect(l.props).toMatchObject({ directed: true, note: expect.stringContaining('needs Key') });
    });

    it('at 500 cards and 1,500 ways, there and back: the same rows come back, and new words are one pass over the canvas that changes no row and is no edit', async () => {
        const nodes = Array.from({ length: MAX_MAP_NODES }, (_, i) => ({ elementId: `el${String(i).padStart(4, '0')}`, x: (i % 25) * 260, y: Math.floor(i / 25) * 140, w: 220, h: 88, lane: null }));
        // 750 pairs, each walked both ways: two relations, two lines.
        const edges = Array.from({ length: MAX_MAP_EDGES }, (_, i) => {
            const pair = Math.floor(i / 2);
            const [a, b] = [pair % MAX_MAP_NODES, (pair + 1 + Math.floor(pair / MAX_MAP_NODES)) % MAX_MAP_NODES];
            const [from, to] = i % 2 === 0 ? [a, b] : [b, a];
            return { relationId: `rel${String(i).padStart(4, '0')}`, sourceElementId: nodes[from].elementId, targetElementId: nodes[to].elementId };
        });
        const rows: GraphRows = { nodes, edges };
        const editor = await mount(rows, said(rows, 'Key'));
        const before = serializeEditorCanvas(editor).rows;
        expect(canonical(before)).toEqual(canonical(rows));

        const undoable = editor.getCanUndo();
        const reads = jest.spyOn(editor, 'getCurrentPageShapes');
        const writes = jest.spyOn(editor, 'updateShapes');
        act(() => showEdges(editor, said(rows, 'Lantern')));
        // Counted, never timed: one read of the page and one write for every line, at any size.
        expect([reads.mock.calls.length, writes.mock.calls.length]).toEqual([1, 1]);
        expect(writes.mock.calls[0][0]).toHaveLength(MAX_MAP_EDGES);
        reads.mockRestore();
        writes.mockRestore();
        expect((editor.getShape(shapeIdForRelation('rel0007'))!.props as unknown as StoryEdgeShapeProps).note).toBe('broken · needs Lantern 7');
        expect(serializeEditorCanvas(editor).rows).toEqual(before);
        expect(editor.getCanUndo()).toBe(undoable);
    });
});

describe('two ways that go the same way between two cards', () => {
    const WORDS = { needs: (what: string) => `needs ${what}`, broken: 'broken' };
    const BADGE = { notAssessed: 'Not assessed', percent: (n: number) => `${n}%` };
    const node = (elementId: string, x: number, y = 0) => ({ elementId, x, y, w: 220, h: 88, lane: null });
    const edge = (relationId: string, from: string, to: string) => ({ relationId, sourceElementId: from, targetElementId: to });
    const ROWS: GraphRows = { nodes: [node('vault', 0), node('gallery', 400), node('tower', 0, 400)], edges: [edge('door', 'vault', 'gallery'), edge('back', 'gallery', 'vault'), edge('opens', 'vault', 'gallery'), edge('up', 'tower', 'vault')] };
    const FACTS = [
        { relationId: 'door', label: 'leads to', type: 'leads_to', needs: 'Bell Key' },
        { relationId: 'back', label: 'leads to', type: 'leads_to' },
        { relationId: 'opens', label: 'opens', type: 'opens' },
        { relationId: 'up', label: 'leads to', type: 'leads_to' },
    ];
    const display = buildMapDisplay([], FACTS, LABELS, BADGE, WORDS);
    async function mount(): Promise<Editor> {
        let editor: Editor | undefined;
        await act(async () => {
            render(
                <div style={{ width: 1000, height: 700 }}>
                    <StoryMapCanvas rows={ROWS} display={display} relations={() => []} onEditorReady={(e) => (editor = e)} />
                </div>,
            );
        });
        return editor!;
    }
    const line = (editor: Editor, id: string) => editor.getShape(shapeIdForRelation(id)) as unknown as { x: number; y: number; props: StoryEdgeShapeProps } | undefined;
    const lanes = (editor: Editor, ...ids: string[]) => ids.map((id) => line(editor, id)?.props.lane);
    /** Where a line's words are held, on the page. */
    const wordsAt = (editor: Editor, id: string) => {
        const l = line(editor, id)!;
        const at = edgeDrawing(l.props).label;
        return { x: l.x + at.x, y: l.y + at.y };
    };

    it('are one line, and the words of the second stand a full height from the first’s, on the line’s own side; the way back is not counted with them', async () => {
        const editor = await mount();
        expect(lanes(editor, 'door', 'opens', 'back', 'up')).toEqual([0, 1, 0, 0]);
        const [door, opens] = [line(editor, 'door')!, line(editor, 'opens')!];
        expect([opens.x, opens.y, opens.props.dx, opens.props.dy]).toEqual([door.x, door.y, door.props.dx, door.props.dy]);
        // The line runs right, its words are under it: the second's are one full height further down, never over the first's.
        expect(wordsAt(editor, 'opens')).toEqual({ x: wordsAt(editor, 'door').x, y: wordsAt(editor, 'door').y + EDGE_WORDS_HEIGHT });
        // No lane is in a row: the same rows come back.
        expect(canonicalMapState({ ...serializeEditorCanvas(editor).rows, freeform: [] })).toEqual(canonicalMapState({ ...ROWS, freeform: [] }));
    });

    it('a third drawn now takes the next place; when one goes the others move up; brought back by Undo, no two share a place; and none of it is an edit', async () => {
        const editor = await mount();
        const stop = keepEdgesShown(editor, display);
        act(() => {
            drawRelationEdge(editor, edge('third', 'vault', 'gallery'), 'related to', undefined, { directed: true, bothWays: true });
            // The other way round it is the first of its own.
            drawRelationEdge(editor, edge('down', 'vault', 'tower'), 'leads to', undefined, { directed: true });
        });
        expect(lanes(editor, 'door', 'opens', 'third', 'down')).toEqual([0, 1, 2, 0]);

        act(() => {
            editor.markHistoryStoppingPoint('remove');
            editor.deleteShapes([shapeIdForRelation('door') as TLShapeId]);
        });
        expect(lanes(editor, 'door', 'opens', 'third')).toEqual([undefined, 0, 1]);
        // One step back is the removal and nothing else: the lanes moved as words do, outside the history.
        act(() => {
            editor.undo();
        });
        expect(new Set(lanes(editor, 'door', 'opens', 'third'))).toEqual(new Set([0, 1, 2]));
        act(() => {
            editor.redo();
        });
        expect(lanes(editor, 'door', 'opens', 'third')).toEqual([undefined, 0, 1]);
        stop();
    });

    it('a story’s map gives every line lane 0 and its words the middle of the line, as before', async () => {
        let editor: Editor | undefined;
        await act(async () => {
            render(
                <div style={{ width: 1000, height: 700 }}>
                    <StoryMapCanvas rows={ROWS} display={{ nodes: new Map(), edgeLabels: new Map(FACTS.map((f) => [f.relationId, f.label])) }} relations={() => []} onEditorReady={(e) => (editor = e)} />
                </div>,
            );
        });
        expect(lanes(editor!, 'door', 'opens', 'back', 'up')).toEqual([0, 0, 0, 0]);
        const opens = line(editor!, 'opens')!;
        expect(opens.props).toMatchObject({ directed: false, note: '', dx: 400, dy: 0 });
        expect(edgeDrawing(opens.props)).toEqual({ start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, label: { x: 200, y: 0 }, side: { x: 0, y: 0 }, head: null });
    });
});

describe('the editor on a game’s map', () => {
    const open = async (kind: 'LEVEL_FLOW' | 'RELATIONSHIP', map: StoryMapView, routes: Parameters<typeof mockFetch>[0] = {}) => {
        const mock = mockFetch(routes);
        await act(async () => {
            render(
                <>
                <StoryMapEditor
                    workspaceSlug={SLUG}
                    bookId={BOOK.id}
                    bookTitle={BOOK.title}
                    mapKind={kind}
                    kindSlug={kind === 'LEVEL_FLOW' ? 'level-flow' : 'relationship'}
                    mapLabel="A map"
                    initialMap={map}
                    kindLabels={LABELS}
                    fieldCounts={{ LEVEL: 14, ENCOUNTER: 9 }}
                    relationOptions={{ LEVEL: relationOptionsFor('LEVEL', 'GAME') }}
                    fieldDefs={{ LEVEL: fieldDefsFor('LEVEL') }}
                    canEdit
                />
                <Toaster />
                </>,
            );
        });
        return mock;
    };

    it('has one Arrange, a step-away button that waits for one card, and a grill button that says why it waits', async () => {
        await open('LEVEL_FLOW', mapView());
        expect(screen.getAllByRole('button', { name: /^Arrange/ })).toHaveLength(1);
        expect(screen.getByTestId('map-add-neighbours')).toHaveAttribute('aria-disabled', 'true');
        expect(screen.getByRole('button', { name: /Grill/ })).toHaveTextContent(WAITS);
    });

    it('from the list: looks one step away, says how many, adds them with their links, and saves them as rows alone', async () => {
        const MAP = `${API}/maps/level-flow`;
        const after = mapView({ version: 4 });
        const { requests } = await open('LEVEL_FLOW', mapView(), {
            [`GET ${MAP}/neighbours/vault`]: {
                json: {
                    total: 1,
                    entries: [{ id: 'fight', name: 'The rising water', kind: 'ENCOUNTER', customLabel: null, filledFieldCount: 0 }],
                    relations: [{ relationId: 'holds', sourceElementId: 'vault', targetElementId: 'fight', type: 'holds', label: 'holds' }],
                } satisfies MapNeighbours,
            },
            [`PUT ${MAP}`]: { json: { saved: true, map: after, snapshot: null } },
        });
        fireEvent.click(screen.getByRole('radio', { name: /List/ }));
        fireEvent.click(await screen.findByRole('button', { name: 'Add one step away: The Drowned Vault' }));
        await waitFor(() => expect(screen.getByTestId('map-neighbours-found')).toHaveAttribute('data-state', 'found'));
        await act(async () => {
            fireEvent.click(document.querySelector('#map-neighbours-add')!);
        });
        // The look saved the map as it was (which writes nothing); what counts is the save after the add.
        const saves = () => requests.filter((r) => r.method === 'PUT').map((r) => r.body as { nodes: unknown[] });
        await waitFor(() => expect(saves().at(-1)?.nodes).toHaveLength(3), { timeout: 10_000 });
        const body = saves().at(-1) as unknown as { expectedVersion: number; nodes: Array<{ elementId: string; lane: unknown }>; edges: unknown[] };
        expect(saves()[0].nodes).toHaveLength(2);
        expect(body.expectedVersion).toBe(4);
        expect(body.nodes.map((n) => n.elementId).sort()).toEqual(['fight', 'gallery', 'vault']);
        expect(body.edges).toContainEqual({ relationId: 'holds', sourceElementId: 'vault', targetElementId: 'fight' });
        expect(JSON.stringify(body)).not.toMatch(/needs|broken|Bell Key/);
    });

    it('a way taken off and put back by Undo is the way it was: its words, its head, and from border to border', async () => {
        const { requests } = await open('LEVEL_FLOW', mapView(), { [`PUT ${API}/maps/level-flow`]: { json: { saved: true, map: mapView({ version: 4 }), snapshot: null } } });
        const editor = jest.mocked(showEdges).mock.calls.at(-1)![0];
        const line = () => {
            const s = editor.getShape(shapeIdForRelation('door'));
            return s ? { x: s.x, y: s.y, props: s.props } : null;
        };
        const before = line();
        expect(before?.props).toMatchObject({ directed: true, note: 'needs Bell Key or Deep Breath', dx: 180 });
        fireEvent.click(screen.getByRole('radio', { name: /List/ }));
        fireEvent.click((await screen.findAllByTestId('map-list-remove-edge'))[0]);
        expect(line()).toBeNull();
        const undo = await screen.findByRole('button', { name: 'Undo' });
        await act(async () => {
            fireEvent.click(undo);
        });
        await waitFor(() => expect(line()).toEqual(before));
        expect(requests.filter((r) => r.method === 'DELETE')).toEqual([]);
    });

    it('tldraw’s own Undo and Redo of a card’s move leave a way saying what the bible says now, not what it said when the card moved', async () => {
        // The save after the move answers with the map as the bible then has it: the key was deleted meanwhile.
        const now = mapView({ version: 4 });
        now.edges[0] = { ...now.edges[0], needs: 'something that was deleted', broken: true };
        await open('LEVEL_FLOW', mapView(), { [`PUT ${API}/maps/level-flow`]: { json: { saved: true, map: now, snapshot: null } } });
        const editor = jest.mocked(showEdges).mock.calls.at(-1)![0];
        const door = () => editor.getShape(shapeIdForRelation('door'))!.props as unknown as StoryEdgeShapeProps;
        expect(door()).toMatchObject({ note: 'needs Bell Key or Deep Breath', broken: false, dx: 180 });
        await act(async () => {
            editor.markHistoryStoppingPoint('move');
            editor.updateShapes([{ id: shapeIdForElement('gallery') as TLShapeId, type: 'story-node', x: 600, y: 0 }]);
        });
        await waitFor(() => expect(door()).toMatchObject({ note: 'broken · needs something that was deleted', broken: true, dx: 380 }), { timeout: 10_000 });
        // Undo puts the whole line back as the step recorded it. Its place is the map's; its words are the bible's.
        act(() => {
            editor.undo();
        });
        expect(door()).toMatchObject({ note: 'broken · needs something that was deleted', broken: true, dx: 180 });
        act(() => {
            editor.redo();
        });
        expect(door()).toMatchObject({ note: 'broken · needs something that was deleted', broken: true, dx: 380 });
        // And the words were no edit: one step back is still the move, not the words.
        act(() => {
            editor.undo();
        });
        expect(door()).toMatchObject({ broken: true, dx: 180 });
    });

    it('a story’s map keeps its two Arrange buttons and has no step-away button', async () => {
        await open('RELATIONSHIP', mapView({ kind: 'RELATIONSHIP', nodes: [], edges: [], relations: [] }));
        expect(screen.getAllByRole('button', { name: /^Arrange/ })).toHaveLength(2);
        expect(screen.queryByTestId('map-add-neighbours')).not.toBeInTheDocument();
    });
});
