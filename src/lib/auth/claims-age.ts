/**
 * How old the session's membership claims may grow before they are read again (issue #12).
 *
 * The JWT's `memberships[]` (`./membership-claims.ts`) is the proxy's fast path to `/w/<slug>/…`. It is read at
 * sign-in, on an explicit session update, and — since #12 — again once it is older than
 * `MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS`, so a workspace joined or restored on another device appears and a removed
 * membership drops without signing in again. The re-read happens only on a pass that writes the cookie back (NextAuth's
 * own session route, `./claims-refresh.ts`); `SessionClaimsKeeper` calls that route at most once an age while a page of
 * the app is open. So the cookie's claims are at most about two ages old while the app is in use.
 *
 * A leaf module with no imports: the server (`src/auth.ts`) and the browser (`./session-refresh.ts`) read one number.
 */

/** Five minutes. Moving it moves how long a second device waits to see a workspace, and how often the claims are read. */
export const MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS = 5 * 60;

/**
 * True when claims read at `readAt` (seconds since the epoch, as the token stores it) are due to be read again at
 * `nowSeconds`. Claims with no read time (a token minted before #12) are due. A read time in the future (a clock moved
 * back) is due too: an age that cannot be trusted is not fresh.
 */
export function claimsAreStale(readAt: number | undefined, nowSeconds: number): boolean {
    if (typeof readAt !== 'number' || !Number.isFinite(readAt)) return true;
    if (readAt > nowSeconds) return true;
    return nowSeconds - readAt >= MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS;
}
