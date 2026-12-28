/**
 * `compile` refuses by code (Phase 8.0, COMPILE REFUSALS), and reports a refusal of a NOT's auxiliary rule against
 * the original rule and constraint ("errors are reported in terms of the original constraint").
 */
import { compile, type BodyItem, type CompileRefusal, type Program, type RefusalCode } from '@/lib/tensor-logic';

const atom = (rel: string, ...args: (string | { const: string })[]): Extract<BodyItem, { kind: 'ATOM' }> => ({ kind: 'ATOM', rel, args: args.map((a) => (typeof a === 'string' ? { var: a } : a)) });

function program(rules: Program['rules'], extra: Partial<Program> = {}): Program {
    return {
        version: 1,
        inputs: [
            { name: 'A', columns: ['e'], kind: 'CLOSED' },
            { name: 'E', columns: ['e', 'e'], kind: 'CLOSED' },
            { name: 'Occ', columns: ['occ', 'code'], kind: 'EXTRACTED' },
            { name: 'Who', columns: ['occ', 'e'], kind: 'EXTRACTED' },
        ],
        ranks: [{ name: 'Pos', domain: 'occ', kind: 'EXTRACTED' }],
        orders: { TELLING: 'Pos' },
        rules,
        ...extra,
    };
}

function refusals(json: unknown): CompileRefusal[] {
    const r = compile(json);
    if (r.ok) throw new Error('expected a refusal');
    return [...r.refusals];
}

function codes(json: unknown): RefusalCode[] {
    return refusals(json).map((r) => r.code);
}

describe('compile', () => {
    it('accepts a well-formed program and numbers its strata, an auxiliary head below the rule that negates it', () => {
        const r = compile(program([{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x'), { kind: 'NOT', items: [atom('E', 'x', 'y')] }] }]));
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const names = r.program.strata.map((s) => s.heads.map((h) => r.program.relations[h].name));
        expect(names).toEqual([['not:0:1'], ['H']]);
        expect(r.program.userHeads.map((h) => r.program.relations[h].name)).toEqual(['H']);
    });

    it('MALFORMED_PROGRAM: an unknown member, a second input of one name, a head that names an input', () => {
        expect(codes({ ...program([{ head: { rel: 'H', args: [] }, body: [atom('A', 'x')] }]), extra: 1 })).toEqual(['MALFORMED_PROGRAM']);
        expect(codes(program([{ head: { rel: 'H', args: [] }, body: [{ kind: 'ATOM', rel: 'A', args: [{ var: 'x' }], weight: 2 } as unknown as BodyItem] }]))).toEqual(['MALFORMED_PROGRAM']);
        expect(codes(program([{ head: { rel: 'H', args: [] }, body: [atom('A', 'x')] }], { inputs: [{ name: 'A', columns: ['e'], kind: 'CLOSED' }, { name: 'A', columns: ['e'], kind: 'CLOSED' }] }))).toEqual(['MALFORMED_PROGRAM']);
        expect(codes(program([{ head: { rel: 'A', args: ['x'] }, body: [atom('E', 'x', 'y')] }]))).toEqual(['MALFORMED_PROGRAM']);
    });

    it('MALFORMED_PROGRAM: a NOT_BETWEEN whose `between` is not its own fresh variable', () => {
        const notBetween = (between: string, extra: BodyItem[] = [], headArgs: string[] = ['o']): Program =>
            program([{ head: { rel: 'H', args: headArgs }, body: [atom('Occ', 'o', 'c'), atom('Occ', 'p', 'c'), ...extra, { kind: 'NOT_BETWEEN', start: 'o', end: 'p', order: 'TELLING', between, items: [atom('Occ', between, { const: 'test' })] }] }]);
        expect(compile(notBetween('q')).ok).toBe(true);
        const at = 2;
        // Named outside the item (by an outer atom, or the head): it would be a shared variable, not "some q between".
        expect(refusals(notBetween('q', [atom('Occ', 'q', 'c')]))).toEqual([{ code: 'MALFORMED_PROGRAM', rule: 0, item: at + 1, detail: 'NOT_BETWEEN_NOT_FRESH:q' }]);
        expect(refusals(notBetween('q', [], ['o', 'q']))).toContainEqual({ code: 'MALFORMED_PROGRAM', rule: 0, item: at, detail: 'NOT_BETWEEN_NOT_FRESH:q' });
        // The start or the end itself: "strictly between" would never hold, and the NOT would hold for nothing it says.
        expect(refusals(notBetween('o'))).toEqual([{ code: 'MALFORMED_PROGRAM', rule: 0, item: at, detail: 'NOT_BETWEEN_NOT_FRESH:o' }]);
        expect(refusals(notBetween('p'))).toEqual([{ code: 'MALFORMED_PROGRAM', rule: 0, item: at, detail: 'NOT_BETWEEN_NOT_FRESH:p' }]);
    });

    it('MALFORMED_PROGRAM: the TELLING and the STORY order naming one rank (a telling constraint read as story order)', () => {
        const rules: Program['rules'] = [{ head: { rel: 'H', args: [] }, body: [atom('A', 'x')] }];
        expect(compile(program(rules, { ranks: [{ name: 'Pos', domain: 'occ', kind: 'EXTRACTED' }, { name: 'Story', domain: 'occ', kind: 'EXTRACTED' }], orders: { TELLING: 'Pos', STORY: 'Story' } })).ok).toBe(true);
        expect(refusals(program(rules, { orders: { TELLING: 'Pos', STORY: 'Pos' } }))).toEqual([{ code: 'MALFORMED_PROGRAM', rule: null, item: null, detail: 'ORDERS_SHARE_A_RANK:Pos' }]);
    });

    it('UNKNOWN_RELATION: an undeclared relation, an order the program does not declare, INSIDE with no frames', () => {
        expect(codes(program([{ head: { rel: 'H', args: [] }, body: [atom('Nope', 'x')] }]))).toEqual(['UNKNOWN_RELATION']);
        expect(codes(program([{ head: { rel: 'H', args: [] }, body: [atom('Occ', 'o', 'c'), atom('Occ', 'p', 'c'), { kind: 'BEFORE', a: 'o', b: 'p', order: 'STORY' }] }]))).toEqual(['UNKNOWN_RELATION']);
        expect(codes(program([{ head: { rel: 'H', args: [] }, body: [atom('Occ', 'o', 'c'), { kind: 'INSIDE', item: 'o', frame: 'o' }] }]))).toEqual(['UNKNOWN_RELATION']);
        expect(codes(program([{ head: { rel: 'H', args: [] }, body: [atom('A', 'x')] }], { orders: { TELLING: 'Missing' } }))).toEqual(['UNKNOWN_RELATION']);
    });

    it('ARITY_TOO_LARGE: an input past 2, a head past 4, an auxiliary head past 4', () => {
        expect(codes(program([{ head: { rel: 'H', args: [] }, body: [atom('A', 'x')] }], { inputs: [{ name: 'A', columns: ['e', 'e', 'e'], kind: 'CLOSED' }] }))).toContain('ARITY_TOO_LARGE');
        expect(codes(program([{ head: { rel: 'H', args: ['a', 'b', 'c', 'd', 'e'] }, body: [atom('E', 'a', 'b'), atom('E', 'c', 'd'), atom('A', 'e')] }]))).toEqual(['ARITY_TOO_LARGE']);
        const wide = refusals(program([{ head: { rel: 'H', args: [] }, body: [atom('E', 'a', 'b'), atom('E', 'c', 'd'), atom('A', 'e'), { kind: 'NOT', items: [atom('E', 'a', 'b'), atom('E', 'c', 'd'), atom('A', 'e')] }] }]));
        expect(wide).toEqual([{ code: 'ARITY_TOO_LARGE', rule: 0, item: 3, detail: 'HEAD:not:0:3' }]);
    });

    it('RULE_TOO_LARGE: past 16 atoms, a NOT’s inner atoms counted one by one, comparisons and closures not counted', () => {
        const items = (n: number) => Array.from({ length: n }, () => atom('A', 'x'));
        const comparisons = (n: number): BodyItem[] => Array.from({ length: n }, () => ({ kind: 'DISTINCT' as const, a: 'x', b: 'x' }));
        expect(compile(program([{ head: { rel: 'H', args: [] }, body: items(16) }])).ok).toBe(true);
        expect(refusals(program([{ head: { rel: 'H', args: [] }, body: items(17) }]))).toEqual([{ code: 'RULE_TOO_LARGE', rule: 0, item: null, detail: 'ATOMS:17' }]);
        expect(codes(program([{ head: { rel: 'H', args: [] }, body: [...items(10), { kind: 'NOT', items: items(7) }] }]))).toEqual(['RULE_TOO_LARGE']);
        // Twelve atoms beside five comparisons and a closure are twelve atoms (the spec bounds atoms, not items).
        expect(compile(program([{ head: { rel: 'H', args: [] }, body: [...items(12), ...comparisons(5), { kind: 'CLOSURE', rel: 'E', from: 'x', to: 'y' }] }])).ok).toBe(true);
        expect(compile(program([{ head: { rel: 'H', args: [] }, body: [...items(10), { kind: 'NOT', items: [atom('A', 'x'), ...(comparisons(9) as Extract<BodyItem, { kind: 'DISTINCT' }>[])] }] }])).ok).toBe(true);
    });

    it('PROGRAM_TOO_LARGE: past 64 equations, every NOT counted as its own', () => {
        const plain = (n: number) => Array.from({ length: n }, (_, i) => ({ head: { rel: `H${i}`, args: [] }, body: [atom('A', 'x')] }));
        expect(compile(program(plain(64))).ok).toBe(true);
        expect(codes(program(plain(65)))).toContain('PROGRAM_TOO_LARGE');
        const negating = Array.from({ length: 33 }, (_, i) => ({ head: { rel: `H${i}`, args: [] }, body: [atom('A', 'x'), { kind: 'NOT' as const, items: [atom('E', 'x', 'y')] }] }));
        expect(codes(program(negating))).toEqual(['PROGRAM_TOO_LARGE']);
    });

    it('DOMAIN_MISMATCH: a variable in two domains, an order over the wrong domain, an atom of the wrong arity, heads that disagree', () => {
        expect(codes(program([{ head: { rel: 'H', args: [] }, body: [atom('A', 'x'), atom('Occ', 'x', 'c')] }]))).toEqual(['DOMAIN_MISMATCH']);
        expect(codes(program([{ head: { rel: 'H', args: [] }, body: [atom('A', 'x'), atom('A', 'y'), { kind: 'BEFORE', a: 'x', b: 'y', order: 'TELLING' }] }]))).toEqual(['DOMAIN_MISMATCH']);
        expect(codes(program([{ head: { rel: 'H', args: [] }, body: [atom('E', 'x')] }]))).toEqual(['DOMAIN_MISMATCH']);
        expect(codes(program([{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x')] }, { head: { rel: 'H', args: ['o'] }, body: [atom('Occ', 'o', 'c')] }]))).toEqual(['DOMAIN_MISMATCH']);
        expect(codes(program([{ head: { rel: 'H', args: [] }, body: [atom('A', 'x'), atom('Occ', 'o', 'c'), { kind: 'SAME', a: 'x', b: 'o' }] }]))).toEqual(['DOMAIN_MISMATCH']);
    });

    it('UNSTRATIFIED_NEGATION, reported against the original NOT', () => {
        const r = refusals(program([
            { head: { rel: 'P', args: ['x'] }, body: [atom('A', 'x'), { kind: 'NOT', items: [atom('Q', 'x')] }] },
            { head: { rel: 'Q', args: ['x'] }, body: [atom('A', 'x'), { kind: 'NOT', items: [atom('P', 'x')] }] },
        ]));
        expect(r.map((x) => x.code)).toEqual(['UNSTRATIFIED_NEGATION', 'UNSTRATIFIED_NEGATION']);
        expect(r.map((x) => [x.rule, x.item])).toEqual([[0, 1], [1, 1]]);
        // Negation over a lower stratum is fine, recursion included.
        expect(compile(program([
            { head: { rel: 'R', args: ['x', 'y'] }, body: [atom('E', 'x', 'y')] },
            { head: { rel: 'R', args: ['x', 'z'] }, body: [atom('R', 'x', 'y'), atom('E', 'y', 'z')] },
            { head: { rel: 'S', args: ['x'] }, body: [atom('A', 'x'), { kind: 'NOT', items: [atom('R', 'x', 'x')] }] },
        ])).ok).toBe(true);
    });

    it('UNSAFE_VARIABLE: a head variable, a comparison variable, a NOT local only a comparison names, a closure source', () => {
        expect(refusals(program([{ head: { rel: 'H', args: ['y'] }, body: [atom('A', 'x')] }]))[0]).toMatchObject({ code: 'UNSAFE_VARIABLE', detail: 'VARIABLE:y' });
        expect(codes(program([{ head: { rel: 'H', args: [] }, body: [atom('Occ', 'o', 'c'), { kind: 'BEFORE', a: 'o', b: 'p', order: 'TELLING' }] }]))).toEqual(['UNSAFE_VARIABLE']);
        const notLocal = refusals(program([{ head: { rel: 'H', args: [] }, body: [atom('Occ', 'o', 'c'), { kind: 'NOT', items: [atom('A', 'x'), { kind: 'BEFORE', a: 'o', b: 'q', order: 'TELLING' }] }] }]));
        expect(notLocal).toEqual([{ code: 'UNSAFE_VARIABLE', rule: 0, item: 1, detail: 'VARIABLE:q' }]);
        expect(codes(program([{ head: { rel: 'H', args: [] }, body: [{ kind: 'CLOSURE', rel: 'E', from: 'x', to: 'y' }] }]))).toContain('UNSAFE_VARIABLE');
    });

    it('a shared variable of a NOT is guarded by the outer atom that binds it, so the NOT is safe', () => {
        const r = compile(program([{ head: { rel: 'H', args: ['o'] }, body: [atom('Occ', 'o', 'c'), atom('Occ', 'p', 'c'), { kind: 'NOT_BETWEEN', start: 'o', end: 'p', order: 'TELLING', between: 'q', items: [atom('Occ', 'q', { const: 'test' })] }] }]));
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const aux = r.program.rules.find((x) => r.program.relations[x.head].name === 'not:0:2')!;
        expect(aux.items.map((i) => i.t)).toEqual(['ATOM', 'ATOM', 'ATOM', 'ORDER', 'ORDER']);
        expect(aux.headArgs.map((v) => aux.vars[v].name)).toEqual(['o', 'p']);
    });

    it('REAL_RECURSION_REFUSED: a REAL head in a recursive stratum; a REAL head that is not recursive is accepted', () => {
        expect(codes(program([
            { head: { rel: 'R', args: ['x', 'y'], real: true }, body: [atom('E', 'x', 'y')] },
            { head: { rel: 'R', args: ['x', 'z'], real: true }, body: [atom('R', 'x', 'y'), atom('E', 'y', 'z')] },
        ]))).toEqual(['REAL_RECURSION_REFUSED']);
        expect(compile(program([{ head: { rel: 'R', args: ['x'], real: true }, body: [atom('E', 'x', 'y')] }])).ok).toBe(true);
    });

    it('a REAL head is an output only: reading it in another rule (an atom, a negation, a closure) is refused by name', () => {
        // Read as a Boolean atom it would count one per row, not its value: refused rather than answered wrongly.
        const real = { head: { rel: 'R', args: ['x'], real: true }, body: [atom('E', 'x', 'y')] };
        expect(refusals(program([real, { head: { rel: 'H', args: ['x'] }, body: [atom('R', 'x')] }]))).toEqual([{ code: 'MALFORMED_PROGRAM', rule: 1, item: 0, detail: 'REAL_HEAD_READ:R' }]);
        expect(refusals(program([real, { head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x'), { kind: 'NOT', items: [atom('R', 'x')] }] }]))).toEqual([{ code: 'MALFORMED_PROGRAM', rule: 1, item: 1, detail: 'REAL_HEAD_READ:R' }]);
        const pairs = { head: { rel: 'P', args: ['x', 'y'], real: true }, body: [atom('E', 'x', 'y')] };
        expect(refusals(program([pairs, { head: { rel: 'H', args: ['y'] }, body: [atom('A', 'x'), { kind: 'CLOSURE', rel: 'P', from: 'x', to: 'y' }] }])).map((r) => r.detail)).toEqual(['REAL_HEAD_READ:P']);
    });

    it('a NOT whose shared variable a recursive atom and a lower atom both name is guarded by the lower one, so it stratifies', () => {
        const recursive = (extra: BodyItem[]) => program([
            { head: { rel: 'P', args: ['x', 'y'] }, body: [atom('E', 'x', 'y')] },
            { head: { rel: 'P', args: ['x', 'z'] }, body: [atom('P', 'x', 'y'), atom('E', 'y', 'z'), ...extra, { kind: 'NOT', items: [{ kind: 'DISTINCT', a: 'z', b: 'x' }] }] },
        ]);
        // x is named by P(x, y) (recursive) and by A(x) (an input): the guard is A, and nothing is unstratified.
        const r = compile(recursive([atom('A', 'x')]));
        expect(r.ok).toBe(true);
        if (r.ok) {
            const aux = r.program.rules.find((x) => r.program.relations[x.head].name === 'not:1:3')!;
            expect(aux.items.filter((i) => i.t === 'ATOM').map((i) => r.program.relations[(i as { rel: number }).rel].name)).toEqual(['A', 'E']);
        }
        // Without A(x) the only atom naming x is the recursive one: refused, and reported against the NOT.
        expect(refusals(recursive([]))).toEqual([{ code: 'UNSTRATIFIED_NEGATION', rule: 1, item: 2, detail: 'NEGATION:not:1:2' }]);
        // With no lower atom naming x every guard would be recursive, and the negation stays refused, by name.
        const recursiveOnly = program([
            { head: { rel: 'P', args: ['x', 'y'] }, body: [atom('E', 'x', 'y')] },
            { head: { rel: 'P', args: ['x', 'z'] }, body: [atom('P', 'x', 'y'), atom('E', 'y', 'z'), { kind: 'NOT', items: [{ kind: 'BEFORE', a: 'z', b: 'x', order: 'TELLING' }] }] },
        ], { inputs: [{ name: 'E', columns: ['occ', 'occ'], kind: 'CLOSED' }] });
        expect(refusals(recursiveOnly)).toEqual([{ code: 'UNSTRATIFIED_NEGATION', rule: 1, item: 2, detail: 'NEGATION:not:1:2' }]);
    });

    it('a closure over a head of its own recursive stratum is refused', () => {
        expect(codes(program([
            { head: { rel: 'R', args: ['x', 'y'] }, body: [atom('E', 'x', 'y')] },
            { head: { rel: 'R', args: ['x', 'z'] }, body: [atom('A', 'x'), { kind: 'CLOSURE', rel: 'R', from: 'x', to: 'z' }, atom('R', 'z', 'x')] },
        ]))).toEqual(['MALFORMED_PROGRAM']);
    });
});
