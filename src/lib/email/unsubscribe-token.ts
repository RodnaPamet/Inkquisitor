/**
 * THE ONE-CLICK UNSUBSCRIBE TOKEN (Phase 7.2, D44).
 *
 * Every lifecycle email carries a link that turns its category off with one click and no sign-in. The link's token
 * names the person and the category and is signed: HMAC-SHA256 under a subkey of the deployment's data key
 * (`deriveSubkey('inkquisitor-email-unsubscribe/1')`), so nobody can unsubscribe (or resubscribe) another person by
 * guessing an id. It does not expire: a link in a months-old email must still work. It grants nothing else — it reads
 * no data and signs nobody in — and it names the category, so a reminder's link never touches the weekly note.
 *
 * The same token undoes the click (the page's "Subscribe again"): whoever holds the email holds the choice.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { deriveSubkey } from '@/lib/security/encryption';
import { isLifecycleEmailCategory, type LifecycleEmailCategory } from './vocabulary';

const INFO = 'inkquisitor-email-unsubscribe/1';
/** A token is far shorter; anything longer was never issued here. */
export const UNSUBSCRIBE_TOKEN_MAX = 512;

export interface UnsubscribeClaims {
    userId: string;
    category: LifecycleEmailCategory;
}

function sign(payload: string): string {
    return createHmac('sha256', deriveSubkey(INFO)).update(payload, 'utf8').digest('base64url');
}

export function signUnsubscribe(claims: UnsubscribeClaims): string {
    const payload = Buffer.from(JSON.stringify([claims.userId, claims.category]), 'utf8').toString('base64url');
    return `${payload}.${sign(payload)}`;
}

/** The claims of a token this deployment signed, or null (malformed, forged, an unknown category). */
export function verifyUnsubscribe(token: unknown): UnsubscribeClaims | null {
    if (typeof token !== 'string' || token.length === 0 || token.length > UNSUBSCRIBE_TOKEN_MAX) return null;
    const dot = token.indexOf('.');
    if (dot <= 0 || dot !== token.lastIndexOf('.')) return null;
    const payload = token.slice(0, dot);
    const given = Buffer.from(token.slice(dot + 1), 'utf8');
    const expected = Buffer.from(sign(payload), 'utf8');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    try {
        const parsed: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        if (!Array.isArray(parsed) || parsed.length !== 2) return null;
        const [userId, category] = parsed as unknown[];
        if (typeof userId !== 'string' || userId === '' || userId.length > 64 || !isLifecycleEmailCategory(category)) return null;
        return { userId, category };
    } catch {
        return null;
    }
}
