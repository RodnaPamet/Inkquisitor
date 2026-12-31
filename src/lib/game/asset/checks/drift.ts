/**
 * HOW FAR ONE SURFACE IS FROM ANOTHER (Phase 14.4, D77), measured BOTH WAYS. A level of detail that lost an arm lies wholly
 * on the model it was made from: asked only of its own points it is perfect, and only the way back, from the model's points
 * to the level, finds the arm gone.
 *
 * Points are taken on every triangle of the one (its corners, the middles of its sides, its own middle) and the nearest
 * triangle of the other is looked for in a tree of boxes. Past `POINTS_MAX` points only every so many triangles are asked,
 * and the answer says that it was sampled; past `STEPS_MAX` steps there is no answer. Counted work, never time.
 *
 * Our own, and pure: it runs in the checks' worker.
 */

/** Nine numbers a triangle: its corners where it stands. */
export type Soup = Float64Array;
export type Drift = { readonly metres: number; readonly sampled: boolean } | { readonly tooMany: true };

const POINTS_MAX = 700_000;
const POINTS_A_TRIANGLE = 7;
const STEPS_MAX = 400_000_000;
const LEAF = 4;

interface Tree {
    readonly soup: Soup;
    /** The triangles, in the order of the leaves. */
    readonly order: Uint32Array;
    /** Six numbers a node: the lowest and the highest corner of its box. */
    readonly boxes: Float64Array;
    /** Two numbers a node: a leaf's first triangle and how many; or its second child, and none. Its first child is the next node. */
    readonly links: Uint32Array;
}

/** Triangles with a corner that is no number lie nowhere, and are left out. */
export const wholeOf = (soup: Soup): Soup => {
    const whole: number[] = [];
    for (let i = 0; i + 8 < soup.length; i += 9) {
        let ok = true;
        for (let k = 0; ok && k < 9; k++) ok = Number.isFinite(soup[i + k]!);
        if (ok) whole.push(i);
    }
    if (whole.length * 9 === soup.length) return soup;
    const out = new Float64Array(whole.length * 9);
    whole.forEach((from, to) => out.set(soup.subarray(from, from + 9), to * 9));
    return out;
};

function treeOf(soup: Soup): Tree {
    const count = soup.length / 9;
    const order = Uint32Array.from({ length: count }, (_, i) => i);
    const middles = new Float64Array(count * 3);
    for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) middles[i * 3 + k] = soup[i * 9 + k]! + soup[i * 9 + 3 + k]! + soup[i * 9 + 6 + k]!;
    const boxes = new Float64Array(Math.max(count * 2, 1) * 6);
    const links = new Uint32Array(Math.max(count * 2, 1) * 2);
    let nodes = 0;
    // A list and no recursion. The second child is told to its parent when its turn comes.
    const waiting: Array<{ from: number; to: number; parent: number }> = [{ from: 0, to: count, parent: -1 }];
    while (waiting.length > 0) {
        const { from, to, parent } = waiting.pop()!;
        const node = nodes++;
        if (parent !== -1) links[parent * 2] = node;
        const at = node * 6;
        boxes.fill(Infinity, at, at + 3).fill(-Infinity, at + 3, at + 6);
        const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
        for (let n = from; n < to; n++) {
            const i = order[n]!;
            for (let c = 0; c < 9; c++) {
                const k = c % 3;
                boxes[at + k] = Math.min(boxes[at + k]!, soup[i * 9 + c]!);
                boxes[at + 3 + k] = Math.max(boxes[at + 3 + k]!, soup[i * 9 + c]!);
            }
            for (let k = 0; k < 3; k++) {
                low[k] = Math.min(low[k]!, middles[i * 3 + k]!);
                high[k] = Math.max(high[k]!, middles[i * 3 + k]!);
            }
        }
        const axis = [0, 1, 2].reduce((a, k) => (high[k]! - low[k]! > high[a]! - low[a]! ? k : a), 0);
        if (to - from <= LEAF || !(high[axis]! > low[axis]!)) {
            links[node * 2] = from;
            links[node * 2 + 1] = to - from;
            continue;
        }
        // Where the middles lie to either side of the middle of their box; one of each at least, so it ends.
        const cut = (low[axis]! + high[axis]!) / 2;
        let half = from;
        for (let n = from; n < to; n++) {
            const one = order[n]!;
            if (middles[one * 3 + axis]! >= cut) continue;
            order[n] = order[half]!;
            order[half++] = one;
        }
        if (half === from || half === to) half = (from + to) >> 1;
        waiting.push({ from: half, to, parent: node }, { from, to: half, parent: -1 });
    }
    return { soup, order, boxes, links };
}

/** The square of how far a point is from a triangle: from its face, one of its sides or one of its corners. */
function offTriangle(s: Soup, i: number, x: number, y: number, z: number): number {
    const [ax, ay, az] = [s[i]!, s[i + 1]!, s[i + 2]!];
    const [ux, uy, uz] = [s[i + 3]! - ax, s[i + 4]! - ay, s[i + 5]! - az];
    const [vx, vy, vz] = [s[i + 6]! - ax, s[i + 7]! - ay, s[i + 8]! - az];
    const [wx, wy, wz] = [x - ax, y - ay, z - az];
    const [uu, uv, vv] = [ux * ux + uy * uy + uz * uz, ux * vx + uy * vy + uz * vz, vx * vx + vy * vy + vz * vz];
    const [wu, wv] = [wx * ux + wy * uy + wz * uz, wx * vx + wy * vy + wz * vz];
    const whole = uu * vv - uv * uv;
    const [a, b] = whole > 0 ? [(wu * vv - wv * uv) / whole, (wv * uu - wu * uv) / whole] : [-1, -1];
    if (a >= 0 && b >= 0 && a + b <= 1) {
        const [dx, dy, dz] = [wx - a * ux - b * vx, wy - a * uy - b * vy, wz - a * uz - b * vz];
        return dx * dx + dy * dy + dz * dz;
    }
    const offSide = (px: number, py: number, pz: number, dx: number, dy: number, dz: number): number => {
        const long = dx * dx + dy * dy + dz * dz;
        const t = long > 0 ? Math.min(Math.max(((x - px) * dx + (y - py) * dy + (z - pz) * dz) / long, 0), 1) : 0;
        const [ex, ey, ez] = [x - px - t * dx, y - py - t * dy, z - pz - t * dz];
        return ex * ex + ey * ey + ez * ez;
    };
    return Math.min(offSide(ax, ay, az, ux, uy, uz), offSide(ax, ay, az, vx, vy, vz), offSide(ax + ux, ay + uy, az + uz, vx - ux, vy - uy, vz - uz));
}

function offBox(boxes: Float64Array, node: number, x: number, y: number, z: number): number {
    const at = node * 6;
    const dx = Math.max(boxes[at]! - x, x - boxes[at + 3]!, 0);
    const dy = Math.max(boxes[at + 1]! - y, y - boxes[at + 4]!, 0);
    const dz = Math.max(boxes[at + 2]! - z, z - boxes[at + 5]!, 0);
    return dx * dx + dy * dy + dz * dz;
}

/** The furthest any point of `from` is from the tree. */
function oneWay(from: Soup, tree: Tree, steps: { left: number }): Drift {
    const triangles = from.length / 9;
    const every = Math.max(Math.ceil((triangles * POINTS_A_TRIANGLE) / POINTS_MAX), 1);
    const stack: number[] = [];
    let furthest = 0;
    const ask = (x: number, y: number, z: number): boolean => {
        let nearest = Infinity;
        stack.length = 0;
        stack.push(0);
        while (stack.length > 0) {
            const node = stack.pop()!;
            if (--steps.left < 0) return false;
            // One that is nearer than the furthest so far changes nothing: this point is not asked further.
            if (nearest <= furthest) return true;
            if (offBox(tree.boxes, node, x, y, z) >= nearest) continue;
            const [first, many] = [tree.links[node * 2]!, tree.links[node * 2 + 1]!];
            if (many > 0) {
                steps.left -= many;
                for (let n = first; n < first + many; n++) nearest = Math.min(nearest, offTriangle(tree.soup, tree.order[n]! * 9, x, y, z));
                continue;
            }
            // The nearer child is looked into first.
            const [a, b] = [node + 1, first];
            if (offBox(tree.boxes, a, x, y, z) < offBox(tree.boxes, b, x, y, z)) stack.push(b, a);
            else stack.push(a, b);
        }
        furthest = Math.max(furthest, nearest);
        return true;
    };
    for (let i = 0; i < triangles; i += every) {
        const t = i * 9;
        for (let c = 0; c < 3; c++) {
            const [p, q] = [t + c * 3, t + ((c + 1) % 3) * 3];
            if (!ask(from[p]!, from[p + 1]!, from[p + 2]!)) return { tooMany: true };
            if (!ask((from[p]! + from[q]!) / 2, (from[p + 1]! + from[q + 1]!) / 2, (from[p + 2]! + from[q + 2]!) / 2)) return { tooMany: true };
        }
        if (!ask((from[t]! + from[t + 3]! + from[t + 6]!) / 3, (from[t + 1]! + from[t + 4]! + from[t + 7]!) / 3, (from[t + 2]! + from[t + 5]! + from[t + 8]!) / 3)) return { tooMany: true };
    }
    return { metres: Math.sqrt(furthest), sampled: every > 1 };
}

/** From each to the other, and the worse of the two. Null when one of them has no surface at all. */
export function driftBetween(model: Soup, level: Soup, stepsMax = STEPS_MAX): { readonly toLevel: Drift; readonly toModel: Drift; readonly worse: Drift } | null {
    const [a, b] = [wholeOf(model), wholeOf(level)];
    if (a.length === 0 || b.length === 0) return null;
    const steps = { left: stepsMax };
    const toModel = oneWay(b, treeOf(a), steps);
    const toLevel = oneWay(a, treeOf(b), steps);
    const worse: Drift = 'tooMany' in toModel || 'tooMany' in toLevel ? { tooMany: true } : { metres: Math.max(toModel.metres, toLevel.metres), sampled: toModel.sampled || toLevel.sampled };
    return { toLevel, toModel, worse };
}
