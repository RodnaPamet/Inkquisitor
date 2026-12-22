/**
 * The element list's page cursor (Phase 1.H, sealed by audit A-117). SERVER ONLY.
 *
 * The list is a keyset by (name, id), so the cursor must carry the last row's NAME, and an element's name is author
 * text: the cursor travels in the board's "show more" request URL (`?after=`), and a URL is not private (Next's own
 * request span records `http.target` with its query string, a proxy's access log the URI; the 3.4 note). It was the
 * name in base64. Now it is SEALED: AES-256-GCM under a key for this purpose and workspace (`workspaceSubkey`), its
 * book bound in as associated data, so it reads as noise to everybody but the list that made it, and a cursor of
 * another book or workspace, or one changed in transit, does not open (`null`; the caller refuses `CURSOR_INVALID`).
 * The keyset is unchanged: a cursor still names a place between two names, whether or not its row is still there.
 *
 * A rotation of the master key changes the subkey, so a cursor issued before it stops opening: the list refuses it
 * and the page is read again from its start. Nothing stores a cursor.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { workspaceSubkey } from '@/lib/security/encryption';

const PURPOSE = 'inkquisitor-element-page-cursor/1';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

const aad = (bookId: string) => Buffer.from(`book\u0000${bookId}`, 'utf8');

/** The cursor naming the place after `row` in `bookId`'s list: opaque, never readable. */
export function sealPageCursor(workspaceId: string, bookId: string, row: { name: string; id: string }): string {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv('aes-256-gcm', workspaceSubkey(PURPOSE, workspaceId), iv, { authTagLength: TAG_LENGTH });
    cipher.setAAD(aad(bookId));
    const sealed = Buffer.concat([cipher.update(JSON.stringify([row.name, row.id]), 'utf8'), cipher.final()]);
    return Buffer.concat([iv, sealed, cipher.getAuthTag()]).toString('base64url');
}

/** The place a cursor names, or null when it is not one this list gave for this book (or does not open). */
export function openPageCursor(workspaceId: string, bookId: string, cursor: string): { name: string; id: string } | null {
    try {
        const raw = Buffer.from(cursor, 'base64url');
        if (raw.length <= IV_LENGTH + TAG_LENGTH) return null;
        const decipher = createDecipheriv('aes-256-gcm', workspaceSubkey(PURPOSE, workspaceId), raw.subarray(0, IV_LENGTH), { authTagLength: TAG_LENGTH });
        decipher.setAAD(aad(bookId));
        decipher.setAuthTag(raw.subarray(raw.length - TAG_LENGTH));
        const text = Buffer.concat([decipher.update(raw.subarray(IV_LENGTH, raw.length - TAG_LENGTH)), decipher.final()]).toString('utf8');
        const value: unknown = JSON.parse(text);
        if (Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && typeof value[1] === 'string') return { name: value[0], id: value[1] };
        return null;
    } catch {
        return null;
    }
}
