/**
 * `evaluateReference`: the exhaustive einsum, the engine's oracle (Phase 8.0, SEMANTICS). FOR TESTS ONLY: it is not
 * exported from `index.ts`, and its cost is the product of every rule's domain sizes.
 *
 * For each rule it enumerates EVERY binding of the rule's variables over their domains, in variable order with ids
 * ascending (so the first binding found for a tuple is its least), and values each item three ways: TRUE, UNKNOWN
 * (with reasons) or FALSE. A binding is TRUE when every item is TRUE (the product of the body atoms is 1), and
 * UNKNOWN-or-better when no item is FALSE. A head tuple is TRUE when some binding is TRUE (the step of the sum), its
 * support the number of TRUE bindings summed over the head's rules (saturated), its witness the least (rule, binding);
 * otherwise UNKNOWN when some binding is UNKNOWN-or-better, its witness the least such and its reasons that binding's.
 * A recursive stratum is iterated naively: round k values every binding over the tuples of rounds before k, and a
 * tuple new in round k takes the least binding of round k as its witness; true tuples first, then (from scratch) the
 * true-or-unknown ones. Reachability for CLOSURE is an all-pairs closure, checked against the canonical walk.
 *
 * It applies the same input reading (`load`: caps, coverage, ids) and the same fixpoint round bound as the engine,
 * and none of the engine's join, tuple, work or byte caps: under those the engine is held to soundness, not equality.
 */
import type { CompiledProgram, CItem, CRule } from './compiled';
import { isGuard } from './compiled';
import { TL_JOB_CAPS, TL_REQUEST_CAPS, TL_SUPPORT_MAX, type TlCaps } from './constants';
import { pathTo, reachedIndex, walk, type Adjacency, type Walk } from './closure';
import { constId, load, worstAbsence, type EvaluationInput, type Loaded } from './load';
import { TENSOR_LOGIC_VERSION } from './version';
import {
    ABSENT_FALSE,
    ABSENT_NOT_FOUND,
    ABSENT_UNKNOWN,
    formatHead,
    type Evaluation,
    type IdAbsence,
    type IdHeadResult,
    type IdTuple,
    type IdWitness,
    type TruncationReason,
} from './results';

export interface ReferenceOptions {
    readonly mode?: 'JOB' | 'REQUEST';
    /** Lower caps for tests; never above the mode's. */
    readonly caps?: Partial<TlCaps>;
}

interface Entry {
    ids: Int32Array;
    undet: boolean;
    reasons: number;
    support: number;
    witness: IdWitness;
    round: number;
}

const FALSE = 0;
const TRUE = 1;
const UNDET = 2;

function capsFor(options: ReferenceOptions): TlCaps {
    const base = options.mode === 'REQUEST' ? TL_REQUEST_CAPS : TL_JOB_CAPS;
    const c = options.caps ?? {};
    const pick = (k: keyof TlCaps) => Math.min(base[k], c[k] ?? base[k]);
    return { inputRows: pick('inputRows'), joinRows: pick('joinRows'), derivedTuples: pick('derivedTuples'), work: pick('work'), fixpointRounds: pick('fixpointRounds'), bytes: pick('bytes') };
}

export function evaluateReference(compiled: CompiledProgram, input: EvaluationInput, options: ReferenceOptions = {}): Evaluation {
    const caps = capsFor(options);
    const loaded = load(compiled, input, caps);
    const R = loaded.reasons;
    const state: Map<string, Entry>[] = compiled.relations.map(() => new Map());
    const absences: IdAbsence[] = compiled.relations.map((rel) => (rel.derived ? { kind: ABSENT_FALSE, reasons: 0 } : loaded.inputs[rel.id]!.absence));
    const truncations: (TruncationReason | null)[] = compiled.relations.map(() => null);
    const inputSets = compiled.relations.map((rel) => {
        if (rel.derived) return null;
        const t = loaded.inputs[rel.id]!.table;
        const s = new Set<string>();
        for (let i = 0; i < t.n; i++) s.add(t.cols.map((c) => c[i]).join(','));
        return s;
    });
    const domainSize = (d: number) => loaded.domainKeys[d].length;

    // Closure support: for a relation of a lower stratum, all-pairs reachability (true edges; any edges).
    const closureCache = new Map<string, { tReach: boolean[][]; aReach: boolean[][]; tWalks: Walk[]; aWalks: Walk[] }>();
    const closureOf = (rel: number) => {
        const key = String(rel);
        const hit = closureCache.get(key);
        if (hit) return hit;
        const dom = compiled.relations[rel].domains[0];
        const n = domainSize(dom);
        const edges = tuplesOf(rel);
        const build = (anyEdge: boolean) => {
            const m: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
            for (const e of edges) if (anyEdge || !e.undet) m[e.ids[0]][e.ids[1]] = true;
            for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) if (m[i][k]) for (let j = 0; j < n; j++) if (m[k][j]) m[i][j] = true;
            return m;
        };
        const adjacency = (anyEdge: boolean): Adjacency => {
            const list = edges.filter((e) => anyEdge || !e.undet).sort((a, b) => a.ids[0] - b.ids[0] || a.ids[1] - b.ids[1]);
            const to = Int32Array.from(list.map((e) => e.ids[1]));
            const edgeReasons = Int32Array.from(list.map((e) => (e.undet ? e.reasons : 0)));
            return {
                to,
                edgeReasons,
                range: (u: number) => {
                    let s = 0;
                    while (s < list.length && list[s].ids[0] < u) s++;
                    let e = s;
                    while (e < list.length && list[e].ids[0] === u) e++;
                    return [s, e] as const;
                },
            };
        };
        const tAdj = adjacency(false);
        const aAdj = adjacency(true);
        const result = {
            // The engine's closure layer bound is its own: the reference's reachability is exact.
            tReach: build(false),
            aReach: build(true),
            tWalks: Array.from({ length: n }, (_, s) => walk(tAdj, s, n + 1, (a, b) => R.union(a, b))),
            aWalks: Array.from({ length: n }, (_, s) => walk(aAdj, s, n + 1, (a, b) => R.union(a, b))),
        };
        // The canonical walk must reach exactly what the closure reaches (unless its layers ran out).
        for (let s = 0; s < n; s++) {
            for (const [w, m] of [[result.tWalks[s], result.tReach], [result.aWalks[s], result.aReach]] as const) {
                for (let t = 0; t < n; t++) {
                    if ((reachedIndex(w, t) >= 0) !== m[s][t]) throw new Error('tensor-logic reference: the walk disagrees with the closure');
                }
            }
        }
        closureCache.set(key, result);
        return result;
    };

    function tuplesOf(rel: number): { ids: Int32Array; undet: boolean; reasons: number }[] {
        const r = compiled.relations[rel];
        if (!r.derived) {
            const t = loaded.inputs[rel]!.table;
            return Array.from({ length: t.n }, (_, i) => ({ ids: Int32Array.from(t.cols.map((c) => c[i])), undet: false, reasons: 0 }));
        }
        return [...state[rel].values()];
    }

    const constIdOf = (rel: number, col: number, key: string) => constId(loaded, compiled.relations[rel].domains[col], key);

    /** Value one item under a binding; recursive atoms read `view` (the tuples of earlier rounds). */
    function valueItem(rule: CRule, item: CItem, b: Int32Array, anyMode: boolean, view: (rel: number, key: string) => Entry | undefined): [number, number] {
        switch (item.t) {
            case 'ATOM': {
                const ids = item.args.map((a, col) => ('v' in a ? b[a.v] : constIdOf(item.rel, col, a.c)));
                if (ids.some((x) => x < 0)) return [FALSE, 0];
                const key = ids.join(',');
                if (!compiled.relations[item.rel].derived) return [inputSets[item.rel]!.has(key) ? TRUE : FALSE, 0];
                if (item.recursive) {
                    // A recursive atom reads the tuples of earlier rounds; in the true-or-unknown phase a tuple the
                    // true phase derived is TRUE, any other UNKNOWN with its own reasons.
                    const e = view(item.rel, key);
                    if (!e) return [FALSE, 0];
                    if (!anyMode) return [TRUE, 0];
                    return trueFinal[item.rel]?.has(key) ? [TRUE, 0] : [UNDET, e.reasons];
                }
                const e = state[item.rel].get(key);
                if (!e) return [FALSE, 0];
                if (!e.undet) return [TRUE, 0];
                return anyMode ? [UNDET, e.reasons] : [FALSE, 0];
            }
            case 'NEG': {
                const ids = item.args.map((a, col) => ('v' in a ? b[a.v] : constIdOf(item.rel, col, a.c)));
                const rel = compiled.relations[item.rel];
                let present: Entry | 'INPUT' | undefined;
                if (!ids.some((x) => x < 0)) {
                    const key = ids.join(',');
                    present = rel.derived ? state[item.rel].get(key) : inputSets[item.rel]!.has(key) ? 'INPUT' : undefined;
                }
                if (present === 'INPUT') return [FALSE, 0];
                if (present !== undefined) return present.undet ? [UNDET, present.reasons] : [FALSE, 0];
                const abs = absences[item.rel];
                if (abs.kind === ABSENT_FALSE) return [TRUE, 0];
                return [UNDET, R.reason(abs.kind === ABSENT_NOT_FOUND ? 'NEGATION_OVER_EXTRACTED' : 'NEGATION_OVER_UNKNOWN', rel.name)];
            }
            case 'ORDER': {
                const rk = loaded.ranks[item.rank].rankOf;
                const ra = rk[b[item.a]];
                const rb = rk[b[item.b]];
                if (ra < 0 || rb < 0) return [UNDET, R.reason('UNRANKED', compiled.ranks[item.rank].name)];
                return [(item.after ? ra > rb : ra < rb) ? TRUE : FALSE, 0];
            }
            case 'ID':
                return [(b[item.a] === b[item.b]) === item.same ? TRUE : FALSE, 0];
            case 'INSIDE': {
                if (item.itemIsFrame && b[item.item] === b[item.frame]) return [FALSE, 0];
                const fs = loaded.ranks[item.startRank].rankOf[b[item.frame]];
                const fe = loaded.ranks[item.endRank].rankOf[b[item.frame]];
                const is = item.itemIsFrame ? loaded.ranks[item.startRank].rankOf[b[item.item]] : loaded.ranks[item.pointRank].rankOf[b[item.item]];
                const ie = item.itemIsFrame ? loaded.ranks[item.endRank].rankOf[b[item.item]] : is;
                let r = 0;
                if (fs < 0 || (item.itemIsFrame && is < 0)) r = R.union(r, R.reason('UNRANKED', compiled.ranks[item.startRank].name));
                if (fe < 0 || (item.itemIsFrame && ie < 0)) r = R.union(r, R.reason('UNRANKED', compiled.ranks[item.endRank].name));
                if (!item.itemIsFrame && is < 0) r = R.union(r, R.reason('UNRANKED', compiled.ranks[item.pointRank].name));
                if (r !== 0) return [UNDET, r];
                return [fs <= is && ie <= fe ? TRUE : FALSE, 0];
            }
            case 'CLOSURE': {
                const c = closureOf(item.rel);
                const s = b[item.from];
                const t = b[item.to];
                if (c.tReach[s][t]) return [TRUE, 0];
                if (anyMode && c.aReach[s][t]) return [UNDET, c.aWalks[s].reasons[reachedIndex(c.aWalks[s], t)]];
                return [FALSE, 0];
            }
        }
        void rule;
    }

    function pathsOf(rule: CRule, b: Int32Array, anyMode: boolean): { item: number; nodes: number[] }[] {
        const out: { item: number; nodes: number[] }[] = [];
        rule.items.forEach((item, k) => {
            if (item.t !== 'CLOSURE') return;
            const c = closureOf(item.rel);
            const s = b[item.from];
            const t = b[item.to];
            const w = c.tReach[s][t] || !anyMode ? c.tWalks[s] : c.aWalks[s];
            out.push({ item: k, nodes: pathTo(w, s, t) });
        });
        return out;
    }

    /** Every binding of a rule, in lexicographic order: calls `visit` with the binding (reused buffer). */
    function forEachBinding(rule: CRule, visit: (b: Int32Array) => void) {
        const sizes = rule.vars.map((v) => domainSize(v.domain));
        if (sizes.some((s) => s === 0)) return;
        const b = new Int32Array(rule.vars.length);
        for (;;) {
            visit(b);
            let i = rule.vars.length - 1;
            while (i >= 0) {
                b[i]++;
                if (b[i] < sizes[i]) break;
                b[i] = 0;
                i--;
            }
            if (i < 0) return;
        }
    }

    /** One pass of a rule: per head tuple, the least TRUE (or any) binding, the TRUE count and the binding's reasons. */
    function runRule(rule: CRule, anyMode: boolean, view: (rel: number, key: string) => Entry | undefined) {
        const out = new Map<string, { ids: Int32Array; count: number; vals: Int32Array; reasons: number; tFound: boolean }>();
        forEachBinding(rule, (b) => {
            let s = TRUE;
            let reasons = 0;
            for (const item of rule.items) {
                const [v, r] = valueItem(rule, item, b, anyMode, view);
                if (v === FALSE) {
                    s = FALSE;
                    break;
                }
                if (v === UNDET) {
                    s = UNDET;
                    reasons = R.union(reasons, r);
                }
            }
            if (s === FALSE || (s === UNDET && !anyMode)) return;
            const ids = Int32Array.from(rule.headArgs.map((v) => b[v]));
            const key = ids.join(',');
            const seen = out.get(key);
            if (!seen) out.set(key, { ids, count: s === TRUE ? 1 : 0, vals: Int32Array.from(b), reasons: s === TRUE ? 0 : reasons, tFound: s === TRUE });
            else if (s === TRUE) seen.count++;
        });
        return out;
    }

    const satAdd = (a: number, b: number) => Math.min(a + b, TL_SUPPORT_MAX);
    /** A recursive stratum's true tuples, once its true phase is done (read by its true-or-unknown phase). */
    const trueFinal: (Map<string, Entry> | undefined)[] = compiled.relations.map(() => undefined);

    for (const stratum of compiled.strata) {
        if (!stratum.recursive) {
            const head = stratum.heads[0];
            const tMap = new Map<string, Entry>();
            const aMap = new Map<string, Entry>();
            for (const r of stratum.rules) {
                const rule = compiled.rules[r];
                for (const [key, x] of runRule(rule, false, () => undefined)) {
                    const prior = tMap.get(key);
                    if (prior) prior.support = satAdd(prior.support, x.count);
                    else tMap.set(key, { ids: x.ids, undet: false, reasons: 0, support: Math.min(x.count, TL_SUPPORT_MAX), witness: { rule: r, vals: x.vals, round: null, paths: pathsOf(rule, x.vals, false) }, round: 0 });
                }
                for (const [key, x] of runRule(rule, true, () => undefined)) {
                    if (!aMap.has(key)) aMap.set(key, { ids: x.ids, undet: true, reasons: x.reasons, support: 0, witness: { rule: r, vals: x.vals, round: null, paths: pathsOf(rule, x.vals, true) }, round: 0 });
                }
            }
            for (const [key, e] of aMap) if (!tMap.has(key)) tMap.set(key, e);
            state[head] = tMap;
        } else {
            const roundsCap = caps.fixpointRounds;
            const phase = (anyMode: boolean): { st: Map<string, Entry>[]; truncated: boolean } => {
                const st = stratum.heads.map(() => new Map<string, Entry>());
                const at = new Map(stratum.heads.map((h, i) => [h, i]));
                let round = 0;
                for (;;) {
                    round++;
                    const fresh = stratum.heads.map(() => new Map<string, Entry>());
                    const view = (rel: number, key: string) => {
                        const e = st[at.get(rel)!].get(key);
                        return e && e.round < round ? e : undefined;
                    };
                    for (const r of stratum.rules) {
                        const rule = compiled.rules[r];
                        const h = at.get(rule.head)!;
                        for (const [key, x] of runRule(rule, anyMode, view)) {
                            if (st[h].has(key) || fresh[h].has(key)) continue;
                            if (!anyMode && !x.tFound) continue;
                            fresh[h].set(key, {
                                ids: x.ids,
                                undet: anyMode && !x.tFound,
                                reasons: x.tFound ? 0 : x.reasons,
                                support: 0,
                                witness: { rule: r, vals: x.vals, round, paths: pathsOf(rule, x.vals, anyMode) },
                                round,
                            });
                        }
                    }
                    const added = fresh.some((m) => m.size > 0);
                    if (!added) return { st, truncated: false };
                    // The round past the cap is a probe: had it found anything new, the fixpoint was cut.
                    if (round > roundsCap) return { st, truncated: true };
                    fresh.forEach((m, i) => m.forEach((e, k) => st[i].set(k, e)));
                }
            };
            const t = phase(false);
            stratum.heads.forEach((h, i) => (trueFinal[h] = t.st[i]));
            if (t.truncated) {
                stratum.heads.forEach((h, i) => {
                    state[h] = t.st[i];
                    truncations[h] = 'FIXPOINT_ROUNDS';
                });
            } else {
                const a = phase(true);
                stratum.heads.forEach((h, i) => {
                    const m = t.st[i];
                    for (const [k, e] of a.st[i]) if (!m.has(k)) m.set(k, { ...e, undet: true });
                    state[h] = m;
                    if (a.truncated) truncations[h] = 'FIXPOINT_ROUNDS';
                });
            }
        }
        // The stratum's absence: the worst of every relation and rank its rules read outside it (a NOT's guard aside:
        // it holds for every binding the NOT is probed with), and its own cut.
        const inside = new Set(stratum.heads);
        let abs: IdAbsence = { kind: ABSENT_FALSE, reasons: 0 };
        const fold = (x: IdAbsence) => (abs = worstAbsence(R, abs, x));
        for (const r of stratum.rules) {
            for (const item of compiled.rules[r].items) {
                if ((item.t === 'ATOM' || item.t === 'NEG' || item.t === 'CLOSURE') && !inside.has(item.rel) && !isGuard(item)) fold(absences[item.rel]);
                if (item.t === 'ORDER') fold(loaded.ranks[item.rank].absence);
                if (item.t === 'INSIDE') {
                    fold(loaded.ranks[item.startRank].absence);
                    fold(loaded.ranks[item.endRank].absence);
                    if (!item.itemIsFrame) fold(loaded.ranks[item.pointRank].absence);
                }
            }
        }
        for (const h of stratum.heads) if (truncations[h] !== null) fold({ kind: ABSENT_UNKNOWN, reasons: R.reason('TRUNCATED', compiled.relations[h].name) });
        for (const h of stratum.heads) absences[h] = abs;
    }

    const idHeads: IdHeadResult[] = compiled.userHeads.map((h) => ({
        rel: h,
        tuples: [...state[h].values()]
            .sort((x, y) => compareIds(x.ids, y.ids))
            .map((e): IdTuple => ({ ids: e.ids, undet: e.undet, reasons: e.reasons, support: e.support, witness: e.witness })),
        absence: absences[h],
        truncation: truncations[h],
        work: 0,
    }));
    const ctx = { compiled, domainKeys: loaded.domainKeys, domainPopulated: loaded.domainPopulated, reasons: R, supportMax: TL_SUPPORT_MAX };
    const heads = idHeads.map((h) => formatHead(ctx, h));
    return {
        version: TENSOR_LOGIC_VERSION,
        mode: options.mode ?? 'JOB',
        caps,
        heads,
        inputs: loaded.reports,
        stats: { work: 0, bytesPeak: 0, yields: 0, longestStretch: 0, ranges: 0, walks: 0 },
        truncated: heads.some((h) => h.truncation !== null),
    };
}

function compareIds(a: Int32Array, b: Int32Array): number {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return 0;
}

export type { Loaded };
