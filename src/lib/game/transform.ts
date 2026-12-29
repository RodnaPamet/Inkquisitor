/**
 * ONE FRAME, AND HOW EACH TOOL WRITES THE SAME PLACE (Phase 14.1, D77). Pure and client-safe.
 *
 * Everything we store about a place is in OUR FRAME, glTF's: metres, right-handed, +Y up, a thing's front along +Z, so its
 * left is +X. Each tool turns the axes its own way, and one of them also counts in centimetres:
 *
 *              position                quaternion (named)      size                 one metre is
 *   Blender    (x, -z, y)              (qx, -qz, qy, qw)       (sx, sz, sy)         1
 *   Unity      (-x, y, z)              (qx, -qy, -qz, qw)      (sx, sy, sz)         1
 *   Unreal     (z, -x, y) x 100        (-qz, qx, -qy, qw)      (sz, sx, sy) x 100   100
 *   Maya       (x, y, z) x 100         (qx, qy, qz, qw)        (sx, sy, sz) x 100   100
 *
 * A tool is ONE ROW here, `ToolFrame`: which of our axes each of its axes is, with a sign, and what a metre is. The other
 * three columns follow from it, so a sign cannot be right for places and wrong for turns:
 *
 *   a size takes the axes without their signs, and the unit;
 *   a scale takes the axes without their signs, and NOT the unit (a thing twice as large is twice as large everywhere);
 *   a turn takes the axes as a vector does, and is turned round once more when the tool is of the other hand (`hand`):
 *   for a map M, the turn R becomes M R M⁻¹, whose quaternion is (det M · M·(qx, qy, qz), qw).
 *
 * `tests/unit/game/transform.test.ts` works the matrix out from each tool's own words (which way is up, which way a front
 * points, which hand), never from this table, and holds the two to each other over 2,000 turns.
 *
 * ROUNDING is in our frame, before the axes move: 0.0001 m for a position or a size, six decimals for a turn or a scale. So
 * the same place gives the same figures however it was reached, and a tool's figures are ours times its unit exactly. The
 * figures are for a plan, a fixture and a read-back to compare; they are not a tool's own binary numbers.
 *
 * REFUSED, by code, never repaired: a figure that is not a finite number, a scale or a size that is not above zero (a
 * negative scale mirrors a thing, and each tool undoes that differently), and a quaternion whose length is not 1.
 *
 * Quaternions have NAMED members everywhere. Blender writes W first and the others write it last; an array would be read
 * wrong one day and nothing would say so.
 */
import type { Tool } from '@/lib/tools/contract';

export const OUR_FRAME = 'GLTF_METRE_RH_Y_UP_FRONT_Z';
/** What one unit of our frame is. Written in every file beside the frame's name, so a reader never guesses. */
export const OUR_METRES_PER_UNIT = 1;

export interface Vec3 {
    readonly x: number;
    readonly y: number;
    readonly z: number;
}
export interface Quat {
    readonly qx: number;
    readonly qy: number;
    readonly qz: number;
    readonly qw: number;
}
/** Where a thing stands, which way it is turned, and how much larger than itself it is. */
export interface Place {
    readonly position: Vec3;
    readonly rotation: Quat;
    readonly scale: Vec3;
}

export type Axis = 'x' | 'y' | 'z';
/** One of our axes, with its sign: `-z` is "our z, the other way round". */
export type SignedAxis = Axis | `-${Axis}`;

export interface ToolFrame {
    /** What the tool's own x, y and z are, in our axes. */
    readonly axes: readonly [SignedAxis, SignedAxis, SignedAxis];
    /** How many of the tool's units one metre is. */
    readonly unitsPerMetre: number;
}

export const TOOL_FRAMES: Readonly<Record<Tool, ToolFrame>> = Object.freeze({
    BLENDER: { axes: ['x', '-z', 'y'], unitsPerMetre: 1 },
    UNITY: { axes: ['-x', 'y', 'z'], unitsPerMetre: 1 },
    UNREAL: { axes: ['z', '-x', 'y'], unitsPerMetre: 100 },
    MAYA: { axes: ['x', 'y', 'z'], unitsPerMetre: 100 },
});

export const POSITION_DECIMALS = 4;
export const ROTATION_DECIMALS = 6;
export const SCALE_DECIMALS = 6;
/** How far a quaternion's length may be from 1: what six decimals and a tool's 32-bit numbers can lose, and no more. */
export const UNIT_LENGTH_TOLERANCE = 0.001;

export const TRANSFORM_REFUSALS = ['NOT_FINITE', 'SCALE_NOT_POSITIVE', 'SIZE_NOT_POSITIVE', 'NOT_A_ROTATION'] as const;
export type TransformRefusal = (typeof TRANSFORM_REFUSALS)[number];

export class TransformRefusedError extends Error {
    constructor(readonly reason: TransformRefusal) {
        super(`transform refused: ${reason}`);
        this.name = 'TransformRefusedError';
    }
}

/** Rounded half away from zero by the decimal text, so 1.00005 is not lost to its binary neighbour; never `-0`. */
export function roundTo(value: number, decimals: number): number {
    if (!Number.isFinite(value)) throw new TransformRefusedError('NOT_FINITE');
    const scale = 10 ** decimals;
    const rounded = (Math.sign(value) * Math.round(Number((Math.abs(value) * scale).toPrecision(15)))) / scale;
    return rounded === 0 ? 0 : rounded;
}

const vec = (of: (axis: Axis) => number): Vec3 => ({ x: of('x'), y: of('y'), z: of('z') });
const roundVec = (v: Vec3, decimals: number): Vec3 => vec((a) => roundTo(v[a], decimals));

function positive(v: Vec3, reason: 'SCALE_NOT_POSITIVE' | 'SIZE_NOT_POSITIVE'): Vec3 {
    for (const a of ['x', 'y', 'z'] as const) {
        if (!Number.isFinite(v[a])) throw new TransformRefusedError('NOT_FINITE');
        if (v[a] <= 0) throw new TransformRefusedError(reason);
    }
    return v;
}

/** The same turn at length 1 and six decimals, or refused. Its sign is kept: `q` and `-q` are one turn, and `degreesBetween` says so. */
export function unitQuat(q: Quat): Quat {
    const length = Math.hypot(q.qx, q.qy, q.qz, q.qw);
    if (!Number.isFinite(length)) throw new TransformRefusedError('NOT_FINITE');
    if (Math.abs(length - 1) > UNIT_LENGTH_TOLERANCE) throw new TransformRefusedError('NOT_A_ROTATION');
    const of = (n: number): number => roundTo(n / length, ROTATION_DECIMALS);
    return { qx: of(q.qx), qy: of(q.qy), qz: of(q.qz), qw: of(q.qw) };
}

/** A turn about our +Y, in degrees: positive turns a front from +Z towards +X, a thing's own left. */
export function turnAboutUp(degrees: number): Quat {
    const half = (degrees * Math.PI) / 360;
    return unitQuat({ qx: 0, qy: Math.sin(half), qz: 0, qw: Math.cos(half) });
}

/** The angle between two turns, in degrees: 0 for one turn written with either sign. */
export function degreesBetween(a: Quat, b: Quat): number {
    const p = unitQuat(a);
    const q = unitQuat(b);
    // Through the difference, not the arc cosine, which loses everything under about 0.05 degrees.
    const apart = (sign: 1 | -1): number => Math.hypot(p.qx - sign * q.qx, p.qy - sign * q.qy, p.qz - sign * q.qz, p.qw - sign * q.qw);
    return (4 * Math.asin(Math.min(1, Math.min(apart(1), apart(-1)) / 2)) * 180) / Math.PI;
}

export interface FrameConverter {
    readonly frame: ToolFrame;
    position(p: Vec3): Vec3;
    rotation(q: Quat): Quat;
    /** How large a thing is, in the tool's units. */
    size(s: Vec3): Vec3;
    scale(s: Vec3): Vec3;
    place(p: Place): Place;
    /** What a tool wrote or read back, in our frame. */
    readonly back: Readonly<Record<'position' | 'size' | 'scale', (v: Vec3) => Vec3>> & { rotation(q: Quat): Quat; place(p: Place): Place };
}

/** Both ways between our frame and the one `frame` describes. A row that does not use each axis once is no frame. */
export function converterFor(frame: ToolFrame): FrameConverter {
    const rows = frame.axes.map((s) => ({ from: s.at(-1) as Axis, sign: s.startsWith('-') ? (-1 as const) : (1 as const) }));
    if (new Set(rows.map((r) => r.from)).size !== 3) throw new Error('a frame uses each of the three axes once');
    const own: readonly Axis[] = ['x', 'y', 'z'];
    const rowOf = (tool: Axis) => rows[own.indexOf(tool)];
    const columnOf = (ours: Axis) => {
        const at = rows.findIndex((r) => r.from === ours);
        return { to: own[at], sign: rows[at].sign };
    };
    // +1 for a map that keeps the hand, -1 for one that changes it: the order's parity times the signs.
    const order = rows.map((r) => own.indexOf(r.from));
    const parity = (order[1] - order[0]) * (order[2] - order[0]) * (order[2] - order[1]) > 0 ? 1 : -1;
    const hand = parity * rows[0].sign * rows[1].sign * rows[2].sign;

    const units = frame.unitsPerMetre;
    const unitDecimals = POSITION_DECIMALS - Math.log10(units);
    if (!Number.isInteger(unitDecimals) || unitDecimals < 0) throw new Error('a frame counts in metres, or in a tenth, a hundredth, … of one');
    const toUnits = (metres: number): number => roundTo(metres * units, unitDecimals);
    const toMetres = (n: number): number => roundTo(n / units, POSITION_DECIMALS);

    const forward = {
        position(p: Vec3): Vec3 {
            const r = roundVec(p, POSITION_DECIMALS);
            return vec((a) => toUnits(rowOf(a).sign * r[rowOf(a).from]));
        },
        size(s: Vec3): Vec3 {
            const r = positive(roundVec(positive(s, 'SIZE_NOT_POSITIVE'), POSITION_DECIMALS), 'SIZE_NOT_POSITIVE');
            return vec((a) => toUnits(r[rowOf(a).from]));
        },
        scale(s: Vec3): Vec3 {
            const r = positive(roundVec(positive(s, 'SCALE_NOT_POSITIVE'), SCALE_DECIMALS), 'SCALE_NOT_POSITIVE');
            return vec((a) => r[rowOf(a).from]);
        },
        rotation(q: Quat): Quat {
            const u = unitQuat(q);
            const v: Vec3 = { x: u.qx, y: u.qy, z: u.qz };
            const of = (a: Axis): number => roundTo(hand * rowOf(a).sign * v[rowOf(a).from], ROTATION_DECIMALS);
            return { qx: of('x'), qy: of('y'), qz: of('z'), qw: u.qw };
        },
        place: (p: Place): Place => ({ position: forward.position(p.position), rotation: forward.rotation(p.rotation), scale: forward.scale(p.scale) }),
    };
    const back = {
        position: (p: Vec3): Vec3 => vec((a) => toMetres(columnOf(a).sign * p[columnOf(a).to])),
        size: (s: Vec3): Vec3 => positive(vec((a) => toMetres(positive(s, 'SIZE_NOT_POSITIVE')[columnOf(a).to])), 'SIZE_NOT_POSITIVE'),
        scale: (s: Vec3): Vec3 => positive(vec((a) => roundTo(positive(s, 'SCALE_NOT_POSITIVE')[columnOf(a).to], SCALE_DECIMALS)), 'SCALE_NOT_POSITIVE'),
        rotation(q: Quat): Quat {
            const u = unitQuat(q);
            const v: Vec3 = { x: u.qx, y: u.qy, z: u.qz };
            const of = (a: Axis): number => roundTo(hand * columnOf(a).sign * v[columnOf(a).to], ROTATION_DECIMALS);
            return { qx: of('x'), qy: of('y'), qz: of('z'), qw: u.qw };
        },
        place: (p: Place): Place => ({ position: back.position(p.position), rotation: back.rotation(p.rotation), scale: back.scale(p.scale) }),
    };
    return { frame, ...forward, back };
}

export const TRANSFORMS: Readonly<Record<Tool, FrameConverter>> = Object.freeze({
    BLENDER: converterFor(TOOL_FRAMES.BLENDER),
    UNITY: converterFor(TOOL_FRAMES.UNITY),
    UNREAL: converterFor(TOOL_FRAMES.UNREAL),
    MAYA: converterFor(TOOL_FRAMES.MAYA),
});
