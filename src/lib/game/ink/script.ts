/**
 * A GAME WITH ITS SCRIPT, as it was read (12.9, D36, D75): what a recorded GAME_SCRIPT version holds, and what a game's
 * ink source is written from. It is the whole game (`GameSnapshot`) and, beside it, the words of the LIVE scenes linked to
 * a beat that some encounter plays, in the manuscript's own order.
 *
 * A scene is here as its paragraphs, plain text (`paragraphs.ts` reads them from the stored scene). The version lists the
 * scenes it holds, so the purge of one of them takes the version with it (D36). It holds no part's or chapter's title.
 *
 * Plain data: pure and client-safe.
 */
import type { GameSnapshot } from '../snapshot';

export interface ScriptScene {
    readonly id: string;
    /** The beats the scene is linked to, among those an encounter plays; in id order. */
    readonly beatIds: readonly string[];
    readonly paragraphs: readonly string[];
    /**
     * For each paragraph, the element id of a mention that opens it with a colon after it at once, else null; left out when
     * no paragraph has one (and in a version recorded before 2026-12-30, which is read as having none).
     */
    readonly openingMentions?: readonly (string | null)[];
}

export interface GameScript {
    readonly v: 1;
    readonly game: GameSnapshot;
    /** In script order: part, chapter, scene. */
    readonly scenes: readonly ScriptScene[];
}
