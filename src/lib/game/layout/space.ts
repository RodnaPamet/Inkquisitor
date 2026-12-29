/**
 * WHAT STANDS WHERE, for the solver (Phase 14.3): the things placed so far in squares of a coarse grid, so that a question
 * about one spot looks at what is near it and not at everything. And the two questions that need all of it: whether a line of
 * sight is free, and where one can walk. Every comparison is a counted step. Pure.
 */
import { gapBetween, isSlope, lineMeets, localOf, nearestOf, overlaps, solidOnGrid, TOUCH_M, type Solid, type V3 } from './geometry';
import { ARM_M, BODY_HEIGHT_M, BODY_WIDTH_M, GRID_M, STEP_UP_M } from './limits';
import type { Steps } from './steps';

const SQUARE_M = 4;
/** Squares looked into for one step, over the first few: a thing as wide as the room is in very many. */
const SQUARES_A_STEP = 8;
/** What measuring a thing that does not stand square to the room costs, over one that does. */
export const CROOKED_STEPS = 8;
/** One thing in more squares than this is asked every time instead. */
const SQUARES_MAX = 4_096;
const squareOf = (n: number): number => Math.floor(n / SQUARE_M);
/** One number for a square: nothing stands further off than `PIN_REACH_MAX_M` and its own size, which is far fewer squares than this. */
const keyOf = (x: number, z: number): number => x * 65_536 + z;

/** The room: the ground inside the walls, how high it is there, and how high the walls go (Infinity with none). */
export interface Room {
    readonly minX: number;
    readonly maxX: number;
    readonly minZ: number;
    readonly maxZ: number;
    readonly ground: number;
    readonly top: number;
}

export const inRoom = (s: Solid, r: Room): boolean => s.min[0] >= r.minX - TOUCH_M && s.max[0] <= r.maxX + TOUCH_M && s.min[2] >= r.minZ - TOUCH_M && s.max[2] <= r.maxZ + TOUCH_M && s.min[1] >= r.ground - TOUCH_M && s.max[1] <= r.top + TOUCH_M;

/** What a query answers: the thing found, null for none, or that the steps ran out before it was known. */
export type Found = Solid | null | 'NOT_KNOWN';

export class Space {
    private readonly squares = new Map<number, Solid[]>();
    private readonly everywhere: Solid[] = [];
    private readonly byId = new Map<string, Solid>();

    get(id: string): Solid | undefined {
        return this.byId.get(id);
    }
    all(): IterableIterator<Solid> {
        return this.byId.values();
    }
    private eachSquare(s: Solid, visit: (list: Solid[]) => void): void {
        const [x0, x1, z0, z1] = [squareOf(s.min[0]), squareOf(s.max[0]), squareOf(s.min[2]), squareOf(s.max[2])];
        if ((x1 - x0 + 1) * (z1 - z0 + 1) > SQUARES_MAX) return visit(this.everywhere);
        for (let x = x0; x <= x1; x++) {
            for (let z = z0; z <= z1; z++) {
                const key = keyOf(x, z);
                let list = this.squares.get(key);
                if (!list) this.squares.set(key, (list = []));
                visit(list);
            }
        }
    }
    put(s: Solid): void {
        this.remove(s.id);
        this.byId.set(s.id, s);
        this.eachSquare(s, (list) => list.push(s));
    }
    remove(id: string): Solid | null {
        const s = this.byId.get(id);
        if (!s) return null;
        this.byId.delete(id);
        this.eachSquare(s, (list) => list.splice(list.indexOf(s), 1));
        return s;
    }

    /** The first thing in the squares of a stretch of ground that `meets` says yes to; null from it: not known. A thing may be asked about twice. */
    private find(minX: number, maxX: number, minZ: number, maxZ: number, steps: Steps, meets: (s: Solid) => boolean | null): Found {
        const ask = (list: readonly Solid[]): Found => {
            for (const s of list) {
                if (!steps.take()) return 'NOT_KNOWN';
                const yes = meets(s);
                if (yes === null) return 'NOT_KNOWN';
                if (yes) return s;
            }
            return null;
        };
        const first = ask(this.everywhere);
        if (first) return first;
        const squares = (squareOf(maxX) - squareOf(minX) + 1) * (squareOf(maxZ) - squareOf(minZ) + 1);
        if (squares >= SQUARES_A_STEP && !steps.take(Math.floor(squares / SQUARES_A_STEP))) return 'NOT_KNOWN';
        for (let x = squareOf(minX); x <= squareOf(maxX); x++) {
            for (let z = squareOf(minZ); z <= squareOf(maxZ); z++) {
                const list = this.squares.get(keyOf(x, z));
                const found = list && ask(list);
                if (found) return found;
            }
        }
        return null;
    }

    /** What a thing would stand in. `nested` says whether one of two that share a place is wholly inside the other, as a rule asks. */
    overlapping(s: Solid, steps: Steps, nested: (s: Solid, o: Solid) => boolean | null): Found {
        return this.find(s.min[0], s.max[0], s.min[2], s.max[2], steps, (o) => {
            if (!o.square && !steps.take(CROOKED_STEPS)) return null;
            if (!overlaps(s, o)) return false;
            const held = nested(s, o);
            return held === null ? null : !held;
        });
    }

    /** What a line of sight meets, square by square along it. Markers are places and hide nothing. */
    blocking(from: V3, to: V3, steps: Steps, except: ReadonlySet<string>): Found {
        const [x0, x1] = [Math.min(from[0], to[0]), Math.max(from[0], to[0])];
        for (let x = squareOf(x0); x <= squareOf(x1); x++) {
            if (!steps.take()) return 'NOT_KNOWN';
            // The stretch of the line over this row of squares.
            const at = (edge: number): number => (x1 === x0 ? from[2] : from[2] + ((to[2] - from[2]) * (Math.min(Math.max(edge, x0), x1) - from[0])) / (to[0] - from[0]));
            const [p, q] = x1 === x0 ? [from[2], to[2]] : [at(x * SQUARE_M), at((x + 1) * SQUARE_M)];
            const middle = Math.min(Math.max((x + 0.5) * SQUARE_M, x0), x1);
            const found = this.find(middle, middle, Math.min(p, q) - TOUCH_M, Math.max(p, q) + TOUCH_M, steps, (o) => o.shape !== 'MARKER' && !except.has(o.id) && lineMeets(o, from, to));
            if (found) return found;
        }
        return null;
    }

    /** The solid things near a spot, for walking: markers stand in nobody's way. Null when the steps ran out. */
    around(x: number, z: number, reach: number, steps: Steps): Solid[] | null {
        const near: Solid[] = [];
        const found = this.find(x - reach, x + reach, z - reach, z + reach, steps, (o) => {
            if (o.shape !== 'MARKER' && o.min[0] < x + reach && o.max[0] > x - reach && o.min[2] < z + reach && o.max[2] > z - reach && !near.includes(o)) near.push(o);
            return false;
        });
        return found === 'NOT_KNOWN' ? null : near;
    }
}

// ─── Walking ───────────────────────────────────────────────────────

const HALF_BODY = BODY_WIDTH_M / 2;

/** A slope one can walk rises no more than it runs: 45 degrees, asked without a tangent. */
const walkable = (s: Solid): boolean => !isSlope(s) || (s.upright && s.size[1] <= s.size[2] + TOUCH_M);

/** How high a thing's top is at a spot; null where it is not. The edge belongs to it. */
function topAt(s: Solid, x: number, z: number): number | null {
    // Tipped over, a box on its side has a flat top still; nobody stands on anything else.
    if (!s.upright) return s.square && !isSlope(s) && s.shape !== 'CYLINDER' && x >= s.min[0] - TOUCH_M && x <= s.max[0] + TOUCH_M && z >= s.min[2] - TOUCH_M && z <= s.max[2] + TOUCH_M ? s.max[1] : null;
    const [lx, , lz] = localOf(s, x, s.at[1], z);
    const [w, h, l] = s.size;
    if (Math.abs(lx) > w / 2 + TOUCH_M || Math.abs(lz) > l / 2 + TOUCH_M) return null;
    const [across, along] = [(2 * lx) / w, (2 * lz) / l];
    if (s.shape === 'CYLINDER' && across * across + along * along > 1 + TOUCH_M) return null;
    return isSlope(s) ? s.at[1] + Math.min(h, Math.max(0, (h * (l / 2 - lz)) / l)) : s.max[1];
}

/** Whether a thing rises higher under a body that stands at a spot than one can step up. */
function risesUnderBody(s: Solid, x: number, z: number, h: number): boolean {
    if (s.min[0] >= x + HALF_BODY - TOUCH_M || s.max[0] <= x - HALF_BODY + TOUCH_M || s.min[2] >= z + HALF_BODY - TOUCH_M || s.max[2] <= z - HALF_BODY + TOUCH_M) return false;
    const most = h + STEP_UP_M + TOUCH_M;
    if (isSlope(s) && s.upright) {
        const [, , lz] = localOf(s, x, s.at[1], z);
        const back = lz - HALF_BODY * (Math.abs(s.turn[2]) + Math.abs(s.turn[8]));
        return s.at[1] + Math.min(s.size[1], Math.max(0, (s.size[1] * (s.size[2] / 2 - back)) / s.size[2])) > most;
    }
    return s.max[1] > most && (s.square || overlaps(solidOnGrid('', 'MARKER', [BODY_WIDTH_M, BODY_HEIGHT_M - STEP_UP_M, BODY_WIDTH_M], x, h + STEP_UP_M, z, 0), s));
}

/**
 * WHERE ONE CAN WALK. The floor in spots a quarter of a metre apart, each at every height somebody can stand at there, and
 * the spots one can get between numbered alike: `area`. A step goes to the next spot along or across, up or down by no more
 * than `STEP_UP_M`, and works both ways, so two things are reachable from each other when they share an area.
 */
export class Walk {
    private constructor(
        private readonly space: Space,
        private readonly room: Room,
        private readonly wide: number,
        private readonly deep: number,
        /** The area of the bare ground at each spot; 0 where one cannot stand, or nobody asked. */
        private readonly ground: Int32Array,
        /** Anything higher, by its spot. */
        private readonly raised: Map<number, Array<{ height: number; area: number }>>,
    ) {}

    /** Null when the steps did not reach: then nothing is known of any walk. */
    static over(space: Space, room: Room, steps: Steps): Walk | null {
        const wide = Math.floor((room.maxX - room.minX - BODY_WIDTH_M) / GRID_M + TOUCH_M) + 1;
        const deep = Math.floor((room.maxZ - room.minZ - BODY_WIDTH_M) / GRID_M + TOUCH_M) + 1;
        if (wide < 1 || deep < 1) return new Walk(space, room, 0, 0, new Int32Array(0), new Map());
        // Every spot of bare ground is walked once at the most, and is asked for here, before a list of that length is made.
        if (!steps.take(wide * deep)) return null;
        const walk = new Walk(space, room, wide, deep, new Int32Array(wide * deep), new Map());
        return walk.number(steps) ? walk : null;
    }

    private x = (i: number): number => this.room.minX + HALF_BODY + (i % this.wide) * GRID_M;
    private z = (i: number): number => this.room.minZ + HALF_BODY + Math.floor(i / this.wide) * GRID_M;

    /** The heights somebody can stand at, at each spot near a thing; every other spot is bare ground. */
    private standing(steps: Steps): Map<number, number[]> | null {
        const at = new Map<number, number[]>();
        for (const s of this.space.all()) {
            if (s.shape === 'MARKER' || s.max[1] <= this.room.ground + TOUCH_M) continue;
            const from = (min: number, edge: number, count: number): number => Math.min(count, Math.max(0, Math.floor((min - edge) / GRID_M) - 1));
            const to = (max: number, edge: number, count: number): number => Math.max(-1, Math.min(count - 1, Math.ceil((max - edge) / GRID_M) + 1));
            const [left, near] = [this.room.minX + HALF_BODY, this.room.minZ + HALF_BODY];
            for (let zi = from(s.min[2] - HALF_BODY, near, this.deep); zi <= to(s.max[2] + HALF_BODY, near, this.deep); zi++) {
                for (let xi = from(s.min[0] - HALF_BODY, left, this.wide); xi <= to(s.max[0] + HALF_BODY, left, this.wide); xi++) {
                    const i = zi * this.wide + xi;
                    if (at.has(i)) continue;
                    if (!steps.take()) return null;
                    const heights = this.heightsAt(this.x(i), this.z(i), steps);
                    if (!heights) return null;
                    at.set(i, heights);
                }
            }
        }
        return at;
    }

    private heightsAt(x: number, z: number, steps: Steps): number[] | null {
        const near = this.space.around(x, z, HALF_BODY + TOUCH_M, steps);
        if (!near) return null;
        const heights = new Set<number>([this.room.ground]);
        for (const s of near) {
            const top = walkable(s) ? topAt(s, x, z) : null;
            if (top !== null && top > this.room.ground + TOUCH_M) heights.add(top);
        }
        return [...heights].filter((h) => h + BODY_HEIGHT_M <= this.room.top + TOUCH_M && near.every((s) => !this.inTheWay(s, x, z, h))).sort((a, b) => a - b);
    }

    private inTheWay(s: Solid, x: number, z: number, h: number): boolean {
        if (s.min[1] >= h + BODY_HEIGHT_M - TOUCH_M) return false;
        if (risesUnderBody(s, x, z, h)) return true;
        // Standing inside it: one stands on it there, or not at all.
        const top = topAt(s, x, z);
        return top !== null && top > h + TOUCH_M;
    }

    private number(steps: Steps): boolean {
        const near = this.standing(steps);
        if (!near) return false;
        for (const [i, heights] of near) {
            const raised = heights.filter((h) => h > this.room.ground + TOUCH_M).map((height) => ({ height, area: 0 }));
            if (raised.length > 0) this.raised.set(i, raised);
            if (!heights.includes(this.room.ground)) this.ground[i] = -1;
        }
        let area = 0;
        const { wide, deep, ground, raised } = this;
        const floor = this.room.ground;
        for (let start = 0; start < wide * deep; start++) {
            for (const height of [floor, ...(raised.get(start) ?? []).map((r) => r.height)]) {
                if (this.areaAt(start, height) !== 0) continue;
                area += 1;
                const queue: Array<[number, number]> = [[start, height]];
                this.mark(start, height, area);
                while (queue.length > 0) {
                    const [i, h] = queue.pop()!;
                    if (h !== floor && !steps.take()) return false;
                    const xi = i % wide;
                    for (const next of [xi > 0 ? i - 1 : -1, xi < wide - 1 ? i + 1 : -1, i - wide, i + wide]) {
                        if (next < 0 || next >= wide * deep) continue;
                        if (Math.abs(h - floor) <= STEP_UP_M + TOUCH_M && ground[next] === 0) {
                            ground[next] = area;
                            queue.push([next, floor]);
                        }
                        for (const r of raised.get(next) ?? []) {
                            if (r.area !== 0 || Math.abs(r.height - h) > STEP_UP_M + TOUCH_M) continue;
                            r.area = area;
                            queue.push([next, r.height]);
                        }
                    }
                }
            }
        }
        return true;
    }
    private areaAt(i: number, height: number): number {
        return height === this.room.ground ? this.ground[i] : this.raised.get(i)!.find((r) => r.height === height)!.area;
    }
    private mark(i: number, height: number, area: number): void {
        if (height === this.room.ground) this.ground[i] = area;
        else this.raised.get(i)!.find((r) => r.height === height)!.area = area;
    }

    /**
     * The areas from which somebody standing can touch a thing: an arm's length from the body to its nearest face, and nothing
     * solid between. Without the second, a thing would be in reach through a wall. Null when the steps ran out.
     */
    areasTouching(s: Solid, steps: Steps): Set<number> | null {
        const areas = new Set<number>();
        const reach = HALF_BODY + ARM_M;
        const [left, near] = [this.room.minX + HALF_BODY, this.room.minZ + HALF_BODY];
        const except = new Set([s.id]);
        for (let zi = Math.max(0, Math.floor((s.min[2] - reach - near) / GRID_M)); zi < Math.min(this.deep, Math.ceil((s.max[2] + reach - near) / GRID_M) + 1); zi++) {
            for (let xi = Math.max(0, Math.floor((s.min[0] - reach - left) / GRID_M)); xi < Math.min(this.wide, Math.ceil((s.max[0] + reach - left) / GRID_M) + 1); xi++) {
                const i = zi * this.wide + xi;
                for (const { height, area } of [{ height: this.room.ground, area: this.ground[i] }, ...(this.raised.get(i) ?? [])]) {
                    if (!steps.take()) return null;
                    if (area <= 0 || areas.has(area)) continue;
                    const [x, z] = [this.x(i), this.z(i)];
                    if (!s.square && !steps.take(CROOKED_STEPS)) return null;
                    if (gapBetween(solidOnGrid('', 'MARKER', [BODY_WIDTH_M, BODY_HEIGHT_M, BODY_WIDTH_M], x, height, z, 0), s) > ARM_M + TOUCH_M) continue;
                    const middle: V3 = [x, height + BODY_HEIGHT_M / 2, z];
                    const between = this.space.blocking(middle, nearestOf(s, middle), steps, except);
                    if (between === 'NOT_KNOWN') return null;
                    if (between === null) areas.add(area);
                }
            }
        }
        return areas;
    }
}
