/**
 * READINESS (Phase 6.1, D38): the words, bounds and wire types of the readiness model. Client-safe: no imports beyond
 * other client-safe modules, so the Readiness page reads the same lists the server computes with.
 *
 * Readiness is a set of CHECKLISTS, one per stage — Concept, Outline, Draft, Revision — and a final Submission
 * checklist per publishing path (traditional submission, self-publishing). Every item is COMPUTED from the book's rows
 * on each read (`src/lib/readiness/checklist.ts` over the read model `getBookReadiness` builds); nothing is
 * self-declared and nothing is stored, so no item can outlive the change that settles it (roadmap 6.H item 4).
 *
 * An item is DONE, MISSING (with counts and what is missing, each entry linked to where it is closed) or NOT_ASSESSED
 * (rule 6: an item over zero things — no scenes, no threads, no facts — says so and why, never "done"). There is NO
 * single score: no percentage of the whole book is computed anywhere.
 */
import type { MaterialKind } from '@/lib/materials/vocabulary';

export const READINESS_STAGES = ['CONCEPT', 'OUTLINE', 'DRAFT', 'REVISION', 'SUBMISSION'] as const;
export type ReadinessStage = (typeof READINESS_STAGES)[number];

/** The stages before the final checklist (every path has the same ones). */
export const WORKING_STAGES = ['CONCEPT', 'OUTLINE', 'DRAFT', 'REVISION'] as const satisfies readonly ReadinessStage[];
export type WorkingStage = (typeof WORKING_STAGES)[number];

/** The book's publishing path (the `PublishingPath` enum; NULL is not chosen and shows both final checklists). */
export const PUBLISHING_PATHS = ['TRADITIONAL', 'SELF_PUBLISHING'] as const;
export type PublishingPath = (typeof PUBLISHING_PATHS)[number];

export function isPublishingPath(value: unknown): value is PublishingPath {
    return typeof value === 'string' && (PUBLISHING_PATHS as readonly string[]).includes(value);
}

export const ITEM_STATUSES = ['DONE', 'MISSING', 'NOT_ASSESSED'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

/** Every item, by id (the checklist's order within a stage). A new item is added here, to the checklist and to the catalogue. */
export const READINESS_ITEM_IDS = [
    'concept.logline',
    'concept.genre_audience',
    'concept.premise',
    'outline.core_fields',
    'outline.beats_placed',
    'outline.contradictions',
    'draft.scenes_pov_outcome',
    'draft.word_count',
    'revision.draft_mismatches',
    'revision.threads',
    'revision.prose_checks',
    'revision.stale_entries',
    'submission.word_count',
    'submission.logline',
    'submission.no_empty_scenes',
    // Phase 6.H-a (#91): the 6.3 materials each path submits with, one item a material.
    'submission.synopsis',
    'submission.query_letter',
    'submission.comparable_titles',
    'submission.blurb',
    'submission.store_description',
    'submission.keywords',
    'submission.author_bio',
] as const;
export type ReadinessItemId = (typeof READINESS_ITEM_IDS)[number];

/** Why an item is not assessed (each is worded on the page: `readiness.notAssessed.<reason>`). */
export const NOT_ASSESSED_REASONS = [
    /** No PREMISE entry: there are no core fields of a premise to fill yet. */
    'NO_PREMISE',
    /** No character, setting or plot beat entry. */
    'NO_OUTLINE_ELEMENTS',
    /** No plot beat. */
    'NO_BEATS',
    /** No live bible fact: nothing has been checked for contradictions. */
    'NO_FACTS',
    /** No live scene. */
    'NO_SCENES',
    /** The manuscript holds no words. */
    'NO_WORDS',
    /** The book has no genre set. */
    'NO_GENRE',
    /** The genre names nothing in the word-range file. */
    'GENRE_UNMAPPED',
    /** The genre names more than one genre of the word-range file (a blend). */
    'GENRE_AMBIGUOUS',
    /** The book has no audience set, and the genre does not name one. */
    'NO_AUDIENCE',
    /** The audience names nothing in the word-range file. */
    'AUDIENCE_UNMAPPED',
    /** The word-range file holds no range for the book's audience and genre. */
    'NO_RANGE',
    /** No scene with words has been read by the nightly draft reading yet. */
    'DRAFT_NOT_READ',
    /** No mismatch is open, but scenes are still waiting to be read (or were passed over): the reading is not complete. */
    'DRAFT_READING_INCOMPLETE',
    /** No promise or clue is recorded. */
    'NO_THREADS',
    /** Nothing in the bible came from interview answers, so nothing can be made stale by a change. */
    'NOTHING_FROM_ANSWERS',
    /** Every scene checked so far is clean, but some scenes' texts could not be compared in one read (the bound). */
    'PROSE_COMPARE_CUT',
    /** No material (6.3) has a version yet, for this book or the workspace's author bio: nothing to check (6.H-a, #91). */
    'NO_MATERIALS',
    /** The author bio is the workspace's, and this reader (a collaborator) may not read it: nothing it can be told (A-75). */
    'BIO_NOT_SHARED',
] as const;
export type NotAssessedReason = (typeof NOT_ASSESSED_REASONS)[number];

/** Entries of what is missing an item lists at most (the rest are counted, the cut named). */
export const READINESS_MISSING_SHOWN_MAX = 10;
/**
 * The stored bytes of scene text one read decrypts at most to tell whether a scene's prose check still stands (a scene
 * saved since its check, a details-only save, is compared by its text's keyed hash). Past it the rest are not compared,
 * and the cut is named. A 150,000-word manuscript is well inside it.
 */
export const READINESS_PROSE_TEXT_BYTES_MAX = 16 * 1024 * 1024;

/**
 * The 6.3 materials a final checklist holds (6.H-a, #91), and the paths each belongs to. The logline item reads the
 * book's own logline (6.1); the drafted LOGLINE material and SERIES_POTENTIAL are optional and in neither list.
 */
export const SUBMISSION_MATERIALS = {
    SYNOPSIS: ['TRADITIONAL'],
    QUERY_LETTER: ['TRADITIONAL'],
    COMPARABLE_TITLES: ['TRADITIONAL'],
    BLURB: ['SELF_PUBLISHING'],
    STORE_DESCRIPTION: ['SELF_PUBLISHING'],
    KEYWORDS: ['SELF_PUBLISHING'],
    AUTHOR_BIO: ['TRADITIONAL', 'SELF_PUBLISHING'],
} as const satisfies Partial<Record<MaterialKind, readonly PublishingPath[]>>;
export type SubmissionMaterialKind = keyof typeof SUBMISSION_MATERIALS;
export const SUBMISSION_MATERIAL_KINDS = Object.keys(SUBMISSION_MATERIALS) as SubmissionMaterialKind[];

/**
 * A material's newest version as the checklist reads it: none drafted, CURRENT, or OUTDATED (an answer it cites was
 * answered again or cleared, or a fact it cites was invalidated, since it was drafted).
 */
export const MATERIAL_CURRENCIES = ['NONE', 'OUTDATED', 'CURRENT'] as const;
export type MaterialCurrency = (typeof MATERIAL_CURRENCIES)[number];

/** Where the place that closes an item, or one entry of it, is. Mapped to a URL through `APP_ROUTES` (`links.ts`). */
export type ReadinessLink =
    | { to: 'bookDetails' }
    | { to: 'book' }
    | { to: 'element'; elementId: string }
    | { to: 'plotMap' }
    | { to: 'manuscript' }
    | { to: 'scene'; sceneId: string }
    | { to: 'sceneCard'; sceneId: string }
    | { to: 'continuity'; section: 'contradictions' | 'draft' | 'threads' | 'stale' }
    | { to: 'material'; material: SubmissionMaterialKind };

/** One thing an item finds missing. `name` is the entry's own (an element's name, a scene's or thread's title), or null. */
export type MissingEntry =
    | { kind: 'BOOK_FIELD'; key: 'logline' | 'genre' | 'audience'; link: ReadinessLink }
    | { kind: 'ELEMENT'; id: string; elementKind: string; name: string; missingFields: number; link: ReadinessLink }
    | { kind: 'BEAT'; id: string; name: string; link: ReadinessLink }
    | {
          kind: 'SCENE';
          id: string;
          /** 1-based place in manuscript order among the live scenes. */
          position: number;
          title: string | null;
          /**
           * What the scene lacks: POV, OUTCOME, TEXT (no words), NOT_CHECKED (prose check not current), NOTES (notes
           * left), MORE_NOTES (the check was cut and the rest of the scene is checked once these notes are handled, #83).
           */
          lacks: Array<'POV' | 'OUTCOME' | 'TEXT' | 'NOT_CHECKED' | 'NOTES' | 'MORE_NOTES'>;
          /** Prose notes still standing (NOTES), else 0. */
          notes: number;
          link: ReadinessLink;
      }
    | { kind: 'THREAD'; id: string; threadKind: 'PROMISE' | 'CLUE'; title: string | null; state: string; link: ReadinessLink }
    | { kind: 'STALE'; id: string; elementId: string; elementName: string | null; upstreamName: string | null; link: ReadinessLink }
    | { kind: 'MATERIAL'; material: SubmissionMaterialKind; state: 'NONE' | 'OUTDATED'; link: ReadinessLink };

export interface WordRangeView {
    key: string;
    label: string;
    minWords: number;
    maxWords: number;
    /** False until the owner reviews the range (its `reviewedAt` set): an unreviewed range still assesses, labelled. */
    reviewed: boolean;
}

export type ItemMeasure =
    /** `done` of `total` (total > 0 whenever an item is assessed). */
    | { kind: 'ratio'; done: number; total: number }
    /** How many are open (an item done when none is). */
    | { kind: 'open'; open: number }
    /** The manuscript's words against a genre's usual range. */
    | { kind: 'words'; words: number; range: WordRangeView; position: 'BELOW' | 'WITHIN' | 'ABOVE' }
    /** A material's newest version (6.H-a, #91): its number (0: none) and whether it is current. */
    | { kind: 'material'; state: MaterialCurrency; versionNumber: number };

export interface ReadinessItemResult {
    id: ReadinessItemId;
    stage: ReadinessStage;
    status: ItemStatus;
    /** What was measured (null when not assessed). */
    measure: ItemMeasure | null;
    /** Why it is not assessed (null otherwise). */
    reason: NotAssessedReason | null;
    /** What is missing: the first `READINESS_MISSING_SHOWN_MAX`, the exact total, and whether the list was cut. */
    missing: { entries: MissingEntry[]; total: number; cut: boolean };
    /** Where the item as a whole is closed. */
    link: ReadinessLink;
    /** The read the item rests on was cut somewhere (a bound), and so it says so. */
    readCut: boolean;
}

export interface StageCounts {
    done: number;
    missing: number;
    notAssessed: number;
}

export interface StageReadiness {
    stage: ReadinessStage;
    items: ReadinessItemResult[];
    counts: StageCounts;
}

export interface SubmissionChecklist {
    path: PublishingPath;
    items: ReadinessItemResult[];
    counts: StageCounts;
}

/** The whole readiness of a book (the page's and the API's answer). Computed on read; never stored. */
export interface BookReadinessView {
    bookId: string;
    path: PublishingPath | null;
    /** Concept, Outline, Draft, Revision. */
    stages: StageReadiness[];
    /** The chosen path's final checklist, or both side by side while no path is chosen. */
    submission: SubmissionChecklist[];
    /**
     * The book's details the Concept items read (for the details form on the page), and the pen name every export
     * prints (6.2, owner decision 2026-12-04; null prints the workspace OWNER's account name).
     */
    /** `version` is the book details' version (6.H-a, #82): the details form sends it as `baseVersion`. */
    details: { logline: string | null; genre: string | null; audience: string | null; penName: string | null; version: number };
}

/** Counts of a list of results: how many are done, missing, not assessed. Never a percentage. */
export function countsOf(items: readonly ReadinessItemResult[]): StageCounts {
    return {
        done: items.filter((i) => i.status === 'DONE').length,
        missing: items.filter((i) => i.status === 'MISSING').length,
        notAssessed: items.filter((i) => i.status === 'NOT_ASSESSED').length,
    };
}
