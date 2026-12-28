/**
 * A witness holds whatever cap the evaluation reached (Phase 8.0, WITNESSES: "Every witness is therefore a finite
 * proof tree that ends in input facts"; BOUNDS: a truncated head keeps what it derived, each witness holding).
 *
 * Over seeded random programs evaluated under random work, byte, join, tuple and round caps, every TRUE tuple of every
 * head — truncated heads above all — names a witness whose premises hold in the UNCAPPED reference: each positive atom
 * an input fact or a TRUE tuple of its head, each comparison true over the ranks, each closure path a chain of true
 * edges from its source to its target; each NOT and NOT_BETWEEN decided TRUE (every relation and rank it reads is
 * closed and untruncated, and no binding extending the witness, `between` included, over its inner atoms' rows makes
 * its inner items true or unknown); and a premise of a recursive head's own stratum is TRUE in the capped evaluation
 * itself, from a strictly earlier round. A TRUE tuple whose witness rests on an UNKNOWN premise (a true-or-unknown
 * round's binding kept where the head was cut), or on a negation its data refutes, is the defect this guards.
 */
import { answer, compile, evaluate, type BodyItem, type CompiledProgram, type Evaluation, type EvaluationInput, type HeadResult, type InnerItem, type Program, type TlCaps } from '@/lib/tensor-logic';
import { evaluateReference } from '@/lib/tensor-logic/reference';
import { rng } from '../../helpers/random-graph';
import { randomCase, randomHubCase, randomMutualCase, randomPatternCase } from './random-programs';

const atom = (rel: string, ...args: string[]): Extract<BodyItem, { kind: 'ATOM' }> => ({ kind: 'ATOM', rel, args: args.map((a) => ({ var: a })) });

interface Problem {
    readonly head: string;
    readonly keys: readonly string[];
    readonly premise: string;
}

/** The rank of a key in the rank relation an order reads, or null when unranked. */
function rankOf(input: EvaluationInput, rankName: string, key: string): number | null {
    const e = input.ranks?.[rankName]?.entries.find((x) => x.key === key);
    return e === undefined ? null : e.rank;
}

/** Does a premise atom hold: an input fact as given, or a TRUE tuple of its head in the reference. */
function holdsIn(program: Program, input: EvaluationInput, reference: Evaluation, rel: string, keys: readonly string[]): boolean {
    if (program.inputs.some((i) => i.name === rel)) return input.relations[rel].tuples.some((t) => t.length === keys.length && t.every((k, i) => k === keys[i]));
    return answer(reference, rel, keys).value === 'TRUE';
}

/** A comparison under a binding: true, false, or unknown (an unranked key, or a variable left unbound). */
function comparison(program: Program, input: EvaluationInput, compiled: CompiledProgram, rule: number, item: InnerItem, b: ReadonlyMap<string, string>): boolean | null {
    if (item.kind === 'BEFORE' || item.kind === 'AFTER') {
        const rankName = program.orders![item.order]!;
        const a = b.get(item.a);
        const c = b.get(item.b);
        if (a === undefined || c === undefined) return null;
        const ra = rankOf(input, rankName, a);
        const rb = rankOf(input, rankName, c);
        if (ra === null || rb === null) return null;
        return item.kind === 'BEFORE' ? ra < rb : ra > rb;
    }
    if (item.kind === 'DISTINCT' || item.kind === 'SAME') {
        const a = b.get(item.a);
        const c = b.get(item.b);
        if (a === undefined || c === undefined) return null;
        return (a === c) === (item.kind === 'SAME');
    }
    if (item.kind === 'INSIDE') {
        const f = b.get(item.frame);
        const x = b.get(item.item);
        if (f === undefined || x === undefined) return null;
        const frames = program.frames!;
        const frameDomain = program.ranks!.find((r) => r.name === frames.start)!.domain;
        // The item's variable, in the rule's outer or auxiliary compiled rule (an inner variable lives in the latter).
        const v = compiled.rules.filter((r) => r.source.rule === rule).flatMap((r) => r.vars).find((u) => u.name === item.item)!;
        const isFrame = compiled.domains[v.domain] === frameDomain;
        const fs = rankOf(input, frames.start, f);
        const fe = rankOf(input, frames.end, f);
        const xs = isFrame ? rankOf(input, frames.start, x) : rankOf(input, program.orders![frames.order]!, x);
        const xe = isFrame ? rankOf(input, frames.end, x) : xs;
        if (fs === null || fe === null || xs === null || xe === null) return null;
        return fs <= xs && xe <= fe && !(isFrame && x === f);
    }
    return false;
}

/** Whether a relation (an input, or a head of the reference) reads as decided: its absence FALSE, nothing cut. */
function decided(program: Program, reference: Evaluation, rel: string): boolean {
    const report = reference.inputs.find((r) => r.name === rel);
    if (report) return report.status === 'CLOSED' && !report.truncated;
    return reference.heads.find((h) => h.name === rel)!.absent.value === 'FALSE';
}

/** The rows an inner atom may match: an input's facts as given, or a head's TRUE and UNKNOWN tuples in the reference. */
function rowsOf(program: Program, input: EvaluationInput, reference: Evaluation, rel: string): readonly (readonly string[])[] {
    if (program.inputs.some((i) => i.name === rel)) return input.relations[rel].tuples;
    const h: HeadResult = reference.heads.find((x) => x.name === rel)!;
    return [...h.tuples.map((t) => t.keys), ...h.unknown.map((t) => t.keys)];
}

/**
 * Does a NOT (or NOT_BETWEEN) hold TRUE under the witness binding, in the uncapped reference: every relation and rank
 * it reads decided, and no binding of its own variables (`between` among them) making its inner items true or
 * unknown. Its inner variables range over the rows of its inner atoms, as the engine's auxiliary head does.
 */
function negationHolds(program: Program, input: EvaluationInput, compiled: CompiledProgram, reference: Evaluation, rule: number, items: readonly InnerItem[], b: ReadonlyMap<string, string>): boolean {
    for (const item of items) {
        if (item.kind === 'ATOM' && !decided(program, reference, item.rel)) return false;
        if (item.kind === 'BEFORE' || item.kind === 'AFTER') if (!decided(program, reference, program.orders![item.order]!)) return false;
        if (item.kind === 'INSIDE') {
            const frames = program.frames!;
            if (![frames.start, frames.end, program.orders![frames.order]!].every((r) => decided(program, reference, r))) return false;
        }
    }
    const atoms = items.filter((i): i is Extract<InnerItem, { kind: 'ATOM' }> => i.kind === 'ATOM');
    const others = items.filter((i) => i.kind !== 'ATOM');
    const exists = (k: number, bound: ReadonlyMap<string, string>): boolean => {
        if (k === atoms.length) return others.every((o) => comparison(program, input, compiled, rule, o, bound) !== false);
        const a = atoms[k];
        for (const row of rowsOf(program, input, reference, a.rel)) {
            const next = new Map(bound);
            let ok = row.length === a.args.length;
            a.args.forEach((t, i) => {
                if (!ok) return;
                if ('const' in t) ok = row[i] === t.const;
                else if (next.has(t.var)) ok = next.get(t.var) === row[i];
                else next.set(t.var, row[i]);
            });
            if (ok && exists(k + 1, next)) return true;
        }
        return false;
    };
    return !exists(0, b);
}

/** Every premise of every TRUE tuple's witness that does not hold, for one capped evaluation. */
function witnessProblems(program: Program, compiled: CompiledProgram, input: EvaluationInput, reference: Evaluation, capped: Evaluation): Problem[] {
    const problems: Problem[] = [];
    for (const h of capped.heads) {
        const rel = compiled.relations.find((r) => r.name === h.name)!;
        for (const t of h.tuples) {
            const w = t.witness;
            const rule = program.rules[w.rule];
            const b = new Map(w.binding);
            const fail = (premise: string) => problems.push({ head: h.name, keys: t.keys, premise });
            if (answer(reference, h.name, t.keys).value !== 'TRUE') fail('the tuple itself');
            rule.body.forEach((item, at) => {
                if (item.kind === 'ATOM') {
                    const keys = item.args.map((a) => ('var' in a ? b.get(a.var)! : a.const));
                    if (!holdsIn(program, input, reference, item.rel, keys)) fail(`${item.rel}(${keys.join(',')})`);
                    const premise = compiled.relations.find((r) => r.name === item.rel)!;
                    if (premise.derived && rel.recursive && premise.stratum === rel.stratum) {
                        const pa = answer(capped, item.rel, keys);
                        if (pa.value !== 'TRUE' || pa.witness.round === null || w.round === null || pa.witness.round >= w.round) fail(`${item.rel}(${keys.join(',')}) from an earlier round`);
                    }
                } else if (item.kind === 'BEFORE' || item.kind === 'AFTER') {
                    const rankName = program.orders![item.order]!;
                    const ra = rankOf(input, rankName, b.get(item.a)!);
                    const rb = rankOf(input, rankName, b.get(item.b)!);
                    if (ra === null || rb === null || !(item.kind === 'BEFORE' ? ra < rb : ra > rb)) fail(`${item.kind}(${item.a},${item.b})`);
                } else if (item.kind === 'DISTINCT' || item.kind === 'SAME') {
                    if ((b.get(item.a) === b.get(item.b)) !== (item.kind === 'SAME')) fail(`${item.kind}(${item.a},${item.b})`);
                } else if (item.kind === 'INSIDE') {
                    const f = b.get(item.frame)!;
                    const x = b.get(item.item)!;
                    const fs = rankOf(input, program.frames!.start, f);
                    const fe = rankOf(input, program.frames!.end, f);
                    const outer = compiled.rules.find((r) => r.source.rule === w.rule && r.source.item === null)!;
                    const frameDomain = program.ranks!.find((r) => r.name === program.frames!.start)!.domain;
                    const isFrame = compiled.domains[outer.vars.find((v) => v.name === item.item)!.domain] === frameDomain;
                    const xs = isFrame ? rankOf(input, program.frames!.start, x) : rankOf(input, program.orders!.TELLING!, x);
                    const xe = isFrame ? rankOf(input, program.frames!.end, x) : xs;
                    if (fs === null || fe === null || xs === null || xe === null || !(fs <= xs && xe <= fe) || (isFrame && x === f)) fail(`INSIDE(${item.item},${item.frame})`);
                } else if (item.kind === 'NOT') {
                    if (!negationHolds(program, input, compiled, reference, w.rule, item.items, b)) fail(`NOT at ${at}`);
                } else if (item.kind === 'NOT_BETWEEN') {
                    const between: InnerItem[] = [
                        { kind: 'BEFORE', a: item.start, b: item.between, order: item.order },
                        { kind: 'BEFORE', a: item.between, b: item.end, order: item.order },
                    ];
                    if (!negationHolds(program, input, compiled, reference, w.rule, [...item.items, ...between], b)) fail(`NOT_BETWEEN at ${at}`);
                } else if (item.kind === 'CLOSURE') {
                    const path = w.paths.find((p) => p.item === at);
                    const nodes = path?.nodes ?? [];
                    if (nodes.length < 2 || nodes[0] !== b.get(item.from) || nodes[nodes.length - 1] !== b.get(item.to)) fail(`CLOSURE(${item.rel}) path ends`);
                    for (let i = 1; i < nodes.length; i++) if (!holdsIn(program, input, reference, item.rel, [nodes[i - 1], nodes[i]])) fail(`CLOSURE(${item.rel}) edge ${nodes[i - 1]}>${nodes[i]}`);
                }
            });
        }
    }
    return problems;
}

/** Whether a head rests on something cut: it was truncated, or its absence names a TRUNCATED reason (a cut it reads). */
function restsOnCut(h: HeadResult): boolean {
    return h.truncation !== null || (h.absent.value === 'UNKNOWN' && h.absent.reasons.some((r) => r.code === 'TRUNCATED'));
}

/**
 * Every claim of exactness a capped evaluation makes that the uncapped reference refutes: a head resting on nothing cut
 * answers exactly what the reference answers (tuples, witnesses, supports, unknown tuples, absence), and on any head a
 * support that does not say "at least" is the reference's count, its witness the reference's least.
 */
function exactnessProblems(reference: Evaluation, capped: Evaluation): string[] {
    const problems: string[] = [];
    for (const h of capped.heads) {
        const r = reference.heads.find((x) => x.name === h.name)!;
        if (!restsOnCut(h) && JSON.stringify({ ...h, work: 0 }) !== JSON.stringify({ ...r, work: 0 })) problems.push(`${h.name} rests on nothing cut but is not the reference's`);
        for (const t of h.tuples) {
            if (t.support === null || t.support.atLeast) continue;
            const rt = r.tuples.find((x) => x.keys.length === t.keys.length && x.keys.every((k, i) => k === t.keys[i]));
            if (rt === undefined || rt.support === null || rt.support.count !== t.support.count) problems.push(`${h.name}(${t.keys.join(',')}) support ${t.support.count} said exact, the reference's ${rt?.support?.count ?? 'none'}`);
            else if (JSON.stringify(rt.witness) !== JSON.stringify(t.witness)) problems.push(`${h.name}(${t.keys.join(',')}) a witness said exact that is not the least`);
        }
    }
    return problems;
}

describe('the witness check reads every premise', () => {
    const negated = (program: Program, input: EvaluationInput, forge: (binding: [string, string][]) => [string, string][]) => {
        const c = compile(program);
        if (!c.ok) throw new Error(JSON.stringify(c.refusals));
        const reference = evaluateReference(c.program, input);
        const real = evaluate(c.program, input);
        const forged: Evaluation = {
            ...real,
            heads: real.heads.map((h) => ({ ...h, tuples: h.tuples.map((t) => ({ ...t, witness: { ...t.witness, binding: forge(t.witness.binding.map(([v, k]) => [v, k])) } })) })),
        };
        return { real: witnessProblems(program, c.program, input, reference, real), forged: witnessProblems(program, c.program, input, reference, forged) };
    };

    it('a witness naming a binding its NOT refutes is a problem, though the tuple holds through another', () => {
        const program: Program = {
            version: 1,
            inputs: [
                { name: 'A', columns: ['e', 'f'], kind: 'CLOSED' },
                { name: 'X', columns: ['f'], kind: 'CLOSED' },
            ],
            rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x', 'y'), { kind: 'NOT', items: [atom('X', 'y')] }] }],
        };
        const input: EvaluationInput = { relations: { A: { tuples: [['a', 'p'], ['a', 'q']] }, X: { tuples: [['p']] } } };
        const { real, forged } = negated(program, input, (b) => b.map(([v, k]) => [v, v === 'y' ? 'p' : k]));
        expect(real).toEqual([]);
        expect(forged).toEqual([{ head: 'H', keys: ['a'], premise: 'NOT at 1' }]);
    });

    it('a witness naming a span something lies strictly between is a problem for its NOT_BETWEEN', () => {
        const program: Program = {
            version: 1,
            inputs: [
                { name: 'Start', columns: ['case', 'occ'], kind: 'CLOSED' },
                { name: 'End', columns: ['case', 'occ'], kind: 'CLOSED' },
                { name: 'Test', columns: ['occ'], kind: 'CLOSED' },
            ],
            ranks: [{ name: 'Pos', domain: 'occ', kind: 'CLOSED' }],
            orders: { TELLING: 'Pos' },
            rules: [{ head: { rel: 'H', args: ['c'] }, body: [atom('Start', 'c', 'o'), atom('End', 'c', 'p'), { kind: 'NOT_BETWEEN', start: 'o', end: 'p', order: 'TELLING', between: 'q', items: [atom('Test', 'q')] }] }],
        };
        // o1 … o2 (a test) … o3: nothing lies between o5 and o3 (o5 comes after), so the least true witness is o = o5.
        const input: EvaluationInput = {
            relations: { Start: { tuples: [['k', 'o1'], ['k', 'o5']] }, End: { tuples: [['k', 'o3']] }, Test: { tuples: [['o2']] } },
            ranks: { Pos: { entries: [{ key: 'o1', rank: 1 }, { key: 'o2', rank: 2 }, { key: 'o3', rank: 3 }, { key: 'o5', rank: 5 }] } },
        };
        const { real, forged } = negated(program, input, (b) => b.map(([v, k]) => [v, v === 'o' ? 'o1' : k]));
        expect(real).toEqual([]);
        expect(forged).toEqual([{ head: 'H', keys: ['k'], premise: 'NOT_BETWEEN at 2' }]);
    });

    it('a NOT over an extracted relation never holds TRUE, so a witness resting on one is a problem', () => {
        const program: Program = {
            version: 1,
            inputs: [
                { name: 'A', columns: ['e', 'f'], kind: 'CLOSED' },
                { name: 'X', columns: ['f'], kind: 'EXTRACTED' },
            ],
            rules: [{ head: { rel: 'H', args: ['x'] }, body: [atom('A', 'x', 'y'), { kind: 'NOT', items: [atom('X', 'y')] }] }],
        };
        const c = compile(program);
        if (!c.ok) throw new Error(JSON.stringify(c.refusals));
        const input: EvaluationInput = { relations: { A: { tuples: [['a', 'q']] }, X: { tuples: [['p']], coverage: { units: [{ key: 'u', state: 'READ' }] } } } };
        const reference = evaluateReference(c.program, input);
        expect(answer(reference, 'H', ['a']).value).toBe('UNKNOWN');
        // A forged evaluation that calls H(a) TRUE through the NOT.
        const head = reference.heads[0];
        const forged: Evaluation = { ...reference, heads: [{ ...head, tuples: [{ keys: ['a'], witness: head.unknown[0].witness, support: { count: 1, atLeast: false } }], unknown: [] }] };
        expect(witnessProblems(program, c.program, input, reference, forged).map((p) => p.premise)).toEqual(['the tuple itself', 'NOT at 1']);
    });
});

describe('witnesses hold under every cap', () => {
    it('a recursive head cut in its true-or-unknown phase keeps only witnesses whose premises are true', () => {
        // Edge(a, c) is UNKNOWN (an M edge whose target an extracted relation might hold); a → b → c are true edges.
        const program: Program = {
            version: 1,
            inputs: [
                { name: 'E', columns: ['n', 'n'], kind: 'CLOSED' },
                { name: 'M', columns: ['n', 'n'], kind: 'CLOSED' },
                { name: 'X', columns: ['n'], kind: 'EXTRACTED' },
            ],
            rules: [
                { head: { rel: 'Edge', args: ['a', 'b'] }, body: [atom('E', 'a', 'b')] },
                { head: { rel: 'Edge', args: ['a', 'b'] }, body: [atom('M', 'a', 'b'), { kind: 'NOT', items: [atom('X', 'b')] }] },
                { head: { rel: 'Anc', args: ['x', 'y'] }, body: [atom('Edge', 'x', 'y')] },
                { head: { rel: 'Anc', args: ['x', 'z'] }, body: [atom('Anc', 'x', 'y'), atom('Edge', 'y', 'z')] },
            ],
        };
        const c = compile(program);
        if (!c.ok) throw new Error(JSON.stringify(c.refusals));
        const input: EvaluationInput = { relations: { E: { tuples: [['a', 'b'], ['b', 'c']] }, M: { tuples: [['a', 'c']] }, X: { tuples: [['zz']], coverage: { units: [{ key: 'u', state: 'READ' }] } } } };
        const reference = evaluateReference(c.program, input);
        expect(answer(reference, 'Edge', ['a', 'c']).value).toBe('UNKNOWN');
        const full = evaluate(c.program, input);
        expect(answer(full, 'Anc', ['a', 'c'])).toMatchObject({ value: 'TRUE', witness: { round: 2, binding: [['x', 'a'], ['y', 'b'], ['z', 'c']] } });
        const ancWork = full.heads.find((h) => h.name === 'Anc')!.work;
        let cutInAnyPhase = 0;
        for (let work = 1; work <= ancWork; work++) {
            const e = evaluate(c.program, input, { caps: { work } });
            expect({ work, problems: witnessProblems(program, c.program, input, reference, e) }).toEqual({ work, problems: [] });
            const anc = e.heads.find((h) => h.name === 'Anc')!;
            if (anc.truncation !== null && answer(e, 'Anc', ['a', 'c']).value === 'TRUE') cutInAnyPhase++;
        }
        // Not vacuous: some caps cut the head after its true phase had found Anc(a, c).
        expect(cutInAnyPhase).toBeGreaterThan(5);
    });

    it('over seeded programs under random caps, every premise of every TRUE witness holds in the uncapped reference, and every support said exact is', () => {
        const tally = { evaluations: 0, truncatedHeadsWithTuples: 0, recursiveTruncatedWithTuples: 0, tuples: 0, uncutReadingCut: 0, exactSupports: 0 };
        const problems: string[] = [];
        // The plain and hub programs, then pattern-shaped ones (STORY closures beside TELLING comparisons).
        const cases = [...Array.from({ length: 500 }, (_, i) => i + 1).map((seed) => (seed % 5 === 0 ? randomHubCase(seed) : randomCase(seed, { allowEmpty: true }))), ...Array.from({ length: 200 }, (_, i) => randomPatternCase(i + 1))];
        for (const c of cases) {
            const seed = c.seed;
            const compiled = compile(c.program);
            if (!compiled.ok) continue;
            const reference = evaluateReference(compiled.program, c.input);
            const full = evaluate(compiled.program, c.input);
            const most = Math.max(1, ...full.heads.map((h) => h.work));
            // Loading has an allowance of its own: a work cap below what loading reads empties every head, which tests
            // nothing about a head cut part-way, so the drawn cap is never below it (what a cap of 1 spends is loading).
            const loading = evaluate(compiled.program, c.input, { caps: { work: 1 } }).stats.work;
            const next = rng(seed * 31 + 7);
            for (let k = 0; k < 6; k++) {
                const caps: { -readonly [K in keyof TlCaps]?: TlCaps[K] } = {};
                const kind = k % 3;
                if (kind === 0) caps.work = Math.max(1, loading, Math.floor(most * (0.15 + 0.8 * next())));
                if (kind === 1) caps.bytes = Math.max(1, Math.floor(full.stats.bytesPeak * (0.3 + 0.65 * next())));
                if (kind === 2 || next() < 0.3) {
                    caps.joinRows = 1 + Math.floor(next() * 6);
                    caps.derivedTuples = 1 + Math.floor(next() * 4);
                    caps.fixpointRounds = 1 + Math.floor(next() * 3);
                }
                const e = evaluate(compiled.program, c.input, { caps });
                tally.evaluations++;
                for (const h of e.heads) {
                    tally.tuples += h.tuples.length;
                    if (h.truncation !== null && h.tuples.length > 0) {
                        tally.truncatedHeadsWithTuples++;
                        if (h.recursive) tally.recursiveTruncatedWithTuples++;
                    }
                    if (h.truncation === null && restsOnCut(h) && h.tuples.length > 0) tally.uncutReadingCut++;
                    tally.exactSupports += h.tuples.filter((t) => t.support !== null && !t.support.atLeast).length;
                }
                for (const p of witnessProblems(c.program, compiled.program, c.input, reference, e)) problems.push(`seed ${seed} caps ${JSON.stringify(caps)}: ${p.head}(${p.keys.join(',')}) rests on ${p.premise}`);
                for (const p of exactnessProblems(reference, e)) problems.push(`seed ${seed} caps ${JSON.stringify(caps)}: ${p}`);
            }
        }
        expect(problems.slice(0, 5)).toEqual([]);
        // The measure means something only if the caps cut heads that still hold tuples, recursive ones included.
        expect(tally.evaluations).toBeGreaterThan(2_500);
        expect(tally.tuples).toBeGreaterThan(5_000);
        expect(tally.truncatedHeadsWithTuples).toBeGreaterThan(300);
        expect(tally.recursiveTruncatedWithTuples).toBeGreaterThan(30);
        // And heads that are not cut themselves but read one that is, whose supports must say "at least".
        expect(tally.uncutReadingCut).toBeGreaterThan(100);
        expect(tally.exactSupports).toBeGreaterThan(1_000);
    });

    it('a recursive stratum cut at any byte or work cap keeps one prefix of the rounds for all its heads: every recursive premise of a kept tuple is TRUE in the same evaluation, from an earlier round', () => {
        // The salvage after a cap merges what each head derived; where that does not fit the room it falls back. One head
        // keeping a later round than another (each its own oldest run) left kept tuples resting on premises the same
        // evaluation answers UNKNOWN: mutual recursion (Odd from Even, Even from Odd) and a single head alike.
        const ring = Array.from({ length: 16 }, (_, i) => [`r${String(i).padStart(2, '0')}`, `r${String((i + 1) % 16).padStart(2, '0')}`]);
        const graph = [...Array.from({ length: 11 }, (_, i) => [`n${String(i).padStart(2, '0')}`, `n${String(i + 1).padStart(2, '0')}`]), ['n11', 'n04'], ['n08', 'n00'], ['n02', 'n09']];
        const fixed: { name: string; program: Program; input: EvaluationInput }[] = [
            {
                name: 'one head over a ring',
                program: {
                    version: 1,
                    inputs: [{ name: 'E', columns: ['n', 'n'], kind: 'CLOSED' }],
                    rules: [
                        { head: { rel: 'P', args: ['x', 'y'] }, body: [atom('E', 'x', 'y')] },
                        { head: { rel: 'P', args: ['x', 'z'] }, body: [atom('P', 'x', 'y'), atom('E', 'y', 'z')] },
                    ],
                },
                input: { relations: { E: { tuples: ring } } },
            },
            {
                name: 'Odd and Even',
                program: {
                    version: 1,
                    inputs: [{ name: 'E', columns: ['n', 'n'], kind: 'CLOSED' }],
                    rules: [
                        { head: { rel: 'Odd', args: ['x', 'y'] }, body: [atom('E', 'x', 'y')] },
                        { head: { rel: 'Odd', args: ['x', 'z'] }, body: [atom('Even', 'x', 'y'), atom('E', 'y', 'z')] },
                        { head: { rel: 'Even', args: ['x', 'z'] }, body: [atom('Odd', 'x', 'y'), atom('E', 'y', 'z')] },
                    ],
                },
                input: { relations: { E: { tuples: graph } } },
            },
        ];
        const cases = [...fixed.map((f, i) => ({ seed: -i - 1, ...f })), ...Array.from({ length: 60 }, (_, i) => ({ name: `mutual seed ${i + 1}`, ...randomMutualCase(i + 1) }))];
        const tally = { evaluations: 0, truncatedRecursive: 0, prefixCuts: 0 };
        const problems: string[] = [];
        for (const c of cases) {
            const compiled = compile(c.program);
            if (!compiled.ok) throw new Error(`${c.name}: ${JSON.stringify(compiled.refusals)}`);
            const reference = evaluateReference(compiled.program, c.input);
            const full = evaluate(compiled.program, c.input);
            const maxRound = (h: HeadResult) => Math.max(0, ...h.tuples.map((t) => t.witness.round ?? 0));
            const fullRounds = new Map(full.heads.map((h) => [h.name, maxRound(h)]));
            const peak = full.stats.bytesPeak;
            const work = Math.max(...full.heads.map((h) => h.work));
            const loading = evaluate(compiled.program, c.input, { caps: { work: 1 } }).stats.work;
            const capsList: Partial<TlCaps>[] = [];
            // The fixed cases sweep the byte cap finely; every case also sweeps a grid of work and byte caps together.
            const steps = c.seed < 0 ? 400 : 24;
            for (let k = 1; k <= steps; k++) capsList.push({ bytes: Math.max(1, Math.floor((peak * k) / steps)) });
            for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) capsList.push({ work: Math.max(1, loading, Math.floor((work * a) / 6)), bytes: Math.max(1, Math.floor((peak * (3 + b)) / 9)) });
            for (const caps of capsList) {
                const e = evaluate(compiled.program, c.input, { caps });
                tally.evaluations++;
                for (const h of e.heads) {
                    if (!h.recursive || h.truncation === null || h.tuples.length === 0) continue;
                    tally.truncatedRecursive++;
                    if (maxRound(h) < fullRounds.get(h.name)!) tally.prefixCuts++;
                }
                for (const p of witnessProblems(c.program, compiled.program, c.input, reference, e)) problems.push(`${c.name} caps ${JSON.stringify(caps)}: ${p.head}(${p.keys.join(',')}) rests on ${p.premise}`);
            }
        }
        expect(problems.slice(0, 5)).toEqual([]);
        // Not vacuous: the caps cut recursive heads that still hold tuples, and cut them short of their last round.
        expect(tally.truncatedRecursive).toBeGreaterThan(3_000);
        expect(tally.prefixCuts).toBeGreaterThan(3_000);
    });

    it('a head that reads a cut one counts "at least" and names no witness as the least, a NOT’s hidden auxiliary head included', () => {
        // Low(x, y) ← A(x, y) cut at two tuples of three; Up(x) ← Low(x, y) is not truncated, but its count of a is one
        // of three bindings short.
        const read = compile({
            version: 1,
            inputs: [{ name: 'A', columns: ['e', 'e'], kind: 'CLOSED' }],
            rules: [
                { head: { rel: 'Low', args: ['x', 'y'] }, body: [atom('A', 'x', 'y')] },
                { head: { rel: 'Up', args: ['x'] }, body: [atom('Low', 'x', 'y')] },
            ],
        });
        if (!read.ok) throw new Error(JSON.stringify(read.refusals));
        const a = { relations: { A: { tuples: [['a', 'b'], ['a', 'c'], ['a', 'd']] } } };
        const cut = evaluate(read.program, a, { caps: { derivedTuples: 2 } });
        const up = cut.heads.find((h) => h.name === 'Up')!;
        expect(up.truncation).toBeNull();
        expect(answer(cut, 'Up', ['a'])).toMatchObject({ value: 'TRUE', support: { count: 2, atLeast: true } });
        expect(answer(evaluateReference(read.program, a), 'Up', ['a'])).toMatchObject({ support: { count: 3, atLeast: false } });
        // H() ← A(x), NOT B(x) and H() ← C(z): only the NOT's auxiliary head (never shown) is cut, and the NOT's
        // binding x = a is one H's count of 1 left out.
        const negated = compile({
            version: 1,
            inputs: [
                { name: 'A', columns: ['e'], kind: 'CLOSED' },
                { name: 'B', columns: ['e'], kind: 'CLOSED' },
                { name: 'C', columns: ['e'], kind: 'CLOSED' },
            ],
            rules: [
                { head: { rel: 'H', args: [] }, body: [atom('A', 'x'), { kind: 'NOT', items: [atom('B', 'x')] }] },
                { head: { rel: 'H', args: [] }, body: [atom('C', 'z')] },
            ],
        });
        if (!negated.ok) throw new Error(JSON.stringify(negated.refusals));
        const n = { relations: { A: { tuples: [['a'], ['b'], ['c']] }, B: { tuples: [['b'], ['c']] }, C: { tuples: [['q']] } } };
        const h = evaluate(negated.program, n, { caps: { derivedTuples: 1 } });
        expect(h.heads[0].truncation).toBeNull();
        expect(answer(h, 'H', [])).toMatchObject({ value: 'TRUE', support: { count: 1, atLeast: true } });
        expect(answer(evaluateReference(negated.program, n), 'H', [])).toMatchObject({ support: { count: 2, atLeast: false } });
        // A truncated head's cut rows would have made a lesser witness: Low ← A(x, z), B(z, y) cut by its join rows
        // keeps only Low ← C(x, y)'s (a, c); Up(a)'s witness y = c is not the least (y = b), and its count is short.
        const witness = compile({
            version: 1,
            inputs: [
                { name: 'A', columns: ['e', 'e'], kind: 'CLOSED' },
                { name: 'B', columns: ['e', 'e'], kind: 'CLOSED' },
                { name: 'C', columns: ['e', 'e'], kind: 'CLOSED' },
            ],
            rules: [
                { head: { rel: 'Low', args: ['x', 'y'] }, body: [atom('A', 'x', 'z'), atom('B', 'z', 'y')] },
                { head: { rel: 'Low', args: ['x', 'y'] }, body: [atom('C', 'x', 'y')] },
                { head: { rel: 'Up', args: ['x'] }, body: [atom('Low', 'x', 'y')] },
            ],
        });
        if (!witness.ok) throw new Error(JSON.stringify(witness.refusals));
        const w = {
            relations: {
                A: { tuples: Array.from({ length: 6 }, (_, i) => ['a', `z${i}`]) },
                B: { tuples: Array.from({ length: 6 }, (_, i) => [`z${i}`, 'b']) },
                C: { tuples: [['a', 'c']] },
            },
        };
        const capped = evaluate(witness.program, w, { caps: { joinRows: 3 } });
        expect(capped.heads.find((x) => x.name === 'Up')!.truncation).toBeNull();
        expect(answer(capped, 'Up', ['a'])).toMatchObject({ value: 'TRUE', witness: { binding: [['x', 'a'], ['y', 'c']] }, support: { count: 1, atLeast: true } });
        expect(answer(evaluateReference(witness.program, w), 'Up', ['a'])).toMatchObject({ witness: { binding: [['x', 'a'], ['y', 'b']] }, support: { count: 2, atLeast: false } });
        expect(exactnessProblems(evaluateReference(witness.program, w), capped)).toEqual([]);
    });
});
