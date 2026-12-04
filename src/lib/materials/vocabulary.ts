/**
 * SUBMISSION AND LAUNCH MATERIALS (Phase 6.3, D40): the closed vocabulary.
 * Client-safe: no server import, so the Materials page and the settings page
 * read the same kinds, questions, bounds and codes the usecases enforce.
 *
 * A material is drafted the Inkquisitor way: a short interview (the questions
 * below, original wording, code-defined), then ONE model call that assembles a
 * draft ONLY from that material's answers and the book's bible facts, each
 * sentence citing its sources; code refuses every sentence that is not
 * grounded (`validate.ts`). The draft is the author's to edit. It is not
 * manuscript prose (D3) and reaches no scene, chapter or bible field.
 */

/** The book materials, in the page's order. AUTHOR_BIO is the workspace's (stored once, reused across books). */
export const BOOK_MATERIAL_KINDS = ['LOGLINE', 'SYNOPSIS', 'QUERY_LETTER', 'BLURB', 'COMPARABLE_TITLES', 'SERIES_POTENTIAL', 'STORE_DESCRIPTION', 'KEYWORDS'] as const;
export type BookMaterialKind = (typeof BOOK_MATERIAL_KINDS)[number];
export const MATERIAL_KINDS = [...BOOK_MATERIAL_KINDS, 'AUTHOR_BIO'] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number];

export function isBookMaterialKind(value: string): value is BookMaterialKind {
    return (BOOK_MATERIAL_KINDS as readonly string[]).includes(value);
}

/** The kinds as they appear in a URL (`/materials/query-letter`). */
export function materialSlug(kind: MaterialKind): string {
    return kind.toLowerCase().replace(/_/g, '-');
}
/** The kind a URL's slug names, exactly as `materialSlug` spells it (one spelling a kind), or null. */
export function kindOfSlug(slug: string): MaterialKind | null {
    return MATERIAL_KINDS.find((kind) => materialSlug(kind) === slug) ?? null;
}

/** The model tier each material's call runs on (D40: the synopsis is deep, every other balanced). */
export const MATERIAL_TIERS: Readonly<Record<MaterialKind, 'balanced' | 'deep'>> = {
    LOGLINE: 'balanced',
    SYNOPSIS: 'deep',
    QUERY_LETTER: 'balanced',
    BLURB: 'balanced',
    COMPARABLE_TITLES: 'balanced',
    SERIES_POTENTIAL: 'balanced',
    STORE_DESCRIPTION: 'balanced',
    KEYWORDS: 'balanced',
    AUTHOR_BIO: 'balanced',
};

/** A book field a question's answer may already be (rule 5: never ask what the bible already answers). */
export type BookAnswerField = 'logline' | 'genre' | 'audience';

export interface MaterialQuestion {
    key: string;
    /** The question, original wording. */
    text: string;
    /** A required question must be answered (or be answered by the book) before a draft can be made. */
    required: boolean;
    /** The answer is one item a line (comparable titles, keywords, categories, links). */
    lines?: boolean;
    /** Not asked while the book holds this field; the field is the source instead (rule 5). */
    answeredByBook?: BookAnswerField;
}

/**
 * THE INTERVIEWS. Original questions written for Inkquisitor; no published framework's terms
 * (`tests/unit/materials/questions.test.ts` bans them). Keys are stable: an answer is filed under one.
 */
export const MATERIAL_QUESTIONS: Readonly<Record<MaterialKind, readonly MaterialQuestion[]>> = {
    LOGLINE: [
        { key: 'core', text: 'In a sentence or two: who is the story about, what do they want, and what stands in their way?', required: true, answeredByBook: 'logline' },
        { key: 'stakes', text: 'What does the main character lose if they fail?', required: false },
    ],
    SYNOPSIS: [
        { key: 'opening', text: 'How does the story begin, and whose story is it?', required: true },
        { key: 'middle', text: 'What are the main turns in the middle, in the order they happen?', required: true },
        { key: 'climax', text: 'How does everything come to a head?', required: true },
        { key: 'ending', text: 'How does it end? A synopsis gives the ending away, so say it plainly.', required: true },
        { key: 'change', text: 'How is the main character different at the end?', required: false },
    ],
    QUERY_LETTER: [
        { key: 'hook', text: 'What situation does the main character start in, and what choice are they forced to make?', required: true },
        { key: 'stakes', text: 'What happens if they choose wrong?', required: true },
        { key: 'readers', text: 'Who is the book for, and why will they want it?', required: false, answeredByBook: 'audience' },
        { key: 'about_you', text: 'Is there anything about you that matters for this particular book?', required: false },
    ],
    BLURB: [
        { key: 'hook', text: 'What should the first line on the back of the book make a reader feel or wonder?', required: true },
        { key: 'tension', text: 'What is the trouble, without giving the ending away?', required: true },
        { key: 'tone', text: 'What mood should a reader expect?', required: false },
    ],
    COMPARABLE_TITLES: [
        { key: 'titles', text: 'Name two or three published books yours sits beside, one a line, with their authors.', required: true, lines: true },
        { key: 'why', text: 'For each, what does your book share with it, and how is yours different?', required: true },
    ],
    SERIES_POTENTIAL: [
        { key: 'standalone', text: 'Does this book stand on its own, or is it one of several?', required: true },
        { key: 'later', text: 'What could later books be about, if there are any?', required: false },
        { key: 'carried', text: 'What carries over from one book to the next: people, places, questions?', required: false },
    ],
    STORE_DESCRIPTION: [
        { key: 'hook', text: 'What should a browsing reader learn about the book in its first line?', required: true },
        { key: 'story', text: 'What happens, up to the point where the trouble starts?', required: true },
        { key: 'readers', text: 'Who will enjoy it?', required: false, answeredByBook: 'audience' },
    ],
    KEYWORDS: [
        { key: 'search', text: 'What words or short phrases might a reader type to find a book like yours? One a line.', required: true, lines: true },
        { key: 'categories', text: 'Which store categories would you file the book under? Type each one as the store names it, one a line.', required: false, lines: true },
    ],
    AUTHOR_BIO: [
        { key: 'credentials', text: 'What do you do, or have done, that a reader might like to know?', required: true },
        { key: 'location', text: 'Where do you live or write from, if you want to say?', required: false },
        { key: 'other_books', text: 'Have you published other books or stories? Name them, one a line.', required: false, lines: true },
        { key: 'links', text: 'Where can readers find you online? One address a line.', required: false, lines: true },
    ],
};

/** The question a key names in a kind, or undefined. */
export function questionOf(kind: MaterialKind, key: string): MaterialQuestion | undefined {
    return MATERIAL_QUESTIONS[kind].find((q) => q.key === key);
}

// ─── Bounds ────────────────────────────────────────────────────────

/** An answer's bound in characters. */
export const MATERIAL_ANSWER_MAX_CHARS = 4_000;
/** Revisions of one answer: an answer is append-only, and a re-answer is the next revision. */
export const MATERIAL_ANSWER_REVISIONS_MAX = 200;
/** A draft sentence's bound in characters (one sentence or one keyword). */
export const MATERIAL_ITEM_MAX_CHARS = 600;
/** The bible facts one call may be shown (a page of the book's confirmed, standing facts). */
export const MATERIAL_FACTS_MAX = 60;
/** This book's bible element names the comps check reads (owner decision, 2026-12-04); a book past it reads the first, by name. */
export const MATERIAL_BIBLE_NAMES_MAX = 2_000;
/** Versions of one material (append-only): past this a draft or an edit is refused. */
export const MATERIAL_VERSIONS_MAX = 500;
/** Versions listed a page. */
export const MATERIAL_VERSIONS_PAGE = 50;
/** Per-agent query letter versions a book. */
export const QUERY_VARIANTS_MAX = 50;
export const QUERY_AGENT_NAME_MAX_CHARS = 120;
export const QUERY_PERSONAL_LINE_MAX_CHARS = 1_000;
/** Categories the author may type (the stores allow a handful; the validator says how many each takes). */
export const CATEGORIES_MAX = 10;

/** Items (sentences, or keywords) a material's draft may hold. */
export const MATERIAL_ITEMS_MAX: Readonly<Record<MaterialKind, number>> = {
    LOGLINE: 3,
    SYNOPSIS: 40,
    QUERY_LETTER: 25,
    BLURB: 15,
    COMPARABLE_TITLES: 12,
    SERIES_POTENTIAL: 12,
    STORE_DESCRIPTION: 30,
    KEYWORDS: 10,
    AUTHOR_BIO: 10,
};

// ─── Wire types ────────────────────────────────────────────────────

/** Where a kept sentence came from: an answer of the interview, a bible fact, or the book's own field. */
export type MaterialSourceRef = { type: 'ANSWER'; id: string } | { type: 'FACT'; id: string } | { type: 'BOOK'; id: BookAnswerField | 'title' };

/**
 * One sentence of a draft (a keyword for KEYWORDS). `id` is stable across edits (`edit.ts`): an item the
 * author leaves untouched keeps its id and its sources; one they change keeps its id, drops its sources and
 * becomes their own (`author: true`); one they add is theirs from the start.
 */
export interface MaterialItem {
    id: string;
    text: string;
    sources: MaterialSourceRef[];
    author: boolean;
    /** The item starts a new paragraph. */
    para: boolean;
    /** D14: the sentence addresses the product (flagged, never refused). */
    flagged?: boolean;
}

export interface MaterialContent {
    items: MaterialItem[];
}

export type MaterialOrigin = 'DRAFT' | 'EDIT';

/** Why code refused a drafted sentence (counted, never stored as text). */
export const MATERIAL_REFUSALS = [
    'TEXT_INVALID',
    'NO_CITATION',
    'UNKNOWN_CITATION',
    'NOT_GROUNDED',
    'POLARITY_CHANGED',
    'COPIED_INSTRUCTION',
    'DISCLOSES_PROMPT',
    'INVENTED_TITLE',
    'TOO_MANY_ITEMS',
] as const;
export type MaterialRefusal = (typeof MATERIAL_REFUSALS)[number];

/** Why a draft cannot be made now (a code the page words). */
export const MATERIAL_BLOCKERS = ['NOT_READY', 'AI_UNAVAILABLE', 'NOT_EVALUATED', 'CALL_OVER_BUDGET', 'WORKSPACE_CEILING'] as const;
export type MaterialBlocker = (typeof MATERIAL_BLOCKERS)[number];

/** The label every draft carries, wherever it is shown (D40). The page words it from `materials.draftLabel`. */
export const DRAFT_LABEL_KEY = 'materials.draftLabel';
