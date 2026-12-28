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
import { randomCase, randomHubCase } from './random-programs';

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

    it('over seeded programs under random caps, every premise of every TRUE witness holds in the uncapped reference', () => {
        const tally = { evaluations: 0, truncatedHeadsWithTuples: 0, recursiveTruncatedWithTuples: 0, tuples: 0 };
        const problems: string[] = [];
        for (let seed = 1; seed <= 500; seed++) {
            const c = seed % 5 === 0 ? randomHubCase(seed) : randomCase(seed, { allowEmpty: true });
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
                }
                for (const p of witnessProblems(c.program, compiled.program, c.input, reference, e)) problems.push(`seed ${seed} caps ${JSON.stringify(caps)}: ${p.head}(${p.keys.join(',')}) rests on ${p.premise}`);
            }
        }
        expect(problems.slice(0, 5)).toEqual([]);
        // The measure means something only if the caps cut heads that still hold tuples, recursive ones included.
        expect(tally.evaluations).toBeGreaterThan(2_500);
        expect(tally.tuples).toBeGreaterThan(5_000);
        expect(tally.truncatedHeadsWithTuples).toBeGreaterThan(300);
        expect(tally.recursiveTruncatedWithTuples).toBeGreaterThan(30);
    });
});
