/**
 * Put the entries one step from a card on the map, with the relations that join them to it (12.6), in ONE undoable step:
 * the cards on the free places round it (`placesAround`), then their edges. An entry already drawn is left where it is,
 * and an edge already drawn is not drawn twice (`drawRelationEdge`). The store listener sees nodes added, which is what
 * saves the map.
 */
import type { Editor, TLShapeId } from 'tldraw';

import { NODE_DEFAULT_H, NODE_DEFAULT_W } from '@/lib/canvas/limits';
import { placesAround, type PlacedBox } from '@/lib/canvas/place-around';
import { sameFromBothEnds } from '@/lib/canvas/relation-picker';
import { drawRelationEdge } from './arrow-to-edge';
import type { NodeDisplay } from './serializer';
import { STORY_NODE_SHAPE_TYPE, shapeIdForElement, type StoryNodeShape } from './story-node-shape';

export interface NeighbourRelation {
    relationId: string;
    sourceElementId: string;
    targetElementId: string;
    label: string;
    type: string;
}

function cards(editor: Editor): StoryNodeShape[] {
    return editor.getCurrentPageShapes().filter((s): s is StoryNodeShape => s.type === STORY_NODE_SHAPE_TYPE);
}

function boxOf(editor: Editor, card: StoryNodeShape): PlacedBox {
    const at = editor.getShapePageBounds(card.id);
    return at ? { x: at.x, y: at.y, w: at.w, h: at.h } : { x: card.x, y: card.y, w: card.props.w, h: card.props.h };
}

export function addNeighbourNodes(
    editor: Editor,
    fromElementId: string,
    entries: ReadonlyArray<{ elementId: string; display: NodeDisplay }>,
    relations: readonly NeighbourRelation[],
): { added: number } {
    const drawn = cards(editor);
    const from = drawn.find((c) => c.props.elementId === fromElementId);
    if (!from) return { added: 0 };
    const there = new Set(drawn.map((c) => c.props.elementId));
    const fresh = entries.filter((e) => !there.has(e.elementId));
    const places = placesAround(boxOf(editor, from), drawn.map((c) => boxOf(editor, c)), fresh.length);
    editor.markHistoryStoppingPoint('add-neighbours');
    editor.run(() => {
        editor.createShapes(
            fresh.map((e, i) => ({
                id: shapeIdForElement(e.elementId) as TLShapeId,
                type: STORY_NODE_SHAPE_TYPE,
                x: places[i].x,
                y: places[i].y,
                props: { w: NODE_DEFAULT_W, h: NODE_DEFAULT_H, elementId: e.elementId, lane: null, ...e.display, detail: e.display.detail ?? '' },
            })) as never,
        );
        for (const r of relations) drawRelationEdge(editor, r, r.label, undefined, { directed: true, bothWays: sameFromBothEnds(r.type) });
    });
    return { added: fresh.length };
}
