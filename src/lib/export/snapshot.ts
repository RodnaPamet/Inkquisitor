/**
 * THE RECORDED VERSION an export is built from (Phase 6.2, D39: "every export is reproducible from a recorded
 * manuscript version"), serialised for its encrypted column and keyed by its content.
 *
 * A MANUSCRIPT snapshot is the `ManuscriptPayload` (`book-model.ts`); a BIBLE snapshot is the bible bundle the 1.3
 * writers read (`BibleBundle`, its maps written as entry lists) and the workspace's name the PDF prints. A GAME snapshot
 * (12.4) is the whole game with its ids and version numbers (`GameSnapshot`), which holds no scene; a GAME_SCRIPT
 * snapshot (12.9) is that game and the paragraphs of the scenes its encounters play (`GameScript`). The content
 * hash is HMAC-SHA256 under the workspace's own subkey over the serialised payload, so two exports of one unchanged
 * version share one row, and the hash says nothing outside the workspace (never a plain digest of author text).
 *
 * The serialised form is canonical: the payload is built in a fixed order (manuscript order; the bundle's own
 * order), and every key is written in the order it is declared here, so the same rows serialise to the same string.
 */
import { createHmac } from 'node:crypto';
import { workspaceSubkey } from '@/lib/security/encryption';
import type { BibleBundle, BundleElement, BundleRelation } from '@/lib/bible/bundle-format';
import type { BundleFieldValue } from '@/lib/bible/bundle-condition';
import type { GameScript } from '@/lib/game/ink/script';
import type { GameSnapshot } from '@/lib/game/snapshot';
import type { ManuscriptPayload } from './book-model';

export interface BiblePayload {
    v: 1;
    workspaceName: string;
    /**
     * The byline the PDF printed (the pen name, else the OWNER's account name), recorded so a rebuild prints the same
     * one after either changes. Serialised only when set: a version recorded before it existed reads as none.
     */
    byline: string | null;
    bundle: BibleBundle;
}

type StoredRelation = Omit<BundleRelation, 'fields'> & { fields: Array<[string, BundleFieldValue]> };
type StoredElement = Omit<BundleElement, 'fields' | 'relations'> & { fields: Array<[string, BundleFieldValue]>; relations: StoredRelation[] };

/** The bundle with its maps as entry lists (JSON has no map). */
/** `medium` only for a game (12.1), so a book's payload, its content key and its reuse are what they were. */
type StoredBundle = { medium?: 'GAME'; book: BibleBundle['book']; elements: StoredElement[]; unknownKindEntries?: number; materials?: BibleBundle['materials'] };

function storedBundle(b: BibleBundle): StoredBundle {
    return {
        ...(b.medium ? { medium: b.medium } : {}),
        book: b.book,
        elements: b.elements.map((e) => ({
            ...e,
            fields: [...e.fields.entries()],
            relations: e.relations.map((r) => ({ ...r, fields: [...(r.fields ?? new Map()).entries()] })),
        })),
        // Only when some were left out (12.2): every other version is keyed as before.
        ...(b.unknownKindEntries ? { unknownKindEntries: b.unknownKindEntries } : {}),
        // Export-only materials (6.H-a, #91): written only when present, so a version recorded without them is keyed as before.
        ...(b.materials && b.materials.length > 0 ? { materials: b.materials } : {}),
    };
}

function bundleOf(stored: StoredBundle): BibleBundle {
    return {
        ...(stored.medium === 'GAME' ? { medium: stored.medium } : {}),
        book: stored.book,
        ...(typeof stored.unknownKindEntries === 'number' && stored.unknownKindEntries > 0 ? { unknownKindEntries: stored.unknownKindEntries } : {}),
        ...(Array.isArray(stored.materials) && stored.materials.length > 0 ? { materials: stored.materials } : {}),
        elements: stored.elements.map((e) => ({
            ...e,
            fields: new Map(e.fields),
            relations: e.relations.map((r) => ({ ...r, fields: new Map(r.fields) })),
        })),
    };
}

/** The serialised manuscript snapshot (what the column stores, before its encryption). */
export function serialiseManuscriptPayload(p: ManuscriptPayload): string {
    return JSON.stringify(p);
}

export function serialiseBiblePayload(p: BiblePayload): string {
    return JSON.stringify({ v: p.v, workspaceName: p.workspaceName, ...(p.byline !== null ? { byline: p.byline } : {}), bundle: storedBundle(p.bundle) });
}

export class SnapshotUnreadableError extends Error {
    constructor() {
        super('A recorded export version could not be read.');
        this.name = 'SnapshotUnreadableError';
    }
}

export function parseManuscriptPayload(stored: string): ManuscriptPayload {
    const p = JSON.parse(stored) as ManuscriptPayload;
    if (!p || p.v !== 1 || !Array.isArray(p.parts)) throw new SnapshotUnreadableError();
    return p;
}

export function parseBiblePayload(stored: string): BiblePayload {
    const p = JSON.parse(stored) as { v: number; workspaceName: string; byline?: string; bundle: StoredBundle };
    if (!p || p.v !== 1 || !p.bundle || !Array.isArray(p.bundle.elements)) throw new SnapshotUnreadableError();
    return { v: 1, workspaceName: p.workspaceName, byline: typeof p.byline === 'string' ? p.byline : null, bundle: bundleOf(p.bundle) };
}

export function serialiseGamePayload(p: GameSnapshot): string {
    return JSON.stringify({ v: p.v, bookId: p.bookId, title: p.title, entries: p.entries, links: p.links, unknown: p.unknown });
}

export function parseGamePayload(stored: string): GameSnapshot {
    const p = JSON.parse(stored) as GameSnapshot;
    if (!p || p.v !== 1 || !Array.isArray(p.entries) || !Array.isArray(p.links)) throw new SnapshotUnreadableError();
    return p;
}

/**
 * A game with its script (12.9): the game as a GAME version writes it, then each scene's id, beats and paragraphs, and the
 * mentions that open its paragraphs when any does (2026-12-30; a version recorded before has none, and is read so).
 */
export function serialiseScriptPayload(p: GameScript): string {
    const game = { v: p.game.v, bookId: p.game.bookId, title: p.game.title, entries: p.game.entries, links: p.game.links, unknown: p.game.unknown };
    return JSON.stringify({ v: p.v, game, scenes: p.scenes.map((s) => ({ id: s.id, beatIds: s.beatIds, paragraphs: s.paragraphs, ...(s.openingMentions ? { openingMentions: s.openingMentions } : {}) })) });
}

export function parseScriptPayload(stored: string): GameScript {
    const p = JSON.parse(stored) as GameScript;
    const mentionsRead = (s: { paragraphs: readonly unknown[]; openingMentions?: unknown }) =>
        s.openingMentions === undefined || (Array.isArray(s.openingMentions) && s.openingMentions.length === s.paragraphs.length && s.openingMentions.every((x: unknown) => x === null || typeof x === 'string'));
    const scenesRead = Array.isArray(p?.scenes) && p.scenes.every((s) => typeof s?.id === 'string' && Array.isArray(s.beatIds) && Array.isArray(s.paragraphs) && s.paragraphs.every((x: unknown) => typeof x === 'string') && mentionsRead(s));
    if (!p || p.v !== 1 || !scenesRead || !p.game || p.game.v !== 1 || !Array.isArray(p.game.entries) || !Array.isArray(p.game.links)) throw new SnapshotUnreadableError();
    return p;
}

/** The content key of a serialised payload in one workspace (hex). */
export function snapshotContentHash(workspaceId: string, kind: 'MANUSCRIPT' | 'BIBLE' | 'GAME' | 'GAME_SCRIPT', serialised: string): string {
    return createHmac('sha256', workspaceSubkey('inkquisitor-export-snapshot/1', workspaceId)).update(`${kind}\u0000${serialised}`, 'utf8').digest('hex');
}
