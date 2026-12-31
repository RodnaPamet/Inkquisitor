/**
 * What the patterns page is handed (Phase 8.2; hazard 12): the mounted catalogue, read from its record, as plain data.
 * Client-safe: types and two constants only. Our wording (labels, definitions, a step's and a role's label, a gloss)
 * and the translator's (the quoted passage) travel in separate fields, so the page keeps them visibly apart.
 */

/** Witnesses shown for a pattern in one work (the record keeps them all; the page lists a few). */
export const PAGE_WITNESSES_MAX = 5;

/** Characters of the passage shown on each side of a quote, cut at whitespace. */
export const PASSAGE_CONTEXT_CHARS = 300;

export type PatternsWork = 'commedia' | 'odyssey';

export interface PatternsWorkView {
    readonly work: PatternsWork;
    /** The translator the page names beside each of the work's passages. */
    readonly translator: 'Longfellow' | 'Butler';
    readonly units: number;
    readonly covered: number;
    /** Some unit is not covered: an absence reads "not found in the parts reviewed so far", never "not found". */
    readonly partial: boolean;
}

export type PatternsConstraintView =
    | { readonly kind: 'BEFORE' | 'AFTER'; readonly a: string; readonly b: string; readonly order: 'TELLING' | 'STORY' }
    | { readonly kind: 'DISTINCT' | 'SAME'; readonly a: string; readonly b: string }
    | { readonly kind: 'INSIDE'; readonly item: string; readonly frame: string };

export interface PatternsPassageView {
    /** The step's label, in our words. */
    readonly step: string;
    /** The translator's numbering (D53): `Inf. 5.4–15`, `Butler XI ¶8`. */
    readonly citation: string;
    /** The translator's words around the quote, and the quote itself: bounded plain text. */
    readonly before: string;
    readonly quote: string;
    readonly after: string;
    /** The reviewed gloss, in our words, or null when the review dropped it. */
    readonly gloss: string | null;
}

export interface PatternsWitnessView {
    readonly passages: readonly PatternsPassageView[];
}

export interface PatternsPatternWorkView {
    readonly work: PatternsWork;
    readonly witnessCount: number;
    /** More witnesses than the record keeps, or the evaluation was cut: the count is "at least". */
    readonly cut: boolean;
    /**
     * How an absence reads here (D112, coverage per unit): NOT_FOUND over a work whose every unit is covered;
     * NOT_FOUND_IN_REVIEWED when it is not found in the covered units and others are still to review; UNKNOWN when no
     * unit is covered or the reading of it was cut.
     */
    readonly absent: 'NOT_FOUND' | 'NOT_FOUND_IN_REVIEWED' | 'UNKNOWN' | null;
    readonly witnesses: readonly PatternsWitnessView[];
}

export interface PatternsPatternView {
    readonly name: string;
    readonly label: string;
    readonly definition: string;
    readonly roles: readonly { readonly key: string; readonly label: string }[];
    readonly steps: readonly { readonly key: string; readonly label: string }[];
    readonly frames: readonly { readonly key: string; readonly label: string }[];
    readonly constraints: readonly PatternsConstraintView[];
    readonly shared: boolean;
    readonly works: readonly PatternsPatternWorkView[];
}

export type PatternsPageView =
    | { readonly state: 'NOT_PRESENT' }
    | { readonly state: 'MOUNTED'; readonly works: readonly PatternsWorkView[]; readonly patterns: readonly PatternsPatternView[]; readonly shared: readonly string[] };
