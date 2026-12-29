/**
 * WHAT THIS PROCESS MAY OFFER THAT A REAL DEPLOYMENT MAY NOT (12.1 creates it with today's rule; 10.3 teaches it the
 * two editions, D69 and D70).
 *
 * `isTestServer` is the one answer to "may something unreleased run here?": outside production, or in a production
 * build whose `APP_URL` and `NEXTAUTH_URL` are BOTH loopback addresses (D13's rule: the end-to-end suite and the DAST
 * run the production build that way). A real host never answers true.
 *
 * Pure, and with no Node-only import, so any module may ask it. It takes the environment as a record and defaults to
 * the process's own: a caller that builds a record by hand can leave out the key that would have said no.
 */
import { isLoopbackUrl } from '@/lib/http/loopback';

export type EditionEnvRecord = Readonly<Record<string, string | undefined>>;

/** Whether this process is a test server or a developer's machine, never a real deployment. */
export function isTestServer(e: EditionEnvRecord = process.env): boolean {
    if (e.NODE_ENV !== 'production') return true;
    return isLoopbackUrl(e.APP_URL) && isLoopbackUrl(e.NEXTAUTH_URL);
}
