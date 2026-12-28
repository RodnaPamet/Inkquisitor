/**
 * The engine's bounds (Phase 8.0, BOUNDS and EVALUATION STRATEGY). Counted, never timed.
 *
 * Every cap truncates the head that reached it with its reason, and one head's explosion voids no other's answer:
 * join rows, tuples and work are each head's own allowance, and the bytes the evaluation holds at once are freed when
 * a head stops at them, so the next head starts with room. The request path's caps are a tenth of the job's. A
 * fixpoint or closure is cut only when a probe round past its cap finds more, and keeps what it reached; an input's
 * cut is judged on the rows given. Work is linear in the facts read for the free-connex bodies held here (hub joins
 * under an order comparison included, in any atom order, and a closure between two atoms), NOT for an acyclic body
 * that is not free-connex (the Aunt rule's intermediate rows are in the work, and joinRows caps them), and a cyclic
 * rule's cap says CYCLIC_RULE. Work is counted exactly: every pass loading makes reads each row given, duplicates
 * included, and every step of a closure's path is a probe. `evaluateYielding` gives the event loop back every
 * TL_YIELD_EVERY_WORK units and answers what `evaluate` answers; no stretch between two chances to yield passes
 * TL_YIELD_EVERY_WORK + TL_SORT_RUN, and no typed array is allocated before it is held.
 */
import {
    answer,
    compile,
    evaluate,
    evaluateYielding,
    furtherWitnesses,
    furtherWitnessesYielding,
    TL_DERIVED_TUPLES_MAX,
    TL_FIXPOINT_ROUNDS_MAX,
    TL_JOB_CAPS,
    TL_JOIN_ROWS_MAX,
    TL_KEY_MAX_CHARS,
    TL_REQUEST_BYTES_MAX,
    TL_REQUEST_CAPS,
    TL_REQUEST_DERIVED_TUPLES_MAX,
    TL_REQUEST_FIXPOINT_ROUNDS_MAX,
    TL_REQUEST_JOIN_ROWS_MAX,
    TL_REQUEST_WORK_MAX,
    TL_SORT_RUN,
    TL_WORK_MAX,
    TL_YIELD_EVERY_WORK,
    type BodyItem,
    type Evaluation,
    type EvaluationInput,
    type Program,
} from '@/lib/tensor-logic';
import { keyListBytes, loadSteps, loadWorkBound, type Loaded } from '@/lib/tensor-logic/load';

const atom = (rel: string, ...args: (string | { const: string })[]): Extract<BodyItem, { kind: 'ATOM' }> => ({ kind: 'ATOM', rel, args: args.map((a) => (typeof a === 'string' ? { var: a } : a)) });
const pad = (i: number) => String(i).padStart(7, '0');

/** A generator driven to its end. */
function driven<T>(gen: Generator<void, T>): T {
    for (;;) {
        const step = gen.next();
        if (step.done) return step.value;
    }
}

function compiled(p: Program) {
    const c = compile(p);
    if (!c.ok) throw new Error(JSON.stringify(c.refusals));
    return c.program;
}

describe('caps', () => {
    it('the job caps are the spec’s and the request path’s are a tenth of each, 16 MiB of typed arrays', () => {
        expect([TL_JOIN_ROWS_MAX, TL_DERIVED_TUPLES_MAX, TL_WORK_MAX, TL_FIXPOINT_ROUNDS_MAX]).toEqual([250_000, 100_000, 5_000_000, 256]);
        expect([TL_REQUEST_JOIN_ROWS_MAX, TL_REQUEST_DERIVED_TUPLES_MAX, TL_REQUEST_WORK_MAX, TL_REQUEST_FIXPOINT_ROUNDS_MAX]).toEqual([25_000, 10_000, 500_000, 25]);
        expect(TL_REQUEST_BYTES_MAX).toBe(16 * 1024 * 1024);
        expect(TL_REQUEST_CAPS.inputRows).toBe(TL_JOB_CAPS.inputRows / 10);
    });

    // A cross product of two unary relations: n² rows, a head per pair.
    const cross: Program = {
        version: 1,
        inputs: [
            { name: 'A', columns: ['e'], kind: 'CLOSED' },
            { name: 'B', columns: ['f'], kind: 'CLOSED' },
            { name: 'C', columns: ['e'], kind: 'CLOSED' },
        ],
        rules: [
            { head: { rel: 'Pairs', args: ['x', 'y'] }, body: [atom('A', 'x'), atom('B', 'y')] },
            { head: { rel: 'Small', args: ['x'] }, body: [atom('C', 'x')] },
        ],
    };
    const crossInput = (n: number): EvaluationInput => ({
        relations: {
            A: { tuples: Array.from({ length: n }, (_, i) => [`a${pad(i)}`]) },
            B: { tuples: Array.from({ length: n }, (_, i) => [`b${pad(i)}`]) },
            C: { tuples: [['c']] },
        },
    });

    it('the request path truncates a join the job evaluates in full, and the explosion voids no other head', () => {
        const job = evaluate(compiled(cross), crossInput(200), { mode: 'JOB' });
        expect(job.heads.find((h) => h.name === 'Pairs')!.tuples).toHaveLength(40_000);
        const request = evaluate(compiled(cross), crossInput(200), { mode: 'REQUEST' });
        const pairs = request.heads.find((h) => h.name === 'Pairs')!;
        expect(pairs.truncation).toEqual({ reason: 'JOIN_ROWS' });
        expect(answer(request, 'Pairs', ['a0000000', 'b0000000']).value).toBe('UNKNOWN');
        const small = request.heads.find((h) => h.name === 'Small')!;
        expect(small.truncation).toBeNull();
        expect(answer(request, 'Small', ['c']).value).toBe('TRUE');
        expect(answer(request, 'Small', ['a0000000'])).toEqual({ value: 'FALSE' });
    });

    it('a head past its tuple cap keeps its least tuples by key and says DERIVED_TUPLES', () => {
        const e = evaluate(compiled(cross), crossInput(10), { caps: { derivedTuples: 7 } });
        const pairs = e.heads.find((h) => h.name === 'Pairs')!;
        expect(pairs.truncation).toEqual({ reason: 'DERIVED_TUPLES' });
        expect(pairs.tuples.map((t) => t.keys)).toEqual(Array.from({ length: 7 }, (_, i) => ['a0000000', `b${pad(i)}`]));
    });

    it('spent work truncates the head that spent it, and an independent closed head after it stays decided', () => {
        // Pairs needs ~10,000 units; Later needs a handful. Each head has the work cap as its own allowance.
        const p = compiled({ ...cross, rules: [cross.rules[0], { head: { rel: 'Later', args: ['x'] }, body: [atom('C', 'x')] }] });
        const e = evaluate(p, crossInput(100), { caps: { work: 5_000 } });
        const pairs = e.heads.find((h) => h.name === 'Pairs')!;
        expect(pairs.truncation).toEqual({ reason: 'WORK' });
        expect(answer(e, 'Pairs', ['a0000099', 'b0000099']).value).toBe('UNKNOWN');
        expect(pairs.work).toBeGreaterThan(5_000);
        expect(pairs.work).toBeLessThan(5_000 + 500);
        const later = e.heads.find((h) => h.name === 'Later')!;
        expect(later.truncation).toBeNull();
        expect(answer(e, 'Later', ['c']).value).toBe('TRUE');
        expect(answer(e, 'Later', ['a0000000'])).toEqual({ value: 'FALSE' });
        // A head that reads the truncated one is not truncated itself, and reads UNKNOWN where Pairs might hold.
        const reader = compiled({ ...cross, rules: [cross.rules[0], { head: { rel: 'Reads', args: ['x'] }, body: [atom('Pairs', 'x', 'y')] }] });
        const r = evaluate(reader, crossInput(100), { caps: { work: 5_000 } });
        expect(r.heads.find((h) => h.name === 'Reads')!.truncation).toBeNull();
        expect(r.heads.find((h) => h.name === 'Reads')!.absent).toEqual({ value: 'UNKNOWN', reasons: [{ code: 'TRUNCATED', relation: 'Pairs' }] });
    });

    it('typed-array bytes are counted, and a head past the byte cap is truncated while an independent head after it is decided', () => {
        const e = evaluate(compiled(cross), crossInput(100));
        expect(e.stats.bytesPeak).toBeGreaterThan(100 * 100 * 4);
        const capped = evaluate(compiled(cross), crossInput(100), { caps: { bytes: 20_000 } });
        expect(capped.heads.find((h) => h.name === 'Pairs')!.truncation).toEqual({ reason: 'BYTES' });
        expect(capped.truncated).toBe(true);
        expect(capped.stats.bytesPeak).toBeLessThanOrEqual(20_000);
        expect(capped.heads.find((h) => h.name === 'Small')!.truncation).toBeNull();
        expect(answer(capped, 'Small', ['c']).value).toBe('TRUE');
    });

    it('a closure’s adjacency is held whole or not at all, and given back once no later head reads it, so an independent head after it has the room', () => {
        // H1's first rule is P × Q (its 90,000 rows held while the second rule runs); its second walks E (50,000 nodes,
        // a cycle of steps of 7) from one source. H2, after it, is A × B. Under every byte cap from what H2 needs over
        // the same inputs on its own (`alone`) up, H1 stops at the cap while it holds its rows and builds the adjacency
        // (whose offsets fit at some of these caps, and its edges not), and H2 is decided: nothing H1 asked for stays
        // held past it.
        const inputs: Program['inputs'] = [
            { name: 'E', columns: ['n', 'n'], kind: 'CLOSED' },
            { name: 'S', columns: ['n'], kind: 'CLOSED' },
            { name: 'P', columns: ['n'], kind: 'CLOSED' },
            { name: 'Q', columns: ['n'], kind: 'CLOSED' },
            { name: 'A', columns: ['e'], kind: 'CLOSED' },
            { name: 'B', columns: ['f'], kind: 'CLOSED' },
        ];
        const h2 = { head: { rel: 'H2', args: ['x', 'y'] }, body: [atom('A', 'x'), atom('B', 'y')] };
        const p = compiled({
            version: 1,
            inputs,
            rules: [
                { head: { rel: 'H1', args: ['x', 'y'] }, body: [atom('P', 'x'), atom('Q', 'y')] },
                { head: { rel: 'H1', args: ['x', 'y'] }, body: [atom('S', 'x'), { kind: 'CLOSURE', rel: 'E', from: 'x', to: 'y' }] },
                h2,
            ],
        });
        const alone = compiled({ version: 1, inputs, rules: [h2] });
        const N = 50_000;
        const input: EvaluationInput = {
            relations: {
                S: { tuples: [[`k${pad(0)}`]] },
                P: { tuples: Array.from({ length: 300 }, (_, i) => [`p${pad(i)}`]) },
                Q: { tuples: Array.from({ length: 300 }, (_, i) => [`q${pad(i)}`]) },
                E: { tuples: Array.from({ length: N }, (_, i) => [`k${pad(i)}`, `k${pad((i * 7 + 1) % N)}`]) },
                A: { tuples: Array.from({ length: 136 }, (_, i) => [`a${pad(i)}`]) },
                B: { tuples: Array.from({ length: 136 }, (_, i) => [`b${pad(i)}`]) },
            },
        };
        let lo = 0;
        let hi = 20_000_000;
        while (lo < hi) {
            const mid = Math.floor((lo + hi) / 2);
            if (evaluate(alone, input, { caps: { bytes: mid } }).heads[0].truncation) lo = mid + 1;
            else hi = mid;
        }
        // Every cap from there up while H1 still stops at the byte cap (past them it is cut by the walk's round cap,
        // and keeps a head of its own).
        const starved: number[] = [];
        let caps = 0;
        for (let bytes = lo; ; bytes += 25_000) {
            const e = evaluate(p, input, { caps: { bytes } });
            if (e.heads.find((h) => h.name === 'H1')!.truncation?.reason !== 'BYTES') break;
            caps++;
            const h = e.heads.find((x) => x.name === 'H2')!;
            if (h.truncation !== null || h.tuples.length !== 136 * 136) starved.push(bytes);
            expect(e.stats.bytesPeak).toBeLessThanOrEqual(bytes);
        }
        expect(caps).toBeGreaterThan(20);
        expect(starved).toEqual([]);
    });

    it('a truncated head keeps the true tuples its completed rules derived, each with a witness that holds', () => {
        // Two rules for one head: the first cheap, the second a triangle over a dense relation that spends the allowance.
        const p = compiled({
            version: 1,
            inputs: [
                { name: 'C', columns: ['e'], kind: 'CLOSED' },
                { name: 'E', columns: ['e', 'e'], kind: 'CLOSED' },
            ],
            rules: [
                { head: { rel: 'H', args: ['x'] }, body: [atom('C', 'x')] },
                { head: { rel: 'H', args: ['x'] }, body: [atom('E', 'x', 'y'), atom('E', 'y', 'z'), atom('E', 'z', 'x')] },
            ],
        });
        const n = 30;
        const input: EvaluationInput = { relations: { C: { tuples: [['c']] }, E: { tuples: Array.from({ length: n * n }, (_, k) => [`n${pad(Math.floor(k / n))}`, `n${pad(k % n)}`]) } } };
        expect(evaluate(p, input).heads[0].tuples).toHaveLength(n + 1);
        const e = evaluate(p, input, { caps: { work: 5_000 } });
        const h = e.heads[0];
        expect(h.truncation).toEqual({ reason: 'WORK' });
        // The support of a truncated head is a lower bound: "at least 1", since the cut rule might have bound c too.
        expect(h.tuples.map((t) => [t.keys, t.witness.rule, t.witness.binding, t.support])).toEqual([[['c'], 0, [['x', 'c']], { count: 1, atLeast: true }]]);
        expect(answer(e, 'H', ['n0000000']).value).toBe('UNKNOWN');
    });

    it('a truncated head’s support says "at least": the bindings a cut rule left out are not counted as absent', () => {
        // H(x) ← A(x, y), B(y, z), D(z, x): 40 bindings for a, a cyclic join past its cap; and H(x) ← C(x), C = {a}.
        const p = compiled({
            version: 1,
            inputs: [
                { name: 'A', columns: ['e', 'f'], kind: 'CLOSED' },
                { name: 'B', columns: ['f', 'g'], kind: 'CLOSED' },
                { name: 'D', columns: ['g', 'e'], kind: 'CLOSED' },
                { name: 'C', columns: ['e'], kind: 'CLOSED' },
            ],
            rules: [
                { head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x', 'y'), atom('B', 'y', 'z'), atom('D', 'z', 'x')] },
                { head: { rel: 'H', args: ['x'] }, body: [atom('C', 'x')] },
            ],
        });
        const xs = ['a', 'b', 'c', 'd'];
        const ys = ['y0', 'y1', 'y2', 'y3'];
        const zs = Array.from({ length: 10 }, (_, i) => `z${i}`);
        const input: EvaluationInput = {
            relations: {
                A: { tuples: xs.flatMap((x) => ys.map((y) => [x, y])) },
                B: { tuples: ys.flatMap((y) => zs.map((z) => [y, z])) },
                D: { tuples: zs.flatMap((z) => xs.map((x) => [z, x])) },
                C: { tuples: [['a']] },
            },
        };
        const whole = evaluate(p, input);
        expect(whole.heads[0].truncation).toBeNull();
        expect(answer(whole, 'H', ['a'])).toMatchObject({ value: 'TRUE', support: { count: 41, atLeast: false } });
        const cut = evaluate(p, input, { caps: { joinRows: 20 } });
        expect(cut.heads[0].truncation).toEqual({ reason: 'CYCLIC_RULE' });
        expect(answer(cut, 'H', ['a'])).toMatchObject({ value: 'TRUE', support: { count: 1, atLeast: true } });
        // The engine's own further witnesses find the cut rule's bindings: the count was never "exactly 1".
        const more = furtherWitnesses(p, input, 'H', ['a'], { caps: { joinRows: 20 } });
        expect(more).toMatchObject({ status: 'OK' });
        expect(more.status === 'OK' && more.witnesses.some((w) => w.rule === 0)).toBe(true);
    });

    it('an input is read one past its cap: the request path’s 25,000 rows, then the 25,001st cuts it', () => {
        const p = compiled({ version: 1, inputs: [{ name: 'A', columns: ['e'], kind: 'CLOSED' }], rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x')] }] });
        const rows = (n: number) => ({ relations: { A: { tuples: Array.from({ length: n }, (_, i) => [`a${pad(i)}`]) } } });
        expect(evaluate(p, rows(25_000), { mode: 'REQUEST' }).inputs[0].truncated).toBe(false);
        const cut = evaluate(p, rows(25_001), { mode: 'REQUEST' });
        expect(cut.inputs[0]).toMatchObject({ truncated: true, rows: 25_000 });
        expect(answer(cut, 'H', ['zzz']).value).toBe('UNKNOWN');
    });

    it('the cut is judged on the rows GIVEN: a repeated row among cap + 1 hides no cut, through a NOT or an absence', () => {
        // The caller read cap + 1 = 3 rows of R, two of them the same: a fourth row (c) may stand past the read.
        const p = compiled({
            version: 1,
            inputs: [
                { name: 'Q', columns: ['e'], kind: 'CLOSED' },
                { name: 'R', columns: ['e'], kind: 'CLOSED' },
            ],
            ranks: [{ name: 'Pos', domain: 'e', kind: 'CLOSED' }],
            orders: { TELLING: 'Pos' },
            rules: [
                { head: { rel: 'H', args: ['x'] }, body: [atom('Q', 'x'), { kind: 'NOT', items: [atom('R', 'x')] }] },
                { head: { rel: 'G', args: ['x'] }, body: [atom('R', 'x')] },
                { head: { rel: 'B', args: ['x', 'y'] }, body: [atom('Q', 'x'), atom('Q', 'y'), { kind: 'BEFORE', a: 'x', b: 'y', order: 'TELLING' }] },
            ],
        });
        const e = evaluate(p, {
            relations: { Q: { tuples: [['a'], ['b'], ['c']] }, R: { tuples: [['a'], ['a'], ['b']], cap: 2 } },
            ranks: { Pos: { entries: [{ key: 'a', rank: 0 }, { key: 'a', rank: 0 }, { key: 'b', rank: 1 }], cap: 2 } },
        });
        expect(e.inputs.find((i) => i.name === 'R')).toMatchObject({ truncated: true, rows: 2 });
        expect(e.inputs.find((i) => i.name === 'Pos')).toMatchObject({ truncated: true, rows: 2 });
        // NOT R(c) over a cut R is not known to hold, and R's absence is not FALSE.
        expect(answer(e, 'H', ['c'])).toMatchObject({ value: 'UNKNOWN' });
        expect(answer(e, 'H', ['a'])).toMatchObject({ value: 'UNKNOWN' });
        expect(answer(e, 'G', ['c'])).toEqual({ value: 'UNKNOWN', reasons: [{ code: 'TRUNCATED', relation: 'R' }], keys: null, witness: null });
        // A comparison over the cut rank reads UNKNOWN where an entry is missing, never FALSE.
        expect(answer(e, 'B', ['a', 'c'])).toMatchObject({ value: 'UNKNOWN' });
        // The same rows with no cap given: nothing was cut, and the answers are decided.
        const whole = evaluate(p, { relations: { Q: { tuples: [['a'], ['b'], ['c']] }, R: { tuples: [['a'], ['a'], ['b']] } }, ranks: { Pos: { entries: [{ key: 'a', rank: 0 }, { key: 'a', rank: 0 }, { key: 'b', rank: 1 }] } } });
        expect(whole.inputs.find((i) => i.name === 'R')).toMatchObject({ truncated: false, rows: 2 });
        expect(answer(whole, 'H', ['c']).value).toBe('TRUE');
        expect(answer(whole, 'G', ['c'])).toEqual({ value: 'FALSE' });
    });

    const line: Program = {
        version: 1,
        inputs: [
            { name: 'E', columns: ['n', 'n'], kind: 'CLOSED' },
            { name: 'S', columns: ['n'], kind: 'CLOSED' },
        ],
        rules: [
            { head: { rel: 'R', args: ['x'] }, body: [atom('S', 'x')] },
            { head: { rel: 'R', args: ['y'] }, body: [atom('R', 'x'), atom('E', 'x', 'y')] },
            { head: { rel: 'C', args: ['y'] }, body: [atom('S', 'x'), { kind: 'CLOSURE', rel: 'E', from: 'x', to: 'y' }] },
        ],
    };
    const lineInput = (n: number): EvaluationInput => ({
        relations: { E: { tuples: Array.from({ length: n }, (_, i) => [`n${pad(i)}`, `n${pad(i + 1)}`]) }, S: { tuples: [['n0000000']] } },
    });

    it('a chain needing exactly the cap is untruncated for both the closure and the recursive rule; one edge more cuts both', () => {
        const program = compiled({
            version: 1,
            inputs: [
                { name: 'E', columns: ['n', 'n'], kind: 'CLOSED' },
                { name: 'S', columns: ['n'], kind: 'CLOSED' },
            ],
            rules: [
                { head: { rel: 'R', args: ['y'] }, body: [atom('S', 'x'), atom('E', 'x', 'y')] },
                { head: { rel: 'R', args: ['y'] }, body: [atom('R', 'x'), atom('E', 'x', 'y')] },
                { head: { rel: 'C', args: ['y'] }, body: [atom('S', 'x'), { kind: 'CLOSURE', rel: 'E', from: 'x', to: 'y' }] },
            ],
        });
        for (const cap of [1, 4, 10]) {
            const exact = evaluate(program, lineInput(cap), { caps: { fixpointRounds: cap } });
            for (const name of ['R', 'C']) {
                const h = exact.heads.find((x) => x.name === name)!;
                expect({ cap, name, truncation: h.truncation, n: h.tuples.length }).toEqual({ cap, name, truncation: null, n: cap });
                expect(answer(exact, name, [`n${pad(cap)}`]).value).toBe('TRUE');
                expect(answer(exact, name, ['n0000000'])).toEqual({ value: 'FALSE' });
            }
            const over = evaluate(program, lineInput(cap + 1), { caps: { fixpointRounds: cap } });
            for (const name of ['R', 'C']) {
                const h = over.heads.find((x) => x.name === name)!;
                expect({ cap, name, truncation: h.truncation }).toEqual({ cap, name, truncation: { reason: 'FIXPOINT_ROUNDS' } });
                // What was reached within the bound stays TRUE (a lower bound), and the node past it is UNKNOWN.
                expect({ cap, name, n: h.tuples.length }).toEqual({ cap, name, n: cap });
                expect(answer(over, name, [`n${pad(cap)}`]).value).toBe('TRUE');
                expect(answer(over, name, [`n${pad(cap + 1)}`]).value).toBe('UNKNOWN');
            }
        }
        // The request path's 25 layers: a chain of 25 is read in full, a chain of 26 keeps its first 25.
        const request25 = evaluate(program, lineInput(25), { mode: 'REQUEST' }).heads.find((h) => h.name === 'C')!;
        expect([request25.truncation, request25.tuples.length]).toEqual([null, 25]);
        const request26 = evaluate(program, lineInput(26), { mode: 'REQUEST' }).heads.find((h) => h.name === 'C')!;
        expect([request26.truncation, request26.tuples.length]).toEqual([{ reason: 'FIXPOINT_ROUNDS' }, 25]);
    });

    it('a fixpoint is cut only when a probe round past its cap finds more, and so is a closure', () => {
        // A line of n edges: the fixpoint takes n + 1 rounds, the closure n layers.
        const exact = evaluate(compiled(line), lineInput(9), { caps: { fixpointRounds: 10 } });
        expect(exact.heads.find((h) => h.name === 'R')!.truncation).toBeNull();
        expect(exact.heads.find((h) => h.name === 'C')!.truncation).toBeNull();
        expect(exact.heads.find((h) => h.name === 'R')!.tuples).toHaveLength(10);
        const cut = evaluate(compiled(line), lineInput(12), { caps: { fixpointRounds: 10 } });
        const r = cut.heads.find((h) => h.name === 'R')!;
        expect(r.truncation).toEqual({ reason: 'FIXPOINT_ROUNDS' });
        expect(r.tuples).toHaveLength(10);
        expect(answer(cut, 'R', ['n0000012']).value).toBe('UNKNOWN');
        expect(cut.heads.find((h) => h.name === 'C')!.truncation).toEqual({ reason: 'FIXPOINT_ROUNDS' });
        // The request path's 25 rounds.
        expect(evaluate(compiled(line), lineInput(30), { mode: 'REQUEST' }).heads.find((h) => h.name === 'R')!.truncation).toEqual({ reason: 'FIXPOINT_ROUNDS' });
        expect(evaluate(compiled(line), lineInput(30), { mode: 'JOB' }).heads.find((h) => h.name === 'R')!.truncation).toBeNull();
    });

    it('a cap below one is refused', () => {
        expect(() => evaluate(compiled(line), lineInput(3), { caps: { work: 0 } })).toThrow(RangeError);
    });
});

describe('counted work', () => {
    // An acyclic chain with a hub: Occ(o1, depart), Who(o1, d), Occ(o2, guide), Who(o2, d), most "who" one entity,
    // and the head projected to d. Its full join is quadratic; its work must not be.
    const hub = (withOrder: boolean): Program => ({
        version: 1,
        inputs: [
            { name: 'Occ', columns: ['occ', 'code'], kind: 'CLOSED' },
            { name: 'Who', columns: ['occ', 'entity'], kind: 'CLOSED' },
        ],
        ranks: [{ name: 'Pos', domain: 'occ', kind: 'CLOSED' }],
        orders: { TELLING: 'Pos' },
        rules: [{ head: { rel: 'H', args: ['d'] }, body: [atom('Occ', 'o1', { const: 'depart' }), atom('Who', 'o1', 'd'), atom('Occ', 'o2', { const: 'guide' }), atom('Who', 'o2', 'd'), ...(withOrder ? [{ kind: 'BEFORE' as const, a: 'o1', b: 'o2', order: 'TELLING' as const }] : [])] }],
    });
    const hubInput = (n: number): EvaluationInput => {
        const occ = Array.from({ length: n }, (_, i) => [`o${pad(i)}`, i % 2 === 0 ? 'depart' : 'guide']);
        return {
            relations: { Occ: { tuples: occ }, Who: { tuples: occ.map(([o], i) => [o, i % 10 === 0 ? `e${i}` : 'dante']) } },
            ranks: { Pos: { entries: occ.map(([o], i) => ({ key: o, rank: i })) } },
        };
    };

    it.each([false, true])('is linear in the facts read for an acyclic hub join (with an order comparison: %s)', (withOrder) => {
        const p = compiled(hub(withOrder));
        const work = [1_000, 2_000, 4_000, 8_000].map((n) => {
            const e = evaluate(p, hubInput(n));
            expect(e.heads[0].truncation).toBeNull();
            return e.heads[0].work;
        });
        for (let i = 1; i < work.length; i++) {
            expect(work[i] / work[i - 1]).toBeGreaterThan(1.8);
            expect(work[i] / work[i - 1]).toBeLessThan(2.2);
        }
        // The full join has ~n²/4 bindings; the work stays a small multiple of n.
        expect(work[3]).toBeLessThan(8_000 * 50);
    });

    it('the support of the hub head counts every binding without enumerating them', () => {
        const e = evaluate(compiled(hub(true)), hubInput(8_000));
        const dante = e.heads[0].tuples.find((t) => t.keys[0] === 'dante')!;
        // depart at even i, guide at odd i, "dante" unless i % 10 === 0: count pairs (i even, j odd, i < j).
        let expected = 0;
        let departsSoFar = 0;
        for (let i = 0; i < 8_000; i++) {
            if (i % 10 === 0) continue;
            if (i % 2 === 0) departsSoFar++;
            else expected += departsSoFar;
        }
        expect(dante.support).toEqual({ count: Math.min(expected, 1_000_000), atLeast: expected >= 1_000_000 });
        expect(e.stats.ranges).toBeGreaterThan(0);
    });

    it('is linear in input plus output for an acyclic chain over a hub, in either atom order', () => {
        // H(x) ← A(x, y), B(y, z), C(z) with y one hub: the full join is n², the answer n. A plan that joins A and B
        // before projecting z away is quadratic; the join tree, rooted where the head's variable is, is not.
        const ordered = (order: readonly ('A' | 'B' | 'C')[]): Program => ({
            version: 1,
            inputs: [
                { name: 'A', columns: ['e', 'h'], kind: 'CLOSED' },
                { name: 'B', columns: ['h', 'f'], kind: 'CLOSED' },
                { name: 'C', columns: ['f'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'H', args: ['x'] }, body: order.map((r) => (r === 'A' ? atom('A', 'x', 'y') : r === 'B' ? atom('B', 'y', 'z') : atom('C', 'z'))) }],
        });
        const hubChain = (n: number): EvaluationInput => ({
            relations: {
                A: { tuples: Array.from({ length: n }, (_, i) => [`x${pad(i)}`, 'hub']) },
                B: { tuples: Array.from({ length: n }, (_, i) => ['hub', `z${pad(i)}`]) },
                C: { tuples: Array.from({ length: n }, (_, i) => [`z${pad(i)}`]) },
            },
        });
        const answers: unknown[] = [];
        for (const order of [['A', 'B', 'C'], ['C', 'B', 'A'], ['B', 'A', 'C']] as const) {
            const p = compiled(ordered(order));
            expect(p.rules[0].acyclic).toBe(true);
            for (const n of [250, 1_000, 4_000]) {
                const e = evaluate(p, hubChain(n), { mode: 'REQUEST' });
                const h = e.heads[0];
                expect({ order, n, truncation: h.truncation, tuples: h.tuples.length }).toEqual({ order, n, truncation: null, tuples: n });
                expect({ order, n, linear: h.work <= 48 * n }).toEqual({ order, n, linear: true });
                if (n === 1_000) answers.push(h.tuples.map((t) => [t.keys, t.support]));
            }
        }
        // The same tuples and supports (n each: one per z) whatever the order.
        expect(answers[1]).toEqual(answers[0]);
        expect(answers[2]).toEqual(answers[0]);
        expect((answers[0] as [string[], { count: number }][])[0][1]).toEqual({ count: 1_000, atLeast: false });
    });

    it('a closure between two atoms is walked from its bound sources, not filtered over their product, in either atom order', () => {
        // H() ← A(x), B(y), CLOSURE(E, x, y) over n disjoint edges s_i → t_i: the product of A and B is n², the reach n.
        const program = (order: 'AB' | 'BA') =>
            compiled({
                version: 1,
                inputs: [
                    { name: 'A', columns: ['n'], kind: 'CLOSED' },
                    { name: 'B', columns: ['n'], kind: 'CLOSED' },
                    { name: 'E', columns: ['n', 'n'], kind: 'CLOSED' },
                ],
                rules: [{ head: { rel: 'H', args: ['x'] }, body: [...(order === 'AB' ? [atom('A', 'x'), atom('B', 'y')] : [atom('B', 'y'), atom('A', 'x')]), { kind: 'CLOSURE', rel: 'E', from: 'x', to: 'y' }] }],
            });
        const disjoint = (n: number): EvaluationInput => ({
            relations: {
                A: { tuples: Array.from({ length: n }, (_, i) => [`s${pad(i)}`]) },
                B: { tuples: Array.from({ length: n }, (_, i) => [`t${pad(i)}`]) },
                E: { tuples: Array.from({ length: n }, (_, i) => [`s${pad(i)}`, `t${pad(i)}`]) },
            },
        });
        for (const order of ['AB', 'BA'] as const) {
            const work = [500, 1_000, 2_000, 4_000].map((n) => {
                const h = evaluate(program(order), disjoint(n)).heads[0];
                expect({ order, n, truncation: h.truncation, tuples: h.tuples.length }).toEqual({ order, n, truncation: null, tuples: n });
                expect({ order, n, linear: h.work <= 60 * n }).toEqual({ order, n, linear: true });
                return h.work;
            });
            for (let i = 1; i < work.length; i++) expect({ order, ratio: work[i] / work[i - 1] < 2.3 }).toEqual({ order, ratio: true });
        }
    });

    it('a story-order constraint over a hub (a closure between two occurrences) is linear on the request path', () => {
        // The shape input-shape compiles a STORY BEFORE to: H(d) ← Occ(o1, depart), Who(o1, d), Occ(o2, return),
        // Who(o2, d), CLOSURE(StoryBefore, o1, o2), every occurrence about one entity and each depart citing its return.
        const p = compiled({
            version: 1,
            inputs: [
                { name: 'Occ', columns: ['occ', 'code'], kind: 'CLOSED' },
                { name: 'Who', columns: ['occ', 'entity'], kind: 'CLOSED' },
                { name: 'StoryBefore', columns: ['occ', 'occ'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'H', args: ['d'] }, body: [atom('Occ', 'o1', { const: 'depart' }), atom('Who', 'o1', 'd'), atom('Occ', 'o2', { const: 'return' }), atom('Who', 'o2', 'd'), { kind: 'CLOSURE', rel: 'StoryBefore', from: 'o1', to: 'o2' }] }],
        });
        const story = (n: number): EvaluationInput => {
            const occ = Array.from({ length: n }, (_, i) => [`o${pad(i)}`, i % 2 === 0 ? 'depart' : 'return']);
            return {
                relations: {
                    Occ: { tuples: occ },
                    Who: { tuples: occ.map(([o]) => [o, 'dante']) },
                    StoryBefore: { tuples: Array.from({ length: n / 2 }, (_, k) => [`o${pad(2 * k)}`, `o${pad(2 * k + 1)}`]) },
                },
            };
        };
        const work = [400, 800, 1_600, 3_200].map((n) => {
            const e = evaluate(p, story(n), { mode: 'REQUEST' });
            expect({ n, truncation: e.heads[0].truncation }).toEqual({ n, truncation: null });
            expect(answer(e, 'H', ['dante'])).toMatchObject({ value: 'TRUE', support: { count: n / 2, atLeast: false } });
            expect({ n, linear: e.heads[0].work <= 60 * n }).toEqual({ n, linear: true });
            return e.heads[0].work;
        });
        for (let i = 1; i < work.length; i++) expect(work[i] / work[i - 1]).toBeLessThan(2.3);
    });

    it('a closure that generates its target semi-joins the pairs with every atom naming the target before it joins them', () => {
        // H(x, z) ← A(x, z), B(y), CLOSURE(E, x, y): each x has K z's and reaches K nodes, one of them in B. Unreduced, the
        // (x, y) pairs meet A's K rows of each x: n·K² rows. Semi-joined with B first, one pair an x: n·K, the output.
        const K = 20;
        const p = compiled({
            version: 1,
            inputs: [
                { name: 'A', columns: ['n', 'z'], kind: 'CLOSED' },
                { name: 'B', columns: ['n'], kind: 'CLOSED' },
                { name: 'E', columns: ['n', 'n'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'H', args: ['x', 'z'] }, body: [atom('A', 'x', 'z'), atom('B', 'y'), { kind: 'CLOSURE', rel: 'E', from: 'x', to: 'y' }] }],
        });
        const input = (n: number): EvaluationInput => ({
            relations: {
                A: { tuples: Array.from({ length: n * K }, (_, i) => [`x${pad(Math.floor(i / K))}`, `z${pad(i % K)}`]) },
                B: { tuples: Array.from({ length: n }, (_, i) => [`m${pad(i)}.${pad(0)}`]) },
                E: { tuples: Array.from({ length: n * K }, (_, i) => [`x${pad(Math.floor(i / K))}`, `m${pad(Math.floor(i / K))}.${pad(i % K)}`]) },
            },
        });
        for (const [mode, sizes] of [
            ['JOB', [200, 400, 800]],
            ['REQUEST', [100, 200, 400]],
        ] as const) {
            const work = sizes.map((n) => {
                const h = evaluate(p, input(n), { mode }).heads[0];
                const facts = 2 * n * K + n + h.tuples.length;
                expect({ mode, n, truncation: h.truncation, tuples: h.tuples.length, linear: h.work <= 18 * facts }).toEqual({ mode, n, truncation: null, tuples: n * K, linear: true });
                return h.work;
            });
            for (let i = 1; i < work.length; i++) expect({ mode, ratio: work[i] / work[i - 1] < 2.1 }).toEqual({ mode, ratio: true });
        }
        // A hub source: 600 x's each on one node that reaches 600, one of which is in B. Unreduced, 600 × 600 rows pass
        // the join cap; reduced, one pair meets the 600 x's.
        const hub = compiled({
            version: 1,
            inputs: [
                { name: 'A', columns: ['x', 'n'], kind: 'CLOSED' },
                { name: 'E', columns: ['n', 'n'], kind: 'CLOSED' },
                { name: 'B', columns: ['n'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x', 's'), { kind: 'CLOSURE', rel: 'E', from: 's', to: 't' }, atom('B', 't')] }],
        });
        const h = evaluate(hub, {
            relations: {
                A: { tuples: Array.from({ length: 600 }, (_, i) => [`x${pad(i)}`, 'hub']) },
                E: { tuples: Array.from({ length: 600 }, (_, i) => ['hub', `n${pad(i)}`]) },
                B: { tuples: [[`n${pad(0)}`]] },
            },
        }).heads[0];
        expect({ truncation: h.truncation, tuples: h.tuples.length, linear: h.work <= 40 * 1_800 }).toEqual({ truncation: null, tuples: 600, linear: true });
    });

    it('a node’s children are joined smallest reduced atom first: a filter one of them brings meets the parent before the large ones multiply it', () => {
        // H(x, y, b, d) ← A(x, y), D(x, d), B(x, b), C(y, c), BEFORE(c, x): A is the root, with D (2n), B (10n) and C (n)
        // its children, written in that order. C brings c, and BEFORE(c, x) keeps one x in a hundred. Joined first, C
        // keeps the intermediate at n rows; joined in written order or largest first, it is 20n before C cuts it.
        const p = compiled({
            version: 1,
            inputs: [
                { name: 'A', columns: ['e', 'f'], kind: 'CLOSED' },
                { name: 'D', columns: ['e', 'g'], kind: 'CLOSED' },
                { name: 'B', columns: ['e', 'g'], kind: 'CLOSED' },
                { name: 'C', columns: ['f', 'e'], kind: 'CLOSED' },
            ],
            ranks: [{ name: 'Pos', domain: 'e', kind: 'CLOSED' }],
            orders: { TELLING: 'Pos' },
            rules: [{ head: { rel: 'H', args: ['x', 'y', 'b', 'd'] }, body: [atom('A', 'x', 'y'), atom('D', 'x', 'd'), atom('B', 'x', 'b'), atom('C', 'y', 'c'), { kind: 'BEFORE', a: 'c', b: 'x', order: 'TELLING' }] }],
        });
        const n = 2_000;
        const entries = Array.from({ length: n }, (_, i) => [
            { key: `x${pad(i)}`, rank: 2 * i + 1 },
            { key: `c${pad(i)}`, rank: i % 100 === 0 ? 2 * i : 2 * i + 2 },
        ]).flat();
        const input: EvaluationInput = {
            relations: {
                A: { tuples: Array.from({ length: n }, (_, i) => [`x${pad(i)}`, `y${pad(i)}`]) },
                D: { tuples: Array.from({ length: 2 * n }, (_, i) => [`x${pad(Math.floor(i / 2))}`, `d${i % 2}`]) },
                B: { tuples: Array.from({ length: 10 * n }, (_, i) => [`x${pad(Math.floor(i / 10))}`, `b${pad(i % 10)}`]) },
                C: { tuples: Array.from({ length: n }, (_, i) => [`y${pad(i)}`, `c${pad(i)}`]) },
            },
            ranks: { Pos: { entries } },
        };
        expect(p.rules[0].joinTree).toEqual([
            { item: 1, parent: 0 },
            { item: 2, parent: 0 },
            { item: 0, parent: 3 },
        ]);
        // Under a join cap of 5n, the largest intermediate smallest-first: what B makes of C's survivors (20 × 10 × 2).
        const e = evaluate(p, input, { caps: { joinRows: 5 * n } });
        expect(e.heads[0].truncation).toBeNull();
        expect(e.heads[0].tuples.length).toBe((n / 100) * 10 * 2);
        expect(e.heads[0].work).toBeLessThan(400_000);
    });

    it('a recursive round never rewrites the whole head: a chain’s reachability grows with its output, not its rounds times its output', () => {
        // R(x, y) ← E(x, y); R(x, z) ← R(x, y), E(y, z) over a chain of L edges: L rounds, L(L + 1)/2 tuples. Each round
        // reads the last round's run and E whole (L rows: the delta bounds only the atom it is) and adds its own run;
        // rewriting the head every round would cost about L³/6.
        const p = compiled({
            version: 1,
            inputs: [{ name: 'E', columns: ['n', 'n'], kind: 'CLOSED' }],
            rules: [
                { head: { rel: 'R', args: ['x', 'y'] }, body: [atom('E', 'x', 'y')] },
                { head: { rel: 'R', args: ['x', 'z'] }, body: [atom('R', 'x', 'y'), atom('E', 'y', 'z')] },
            ],
        });
        const chain = (L: number): EvaluationInput => ({ relations: { E: { tuples: Array.from({ length: L }, (_, i) => [`n${pad(i)}`, `n${pad(i + 1)}`]) } } });
        const work = [100, 200, 250].map((L) => {
            const h = evaluate(p, chain(L)).heads[0];
            expect({ L, truncation: h.truncation, tuples: h.tuples.length }).toEqual({ L, truncation: null, tuples: (L * (L + 1)) / 2 });
            expect({ L, perTuple: h.work / h.tuples.length <= 120 }).toEqual({ L, perTuple: true });
            return h.work;
        });
        // Doubling L quadruples the output: the work follows it (a log factor beside it), not the eightfold of L³.
        expect(work[1] / work[0]).toBeLessThan(5);
    });

    it('a closure’s true-or-unknown pass walks each source once when its relation has no unknown edge, and twice when it has one', () => {
        // H(x, y) ← S(x), CLOSURE(E, x, y), NOT X(y): a NOT over an extracted relation sends the rule through the
        // true-or-unknown pass too. With no unknown edge in E both modes walk one graph, so the pass walks it once.
        const p = compiled({
            version: 1,
            inputs: [
                { name: 'S', columns: ['n'], kind: 'CLOSED' },
                { name: 'E', columns: ['n', 'n'], kind: 'CLOSED' },
                { name: 'M', columns: ['n', 'n'], kind: 'CLOSED' },
                { name: 'X', columns: ['n'], kind: 'EXTRACTED' },
            ],
            rules: [
                { head: { rel: 'Edge', args: ['a', 'b'] }, body: [atom('E', 'a', 'b')] },
                // An unknown edge: an M edge whose target the extracted X might hold.
                { head: { rel: 'Edge', args: ['a', 'b'] }, body: [atom('M', 'a', 'b'), { kind: 'NOT', items: [atom('X', 'b')] }] },
                { head: { rel: 'Plain', args: ['x', 'y'] }, body: [atom('S', 'x'), { kind: 'CLOSURE', rel: 'E', from: 'x', to: 'y' }, { kind: 'NOT', items: [atom('X', 'y')] }] },
                { head: { rel: 'Mixed', args: ['x', 'y'] }, body: [atom('S', 'x'), { kind: 'CLOSURE', rel: 'Edge', from: 'x', to: 'y' }, { kind: 'NOT', items: [atom('X', 'y')] }] },
            ],
        });
        const tree = Array.from({ length: 2_000 }, (_, i) => [`n${pad(i >> 1)}`, `n${pad(i + 1)}`]);
        const input = (withM: boolean): EvaluationInput => ({
            relations: { S: { tuples: [[`n${pad(0)}`]] }, E: { tuples: tree }, M: { tuples: withM ? [[`n${pad(0)}`, 'q']] : [] }, X: { tuples: [['zz']], coverage: { units: [{ key: 'u', state: 'READ' }] } } },
        });
        const plainOnly = compiled({ ...p.source, rules: p.source.rules.filter((r) => r.head.rel === 'Plain') });
        const plain = evaluate(plainOnly, input(false));
        expect(plain.heads[0].unknown.length).toBe(2_000);
        // The true pass walks n0 once and the true-or-unknown pass once more: two walks, not three.
        expect(plain.stats.walks).toBe(2);
        const mixedOnly = compiled({ ...p.source, rules: p.source.rules.filter((r) => r.head.rel !== 'Plain') });
        const mixed = evaluate(mixedOnly, input(true));
        expect(mixed.heads.find((h) => h.name === 'Mixed')!.unknown.length).toBe(2_001);
        // Edge has an unknown edge: the true-or-unknown pass walks its true edges and all its edges.
        expect(mixed.stats.walks).toBe(3);
    });

    it('a cyclic rule runs under its cap, and the cap it reaches is named CYCLIC_RULE', () => {
        const triangle = compiled({
            version: 1,
            inputs: [{ name: 'E', columns: ['n', 'n'], kind: 'CLOSED' }],
            rules: [{ head: { rel: 'T', args: ['x', 'y', 'z'] }, body: [atom('E', 'x', 'y'), atom('E', 'y', 'z'), atom('E', 'z', 'x')] }],
        });
        const n = 60;
        const dense = { relations: { E: { tuples: Array.from({ length: n * n }, (_, k) => [`n${pad(Math.floor(k / n))}`, `n${pad(k % n)}`]) } } };
        const e = evaluate(triangle, dense, { mode: 'REQUEST' });
        expect(e.heads[0].truncation).toEqual({ reason: 'CYCLIC_RULE' });
        const small = evaluate(triangle, { relations: { E: { tuples: [['a', 'b'], ['b', 'c'], ['c', 'a']] } } });
        expect(small.heads[0].truncation).toBeNull();
        expect(small.heads[0].tuples.map((t) => t.keys)).toEqual([['a', 'b', 'c'], ['b', 'c', 'a'], ['c', 'a', 'b']]);
    });
    it('is NOT linear for an acyclic body that is not free-connex: the Aunt rule holds a row per (x, y, z) before y is summed, and joinRows caps them', () => {
        // Sister(x, y) and Parent(y, z), each complete over n × n: the input and the answer are n² each, the join n³.
        const aunt = compiled({
            version: 1,
            inputs: [
                { name: 'Sister', columns: ['p', 'p'], kind: 'CLOSED' },
                { name: 'Parent', columns: ['p', 'p'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'Aunt', args: ['x', 'z'] }, body: [atom('Sister', 'x', 'y'), atom('Parent', 'y', 'z')] }],
        });
        const input = (n: number): EvaluationInput => {
            const pairs = (a: string, b: string) => Array.from({ length: n * n }, (_, k) => [`${a}${pad(Math.floor(k / n))}`, `${b}${pad(k % n)}`]);
            return { relations: { Sister: { tuples: pairs('x', 'y') }, Parent: { tuples: pairs('y', 'z') } } };
        };
        const n = 30;
        const e = evaluate(aunt, input(n));
        expect(e.heads[0].truncation).toBeNull();
        expect(e.heads[0].tuples.length).toBe(n * n);
        expect(e.heads[0].tuples[0].support).toEqual({ count: n, atLeast: false });
        // Past input plus output: the intermediate rows are in the work.
        expect(e.heads[0].work).toBeGreaterThan(n * n * n);
        // On the request path the same join passes joinRows (25,000 < 27,000): truncated, and UNKNOWN past the cut.
        const r = evaluate(aunt, input(n), { mode: 'REQUEST' });
        expect(r.heads[0].truncation).toEqual({ reason: 'JOIN_ROWS' });
        expect(answer(r, 'Aunt', [`x${pad(n - 1)}`, `z${pad(n - 1)}`]).value).not.toBe('FALSE');
    });
});

describe('work is counted exactly', () => {
    const p = compiled({
        version: 1,
        inputs: [{ name: 'A', columns: ['e'], kind: 'CLOSED' }],
        ranks: [{ name: 'Unused', domain: 'e', kind: 'CLOSED' }],
        rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x')] }],
    });
    const run = (tuples: string[][], entries: number) => evaluate(p, { relations: { A: { tuples } }, ranks: { Unused: { entries: Array.from({ length: entries }, (_, i) => ({ key: `a${pad(i)}`, rank: i })) } } }).stats.work;
    const rows = Array.from({ length: 50 }, (_, i) => [`a${pad(i)}`]);

    it('loading reads every row given in each of its passes, duplicates included, and every rank entry given', () => {
        // A row given is checked, placed by the sort and read in key order (where a duplicate is dropped): 3 units.
        expect(run([...rows, ...rows.slice(0, 7)], 0) - run(rows, 0)).toBe(3 * 7);
        // A rank entry given is checked, placed by the sort of its keys and read in that order; a kept one's key is an
        // occurrence of its domain, placed by the domain's sort and read once in that order, and its rank is written
        // into its typed array: 6 units (these keys are the rows' own, so the domain's distinct keys are the same).
        expect(run(rows, 30) - run(rows, 0)).toBe(6 * 30);
        // A row past the input's cap is checked and sorted too (the cut is found by reading one past it), and never kept.
        const capped = (n: number) => evaluate(p, { relations: { A: { tuples: rows.slice(0, n), cap: 10 } }, ranks: { Unused: { entries: [] } } }).stats.work;
        expect(capped(12) - capped(11)).toBe(2);
    });

    it('a building step that does not fit loading’s allowance is not taken: an input given far past its cap is checked, never sorted', () => {
        // 200,000 rows given to an input capped at 10, under an allowance of 1,000 beside what the caps admit: every row is
        // checked (a malformed one is refused wherever it is), and the sort of them all, which only rows past the cap
        // pay for, is refused before it starts. Every head says WORK; the work spent is loading's allowance at most.
        const p = compiled({
            version: 1,
            inputs: [
                { name: 'E', columns: ['n', 'm'], kind: 'CLOSED' },
                { name: 'T', columns: ['n'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('T', 'x'), atom('E', 'x', 'y')] }],
        });
        const caps = { inputRows: 10, work: 1_000 };
        const input: EvaluationInput = { relations: { E: { tuples: Array.from({ length: 200_000 }, (_, i) => [`n${pad(i)}`, `m${pad(i)}`]) }, T: { tuples: [[`n${pad(0)}`]] } } };
        const e = evaluate(p, input, { caps });
        expect(e.heads.map((h) => h.truncation)).toEqual([{ reason: 'WORK' }]);
        expect(e.stats.work).toBeLessThanOrEqual(loadWorkBound(p, input, { ...TL_JOB_CAPS, ...caps }) + caps.work);
        // A malformed row past the cap is still found.
        const bad: EvaluationInput = { relations: { ...input.relations, E: { tuples: [...input.relations.E.tuples, ['n', '']] } } };
        expect(() => evaluate(p, bad, { caps })).toThrow(TypeError);
    });

    it('a coverage of many units READ is checked whole and costs no allowance past it: its relation’s head is decided', () => {
        // 5,000 units, every one READ, for an input of 3 rows capped at 10: the check of each unit is loading's own,
        // counted in its allowance however many there are, so the head is decided over a COMPLETE read.
        const p = compiled({
            version: 1,
            inputs: [{ name: 'A', columns: ['e'], kind: 'EXTRACTED' }],
            rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x')] }],
        });
        const caps = { inputRows: 10, work: 1_000 };
        const input: EvaluationInput = {
            relations: { A: { tuples: [['a'], ['b'], ['c']], coverage: { units: Array.from({ length: 5_000 }, (_, i) => ({ key: `u${pad(i)}`, state: 'READ' as const })) } } },
        };
        const e = evaluate(p, input, { caps });
        expect(e.heads[0].truncation).toBeNull();
        expect(e.inputs).toEqual([expect.objectContaining({ name: 'A', coverage: 'COMPLETE', rows: 3 })]);
        expect(answer(e, 'H', ['a']).value).toBe('TRUE');
        expect(answer(e, 'H', ['z']).value).toBe('NOT_FOUND');
        // Uncovered units past the cap are a sort the caps never admit: refused before it starts, by WORK.
        const cut: EvaluationInput = { relations: { A: { tuples: [['a']], coverage: { units: Array.from({ length: 5_000 }, (_, i) => ({ key: `u${pad(i)}`, state: 'CUT' as const })) } } } };
        const c = evaluate(p, cut, { caps });
        expect(c.heads[0].truncation).toEqual({ reason: 'WORK' });
        expect(c.stats.work).toBeLessThanOrEqual(loadWorkBound(p, cut, { ...TL_JOB_CAPS, ...caps }) + caps.work);
    });

    it('a key is bounded: one past TL_KEY_MAX_CHARS characters is refused in a row, a rank entry and a coverage unit, so one comparison is bounded too', () => {
        const p = compiled({
            version: 1,
            inputs: [{ name: 'A', columns: ['e'], kind: 'EXTRACTED' }],
            ranks: [{ name: 'Order', domain: 'e', kind: 'CLOSED' }],
            rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x')] }],
        });
        const longest = 'k'.repeat(TL_KEY_MAX_CHARS);
        const over = 'k'.repeat(TL_KEY_MAX_CHARS + 1);
        const input = (row: string, entry: string, unit: string): EvaluationInput => ({
            relations: { A: { tuples: [[row]], coverage: { units: [{ key: unit, state: 'READ' }] } } },
            ranks: { Order: { entries: [{ key: entry, rank: 0 }] } },
        });
        expect(answer(evaluate(p, input(longest, longest, longest)), 'H', [longest]).value).toBe('TRUE');
        expect(() => evaluate(p, input(over, longest, longest))).toThrow(new TypeError(`tensor-logic: a tuple of "A" is not 1 keys of 1 to ${TL_KEY_MAX_CHARS} characters`));
        expect(() => evaluate(p, input(longest, over, longest))).toThrow(new TypeError(`tensor-logic: an entry of "Order" has no key of 1 to ${TL_KEY_MAX_CHARS} characters`));
        expect(() => evaluate(p, input(longest, longest, over))).toThrow(new TypeError(`tensor-logic: a coverage unit of "A" has no key of 1 to ${TL_KEY_MAX_CHARS} characters`));
        expect(() => evaluate(p, input(longest, longest, ''))).toThrow(TypeError);
        // A program's constant is bounded by the same number.
        const constant = (k: string) => compile({ version: 1, inputs: [{ name: 'A', columns: ['e'], kind: 'CLOSED' }], rules: [{ head: { rel: 'H', args: [] }, body: [{ kind: 'ATOM', rel: 'A', args: [{ const: k }] }] }] });
        expect(constant(longest).ok).toBe(true);
        expect(constant(over).ok).toBe(false);
    });

    it('loading’s allowance is what the caps admit: an input of cap + 1 rows always loads, and one given far past it spends the allowance and truncates every head', () => {
        // The bound is exact: an input at the caps' worst (every row and entry read, one repeated, units all uncovered,
        // past SORT_RUN so merges count) spends exactly what `loadWorkBound` allows it.
        const p2 = compiled({
            version: 1,
            inputs: [
                { name: 'A', columns: ['e', 'f'], kind: 'EXTRACTED' },
                { name: 'B', columns: ['f'], kind: 'CLOSED' },
            ],
            ranks: [{ name: 'Order', domain: 'e', kind: 'CLOSED' }],
            rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x', 'y'), atom('B', 'y')] }],
        });
        const caps = { ...TL_JOB_CAPS, inputRows: 40_000 };
        const worst: EvaluationInput = {
            relations: {
                A: {
                    tuples: [...Array.from({ length: 40_000 }, (_, i) => [`a${pad(i)}`, `f${pad(i)}`]), [`a${pad(0)}`, `f${pad(0)}`]],
                    coverage: { units: Array.from({ length: 40_001 }, (_, i) => ({ key: `u${pad(i % 40_000)}`, state: 'CUT' as const })) },
                },
                B: { tuples: [...Array.from({ length: 40_000 }, (_, i) => [`f${pad(i)}`]), [`f${pad(7)}`]] },
            },
            ranks: { Order: { entries: [...Array.from({ length: 40_000 }, (_, i) => ({ key: `a${pad(i)}`, rank: i })), { key: `a${pad(3)}`, rank: 3 }] } },
        };
        let read = 0;
        driven(loadSteps(p2, worst, caps, { read: (n) => ((read += n), false), hold: () => true, release: () => undefined }));
        expect(read).toBe(loadWorkBound(p2, worst, caps));
        // A JOB input of 250,000 binary rows (every key distinct) loads, and a one-row head over it is decided.
        const one = compiled({
            version: 1,
            inputs: [
                { name: 'E', columns: ['n', 'm'], kind: 'CLOSED' },
                { name: 'T', columns: ['n'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('T', 'x'), atom('E', 'x', { const: `m${pad(0)}` })] }],
        });
        const big = (n: number): EvaluationInput => ({ relations: { E: { tuples: Array.from({ length: n }, (_, i) => [`n${pad(i)}`, `m${pad(i)}`]) }, T: { tuples: [[`n${pad(0)}`]] } } });
        const job = evaluate(one, big(TL_JOIN_ROWS_MAX));
        expect({ truncation: job.heads[0].truncation, h: answer(job, 'H', [`n${pad(0)}`]).value }).toEqual({ truncation: null, h: 'TRUE' });
        // The request path: two binary inputs of 25,000 rows each.
        const two = compiled({
            version: 1,
            inputs: [
                { name: 'E', columns: ['n', 'm'], kind: 'CLOSED' },
                { name: 'F', columns: ['n', 'm'], kind: 'CLOSED' },
                { name: 'T', columns: ['n'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('T', 'x'), atom('E', 'x', { const: `m${pad(0)}` })] }],
        });
        const pair = (n: number): EvaluationInput => ({
            relations: {
                E: { tuples: Array.from({ length: n }, (_, i) => [`n${pad(i)}`, `m${pad(i)}`]) },
                F: { tuples: Array.from({ length: n }, (_, i) => [`p${pad(i)}`, `q${pad(i)}`]) },
                T: { tuples: [[`n${pad(0)}`]] },
            },
        });
        const request = evaluate(two, pair(TL_REQUEST_JOIN_ROWS_MAX), { mode: 'REQUEST' });
        expect({ truncation: request.heads[0].truncation, h: answer(request, 'H', [`n${pad(0)}`]).value }).toEqual({ truncation: null, h: 'TRUE' });
        // Given far past its cap, an input spends loading's allowance: every head says WORK, and none reads FALSE.
        const small = { inputRows: 10, work: 1_000 };
        const over = evaluate(two, { relations: { E: { tuples: Array.from({ length: 2_000 }, (_, i) => [`n${pad(i)}`, `m${pad(i)}`]) }, F: { tuples: [] }, T: { tuples: [[`n${pad(0)}`]] } } }, { caps: small });
        expect(over.heads.map((h) => h.truncation)).toEqual([{ reason: 'WORK' }]);
        expect(answer(over, 'H', [`n${pad(5)}`]).value).toBe('UNKNOWN');
        // And just past its cap it is cut, not spent: the head is decided over what was kept.
        const cut = evaluate(two, { relations: { E: { tuples: Array.from({ length: 11 }, (_, i) => [`n${pad(i)}`, `m${pad(i)}`]) }, F: { tuples: [] }, T: { tuples: [[`n${pad(0)}`]] } } }, { caps: small });
        expect(cut.heads[0].truncation).toBeNull();
    });

    it('every step of a closure’s path is a probe: a chain’s paths are quadratic in it, and so is the work', () => {
        const closure = compiled({
            version: 1,
            inputs: [
                { name: 'E', columns: ['n', 'n'], kind: 'CLOSED' },
                { name: 'S', columns: ['n'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'C', args: ['y'] }, body: [atom('S', 'x'), { kind: 'CLOSURE', rel: 'E', from: 'x', to: 'y' }] }],
        });
        const chain = (n: number) => evaluate(closure, { relations: { E: { tuples: Array.from({ length: n }, (_, i) => [`n${pad(i)}`, `n${pad(i + 1)}`]) }, S: { tuples: [['n0000000']] } } });
        const small = chain(100);
        const large = chain(200);
        const steps = (e: Evaluation) => e.heads[0].tuples.reduce((sum, t) => sum + t.witness.paths[0].nodes.length - 1, 0);
        expect([steps(small), steps(large)]).toEqual([(100 * 101) / 2, (200 * 201) / 2]);
        // The paths' steps are in the work: their growth (Σ k, four times over) is all the work grows by beyond linear.
        expect(large.heads[0].work - small.heads[0].work).toBeGreaterThanOrEqual(steps(large) - steps(small));
    });

    it('a head built is counted by what it copies: a unit for each row and each element of its witness and its paths', () => {
        // H(x, y) ← S(x), CLOSURE(E, x, y) over a chain from every node: L(L + 1)/2 rows whose paths grow with the
        // distance. Each row a head keeps costs one unit for itself, one per binding value and one per path element it
        // copies (the item, the length and each node); its paths were walked back a probe a step before. Those charges
        // alone are a floor the head's work cannot be under, whatever else it spends.
        const closure = compiled({
            version: 1,
            inputs: [
                { name: 'E', columns: ['n', 'n'], kind: 'CLOSED' },
                { name: 'S', columns: ['n'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'H', args: ['x', 'y'] }, body: [atom('S', 'x'), { kind: 'CLOSURE', rel: 'E', from: 'x', to: 'y' }] }],
        });
        const L = 80;
        const nodes = Array.from({ length: L + 1 }, (_, i) => `n${pad(i)}`);
        const e = evaluate(closure, { relations: { E: { tuples: Array.from({ length: L }, (_, i) => [nodes[i], nodes[i + 1]]) }, S: { tuples: nodes.map((n) => [n]) } } });
        const h = e.heads[0];
        expect({ truncation: h.truncation, rows: h.tuples.length }).toEqual({ truncation: null, rows: (L * (L + 1)) / 2 });
        let copied = 0;
        let walkedBack = 0;
        for (const t of h.tuples) {
            copied += 1 + t.witness.binding.length;
            for (const p of t.witness.paths) {
                copied += 2 + p.nodes.length;
                walkedBack += p.nodes.length;
            }
        }
        expect(h.work).toBeGreaterThanOrEqual(copied + walkedBack);
    });
});

describe('evaluateYielding', () => {
    const p = compiled({
        version: 1,
        inputs: [
            { name: 'A', columns: ['e'], kind: 'CLOSED' },
            { name: 'B', columns: ['f'], kind: 'CLOSED' },
        ],
        rules: [{ head: { rel: 'Pairs', args: ['x', 'y'] }, body: [atom('A', 'x'), atom('B', 'y')] }],
    });
    const input = { relations: { A: { tuples: Array.from({ length: 300 }, (_, i) => [`a${pad(i)}`]) }, B: { tuples: Array.from({ length: 300 }, (_, i) => [`b${pad(i)}`]) } } };

    it('gives the event loop back every TL_YIELD_EVERY_WORK units and answers what evaluate answers', async () => {
        let pauses = 0;
        const yielded = await evaluateYielding(p, input, { yieldToEventLoop: async () => void pauses++ });
        const sync = evaluate(p, input);
        expect(yielded.heads).toEqual(sync.heads);
        expect(yielded.stats.work).toBe(sync.stats.work);
        const most = Math.floor(sync.stats.work / TL_YIELD_EVERY_WORK);
        expect(pauses).toBe(yielded.stats.yields);
        expect(pauses).toBeLessThanOrEqual(most);
        expect(pauses).toBeGreaterThanOrEqual(Math.floor(most * 0.9));
        expect(most).toBeGreaterThan(5);
    });

    it('formatting the answer is counted by the elements it writes: heads of long paths give the event loop back while they are formatted', async () => {
        // Five closure heads over 30 chains of 25 edges: about 50,000 tuples, each of whose witness carries its path.
        const heads = 5;
        const chains = 30;
        const length = 25;
        const program = compiled({
            version: 1,
            inputs: [
                { name: 'S', columns: ['n'], kind: 'CLOSED' },
                { name: 'E', columns: ['n', 'n'], kind: 'CLOSED' },
            ],
            rules: Array.from({ length: heads }, (_, h) => ({ head: { rel: `C${h}`, args: ['x', 'y'] }, body: [atom('S', 'x'), { kind: 'CLOSURE' as const, rel: 'E', from: 'x', to: 'y' }] })),
        });
        const S: string[][] = [];
        const E: string[][] = [];
        for (let k = 0; k < chains; k++) {
            for (let i = 0; i <= length; i++) S.push([`c${pad(k)}.${pad(i)}`]);
            for (let i = 0; i < length; i++) E.push([`c${pad(k)}.${pad(i)}`, `c${pad(k)}.${pad(i + 1)}`]);
        }
        let answering = 0;
        const e = await evaluateYielding(program, { relations: { S: { tuples: S }, E: { tuples: E } } }, { mode: 'REQUEST', yieldToEventLoop: async (phase) => void (phase === 'ANSWERING' && answering++) });
        expect(e.heads.every((h) => h.truncation === null)).toBe(true);
        let tuples = 0;
        let elements = 0;
        for (const h of e.heads) {
            for (const t of h.tuples) {
                tuples++;
                elements += 1 + t.keys.length + t.witness.binding.length + t.witness.paths.reduce((n, path) => n + path.nodes.length, 0);
            }
        }
        // The paths are most of what is written: a unit a tuple would give the event loop back about once.
        expect(elements).toBeGreaterThan(10 * tuples);
        expect(answering).toBeGreaterThanOrEqual(Math.floor(elements / TL_YIELD_EVERY_WORK) - 1);
        expect(e.stats.longestStretch).toBeLessThanOrEqual(TL_YIELD_EVERY_WORK + TL_SORT_RUN);
    });

    it('the further witnesses’ search gives the event loop back too, through candidates that fail, and answers what the synchronous one does', async () => {
        // Q(x) ← A(x, w), B(y), BEFORE(y, w): a has 20 w's and B 50,000 y's, and only the last y comes before any w (the
        // last). The search for Q(a)'s witnesses tries every (w, y) pair, 999,999 of which fail their comparison: each a
        // probe at least twice (the try, and the check), with no variable left to enter after it.
        const program = compiled({
            version: 1,
            inputs: [
                { name: 'A', columns: ['e', 'n'], kind: 'CLOSED' },
                { name: 'B', columns: ['n'], kind: 'CLOSED' },
            ],
            ranks: [{ name: 'Pos', domain: 'n', kind: 'CLOSED' }],
            orders: { TELLING: 'Pos' },
            rules: [{ head: { rel: 'Q', args: ['x'] }, body: [atom('A', 'x', 'w'), atom('B', 'y'), { kind: 'BEFORE', a: 'y', b: 'w', order: 'TELLING' }] }],
        });
        const ws = 20;
        const ys = 50_000;
        const input: EvaluationInput = {
            relations: { A: { tuples: Array.from({ length: ws }, (_, i) => ['a', `w${pad(i)}`]) }, B: { tuples: Array.from({ length: ys }, (_, j) => [`y${pad(j)}`]) } },
            ranks: {
                Pos: {
                    entries: [
                        ...Array.from({ length: ws }, (_, i) => ({ key: `w${pad(i)}`, rank: 10 * i })),
                        ...Array.from({ length: ys }, (_, j) => ({ key: `y${pad(j)}`, rank: j === ys - 1 ? 10 * (ws - 1) - 5 : 1_000_000 + j })),
                    ],
                },
            },
        };
        const phases: string[] = [];
        const yielded = await furtherWitnessesYielding(program, input, 'Q', ['a'], { yieldToEventLoop: async (phase) => void phases.push(phase) });
        expect(yielded).toEqual(furtherWitnesses(program, input, 'Q', ['a']));
        expect(yielded).toEqual({ status: 'OK', witnesses: [], cut: null });
        // The failing candidates alone are 2 × 20 × 50,000 units: a chance to yield every TL_YIELD_EVERY_WORK of them.
        expect(phases.filter((ph) => ph === 'SEARCHING').length).toBeGreaterThanOrEqual(Math.floor((2 * ws * ys) / TL_YIELD_EVERY_WORK) - 1);
    });

    it('lets a timer run while it evaluates', async () => {
        let finished = false;
        let sawUnfinished = false;
        setTimeout(() => {
            sawUnfinished = !finished;
        }, 0);
        await evaluateYielding(p, input);
        finished = true;
        expect(sawUnfinished).toBe(true);
    });
});

describe('no step between two chances to yield is long, and no typed array is allocated before it is held', () => {
    const drive = <T>(gen: Generator<void, T>): T => {
        for (;;) {
            const step = gen.next();
            if (step.done) return step.value;
        }
    };
    const closure = (from: string, rel: string, to: string): BodyItem => ({ kind: 'CLOSURE', rel, from, to });
    const big = compiled({
        version: 1,
        inputs: [
            { name: 'A', columns: ['e', 'f'], kind: 'CLOSED' },
            { name: 'B', columns: ['f'], kind: 'CLOSED' },
        ],
        rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x', 'y'), atom('B', 'y')] }],
    });
    // 240,000 rows given in an order the sort must undo, a small join, a small answer.
    const bigInput = (n: number): EvaluationInput => ({
        relations: { A: { tuples: Array.from({ length: n }, (_, i) => [`a${pad((i * 7919) % n)}`, `f${pad(i % 50)}`]), cap: n }, B: { tuples: [[`f${pad(3)}`]] } },
    });
    const star = compiled({
        version: 1,
        inputs: [
            { name: 'E', columns: ['e', 'e'], kind: 'CLOSED' },
            { name: 'S', columns: ['e'], kind: 'CLOSED' },
        ],
        rules: [{ head: { rel: 'R', args: ['y'] }, body: [atom('S', 'x'), closure('x', 'E', 'y')] }],
    });
    // One source with n children: one walk reaching n nodes in one layer, and an answer of n tuples.
    const starInput = (n: number): EvaluationInput => ({ relations: { E: { tuples: Array.from({ length: n }, (_, i) => ['s', `c${pad(n - 1 - i)}`]) }, S: { tuples: [['s']] } } });

    it.each([
        ['loading 240,000 rows', () => evaluateYielding(big, bigInput(240_000), { yieldToEventLoop: async () => void 0 })],
        ['a walk reaching 40,000 nodes and its 40,000-tuple answer', () => evaluateYielding(star, starInput(40_000), { yieldToEventLoop: async () => void 0 })],
    ])('%s spends no more than TL_YIELD_EVERY_WORK + TL_SORT_RUN between two chances to yield', async (_, run) => {
        const e = await run();
        expect(e.stats.work).toBeGreaterThan(10 * TL_YIELD_EVERY_WORK);
        expect(e.stats.yields).toBeGreaterThanOrEqual(Math.floor(e.stats.work / TL_YIELD_EVERY_WORK) - 1);
        expect(e.stats.longestStretch).toBeLessThanOrEqual(TL_YIELD_EVERY_WORK + TL_SORT_RUN);
    });

    it('a yielding evaluation tells its pauses apart: the answer is formatted after every evaluating pause, and yields as well', async () => {
        // A head of 90,000 tuples: formatting it is more than TL_YIELD_EVERY_WORK units of its own.
        const copy = compiled({ version: 1, inputs: [{ name: 'A', columns: ['e'], kind: 'CLOSED' }], rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x')] }] });
        const input: EvaluationInput = { relations: { A: { tuples: Array.from({ length: 90_000 }, (_, i) => [`a${pad(i)}`]) } } };
        const phases: string[] = [];
        const e = await evaluateYielding(copy, input, { yieldToEventLoop: async (phase) => void phases.push(phase) });
        expect(e.heads[0].truncation).toBeNull();
        expect(e.heads[0].tuples.length).toBe(90_000);
        expect(phases.length).toBe(e.stats.yields);
        const firstAnswering = phases.indexOf('ANSWERING');
        expect(firstAnswering).toBeGreaterThan(0);
        expect(phases.slice(firstAnswering).every((ph) => ph === 'ANSWERING')).toBe(true);
        expect(e.stats.longestStretch).toBeLessThanOrEqual(TL_YIELD_EVERY_WORK + TL_SORT_RUN);
    });

    it('loading holds everything it builds before it builds it: it keeps exactly what it holds, and a refused hold, wherever it falls, leaves nothing held but what it returns', () => {
        const p = compiled({
            version: 1,
            inputs: [
                { name: 'A', columns: ['e', 'f'], kind: 'CLOSED' },
                { name: 'B', columns: ['f'], kind: 'EXTRACTED' },
            ],
            ranks: [{ name: 'Order', domain: 'e', kind: 'CLOSED' }],
            rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x', 'y'), atom('B', 'y')] }],
        });
        const input: EvaluationInput = {
            relations: {
                A: { tuples: Array.from({ length: 20_000 }, (_, i) => [`a${pad(i)}`, `f${pad(i % 7)}`]) },
                B: { tuples: [[`f${pad(1)}`], [`f${pad(2)}`]], coverage: { units: [{ key: 'u2', state: 'CUT' }, { key: 'u1', state: 'READ' }, { key: 'u0', state: 'REFUSED' }] } },
            },
            ranks: { Order: { entries: Array.from({ length: 300 }, (_, i) => ({ key: `a${pad(i)}`, rank: i })) } },
        };
        // What a load returns that it keeps: its tables, its ranks, its domains' key lists and its uncovered units.
        const kept = (l: Loaded) =>
            l.inputs.reduce((sum, i) => sum + (i ? i.table.cols.reduce((s, c) => s + c.byteLength, 0) : 0), 0) +
            l.ranks.reduce((sum, r) => sum + r.rankOf.byteLength, 0) +
            l.domainKeys.reduce((sum, keys, d) => sum + (keys.length > 0 || numbered(l, d) ? keyListBytes(keys.length) : 0), 0) +
            l.reports.reduce((sum, r) => sum + (r.uncoveredUnits.length > 0 ? keyListBytes(r.uncoveredUnits.length) : 0), 0);
        const numbered = (l: Loaded, d: number) => !l.refused || l.domainKeys[d].length > 0;
        const meter = (refuseAt: number) => {
            const m = { asked: 0, held: 0, peak: 0, refusedAt: -1 };
            return {
                m,
                meter: {
                    read: () => false,
                    hold: (b: number) => {
                        m.asked++;
                        if (m.asked === refuseAt) return false;
                        m.held += b;
                        m.peak = Math.max(m.peak, m.held);
                        return true;
                    },
                    release: (b: number) => {
                        m.held -= b;
                        expect(m.held).toBeGreaterThanOrEqual(0);
                    },
                },
            };
        };
        const whole = meter(0);
        const l = drive(loadSteps(p, input, TL_JOB_CAPS, whole.meter));
        expect(l.refused).toBe(false);
        expect(l.reports.find((r) => r.name === 'B')!.uncoveredUnits).toEqual(['u0', 'u2']);
        expect(whole.m.held).toBe(l.bytes);
        expect(kept(l)).toBe(l.bytes);
        // The sorts' working arrays were held while they ran: the peak is past what is kept.
        expect(whole.m.peak).toBeGreaterThan(l.bytes + 8 * 20_000);
        // Refuse each hold in turn: nothing more is asked, and only what the load returns is still held.
        for (let k = 1; k <= whole.m.asked; k++) {
            const cut = meter(k);
            const r = drive(loadSteps(p, input, TL_JOB_CAPS, cut.meter));
            expect({ k, refused: r.refused, asked: cut.m.asked, held: cut.m.held }).toEqual({ k, refused: true, asked: k, held: r.bytes });
            // A refused load still knows which domains were given keys: none reads as empty.
            expect(r.domainPopulated).toEqual(l.domainPopulated);
        }
        // Through the engine: every head says BYTES, and the peak never passed the cap.
        const e = evaluate(p, input, { caps: { bytes: Math.floor(whole.m.peak / 2) } });
        expect(e.heads.map((h) => h.truncation)).toEqual([{ reason: 'BYTES' }]);
        expect(e.heads[0].population).toBe('PRESENT');
        expect(e.stats.bytesPeak).toBeLessThanOrEqual(Math.floor(whole.m.peak / 2));
    });

    it('a walk holds each node’s bytes before it reaches it: past the byte cap it stops where it ran out, not after the whole walk', () => {
        const input = starInput(20_000);
        const whole = evaluate(star, input);
        expect(whole.heads[0].truncation).toBeNull();
        const bytes = Math.floor(whole.stats.bytesPeak * 0.6);
        const cut = evaluate(star, input, { caps: { bytes } });
        expect(cut.heads[0].truncation).toEqual({ reason: 'BYTES' });
        expect(cut.stats.bytesPeak).toBeLessThanOrEqual(bytes);
        // The walk stopped at the node it could not hold, well before the whole walk's work was spent.
        expect(cut.heads[0].work).toBeLessThan(whole.heads[0].work / 4);
    });
});
