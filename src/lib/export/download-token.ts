/**
 * AN EXPORT'S SIGNED DOWNLOAD URL (Phase 6.2, D39: "served by signed URL").
 *
 * The download URL names the export, an expiry and a signature: HMAC-SHA256 under the workspace's own subkey
 * (`workspaceSubkey('inkquisitor-export-download/1', …)`) over the export, the person it was issued to and the
 * expiry, so it means nothing in another workspace, to another person, or after `DOWNLOAD_URL_TTL_SECONDS`. It is a
 * SECOND lock, never the only one: the route it names is a workspace route that still asks for the session, the
 * membership and `books.export`, and the signature must name the caller. A link copied out of the page therefore
 * opens nothing for anybody else, and nothing at all a few minutes later.
 *
 * The URL is built from `publicBaseUrl()` (APP_URL), never the request's host.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { workspaceSubkey } from '@/lib/security/encryption';

/** Five minutes: long enough to start a download, short enough that a leaked link is spent. */
export const DOWNLOAD_URL_TTL_SECONDS = 300;

export interface DownloadClaims {
    workspaceId: string;
    exportId: string;
    userId: string;
    /** Seconds since the epoch. */
    expires: number;
}

function payloadOf(c: DownloadClaims): string {
    return JSON.stringify(['export-download/1', c.exportId, c.userId, c.expires]);
}

export function signDownload(c: DownloadClaims): string {
    return createHmac('sha256', workspaceSubkey('inkquisitor-export-download/1', c.workspaceId)).update(payloadOf(c), 'utf8').digest('base64url');
}

export type DownloadVerdict = 'OK' | 'BAD_SIGNATURE' | 'EXPIRED';

export function verifyDownload(c: DownloadClaims, signature: string, nowMs: number = Date.now()): DownloadVerdict {
    if (!Number.isSafeInteger(c.expires)) return 'BAD_SIGNATURE';
    const expected = Buffer.from(signDownload(c), 'utf8');
    const given = Buffer.from(signature, 'utf8');
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return 'BAD_SIGNATURE';
    const now = Math.floor(nowMs / 1000);
    // An expiry further out than one TTL was never issued by this code.
    if (c.expires < now || c.expires > now + DOWNLOAD_URL_TTL_SECONDS + 60) return 'EXPIRED';
    return 'OK';
}
