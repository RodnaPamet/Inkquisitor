/**
 * ONBOARDING VOCABULARY (Phase 7.2, decision D44). Client-safe: no server imports.
 *
 * The welcome page asks for a concept in one box, a genre and an audience, and goes straight into a premise session
 * of `PREMISE_SESSION_QUESTIONS` questions with recommended answers. Nothing here is a second engine: the book is a
 * book, the concept is the summary of the book's PREMISE entry (the bible's own versioned create), and the session is
 * an ordinary ELEMENT interview started through the ordinary setup query (`premiseSessionQuery`).
 */
import { CODE_SETUP_DEFAULTS, interviewSetupQuery, type InterviewSetup } from '@/lib/interview/setup';

/** The concept box holds what an element's summary holds (`ELEMENT_SUMMARY_MAX`). A longer document is a concept note, imported on the book's board. */
export const ONBOARDING_CONCEPT_MAX = 5_000;
/** A book's title when the author gives none. */
export const ONBOARDING_DEFAULT_TITLE = 'Untitled book';
/** The name of the premise entry the concept becomes. */
export const PREMISE_ELEMENT_NAME = 'Premise';
/** The first session's length: five questions. */
export const PREMISE_SESSION_QUESTIONS = 5;

/**
 * The sample book and the plan (owner decision 2026-12-10, D44): it is EXEMPT from the plan's book limit. It never
 * counts and takes no writable place. It is READ-ONLY for everyone (the review, same day): read, searched, exported
 * and deleted whole, never written.
 * One live sample book a workspace.
 */
export const SAMPLE_BOOK_COUNTS_AGAINST_PLAN = false;

/** The guided tour's steps, in order (the migration's CHECK names the same). */
export const TOUR_STEPS = ['BIBLE', 'CANVAS', 'GRILL_NEXT'] as const;
export type TourStep = (typeof TOUR_STEPS)[number];

export function isTourStep(value: unknown): value is TourStep {
    return typeof value === 'string' && (TOUR_STEPS as readonly string[]).includes(value);
}

/**
 * The genres and audiences the welcome page offers. `value` is what the book stores (free text the readiness
 * checklist's word ranges already recognise); the labels are the catalogue's (`onboarding.genres`, `.audiences`).
 * `null` is "not sure yet": the book's field stays empty and its page offers it later.
 */
export const GENRE_CHOICES = [
    { key: 'literary', value: 'Literary fiction' },
    { key: 'general', value: 'General fiction' },
    { key: 'romance', value: 'Romance' },
    { key: 'crime', value: 'Crime' },
    { key: 'science_fiction', value: 'Science fiction' },
    { key: 'fantasy', value: 'Fantasy' },
    { key: 'horror', value: 'Horror' },
    { key: 'historical', value: 'Historical fiction' },
    { key: 'other', value: null },
] as const;
export type GenreChoiceKey = (typeof GENRE_CHOICES)[number]['key'];
export const GENRE_CHOICE_KEYS = GENRE_CHOICES.map((g) => g.key) as [GenreChoiceKey, ...GenreChoiceKey[]];

export const AUDIENCE_CHOICES = [
    { key: 'adult', value: 'Adult' },
    { key: 'young_adult', value: 'Young adult' },
    { key: 'middle_grade', value: 'Middle grade' },
    { key: 'unsure', value: null },
] as const;
export type AudienceChoiceKey = (typeof AUDIENCE_CHOICES)[number]['key'];
export const AUDIENCE_CHOICE_KEYS = AUDIENCE_CHOICES.map((a) => a.key) as [AudienceChoiceKey, ...AudienceChoiceKey[]];

export function genreValue(key: GenreChoiceKey): string | null {
    return GENRE_CHOICES.find((g) => g.key === key)?.value ?? null;
}

export function audienceValue(key: AudienceChoiceKey): string | null {
    return AUDIENCE_CHOICES.find((a) => a.key === key)?.value ?? null;
}

/** The premise session's setup: the code's defaults, five questions, recommended answers offered, choices preferred. */
export const PREMISE_SESSION_SETUP: Readonly<InterviewSetup> = Object.freeze({
    ...CODE_SETUP_DEFAULTS,
    offerRecommended: true,
    // A choice's recommendation is one of its options; an open question's restates what the author wrote, which for a new
    // premise is its concept, the element's summary (issue #102: the ELEMENT session shows it, and validation grounds in it).
    preferChoice: true,
    length: { mode: 'QUESTIONS' as const, questions: PREMISE_SESSION_QUESTIONS },
});

/** The setup query the new-interview page starts the premise session from. */
export function premiseSessionQuery(premiseElementId: string): string {
    return interviewSetupQuery({ scope: 'ELEMENT', elementId: premiseElementId }, { ...PREMISE_SESSION_SETUP, personaKeys: [], generatorsOff: [] });
}

export const ONBOARDING_REFUSALS = ['CONCEPT_EMPTY', 'CONCEPT_TOO_LONG', 'ALREADY_STARTED', 'SAMPLE_BOOK_EXISTS', 'SAMPLE_BOOK_FAILED'] as const;
export type OnboardingRefusal = (typeof ONBOARDING_REFUSALS)[number];
