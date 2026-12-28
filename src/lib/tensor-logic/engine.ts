/**
 * THE PRODUCTION EVALUATOR (Phase 8.0, EVALUATION STRATEGY, BOUNDS, DETERMINISM).
 *
 * Its specification is `evaluateReference` (the exhaustive einsum); every property test holds the two equal on
 * membership, witness, support and unknown tuples wherever no cap of the engine's own is reached, and holds the engine
 * sound (a lower bound, never a false absence, every witness holding) where one is.
 *
 * ONE RULE, in one mode (TRUE-only, or TRUE-or-UNKNOWN when the first found something unknown):
 *   1. Each positive atom is scanned into integer columns over its variables (constants and repeated variables
 *      selected; a rule with an empty atom stops here, having read nothing more).
 *   2. An α-acyclic body is reduced by semi-joins along its GYO join tree, up then down (Yannakakis), and then JOINED
 *      ALONG THE TREE: rooted at the atom holding the most head variables (ties by position), each node's children
 *      joined in smallest reduced atom first (its rows the estimate of what it adds; ties by position), each subtree
 *      joined from its leaves up and projected, after each join, onto the variables something outside it still needs.
 *      So a variable nothing outside needs is gone before its fan-out can multiply anything, whatever order the body's
 *      atoms were written in, and the work is linear in the input plus the output on the FREE-CONNEX bodies the
 *      bounds tests hold (hub joins, a chain over a hub in either atom order, a closure between two atoms). It is not
 *      linear for every acyclic body: a join holds the rows of the variables both sides still need, which can
 *      outnumber input and output together. The paper's Aunt rule, `Aunt(x, z) ← Sister(x, y), Parent(y, z)` (acyclic,
 *      not free-connex), holds one row per (x, y, z) before y is summed out; those intermediate rows are in the work,
 *      and `joinRows` caps them (the head truncated, UNKNOWN past the cut). A cyclic body is joined left-deep, the
 *      next atom the smallest that keeps the running intersection (ties by position), under its cap (CYCLIC_RULE).
 *      Joins are sort-merge over the shared variables' columns; no string key is built.
 *   3. After each join: a closure whose source is bound is applied. With its target bound too it is a filter, each
 *      row's target looked up in the walk from its source (breadth-first, `closure.ts`); otherwise it GENERATES: each
 *      distinct source is walked once, its (source, reached) pairs are semi-joined with every atom of the body that
 *      names the target (a necessary condition, so sound: a pair a later join would drop is dropped before it
 *      multiplies anything), and the pairs are joined in, the target then bound. Every filter whose variables are all
 *      bound is applied (NOT as `1 − R`, BEFORE / AFTER / DISTINCT / SAME / INSIDE as comparisons, never enumerated);
 *      and every variable nothing outside the joined part still needs is ELIMINATED at once, its rows grouped, their
 *      support summed (saturating) and their witness kept as a running minimum.
 *   4. A variable needed only by order comparisons whose other side is not bound yet is eliminated into a RANGE: its
 *      rows are grouped by the other live variables and sorted by rank with prefix (or suffix) sums and minima, and
 *      the comparison is resolved by one binary search per row once the other side is bound. So "a before b" over
 *      a hub (one entity in most occurrences) costs the rows of each side, not their product.
 * Witnesses decompose: given the variables a step keeps, the bindings eliminated on either side are independent, so
 * the lexicographically least whole binding is the merge of each side's least, and no join order can change it.
 *
 * A HEAD sums its rules (support) and takes the least (rule, binding) as its witness. A RECURSIVE stratum runs in
 * rounds: round 1 its base rules, round k every recursive rule once per recursive atom read as the tuples new in
 * round k − 1 (the others reading every earlier round); a tuple new in round k takes the least binding of round k, so
 * every witness is a finite proof tree. True tuples first, then (only when the true phase met something unknown) the
 * true-or-unknown phase from scratch, whose TRUE tuples keep the true phase's witnesses. During a phase a head's rows
 * are sorted RUNS (the newest the last round's, the only rows the delta reads), merged as their sizes ask, so a round
 * never rewrites the whole head; the phase's head is its runs merged. The delta bounds only the atom it is: every
 * other atom of a recursive rule (a base relation, an earlier stratum's head, an earlier round's runs) is read whole
 * each round, so a recursion over a large relation costs its rounds times that relation (CLOSURE walks one instead).
 *
 * A head's rows live in typed arrays the budget counts: its columns, reasons, supports, rounds and its witnesses
 * (rule, binding and closure paths, each a run in one array). An evaluation keeps no object per row.
 *
 * THE WORK UNIT (counted exactly in `stats.work` and per head): one INDEX PROBE — a row read by a scan, a merge, a
 * semi-join, a grouping or a filter, a row placed by a sort (`sort.ts`: n for its runs and n for each merge pass), a
 * lookup of a rank, a negated tuple or a closure's edges, an edge read by each of an adjacency's passes, a node a walk
 * reaches, orders or writes out, a binary search (into a range, a walk's reached nodes, a sorted atom), a step of a
 * closure's path, a candidate a backtracking search tries — or one EMITTED ROW — a row written by a scan, a join, a
 * grouping, a filter, a closure or a head (and each witness and path element a head row copies), and a tuple formatted
 * into the answer (one for the tuple, one for each of its keys, and one for each witness and path element it writes
 * out: `formattedElements` in results.ts). Loading counts a unit for each row
 * and rank entry GIVEN in each pass it makes over them (duplicates and the rows past a cap included: a row is checked
 * and sorted, read in key order until `cap` distinct rows are kept, and a kept one written into its columns), and
 * one for each domain key numbered and each coverage unit read. Nothing is timed.
 *
 * YIELDING. Every step reads its units as it goes and may give the event loop back between any two of them, so no
 * stretch of work between two chances to do so is longer than TL_YIELD_EVERY_WORK + TL_SORT_RUN units (one sort run
 * is the longest native step); `stats.longestStretch` reports the longest. Formatting the answer yields too, and
 * `evaluateYielding` tells its pause which phase it is in (EVALUATING, or ANSWERING: the answer's objects are the
 * caller's, outside the counted bytes; `furtherWitnessesYielding` pauses its search as SEARCHING).
 *
 * CAPS. Each head's evaluation (a stratum's: a recursive stratum's heads are evaluated together) has its OWN work
 * allowance of `work` units, and loading has one of `loadWorkBound` (its worst case within the caps, the check of every
 * row, entry and unit given counted whole) plus `work`, each of its building steps asked before it starts; the
 * evaluation's total is loading's, one allowance per stratum and what no cap cuts (a cut head's salvage, bounded by the
 * rows it holds, and the answer's formatting); the further witnesses' search has one allowance more. The
 * bytes held AT ONCE — retained (inputs, heads, adjacency) and scratch (one head's intermediates) — are the
 * evaluation's, at most `bytes`, and every typed array is held before it is allocated: loading's columns, ranks and
 * working arrays, a sort's scratch, an adjacency's arrays (held until its relation's last reading stratum), and a
 * walk's per-node bytes before the node is reached. A join past
 * `joinRows` truncates its head (CYCLIC_RULE when the rule's body is cyclic); a head past `derivedTuples` keeps its
 * least tuples (by round, then ids) and is truncated; a fixpoint is
 * truncated when a probe round past `fixpointRounds` finds more, and a closure's walk when a probe layer past it does
 * (keeping what it reached); work past a head's allowance, or bytes past `bytes`, stop THAT head: it keeps the TRUE
 * tuples its rules had derived in full (a recursive stratum: one prefix of its true phase's rounds, the same for all its
 * heads, so a kept tuple's recursive premises are kept too), its intermediates are freed, and the next
 * head starts with its own allowance and the room freed. A head that reads a truncated one is not truncated itself; it
 * reads UNKNOWN wherever the cut one might hold, and its supports are "at least" (a binding through the cut one may be
 * missing, and with it the least witness). A truncated head keeps what it derived (each witness holds; the least
 * and the support are no longer promised) and reads UNKNOWN for the rest. Loading past either cap truncates every head.
 */
import type { CompiledProgram, CItem, CRule } from './compiled';
import { isGuard, itemVars } from './compiled';
import { TL_JOB_CAPS, TL_REQUEST_CAPS, TL_SUPPORT_MAX, TL_YIELD_EVERY_WORK, TL_FURTHER_WITNESSES_MAX, type TlCaps } from './constants';
import { pathTo, reachedIndex, walkSteps, type Adjacency, type Walk } from './closure';
import { constId, loadSteps, loadWorkBound, worstAbsence, type EvaluationInput, type Loaded, type ReasonSets, type Table } from './load';
import { SORT_NATIVE_BYTES_PER_ROW, SORT_RUN, sortSteps } from './sort';
import { TENSOR_LOGIC_VERSION } from './version';
import {
    ABSENT_FALSE,
    ABSENT_NOT_FOUND,
    ABSENT_UNKNOWN,
    formatHeadSteps,
    formatWitness,
    readsCut,
    type Evaluation,
    type HeadResult,
    type IdAbsence,
    type IdTuple,
    type IdWitness,
    type TruncationReason,
    type Witness,
} from './results';

export interface EvaluateOptions {
    /** JOB (the worker) or REQUEST (a page: every cap a tenth). Default JOB. */
    readonly mode?: 'JOB' | 'REQUEST';
    /** Lower caps (tests); a cap above the mode's is the mode's. */
    readonly caps?: Partial<TlCaps>;
}

/**
 * What the evaluation was doing when it gave the event loop back: EVALUATING (loading and the strata, whose memory
 * is what it counts), ANSWERING (formatting the answer, which is the caller's and is not counted) or SEARCHING (the
 * further witnesses' search, after the evaluation: counted as the strata are).
 */
export type YieldPhase = 'EVALUATING' | 'ANSWERING' | 'SEARCHING';

export interface YieldingOptions extends EvaluateOptions {
    /** How the event loop is given back; defaults to a zero-delay timer. */
    readonly yieldToEventLoop?: (phase: YieldPhase) => Promise<void>;
}

/** The byte accounting after one stratum (tests only, through `evaluateAudited`). */
export interface StratumAudit {
    readonly stratum: number;
    /** The budget's retained bytes once the stratum ended and its adjacencies no later stratum reads were given back. */
    readonly retained: number;
    /** Every head evaluated so far: its rows, the bytes it is counted for and the bytes its typed arrays' buffers hold. */
    readonly heads: readonly { readonly rel: number; readonly n: number; readonly counted: number; readonly held: number }[];
    /** Every adjacency kept: its relation, whether that relation has an unknown row, its counted and its held bytes. */
    readonly adjacency: readonly { readonly rel: number; readonly unknownRows: boolean; readonly counted: number; readonly held: number }[];
}

/** What an evaluation's budget and arrays held after loading and after each stratum (tests only). */
export interface AccountingAudit {
    loaded: Loaded | null;
    /** The counted peak once loading ended. */
    peakAfterLoad: number;
    readonly strata: StratumAudit[];
}

/** The bytes a typed array's buffer holds (a view's whole buffer). */
const bufferBytes = (a: ArrayBufferView | null) => (a === null ? 0 : a.buffer.byteLength);

class Cap extends Error {
    constructor(readonly reason: TruncationReason) {
        super(reason);
    }
}

/** A cap after which nothing more of the head can be evaluated: its allowance, or the evaluation's room. */
const stopsHead = (reason: TruncationReason) => reason === 'WORK' || reason === 'BYTES';

/**
 * Bytes a closure's breadth-first walk holds per node it reaches while it runs (its map entry, its parent, layer and
 * reason slots, its frontier), beside the 16 its result keeps. An estimate on the high side: it bounds, it does not
 * measure.
 */
const WALK_WORKING_BYTES_PER_NODE = 128;
/** Bytes a walk's result keeps per node it reached: its reached, parent, distance and reason arrays. */
const WALK_KEPT_BYTES_PER_NODE = 16;

function capsFor(options: EvaluateOptions): TlCaps {
    const base = options.mode === 'REQUEST' ? TL_REQUEST_CAPS : TL_JOB_CAPS;
    const c = options.caps ?? {};
    const pick = (k: keyof TlCaps) => {
        const v = c[k];
        if (v !== undefined && (!Number.isInteger(v) || v < 1)) throw new RangeError(`tensor-logic: cap ${k} must be a positive integer`);
        return Math.min(base[k], v ?? base[k]);
    };
    return { inputRows: pick('inputRows'), joinRows: pick('joinRows'), derivedTuples: pick('derivedTuples'), work: pick('work'), fixpointRounds: pick('fixpointRounds'), bytes: pick('bytes') };
}

/**
 * The evaluation's counters. Work is counted in total and against the current ALLOWANCE (one head's evaluation, or
 * loading). Bytes are the typed arrays held at once: RETAINED ones (inputs, heads, adjacency) and SCRATCH ones (one
 * head's intermediates and the outputs its rules keep, set back when they are dropped); a request for more than the
 * cap allows is refused before anything is allocated, so the peak never passes the cap.
 */
class Budget {
    work = 0;
    since = 0;
    yields = 0;
    /** Work at the last chance to yield, and the most spent between two such chances (the start and end included). */
    atYield = 0;
    longest = 0;
    allowance = 0;
    /** While set, work is counted and never cut: the salvage of the rows a cut head had already derived. */
    grace = false;
    retained = 0;
    scratch = 0;
    peak = 0;
    /** Ranges opened (a variable eliminated into prefix or suffix aggregates). */
    ranges = 0;
    /** Closure walks made (a source, in a mode, in one rule's pass). */
    walks = 0;
    constructor(readonly caps: TlCaps) {}
    startAllowance(): void {
        this.allowance = 0;
    }
    spend(n: number): void {
        this.work += n;
        this.since += n;
        this.allowance += n;
        if (!this.grace && this.allowance > this.caps.work) throw new Cap('WORK');
    }
    /**
     * True once per TL_YIELD_EVERY_WORK units spent: the excess carries over, so a bulk step (one sort run, at most
     * TL_SORT_RUN units, which is never interrupted) is made up by the checks after it, and the yields number ⌊work ÷ TL_YIELD_EVERY_WORK⌋ less
     * whatever the last check came too early for.
     */
    due(): boolean {
        if (this.since < TL_YIELD_EVERY_WORK) return false;
        this.since -= TL_YIELD_EVERY_WORK;
        this.yields++;
        this.stretch();
        return true;
    }
    /** Close the stretch of work since the last chance to yield (at each yield, and at the end). */
    stretch(): void {
        if (this.work - this.atYield > this.longest) this.longest = this.work - this.atYield;
        this.atYield = this.work;
    }
    take(bytes: number, retained = false): void {
        if (!this.tryTake(bytes, retained)) throw new Cap('BYTES');
    }
    /** As `take`, answering false (holding nothing) rather than throwing when the bytes do not fit. */
    tryTake(bytes: number, retained = false): boolean {
        const held = this.retained + this.scratch + bytes;
        if (held > this.caps.bytes) return false;
        if (retained) this.retained += bytes;
        else this.scratch += bytes;
        if (held > this.peak) this.peak = held;
        return true;
    }
    release(bytes: number): void {
        this.retained -= bytes;
    }
    free(bytes: number): void {
        this.scratch -= bytes;
    }
    setScratch(bytes: number): void {
        this.scratch = bytes;
    }
    i32(n: number, retained = false): Int32Array {
        this.take(4 * n, retained);
        return new Int32Array(n);
    }
    u8(n: number, retained = false): Uint8Array {
        this.take(n, retained);
        return new Uint8Array(n);
    }
    /** Run a comparator sort of `n` rows, its working arrays counted while it runs. */
    sorting(n: number, run: () => void): void {
        this.take(SORT_NATIVE_BYTES_PER_ROW * n);
        try {
            run();
        } finally {
            this.free(SORT_NATIVE_BYTES_PER_ROW * n);
        }
    }
}

/** A growable list of int32, in arrays the budget counts (scratch). */
class IntBuf {
    data: Int32Array;
    n = 0;
    constructor(private readonly B: Budget, capacity = 16) {
        this.data = B.i32(capacity);
    }
    push(x: number): void {
        if (this.n === this.data.length) {
            const next = this.B.i32(this.data.length * 2);
            next.set(this.data);
            this.B.free(4 * this.data.length);
            this.data = next;
        }
        this.data[this.n++] = x;
    }
}

const satMul = (a: number, b: number) => Math.min(a * b, TL_SUPPORT_MAX);
const satAdd = (a: number, b: number) => Math.min(a + b, TL_SUPPORT_MAX);

/** An intermediate: rows over the live variables, each with its support, its reasons and its least eliminated part. */
interface Inter {
    readonly vars: number[];
    readonly cols: Int32Array[];
    readonly n: number;
    readonly cnt: Int32Array;
    readonly rs: Int32Array;
    /** Eliminated variables, ascending (variable order). */
    readonly elim: number[];
    readonly w: Int32Array[];
    /** The range group each row waits on, while a range is open. */
    readonly pg: Int32Array | null;
}

/** One part of what an atom reads: a table and, for a recursive head's run, each row's round. */
interface ViewPart {
    readonly table: Table;
    readonly round: Int32Array | null;
}

/** A relation's rows as an atom reads them: its parts (a recursive head's runs, else its table) and which rounds. */
interface View {
    readonly parts: readonly ViewPart[];
    readonly lo: number;
    readonly hi: number;
}

const partOf = (s: HeadState): ViewPart => ({ table: s.table, round: s.round });

/**
 * A head's rows, all in typed arrays: the table (columns, unknown flags, reasons), and per row its support, its round
 * and its witness — the rule, the binding (`wVals[wOff[r] .. wOff[r + 1])`, one id per rule variable) and the closure
 * paths (`pData[pOff[r] .. pOff[r + 1])`: per closure item its index, its length and its nodes).
 */
interface HeadState {
    table: Table;
    /** Bytes of its arrays (retained). */
    bytes: number;
    support: Int32Array;
    round: Int32Array;
    wRule: Int32Array;
    wOff: Int32Array;
    wVals: Int32Array;
    pOff: Int32Array | null;
    pData: Int32Array | null;
    absence: IdAbsence;
    truncation: TruncationReason | null;
    work: number;
}

/** A range: a variable eliminated into prefix (or suffix) aggregates, waiting on order comparisons. */
interface Range {
    readonly v: number;
    readonly items: readonly number[];
    /** False: v is before every operand; true: v is after every operand. */
    readonly after: boolean;
    readonly rank: number;
    readonly operands: readonly number[];
    readonly start: Int32Array;
    readonly end: Int32Array;
    /** Ranked members, by group then rank ascending. */
    readonly mRank: Int32Array;
    /** Prefix (before) or suffix (after) support and least member, per ranked member position. */
    readonly aggCnt: Int32Array;
    readonly aggBest: Int32Array;
    /** Per group: the least unranked member (−1: none) and the count of unranked members. */
    readonly uBest: Int32Array;
    readonly uCount: Int32Array;
    /** Members' eliminated part: variables and values (one column per variable), reasons and support. */
    readonly mElim: number[];
    readonly mW: Int32Array[];
    readonly mRs: Int32Array;
    readonly mCnt: Int32Array;
}

/** One rule's output rows, projected onto its head, with each row's full binding. */
interface RuleOut {
    /** The compiled rule. */
    readonly rule: number;
    readonly n: number;
    readonly head: Int32Array[];
    readonly cnt: Int32Array;
    readonly rs: Int32Array;
    /** One column per rule variable: the row's binding. */
    readonly vals: Int32Array[];
    /** Closure paths per row, as in a head (`HeadState`); null for a rule with no closure. */
    readonly pOff: Int32Array | null;
    readonly pData: Int32Array | null;
    readonly hits: number;
    /** Bytes of its arrays (scratch, kept while its head is built). */
    readonly bytes: number;
    /** A closure's walk was cut by the round cap: the rows are a lower bound. */
    readonly truncation: TruncationReason | null;
}

/** Rule outputs merged: one candidate per head tuple, sorted by tuple, each its least (rule, binding) and its support. */
interface Cands {
    readonly n: number;
    readonly outs: readonly RuleOut[];
    readonly which: Int32Array;
    readonly row: Int32Array;
    readonly support: Int32Array;
}

/** An adjacency the evaluation keeps (retained bytes) until the last stratum reading its relation ends. */
interface KeptAdjacency extends Adjacency {
    readonly reads: number;
    readonly rel: number;
    readonly bytes: number;
    readonly offsets: Int32Array;
}

/**
 * One RUN of a recursive head during its phase: rows of a contiguous range of rounds, and the last round it covers
 * (rounds that added nothing included). A head's runs, oldest first, cover rounds 1..hi of its last.
 */
interface Run {
    readonly state: HeadState;
    readonly hi: number;
}

/** Where a head's row comes from when a head is built: a row of a head state, or a candidate of merged outputs. */
type Src = { readonly s: HeadState } | { readonly c: Cands };

interface RuleOptions {
    readonly anyMode: boolean;
    /** Per item index of a recursive atom, its view this pass. */
    readonly views: ReadonlyMap<number, View>;
    /** Fix the head's variables to these ids (the further witnesses' search). */
    readonly bindHead?: Int32Array;
}

/** One rule's evaluation in progress. */
interface RuleRun {
    readonly rule: CRule;
    readonly opts: RuleOptions;
    readonly hits: { n: number };
    readonly walks: Map<number, Walk>;
    readonly cyclic: boolean;
    /** Per item: whether a non-atom item has been applied. */
    readonly applied: boolean[];
    range: Range | null;
    cut: TruncationReason | null;
    /** The rule's reduced atoms (scanned, and semi-joined for an α-acyclic body), once read. */
    atoms: ReadonlyMap<number, Inter> | null;
    /** Per closure walked as a generator, the atoms its intermediate covered then: its target is bound there. */
    readonly generated: Map<number, ReadonlySet<number>>;
}

function compareRows(cols: readonly Int32Array[], a: number, b: number): number {
    for (const c of cols) {
        const d = c[a] - c[b];
        if (d !== 0) return d;
    }
    return 0;
}

class Engine {
    readonly B: Budget;
    /** Set by the first step of `run` (loading). */
    loaded!: Loaded;
    readonly heads: (HeadState | null)[];
    readonly adjacency = new Map<number, KeptAdjacency>();
    /** Per relation a closure reads, the last stratum that reads it: its adjacency is given back after that stratum. */
    readonly lastClosureReader = new Map<number, number>();
    exhausted: TruncationReason | null = null;
    /** Set by `evaluateAudited` (tests): what the budget and the arrays held after loading and each stratum. */
    audit: AccountingAudit | null = null;
    /** Formatting the answer once `result` starts. */
    phase: YieldPhase = 'EVALUATING';

    constructor(readonly compiled: CompiledProgram, readonly input: EvaluationInput, readonly caps: TlCaps) {
        this.B = new Budget(caps);
        this.heads = compiled.relations.map(() => null);
        compiled.strata.forEach((stratum, i) => {
            for (const r of stratum.rules) for (const item of compiled.rules[r].items) if (item.t === 'CLOSURE') this.lastClosureReader.set(item.rel, i);
        });
    }

    get R(): ReasonSets {
        return this.loaded.reasons;
    }

    /**
     * Loading, as yielding steps: its work is counted against its own allowance, and everything it builds is held
     * first. Its allowance is the most work an input the caps admit can cost (`loadWorkBound`, which counts the check of
     * every row, entry and unit given whole) and one work allowance beside it, so whatever the caps admit always loads.
     * Each building step (a sort and its read) asks for its units before it starts, and one that what is given past the
     * caps makes larger than what is left is not taken; a hold refused stops it too. Either truncates every head.
     */
    *load(): Generator<void, void> {
        this.B.startAllowance();
        this.B.grace = true;
        // Read once a step asks: by then every row, entry and unit given has passed its check.
        let allowed = -1;
        const allowance = () => (allowed >= 0 ? allowed : (allowed = loadWorkBound(this.compiled, this.input, this.caps) + this.caps.work));
        try {
            this.loaded = yield* loadSteps(this.compiled, this.input, this.caps, {
                read: (n) => {
                    this.B.spend(n);
                    return this.B.due();
                },
                afford: (n) => this.B.allowance + n <= allowance(),
                hold: (bytes) => this.B.tryTake(bytes, true),
                release: (bytes) => this.B.release(bytes),
            });
        } finally {
            this.B.grace = false;
        }
        if (this.audit) {
            this.audit.loaded = this.loaded;
            this.audit.peakAfterLoad = this.B.peak;
        }
        if (this.loaded.refused) this.exhausted = this.loaded.refusedBy === 'WORK' ? 'WORK' : 'BYTES';
        // A backstop: no step is taken that does not fit, so the allowance is never passed.
        else if (this.B.allowance > allowance()) this.exhausted = 'WORK';
    }

    /** One unit of work, and a chance to give the event loop back. */
    *tick(n = 1): Generator<void, void> {
        this.B.spend(n);
        if (this.B.due()) yield;
    }

    tableOf(rel: number): Table {
        const r = this.compiled.relations[rel];
        return r.derived ? this.heads[rel]!.table : this.loaded.inputs[rel]!.table;
    }

    absenceOf(rel: number): IdAbsence {
        const r = this.compiled.relations[rel];
        return r.derived ? this.heads[rel]!.absence : this.loaded.inputs[rel]!.absence;
    }

    constId(rel: number, col: number, key: string): number {
        return constId(this.loaded, this.compiled.relations[rel].domains[col], key);
    }

    // ---- Row machinery.

    /**
     * The first n elements of `a` sorted by `cmp`, through the one sort (`sort.ts`): its runs' working memory and its
     * merge scratch are held before they are used, and every element a pass places is a unit. Returns the array holding
     * them (`a`, or the scratch).
     */
    *sorted(a: Int32Array, n: number, cmp: (x: number, y: number) => number, identity = false): Generator<void, Int32Array> {
        const scratch = n > SORT_RUN ? this.B.i32(n) : null;
        const out = yield* sortSteps(a, n, cmp, scratch, { tick: (k) => (this.B.spend(k), this.B.due()), native: (len, run) => this.B.sorting(len, run) }, { identity });
        return out as Int32Array;
    }

    /** Rows 0..n−1 ordered by `cmp` (a total order). */
    *order(n: number, cmp: (a: number, b: number) => number): Generator<void, Int32Array> {
        return yield* this.sorted(this.B.i32(n), n, cmp, true);
    }

    *sortPerm(n: number, keys: readonly Int32Array[]): Generator<void, Int32Array> {
        return yield* this.order(n, (a, b) => compareRows(keys, a, b) || a - b);
    }

    unit(): Inter {
        const cnt = this.B.i32(1);
        cnt[0] = 1;
        return { vars: [], cols: [], n: 1, cnt, rs: this.B.i32(1), elim: [], w: [], pg: null };
    }

    /** The rows `keep` (indices into I), in that order, each written once (their reasons from `rsOf`, by row, if given). */
    *select(I: Inter, keep: Int32Array, m: number, rsOf: Int32Array | null = null): Generator<void, Inter> {
        const cols = I.cols.map(() => this.B.i32(m));
        const w = I.w.map(() => this.B.i32(m));
        const cnt = this.B.i32(m);
        const rs = this.B.i32(m);
        const pg = I.pg ? this.B.i32(m) : null;
        for (let i = 0; i < m; i++) {
            const r = keep[i];
            for (let c = 0; c < cols.length; c++) cols[c][i] = I.cols[c][r];
            for (let c = 0; c < w.length; c++) w[c][i] = I.w[c][r];
            cnt[i] = I.cnt[r];
            rs[i] = rsOf ? rsOf[r] : I.rs[r];
            if (pg) pg[i] = I.pg![r];
            yield* this.tick();
        }
        return { vars: I.vars, cols, n: m, cnt, rs, elim: I.elim, w, pg };
    }

    *scan(rule: CRule, k: number, view: View, opts: RuleOptions, hits: { n: number }): Generator<void, Inter> {
        const item = rule.items[k] as Extract<CItem, { t: 'ATOM' }>;
        const vars: number[] = [];
        const varCol: number[] = [];
        const eq: [number, number][] = [];
        const fixed: [number, number][] = [];
        let impossible = false;
        item.args.forEach((a, col) => {
            if ('v' in a) {
                const at = vars.indexOf(a.v);
                if (at >= 0) eq.push([varCol[at], col]);
                else {
                    vars.push(a.v);
                    varCol.push(col);
                    if (opts.bindHead) {
                        const hp = rule.headArgs.indexOf(a.v);
                        if (hp >= 0) fixed.push([col, opts.bindHead[hp]]);
                    }
                }
            } else {
                const id = this.constId(item.rel, col, a.c);
                if (id < 0) impossible = true;
                fixed.push([col, id]);
            }
        });
        if (impossible) return { vars, cols: vars.map(() => this.B.i32(0)), n: 0, cnt: this.B.i32(0), rs: this.B.i32(0), elim: [], w: [], pg: null };
        // Every part's rows, a unit each (a recursive head's runs: the delta alone is its newest run).
        const total = view.parts.reduce((sum, part) => sum + part.table.n, 0);
        const matchPart = this.B.i32(total);
        const matchRow = this.B.i32(total);
        let m = 0;
        for (let p = 0; p < view.parts.length; p++) {
            const { table: t, round } = view.parts[p];
            for (let i = 0; i < t.n; i++) {
                yield* this.tick();
                if (round && (round[i] < view.lo || round[i] > view.hi)) continue;
                let ok = true;
                for (const [col, id] of fixed) if (t.cols[col][i] !== id) ok = false;
                for (const [c1, c2] of eq) if (t.cols[c1][i] !== t.cols[c2][i]) ok = false;
                if (!ok) continue;
                if (t.undet && t.undet[i] === 1 && !opts.anyMode) {
                    hits.n++;
                    continue;
                }
                matchPart[m] = p;
                matchRow[m++] = i;
            }
        }
        const cols = varCol.map(() => this.B.i32(m));
        const cnt = this.B.i32(m).fill(1);
        const rs = this.B.i32(m);
        for (let i = 0; i < m; i++) {
            const t = view.parts[matchPart[i]].table;
            const row = matchRow[i];
            for (let c = 0; c < varCol.length; c++) cols[c][i] = t.cols[varCol[c]][row];
            if (t.undet && t.reasons && t.undet[row] === 1) rs[i] = t.reasons[row];
            yield* this.tick();
        }
        return { vars, cols, n: m, cnt, rs, elim: [], w: [], pg: null };
    }

    /** Keep the rows of P whose shared key has a partner in C (C's rows unchanged). */
    *semijoin(P: Inter, C: Inter): Generator<void, Inter> {
        const shared = P.vars.filter((v) => C.vars.includes(v));
        if (shared.length === 0) {
            if (C.n > 0) return P;
            return yield* this.select(P, this.B.i32(0), 0);
        }
        const pk = shared.map((v) => P.cols[P.vars.indexOf(v)]);
        const ck = shared.map((v) => C.cols[C.vars.indexOf(v)]);
        const pp = yield* this.sortPerm(P.n, pk);
        const cp = yield* this.sortPerm(C.n, ck);
        const keep = this.B.i32(P.n);
        let m = 0;
        let i = 0;
        let j = 0;
        while (i < P.n && j < C.n) {
            this.B.spend(1);
            let d = 0;
            for (let s = 0; s < shared.length && d === 0; s++) d = pk[s][pp[i]] - ck[s][cp[j]];
            if (d < 0) i++;
            else if (d > 0) j++;
            else {
                keep[m++] = pp[i];
                i++;
            }
            if (this.B.due()) yield;
        }
        if (m === P.n) return P;
        const sorted = yield* this.sorted(keep, m, (a, b) => a - b);
        return yield* this.select(P, sorted, m);
    }

    /** I ⋈ J on their shared variables; each side's eliminated part and range group are carried. */
    *join(I: Inter, J: Inter, cyclic: boolean): Generator<void, Inter> {
        if (I.pg && J.pg) throw new Error('tensor-logic: two open ranges met in one join');
        const shared = I.vars.filter((v) => J.vars.includes(v));
        const ik = shared.map((v) => I.cols[I.vars.indexOf(v)]);
        const jk = shared.map((v) => J.cols[J.vars.indexOf(v)]);
        const ip = yield* this.sortPerm(I.n, ik);
        const jp = yield* this.sortPerm(J.n, jk);
        const groups = new IntBuf(this.B);
        let out = 0;
        let i = 0;
        let j = 0;
        const cap = this.caps.joinRows;
        while (i < I.n && j < J.n) {
            this.B.spend(1);
            let d = 0;
            for (let s = 0; s < shared.length && d === 0; s++) d = ik[s][ip[i]] - jk[s][jp[j]];
            if (d < 0) i++;
            else if (d > 0) j++;
            else {
                let gi = i + 1;
                while (gi < I.n && compareKey(ik, ip[gi], ik, ip[i]) === 0) {
                    gi++;
                    yield* this.tick();
                }
                let gj = j + 1;
                while (gj < J.n && compareKey(jk, jp[gj], jk, jp[j]) === 0) {
                    gj++;
                    yield* this.tick();
                }
                groups.push(i);
                groups.push(gi);
                groups.push(j);
                groups.push(gj);
                out += (gi - i) * (gj - j);
                if (out > cap) throw new Cap(cyclic ? 'CYCLIC_RULE' : 'JOIN_ROWS');
                i = gi;
                j = gj;
            }
            if (this.B.due()) yield;
        }
        const extra = J.vars.filter((v) => !shared.includes(v));
        const extraCols = extra.map((v) => J.cols[J.vars.indexOf(v)]);
        const elim = [...I.elim, ...J.elim].sort((a, b) => a - b);
        const wFromI = elim.map((v) => I.elim.indexOf(v));
        const wFromJ = elim.map((v) => J.elim.indexOf(v));
        const cols = [...I.cols.map(() => this.B.i32(out)), ...extra.map(() => this.B.i32(out))];
        const cnt = this.B.i32(out);
        const rs = this.B.i32(out);
        const w = elim.map(() => this.B.i32(out));
        const pgSrc = I.pg ?? J.pg;
        const pgFromI = I.pg !== null;
        const pg = pgSrc ? this.B.i32(out) : null;
        const g = groups.data;
        let r = 0;
        for (let q = 0; q < groups.n; q += 4) {
            for (let a = g[q]; a < g[q + 1]; a++) {
                const ia = ip[a];
                for (let b = g[q + 2]; b < g[q + 3]; b++) {
                    const jb = jp[b];
                    for (let c = 0; c < I.cols.length; c++) cols[c][r] = I.cols[c][ia];
                    for (let c = 0; c < extraCols.length; c++) cols[I.cols.length + c][r] = extraCols[c][jb];
                    cnt[r] = satMul(I.cnt[ia], J.cnt[jb]);
                    rs[r] = this.R.union(I.rs[ia], J.rs[jb]);
                    for (let c = 0; c < w.length; c++) w[c][r] = wFromI[c] >= 0 ? I.w[wFromI[c]][ia] : J.w[wFromJ[c]][jb];
                    if (pg) pg[r] = pgFromI ? pgSrc![ia] : pgSrc![jb];
                    r++;
                    this.B.spend(1);
                    if (this.B.due()) yield;
                }
            }
        }
        return { vars: [...I.vars, ...extra], cols, n: out, cnt, rs, elim, w, pg };
    }

    /** Eliminate every live variable not in `keep`: group, sum support, keep the least binding. */
    *project(I: Inter, keep: readonly number[]): Generator<void, Inter> {
        const drop = I.vars.filter((v) => !keep.includes(v));
        if (drop.length === 0) return I;
        const keepVars = I.vars.filter((v) => keep.includes(v));
        const keys = keepVars.map((v) => I.cols[I.vars.indexOf(v)]);
        if (I.pg) keys.push(I.pg);
        const perm = yield* this.sortPerm(I.n, keys);
        const elim = [...I.elim, ...drop].sort((a, b) => a - b);
        const acc = elim.map((v) => (I.elim.includes(v) ? I.w[I.elim.indexOf(v)] : I.cols[I.vars.indexOf(v)]));
        const bestOf = this.B.i32(I.n);
        const cntOf = this.B.i32(I.n);
        let n = 0;
        let i = 0;
        while (i < I.n) {
            let best = perm[i];
            let c = I.cnt[best];
            let g = i + 1;
            this.B.spend(1);
            while (g < I.n && compareKey(keys, perm[g], keys, perm[i]) === 0) {
                const row = perm[g];
                c = satAdd(c, I.cnt[row]);
                if (compareRows(acc, row, best) < 0) best = row;
                g++;
                yield* this.tick();
            }
            bestOf[n] = best;
            cntOf[n] = c;
            n++;
            i = g;
            if (this.B.due()) yield;
        }
        const srcCols = keepVars.map((v) => I.cols[I.vars.indexOf(v)]);
        const cols = srcCols.map(() => this.B.i32(n));
        const w = acc.map(() => this.B.i32(n));
        const rs = this.B.i32(n);
        const pg = I.pg ? this.B.i32(n) : null;
        const cnt = this.B.i32(n);
        for (let k = 0; k < n; k++) {
            const r = bestOf[k];
            for (let c = 0; c < cols.length; c++) cols[c][k] = srcCols[c][r];
            for (let c = 0; c < w.length; c++) w[c][k] = acc[c][r];
            rs[k] = I.rs[r];
            if (pg) pg[k] = I.pg![r];
            cnt[k] = cntOf[k];
            yield* this.tick();
        }
        return { vars: keepVars, cols, n, cnt, rs, elim, w, pg };
    }

    /** Value a filter under a binding: [1 TRUE | 0 FALSE | 2 UNKNOWN, reasons]. */
    filterValue(item: CItem, val: (v: number) => number): [number, number] {
        switch (item.t) {
            case 'NEG': {
                const ids = item.args.map((a, col) => ('v' in a ? val(a.v) : this.constId(item.rel, col, a.c)));
                const t = this.tableOf(item.rel);
                const row = ids.some((x) => x < 0) ? -1 : findRow(t, ids);
                if (row >= 0) return t.undet && t.undet[row] === 1 ? [2, t.reasons![row]] : [0, 0];
                const abs = this.absenceOf(item.rel);
                if (abs.kind === ABSENT_FALSE) return [1, 0];
                return [2, this.R.reason(abs.kind === ABSENT_NOT_FOUND ? 'NEGATION_OVER_EXTRACTED' : 'NEGATION_OVER_UNKNOWN', this.compiled.relations[item.rel].name)];
            }
            case 'ORDER': {
                const rk = this.loaded.ranks[item.rank].rankOf;
                const ra = rk[val(item.a)];
                const rb = rk[val(item.b)];
                if (ra < 0 || rb < 0) return [2, this.R.reason('UNRANKED', this.compiled.ranks[item.rank].name)];
                return [(item.after ? ra > rb : ra < rb) ? 1 : 0, 0];
            }
            case 'ID':
                return [(val(item.a) === val(item.b)) === item.same ? 1 : 0, 0];
            case 'INSIDE': {
                const x = val(item.item);
                const f = val(item.frame);
                if (item.itemIsFrame && x === f) return [0, 0];
                const ranks = this.loaded.ranks;
                const fs = ranks[item.startRank].rankOf[f];
                const fe = ranks[item.endRank].rankOf[f];
                const is = item.itemIsFrame ? ranks[item.startRank].rankOf[x] : ranks[item.pointRank].rankOf[x];
                const ie = item.itemIsFrame ? ranks[item.endRank].rankOf[x] : is;
                let rr = 0;
                const names = this.compiled.ranks;
                if (fs < 0 || (item.itemIsFrame && is < 0)) rr = this.R.union(rr, this.R.reason('UNRANKED', names[item.startRank].name));
                if (fe < 0 || (item.itemIsFrame && ie < 0)) rr = this.R.union(rr, this.R.reason('UNRANKED', names[item.endRank].name));
                if (!item.itemIsFrame && is < 0) rr = this.R.union(rr, this.R.reason('UNRANKED', names[item.pointRank].name));
                if (rr !== 0) return [2, rr];
                return [fs <= is && ie <= fe ? 1 : 0, 0];
            }
            default:
                throw new Error(`tensor-logic: ${item.t} is not a filter`);
        }
    }

    *filter(item: CItem, I: Inter, anyMode: boolean, hits: { n: number }): Generator<void, Inter> {
        const keep = this.B.i32(I.n);
        const rsNew = this.B.i32(I.n);
        let m = 0;
        let r = 0;
        const val = (v: number) => I.cols[I.vars.indexOf(v)][r];
        for (r = 0; r < I.n; r++) {
            yield* this.tick();
            const [s, reasons] = this.filterValue(item, val);
            if (s === 0) continue;
            if (s === 2 && !anyMode) {
                hits.n++;
                continue;
            }
            rsNew[r] = s === 2 ? this.R.union(I.rs[r], reasons) : I.rs[r];
            keep[m++] = r;
        }
        return yield* this.select(I, keep, m, rsNew);
    }

    /**
     * A relation's edges as an adjacency (true ones, or any), built once and kept until the last stratum that reads it
     * ends (`releaseAdjacencies`): its bytes are held, all at once, before any of its arrays is allocated, and given
     * back if it is not finished; each of its three passes (count, fill, offsets) reads a unit a row (or node). A
     * relation with no unknown edge has one adjacency for both modes.
     */
    *adjacencyOf(rel: number, anyMode: boolean): Generator<void, KeptAdjacency> {
        const t = this.tableOf(rel);
        // A table's `undet` is non-null exactly when some row is UNKNOWN (`load.ts`): with none, the modes agree.
        const key = rel * 2 + (anyMode && t.undet !== null ? 1 : 0);
        const hit = this.adjacency.get(key);
        if (hit) return hit;
        const n = this.loaded.domainKeys[this.compiled.relations[rel].domains[0]].length;
        let kept = 0;
        for (let i = 0; i < t.n; i++) {
            if (anyMode || !t.undet || t.undet[i] === 0) kept++;
            yield* this.tick();
        }
        const bytes = 4 * (n + 1 + 2 * kept);
        this.B.take(bytes, true);
        try {
            const offsets = new Int32Array(n + 1);
            const to = new Int32Array(kept);
            const edgeReasons = new Int32Array(kept);
            // The table is sorted by (from, to), so its kept rows are too.
            let e = 0;
            for (let i = 0; i < t.n; i++) {
                yield* this.tick();
                if (!(anyMode || !t.undet || t.undet[i] === 0)) continue;
                to[e] = t.cols[1][i];
                edgeReasons[e] = t.undet && t.undet[i] === 1 ? t.reasons![i] : 0;
                offsets[t.cols[0][i] + 1]++;
                e++;
            }
            for (let u = 0; u < n; u++) {
                offsets[u + 1] += offsets[u];
                yield* this.tick();
            }
            const adj: KeptAdjacency = { to, edgeReasons, range: (u: number) => [offsets[u], offsets[u + 1]] as const, reads: t.n, rel, bytes, offsets };
            this.adjacency.set(key, adj);
            return adj;
        } catch (err) {
            // Not kept: what it held is given back.
            this.B.release(bytes);
            throw err;
        }
    }

    /** Give back the adjacencies `done` names (by relation), and forget them: a later reader builds its own. */
    releaseAdjacencies(done: (rel: number) => boolean): void {
        for (const [key, adj] of this.adjacency) {
            if (!done(adj.rel)) continue;
            this.B.release(adj.bytes);
            this.adjacency.delete(key);
        }
    }

    /**
     * A source's walk over a relation's edges (true ones, or any), cached for the rule; a cut walk marks the rule. The
     * walk reads its units as it goes (`closure.ts`), and each node's bytes — what the walk holds while it runs, and
     * the 16 its result keeps — are held before the node is reached; once it ends, the working part is given back.
     */
    *walkFrom(run: RuleRun, rel: number, source: number, anyMode: boolean): Generator<void, Walk> {
        // A relation with no unknown edge walks one graph in both modes (one adjacency): one walk serves both.
        const mode = anyMode && this.tableOf(rel).undet !== null;
        // A number, never a string: (relation, mode) above the int32 source id.
        const key = (rel * 2 + (mode ? 1 : 0)) * 0x80000000 + source;
        const hit = run.walks.get(key);
        if (hit) return hit;
        const adj = yield* this.adjacencyOf(rel, mode);
        this.B.walks++;
        let reached = 0;
        const w = yield* walkSteps(adj, source, this.caps.fixpointRounds, (a, b) => this.R.union(a, b), {
            read: (n) => {
                this.B.spend(n);
                return this.B.due();
            },
            reach: () => {
                this.B.take(WALK_WORKING_BYTES_PER_NODE + WALK_KEPT_BYTES_PER_NODE);
                reached++;
            },
        });
        this.B.free(WALK_WORKING_BYTES_PER_NODE * reached);
        if (w.truncated) run.cut = 'FIXPOINT_ROUNDS';
        run.walks.set(key, w);
        return w;
    }

    /** A closure's value for (s, t): TRUE over true edges, else (true-or-unknown) UNKNOWN with the path's reasons. */
    *closureValue(run: RuleRun, item: Extract<CItem, { t: 'CLOSURE' }>, s: number, t: number, anyMode: boolean): Generator<void, [number, number]> {
        const tw = yield* this.walkFrom(run, item.rel, s, false);
        this.B.spend(1);
        if (reachedIndex(tw, t) >= 0) return [1, 0];
        // With no unknown edge, what the true edges do not reach nothing reaches.
        if (!anyMode || this.tableOf(item.rel).undet === null) return [0, 0];
        const aw = yield* this.walkFrom(run, item.rel, s, true);
        this.B.spend(1);
        const i = reachedIndex(aw, t);
        return i >= 0 ? [2, aw.reasons[i]] : [0, 0];
    }

    *closure(run: RuleRun, item: Extract<CItem, { t: 'CLOSURE' }>, I: Inter): Generator<void, Inter> {
        const anyMode = run.opts.anyMode;
        const fromCol = I.cols[I.vars.indexOf(item.from)];
        const t = this.tableOf(item.rel);
        // `undet` is non-null exactly when some row is UNKNOWN (`load.ts`): no pass over it is needed to say so.
        if (!anyMode && t.undet !== null) run.hits.n++;
        if (I.vars.includes(item.to)) {
            const toCol = I.cols[I.vars.indexOf(item.to)];
            const keep = this.B.i32(I.n);
            const rsNew = this.B.i32(I.n);
            let m = 0;
            for (let r = 0; r < I.n; r++) {
                yield* this.tick();
                const [s, reasons] = yield* this.closureValue(run, item, fromCol[r], toCol[r], anyMode);
                if (s === 0) continue;
                rsNew[r] = this.R.union(I.rs[r], reasons);
                keep[m++] = r;
            }
            return yield* this.select(I, keep, m, rsNew);
        }
        // A generator: the distinct sources, each walked once, as a relation over (from, to). Copying them is a unit a
        // row, and so is passing a repeated one.
        const sources = this.B.i32(I.n);
        for (let r = 0; r < I.n; r++) {
            sources[r] = fromCol[r];
            yield* this.tick();
        }
        const sorted = yield* this.sorted(sources, I.n, (a, b) => a - b);
        const froms = new IntBuf(this.B);
        const tos = new IntBuf(this.B);
        const pairReasons = new IntBuf(this.B);
        // Each pair emitted is a unit.
        const emit = function* (this: Engine, s: number, v: number, r: number): Generator<void, void> {
            froms.push(s);
            tos.push(v);
            pairReasons.push(r);
            yield* this.tick();
        };
        for (let i = 0; i < I.n; i++) {
            yield* this.tick();
            if (i > 0 && sorted[i] === sorted[i - 1]) continue;
            const s = sorted[i];
            const tw = yield* this.walkFrom(run, item.rel, s, false);
            for (const v of tw.reached) yield* emit.call(this, s, v, 0);
            // With no unknown edge the true walk reached everything any walk would.
            if (anyMode && t.undet !== null) {
                const aw = yield* this.walkFrom(run, item.rel, s, true);
                for (let k = 0; k < aw.reached.length; k++) {
                    yield* this.tick();
                    if (reachedIndex(tw, aw.reached[k]) >= 0) continue;
                    yield* emit.call(this, s, aw.reached[k], aw.reasons[k]);
                }
            }
        }
        const n = pairReasons.n;
        let J: Inter = { vars: [item.from, item.to], cols: [froms.data.subarray(0, n), tos.data.subarray(0, n)], n, cnt: this.B.i32(n).fill(1), rs: pairReasons.data.subarray(0, n), elim: [], w: [], pg: null };
        // Only targets every atom naming the target can take (a necessary condition, so sound): the pairs a later join
        // would drop are dropped before they multiply the rows.
        if (run.atoms) {
            for (const [k, A] of [...run.atoms.entries()].sort((a, b) => a[0] - b[0])) {
                if (J.n === 0) break;
                if (itemVars(run.rule.items[k]).includes(item.to)) J = yield* this.semijoin(J, A);
            }
        }
        return yield* this.join(I, J, run.cyclic);
    }

    // ---- Ranges.

    /**
     * A live variable that only order comparisons with unbound operands, one rank and one direction, still need. Never
     * a closure's target bound in another part of the join and not joined back yet: that part's (source, target) pairs
     * must still meet this part's rows on it, so the target stays a column, not a range.
     */
    rangeCandidate(run: RuleRun, I: Inter, covered: ReadonlySet<number>): { v: number; items: number[]; after: boolean; rank: number; operands: number[] } | null {
        if (run.range || I.pg) return null;
        const rule = run.rule;
        for (const v of [...I.vars].sort((a, b) => a - b)) {
            if (rule.headArgs.includes(v) || this.generatedElsewhere(run, v, covered)) continue;
            const items: number[] = [];
            let ok = true;
            let dir: boolean | null = null;
            let rank = -1;
            const operands: number[] = [];
            rule.items.forEach((item, k) => {
                if (!ok) return;
                if (!itemVars(item).includes(v)) return;
                if (item.t === 'ATOM') {
                    if (!covered.has(k)) ok = false;
                    return;
                }
                if (run.applied[k]) return;
                if (item.t !== 'ORDER' || item.a === item.b) {
                    ok = false;
                    return;
                }
                const other = item.a === v ? item.b : item.a;
                if (I.vars.includes(other)) {
                    ok = false;
                    return;
                }
                // ORDER(a, b): a before b (or after). v after its operand when v is b of a BEFORE, or a of an AFTER.
                const vAfter = (item.a === v) === item.after;
                if (dir === null) dir = vAfter;
                if (dir !== vAfter || (rank >= 0 && rank !== item.rank)) {
                    ok = false;
                    return;
                }
                rank = item.rank;
                items.push(k);
                if (!operands.includes(other)) operands.push(other);
            });
            if (ok && items.length > 0 && dir !== null) return { v, items, after: dir, rank, operands };
        }
        return null;
    }

    *openRange(I: Inter, c: { v: number; items: number[]; after: boolean; rank: number; operands: number[] }, anyMode: boolean, hits: { n: number }): Generator<void, [Inter, Range]> {
        const keepVars = I.vars.filter((x) => x !== c.v);
        const keys = keepVars.map((x) => I.cols[I.vars.indexOf(x)]);
        const rankOf = this.loaded.ranks[c.rank].rankOf;
        const vCol = I.cols[I.vars.indexOf(c.v)];
        const mElim = [...I.elim, c.v].sort((a, b) => a - b);
        const acc = mElim.map((x) => (x === c.v ? vCol : I.w[I.elim.indexOf(x)]));
        // Group by the other live variables; within a group ranked members by rank, then unranked ones.
        const rk = this.B.i32(I.n);
        for (let r = 0; r < I.n; r++) {
            const x = rankOf[vCol[r]];
            rk[r] = x < 0 ? 0x7fffffff : x;
            yield* this.tick();
        }
        const perm = yield* this.sortPerm(I.n, [...keys, rk]);
        const groupsStart = this.B.i32(I.n);
        const groupsEnd = this.B.i32(I.n);
        const rep = this.B.i32(I.n);
        let nG = 0;
        let i = 0;
        while (i < I.n) {
            let g = i + 1;
            this.B.spend(1);
            while (g < I.n && compareKey(keys, perm[g], keys, perm[i]) === 0) {
                g++;
                yield* this.tick();
            }
            groupsStart[nG] = i;
            groupsEnd[nG] = g;
            rep[nG] = perm[i];
            nG++;
            i = g;
            if (this.B.due()) yield;
        }
        const start = this.B.i32(nG);
        const end = this.B.i32(nG);
        const uBest = this.B.i32(nG).fill(-1);
        const uCount = this.B.i32(nG);
        const mRankAll = this.B.i32(I.n);
        const memberRow = this.B.i32(I.n);
        let nM = 0;
        for (let g = 0; g < nG; g++) {
            start[g] = nM;
            for (let p = groupsStart[g]; p < groupsEnd[g]; p++) {
                const row = perm[p];
                yield* this.tick();
                if (rankOf[vCol[row]] < 0) {
                    if (!anyMode) {
                        hits.n++;
                        continue;
                    }
                    uCount[g]++;
                    if (uBest[g] < 0 || compareRows(acc, row, uBest[g]) < 0) uBest[g] = row;
                    continue;
                }
                mRankAll[nM] = rankOf[vCol[row]];
                memberRow[nM] = row;
                nM++;
            }
            end[g] = nM;
        }
        const aggCnt = this.B.i32(nM);
        const aggBest = this.B.i32(nM);
        for (let g = 0; g < nG; g++) {
            if (!c.after) {
                for (let p = start[g]; p < end[g]; p++) {
                    yield* this.tick();
                    const row = memberRow[p];
                    if (p === start[g]) {
                        aggCnt[p] = I.cnt[row];
                        aggBest[p] = row;
                    } else {
                        aggCnt[p] = satAdd(aggCnt[p - 1], I.cnt[row]);
                        aggBest[p] = compareRows(acc, row, aggBest[p - 1]) < 0 ? row : aggBest[p - 1];
                    }
                }
            } else {
                for (let p = end[g] - 1; p >= start[g]; p--) {
                    yield* this.tick();
                    const row = memberRow[p];
                    if (p === end[g] - 1) {
                        aggCnt[p] = I.cnt[row];
                        aggBest[p] = row;
                    } else {
                        aggCnt[p] = satAdd(aggCnt[p + 1], I.cnt[row]);
                        aggBest[p] = compareRows(acc, row, aggBest[p + 1]) < 0 ? row : aggBest[p + 1];
                    }
                }
            }
        }
        // Members' eliminated parts live in I's rows; keep the columns by row id.
        const range: Range = {
            v: c.v,
            items: c.items,
            after: c.after,
            rank: c.rank,
            operands: c.operands,
            start,
            end,
            mRank: mRankAll.subarray(0, nM),
            aggCnt,
            aggBest,
            uBest,
            uCount,
            mElim,
            mW: acc,
            mRs: I.rs,
            mCnt: I.cnt,
        };
        // The rows that wait: one per group, support 1, no eliminated part of their own yet.
        const srcCols = keepVars.map((x) => I.cols[I.vars.indexOf(x)]);
        const cols = srcCols.map(() => this.B.i32(nG));
        const pg = this.B.i32(nG);
        for (let g = 0; g < nG; g++) {
            for (let c2 = 0; c2 < cols.length; c2++) cols[c2][g] = srcCols[c2][rep[g]];
            pg[g] = g;
            yield* this.tick();
        }
        const waiting: Inter = { vars: keepVars, cols, n: nG, cnt: this.B.i32(nG).fill(1), rs: this.B.i32(nG), elim: [], w: [], pg };
        return [waiting, range];
    }

    /** Resolve an open range once its operands are bound: one binary search per row. */
    *closeRange(I: Inter, range: Range, anyMode: boolean, hits: { n: number }): Generator<void, Inter> {
        const rankOf = this.loaded.ranks[range.rank].rankOf;
        const opCols = range.operands.map((x) => I.cols[I.vars.indexOf(x)]);
        const unranked = this.R.reason('UNRANKED', this.compiled.ranks[range.rank].name);
        const elim = [...I.elim, ...range.mElim].sort((a, b) => a - b);
        const fromRow = elim.map((x) => I.elim.indexOf(x));
        const fromMember = elim.map((x) => range.mElim.indexOf(x));
        const keep = this.B.i32(I.n);
        const best = this.B.i32(I.n);
        const cnts = this.B.i32(I.n);
        const rss = this.B.i32(I.n);
        let n = 0;
        for (let r = 0; r < I.n; r++) {
            this.B.spend(1);
            const g = I.pg![r];
            let anyUnranked = false;
            let threshold = range.after ? -1 : 0x7fffffff;
            let anyRanked = false;
            for (const col of opCols) {
                const x = rankOf[col[r]];
                if (x < 0) anyUnranked = true;
                else {
                    anyRanked = true;
                    threshold = range.after ? Math.max(threshold, x) : Math.min(threshold, x);
                }
            }
            if (anyUnranked && !anyMode) {
                hits.n++;
                continue;
            }
            // Ranked members that hold every ranked comparison: before: rank < min; after: rank > max.
            const s = range.start[g];
            const e = range.end[g];
            let lo = s;
            let hi = e;
            if (anyRanked) {
                // first position whose rank is >= threshold (before) or > threshold (after)
                let a = s;
                let b = e;
                while (a < b) {
                    const mid = (a + b) >> 1;
                    if (range.after ? range.mRank[mid] <= threshold : range.mRank[mid] < threshold) a = mid + 1;
                    else b = mid;
                }
                if (range.after) lo = a;
                else hi = a;
            }
            let bestRow = -1;
            let cnt = 0;
            let fromRanked = false;
            if (hi > lo) {
                const at = range.after ? lo : hi - 1;
                bestRow = range.aggBest[at];
                cnt = range.aggCnt[at];
                fromRanked = true;
            }
            if (anyMode && range.uBest[g] >= 0) {
                const u = range.uBest[g];
                if (bestRow < 0 || compareRows(range.mW, u, bestRow) < 0) {
                    bestRow = u;
                    fromRanked = false;
                }
            }
            if (!anyMode && range.uCount[g] > 0) hits.n++;
            if (bestRow < 0) continue;
            let reasons = this.R.union(I.rs[r], range.mRs[bestRow]);
            if (anyUnranked || !fromRanked) reasons = this.R.union(reasons, unranked);
            keep[n] = r;
            best[n] = bestRow;
            cnts[n] = anyUnranked ? 0 : satMul(I.cnt[r], cnt);
            rss[n] = reasons;
            n++;
            if (this.B.due()) yield;
        }
        const cols = I.cols.map(() => this.B.i32(n));
        const w = elim.map(() => this.B.i32(n));
        const cnt = this.B.i32(n);
        const rs = this.B.i32(n);
        for (let k = 0; k < n; k++) {
            for (let c = 0; c < cols.length; c++) cols[c][k] = I.cols[c][keep[k]];
            for (let p = 0; p < w.length; p++) w[p][k] = fromRow[p] >= 0 ? I.w[fromRow[p]][keep[k]] : range.mW[fromMember[p]][best[k]];
            cnt[k] = cnts[k];
            rs[k] = rss[k];
            yield* this.tick();
        }
        return { vars: I.vars, cols, n, cnt, rs, elim, w, pg: null };
    }

    // ---- One rule.

    /** Whether anything outside an intermediate (covering the atoms `covered`) still needs variable v. */
    needed(run: RuleRun, v: number, covered: ReadonlySet<number>): boolean {
        if (run.rule.headArgs.includes(v)) return true;
        if (run.range && run.range.operands.includes(v)) return true;
        if (run.rule.items.some((it, k) => (it.t === 'ATOM' ? !covered.has(k) : !run.applied[k]) && itemVars(it).includes(v))) return true;
        return this.generatedElsewhere(run, v, covered);
    }

    /**
     * Whether v is the target of a closure walked in another part of the join, which bound it there from no atom: a
     * part that binds the target by its own atoms keeps it as a column (neither eliminated nor ranged) until the two
     * meet, for that part's pairs are joined with its rows on it.
     */
    generatedElsewhere(run: RuleRun, v: number, covered: ReadonlySet<number>): boolean {
        for (const [k, at] of run.generated) {
            const it = run.rule.items[k] as Extract<CItem, { t: 'CLOSURE' }>;
            if (it.to === v && ![...at].every((a) => covered.has(a))) return true;
        }
        return false;
    }

    /**
     * Apply what an intermediate now binds (a range whose operands it holds, closures, filters), eliminate what nothing
     * outside it needs, and open a range where a variable waits only on order comparisons.
     */
    *settle(run: RuleRun, start: Inter, covered: ReadonlySet<number>): Generator<void, Inter> {
        const rule = run.rule;
        const anyMode = run.opts.anyMode;
        let I = start;
        let changed = true;
        while (changed && I.n > 0) {
            changed = false;
            if (run.range && I.pg && run.range.operands.every((x) => I.vars.includes(x))) {
                I = yield* this.closeRange(I, run.range, anyMode, run.hits);
                for (const k of run.range.items) run.applied[k] = true;
                run.range = null;
                changed = true;
            }
            for (let k = 0; k < rule.items.length && I.n > 0; k++) {
                const item = rule.items[k];
                if (run.applied[k] || item.t === 'ATOM') continue;
                if (item.t === 'CLOSURE') {
                    // Walked as soon as its source is bound: a generator of (source, reached) pairs, cut to the targets
                    // the atoms still to come can take, and joined; a filter only when the target is bound already.
                    if (!I.vars.includes(item.from)) continue;
                    if (!I.vars.includes(item.to)) run.generated.set(k, new Set(covered));
                    I = yield* this.closure(run, item, I);
                    run.applied[k] = true;
                    changed = true;
                    continue;
                }
                if (run.range && run.range.items.includes(k)) continue;
                if (!itemVars(item).every((v) => I.vars.includes(v))) continue;
                I = yield* this.filter(item, I, anyMode, run.hits);
                run.applied[k] = true;
                changed = true;
            }
        }
        if (I.n === 0) return I;
        I = yield* this.project(I, I.vars.filter((v) => this.needed(run, v, covered)));
        const c = this.rangeCandidate(run, I, covered);
        if (c) {
            const [waiting, r] = yield* this.openRange(I, c, anyMode, run.hits);
            this.B.ranges++;
            run.range = r;
            I = yield* this.project(waiting, waiting.vars.filter((v) => this.needed(run, v, covered)));
        }
        return I;
    }

    /** Join a cyclic (or single-atom) body left-deep, the next atom the smallest that keeps the running intersection. */
    *leftDeep(run: RuleRun, scanned: ReadonlyMap<number, Inter>, atomItems: readonly number[]): Generator<void, Inter> {
        const rule = run.rule;
        const remaining = new Set(atomItems);
        const seen = new Set<number>();
        const joined: number[] = [];
        const covered = new Set<number>();
        const pickNext = (): number => {
            let best = -1;
            let bestRI = false;
            let bestConnected = false;
            for (const k of [...remaining].sort((a, b) => a - b)) {
                const vs = itemVars(rule.items[k]);
                const connected = vs.some((v) => seen.has(v));
                const shared = vs.filter((v) => seen.has(v));
                const ri = joined.length === 0 || joined.some((j) => shared.every((v) => itemVars(rule.items[j]).includes(v)));
                const better =
                    best < 0 ||
                    (connected && !bestConnected) ||
                    (connected === bestConnected && ri && !bestRI) ||
                    (connected === bestConnected && ri === bestRI && scanned.get(k)!.n < scanned.get(best)!.n);
                if (better) {
                    best = k;
                    bestRI = ri;
                    bestConnected = connected;
                }
            }
            return best;
        };
        const add = (k: number) => {
            remaining.delete(k);
            joined.push(k);
            covered.add(k);
            for (const v of itemVars(rule.items[k])) seen.add(v);
        };
        let I: Inter;
        if (atomItems.length === 0) I = this.unit();
        else {
            const first = pickNext();
            I = scanned.get(first)!;
            add(first);
        }
        I = yield* this.settle(run, I, covered);
        // A closure's target, once walked, is bound like an atom's variable.
        const bind = (J: Inter) => {
            for (const v of J.vars) seen.add(v);
        };
        bind(I);
        while (remaining.size > 0 && I.n > 0) {
            const k = pickNext();
            I = yield* this.join(I, scanned.get(k)!, run.cyclic);
            add(k);
            I = yield* this.settle(run, I, covered);
            bind(I);
        }
        return I;
    }

    /**
     * Join an α-acyclic body along its join tree (Yannakakis' join phase): rooted at the atom holding the most head
     * variables (ties by position), each subtree is joined from its leaves up, and each intermediate is settled —
     * projected onto what outside it is still needed — before it is joined into its parent.
     */
    *treeJoin(run: RuleRun, scanned: ReadonlyMap<number, Inter>, atomItems: readonly number[]): Generator<void, Inter> {
        const rule = run.rule;
        const near = new Map<number, number[]>(atomItems.map((k) => [k, []]));
        for (const { item, parent } of rule.joinTree) {
            near.get(item)!.push(parent);
            near.get(parent)!.push(item);
        }
        const headVars = (k: number) => itemVars(rule.items[k]).filter((v) => rule.headArgs.includes(v)).length;
        let root = atomItems[0];
        for (const k of atomItems) if (headVars(k) > headVars(root)) root = k;
        const children = new Map<number, number[]>();
        const placed = new Set<number>([root]);
        const queue = [root];
        while (queue.length > 0) {
            const u = queue.shift()!;
            // Smallest estimated intermediate first (the child's reduced atom), ties by atom position.
            const kids = near.get(u)!.filter((k) => !placed.has(k)).sort((a, b) => scanned.get(a)!.n - scanned.get(b)!.n || a - b);
            for (const k of kids) placed.add(k);
            children.set(u, kids);
            queue.push(...kids);
        }
        if (placed.size !== atomItems.length) throw new Error('tensor-logic: the join tree does not span the body');
        const subtree = function* (this: Engine, u: number): Generator<void, [Inter, Set<number>]> {
            const covered = new Set<number>([u]);
            let I = yield* this.settle(run, scanned.get(u)!, covered);
            for (const c of children.get(u)!) {
                if (I.n === 0) break;
                const [Ic, cc] = yield* subtree.call(this, c);
                if (Ic.n === 0) return [Ic, covered];
                I = yield* this.join(I, Ic, run.cyclic);
                for (const k of cc) covered.add(k);
                I = yield* this.settle(run, I, covered);
            }
            return [I, covered];
        };
        const [I] = yield* subtree.call(this, root);
        return I;
    }

    /** The reduced atoms of a rule: scanned, and (for an α-acyclic body) semi-joined up and down its join tree. */
    *reducedAtoms(rule: CRule, opts: RuleOptions, hits: { n: number }, viewOf: (k: number) => View): Generator<void, Map<number, Inter> | 'EMPTY_RELATION' | 'EMPTY'> {
        const atomItems = rule.items.map((it, k) => (it.t === 'ATOM' ? k : -1)).filter((k) => k >= 0);
        // An atom over an empty relation: the rule reads nothing more (not even its other atoms).
        for (const k of atomItems) if (viewOf(k).parts.every((part) => part.table.n === 0)) return 'EMPTY_RELATION';
        const scanned = new Map<number, Inter>();
        for (const k of atomItems) {
            const s = yield* this.scan(rule, k, viewOf(k), opts, hits);
            if (s.n === 0) return 'EMPTY';
            scanned.set(k, s);
        }
        if (rule.acyclic && atomItems.length > 1) {
            // Up the join tree (parent ⋉ child), then down (child ⋉ parent).
            for (const { item, parent } of rule.joinTree) {
                scanned.set(parent, yield* this.semijoin(scanned.get(parent)!, scanned.get(item)!));
                if (scanned.get(parent)!.n === 0) return 'EMPTY';
            }
            for (const { item, parent } of [...rule.joinTree].reverse()) {
                scanned.set(item, yield* this.semijoin(scanned.get(item)!, scanned.get(parent)!));
                if (scanned.get(item)!.n === 0) return 'EMPTY';
            }
        }
        return scanned;
    }

    viewFor(rule: CRule, opts: RuleOptions): (k: number) => View {
        return (k: number): View => {
            const v = opts.views.get(k);
            if (v) return v;
            const item = rule.items[k] as Extract<CItem, { t: 'ATOM' }>;
            return { parts: [{ table: this.tableOf(item.rel), round: null }], lo: 0, hi: 0 };
        };
    }

    *evalRule(rule: CRule, opts: RuleOptions, ruleIndex: number): Generator<void, RuleOut | null> {
        const run: RuleRun = { rule, opts, hits: { n: 0 }, walks: new Map(), cyclic: !rule.acyclic, applied: rule.items.map(() => false), range: null, cut: null, atoms: null, generated: new Map() };
        const empty = (): RuleOut => ({ rule: ruleIndex, n: 0, head: rule.headArgs.map(() => this.B.i32(0)), cnt: this.B.i32(0), rs: this.B.i32(0), vals: rule.vars.map(() => this.B.i32(0)), pOff: null, pData: null, hits: run.hits.n, bytes: 0, truncation: run.cut });
        const atomItems = rule.items.map((it, k) => (it.t === 'ATOM' ? k : -1)).filter((k) => k >= 0);
        const reduced = yield* this.reducedAtoms(rule, opts, run.hits, this.viewFor(rule, opts));
        if (reduced === 'EMPTY_RELATION') return null;
        if (reduced === 'EMPTY') return empty();
        run.atoms = reduced;
        let I = rule.acyclic && atomItems.length > 1 ? yield* this.treeJoin(run, reduced, atomItems) : yield* this.leftDeep(run, reduced, atomItems);
        if (I.n === 0) return empty();
        if (run.applied.some((a, k) => !a && rule.items[k].t !== 'ATOM') || run.range) throw new Error('tensor-logic: an item was never applied');
        I = yield* this.project(I, rule.headArgs.filter((v, i, arr) => arr.indexOf(v) === i));
        // The rows' full bindings, in variable order.
        const vals = rule.vars.map((_, v) => (I.vars.includes(v) ? I.cols[I.vars.indexOf(v)] : I.w[I.elim.indexOf(v)]));
        const head = rule.headArgs.map((v) => vals[v]);
        // Each output row is a unit (emitted).
        for (let r = 0; r < I.n; r++) yield* this.tick();
        const closures = rule.items.map((it, k) => (it.t === 'CLOSURE' ? k : -1)).filter((k) => k >= 0);
        let pOff: Int32Array | null = null;
        let pBuf: IntBuf | null = null;
        if (closures.length > 0) {
            pOff = this.B.i32(I.n + 1);
            pBuf = new IntBuf(this.B);
            for (let r = 0; r < I.n; r++) {
                pOff[r] = pBuf.n;
                for (const k of closures) {
                    const item = rule.items[k] as Extract<CItem, { t: 'CLOSURE' }>;
                    const s = vals[item.from][r];
                    const t = vals[item.to][r];
                    const tw = yield* this.walkFrom(run, item.rel, s, false);
                    const w = reachedIndex(tw, t) >= 0 || !opts.anyMode ? tw : yield* this.walkFrom(run, item.rel, s, true);
                    const nodes = pathTo(w, s, t);
                    // One probe for the reach, and one per step walked back.
                    this.B.spend(nodes.length);
                    pBuf.push(k);
                    pBuf.push(nodes.length);
                    for (const x of nodes) pBuf.push(x);
                }
                if (this.B.due()) yield;
            }
            pOff[I.n] = pBuf.n;
        }
        let bytes = 4 * (I.cnt.length + I.rs.length);
        for (const c of vals) bytes += 4 * c.length;
        if (pOff && pBuf) bytes += 4 * (pOff.length + pBuf.data.length);
        return { rule: ruleIndex, n: I.n, head, cnt: I.cnt, rs: I.rs, vals, pOff, pData: pBuf ? pBuf.data : null, hits: run.hits.n, bytes, truncation: run.cut };
    }

    // ---- Heads.

    /**
     * Merge rule outputs into one candidate per head tuple: its support summed over the rules and its least
     * (rule, binding). The rows are sorted by (tuple, rule, binding), so each tuple's first row is its least.
     */
    *mergeOutputs(outs: readonly RuleOut[]): Generator<void, Cands> {
        let total = 0;
        for (const out of outs) total += out.n;
        const which = this.B.i32(total);
        const row = this.B.i32(total);
        let k = 0;
        for (let o = 0; o < outs.length; o++) {
            for (let r = 0; r < outs[o].n; r++) {
                which[k] = o;
                row[k++] = r;
                yield* this.tick();
            }
        }
        const cmp = (a: number, b: number): number => {
            const oa = outs[which[a]];
            const ob = outs[which[b]];
            for (let c = 0; c < oa.head.length; c++) {
                const d = oa.head[c][row[a]] - ob.head[c][row[b]];
                if (d !== 0) return d;
            }
            if (oa.rule !== ob.rule) return oa.rule - ob.rule;
            for (let c = 0; c < oa.vals.length; c++) {
                const d = oa.vals[c][row[a]] - ob.vals[c][row[b]];
                if (d !== 0) return d;
            }
            return a - b;
        };
        const perm = yield* this.order(total, cmp);
        const sameTuple = (a: number, b: number): boolean => {
            const oa = outs[which[a]];
            const ob = outs[which[b]];
            for (let c = 0; c < oa.head.length; c++) if (oa.head[c][row[a]] !== ob.head[c][row[b]]) return false;
            return true;
        };
        const cWhich = this.B.i32(total);
        const cRow = this.B.i32(total);
        const cSupport = this.B.i32(total);
        let n = 0;
        let i = 0;
        while (i < total) {
            const first = perm[i];
            let support = outs[which[first]].cnt[row[first]];
            let g = i + 1;
            this.B.spend(1);
            while (g < total && sameTuple(perm[g], first)) {
                support = satAdd(support, outs[which[perm[g]]].cnt[row[perm[g]]]);
                g++;
                yield* this.tick();
            }
            cWhich[n] = which[first];
            cRow[n] = row[first];
            cSupport[n] = support;
            n++;
            this.B.spend(1);
            i = g;
            if (this.B.due()) yield;
        }
        return { n, outs, which: cWhich, row: cRow, support: cSupport };
    }

    /** The id in column `col` of an entry of a source. */
    srcId(src: Src, i: number, col: number): number {
        if ('s' in src) return src.s.table.cols[col][i];
        return src.c.outs[src.c.which[i]].head[col][src.c.row[i]];
    }

    compareSrc(a: Src, i: number, b: Src, j: number, arity: number): number {
        for (let c = 0; c < arity; c++) {
            const d = this.srcId(a, i, c) - this.srcId(b, j, c);
            if (d !== 0) return d;
        }
        return 0;
    }

    /**
     * A head's state from entries in tuple order (`eSrc` / `eIdx` into `srcs`), each with whether it is unknown and,
     * for a candidate, its round. Its arrays are retained; if building fails, what it took is given back.
     */
    *buildHead(rel: number, srcs: readonly Src[], eSrc: Int32Array, eIdx: Int32Array, eUndet: Uint8Array, eRound: Int32Array, n: number): Generator<void, HeadState> {
        const arity = this.compiled.relations[rel].arity;
        let valsLen = 0;
        let pathsLen = 0;
        let anyUndet = false;
        for (let e = 0; e < n; e++) {
            const src = srcs[eSrc[e]];
            const i = eIdx[e];
            if ('s' in src) {
                valsLen += src.s.wOff[i + 1] - src.s.wOff[i];
                if (src.s.pOff) pathsLen += src.s.pOff[i + 1] - src.s.pOff[i];
            } else {
                const out = src.c.outs[src.c.which[i]];
                valsLen += out.vals.length;
                if (out.pOff) pathsLen += out.pOff[src.c.row[i] + 1] - out.pOff[src.c.row[i]];
            }
            if (eUndet[e] === 1) anyUndet = true;
            yield* this.tick();
        }
        const bytes = 4 * (arity * n + 5 * n + 1 + valsLen) + (anyUndet ? n : 0) + (pathsLen > 0 ? 4 * (n + 1 + pathsLen) : 0);
        this.B.take(bytes, true);
        try {
            const cols = Array.from({ length: arity }, () => new Int32Array(n));
            const undet = anyUndet ? new Uint8Array(n) : null;
            const reasons = new Int32Array(n);
            const support = new Int32Array(n);
            const round = new Int32Array(n);
            const wRule = new Int32Array(n);
            const wOff = new Int32Array(n + 1);
            const wVals = new Int32Array(valsLen);
            const pOff = pathsLen > 0 ? new Int32Array(n + 1) : null;
            const pData = pathsLen > 0 ? new Int32Array(pathsLen) : null;
            let vAt = 0;
            let pAt = 0;
            for (let e = 0; e < n; e++) {
                const src = srcs[eSrc[e]];
                const i = eIdx[e];
                const u = eUndet[e] === 1;
                for (let c = 0; c < arity; c++) cols[c][e] = this.srcId(src, i, c);
                if (undet) undet[e] = u ? 1 : 0;
                wOff[e] = vAt;
                if (pOff) pOff[e] = pAt;
                if ('s' in src) {
                    const s = src.s;
                    reasons[e] = u ? s.table.reasons![i] : 0;
                    support[e] = u ? 0 : s.support[i];
                    round[e] = s.round[i];
                    wRule[e] = s.wRule[i];
                    for (let x = s.wOff[i]; x < s.wOff[i + 1]; x++) wVals[vAt++] = s.wVals[x];
                    if (s.pOff && pData) for (let x = s.pOff[i]; x < s.pOff[i + 1]; x++) pData[pAt++] = s.pData![x];
                } else {
                    const c = src.c;
                    const out = c.outs[c.which[i]];
                    const r = c.row[i];
                    reasons[e] = u ? out.rs[r] : 0;
                    support[e] = u ? 0 : c.support[i];
                    round[e] = eRound[e];
                    wRule[e] = out.rule;
                    for (const col of out.vals) wVals[vAt++] = col[r];
                    if (out.pOff && pData) for (let x = out.pOff[r]; x < out.pOff[r + 1]; x++) pData[pAt++] = out.pData![x];
                }
                // The row and every witness element it copied.
                this.B.spend(1 + (vAt - wOff[e]) + (pOff ? pAt - pOff[e] : 0));
                if (this.B.due()) yield;
            }
            wOff[n] = vAt;
            if (pOff) pOff[n] = pAt;
            return {
                table: { arity, cols, n, undet, reasons },
                bytes,
                support,
                round,
                wRule,
                wOff,
                wVals,
                pOff,
                pData,
                absence: { kind: ABSENT_FALSE, reasons: 0 },
                truncation: null,
                work: 0,
            };
        } catch (e) {
            this.B.release(bytes);
            throw e;
        }
    }

    /** An empty head (its few bytes counted). */
    *emptyState(rel: number): Generator<void, HeadState> {
        return yield* this.buildHead(rel, [], new Int32Array(0), new Int32Array(0), new Uint8Array(0), new Int32Array(0), 0);
    }

    /** An empty head, built without the budget (when the budget is what stopped the evaluation). */
    unbudgetedEmptyHead(rel: number): HeadState {
        const arity = this.compiled.relations[rel].arity;
        return {
            table: { arity, cols: Array.from({ length: arity }, () => new Int32Array(0)), n: 0, undet: null, reasons: new Int32Array(0) },
            bytes: 0,
            support: new Int32Array(0),
            round: new Int32Array(0),
            wRule: new Int32Array(0),
            wOff: new Int32Array(1),
            wVals: new Int32Array(0),
            pOff: null,
            pData: null,
            absence: { kind: ABSENT_FALSE, reasons: 0 },
            truncation: null,
            work: 0,
        };
    }

    /**
     * A non-recursive head from its rules' true and true-or-unknown outputs: an unknown tuple only where no true one
     * stands, the least tuples kept past the tuple cap.
     */
    *headFromOutputs(rel: number, tOuts: readonly RuleOut[], aOuts: readonly RuleOut[]): Generator<void, { state: HeadState; cut: boolean }> {
        const T = yield* this.mergeOutputs(tOuts);
        const A = yield* this.mergeOutputs(aOuts);
        const arity = this.compiled.relations[rel].arity;
        const srcs: Src[] = [{ c: T }, { c: A }];
        const cap = this.caps.derivedTuples;
        const most = Math.min(T.n + A.n, cap + 1);
        const eSrc = this.B.i32(most);
        const eIdx = this.B.i32(most);
        const eUndet = this.B.u8(most);
        const eRound = this.B.i32(most);
        let n = 0;
        let ti = 0;
        let ai = 0;
        while ((ti < T.n || ai < A.n) && n < most) {
            this.B.spend(1);
            const d = ti >= T.n ? 1 : ai >= A.n ? -1 : this.compareSrc(srcs[0], ti, srcs[1], ai, arity);
            if (d <= 0) {
                eSrc[n] = 0;
                eIdx[n] = ti++;
                if (d === 0) ai++;
            } else {
                eSrc[n] = 1;
                eIdx[n] = ai++;
                eUndet[n] = 1;
            }
            n++;
            if (this.B.due()) yield;
        }
        const cut = n > cap;
        const state = yield* this.buildHead(rel, srcs, eSrc, eIdx, eUndet, eRound, cut ? cap : n);
        return { state, cut };
    }

    *evalNonRecursive(head: number, rules: readonly number[]): Generator<void, void> {
        let truncation: TruncationReason | null = null;
        let stopped = false;
        const tOuts: RuleOut[] = [];
        const aOuts: RuleOut[] = [];
        const base = this.B.scratch;
        const bytesOf = (outs: readonly RuleOut[]) => outs.reduce((sum, o) => sum + o.bytes, 0);
        // After a rule, only the outputs kept are held: the rule's intermediates are dropped.
        const hold = () => this.B.setScratch(base + bytesOf(tOuts) + bytesOf(aOuts));
        const evalKept = function* (this: Engine, r: number, anyMode: boolean): Generator<void, RuleOut | null | 'STOP'> {
            try {
                const out = yield* this.evalRule(this.compiled.rules[r], { anyMode, views: new Map() }, r);
                if (out) {
                    (anyMode ? aOuts : tOuts).push(out);
                    if (out.truncation) truncation = truncation ?? out.truncation;
                }
                hold();
                return out;
            } catch (e) {
                if (!(e instanceof Cap)) throw e;
                truncation = truncation ?? e.reason;
                hold();
                return stopsHead(e.reason) ? 'STOP' : null;
            }
        };
        for (const r of rules) {
            const t = yield* evalKept.call(this, r, false);
            if (t === 'STOP') {
                stopped = true;
                break;
            }
            // Nothing unknown met (or nothing read at all because an atom was empty): no second pass.
            if (!t || t.hits === 0) continue;
            if ((yield* evalKept.call(this, r, true)) === 'STOP') {
                stopped = true;
                break;
            }
        }
        let state: HeadState | null = null;
        if (!stopped) {
            try {
                const built = yield* this.headFromOutputs(head, tOuts, aOuts);
                state = built.state;
                if (built.cut) truncation = truncation ?? 'DERIVED_TUPLES';
            } catch (e) {
                if (!(e instanceof Cap) || !stopsHead(e.reason)) throw e;
                truncation = truncation ?? e.reason;
            }
        }
        if (state === null) {
            // The head stopped: it keeps the TRUE tuples of the rules evaluated in full, whose witnesses rest on true
            // rows only; a true-or-unknown output (its witnesses may rest on unknown ones) is dropped. The salvage's
            // work is counted and not cut; its bytes must still fit, or the head is left empty.
            aOuts.length = 0;
            hold();
            this.B.grace = true;
            try {
                const built = yield* this.headFromOutputs(head, tOuts, []);
                state = built.state;
            } catch (e) {
                if (!(e instanceof Cap)) throw e;
                state = this.unbudgetedEmptyHead(head);
            } finally {
                this.B.grace = false;
            }
        }
        state.truncation = truncation;
        this.heads[head] = state;
    }

    /**
     * A head state cut IN PLACE to its rows of rounds up to `maxRound` (a recursive stratum's salvage): the rows kept
     * move down, their witnesses and paths with them, in order, and the arrays become shortened views of the same
     * buffers, so the bytes held do not change and nothing is allocated. Each row read is a unit.
     */
    *keepRounds(s: HeadState, maxRound: number): Generator<void, HeadState> {
        const t = s.table;
        let first = t.n;
        let anyUndet = false;
        for (let i = 0; i < t.n; i++) {
            yield* this.tick();
            if (s.round[i] > maxRound) {
                first = i;
                break;
            }
            if (t.undet && t.undet[i] === 1) anyUndet = true;
        }
        if (first === t.n) return s;
        // Row i moves to m ≤ i; its offsets (i and i + 1) are read before anything at or past index i is written.
        let m = first;
        let vAt = s.wOff[first];
        let pAt = s.pOff ? s.pOff[first] : 0;
        for (let i = first; i < t.n; i++) {
            yield* this.tick();
            if (s.round[i] > maxRound) continue;
            const vFrom = s.wOff[i];
            const vTo = s.wOff[i + 1];
            const pFrom = s.pOff ? s.pOff[i] : 0;
            const pTo = s.pOff ? s.pOff[i + 1] : 0;
            for (let c = 0; c < t.arity; c++) t.cols[c][m] = t.cols[c][i];
            if (t.undet) {
                t.undet[m] = t.undet[i];
                if (t.undet[i] === 1) anyUndet = true;
            }
            if (t.reasons) t.reasons[m] = t.reasons[i];
            s.support[m] = s.support[i];
            s.round[m] = s.round[i];
            s.wRule[m] = s.wRule[i];
            s.wOff[m] = vAt;
            for (let x = vFrom; x < vTo; x++) s.wVals[vAt++] = s.wVals[x];
            if (s.pOff && s.pData) {
                s.pOff[m] = pAt;
                for (let x = pFrom; x < pTo; x++) s.pData[pAt++] = s.pData[x];
            }
            m++;
        }
        s.wOff[m] = vAt;
        if (s.pOff) s.pOff[m] = pAt;
        return {
            ...s,
            table: { arity: t.arity, cols: t.cols.map((c) => c.subarray(0, m)), n: m, undet: anyUndet && t.undet ? t.undet.subarray(0, m) : null, reasons: t.reasons ? t.reasons.subarray(0, m) : null },
            support: s.support.subarray(0, m),
            round: s.round.subarray(0, m),
            wRule: s.wRule.subarray(0, m),
            wOff: s.wOff.subarray(0, m + 1),
            wVals: s.wVals.subarray(0, vAt),
            pOff: s.pOff ? s.pOff.subarray(0, m + 1) : null,
            pData: s.pData ? s.pData.subarray(0, pAt) : null,
        };
    }

    /**
     * Two sorted, disjoint runs of one head merged into one (`older`'s rounds all before `newer`'s), both given back.
     * Each row placed and each witness element copied is a unit (`buildHead`).
     */
    *mergeRuns(h: number, older: HeadState, newer: HeadState): Generator<void, HeadState> {
        const arity = this.compiled.relations[h].arity;
        const srcs: Src[] = [{ s: older }, { s: newer }];
        const n = older.table.n + newer.table.n;
        const eSrc = this.B.i32(n);
        const eIdx = this.B.i32(n);
        const eUndet = this.B.u8(n);
        // A run's rows keep the round they were derived in (buildHead copies a state's own).
        const eRound = this.B.i32(0);
        let a = 0;
        let b = 0;
        for (let e = 0; e < n; e++) {
            yield* this.tick();
            const d = a >= older.table.n ? 1 : b >= newer.table.n ? -1 : this.compareSrc(srcs[0], a, srcs[1], b, arity);
            const src = d < 0 ? older : newer;
            const i = d < 0 ? a++ : b++;
            eSrc[e] = d < 0 ? 0 : 1;
            eIdx[e] = i;
            eUndet[e] = src.table.undet && src.table.undet[i] === 1 ? 1 : 0;
        }
        const merged = yield* this.buildHead(h, srcs, eSrc, eIdx, eUndet, eRound, n);
        this.B.release(older.bytes);
        this.B.release(newer.bytes);
        return merged;
    }

    /**
     * A recursive stratum, semi-naively: each round evaluates the rules over the rows the previous round added (the
     * delta) and the rows before it, and keeps the tuples it derived that no round had. A head's rows during its phase
     * are RUNS: sorted, disjoint, oldest rounds first, the newest the last round's (the delta the next round reads);
     * after a round the newest older runs are merged while the later is at least half the earlier, so a row is merged
     * O(log) times and the head's own rows are not rewritten every round. The phase's head is its runs merged.
     */
    *evalRecursive(stratum: { heads: readonly number[]; rules: readonly number[] }): Generator<void, void> {
        const heads = stratum.heads;
        let truncation: TruncationReason | null = null;
        let hitsSeen = false;
        const base = this.B.scratch;
        // The phase being run's runs, per head, so a cap finds them.
        let runs = new Map<number, Run[]>();
        const releaseAll = (states: ReadonlyMap<number, HeadState>) => {
            for (const s of states.values()) this.B.release(s.bytes);
        };
        const releaseRuns = () => {
            for (const list of runs.values()) for (const r of list) this.B.release(r.state.bytes);
            runs = new Map();
        };
        /** Merge the newest runs of a head while the later is at least half the earlier (`all`: until one is left). */
        const cascade = function* (this: Engine, h: number, all: boolean): Generator<void, void> {
            const list = runs.get(h)!;
            while (list.length >= 2 && (all || 2 * list[list.length - 1].state.table.n >= list[list.length - 2].state.table.n)) {
                const newer = list[list.length - 1];
                const merged = yield* this.mergeRuns(h, list[list.length - 2].state, newer.state);
                list.splice(list.length - 2, 2, { state: merged, hi: newer.hi });
            }
        };
        /** The phase's heads: every head's runs merged into one. */
        const finish = function* (this: Engine): Generator<void, Map<number, HeadState>> {
            // Every head merged before any leaves its runs, so a cap on the way leaves them all where a salvage finds them.
            for (const h of heads) yield* cascade.call(this, h, true);
            for (const h of heads) if (runs.get(h)!.length === 0) runs.get(h)!.push({ state: yield* this.emptyState(h), hi: 0 });
            const out = new Map<number, HeadState>(heads.map((h) => [h, runs.get(h)![0].state]));
            runs = new Map();
            return out;
        };
        /**
         * The salvage after a cap. Each head's runs are merged under grace; a head whose merge does not fit the room
         * keeps its oldest run alone, the rest given back. Then the whole stratum is cut to ONE prefix of the rounds:
         * every head keeps its rows of the rounds every head kept in full (`through`) and of the round after them,
         * whose tuples rest on tuples of those rounds only, so every witness kept still ends in kept tuples. A head cut
         * on its own would keep a later round than another, its tuples resting on rows the stratum no longer holds. The
         * cut is made in place (`keepRounds`), so it allocates nothing and cannot fail.
         */
        const salvage = function* (this: Engine): Generator<void, Map<number, HeadState>> {
            this.B.grace = true;
            try {
                const kept = new Map<number, Run>();
                for (const h of heads) {
                    const list = runs.get(h) ?? [];
                    try {
                        yield* cascade.call(this, h, true);
                    } catch (e) {
                        if (!(e instanceof Cap)) throw e;
                        for (const r of list.slice(1)) this.B.release(r.state.bytes);
                        list.length = Math.min(list.length, 1);
                    }
                    if (list.length > 0) kept.set(h, list[0]);
                    list.length = 0;
                }
                runs = new Map();
                // Rounds 1..hi of every head are held in full (only a phase's last round can be cut short, and no round
                // comes after it), so the stratum holds rounds 1..through in full.
                let through = Number.MAX_SAFE_INTEGER;
                for (const h of heads) through = Math.min(through, kept.get(h)?.hi ?? 0);
                const out = new Map<number, HeadState>();
                for (const h of heads) {
                    const r = kept.get(h);
                    out.set(h, r ? yield* this.keepRounds(r.state, through + 1) : this.unbudgetedEmptyHead(h));
                }
                return out;
            } finally {
                this.B.grace = false;
            }
        };
        const phase = function* (this: Engine, anyMode: boolean, tFinal: ReadonlyMap<number, HeadState> | null): Generator<void, Map<number, HeadState>> {
            runs = new Map(heads.map((h) => [h, []]));
            let round = 0;
            for (;;) {
                round++;
                const outs = new Map<number, RuleOut[]>(heads.map((h) => [h, []]));
                // After a rule, only the outputs the round keeps are held: the rule's intermediates are dropped.
                let outBytes = 0;
                for (const r of stratum.rules) {
                    const rule = this.compiled.rules[r];
                    const recAtoms = rule.items.map((it, k) => (it.t === 'ATOM' && it.recursive ? k : -1)).filter((k) => k >= 0);
                    const variants: Map<number, View>[] = [];
                    if (recAtoms.length === 0) {
                        if (round === 1) variants.push(new Map());
                    } else if (round > 1) {
                        for (const d of recAtoms) {
                            const views = new Map<number, View>();
                            for (const k of recAtoms) {
                                const item = rule.items[k] as Extract<CItem, { t: 'ATOM' }>;
                                const list = runs.get(item.rel)!;
                                // The delta: the newest run, the last round's; the rest: every run.
                                views.set(k, k === d ? { parts: list.slice(-1).map((x) => partOf(x.state)), lo: round - 1, hi: round - 1 } : { parts: list.map((x) => partOf(x.state)), lo: 1, hi: round - 1 });
                            }
                            variants.push(views);
                        }
                    }
                    for (const views of variants) {
                        const out = yield* this.evalRule(rule, { anyMode, views }, r);
                        if (out) {
                            if (out.hits > 0) hitsSeen = true;
                            if (out.truncation) truncation = truncation ?? out.truncation;
                            outs.get(rule.head)!.push(out);
                            outBytes += out.bytes;
                        }
                        this.B.setScratch(base + outBytes);
                    }
                }
                let added = false;
                const fresh = new Map<number, { cands: Cands; idx: IntBuf }>();
                for (const h of heads) {
                    const cands = yield* this.mergeOutputs(outs.get(h)!);
                    const list = runs.get(h)!;
                    const idx = new IntBuf(this.B);
                    for (let i = 0; i < cands.n; i++) {
                        // A probe of each run.
                        yield* this.tick(Math.max(1, list.length));
                        if (!list.some((x) => findRowBy(x.state.table, (c) => this.srcId({ c: cands }, i, c)) >= 0)) idx.push(i);
                    }
                    if (idx.n > 0) added = true;
                    fresh.set(h, { cands, idx });
                }
                if (!added) return yield* finish.call(this);
                if (round > this.caps.fixpointRounds) {
                    truncation = truncation ?? 'FIXPOINT_ROUNDS';
                    return yield* finish.call(this);
                }
                for (const h of heads) {
                    const list = runs.get(h)!;
                    const { cands, idx } = fresh.get(h)!;
                    // Keep every earlier round and the least of this one: every kept witness still ends in kept tuples.
                    const held = list.reduce((sum, x) => sum + x.state.table.n, 0);
                    const room = Math.max(0, this.caps.derivedTuples - held);
                    const take = Math.min(idx.n, room);
                    if (take < idx.n) truncation = truncation ?? 'DERIVED_TUPLES';
                    // The round's own run: its new tuples, in tuple order (the candidates are).
                    const eSrc = this.B.i32(take);
                    const eIdx = this.B.i32(take);
                    const eUndet = this.B.u8(take);
                    const eRound = this.B.i32(take);
                    for (let e = 0; e < take; e++) {
                        yield* this.tick();
                        const i = idx.data[e];
                        eIdx[e] = i;
                        eRound[e] = round;
                        const inT = tFinal ? findRowBy(tFinal.get(h)!.table, (c) => this.srcId({ c: cands }, i, c)) >= 0 : true;
                        eUndet[e] = inT ? 0 : 1;
                    }
                    const delta = yield* this.buildHead(h, [{ c: cands }], eSrc, eIdx, eUndet, eRound, take);
                    // The last round's delta is read no more: merged into the older runs as their sizes ask. The new one
                    // is held already and no run holds it yet, so a cap in the merge gives it back.
                    try {
                        yield* cascade.call(this, h, false);
                    } catch (e) {
                        this.B.release(delta.bytes);
                        throw e;
                    }
                    list.push({ state: delta, hi: round });
                }
                this.B.setScratch(base);
                if (truncation) return yield* finish.call(this);
            }
        };
        let tState: Map<number, HeadState>;
        try {
            tState = yield* phase.call(this, false, null);
        } catch (e) {
            if (!(e instanceof Cap)) throw e;
            truncation = truncation ?? e.reason;
            this.B.setScratch(base);
            tState = yield* salvage.call(this);
        }
        this.B.setScratch(base);
        for (const h of heads) if (!tState.has(h)) tState.set(h, this.unbudgetedEmptyHead(h));
        let final: Map<number, HeadState> = tState;
        if (truncation === null && hitsSeen) {
            const built = new Map<number, HeadState>();
            let aState: Map<number, HeadState> | null = null;
            try {
                aState = yield* phase.call(this, true, tState);
                for (const h of heads) {
                    // The final head: every TRUE tuple of the true phase, with its witness, and the any phase's unknown ones.
                    const t = tState.get(h)!;
                    const a = aState.get(h)!;
                    const arity = this.compiled.relations[h].arity;
                    const srcs: Src[] = [{ s: t }, { s: a }];
                    const unknownRows = this.B.i32(a.table.n);
                    let u = 0;
                    for (let i = 0; i < a.table.n; i++) {
                        if (a.table.undet && a.table.undet[i] === 1) unknownRows[u++] = i;
                        yield* this.tick();
                    }
                    const n = t.table.n + u;
                    const eSrc = this.B.i32(n);
                    const eIdx = this.B.i32(n);
                    const eUndet = this.B.u8(n);
                    const eRound = this.B.i32(n);
                    let x = 0;
                    let y = 0;
                    for (let e = 0; e < n; e++) {
                        yield* this.tick();
                        const d = x >= t.table.n ? 1 : y >= u ? -1 : this.compareSrc(srcs[0], x, srcs[1], unknownRows[y], arity);
                        if (d < 0) {
                            eSrc[e] = 0;
                            eIdx[e] = x++;
                        } else {
                            eSrc[e] = 1;
                            eIdx[e] = unknownRows[y++];
                            eUndet[e] = 1;
                        }
                    }
                    built.set(h, yield* this.buildHead(h, srcs, eSrc, eIdx, eUndet, eRound, n));
                }
                releaseAll(tState);
                releaseAll(aState);
                final = built;
            } catch (e) {
                if (!(e instanceof Cap)) throw e;
                truncation = truncation ?? e.reason;
                // Back to the true phase's heads: every row TRUE, every witness from a round of the true phase. The
                // true-or-unknown phase's runs or heads and any final head built are given back.
                releaseRuns();
                if (aState) releaseAll(aState);
                releaseAll(built);
                final = tState;
            }
            this.B.setScratch(base);
        }
        for (const h of heads) {
            const s = final.get(h)!;
            s.truncation = truncation;
            this.heads[h] = s;
        }
    }

    /**
     * A stratum's absence: the worst of what its rules read outside it, and its own truncation. A NOT's guard is not
     * read for it: it holds for every binding the NOT is probed with, so its absence decides nothing.
     */
    settleAbsence(stratum: { heads: readonly number[]; rules: readonly number[] }): void {
        const inside = new Set(stratum.heads);
        let abs: IdAbsence = { kind: ABSENT_FALSE, reasons: 0 };
        const fold = (x: IdAbsence) => (abs = worstAbsence(this.R, abs, x));
        for (const r of stratum.rules) {
            for (const item of this.compiled.rules[r].items) {
                if ((item.t === 'ATOM' || item.t === 'NEG' || item.t === 'CLOSURE') && !inside.has(item.rel) && !isGuard(item)) fold(this.absenceOf(item.rel));
                if (item.t === 'ORDER') fold(this.loaded.ranks[item.rank].absence);
                if (item.t === 'INSIDE') {
                    fold(this.loaded.ranks[item.startRank].absence);
                    fold(this.loaded.ranks[item.endRank].absence);
                    if (!item.itemIsFrame) fold(this.loaded.ranks[item.pointRank].absence);
                }
            }
        }
        for (const h of stratum.heads) {
            if (this.heads[h]!.truncation !== null) fold({ kind: ABSENT_UNKNOWN, reasons: this.R.reason('TRUNCATED', this.compiled.relations[h].name) });
        }
        for (const h of stratum.heads) this.heads[h]!.absence = abs;
    }

    *run(): Generator<void, void> {
        yield* this.load();
        for (const [si, stratum] of this.compiled.strata.entries()) {
            const before = this.B.work;
            this.B.startAllowance();
            if (this.exhausted === null) {
                try {
                    if (stratum.recursive) yield* this.evalRecursive(stratum);
                    else yield* this.evalNonRecursive(stratum.heads[0], stratum.rules);
                } catch (e) {
                    // Every cap is the head's own and handled there; one that escapes still truncates only this stratum.
                    if (!(e instanceof Cap)) throw e;
                    for (const h of stratum.heads) {
                        const s = this.heads[h] ?? this.unbudgetedEmptyHead(h);
                        s.truncation = s.truncation ?? e.reason;
                        this.heads[h] = s;
                    }
                }
            } else {
                for (const h of stratum.heads) {
                    const s = this.unbudgetedEmptyHead(h);
                    s.truncation = this.exhausted;
                    this.heads[h] = s;
                }
            }
            this.B.setScratch(0);
            // An adjacency no later stratum reads is given back; after a stratum stopped at the byte cap, every one is, so
            // the next head starts with the room (a later reader builds its own again).
            const stoppedAtBytes = stratum.heads.some((h) => this.heads[h]!.truncation === 'BYTES');
            this.releaseAdjacencies((rel) => stoppedAtBytes || (this.lastClosureReader.get(rel) ?? -1) <= si);
            this.settleAbsence(stratum);
            const spent = this.B.work - before;
            for (const h of stratum.heads) this.heads[h]!.work = spent;
            if (this.audit) this.audit.strata.push(this.stratumAudit(si));
        }
    }

    /** The accounting after stratum `si` (tests only). */
    stratumAudit(si: number): StratumAudit {
        const heads: StratumAudit['heads'][number][] = [];
        this.heads.forEach((s, rel) => {
            if (s === null) return;
            const arrays = [...s.table.cols, s.table.undet, s.table.reasons, s.support, s.round, s.wRule, s.wOff, s.wVals, s.pOff, s.pData];
            heads.push({ rel, n: s.table.n, counted: s.bytes, held: arrays.reduce((sum, a) => sum + bufferBytes(a), 0) });
        });
        const adjacency = [...this.adjacency.values()].map((a) => ({ rel: a.rel, unknownRows: this.tableOf(a.rel).undet !== null, counted: a.bytes, held: bufferBytes(a.to) + bufferBytes(a.edgeReasons) + bufferBytes(a.offsets) }));
        return { stratum: si, retained: this.B.retained, heads, adjacency };
    }

    /**
     * The answer, as yielding steps: each element a tuple's formatting writes (the tuple, its keys, its witness's binding
     * and path nodes: `formattedElements`) is a unit of work (output emitted), counted in the total and never cut (every
     * head's own work was recorded when it ended), so formatting a large head, or one of long paths, gives the event
     * loop back like the evaluation before it.
     */
    *result(mode: 'JOB' | 'REQUEST'): Generator<void, Evaluation> {
        this.phase = 'ANSWERING';
        const ctx = { compiled: this.compiled, domainKeys: this.loaded.domainKeys, domainPopulated: this.loaded.domainPopulated, reasons: this.R, supportMax: TL_SUPPORT_MAX };
        this.B.grace = true;
        const heads: HeadResult[] = [];
        try {
            for (const h of this.compiled.userHeads) {
                const s = this.heads[h]!;
                const source = { rel: h, n: s.table.n, tupleAt: (i: number) => this.idTuple(h, i), absence: s.absence, truncation: s.truncation, work: s.work };
                heads.push(
                    yield* formatHeadSteps(ctx, source, (elements) => {
                        this.B.spend(elements);
                        return this.B.due();
                    }),
                );
            }
        } finally {
            this.B.grace = false;
        }
        this.B.stretch();
        return {
            version: TENSOR_LOGIC_VERSION,
            mode,
            caps: this.caps,
            heads,
            inputs: this.loaded.reports,
            stats: { work: this.B.work, bytesPeak: this.B.peak, yields: this.B.yields, longestStretch: this.B.longest, ranges: this.B.ranges, walks: this.B.walks },
            truncated: heads.some((h) => h.truncation !== null),
        };
    }

    /** The whole evaluation, as yielding steps: loading and every stratum, then the answer. */
    *evaluation(mode: 'JOB' | 'REQUEST'): Generator<void, Evaluation> {
        yield* this.run();
        return yield* this.result(mode);
    }

    /** One tuple of a head, in id order, by its row. */
    idTuple(h: number, i: number): IdTuple {
        const s = this.heads[h]!;
        const rec = this.compiled.relations[h].recursive;
        const undet = s.table.undet ? s.table.undet[i] === 1 : false;
        const paths: { item: number; nodes: number[] }[] = [];
        if (s.pOff && s.pData) {
            let x = s.pOff[i];
            while (x < s.pOff[i + 1]) {
                const item = s.pData[x];
                const len = s.pData[x + 1];
                paths.push({ item, nodes: Array.from(s.pData.subarray(x + 2, x + 2 + len)) });
                x += 2 + len;
            }
        }
        return {
            ids: Int32Array.from(s.table.cols.map((c) => c[i])),
            undet,
            reasons: undet ? s.table.reasons![i] : 0,
            support: s.support[i],
            witness: { rule: s.wRule[i], vals: s.wVals.slice(s.wOff[i], s.wOff[i + 1]), round: rec ? s.round[i] : null, paths },
        };
    }

    // ---- The further witnesses' search.

    /**
     * The TRUE bindings of one rule whose head variables take `headIds`, in binding order (variable order, ids
     * ascending), by backtracking over the rule's reduced atoms — each sorted by its variables in variable order, so
     * the values a variable can take next are a sorted run of the atom with the fewest — until `limit` are found.
     * Every candidate tried and every binary search is a probe; a cap stops the search with its reason.
     */
    *searchBindings(rule: CRule, ruleIndex: number, headIds: Int32Array, limit: number, found: IdWitness[]): Generator<void, TruncationReason | null> {
        const opts: RuleOptions = { anyMode: false, views: new Map(), bindHead: headIds };
        const run: RuleRun = { rule, opts, hits: { n: 0 }, walks: new Map(), cyclic: !rule.acyclic, applied: rule.items.map(() => false), range: null, cut: null, atoms: null, generated: new Map() };
        const V = rule.vars.length;
        const fixed = new Int32Array(V).fill(-1);
        for (let p = 0; p < rule.headArgs.length; p++) {
            const v = rule.headArgs[p];
            if (fixed[v] >= 0 && fixed[v] !== headIds[p]) return null;
            fixed[v] = headIds[p];
        }
        const reduced = yield* this.reducedAtoms(rule, opts, run.hits, this.viewFor(rule, opts));
        if (reduced === 'EMPTY_RELATION' || reduced === 'EMPTY') return null;
        // Each atom's rows sorted by its variables in variable order.
        const atoms: { vars: number[]; cols: Int32Array[]; n: number }[] = [];
        for (const I of reduced.values()) {
            const vars = [...I.vars].sort((a, b) => a - b);
            const keys = vars.map((v) => I.cols[I.vars.indexOf(v)]);
            const perm = yield* this.sortPerm(I.n, keys);
            const cols = keys.map(() => this.B.i32(I.n));
            for (let k = 0; k < I.n; k++) {
                for (let c = 0; c < keys.length; c++) cols[c][k] = keys[c][perm[k]];
                yield* this.tick();
            }
            atoms.push({ vars, cols, n: I.n });
        }
        const withVar = rule.vars.map((_, v) => atoms.filter((a) => a.vars.includes(v)));
        // A non-atom item is checked once its last variable is assigned (one with no variable, before anything is).
        const checkAt: number[][] = [...rule.vars.map(() => []), []];
        rule.items.forEach((item, k) => {
            if (item.t === 'ATOM') return;
            const vs = itemVars(item);
            checkAt[vs.length === 0 ? V : Math.max(...vs)].push(k);
        });
        const assign = new Int32Array(V);
        const val = (v: number) => assign[v];
        /** First row in [lo, hi) of `col` whose value is ≥ x (or > x when `after`). */
        const bound = (col: Int32Array, lo: number, hi: number, x: number, after: boolean): number => {
            this.B.spend(1);
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (after ? col[mid] <= x : col[mid] < x) lo = mid + 1;
                else hi = mid;
            }
            return lo;
        };
        /** An atom's rows agreeing with the assigned variables before v: [lo, hi). */
        const prefix = (a: { vars: number[]; cols: Int32Array[]; n: number }, v: number): [number, number] => {
            let lo = 0;
            let hi = a.n;
            for (let p = 0; p < a.vars.length && a.vars[p] < v; p++) {
                const x = assign[a.vars[p]];
                const s = bound(a.cols[p], lo, hi, x, false);
                hi = bound(a.cols[p], s, hi, x, true);
                lo = s;
            }
            return [lo, hi];
        };
        const holds = function* (this: Engine, v: number): Generator<void, boolean> {
            for (const k of checkAt[v]) {
                const item = rule.items[k];
                this.B.spend(1);
                if (item.t === 'CLOSURE') {
                    if ((yield* this.closureValue(run, item, assign[item.from], assign[item.to], false))[0] !== 1) return false;
                } else if (this.filterValue(item, val)[0] !== 1) return false;
            }
            return true;
        };
        const record = function* (this: Engine): Generator<void, void> {
            const paths: { item: number; nodes: number[] }[] = [];
            for (let k = 0; k < rule.items.length; k++) {
                const item = rule.items[k];
                if (item.t !== 'CLOSURE') continue;
                const nodes = pathTo(yield* this.walkFrom(run, item.rel, assign[item.from], false), assign[item.from], assign[item.to]);
                this.B.spend(nodes.length);
                paths.push({ item: k, nodes });
            }
            found.push({ rule: ruleIndex, vals: Int32Array.from(assign), round: null, paths });
        };
        const dfs = function* (this: Engine, v: number): Generator<void, boolean> {
            if (v === V) {
                yield* record.call(this);
                return found.length >= limit;
            }
            if (this.B.due()) yield;
            const tryValue = function* (this: Engine, x: number): Generator<void, boolean> {
                this.B.spend(1);
                assign[v] = x;
                if (!(yield* holds.call(this, v))) return false;
                return yield* dfs.call(this, v + 1);
            };
            const atomsHere = withVar[v];
            if (atomsHere.length > 0) {
                const ranges = atomsHere.map((a) => prefix(a, v));
                let driver = 0;
                for (let i = 1; i < ranges.length; i++) if (ranges[i][1] - ranges[i][0] < ranges[driver][1] - ranges[driver][0]) driver = i;
                const a = atomsHere[driver];
                const col = a.cols[a.vars.indexOf(v)];
                let [lo, hi] = ranges[driver];
                if (fixed[v] >= 0) {
                    lo = bound(col, lo, hi, fixed[v], false);
                    hi = bound(col, lo, hi, fixed[v], true);
                }
                while (lo < hi) {
                    // A candidate that fails before the next variable is tried is a chance to yield too.
                    if (this.B.due()) yield;
                    const x = col[lo];
                    const next = bound(col, lo, hi, x, true);
                    let everywhere = true;
                    for (let i = 0; i < atomsHere.length && everywhere; i++) {
                        if (i === driver) continue;
                        const b = atomsHere[i];
                        const bc = b.cols[b.vars.indexOf(v)];
                        const s = bound(bc, ranges[i][0], ranges[i][1], x, false);
                        if (s >= ranges[i][1] || bc[s] !== x) everywhere = false;
                    }
                    if (everywhere && (yield* tryValue.call(this, x))) return true;
                    lo = next;
                }
                return false;
            }
            if (fixed[v] >= 0) return yield* tryValue.call(this, fixed[v]);
            // A closure's target, its source assigned: the nodes its walk reached, ascending.
            const source = rule.items.find((it): it is Extract<CItem, { t: 'CLOSURE' }> => it.t === 'CLOSURE' && it.to === v && it.from < v);
            if (source) {
                for (const x of (yield* this.walkFrom(run, source.rel, assign[source.from], false)).reached) {
                    if (this.B.due()) yield;
                    if (yield* tryValue.call(this, x)) return true;
                }
                return false;
            }
            const size = this.loaded.domainKeys[rule.vars[v].domain].length;
            for (let x = 0; x < size; x++) {
                if (this.B.due()) yield;
                if (yield* tryValue.call(this, x)) return true;
            }
            return false;
        };
        if (yield* holds.call(this, V)) yield* dfs.call(this, 0);
        // A closure's walk cut by the round cap: bindings past it were not tried.
        return run.cut;
    }
}

function compareVals(a: Int32Array, b: Int32Array): number {
    for (let i = 0; i < a.length && i < b.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return a.length - b.length;
}

function compareKey(ak: readonly Int32Array[], ar: number, bk: readonly Int32Array[], br: number): number {
    for (let s = 0; s < ak.length; s++) {
        const d = ak[s][ar] - bk[s][br];
        if (d !== 0) return d;
    }
    return 0;
}

/** Binary search for a tuple in a sorted table; −1 when absent. */
function findRow(t: Table, ids: ArrayLike<number>): number {
    return findRowBy(t, (c) => ids[c]);
}

/** Binary search for the tuple whose column c holds `id(c)`; −1 when absent. */
function findRowBy(t: Table, id: (c: number) => number): number {
    let lo = 0;
    let hi = t.n - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        let d = 0;
        for (let c = 0; c < t.arity && d === 0; c++) d = t.cols[c][mid] - id(c);
        if (d === 0) return mid;
        if (d < 0) lo = mid + 1;
        else hi = mid - 1;
    }
    return -1;
}

function drive<T>(gen: Generator<void, T>): T {
    for (;;) {
        const step = gen.next();
        if (step.done) return step.value;
    }
}

/** Evaluate a compiled program over an input, synchronously, under the mode's caps. */
export function evaluate(compiled: CompiledProgram, input: EvaluationInput, options: EvaluateOptions = {}): Evaluation {
    const engine = new Engine(compiled, input, capsFor(options));
    return drive(engine.evaluation(options.mode ?? 'JOB'));
}

const defaultYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * As `evaluate`, recording what the budget and the arrays held after loading and after each stratum: for tests, which
 * hold the counted bytes to the bytes held. Not exported from the module's index.
 */
export function evaluateAudited(compiled: CompiledProgram, input: EvaluationInput, options: EvaluateOptions = {}): { evaluation: Evaluation; audit: AccountingAudit } {
    const engine = new Engine(compiled, input, capsFor(options));
    const audit: AccountingAudit = { loaded: null, peakAfterLoad: 0, strata: [] };
    engine.audit = audit;
    return { evaluation: drive(engine.evaluation(options.mode ?? 'JOB')), audit };
}

/** As `evaluate`, giving the event loop back every TL_YIELD_EVERY_WORK work units. The answer is the same. */
export async function evaluateYielding(compiled: CompiledProgram, input: EvaluationInput, options: YieldingOptions = {}): Promise<Evaluation> {
    const engine = new Engine(compiled, input, capsFor(options));
    const gen = engine.evaluation(options.mode ?? 'JOB');
    const pause = options.yieldToEventLoop ?? defaultYield;
    for (;;) {
        const step = gen.next();
        if (step.done) return step.value;
        await pause(engine.phase);
    }
}

export type FurtherWitnesses =
    | { readonly status: 'OK'; readonly witnesses: readonly Witness[]; readonly cut: 'MORE_WITNESSES' | 'READS_CUT' | TruncationReason | null }
    | { readonly status: 'NOT_TRUE' }
    | { readonly status: 'RECURSIVE_HEAD' };

/**
 * Up to TL_FURTHER_WITNESSES_MAX witnesses of one true tuple beside the one its evaluation shows (its least, unless the
 * head rests on something cut), in binding order; `cut` names why there may be more: MORE_WITNESSES (there are), a cap
 * (the search stopped), the head's own truncation (a rule cut there may hold bindings never seen) or READS_CUT (the
 * head reads a relation or head that was cut, or an EXTRACTED relation not read in full, so bindings through the rows
 * never handed in were never seen). The search
 * backtracks over each rule's reduced atoms with the head's variables bound and stops once it holds the shown one, the
 * ones it shows beside it and one more, so a tuple with a million bindings costs what its first ten do. It has a work
 * allowance of its own. A recursive head's witnesses are its proof rounds, and are not enumerated.
 */
export function furtherWitnesses(compiled: CompiledProgram, input: EvaluationInput, head: string, keys: readonly string[], options: EvaluateOptions = {}): FurtherWitnesses {
    const engine = new Engine(compiled, input, capsFor(options));
    return drive(furtherWitnessSteps(engine, head, keys));
}

/**
 * As `furtherWitnesses`, giving the event loop back every TL_YIELD_EVERY_WORK work units (the evaluation, then the
 * search, whose pause is told SEARCHING). The answer is the same.
 */
export async function furtherWitnessesYielding(compiled: CompiledProgram, input: EvaluationInput, head: string, keys: readonly string[], options: YieldingOptions = {}): Promise<FurtherWitnesses> {
    const engine = new Engine(compiled, input, capsFor(options));
    const gen = furtherWitnessSteps(engine, head, keys);
    const pause = options.yieldToEventLoop ?? defaultYield;
    for (;;) {
        const step = gen.next();
        if (step.done) return step.value;
        await pause(engine.phase);
    }
}

function* furtherWitnessSteps(engine: Engine, head: string, keys: readonly string[]): Generator<void, FurtherWitnesses> {
    const compiled = engine.compiled;
    const rel = compiled.relations.find((r) => r.derived && !r.aux && r.name === head);
    if (!rel) throw new RangeError(`tensor-logic: no head named "${head}"`);
    yield* engine.run();
    if (rel.recursive) return { status: 'RECURSIVE_HEAD' };
    const ids = Int32Array.from(keys.map((k, col) => constId(engine.loaded, rel.domains[col], k)));
    const state = engine.heads[rel.id]!;
    const row = ids.some((x) => x < 0) ? -1 : findRow(state.table, ids);
    if (row < 0 || (state.table.undet && state.table.undet[row] === 1)) return { status: 'NOT_TRUE' };
    // The witness the evaluation shows: every other binding found is a further one (over a cut head it may not be the
    // least, and the least is then among them).
    const shownRule = state.wRule[row];
    const shownVals = state.wVals.slice(state.wOff[row], state.wOff[row + 1]);
    engine.phase = 'SEARCHING';
    const limit = TL_FURTHER_WITNESSES_MAX + 2;
    const found: IdWitness[] = [];
    let cut: TruncationReason | null = null;
    engine.B.startAllowance();
    for (const r of rel.rules) {
        if (found.length >= limit) break;
        try {
            cut = cut ?? (yield* engine.searchBindings(compiled.rules[r], r, ids, limit, found));
        } catch (e) {
            if (!(e instanceof Cap)) throw e;
            cut = cut ?? e.reason;
            break;
        }
        engine.B.setScratch(0);
    }
    found.sort((a, b) => a.rule - b.rule || compareVals(a.vals, b.vals));
    const others = found.filter((f) => f.rule !== shownRule || compareVals(f.vals, shownVals) !== 0);
    const ctx = { compiled, domainKeys: engine.loaded.domainKeys, domainPopulated: engine.loaded.domainPopulated, reasons: engine.R, supportMax: TL_SUPPORT_MAX };
    const rest = others.slice(0, TL_FURTHER_WITNESSES_MAX).map((f) => formatWitness(ctx, f));
    // Over something cut, bindings through the rows it left out were never seen: the list is not complete.
    const restsOnCut = state.truncation ?? (readsCut(ctx, state) ? 'READS_CUT' : null);
    // There are more than were shown: say so first, then (if the search was cut) why it stopped, then what was cut.
    return { status: 'OK', witnesses: rest, cut: others.length > TL_FURTHER_WITNESSES_MAX ? 'MORE_WITNESSES' : (cut ?? restsOnCut) };
}
