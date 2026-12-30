/** The surface of a mesh and of its UVs (14.1): what was ported from the Khronos auditor, and the slip that was not. */
import { edgesOf, islandsOf, marginOf, overlapOf, weldPoints, weldUvs } from '@/lib/game/asset/checks/surface';
import { box } from '../../../helpers/glb';

/** A square of two triangles in UV space. */
const square = (u: number, v: number, side: number): number[] => [u, v, u + side, v, u + side, v + side, u, v, u + side, v + side, u, v + side];
const uv = (...squares: number[][]): Float32Array => Float32Array.from(squares.flat());
const grid = (n: number): Float32Array => uv(...Array.from({ length: n * n }, (_, i) => square((i % n) / n, Math.floor(i / n) / n, 1 / n)));

describe('edges', () => {
    const solid = box();
    const corners = Uint32Array.from(solid.triangles.flat());

    it('a box has none open; without a side it has four; a wall inside it is crowded', () => {
        expect(edgesOf(corners)).toEqual({ open: 0, crowded: 0, uneven: 0, turned: 0 });
        expect(edgesOf(corners.slice(6))).toEqual({ open: 4, crowded: 0, uneven: 0, turned: 0 });
        expect(edgesOf(Uint32Array.from([...corners, 0, 4, 7]))).toMatchObject({ open: 1, crowded: 2, uneven: 2 });
        // Two closed boxes that touch along a line: four triangles stand on it, and no surface ends there.
        const other = box([0.5, 0, 0.5], [1.5, 1, 1.5]);
        const both = weldPoints(Float32Array.from([...solid.triangles.flat().flatMap((i) => solid.points[i]!), ...other.triangles.flat().flatMap((i) => other.points[i]!)]));
        expect(edgesOf(both)).toMatchObject({ open: 0, crowded: 1, uneven: 0 });
    });
    it('a face turned inwards is seen, and a triangle with two corners in one place is no edge', () => {
        const turned = corners.slice();
        [turned[1], turned[2]] = [turned[2]!, turned[1]!];
        expect(edgesOf(turned)).toEqual({ open: 0, crowded: 0, uneven: 0, turned: 3 });
        expect(edgesOf(Uint32Array.from([...corners, 5, 5, 6]))).toEqual({ open: 0, crowded: 0, uneven: 0, turned: 0 });
    });
    it('points are one by where they are, to a millionth of what they all reach, whatever face wrote them', () => {
        const of = (size: number, off: number, at = 0) => [...weldPoints(Float32Array.from([at, 0, 0, at + size, 0, 0, at + off, 0, 0]))];
        expect([of(1, 0.9e-6), of(1, 3e-6), of(1_000, 0.9e-3), of(1_000, 3e-3), of(0.001, 1e-6)]).toEqual([[0, 1, 0], [0, 1, 2], [0, 1, 0], [0, 1, 2], [0, 1, 2]]);
        // On either side of a line of the cells they are kept in, along each axis.
        for (const axis of [0, 1, 2]) {
            const points = new Float32Array(9);
            points[3 + axis] = 1;
            points[6 + axis] = -0.9e-6;
            expect([...weldPoints(points)]).toEqual([0, 1, 0]);
        }
        // No number is one place too, or every such point would be held against every other; and that place is not the origin.
        expect([...weldPoints(Float32Array.from([0, 0, 0, NaN, 1, 1, NaN, 1, 1, NaN, 2, 1, -0, 0, 0]))]).toEqual([0, 1, 1, 3, 0]);
        expect([...weldPoints(Float32Array.from([5, 5, 5, 5, 5, 5]))]).toEqual([0, 0]);
        // One point a corner, as a hard-edged box is written: still closed.
        const loose = Float32Array.from(solid.triangles.flat().flatMap((i) => solid.points[i]!));
        expect(edgesOf(weldPoints(loose))).toEqual({ open: 0, crowded: 0, uneven: 0, turned: 0 });
        expect([...weldUvs(Float32Array.from([0, 0, 1, 1, 0.000001, 0, NaN, 0, NaN, 0]))]).toEqual([0, 1, 0, 3, 3]);
    });
});

describe('UVs', () => {
    const all = { sampled: false };
    it('triangles that share an edge or a corner do not lie on each other, however many there are', () => {
        expect(overlapOf(grid(1))).toEqual({ percent: 0, ...all });
        expect(overlapOf(grid(40))).toEqual({ percent: 0, ...all });
    });
    it('how much lies on itself is a share of the whole map: beside, over, inside, alike, turned over, three deep', () => {
        const [a, b, c] = [[0, 0], [1, 0], [0, 1]] as const;
        for (const [map, percent] of [
            [uv(square(0, 0, 0.5), square(0.6, 0.6, 0.2)), 0],
            [uv(square(0, 0, 0.5), square(0.25, 0.25, 0.5)), 12.5],
            [uv(square(0, 0, 0.9), square(0.1, 0.05, 0.1)), 100 / 82],
            [uv(square(0, 0, 0.5), square(0, 0, 0.5)), 50],
            [Float32Array.from([a, b, c, a, c, b].flat()), 50],
            [uv(square(0, 0, 0.5), square(0, 0, 0.5), square(0, 0, 0.5)), 100],
        ] as const) {
            expect(overlapOf(map)).toMatchObject({ percent: expect.closeTo(percent, 3), sampled: false });
            // Asked at the points of a grid it comes to nearly the same, and says how it was asked.
            expect(overlapOf(map, undefined, 1)).toMatchObject({ percent: expect.closeTo(percent, 0), sampled: true });
        }
    });
    it('a triangle with no area is passed over, and work past the bound is said, never a pass', () => {
        expect(overlapOf(uv(square(0, 0, 0.5), [0.1, 0.1, 0.1, 0.1, 0.1, 0.1]))).toEqual({ percent: 0, ...all });
        expect(overlapOf(grid(20), 100)).toEqual({ tooMany: true });
        expect(overlapOf(grid(20), 100, 1)).toEqual({ tooMany: true });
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
