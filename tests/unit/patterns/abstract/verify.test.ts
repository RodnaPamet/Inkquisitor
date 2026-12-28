/**
 * Verifying screened candidates over the whole work (Phase 8.1, ABSTRACT): each WORK_* answer, the D64 trap (a TELLING
 * order where only STORY holds), the cross-assignment of two steps of one move (CITED_NOT_A_WITNESS: fails if the
 * per-step citation relation were replaced by the union of the citations), the generality floor (ONE_INSTANCE,
 * ONE_UNIT, and the further-witness rescue), the catalogue's floor, both drivers agreeing, the engine budget, and the
 * Inferno fixture's descent with a guide.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildAbstractLines, type AbstractLines } from '@/lib/patterns/abstract/lines';
import { catalogueGeneralityFloor, holdsAndIsGeneral, verifyCandidates, verifyCandidatesSync, type Verifiable } from '@/lib/patterns/abstract/verify';
import { caseWindow, caseWorkInput, patternAbstractCases, patternDefOf } from '@/lib/patterns/abstract/evals/eval-set';
import { passagePlaces, patternRule, WORK_RELATIONS, workInput, type PatternDef, type WorkDissection } from '@/lib/patterns/input-shape';
import type { Passage } from '@/lib/patterns/vocabulary';
import type { EvaluationInput } from '@/lib/tensor-logic';

// ─── A small own work ───────────────────────────────────────────────────────────────────────────────────────────────

type Occ = [key: string, move: string, unit: string, offset: number, args: Record<string, string>];

function ownWork(units: string[], occurrences: Occ[], extra: Partial<WorkDissection> = {}): { d: WorkDissection; work: EvaluationInput; lines: AbstractLines } {
    const entities = [...new Set(occurrences.flatMap((o) => Object.values(o[4])))].map((key) => ({ key, kind: 'CHARACTER' }));
    const d: WorkDissection = {
        work: { own: true },
        workUnits: units,
        units: units.map((key) => ({ key, state: 'READ' })),
        entities,
        occurrences: occurrences.map(([key, move, unit, offset, args]) => ({ key, move, at: { unit, offset }, args })),
        ties: [],
        frames: [],
        storyOrder: [],
        ...extra,
    };
    const w = workInput(d);
    if (!w.ok) throw new Error(JSON.stringify(w.problems));
    const l = buildAbstractLines({ dissection: d, figureNames: [] });
    if (!l.ok) throw new Error(`${l.reason} ${l.problems.join(', ')}`);
    return { d, work: w.input, lines: l.lines };
}

/** A candidate as verification reads it: the rule, the core (here the rule itself) and each step's cited keys. */
function candidate(def: PatternDef, citations: Record<string, string[]>): Verifiable {
    const r = patternRule(def, 'MATCH');
    if (!r.ok) throw new Error(JSON.stringify(r.problems));
    return { name: def.name, rule: r.rule, coreRule: r.rule, citations: new Map(Object.entries(citations)) };
}

const TEST_THEN_KNOW: PatternDef = {
    name: 'TestThenKnow',
    roles: ['tester', 'tested'],
    steps: [
        { key: 'trial', move: 'TEST', slots: { tester: 'tester', tested: 'tested' } },
        { key: 'sign', move: 'RECOGNISE_BY_A_SIGN', slots: { recogniser: 'tester', recognised: 'tested' } },
    ],
    constraints: [{ kind: 'BEFORE', a: 'trial', b: 'sign', order: 'TELLING' }],
};

const TWO_UNITS = ownWork(
    ['u1', 'u2'],
    [
        ['o.1', 'TEST', 'u1', 10, { tester: 'a', tested: 'b' }],
        ['o.2', 'RECOGNISE_BY_A_SIGN', 'u1', 20, { recogniser: 'a', recognised: 'b' }],
        ['o.3', 'TEST', 'u2', 10, { tester: 'c', tested: 'd' }],
        ['o.4', 'RECOGNISE_BY_A_SIGN', 'u2', 20, { recogniser: 'c', recognised: 'd' }],
    ],
);
const ALL = { trial: ['o.1', 'o.3'], sign: ['o.2', 'o.4'] };

describe('a candidate the work holds', () => {
    it('is kept with its instances and home units', () => {
        const v = verifyCandidatesSync([candidate(TEST_THEN_KNOW, ALL)], TWO_UNITS.work, TWO_UNITS.lines);
        expect(v.refused).toEqual([]);
        expect(v.kept).toHaveLength(1);
        expect(v.kept[0]).toMatchObject({ instances: 2, instancesAtLeast: false, homeUnits: ['u1', 'u2'] });
        expect(v.engineWork).toBeGreaterThan(0);
    });

    it('the yielding driver gives the same answer', async () => {
        const cands = [candidate(TEST_THEN_KNOW, ALL), candidate({ ...TEST_THEN_KNOW, name: 'Reversed', constraints: [{ kind: 'BEFORE', a: 'sign', b: 'trial', order: 'TELLING' }] }, ALL)];
        const sync = verifyCandidatesSync(cands, TWO_UNITS.work, TWO_UNITS.lines);
        const yielding = await verifyCandidates(cands, TWO_UNITS.work, TWO_UNITS.lines);
        expect({ ...yielding, engineWork: 0 }).toEqual({ ...sync, engineWork: 0 });
    });

    it('batches past sixteen candidates share no head between programs', () => {
        const cands = Array.from({ length: 20 }, (_, i) => candidate({ ...TEST_THEN_KNOW, name: `T${i}` }, ALL));
        const v = verifyCandidatesSync(cands, TWO_UNITS.work, TWO_UNITS.lines);
        expect(v.kept.map((k) => k.name)).toEqual(cands.map((c) => c.name));
    });
});

describe('NOT_SATISFIED_BY_ITS_WORK', () => {
    it('WORK_NOT_FOUND: an order no instance has, every unit read', () => {
        const reversed = candidate({ ...TEST_THEN_KNOW, name: 'Reversed', constraints: [{ kind: 'BEFORE', a: 'sign', b: 'trial', order: 'TELLING' }] }, ALL);
        expect(verifyCandidatesSync([reversed], TWO_UNITS.work, TWO_UNITS.lines).refused).toEqual([{ name: 'Reversed', code: 'NOT_SATISFIED_BY_ITS_WORK', detail: 'WORK_NOT_FOUND' }]);
    });

    it('WORK_UNKNOWN: the same where a unit was not read', () => {
        const cut = ownWork(
            ['u1', 'u2', 'u3'],
            [
                ['o.1', 'TEST', 'u1', 10, { tester: 'a', tested: 'b' }],
                ['o.2', 'RECOGNISE_BY_A_SIGN', 'u1', 20, { recogniser: 'a', recognised: 'b' }],
            ],
            { units: [{ key: 'u1', state: 'READ' }, { key: 'u2', state: 'READ' }, { key: 'u3', state: 'REFUSED' }] },
        );
        const reversed = candidate({ ...TEST_THEN_KNOW, name: 'Reversed', constraints: [{ kind: 'BEFORE', a: 'sign', b: 'trial', order: 'TELLING' }] }, { trial: ['o.1'], sign: ['o.2'] });
        expect(verifyCandidatesSync([reversed], cut.work, cut.lines).refused).toEqual([{ name: 'Reversed', code: 'NOT_SATISFIED_BY_ITS_WORK', detail: 'WORK_UNKNOWN' }]);
    });

    it('CITED_NOT_A_WITNESS: two steps of one move with their citations swapped', () => {
        // Each step cites an occurrence of its own move, so screening passes it, and the UNION of the citations holds a
        // witness; but no witness has each step played by one of ITS OWN cited occurrences.
        const swap = ownWork(
            ['u1', 'u2'],
            [
                ['o.1', 'TEST', 'u1', 10, { tester: 'a', tested: 'b' }],
                ['o.2', 'TEST', 'u1', 20, { tester: 'b', tested: 'a' }],
                ['o.3', 'TEST', 'u2', 10, { tester: 'c', tested: 'd' }],
                ['o.4', 'TEST', 'u2', 20, { tester: 'd', tested: 'c' }],
            ],
        );
        const mutual: PatternDef = {
            name: 'Mutual',
            roles: ['first', 'second'],
            steps: [
                { key: 'one', move: 'TEST', slots: { tester: 'first', tested: 'second' } },
                { key: 'two', move: 'TEST', slots: { tester: 'second', tested: 'first' } },
            ],
            constraints: [{ kind: 'BEFORE', a: 'one', b: 'two', order: 'TELLING' }],
        };
        expect(verifyCandidatesSync([candidate(mutual, { one: ['o.1', 'o.3'], two: ['o.2', 'o.4'] })], swap.work, swap.lines).kept).toHaveLength(1);
        expect(verifyCandidatesSync([candidate(mutual, { one: ['o.2', 'o.4'], two: ['o.1', 'o.3'] })], swap.work, swap.lines).refused).toEqual([{ name: 'Mutual', code: 'NOT_SATISFIED_BY_ITS_WORK', detail: 'CITED_NOT_A_WITNESS' }]);
    });

    it('CITED_NOT_A_WITNESS: a citation of one instance only is still a witness', () => {
        expect(verifyCandidatesSync([candidate(TEST_THEN_KNOW, { trial: ['o.3'], sign: ['o.4'] })], TWO_UNITS.work, TWO_UNITS.lines).kept).toHaveLength(1);
        expect(verifyCandidatesSync([candidate(TEST_THEN_KNOW, { trial: ['o.3'], sign: ['o.2'] })], TWO_UNITS.work, TWO_UNITS.lines).refused[0].detail).toBe('CITED_NOT_A_WITNESS');
    });
});

describe('the D64 trap: an order of the wrong scale', () => {
    const c = patternAbstractCases.find((x) => x.id === 'pa-08')!;
    const { lines } = caseWindow(c);
    const work = caseWorkInput(c);
    const story = patternDefOf(c.seeded[0], 'Story');

    it('the STORY order holds and passes the floor', () => {
        expect(holdsAndIsGeneral(story, work, lines)).toEqual({ ok: true, instances: 2 });
    });

    it('the same pattern in TELLING order is refused: it holds in one unit alone', () => {
        const telling: PatternDef = { ...story, name: 'Telling', constraints: [{ kind: 'BEFORE', a: 'prophecy', b: 'setting_out', order: 'TELLING' }] };
        expect(holdsAndIsGeneral(telling, work, lines)).toEqual({ ok: false, detail: 'ONE_INSTANCE' });
    });
});

describe('the generality floor', () => {
    it('ONE_INSTANCE: one cast in every unit', () => {
        const same = ownWork(
            ['u1', 'u2'],
            [
                ['o.1', 'TEST', 'u1', 10, { tester: 'a', tested: 'b' }],
                ['o.2', 'RECOGNISE_BY_A_SIGN', 'u1', 20, { recogniser: 'a', recognised: 'b' }],
                ['o.3', 'TEST', 'u2', 10, { tester: 'a', tested: 'b' }],
                ['o.4', 'RECOGNISE_BY_A_SIGN', 'u2', 20, { recogniser: 'a', recognised: 'b' }],
            ],
        );
        expect(verifyCandidatesSync([candidate(TEST_THEN_KNOW, ALL)], same.work, same.lines).refused).toEqual([{ name: 'TestThenKnow', code: 'TOO_SPECIFIC', detail: 'ONE_INSTANCE' }]);
    });

    it('ONE_UNIT: two casts, every instance begun in one unit', () => {
        const one = ownWork(
            ['u1', 'u2'],
            [
                ['o.1', 'TEST', 'u1', 10, { tester: 'a', tested: 'b' }],
                ['o.2', 'RECOGNISE_BY_A_SIGN', 'u1', 20, { recogniser: 'a', recognised: 'b' }],
                ['o.3', 'TEST', 'u1', 30, { tester: 'c', tested: 'd' }],
                ['o.4', 'RECOGNISE_BY_A_SIGN', 'u1', 40, { recogniser: 'c', recognised: 'd' }],
                ['o.5', 'DEPART', 'u2', 10, { traveller: 'a' }],
            ],
        );
        expect(verifyCandidatesSync([candidate(TEST_THEN_KNOW, ALL)], one.work, one.lines).refused).toEqual([{ name: 'TestThenKnow', code: 'TOO_SPECIFIC', detail: 'ONE_UNIT' }]);
    });

    it('further witnesses rescue a pattern whose least witnesses all begin in one unit', () => {
        // Each tuple's least witness begins in u1; the tuple (a, b) has another witness that begins in u2.
        const rescued = ownWork(
            ['u1', 'u2'],
            [
                ['o.1', 'TEST', 'u1', 10, { tester: 'a', tested: 'b' }],
                ['o.2', 'RECOGNISE_BY_A_SIGN', 'u1', 20, { recogniser: 'a', recognised: 'b' }],
                ['o.3', 'TEST', 'u1', 30, { tester: 'c', tested: 'd' }],
                ['o.4', 'RECOGNISE_BY_A_SIGN', 'u1', 40, { recogniser: 'c', recognised: 'd' }],
                ['o.5', 'TEST', 'u2', 10, { tester: 'a', tested: 'b' }],
                ['o.6', 'RECOGNISE_BY_A_SIGN', 'u2', 20, { recogniser: 'a', recognised: 'b' }],
            ],
        );
        const v = verifyCandidatesSync([candidate(TEST_THEN_KNOW, { trial: ['o.1', 'o.3', 'o.5'], sign: ['o.2', 'o.4', 'o.6'] })], rescued.work, rescued.lines);
        expect(v.refused).toEqual([]);
        expect(v.kept[0]).toMatchObject({ instances: 2, homeUnits: ['u1', 'u2'] });
    });
});

describe('what a kept candidate reports', () => {
    it('further witnesses are read past the second tuple: a rescue the third tuple alone gives', () => {
        // Three casts, every least witness in u1; only the third cast (e, f) has another instance, begun in u2.
        const third = ownWork(
            ['u1', 'u2'],
            [
                ['o.1', 'TEST', 'u1', 10, { tester: 'a', tested: 'b' }],
                ['o.2', 'RECOGNISE_BY_A_SIGN', 'u1', 20, { recogniser: 'a', recognised: 'b' }],
                ['o.3', 'TEST', 'u1', 30, { tester: 'c', tested: 'd' }],
                ['o.4', 'RECOGNISE_BY_A_SIGN', 'u1', 40, { recogniser: 'c', recognised: 'd' }],
                ['o.5', 'TEST', 'u1', 50, { tester: 'e', tested: 'f' }],
                ['o.6', 'RECOGNISE_BY_A_SIGN', 'u1', 60, { recogniser: 'e', recognised: 'f' }],
                ['o.7', 'TEST', 'u2', 10, { tester: 'e', tested: 'f' }],
                ['o.8', 'RECOGNISE_BY_A_SIGN', 'u2', 20, { recogniser: 'e', recognised: 'f' }],
            ],
        );
        const cite = { trial: ['o.1', 'o.3', 'o.5', 'o.7'], sign: ['o.2', 'o.4', 'o.6', 'o.8'] };
        const v = verifyCandidatesSync([candidate(TEST_THEN_KNOW, cite)], third.work, third.lines);
        expect(v.refused).toEqual([]);
        expect(v.kept[0]).toMatchObject({ instances: 3, homeUnits: ['u1', 'u2'] });
    });

    it('home units are listed in the work’s unit order, whatever order the instances were found in', () => {
        // The first cast (a, b) is told in u2 only, the second (c, d) in u1 only.
        const crossed = ownWork(
            ['u1', 'u2'],
            [
                ['o.1', 'TEST', 'u2', 10, { tester: 'a', tested: 'b' }],
                ['o.2', 'RECOGNISE_BY_A_SIGN', 'u2', 20, { recogniser: 'a', recognised: 'b' }],
                ['o.3', 'TEST', 'u1', 10, { tester: 'c', tested: 'd' }],
                ['o.4', 'RECOGNISE_BY_A_SIGN', 'u1', 20, { recogniser: 'c', recognised: 'd' }],
            ],
        );
        const v = verifyCandidatesSync([candidate(TEST_THEN_KNOW, ALL)], crossed.work, crossed.lines);
        expect(v.kept[0]).toMatchObject({ instances: 2, homeUnits: ['u1', 'u2'] });
    });

    it('the instance count is a lower bound where a unit was not read, or the occurrences were read in part', () => {
        expect(verifyCandidatesSync([candidate(TEST_THEN_KNOW, ALL)], TWO_UNITS.work, TWO_UNITS.lines).kept[0]).toMatchObject({ instances: 2, instancesAtLeast: false });
        const unread = ownWork(
            ['u1', 'u2', 'u3'],
            [
                ['o.1', 'TEST', 'u1', 10, { tester: 'a', tested: 'b' }],
                ['o.2', 'RECOGNISE_BY_A_SIGN', 'u1', 20, { recogniser: 'a', recognised: 'b' }],
                ['o.3', 'TEST', 'u2', 10, { tester: 'c', tested: 'd' }],
                ['o.4', 'RECOGNISE_BY_A_SIGN', 'u2', 20, { recogniser: 'c', recognised: 'd' }],
            ],
            { units: [{ key: 'u1', state: 'READ' }, { key: 'u2', state: 'READ' }, { key: 'u3', state: 'CUT' }] },
        );
        expect(verifyCandidatesSync([candidate(TEST_THEN_KNOW, ALL)], unread.work, unread.lines).kept[0]).toMatchObject({ instances: 2, instancesAtLeast: true });
        const occ = WORK_RELATIONS.OCC;
        const cut: EvaluationInput = { ...TWO_UNITS.work, relations: { ...TWO_UNITS.work.relations, [occ]: { ...TWO_UNITS.work.relations[occ], truncated: true } } };
        expect(verifyCandidatesSync([candidate(TEST_THEN_KNOW, ALL)], cut, TWO_UNITS.lines).kept[0]).toMatchObject({ instances: 2, instancesAtLeast: true });
    });
});

describe('the engine budget', () => {
    it('a spent budget keeps nothing and says so', () => {
        const v = verifyCandidatesSync([candidate(TEST_THEN_KNOW, ALL)], TWO_UNITS.work, TWO_UNITS.lines, { engineBudget: { remaining: 1 } });
        expect(v).toMatchObject({ kept: [], refused: [], exhausted: true });
    });

    it('a budget with room is charged the work done', () => {
        const budget = { remaining: 1_000_000 };
        const v = verifyCandidatesSync([candidate(TEST_THEN_KNOW, ALL)], TWO_UNITS.work, TWO_UNITS.lines, { engineBudget: budget });
        expect(v.exhausted).toBe(false);
        expect(1_000_000 - budget.remaining).toBe(v.engineWork);
    });
});

// ─── The Inferno fixture ────────────────────────────────────────────────────────────────────────────────────────────

interface FixturePassage {
    readonly passage: Passage;
}
const raw = JSON.parse(readFileSync(join(__dirname, '../../../fixtures/patterns/inferno.json'), 'utf8')) as {
    work: WorkDissection['work'];
    workUnits: string[];
    units: { key: string; state: string }[];
    entities: { key: string; kind: string }[];
    occurrences: ({ key: string; move: string; args: Record<string, string> } & FixturePassage)[];
    ties: { key: string; tie: string; a: string; b: string; at?: string }[];
    frames: { key: string; teller: string; listeners: string[]; opens: Passage; closes: Passage }[];
    storyOrder: { before: string; after: string }[];
};
const place = (p: Passage, which: 'opens' | 'closes') => {
    const r = passagePlaces(p, 'passage');
    if (!r.ok) throw new Error(JSON.stringify(r.problems));
    return r[which];
};
const INFERNO: WorkDissection = {
    work: raw.work,
    workUnits: raw.workUnits,
    units: raw.units,
    entities: raw.entities,
    occurrences: raw.occurrences.map((o) => ({ key: o.key, move: o.move, at: place(o.passage, 'opens'), args: o.args })),
    ties: raw.ties.map((t) => ({ key: t.key, tie: t.tie, a: t.a, b: t.b, ...(t.at !== undefined ? { at: t.at } : {}) })),
    frames: raw.frames.map((f) => ({ key: f.key, teller: f.teller, listeners: f.listeners, opens: place(f.opens, 'opens'), closes: place(f.closes, 'closes') })),
    storyOrder: raw.storyOrder,
};

const DESCENT_WITH_A_GUIDE: PatternDef = {
    name: 'DescentWithAGuide',
    roles: ['traveller', 'guide', 'realm'],
    steps: [
        { key: 'offer', move: 'GUIDE', slots: { guide: 'guide', ward: 'traveller' } },
        { key: 'descent', move: 'GO_DOWN_AMONG_THE_DEAD', slots: { traveller: 'traveller', realm: 'realm', guide: 'guide' } },
    ],
    constraints: [
        { kind: 'BEFORE', a: 'offer', b: 'descent', order: 'TELLING' },
        { kind: 'DISTINCT', a: 'traveller', b: 'guide' },
    ],
};

describe('the Inferno fixture', () => {
    const w = workInput(INFERNO);
    const l = buildAbstractLines({ dissection: INFERNO, figureNames: [] });

    it('the descent with a guide is satisfied and cited, and held to the floor: one instance in the fixture', () => {
        if (!w.ok || !l.ok) throw new Error('the fixture does not build');
        const cite = { offer: ['inf.1.112.guide'], descent: ['inf.4.13.descend'] };
        const v = verifyCandidatesSync([candidate(DESCENT_WITH_A_GUIDE, cite)], w.input, l.lines);
        // Satisfied and its citations a witness (neither NOT_SATISFIED refusal), refused only by the floor.
        expect(v.refused).toEqual([{ name: 'DescentWithAGuide', code: 'TOO_SPECIFIC', detail: 'ONE_INSTANCE' }]);
        const wrong = verifyCandidatesSync([candidate(DESCENT_WITH_A_GUIDE, { offer: ['inf.1.112.guide'], descent: ['inf.2.139.depart'] })], w.input, l.lines);
        expect(wrong.refused[0].detail).toBe('CITED_NOT_A_WITNESS');
    });

    it('the catalogue’s floor asks both works', () => {
        expect(catalogueGeneralityFloor(DESCENT_WITH_A_GUIDE, [INFERNO, INFERNO])).toEqual({ ok: true });
        const noGuide: WorkDissection = { ...INFERNO, occurrences: INFERNO.occurrences.filter((o) => o.move !== 'GUIDE') };
        expect(catalogueGeneralityFloor(DESCENT_WITH_A_GUIDE, [INFERNO, noGuide])).toEqual({ ok: false, detail: 'NOT_IN_BOTH_WORKS' });
        expect(catalogueGeneralityFloor({ ...DESCENT_WITH_A_GUIDE, roles: [] }, [INFERNO, INFERNO])).toEqual({ ok: false, detail: 'NOT_IN_BOTH_WORKS' });
    });
});
