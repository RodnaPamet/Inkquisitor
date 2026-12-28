/**
 * Reading an evaluation's input into ids and integer columns (Phase 8.0, the INPUT SHAPE and BOUNDS).
 *
 * THE INPUT. Every relation the program declares is given as tuples of STABLE KEYS (strings), every rank relation
 * as entries `{ key, rank }`. Each may carry:
 *   cap        the read's bound: the caller read cap + 1 rows, and more than `cap` rows GIVEN (a repeated row
 *              counted) means the read was cut, and the relation is TRUNCATED. The rows are de-duplicated and sorted
 *              by key (code-unit order, column by column) and the first `cap` distinct ones kept. A cap past the
 *              mode's input cap is the mode's.
 *   truncated  the caller's own read was cut somewhere the engine cannot see.
 *   coverage   REQUIRED for an EXTRACTED relation (and refused on a CLOSED one): which UNITS were read in full and
 *              which were refused, declined or cut. Units are opaque keys. Coverage is complete when at least one
 *              unit is listed and every unit is READ; with no unit it is NONE; otherwise INCOMPLETE.
 *
 * WHAT AN ABSENT TUPLE OF AN INPUT MEANS (its absence): CLOSED and untruncated: FALSE; EXTRACTED, complete and
 * untruncated: NOT_FOUND; otherwise UNKNOWN, with TRUNCATED, UNCOVERED_UNIT or NO_COVERAGE.
 *
 * IDS. Each domain's keys (every kept key in a column or rank entry of that domain) are sorted by code unit and
 * numbered 0..n−1, inside this evaluation only; id order is key order, so every sort by ids is a sort by keys. A
 * constant of the program that names no key of its domain matches nothing.
 */
import type { CompiledProgram } from './compiled';
import { cmpString } from './compile';
import type { TlCaps } from './constants';
import type { IdAbsence, InputReport, UnknownReason, UnknownReasonCode } from './results';
import { ABSENT_FALSE, ABSENT_NOT_FOUND, ABSENT_UNKNOWN } from './results';
import { SORT_RUN, sortSteps } from './sort';

export type UnitState = 'READ' | 'REFUSED' | 'DECLINED' | 'CUT';

export interface Coverage {
    readonly units: readonly { readonly key: string; readonly state: UnitState }[];
}

export interface RelationData {
    readonly tuples: readonly (readonly string[])[];
    readonly cap?: number;
    readonly truncated?: boolean;
    readonly coverage?: Coverage;
}

export interface RankData {
    readonly entries: readonly { readonly key: string; readonly rank: number }[];
    readonly cap?: number;
    readonly truncated?: boolean;
    readonly coverage?: Coverage;
}

export interface EvaluationInput {
    readonly relations: Readonly<Record<string, RelationData>>;
    readonly ranks?: Readonly<Record<string, RankData>>;
}

const REASON_ORDER: readonly UnknownReasonCode[] = ['TRUNCATED', 'UNCOVERED_UNIT', 'NO_COVERAGE', 'NEGATION_OVER_EXTRACTED', 'NEGATION_OVER_UNKNOWN', 'UNRANKED'];

/**
 * Interned sets of unknown reasons. A reason is (code, relation); a set is its reasons in (code, relation) order; set
 * 0 is empty. Ids are this evaluation's own; `list` gives the reasons themselves.
 */
export class ReasonSets {
    private readonly reasons: UnknownReason[] = [];
    private readonly reasonIds = new Map<string, number>();
    private readonly sets: number[][] = [[]];
    private readonly setIds = new Map<string, number>([['', 0]]);
    private readonly unions = new Map<number, Map<number, number>>();

    reason(code: UnknownReasonCode, relation: string): number {
        const key = `${code}\u0000${relation}`;
        let id = this.reasonIds.get(key);
        if (id === undefined) {
            id = this.reasons.length;
            this.reasons.push({ code, relation });
            this.reasonIds.set(key, id);
        }
        return this.intern([id]);
    }

    private compareReason(a: number, b: number): number {
        const ra = this.reasons[a];
        const rb = this.reasons[b];
        const c = REASON_ORDER.indexOf(ra.code) - REASON_ORDER.indexOf(rb.code);
        return c !== 0 ? c : cmpString(ra.relation, rb.relation);
    }

    private intern(ids: number[]): number {
        const sorted = [...new Set(ids)].sort((a, b) => this.compareReason(a, b));
        const key = sorted.join(',');
        let id = this.setIds.get(key);
        if (id === undefined) {
            id = this.sets.length;
            this.sets.push(sorted);
            this.setIds.set(key, id);
        }
        return id;
    }

    union(a: number, b: number): number {
        if (a === b || b === 0) return a;
        if (a === 0) return b;
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        let row = this.unions.get(lo);
        if (!row) {
            row = new Map();
            this.unions.set(lo, row);
        }
        let id = row.get(hi);
        if (id === undefined) {
            id = this.intern([...this.sets[lo], ...this.sets[hi]]);
            row.set(hi, id);
        }
        return id;
    }

    list(set: number): UnknownReason[] {
        return this.sets[set].map((r) => this.reasons[r]);
    }
}

/** Worst of two absences: UNKNOWN (reasons joined) over NOT_FOUND over FALSE. */
export function worstAbsence(reasons: ReasonSets, a: IdAbsence, b: IdAbsence): IdAbsence {
    if (a.kind === ABSENT_UNKNOWN && b.kind === ABSENT_UNKNOWN) return { kind: ABSENT_UNKNOWN, reasons: reasons.union(a.reasons, b.reasons) };
    if (a.kind === ABSENT_UNKNOWN) return a;
    if (b.kind === ABSENT_UNKNOWN) return b;
    return a.kind >= b.kind ? a : b;
}

/** A relation as integer columns, rows sorted by ids and unique; a derived head's unknown rows carry their reasons. */
export interface Table {
    readonly arity: number;
    readonly cols: readonly Int32Array[];
    readonly n: number;
    /** 1 where the row is UNKNOWN (derived heads only); null when every row is TRUE. */
    readonly undet: Uint8Array | null;
    readonly reasons: Int32Array | null;
}

export interface LoadedInput {
    readonly table: Table;
    readonly absence: IdAbsence;
    readonly truncated: boolean;
}

export interface LoadedRank {
    /** Rank per id of the rank's domain; −1 where the entity has none. */
    readonly rankOf: Int32Array;
    readonly absence: IdAbsence;
    readonly truncated: boolean;
}

export interface Loaded {
    readonly domainKeys: readonly (readonly string[])[];
    readonly domainIds: readonly ReadonlyMap<string, number>[];
    /** By relation id; null for a derived head. */
    readonly inputs: readonly (LoadedInput | null)[];
    readonly ranks: readonly LoadedRank[];
    readonly reasons: ReasonSets;
    readonly reports: readonly InputReport[];
    /** Bytes of the typed arrays loading allocated, each held before it was. */
    readonly bytes: number;
    /** A typed array did not fit the evaluation's room: it and every later one were not allocated (tables left empty). */
    readonly refused: boolean;
}

function checkCap(cap: number | undefined, name: string, modeCap: number): number {
    if (cap === undefined) return modeCap;
    if (!Number.isInteger(cap) || cap < 1) throw new RangeError(`tensor-logic: the cap of "${name}" must be a positive integer, got ${cap}`);
    return Math.min(cap, modeCap);
}

function compareTuples(a: readonly string[], b: readonly string[]): number {
    for (let i = 0; i < a.length; i++) {
        const c = cmpString(a[i], b[i]);
        if (c !== 0) return c;
    }
    return 0;
}

/** What loading tells its evaluation: what it reads, and the typed arrays it is about to allocate. */
export interface LoadMeter {
    /** `n` units read (never refused: loading is judged once it ends); true when the event loop is to be given back now. */
    read(n: number): boolean;
    /** Hold `bytes` of typed arrays about to be allocated; false when they do not fit, and nothing is allocated then. */
    hold(bytes: number): boolean;
}

const FREE_LOAD_METER: LoadMeter = { read: () => false, hold: () => true };

/** Indices of `items` in the order `cmp` gives them (ties by index, so a total order), through the one sort. */
function* sortedBy<T>(items: readonly T[], cmp: (a: T, b: T) => number, meter: LoadMeter): Generator<void, readonly number[]> {
    const n = items.length;
    const idx = new Array<number>(n);
    const sorted = yield* sortSteps(idx, n, (x, y) => cmp(items[x], items[y]) || x - y, n > SORT_RUN ? new Array<number>(n) : null, { tick: (k) => meter.read(k) }, { identity: true });
    return sorted as number[];
}

type CoverageState = 'COMPLETE' | 'INCOMPLETE' | 'NONE' | null;

function* coverageOf(name: string, status: 'CLOSED' | 'EXTRACTED', coverage: Coverage | undefined, meter: LoadMeter): Generator<void, { state: CoverageState; uncovered: string[] }> {
    if (status === 'CLOSED') {
        if (coverage !== undefined) throw new TypeError(`tensor-logic: "${name}" is CLOSED and carries no coverage`);
        return { state: null, uncovered: [] };
    }
    if (coverage === undefined) throw new TypeError(`tensor-logic: "${name}" is EXTRACTED and needs its coverage`);
    if (coverage.units.length === 0) return { state: 'NONE', uncovered: [] };
    const seen = new Set<string>();
    const uncovered: string[] = [];
    for (const u of coverage.units) {
        if (u.state !== 'READ' && !seen.has(u.key)) {
            seen.add(u.key);
            uncovered.push(u.key);
        }
        if (meter.read(1)) yield;
    }
    const order = yield* sortedBy(uncovered, cmpString, meter);
    return { state: uncovered.length === 0 ? 'COMPLETE' : 'INCOMPLETE', uncovered: order.map((i) => uncovered[i]) };
}

function absenceOf(reasons: ReasonSets, name: string, status: 'CLOSED' | 'EXTRACTED', truncated: boolean, coverage: CoverageState): IdAbsence {
    let set = 0;
    if (truncated) set = reasons.union(set, reasons.reason('TRUNCATED', name));
    if (coverage === 'INCOMPLETE') set = reasons.union(set, reasons.reason('UNCOVERED_UNIT', name));
    if (coverage === 'NONE') set = reasons.union(set, reasons.reason('NO_COVERAGE', name));
    if (set !== 0) return { kind: ABSENT_UNKNOWN, reasons: set };
    return { kind: status === 'CLOSED' ? ABSENT_FALSE : ABSENT_NOT_FOUND, reasons: 0 };
}

interface KeptRelation {
    readonly tuples: (readonly string[])[];
    readonly truncated: boolean;
    readonly status: 'CLOSED' | 'EXTRACTED';
    readonly coverage: { state: CoverageState; uncovered: string[] };
}

/**
 * Loading's steps. Every pass over what was given reads one unit a row (or entry, key or unit) and may give the event
 * loop back: a relation's rows are checked, sorted by key (the one sort, `sort.ts`) and read in that order until
 * `cap` distinct rows are kept; a rank's entries are checked, their keys sorted and read until `cap` are kept; each
 * domain's keys are sorted and numbered; an extracted input's units are read and the uncovered ones sorted. Only
 * then are the typed arrays allocated, relation by relation and rank by rank, each held first: once one does not fit,
 * nothing more is allocated (every later table is left empty) and the load is `refused`, which the engine reads as
 * the byte cap reached while loading. The JavaScript arrays and maps loading builds on the way are not typed arrays
 * and are not counted (as the given tuples themselves are not).
 */
export function* loadSteps(compiled: CompiledProgram, input: EvaluationInput, caps: TlCaps, meter: LoadMeter): Generator<void, Loaded> {
    const reasons = new ReasonSets();
    const domainSets = compiled.domains.map(() => new Set<string>());
    const kept: (KeptRelation | null)[] = compiled.relations.map(() => null);
    for (const rel of compiled.relations) {
        if (rel.derived) continue;
        // An own member only: a name such as `constructor` must not read Object.prototype's member as its data.
        const data = Object.hasOwn(input.relations, rel.name) ? input.relations[rel.name] : undefined;
        if (data === undefined) throw new TypeError(`tensor-logic: no data for input "${rel.name}"`);
        const cap = checkCap(data.cap, rel.name, caps.inputRows);
        for (const t of data.tuples) {
            if (t.length !== rel.arity || t.some((k) => typeof k !== 'string' || k.length === 0)) {
                throw new TypeError(`tensor-logic: a tuple of "${rel.name}" is not ${rel.arity} non-empty keys`);
            }
            if (meter.read(1)) yield;
        }
        const order = yield* sortedBy(data.tuples, compareTuples, meter);
        const tuples: (readonly string[])[] = [];
        for (let k = 0; k < order.length && tuples.length < cap; k++) {
            const t = data.tuples[order[k]];
            if (tuples.length === 0 || compareTuples(tuples[tuples.length - 1], t) !== 0) {
                tuples.push(t);
                t.forEach((key, col) => domainSets[rel.domains[col]].add(key));
            }
            if (meter.read(1)) yield;
        }
        // Judged on the rows GIVEN: a repeated row among cap + 1 read is still a read cut past its cap.
        const cut = data.tuples.length > cap;
        kept[rel.id] = { tuples, truncated: cut || data.truncated === true, status: rel.status!, coverage: yield* coverageOf(rel.name, rel.status!, data.coverage, meter) };
    }
    const keptRanks: { entries: [string, number][]; truncated: boolean; coverage: { state: CoverageState; uncovered: string[] } }[] = [];
    for (const rank of compiled.ranks) {
        const data = input.ranks !== undefined && Object.hasOwn(input.ranks, rank.name) ? input.ranks[rank.name] : undefined;
        if (data === undefined) throw new TypeError(`tensor-logic: no data for rank relation "${rank.name}"`);
        const cap = checkCap(data.cap, rank.name, caps.inputRows);
        const byKey = new Map<string, number>();
        const keys: string[] = [];
        for (const e of data.entries) {
            if (typeof e.key !== 'string' || e.key.length === 0) throw new TypeError(`tensor-logic: an entry of "${rank.name}" has no key`);
            if (!Number.isInteger(e.rank) || e.rank < 0 || e.rank > 0x7fffffff) throw new RangeError(`tensor-logic: a rank of "${rank.name}" is not a non-negative int32`);
            const prior = byKey.get(e.key);
            if (prior !== undefined && prior !== e.rank) throw new RangeError(`tensor-logic: "${rank.name}" gives one key two ranks`);
            if (prior === undefined) keys.push(e.key);
            byKey.set(e.key, e.rank);
            if (meter.read(1)) yield;
        }
        const order = yield* sortedBy(keys, cmpString, meter);
        const entries: [string, number][] = [];
        for (let k = 0; k < order.length && entries.length < cap; k++) {
            const key = keys[order[k]];
            entries.push([key, byKey.get(key)!]);
            domainSets[rank.domain].add(key);
            if (meter.read(1)) yield;
        }
        // Judged on the entries GIVEN, as a relation's rows are.
        const cut = data.entries.length > cap;
        keptRanks.push({ entries, truncated: cut || data.truncated === true, coverage: yield* coverageOf(rank.name, rank.status, data.coverage, meter) });
    }

    const domainKeys: string[][] = [];
    const domainIds: Map<string, number>[] = [];
    for (const set of domainSets) {
        const unsorted = [...set];
        const order = yield* sortedBy(unsorted, cmpString, meter);
        const keys = new Array<string>(unsorted.length);
        const ids = new Map<string, number>();
        for (let i = 0; i < order.length; i++) {
            keys[i] = unsorted[order[i]];
            ids.set(keys[i], i);
            if (meter.read(1)) yield;
        }
        domainKeys.push(keys);
        domainIds.push(ids);
    }

    // The typed arrays, each held before it is allocated.
    let bytes = 0;
    let refused = false;
    const inputs: (LoadedInput | null)[] = [];
    for (const rel of compiled.relations) {
        if (rel.derived) {
            inputs.push(null);
            continue;
        }
        const k = kept[rel.id]!;
        const absence = absenceOf(reasons, rel.name, k.status, k.truncated, k.coverage.state);
        const n = k.tuples.length;
        const need = rel.arity * 4 * n;
        if (refused || !meter.hold(need)) {
            refused = true;
            inputs.push({ table: { arity: rel.arity, cols: rel.domains.map(() => new Int32Array(0)), n: 0, undet: null, reasons: null }, absence, truncated: k.truncated });
            continue;
        }
        bytes += need;
        const cols = rel.domains.map(() => new Int32Array(n));
        for (let row = 0; row < n; row++) {
            const t = k.tuples[row];
            for (let col = 0; col < rel.arity; col++) cols[col][row] = domainIds[rel.domains[col]].get(t[col])!;
            if (meter.read(1)) yield;
        }
        inputs.push({ table: { arity: rel.arity, cols, n, undet: null, reasons: null }, absence, truncated: k.truncated });
    }
    const ranks: LoadedRank[] = [];
    for (let i = 0; i < compiled.ranks.length; i++) {
        const rank = compiled.ranks[i];
        const k = keptRanks[i];
        const absence = absenceOf(reasons, rank.name, rank.status, k.truncated, k.coverage.state);
        const size = domainKeys[rank.domain].length;
        if (refused || !meter.hold(4 * size)) {
            refused = true;
            ranks.push({ rankOf: new Int32Array(0), absence, truncated: k.truncated });
            continue;
        }
        bytes += 4 * size;
        const rankOf = new Int32Array(size).fill(-1);
        for (const [key, r] of k.entries) {
            rankOf[domainIds[rank.domain].get(key)!] = r;
            if (meter.read(1)) yield;
        }
        ranks.push({ rankOf, absence, truncated: k.truncated });
    }
    const reports: InputReport[] = [
        ...compiled.relations
            .filter((r) => !r.derived)
            .map((rel): InputReport => {
                const k = kept[rel.id]!;
                return { name: rel.name, kind: 'RELATION', status: k.status, rows: k.tuples.length, truncated: k.truncated, coverage: k.coverage.state, uncoveredUnits: k.coverage.uncovered };
            }),
        ...compiled.ranks.map((rank, i): InputReport => ({
            name: rank.name,
            kind: 'RANK',
            status: rank.status,
            rows: keptRanks[i].entries.length,
            truncated: keptRanks[i].truncated,
            coverage: keptRanks[i].coverage.state,
            uncoveredUnits: keptRanks[i].coverage.uncovered,
        })),
    ].sort((a, b) => cmpString(a.name, b.name));
    return { domainKeys, domainIds, inputs, ranks, reasons, reports, bytes, refused };
}

/** Loading driven to the end with nothing counted or refused (the reference evaluator's). */
export function load(compiled: CompiledProgram, input: EvaluationInput, caps: TlCaps): Loaded {
    const gen = loadSteps(compiled, input, caps, FREE_LOAD_METER);
    for (;;) {
        const step = gen.next();
        if (step.done) return step.value;
    }
}

/** A constant's id in its domain, or −1 when the key is not in it (the atom then matches nothing). */
export function constId(loaded: Loaded, domain: number, key: string): number {
    return loaded.domainIds[domain].get(key) ?? -1;
}
