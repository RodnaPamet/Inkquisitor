/**
 * Seeded random programs for the engine's property tests (Phase 8.0, TESTS).
 *
 * mulberry32 (`tests/helpers/random-graph.ts`), so a failing case is named by its seed and reproduces. A case is a
 * program and its input over small domains: two to four input relations of arity 1 or 2, CLOSED or EXTRACTED (with
 * coverage), TELLING and STORY ranks with some items unranked and ties, sometimes frames, and up to five heads whose
 * rules mix positive atoms (over inputs and lower heads, constants included), BEFORE / AFTER / DISTINCT / SAME /
 * INSIDE, NOT, NOT_BETWEEN, CLOSURE and recursion. Programs are built safe and well typed; the few the compiler still
 * refuses (an unstratified negation through recursion, say) are skipped by the caller and counted.
 *
 * `cut` cases also carry the FULL data the observed input was cut from — relations read one past a small cap, and
 * extracted relations whose uncovered units' tuples were never seen — and a ground-truth program reading every
 * relation as CLOSED, for the false-complete and false-presence measures.
 */
import { rng, type Rng } from '../../helpers/random-graph';
import type { BodyItem, Coverage, EvaluationInput, InnerItem, Program, RankData, RelationData, Term } from '@/lib/tensor-logic';

const int = (next: Rng, lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
const pick = <T>(next: Rng, items: readonly T[]): T => items[Math.floor(next() * items.length)];
const chance = (next: Rng, p: number) => next() < p;

export interface GeneratedCase {
    readonly seed: number;
    readonly program: Program;
    readonly input: EvaluationInput;
    /** Cut cases: every relation as it really is, all CLOSED, nothing cut. */
    readonly groundTruth?: { readonly program: Program; readonly input: EvaluationInput };
}

export interface CaseOptions {
    /** Cut inputs: small caps and uncovered units. */
    readonly cut?: boolean;
    /** Keys per domain (default 1..4; 0 allowed when `allowEmpty`). */
    readonly maxKeys?: number;
    readonly allowEmpty?: boolean;
    readonly maxHeads?: number;
}

interface Rel {
    name: string;
    columns: string[];
    derived: boolean;
}

export function randomCase(seed: number, options: CaseOptions = {}): GeneratedCase {
    const next = rng(seed);
    const maxKeys = options.maxKeys ?? 4;
    const domainNames = ['a', 'b', 'c'].slice(0, int(next, 1, 3));
    const keys: Record<string, string[]> = {};
    for (const d of domainNames) {
        const n = options.allowEmpty && chance(next, 0.04) ? 0 : int(next, 1, maxKeys);
        keys[d] = Array.from({ length: n }, (_, i) => `${d}${i}`);
    }
    const useFrames = chance(next, 0.25);
    if (useFrames) keys.f = Array.from({ length: int(next, 1, 3) }, (_, i) => `f${i}`);

    // Inputs.
    const inputs: Program['inputs'][number][] = [];
    const fullData: Record<string, string[][]> = {};
    const observed: Record<string, RelationData> = {};
    const rels: Rel[] = [];
    const nInputs = int(next, 2, 4);
    for (let i = 0; i < nInputs; i++) {
        const arity = int(next, 1, 2);
        const columns = Array.from({ length: arity }, () => pick(next, domainNames));
        if (arity === 2 && chance(next, 0.4)) columns[1] = columns[0];
        const kind = chance(next, 0.35) ? 'EXTRACTED' : 'CLOSED';
        const name = `R${i}`;
        inputs.push({ name, columns, kind });
        rels.push({ name, columns, derived: false });
        const density = 0.3 + next() * 0.45;
        const tuples: string[][] = [];
        const product = (cols: string[]): string[][] => (cols.length === 0 ? [[]] : product(cols.slice(1)).flatMap((rest) => keys[cols[0]].map((k) => [k, ...rest])));
        for (const t of product(columns)) if (chance(next, density)) tuples.push(t);
        fullData[name] = tuples;
        let seen = tuples;
        const data: { tuples: string[][]; cap?: number; coverage?: RelationData['coverage'] } = { tuples: seen };
        if (kind === 'EXTRACTED') {
            const units = Array.from({ length: int(next, 1, 3) }, (_, u) => `u${u}`);
            const unitOf = new Map(tuples.map((t) => [t.join('|'), pick(next, units)]));
            const states = units.map((u) => ({ key: u, state: (options.cut && chance(next, 0.4) ? pick(next, ['REFUSED', 'DECLINED', 'CUT'] as const) : 'READ') as 'READ' | 'REFUSED' | 'DECLINED' | 'CUT' }));
            const readUnits = new Set(states.filter((s) => s.state === 'READ').map((s) => s.key));
            seen = tuples.filter((t) => readUnits.has(unitOf.get(t.join('|'))!));
            data.tuples = seen;
            data.coverage = { units: chance(next, 0.05) ? [] : states };
        }
        if (options.cut && seen.length > 1 && chance(next, 0.4)) data.cap = int(next, 1, seen.length - 1);
        observed[name] = data;
    }

    // Ranks and orders.
    const rankDomains = domainNames.filter((d) => keys[d].length > 0 || options.allowEmpty);
    const tellingDomain = pick(next, rankDomains.length > 0 ? rankDomains : domainNames);
    const storyDomain = pick(next, domainNames);
    const ranks: NonNullable<Program['ranks']> = [
        { name: 'Telling', domain: tellingDomain, kind: 'CLOSED' },
        { name: 'Story', domain: storyDomain, kind: 'CLOSED' },
    ];
    const rankData: Record<string, { entries: { key: string; rank: number }[] }> = {};
    const rankEntries = (d: string) => keys[d].filter(() => chance(next, 0.85)).map((key) => ({ key, rank: int(next, 0, keys[d].length) }));
    rankData.Telling = { entries: rankEntries(tellingDomain) };
    rankData.Story = { entries: rankEntries(storyDomain) };
    let frames: Program['frames'];
    if (useFrames) {
        ranks.push({ name: 'FrameStart', domain: 'f', kind: 'CLOSED' }, { name: 'FrameEnd', domain: 'f', kind: 'CLOSED' });
        const n = keys[tellingDomain].length + 1;
        const starts: { key: string; rank: number }[] = [];
        const ends: { key: string; rank: number }[] = [];
        for (const f of keys.f) {
            if (chance(next, 0.9)) {
                const s = int(next, 0, n);
                starts.push({ key: f, rank: s });
                if (chance(next, 0.9)) ends.push({ key: f, rank: s + int(next, 0, n) });
            }
        }
        rankData.FrameStart = { entries: starts };
        rankData.FrameEnd = { entries: ends };
        frames = { start: 'FrameStart', end: 'FrameEnd', order: 'TELLING' };
        // An input naming frames, so a rule can bind a frame variable.
        inputs.push({ name: 'Fr', columns: ['f'], kind: 'CLOSED' });
        rels.push({ name: 'Fr', columns: ['f'], derived: false });
        fullData.Fr = keys.f.filter(() => chance(next, 0.8)).map((k) => [k]);
        observed.Fr = { tuples: fullData.Fr };
    }

    // Rules.
    const rules: Program['rules'][number][] = [];
    const nHeads = int(next, 1, options.maxHeads ?? 5);
    const allDomains = useFrames ? [...domainNames, 'f'] : domainNames;
    for (let h = 0; h < nHeads; h++) {
        const name = `H${h}`;
        // A chain recursion over a binary relation whose columns share a domain: reachability, unary or binary,
        // linear on either side or non-linear, sometimes with a filter, so fixpoints run past their first round.
        const edges = rels.filter((x) => x.columns.length === 2 && x.columns[0] === x.columns[1]);
        if (edges.length > 0 && chance(next, 0.35)) {
            const e = pick(next, edges);
            const d = e.columns[0];
            const shape = int(next, 0, 3);
            const extra = (): BodyItem[] => {
                const out: BodyItem[] = [];
                if (chance(next, 0.3) && d === tellingDomain) out.push({ kind: chance(next, 0.5) ? 'BEFORE' : 'AFTER', a: 'x', b: 'z', order: 'TELLING' });
                if (chance(next, 0.25)) out.push({ kind: 'DISTINCT', a: 'x', b: 'z' });
                const unary = rels.filter((x) => x.columns.length === 1 && x.columns[0] === d && x.name !== name);
                if (chance(next, 0.25) && unary.length > 0) out.push({ kind: 'NOT', items: [{ kind: 'ATOM', rel: pick(next, unary).name, args: [{ var: 'z' }] }] });
                return out;
            };
            const atom = (rel: string, a: string, b: string): BodyItem => ({ kind: 'ATOM', rel, args: [{ var: a }, { var: b }] });
            if (shape === 3) {
                const sources = rels.filter((x) => x.columns.length === 1 && x.columns[0] === d && x.name !== name);
                if (sources.length > 0) {
                    rules.push({ head: { rel: name, args: ['x'] }, body: [{ kind: 'ATOM', rel: pick(next, sources).name, args: [{ var: 'x' }] }] });
                    rules.push({ head: { rel: name, args: ['z'] }, body: [{ kind: 'ATOM', rel: name, args: [{ var: 'y' }] }, atom(e.name, 'y', 'z'), ...extra().filter((b) => b.kind !== 'BEFORE' && b.kind !== 'AFTER' && b.kind !== 'DISTINCT')] });
                    rels.push({ name, columns: [d], derived: true });
                    continue;
                }
            }
            rules.push({ head: { rel: name, args: ['x', 'z'] }, body: [atom(e.name, 'x', 'z'), ...extra()] });
            const step = shape === 0 ? [atom(name, 'x', 'y'), atom(e.name, 'y', 'z')] : shape === 1 ? [atom(e.name, 'x', 'y'), atom(name, 'y', 'z')] : [atom(name, 'x', 'y'), atom(name, 'y', 'z')];
            rules.push({ head: { rel: name, args: ['x', 'z'] }, body: [...step, ...extra()] });
            rels.push({ name, columns: [d, d], derived: true });
            continue;
        }
        const nRules = int(next, 1, 2);
        let headColumns: string[] | null = null;
        const recursive = chance(next, 0.3);
        for (let r = 0; r < nRules; r++) {
            const vars: { name: string; domain: string }[] = [];
            let vn = 0;
            const newVar = (domain: string) => {
                const v = { name: `v${vn++}`, domain };
                vars.push(v);
                return v;
            };
            const body: BodyItem[] = [];
            const atomOver = (rel: Rel, bindNew: boolean): InnerItem => {
                const args: Term[] = rel.columns.map((d) => {
                    if (chance(next, 0.08) && keys[d].length > 0) return { const: chance(next, 0.85) ? pick(next, keys[d]) : `${d}x` };
                    const existing = vars.filter((v) => v.domain === d);
                    if (existing.length > 0 && (!bindNew || chance(next, 0.55))) return { var: pick(next, existing).name };
                    return { var: newVar(d).name };
                });
                return { kind: 'ATOM', rel: rel.name, args };
            };
            const lower = rels.filter((x) => !x.derived || x.name !== name);
            const nAtoms = int(next, 1, 3);
            for (let a = 0; a < nAtoms; a++) {
                const choices = recursive && r > 0 && headColumns ? [...lower, { name, columns: headColumns, derived: true }] : lower;
                body.push(atomOver(pick(next, choices), true));
            }
            if (recursive && r > 0 && headColumns && !body.some((b) => b.kind === 'ATOM' && b.rel === name)) {
                body.push(atomOver({ name, columns: headColumns, derived: true }, true));
            }
            const boundOf = (d: string) => vars.filter((v) => v.domain === d);
            // Comparisons over bound variables.
            if (chance(next, 0.45)) {
                const order = chance(next, 0.6) ? 'TELLING' : 'STORY';
                const d = order === 'TELLING' ? tellingDomain : storyDomain;
                const vs = boundOf(d);
                if (vs.length > 0) body.push({ kind: chance(next, 0.5) ? 'BEFORE' : 'AFTER', a: pick(next, vs).name, b: pick(next, vs).name, order });
            }
            if (chance(next, 0.3)) {
                const d = pick(next, allDomains);
                const vs = boundOf(d);
                if (vs.length > 0) body.push({ kind: chance(next, 0.5) ? 'DISTINCT' : 'SAME', a: pick(next, vs).name, b: pick(next, vs).name });
            }
            if (useFrames && chance(next, 0.35)) {
                const fr = boundOf('f').length > 0 ? pick(next, boundOf('f')) : null;
                const frame = fr ?? (() => {
                    const v = newVar('f');
                    body.push({ kind: 'ATOM', rel: 'Fr', args: [{ var: v.name }] });
                    return v;
                })();
                const items = [...boundOf(tellingDomain), ...boundOf('f')];
                if (items.length > 0) body.push({ kind: 'INSIDE', item: pick(next, items).name, frame: frame.name });
            }
            // A closure over a binary relation whose columns share a domain.
            const binary = rels.filter((x) => x.columns.length === 2 && x.columns[0] === x.columns[1] && x.name !== name);
            if (binary.length > 0 && chance(next, 0.25)) {
                const rel = pick(next, binary);
                const vs = boundOf(rel.columns[0]);
                if (vs.length > 0) {
                    const to = chance(next, 0.5) && vs.length > 0 ? pick(next, vs) : newVar(rel.columns[0]);
                    body.push({ kind: 'CLOSURE', rel: rel.name, from: pick(next, vs).name, to: to.name });
                }
            }
            // Negations over inputs and lower heads (never the head's own stratum).
            const negatable = rels.filter((x) => x.name !== name);
            if (chance(next, 0.35) && negatable.length > 0) {
                const outer = [...vars];
                const inner = atomOver(pick(next, negatable), true);
                const items: InnerItem[] = [inner];
                const innerVars = inner.kind === 'ATOM' ? inner.args.filter((t): t is { var: string } => 'var' in t).map((t) => t.var) : [];
                if (chance(next, 0.3)) {
                    const local = vars.filter((v) => innerVars.includes(v.name) && v.domain === tellingDomain);
                    if (local.length > 0) items.push({ kind: chance(next, 0.5) ? 'BEFORE' : 'AFTER', a: pick(next, local).name, b: pick(next, local).name, order: 'TELLING' });
                }
                body.push({ kind: 'NOT', items });
                // Locals of the NOT must not leak out: drop them from the outer variables.
                vars.splice(0, vars.length, ...outer.filter((v) => !innerVars.includes(v.name) || outer.includes(v)));
            }
            if (chance(next, 0.2)) {
                const order = chance(next, 0.6) ? 'TELLING' : 'STORY';
                const d = order === 'TELLING' ? tellingDomain : storyDomain;
                const vs = boundOf(d);
                const carriers = rels.filter((x) => x.name !== name && x.columns.includes(d));
                if (vs.length > 0 && carriers.length > 0) {
                    const carrier = pick(next, carriers);
                    const between = `w${vn++}`;
                    const args: Term[] = carrier.columns.map((cd, i) => (cd === d && i === carrier.columns.indexOf(d) ? { var: between } : boundOf(cd).length > 0 && chance(next, 0.5) ? { var: pick(next, boundOf(cd)).name } : { var: `w${vn++}` }));
                    body.push({ kind: 'NOT_BETWEEN', start: pick(next, vs).name, end: pick(next, vs).name, order, between, items: [{ kind: 'ATOM', rel: carrier.name, args }] });
                }
            }
            // The head: 0..2 bound variables, its columns fixed by its first rule.
            const outerVars = vars.filter((v) => body.some((b) => (b.kind === 'ATOM' && b.args.some((t) => 'var' in t && t.var === v.name)) || (b.kind === 'CLOSURE' && b.to === v.name)));
            let headArgs: string[];
            if (headColumns === null) {
                const arity = Math.min(int(next, 0, 2), outerVars.length);
                headArgs = Array.from({ length: arity }, () => pick(next, outerVars).name);
                headColumns = headArgs.map((a) => vars.find((v) => v.name === a)!.domain);
            } else {
                const cols = headColumns;
                const ok = cols.every((d) => outerVars.some((v) => v.domain === d));
                if (!ok) continue;
                headArgs = cols.map((d) => pick(next, outerVars.filter((v) => v.domain === d)).name);
            }
            rules.push({ head: { rel: name, args: headArgs }, body });
        }
        if (headColumns !== null) rels.push({ name, columns: headColumns, derived: true });
    }
    if (rules.length === 0) rules.push({ head: { rel: 'H0', args: [] }, body: [{ kind: 'ATOM', rel: inputs[0].name, args: inputs[0].columns.map((_, i) => ({ var: `z${i}` })) }] });

    const program: Program = { version: 1, inputs, ranks, orders: { TELLING: 'Telling', STORY: 'Story' }, frames, rules };
    const input: EvaluationInput = { relations: observed, ranks: rankData };
    if (!options.cut) return { seed, program, input: { relations: Object.fromEntries(Object.entries(observed).map(([k, v]) => [k, v])), ranks: rankData } };
    const gtProgram: Program = { ...program, inputs: inputs.map((i) => ({ ...i, kind: 'CLOSED' })) };
    const gtInput: EvaluationInput = { relations: Object.fromEntries(Object.entries(fullData).map(([k, v]) => [k, { tuples: v }])), ranks: rankData };
    return { seed, program, input, groundTruth: { program: gtProgram, input: gtInput } };
}

/** Every tuple of a head's column domains (keys), for exhaustive answer checks. */
export function domainTuples(columns: readonly (readonly string[])[]): string[][] {
    if (columns.length === 0) return [[]];
    const rest = domainTuples(columns.slice(1));
    return columns[0].flatMap((k) => rest.map((r) => [k, ...r]));
}

/**
 * Hub cases for the RANGE path: occurrences of a few codes whose "who" slot is mostly one entity, joined on that
 * entity and ordered by BEFORE / AFTER over the telling rank (ties and unranked occurrences included), sometimes read
 * through a lower head whose rows are unknown (a negation over an extracted relation), sometimes with a second
 * comparison on the same variable or a mixed direction (which the range must refuse and leave to the product).
 */
export function randomHubCase(seed: number): GeneratedCase {
    const next = rng(seed * 7 + 3);
    const nOcc = int(next, 2, 7);
    const occs = Array.from({ length: nOcc }, (_, i) => `o${i}`);
    const ents = ['e0', 'e1', 'e2'].slice(0, int(next, 1, 3));
    const codes = ['c0', 'c1', 'c2'];
    const occ: string[][] = occs.map((o) => [o, pick(next, codes)]);
    const who: string[][] = occs.map((o) => [o, chance(next, 0.75) ? ents[0] : pick(next, ents)]);
    const marked: string[][] = occs.filter(() => chance(next, 0.4)).map((o) => [o]);
    const extracted = chance(next, 0.5);
    const program: Program = {
        version: 1,
        inputs: [
            { name: 'Occ', columns: ['occ', 'code'], kind: 'CLOSED' },
            { name: 'Who', columns: ['occ', 'entity'], kind: 'CLOSED' },
            { name: 'Marked', columns: ['occ'], kind: extracted ? 'EXTRACTED' : 'CLOSED' },
        ],
        ranks: [{ name: 'Pos', domain: 'occ', kind: 'CLOSED' }],
        orders: { TELLING: 'Pos' },
        rules: [],
    };
    const rules: Program['rules'][number][] = [];
    // A lower head: occurrences not marked (unknown when Marked is extracted).
    rules.push({ head: { rel: 'Free', args: ['o'] }, body: [{ kind: 'ATOM', rel: 'Occ', args: [{ var: 'o' }, { var: 'c' }] }, { kind: 'NOT', items: [{ kind: 'ATOM', rel: 'Marked', args: [{ var: 'o' }] }] }] });
    const legs = int(next, 2, 3);
    const body: BodyItem[] = [];
    for (let l = 1; l <= legs; l++) {
        const free = chance(next, 0.3);
        const args: Term[] = [{ var: `o${l}` }];
        if (!free) args.push(chance(next, 0.7) ? { const: pick(next, codes) } : { var: `k${l}` });
        body.push({ kind: 'ATOM', rel: free ? 'Free' : 'Occ', args });
        body.push({ kind: 'ATOM', rel: 'Who', args: [{ var: `o${l}` }, { var: 'd' }] });
    }
    const pairs: [number, number][] = legs === 2 ? [[1, 2]] : [[1, 2], [1, 3], [2, 3]];
    for (const [a, b] of pairs) if (chance(next, 0.75)) body.push({ kind: chance(next, 0.6) ? 'BEFORE' : 'AFTER', a: `o${a}`, b: `o${b}`, order: 'TELLING' });
    if (!body.some((x) => x.kind === 'BEFORE' || x.kind === 'AFTER')) body.push({ kind: 'BEFORE', a: 'o1', b: 'o2', order: 'TELLING' });
    const headArgs = chance(next, 0.5) ? ['d'] : chance(next, 0.5) ? [] : ['d', `o${legs}`];
    rules.push({ head: { rel: 'Hub', args: headArgs }, body });
    const input: EvaluationInput = {
        relations: {
            Occ: { tuples: occ },
            Who: { tuples: who },
            Marked: extracted ? { tuples: marked, coverage: { units: [{ key: 'u', state: 'READ' }] } } : { tuples: marked },
        },
        ranks: { Pos: { entries: occs.filter(() => chance(next, 0.85)).map((key) => ({ key, rank: int(next, 0, nOcc - 1) })) } },
    };
    return { seed, program: { ...program, rules }, input };
}

function shuffled<T>(items: readonly T[], next: Rng): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/**
 * The same input in another order: every relation's tuples, every rank's entries and every coverage's units shuffled,
 * and the relations and ranks listed in another order. Nothing the engine answers may depend on it.
 */
export function shuffleInput(input: EvaluationInput, seed: number): EvaluationInput {
    const next = rng(seed);
    const coverage = (c: { coverage?: Coverage }): { coverage?: Coverage } => (c.coverage ? { coverage: { units: shuffled(c.coverage.units, next) } } : {});
    const relations: Record<string, RelationData> = Object.fromEntries(
        shuffled(Object.entries(input.relations), next).map(([name, r]) => [name, { ...r, tuples: shuffled(r.tuples, next), ...coverage(r) }]),
    );
    const ranks: Record<string, RankData> | undefined = input.ranks
        ? Object.fromEntries(shuffled(Object.entries(input.ranks), next).map(([name, r]) => [name, { ...r, entries: shuffled(r.entries, next), ...coverage(r) }]))
        : undefined;
    return ranks ? { relations, ranks } : { relations };
}
