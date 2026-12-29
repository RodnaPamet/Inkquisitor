/** The surface of a mesh and of its UVs (14.1): what was ported from the Khronos auditor, and the slip that was not. */
import { edgesOf, islandsOf, marginOf, overlaps, weld } from '@/lib/game/asset/checks/surface';
import { box } from '../../../helpers/glb';

/** A square of two triangles in UV space. */
const square = (u: number, v: number, side: number): number[] => [u, v, u + side, v, u + side, v + side, u, v, u + side, v + side, u, v + side];
const uv = (...squares: number[][]): Float32Array => Float32Array.from(squares.flat());
const grid = (n: number): Float32Array => uv(...Array.from({ length: n * n }, (_, i) => square((i % n) / n, Math.floor(i / n) / n, 1 / n)));

describe('edges', () => {
    const solid = box();
    const corners = Uint32Array.from(solid.triangles.flat());

    it('a box has none open; without a side it has four; a wall inside it is crowded', () => {
        expect(edgesOf(corners)).toEqual({ open: 0, crowded: 0, turned: 0 });
        expect(edgesOf(corners.slice(6))).toEqual({ open: 4, crowded: 0, turned: 0 });
        expect(edgesOf(Uint32Array.from([...corners, 0, 4, 7]))).toMatchObject({ open: 1, crowded: 2 });
    });
    it('a face turned inwards is seen, and a triangle with two corners in one place is no edge', () => {
        const turned = corners.slice();
        [turned[1], turned[2]] = [turned[2]!, turned[1]!];
        expect(edgesOf(turned)).toEqual({ open: 0, crowded: 0, turned: 3 });
        expect(edgesOf(Uint32Array.from([...corners, 5, 5, 6]))).toEqual({ open: 0, crowded: 0, turned: 0 });
    });
    it('points are one by where they are, to five decimals, whatever face wrote them', () => {
        expect([...weld(Float32Array.from([0, 0, 0, 1, 2, 3, 0.000001, 0, 0, 1, 2, 3, 0.001, 0, 0, -0, 0, 0]), 3)]).toEqual([0, 1, 0, 1, 4, 0]);
        // No number is one place too, or every such point would be held against every other; and that place is not the origin.
        expect([...weld(Float32Array.from([0, 0, 0, NaN, 1, 1, NaN, 1, 1, NaN, 2, 1]), 3)]).toEqual([0, 1, 1, 3]);
        // One point a corner, as a hard-edged box is written: still closed.
        const loose = Float32Array.from(solid.triangles.flat().flatMap((i) => solid.points[i]!));
        expect(edgesOf(weld(loose, 3))).toEqual({ open: 0, crowded: 0, turned: 0 });
    });
});

describe('UVs', () => {
    it('triangles that share an edge or a corner do not lie on each other, however many there are', () => {
        expect(overlaps(grid(1))).toEqual({ count: 0 });
        expect(overlaps(grid(40))).toEqual({ count: 0 });
    });
    it('two that do are counted: one over another, one inside another, two alike, one turned over', () => {
        expect(overlaps(uv(square(0, 0, 0.5), square(0.6, 0.6, 0.2)))).toEqual({ count: 0 });
        expect(overlaps(uv(square(0, 0, 0.5), square(0.25, 0.25, 0.5)))).toEqual({ count: 4 });
        expect(overlaps(uv(square(0, 0, 0.9), square(0.1, 0.05, 0.02)))).toEqual({ count: 3 });
        expect(overlaps(uv(square(0, 0, 0.5), square(0, 0, 0.5)))).toEqual({ count: 4 });
        const [a, b, c] = [[0, 0], [1, 0], [0, 1]] as const;
        expect(overlaps(Float32Array.from([a, b, c, a, c, b].flat()))).toEqual({ count: 2 });
    });
    it('a triangle with no area is passed over, and work past the bound is said, never a pass', () => {
        expect(overlaps(uv(square(0, 0, 0.5), [0.1, 0.1, 0.1, 0.1, 0.1, 0.1]))).toEqual({ count: 0 });
        expect(overlaps(grid(20), 100)).toEqual({ tooMany: true });
        expect(marginOf(grid(20), 512, 2, 100)).toEqual({ tooMany: true });
    });
    it('islands are what shares a corner, step by step', () => {
        const of = (t: Float32Array) => new Set(islandsOf(t)).size;
        expect([of(grid(12)), of(uv(square(0, 0, 0.2), square(0.3, 0, 0.2))), of(uv(square(0, 0, 0.2), square(0.2, 0.2, 0.2)))]).toEqual([1, 2, 1]);
    });
    it('the margin between islands is found in pixels, and one that is too narrow is not enough', () => {
        const apart = (pixels: number) => marginOf(uv(square(0.1, 0.1, 0.2), square(0.3 + pixels / 512, 0.11, 0.2)), 512, 2);
        expect([apart(0), apart(0.4), apart(6)]).toEqual([{ count: 0 }, { count: 1 }, { count: 2 }]);
        // One island has no neighbour to keep away from.
        expect(marginOf(grid(3), 512, 2)).toEqual({ count: 2 });
    });
});
