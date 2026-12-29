/**
 * One frame and four tools (14.1). The expected answers never come from the table under test: the fixture's rows are the
 * roadmap's, entered by hand, and the matrix each tool is held to is worked out below from that tool's own words.
 */
import places from '../../fixtures/game/marker-places.json';
import { rng } from '../../helpers/random-graph';
import { MARKER_PLACE, MARKER_SIZE } from '@/lib/game/marker-model';
import { TOOLS, type Tool } from '@/lib/tools/contract';
import { converterFor, degreesBetween, OUR_FRAME, roundTo, TOOL_FRAMES, TransformRefusedError, TRANSFORMS, turnAboutUp, unitQuat, type FrameConverter, type Quat, type Vec3 } from '@/lib/game/transform';

type M3 = number[][];
const cross = (a: number[], b: number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mul = (a: M3, b: M3): M3 => a.map((row) => b[0].map((_, j) => row.reduce((sum, n, k) => sum + n * b[k][j], 0)));
const transpose = (m: M3): M3 => m[0].map((_, j) => m.map((row) => row[j]));
const apply = (m: M3, v: Vec3): number[] => m.map((row) => row[0] * v.x + row[1] * v.y + row[2] * v.z);
const matrixOf = ({ qx: x, qy: y, qz: z, qw: w }: Quat): M3 => [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
];

/** What each tool's own documents say: which way is up, which way a front points once the model is in, and which hand. */
const IN_ITS_OWN_WORDS: Readonly<Record<Tool, { up: number[]; front: number[]; rightHanded: boolean; metre: number }>> = {
    BLENDER: { up: [0, 0, 1], front: [0, -1, 0], rightHanded: true, metre: 1 },
    UNITY: { up: [0, 1, 0], front: [0, 0, 1], rightHanded: false, metre: 1 },
    UNREAL: { up: [0, 0, 1], front: [1, 0, 0], rightHanded: false, metre: 100 },
    MAYA: { up: [0, 1, 0], front: [0, 0, 1], rightHanded: true, metre: 100 },
};
/** The columns are where our left (+X), up (+Y) and front (+Z) end up in the tool. */
function matrixFor(tool: Tool): M3 {
    const { up, front, rightHanded } = IN_ITS_OWN_WORDS[tool];
    const left = cross(up, front).map((n) => (rightHanded ? n : -n));
    return transpose([left, up, front]);
}

const random = (seed: number) => {
    const next = rng(seed);
    const within = (lo: number, hi: number): number => lo + next() * (hi - lo);
    return {
        vec: (lo: number, hi: number): Vec3 => ({ x: within(lo, hi), y: within(lo, hi), z: within(lo, hi) }),
        /** Evenly over all turns (Shoemake). */
        turn(): Quat {
            const [a, b, c] = [next(), next() * 2 * Math.PI, next() * 2 * Math.PI];
            return { qx: Math.sqrt(1 - a) * Math.sin(b), qy: Math.sqrt(1 - a) * Math.cos(b), qz: Math.sqrt(a) * Math.sin(c), qw: Math.sqrt(a) * Math.cos(c) };
        },
    };
};

/** The largest difference, over `turns` places, between a converter and the matrix worked out above. */
function worstDifference(tool: Tool, c: FrameConverter, turns: number): { position: number; rotation: number; size: number } {
    const m = matrixFor(tool);
    const metre = IN_ITS_OWN_WORDS[tool].metre;
    const r = random(141);
    const worst = { position: 0, rotation: 0, size: 0 };
    for (let i = 0; i < turns; i++) {
        const p = r.vec(-500, 500);
        const s = r.vec(0.01, 50);
        const q = r.turn();
        const toolP = c.position(p);
        const wantP = apply(m, p).map((n) => n * metre);
        worst.position = Math.max(worst.position, ...[toolP.x, toolP.y, toolP.z].map((n, k) => Math.abs(n - wantP[k]) / metre));
        const toolS = c.size(s);
        const wantS = apply(m.map((row) => row.map(Math.abs)), s).map((n) => n * metre);
        worst.size = Math.max(worst.size, ...[toolS.x, toolS.y, toolS.z].map((n, k) => Math.abs(n - wantS[k]) / metre));
        // The full matrix: a turn seen from the other frame is M R M⁻¹, and M's inverse is its transpose.
        const want = mul(mul(m, matrixOf(q)), transpose(m));
        const got = matrixOf(c.rotation(q));
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) worst.rotation = Math.max(worst.rotation, Math.abs(got[a][b] - want[a][b]));
    }
    return worst;
}
const holds = (d: ReturnType<typeof worstDifference>): boolean => d.position <= 0.000_051 && d.size <= 0.000_051 && d.rotation < 0.000_01;

describe('the fixture row: the marker at (2, 0, 3), turned +30 degrees about up', () => {
    it('is ours as the marker says it', () => {
        expect(places.ours).toEqual({ frame: OUR_FRAME, position: MARKER_PLACE.position, rotation: MARKER_PLACE.rotation, size: MARKER_SIZE });
    });

    it.each(TOOLS.map((t) => [t]))('%s reads what the roadmap says, both ways', (tool) => {
        const c = TRANSFORMS[tool];
        const want = places.tools[tool];
        expect({ position: c.position(MARKER_PLACE.position), rotation: c.rotation(MARKER_PLACE.rotation), size: c.size(MARKER_SIZE) }).toEqual(want);
        expect({ position: c.back.position(want.position), rotation: c.back.rotation(want.rotation), size: c.back.size(want.size) }).toEqual({ position: MARKER_PLACE.position, rotation: MARKER_PLACE.rotation, size: MARKER_SIZE });
    });
});

describe('two thousand turns against a full matrix', () => {
    it.each(TOOLS.map((t) => [t]))('%s', (tool) => {
        expect(holds(worstDifference(tool, TRANSFORMS[tool], 2_000))).toBe(true);
    });

    it('any one wrong sign, and any two axes changed over, is seen', () => {
        for (const tool of TOOLS) {
            const { axes, unitsPerMetre } = TOOL_FRAMES[tool];
            const flip = (s: string): never => (s.startsWith('-') ? s.slice(1) : `-${s}`) as never;
            const wrong = [
                [flip(axes[0]), axes[1], axes[2]],
                [axes[0], flip(axes[1]), axes[2]],
                [axes[0], axes[1], flip(axes[2])],
                [axes[1], axes[0], axes[2]],
                [axes[0], axes[2], axes[1]],
            ] as const;
            for (const row of wrong) expect([tool, row, holds(worstDifference(tool, converterFor({ axes: row, unitsPerMetre }), 20))]).toEqual([tool, row, false]);
        }
    });

    it('a wrong sign in the turn alone is seen: the matrix is judged, not the place', () => {
        const right = TRANSFORMS.UNREAL;
        const planted: FrameConverter = { ...right, rotation: (q) => ({ ...right.rotation(q), qz: -right.rotation(q).qz }) };
        expect(worstDifference('UNREAL', planted, 20).position).toBeLessThan(0.0001);
        expect(holds(worstDifference('UNREAL', planted, 20))).toBe(false);
    });

    it('comes back as it went', () => {
        const r = random(7);
        for (let i = 0; i < 500; i++) {
            const place = { position: r.vec(-900, 900), rotation: r.turn(), scale: r.vec(0.01, 4) };
            const rounded = { position: mapVec(place.position, 4), rotation: unitQuat(place.rotation), scale: mapVec(place.scale, 6) };
            for (const tool of TOOLS) {
                const back = TRANSFORMS[tool].back.place(TRANSFORMS[tool].place(place));
                expect(back.position).toEqual(rounded.position);
                expect(back.scale).toEqual(rounded.scale);
                expect(degreesBetween(back.rotation, rounded.rotation)).toBeLessThan(0.001);
            }
        }
    });
});
const mapVec = (v: Vec3, decimals: number): Vec3 => ({ x: roundTo(v.x, decimals), y: roundTo(v.y, decimals), z: roundTo(v.z, decimals) });

describe('scale, rounding and what is refused', () => {
    it('a scale changes its axes and never its unit', () => {
        expect(TRANSFORMS.UNREAL.scale({ x: 1, y: 2, z: 3 })).toEqual({ x: 3, y: 1, z: 2 });
        expect(TRANSFORMS.MAYA.scale({ x: 1, y: 2, z: 3 })).toEqual({ x: 1, y: 2, z: 3 });
        expect(TRANSFORMS.BLENDER.scale({ x: 1, y: 2, z: 3 })).toEqual({ x: 1, y: 3, z: 2 });
    });

    it('rounds a place to a tenth of a millimetre, whatever the unit, and never writes minus zero', () => {
        expect(TRANSFORMS.UNREAL.position({ x: 0.00004, y: 1.23456, z: -0.00005 })).toEqual({ x: -0.01, y: 0, z: 123.46 });
        expect(Object.is(TRANSFORMS.UNITY.position({ x: 0, y: 0, z: 0 }).x, 0)).toBe(true);
        expect([roundTo(1.00005, 4), roundTo(-1.00005, 4), roundTo(1.00004999, 4)]).toEqual([1.0001, -1.0001, 1]);
    });

    it('refuses a mirror, a flat size, what is no number and what is no turn', () => {
        const why = (run: () => unknown): string => {
            try {
                run();
            } catch (err) {
                if (err instanceof TransformRefusedError) return err.reason;
                throw err;
            }
            return 'accepted';
        };
        const one = { x: 1, y: 1, z: 1 };
        for (const tool of TOOLS) {
            const c = TRANSFORMS[tool];
            expect(why(() => c.scale({ ...one, y: -1 }))).toBe('SCALE_NOT_POSITIVE');
            expect(why(() => c.back.scale({ ...one, y: -1 }))).toBe('SCALE_NOT_POSITIVE');
            expect(why(() => c.scale({ ...one, y: 0 }))).toBe('SCALE_NOT_POSITIVE');
            expect(why(() => c.size({ ...one, z: 0.00001 }))).toBe('SIZE_NOT_POSITIVE');
            expect(why(() => c.position({ ...one, x: Number.NaN }))).toBe('NOT_FINITE');
            expect(why(() => c.back.position({ ...one, x: Number.POSITIVE_INFINITY }))).toBe('NOT_FINITE');
            expect(why(() => c.size({ ...one, x: Number.NaN }))).toBe('NOT_FINITE');
            expect(why(() => c.rotation({ qx: 0, qy: 0, qz: 0, qw: 0 }))).toBe('NOT_A_ROTATION');
            expect(why(() => c.rotation({ qx: 0, qy: 0.5, qz: 0, qw: 1 }))).toBe('NOT_A_ROTATION');
            expect(why(() => c.rotation({ qx: Number.NaN, qy: 0, qz: 0, qw: 1 }))).toBe('NOT_FINITE');
        }
    });

    it('a row that uses an axis twice is no frame', () => {
        expect(() => converterFor({ axes: ['x', 'x', 'y'], unitsPerMetre: 1 })).toThrow();
    });

    it('measures the angle between two turns, and one turn written with either sign is no angle', () => {
        const q = turnAboutUp(30);
        expect(degreesBetween(q, { qx: -q.qx, qy: -q.qy, qz: -q.qz, qw: -q.qw })).toBe(0);
        expect(degreesBetween(turnAboutUp(10), turnAboutUp(10.1))).toBeCloseTo(0.1, 3);
        expect(degreesBetween(turnAboutUp(0), turnAboutUp(180))).toBeCloseTo(180, 3);
    });
});
