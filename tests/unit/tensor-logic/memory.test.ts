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
 * engine's own small objects (one per intermediate, not per row) and the compiled program. A sample is taken only
 * when the event loop is given back, so it can bound a factor, never hold a count: `accounting.test.ts` holds the
 * counted bytes EXACTLY, a sort's working room included.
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

/** The live memory an evaluation adds at its EVALUATING pauses, sampled after a forced collection, and its answer. */
async function livePeak(program: ReturnType<typeof crossProgram>, input: EvaluationInput, warm: EvaluationInput, mode: 'JOB' | 'REQUEST') {
    evaluate(program, warm, { mode });
    // Twice: a buffer an earlier test dropped is freed by the second, so it is not counted as given back here.
    gc();
    gc();
    const before = live();
    let peak = 0;
    const e = await evaluateYielding(program, input, {
        mode,
        yieldToEventLoop: async (phase) => {
            if (phase !== 'EVALUATING') return;
            gc();
            peak = Math.max(peak, live() - before);
        },
    });
    return { e, peak };
}

describe('the counted bytes bound the memory an evaluation holds', () => {
    it('a join whose intermediate dwarfs its answer holds at most 1.25 times what it counts: its intermediates are counted (a sort’s native room, never live when the heap is sampled, is held exactly in accounting.test.ts)', async () => {
        // Aunt(x, z) ← Sister(x, y), Parent(y, z), every x with every y and every y with every z: 180,000 intermediate rows
        // (the join cannot sum y away first) for 3,600 tuples.
        const c = compile({
            version: 1,
            inputs: [
                { name: 'Sister', columns: ['p', 'q'], kind: 'CLOSED' },
                { name: 'Parent', columns: ['q', 'r'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'Aunt', args: ['x', 'z'] }, body: [atom('Sister', 'x', 'y'), atom('Parent', 'y', 'z')] }],
        });
        if (!c.ok) throw new Error(JSON.stringify(c.refusals));
        const pairs = (a: string, b: string, n: number, m: number) => Array.from({ length: n * m }, (_, k) => [`${a}${pad(Math.floor(k / m))}`, `${b}${pad(k % m)}`]);
        const input: EvaluationInput = { relations: { Sister: { tuples: pairs('x', 'y', 60, 50) }, Parent: { tuples: pairs('y', 'z', 50, 60) } } };
        const warm: EvaluationInput = { relations: { Sister: { tuples: pairs('x', 'y', 3, 3) }, Parent: { tuples: pairs('y', 'z', 3, 3) } } };
        const { e, peak } = await livePeak(c.program, input, warm, 'JOB');
        expect(e.heads[0].truncation).toBeNull();
        expect(e.heads[0].tuples.length).toBe(3_600);
        // A tighter factor here: what is live is the intermediate itself, all of it counted.
        expect({ peakLive: peak, counted: e.stats.bytesPeak, within: peak <= 1.25 * e.stats.bytesPeak + 512 * 1024 }).toEqual({ peakLive: peak, counted: e.stats.bytesPeak, within: true });
        // And the count is the intermediate's: past three integers a row of it.
        expect(e.stats.bytesPeak).toBeGreaterThan(12 * 180_000);
    });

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

    it('loading many distinct keys holds at most twice what it counts: its working arrays and key lists are counted', async () => {
        // Eight relations of the request path's 25,000 rows, two distinct keys a row, and one small head.
        const R = 8;
        const c = compile({
            version: 1,
            inputs: [...Array.from({ length: R }, (_, k) => ({ name: `R${k}`, columns: ['a', 'b'], kind: 'CLOSED' as const })), { name: 'T', columns: ['a'], kind: 'CLOSED' }],
            rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('T', 'x')] }],
        });
        if (!c.ok) throw new Error(JSON.stringify(c.refusals));
        const rows = (k: number, n: number) => Array.from({ length: n }, (_, i) => [`a${k}.${pad(i)}`, `b${k}.${pad(i)}`]);
        const input: EvaluationInput = { relations: Object.fromEntries([...Array.from({ length: R }, (_, k) => [`R${k}`, { tuples: rows(k, 25_000) }]), ['T', { tuples: [['a0.00001']] }]]) };
        const warm: EvaluationInput = { relations: Object.fromEntries([...Array.from({ length: R }, (_, k) => [`R${k}`, { tuples: rows(k, 10) }]), ['T', { tuples: [['a0.00001']] }]]) };
        const { e, peak } = await livePeak(c.program, input, warm, 'REQUEST');
        expect(e.heads[0].truncation).toBeNull();
        expect(e.stats.yields).toBeGreaterThan(10);
        expect({ peakLive: peak, counted: e.stats.bytesPeak, within: peak <= 2 * e.stats.bytesPeak + 512 * 1024 }).toEqual({ peakLive: peak, counted: e.stats.bytesPeak, within: true });
    });
});
