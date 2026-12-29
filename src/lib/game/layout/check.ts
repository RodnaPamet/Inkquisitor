/**
 * WHAT A LAYOUT MAY BE (Phase 14.3), beyond its shape: asked before it is solved and before it is stored, every problem at
 * once, each a code and the id it is about. The solver refuses to begin on a layout with a problem. Whether an id names an
 * entry of the bible is the usecase's to ask. Pure and client-safe, so the page asks the same before it sends.
 *
 * And `buildRefusal`: whether a tool may build a layout as it stands (14.3's second part, 15.3, 16.4).
 */
import { matrixOf } from './geometry';
import {
    LAYOUT_MARKERS_MAX,
    LAYOUT_PIECES_MAX,
    LAYOUT_PROBLEMS_MAX,
    LAYOUT_RULES_MAX,
    PIECE_SIDE_MAX_M,
    PIECE_SIDE_MIN_M,
    PIN_REACH_MAX_M,
    RADIUS_MAX_M,
    ROOM_HEIGHT_MAX_M,
    ROOM_HEIGHT_MIN_M,
    ROOM_SIDE_MAX_M,
    ROOM_SIDE_MIN_M,
    RULE_DEGREES_MAX,
    RULE_METRES_MAX,
} from './limits';
import { placeOf, roomPartOf, RULE_VALUE_UNITS, shapeOf, type LayoutMarker, type LayoutPart, type LayoutPiece, type LayoutPlace, type LayoutRule, type LevelLayout } from './schema';

export const LAYOUT_PROBLEMS = [
    'TOO_MANY_PIECES',
    'TOO_MANY_MARKERS',
    'TOO_MANY_RULES',
    'ID_TWICE',
    'FLOOR_MISSING',
    'FLOOR_TURNED',
    'ROOM_TOO_SMALL',
    'ROOM_TOO_LARGE',
    'SIZE_OUT_OF_RANGE',
    'RADIUS_OUT_OF_RANGE',
    'PIN_INVALID',
    'DOOR_MISSING',
    'RULE_END_UNKNOWN',
    'RULE_ON_ITSELF',
    'RULE_MOVES_THE_ROOM',
    'RULE_NOT_FOR_THESE',
    'RULE_VALUE',
] as const;
export type LayoutProblemCode = (typeof LAYOUT_PROBLEMS)[number];
export interface LayoutProblem {
    readonly code: LayoutProblemCode;
    /** The row it is about; null for the layout as a whole. */
    readonly id: string | null;
}

export class LayoutRefusedError extends Error {
    constructor(readonly problems: readonly LayoutProblem[]) {
        super(`layout refused: ${[...new Set(problems.map((p) => p.code))].join(', ')}`);
        this.name = 'LayoutRefusedError';
    }
}

const between = (n: number, min: number, max: number): boolean => Number.isFinite(n) && n >= min && n <= max;

/** Six decimals may lose a little of a turn's length, and no more (`UNIT_LENGTH_TOLERANCE` of the transform). */
function pinProblem(pin: LayoutPlace): boolean {
    const length = pin.rotation.reduce((sum, n) => sum + n * n, 0);
    return !(pin.position.every((n) => between(n, -PIN_REACH_MAX_M, PIN_REACH_MAX_M)) && between(length, 0.998, 1.002) && pin.scale.every((n) => between(n, 0.001, 1_000)));
}

/** A quarter about up and nothing else: the walls and the grid follow the floor. */
const squareTurn = (rotation: readonly number[]): boolean => matrixOf(rotation).every((n) => Math.abs(n - Math.round(n)) < 1e-3) && matrixOf(rotation)[4] > 0.5;

function ruleProblem(rule: LayoutRule, pieces: ReadonlyMap<string, LayoutPiece>, markers: ReadonlyMap<string, LayoutMarker>): LayoutProblemCode | null {
    const known = (id: string): boolean => pieces.has(id) || markers.has(id);
    if (!known(rule.a) || !known(rule.b)) return 'RULE_END_UNKNOWN';
    if (rule.a === rule.b) return 'RULE_ON_ITSELF';
    if (roomPartOf(rule.a)) return 'RULE_MOVES_THE_ROOM';
    const on = pieces.get(rule.b);
    const shape = on ? shapeOf(on) : null;
    // One stands on a flat top, and is inside a box or within a marker's circle; the floor is no room to be put in.
    if (rule.rule === 'ON_TOP_OF' && shape !== 'BOX' && shape !== 'CYLINDER' && shape !== 'ASSET') return 'RULE_NOT_FOR_THESE';
    if (rule.rule === 'INSIDE' && (on ? (shape !== 'BOX' && shape !== 'ASSET') || roomPartOf(rule.b) !== null : !(markers.get(rule.b)!.radius > 0))) return 'RULE_NOT_FOR_THESE';
    const unit = RULE_VALUE_UNITS[rule.rule];
    if (unit === undefined ? rule.value !== null : rule.value === null || !between(rule.value, 0, unit === 'metre' ? RULE_METRES_MAX : RULE_DEGREES_MAX)) return 'RULE_VALUE';
    return null;
}

/** Everything wrong with it, the first `LAYOUT_PROBLEMS_MAX`; none for one that may be solved and stored. */
export function layoutProblems({ pieces, markers, rules }: Pick<LayoutPart, 'pieces' | 'markers' | 'rules'>): LayoutProblem[] {
    const problems: LayoutProblem[] = [];
    const say = (code: LayoutProblemCode, id: string | null = null): void => void problems.push({ code, id });
    if (pieces.length > LAYOUT_PIECES_MAX) say('TOO_MANY_PIECES');
    if (markers.length > LAYOUT_MARKERS_MAX) say('TOO_MANY_MARKERS');
    if (rules.length > LAYOUT_RULES_MAX) say('TOO_MANY_RULES');
    // Past a bound nothing more is read of it.
    if (problems.length > 0) return problems;

    const seen = new Set<string>();
    for (const { id } of [...pieces, ...markers, ...rules]) {
        if (seen.has(id)) say('ID_TWICE', id);
        seen.add(id);
    }
    const parts = new Map(pieces.flatMap((p) => (roomPartOf(p.id) ? [[roomPartOf(p.id)!, p] as const] : [])));
    // Two ids of one part are of two levels: `ID_TWICE` cannot see it.
    if (pieces.filter((p) => roomPartOf(p.id)).length !== parts.size) say('ID_TWICE');
    const floor = parts.get('floor');
    if (pieces.length > 0 && !floor) say('FLOOR_MISSING');
    for (const p of pieces) {
        if (p.pin && pinProblem(p.pin)) say('PIN_INVALID', p.id);
        else if (p === floor && p.pin && !squareTurn(p.pin.rotation)) say('FLOOR_TURNED', p.id);
        if (p === floor) {
            const [width, , length] = p.size.map((n, i) => n * (p.pin?.scale[i] ?? 1));
            if (Math.min(width, length) < ROOM_SIDE_MIN_M) say('ROOM_TOO_SMALL', p.id);
            else if (Math.max(width, length) > ROOM_SIDE_MAX_M) say('ROOM_TOO_LARGE', p.id);
        } else if (roomPartOf(p.id)) {
            if (p.size[1] < ROOM_HEIGHT_MIN_M) say('ROOM_TOO_SMALL', p.id);
            else if (p.size[1] > ROOM_HEIGHT_MAX_M) say('ROOM_TOO_LARGE', p.id);
        }
        if (!p.size.every((n) => between(n, PIECE_SIDE_MIN_M, PIECE_SIDE_MAX_M))) say('SIZE_OUT_OF_RANGE', p.id);
    }
    for (const m of markers) {
        if (m.pin && pinProblem(m.pin)) say('PIN_INVALID', m.id);
        if (!between(m.radius, 0, RADIUS_MAX_M)) say('RADIUS_OUT_OF_RANGE', m.id);
        if (m.type === 'EXIT' && m.relationId === null) say('DOOR_MISSING', m.id);
    }
    const [byPiece, byMarker] = [new Map(pieces.map((p) => [p.id, p])), new Map(markers.map((m) => [m.id, m]))];
    for (const r of rules) {
        const code = ruleProblem(r, byPiece, byMarker);
        if (code) say(code, r.id);
    }
    return problems.slice(0, LAYOUT_PROBLEMS_MAX);
}

/** What stands nowhere, though the layout was solved: there was no room for it, or the steps ran out. */
export const unplacedIn = (l: Pick<LevelLayout, 'pieces' | 'markers' | 'solver'>): string[] => (l.solver.state === 'NOT_SOLVED' ? [] : [...l.pieces, ...l.markers].filter((t) => placeOf(t) === null).map((t) => t.id));

/** The rules that had to hold and do not. */
export function unmetMusts(l: Pick<LevelLayout, 'rules' | 'solver'>): LayoutRule[] {
    const unmet = new Set(l.solver.unmet);
    return l.rules.filter((r) => r.must && unmet.has(r.id));
}

export type BuildRefusal = 'NOT_ASSESSED' | 'PARTLY_SOLVED';

/**
 * Why a tool does not build this layout; null when it may. Nothing in it is nothing assessed. One that is only partly solved
 * is built when the author said so (`buildPartly`), for this layout and no other.
 */
export function buildRefusal(l: Pick<LevelLayout, 'pieces' | 'solver'>, buildPartly: boolean): BuildRefusal | null {
    if (l.pieces.length === 0 || l.solver.state === 'NOT_SOLVED') return 'NOT_ASSESSED';
    return l.solver.state === 'PARTLY_SOLVED' && !buildPartly ? 'PARTLY_SOLVED' : null;
}
