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
    TL_DERIVED_TUPLES_MAX,
    TL_FIXPOINT_ROUNDS_MAX,
    TL_JOB_CAPS,
    TL_JOIN_ROWS_MAX,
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
import { loadSteps, type Loaded } from '@/lib/tensor-logic/load';

const atom = (rel: string, ...args: (string | { const: string })[]): Extract<BodyItem, { kind: 'ATOM' }> => ({ kind: 'ATOM', rel, args: args.map((a) => (typeof a === 'string' ? { var: a } : a)) });
const pad = (i: number) => String(i).padStart(7, '0');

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
                expect({ order, n, linear: h.work <= 40 * n }).toEqual({ order, n, linear: true });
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
        // A rank entry given is checked, placed by the sort of its keys and read in that order, and a kept one is
        // written into its typed array: 4 units (these keys are the rows' own, so the domain is the same).
        expect(run(rows, 30) - run(rows, 0)).toBe(4 * 30);
        // A row past the input's cap is checked and sorted too (the cut is found by reading one past it), and never kept.
        const capped = (n: number) => evaluate(p, { relations: { A: { tuples: rows.slice(0, n), cap: 10 } }, ranks: { Unused: { entries: [] } } }).stats.work;
        expect(capped(12) - capped(11)).toBe(2);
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

    it('loading holds each typed array before allocating it: what it returns is exactly what it held, and nothing is allocated past a refusal', () => {
        const p = compiled({
            version: 1,
            inputs: [
                { name: 'A', columns: ['e', 'f'], kind: 'CLOSED' },
                { name: 'B', columns: ['f'], kind: 'CLOSED' },
            ],
            ranks: [{ name: 'Order', domain: 'e', kind: 'CLOSED' }],
            rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x', 'y'), atom('B', 'y')] }],
        });
        const input: EvaluationInput = {
            relations: { A: { tuples: Array.from({ length: 1000 }, (_, i) => [`a${pad(i)}`, `f${pad(i % 7)}`]) }, B: { tuples: [[`f${pad(1)}`], [`f${pad(2)}`]] } },
            ranks: { Order: { entries: Array.from({ length: 300 }, (_, i) => ({ key: `a${pad(i)}`, rank: i })) } },
        };
        const typedBytes = (l: Loaded) =>
            l.inputs.reduce((sum, i) => sum + (i ? i.table.cols.reduce((s, c) => s + c.byteLength, 0) : 0), 0) + l.ranks.reduce((sum, r) => sum + r.rankOf.byteLength, 0);
        const granted: number[] = [];
        const whole = drive(loadSteps(p, input, TL_JOB_CAPS, { read: () => false, hold: (b) => (granted.push(b), true) }));
        expect(whole.refused).toBe(false);
        expect(granted.length).toBe(3);
        expect(typedBytes(whole)).toBe(granted.reduce((a, b) => a + b, 0));
        expect(whole.bytes).toBe(typedBytes(whole));
        // The second hold refused: the second relation and the rank are left empty, and nothing more is asked.
        let asked = 0;
        const cut = drive(loadSteps(p, input, TL_JOB_CAPS, { read: () => false, hold: () => ++asked === 1 }));
        expect(cut.refused).toBe(true);
        expect(asked).toBe(2);
        expect(typedBytes(cut)).toBe(granted[0]);
        // Through the engine: every head says BYTES, and the peak never passed the cap.
        const e = evaluate(p, input, { caps: { bytes: granted[0] + granted[1] - 1 } });
        expect(e.heads.map((h) => h.truncation)).toEqual([{ reason: 'BYTES' }]);
        expect(e.stats.bytesPeak).toBeLessThanOrEqual(granted[0] + granted[1] - 1);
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
