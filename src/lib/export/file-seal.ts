/**
 * A STORED EXPORT FILE, SEALED (Phase 6.2, rule 4: author text is encrypted at rest everywhere).
 *
 * An export is the author's book. It is written to object storage only as AES-256-GCM ciphertext under a key made
 * for that one file (`newFileKey`); the key is kept on the row in an encrypted manifest column (`Export.fileKey`,
 * `ExportCover.fileKey`), so the object alone is unreadable, and deleting the row (a purge, a workspace's deletion)
 * leaves nothing that opens it. The virus scan, the size and the SHA-256 the row records are of the PLAINTEXT — what
 * the author downloads.
 *
 *   IKX1 | iv (12) | ciphertext | tag (16)
 *
 * The magic names the format, so a later scheme can be told from this one. `openFile` refuses anything else, and a
 * tag that does not verify (a wrong key, a changed object) is refused, never returned.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const MAGIC = Buffer.from('IKX1', 'ascii');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

export class SealedFileError extends Error {
    constructor(readonly why: 'FORMAT' | 'KEY' | 'TAG') {
        super(`A stored export file could not be opened (${why}).`);
        this.name = 'SealedFileError';
    }
}

/** A fresh key for one file, as the row stores it (base64). */
export function newFileKey(): string {
    return randomBytes(KEY_BYTES).toString('base64');
}

function keyOf(fileKey: string): Buffer {
    const key = Buffer.from(fileKey, 'base64');
    if (key.length !== KEY_BYTES) throw new SealedFileError('KEY');
    return key;
}

export function sealFile(plain: Uint8Array, fileKey: string): Buffer {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', keyOf(fileKey), iv);
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    return Buffer.concat([MAGIC, iv, body, cipher.getAuthTag()]);
}

export function openFile(sealed: Uint8Array, fileKey: string): Buffer {
    const buf = Buffer.from(sealed.buffer, sealed.byteOffset, sealed.byteLength);
    if (buf.length < MAGIC.length + IV_BYTES + TAG_BYTES || !buf.subarray(0, MAGIC.length).equals(MAGIC)) throw new SealedFileError('FORMAT');
    const iv = buf.subarray(MAGIC.length, MAGIC.length + IV_BYTES);
    const tag = buf.subarray(buf.length - TAG_BYTES);
    const decipher = createDecipheriv('aes-256-gcm', keyOf(fileKey), iv);
    decipher.setAuthTag(tag);
    try {
        return Buffer.concat([decipher.update(buf.subarray(MAGIC.length + IV_BYTES, buf.length - TAG_BYTES)), decipher.final()]);
    } catch {
        throw new SealedFileError('TAG');
    }
}
