/**
 * What a game map's edges show beside their relation's label (12.6): what a way needs, how many are paid out, that its
 * condition is broken, and that it goes one way. Read from the bible beside the rows, like a card's name, and put on the
 * canvas as a REMOTE change (`showEdges`): no edit, no undo step, never autosaved, and never in a row
 * (`tldrawToRows` drops the whole line shape).
 *
 * A story's maps have no looks (`MapDisplay.edgeLooks` absent), and nothing here touches one of their edges.
 */
import type { Editor } from 'tldraw';

import type { MapDisplay } from './serializer';
import { PLAIN_EDGE, STORY_EDGE_SHAPE_TYPE, type StoryEdgeShape, type StoryEdgeShapeProps } from './story-edge-shape';

/** The derived props of one edge, from what the host read. */
export function edgeLookFor(display: Pick<MapDisplay, 'edgeLooks'>, relationId: string): Pick<StoryEdgeShapeProps, 'note' | 'broken' | 'directed' | 'bothWays'> {
    if (!display.edgeLooks) return PLAIN_EDGE;
    const look = display.edgeLooks.get(relationId);
    return { note: look?.note ?? '', broken: look?.broken ?? false, directed: true, bothWays: look?.bothWays ?? false };
}

/** Refresh what the edges show from the bible as it was just read. An edge the read did not hold yet keeps what it shows. */
export function showEdges(editor: Editor, display: Pick<MapDisplay, 'edgeLooks' | 'edgeLabels'>): void {
    if (!display.edgeLooks) return;
    const updates = editor.getCurrentPageShapes().flatMap((s) => {
        if (s.type !== STORY_EDGE_SHAPE_TYPE) return [];
        const p = (s as unknown as StoryEdgeShape).props;
        const label = display.edgeLabels.get(p.relationId);
        if (label === undefined) return [];
        const next = { label, ...edgeLookFor(display, p.relationId) };
        if (p.label === next.label && p.note === next.note && p.broken === next.broken && p.directed === next.directed && p.bothWays === next.bothWays) return [];
        return [{ id: s.id, type: STORY_EDGE_SHAPE_TYPE, props: next }];
    });
    if (updates.length === 0) return;
    editor.store.mergeRemoteChanges(() => {
        editor.updateShapes(updates as never);
    });
}
