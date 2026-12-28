/**
 * The bytes the engine counts are the bytes it holds (Phase 8.0, BOUNDS: "The engine also counts the bytes of its
 * typed arrays, and an evaluation past TL_REQUEST_BYTES_MAX (16 MiB) is truncated").
 *
 * The request path runs on the web tier, so its byte cap is only a bound on the heap if what is counted is what is
 * held. Every row the engine keeps (a head's tuples, witnesses, supports and paths) and every intermediate it builds
 * lives in typed arrays it counts, so the live memory an evaluation adds — the V8 heap and the array buffers, sampled
 * after a forced collection at each point it gives the event loop back — stays within a small factor of the counted
 * peak. A head that kept one object per tuple (an id array, a witness, a binding) held ten times what it counted.
 *
 * Measured, not timed: the collection is forced, so the sample is the live set, and the factor has room for the
 * engine's own small objects (one per intermediate, not per row) and the compiled program.
 */
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { compile, evaluate, evaluateYielding, type BodyItem, type EvaluationInput } from '@/lib/tensor-logic';

setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc') as () => void;

const atom = (rel: string, ...args: string[]): Extract<BodyItem, { kind: 'ATOM' }> => ({ kind: 'ATOM', rel, args: args.map((a) => ({ var: a })) });
const pad = (i: number) => String(i).padStart(5, '0');
const live = () => {
    const m = process.memoryUsage();
    return m.heapUsed + m.arrayBuffers;
};

/** The heads, each the product of A and B, over n × n. */
function crossProgram(heads: number) {
    const rules = Array.from({ length: heads }, (_, i) => ({ head: { rel: `H${i}`, args: ['x', 'y'] }, body: [atom('A', 'x'), atom('B', 'y')] }));
    const c = compile({ version: 1, inputs: [{ name: 'A', columns: ['e'], kind: 'CLOSED' }, { name: 'B', columns: ['f'], kind: 'CLOSED' }], rules });
    if (!c.ok) throw new Error(JSON.stringify(c.refusals));
    return c.program;
}
const crossInput = (n: number): EvaluationInput => ({
    relations: { A: { tuples: Array.from({ length: n }, (_, i) => [`a${pad(i)}`]) }, B: { tuples: Array.from({ length: n }, (_, i) => [`b${pad(i)}`]) } },
});

describe('the counted bytes bound the memory an evaluation holds', () => {
    it.each([1, 3, 10])('the request path over %i heads of 10,000 tuples holds at most twice what it counts', async (heads) => {
        const program = crossProgram(heads);
        const input = crossInput(100);
        // Warm the code paths, so compiled code is not measured as the evaluation's memory.
        evaluate(program, crossInput(10), { mode: 'REQUEST' });
        gc();
        const before = live();
        let peak = 0;
        const e = await evaluateYielding(program, input, {
            mode: 'REQUEST',
            // While the answer is formatted it is the caller's memory, one object a tuple, and is not counted.
            yieldToEventLoop: async (phase) => {
                if (phase !== 'EVALUATING') return;
                gc();
                peak = Math.max(peak, live() - before);
            },
        });
        expect(e.heads.every((h) => h.truncation === null && h.tuples.length === 10_000)).toBe(true);
        expect(e.stats.yields).toBeGreaterThanOrEqual(heads);
        // The sample is taken between steps, so it sees the heads already built and the intermediates in flight.
        expect({ heads, peakLive: peak, counted: e.stats.bytesPeak, within: peak <= 2 * e.stats.bytesPeak + 512 * 1024 }).toEqual({ heads, peakLive: peak, counted: e.stats.bytesPeak, within: true });
    });
});
