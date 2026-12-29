/**
 * THE SECOND CHECKER OF A LAYOUT (14.3): slow, and written from what the rules MEAN (the words of `solve.ts`'s header and the
 * figures of `limits.ts`), never from how the solver works them out. It takes nothing of the solver's but the file's shape:
 * places are turned by the quaternion itself, angles are degrees, a line of sight is walked a centimetre at a time, and
 * walking asks points under the feet.
 *
 * Two sums that are done differently disagree in the last decimals, so everything is asked twice, a little too strictly
 * (`TIGHT`) and a little too kindly (`LOOSE`). What both agree on is a verdict; what lies between is UNSURE, and a test bounds
 * how much of that there may be.
 */
import { ALIGNED_WITHIN_M, ARM_M, BODY_HEIGHT_M, BODY_WIDTH_M, EYE_HEIGHT_M, GRID_M, LOW_MARKER_HEIGHT_M, STEP_UP_M } from '@/lib/game/layout/limits';
import type { LayoutMarker, LayoutPiece, LayoutRule } from '@/lib/game/layout/schema';

type P = { x: number; y: number; z: number };
type Verdict = 'HOLDS' | 'BROKEN' | 'UNSURE';
const SLACK = 0.002;

export interface Body {
    id: string;
    kind: 'box' | 'slope' | 'round' | 'mark';
    middle: P;
    q: readonly number[];
    size: P;
    corners: P[];
    lo: P;
    hi: P;
    pinned: boolean;
    radius: number;
}

/** v turned by a quaternion: v + 2w(q x v) + 2 q x (q x v). */
function turn(q: readonly number[], v: P): P {
    const length = Math.hypot(...q);
    const [x, y, z, w] = q.map((n) => n / length);
    const cross = (a: P, b: P): P => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
    const u = { x, y, z };
    const one = cross(u, v);
    const two = cross(u, one);
    return { x: v.x + 2 * (w * one.x + two.x), y: v.y + 2 * (w * one.y + two.y), z: v.z + 2 * (w * one.z + two.z) };
}
const minus = (a: P, b: P): P => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: P, b: P): number => a.x * b.x + a.y * b.y + a.z * b.z;

function body(id: string, kind: Body['kind'], size: readonly number[], thing: LayoutPiece | LayoutMarker, radius: number): Body | null {
    const place = thing.pin ?? thing.solved;
    if (!place) return null;
    const s = { x: size[0] * place.scale[0], y: size[1] * place.scale[1], z: size[2] * place.scale[2] };
    const middle = { x: place.position[0], y: place.position[1], z: place.position[2] };
    const corners = [-0.5, 0.5].flatMap((x) => [0, 1].flatMap((y) => [-0.5, 0.5].map((z) => {
        const c = turn(place.rotation, { x: x * s.x, y: y * s.y, z: z * s.z });
        return { x: c.x + middle.x, y: c.y + middle.y, z: c.z + middle.z };
    })));
    const of = (f: (...n: number[]) => number): P => ({ x: f(...corners.map((c) => c.x)), y: f(...corners.map((c) => c.y)), z: f(...corners.map((c) => c.z)) });
    return { id, kind, middle, q: place.rotation, size: s, corners, lo: of(Math.min), hi: of(Math.max), pinned: thing.pin !== null, radius };
}

const TALL = new Set(['PLAYER_START', 'EXIT', 'SPAWN', 'CHECKPOINT', 'PATROL_POINT', 'VIEWPOINT']);

export function bodiesOf(l: { pieces: readonly LayoutPiece[]; markers: readonly LayoutMarker[] }): Map<string, Body> {
    const all = [
        ...l.pieces.map((p) => {
            const shape = 'shape' in p.what ? p.what.shape : 'BOX';
            return body(p.id, shape === 'RAMP' || shape === 'STAIRS' ? 'slope' : shape === 'CYLINDER' ? 'round' : 'box', p.size, p, 0);
        }),
        ...l.markers.map((m) => body(m.id, 'mark', [BODY_WIDTH_M, TALL.has(m.type) ? BODY_HEIGHT_M : LOW_MARKER_HEIGHT_M, BODY_WIDTH_M], m, m.radius)),
    ];
    return new Map(all.flatMap((b) => (b ? [[b.id, b]] : [])));
}

/** How deep one box stands in another, along the best of the fifteen directions that could part them; 0 or less when apart. */
function depth(a: Body, b: Body): number {
    const axes = (s: Body): P[] => [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }].map((v) => turn(s.q, v));
    const [one, two] = [axes(a), axes(b)];
    const crossed = one.flatMap((u) => two.map((v) => ({ x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x })));
    let least = Infinity;
    for (const axis of [...one, ...two, ...crossed]) {
        const length = Math.hypot(axis.x, axis.y, axis.z);
        if (length < 1e-3) continue;
        const [p, q] = [a.corners.map((c) => dot(c, axis) / length), b.corners.map((c) => dot(c, axis) / length)];
        least = Math.min(least, Math.min(Math.max(...p), Math.max(...q)) - Math.max(Math.min(...p), Math.min(...q)));
    }
    return least;
}

/** A point as the thing has it, before it was turned. */
function inside(b: Body, p: P, grown: number): boolean {
    const [x, y, z, w] = b.q;
    const v = turn([-x, -y, -z, w], minus(p, b.middle));
    if (v.y < -grown || v.y > b.size.y + grown || Math.abs(v.x) > b.size.x / 2 + grown || Math.abs(v.z) > b.size.z / 2 + grown) return false;
    if (b.kind === 'round') return Math.hypot(v.x / (b.size.x / 2 + grown), v.z / (b.size.z / 2 + grown)) <= 1;
    // High at its back (-Z), low at its front: the slope runs through both edges.
    if (b.kind === 'slope') return v.y - grown <= b.size.y * (0.5 - v.z / b.size.z) + grown;
    return true;
}

/** The nearest point of a thing's box to one. */
function nearestIn(b: Body, p: P): P {
    const [x, y, z, w] = b.q;
    const v = turn([-x, -y, -z, w], minus(p, b.middle));
    const held = { x: Math.min(b.size.x / 2, Math.max(-b.size.x / 2, v.x)), y: Math.min(b.size.y, Math.max(0, v.y)), z: Math.min(b.size.z / 2, Math.max(-b.size.z / 2, v.z)) };
    const back = turn(b.q, held);
    return { x: back.x + b.middle.x, y: back.y + b.middle.y, z: back.z + b.middle.z };
}
/** How far two boxes are apart, from one to the nearest point of the other and back until neither moves: 0 in each other. */
function gapOf(a: Body, b: Body): number {
    let [p, q] = [a.middle, b.middle];
    let was = Infinity;
    for (let i = 0; i < 20_000; i++) {
        q = nearestIn(b, p);
        p = nearestIn(a, q);
        const now = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
        if (now < 1e-6 || was - now < 1e-10) return now;
        was = now;
    }
    return was;
}

const between = (tight: boolean, loose: boolean): Verdict => (tight ? 'HOLDS' : loose ? 'UNSURE' : 'BROKEN');
const holdsWithin = (n: number, most: number): Verdict => between(n <= most - SLACK, n <= most + SLACK);
/** Something that is off by exactly nothing where the solver put it: only a real miss is one. */
const nought = (n: number): Verdict => (n <= SLACK ? 'HOLDS' : 'BROKEN');

/** Whether a line from one point to another is free of everything but its two ends: each point of it, a centimetre apart. */
function free(bodies: Iterable<Body>, from: P, to: P, except: readonly string[]): Verdict {
    const way = minus(to, from);
    const n = Math.max(2, Math.ceil(Math.hypot(way.x, way.y, way.z) / 0.01));
    let unsure = false;
    for (const b of bodies) {
        if (b.kind === 'mark' || except.includes(b.id)) continue;
        for (let i = 0; i <= n; i++) {
            const p = { x: from.x + (way.x * i) / n, y: from.y + (way.y * i) / n, z: from.z + (way.z * i) / n };
            if (inside(b, p, -0.01)) return 'BROKEN';
            if (inside(b, p, 0.01)) unsure = true;
        }
    }
    return unsure ? 'UNSURE' : 'HOLDS';
}

// ─── Walking ───────────────────────────────────────────────────────

/** It stands square to the room: each of its sides runs along one of the room's. */
const flat = (b: Body): boolean => [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }].every((v) => Object.values(turn(b.q, v)).filter((n) => Math.abs(n) > 1e-4).length === 1);
/** A person from their step to their head, as a body of this file. */
const personAt = (x: number, z: number, from: number, to: number, half: number): Body =>
    body('person', 'box', [2 * half, to - from, 2 * half], { pin: { position: [x, from, z], rotation: [0, 0, 0, 1], scale: [1, 1, 1] }, solved: null } as unknown as LayoutPiece, 0)!;

/** The height of a thing's top at one point of the plan; null beside it. */
function topOver(b: Body, x: number, z: number, grown: number): number | null {
    // Tipped over: a box that lies flat on a side has a top there, and nobody stands on anything else.
    if (Math.abs(turn(b.q, { x: 0, y: 1, z: 0 }).y - 1) > 1e-4) return b.kind === 'box' && flat(b) && x >= b.lo.x - grown && x <= b.hi.x + grown && z >= b.lo.z - grown && z <= b.hi.z + grown ? b.hi.y : null;
    const [qx, qy, qz, qw] = b.q;
    const v = turn([-qx, -qy, -qz, qw], { x: x - b.middle.x, y: 0, z: z - b.middle.z });
    if (Math.abs(v.x) > b.size.x / 2 + grown || Math.abs(v.z) > b.size.z / 2 + grown) return null;
    if (b.kind === 'round' && Math.hypot(v.x / (b.size.x / 2 + grown), v.z / (b.size.z / 2 + grown)) > 1) return null;
    return b.middle.y + (b.kind === 'slope' ? b.size.y * Math.min(1, Math.max(0, 0.5 - v.z / b.size.z)) : b.size.y);
}

/** Every place somebody can stand and get to from each other, by flooding; `slack` above 0 is a kinder world, below a harder one. */
class Feet {
    private readonly area = new Map<string, number>();
    readonly stands: Array<{ x: number; z: number; h: number; area: number }> = [];

    constructor(private readonly bodies: Body[], room: { lo: P; hi: P; top: number }, private readonly slack: number) {
        const half = BODY_WIDTH_M / 2;
        const solid = bodies.filter((b) => b.kind !== 'mark');
        const at = new Map<string, Array<{ x: number; z: number; h: number }>>();
        const [nx, nz] = [room.hi.x - room.lo.x, room.hi.z - room.lo.z].map((side) => Math.floor((side - BODY_WIDTH_M) / GRID_M + 1e-6));
        for (let i = 0; i <= nx; i++) {
            for (let j = 0; j <= nz; j++) {
                const [x, z] = [room.lo.x + half + i * GRID_M, room.lo.z + half + j * GRID_M];
                const near = solid.filter((b) => b.lo.x < x + half + 0.01 && b.hi.x > x - half - 0.01 && b.lo.z < z + half + 0.01 && b.hi.z > z - half - 0.01);
                const heights = new Set([room.hi.y]);
                for (const b of near) {
                    if (b.kind === 'slope' && (b.size.y > b.size.z + 1e-6 || Math.abs(turn(b.q, { x: 0, y: 1, z: 0 }).y - 1) > 1e-4)) continue;
                    const h = topOver(b, x, z, 1e-6);
                    if (h !== null && h > room.hi.y + 1e-6) heights.add(h);
                }
                at.set(`${i},${j}`, [...heights].filter((h) => h + BODY_HEIGHT_M <= room.top + 1e-6 && near.every((b) => !this.blocks(b, x, z, h))).map((h) => ({ x, z, h })));
            }
        }
        let count = 0;
        for (const [key, here] of at) {
            for (const s of here) {
                if (this.area.has(`${key}@${s.h}`)) continue;
                count += 1;
                const todo = [{ key, s }];
                this.area.set(`${key}@${s.h}`, count);
                for (let next = todo.shift(); next; next = todo.shift()) {
                    this.stands.push({ ...next.s, area: count });
                    const [i, j] = next.key.split(',').map(Number);
                    for (const other of [`${i + 1},${j}`, `${i - 1},${j}`, `${i},${j + 1}`, `${i},${j - 1}`]) {
                        for (const t of at.get(other) ?? []) {
                            if (Math.abs(t.h - next.s.h) > STEP_UP_M + slack / 2 + 1e-6 || this.area.has(`${other}@${t.h}`)) continue;
                            this.area.set(`${other}@${t.h}`, count);
                            todo.push({ key: other, s: t });
                        }
                    }
                }
            }
        }
    }

    /** Whether a body at a spot has any of a thing between its step and its head: its box for most, points of it for a slope. */
    private blocks(b: Body, x: number, z: number, h: number): boolean {
        if (b.lo.y >= h + BODY_HEIGHT_M - 1e-6) return false;
        const middle = topOver(b, x, z, 1e-6);
        if (middle !== null && middle > h + 1e-6) return true;
        const half = BODY_WIDTH_M / 2 - this.slack;
        if (b.lo.x >= x + half || b.hi.x <= x - half || b.lo.z >= z + half || b.hi.z <= z - half) return false;
        if (b.kind !== 'slope' || Math.abs(turn(b.q, { x: 0, y: 1, z: 0 }).y - 1) > 1e-4) return b.hi.y > h + STEP_UP_M + this.slack && depth(personAt(x, z, h + STEP_UP_M + this.slack, h + BODY_HEIGHT_M, half), b) > 1e-6;
        // The highest point of the slope's own plane under the four corners of the body, whether or not the slope reaches so far.
        const up = turn(b.q, { x: 0, y: 0, z: -1 });
        const rise = [-half, half].flatMap((dx) => [-half, half].map((dz) => b.size.y * (0.5 + ((x + dx - b.middle.x) * up.x + (z + dz - b.middle.z) * up.z) / b.size.z)));
        return b.middle.y + Math.min(b.size.y, Math.max(0, ...rise)) > h + STEP_UP_M + this.slack;
    }

    touching(b: Body): Set<number> {
        const half = BODY_WIDTH_M / 2;
        const areas = new Set<number>();
        for (const s of this.stands) {
            const far = Math.hypot(Math.max(0, b.lo.x - s.x - half, s.x - half - b.hi.x), Math.max(0, b.lo.z - s.z - half, s.z - half - b.hi.z));
            // Quick first: not even the upright box round it is in reach.
            if (far > ARM_M + this.slack || areas.has(s.area)) continue;
            const gap = gapOf(personAt(s.x, s.z, s.h, s.h + BODY_HEIGHT_M, half), b);
            if (gap > ARM_M + this.slack || areas.has(s.area)) continue;
            const chest = { x: s.x, y: s.h + BODY_HEIGHT_M / 2, z: s.z };
            const clear = free(this.bodies, chest, nearestIn(b, chest), [b.id]);
            if (clear === 'HOLDS' || (clear === 'UNSURE' && this.slack > 0)) areas.add(s.area);
        }
        return areas;
    }
}

// ─── The two questions ─────────────────────────────────────────────

export interface CheckedLayout {
    pieces: readonly LayoutPiece[];
    markers: readonly LayoutMarker[];
    rules: readonly LayoutRule[];
}

export class SlowChecker {
    readonly bodies: Map<string, Body>;
    readonly room: { lo: P; hi: P; top: number };
    private feet: { hard: Feet; kind: Feet } | null = null;

    constructor(private readonly l: CheckedLayout) {
        this.bodies = bodiesOf(l);
        const floor = [...this.bodies.values()].find((b) => b.id.startsWith('floor'))!;
        const walls = [...this.bodies.values()].filter((b) => /^(north|south|east|west)[0-9a-f]{24}$/.test(b.id));
        this.room = { lo: floor.lo, hi: floor.hi, top: walls.length === 0 ? Infinity : floor.hi.y + Math.max(...walls.map((w) => w.size.y)) };
    }

    /** Every thing the solver found a place for that stands in another, or out of the room, in words. A pin may, and so may a wall beside one. */
    misplaced(): string[] {
        const said: string[] = [];
        const all = [...this.bodies.values()].filter((b) => !/^(floor|north|south|east|west)[0-9a-f]{24}$/.test(b.id));
        /** Asked to be in it, or in something that is: and then only when it is, whole. */
        const isIn = (inner: Body, outer: Body, past: readonly string[] = []): boolean =>
            this.l.rules.some((r) => r.rule === 'INSIDE' && r.a === inner.id && !past.includes(r.b) && (r.b === outer.id || (this.bodies.has(r.b) && isIn(this.bodies.get(r.b)!, outer, [...past, r.b]))));
        const holdsWhole = (inner: Body, outer: Body): boolean => outer.kind !== 'mark' && inner.corners.every((c) => inside({ ...outer, kind: 'box' }, c, SLACK)) && isIn(inner, outer);
        const { lo, hi, top } = this.room;
        for (const a of all) {
            if (a.pinned) continue;
            const out = Math.max(lo.x - a.lo.x, a.hi.x - hi.x, lo.z - a.lo.z, a.hi.z - hi.z, hi.y - a.lo.y, a.hi.y - top);
            if (out > SLACK) said.push(`${a.id} is ${out.toFixed(3)} m out of the room`);
            const held = this.l.rules.some((r) => r.a === a.id && (r.rule === 'ON_TOP_OF' || r.rule === 'INSIDE') && this.verdict(r) !== 'BROKEN');
            if (a.lo.y > hi.y + SLACK && !held) said.push(`${a.id} hangs in the air`);
        }
        for (const [i, a] of [...this.bodies.values()].entries()) {
            for (const b of [...this.bodies.values()].slice(i + 1)) {
                if (![a, b].some((s) => all.includes(s) && !s.pinned) || holdsWhole(a, b) || holdsWhole(b, a)) continue;
                const deep = depth(a, b);
                if (deep > SLACK) said.push(`${a.id} stands ${deep.toFixed(3)} m in ${b.id}`);
            }
        }
        return said;
    }

    verdict(r: LayoutRule): Verdict {
        const [a, b] = [this.bodies.get(r.a), this.bodies.get(r.b)];
        // What stands nowhere keeps no rule.
        if (!a || !b) return 'BROKEN';
        const gap = gapOf(a, b);
        const shared = (axis: 'x' | 'y' | 'z'): number => Math.min(a.hi[axis], b.hi[axis]) - Math.max(a.lo[axis], b.lo[axis]);
        const value = r.value ?? 0;
        switch (r.rule) {
            case 'NEAR':
                return holdsWithin(gap, value);
            case 'FAR_FROM':
                return holdsWithin(-gap, -value);
            case 'NEXT_TO': {
                const beside = (slack: number): boolean => shared('y') > slack && (shared('x') > slack || shared('z') > slack) && gap <= value - slack;
                return between(beside(SLACK), beside(-SLACK));
            }
            case 'FACING': {
                const front = turn(a.q, { x: 0, y: 0, z: 1 });
                const way = minus(b.middle, a.middle);
                if (Math.hypot(way.x, way.z) < 1e-3 || Math.hypot(front.x, front.z) < 1e-3) return 'UNSURE';
                const off = Math.abs(((((Math.atan2(front.x, front.z) - Math.atan2(way.x, way.z)) * 180) / Math.PI + 540) % 360) - 180);
                return between(off <= value - 0.01, off <= value + 0.01);
            }
            case 'INSIDE': {
                if (b.kind === 'mark') return holdsWithin(Math.max(...a.corners.map((c) => Math.hypot(c.x - b.middle.x, c.z - b.middle.z))), b.radius);
                return nought(Math.max(...a.corners.map((c) => { const to = nearestIn(b, c); return Math.hypot(c.x - to.x, c.y - to.y, c.z - to.z); })));
            }
            case 'ON_TOP_OF': {
                const on = { ...a.middle, y: b.middle.y + b.size.y / 2 };
                const level = Math.abs(a.lo.y - b.hi.y);
                if (level > 2 * SLACK) return 'BROKEN';
                return between(level <= 1e-3 && inside(b, on, -SLACK), inside(b, on, SLACK));
            }
            case 'ALIGNED_WITH': {
                const off = Math.min(Math.abs(a.middle.x - b.middle.x), Math.abs(a.middle.z - b.middle.z));
                return holdsWithin(off, ALIGNED_WITHIN_M);
            }
            case 'IN_VIEW_OF':
            case 'HIDDEN_FROM': {
                const eye = { ...b.middle, y: b.middle.y + EYE_HEIGHT_M };
                const target = { x: (a.lo.x + a.hi.x) / 2, y: (a.lo.y + a.hi.y) / 2, z: (a.lo.z + a.hi.z) / 2 };
                const seen = free(this.bodies.values(), eye, target, [a.id, b.id]);
                return seen === 'UNSURE' || r.rule === 'IN_VIEW_OF' ? seen : seen === 'HOLDS' ? 'BROKEN' : 'HOLDS';
            }
            case 'REACHABLE_FROM': {
                const all = [...this.bodies.values()].filter((s) => !s.id.startsWith('floor'));
                this.feet ??= { hard: new Feet(all, this.room, -SLACK), kind: new Feet(all, this.room, SLACK) };
                const met = (feet: Feet): boolean => {
                    const from = feet.touching(b);
                    return [...feet.touching(a)].some((area) => from.has(area));
                };
                return between(met(this.feet.hard), met(this.feet.kind));
            }
        }
    }
}
