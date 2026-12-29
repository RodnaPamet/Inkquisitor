/**
 * THE SURFACE OF A MESH AND OF ITS UVS (Phase 14.1): points that are one, edges that are open, UV triangles that lie on each
 * other, and islands that stand too close.
 *
 * Ported from Khronos gltf-asset-auditor 1.0.6 (Apache-2.0; see `NOTICE` and `docs/carve-manifest.md`): `VertexXyz`,
 * `VertexUv`, `EdgeXyz`, `TriangleUv`, `UvIsland`, `SquareUv` and `UV`. What is taken:
 *
 *   - glTF writes a point once for each face with another normal, so points are matched again by where they are, to five
 *     decimals: exporters write one point a few billionths apart from itself
 *   - an edge with one triangle is open; an edge with more than two is one that no solid thing has
 *   - UV triangles with no area are passed over, and two that only share an edge or a corner do not lie on each other
 *   - triangles that share a corner, step by step, are one island. The margin is asked on a grid of pixels, with squares wider
 *     than their spacing, so that two islands on either side of a grid line are seen
 *
 * WHAT IS CHANGED. The auditor compares every point, every edge and every triangle with every other, which it says itself can
 * take more than a minute, and its margin check answers "enough" whatever it finds (its loop returns out of itself). Here
 * points and edges are found in a hash table, triangles are compared only within a cell of a grid, islands are joined
 * without recursion, and work past a bound is "too many to compare", never a pass. Babylon.js is gone: these are plain
 * arrays. Pure; it runs in the checks' worker.
 */

/** Two are one point when they are alike to this many decimals. */
const DECIMALS = 1e5;
/** How much is compared before a check says it cannot tell. */
export const COMPARISONS_MAX = 30_000_000;

const hash = (h: number, n: number): number => Math.imul(h ^ (n | 0) ^ Math.imul((n / 4_294_967_296) | 0, 0x9e3779b1), 0x01000193);
const tableFor = (n: number): Int32Array => new Int32Array(2 ** Math.ceil(Math.log2(Math.max(n * 2, 16)))).fill(-1);
const mixed = (h: number): number => {
    const x = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    return (x ^ (x >>> 13)) >>> 0;
};

/** For each point, the first point at its place. `width` numbers a point. */
export function weld(points: Float32Array, width: 2 | 3): Uint32Array {
    const count = Math.floor(points.length / width);
    const first = new Uint32Array(count);
    const table = tableFor(count);
    /** NaN is never itself again: left as it is, every such point would be held against every other one. */
    const at = (i: number, k: number): number => {
        const n = Math.round(points[i * width + k]! * DECIMALS);
        return Number.isNaN(n) ? Infinity : n;
    };
    for (let i = 0; i < count; i++) {
        let h = 0x811c9dc5;
        for (let k = 0; k < width; k++) h = hash(h, at(i, k));
        let slot = mixed(h) & (table.length - 1);
        for (; ; slot = (slot + 1) & (table.length - 1)) {
            const there = table[slot]!;
            if (there === -1) {
                table[slot] = i;
                first[i] = i;
                break;
            }
            let same = true;
            for (let k = 0; same && k < width; k++) same = at(there, k) === at(i, k);
            if (same) {
                first[i] = there;
                break;
            }
        }
    }
    return first;
}

export interface Edges {
    /** With one triangle: the surface ends there. */
    readonly open: number;
    /** With more than two: a wall inside, or three sheets on one line. */
    readonly crowded: number;
    /** With two that go the same way along it: one of the two faces inwards. */
    readonly turned: number;
}
/** `corners`: three welded points a triangle. A triangle with two alike has no surface, and is left out. */
export function edgesOf(corners: Uint32Array): Edges {
    const table = tableFor(corners.length);
    const a = new Uint32Array(corners.length);
    const b = new Uint32Array(corners.length);
    const times = new Uint32Array(corners.length);
    /** How many go along it from its lower point to its higher one, less how many come back. */
    const way = new Int32Array(corners.length);
    let edges = 0;
    const add = (p: number, q: number): void => {
        const [lo, hi, step] = p < q ? [p, q, 1] : [q, p, -1];
        for (let slot = mixed(hash(hash(0x811c9dc5, lo), hi)) & (table.length - 1); ; slot = (slot + 1) & (table.length - 1)) {
            const e = table[slot]!;
            if (e === -1) {
                table[slot] = edges;
                a[edges] = lo;
                b[edges] = hi;
                way[edges] = step;
                times[edges++] = 1;
                return;
            }
            if (a[e] === lo && b[e] === hi) {
                times[e]!++;
                way[e]! += step;
                return;
            }
        }
    };
    for (let i = 0; i + 2 < corners.length; i += 3) {
        const [p, q, r] = [corners[i]!, corners[i + 1]!, corners[i + 2]!];
        if (p === q || q === r || r === p) continue;
        add(p, q);
        add(q, r);
        add(r, p);
    }
    let [open, crowded, turned] = [0, 0, 0];
    for (let e = 0; e < edges; e++) {
        if (times[e] === 1) open++;
        else if (times[e]! > 2) crowded++;
        else if (way[e] !== 0) turned++;
    }
    return { open, crowded, turned };
}

// ─── UVs ───────────────────────────────────────────────────────────

/** Six numbers a triangle: its three corners' u and v. */
export type UvTriangles = Float32Array;

const areaTwice = (t: UvTriangles, i: number): number => (t[i + 2]! - t[i]!) * (t[i + 5]! - t[i + 1]!) - (t[i + 4]! - t[i]!) * (t[i + 3]! - t[i + 1]!);
const low = (t: UvTriangles, i: number, axis: 0 | 1): number => Math.min(t[i + axis]!, t[i + 2 + axis]!, t[i + 4 + axis]!);
const high = (t: UvTriangles, i: number, axis: 0 | 1): number => Math.max(t[i + axis]!, t[i + 2 + axis]!, t[i + 4 + axis]!);
/** Lines that touch are apart: a shared edge or corner is what a UV map is made of. */
const TOUCH = 1e-6;

/** Whether some side of `t` has all of `s` outside it. */
function partedBy(t: UvTriangles, i: number, s: ArrayLike<number>, j: number, points: number): boolean {
    const turn = areaTwice(t, i) > 0 ? 1 : -1;
    for (let k = 0; k < 3; k++) {
        const [ax, ay] = [t[i + k * 2]!, t[i + k * 2 + 1]!];
        const n = (k + 1) % 3;
        const [dx, dy] = [t[i + n * 2]! - ax, t[i + n * 2 + 1]! - ay];
        const reach = TOUCH * Math.hypot(dx, dy);
        let outside = true;
        for (let p = 0; outside && p < points; p++) outside = turn * (dx * (s[j + p * 2 + 1]! - ay) - dy * (s[j + p * 2]! - ax)) <= reach;
        if (outside) return true;
    }
    return false;
}

export type Counted = { readonly count: number } | { readonly tooMany: true };

/** How many triangles lie on another one. */
export function overlaps(t: UvTriangles, most = COMPARISONS_MAX): Counted {
    const real: number[] = [];
    let [minU, minV, maxU, maxV] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i + 5 < t.length; i += 6) {
        if (Math.abs(areaTwice(t, i)) < 1e-12) continue;
        real.push(i);
        minU = Math.min(minU, low(t, i, 0));
        minV = Math.min(minV, low(t, i, 1));
        maxU = Math.max(maxU, high(t, i, 0));
        maxV = Math.max(maxV, high(t, i, 1));
    }
    const side = Math.min(Math.max(Math.ceil(Math.sqrt(real.length)), 1), 1_024);
    const cells: Array<number[] | undefined> = new Array(side * side);
    const cell = (x: number, min: number, max: number): number => Math.min(Math.max(Math.floor(((x - min) / (max - min || 1)) * side), 0), side - 1);
    const lying = new Set<number>();
    let work = 0;
    for (const i of real) {
        const [u0, u1] = [cell(low(t, i, 0), minU, maxU), cell(high(t, i, 0), minU, maxU)];
        const [v0, v1] = [cell(low(t, i, 1), minV, maxV), cell(high(t, i, 1), minV, maxV)];
        for (let u = u0; u <= u1; u++) {
            for (let v = v0; v <= v1; v++) {
                const here = (cells[u * side + v] ??= []);
                work += here.length + 1;
                if (work > most) return { tooMany: true };
                for (const j of here) {
                    if (lying.has(i) && lying.has(j)) continue;
                    if (partedBy(t, i, t, j, 3) || partedBy(t, j, t, i, 3)) continue;
                    lying.add(i);
                    lying.add(j);
                }
                here.push(i);
            }
        }
    }
    return { count: lying.size };
}

/** Which island each triangle is of, by its lowest corner. */
export function islandsOf(t: UvTriangles): Uint32Array {
    const first = weld(t, 2);
    const root = first.slice();
    const find = (p: number): number => {
        let r = p;
        while (root[r] !== r) r = root[r]!;
        for (let q = p; root[q] !== r; ) [q, root[q]] = [root[q]!, r];
        return r;
    };
    const join = (p: number, q: number): void => {
        const [x, y] = [find(p), find(q)];
        root[Math.max(x, y)] = Math.min(x, y);
    };
    for (let i = 0; i + 2 < first.length; i += 3) {
        join(first[i]!, first[i + 1]!);
        join(first[i]!, first[i + 2]!);
    }
    return Uint32Array.from({ length: Math.floor(first.length / 3) }, (_, i) => find(first[i * 3]!));
}

/**
 * The widest margin, from `most` pixels down to none, that every two islands keep on a picture of `size` pixels a side. A
 * square of that width stands on every pixel, and none may reach two islands. Squares stand a pixel apart, so a gap a
 * fraction of a pixel too narrow can pass, and one that is wide enough never fails.
 */
export function marginOf(t: UvTriangles, size: number, most: number, limit = COMPARISONS_MAX): Counted {
    const island = islandsOf(t);
    let work = 0;
    const keeps = (pixels: number): boolean | null => {
        const owner = new Int32Array(size * size).fill(-1);
        const half = pixels / 2 / size;
        for (let n = 0, i = 0; i + 5 < t.length; i += 6, n++) {
            if (Math.abs(areaTwice(t, i)) < 1e-12) continue;
            const from = (axis: 0 | 1): number => Math.max(Math.floor((low(t, i, axis) - half) * size - 0.5), 0);
            const to = (axis: 0 | 1): number => Math.min(Math.ceil((high(t, i, axis) + half) * size - 0.5), size - 1);
            for (let x = from(0); x <= to(0); x++) {
                for (let y = from(1); y <= to(1); y++) {
                    if (++work > limit) return null;
                    const at = x * size + y;
                    if (owner[at] === island[n]) continue;
                    const [u, v] = [(x + 0.5) / size, (y + 0.5) / size];
                    const square = [u - half, v - half, u + half, v - half, u + half, v + half, u - half, v + half];
                    // The box of the triangle against the square, and then the triangle's own sides.
                    if (low(t, i, 0) >= u + half || high(t, i, 0) <= u - half || low(t, i, 1) >= v + half || high(t, i, 1) <= v - half || partedBy(t, i, square, 0, 4)) continue;
                    if (owner[at] !== -1) return false;
                    owner[at] = island[n]!;
                }
            }
        }
        return true;
    };
    for (let pixels = most; pixels > 0; pixels--) {
        const kept = keeps(pixels);
        if (kept === null) return { tooMany: true };
        if (kept) return { count: pixels };
    }
    return { count: 0 };
}
