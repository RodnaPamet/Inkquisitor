/**
 * THE SHAPES OF A LAYOUT, AS THE SOLVER SEES THEM (Phase 14.3). Pure, and made of `+ - * /` and the square root alone, which
 * every machine rounds the same way: no sine, cosine or tangent takes part in a decision, so the same layout gives the same
 * places on every system.
 *
 * TWO MEASURES. Whether things overlap, how far apart they are and whether one is inside another is asked of the UPRIGHT BOX
 * round each (`Solid.min`, `Solid.max`): for a thing the solver placed, and for a pin turned by quarters, that is the thing
 * itself; for a pin turned by hand it is a little more. Whether a line of sight is blocked is asked of the shape as it stands.
 * An asset's shape is not known here: it is the box of its size.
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
    return { id, shape, at, size, turn, upright: turn[4] === 1, min, max };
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
    return { id, shape, at: [x, base, z], size, turn: QUARTER_MATRICES[quarter], upright: true, min: [x - across, base, z - along], max: [x + across, base + size[1], z + along] };
}

const STOOD_AT: ReadonlySet<MarkerType> = new Set(['PLAYER_START', 'EXIT', 'SPAWN', 'CHECKPOINT', 'PATROL_POINT', 'VIEWPOINT']);
/** The room a marker keeps free: a person's where one will stand, a low box otherwise. */
export const markerSize = (type: MarkerType): V3 => [BODY_WIDTH_M, STOOD_AT.has(type) ? BODY_HEIGHT_M : LOW_MARKER_HEIGHT_M, BODY_WIDTH_M];

// ─── Boxes ─────────────────────────────────────────────────────────

export const overlaps = (a: Solid, b: Solid): boolean =>
    a.min[0] < b.max[0] - TOUCH_M && b.min[0] < a.max[0] - TOUCH_M &&
    a.min[2] < b.max[2] - TOUCH_M && b.min[2] < a.max[2] - TOUCH_M &&
    a.min[1] < b.max[1] - TOUCH_M && b.min[1] < a.max[1] - TOUCH_M;

export const within = (inner: Solid, outer: Solid): boolean => [0, 1, 2].every((i) => inner.min[i] >= outer.min[i] - TOUCH_M && inner.max[i] <= outer.max[i] + TOUCH_M);

const apart = (a: Solid, b: Solid, axis: 0 | 1 | 2): number => Math.max(0, a.min[axis] - b.max[axis], b.min[axis] - a.max[axis]);
/** Between the nearest faces of two boxes: 0 when they touch. */
export const gapBetween = (a: Solid, b: Solid): number => lengthOf(apart(a, b, 0), apart(a, b, 1), apart(a, b, 2));

/** Side by side: no further apart than `metres`, level with each other somewhere, and not merely corner to corner. */
export function nextTo(a: Solid, b: Solid, metres: number): boolean {
    const dx = apart(a, b, 0);
    const dz = apart(a, b, 2);
    const share = (axis: 0 | 1 | 2): boolean => Math.min(a.max[axis], b.max[axis]) - Math.max(a.min[axis], b.min[axis]) > TOUCH_M;
    return share(1) && ((share(0) && dz <= metres + TOUCH_M) || (share(2) && dx <= metres + TOUCH_M));
}

/** The nearest point of a box to one. */
export const nearestOf = (s: Solid, p: V3): V3 => [Math.min(Math.max(p[0], s.min[0]), s.max[0]), Math.min(Math.max(p[1], s.min[1]), s.max[1]), Math.min(Math.max(p[2], s.min[2]), s.max[2])];

/** What of the ground a thing covers lies within `radius` of a point, whole. */
export function footprintWithin(s: Solid, x: number, z: number, radius: number): boolean {
    const dx = Math.max(Math.abs(s.min[0] - x), Math.abs(s.max[0] - x));
    const dz = Math.max(Math.abs(s.min[2] - z), Math.abs(s.max[2] - z));
    return dx * dx + dz * dz <= radius * radius + TOUCH_M;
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
