/**
 * The bytes the engine counts are exactly the bytes it holds (Phase 8.0, BOUNDS: "The engine also counts the bytes of
 * its typed arrays").
 *
 * `memory.test.ts` samples the heap and can only bound a factor; these hold the count EXACTLY, through
 * `evaluateAudited`, which reads the budget and the arrays after loading and after every stratum:
 *   - what the budget retains is what is alive to retain: loading's tables, ranks and key lists, every head built, and
 *     every adjacency a later stratum still reads (a run, a delta or a merged run given back late, or never, is a leak:
 *     the room it holds is a later head's, which is then cut for nothing);
 *   - each head and each adjacency is counted for the bytes its typed arrays' buffers hold;
 *   - a relation with no unknown row has one adjacency for both modes;
 *   - loading keeps its tables, its ranks and a list of key references per domain and per uncovered list (8 bytes a
 *     reference, a pushed list held with 1.5 × its entries + 16), stated here independently;
 *   - the counted peak of a known load and of a known join is the sum of the arrays held at that moment, a sort's
 *     working room included (a heap sample taken when the event loop is given back never sees a sort's room).
 * Over seeded random programs, recursive and mutually recursive ones among them, under small work and byte caps.
 */
import { compile, evaluate, TL_SORT_RUN, type BodyItem, type EvaluationInput, type Program, type TlCaps } from '@/lib/tensor-logic';
import { evaluateAudited, type AccountingAudit } from '@/lib/tensor-logic/engine';
import { rng } from '../../helpers/random-graph';
import { randomCase, randomHubCase, randomMutualCase, randomPatternCase } from './random-programs';

const atom = (rel: string, ...args: string[]): Extract<BodyItem, { kind: 'ATOM' }> => ({ kind: 'ATOM', rel, args: args.map((a) => ({ var: a })) });

/** A list of n key references built by pushing: 8 bytes a reference, held with 1.5 × its entries + 16 (V8's growth room). */
const listBytes = (n: number) => 8 * (n + (n >> 1) + 16);

/** Every way the audit says the count and the arrays disagree. */
function accountingProblems(audit: AccountingAudit): string[] {
    const problems: string[] = [];
    const loaded = audit.loaded!;
    if (!loaded.refused) {
        let expected = 0;
        for (const input of loaded.inputs) if (input) for (const c of input.table.cols) expected += c.buffer.byteLength;
        for (const r of loaded.ranks) expected += r.rankOf.buffer.byteLength;
        for (const keys of loaded.domainKeys) expected += listBytes(keys.length);
        for (const report of loaded.reports) if (report.uncoveredUnits.length > 0) expected += listBytes(report.uncoveredUnits.length);
        if (loaded.bytes !== expected) problems.push(`loading counted ${loaded.bytes}, holds ${expected}`);
    }
    for (const s of audit.strata) {
        let expected = loaded.bytes;
        for (const h of s.heads) {
            expected += h.counted;
            // An empty head built without the budget (after the budget stopped it) is counted for nothing: its offsets'
            // one element is all it holds.
            const unbudgeted = h.counted === 0 && h.n === 0 && h.held === 4;
            if (h.counted !== h.held && !unbudgeted) problems.push(`stratum ${s.stratum}: head ${h.rel} counted ${h.counted}, holds ${h.held}`);
        }
        for (const a of s.adjacency) {
            expected += a.counted;
            if (a.counted !== a.held) problems.push(`stratum ${s.stratum}: adjacency of ${a.rel} counted ${a.counted}, holds ${a.held}`);
            if (!a.unknownRows && s.adjacency.filter((b) => b.rel === a.rel).length > 1) problems.push(`stratum ${s.stratum}: two adjacencies of ${a.rel}, which has no unknown row`);
        }
        if (s.retained !== expected) problems.push(`stratum ${s.stratum}: retained ${s.retained}, alive ${expected}`);
    }
    return problems;
}

describe('the counted bytes are the bytes held', () => {
    it('over seeded programs under small caps, what the budget retains after every stratum is exactly what is alive', () => {
        const cases = [
            ...Array.from({ length: 100 }, (_, i) => (i % 5 === 0 ? randomHubCase(i + 1) : randomCase(i + 1, { allowEmpty: true }))),
            ...Array.from({ length: 30 }, (_, i) => randomPatternCase(i + 1)),
            ...Array.from({ length: 40 }, (_, i) => randomMutualCase(i + 1)),
        ];
        const problems: string[] = [];
        const tally = { evaluations: 0, strata: 0, truncated: 0, adjacencies: 0 };
        for (const c of cases) {
            const compiled = compile(c.program);
            if (!compiled.ok) continue;
            const full = evaluate(compiled.program, c.input);
            const peak = full.stats.bytesPeak;
            const work = Math.max(1, ...full.heads.map((h) => h.work));
            const next = rng(c.seed * 41 + 3);
            const capsList: Partial<TlCaps>[] = [{}];
            for (let k = 0; k < 8; k++) {
                const caps: { -readonly [K in keyof TlCaps]?: TlCaps[K] } = {};
                if (k % 2 === 0) caps.bytes = Math.max(1, Math.floor(peak * (0.2 + 0.8 * next())));
                if (k % 3 !== 2) caps.work = Math.max(1, Math.floor(work * (0.1 + 0.9 * next())));
                if (k % 4 === 3) caps.derivedTuples = 1 + Math.floor(next() * 6);
                capsList.push(caps);
            }
            for (const caps of capsList) {
                const { evaluation, audit } = evaluateAudited(compiled.program, c.input, { caps });
                tally.evaluations++;
                tally.strata += audit.strata.length;
                if (evaluation.truncated) tally.truncated++;
                tally.adjacencies += audit.strata.reduce((sum, s) => sum + s.adjacency.length, 0);
                for (const p of accountingProblems(audit)) problems.push(`seed ${c.seed} caps ${JSON.stringify(caps)}: ${p}`);
            }
        }
        expect(problems.slice(0, 5)).toEqual([]);
        expect(tally.evaluations).toBeGreaterThan(1_400);
        expect(tally.truncated).toBeGreaterThan(900);
        // Adjacencies kept across a stratum (a closure's relation read again later).
        expect(tally.adjacencies).toBeGreaterThan(30);
    });

    it('the counted peak of a known load and a known join is the sum of what each holds at that moment, a sort’s working room included', () => {
        const pad = (i: number) => String(i).padStart(6, '0');
        // Loading one CLOSED input of n distinct one-column rows. Its peak is at the numbering of the domain's keys:
        // the kept rows' index (4 bytes a row), the occurrences' ids (4), and the sort of the occurrences, its order (4),
        // its merge scratch past one run (4) and the native sort's room for one run (16 a row, at most TL_SORT_RUN rows).
        const one = compile({ version: 1, inputs: [{ name: 'A', columns: ['e'], kind: 'CLOSED' }], rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x')] }] });
        if (!one.ok) throw new Error('compile');
        const loadPeak = (n: number) => evaluateAudited(one.program, { relations: { A: { tuples: Array.from({ length: n }, (_, i) => [`k${pad(i)}`]) } } }, {}).audit.peakAfterLoad;
        expect([1_000, TL_SORT_RUN].map(loadPeak)).toEqual([1_000, TL_SORT_RUN].map((n) => 4 * n + 4 * n + 4 * n + 16 * n));
        expect(loadPeak(20_000)).toBe(4 * 20_000 + 4 * 20_000 + 4 * 20_000 + 4 * 20_000 + 16 * TL_SORT_RUN);
        // H(x) ← A(x, y), B(y) with B joining nothing: a rule's intermediates are held until it ends, so the peak is at
        // the semi-join's sort of A's rows: A's scan holds its matches (part and row, 4 bytes each) and its rows (two
        // columns, a count and a reason, 4 bytes each), and the sort its permutation (4) and its native room (16): 44
        // bytes a row of A beside what loading keeps, whatever the size.
        const two = compile({
            version: 1,
            inputs: [
                { name: 'A', columns: ['e', 'f'], kind: 'CLOSED' },
                { name: 'B', columns: ['f'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x', 'y'), atom('B', 'y')] }],
        });
        if (!two.ok) throw new Error('compile');
        const beyondLoaded = (n: number) => {
            const { evaluation, audit } = evaluateAudited(two.program, { relations: { A: { tuples: Array.from({ length: n }, (_, i) => [`x${pad(i)}`, `y${pad(i)}`]) }, B: { tuples: [['z']] } } }, {});
            expect(evaluation.heads[0]).toMatchObject({ truncation: null, tuples: [] });
            return evaluation.stats.bytesPeak - audit.loaded!.bytes;
        };
        const [a, b, c] = [1_000, 2_000, 4_000].map(beyondLoaded);
        expect([b - a, c - b]).toEqual([44 * 1_000, 44 * 2_000]);
    });

    it('a relation with no unknown edge is one adjacency for both modes, kept once for the stratum that reads it next', () => {
        // H1's NOT over an extracted relation with a cut unit sends its rule through the true-or-unknown pass, whose
        // closure walks E's edges in that mode too; E has no unknown edge, so both passes read one adjacency, which H2's
        // later stratum reads again.
        const program: Program = {
            version: 1,
            inputs: [
                { name: 'S', columns: ['n'], kind: 'CLOSED' },
                { name: 'E', columns: ['n', 'n'], kind: 'CLOSED' },
                { name: 'X', columns: ['n'], kind: 'EXTRACTED' },
            ],
            rules: [
                { head: { rel: 'H1', args: ['x', 'y'] }, body: [atom('S', 'x'), { kind: 'CLOSURE', rel: 'E', from: 'x', to: 'y' }, { kind: 'NOT', items: [atom('X', 'y')] }] },
                { head: { rel: 'H2', args: ['x', 'y'] }, body: [atom('H1', 'x', 'y'), { kind: 'CLOSURE', rel: 'E', from: 'x', to: 'y' }] },
            ],
        };
        const c = compile(program);
        if (!c.ok) throw new Error(JSON.stringify(c.refusals));
        const input: EvaluationInput = {
            relations: {
                S: { tuples: [['n0']] },
                E: { tuples: Array.from({ length: 20 }, (_, i) => [`n${i}`, `n${i + 1}`]) },
                X: { tuples: [['n3']], coverage: { units: [{ key: 'u1', state: 'READ' }, { key: 'u2', state: 'CUT' }] } },
            },
        };
        const { evaluation, audit } = evaluateAudited(c.program, input);
        expect(accountingProblems(audit)).toEqual([]);
        const e = c.program.relations.find((r) => r.name === 'E')!.id;
        const h1 = audit.strata.find((s) => s.heads.some((h) => h.rel === c.program.relations.find((r) => r.name === 'H1')!.id))!;
        expect(h1.adjacency.filter((a) => a.rel === e)).toHaveLength(1);
        expect(evaluation.heads.find((h) => h.name === 'H1')!.unknown.length).toBeGreaterThan(0);
    });

    it('a recursive round holds one rule’s intermediates at a time: its counted peak is its base rules’ evaluated alone, and a cap between fits it', () => {
        // Four Aunt-shaped base rules (each join holds a row per (x, y, z) before y is summed) and one recursive rule over a
        // one-row relation that joins nothing. Evaluated as a recursive stratum or, without the recursive rule, as a plain
        // head, the rules' intermediates are the same; only what each rule keeps may be held across the next.
        const pairs = (a: string, b: string, n: number, m: number) => Array.from({ length: n * m }, (_, k) => [`${a}${String(Math.floor(k / m)).padStart(3, '0')}`, `${b}${String(k % m).padStart(3, '0')}`]);
        const K = 4;
        const base = Array.from({ length: K }, (_, k) => ({ head: { rel: 'H', args: ['x', 'z'] }, body: [atom(`S${k}`, 'x', 'y'), atom(`P${k}`, 'y', 'z')] }));
        const inputs: Program['inputs'] = [
            ...Array.from({ length: K }, (_, k) => [
                { name: `S${k}`, columns: ['p', 'q'], kind: 'CLOSED' as const },
                { name: `P${k}`, columns: ['q', 'p'], kind: 'CLOSED' as const },
            ]).flat(),
            { name: 'E', columns: ['p', 'p'], kind: 'CLOSED' },
        ];
        const recursive = compile({ version: 1, inputs, rules: [...base, { head: { rel: 'H', args: ['x', 'z'] }, body: [atom('H', 'x', 'y'), atom('E', 'y', 'z')] }] });
        const plain = compile({ version: 1, inputs, rules: base });
        if (!recursive.ok || !plain.ok) throw new Error('compile');
        const input: EvaluationInput = {
            relations: {
                ...Object.fromEntries(Array.from({ length: K }, (_, k) => [[`S${k}`, { tuples: pairs('x', 'y', 30, 40) }], [`P${k}`, { tuples: pairs('y', 'z', 40, 30) }]]).flat()),
                E: { tuples: [['q', 'r']] },
            },
        };
        const r = evaluate(recursive.program, input);
        const n = evaluate(plain.program, input);
        expect(r.heads[0].tuples.length).toBe(900);
        expect(r.heads[0].truncation).toBeNull();
        // The join of one rule dominates; four held at once would be four times it.
        expect(r.stats.bytesPeak).toBeLessThanOrEqual(n.stats.bytesPeak * 1.05);
        const capped = evaluate(recursive.program, input, { caps: { bytes: Math.ceil(n.stats.bytesPeak * 1.05) } });
        expect({ truncation: capped.heads[0].truncation, tuples: capped.heads[0].tuples.length }).toEqual({ truncation: null, tuples: 900 });
    });

    it('a recursive stratum cut inside a merge of its runs gives the new round back, so an independent later head is decided', () => {
        // R ← E; R ← R, E over a chain, and an independent Z(x, y) ← A(x), B(y). A cap reached while the round's new run
        // is merged into the older ones left that run counted after it was dropped: every work cap below finds the leak
        // if there is one, and a byte cap that cut R that way left Z no room at all.
        const program: Program = {
            version: 1,
            inputs: [
                { name: 'E', columns: ['n', 'n'], kind: 'CLOSED' },
                { name: 'A', columns: ['a'], kind: 'CLOSED' },
                { name: 'B', columns: ['b'], kind: 'CLOSED' },
            ],
            rules: [
                { head: { rel: 'R', args: ['x', 'y'] }, body: [atom('E', 'x', 'y')] },
                { head: { rel: 'R', args: ['x', 'z'] }, body: [atom('R', 'x', 'y'), atom('E', 'y', 'z')] },
                { head: { rel: 'Z', args: ['x', 'y'] }, body: [atom('A', 'x'), atom('B', 'y')] },
            ],
        };
        const c = compile(program);
        if (!c.ok) throw new Error(JSON.stringify(c.refusals));
        const pad = (i: number) => String(i).padStart(3, '0');
        const input: EvaluationInput = {
            relations: {
                E: { tuples: Array.from({ length: 60 }, (_, i) => [`n${pad(i)}`, `n${pad(i + 1)}`]) },
                A: { tuples: Array.from({ length: 30 }, (_, i) => [`a${pad(i)}`]) },
                B: { tuples: Array.from({ length: 30 }, (_, i) => [`b${pad(i)}`]) },
            },
        };
        const full = evaluate(c.program, input);
        const rWork = full.heads.find((h) => h.name === 'R')!.work;
        const problems: string[] = [];
        let rCutWithTuples = 0;
        for (let work = 2_000; work <= rWork; work += 211) {
            const { evaluation, audit } = evaluateAudited(c.program, input, { caps: { work } });
            for (const p of accountingProblems(audit)) problems.push(`work ${work}: ${p}`);
            const r = evaluation.heads.find((h) => h.name === 'R')!;
            if (r.truncation !== null && r.tuples.length > 0) rCutWithTuples++;
        }
        expect(problems.slice(0, 3)).toEqual([]);
        expect(rCutWithTuples).toBeGreaterThan(20);
        // Under byte caps Z, which reads nothing of R, is decided exactly when what R's stratum left alive and what Z
        // needs on its own (its peak past loading, measured alone over the same input) fit the cap.
        const zOnly = compile({ ...program, rules: program.rules.filter((r) => r.head.rel === 'Z') });
        if (!zOnly.ok) throw new Error(JSON.stringify(zOnly.refusals));
        const alone = evaluateAudited(zOnly.program, input);
        const zNeed = alone.evaluation.stats.bytesPeak - alone.audit.loaded!.bytes;
        const zRel = c.program.relations.find((x) => x.name === 'Z')!;
        const tally = { rCut: 0, zDecidedBesideCutR: 0 };
        const mismatches: string[] = [];
        for (let bytes = alone.audit.peakAfterLoad; bytes <= full.stats.bytesPeak; bytes += 97) {
            const { evaluation, audit } = evaluateAudited(c.program, input, { caps: { bytes } });
            const zStratum = audit.strata.findIndex((s) => s.heads.some((h) => h.rel === zRel.id));
            const before = audit.strata[zStratum - 1];
            if (before === undefined) throw new Error('Z is evaluated after R');
            const alive = audit.loaded!.bytes + before.heads.reduce((sum, h) => sum + h.counted, 0) + before.adjacency.reduce((sum, a) => sum + a.counted, 0);
            const z = evaluation.heads.find((h) => h.name === 'Z')!;
            const r = evaluation.heads.find((h) => h.name === 'R')!;
            if (r.truncation !== null) tally.rCut++;
            if (r.truncation !== null && z.truncation === null) tally.zDecidedBesideCutR++;
            if ((z.truncation === null) !== (alive + zNeed <= bytes)) mismatches.push(`bytes ${bytes}: Z ${JSON.stringify(z.truncation)}, ${z.tuples.length} tuples; alive ${alive} + need ${zNeed}`);
        }
        expect(mismatches.slice(0, 3)).toEqual([]);
        expect(tally.rCut).toBeGreaterThan(50);
        expect(tally.zDecidedBesideCutR).toBeGreaterThan(20);
    });
});
