/**
 * THE ONE-CLICK UNSUBSCRIBE TOKEN (Phase 7.2, D44; issue #106 item 3).
 *
 * Every lifecycle email carries a link that turns its category off with one click and no sign-in. The link's token
 * names the person, the category and when it stops working, and is signed: HMAC-SHA256 under a subkey of the
 * deployment's data key (`deriveSubkey('inkquisitor-email-unsubscribe/2')`), so nobody can unsubscribe another person
 * by guessing an id. It works for `UNSUBSCRIBE_LINK_LIFETIME_DAYS` (a year) from the email (owner decision
 * 2026-12-18); after that it is refused as expired, never as forged, so the page can say so. It grants nothing else —
 * it reads no data, signs nobody in, and only ever turns an email OFF: turning one back on needs a sign-in. It names
 * the category, so a reminder's link never touches the weekly note.
 *
 * The domain moved from `/1` (a token with no expiry) to `/2` with the expiry, so a `/1` token is refused.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { deriveSubkey } from '@/lib/security/encryption';
import { isLifecycleEmailCategory, UNSUBSCRIBE_LINK_LIFETIME_DAYS, type LifecycleEmailCategory } from './vocabulary';

const INFO = 'inkquisitor-email-unsubscribe/2';
/** A token is far shorter; anything longer was never issued here. */
export const UNSUBSCRIBE_TOKEN_MAX = 512;
const LIFETIME_SECONDS = UNSUBSCRIBE_LINK_LIFETIME_DAYS * 24 * 60 * 60;

export interface UnsubscribeClaims {
    userId: string;
    category: LifecycleEmailCategory;
}

export type UnsubscribeTokenCheck = { ok: true; claims: UnsubscribeClaims } | { ok: false; reason: 'TOKEN_INVALID' | 'TOKEN_EXPIRED' };

function sign(payload: string): string {
    return createHmac('sha256', deriveSubkey(INFO)).update(payload, 'utf8').digest('base64url');
}

/** A token for `claims`, working until a year after `now`. */
export function signUnsubscribe(claims: UnsubscribeClaims, now: Date = new Date()): string {
    const expiresAt = Math.floor(now.getTime() / 1000) + LIFETIME_SECONDS;
    const payload = Buffer.from(JSON.stringify([claims.userId, claims.category, expiresAt]), 'utf8').toString('base64url');
    return `${payload}.${sign(payload)}`;
}

/**
 * A token this deployment signed and that has not expired at `now`: its claims. Otherwise the reason — expired only
 * for a genuine token past its time; everything else (malformed, forged, an unknown category, a `/1` token) invalid.
 */
export function checkUnsubscribe(token: unknown, now: Date = new Date()): UnsubscribeTokenCheck {
    const invalid = { ok: false, reason: 'TOKEN_INVALID' } as const;
    if (typeof token !== 'string' || token.length === 0 || token.length > UNSUBSCRIBE_TOKEN_MAX) return invalid;
    const dot = token.indexOf('.');
    if (dot <= 0 || dot !== token.lastIndexOf('.')) return invalid;
    const payload = token.slice(0, dot);
    const given = Buffer.from(token.slice(dot + 1), 'utf8');
    const expected = Buffer.from(sign(payload), 'utf8');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return invalid;
    let parsed: unknown;
    try {
        parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
        return invalid;
    }
    if (!Array.isArray(parsed) || parsed.length !== 3) return invalid;
    const [userId, category, expiresAt] = parsed as unknown[];
    if (typeof userId !== 'string' || userId === '' || userId.length > 64 || !isLifecycleEmailCategory(category)) return invalid;
    if (typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt)) return invalid;
    if (Math.floor(now.getTime() / 1000) >= expiresAt) return { ok: false, reason: 'TOKEN_EXPIRED' };
    return { ok: true, claims: { userId, category } };
}

/** The claims of a live token, or null. */
export function verifyUnsubscribe(token: unknown, now: Date = new Date()): UnsubscribeClaims | null {
    const check = checkUnsubscribe(token, now);
    return check.ok ? check.claims : null;
}
