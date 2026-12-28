/**
 * Prints the engine's answers over seeded programs, one JSON line per program, for the determinism test's two child
 * processes (tests/unit/tensor-logic/determinism.test.ts). Argument 1 is the seed that shuffles each input's order;
 * the answers must not depend on it, on the process, or on its environment.
 */
import { compile, evaluate, furtherWitnesses } from '@/lib/tensor-logic';
import { randomCase, randomHubCase, shuffleInput } from '../random-programs';

const orderSeed = Number(process.argv[2] ?? '1');
const lines: string[] = [];
for (let seed = 1; seed <= 150; seed++) {
    for (const c of [randomCase(seed), randomHubCase(seed)]) {
        const compiled = compile(c.program);
        if (!compiled.ok) {
            lines.push(JSON.stringify({ seed, refusals: compiled.refusals }));
            continue;
        }
        const input = shuffleInput(c.input, orderSeed * 100_003 + seed);
        const e = evaluate(compiled.program, input);
        const further = e.heads
            .filter((h) => !h.recursive && h.tuples.length > 0)
            .map((h) => ({ head: h.name, keys: h.tuples[0].keys, further: furtherWitnesses(compiled.program, input, h.name, h.tuples[0].keys) }));
        lines.push(JSON.stringify({ seed, heads: e.heads, inputs: e.inputs, work: e.stats.work, further }));
    }
}
process.stdout.write(`${lines.join('\n')}\n`);
