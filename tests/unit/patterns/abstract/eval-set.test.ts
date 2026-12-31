/**
 * The abstraction's evaluation set (Phase 8.1, ABSTRACT; rule 9, D53, D91): its shape and size, its cost (D88), each
 * case's one window, the floor refusing what each adversarial floor case tempts, and the load checks refusing a
 * planted broken case (a decoy confined to one unit, a decoy no more general than its seed, a seed that is not its own
 * core, a bare number.number).
 */
import {
    caseInput,
    caseWindow,
    caseWorkInput,
    checkPatternAbstractCases,
    patternAbstractCases,
    patternDefOf,
    PATTERN_ABSTRACT_ADVERSARIAL_COUNT,
    PATTERN_ABSTRACT_CASE_COUNT,
    seedConventionBreaches,
    type PatternAbstractEvalCase,
} from '@/lib/patterns/abstract/evals/eval-set';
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

    it('costs at most its share of the Evals spend (D88), one call a case', () => {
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
        // pa-08's seed without its telling order: more general by its constraints, yet the work holds it exactly as often.
        const cases = replaced('pa-08', (c) => ({ ...c, decoys: [{ ...c.seeded[0], constraints: (c.seeded[0].constraints ?? []).filter((k) => !('order' in k) || k.order !== 'TELLING') }] }));
        expect(() => checkPatternAbstractCases(cases)).toThrow(/pa-08's decoy 0 over-generalises no seed/);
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
        expect(() => checkPatternAbstractCases(patternAbstractCases.slice(1))).toThrow(new RegExp(`holds ${PATTERN_ABSTRACT_CASE_COUNT - 1} cases, not ${PATTERN_ABSTRACT_CASE_COUNT} `));
    });

    it('a seed of each case holds and passes the floor by the run’s own steps', () => {
        for (const c of patternAbstractCases) {
            c.seeded.forEach((p, i) => expect([c.id, holdsAndIsGeneral(patternDefOf(p, `S${i}`), caseWorkInput(c), caseWindow(c).lines).ok]).toEqual([c.id, true]));
        }
    });
});

describe('every seed states what its instances all show, as the prompt asks (`seedConventionBreaches`)', () => {
    it('no seed of the committed set departs from it', () => {
        expect(patternAbstractCases.flatMap((c) => seedConventionBreaches(c))).toEqual([]);
    });

    const seedOf = (id: string) => byId(id).seeded[0];
    const plant = (id: string, seed: PatternAbstractEvalCase['seeded'][number]): PatternAbstractEvalCase => ({ ...byId(id), seeded: [seed] });

    it('names a telling order every instance shares that a seed leaves out (pa-08, the departure told first)', () => {
        const s = seedOf('pa-08');
        const planted = plant('pa-08', { ...s, constraints: (s.constraints ?? []).filter((k) => !('order' in k) || k.order !== 'TELLING') });
        expect(seedConventionBreaches(planted)).toEqual(['pa-08 seed 0: ORDER TELLING setting_out before prophecy (MORE_SPECIFIC)']);
    });

    it('names an INSIDE every instance shares that a seed leaves out (pa-07, the breach inside the telling)', () => {
        const s = seedOf('pa-07');
        const planted = plant('pa-07', { ...s, constraints: (s.constraints ?? []).filter((k) => !(k.kind === 'INSIDE' && k.item === 'breach')) });
        expect(seedConventionBreaches(planted)).toEqual(['pa-07 seed 0: INSIDE breach in telling (MORE_SPECIFIC)']);
    });

    it('names a DISTINCT that leaves out no instance the window shows (pa-01, host and stranger)', () => {
        const s = seedOf('pa-01');
        const planted = plant('pa-01', { ...s, constraints: [...(s.constraints ?? []), { kind: 'DISTINCT', a: 'host', b: 'stranger' }] });
        expect(seedConventionBreaches(planted)).toEqual(['pa-01 seed 0: DISTINCT host stranger dropped (MORE_GENERAL)']);
    });

    it('names a binding every instance shares that a seed leaves out (pa-05, the lure’s source is its tempter)', () => {
        const s = seedOf('pa-05');
        const planted = plant('pa-05', { ...s, steps: s.steps.map((st) => (st.key === 'refusal' ? { ...st, slots: { resister: 'tempted' } } : st)) });
        expect(seedConventionBreaches(planted)).toContain('pa-05 seed 0: BIND refusal.source to tempter (MORE_SPECIFIC)');
    });

    it('names the step a tie is stated at in every instance that a seed leaves out (adv-05, the guest bond at the welcome)', () => {
        const s = seedOf('adv-05');
        expect(seedConventionBreaches(plant('adv-05', { ...s, ties: (s.ties ?? []).map((t) => ({ tie: t.tie, a: t.a, b: t.b })) }))).toEqual(['adv-05 seed 0: TIE_AT tie 0 at welcome (MORE_SPECIFIC)']);
    });

    it('names two roles one entity plays in some instances and two in others, with no DISTINCT (pa-15, D102: two patterns)', () => {
        const s = seedOf('pa-15');
        expect(s.constraints).toContainEqual({ kind: 'DISTINCT', a: 'asker', b: 'dupe' });
        const planted = plant('pa-15', { ...s, constraints: (s.constraints ?? []).filter((k) => k.kind !== 'DISTINCT') });
        expect(seedConventionBreaches(planted)).toEqual(['pa-15 seed 0: MIXED asker dupe']);
    });

    it('never names a DISTINCT that does leave an instance out (pa-15), nor a required slot bound to a role of its own', () => {
        expect(seedConventionBreaches(byId('pa-15'))).toEqual([]);
        const s = seedOf('pa-10');
        const bound = plant('pa-10', { ...s, roles: [...s.roles, 'own_helper'], steps: s.steps.map((st) => (st.key === 'aid' ? { ...st, slots: { ...st.slots, helper: 'own_helper' } } : st)) });
        expect(seedConventionBreaches(bound)).toEqual([]);
    });
});

