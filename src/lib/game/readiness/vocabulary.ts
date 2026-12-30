/**
 * A GAME'S CHECKLIST (12.9, D74): the words, bounds and wire types. Client-safe: codes and types and nothing else.
 *
 * It keeps the rules of a book's (6.1, D38; `src/lib/readiness`), in a folder of its own because counsel reviews a game's
 * wording apart from the launch's. Every item is COMPUTED from the game's rows on each read (`checklist.ts` over the read
 * model `getGameReadiness` builds): nothing is declared by the author, nothing is stored and nothing is cached, so no item
 * outlives the change that settles it. An item is DONE, MISSING (with what is missing, each entry linked to where it is
 * closed) or NOT_ASSESSED with its reason (rule 6: an item over nothing is never done). THERE IS NO SCORE: no percentage of
 * the game or of a stage is worked out anywhere.
 *
 * WAITS FOR 12.8: "an engine chosen" (Concept) and "budgets not passed" (Production) read kinds that subphase ships. They
 * are not items yet, and no item here stands in for them.
 */
import type { StructureFindingId } from '@/lib/game/structure/vocabulary';

/** The stages, in order. The migration's CHECK on `GameMilestone.stage` names the same five. */
export const GAME_STAGES = ['CONCEPT', 'SYSTEMS', 'CONTENT', 'PRODUCTION', 'VERTICAL_SLICE'] as const;
export type GameStage = (typeof GAME_STAGES)[number];

export function isGameStage(value: unknown): value is GameStage {
    return typeof value === 'string' && (GAME_STAGES as readonly string[]).includes(value);
}

export const GAME_ITEM_STATUSES = ['DONE', 'MISSING', 'NOT_ASSESSED'] as const;
export type GameItemStatus = (typeof GAME_ITEM_STATUSES)[number];

/** Every item, by id, in the checklist's order. A new one is added here, to the checklist, to the catalogue and to the guide. */
export const GAME_ITEM_IDS = [
    'concept.premise',
    'concept.core_loop',
    'systems.mechanics',
    'systems.resource_flows',
    'systems.contradictions',
    'content.levels',
    'content.levels_set',
    'content.start_and_ending',
    'content.quests',
    'content.shown_names',
    'production.assets',
    'production.shown_by_asset',
    'production.stale_entries',
    'slice.one_level',
    'slice.structure',
] as const;
export type GameItemId = (typeof GAME_ITEM_IDS)[number];

/** Why an item is not assessed (each is worded on the page: `game.readiness.notAssessed.<reason>`). */
export const GAME_NOT_ASSESSED_REASONS = [
    /** No premise entry. */
    'NO_PREMISE',
    /** No core loop entry. */
    'NO_CORE_LOOP',
    /** No mechanic entry. */
    'NO_MECHANICS',
    /** No resource entry. */
    'NO_RESOURCES',
    /** No live fact: nothing has been checked for contradictions. */
    'NO_FACTS',
    /** No level entry. */
    'NO_LEVELS',
    /** No quest entry. */
    'NO_QUESTS',
    /** No item, ability, enemy, level or quest. */
    'NOTHING_TO_NAME',
    /** No asset entry. */
    'NO_ASSETS',
    /** No item, enemy or level. */
    'NOTHING_TO_SHOW',
    /** Nothing in the bible came from interview answers, so nothing can be made stale by a change. */
    'NOTHING_FROM_ANSWERS',
    /** The game holds more than one read takes, or a link ends at an entry of a kind this version does not know. */
    'READ_CUT',
    /** The structure checks did not read everything, for the same two reasons: what they found is not the whole answer. */
    'STRUCTURE_CUT',
    /** None of the three checks that are certain could be made: no level, no link, or no level marked as a start. */
    'STRUCTURE_NOT_MADE',
    /** Some of the three were made and found nothing; another could not be (no level is marked as an ending). */
    'STRUCTURE_PARTLY_MADE',
] as const;
export type GameNotAssessedReason = (typeof GAME_NOT_ASSESSED_REASONS)[number];

/** Entries of what is missing an item lists at most (the rest are counted, the cut named). */
export const GAME_MISSING_SHOWN_MAX = 10;
/**
 * The entries and the links the slice item reads at most (levels, settings, encounters, items and enemies; the five link
 * types that say what is in a level and what shows it), each read one past to know of a cut. Past either the item is not
 * assessed and says why.
 */
export const SLICE_ENTRIES_MAX = 12_000;
export const SLICE_LINKS_MAX = 20_000;

/** Where an item, or one entry of it, is closed. Mapped to a URL through `APP_ROUTES` by the page. */
export type GameReadinessLink = { to: 'bible' } | { to: 'element'; elementId: string } | { to: 'structure' } | { to: 'continuity'; section: 'contradictions' | 'stale' };

/** What an entry lacks (each worded: `game.readiness.lacks.<code>`). */
export const GAME_LACKS = ['FIELDS', 'SHOWN_NAME', 'SETTING', 'ASSET', 'WAY_IN', 'WAY_OUT', 'NOT_SETTLED', 'ENCOUNTER'] as const;
export type GameLack = (typeof GAME_LACKS)[number];

/** One thing an item finds missing. */
export type GameMissingEntry =
    | { kind: 'ENTRY'; id: string; entryKind: string; name: string; lacks: GameLack[]; missingFields: number; link: GameReadinessLink }
    /** No level is marked as a start, or as an ending. */
    | { kind: 'FLOW_ROLE'; role: 'start' | 'ending'; link: GameReadinessLink }
    | { kind: 'STALE'; id: string; elementId: string; elementName: string | null; upstreamName: string | null; link: GameReadinessLink }
    /** A certain finding of the structure checks, and how many of it there are. */
    | { kind: 'FINDING'; finding: StructureFindingId; count: number; link: GameReadinessLink };

export type GameItemMeasure =
    /** `done` of `total` (total > 0 whenever an item is assessed). */
    | { kind: 'ratio'; done: number; total: number }
    /** How many are open (an item done when none is). */
    | { kind: 'open'; open: number };

export interface GameItemResult {
    id: GameItemId;
    stage: GameStage;
    status: GameItemStatus;
    /** What was measured (null when not assessed). */
    measure: GameItemMeasure | null;
    /** Why it is not assessed (null otherwise). */
    reason: GameNotAssessedReason | null;
    /** What is missing: the first `GAME_MISSING_SHOWN_MAX`, the exact total, and whether the list was cut. */
    missing: { entries: GameMissingEntry[]; total: number; cut: boolean };
    /** Where the item as a whole is closed. */
    link: GameReadinessLink;
    /** The level the slice item is about (the one nearest to done), when there is one. */
    subject: { id: string; name: string } | null;
}

export interface GameStageCounts {
    done: number;
    missing: number;
    notAssessed: number;
}

export interface GameStageReadiness {
    stage: GameStage;
    items: GameItemResult[];
    counts: GameStageCounts;
}

/** The whole checklist of a game (the page's answer). Computed on read; never stored. */
export interface GameReadinessView {
    bookId: string;
    stages: GameStageReadiness[];
    /** 12.2: entries of a kind this version does not know, which no item read. */
    unknownKindEntries: number;
}

/** Counts of a list of results: how many are done, missing, not assessed. Never a percentage. */
export function gameCountsOf(items: readonly GameItemResult[]): GameStageCounts {
    return {
        done: items.filter((i) => i.status === 'DONE').length,
        missing: items.filter((i) => i.status === 'MISSING').length,
        notAssessed: items.filter((i) => i.status === 'NOT_ASSESSED').length,
    };
}

// ─── Milestones ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** A milestone's title, after sanitising. */
export const MILESTONE_TITLE_MAX = 120;
/** Milestones a game keeps at most. Past it marking one is refused until the OWNER deletes one. */
export const MILESTONES_PER_GAME_MAX = 50;
/** Rows of each list of "what changed since" the page is given; the count says how many there are. */
export const MILESTONE_CHANGES_SHOWN_MAX = 50;

export interface GameMilestoneView {
    id: string;
    stage: GameStage;
    title: string;
    /**
     * The first twelve characters of the SHA-256 its spec is named by; null for a milestone marked under another spec
     * format (before 12.9 froze version 1), whose spec made now is named otherwise.
     */
    specName: string | null;
    createdAt: string;
    /** Who marked it; null once that account is gone. */
    createdBy: string | null;
}

/** One row or link of "what changed since": by id, with the name as it stands now (or stood then, for one that is gone). */
export interface MilestoneChangeRow {
    id: string;
    /** `entry`: a game entry. `link`: a link between two entries, named by its ends. */
    what: 'entry' | 'link';
    kind: string;
    name: string;
    /** A link's other end. */
    to: string | null;
}

/** What changed in the game since a milestone: its spec then against its spec now, row by row, the version left out. */
export interface MilestoneChangesView {
    milestoneId: string;
    added: { shown: MilestoneChangeRow[]; total: number };
    removed: { shown: MilestoneChangeRow[]; total: number };
    changed: { shown: MilestoneChangeRow[]; total: number };
}
