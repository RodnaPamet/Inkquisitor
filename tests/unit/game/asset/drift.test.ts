/** How far one surface is from another (14.4): both ways, exactly, and never as a pass when it was not worked out. */
import { driftBetween, type Soup } from '@/lib/game/asset/checks/drift';
import { box, type Shape } from '../../../helpers/glb';

const soup = (...shapes: Shape[]): Soup => Float64Array.from(shapes.flatMap(({ points, triangles }) => triangles.flatMap((t) => t.flatMap((i) => points[i]!))));
const metres = (d: ReturnType<typeof driftBetween>) => d && [d.toModel, d.toLevel, d.worse].map((w) => ('metres' in w ? Math.round(w.metres * 1e6) / 1e6 : null));

/** A field of `n` by `n` squares, a metre a side in all, bent as asked. */
const field = (n: number, height: (x: number, z: number) => number = () => 0): Shape => {
    const at = (i: number): readonly [number, number, number] => [(i % (n + 1)) / n, height((i % (n + 1)) / n, Math.floor(i / (n + 1)) / n), Math.floor(i / (n + 1)) / n];
    const triangles = Array.from({ length: n * n }, (_, i) => i + Math.floor(i / n)).flatMap((i) => [[i, i + 1, i + n + 2], [i, i + n + 2, i + n + 1]] as Array<[number, number, number]>);
    return { points: Array.from({ length: (n + 1) ** 2 }, (_, i) => at(i)), triangles };
};

it('a surface is nowhere from itself, however it is cut into triangles', () => {
    expect(metres(driftBetween(soup(box()), soup(box())))).toEqual([0, 0, 0]);
    expect(metres(driftBetween(soup(field(30)), soup(field(7))))).toEqual([0, 0, 0]);
});

it('a level that lost a limb is perfect one way, and the way back finds the limb', () => {
    const [body, limb] = [box(), box([0.5, 0.4, -0.1], [1.5, 0.6, 0.1])];
    expect(metres(driftBetween(soup(body, limb), soup(body)))).toEqual([0, 1, 1]);
    // And one that grew a limb the other way.
    expect(metres(driftBetween(soup(body), soup(body, limb)))).toEqual([1, 0, 1]);
});

it('it is the nearest place on a face, a side or a corner, and not the nearest point somebody wrote', () => {
    const sheet = (y: number): Shape => ({ points: [[0, y, 0], [1, y, 0], [1, y, 1], [0, y, 1]], triangles: [[0, 1, 2], [0, 2, 3]] });
    expect(metres(driftBetween(soup(field(10, () => 0.25)), soup(sheet(0))))).toEqual([0.25, 0.25, 0.25]);
    const beside = { ...sheet(0), points: sheet(0).points.map(([x, y, z]) => [x + 4, y + 3, z] as const) };
    expect(metres(driftBetween(soup(beside), soup(sheet(0))))?.[2]).toBeCloseTo(Math.hypot(4, 3), 6);
});

it('it agrees with asking every triangle of every point', () => {
    const bumpy = soup(field(12, (x, z) => ((x * 7 + z * 13) % 1) * 0.1));
    const flat = soup(field(3, (x) => x * 0.05));
    /** One point against one triangle at a time: nothing is left out by a box. */
    const slow = (from: Soup, to: Soup): number =>
        Math.max(
            ...Array.from({ length: from.length / 3 }, (_, i) => {
                const point = [...from.slice(i * 3, i * 3 + 3)];
                return Math.min(...Array.from({ length: to.length / 9 }, (_t, j) => (driftBetween(Float64Array.from([...point, ...point, ...point]), to.slice(j * 9, j * 9 + 9))!.toLevel as { metres: number }).metres));
            }),
        );
    // The level is flat, so the corners are as far off as anything between them.
    expect((driftBetween(bumpy, flat)!.toLevel as { metres: number }).metres).toBeCloseTo(slow(bumpy, flat), 9);
});

it('more than can be asked is sampled and said to be; more than can be worked out is no answer; nothing there is none either', () => {
    expect(driftBetween(soup(field(230)), soup(field(2)))!.worse).toMatchObject({ sampled: true });
    expect(driftBetween(soup(field(20)), soup(field(20)), 100)!.worse).toEqual({ tooMany: true });
    expect(driftBetween(soup(box()), new Float64Array())).toBeNull();
    expect(driftBetween(Float64Array.from([NaN, 0, 0, 1, 0, 0, 0, 1, 0]), soup(box()))).toBeNull();
    expect(driftBetween(Float64Array.from([...soup(box()), NaN, 0, 0, 1, 0, 0, 0, 1, 0]), soup(box()))!.worse).toMatchObject({ metres: expect.closeTo(0, 9), sampled: false });
});
