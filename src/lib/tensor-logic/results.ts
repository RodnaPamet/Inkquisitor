/**
 * What an evaluation answers (Phase 8.0, TRUTH VALUES), and the shaping both evaluators share.
 *
 * Every head answers, for each tuple of its columns' domains, one of:
 *   TRUE              a derivation holds; with its witness and, for a non-recursive head, its support
 *   FALSE             absent, and every relation its derivation reads is CLOSED and untruncated
 *   NOT_FOUND         absent over EXTRACTED relations whose coverage is complete ("not found in the reviewed
 *                     dissection", never "absent")
 *   UNKNOWN           with reasons: a truncated stratum or input, an uncovered unit, a negated atom over an extracted
 *                     or unknown relation, an unranked item in a comparison
 *   EMPTY_POPULATION  a variable of every rule of the head ranges over an empty domain: nothing to judge (rule 6)
 * A tuple some binding could make true if an UNKNOWN reason resolved is listed among the head's `unknown` tuples,
 * with the least such binding as its witness; every other tuple reads the head's `absent` status. A negated atom over
 * an extracted relation never makes a TRUE: such a tuple is UNKNOWN (NEGATION_OVER_EXTRACTED).
 */
import type { TlCaps } from './constants';
import type { CompiledProgram } from './compiled';
import { cmpString } from './compile';
import type { ReasonSets } from './load';

export type UnknownReasonCode =
    | 'TRUNCATED'
    | 'UNCOVERED_UNIT'
    | 'NO_COVERAGE'
    | 'NEGATION_OVER_EXTRACTED'
    | 'NEGATION_OVER_UNKNOWN'
    | 'UNRANKED';

export interface UnknownReason {
    readonly code: UnknownReasonCode;
    /** The input, rank relation or head the reason is about (an auxiliary head reads `not:<rule>:<item>`). */
    readonly relation: string;
}

export type TruncationReason = 'JOIN_ROWS' | 'DERIVED_TUPLES' | 'WORK' | 'FIXPOINT_ROUNDS' | 'BYTES' | 'CYCLIC_RULE';

export interface Witness {
    /** The source rule (an index into the program's `rules`) whose binding this is. */
    readonly rule: number;
    /** Every variable of the rule, in its variable order, with the stable key bound to it. */
    readonly binding: readonly (readonly [variable: string, key: string])[];
    /** A recursive head's round: the round the tuple was first derived in, from tuples of earlier rounds. */
    readonly round: number | null;
    /** Each closure item's path, source to target, as stable keys. */
    readonly paths: readonly { readonly item: number; readonly nodes: readonly string[] }[];
}

export interface Support {
    /** The number of bindings that make the tuple true, saturated at TL_SUPPORT_MAX. */
    readonly count: number;
    /**
     * True when the count is a lower bound: saturated, or the head rests on something cut (the head truncated, or a
     * relation or rank it reads, a NOT's auxiliary head included, cut, truncated, or EXTRACTED with a unit not read or
     * no coverage): bindings through the rows never handed in were never counted.
     */
    readonly atLeast: boolean;
}

export interface TrueTuple {
    readonly keys: readonly string[];
    readonly witness: Witness;
    /** Null for a recursive head (support is not defined there). */
    readonly support: Support | null;
}

export interface UnknownTuple {
    readonly keys: readonly string[];
    readonly witness: Witness;
    readonly reasons: readonly UnknownReason[];
}

export type Absent = { readonly value: 'FALSE' } | { readonly value: 'NOT_FOUND' } | { readonly value: 'UNKNOWN'; readonly reasons: readonly UnknownReason[] };

export interface HeadResult {
    readonly name: string;
    readonly arity: number;
    readonly recursive: boolean;
    readonly real: boolean;
    readonly population: 'EMPTY' | 'PRESENT';
    /**
     * Sorted by keys. On a head that rests on something cut (truncated itself, or reading a relation or rank that was
     * cut, truncated, or EXTRACTED with a unit not read or no coverage: its absence then names a TRUNCATED,
     * UNCOVERED_UNIT or NO_COVERAGE reason) these are a lower bound: each witness holds but may not be the least, and
     * each support reads "at least".
     */
    readonly tuples: readonly TrueTuple[];
    readonly unknown: readonly UnknownTuple[];
    readonly absent: Absent;
    readonly truncation: { readonly reason: TruncationReason } | null;
    /** Work units this head's evaluation spent (counted, never timed). */
    readonly work: number;
}

export interface InputReport {
    readonly name: string;
    readonly kind: 'RELATION' | 'RANK';
    readonly status: 'CLOSED' | 'EXTRACTED';
    readonly rows: number;
    readonly truncated: boolean;
    /** An extracted input's coverage: complete, incomplete (a unit refused, declined or cut) or none at all. */
    readonly coverage: 'COMPLETE' | 'INCOMPLETE' | 'NONE' | null;
    readonly uncoveredUnits: readonly string[];
}

export interface Evaluation {
    readonly version: number;
    readonly mode: 'JOB' | 'REQUEST';
    readonly caps: TlCaps;
    /** The program's own heads (no auxiliary head), sorted by name. */
    readonly heads: readonly HeadResult[];
    readonly inputs: readonly InputReport[];
    /**
     * Counted, never timed. `longestStretch`: the most work spent between two chances to give the event loop back (the
     * start and the end counted as such; engine only). `ranges`: order comparisons resolved by a range rather than a
     * product (engine only). `walks`: closure walks made, one per source a rule's pass walks and per mode its edges
     * differ in (a relation with no unknown edge is walked once for both; engine only).
     */
    readonly stats: { readonly work: number; readonly bytesPeak: number; readonly yields: number; readonly longestStretch: number; readonly ranges: number; readonly walks: number };
    readonly truncated: boolean;
}

export type Answer =
    | { readonly value: 'TRUE'; readonly keys: readonly string[]; readonly witness: Witness; readonly support: Support | null }
    | { readonly value: 'FALSE' }
    | { readonly value: 'NOT_FOUND' }
    | {
          readonly value: 'UNKNOWN';
          readonly reasons: readonly UnknownReason[];
          /** The unknown tuple's least binding, when the tuple (or, for `holds`, the least such tuple) is listed. */
          readonly keys: readonly string[] | null;
          readonly witness: Witness | null;
      }
    | { readonly value: 'EMPTY_POPULATION' };

// ---- The id-level results both evaluators produce.

export const ABSENT_FALSE = 0;
export const ABSENT_NOT_FOUND = 1;
export const ABSENT_UNKNOWN = 2;

export interface IdAbsence {
    readonly kind: 0 | 1 | 2;
    /** A reason set id (0 = none); set only for UNKNOWN. */
    readonly reasons: number;
}

export interface IdWitness {
    /** The compiled rule. */
    readonly rule: number;
    /** One id per rule variable, in variable order. */
    readonly vals: Int32Array;
    readonly round: number | null;
    /** Closure paths: compiled item index and the path's node ids. */
    readonly paths: readonly { readonly item: number; readonly nodes: readonly number[] }[];
}

export interface IdTuple {
    readonly ids: Int32Array;
    readonly undet: boolean;
    readonly reasons: number;
    readonly support: number;
    readonly witness: IdWitness;
}

export interface IdHeadResult {
    readonly rel: number;
    /** Sorted by ids. */
    readonly tuples: readonly IdTuple[];
    readonly absence: IdAbsence;
    readonly truncation: TruncationReason | null;
    readonly work: number;
}

export interface FormatContext {
    readonly compiled: CompiledProgram;
    readonly domainKeys: readonly (readonly string[])[];
    /** Per domain, whether any key of it was given (`Loaded.domainPopulated`): what a head's population reads. */
    readonly domainPopulated: readonly boolean[];
    readonly reasons: ReasonSets;
    readonly supportMax: number;
}

/** Whether every rule of a head has a variable over an empty domain (one no key of which was given). */
export function headPopulationEmpty(compiled: CompiledProgram, rel: number, populated: (d: number) => boolean): boolean {
    const rules = compiled.relations[rel].rules;
    if (rules.length === 0) return true;
    return rules.every((r) => compiled.rules[r].vars.some((v) => !populated(v.domain)));
}

export function formatReasons(ctx: FormatContext, set: number): UnknownReason[] {
    return ctx.reasons.list(set);
}

export function formatAbsence(ctx: FormatContext, absence: IdAbsence): Absent {
    if (absence.kind === ABSENT_FALSE) return { value: 'FALSE' };
    if (absence.kind === ABSENT_NOT_FOUND) return { value: 'NOT_FOUND' };
    return { value: 'UNKNOWN', reasons: formatReasons(ctx, absence.reasons) };
}

export function formatWitness(ctx: FormatContext, w: IdWitness): Witness {
    const rule = ctx.compiled.rules[w.rule];
    const binding = rule.vars.map((v, i): readonly [string, string] => [v.name, ctx.domainKeys[v.domain][w.vals[i]]]);
    const paths = w.paths.map((p) => {
        const item = rule.items[p.item];
        const domain = item.t === 'CLOSURE' ? ctx.compiled.relations[item.rel].domains[0] : 0;
        return { item: rule.itemSources[p.item], nodes: p.nodes.map((id) => ctx.domainKeys[domain][id]) };
    });
    return { rule: rule.source.rule, binding, round: w.round, paths };
}

/** A head's tuples one at a time (in id order), so formatting them can give the event loop back between tuples. */
export interface IdHeadSource {
    readonly rel: number;
    readonly n: number;
    tupleAt(i: number): IdTuple;
    readonly absence: IdAbsence;
    readonly truncation: TruncationReason | null;
    readonly work: number;
}

export function formatHead(ctx: FormatContext, head: IdHeadResult): HeadResult {
    const steps = formatHeadSteps(ctx, { ...head, n: head.tuples.length, tupleAt: (i) => head.tuples[i] }, () => false);
    for (;;) {
        const step = steps.next();
        if (step.done) return step.value;
    }
}

/**
 * The reasons that say rows exist the engine was never handed: a read cut by its cap (TRUNCATED), and an EXTRACTED
 * relation or rank whose dissection did not read every unit (UNCOVERED_UNIT) or states no coverage (NO_COVERAGE). The
 * other reasons (a negation over extracted or undecided data, an unranked item) are about bindings the engine HAS, so
 * they leave a count over the given rows whole.
 */
const ROWS_NOT_HANDED_IN: ReadonlySet<UnknownReasonCode> = new Set<UnknownReasonCode>(['TRUNCATED', 'UNCOVERED_UNIT', 'NO_COVERAGE']);

/**
 * Whether a head's tuples rest on something CUT: the head itself was truncated, or a relation or rank it reads (a NOT's
 * auxiliary head included, at any depth) was cut, truncated, or is EXTRACTED and not read in full. Each folds its reason
 * into the head's absence (an input's on loading, a head's when its stratum ends), so the absence says it. Its supports
 * are then lower bounds and its witnesses may not be the least: bindings through the rows never handed in were never
 * seen.
 */
export function readsCut(ctx: FormatContext, head: { readonly absence: IdAbsence; readonly truncation: TruncationReason | null }): boolean {
    if (head.truncation !== null) return true;
    return head.absence.kind === ABSENT_UNKNOWN && ctx.reasons.list(head.absence.reasons).some((r) => ROWS_NOT_HANDED_IN.has(r.code));
}

/**
 * The elements formatting one tuple writes: the tuple itself, its keys, its witness's binding and every node of its
 * witness's paths. Formatting is counted by them, so a tuple with long paths costs what it writes.
 */
export function formattedElements(t: IdTuple): number {
    let nodes = 0;
    for (const p of t.witness.paths) nodes += p.nodes.length;
    return 1 + t.ids.length + t.witness.vals.length + nodes;
}

/** A head formatted as yielding steps: `tick` is told the elements each tuple wrote and answers whether to yield now. */
export function* formatHeadSteps(ctx: FormatContext, head: IdHeadSource, tick: (elements: number) => boolean): Generator<void, HeadResult> {
    const rel = ctx.compiled.relations[head.rel];
    const keysOf = (ids: Int32Array) => Array.from(ids, (id, col) => ctx.domainKeys[rel.domains[col]][id]);
    const tuples: TrueTuple[] = [];
    const unknown: UnknownTuple[] = [];
    const cut = readsCut(ctx, head);
    for (let i = 0; i < head.n; i++) {
        const t = head.tupleAt(i);
        if (t.undet) unknown.push({ keys: keysOf(t.ids), witness: formatWitness(ctx, t.witness), reasons: formatReasons(ctx, t.reasons) });
        else {
            tuples.push({
                keys: keysOf(t.ids),
                witness: formatWitness(ctx, t.witness),
                // A count over something cut is a lower bound: the cut rows' bindings were never counted.
                support: rel.recursive ? null : { count: t.support, atLeast: t.support >= ctx.supportMax || cut },
            });
        }
        if (tick(formattedElements(t))) yield;
    }
    const population = headPopulationEmpty(ctx.compiled, head.rel, (d) => ctx.domainPopulated[d]) ? 'EMPTY' : 'PRESENT';
    return {
        name: rel.name,
        arity: rel.arity,
        recursive: rel.recursive,
        real: rel.real,
        population,
        tuples,
        unknown,
        absent: formatAbsence(ctx, head.absence),
        truncation: head.truncation === null ? null : { reason: head.truncation },
        work: head.work,
    };
}

function compareKeys(a: readonly string[], b: readonly string[]): number {
    for (let i = 0; i < a.length; i++) {
        const c = cmpString(a[i], b[i]);
        if (c !== 0) return c;
    }
    return 0;
}

function findTuple<T extends { readonly keys: readonly string[] }>(list: readonly T[], keys: readonly string[]): T | undefined {
    let lo = 0;
    let hi = list.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const c = compareKeys(list[mid].keys, keys);
        if (c === 0) return list[mid];
        if (c < 0) lo = mid + 1;
        else hi = mid - 1;
    }
    return undefined;
}

function headNamed(evaluation: Evaluation, head: string): HeadResult {
    const found = evaluation.heads.find((h) => h.name === head);
    if (!found) throw new RangeError(`tensor-logic: no head named "${head}"`);
    return found;
}

function absentAnswer(absent: Absent): Answer {
    return absent.value === 'UNKNOWN' ? { value: 'UNKNOWN', reasons: absent.reasons, keys: null, witness: null } : absent;
}

/** What one tuple of a head answers. */
export function answer(evaluation: Evaluation, head: string, keys: readonly string[]): Answer {
    const h = headNamed(evaluation, head);
    if (keys.length !== h.arity) throw new RangeError(`tensor-logic: "${head}" has ${h.arity} columns, not ${keys.length}`);
    if (h.population === 'EMPTY') return { value: 'EMPTY_POPULATION' };
    const t = findTuple(h.tuples, keys);
    if (t) return { value: 'TRUE', keys: t.keys, witness: t.witness, support: t.support };
    const u = findTuple(h.unknown, keys);
    if (u) return { value: 'UNKNOWN', reasons: u.reasons, keys: u.keys, witness: u.witness };
    return absentAnswer(h.absent);
}

/** Whether a head holds for any tuple: TRUE with its least tuple, else UNKNOWN with its least unknown tuple, else its absence. */
export function holds(evaluation: Evaluation, head: string): Answer {
    const h = headNamed(evaluation, head);
    if (h.population === 'EMPTY') return { value: 'EMPTY_POPULATION' };
    if (h.tuples.length > 0) return { value: 'TRUE', keys: h.tuples[0].keys, witness: h.tuples[0].witness, support: h.tuples[0].support };
    if (h.unknown.length > 0) return { value: 'UNKNOWN', reasons: h.unknown[0].reasons, keys: h.unknown[0].keys, witness: h.unknown[0].witness };
    return absentAnswer(h.absent);
}
