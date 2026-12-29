/**
 * THE DOCUMENTS A GAME EXPORTS (Phase 13.2): a spec or a layout, kept as it was handed over, so that a run names the
 * exact text it worked from. Append-only, numbered within its kind (and its level).
 *
 * This is the store alone. Who builds a document asks its own permission and the writability seam first, then hands the
 * text here inside the same transaction: `saveSpecDocument` comes with 15.2, over 12.4's `buildGameSpec`, and a layout's
 * save with 14.3. The body is JSON code made from the bible, so it is not cleaned again: another byte is another hash.
 */
import { GameDocumentRepository, ToolLocks, type GameDocumentMeta } from '@/app-layer/repositories/tools.repository';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { sha256Of } from '@/lib/tools/command';
import type { DocumentKind } from '@/lib/tools/run-vocabulary';
import { documentBodyForStorage } from '@/lib/tools/storage';

export interface GameDocumentWrite {
    kind: DocumentKind;
    /** A layout's level; null for a spec. */
    levelElementId: string | null;
    formatVersion: number;
    body: string;
}

/** Store it as the next number, unless the newest one is the same text: then that one is answered and nothing is written. */
export async function storeGameDocumentInTx(db: PrismaTx, workspaceId: string, bookId: string, doc: GameDocumentWrite): Promise<{ document: GameDocumentMeta; created: boolean }> {
    const body = documentBodyForStorage(doc.body);
    const sha256 = sha256Of(body);
    await ToolLocks.documents(db, bookId);
    const newest = await GameDocumentRepository.newest(db, workspaceId, bookId, doc.kind, doc.levelElementId);
    if (newest && newest.sha256 === sha256 && newest.formatVersion === doc.formatVersion) return { document: newest, created: false };
    const document = await GameDocumentRepository.create(db, workspaceId, { bookId, kind: doc.kind, levelElementId: doc.levelElementId, number: (newest?.number ?? 0) + 1, sha256, formatVersion: doc.formatVersion, body });
    return { document, created: true };
}
