/**
 * THE SOLVER (14.3): the same layout gives the same bytes, a pin always wins, and what it says does not hold is exactly what
 * does not. The last is asked of `tests/helpers/layout-checker.ts`, which was written apart from it and works everything out
 * another, slower way. Work is counted, never timed.
 */
import { LayoutRefusedError } from '@/lib/game/layout/check';
import { LAYOUT_MARKERS_MAX, LAYOUT_PIECES_MAX, LAYOUT_RULES_MAX, SOLVE_STEPS_MAX } from '@/lib/game/layout/limits';
import { placeOf, RULE_VALUE_UNITS, type LayoutPart, type LayoutRule, type RuleKind } from '@/lib/game/layout/schema';
import { LAYOUT_SOLVER_VERSION, solveLayout, type Solution } from '@/lib/game/layout/solve';
import { serialiseSorted } from '@/lib/game/spec/build';
import { sha256Of } from '@/lib/tools/command';
import { rng } from '../../../helpers/random-graph';
import { marker, piece, placed, randomLayout, roomId, roomPieces, rule } from '../../../helpers/random-layouts';
import { SlowChecker } from '../../../helpers/layout-checker';

const layout = (over: Partial<LayoutPart>, room: [number, number, number] = [10, 10, 4]): LayoutPart => ({ markers: [], rules: [], seed: 1, ...over, pieces: [...roomPieces(...room), ...(over.pieces ?? [])] });
const file = ({ pieces, markers, state, unmet }: Solution): string => serialiseSorted({ pieces, markers, state, unmet });
const at = (s: Solution, id: string) => placeOf([...s.pieces, ...s.markers].find((t) => t.id === id)!);
/** What the solver and the second checker disagree about, in words. */
function disagreements(part: LayoutPart, got: Solution, slow = new SlowChecker({ ...part, ...got })): string[] {
    const unmet = new Set(got.unmet);
    return [
        ...slow.misplaced(),
        ...part.rules.flatMap((r) => {
            const verdict = slow.verdict(r);
            return (verdict === 'HOLDS' && unmet.has(r.id)) || (verdict === 'BROKEN' && !unmet.has(r.id)) ? [`${r.id} ${r.rule} ${r.a} ${r.b}: the checker says ${verdict}`] : [];
        }),
    ];
}

describe('200 random levels, against the second checker', () => {
    const levels = Array.from({ length: 200 }, (_, i) => randomLayout(i + 1));
    const answers = levels.map((l) => solveLayout(l));
    const checkers = levels.map((l, i) => new SlowChecker({ ...l, ...answers[i]! }));

    it('nothing it placed overlaps anything or leaves the room, and each rule holds or is named', () => {
        expect(levels.flatMap((l, i) => disagreements(l, answers[i]!, checkers[i]).map((d) => `level ${i + 1}: ${d}`))).toEqual([]);
    });

    it('what it says of the whole follows from that', () => {
        for (const [i, l] of levels.entries()) {
            const { state, unmet, pieces, markers, steps } = answers[i]!;
            const done = [...pieces, ...markers].every((t) => placeOf(t)) && !l.rules.some((r) => r.must && unmet.includes(r.id));
            expect([i, state]).toEqual([i, done ? 'SOLVED' : 'PARTLY_SOLVED']);
            expect(steps).toBeLessThan(SOLVE_STEPS_MAX);
        }
        // They are levels of every sort: enough go through whole, and enough do not.
        for (const state of ['SOLVED', 'PARTLY_SOLVED']) expect(answers.filter((a) => a.state === state).length).toBeGreaterThan(50);
    });

    it('they ask every rule, met and unmet, and the checker is sure of nearly all', () => {
        const seen = new Map<string, number>();
        let unsure = 0;
        let asked = 0;
        for (const [i, l] of levels.entries()) {
            const slow = checkers[i]!;
            for (const r of l.rules) {
                const key = `${r.rule} ${answers[i]!.unmet.includes(r.id) ? 'unmet' : 'met'}`;
                seen.set(key, (seen.get(key) ?? 0) + 1);
                asked += 1;
                unsure += slow.verdict(r) === 'UNSURE' ? 1 : 0;
            }
        }
        for (const k of ['NEAR', 'FAR_FROM', 'FACING', 'INSIDE', 'ON_TOP_OF', 'ALIGNED_WITH', 'NEXT_TO', 'REACHABLE_FROM', 'IN_VIEW_OF', 'HIDDEN_FROM'] satisfies RuleKind[]) {
            for (const how of ['met', 'unmet']) expect([k, how, seen.get(`${k} ${how}`) ?? 0]).not.toEqual([k, how, 0]);
        }
        expect(unsure / asked).toBeLessThan(0.1);
    });

    it('the same level and seed give the same bytes, and moved things are still where the author put them', () => {
        for (const [i, l] of levels.slice(0, 50).entries()) {
            // A copy, so nothing is remembered of the first; and nothing of the author's was changed by solving it.
            const again = solveLayout(JSON.parse(JSON.stringify(l)) as LayoutPart);
            expect(file(again)).toBe(file(answers[i]!));
            const own = (p: Pick<LayoutPart, 'pieces' | 'markers'>) => [...p.pieces, ...p.markers].map((t) => ({ ...t, solved: null }));
            expect(own(answers[i]!)).toEqual(own(l));
        }
    });

    it('those bytes are the same on every machine that runs this: a change here is a new version of the solver', () => {
        expect([LAYOUT_SOLVER_VERSION, sha256Of(answers.map(file).join('')).slice(0, 16)]).toEqual(['1', 'ed3fb046b40359a9']);
    });
});

/** Rules that hold already where random things stand: a level somebody could lay out by hand. */
function possible(seed: number): LayoutPart {
    const next = rng(seed);
    const drawn = randomLayout(seed);
    const { pieces, markers } = solveLayout({ ...drawn, rules: [], pieces: drawn.pieces.map((p) => ({ ...p, pin: null })), markers: drawn.markers.map((m) => ({ ...m, pin: null })) });
    const standing = { pieces: pieces.filter((p) => p.solved), markers: markers.filter((m) => m.solved) };
    const ids = [...standing.pieces.slice(5), ...standing.markers].map((t) => t.id);
    const rules: LayoutRule[] = [];
    for (let i = 0; i < 400 && rules.length < 8 && ids.length > 1; i++) {
        const [kind, a, b] = [(['NEAR', 'FAR_FROM', 'FACING', 'ALIGNED_WITH', 'NEXT_TO', 'REACHABLE_FROM', 'IN_VIEW_OF', 'HIDDEN_FROM'] as const)[Math.floor(next() * 8)]!, ids[Math.floor(next() * ids.length)]!, ids[Math.floor(next() * ids.length)]!];
        const unit = RULE_VALUE_UNITS[kind];
        const one = rule(`rule${String(rules.length).padStart(5, '0')}`, kind, a, b, unit === 'metre' ? 2 : unit === 'degree' ? 45 : null);
        if (a !== b && new SlowChecker({ ...standing, rules: [one] }).verdict(one) === 'HOLDS') rules.push(one);
    }
    const bare = <T extends { solved: unknown }>(t: T): T => ({ ...t, solved: null });
    return { pieces: standing.pieces.map(bare), markers: standing.markers.map(bare), rules, seed: drawn.seed };
}

it('a level that can be laid out is, nearly always', () => {
    const levels = Array.from({ length: 40 }, (_, i) => possible(i + 1));
    expect(levels.reduce((n, l) => n + l.rules.length, 0)).toBeGreaterThan(200);
    const answers = levels.map((l) => solveLayout(l));
    expect(levels.flatMap((l, i) => disagreements(l, answers[i]!))).toEqual([]);
    expect(answers.filter((a) => a.state === 'SOLVED').length).toBeGreaterThanOrEqual(38);
});

describe('pins', () => {
    it('a pin that breaks a rule wins, and the rule is unmet', () => {
        const l = layout({ pieces: [piece('jar000001', [1, 1, 1], { pin: placed(-4, 0, -4) }), piece('lamp00001', [1, 1, 1], { pin: placed(4, 0, 4, 30) })], rules: [rule('rule00001', 'NEAR', 'jar000001', 'lamp00001', 1)] });
        const got = solveLayout(l);
        expect([at(got, 'jar000001'), at(got, 'lamp00001'), got.unmet, got.state]).toEqual([placed(-4, 0, -4), placed(4, 0, 4, 30), ['rule00001'], 'PARTLY_SOLVED']);
    });

    it('a pin through a wall, or in another pin, stays, and nothing else is put there', () => {
        const l = layout({ pieces: [piece('jar000001', [2, 1, 2], { pin: placed(5, 0, 0) }), piece('jar000002', [2, 1, 2], { pin: placed(4.5, 0, 0) }), ...Array.from({ length: 12 }, (_, i) => piece(`crate000${String(i).padStart(2, '0')}`, [1, 1, 1]))] });
        const got = solveLayout(l);
        expect([at(got, 'jar000001'), at(got, 'jar000002'), got.state]).toEqual([placed(5, 0, 0), placed(4.5, 0, 0), 'SOLVED']);
        expect(disagreements(l, got)).toEqual([]);
    });

    it('a floor pinned elsewhere takes its walls and everything in it along', () => {
        const [floor, ...walls] = roomPieces(6, 8, 3);
        const l: LayoutPart = { pieces: [{ ...floor!, pin: placed(100, 2, 50) }, ...walls, piece('jar000001', [1, 1, 1])], markers: [], rules: [], seed: 1 };
        const got = solveLayout(l);
        const jar = at(got, 'jar000001')!.position;
        expect([jar[1], Math.abs(jar[0]! - 100) <= 2.5, Math.abs(jar[2]! - 50) <= 3.5]).toEqual([2.25, true, true]);
        const here = solveLayout({ ...l, pieces: [floor!, ...walls] });
        for (const w of walls) expect([w.id, at(got, w.id)!.position]).toEqual([w.id, at(here, w.id)!.position.map((n, i) => n + [100, 2.25, 50][i]!)]);
        expect(disagreements(l, got)).toEqual([]);
    });

    it('a wall pinned slantwise is that wall, and not the square of ground round it', () => {
        const wall = piece('wall00001', [10, 2, 0.25], { pin: placed(0, 0, 0, 45) });
        const l = layout({
            // In the square round the wall, and metres away from it; in the square round the open box, and not in the box.
            pieces: [wall, piece('jar000001', [0.5, 0.5, 0.5], { pin: placed(3, 0, 3) }), piece('case00001', [6, 2, 0.5], { pin: placed(-6, 0, -6, 45) }), piece('jar000002', [0.5, 0.5, 0.5], { pin: placed(-4.5, 0, -4.5) }), piece('jar000003', [0.25, 0.25, 0.25], { pin: placed(-6, 0, -6, 45) })],
            rules: [rule('rule00001', 'NEAR', 'jar000001', 'wall00001', 0.5), rule('rule00002', 'NEXT_TO', 'jar000001', 'wall00001', 0.5), rule('rule00003', 'INSIDE', 'jar000002', 'case00001'), rule('rule00004', 'INSIDE', 'jar000003', 'case00001'), rule('rule00005', 'FAR_FROM', 'jar000001', 'wall00001', 3)],
        }, [20, 20, 4]);
        const got = solveLayout(l);
        expect(got.unmet).toEqual(['rule00001', 'rule00002', 'rule00003']);
        expect(disagreements(l, got)).toEqual([]);
        // What is left to the solver is put on that ground too, when nothing else is free.
        const crates = layout({ pieces: [wall, ...Array.from({ length: 12 }, (_, i) => piece(`crate000${String(i).padStart(2, '0')}`, [1, 1, 1]))] }, [8, 8, 4]);
        const full = solveLayout(crates);
        expect([full.state, disagreements(crates, full)]).toEqual(['SOLVED', []]);
    });

    it.each(Array.from({ length: 30 }, (_, i) => i + 1))('a level whose pins are turned every way is judged as the checker judges it: %i', (seed) => {
        const next = rng(seed * 7 + 1);
        const turned = (): number[] => {
            const q = [next() - 0.5, next() - 0.5, next() - 0.5, next() - 0.5];
            return q.map((n) => Math.round((n / Math.hypot(...q)) * 1e6) / 1e6);
        };
        const drawn = randomLayout(seed);
        const l = { ...drawn, pieces: drawn.pieces.map((p) => (p.pin ? { ...p, pin: { ...p.pin, position: [p.pin.position[0]!, next() * 1.5, p.pin.position[2]!], rotation: turned() } } : p)) };
        expect(disagreements(l, solveLayout(l))).toEqual([]);
    });

    it('a place somebody proposed changes nothing until it is the pin', () => {
        const jar = piece('jar000001', [1, 1, 1]);
        const l = layout({ pieces: [jar], markers: [marker('goal00001', 'OBJECTIVE')] });
        const proposed = layout({ pieces: [{ ...jar, proposedPin: { position: [3, 0, 3], rotation: [0, 0, 0, 1], receiptId: 'receipt01' } }], markers: [marker('goal00001', 'OBJECTIVE', { proposedPin: { position: [-3, 0, 3], rotation: [0, 0, 0, 1], receiptId: 'receipt01' } })] });
        for (const id of ['jar000001', 'goal00001']) expect(at(solveLayout(proposed), id)).toEqual(at(solveLayout(l), id));
    });
});

describe('what cannot be', () => {
    it('two musts that contradict: it ends within its steps, and names what does not hold', () => {
        const l = layout({ pieces: [piece('jar000001', [1, 1, 1]), piece('jar000002', [1, 1, 1])], rules: [rule('rule00001', 'NEAR', 'jar000001', 'jar000002', 1), rule('rule00002', 'FAR_FROM', 'jar000001', 'jar000002', 5), rule('rule00003', 'NEAR', 'jar000001', roomId('north'), 3)] });
        const got = solveLayout(l);
        expect([got.state, got.unmet.length, got.unmet.includes('rule00003'), got.steps <= SOLVE_STEPS_MAX]).toEqual(['PARTLY_SOLVED', 1, false, true]);
        expect(disagreements(l, got)).toEqual([]);
    });

    it('a wish that cannot be had is named, and nothing waits for it', () => {
        const got = solveLayout(layout({ pieces: [piece('jar000001', [1, 1, 1]), piece('jar000002', [1, 1, 1])], rules: [rule('rule00001', 'FAR_FROM', 'jar000001', 'jar000002', 50, false)] }));
        expect([got.state, got.unmet]).toEqual(['SOLVED', ['rule00001']]);
    });

    it('a thing with no room for it stands nowhere, and is not put through another', () => {
        const got = solveLayout(layout({ pieces: [piece('huge00001', [40, 1, 40]), piece('tall00001', [1, 9, 1]), piece('jar000001', [1, 1, 1])], rules: [rule('rule00001', 'NEAR', 'jar000001', 'huge00001', 1)] }));
        expect([at(got, 'huge00001'), at(got, 'tall00001'), at(got, 'jar000001') === null, got.state, got.unmet]).toEqual([null, null, false, 'PARTLY_SOLVED', ['rule00001']]);
    });

    it('two things share a place only when one is wholly in the other and was to be', () => {
        // Too tall for the box: it stands beside it, and never through its lid.
        const tall = layout({ pieces: [piece('chest0001', [2, 1, 2]), piece('pole00001', [0.5, 2, 0.5])], rules: [rule('rule00001', 'INSIDE', 'pole00001', 'chest0001', null, false)] }, [3, 3, 4]);
        for (let seed = 1; seed <= 20; seed++) {
            const got = solveLayout({ ...tall, seed });
            expect([seed, got.state, got.unmet, disagreements(tall, got)]).toEqual([seed, 'SOLVED', ['rule00001'], []]);
        }
        // A coin in a purse in a chest is in the chest, though no rule says that of the coin.
        const nested = layout({ pieces: [piece('coin00001', [0.25, 0.25, 0.25]), piece('purse0001', [0.75, 0.75, 0.75]), piece('chest0001', [2, 1, 2])], rules: [rule('rule00001', 'INSIDE', 'coin00001', 'purse0001'), rule('rule00002', 'INSIDE', 'purse0001', 'chest0001')] });
        const got = solveLayout(nested);
        expect([got.state, got.unmet, disagreements(nested, got)]).toEqual(['SOLVED', [], []]);
    });

    it('nothing hangs in the air beside what it was to stand on', () => {
        // The drum's round top is taken but for the corners of the square round it, where there is no top.
        const bars = [1.7, -1.7].flatMap((v, i) => [piece(`bar${i}00001`, [3, 1, 0.5], { pin: placed(0, 1, v) }), piece(`rod${i}00001`, [0.5, 1, 3], { pin: placed(v, 1, 0) })]);
        const l = layout({ pieces: [piece('drum00001', [4, 1, 4], { what: { shape: 'CYLINDER' }, pin: placed(0, 0, 0) }), piece('lid000001', [2.9, 1, 2.9], { pin: placed(0, 1, 0) }), ...bars, piece('cup000001', [0.25, 0.25, 0.25])], rules: [rule('rule00001', 'ON_TOP_OF', 'cup000001', 'drum00001')] });
        const got = solveLayout(l);
        expect([at(got, 'cup000001')!.position[1], got.unmet, disagreements(l, got)]).toEqual([0, ['rule00001'], []]);
    });

    it('with nothing in it there is nothing to say: not solved, and never "solved"', () => {
        expect(solveLayout({ pieces: [], markers: [marker('start0001', 'PLAYER_START')], rules: [], seed: 1 })).toMatchObject({ state: 'NOT_SOLVED', unmet: [], steps: 0, markers: [{ solved: null }] });
    });

    it('when the steps run out, a rule nobody got to is unmet, never met', () => {
        const l = randomLayout(24);
        for (const max of [0, 10, 1_000, 20_000]) {
            const got = solveLayout(l, max);
            expect(got.steps).toBeLessThanOrEqual(max);
            const slow = new SlowChecker({ ...l, ...got });
            for (const r of l.rules) if (!got.unmet.includes(r.id)) expect([max, r.id, slow.verdict(r)]).not.toEqual([max, r.id, 'BROKEN']);
        }
        expect(solveLayout(l, 0).unmet).toEqual(l.rules.map((r) => r.id));
    });
});

it('a layout past a bound is refused before the first step', () => {
    const l = layout({ pieces: [piece('jar000001', [1, 1, 1]), piece('jar000002', [1, 1, 1])] });
    const rules = Array.from({ length: LAYOUT_RULES_MAX + 1 }, (_, i) => rule(`rule${String(i).padStart(5, '0')}`, 'NEAR', 'jar000001', 'jar000002', 1));
    const refusal = (part: LayoutPart): unknown => {
        try {
            return solveLayout(part);
        } catch (e) {
            return e instanceof LayoutRefusedError ? e.problems : e;
        }
    };
    expect(refusal({ ...l, rules })).toEqual([{ code: 'TOO_MANY_RULES', id: null }]);
    expect(refusal({ ...l, pieces: l.pieces.slice(1) })).toEqual([{ code: 'FLOOR_MISSING', id: null }]);
});

describe('a large level stays within its steps', () => {
    const id = (prefix: string, n: number): string => `${prefix}${String(n).padStart(6, '0')}`;
    const boxes = (n: number) => Array.from({ length: n }, (_, i) => piece(id('box', i), [1, 1, 1]));

    it('a thousand things that each stand by the last', () => {
        const got = solveLayout(layout({ pieces: boxes(1_000), rules: Array.from({ length: 999 }, (_, i) => rule(id('rul', i), 'NEAR', id('box', i), id('box', i + 1), 1)) }, [60, 60, 4]));
        expect([got.state, got.steps < SOLVE_STEPS_MAX]).toEqual(['SOLVED', true]);
    });

    it('a tower as high as the room', () => {
        const got = solveLayout(layout({ pieces: boxes(100), rules: Array.from({ length: 99 }, (_, i) => rule(id('rul', i), 'ON_TOP_OF', id('box', i + 1), id('box', i))) }, [8, 8, 100]));
        expect([got.state, Math.max(...got.pieces.map((p) => p.solved!.position[1]!))]).toEqual(['SOLVED', 99]);
    });

    it('a way across the largest room', () => {
        const got = solveLayout(layout({ pieces: boxes(20), markers: [marker('start0001', 'PLAYER_START'), marker('door00001', 'EXIT')], rules: [rule('rule00001', 'REACHABLE_FROM', 'door00001', 'start0001')] }, [200, 200, 4]));
        expect([got.state, got.steps < SOLVE_STEPS_MAX]).toEqual(['SOLVED', true]);
    });

    it('more rules than can be asked: everything still stands somewhere', () => {
        const l = layout({ pieces: boxes(300), markers: Array.from({ length: 100 }, (_, i) => marker(id('mrk', i), 'VIEWPOINT')), rules: Array.from({ length: 4_000 }, (_, i) => rule(id('rul', i), 'IN_VIEW_OF', id('box', i % 300), id('mrk', (i * 7) % 100))) }, [40, 40, 4]);
        const got = solveLayout(l);
        expect([got.state, [...got.pieces, ...got.markers].filter((t) => !placeOf(t)).length, got.steps <= SOLVE_STEPS_MAX]).toEqual(['PARTLY_SOLVED', 0, true]);
    });

    it('at every bound at once (14.H, item 10): as many pieces, markers and rules as a layout may hold, in the largest room', () => {
        const markers = Array.from({ length: LAYOUT_MARKERS_MAX }, (_, i) => marker(id('mrk', i), i === 0 ? 'PLAYER_START' : 'VIEWPOINT'));
        const rules = Array.from({ length: LAYOUT_RULES_MAX }, (_, i) =>
            i % 2 === 0 ? rule(id('rul', i), 'NEAR', id('box', i % 1_900), id('box', (i + 1) % 1_900), 2) : rule(id('rul', i), 'IN_VIEW_OF', id('box', i % 1_900), id('mrk', i % LAYOUT_MARKERS_MAX)),
        );
        const room = layout({}, [200, 200, 4]).pieces.length;
        const n = LAYOUT_PIECES_MAX - room;
        const got = solveLayout(layout({ pieces: boxes(n), markers, rules }, [200, 200, 4]));
        // The work is counted, never timed: it ends within its steps, and whatever has no place, or holds no rule, is named.
        expect(got.steps).toBeLessThanOrEqual(SOLVE_STEPS_MAX);
        expect(['SOLVED', 'PARTLY_SOLVED']).toContain(got.state);
        // every thing is answered for: it stands somewhere, or its place is null and it is named so
        expect(got.pieces.length + got.markers.length).toBe(LAYOUT_PIECES_MAX + LAYOUT_MARKERS_MAX);
        // in a room this large every thing finds a place; what the steps did not reach is unmet, never met
        expect([...got.pieces, ...got.markers].filter((t) => !placeOf(t))).toEqual([]);
        expect(got.unmet.length).toBeLessThanOrEqual(LAYOUT_RULES_MAX);
        if (got.state === 'PARTLY_SOLVED') expect(got.unmet.length).toBeGreaterThan(0);
    });
});

describe('walking', () => {
    /** A wall across the room with a way through it, or over it. */
    const divided = (over: Partial<LayoutPart>): LayoutPart =>
        layout({
            ...over,
            markers: [marker('start0001', 'PLAYER_START', { pin: placed(0, 0, -4) }), marker('door00001', 'EXIT', { pin: placed(0, 0, 4) })],
            rules: [rule('rule00001', 'REACHABLE_FROM', 'door00001', 'start0001')],
        });
    const reached = (l: LayoutPart): boolean => solveLayout(l).unmet.length === 0;
    const wall = (id: string, from: number, to: number, height = 3) => piece(id, [to - from, height, 0.5], { pin: placed((from + to) / 2, 0, 0) });

    it.each<[string, boolean, LayoutPart['pieces']]>([
        ['nothing in between', true, []],
        ['a wall from side to side', false, [wall('wall00001', -5, 5)]],
        ['a gap as wide as a body', true, [wall('wall00001', -5, 0), wall('wall00002', 0.5, 5)]],
        ['a gap narrower than a body', false, [wall('wall00001', -5, 0), wall('wall00002', 0.4, 5)]],
        ['a step one can take', true, [wall('wall00001', -5, 5, 0.4)]],
        ['a step one cannot', false, [wall('wall00001', -5, 5, 0.6)]],
        ['a lintel one walks under', true, [piece('beam00001', [10, 1, 0.5], { pin: placed(0, 1.8, 0) })]],
        ['a lintel one does not', false, [piece('beam00001', [10, 1, 0.5], { pin: placed(0, 1.5, 0) })]],
        ['stairs up to a wall and down again', true, [wall('wall00001', -5, 5, 1), piece('stair0001', [2, 1, 1], { what: { shape: 'STAIRS' }, pin: placed(0, 0, -0.75, 180) }), piece('stair0002', [2, 1, 1], { what: { shape: 'RAMP' }, pin: placed(0, 0, 0.75) })]],
        ['stairs too steep to walk', false, [wall('wall00001', -5, 5, 1), piece('stair0001', [2, 1, 0.9], { what: { shape: 'STAIRS' }, pin: placed(0, 0, -0.7, 180) }), piece('stair0002', [2, 1, 0.9], { what: { shape: 'RAMP' }, pin: placed(0, 0, 0.7) })]],
        ['stairs the wrong way round', false, [wall('wall00001', -5, 5, 1), piece('stair0001', [2, 1, 1], { what: { shape: 'STAIRS' }, pin: placed(0, 0, -0.75) }), piece('stair0002', [2, 1, 1], { what: { shape: 'RAMP' }, pin: placed(0, 0, 0.75, 180) })]],
    ])('%s: %s', (_what, expected, pieces) => {
        const l = divided({ pieces });
        expect(reached(l)).toBe(expected);
        expect(disagreements(l, solveLayout(l))).toEqual([]);
    });
});

describe('the second checker itself', () => {
    it('finds what is wrong when something is', () => {
        const l = layout({ pieces: [piece('jar000001', [1, 1, 1]), piece('jar000002', [1, 1, 1])], rules: [rule('rule00001', 'FAR_FROM', 'jar000001', 'jar000002', 2)] });
        const wrong = (one: ReturnType<typeof placed>, two: ReturnType<typeof placed>) => {
            const got = solveLayout(l);
            const put = { ...got, pieces: got.pieces.map((p) => (p.id === 'jar000001' ? { ...p, solved: one } : p.id === 'jar000002' ? { ...p, solved: two } : p)) };
            return disagreements(l, put).length;
        };
        expect(disagreements(l, solveLayout(l))).toEqual([]);
        // In the air, over nothing.
        expect(wrong(placed(0, 1, 0), placed(4, 0, 4))).toBeGreaterThan(0);
        // In each other, by a corner; out of the room; and a rule said to hold that does not.
        expect([wrong(placed(0, 0, 0), placed(0.9, 0, 0.9)), wrong(placed(4.8, 0, 0), placed(-4, 0, 0)), wrong(placed(0, 0, 0), placed(2, 0, 0))].every((n) => n > 0)).toBe(true);
    });
});
