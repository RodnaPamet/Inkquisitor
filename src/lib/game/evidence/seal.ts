/**
 * A STUDY'S OWN KEY, AND WHAT IS SEALED WITH IT (Phase 17.1; D82). One key a study, so that deleting the study makes
 * its text unreadable wherever an old copy of a row may lie. The route is the one `src/lib/export/file-seal.ts` takes
 * for a stored export: a fresh 256-bit key (`newStudyKey`) kept in a column of the encrypted manifest
 * (`EvidenceKey.studyKey`, so it is itself sealed under the workspace's data key), and each `sealed` column ONE JSON
 * document under AES-256-GCM with that key.
 *
 * A STATED EXCEPTION to "never call the primitives" (CLAUDE.md, Field encryption): the Prisma extension seals a listed
 * column with the workspace's key alone, and it serves every other table, so it is not changed. THIS MODULE IS THE ONE
 * PLACE that seals or opens a `sealed` column (`tests/guards/evidence-columns.test.ts`), and it takes only what
 * `storage.ts` made fit to store (`Sealable`): every text passed `plainLine` or `plainBlock` first.
 *
 *   ev1:<base64 of file-seal's IKX1 | iv | ciphertext | tag>
 *
 * A wrong key, a changed value or another format is refused (`SealedFileError`), never returned. Node only.
 */
import { newFileKey, openFile, sealFile, SealedFileError } from '@/lib/export/file-seal';

const PREFIX = 'ev1:';

declare const sealable: unique symbol;
/** A document `storage.ts` cleaned and bounded. Nothing else may be sealed. */
export type Sealable<T> = T & { readonly [sealable]: true };

/** For `storage.ts` alone (the guard holds it): this document's texts are clean and inside their bounds. */
export function fitToSeal<T extends object>(document: T): Sealable<T> {
    return document as Sealable<T>;
}

/** A fresh key for one study, as its row stores it (base64). */
export function newStudyKey(): string {
    return newFileKey();
}

export function sealEvidence<T>(document: Sealable<T>, studyKey: string): string {
    return PREFIX + sealFile(Buffer.from(JSON.stringify(document), 'utf8'), studyKey).toString('base64');
}

/** The document as it was sealed. Its shape is the caller's to check (`storage.ts` has each schema). */
export function openEvidence(sealed: string, studyKey: string): unknown {
    if (!sealed.startsWith(PREFIX)) throw new SealedFileError('FORMAT');
    return JSON.parse(openFile(Buffer.from(sealed.slice(PREFIX.length), 'base64'), studyKey).toString('utf8')) as unknown;
}

export { SealedFileError };
