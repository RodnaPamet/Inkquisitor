/**
 * Never an absence the engine cannot prove, never a presence negation made up (Phase 8.0, TESTS: "Over seeded cut
 * programs, the false-complete rate is 0, and the false-presence rate through negation is 0").
 *
 * Each seeded case is evaluated on CUT data — relations read one past a small cap, extracted relations whose
 * uncovered units were never read, and (one case in three) join and tuple caps small enough to truncate heads — and
 * judged against the GROUND TRUTH: the same rules over the full data with every relation read as CLOSED, by the
 * reference evaluator. For every tuple of the ground truth's domains:
 *   FALSE or NOT_FOUND from the engine  ⇒ the ground truth does not hold it  (no false complete)
 *   TRUE from the engine                ⇒ the ground truth holds it          (no false presence, negation included)
 * UNKNOWN and EMPTY_POPULATION claim nothing and are always allowed.
 */
import { answer, compile, evaluate, type CompiledProgram, type EvaluationInput } from '@/lib/tensor-logic';
import { evaluateReference } from '@/lib/tensor-logic/reference';
import { domainTuples, randomCase } from './random-programs';

function domainKeys(compiled: CompiledProgram, input: EvaluationInput, domain: number): string[] {
    const name = compiled.domains[domain];
    const keys = new Set<string>();
    for (const rel of compiled.relations) {
        if (rel.derived) continue;
        rel.domains.forEach((d, col) => {
            if (compiled.domains[d] === name) for (const t of input.relations[rel.name].tuples) keys.add(t[col]);
        });
    }
    for (const rank of compiled.ranks) if (compiled.domains[rank.domain] === name) for (const e of input.ranks?.[rank.name]?.entries ?? []) keys.add(e.key);
    return [...keys].sort();
}

describe('soundness over cut data', () => {
    it('no false complete and no false presence over 1,200 seeded cut programs', () => {
        const tally = { cases: 0, judged: 0, unknown: 0, truncatedHeads: 0, negating: 0, falseComplete: 0, falsePresence: 0, falsePresenceThroughNegation: 0 };
        const failures: string[] = [];
        for (let seed = 1; seed <= 1200; seed++) {
            const c = randomCase(seed, { cut: true });
            const observed = compile(c.program);
            const truth = compile(c.groundTruth!.program);
            if (!observed.ok || !truth.ok) continue;
            tally.cases++;
            const tiny = seed % 3 === 0 ? { caps: { joinRows: 3, derivedTuples: 2 } } : {};
            const engine = evaluate(observed.program, c.input, tiny);
            const groundTruth = evaluateReference(truth.program, c.groundTruth!.input);
            const negates = c.program.rules.some((r) => r.body.some((b) => b.kind === 'NOT' || b.kind === 'NOT_BETWEEN'));
            if (negates) tally.negating++;
            for (const head of groundTruth.heads) {
                const rel = truth.program.relations.find((r) => r.name === head.name)!;
                if (engine.heads.find((h) => h.name === head.name)!.truncation) tally.truncatedHeads++;
                for (const keys of domainTuples(rel.domains.map((d) => domainKeys(truth.program, c.groundTruth!.input, d)))) {
                    tally.judged++;
                    const truthValue = answer(groundTruth, head.name, keys).value;
                    const got = answer(engine, head.name, keys).value;
                    if (got === 'UNKNOWN') tally.unknown++;
                    if ((got === 'FALSE' || got === 'NOT_FOUND') && truthValue === 'TRUE') {
                        tally.falseComplete++;
                        failures.push(`seed ${seed} ${head.name}(${keys}) ${got} but holds`);
                    }
                    if (got === 'TRUE' && truthValue !== 'TRUE') {
                        tally.falsePresence++;
                        if (negates) tally.falsePresenceThroughNegation++;
                        failures.push(`seed ${seed} ${head.name}(${keys}) TRUE but ${truthValue}`);
                    }
                }
            }
        }
        expect(failures.slice(0, 5)).toEqual([]);
        expect({ falseComplete: tally.falseComplete, falsePresence: tally.falsePresence, falsePresenceThroughNegation: tally.falsePresenceThroughNegation }).toEqual({ falseComplete: 0, falsePresence: 0, falsePresenceThroughNegation: 0 });
        // The measure means something only if the cut cases cut, negate and truncate.
        expect(tally.cases).toBeGreaterThan(1100);
        expect(tally.judged).toBeGreaterThan(10_000);
        expect(tally.unknown).toBeGreaterThan(2_000);
        expect(tally.truncatedHeads).toBeGreaterThan(50);
        expect(tally.negating).toBeGreaterThan(300);
    });

    it('the measure catches a false absence: reading a cut input as complete would be counted', () => {
        // Read the cut relation as untruncated (no cap reported): the engine then answers FALSE for a tuple past the cut.
        const program = compile({
            version: 1,
            inputs: [{ name: 'A', columns: ['e'], kind: 'CLOSED' }],
            rules: [{ head: { rel: 'H', args: ['x'] }, body: [{ kind: 'ATOM', rel: 'A', args: [{ var: 'x' }] }] }],
        });
        if (!program.ok) throw new Error('compiles');
        const full = { relations: { A: { tuples: [['a'], ['b'], ['c']] } } };
        const honest = evaluate(program.program, { relations: { A: { tuples: [['a'], ['b'], ['c']], cap: 2 } } });
        const dishonest = evaluate(program.program, { relations: { A: { tuples: [['a'], ['b']] } } });
        const truth = evaluateReference(program.program, full);
        expect(answer(truth, 'H', ['c']).value).toBe('TRUE');
        expect(answer(honest, 'H', ['c']).value).toBe('UNKNOWN');
        expect(answer(dishonest, 'H', ['c']).value).toBe('FALSE');
    });
});
