/**
 * THE SHAPES OF A LAYOUT, AS THE SOLVER SEES THEM (Phase 14.3). Pure, and made of `+ - * /` and the square root alone, which
 * every machine rounds the same way: no sine, cosine or tangent takes part in a decision, so the same layout gives the same
 * places on every system.
 *
 * WHAT IS MEASURED. Whether things overlap, how far apart they are and whether one is inside another is asked of the box of a
 * thing's size AS IT STANDS, however it was turned: a wall pinned slantwise is that wall, and not the upright box round it.
 * That upright box (`Solid.min`, `Solid.max`) is the thing itself while it stands square to the room, which is nearly always,
 * and the quick question asked first otherwise. Whether a line of sight is blocked is asked of the shape: round for a
 * CYLINDER, a slope for a RAMP and STAIRS. An asset's shape is not known here: it is the box of its size.
 */
import type { LayoutPlace, LayoutShape, MarkerType } from './schema';
import { BODY_HEIGHT_M, BODY_WIDTH_M, LOW_MARKER_HEIGHT_M } from './limits';

/** Two things that touch do not overlap: a millionth of a metre is what sums of decimals may lose. */
export const TOUCH_M = 1e-6;

export type V3 = readonly [number, number, number];
/** A 3x3 matrix by rows. */
type M3 = readonly [number, number, number, number, number, number, number, number, number];

export interface Solid {
    readonly id: string;
    readonly shape: LayoutShape | 'ASSET' | 'MARKER';
    /** The middle of its base. */
    readonly at: V3;
    /** Its true size, scale in. */
    readonly size: V3;
    readonly turn: M3;
    /** It stands upright, turned about the vertical alone. */
    readonly upright: boolean;
    /** Turned by quarters alone, about any side: `min` and `max` are the thing itself. */
    readonly square: boolean;
    readonly min: V3;
    readonly max: V3;
}

/** Exactly 0, 1 or -1 where six decimals of a quarter turn lost a little. */
const snap = (n: number): number => {
    const near = Math.round(n);
    return Math.abs(n - near) < 1e-5 ? near + 0 : n;
};

/** The matrix of a turn. The length of the quaternion is divided out, so six decimals of it do no harm. */
export function matrixOf([x, y, z, w]: readonly number[]): M3 {
    const s = 2 / (x * x + y * y + z * z + w * w);
    return [
        snap(1 - s * (y * y + z * z)), snap(s * (x * y - z * w)), snap(s * (x * z + y * w)),
        snap(s * (x * y + z * w)), snap(1 - s * (x * x + z * z)), snap(s * (y * z - x * w)),
        snap(s * (x * z - y * w)), snap(s * (y * z + x * w)), snap(1 - s * (x * x + y * y)),
    ];
}

/** The four turns the solver gives, about up, by quarters: each a front along +Z, +X, -Z and -X. */
export const QUARTERS: ReadonlyArray<readonly [number, number, number, number]> = Object.freeze([
    [0, 0, 0, 1],
    [0, 0.707107, 0, 0.707107],
    [0, 1, 0, 0],
    [0, -0.707107, 0, 0.707107],
]);
const QUARTER_MATRICES = QUARTERS.map(matrixOf);

/** Multiplied, never raised to a power: a power is the machine's own sum, and two may differ in the last place. */
const lengthOf = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z);

const times = (m: M3, x: number, y: number, z: number): V3 => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];

function solidOf(id: string, shape: Solid['shape'], at: V3, size: V3, turn: M3): Solid {
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (const x of [-size[0] / 2, size[0] / 2]) {
        for (const y of [0, size[1]]) {
            for (const z of [-size[2] / 2, size[2] / 2]) {
                const corner = times(turn, x, y, z);
                for (let i = 0; i < 3; i++) {
                    min[i] = Math.min(min[i], at[i] + corner[i]);
                    max[i] = Math.max(max[i], at[i] + corner[i]);
                }
            }
        }
    }
    return { id, shape, at, size, turn, upright: turn[4] === 1, square: turn.every((n) => n === 0 || n === 1 || n === -1), min, max };
}

/** A thing at a place, its scale taken into its size. */
export function solidAt(id: string, shape: Solid['shape'], size: readonly number[], place: LayoutPlace): Solid {
    const [x, y, z] = place.position;
    return solidOf(id, shape, [x, y, z], [size[0] * place.scale[0], size[1] * place.scale[1], size[2] * place.scale[2]], matrixOf(place.rotation));
}

/** The same thing on the solver's grid: a middle, a base and a quarter. What `solidAt` gives for it, without eight corners. */
export function solidOnGrid(id: string, shape: Solid['shape'], size: V3, x: number, base: number, z: number, quarter: number): Solid {
    const across = quarter % 2 === 0 ? size[0] / 2 : size[2] / 2;
    const along = quarter % 2 === 0 ? size[2] / 2 : size[0] / 2;
    return { id, shape, at: [x, base, z], size, turn: QUARTER_MATRICES[quarter], upright: true, square: true, min: [x - across, base, z - along], max: [x + across, base + size[1], z + along] };
}

const STOOD_AT: ReadonlySet<MarkerType> = new Set(['PLAYER_START', 'EXIT', 'SPAWN', 'CHECKPOINT', 'PATROL_POINT', 'VIEWPOINT']);
/** The room a marker keeps free: a person's where one will stand, a low box otherwise. */
export const markerSize = (type: MarkerType): V3 => [BODY_WIDTH_M, STOOD_AT.has(type) ? BODY_HEIGHT_M : LOW_MARKER_HEIGHT_M, BODY_WIDTH_M];

// ─── Boxes ─────────────────────────────────────────────────────────

const boxesOverlap = (a: Solid, b: Solid): boolean =>
    a.min[0] < b.max[0] - TOUCH_M && b.min[0] < a.max[0] - TOUCH_M &&
    a.min[2] < b.max[2] - TOUCH_M && b.min[2] < a.max[2] - TOUCH_M &&
    a.min[1] < b.max[1] - TOUCH_M && b.min[1] < a.max[1] - TOUCH_M;

/** The eight corners of a thing as it stands. Two are on one edge when their places in the list differ in one binary digit. */
function cornersOf(s: Solid): V3[] {
    return [0, 1, 2, 3, 4, 5, 6, 7].map((i) => worldOf(s, [((i & 1) - 0.5) * s.size[0], ((i >> 1) & 1) * s.size[1], ((i >> 2) - 0.5) * s.size[2]]));
}
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const sidesOf = ({ turn: m }: Solid): V3[] => [[m[0], m[3], m[6]], [m[1], m[4], m[7]], [m[2], m[5], m[8]]];

/** Two boxes stand in each other when none of the fifteen directions that could part them does. */
function crookedOverlap(a: Solid, b: Solid): boolean {
    const [mine, theirs] = [sidesOf(a), sidesOf(b)];
    const [p, q] = [cornersOf(a), cornersOf(b)];
    const parts = (way: V3): boolean => {
        const length = lengthOf(...way);
        // Two sides along each other: their own directions say what this one would.
        if (length < 1e-3) return false;
        const [along, across] = [p.map((c) => dot(c, way) / length), q.map((c) => dot(c, way) / length)];
        return Math.min(Math.max(...along), Math.max(...across)) - Math.max(Math.min(...along), Math.min(...across)) <= TOUCH_M;
    };
    if ([...mine, ...theirs].some(parts)) return false;
    return !mine.some((u) => theirs.some((v) => parts([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]])));
}
export const overlaps = (a: Solid, b: Solid): boolean => boxesOverlap(a, b) && ((a.square && b.square) || crookedOverlap(a, b));

/** Every corner of `inner` in `outer`. */
export function within(inner: Solid, outer: Solid): boolean {
    if (outer.square) return [0, 1, 2].every((i) => inner.min[i] >= outer.min[i] - TOUCH_M && inner.max[i] <= outer.max[i] + TOUCH_M);
    const [w, h, l] = outer.size;
    return cornersOf(inner).every((c) => {
        const [x, y, z] = localOf(outer, ...c);
        return Math.abs(x) <= w / 2 + TOUCH_M && Math.abs(z) <= l / 2 + TOUCH_M && y >= -TOUCH_M && y <= h + TOUCH_M;
    });
}

/** The nearest point of a thing's box to one. */
export function nearestOf(s: Solid, p: V3): V3 {
    if (s.square) return [Math.min(Math.max(p[0], s.min[0]), s.max[0]), Math.min(Math.max(p[1], s.min[1]), s.max[1]), Math.min(Math.max(p[2], s.min[2]), s.max[2])];
    const [x, y, z] = localOf(s, ...p);
    const [w, h, l] = s.size;
    return worldOf(s, [Math.min(Math.max(x, -w / 2), w / 2), Math.min(Math.max(y, 0), h), Math.min(Math.max(z, -l / 2), l / 2)]);
}

const cut01 = (n: number): number => Math.min(1, Math.max(0, n));
/** Between the nearest points of two edges, p to q and r to s. */
function betweenEdges(p: V3, q: V3, r: V3, s: V3): number {
    const [u, v, w] = [minus(q, p), minus(s, r), minus(p, r)];
    const [a, b, c, d, e] = [dot(u, u), dot(u, v), dot(v, v), dot(u, w), dot(v, w)];
    const flat = a * c - b * b;
    let along = flat > 1e-9 * a * c ? cut01((b * e - c * d) / flat) : 0;
    const across = cut01((b * along + e) / c);
    along = cut01((b * across - d) / a);
    return lengthOf(w[0] + along * u[0] - across * v[0], w[1] + along * u[1] - across * v[1], w[2] + along * u[2] - across * v[2]);
}
const EDGES = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [1, 2, 4].flatMap((bit) => ((i & bit) === 0 ? [[i, i | bit] as const] : [])));
/** The nearest points of two boxes apart from each other are a corner of one and the other, or one on an edge of each. */
function crookedGap(a: Solid, b: Solid): number {
    if (overlaps(a, b)) return 0;
    const [p, q] = [cornersOf(a), cornersOf(b)];
    const from = (corners: V3[], s: Solid): number[] => corners.map((c) => lengthOf(...minus(c, nearestOf(s, c))));
    return Math.min(...from(p, b), ...from(q, a), ...EDGES.flatMap(([i, j]) => EDGES.map(([k, l]) => betweenEdges(p[i], p[j], q[k], q[l]))));
}

const apart = (a: Solid, b: Solid, axis: 0 | 1 | 2): number => Math.max(0, a.min[axis] - b.max[axis], b.min[axis] - a.max[axis]);
/** Between the nearest faces of two boxes: 0 when they touch. */
export const gapBetween = (a: Solid, b: Solid): number => (a.square && b.square ? lengthOf(apart(a, b, 0), apart(a, b, 1), apart(a, b, 2)) : crookedGap(a, b));

/** Side by side: no further apart than `metres`, level with each other somewhere, and not merely corner to corner. */
export function nextTo(a: Solid, b: Solid, metres: number): boolean {
    const share = (axis: 0 | 1 | 2): boolean => Math.min(a.max[axis], b.max[axis]) - Math.max(a.min[axis], b.min[axis]) > TOUCH_M;
    return share(1) && (share(0) || share(2)) && gapBetween(a, b) <= metres + TOUCH_M;
}

/** What of the ground a thing covers lies within `radius` of a point, whole. */
export function footprintWithin(s: Solid, x: number, z: number, radius: number): boolean {
    const near = (px: number, pz: number): boolean => (px - x) * (px - x) + (pz - z) * (pz - z) <= radius * radius + TOUCH_M;
    return s.square ? [s.min[0], s.max[0]].every((px) => [s.min[2], s.max[2]].every((pz) => near(px, pz))) : cornersOf(s).every((c) => near(c[0], c[2]));
}

// ─── Which way a thing looks ───────────────────────────────────────

/** The cosine of 0 to 180 degrees by its series, so that no machine's own cosine decides. Right to twelve places. */
export function cosineOf(degrees: number): number {
    if (degrees > 90) return -cosineOf(180 - degrees);
    const x = (degrees * Math.PI) / 180;
    const x2 = x * x;
    let term = 1;
    let sum = 1;
    for (let n = 1; n <= 11; n++) {
        term *= -x2 / ((2 * n - 1) * (2 * n));
        sum += term;
    }
    return sum;
}

/** Whether `a`'s front points at the middle of `b`, seen from above, no further off than `degrees`. */
export function faces(a: Solid, b: Solid, degrees: number): boolean {
    const front = [a.turn[2], a.turn[8]];
    const way = [b.at[0] - a.at[0], b.at[2] - a.at[2]];
    const lengths = lengthOf(front[0], 0, front[1]) * lengthOf(way[0], 0, way[1]);
    // One straight above the other, or a front that points up: it looks nowhere on the plan.
    if (lengths < 1e-4) return false;
    return front[0] * way[0] + front[1] * way[1] >= cosineOf(degrees) * lengths - 1e-9 * lengths;
}

// ─── A thing's own frame ───────────────────────────────────────────

/** A point as the thing has it: from the middle of its base, its front along +Z. */
export function localOf(s: Solid, x: number, y: number, z: number): V3 {
    const [dx, dy, dz] = [x - s.at[0], y - s.at[1], z - s.at[2]];
    const m = s.turn;
    return [m[0] * dx + m[3] * dy + m[6] * dz, m[1] * dx + m[4] * dy + m[7] * dz, m[2] * dx + m[5] * dy + m[8] * dz];
}

/** The other way: a point of the thing's own frame, in the room. */
function worldOf(s: Solid, p: V3): V3 {
    const [x, y, z] = times(s.turn, ...p);
    return [s.at[0] + x, s.at[1] + y, s.at[2] + z];
}

export const isSlope = (s: Solid): boolean => s.shape === 'RAMP' || s.shape === 'STAIRS';

/** Whether a line from one point to another passes through the thing, further than touching it. */
export function lineMeets(s: Solid, from: V3, to: V3): boolean {
    const p = localOf(s, ...from);
    const q = localOf(s, ...to);
    const d: V3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const [w, h, l] = s.size;
    let enter = 0;
    let leave = 1;
    /** Keep what of the line has `at + t * by <= 0`. */
    const cut = (at: number, by: number): void => {
        if (by === 0) {
            if (at >= -TOUCH_M) enter = 2;
        } else if (by > 0) leave = Math.min(leave, -at / by);
        else enter = Math.max(enter, -at / by);
    };
    cut(-p[1], -d[1]);
    cut(p[1] - h, d[1]);
    if (s.shape === 'CYLINDER') {
        const [px, pz, dx, dz] = [(2 * p[0]) / w, (2 * p[2]) / l, (2 * d[0]) / w, (2 * d[2]) / l];
        const a = dx * dx + dz * dz;
        const c = px * px + pz * pz - 1;
        if (a === 0) {
            if (c >= -TOUCH_M) return false;
        } else {
            const b = px * dx + pz * dz;
            const under = b * b - a * c;
            if (under <= 0) return false;
            const root = Math.sqrt(under);
            enter = Math.max(enter, (-b - root) / a);
            leave = Math.min(leave, (-b + root) / a);
        }
    } else {
        cut(-w / 2 - p[0], -d[0]);
        cut(p[0] - w / 2, d[0]);
        cut(-l / 2 - p[2], -d[2]);
        cut(p[2] - l / 2, d[2]);
        // Under the slope: y <= h * (l/2 - z) / l.
        if (isSlope(s)) cut(p[1] * l - h * (l / 2 - p[2]), d[1] * l + h * d[2]);
    }
    const length = lengthOf(...d);
    return (leave - enter) * length > TOUCH_M;
}
