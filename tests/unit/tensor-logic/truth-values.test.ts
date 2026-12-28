/**
 * What an absence means (Phase 8.0, TRUTH VALUES): TRUE with a witness; FALSE only over closed, untruncated data;
 * NOT_FOUND over extracted relations with complete coverage; UNKNOWN, with its reason, for a truncated stratum or
 * input, an uncovered unit, a negated atom over an extracted or truncated relation, or an unranked comparison; and
 * EMPTY_POPULATION for an empty domain. A negated atom over an extracted relation never makes a TRUE, and a
 * consistency rule comes to FALSE over closed data and to UNKNOWN under a truncated stratum, never to FALSE or a
 * violation.
 */
import { answer, compile, evaluate, holds, type BodyItem, type EvaluationInput, type Program } from '@/lib/tensor-logic';
import { rng } from '../../helpers/random-graph';

const atom = (rel: string, ...args: (string | { const: string })[]): Extract<BodyItem, { kind: 'ATOM' }> => ({ kind: 'ATOM', rel, args: args.map((a) => (typeof a === 'string' ? { var: a } : a)) });
const read = (...units: string[]) => ({ units: units.map((key) => ({ key, state: 'READ' as const })) });

function run(p: Program, input: EvaluationInput, caps?: { derivedTuples?: number; joinRows?: number }) {
    const c = compile(p);
    if (!c.ok) throw new Error(JSON.stringify(c.refusals));
    return evaluate(c.program, input, { caps });
}

function oneHead(inputs: Program['inputs'], body: BodyItem[], args: string[] = ['x'], extra: Partial<Program> = {}): Program {
    return { version: 1, inputs, rules: [{ head: { rel: 'H', args }, body }], ...extra };
}

describe('truth values', () => {
    const A = { name: 'A', columns: ['e'], kind: 'CLOSED' as const };
    const X = { name: 'X', columns: ['e'], kind: 'EXTRACTED' as const };

    it('FALSE over closed data, NOT_FOUND over extracted data with complete coverage', () => {
        const closed = run(oneHead([A], [atom('A', 'x')]), { relations: { A: { tuples: [['a']] } } });
        expect(answer(closed, 'H', ['a']).value).toBe('TRUE');
        expect(answer(closed, 'H', ['b'])).toEqual({ value: 'FALSE' });
        const extracted = run(oneHead([X], [atom('X', 'x')]), { relations: { X: { tuples: [['a']], coverage: read('u1', 'u2') } } });
        expect(answer(extracted, 'H', ['b'])).toEqual({ value: 'NOT_FOUND' });
        // A closed relation joined with an extracted one: the absence is the weaker of the two.
        const both = run(oneHead([A, X], [atom('A', 'x'), atom('X', 'x')]), { relations: { A: { tuples: [['a'], ['b']] }, X: { tuples: [['a']], coverage: read('u1') } } });
        expect(answer(both, 'H', ['b'])).toEqual({ value: 'NOT_FOUND' });
    });

    it('UNKNOWN for a truncated input, an uncovered unit and no coverage at all, each named', () => {
        const cut = run(oneHead([A], [atom('A', 'x')]), { relations: { A: { tuples: [['a'], ['b'], ['c']], cap: 2 } } });
        expect(answer(cut, 'H', ['c'])).toEqual({ value: 'UNKNOWN', reasons: [{ code: 'TRUNCATED', relation: 'A' }], keys: null, witness: null });
        expect(cut.inputs.find((i) => i.name === 'A')).toMatchObject({ rows: 2, truncated: true });
        const reported = run(oneHead([A], [atom('A', 'x')]), { relations: { A: { tuples: [['a']], truncated: true } } });
        expect(answer(reported, 'H', ['b'])).toMatchObject({ value: 'UNKNOWN', reasons: [{ code: 'TRUNCATED', relation: 'A' }] });
        const uncovered = run(oneHead([X], [atom('X', 'x')]), { relations: { X: { tuples: [['a']], coverage: { units: [{ key: 'u1', state: 'READ' }, { key: 'u2', state: 'REFUSED' }, { key: 'u3', state: 'CUT' }] } } } });
        expect(answer(uncovered, 'H', ['b'])).toMatchObject({ value: 'UNKNOWN', reasons: [{ code: 'UNCOVERED_UNIT', relation: 'X' }] });
        expect(uncovered.inputs.find((i) => i.name === 'X')).toMatchObject({ coverage: 'INCOMPLETE', uncoveredUnits: ['u2', 'u3'] });
        const none = run(oneHead([X], [atom('X', 'x')]), { relations: { X: { tuples: [['a']], coverage: { units: [] } } } });
        expect(answer(none, 'H', ['b'])).toMatchObject({ value: 'UNKNOWN', reasons: [{ code: 'NO_COVERAGE', relation: 'X' }] });
    });

    it('a cut read is detected at cap + 1 rows, not at cap', () => {
        const atCap = run(oneHead([A], [atom('A', 'x')]), { relations: { A: { tuples: [['a'], ['b']], cap: 2 } } });
        expect(answer(atCap, 'H', ['z'])).toEqual({ value: 'FALSE' });
        const past = run(oneHead([A], [atom('A', 'x')]), { relations: { A: { tuples: [['a'], ['b'], ['c']], cap: 2 } } });
        expect(answer(past, 'H', ['z']).value).toBe('UNKNOWN');
        // The rows kept are the first `cap` by key, whatever order they were given in.
        expect(past.heads[0].tuples.map((t) => t.keys)).toEqual([['a'], ['b']]);
    });

    it('an input with no data is refused by its name, whatever the name (one Object.prototype holds included)', () => {
        for (const name of ['Plain', 'constructor', 'toString', 'hasOwnProperty', '__proto__']) {
            const c = compile(oneHead([{ name, columns: ['e'], kind: 'CLOSED' }], [atom(name, 'x')]));
            if (!c.ok) {
                // `__proto__` is no name the schema admits as an input key it can hold; it is refused before any read.
                expect(name).toBe('__proto__');
                continue;
            }
            expect(() => evaluate(c.program, { relations: {} })).toThrow(new TypeError(`tensor-logic: no data for input "${name}"`));
        }
        const ranked = compile({ ...oneHead([A], [atom('A', 'x')]), ranks: [{ name: 'valueOf', domain: 'e', kind: 'CLOSED' }] });
        if (!ranked.ok) throw new Error('compiles');
        expect(() => evaluate(ranked.program, { relations: { A: { tuples: [['a']] } }, ranks: {} })).toThrow(new TypeError('tensor-logic: no data for rank relation "valueOf"'));
    });

    it('EMPTY_POPULATION for an empty domain, never "nothing holds"', () => {
        const e = run(oneHead([A], [atom('A', 'x')]), { relations: { A: { tuples: [] } } });
        expect(answer(e, 'H', ['a'])).toEqual({ value: 'EMPTY_POPULATION' });
        expect(holds(e, 'H')).toEqual({ value: 'EMPTY_POPULATION' });
        // A non-empty domain with nothing derived is a different answer.
        const B = { name: 'B', columns: ['e'], kind: 'CLOSED' as const };
        const f = run(oneHead([A, B], [atom('A', 'x'), atom('B', 'x')]), { relations: { A: { tuples: [['a']] }, B: { tuples: [['b']] } } });
        expect(holds(f, 'H')).toEqual({ value: 'FALSE' });
    });

    it('a negated atom over an extracted relation never makes a TRUE: its tuples are UNKNOWN, NEGATION_OVER_EXTRACTED', () => {
        const e = run(oneHead([A, X], [atom('A', 'x'), { kind: 'NOT', items: [atom('X', 'x')] }]), { relations: { A: { tuples: [['a'], ['b']] }, X: { tuples: [['a']], coverage: read('u') } } });
        const h = e.heads[0];
        expect(h.tuples).toEqual([]);
        expect(h.unknown.map((u) => [u.keys, u.reasons])).toEqual([[['b'], [{ code: 'NEGATION_OVER_EXTRACTED', relation: 'not:0:1' }]]]);
        expect(answer(e, 'H', ['a'])).toEqual({ value: 'NOT_FOUND' });
        expect(holds(e, 'H')).toMatchObject({ value: 'UNKNOWN', keys: ['b'] });
    });

    it('a NOT over closed comparisons is decided by them: the outer atoms guarding its variables add no absence of their own', () => {
        // The guards hold for every binding the NOT is probed with, so what decides the NOT is its inner comparison.
        const program = (kind: 'CLOSED' | 'EXTRACTED'): Program => ({
            version: 1,
            inputs: [{ name: 'Occ', columns: ['occ', 'code'], kind }],
            ranks: [{ name: 'Pos', domain: 'occ', kind: 'CLOSED' }],
            orders: { TELLING: 'Pos' },
            rules: [{ head: { rel: 'H', args: ['a', 'b'] }, body: [atom('Occ', 'a', { const: 'depart' }), atom('Occ', 'b', { const: 'return' }), { kind: 'NOT', items: [{ kind: 'BEFORE', a: 'b', b: 'a', order: 'TELLING' }] }] }],
        });
        const occ = [['o1', 'depart'], ['o2', 'return'], ['o3', 'depart'], ['o4', 'return']];
        const ranks = { Pos: { entries: [{ key: 'o1', rank: 0 }, { key: 'o2', rank: 1 }, { key: 'o3', rank: 2 }, { key: 'o4', rank: 3 }] } };
        for (const kind of ['CLOSED', 'EXTRACTED'] as const) {
            const e = run(program(kind), { relations: { Occ: kind === 'CLOSED' ? { tuples: occ } : { tuples: occ, coverage: read('u1') } }, ranks });
            expect({ kind, tuples: e.heads[0].tuples.map((t) => t.keys) }).toEqual({ kind, tuples: [['o1', 'o2'], ['o1', 'o4'], ['o3', 'o4']] });
            expect({ kind, unknown: e.heads[0].unknown }).toEqual({ kind, unknown: [] });
            // o2 is told before o3, so the comparison refutes (o3, o2): an absence, as closed or as reviewed as Occ is.
            expect(answer(e, 'H', ['o3', 'o2'])).toEqual(kind === 'CLOSED' ? { value: 'FALSE' } : { value: 'NOT_FOUND' });
        }
    });

    it('a negated atom over a truncated stratum is UNKNOWN, NEGATION_OVER_UNKNOWN, never a presence', () => {
        const B = { name: 'B', columns: ['e'], kind: 'CLOSED' as const };
        const e = run(oneHead([A, B], [atom('A', 'x'), { kind: 'NOT', items: [atom('B', 'x')] }]), { relations: { A: { tuples: [['a'], ['b'], ['c']] }, B: { tuples: [['a'], ['b']], cap: 1 } } });
        expect(e.heads[0].tuples).toEqual([]);
        expect(e.heads[0].unknown.map((u) => u.keys)).toEqual([['b'], ['c']]);
        expect(e.heads[0].unknown[0].reasons).toEqual([{ code: 'NEGATION_OVER_UNKNOWN', relation: 'not:0:1' }]);
        expect(answer(e, 'H', ['a']).value).toBe('UNKNOWN');
    });

    it('negation equals set difference over closed data (seeded)', () => {
        const B = { name: 'B', columns: ['e'], kind: 'CLOSED' as const };
        const program = oneHead([A, B], [atom('A', 'x'), { kind: 'NOT', items: [atom('B', 'x')] }]);
        for (let seed = 1; seed <= 200; seed++) {
            const next = rng(seed);
            const keys = Array.from({ length: 1 + Math.floor(next() * 8) }, (_, i) => `k${i}`);
            const a = keys.filter(() => next() < 0.6);
            const b = keys.filter(() => next() < 0.5);
            if (a.length === 0) continue;
            const e = run(program, { relations: { A: { tuples: a.map((k) => [k]) }, B: { tuples: b.map((k) => [k]) } } });
            expect(e.heads[0].tuples.map((t) => t.keys[0])).toEqual(a.filter((k) => !b.includes(k)).sort());
            expect(e.heads[0].unknown).toEqual([]);
            for (const k of keys) if (a.includes(k) && b.includes(k)) expect(answer(e, 'H', [k])).toEqual({ value: 'FALSE' });
        }
    });

    it('a consistency rule comes to FALSE over closed data, and to UNKNOWN under a truncated stratum', () => {
        // A violation: a beat bound to a role with no rank (an unplaced beat).
        const inputs: Program['inputs'] = [
            { name: 'Bind', columns: ['role', 'beat'], kind: 'CLOSED' },
            { name: 'Placed', columns: ['beat'], kind: 'CLOSED' },
        ];
        const program = oneHead(inputs, [atom('Bind', 'r', 'b'), { kind: 'NOT', items: [atom('Placed', 'b')] }], ['b']);
        const clean = run(program, { relations: { Bind: { tuples: [['guide', 'b1'], ['hero', 'b2']] }, Placed: { tuples: [['b1'], ['b2']] } } });
        expect(holds(clean, 'H')).toEqual({ value: 'FALSE' });
        const truncated = run(program, { relations: { Bind: { tuples: [['guide', 'b1'], ['hero', 'b2']] }, Placed: { tuples: [['b1'], ['b2']], cap: 1 } } });
        const verdict = holds(truncated, 'H');
        expect(verdict.value).toBe('UNKNOWN');
        expect(truncated.heads[0].tuples).toEqual([]);
        // Truncating the rule's own head is UNKNOWN too: it never reads as clean.
        const broken = run(program, { relations: { Bind: { tuples: [['guide', 'b1'], ['hero', 'b2'], ['ally', 'b3']] }, Placed: { tuples: [] } } }, { derivedTuples: 1 });
        expect(broken.heads[0].truncation).toEqual({ reason: 'DERIVED_TUPLES' });
        expect(answer(broken, 'H', ['b3'])).toMatchObject({ value: 'UNKNOWN', reasons: [{ code: 'TRUNCATED', relation: 'H' }] });
    });
});

describe('comparisons read the order they name', () => {
    const inputs: Program['inputs'] = [{ name: 'Beat', columns: ['beat'], kind: 'CLOSED' }];
    const ranks: Program['ranks'] = [
        { name: 'SceneRank', domain: 'beat', kind: 'CLOSED' },
        { name: 'BeatRank', domain: 'beat', kind: 'CLOSED' },
    ];
    const both = (kind: 'BEFORE' | 'AFTER', order: 'TELLING' | 'STORY'): Program => ({
        version: 1,
        inputs,
        ranks,
        orders: { TELLING: 'SceneRank', STORY: 'BeatRank' },
        rules: [{ head: { rel: 'H', args: ['x', 'y'] }, body: [atom('Beat', 'x'), atom('Beat', 'y'), { kind, a: 'x', b: 'y', order }] }],
    });
    // Story order: b1 b2 b3. Telling order: b3 b1, and b2 never told.
    const input: EvaluationInput = {
        relations: { Beat: { tuples: [['b1'], ['b2'], ['b3']] } },
        ranks: { BeatRank: { entries: [{ key: 'b1', rank: 0 }, { key: 'b2', rank: 1 }, { key: 'b3', rank: 2 }] }, SceneRank: { entries: [{ key: 'b3', rank: 0 }, { key: 'b1', rank: 1 }] } },
    };

    it('a TELLING constraint reads the telling rank and never the story rank, and an untold beat is UNKNOWN, not placed by its story rank', () => {
        const telling = run(both('BEFORE', 'TELLING'), input);
        expect(telling.heads[0].tuples.map((t) => t.keys)).toEqual([['b3', 'b1']]);
        expect(answer(telling, 'H', ['b1', 'b3'])).toEqual({ value: 'FALSE' });
        expect(answer(telling, 'H', ['b1', 'b2'])).toMatchObject({ value: 'UNKNOWN', reasons: [{ code: 'UNRANKED', relation: 'SceneRank' }] });
        const story = run(both('BEFORE', 'STORY'), input);
        expect(story.heads[0].tuples.map((t) => t.keys)).toEqual([['b1', 'b2'], ['b1', 'b3'], ['b2', 'b3']]);
        // Moving the story ranks moves nothing a TELLING constraint answers.
        const reversed = { ...input, ranks: { ...input.ranks, BeatRank: { entries: [{ key: 'b1', rank: 2 }, { key: 'b2', rank: 1 }, { key: 'b3', rank: 0 }] } } };
        expect(run(both('BEFORE', 'TELLING'), reversed).heads).toEqual(telling.heads);
        expect(run(both('AFTER', 'TELLING'), input).heads[0].tuples.map((t) => t.keys)).toEqual([['b1', 'b3']]);
    });

    it('with no TELLING order declared, a TELLING constraint is refused rather than read against story order', () => {
        const p = { ...both('BEFORE', 'TELLING'), orders: { STORY: 'BeatRank' } };
        const c = compile(p);
        expect(c.ok).toBe(false);
        if (!c.ok) expect(c.refusals[0]).toMatchObject({ code: 'UNKNOWN_RELATION', detail: 'ORDER:TELLING' });
    });

    it('NOT_BETWEEN: nothing of the named kind strictly between two items', () => {
        const p: Program = {
            version: 1,
            inputs: [{ name: 'Occ', columns: ['occ', 'code'], kind: 'CLOSED' }],
            ranks: [{ name: 'Pos', domain: 'occ', kind: 'CLOSED' }],
            orders: { TELLING: 'Pos' },
            rules: [{ head: { rel: 'H', args: ['a', 'b'] }, body: [atom('Occ', 'a', { const: 'depart' }), atom('Occ', 'b', { const: 'return' }), { kind: 'BEFORE', a: 'a', b: 'b', order: 'TELLING' }, { kind: 'NOT_BETWEEN', start: 'a', end: 'b', order: 'TELLING', between: 'q', items: [atom('Occ', 'q', { const: 'test' })] }] }],
        };
        const occ = [['o1', 'depart'], ['o2', 'test'], ['o3', 'return'], ['o4', 'depart'], ['o5', 'return']];
        const e = run(p, { relations: { Occ: { tuples: occ } }, ranks: { Pos: { entries: occ.map(([k], i) => ({ key: k, rank: i })) } } });
        expect(e.heads[0].tuples.map((t) => t.keys)).toEqual([['o4', 'o5']]);
        expect(answer(e, 'H', ['o1', 'o3'])).toEqual({ value: 'FALSE' });
    });
});

describe('INSIDE: an occurrence inside a frame, and frames nested', () => {
    const p: Program = {
        version: 1,
        inputs: [
            { name: 'Occ', columns: ['occ'], kind: 'CLOSED' },
            { name: 'Frame', columns: ['frame'], kind: 'CLOSED' },
        ],
        ranks: [
            { name: 'Pos', domain: 'occ', kind: 'CLOSED' },
            { name: 'FrameStart', domain: 'frame', kind: 'CLOSED' },
            { name: 'FrameEnd', domain: 'frame', kind: 'CLOSED' },
        ],
        orders: { TELLING: 'Pos' },
        frames: { start: 'FrameStart', end: 'FrameEnd', order: 'TELLING' },
        rules: [
            { head: { rel: 'In', args: ['o', 'f'] }, body: [atom('Occ', 'o'), atom('Frame', 'f'), { kind: 'INSIDE', item: 'o', frame: 'f' }] },
            { head: { rel: 'Nested', args: ['g', 'f'] }, body: [atom('Frame', 'g'), atom('Frame', 'f'), { kind: 'INSIDE', item: 'g', frame: 'f' }] },
        ],
    };
    // A long frame (positions 10..40) holding a short one (20..25); o1 before both, o2 inside the short one.
    const input: EvaluationInput = {
        relations: { Occ: { tuples: [['o1'], ['o2'], ['o3'], ['o4']] }, Frame: { tuples: [['long'], ['short'], ['open']] } },
        ranks: {
            Pos: { entries: [{ key: 'o1', rank: 5 }, { key: 'o2', rank: 22 }, { key: 'o3', rank: 35 }] },
            FrameStart: { entries: [{ key: 'long', rank: 10 }, { key: 'short', rank: 20 }, { key: 'open', rank: 30 }] },
            FrameEnd: { entries: [{ key: 'long', rank: 40 }, { key: 'short', rank: 25 }] },
        },
    };

    it('places points by rank, nests frames by span, and never puts a frame inside itself', () => {
        const e = run(p, input);
        const inside = e.heads.find((h) => h.name === 'In')!;
        expect(inside.tuples.map((t) => t.keys)).toEqual([['o2', 'long'], ['o2', 'short'], ['o3', 'long']]);
        expect(answer(e, 'In', ['o1', 'long'])).toEqual({ value: 'FALSE' });
        expect(answer(e, 'In', ['o4', 'long'])).toMatchObject({ value: 'UNKNOWN', reasons: [{ code: 'UNRANKED', relation: 'Pos' }] });
        expect(answer(e, 'In', ['o3', 'open'])).toMatchObject({ value: 'UNKNOWN', reasons: [{ code: 'UNRANKED', relation: 'FrameEnd' }] });
        const nested = e.heads.find((h) => h.name === 'Nested')!;
        expect(nested.tuples.map((t) => t.keys)).toEqual([['short', 'long']]);
        expect(answer(e, 'Nested', ['long', 'long'])).toEqual({ value: 'FALSE' });
    });
});
