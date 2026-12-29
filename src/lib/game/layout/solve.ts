/**
 * WHERE EVERYTHING STANDS (Phase 14.3, D77): the author says how things stand to each other, and this works out where. Ours,
 * with no package. THE SAME LAYOUT AND SEED GIVE THE SAME BYTES on every machine: no clock, no random source but the seed,
 * no transcendental function in a decision (`geometry.ts`), and work bounded by counted steps (`SOLVE_STEPS_MAX`).
 *
 *   1  THE ROOM. The floor lies at the middle of the frame, its top at 0, and each wall along its side, unless pinned.
 *   2  PINS. Each stands exactly where the author said, whatever it breaks. A pin always wins, and what it breaks is unmet.
 *   3  EVERY FREE THING, those with the most `must` rules first (and what another is to stand on, or in, before it), goes on a
 *      0.25 m grid at a quarter turn: inside the room, overlapping nothing, where every `must` with what already stands holds.
 *      Of those places the one with the most wishes, then the one the seed prefers. When there is none, an earlier thing moves
 *      to its next best place, a bounded number of times; after that this one stands where the fewest musts are broken.
 *   4  MENDING. Every rule still broken is tried once more by moving one of its ends, now that everything stands.
 *   5  THE COUNT. Every rule is asked again of the finished places. `unmet` is that answer, wishes included, and never what the
 *      search believed. A rule the steps did not reach is unmet too: it was not shown to hold.
 *
 * SOLVED: everything stands somewhere and every `must` holds. PARTLY_SOLVED: something does not. NOT_SOLVED: no pieces, so
 * there was nothing to work out. A thing with no room is left out (`solved: null`) rather than put through another.
 *
 * WHAT EACH RULE MEANS, between the boxes of `a`'s and `b`'s sizes as they stand (`geometry.ts`):
 *   NEAR            their nearest faces are no further apart than `value`
 *   FAR_FROM        … no nearer than `value`
 *   NEXT_TO         no further apart than `value`, side by side: not corner to corner, and not one above the other
 *   FACING          `a`'s front points at `b`'s middle, seen from above, within `value` degrees
 *   INSIDE          `a` wholly in the box of `b`, or, for a marker, within its circle on the plan. Only then may they overlap
 *   ON_TOP_OF       `a`'s base on `b`'s flat top, its middle over it
 *   ALIGNED_WITH    their middles on one line along the room or across it
 *   REACHABLE_FROM  one can walk from where `b` is in reach to where `a` is: a body half a metre wide, steps of 0.4 m, slopes
 *                   that rise no more than they run (`space.ts`). Doors are closed and nobody jumps
 *   IN_VIEW_OF      a straight line from 1.6 m over `b`'s base to the middle of `a` meets nothing between them
 *   HIDDEN_FROM     … meets something
 *
 * AN EDIT OF WHERE THINGS LAND moves `LAYOUT_SOLVER_VERSION`; `tests/unit/game/layout/solve.test.ts` holds a layout's bytes.
 */
import { roundTo } from '@/lib/game/transform';
import { LayoutRefusedError, layoutProblems } from './check';
import { faces, footprintWithin, gapBetween, lineMeets, localOf, markerSize, nextTo, QUARTERS, solidAt, solidOnGrid, TOUCH_M, within, type Solid, type V3 } from './geometry';
import { ALIGNED_WITHIN_M, EYE_HEIGHT_M, GRID_M, SOLVE_STEPS_MAX } from './limits';
import { roomPartOf, shapeOf, type LayoutMarker, type LayoutPart, type LayoutPiece, type LayoutPlace, type LayoutRule, type MarkerType, type RoomPart, type SolverState } from './schema';
import { CROOKED_STEPS, inRoom, Space, Walk, type Room } from './space';
import { Steps } from './steps';

export const LAYOUT_SOLVER_VERSION = '1';

export interface Solution {
    readonly pieces: LayoutPiece[];
    readonly markers: LayoutMarker[];
    readonly state: SolverState;
    /** In the layout's own order. */
    readonly unmet: string[];
    /** For a test and a log line: never part of the file. */
    readonly steps: number;
}

/** Best places kept for one thing, to go back to. */
const OPTIONS_KEPT = 8;
/** Good places enough: no more of them are looked for. */
const OPTIONS_ENOUGH = 24;
/** How often one thing may send an earlier one elsewhere. */
const TIMES_BACK_MAX = 12;
/** Kept back for each thing that is still to come: enough to find room, and to ask no rule. */
const BARE_STEPS = 200;
const WINDOWS_MAX = 16;
const MENDING_ROUNDS = 3;

/** The areas a thing can be touched from, by its id, so that nobody works one out twice for the same walk. */
type Known = Map<string, Set<number> | null>;

interface Thing {
    readonly id: string;
    readonly shape: Solid['shape'];
    readonly type: MarkerType | null;
    readonly size: V3;
    readonly rules: LayoutRule[];
    readonly musts: number;
    readonly hash: number;
}
interface Option {
    readonly solid: Solid;
    readonly quarter: number;
    readonly missed: number;
    readonly wishes: number;
    readonly taste: number;
}
/** Where a thing's middle may be, and what it would stand on. */
interface Window {
    readonly x0: number;
    readonly x1: number;
    readonly z0: number;
    readonly z1: number;
    readonly base: number;
}

// ─── The seed's own choice ─────────────────────────────────────────

function mix(h: number, n: number): number {
    let x = Math.imul(h ^ (n | 0), 0x9e3779b1);
    x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
    return (x ^ (x >>> 13)) >>> 0;
}
const hashOf = (seed: number, text: string): number => Array.from(text).reduce((h, c) => mix(h, c.charCodeAt(0)), mix(0x1b873593, seed));

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
/** 0 to n-1, each once, in an order the hash picks: a part of it is spread over the whole. */
function* everyOne(n: number, hash: number): Generator<number> {
    let stride = Math.max(1, (hash % n) | 1);
    while (gcd(stride, n) !== 1) stride += 1;
    let at = mix(hash, 7) % n;
    for (let i = 0; i < n; i++) {
        yield at;
        at = (at + stride) % n;
    }
}

/** `roundTo` to a tenth of a millimetre for a figure asked for a million times: two products and one rounding. */
const onGrid = (n: number): number => Math.round(n * 10_000) / 10_000 + 0;

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** Fewest musts missed, most wishes held, then taste. The place itself settles a tie, so the order is one. */
const better = (a: Option, b: Option): number =>
    a.missed - b.missed || b.wishes - a.wishes || b.taste - a.taste || a.solid.at[0] - b.solid.at[0] || a.solid.at[2] - b.solid.at[2] || a.solid.at[1] - b.solid.at[1] || a.quarter - b.quarter;

// ─── The room ──────────────────────────────────────────────────────

const UPRIGHT: LayoutPlace['rotation'] = [0, 0, 0, 1];
const at = (x: number, y: number, z: number): LayoutPlace => ({ position: [roundTo(x, 4), roundTo(y, 4), roundTo(z, 4)], rotation: [...UPRIGHT], scale: [1, 1, 1] });

/** Where the floor and the walls stand: by their own sizes, never searched for. */
function placeRoom(pieces: readonly LayoutPiece[]): { room: Room; floor: Solid; places: Map<string, LayoutPlace> } {
    const parts = new Map(pieces.flatMap((p) => (roomPartOf(p.id) ? [[roomPartOf(p.id)!, p] as const] : [])));
    const places = new Map<string, LayoutPlace>();
    const stand = (piece: LayoutPiece, place: LayoutPlace): Solid => {
        if (!piece.pin) places.set(piece.id, place);
        return solidAt(piece.id, shapeOf(piece), piece.size, piece.pin ?? place);
    };
    const floorPiece = parts.get('floor')!;
    const floor = stand(floorPiece, at(0, -floorPiece.size[1], 0));
    const { min, max } = floor;
    const [x, z] = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2];
    const sides: Record<Exclude<RoomPart, 'floor'>, (size: readonly number[]) => LayoutPlace> = {
        north: (s) => at(x, max[1], min[2] - s[2] / 2),
        south: (s) => at(x, max[1], max[2] + s[2] / 2),
        east: (s) => at(max[0] + s[0] / 2, max[1], z),
        west: (s) => at(min[0] - s[0] / 2, max[1], z),
    };
    let top = -Infinity;
    for (const [part, place] of Object.entries(sides)) {
        const wall = parts.get(part as RoomPart);
        if (!wall) continue;
        stand(wall, place(wall.size));
        top = Math.max(top, max[1] + wall.size[1] * (wall.pin?.scale[1] ?? 1));
    }
    return { floor, places, room: { minX: min[0], maxX: max[0], minZ: min[2], maxZ: max[2], ground: max[1], top: top === -Infinity ? Infinity : top } };
}

// ─── Solving ───────────────────────────────────────────────────────

class Solver {
    private readonly space = new Space();
    private readonly things = new Map<string, Thing>();
    /** What a rule asks each thing to be inside of. */
    private readonly containers = new Map<string, string[]>();
    private readonly free: Thing[];
    private readonly fixed = new Set<string>();
    private readonly views: LayoutRule[];
    private readonly walks: LayoutRule[];
    private readonly middle: readonly [number, number];
    readonly placed = new Map<string, LayoutPlace>();

    constructor(
        private readonly part: LayoutPart,
        private readonly room: Room,
        private readonly floor: Solid,
        private readonly steps: Steps,
        roomPlaces: ReadonlyMap<string, LayoutPlace>,
    ) {
        this.middle = [(room.minX + room.maxX) / 2, (room.minZ + room.maxZ) / 2];
        this.views = part.rules.filter((r) => r.must && r.rule === 'IN_VIEW_OF');
        this.walks = part.rules.filter((r) => r.must && r.rule === 'REACHABLE_FROM');
        const rulesOf = new Map<string, LayoutRule[]>();
        for (const r of part.rules) {
            for (const id of [r.a, r.b]) {
                const list = rulesOf.get(id);
                if (list) list.push(r);
                else rulesOf.set(id, [r]);
            }
        }
        const add = (id: string, shape: Solid['shape'], type: MarkerType | null, size: readonly number[], place: LayoutPlace | null): void => {
            const rules = rulesOf.get(id) ?? [];
            this.things.set(id, { id, shape, type, size: [size[0], size[1], size[2]], rules, musts: rules.filter((r) => r.must).length, hash: hashOf(part.seed, id) });
            if (!place) return;
            this.fixed.add(id);
            // The floor is asked by itself, where it can matter: in every square of the ground it would be asked everywhere.
            if (id !== floor.id) this.space.put(solidAt(id, shape, size, place));
        };
        for (const p of part.pieces) add(p.id, shapeOf(p), null, p.size, p.pin ?? roomPlaces.get(p.id) ?? null);
        for (const m of part.markers) add(m.id, 'MARKER', m.type, markerSize(m.type), m.pin);
        for (const r of part.rules) {
            if (r.rule !== 'INSIDE' || this.things.get(r.b)!.type !== null) continue;
            const list = this.containers.get(r.a);
            if (list) list.push(r.b);
            else this.containers.set(r.a, [r.b]);
        }
        this.free = this.inOrder([...this.things.values()].filter((t) => !this.fixed.has(t.id)));
    }

    /** Most musts first, then the largest, then by id; and what another stands on or in before it. */
    private inOrder(things: Thing[]): Thing[] {
        const sorted = things.sort((a, b) => b.musts - a.musts || b.size[0] * b.size[2] - a.size[0] * a.size[2] || byCodeUnit(a.id, b.id));
        const order: Thing[] = [];
        const seen = new Set<string>(this.fixed);
        // A path of its own and no recursion: a tower may be two thousand things high.
        for (const first of sorted) {
            const path = [first];
            while (path.length > 0) {
                const t = path.at(-1)!;
                const under = seen.has(t.id) ? undefined : t.rules.find((r) => r.a === t.id && (r.rule === 'ON_TOP_OF' || r.rule === 'INSIDE') && !seen.has(r.b) && !path.some((p) => p.id === r.b));
                if (under) {
                    path.push(this.things.get(under.b)!);
                    continue;
                }
                path.pop();
                if (!seen.has(t.id)) order.push(t);
                seen.add(t.id);
            }
        }
        return order;
    }

    private solid(id: string): Solid | undefined {
        return id === this.floor.id ? this.floor : this.space.get(id);
    }

    /** Whether the rules ask for `inner` to be inside of `outer`, or of something that is to be inside of it. */
    private belongsIn(inner: string, outer: string, steps: Steps): boolean | null {
        const [seen, todo] = [new Set([inner]), [inner]];
        for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
            for (const next of this.containers.get(id) ?? []) {
                if (next === outer) return true;
                if (!steps.take()) return null;
                if (seen.has(next)) continue;
                seen.add(next);
                todo.push(next);
            }
        }
        return false;
    }
    /** Two things share a place only when one is WHOLLY inside the other and is to be: half in a chest is through its side. */
    private readonly nested = (steps: Steps) => (s: Solid, o: Solid): boolean | null => {
        if (within(s, o)) return this.belongsIn(s.id, o.id, steps);
        return within(o, s) ? this.belongsIn(o.id, s.id, steps) : false;
    };

    // ─── One rule ──────────────────────────────────────────────────

    /** Whether nothing stands between the eye over `b` and the middle of `a`; null when the steps ran out. */
    private sees(a: Solid, b: Solid, steps: Steps): boolean | null {
        const [eye, target]: [V3, V3] = [[b.at[0], b.at[1] + EYE_HEIGHT_M, b.at[2]], [(a.min[0] + a.max[0]) / 2, (a.min[1] + a.max[1]) / 2, (a.min[2] + a.max[2]) / 2]];
        if (!steps.take()) return null;
        if (a !== this.floor && b !== this.floor && lineMeets(this.floor, eye, target)) return false;
        const between = this.space.blocking(eye, target, steps, new Set([a.id, b.id]));
        return between === 'NOT_KNOWN' ? null : between === null;
    }

    private areas(s: Solid, walk: Walk, known: Known, steps: Steps): Set<number> | null {
        if (!known.has(s.id)) known.set(s.id, walk.areasTouching(s, steps));
        return known.get(s.id)!;
    }

    /** Null: it was not worked out. `walk` is null where nobody walked. */
    private holds(rule: LayoutRule, a: Solid, b: Solid, walk: Walk | null, known: Known, steps: Steps): boolean | null {
        if (!steps.take(a.square && b.square ? 1 : 1 + CROOKED_STEPS)) return null;
        const value = rule.value ?? 0;
        switch (rule.rule) {
            case 'NEAR':
                return gapBetween(a, b) <= value + TOUCH_M;
            case 'FAR_FROM':
                return gapBetween(a, b) >= value - TOUCH_M;
            case 'NEXT_TO':
                return nextTo(a, b, value);
            case 'FACING':
                return faces(a, b, value);
            case 'INSIDE': {
                const marker = this.things.get(rule.b)!.type !== null;
                return marker ? footprintWithin(a, b.at[0], b.at[2], this.radiusOf(rule.b)) : within(a, b);
            }
            case 'ON_TOP_OF':
                return this.standsOn(a, b);
            case 'ALIGNED_WITH':
                return Math.abs(a.at[0] - b.at[0]) <= ALIGNED_WITHIN_M + TOUCH_M || Math.abs(a.at[2] - b.at[2]) <= ALIGNED_WITHIN_M + TOUCH_M;
            case 'IN_VIEW_OF':
                return this.sees(a, b, steps);
            case 'HIDDEN_FROM': {
                const seen = this.sees(a, b, steps);
                return seen === null ? null : !seen;
            }
            case 'REACHABLE_FROM': {
                if (!walk) return null;
                const [from, to] = [this.areas(b, walk, known, steps), this.areas(a, walk, known, steps)];
                if (!from || !to) return null;
                return [...to].some((area) => from.has(area));
            }
        }
    }
    private readonly radii = new Map<string, number>();
    private radiusOf(id: string): number {
        if (this.radii.size === 0) for (const m of this.part.markers) this.radii.set(m.id, m.radius);
        return this.radii.get(id) ?? 0;
    }
    private standsOn(a: Solid, b: Solid): boolean {
        if (!b.upright || Math.abs(a.min[1] - b.max[1]) > 1e-3) return false;
        const [x, , z] = localOf(b, a.at[0], b.at[1], a.at[2]);
        const [across, along] = [(2 * x) / b.size[0], (2 * z) / b.size[2]];
        return b.shape === 'CYLINDER' ? across * across + along * along <= 1 + TOUCH_M : Math.abs(across) <= 1 + TOUCH_M && Math.abs(along) <= 1 + TOUCH_M;
    }

    // ─── Where one thing may go ────────────────────────────────────

    private readonly whole = (): Window => ({ x0: this.room.minX, x1: this.room.maxX, z0: this.room.minZ, z1: this.room.maxZ, base: this.room.ground });

    /** Where a rule lets this thing's middle be, as boxes of ground: any one of them. Null: it says nothing about where. */
    private spans(t: Thing, rule: LayoutRule, other: Solid): Window[] | null {
        const half = Math.max(t.size[0], t.size[2]) / 2;
        const round = (s: Solid, by: number): Window => ({ x0: s.min[0] - by, x1: s.max[0] + by, z0: s.min[2] - by, z1: s.max[2] + by, base: this.room.ground });
        const top = (): number => {
            const height = roundTo(other.max[1], 4);
            return height < other.max[1] - TOUCH_M ? roundTo(height + 0.0001, 4) : height;
        };
        switch (rule.rule) {
            case 'NEAR':
            case 'NEXT_TO':
                return [round(other, rule.value! + half)];
            case 'ON_TOP_OF':
                return rule.a === t.id ? [{ ...round(other, 0), base: top() }] : [{ x0: other.at[0] - half, x1: other.at[0] + half, z0: other.at[2] - half, z1: other.at[2] + half, base: this.room.ground }];
            case 'INSIDE': {
                if (rule.a !== t.id) {
                    const r = t.type === null ? half : this.radiusOf(t.id);
                    return [{ x0: other.at[0] - r, x1: other.at[0] + r, z0: other.at[2] - r, z1: other.at[2] + r, base: this.room.ground }];
                }
                if (this.things.get(rule.b)!.type === null) return [{ ...round(other, 0), base: roundTo(other.min[1], 4) }];
                const r = this.radiusOf(rule.b);
                return [{ x0: other.at[0] - r, x1: other.at[0] + r, z0: other.at[2] - r, z1: other.at[2] + r, base: this.room.ground }];
            }
            case 'ALIGNED_WITH': {
                const w = this.whole();
                return [{ ...w, x0: other.at[0] - ALIGNED_WITHIN_M, x1: other.at[0] + ALIGNED_WITHIN_M }, { ...w, z0: other.at[2] - ALIGNED_WITHIN_M, z1: other.at[2] + ALIGNED_WITHIN_M }];
            }
            default:
                return null;
        }
    }
    /** Both at once. What says a height says it over the ground. */
    private both(some: readonly Window[], more: readonly Window[]): Window[] {
        const out: Window[] = [];
        for (const a of some) {
            for (const b of more) {
                const w = { x0: Math.max(a.x0, b.x0), x1: Math.min(a.x1, b.x1), z0: Math.max(a.z0, b.z0), z1: Math.min(a.z1, b.z1), base: b.base === this.room.ground ? a.base : b.base };
                if (w.x0 <= w.x1 + TOUCH_M && w.z0 <= w.z1 + TOUCH_M && out.length < WINDOWS_MAX) out.push(w);
            }
        }
        return out;
    }

    /** Ways in and out, where play begins and a view stand at the edge of a level, unless a rule says otherwise. */
    private edges(t: Thing): Window[] | null {
        if (t.type !== 'EXIT' && t.type !== 'PLAYER_START' && t.type !== 'VIEWPOINT') return null;
        const w = this.whole();
        const by = t.size[0] / 2 + GRID_M;
        return [{ ...w, z1: w.z0 + by }, { ...w, z0: w.z1 - by }, { ...w, x1: w.x0 + by }, { ...w, x0: w.x1 - by }];
    }

    private options(t: Thing, steps: Steps): { strict: Option[]; loose: Option | null } {
        // The rest of it is for finding room at all, should the rules take this.
        const asking = steps.part((steps.left * 3) / 4);
        const others = t.rules.flatMap((rule) => {
            const other = this.solid(rule.a === t.id ? rule.b : rule.a);
            return other ? [{ rule, other, spans: this.spans(t, rule, other) }] : [];
        });
        const musts = others.filter((o) => o.rule.must);
        const wishes = others.filter((o) => !o.rule.must);
        // Its own front, asked for each turn; everything else is the same for a turn and its opposite.
        const turns = others.filter((o) => o.rule.rule === 'FACING' && o.rule.a === t.id);
        const rest = others.filter((o) => !turns.includes(o));
        const walk = rest.some((o) => o.rule.rule === 'REACHABLE_FROM') ? this.walkIfCheap(asking) : null;
        const known: Known = new Map();
        // What must stay in view of what, among those that stand: a new solid thing may not step between.
        const views = t.shape === 'MARKER' || !asking.take(this.views.length) ? [] : this.views.flatMap((r) => {
            const [a, b] = r.a !== t.id && r.b !== t.id ? [this.solid(r.a), this.solid(r.b)] : [];
            return a && b ? [[[b.at[0], b.at[1] + EYE_HEIGHT_M, b.at[2]] as V3, [(a.min[0] + a.max[0]) / 2, (a.min[1] + a.max[1]) / 2, (a.min[2] + a.max[2]) / 2] as V3] as const] : [];
        });
        const facesIn = t.type === 'EXIT' || t.type === 'PLAYER_START' || t.type === 'VIEWPOINT' || t.type === 'SPAWN';
        const square = t.size[0] === t.size[2];
        // A height that is not the ground's comes from what a thing is to stand on, or in: beside that it would hang in the air.
        const under = others.filter((o) => o.rule.a === t.id && (o.rule.rule === 'ON_TOP_OF' || o.rule.rule === 'INSIDE'));

        let strict: Option[] = [];
        let good = 0;
        let loose: Option | null = null;

        /** Every turn of the thing at one spot; false when the steps ran out. */
        let askNothing = false;
        const lookAt = (x: number, z: number, base: number, taste: number, asked: Steps): boolean => {
            for (const side of square ? [0] : [0, 1]) {
                if (!asked.take()) return false;
                const solid = solidOnGrid(t.id, t.shape, t.size, x, base, z, side);
                if (!inRoom(solid, this.room)) continue;
                if (base !== this.room.ground && !under.some((o) => asked.take() && this.holds(o.rule, solid, o.other, null, known, asked) === true)) continue;
                const found = this.space.overlapping(solid, asked, this.nested(asked));
                if (found === 'NOT_KNOWN') return false;
                if (found) continue;
                if (askNothing) {
                    loose = { solid, quarter: side, missed: Infinity, wishes: 0, taste };
                    return false;
                }
                let missed = 0;
                let held = 0;
                for (const [eye, target] of views) {
                    if (!asked.take()) return false;
                    if (lineMeets(solid, eye, target)) missed += 1;
                }
                for (const { rule, other } of rest) {
                    // Once worse than what there is, the dear questions are not asked.
                    if (loose && missed > loose.missed && strict.length === 0) break;
                    const [a, b] = rule.a === t.id ? [solid, other] : [other, solid];
                    known.delete(t.id);
                    const yes = this.holds(rule, a, b, walk, known, asked);
                    if (rule.must) missed += yes === false ? 1 : 0;
                    else held += yes === true ? 1 : 0;
                }
                let best: Option | null = null;
                for (const quarter of square ? [0, 1, 2, 3] : [side, side + 2]) {
                    if (quarter !== side && turns.length === 0 && !facesIn) break;
                    const turned = quarter === side ? solid : solidOnGrid(t.id, t.shape, t.size, x, base, z, quarter);
                    let [m, h] = [missed, held];
                    for (const { rule, other } of turns) {
                        if (!asked.take()) return false;
                        const yes = faces(turned, other, rule.value!);
                        if (rule.must) m += yes ? 0 : 1;
                        else h += yes ? 1 : 0;
                    }
                    const inwards = facesIn ? turned.turn[2] * (this.middle[0] - x) + turned.turn[8] * (this.middle[1] - z) : 0;
                    const option: Option = { solid: turned, quarter, missed: m, wishes: h, taste: taste + inwards };
                    if (!best || better(option, best) < 0) best = option;
                }
                const option = { ...best!, taste };
                if (option.missed > 0) {
                    if (!loose || better(option, loose) < 0) loose = option;
                    continue;
                }
                if (option.wishes === wishes.length) good += 1;
                strict.push(option);
                if (strict.length > 4 * OPTIONS_KEPT) strict = strict.sort(better).slice(0, OPTIONS_KEPT);
            }
            return true;
        };
        const lookIn = (windows: readonly Window[], asked: Steps, done: () => boolean): void => {
            windows.forEach((w, n) => {
                const mine = asked.part(asked.left / (windows.length - n));
                const lines = (from: number, to: number, mid: number): [number, number] => [Math.ceil((from - mid) / GRID_M - TOUCH_M), Math.floor((to - mid) / GRID_M + TOUCH_M)];
                const [i0, i1] = lines(Math.max(w.x0, this.room.minX), Math.min(w.x1, this.room.maxX), this.middle[0]);
                const [j0, j1] = lines(Math.max(w.z0, this.room.minZ), Math.min(w.z1, this.room.maxZ), this.middle[1]);
                const [wide, deep] = [i1 - i0 + 1, j1 - j0 + 1];
                if (wide < 1 || deep < 1) return;
                for (const k of everyOne(wide * deep, t.hash)) {
                    if (done()) return;
                    const [i, j] = [i0 + (k % wide), j0 + Math.floor(k / wide)];
                    const [x, z] = [onGrid(this.middle[0] + i * GRID_M), onGrid(this.middle[1] + j * GRID_M)];
                    // The seed's taste is of the spot, so a thing stays where it was when another is added.
                    if (!lookAt(x, z, w.base, mix(mix(t.hash, i), j) / 0x100000000, mine)) return;
                }
            });
        };

        const enough = (): boolean => good >= OPTIONS_ENOUGH;
        const fit = musts.reduce<Window[]>((w, o) => (o.spans ? this.both(w, o.spans) : w), [this.whole()]);
        // The wishes that can all be had at once, as many as go together, and an edge for what belongs at one.
        const wished = [...wishes.map((o) => o.spans), this.edges(t)].reduce<Window[]>((w, spans) => {
            const narrowed = spans ? this.both(w, spans) : [];
            return narrowed.length > 0 ? narrowed : w;
        }, fit);
        if (fit.length > 0) {
            if (wished !== fit) lookIn(wished, asking.part(asking.left / 2), enough);
            if (!enough()) lookIn(fit, asking.part((asking.left * 3) / 4), enough);
        }
        // No place keeps every must: the one that keeps the most, looked for around each of them and then anywhere.
        if (strict.length === 0) {
            const settled = (): boolean => (loose?.missed ?? Infinity) <= 1 && musts.length > 0;
            for (const o of musts) if (o.spans) lookIn(this.both([this.whole()], o.spans), asking.part(asking.left / (musts.length + 1)), settled);
            lookIn([this.whole()], asking, () => settled() || strict.length > 0);
            // Too many rules to ask in the time there is: it stands wherever there is room, and the last count says what that broke.
            if (strict.length === 0 && loose === null) {
                askNothing = true;
                lookIn([this.whole()], steps, () => loose !== null);
            }
        }
        return { strict: strict.sort(better).slice(0, OPTIONS_KEPT), loose };
    }

    /** Where one can walk as things stand, when that is a small part of what is left to spend; otherwise nobody knows yet. */
    private walkIfCheap(steps: Steps): Walk | null {
        return this.walkIsDear(steps) ? null : Walk.over(this.space, this.room, steps);
    }
    private walkIsDear(steps: Steps): boolean {
        return (4 * (this.room.maxX - this.room.minX) * (this.room.maxZ - this.room.minZ)) / (GRID_M * GRID_M) > steps.left;
    }

    /** Whether every must that is a walk still can be walked, among what stands. Unknown counts as yes: the last count decides. */
    private walksHold(steps: Steps): boolean {
        // Asked first: in a large room it is always too dear, and finding that out for each thing would cost more than placing it.
        const rules = this.walks.length > 0 && !this.walkIsDear(steps) && steps.take(this.walks.length) ? this.walks.filter((r) => this.solid(r.a) && this.solid(r.b)) : [];
        const walk = rules.length > 0 ? this.walkIfCheap(steps) : null;
        if (!walk) return true;
        const known: Known = new Map();
        return rules.every((r) => this.holds(r, this.solid(r.a)!, this.solid(r.b)!, walk, known, steps) !== false);
    }

    // ─── The search ────────────────────────────────────────────────

    private readonly quarters = new Map<string, number>();
    private put(o: Option): void {
        this.space.put(o.solid);
        this.quarters.set(o.solid.id, o.quarter);
    }

    /** What the next thing may spend: half of its share or 4,000, whichever is more, and always so that the others can still stand somewhere. */
    private shareOf(budget: Steps, things: number): Steps {
        return budget.part(Math.max(budget.left / (2 * things), Math.min(4_000, budget.left - BARE_STEPS * (things - 1))));
    }

    /** `reserve` is what the last count needs: the search leaves it alone. */
    search(reserve: number): void {
        const budget = this.steps.part(this.steps.left - reserve);
        // Going back is for the first half of it: the second is for everything to stand somewhere.
        const half = budget.left / 2;
        const frames: Array<{ strict: Option[]; next: number }> = [];
        const back = new Map<string, number>();
        let i = 0;
        while (i < this.free.length) {
            const t = this.free[i];
            let loose: Option | null = null;
            if (!frames[i]) {
                const found = this.options(t, this.shareOf(budget, this.free.length - i));
                frames[i] = { strict: found.strict, next: 0 };
                loose = found.loose;
            }
            const frame = frames[i];
            let stood = false;
            while (!stood && frame.next < frame.strict.length) {
                this.put(frame.strict[frame.next++]);
                stood = t.shape === 'MARKER' || this.walksHold(budget.part(budget.left / 20));
            }
            if (!stood) {
                // Every place for it shuts a way: the best of them, and the last count will say so.
                if (frame.strict.length > 0 && this.space.get(t.id)) this.put(frame.strict[0]);
                else {
                    const turned = back.get(t.id) ?? 0;
                    const earlier = turned < TIMES_BACK_MAX && budget.left > half ? this.earlierThan(i, frames) : -1;
                    if (earlier >= 0) {
                        back.set(t.id, turned + 1);
                        for (let j = earlier; j <= i; j++) this.space.remove(this.free[j].id);
                        frames.length = earlier + 1;
                        i = earlier;
                        continue;
                    }
                    if (loose) this.put(loose);
                }
            }
            i += 1;
        }
        this.mend(budget);
    }

    /** The last thing before it that can still go elsewhere: one a `must` ties to it, else any that a must of its own holds. */
    private earlierThan(i: number, frames: ReadonlyArray<{ strict: readonly Option[]; next: number }>): number {
        const tied = new Set(this.free[i].rules.filter((r) => r.must).flatMap((r) => [r.a, r.b]));
        const canMove = (j: number): boolean => frames[j].next < frames[j].strict.length;
        for (let j = i - 1; j >= 0; j--) if (tied.has(this.free[j].id) && canMove(j)) return j;
        for (let j = i - 1; j >= 0; j--) if (canMove(j)) return j;
        return -1;
    }

    /** Whether something stands on this thing, or in it: moved, it would leave that hanging. */
    private carries(t: Thing, steps: Steps): boolean {
        return t.rules.some((r) => r.b === t.id && (r.rule === 'ON_TOP_OF' || r.rule === 'INSIDE') && this.solid(r.a) !== undefined && this.holds(r, this.solid(r.a)!, this.solid(t.id)!, null, new Map(), steps) === true);
    }

    /** One end of a broken rule moves, when that breaks no must and leaves this thing with fewer broken rules than it had. */
    private mend(budget: Steps): void {
        const freed = new Set(this.free.map((t) => t.id));
        for (let round = 0; round < MENDING_ROUNDS; round++) {
            let moved = false;
            const broken = this.count(budget);
            const missing = this.free.filter((t) => !this.space.get(t.id)).map((t) => ({ must: true, ends: [t.id] }));
            const tries = [...missing, ...this.part.rules.filter((r) => broken.has(r.id)).map((r) => ({ must: r.must, ends: [r.a, r.b] }))].sort((a, b) => Number(b.must) - Number(a.must));
            for (const [n, { ends }] of tries.entries()) {
                for (const id of ends) {
                    const t = freed.has(id) ? this.things.get(id)! : null;
                    if (!t || budget.left < 1_000 || (this.space.get(id) && this.carries(t, budget))) continue;
                    const now = t.rules.filter((r) => broken.has(r.id));
                    const was = this.space.remove(id);
                    const found = this.options(t, budget.part(budget.left / (2 * (tries.length - n))));
                    const best = found.strict[0] ?? (was ? null : found.loose);
                    const wishes = t.rules.length - t.musts - now.filter((r) => !r.must).length;
                    if (best && (!was || now.some((r) => r.must) || best.wishes > wishes)) {
                        const quarter = this.quarters.get(id);
                        this.put(best);
                        if (!was || t.shape === 'MARKER' || this.walksHold(budget.part(budget.left / 20))) {
                            for (const r of t.rules) broken.delete(r.id);
                            moved = true;
                            break;
                        }
                        this.space.put(was);
                        this.quarters.set(id, quarter!);
                    } else if (was) this.space.put(was);
                }
            }
            if (!moved) return;
        }
    }

    // ─── The count ─────────────────────────────────────────────────

    /** Every rule, asked of what stands now. */
    count(steps: Steps): Set<string> {
        const walk = this.part.rules.some((r) => r.rule === 'REACHABLE_FROM') ? Walk.over(this.space, this.room, steps) : null;
        const known: Known = new Map();
        return new Set(
            this.part.rules
                .filter((r) => {
                    const [a, b] = [this.solid(r.a), this.solid(r.b)];
                    return !a || !b || this.holds(r, a, b, walk, known, steps) !== true;
                })
                .map((r) => r.id),
        );
    }

    placeFor(id: string): LayoutPlace | null {
        const s = this.space.get(id);
        return s && !this.fixed.has(id) ? { position: [...s.at], rotation: [...QUARTERS[this.quarters.get(id)!]], scale: [1, 1, 1] } : null;
    }
    get everythingStands(): boolean {
        return [...this.things.keys()].every((id) => this.solid(id) !== undefined);
    }
}

/** Work out where everything stands. Throws `LayoutRefusedError` on a layout `layoutProblems` refuses, before the first step. */
export function solveLayout(part: LayoutPart, max: number = SOLVE_STEPS_MAX): Solution {
    const problems = layoutProblems(part);
    if (problems.length > 0) throw new LayoutRefusedError(problems);
    if (part.pieces.length === 0) return { pieces: [], markers: part.markers.map((m) => ({ ...m, solved: null })), state: 'NOT_SOLVED', unmet: [], steps: 0 };

    const steps = new Steps(max);
    const { room, floor, places } = placeRoom(part.pieces);
    const solver = new Solver(part, room, floor, steps, places);
    const spots = ((room.maxX - room.minX) * (room.maxZ - room.minZ)) / (GRID_M * GRID_M);
    const walks = part.rules.some((r) => r.rule === 'REACHABLE_FROM');
    solver.search(Math.min(0.6 * max, 20 * part.rules.length + (walks ? 1.5 * spots : 0) + max / 10));
    const unmet = solver.count(steps);
    const solved = <T extends LayoutPiece | LayoutMarker>(t: T): T => ({ ...t, solved: t.pin ? null : (places.get(t.id) ?? solver.placeFor(t.id)) });
    return {
        pieces: part.pieces.map(solved),
        markers: part.markers.map(solved),
        state: solver.everythingStands && !part.rules.some((r) => r.must && unmet.has(r.id)) ? 'SOLVED' : 'PARTLY_SOLVED',
        unmet: part.rules.filter((r) => unmet.has(r.id)).map((r) => r.id),
        steps: steps.used,
    };
}
