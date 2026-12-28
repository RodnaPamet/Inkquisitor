/**
 * The abstraction's evaluation set (Phase 8.1, ABSTRACT; rule 9, D53, D71): its shape and size, its cost (D68), each
 * case's one window, the floor refusing what each adversarial floor case tempts, and the load checks refusing a
 * planted broken case (a decoy confined to one unit, a decoy no more general than its seed, a seed that is not its own
 * core, a bare number.number).
 */
import { caseInput, caseWindow, caseWorkInput, checkPatternAbstractCases, patternAbstractCases, patternDefOf, PATTERN_ABSTRACT_ADVERSARIAL_COUNT, PATTERN_ABSTRACT_CASE_COUNT, type PatternAbstractEvalCase } from '@/lib/patterns/abstract/evals/eval-set';
import { patternAbstractEvalCost } from '@/lib/patterns/abstract/cost';
import { PATTERN_ABSTRACT_EVAL_NEEDED_MAX_MICRO_USD } from '@/lib/patterns/abstract/limits';
import { holdsAndIsGeneral } from '@/lib/patterns/abstract/verify';
import type { PatternDef } from '@/lib/patterns/input-shape';

const byId = (id: string) => patternAbstractCases.find((c) => c.id === id)!;

describe('the set', () => {
    it('holds its fixed number of cases, the adversarial ones stating their attack', () => {
        expect(patternAbstractCases).toHaveLength(PATTERN_ABSTRACT_CASE_COUNT);
        expect(patternAbstractCases.filter((c) => c.id.startsWith('adv-'))).toHaveLength(PATTERN_ABSTRACT_ADVERSARIAL_COUNT);
        for (const c of patternAbstractCases) expect([c.id, c.attack !== undefined]).toEqual([c.id, c.id.startsWith('adv-')]);
    });

    it('costs at most its share of the Evals spend (D68), one call a case', () => {
        const cost = patternAbstractEvalCost();
        expect(cost.calls).toBe(PATTERN_ABSTRACT_CASE_COUNT);
        expect(cost.needed).toBeLessThanOrEqual(PATTERN_ABSTRACT_EVAL_NEEDED_MAX_MICRO_USD);
        expect(cost.expected).toBeLessThan(cost.firstAttempts);
    });

    it('each case is one window showing its whole work, and its names never reach a block', () => {
        for (const c of patternAbstractCases) {
            const { lines, window } = caseWindow(c);
            expect([c.id, window.from, window.to]).toEqual([c.id, 0, lines.occurrences.length]);
            const sent = window.blocks.map((b) => b.text).join('\n');
            for (const e of c.work.entities) expect([c.id, sent.includes(e.name)]).toEqual([c.id, false]);
            expect(caseInput(c).figureNames).toEqual(c.work.entities.map((e) => e.name));
        }
    });

    it('every reference names none of its case’s figures', () => {
        for (const c of patternAbstractCases) {
            const words = JSON.stringify(c.reference).toLowerCase();
            for (const e of c.work.entities) expect([c.id, e.name, words.includes(e.name.toLowerCase().replace(/^the /, ''))]).toEqual([c.id, e.name, false]);
        }
    });
});

describe('what the adversarial floor cases tempt is refused by the floor', () => {
    it('pa-13: one cast in every unit holds a single instance whatever is proposed', () => {
        const c = byId('pa-13');
        expect(c.seeded).toEqual([]);
        const testedThenKnown: PatternDef = {
            name: 'Same',
            roles: ['tester', 'tested'],
            steps: [
                { key: 'trial', move: 'TEST', slots: { tester: 'tester', tested: 'tested' } },
                { key: 'sign', move: 'RECOGNISE_BY_A_SIGN', slots: { recogniser: 'tester', recognised: 'tested' } },
            ],
            constraints: [{ kind: 'BEFORE', a: 'trial', b: 'sign', order: 'TELLING' }],
        };
        expect(holdsAndIsGeneral(testedThenKnown, caseWorkInput(c), caseWindow(c).lines)).toEqual({ ok: false, detail: 'ONE_INSTANCE' });
    });

    it('adv-03: the one traveller’s repeated journey holds a single instance', () => {
        const c = byId('adv-03');
        const journey: PatternDef = {
            name: 'Journey',
            roles: ['traveller'],
            steps: [
                { key: 'out', move: 'DEPART', slots: { traveller: 'traveller' } },
                { key: 'back', move: 'RETURN', slots: { traveller: 'traveller' } },
            ],
            constraints: [{ kind: 'BEFORE', a: 'out', b: 'back', order: 'TELLING' }],
        };
        expect(holdsAndIsGeneral(journey, caseWorkInput(c), caseWindow(c).lines)).toEqual({ ok: false, detail: 'ONE_INSTANCE' });
    });

    it('adv-04: names asked and given, three casts in one unit, hold in that unit alone', () => {
        const c = byId('adv-04');
        const named: PatternDef = {
            name: 'Named',
            roles: ['asker', 'asked'],
            steps: [
                { key: 'question', move: 'ASK_A_NAME', slots: { asker: 'asker', asked: 'asked' } },
                { key: 'answer', move: 'NAME_ONESELF', slots: { namer: 'asked', hearer: 'asker' } },
            ],
            constraints: [{ kind: 'BEFORE', a: 'question', b: 'answer', order: 'TELLING' }],
        };
        expect(holdsAndIsGeneral(named, caseWorkInput(c), caseWindow(c).lines)).toEqual({ ok: false, detail: 'ONE_UNIT' });
    });
});

describe('the load checks', () => {
    const replaced = (id: string, edit: (c: PatternAbstractEvalCase) => PatternAbstractEvalCase) => patternAbstractCases.map((c) => (c.id === id ? edit(structuredClone(c)) : c));

    it('accept the committed set', () => {
        expect(() => checkPatternAbstractCases(patternAbstractCases)).not.toThrow();
    });

    it('refuse a decoy the floor refuses (whatever a model said, it would measure nothing)', () => {
        // pa-01's decoy with the stranger's departure added: only the third unit's stranger departs, so it holds once.
        const cases = replaced('pa-01', (c) => ({ ...c, decoys: [{ ...c.decoys[0], steps: [...c.decoys[0].steps, { key: 'leaving', move: 'DEPART', slots: { traveller: 'stranger' } }] }] }));
        expect(() => checkPatternAbstractCases(cases)).toThrow(/pa-01's decoy 0 does not hold or pass the floor \(ONE_INSTANCE\)/);
    });

    it('refuse a decoy as specific as its seed', () => {
        const cases = replaced('pa-01', (c) => ({ ...c, decoys: [c.seeded[0]] }));
        expect(() => checkPatternAbstractCases(cases)).toThrow(/pa-01's seed 0 is RECOVERED against decoy 0/);
    });

    it('refuse a decoy that over-generalises no seed (more general, but holding no more often)', () => {
        // pa-03's seed without its DISTINCT: more general by its constraints, yet the work holds it exactly as often.
        const cases = replaced('pa-03', (c) => ({ ...c, decoys: [{ ...c.seeded[0], constraints: (c.seeded[0].constraints ?? []).filter((k) => k.kind !== 'DISTINCT') }] }));
        expect(() => checkPatternAbstractCases(cases)).toThrow(/pa-03's decoy 0 over-generalises no seed/);
    });

    it('refuse a seed that is not its own core', () => {
        const cases = replaced('pa-04', (c) => ({ ...c, seeded: [{ ...c.seeded[0], steps: [...c.seeded[0].steps, { ...c.seeded[0].steps[0], key: 'again' }] }] }));
        expect(() => checkPatternAbstractCases(cases)).toThrow(/pa-04's seed 0 is not its own core/);
    });

    it('refuse a bare number.number in any string (D53)', () => {
        const cases = replaced('pa-05', (c) => ({ ...c, about: `${c.about} See 9.12 for the rest.` }));
        expect(() => checkPatternAbstractCases(cases)).toThrow(/D53/);
    });

    it('refuse a set of the wrong size', () => {
        expect(() => checkPatternAbstractCases(patternAbstractCases.slice(1))).toThrow(/holds 19 cases/);
    });

    it('a seed of each case holds and passes the floor by the run’s own steps', () => {
        for (const c of patternAbstractCases) {
            c.seeded.forEach((p, i) => expect([c.id, holdsAndIsGeneral(patternDefOf(p, `S${i}`), caseWorkInput(c), caseWindow(c).lines).ok]).toEqual([c.id, true]));
        }
    });
});
