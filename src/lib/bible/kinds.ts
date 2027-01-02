/**
 * The bible's element kinds, in their fixed order (Phase 1.1), and which of them a project holds (12.1, 12.2).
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
 *   SHIPPED_KINDS           every kind this version has a template for, whichever medium: the template registry and a
 *                           request's shape before its project is read.
 *   STORED_KINDS (12.2)     every kind the DATABASE may hold, the enum's own list and order: what a stored row is typed
 *                           by. A stored kind with no template is one this version does not know: its reads leave the
 *                           entry out and count it (`UNKNOWN_KINDS`), never fail and never stay silent.
 *   INTERVIEWABLE_KINDS     the shipped kinds with a craft pack: only these are asked about.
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
 * A game's own sixteen kinds (12.2, D74), in the enum's order, which is FINAL: a relation is declared on the earlier of
 * its two kinds, so this order decides which template owns every link. They come BEFORE the book kinds, so a game kind
 * declares its own relations to the story's characters and settings and no book template changes for it. The migration's
 * `bible_kind_is_a_games` names the same sixteen.
 */
export const GAME_KINDS = [
    'ENGINE_TARGET',
    'TECH_BUDGET',
    'UI_SCREEN',
    'AUDIO_CUE',
    'ART_STYLE',
    'CORE_LOOP',
    'SYSTEM',
    'MECHANIC',
    'RESOURCE',
    'ABILITY',
    'ITEM',
    'ENEMY',
    'LEVEL',
    'ENCOUNTER',
    'QUEST',
    'ASSET',
] as const;
export type GameKind = (typeof GAME_KINDS)[number];

/** Every kind the database may hold, in the enum's order: the game kinds, then the book kinds. */
export const STORED_KINDS = [...GAME_KINDS, ...BOOK_KINDS] as const;
export type BibleKind = (typeof STORED_KINDS)[number];

/** The game kinds this version has a template for, in the same order: the first eleven (12.4). The five before them join with theirs (12.8). */
export const SHIPPED_GAME_KINDS = [
    'CORE_LOOP',
    'SYSTEM',
    'MECHANIC',
    'RESOURCE',
    'ABILITY',
    'ITEM',
    'ENEMY',
    'LEVEL',
    'ENCOUNTER',
    'QUEST',
    'ASSET',
] as const satisfies readonly GameKind[];

/** The shipped game kinds this version can ask about: each with its craft pack under `packs/game/craft/` (12.5). A kind joins it with its pack. */
export const INTERVIEWABLE_GAME_KINDS = [
    'CORE_LOOP',
    'SYSTEM',
    'MECHANIC',
    'RESOURCE',
    'ABILITY',
    'ITEM',
    'ENEMY',
    'LEVEL',
    'ENCOUNTER',
    'QUEST',
    'ASSET',
] as const satisfies readonly (typeof SHIPPED_GAME_KINDS)[number][];

/** Every kind with a template, in the one order both mediums keep: the game kinds, then the book kinds. */
export const SHIPPED_KINDS = [...SHIPPED_GAME_KINDS, ...BOOK_KINDS] as const;
export type ShippedKind = (typeof SHIPPED_KINDS)[number];

/** Every kind with a craft pack, in the same order. */
export const INTERVIEWABLE_KINDS = [...INTERVIEWABLE_GAME_KINDS, ...BOOK_KINDS] as const;
export type InterviewableKind = (typeof INTERVIEWABLE_KINDS)[number];

/** One of a game's own kinds, shipped or not. */
export function isGameKind(value: string): value is GameKind {
    return (GAME_KINDS as readonly string[]).includes(value);
}

/** A kind this version has a template for, in either medium. */
export function isShippedKind(value: unknown): value is ShippedKind {
    return typeof value === 'string' && (SHIPPED_KINDS as readonly string[]).includes(value);
}

/** The stored kinds this version has no template for: a newer version of the app wrote them, or will. */
export const UNKNOWN_KINDS: readonly BibleKind[] = STORED_KINDS.filter((k) => !isShippedKind(k));

/** A kind this version can ask about. */
export function isInterviewableKind(value: unknown): value is InterviewableKind {
    return typeof value === 'string' && (INTERVIEWABLE_KINDS as readonly string[]).includes(value);
}

/** What a project is (12.1, D74; the CHECK `Book_medium_known`). Chosen when it is made, and fixed. */
export const PROJECT_MEDIUMS = ['BOOK', 'GAME'] as const;
export type ProjectMedium = (typeof PROJECT_MEDIUMS)[number];

/** A stored medium. The CHECK allows no other value, so one is a broken row, never read as a book. */
export function mediumOf(value: string): ProjectMedium {
    if (value === 'BOOK' || value === 'GAME') return value;
    throw new Error('a project holds a medium this version does not know');
}

/** The kinds a project of this medium offers, in order: a game's own shipped ones, then the story's; for a book `BOOK_KINDS` itself. */
export function kindsForMedium(medium: ProjectMedium): readonly ShippedKind[] {
    return medium === 'BOOK' ? BOOK_KINDS : SHIPPED_KINDS;
}

/** Whether a project of this medium holds entries of this kind. */
export function kindInMedium(medium: ProjectMedium, kind: string): kind is ShippedKind {
    return (kindsForMedium(medium) as readonly string[]).includes(kind);
}

/** The kinds a session over a whole project of this medium asks about, and the ones a reminder may suggest asking about. */
export function interviewableKindsFor(medium: ProjectMedium): readonly InterviewableKind[] {
    return medium === 'BOOK' ? BOOK_KINDS : INTERVIEWABLE_KINDS;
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
    return STORED_KINDS.indexOf(kind);
}

export const BIBLE_ELEMENT_STATUSES = ['DRAFT', 'IN_PROGRESS', 'SETTLED'] as const;
export type BibleElementStatus = (typeof BIBLE_ELEMENT_STATUSES)[number];

export const BOOK_STAGES = ['CONCEPT', 'PLANNING', 'DRAFTING', 'REVISING', 'PUBLISHING'] as const;
export type BookStage = (typeof BOOK_STAGES)[number];

export const BIBLE_VERSION_SOURCES = ['MANUAL', 'INTERVIEW', 'IMPORT', 'RESEARCH', 'MANUSCRIPT', 'PATTERN'] as const;
export type BibleVersionSource = (typeof BIBLE_VERSION_SOURCES)[number];

/** Field keys, relation keys and option values: lower snake case, at most 32 characters. */
export const IDENTIFIER_PATTERN = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
/** The longest element name (the API's bound; client-safe here so the relation picker can clamp its search, issue #29 item 6). */
export const ELEMENT_NAME_MAX = 120;

export const IDENTIFIER_MAX = 32;
