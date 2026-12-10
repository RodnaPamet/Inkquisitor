/**
 * Account link tokens (Phase 7.2): the raw value exists only in the email's link and in memory on the two sides; the
 * database stores its SHA-256, so a dump of it opens nothing.
 *
 * Adapted from inflect-compliance's `src/lib/auth/email-verification.ts` and `password-management.ts` (their private
 * token helpers, shared here).
 */
import { createHash, randomBytes } from 'node:crypto';

/** 32 bytes: 256 bits, unguessable. */
const TOKEN_BYTES = 32;
/** A raw token's exact shape; anything else was never issued here and is refused before any lookup. */
export const RAW_TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export function generateRawToken(): string {
    return randomBytes(TOKEN_BYTES).toString('hex');
}

export function hashToken(raw: string): string {
    return createHash('sha256').update(raw, 'utf8').digest('hex');
}

/** The raw token of a request, or null when it is not one. */
export function rawTokenOf(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const raw = value.trim();
    return RAW_TOKEN_PATTERN.test(raw) ? raw : null;
}
