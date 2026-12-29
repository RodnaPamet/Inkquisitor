/**
 * A GAME AS IT STANDS, read whole (12.4, D74, D77): every live entry, the game's and the story's, and every link between
 * them, with ids and version numbers. It is what a recorded GAME version holds (`src/lib/export/snapshot.ts`), what the
 * spec is built from (`src/lib/game/spec`) and what 12.9's design document will be. Its one reader is
 * `src/app-layer/usecases/game-snapshot.ts`.
 *
 * It holds NO scene, answer, comment or fact, and no person's name: the bible alone. Entries and links are in id order
 * and fields in key order, so the same rows give the same snapshot. Pure and client-safe.
 */
import type { FieldValue } from '@/lib/bible/field-values';
import type { BibleElementStatus, ShippedKind } from '@/lib/bible/kinds';

export interface GameSnapshotEntry {
    readonly id: string;
    readonly kind: ShippedKind;
    /** The entry's slug: readable, and it may change. */
    readonly slug: string;
    readonly name: string;
    readonly customLabel: string | null;
    readonly status: BibleElementStatus;
    /** Its place in the story's order (beats and events), or null. */
    readonly orderRank: string | null;
    /** The number of its newest version. */
    readonly version: number;
    readonly summary: string | null;
    /** The fields that hold a value, by the template's keys. An empty field is absent. */
    readonly fields: Readonly<Record<string, FieldValue>>;
}

export interface GameSnapshotLink {
    readonly id: string;
    readonly type: string;
    readonly fromId: string;
    readonly toId: string;
    /** The number of its newest version; 0 when it has none yet. */
    readonly version: number;
    readonly note: string | null;
    readonly fields: Readonly<Record<string, FieldValue>>;
}

export interface GameSnapshot {
    readonly v: 1;
    readonly bookId: string;
    readonly title: string;
    readonly entries: readonly GameSnapshotEntry[];
    readonly links: readonly GameSnapshotLink[];
    /** Entries of a kind this version does not know (12.2), and links to one: left out above, and counted. */
    readonly unknown: number;
}

/** Order by id, by code unit: the same on every machine, whatever its language. */
export function byId(a: { readonly id: string }, b: { readonly id: string }): number {
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
