/**
 * Composing a recombination plan (8.3; D63, D64): CHAIN's order, OVERLAY's shares, and every refusal with its witness.
 */
import { composePlan, linearExtension, orderEdges, planKey, PLAN_PATTERNS_MAX, PLAN_STEPS_MAX, type PlanPatternInput } from '@/lib/patterns/plans/compose';
import type { PatternConstraint, PatternDef } from '@/lib/patterns/input-shape';

/** A descent: a traveller crosses, goes down with a guide, returns. STORY-ordered. */
const DESCENT: PatternDef = {
    name: 'Descent',
    roles: ['traveller', 'guide', 'realm', 'home'],
    steps: [
        { key: 'go_down', move: 'GO_DOWN_AMONG_THE_DEAD', slots: { traveller: 'traveller', realm: 'realm', guide: 'guide' } },
        { key: 'led', move: 'GUIDE', slots: { guide: 'guide', ward: 'traveller', place: 'realm' } },
        { key: 'back', move: 'RETURN', slots: { traveller: 'traveller', home: 'home' } },
    ],
    constraints: [
        { kind: 'BEFORE', a: 'go_down', b: 'led', order: 'STORY' },
        { kind: 'BEFORE', a: 'led', b: 'back', order: 'STORY' },
        { kind: 'DISTINCT', a: 'traveller', b: 'guide' },
    ],
};

/** A welcome abused: a host welcomes a stranger, who abuses it. */
const WELCOME: PatternDef = {
    name: 'Welcome',
    roles: ['host', 'stranger'],
    steps: [
        { key: 'welcome', move: 'WELCOME_A_STRANGER', slots: { host: 'host', stranger: 'stranger' } },
        { key: 'abuse', move: 'ABUSE_A_WELCOME', slots: { offender: 'stranger', wronged: 'host' } },
    ],
    constraints: [{ kind: 'BEFORE', a: 'welcome', b: 'abuse', order: 'STORY' }],
};

const pin = (def: PatternDef) => `${def.name}@sha256:${'0'.repeat(64)}`;
const p = (def: PatternDef, operator: PlanPatternInput['operator']): PlanPatternInput => ({ pin: pin(def), operator, def });

describe('composePlan: CHAIN (D63)', () => {
    it('puts every maximal step of the earlier pattern before every minimal step of the later, in STORY', () => {
        const r = composePlan([p(DESCENT, null), p(WELCOME, 'CHAIN')]);
        if (!r.ok) throw new Error(JSON.stringify(r));
        const chain = r.plan.constraints.filter((c) => c.origin === 'CHAIN');
        expect(chain).toEqual([{ kind: 'BEFORE', a: 'p1:back', b: 'p2:welcome', order: 'STORY', origin: 'CHAIN', pattern: 2 }]);
        expect(r.plan.roles.map((x) => x.key)).toEqual(['p1:traveller', 'p1:guide', 'p1:realm', 'p1:home', 'p2:host', 'p2:stranger']);
        expect(r.plan.steps.map((s) => [s.key, s.rank])).toEqual([
            ['p1:go_down', 0],
            ['p1:led', 1],
            ['p1:back', 2],
            ['p2:welcome', 3],
            ['p2:abuse', 4],
        ]);
        // Its canonical instance orders every step the way the chain says.
        const at = linearExtension(r.plan.steps, orderEdges(r.plan.constraints, 'STORY', new Set(r.plan.steps.map((s) => s.key))));
        expect(at.get('p1:back')! < at.get('p2:welcome')!).toBe(true);
    });

    it('an unordered pattern chains from every step (each is both maximal and minimal)', () => {
        const flat: PatternDef = { ...WELCOME, name: 'Flat', constraints: [] };
        const r = composePlan([p(flat, null), p(WELCOME, 'CHAIN')]);
        if (!r.ok) throw new Error('refused');
        expect(r.plan.constraints.filter((c) => c.origin === 'CHAIN').map((c) => (c.kind === 'BEFORE' ? [c.a, c.b] : null))).toEqual([
            ['p1:welcome', 'p2:welcome'],
            ['p1:abuse', 'p2:welcome'],
        ]);
    });

    it('a pattern ordered only by TELLING adds no chain order, on either side (D64)', () => {
        const told: PatternDef = { ...WELCOME, name: 'Told', constraints: [{ kind: 'BEFORE', a: 'welcome', b: 'abuse', order: 'TELLING' }] };
        for (const plan of [
            [p(told, null), p(WELCOME, 'CHAIN')],
            [p(WELCOME, null), p(told, 'CHAIN')],
        ]) {
            const r = composePlan(plan);
            if (!r.ok) throw new Error('refused');
            expect(r.plan.constraints.filter((c) => c.origin === 'CHAIN')).toEqual([]);
            expect(r.plan.chainsWithoutStoryOrder).toEqual([2]);
        }
    });
});

describe('composePlan: OVERLAY shares (D63)', () => {
    it('one plan role plays roles in two patterns, its kinds intersected and both sources kept', () => {
        const r = composePlan([p(DESCENT, null), p(WELCOME, 'OVERLAY')], [{ pattern: 2, role: 'stranger', planRole: 'p1:traveller' }]);
        if (!r.ok) throw new Error(JSON.stringify(r));
        const traveller = r.plan.roles.find((x) => x.key === 'p1:traveller')!;
        expect(traveller.sources).toEqual([
            { pattern: 1, role: 'traveller' },
            { pattern: 2, role: 'stranger' },
        ]);
        // GO_DOWN's traveller is a CHARACTER only; WELCOME's stranger is too.
        expect(traveller.kinds).toEqual(['CHARACTER']);
        expect(r.plan.steps.find((s) => s.key === 'p2:abuse')!.slots).toEqual({ offender: 'p1:traveller', wronged: 'p2:host' });
        // No order joins OVERLAID patterns, and steps are never merged.
        expect(r.plan.constraints.some((c) => c.origin === 'CHAIN')).toBe(false);
        expect(r.plan.steps).toHaveLength(5);
    });

    it('refuses a share under CHAIN, into a plan role it does not hold, or of a role the pattern lacks', () => {
        expect(composePlan([p(DESCENT, null), p(WELCOME, 'CHAIN')], [{ pattern: 2, role: 'stranger', planRole: 'p1:traveller' }])).toMatchObject({ ok: false, problems: [{ code: 'SHARE_NOT_OVERLAY' }] });
        expect(composePlan([p(DESCENT, null), p(WELCOME, 'OVERLAY')], [{ pattern: 2, role: 'stranger', planRole: 'p1:nobody' }])).toMatchObject({ ok: false, problems: [{ code: 'SHARE_UNKNOWN_PLAN_ROLE' }] });
        expect(composePlan([p(DESCENT, null), p(WELCOME, 'OVERLAY')], [{ pattern: 2, role: 'nobody', planRole: 'p1:traveller' }])).toMatchObject({ ok: false, problems: [{ code: 'SHARE_UNKNOWN_ROLE' }] });
    });
});

describe('composePlan: refusals carry their witnesses', () => {
    it('ROLE_KIND_CONFLICT: a share asks one role to be kinds that share none', () => {
        // DESCENT's realm is a SETTING; WELCOME's host a CHARACTER or FACTION.
        const r = composePlan([p(DESCENT, null), p(WELCOME, 'OVERLAY')], [{ pattern: 2, role: 'host', planRole: 'p1:realm' }]);
        expect(r).toEqual({
            ok: false,
            problems: [],
            refusals: [
                {
                    code: 'ROLE_KIND_CONFLICT',
                    roles: ['p1:realm'],
                    sources: [
                        { pattern: 1, role: 'realm' },
                        { pattern: 2, role: 'host' },
                    ],
                },
            ],
        });
    });

    it('DISTINCT_ROLES_UNIFIED: a share makes one of two roles a DISTINCT keeps apart', () => {
        const pair: PatternDef = {
            name: 'Pair',
            roles: ['a', 'b'],
            steps: [{ key: 'x', move: 'GUIDE', slots: { guide: 'a', ward: 'b' } }],
            constraints: [{ kind: 'DISTINCT', a: 'a', b: 'b' }],
        };
        const r = composePlan([p(WELCOME, null), p(pair, 'OVERLAY')], [
            { pattern: 2, role: 'a', planRole: 'p1:host' },
            { pattern: 2, role: 'b', planRole: 'p1:host' },
        ]);
        expect(r).toMatchObject({ ok: false, refusals: [{ code: 'DISTINCT_ROLES_UNIFIED', roles: ['p1:host'], pattern: 2 }] });
    });

    it('SAME_DISTINCT_CONFLICT: SAME joins what a DISTINCT keeps apart', () => {
        const same: PatternDef = {
            name: 'Same',
            roles: ['a', 'b'],
            steps: [{ key: 'x', move: 'GUIDE', slots: { guide: 'a', ward: 'b' } }],
            constraints: [{ kind: 'SAME', a: 'a', b: 'b' }],
        };
        const r = composePlan([p(DESCENT, null), p(same, 'OVERLAY')], [
            { pattern: 2, role: 'a', planRole: 'p1:traveller' },
            { pattern: 2, role: 'b', planRole: 'p1:guide' },
        ]);
        expect(r).toMatchObject({ ok: false, refusals: [{ code: 'SAME_DISTINCT_CONFLICT', roles: ['p1:guide', 'p1:traveller'], pattern: 1 }] });
    });

    it('PRECEDENCE_CYCLE: an order with a cycle names it, in order', () => {
        const loop: PatternDef = {
            ...WELCOME,
            name: 'Loop',
            constraints: [
                { kind: 'BEFORE', a: 'welcome', b: 'abuse', order: 'STORY' },
                { kind: 'AFTER', a: 'welcome', b: 'abuse', order: 'STORY' },
            ],
        };
        expect(composePlan([p(loop, null)])).toMatchObject({ ok: false, refusals: [{ code: 'PRECEDENCE_CYCLE', order: 'STORY', steps: ['p1:welcome', 'p1:abuse'] }] });
    });

    it('NEGATION_CONTRADICTED: the canonical instance holds what a NOT forbids', () => {
        const never: PatternDef = {
            name: 'Never',
            roles: ['g', 'w'],
            steps: [{ key: 'x', move: 'INSTRUCT', slots: { instructor: 'g', instructed: 'w' } }],
            constraints: [{ kind: 'NOT', steps: [{ move: 'GUIDE', slots: { guide: 'g', ward: 'w' } }] }],
        };
        const r = composePlan([p(DESCENT, null), p(never, 'OVERLAY')], [
            { pattern: 2, role: 'g', planRole: 'p1:guide' },
            { pattern: 2, role: 'w', planRole: 'p1:traveller' },
        ]);
        expect(r).toMatchObject({ ok: false, refusals: [{ code: 'NEGATION_CONTRADICTED', pattern: 2, steps: ['p1:led'] }] });
        // Played by other roles, nothing contradicts it.
        expect(composePlan([p(DESCENT, null), p(never, 'OVERLAY')]).ok).toBe(true);
    });
});

describe('composePlan: input problems', () => {
    it('names operators on the first or missing on a later pattern, and the bounds', () => {
        expect(composePlan([])).toMatchObject({ ok: false, problems: [{ code: 'NO_PATTERNS' }] });
        expect(composePlan([p(WELCOME, 'CHAIN')])).toMatchObject({ ok: false, problems: [{ code: 'OPERATOR_ON_FIRST', pattern: 1 }] });
        expect(composePlan([p(WELCOME, null), p(DESCENT, null)])).toMatchObject({ ok: false, problems: [{ code: 'OPERATOR_MISSING', pattern: 2 }] });
        const many = Array.from({ length: PLAN_PATTERNS_MAX + 1 }, (_, i) => p(WELCOME, i === 0 ? null : 'CHAIN'));
        expect(composePlan(many)).toMatchObject({ ok: false, problems: expect.arrayContaining([{ code: 'TOO_MANY_PATTERNS', count: PLAN_PATTERNS_MAX + 1, max: PLAN_PATTERNS_MAX }]) });
        const wide: PatternDef = { ...WELCOME, name: 'Wide', steps: Array.from({ length: 11 }, (_, i) => ({ key: `s${i}`, move: 'WELCOME_A_STRANGER', slots: { host: 'host', stranger: 'stranger' } })), constraints: [] };
        expect(composePlan(Array.from({ length: 6 }, (_, i) => p(wide, i === 0 ? null : 'CHAIN')))).toMatchObject({ ok: false, problems: [{ code: 'TOO_MANY_STEPS', count: 66, max: PLAN_STEPS_MAX }] });
    });

    it('plan keys are the pattern place and the part', () => {
        expect(planKey(3, 'guide')).toBe('p3:guide');
    });
});

describe('composePlan: satisfiability over seeded plans', () => {
    /** A small seeded generator: chains of random STORY orders, each either acyclic by construction or with one back edge. */
    function* seededPlans(seed: number, count: number): Generator<{ plan: PlanPatternInput[]; cyclic: boolean }> {
        let s = seed >>> 0;
        const next = () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 2 ** 32);
        for (let k = 0; k < count; k++) {
            const patterns = 1 + Math.floor(next() * 3);
            let cyclic = false;
            const plan: PlanPatternInput[] = [];
            for (let i = 0; i < patterns; i++) {
                const n = 2 + Math.floor(next() * 4);
                const steps = Array.from({ length: n }, (_, j) => ({ key: `s${j}`, move: 'WELCOME_A_STRANGER', slots: { host: 'host', stranger: 'stranger' } }));
                const constraints: PatternConstraint[] = [];
                for (let j = 0; j + 1 < n; j++) if (next() < 0.7) constraints.push({ kind: 'BEFORE', a: `s${j}`, b: `s${j + 1}`, order: 'STORY' });
                if (next() < 0.25 && n >= 2) {
                    // A full chain then a back edge: always a cycle.
                    constraints.splice(0, constraints.length, ...Array.from({ length: n - 1 }, (_, j) => ({ kind: 'BEFORE' as const, a: `s${j}`, b: `s${j + 1}`, order: 'STORY' as const })));
                    constraints.push({ kind: 'BEFORE', a: `s${n - 1}`, b: 's0', order: 'STORY' });
                    cyclic = true;
                }
                plan.push(p({ name: `P${i}`, roles: ['host', 'stranger'], steps, constraints }, i === 0 ? null : next() < 0.5 ? 'CHAIN' : 'OVERLAY'));
            }
            yield { plan, cyclic };
        }
    }

    it('refuses exactly the plans with a cycle, and every other plan’s canonical instance keeps every BEFORE', () => {
        let seen = 0;
        for (const { plan, cyclic } of seededPlans(8_3, 400)) {
            const r = composePlan(plan);
            if (cyclic) {
                expect(r).toMatchObject({ ok: false, refusals: [{ code: 'PRECEDENCE_CYCLE' }] });
                continue;
            }
            if (!r.ok) throw new Error(JSON.stringify(r));
            const keys = new Set(r.plan.steps.map((s) => s.key));
            const at = linearExtension(r.plan.steps, orderEdges(r.plan.constraints, 'STORY', keys));
            expect(at.size).toBe(keys.size);
            for (const c of r.plan.constraints) if (c.kind === 'BEFORE' && c.order === 'STORY') expect(at.get(c.a)! < at.get(c.b)!).toBe(true);
            seen++;
        }
        expect(seen).toBeGreaterThan(100);
    });
});
