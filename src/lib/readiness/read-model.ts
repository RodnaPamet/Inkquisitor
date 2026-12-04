/**
 * THE READINESS READ MODEL (Phase 6.1, D38): everything the checklist's items are computed from, read in one bounded
 * pass by `getBookReadiness` (`src/app-layer/usecases/readiness.ts`) — counts and ids by aggregate, and author text
 * (a scene's or a thread's title) decrypted only for the few entries a list shows. Plain data: the pure checklist
 * (`checklist.ts`) reads it and nothing else, so every item is unit-tested without a database.
 */
import type { PublishingPath } from './vocabulary';

/** Required (core) fields of a group of elements: filled of total, and the first elements that miss any. */
export interface CoreFieldsRead {
    elements: number;
    requiredTotal: number;
    requiredFilled: number;
    /** Elements that miss at least one required field (counted exactly). */
    incompleteElements: number;
    /** The first of them (kind order, then name), at most the shown bound. */
    incomplete: Array<{ id: string; kind: string; name: string; missingFields: number }>;
}

export interface SceneRead {
    id: string;
    /** 1-based place in manuscript order among the live scenes. */
    position: number;
    title: string | null;
    hasPov: boolean;
    hasOutcome: boolean;
    words: number;
    /** The prose check stands at the scene's current text and configuration (5.2's CHECKED). */
    proseChecked: boolean;
    /** Not known whether the check stands: its text could not be compared within the read's bound. */
    proseUncompared: boolean;
    /** Prose notes left standing on a current check: not dismissed, their rule shown for the book. */
    proseNotes: number;
}

export interface ReadinessReadModel {
    book: {
        id: string;
        hasLogline: boolean;
        genre: string | null;
        audience: string | null;
        path: PublishingPath | null;
    };
    premise: CoreFieldsRead;
    outline: CoreFieldsRead;
    beats: { total: number; unplaced: number; firstUnplaced: Array<{ id: string; name: string }> };
    facts: { live: number; contradictionsOpen: number };
    /** Live scenes in manuscript order. Titles are decrypted only for the scenes an item lists (else null). */
    scenes: SceneRead[];
    /** The manuscript's live words (summed in the database). */
    words: number;
    draftReading: { scenesWithText: number; read: number; waiting: number; passedOver: number; openMismatches: number };
    threads: {
        /** Promises and clues. */
        total: number;
        handled: number;
        unhandled: number;
        firstUnhandled: Array<{ id: string; kind: 'PROMISE' | 'CLUE'; title: string | null; state: string }>;
    };
    stale: {
        /** Elements whose versions name interview answers (what a change can make stale). */
        population: number;
        standing: number;
        firstStanding: Array<{ id: string; elementId: string; elementName: string | null; upstreamName: string | null }>;
    };
    /** Some prose read was cut (the text bound): its scenes are `proseUncompared`. */
    proseCompareCut: boolean;
}
