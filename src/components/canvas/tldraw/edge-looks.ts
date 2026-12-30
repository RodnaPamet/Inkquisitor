/**
 * What a game map's edges show beside their relation's label (12.6): what a way needs, how many are paid out, that its
 * condition is broken, and that it goes one way. Read from the bible beside the rows, like a card's name, and put on the
 * canvas as a REMOTE change (`showEdges`): no edit, no undo step, never autosaved, and never in a row
 * (`tldrawToRows` drops the whole line shape).
 *
 * UNDO AND REDO put a line back WHOLE, as the step recorded it: its place, which is the map's, and with it the words it
 * showed then, which are the bible's and may have changed since (a key deleted after the card was moved: the way would
 * read as open again). So while a map is shown, every edit that brings a line's old words back is followed by the words
 * as they were last read (`keepEdgesShown`), again as a remote change.
 *
 * A story's maps have no looks (`MapDisplay.edgeLooks` absent), and nothing here touches one of their edges.
 */
import type { Editor } from 'tldraw';

import type { MapDisplay } from './serializer';
import { bindingIdForRelation } from './story-edge-binding';
import { PLAIN_EDGE, STORY_EDGE_SHAPE_TYPE, type StoryEdgeShape, type StoryEdgeShapeProps } from './story-edge-shape';

/** The derived props of one edge, from what the host read. */
export function edgeLookFor(display: Pick<MapDisplay, 'edgeLooks'>, relationId: string): Pick<StoryEdgeShapeProps, 'note' | 'broken' | 'directed' | 'bothWays'> {
    if (!display.edgeLooks) return PLAIN_EDGE;
    const look = display.edgeLooks.get(relationId);
    return { note: look?.note ?? '', broken: look?.broken ?? false, directed: true, bothWays: look?.bothWays ?? false };
}

/**
 * Which lane each one-way line has once the lines from one card to the same other card are counted again: 0, 1, 2 in the
 * order they had, so a line whose neighbour went moves up and two that were given the same lane (an Undo brought one
 * back) are apart again. A line keeps its lane wherever nothing changed.
 */
function packedLanes(editor: Editor, lines: readonly StoryEdgeShape[]): Map<string, number> {
    const ways = new Map<string, StoryEdgeShape[]>();
    for (const line of lines) {
        if (!line.props.directed) continue;
        const binding = editor.getBinding(bindingIdForRelation(line.props.relationId) as never) as { fromId: string; toId: string } | undefined;
        if (!binding) continue;
        const way = `${binding.fromId}>${binding.toId}`;
        const held = ways.get(way);
        if (held) held.push(line);
        else ways.set(way, [line]);
    }
    const lanes = new Map<string, number>();
    for (const held of ways.values()) {
        if (held.length > 1) held.sort((a, b) => a.props.lane - b.props.lane || (a.props.relationId < b.props.relationId ? -1 : 1));
        held.forEach((line, lane) => lanes.set(line.id, lane));
    }
    return lanes;
}

/**
 * Refresh what the edges show from the bible as it was just read, and where the words of each stand among the lines
 * that go its way. An edge the read did not hold yet keeps the words it shows.
 */
export function showEdges(editor: Editor, display: Pick<MapDisplay, 'edgeLooks' | 'edgeLabels'>): void {
    if (!display.edgeLooks) return;
    const lines = editor.getCurrentPageShapes().filter((s) => s.type === STORY_EDGE_SHAPE_TYPE) as unknown as StoryEdgeShape[];
    const lanes = packedLanes(editor, lines);
    const updates = lines.flatMap((s) => {
        const p = s.props;
        const label = display.edgeLabels.get(p.relationId);
        const lane = lanes.get(s.id) ?? p.lane;
        const next = label === undefined ? { lane } : { label, ...edgeLookFor(display, p.relationId), lane };
        if (sameLook(p, { ...p, ...next })) return [];
        return [{ id: s.id, type: STORY_EDGE_SHAPE_TYPE, props: next }];
    });
    if (updates.length === 0) return;
    editor.store.mergeRemoteChanges(() => {
        editor.updateShapes(updates as never);
    });
}

type Looked = Pick<StoryEdgeShapeProps, 'label' | 'note' | 'broken' | 'directed' | 'bothWays' | 'lane'>;
const sameLook = (a: Looked, b: Looked) => a.label === b.label && a.note === b.note && a.broken === b.broken && a.directed === b.directed && a.bothWays === b.bothWays && a.lane === b.lane;
const lineOf = (r: unknown): StoryEdgeShape | null => ((r as { typeName?: string; type?: string }).typeName === 'shape' && (r as { type?: string }).type === STORY_EDGE_SHAPE_TYPE ? (r as StoryEdgeShape) : null);

/**
 * Keep what the edges show to `display` through the author's own edits: an Undo or a Redo that puts a line back as it was
 * recorded is followed by `showEdges`, and so is a line that came or went, whose neighbours the same way are counted
 * again. Only an edit that changed a line's WORDS or lane, or added or removed a line, is looked at: a card dragged
 * moves its lines sixty times a second and changes none. Returns the function that stops it.
 */
export function keepEdgesShown(editor: Editor, display: Pick<MapDisplay, 'edgeLooks' | 'edgeLabels'>): () => void {
    if (!display.edgeLooks) return () => undefined;
    return editor.store.listen(
        ({ changes }) => {
            const back = Object.values(changes.added).some((r) => lineOf(r) !== null) || Object.values(changes.removed).some((r) => lineOf(r) !== null);
            const reworded = Object.values(changes.updated).some(([from, to]) => {
                const [a, b] = [lineOf(from), lineOf(to)];
                return a !== null && b !== null && !sameLook(a.props, b.props);
            });
            if (back || reworded) showEdges(editor, display);
        },
        { source: 'user', scope: 'document' },
    );
}
