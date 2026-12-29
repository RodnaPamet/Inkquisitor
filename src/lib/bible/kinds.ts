/**
 * The bible's element kinds, in their fixed order (Phase 1.1), and which of them a project holds (12.1).
 *
 * `BOOK_KINDS` is a book's list. It is CLOSED, FROZEN and mirrors the `BibleElementKind` enum
 * (prisma/schema/enums.prisma); `tests/unit/bible/templates.test.ts` fails if
 * the two drift, and `tests/unit/medium/kinds.test.ts` pins the list itself. It is declared here, not imported from
 * `@prisma/client`, so a client component can read it.
 *
 * The ORDER is significant: a relation between two kinds is declared once, on
 * the template of the kind that comes first (`src/lib/bible/templates.ts`).
 * PLOT_BEAT (Phase 3.2, decision D22) sits straight after PLOT on purpose: a
 * beat then declares its own relations to the characters, settings, events
 * and objects it involves, and only the beat's plotline (`has_beat`) is
 * declared on PLOT.
 *
 * WHICH LIST A USE TAKES (12.1, D74). There is no list called "the bible's kinds": each use says which it means.
 *   BOOK_KINDS              what a BOOK's model schemas, evaluation sets and graders name. `promptContentHash` hashes an
 *                           output schema, so one more kind there makes a real-model record stale and turns a book's
 *                           feature off in production.
 *   kindsForMedium(medium)  what a page, a search, an export or a session of ONE project covers.
 *   SHIPPED_KINDS           every kind this version has a template for, whichever medium: the template registry, the
 *                           packs, and a request's shape before its project is read.
 */
export const BOOK_KINDS = [
    'PREMISE',
    'PLOT',
    'PLOT_BEAT',
    'CHARACTER',
    'SETTING',
    'THEME',
    'MOOD',
    'TEXTURE',
    'STYLE',
    'POV',
    'WORLD_RULE',
    'TIMELINE_EVENT',
    'FACTION',
    'OBJECT',
    'RESEARCH',
    'CUSTOM',
] as const;

export type BookKind = (typeof BOOK_KINDS)[number];

/**
 * The kinds a game holds beside a book's that this version has a template for (12.1). Empty: a kind joins it with its
 * template (12.4). They come BEFORE the book kinds in a game's order, so a game kind declares its own relations to the
 * story's characters and settings and no book template changes for it.
 */
export const SHIPPED_GAME_KINDS = [] as const;
export type GameKind = (typeof SHIPPED_GAME_KINDS)[number];

/** Every kind with a template, in the one order both mediums keep: the game kinds, then the book kinds. */
export const SHIPPED_KINDS = [...SHIPPED_GAME_KINDS, ...BOOK_KINDS] as const;

export type BibleKind = BookKind | GameKind;

/** What a project is (12.1, D74; the CHECK `Book_medium_known`). Chosen when it is made, and fixed. */
export const PROJECT_MEDIUMS = ['BOOK', 'GAME'] as const;
export type ProjectMedium = (typeof PROJECT_MEDIUMS)[number];

/** A stored medium. The CHECK allows no other value, so one is a broken row, never read as a book. */
export function mediumOf(value: string): ProjectMedium {
    if (value === 'BOOK' || value === 'GAME') return value;
    throw new Error('a project holds a medium this version does not know');
}

/** The kinds a project of this medium holds, in order: a game's own, then the story's; for a book `BOOK_KINDS` itself. */
export function kindsForMedium(medium: ProjectMedium): readonly BibleKind[] {
    return medium === 'BOOK' ? BOOK_KINDS : SHIPPED_KINDS;
}

/** Whether a project of this medium holds entries of this kind. */
export function kindInMedium(medium: ProjectMedium, kind: string): kind is BibleKind {
    return (kindsForMedium(medium) as readonly string[]).includes(kind);
}

/** A kind this version has a template for, in either medium. */
export function isBibleKind(value: unknown): value is BibleKind {
    return typeof value === 'string' && (SHIPPED_KINDS as readonly string[]).includes(value);
}

/**
 * The kinds that carry a place in a story order (Phase 3.2, decision D22):
 * `BibleElement.orderRank`, a fractional rank (`./story-order.ts`). A plot
 * beat's order runs within its act; a timeline event's is the timeline axis.
 * The migration's CHECK names the same two.
 */
export const ORDERED_KINDS = ['PLOT_BEAT', 'TIMELINE_EVENT'] as const satisfies readonly BibleKind[];
export type OrderedKind = (typeof ORDERED_KINDS)[number];

export function isOrderedKind(kind: string): kind is OrderedKind {
    return (ORDERED_KINDS as readonly string[]).includes(kind);
}

/** The kind's position in the fixed order (0-based), in either medium: a book's kinds keep their order in a game. */
export function kindRank(kind: BibleKind): number {
    return SHIPPED_KINDS.indexOf(kind);
}

export const BIBLE_ELEMENT_STATUSES = ['DRAFT', 'IN_PROGRESS', 'SETTLED'] as const;
export type BibleElementStatus = (typeof BIBLE_ELEMENT_STATUSES)[number];

export const BOOK_STAGES = ['CONCEPT', 'PLANNING', 'DRAFTING', 'REVISING', 'PUBLISHING'] as const;
export type BookStage = (typeof BOOK_STAGES)[number];

export const BIBLE_VERSION_SOURCES = ['MANUAL', 'INTERVIEW', 'IMPORT', 'RESEARCH', 'MANUSCRIPT'] as const;
export type BibleVersionSource = (typeof BIBLE_VERSION_SOURCES)[number];

/** Field keys, relation keys and option values: lower snake case, at most 32 characters. */
export const IDENTIFIER_PATTERN = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
/** The longest element name (the API's bound; client-safe here so the relation picker can clamp its search, issue #29 item 6). */
export const ELEMENT_NAME_MAX = 120;

export const IDENTIFIER_MAX = 32;
