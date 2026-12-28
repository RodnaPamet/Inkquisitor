/**
 * The compiled program: what `compile` hands both evaluators (the production engine and `evaluateReference`).
 *
 * Relations, ranks and domains are numbered; a rule's variables are numbered in their VARIABLE ORDER (first
 * appearance in the body, items in order, each item's variables in its stated order), which is the order a witness
 * is compared in. Every NOT and NOT_BETWEEN has become an auxiliary head (named `not:<rule>:<item>`) in a lower
 * stratum and one negated atom (`NEG`). Strata are in evaluation order.
 */
import type { OrderName, Program, RelationStatus } from './schema';

export type CTerm = { readonly v: number } | { readonly c: string };

export type CItem =
    /**
     * A positive atom. `guard`: a copy, in a NOT's auxiliary rule, of the outer atom that binds a shared variable.
     * It holds for every binding the NOT is probed with, so it restricts the auxiliary head without deciding it, and
     * its relation's absence is not the auxiliary head's (`settleAbsence`).
     */
    | { readonly t: 'ATOM'; readonly rel: number; readonly args: readonly CTerm[]; readonly recursive: boolean; readonly guard?: true }
    | { readonly t: 'NEG'; readonly rel: number; readonly args: readonly CTerm[] }
    /** BEFORE: rank(a) < rank(b) in the rank relation `rank`; AFTER: rank(a) > rank(b). */
    | { readonly t: 'ORDER'; readonly after: boolean; readonly a: number; readonly b: number; readonly rank: number; readonly order: OrderName }
    | { readonly t: 'ID'; readonly same: boolean; readonly a: number; readonly b: number }
    /**
     * item inside frame. A point item reads `pointRank`; a frame item (`itemIsFrame`) reads its own span. Frames' spans
     * are `startRank` .. `endRank`, inclusive.
     */
    | {
          readonly t: 'INSIDE';
          readonly item: number;
          readonly frame: number;
          readonly itemIsFrame: boolean;
          readonly pointRank: number;
          readonly startRank: number;
          readonly endRank: number;
      }
    /** to reachable from from by one or more edges of `rel`; `guard` as for an atom. */
    | { readonly t: 'CLOSURE'; readonly rel: number; readonly from: number; readonly to: number; readonly guard?: true };

export interface CVar {
    readonly name: string;
    readonly domain: number;
}

export interface CRule {
    readonly index: number;
    readonly head: number;
    /** Variable index per head column. */
    readonly headArgs: readonly number[];
    readonly vars: readonly CVar[];
    readonly items: readonly CItem[];
    /** Each item's index in the source rule's body (an auxiliary rule's items all name their NOT). */
    readonly itemSources: readonly number[];
    /** The source rule (and, for an auxiliary rule, the NOT item it came from). */
    readonly source: { readonly rule: number; readonly item: number | null };
    /** α-acyclic over its positive atoms (GYO). */
    readonly acyclic: boolean;
    /** For an acyclic rule: its ATOM items in GYO removal order, each with its join-tree parent. */
    readonly joinTree: readonly { readonly item: number; readonly parent: number }[];
    /** Has an ATOM over a head of its own recursive stratum. */
    readonly recursive: boolean;
}

export interface CRelation {
    readonly id: number;
    readonly name: string;
    readonly derived: boolean;
    readonly arity: number;
    readonly domains: readonly number[];
    /** An input's declaration; null for a derived head. */
    readonly status: RelationStatus | null;
    readonly aux: boolean;
    readonly real: boolean;
    readonly stratum: number;
    readonly recursive: boolean;
    readonly rules: readonly number[];
}

export interface CRank {
    readonly id: number;
    readonly name: string;
    readonly domain: number;
    readonly status: RelationStatus;
}

export interface CStratum {
    readonly heads: readonly number[];
    readonly rules: readonly number[];
    readonly recursive: boolean;
}

export interface CompiledProgram {
    readonly source: Program;
    readonly relations: readonly CRelation[];
    readonly ranks: readonly CRank[];
    readonly domains: readonly string[];
    readonly rules: readonly CRule[];
    readonly strata: readonly CStratum[];
    /** Derived heads the program's own rules name (no auxiliary head), in name order. */
    readonly userHeads: readonly number[];
}

/** Every variable an item reads, in its stated order. */
export function itemVars(item: CItem): number[] {
    switch (item.t) {
        case 'ATOM':
        case 'NEG': {
            const out: number[] = [];
            for (const a of item.args) if ('v' in a && !out.includes(a.v)) out.push(a.v);
            return out;
        }
        case 'ORDER':
        case 'ID':
            return item.a === item.b ? [item.a] : [item.a, item.b];
        case 'INSIDE':
            return item.item === item.frame ? [item.item] : [item.item, item.frame];
        case 'CLOSURE':
            return item.from === item.to ? [item.from] : [item.from, item.to];
    }
}

/** Positive items bind their variables: an atom all of its own; a closure its target, once its source is bound. */
export function isPositive(item: CItem): item is Extract<CItem, { t: 'ATOM' | 'CLOSURE' }> {
    return item.t === 'ATOM' || item.t === 'CLOSURE';
}

/** A NOT's guard (a copy of an outer item): it restricts its auxiliary head and never decides its absence. */
export function isGuard(item: CItem): boolean {
    return (item.t === 'ATOM' || item.t === 'CLOSURE') && item.guard === true;
}
