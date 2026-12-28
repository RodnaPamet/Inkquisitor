/**
 * The engine equals its specification (Phase 8.0, TESTS: "the engine equals the reference evaluator on membership,
 * witness and support").
 *
 * `evaluateReference` is the exhaustive einsum: every binding of every rule over its domains. The engine reduces,
 * joins left-deep with early elimination, resolves order comparisons over hubs by ranges, and iterates recursion
 * semi-naively. Over seeded random programs (negation, NOT_BETWEEN, recursion, closures, comparisons, INSIDE, ties
 * and unranked items, extracted relations with coverage, empty domains) and seeded hub programs (the range path),
 * the two must answer the same for every head: the true tuples, their witnesses and supports, the unknown tuples,
 * their witnesses and reasons, the absence and the population. A case where they differ is named by its seed.
 */
import { answer, compile, evaluate, type Evaluation } from '@/lib/tensor-logic';
import { evaluateReference } from '@/lib/tensor-logic/reference';
import { randomCase, randomHubCase, randomPatternCase, type GeneratedCase } from './random-programs';

/** The heads as both evaluators answer them; `work` is the engine's own count, never part of the answer. */
function answers(e: Evaluation): unknown {
    return e.heads.map((h) => ({ ...h, work: 0 }));
}

function compareCase(c: GeneratedCase): { compiled: boolean; engine?: Evaluation } {
    const compiled = compile(c.program);
    if (!compiled.ok) return { compiled: false };
    const engine = evaluate(compiled.program, c.input);
    const reference = evaluateReference(compiled.program, c.input);
    expect({ seed: c.seed, heads: answers(engine) }).toEqual({ seed: c.seed, heads: answers(reference) });
    return { compiled: true, engine };
}

describe('the engine equals the reference evaluator', () => {
    it('on 700 seeded random programs, and the programs reach every construct', () => {
        const seen = { compiled: 0, trueTuples: 0, unknownTuples: 0, laterRounds: 0, recursiveUnknown: 0, closurePaths: 0, negationOverExtracted: 0, unranked: 0, notFound: 0, falseAbsent: 0, unknownAbsent: 0, emptyPopulation: 0, supportAboveOne: 0 };
        for (let seed = 1; seed <= 700; seed++) {
            const { compiled, engine } = compareCase(randomCase(seed, { allowEmpty: true }));
            if (!compiled || !engine) continue;
            seen.compiled++;
            for (const h of engine.heads) {
                seen.trueTuples += h.tuples.length;
                seen.unknownTuples += h.unknown.length;
                if (h.recursive) {
                    seen.laterRounds += h.tuples.filter((t) => (t.witness.round ?? 0) >= 2).length;
                    seen.recursiveUnknown += h.unknown.length;
                }
                for (const t of [...h.tuples, ...h.unknown]) seen.closurePaths += t.witness.paths.length;
                for (const u of h.unknown) {
                    for (const r of u.reasons) {
                        if (r.code === 'NEGATION_OVER_EXTRACTED') seen.negationOverExtracted++;
                        if (r.code === 'UNRANKED') seen.unranked++;
                    }
                }
                if (h.absent.value === 'NOT_FOUND') seen.notFound++;
                if (h.absent.value === 'FALSE') seen.falseAbsent++;
                if (h.absent.value === 'UNKNOWN') seen.unknownAbsent++;
                if (h.population === 'EMPTY') seen.emptyPopulation++;
                seen.supportAboveOne += h.tuples.filter((t) => (t.support?.count ?? 0) > 1).length;
            }
        }
        // The generator must keep exercising every construct, or equality proves little.
        expect(seen.compiled).toBeGreaterThan(650);
        for (const [k, v] of Object.entries(seen)) expect({ [k]: v > 10 }).toEqual({ [k]: true });
    });

    it('on 600 seeded hub programs, where order comparisons are resolved by ranges', () => {
        let ranges = 0;
        let unknown = 0;
        let trueTuples = 0;
        for (let seed = 1; seed <= 600; seed++) {
            const { compiled, engine } = compareCase(randomHubCase(seed));
            expect(compiled).toBe(true);
            ranges += engine!.stats.ranges;
            const hub = engine!.heads.find((h) => h.name === 'Hub')!;
            unknown += hub.unknown.length;
            trueTuples += hub.tuples.length;
        }
        expect(ranges).toBeGreaterThan(400);
        expect(unknown).toBeGreaterThan(50);
        expect(trueTuples).toBeGreaterThan(50);
    });

    it('on 1,200 seeded pattern-shaped programs: STORY closures between steps beside TELLING comparisons, where a closure and a range meet', () => {
        // The rules `patternRule` writes over the input `workInput` builds. A closure between two occurrence-bound steps
        // generates its target in one part of the join while the target's own atoms bind it in another; a TELLING
        // comparison on that target, waiting on a step bound elsewhere, must not range it before the two meet.
        const seen = { compiled: 0, trueTuples: 0, rangedWithClosure: 0, closures: 0, orders: 0 };
        for (let seed = 1; seed <= 1200; seed++) {
            const c = randomPatternCase(seed);
            const { compiled, engine } = compareCase(c);
            expect(compiled).toBe(true);
            seen.compiled++;
            seen.closures += c.closures;
            seen.orders += c.orders;
            if (engine!.stats.ranges > 0 && c.closures > 0) seen.rangedWithClosure++;
            for (const h of engine!.heads) seen.trueTuples += h.tuples.length;
        }
        expect(seen.compiled).toBe(1200);
        expect(seen.closures).toBeGreaterThan(2_000);
        expect(seen.orders).toBeGreaterThan(2_000);
        expect(seen.rangedWithClosure).toBeGreaterThan(120);
        expect(seen.trueTuples).toBeGreaterThan(200);
    });

    it('on 700 seeded programs whose bodies are written in any order, with comparisons over closure targets', () => {
        let compiledCases = 0;
        let ranges = 0;
        for (let seed = 1; seed <= 700; seed++) {
            const { compiled, engine } = compareCase(randomCase(seed, { allowEmpty: true, shuffle: true }));
            if (!compiled) continue;
            compiledCases++;
            ranges += engine!.stats.ranges;
        }
        expect(compiledCases).toBeGreaterThan(650);
        expect(ranges).toBeGreaterThan(20);
    });

    it('a closure’s target bound by atoms in two parts of the join is never ranged before they meet', () => {
        // H(x) ← R(x, s), CLOSURE(E, s, t), S(t, w), BEFORE(t, y), Q(x, y), T(y): the closure generates t from s in R's
        // part, S binds t in its own part, and t's BEFORE waits on y, bound in a third. n1 is the only t reachable (from
        // n0), and it comes after every y; n2 holds an S row and comes before every y, but no edge reaches it.
        const compiled = compile({
            version: 1,
            inputs: [
                { name: 'R', columns: ['p', 'n'], kind: 'CLOSED' },
                { name: 'E', columns: ['n', 'n'], kind: 'CLOSED' },
                { name: 'S', columns: ['n', 'n'], kind: 'CLOSED' },
                { name: 'Q', columns: ['p', 'n'], kind: 'CLOSED' },
                { name: 'T', columns: ['n'], kind: 'CLOSED' },
            ],
            ranks: [{ name: 'Pos', domain: 'n', kind: 'CLOSED' }],
            orders: { TELLING: 'Pos' },
            rules: [
                {
                    head: { rel: 'H', args: ['x'] },
                    body: [
                        { kind: 'ATOM', rel: 'R', args: [{ var: 'x' }, { var: 's' }] },
                        { kind: 'CLOSURE', rel: 'E', from: 's', to: 't' },
                        { kind: 'ATOM', rel: 'S', args: [{ var: 't' }, { var: 'w' }] },
                        { kind: 'BEFORE', a: 't', b: 'y', order: 'TELLING' },
                        { kind: 'ATOM', rel: 'Q', args: [{ var: 'x' }, { var: 'y' }] },
                        { kind: 'ATOM', rel: 'T', args: [{ var: 'y' }] },
                    ],
                },
            ],
        });
        if (!compiled.ok) throw new Error(JSON.stringify(compiled.refusals));
        const input = {
            relations: {
                R: { tuples: [['x0', 'n0']] },
                E: { tuples: [['n0', 'n1']] },
                S: { tuples: [['n1', 'n5'], ['n2', 'n5']] },
                Q: { tuples: [['x0', 'n9'], ['x0', 'n7'], ['x0', 'n8']] },
                T: { tuples: [['n9'], ['n7'], ['n8']] },
            },
            ranks: { Pos: { entries: [{ key: 'n0', rank: 0 }, { key: 'n1', rank: 9 }, { key: 'n2', rank: 1 }, { key: 'n9', rank: 5 }, { key: 'n7', rank: 6 }, { key: 'n8', rank: 7 }, { key: 'n5', rank: 6 }] } },
        };
        const engine = evaluate(compiled.program, input);
        expect(answers(engine)).toEqual(answers(evaluateReference(compiled.program, input)));
        expect(answer(engine, 'H', ['x0'])).toEqual({ value: 'FALSE' });
        // With n1 before n9, the one reachable t holds, and its witness's path is the edge that reaches it.
        const before = evaluate(compiled.program, { ...input, ranks: { Pos: { entries: input.ranks.Pos.entries.map((e) => (e.key === 'n1' ? { ...e, rank: 2 } : e)) } } });
        expect(answer(before, 'H', ['x0'])).toMatchObject({ value: 'TRUE', witness: { paths: [{ nodes: ['n0', 'n1'] }] } });
    });

    it('on 400 seeded cut programs (inputs read past their caps, units left uncovered)', () => {
        let truncatedInputs = 0;
        for (let seed = 1; seed <= 400; seed++) {
            const c = randomCase(seed, { cut: true });
            const { compiled, engine } = compareCase(c);
            if (compiled) truncatedInputs += engine!.inputs.filter((i) => i.truncated).length;
        }
        expect(truncatedInputs).toBeGreaterThan(50);
    });

    it('and the comparison is sensitive: one fact fewer on one side is a difference', () => {
        const compiled = compile({
            version: 1,
            inputs: [
                { name: 'Sister', columns: ['person', 'person'], kind: 'CLOSED' },
                { name: 'Parent', columns: ['person', 'person'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'Aunt', args: ['x', 'z'] }, body: [{ kind: 'ATOM', rel: 'Sister', args: [{ var: 'x' }, { var: 'y' }] }, { kind: 'ATOM', rel: 'Parent', args: [{ var: 'y' }, { var: 'z' }] }] }],
        });
        if (!compiled.ok) throw new Error('compiles');
        const input = { relations: { Sister: { tuples: [['ann', 'bea']] }, Parent: { tuples: [['bea', 'cal'], ['bea', 'dot']] } } };
        const fewer = { relations: { Sister: input.relations.Sister, Parent: { tuples: [['bea', 'cal']] } } };
        expect(answers(evaluate(compiled.program, input))).toEqual(answers(evaluateReference(compiled.program, input)));
        expect(answers(evaluate(compiled.program, input))).not.toEqual(answers(evaluateReference(compiled.program, fewer)));
    });
});
