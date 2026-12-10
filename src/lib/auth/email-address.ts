/**
 * An account's email address (moved here from the credentials module when password sign-in was removed, Phase 7.2).
 * Client-safe: no imports.
 */

/** The canonical form of an email: trimmed and lower-cased (`User.email` is stored this way). */
export function normaliseEmail(email: string): string {
    return (email ?? '').trim().toLowerCase();
}

/** A plausible address: one `@`, something on each side, a dot in the domain, no white space or control character. */
export function looksLikeEmail(email: string): boolean {
    return /^[^\s@\u0000-\u001F\u007F]+@[^\s@\u0000-\u001F\u007F]+\.[^\s@\u0000-\u001F\u007F]+$/.test(email);
}
