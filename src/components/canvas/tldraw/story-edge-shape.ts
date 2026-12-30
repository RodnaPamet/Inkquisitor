/**
 * The DRAWN half of a story edge.
 *
 * Carved from inflect-compliance's `process-edge-shape.ts`
 * (docs/carve-manifest.md), without the process variants and automation
 * kinds: a story edge is one solid line, labelled with its relation.
 *
 * ═══ WHY TWO RECORDS FOR ONE EDGE ═══
 *
 * A `BindingUtil` cannot draw (it has lifecycle hooks and no `component()`),
 * so the binding owns identity — `relationId` and the two element ids, what
 * the serializer reads — and this SHAPE owns pixels, hit-testing and
 * selectability. It is DERIVED: rebuilt from the bindings on every load and
 * never persisted. `partitionCanvas` sorts it into a `derived` bucket that
 * nothing writes; left in the default `freeform` arm it would be saved, then
 * re-derived AND restored on the next load, doubling on every save.
 *
 * `dx` / `dy` (the offset to the far endpoint) and `label` are derived too,
 * which is why resize is refused: a capability whose result cannot be saved
 * reports success and discards. So are the five a game's maps set (12.6):
 * `note` and `broken`, what the bible keeps on the relation, `directed`,
 * `bothWays`, and `lane`, which of the lines from the same card to the same
 * card this one is.
 * A story's edge has none of them ('', false and 0) and is drawn as it always was.
 */
import { T, type RecordProps, type TLBaseShape, type TLShapeId } from 'tldraw';

import { STORY_EDGE_SHAPE_TYPE } from '@/lib/canvas/shape-types';

export { STORY_EDGE_SHAPE_TYPE };

export type StoryEdgeShapeProps = {
    /** The relation this line draws (the binding's `relationId`). */
    relationId: string;
    /** The relation type's label, copied from the bible on load. `''` for none. */
    label: string;
    /** Offset from this shape's origin to the far endpoint. Derived. */
    dx: number;
    dy: number;
    /** 12.6: a second line under the label (what the way needs, how many). `''` for none. Derived. */
    note: string;
    /** 12.6: the condition names a deleted entry: a dashed line. Derived. */
    broken: boolean;
    /** 12.6: drawn one way, with a head, beside the edge that comes back. Derived. */
    directed: boolean;
    /** 12.6: the relation says the same from either end, so a directed line has no head. Derived. */
    bothWays: boolean;
    /**
     * 12.6: which of the lines from the SAME card to the SAME card this is, the first 0. Two relations may go the same
     * way between two cards ("leads to" and "opens"): they are one line on the canvas, and each says its words in a place
     * of its own (`edgeDrawing`), or the one's words would cover the other's name and read as its own. Derived.
     */
    lane: number;
};

export type StoryEdgeShape = TLBaseShape<typeof STORY_EDGE_SHAPE_TYPE, StoryEdgeShapeProps>;

export const storyEdgeShapeProps: RecordProps<StoryEdgeShape> = {
    relationId: T.string,
    label: T.string,
    dx: T.number,
    dy: T.number,
    note: T.string,
    broken: T.boolean,
    directed: T.boolean,
    bothWays: T.boolean,
    lane: T.number,
};

/** What an edge shows on a map without the game's four: exactly what every edge showed before them. */
export const PLAIN_EDGE = { note: '', broken: false, directed: false, bothWays: false, lane: 0 } as const;

/** How far a one-way line stands to the right of the straight line between its two cards, in page units. */
const LANE_OFFSET = 5;
/** Half the width of its head, which is twice as long as that. */
const HEAD = 7;
/**
 * The most a line's words are high, in page units: its relation's name on one row and two rows of its note, 16 each
 * (`StoryEdgeShapeUtil`: `leading-4`, `truncate`, `line-clamp-2`). The words of the next line the same way stand this
 * far on, so no two of them share a place whichever way the line runs.
 */
export const EDGE_WORDS_HEIGHT = 48;

/** The smallest lane none of `taken` has: where the next line the same way between two cards goes. */
export function freeLane(taken: Iterable<number>): number {
    const held = new Set(taken);
    let lane = 0;
    while (held.has(lane)) lane += 1;
    return lane;
}

export interface EdgeDrawing {
    start: { x: number; y: number };
    end: { x: number; y: number };
    /** Where the label is held. */
    label: { x: number; y: number };
    /** Which way the label lies from there: (0, 0) is centred on it, and a unit vector puts the whole of it on that side. */
    side: { x: number; y: number };
    /** The head's three points, or null on a line with no direction. */
    head: Array<{ x: number; y: number }> | null;
}

/**
 * Where an edge's line, label and head go. A plain line runs from centre to centre with its label in the middle. A
 * DIRECTED one (12.6) runs from one card's border to the other's (`edgeLineGeometry`) on its own right-hand side, with
 * its head at its end and its label beside it, nearer its start, so a way there and the way back are two lines, each of which can be
 * read and pointed at. A relation that says the same from either end (`bothWays`) runs like that with no head: an arrow
 * would claim a direction the bible does not hold.
 *
 * TWO RELATIONS THE SAME WAY between the same two cards are the same line, and their words must not be: the words of
 * `lane` n stand n times `EDGE_WORDS_HEIGHT` further up or down the page than the first's. Up or down, because the
 * words are rows whatever the line's angle, so one full height apart they never touch; and to the side the line keeps
 * its words on (down for a line running right, up for one running left, whose way back has the other side), or, for a
 * line nearer upright, on towards its end.
 */
export function edgeDrawing({ dx, dy, directed, bothWays = false, lane = 0 }: Pick<StoryEdgeShapeProps, 'dx' | 'dy' | 'directed'> & { bothWays?: boolean; lane?: number }): EdgeDrawing {
    const length = Math.hypot(dx, dy);
    if (!directed || length === 0) return { start: { x: 0, y: 0 }, end: { x: dx, y: dy }, label: { x: dx / 2, y: dy / 2 }, side: { x: 0, y: 0 }, head: null };
    const along = { x: dx / length, y: dy / length };
    const aside = { x: -along.y, y: along.x };
    const at = (part: number, off: number, on = 0) => ({ x: dx * part + aside.x * off + along.x * on, y: dy * part + aside.y * off + along.y * on });
    return {
        start: at(0, LANE_OFFSET),
        end: at(1, LANE_OFFSET),
        label: { x: at(0.38, LANE_OFFSET + 3).x, y: at(0.38, LANE_OFFSET + 3).y + lane * EDGE_WORDS_HEIGHT * Math.sign(Math.abs(aside.y) >= Math.abs(aside.x) ? aside.y : along.y) },
        side: aside,
        head: bothWays ? null : [at(1, LANE_OFFSET), at(1, LANE_OFFSET + HEAD, -2 * HEAD), at(1, LANE_OFFSET - HEAD, -2 * HEAD)],
    };
}

const EDGE_SHAPE_PREFIX = 'shape:edge-';

/** A stable shape id for a relation: seeding twice must not draw two lines. */
export function shapeIdForRelation(relationId: string): TLShapeId {
    return `${EDGE_SHAPE_PREFIX}${relationId}` as TLShapeId;
}

/** The inverse, for resolving a selected line back to its relation. */
export function relationIdFromShapeId(id: string): string | null {
    return id.startsWith(EDGE_SHAPE_PREFIX) ? id.slice(EDGE_SHAPE_PREFIX.length) : null;
}

/** The minimum of tldraw's `Box` this module needs. */
export interface CentredBounds {
    center: { x: number; y: number };
    w?: number;
    h?: number;
}

/** How far a line leaving a box's centre along (`ux`, `uy`) runs before it is outside the box. */
const wayOut = (b: CentredBounds, ux: number, uy: number) => Math.min(ux === 0 ? Infinity : (b.w ?? 0) / 2 / Math.abs(ux), uy === 0 ? Infinity : (b.h ?? 0) / 2 / Math.abs(uy));

/**
 * Where an edge line sits, given its two endpoints' bounds. Shared by the
 * seed on load and the reposition when a node moves, so the two agree.
 *
 * Centre to centre; a DIRECTED line (12.6) border to border, so that it crosses neither card's words, its head stands
 * where it arrives, and a card taken by its middle is the card and not the line. Cards that overlap keep the centres.
 */
export function edgeLineGeometry(from: CentredBounds, to: CentredBounds, directed = false): { x: number; y: number; dx: number; dy: number } {
    const dx = to.center.x - from.center.x;
    const dy = to.center.y - from.center.y;
    const length = Math.hypot(dx, dy);
    if (directed && length > 0) {
        const [ux, uy] = [dx / length, dy / length];
        const [out, into] = [wayOut(from, ux, uy), wayOut(to, ux, uy)];
        const between = length - out - into;
        if (between > 0) return { x: from.center.x + ux * out, y: from.center.y + uy * out, dx: ux * between, dy: uy * between };
    }
    return { x: from.center.x, y: from.center.y, dx: to.center.x - from.center.x, dy: to.center.y - from.center.y };
}
