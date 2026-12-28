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
import { TL_KEY_MAX_CHARS, type TlCaps } from './constants';
import type { IdAbsence, InputReport, UnknownReason, UnknownReasonCode } from './results';
import { ABSENT_FALSE, ABSENT_NOT_FOUND, ABSENT_UNKNOWN } from './results';
import { SORT_NATIVE_BYTES_PER_ROW, SORT_RUN, sortSteps } from './sort';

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
    /** 1 where the row is UNKNOWN (derived heads only); null exactly when every row is TRUE (so non-null means one is UNKNOWN). */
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
    /** Per domain, its keys in id order (code-unit order): a key's id is its index here, found by binary search. */
    readonly domainKeys: readonly (readonly string[])[];
    /**
     * Per domain, whether any key of it was given (a kept row or rank entry): known even when the load was refused
     * before the domain was numbered, so a refused load never reads a domain it did not number as empty.
     */
    readonly domainPopulated: readonly boolean[];
    /** By relation id; null for a derived head. */
    readonly inputs: readonly (LoadedInput | null)[];
    readonly ranks: readonly LoadedRank[];
    readonly reasons: ReasonSets;
    readonly reports: readonly InputReport[];
    /** Bytes loading keeps for the evaluation (its typed arrays and the domains' key lists), each held before it was built. */
    readonly bytes: number;
    /** Loading stopped building (the rest left empty): what it had to hold did not fit the room, or its allowance. */
    readonly refused: boolean;
    /** Why: BYTES (a hold refused) or WORK (a step that did not fit loading's allowance); null when nothing was refused. */
    readonly refusedBy: 'BYTES' | 'WORK' | null;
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

/**
 * Bytes one entry of a list of keys holds: a reference to the caller's string (the strings themselves are the
 * caller's, as the given tuples are). A list built by pushing is held with V8's growth room: 1.5 × its entries + 16.
 */
export const KEY_REF_BYTES = 8;
/** The bytes a list of n keys built by pushing is held for. */
export const keyListBytes = (n: number) => KEY_REF_BYTES * (n + (n >> 1) + 16);
const pushedListBytes = keyListBytes;

/** What loading tells its evaluation: what it reads, the work a step is about to spend, and the bytes it is about to build. */
export interface LoadMeter {
    /** `n` units read (never refused: a step asks `afford` before it starts); true when the event loop is to be given back now. */
    read(n: number): boolean;
    /** Whether `n` more units fit loading's allowance; false, and the step is not taken. Absent: everything fits. */
    afford?(n: number): boolean;
    /** Hold `bytes` about to be built; false when they do not fit, and nothing is built then. */
    hold(bytes: number): boolean;
    /** Give back `bytes` held for a working array loading has dropped. */
    release(bytes: number): void;
}

const FREE_LOAD_METER: LoadMeter = { read: () => false, hold: () => true, release: () => undefined };

/**
 * The indices 0..n−1 in the order `cmp` gives them (ties by index, so a total order), through the one sort, in typed
 * arrays held first (the index array, the merge scratch past SORT_RUN, and the native run's working room); null, with
 * nothing held, when they do not fit. The scratch and the run's room are given back once it ends: the order, 4 bytes
 * an index, stays held, and its holder gives it back.
 */
function* sortedIndex(n: number, cmp: (x: number, y: number) => number, meter: LoadMeter): Generator<void, Int32Array | null> {
    const scratch = n > SORT_RUN;
    const bytes = 4 * n + (scratch ? 4 * n : 0) + SORT_NATIVE_BYTES_PER_ROW * Math.min(n, SORT_RUN);
    if (!meter.hold(bytes)) return null;
    const order = (yield* sortSteps(new Int32Array(n), n, (x, y) => cmp(x, y) || x - y, scratch ? new Int32Array(n) : null, { tick: (k) => meter.read(k) }, { identity: true })) as Int32Array;
    meter.release(bytes - 4 * n);
    return order;
}

/** The uncovered list's work: a pass over every unit given, then the sort and the read of those not READ. */
const uncoveredWork = (coverage: Coverage, notRead: number) => coverage.units.length + sortWork(notRead) + notRead;

/** A stable key: a non-empty string of at most TL_KEY_MAX_CHARS code units. */
const isKey = (k: unknown): k is string => typeof k === 'string' && k.length > 0 && k.length <= TL_KEY_MAX_CHARS;

/** The work of one sort of n elements (`sort.ts`): n for its runs and n for each merge pass. */
export function sortWork(n: number): number {
    let passes = 0;
    for (let width = SORT_RUN; width < n; width *= 2) passes++;
    return n * (1 + passes);
}

type CoverageState = 'COMPLETE' | 'INCOMPLETE' | 'NONE' | null;

interface CoverageRead {
    readonly state: CoverageState;
    /** Indices of the units not READ (in the given order), for the uncovered list. */
    readonly notRead: number;
}

/** A coverage checked (one unit a read, no memory): its state, and how many of its units are not READ. */
function* coverageState(name: string, status: 'CLOSED' | 'EXTRACTED', coverage: Coverage | undefined, meter: LoadMeter): Generator<void, CoverageRead> {
    if (status === 'CLOSED') {
        if (coverage !== undefined) throw new TypeError(`tensor-logic: "${name}" is CLOSED and carries no coverage`);
        return { state: null, notRead: 0 };
    }
    if (coverage === undefined) throw new TypeError(`tensor-logic: "${name}" is EXTRACTED and needs its coverage`);
    if (coverage.units.length === 0) return { state: 'NONE', notRead: 0 };
    let notRead = 0;
    for (const u of coverage.units) {
        if (!isKey(u.key)) throw new TypeError(`tensor-logic: a coverage unit of "${name}" has no key of 1 to ${TL_KEY_MAX_CHARS} characters`);
        if (u.state !== 'READ') notRead++;
        if (meter.read(1)) yield;
    }
    return { state: notRead === 0 ? 'COMPLETE' : 'INCOMPLETE', notRead };
}

/**
 * The uncovered units, sorted and distinct: the not-READ units' indices sorted by key and read once in that order. Its
 * list is held (a key reference a unit); null when it does not fit.
 */
function* uncoveredUnits(coverage: Coverage, notRead: number, meter: LoadMeter): Generator<void, string[] | null> {
    if (notRead === 0) return [];
    if (!meter.hold(4 * notRead)) return null;
    const at = new Int32Array(notRead);
    let m = 0;
    for (let i = 0; i < coverage.units.length; i++) {
        if (coverage.units[i].state !== 'READ') at[m++] = i;
        if (meter.read(1)) yield;
    }
    const order = yield* sortedIndex(notRead, (x, y) => cmpString(coverage.units[at[x]].key, coverage.units[at[y]].key), meter);
    if (order === null) {
        meter.release(4 * notRead);
        return null;
    }
    const listBytes = pushedListBytes(notRead);
    if (!meter.hold(listBytes)) {
        meter.release(8 * notRead);
        return null;
    }
    const out: string[] = [];
    for (let j = 0; j < notRead; j++) {
        const key = coverage.units[at[order[j]]].key;
        if (out.length === 0 || out[out.length - 1] !== key) out.push(key);
        if (meter.read(1)) yield;
    }
    meter.release(8 * notRead + listBytes - pushedListBytes(out.length));
    return out;
}

function absenceOf(reasons: ReasonSets, name: string, status: 'CLOSED' | 'EXTRACTED', truncated: boolean, coverage: CoverageState): IdAbsence {
    let set = 0;
    if (truncated) set = reasons.union(set, reasons.reason('TRUNCATED', name));
    if (coverage === 'INCOMPLETE') set = reasons.union(set, reasons.reason('UNCOVERED_UNIT', name));
    if (coverage === 'NONE') set = reasons.union(set, reasons.reason('NO_COVERAGE', name));
    if (set !== 0) return { kind: ABSENT_UNKNOWN, reasons: set };
    return { kind: status === 'CLOSED' ? ABSENT_FALSE : ABSENT_NOT_FOUND, reasons: 0 };
}

/** A relation or rank as read: its kept rows (entries) as indices into what was given, in key order. */
interface Kept {
    /** Indices of the kept rows (entries) into the given ones, held 4 bytes each; null when the load stopped before it. */
    rows: Int32Array | null;
    n: number;
    readonly truncated: boolean;
    readonly coverage: CoverageState;
    uncovered: string[];
}

/**
 * The most work loading can spend on an input the caps admit, from the sizes given. Every row, entry and coverage unit
 * GIVEN is checked once, whatever its number (a malformed one is refused wherever it is), and that pass is counted
 * whole. The rest is counted as if every relation and rank were given at most cap + 1 rows or entries, and every
 * coverage at most the mode's inputRows + 1 units: the sorts and the reads of each input, its uncovered units' sort,
 * the numbering of each domain's keys and the writing of the tables. Loading's allowance is this and one work
 * allowance beside it (`engine.ts`): whatever the caps admit always loads, and a step that what is given past them
 * makes larger than the allowance left is not taken (the load is refused by WORK, before the step).
 */
export function loadWorkBound(compiled: CompiledProgram, input: EvaluationInput, caps: TlCaps): number {
    const occurrences = compiled.domains.map(() => 0);
    let work = 0;
    const coverageWork = (coverage: Coverage | undefined) => {
        const given = coverage?.units.length ?? 0;
        const u = Math.min(given, caps.inputRows + 1);
        // The check and the uncovered pass read every unit given; the sort and its read, at most cap + 1 of them.
        return 2 * given + sortWork(u) + u;
    };
    for (const rel of compiled.relations) {
        if (rel.derived) continue;
        const data = Object.hasOwn(input.relations, rel.name) ? input.relations[rel.name] : undefined;
        if (data === undefined) continue;
        const cap = Math.min(data.cap ?? caps.inputRows, caps.inputRows);
        const n = Math.min(data.tuples.length, cap + 1);
        const k = Math.min(n, cap);
        work += data.tuples.length + sortWork(n) + n + k + coverageWork(data.coverage);
        for (const d of rel.domains) occurrences[d] += k;
    }
    for (const rank of compiled.ranks) {
        const data = input.ranks !== undefined && Object.hasOwn(input.ranks, rank.name) ? input.ranks[rank.name] : undefined;
        if (data === undefined) continue;
        const cap = Math.min(data.cap ?? caps.inputRows, caps.inputRows);
        const m = Math.min(data.entries.length, cap + 1);
        const k = Math.min(m, cap);
        work += data.entries.length + sortWork(m) + m + k + coverageWork(data.coverage);
        occurrences[rank.domain] += k;
    }
    for (const occ of occurrences) work += sortWork(occ) + occ;
    return work;
}

/**
 * Loading's steps. Every pass over what was given reads one unit a row (entry, key occurrence or unit) and may give
 * the event loop back, and everything it builds — working arrays and kept ones — is held before it is built and given
 * back once dropped. A relation's rows are checked, an index of them sorted by key (the one sort, `sort.ts`) and read
 * in that order until `cap` distinct rows are kept (their indices); a rank's entries are checked, sorted by key and
 * read in that order, every one (one key given two ranks is refused), and the first `cap` distinct kept; an extracted
 * input's units are checked, and its uncovered ones sorted. Then each domain's key OCCURRENCES (every kept row's key in
 * a column of the domain, every kept rank entry's) are sorted and read in that order, numbering the distinct keys
 * (0..n−1 in key order) into the domain's key list and each occurrence's id into a working array; and the tables and
 * the ranks are written from those ids. Once a hold is refused, nothing more is built (every later table is left
 * empty, and no later input's keys are numbered or its rank conflicts looked for) and the load is `refused`, which
 * the engine reads as the byte cap reached while loading. Every input is still checked: a malformed one is refused by
 * its error whatever room there is.
 */
export function* loadSteps(compiled: CompiledProgram, input: EvaluationInput, caps: TlCaps, meter: LoadMeter): Generator<void, Loaded> {
    const reasons = new ReasonSets();
    let refused = false;
    let refusedBy: 'BYTES' | 'WORK' | null = null;
    const refuse = (by: 'BYTES' | 'WORK') => {
        if (!refused) refusedBy = by;
        refused = true;
    };
    /** A building step of `units` asked before it starts: one that does not fit loading's allowance is not taken. */
    const afford = (units: number): boolean => {
        if (refused) return false;
        if (meter.afford === undefined || meter.afford(units)) return true;
        refuse('WORK');
        return false;
    };
    /** Bytes held for working arrays, given back at the end (or as each is dropped). */
    let working = 0;
    /** Bytes of the kept key lists (the uncovered units, the domains' keys): loading keeps them for the evaluation. */
    let listsHeld = 0;
    const hold = (bytes: number): boolean => {
        if (refused) return false;
        if (meter.hold(bytes)) return true;
        refuse('BYTES');
        return false;
    };
    const keptRels: (Kept | null)[] = compiled.relations.map(() => null);
    const keptRanks: Kept[] = [];
    const populated = compiled.domains.map(() => false);

    const relData = compiled.relations.map((rel) => {
        if (rel.derived) return null;
        // An own member only: a name such as `constructor` must not read Object.prototype's member as its data.
        const data = Object.hasOwn(input.relations, rel.name) ? input.relations[rel.name] : undefined;
        if (data === undefined) throw new TypeError(`tensor-logic: no data for input "${rel.name}"`);
        return data;
    });
    for (const rel of compiled.relations) {
        const data = relData[rel.id];
        if (data === null) continue;
        const cap = checkCap(data.cap, rel.name, caps.inputRows);
        for (const t of data.tuples) {
            if (t.length !== rel.arity || !t.every(isKey)) {
                throw new TypeError(`tensor-logic: a tuple of "${rel.name}" is not ${rel.arity} keys of 1 to ${TL_KEY_MAX_CHARS} characters`);
            }
            if (meter.read(1)) yield;
        }
        if (data.tuples.length > 0) for (const d of rel.domains) populated[d] = true;
        const coverage = yield* coverageState(rel.name, rel.status!, data.coverage, meter);
        // Judged on the rows GIVEN: a repeated row among cap + 1 read is still a read cut past its cap.
        keptRels[rel.id] = { rows: null, n: 0, truncated: data.tuples.length > cap || data.truncated === true, coverage: coverage.state, uncovered: [] };
        // The sort and the read of every row given (a row repeated past the cap is read too).
        if (!afford(sortWork(data.tuples.length) + data.tuples.length)) continue;
        const order = yield* sortedIndex(data.tuples.length, (x, y) => compareTuples(data.tuples[x], data.tuples[y]), meter);
        if (order === null) {
            refuse('BYTES');
            continue;
        }
        const most = Math.min(data.tuples.length, cap);
        if (!hold(4 * most)) {
            meter.release(4 * data.tuples.length);
            continue;
        }
        working += 4 * most;
        const rows = new Int32Array(most);
        let n = 0;
        for (let j = 0; j < order.length && n < cap; j++) {
            if (n === 0 || compareTuples(data.tuples[rows[n - 1]], data.tuples[order[j]]) !== 0) rows[n++] = order[j];
            if (meter.read(1)) yield;
        }
        meter.release(4 * data.tuples.length);
        const k = keptRels[rel.id]!;
        k.rows = rows;
        k.n = n;
        if (data.coverage !== undefined && (coverage.notRead === 0 || afford(uncoveredWork(data.coverage, coverage.notRead)))) {
            const list = yield* uncoveredUnits(data.coverage, coverage.notRead, meter);
            if (list === null) refuse('BYTES');
            else {
                k.uncovered = list;
                listsHeld += list.length > 0 ? pushedListBytes(list.length) : 0;
            }
        }
    }
    const rankData = compiled.ranks.map((rank) => {
        const data = input.ranks !== undefined && Object.hasOwn(input.ranks, rank.name) ? input.ranks[rank.name] : undefined;
        if (data === undefined) throw new TypeError(`tensor-logic: no data for rank relation "${rank.name}"`);
        return data;
    });
    for (let ri = 0; ri < compiled.ranks.length; ri++) {
        const rank = compiled.ranks[ri];
        const data = rankData[ri];
        const cap = checkCap(data.cap, rank.name, caps.inputRows);
        for (const e of data.entries) {
            if (!isKey(e.key)) throw new TypeError(`tensor-logic: an entry of "${rank.name}" has no key of 1 to ${TL_KEY_MAX_CHARS} characters`);
            if (!Number.isInteger(e.rank) || e.rank < 0 || e.rank > 0x7fffffff) throw new RangeError(`tensor-logic: a rank of "${rank.name}" is not a non-negative int32`);
            if (meter.read(1)) yield;
        }
        if (data.entries.length > 0) populated[rank.domain] = true;
        const coverage = yield* coverageState(rank.name, rank.status, data.coverage, meter);
        // Judged on the entries GIVEN, as a relation's rows are.
        const kept: Kept = { rows: null, n: 0, truncated: data.entries.length > cap || data.truncated === true, coverage: coverage.state, uncovered: [] };
        keptRanks.push(kept);
        const entries = data.entries;
        if (!afford(sortWork(entries.length) + entries.length)) continue;
        const order = yield* sortedIndex(entries.length, (x, y) => cmpString(entries[x].key, entries[y].key), meter);
        if (order === null) {
            refuse('BYTES');
            continue;
        }
        const most = Math.min(entries.length, cap);
        if (!hold(4 * most)) {
            meter.release(4 * entries.length);
            continue;
        }
        working += 4 * most;
        const rows = new Int32Array(most);
        let n = 0;
        // Every entry given is read: one key given two ranks is refused wherever it is.
        for (let j = 0; j < order.length; j++) {
            const e = entries[order[j]];
            if (j > 0 && entries[order[j - 1]].key === e.key) {
                if (entries[order[j - 1]].rank !== e.rank) throw new RangeError(`tensor-logic: "${rank.name}" gives one key two ranks`);
            } else if (n < cap) rows[n++] = order[j];
            if (meter.read(1)) yield;
        }
        meter.release(4 * entries.length);
        kept.rows = rows;
        kept.n = n;
        if (data.coverage !== undefined && (coverage.notRead === 0 || afford(uncoveredWork(data.coverage, coverage.notRead)))) {
            const list = yield* uncoveredUnits(data.coverage, coverage.notRead, meter);
            if (list === null) refuse('BYTES');
            else {
                kept.uncovered = list;
                listsHeld += list.length > 0 ? pushedListBytes(list.length) : 0;
            }
        }
    }

    // Each domain's key occurrences: segments of (kept rows, column) and (kept rank entries), numbered together.
    const domainKeys: string[][] = compiled.domains.map(() => []);
    const occIds: (Int32Array | null)[] = compiled.domains.map(() => null);
    /** Per domain, per segment: where it starts among the domain's occurrences, and how its keys are read. */
    const segments: { start: number; key: (i: number) => string; rel: number; col: number; rank: number }[][] = compiled.domains.map(() => []);
    if (!refused) {
        const occurrences = compiled.domains.map(() => 0);
        for (const rel of compiled.relations) {
            const k = keptRels[rel.id];
            if (k === null) continue;
            const tuples = relData[rel.id]!.tuples;
            const rows = k.rows!;
            rel.domains.forEach((d, col) => {
                segments[d].push({ start: occurrences[d], key: (i) => tuples[rows[i]][col], rel: rel.id, col, rank: -1 });
                occurrences[d] += k.n;
            });
        }
        keptRanks.forEach((k, ri) => {
            const d = compiled.ranks[ri].domain;
            const entries = rankData[ri].entries;
            const rows = k.rows!;
            segments[d].push({ start: occurrences[d], key: (i) => entries[rows[i]].key, rel: -1, col: -1, rank: ri });
            occurrences[d] += k.n;
        });
        for (let d = 0; d < compiled.domains.length && !refused; d++) {
            const occ = occurrences[d];
            const segs = segments[d];
            const keyAt = (i: number): string => {
                let lo = 0;
                let hi = segs.length - 1;
                while (lo < hi) {
                    const mid = (lo + hi + 1) >> 1;
                    if (segs[mid].start <= i) lo = mid;
                    else hi = mid - 1;
                }
                return segs[lo].key(i - segs[lo].start);
            };
            if (!afford(sortWork(occ) + occ) || !hold(4 * occ)) break;
            working += 4 * occ;
            const ids = new Int32Array(occ);
            const order = yield* sortedIndex(occ, (x, y) => cmpString(keyAt(x), keyAt(y)), meter);
            if (order === null) {
                refuse('BYTES');
                break;
            }
            const listBytes = pushedListBytes(occ);
            if (!hold(listBytes)) {
                meter.release(4 * occ);
                break;
            }
            const keys: string[] = [];
            for (let j = 0; j < occ; j++) {
                const key = keyAt(order[j]);
                if (keys.length === 0 || keys[keys.length - 1] !== key) keys.push(key);
                ids[order[j]] = keys.length - 1;
                if (meter.read(1)) yield;
            }
            meter.release(4 * occ + listBytes - pushedListBytes(keys.length));
            listsHeld += pushedListBytes(keys.length);
            domainKeys[d] = keys;
            occIds[d] = ids;
        }
    }

    // The tables and the ranks, each held before it is allocated, written from the occurrences' ids.
    let bytes = 0;
    const inputs: (LoadedInput | null)[] = [];
    for (const rel of compiled.relations) {
        const k = keptRels[rel.id];
        if (k === null) {
            inputs.push(null);
            continue;
        }
        const absence = absenceOf(reasons, rel.name, rel.status!, k.truncated, k.coverage);
        const need = rel.arity * 4 * k.n;
        if (refused || !hold(need)) {
            inputs.push({ table: { arity: rel.arity, cols: rel.domains.map(() => new Int32Array(0)), n: 0, undet: null, reasons: null }, absence, truncated: k.truncated });
            continue;
        }
        bytes += need;
        const cols = rel.domains.map(() => new Int32Array(k.n));
        const at = rel.domains.map((d, col) => {
            const seg = segments[d].find((s) => s.rel === rel.id && s.col === col)!;
            return { ids: occIds[d]!, start: seg.start };
        });
        for (let row = 0; row < k.n; row++) {
            for (let col = 0; col < rel.arity; col++) cols[col][row] = at[col].ids[at[col].start + row];
            if (meter.read(1)) yield;
        }
        inputs.push({ table: { arity: rel.arity, cols, n: k.n, undet: null, reasons: null }, absence, truncated: k.truncated });
    }
    const ranks: LoadedRank[] = [];
    for (let ri = 0; ri < compiled.ranks.length; ri++) {
        const rank = compiled.ranks[ri];
        const k = keptRanks[ri];
        const absence = absenceOf(reasons, rank.name, rank.status, k.truncated, k.coverage);
        const size = domainKeys[rank.domain].length;
        if (refused || !hold(4 * size)) {
            ranks.push({ rankOf: new Int32Array(0), absence, truncated: k.truncated });
            continue;
        }
        bytes += 4 * size;
        const rankOf = new Int32Array(size).fill(-1);
        const seg = segments[rank.domain].find((s) => s.rank === ri)!;
        const ids = occIds[rank.domain]!;
        const entries = rankData[ri].entries;
        for (let e = 0; e < k.n; e++) {
            rankOf[ids[seg.start + e]] = entries[k.rows![e]].rank;
            if (meter.read(1)) yield;
        }
        ranks.push({ rankOf, absence, truncated: k.truncated });
    }
    // The kept indices and the occurrences' ids are dropped; the key lists stay (a reference a key).
    meter.release(working);
    bytes += listsHeld;
    const reports: InputReport[] = [
        ...compiled.relations
            .filter((r) => !r.derived)
            .map((rel): InputReport => {
                const k = keptRels[rel.id]!;
                return { name: rel.name, kind: 'RELATION', status: rel.status!, rows: k.n, truncated: k.truncated, coverage: k.coverage, uncoveredUnits: k.uncovered };
            }),
        ...compiled.ranks.map((rank, i): InputReport => ({
            name: rank.name,
            kind: 'RANK',
            status: rank.status,
            rows: keptRanks[i].n,
            truncated: keptRanks[i].truncated,
            coverage: keptRanks[i].coverage,
            uncoveredUnits: keptRanks[i].uncovered,
        })),
    ].sort((a, b) => cmpString(a.name, b.name));
    return { domainKeys, domainPopulated: populated, inputs, ranks, reasons, reports, bytes, refused, refusedBy };
}

/** Loading driven to the end with nothing counted or refused (the reference evaluator's). */
export function load(compiled: CompiledProgram, input: EvaluationInput, caps: TlCaps): Loaded {
    const gen = loadSteps(compiled, input, caps, FREE_LOAD_METER);
    for (;;) {
        const step = gen.next();
        if (step.done) return step.value;
    }
}

/** A key's id in its domain (binary search over the domain's sorted keys), or −1 when the key is not in it. */
export function constId(loaded: Loaded, domain: number, key: string): number {
    const keys = loaded.domainKeys[domain];
    let lo = 0;
    let hi = keys.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const c = cmpString(keys[mid], key);
        if (c === 0) return mid;
        if (c < 0) lo = mid + 1;
        else hi = mid - 1;
    }
    return -1;
}
