/** What a layout may be, what an author does to one, what is different between two, and whether a tool may build it (14.3). */
import { buildRefusal, layoutProblems, LAYOUT_PROBLEMS, unmetMusts, unplacedIn, type LayoutProblemCode } from '@/lib/game/layout/check';
import { layoutDiff, sameLayout } from '@/lib/game/layout/diff';
import { decideProposedPin, tidied, withModelBeside, withoutThing } from '@/lib/game/layout/edit';
import { LAYOUT_MARKERS_MAX, LAYOUT_PIECES_MAX, LAYOUT_RULES_MAX } from '@/lib/game/layout/limits';
import { type LayoutPart, type LayoutPiece } from '@/lib/game/layout/schema';
import { solveLayout } from '@/lib/game/layout/solve';
import { marker, piece, placed, randomLayout, roomId, roomPieces, rule } from '../../../helpers/random-layouts';

const jar = piece('jar000001', [1, 1, 1]);
const lamp = piece('lamp00001', [1, 1, 1], { what: { shape: 'RAMP' } });
const goal = marker('goal00001', 'OBJECTIVE');
const base: LayoutPart = { pieces: [...roomPieces(10, 10, 4), jar, lamp], markers: [goal, marker('ring00001', 'TRIGGER', { radius: 2 })], rules: [], seed: 1 };
const codes = (over: Partial<LayoutPart>): string[] => layoutProblems({ ...base, ...over }).map((p) => `${p.code} ${p.id}`);
const also = (...more: LayoutPiece[]) => ({ pieces: [...base.pieces, ...more] });
const ruled = (...r: Parameters<typeof rule>) => ({ rules: [rule(...r)] });
const turnedBy = (rotation: number[]) => ({ position: [0, 0, 0], rotation, scale: [1, 1, 1] });

const CASES: Array<[LayoutProblemCode, Partial<LayoutPart>, string | null]> = [
    ['TOO_MANY_PIECES', { pieces: Array.from({ length: LAYOUT_PIECES_MAX + 1 }, () => jar) }, null],
    ['TOO_MANY_MARKERS', { markers: Array.from({ length: LAYOUT_MARKERS_MAX + 1 }, () => goal) }, null],
    ['TOO_MANY_RULES', { rules: Array.from({ length: LAYOUT_RULES_MAX + 1 }, () => rule('rule00001', 'NEAR', 'jar000001', 'goal00001', 1)) }, null],
    ['ID_TWICE', { markers: [marker('jar000001', 'SOUND')] }, 'jar000001'],
    ['ID_TWICE', also(piece(roomId('north', 7), [1, 2, 1])), null],
    ['FLOOR_MISSING', { pieces: [jar] }, null],
    ['FLOOR_TURNED', { pieces: base.pieces.map((p) => (p.id === roomId('floor') ? { ...p, pin: placed(0, 0, 0, 30) } : p)) }, roomId('floor')],
    ['FLOOR_TURNED', { pieces: base.pieces.map((p) => (p.id === roomId('floor') ? { ...p, pin: turnedBy([1, 0, 0, 0]) } : p)) }, roomId('floor')],
    ['FLOOR_TURNED', { pieces: base.pieces.map((p) => (p.id === roomId('floor') ? { ...p, pin: placed(0, 0, 0, 90) } : p)) }, roomId('floor')],
    ['FLOOR_TURNED', { pieces: base.pieces.map((p) => (p.id === roomId('floor') ? { ...p, pin: { ...placed(0, 0, 0), scale: [2, 1, 1] } } : p)) }, roomId('floor')],
    ['ROOM_TOO_SMALL', { pieces: roomPieces(0.5, 10, 4) }, roomId('floor')],
    ['ROOM_TOO_LARGE', { pieces: roomPieces(10, 201, 4) }, roomId('floor')],
    ['SIZE_OUT_OF_RANGE', also(piece('thin00001', [0.001, 1, 1])), 'thin00001'],
    ['SIZE_OUT_OF_RANGE', also(piece('vast00001', [1, 1_001, 1])), 'vast00001'],
    ['RADIUS_OUT_OF_RANGE', { markers: [marker('ring00001', 'TRIGGER', { radius: 201 })] }, 'ring00001'],
    ['PIN_INVALID', also(piece('away00001', [1, 1, 1], { pin: placed(10_001, 0, 0) })), 'away00001'],
    ['PIN_INVALID', also(piece('flat00001', [1, 1, 1], { pin: turnedBy([0, 0, 0, 0.9]) })), 'flat00001'],
    ['DOOR_MISSING', { markers: [marker('door00001', 'EXIT', { relationId: null })] }, 'door00001'],
    ['RULE_END_UNKNOWN', ruled('rule00001', 'NEAR', 'jar000001', 'nobody001', 1), 'rule00001'],
    ['RULE_ON_ITSELF', ruled('rule00001', 'NEAR', 'jar000001', 'jar000001', 1), 'rule00001'],
    ['RULE_MOVES_THE_ROOM', ruled('rule00001', 'NEAR', roomId('north'), 'jar000001', 1), 'rule00001'],
    ['RULE_NOT_FOR_THESE', ruled('rule00001', 'ON_TOP_OF', 'jar000001', 'lamp00001'), 'rule00001'],
    ['RULE_NOT_FOR_THESE', ruled('rule00001', 'ON_TOP_OF', 'jar000001', 'goal00001'), 'rule00001'],
    ['RULE_NOT_FOR_THESE', ruled('rule00001', 'INSIDE', 'jar000001', roomId('floor')), 'rule00001'],
    ['RULE_NOT_FOR_THESE', ruled('rule00001', 'INSIDE', 'jar000001', 'goal00001'), 'rule00001'],
    ['RULE_VALUE', ruled('rule00001', 'NEAR', 'jar000001', 'goal00001', null), 'rule00001'],
    ['RULE_VALUE', ruled('rule00001', 'NEAR', 'jar000001', 'goal00001', -1), 'rule00001'],
    ['RULE_VALUE', ruled('rule00001', 'FACING', 'jar000001', 'goal00001', 181), 'rule00001'],
    ['RULE_VALUE', ruled('rule00001', 'IN_VIEW_OF', 'jar000001', 'goal00001', 1), 'rule00001'],
];

it.each(CASES)('%s', (code, over, id) => {
    expect(codes(over)).toContain(`${code} ${id}`);
});

it('every problem has a case, and a layout with none has none', () => {
    expect([...new Set(CASES.map(([code]) => code))].sort()).toEqual([...LAYOUT_PROBLEMS].sort());
    expect(codes(ruled('rule00001', 'INSIDE', 'jar000001', 'ring00001'))).toEqual([]);
    expect(codes({ pieces: base.pieces.map((p) => (p.id === roomId('floor') ? { ...p, pin: placed(3, 1, 3) } : p)) })).toEqual([]);
    // Everything wrong is said at once.
    expect(codes({ pieces: [jar, jar], ...ruled('rule00001', 'NEAR', 'jar000001', 'nobody001', null) })).toEqual(['ID_TWICE jar000001', 'FLOOR_MISSING null', 'RULE_END_UNKNOWN rule00001']);
});

describe('whether a tool may build it', () => {
    const apart = { ...base, rules: [rule('rule00001', 'FAR_FROM', 'jar000001', 'goal00001', 50), rule('rule00002', 'FAR_FROM', 'jar000001', 'goal00001', 60, false)] };
    const file = (part: LayoutPart) => {
        const { pieces, markers, state, unmet } = solveLayout(part);
        return { pieces, markers, rules: part.rules, solver: { version: '1', seed: 1, inputSha256: 'a'.repeat(64), state, unmet } };
    };

    it('not with a must that does not hold, until the author says so', () => {
        const partly = file(apart);
        expect(unmetMusts(partly).map((r) => r.id)).toEqual(['rule00001']);
        expect([buildRefusal(partly, false), buildRefusal(partly, true)]).toEqual(['PARTLY_SOLVED', null]);
    });
    it('with a wish that does not hold, yes', () => {
        expect(buildRefusal(file({ ...apart, rules: [apart.rules[1]!] }), false)).toBeNull();
    });
    it('not with a thing that stands nowhere, until the author says so', () => {
        const crowded = file({ ...base, pieces: [...base.pieces, piece('huge00001', [50, 1, 50])] });
        expect([unplacedIn(crowded), buildRefusal(crowded, false), buildRefusal(crowded, true)]).toEqual([['huge00001'], 'PARTLY_SOLVED', null]);
    });
    it('never one with nothing in it: that is not assessed, whoever says so', () => {
        const empty = file({ pieces: [], markers: [goal], rules: [], seed: 1 });
        expect([buildRefusal(empty, false), buildRefusal(empty, true), unplacedIn(empty)]).toEqual(['NOT_ASSESSED', 'NOT_ASSESSED', []]);
    });
});

describe('what an author does', () => {
    const proposed = { position: [2, 0, 3], rotation: [0, 0, 0, 1], receiptId: 'receipt01' };
    const moved: LayoutPart = { ...base, pieces: base.pieces.map((p) => (p.id === 'jar000001' ? { ...p, pin: placed(0, 0, 0, 0, 2), proposedPin: proposed } : p)), markers: base.markers.map((m) => ({ ...m, proposedPin: proposed })) };

    it('one proposed place is decided and the others stay proposed', () => {
        const yes = decideProposedPin(moved, 'jar000001', 'ACCEPT')!;
        expect(yes.pieces.find((p) => p.id === 'jar000001')).toMatchObject({ pin: { position: [2, 0, 3], rotation: [0, 0, 0, 1], scale: [2, 2, 2] }, proposedPin: null });
        expect(yes.markers.every((m) => m.proposedPin !== null && m.pin === null)).toBe(true);
        const no = decideProposedPin(moved, 'goal00001', 'REJECT')!;
        expect(no.markers.map((m) => [m.id, m.pin, m.proposedPin])).toEqual([['goal00001', null, null], ['ring00001', null, proposed]]);
        expect(decideProposedPin(moved, 'goal00001', 'ACCEPT')!.markers[0]).toMatchObject({ pin: { position: [2, 0, 3], scale: [1, 1, 1] } });
        expect([decideProposedPin(base, 'jar000001', 'ACCEPT'), decideProposedPin(moved, 'nobody001', 'REJECT')]).toEqual([null, null]);
    });

    it('a model is as high as its entry says, and is asked to stand beside its marker', () => {
        let n = 0;
        const next = withModelBeside(base, 'goal00001', { assetId: 'asset0001', heightMetres: 3 }, (b) => b.fill(n++));
        const model = next.pieces.at(-1)!;
        expect([model.what, model.size, next.rules]).toMatchObject([{ assetId: 'asset0001' }, [1.5, 3, 1.5], [{ rule: 'NEXT_TO', a: model.id, b: 'goal00001', must: true }]]);
        expect([layoutProblems(next), solveLayout(next).state]).toEqual([[], 'SOLVED']);
    });

    it('a thing taken out takes the rules about it', () => {
        const next = withoutThing({ ...base, rules: [rule('rule00001', 'NEAR', 'jar000001', 'goal00001', 1), rule('rule00002', 'NEAR', 'lamp00001', 'goal00001', 1)] }, 'jar000001');
        expect([next.pieces.some((p) => p.id === 'jar000001'), next.rules.map((r) => r.id)]).toEqual([false, ['rule00002']]);
    });

    it('figures are kept to a tenth of a millimetre, and once is enough', () => {
        const once = tidied({ ...base, pieces: [piece('jar000001', [1.00004, 0.00001, 1], { pin: placed(1.23456, 0, 0) })], rules: [rule('rule00001', 'NEAR', 'a', 'b', 1.00006)] });
        expect([once.pieces[0]!.size, once.pieces[0]!.pin!.position, once.rules[0]!.value]).toEqual([[1, 0.0001, 1], [1.2346, 0, 0], 1.0001]);
        expect(tidied(once)).toEqual(once);
    });
});

it('a difference is by id: new, gone, another thing, and the same thing elsewhere', () => {
    const before = { ...base, rules: [rule('rule00001', 'NEAR', 'jar000001', 'goal00001', 1)] };
    const after = {
        ...before,
        pieces: [...before.pieces.filter((p) => p.id !== 'lamp00001').map((p) => (p.id === 'jar000001' ? { ...p, pin: placed(1, 0, 1) } : p)), piece('crate0001', [1, 1, 1])],
        markers: before.markers.map((m) => (m.id === 'ring00001' ? { ...m, radius: 3 } : m)),
        rules: [rule('rule00001', 'NEAR', 'jar000001', 'goal00001', 2)],
    };
    expect(layoutDiff(before, after)).toEqual({ added: ['crate0001'], removed: ['lamp00001'], changed: ['ring00001'], moved: ['jar000001'], rules: { added: [], removed: [], changed: ['rule00001'] } });
    expect([sameLayout(before, after), sameLayout(before, JSON.parse(JSON.stringify(before)) as LayoutPart)]).toEqual([false, true]);
    const some = randomLayout(3);
    // Members in another order are the same row.
    expect(sameLayout(some, { ...some, rules: some.rules.map((r) => Object.fromEntries(Object.entries(r).reverse()) as never) })).toBe(true);
});
