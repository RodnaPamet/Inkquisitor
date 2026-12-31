/**
 * What the catalogue review page is handed (Phase 8.2; D54, D111). Client-safe: types and constants, no Node module.
 * Every text here is the catalogue's own (a public-domain translation) or the reading's (a model's gloss, our codes):
 * none is an author's.
 */
import type { CatalogueReviewWork, CatalogueVerdict, CandidateRefusal } from './review';

export type { CatalogueReviewWork, CatalogueVerdict, CandidateRefusal };

/** How a work's reading stands for the review. */
export type ReviewWorkState = { readonly state: 'NO_READING' } | { readonly state: 'REFUSED'; readonly reason: CandidateRefusal } | { readonly state: 'READY'; readonly candidate: string; readonly generatorId: string };

export interface ReviewUnitView {
    readonly unit: string;
    readonly occurrences: number;
    readonly reviewed: number;
}

export interface ReviewWorkView {
    readonly work: CatalogueReviewWork;
    readonly reading: ReviewWorkState;
    readonly units: readonly ReviewUnitView[];
    readonly occurrences: number;
    readonly reviewed: number;
    /** Verdicts stored for content the reading no longer holds: never exported, never shown. */
    readonly staleVerdicts: number;
}

export interface ReviewSlotView {
    readonly slot: string;
    readonly entityKey: string;
    readonly entityName: string;
}

export interface ReviewVerdictView {
    readonly verdict: CatalogueVerdict;
    readonly move: string | null;
    readonly slots: readonly ReviewSlotView[] | null;
    readonly gloss: string | null;
}

export interface ReviewOccurrenceView {
    readonly key: string;
    readonly contentHash: string;
    readonly move: string;
    readonly moveLabel: string;
    readonly slots: readonly ReviewSlotView[];
    readonly gloss: string;
    /** The passage around the quote, as bounded plain text, and the quote. */
    readonly before: string;
    readonly quote: string;
    readonly after: string;
    readonly citation: string;
    readonly flags: readonly string[];
    readonly verdict: ReviewVerdictView | null;
}

export interface ReviewEntityView {
    readonly key: string;
    readonly kind: string;
    readonly name: string;
}

export interface ReviewMoveView {
    readonly code: string;
    readonly label: string;
    readonly slots: readonly { readonly key: string; readonly required: boolean }[];
}

export interface CatalogueReviewView {
    readonly works: readonly ReviewWorkView[];
    /** The unit shown, of the work asked for (or the first with a reading), with its occurrences; null when none. */
    readonly shown: {
        readonly work: CatalogueReviewWork;
        readonly unit: string;
        readonly translator: string;
        readonly occurrences: readonly ReviewOccurrenceView[];
        /** What a correction may name: the reading's entities and the vocabulary's moves. */
        readonly entities: readonly ReviewEntityView[];
        readonly moves: readonly ReviewMoveView[];
    } | null;
}

/** Characters of the passage shown each side of a quote. */
export const REVIEW_CONTEXT_CHARS = 400;
