/**
 * THE GAME ROLE-KINDS TABLE (Phase 17.1; D81, D62's rule for a reviewed table): which kinds of a game's bible a role
 * kind of the game vocabulary (`./vocabulary.ts`) may be bound to. `./role-kinds.json`, written by us and reviewed by
 * the owner, loaded as `src/lib/patterns/relations.ts` loads the story tables:
 *
 *   - parsed with a strict schema and held to its rules WHEN THIS MODULE LOADS, so a bad edit stops every test and the
 *     build, never a request (`gameRoleKindsProblems`);
 *   - REVIEWED only when `reviewedAt`, `reviewedBy` and `reviewedHash` are all set, the reviewer is the owner, and the
 *     hash is the content's own (`gameTableContentHash` of `./content-hash.ts`, the story tables' rule: SHA-256 over
 *     the canonical JSON of the table's name, version, provenance and rows). An edit after a review leaves the stored
 *     hash behind, and the
 *     table reads as unreviewed again (`stale`) until the owner reads the new content. Unreviewed is the committed state.
 *
 * WHAT IT DECIDES, and what it does not. A row answers "may a role of this kind, in a card or a pattern drawn from a
 * studied game, be bound to an entry of this kind in the author's own game" (17.4, 17.7). It never says what a study
 * may state: a dissection's slots are checked against the kinds each move accepts (`./input-shape.ts`), never against
 * this table. A role kind with an empty list is bound to nothing in this version, and its row says why.
 *
 * What an unreviewed table does is its consumer's to decide (17.4 and 17.7: nothing is proposed from an unreviewed
 * table in production; development and test accept it, labelled). This module only says which it is.
 *
 * NOTHING OF THE STORY SIDE IS IMPORTED, not even its content hash: `src/lib/patterns/relations.ts` loads the frozen
 * story vocabulary and every story table with it. The hash is written again in `./content-hash.ts` and held equal to
 * the story's by a test, so a review of either kind of table is still bound in one way.
 */
import { z } from 'zod';
import { kindsForMedium, type ShippedKind } from '@/lib/bible/kinds';
import { LAUNCH_RECORD_OWNER } from '@/lib/launch/owner';
import { gameTableContentHash } from './content-hash';
import raw from './role-kinds.json';
import { GAME_ROLE_KINDS, type GameRoleKind } from './vocabulary';

export const GAME_ROLE_KINDS_TABLE = 'game-role-kinds';

/**
 * How a review may name its reviewer: the launch record's owner (D45, as the story tables are signed) or the words the
 * owner chose for a game's own reviewed rows on 2026-12-29 (`src/lib/game/asset/licences.json`). Nobody else.
 */
export const GAME_TABLE_OWNER_WORDS = 'The owner';

const CONTENT_HASH = /^sha256:[0-9a-f]{64}$/;

const row = z.strictObject({
    roleKind: z.enum(GAME_ROLE_KINDS),
    /** In the bible's own order. Empty: bound to nothing in this version. */
    bibleKinds: z.array(z.string().min(1).max(40)).max(6),
    reason: z.string().min(1).max(400),
});

export const gameRoleKindsTableSchema = z.strictObject({
    $comment: z.string().min(1),
    table: z.literal(GAME_ROLE_KINDS_TABLE),
    version: z.literal(1),
    provenance: z.string().min(1).max(1000),
    reviewedAt: z.iso.date().nullable(),
    reviewedBy: z.string().min(1).max(120).nullable(),
    /** The content hash the owner reviewed (`gameTableContentHash`). */
    reviewedHash: z.string().regex(CONTENT_HASH).nullable(),
    rows: z.array(row).min(1),
});

export type GameRoleKindsTable = z.infer<typeof gameRoleKindsTableSchema>;

/** The file as committed (exported for the tests, which plant broken copies). */
export const RAW_GAME_ROLE_KINDS: unknown = raw;

/** The kinds a game's bible offers in this version, in the bible's order: what a row may name. */
export function gameBibleKinds(): readonly ShippedKind[] {
    return kindsForMedium('GAME');
}

/**
 * Every rule the table is held to, as problems (empty when it holds):
 *   - the three review fields set together or not at all, and the reviewer the owner;
 *   - exactly one row a role kind, in the vocabulary's order;
 *   - every bible kind one a game's bible offers in this version (a kind with a template), each once a row, in the
 *     bible's own order.
 */
export function gameRoleKindsProblems(table: GameRoleKindsTable, owner: string | null = LAUNCH_RECORD_OWNER): string[] {
    const out: string[] = [];
    const set = [table.reviewedAt, table.reviewedBy, table.reviewedHash].filter((f) => f !== null).length;
    if (set !== 0 && set !== 3) out.push('reviewedAt, reviewedBy and reviewedHash are set together, or none is');
    if (table.reviewedBy !== null && table.reviewedBy !== GAME_TABLE_OWNER_WORDS && (owner === null || table.reviewedBy !== owner)) out.push('reviewedBy must be the owner');

    const named = table.rows.map((r) => r.roleKind);
    if (named.length !== GAME_ROLE_KINDS.length || named.some((k, i) => k !== GAME_ROLE_KINDS[i])) out.push(`one row a role kind, in the order ${GAME_ROLE_KINDS.join(', ')}`);

    const offered: readonly string[] = gameBibleKinds();
    for (const r of table.rows) {
        for (const k of r.bibleKinds) if (!offered.includes(k)) out.push(`${r.roleKind}: ${k} is not a kind a game's bible offers in this version`);
        if (new Set(r.bibleKinds).size !== r.bibleKinds.length) out.push(`${r.roleKind}: names a bible kind twice`);
        const places = r.bibleKinds.map((k) => offered.indexOf(k)).filter((i) => i >= 0);
        if (places.some((p, i) => i > 0 && places[i - 1]! > p)) out.push(`${r.roleKind}: its bible kinds are in the bible's own order`);
    }
    return out;
}

/** The table a raw value holds, or why it holds none. */
export function parseGameRoleKinds(value: unknown, owner: string | null = LAUNCH_RECORD_OWNER): { readonly table: GameRoleKindsTable | null; readonly problems: readonly string[] } {
    const parsed = gameRoleKindsTableSchema.safeParse(value);
    if (!parsed.success) return { table: null, problems: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.code}`) };
    const problems = gameRoleKindsProblems(parsed.data, owner);
    return { table: problems.length === 0 ? parsed.data : null, problems };
}

function load(): GameRoleKindsTable {
    const { table, problems } = parseGameRoleKinds(RAW_GAME_ROLE_KINDS);
    if (table === null) throw new Error(`${GAME_ROLE_KINDS_TABLE} breaks its rules: ${problems.join('; ')}`);
    return table;
}

/** The table as committed, parsed and checked at load. */
export const GAME_ROLE_KINDS_ROWS: GameRoleKindsTable = load();

export interface GameTableReview {
    /** The owner reviewed exactly this content: every field set, and the stored hash is the content's. */
    readonly reviewed: boolean;
    /** The owner reviewed the table, and it has been edited since: that review no longer stands. */
    readonly stale: boolean;
    readonly reviewedAt: string | null;
    readonly reviewedBy: string | null;
    readonly reviewedHash: string | null;
    /** The hash a review of the table as it stands would record. */
    readonly contentHash: string;
}

/** Whether the table is reviewed, and the hash a review of it as it stands would record. */
export function gameRoleKindsReview(table: GameRoleKindsTable = GAME_ROLE_KINDS_ROWS): GameTableReview {
    const contentHash = gameTableContentHash(table);
    const recorded = table.reviewedAt !== null && table.reviewedBy !== null && table.reviewedHash !== null;
    const matches = table.reviewedHash === contentHash;
    return { reviewed: recorded && matches, stale: recorded && !matches, reviewedAt: table.reviewedAt, reviewedBy: table.reviewedBy, reviewedHash: table.reviewedHash, contentHash };
}

/** The bible kinds a role of this kind may be bound to, in the bible's order. Empty: none in this version. */
export function bibleKindsForRole(kind: GameRoleKind, table: GameRoleKindsTable = GAME_ROLE_KINDS_ROWS): readonly ShippedKind[] {
    const found = table.rows.find((r) => r.roleKind === kind);
    if (found === undefined) throw new Error(`no row for ${kind}`);
    return found.bibleKinds as readonly ShippedKind[];
}

/** May an entry of `bibleKind` stand for a role of `kind`. */
export function roleMayBind(kind: GameRoleKind, bibleKind: string, table: GameRoleKindsTable = GAME_ROLE_KINDS_ROWS): boolean {
    return (bibleKindsForRole(kind, table) as readonly string[]).includes(bibleKind);
}
