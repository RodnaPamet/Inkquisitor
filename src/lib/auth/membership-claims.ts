/**
 * The membership claims the JWT carries, read from the database.
 *
 * The proxy (`src/proxy.ts`) authorizes `/w/<slug>/…` from these claims with no
 * database hit (`./workspace-gate.ts`), so they are the fast path, not the
 * source of truth: every workspace route re-checks the membership in the
 * database (`getWorkspaceCtx`). Capped at `MAX_JWT_MEMBERSHIPS` so the cookie
 * stays bounded; over the cap `membershipsTruncated` makes the edge defer a
 * slug miss to that server check.
 *
 * Read at sign-in (`applyMembershipClaims`), on an explicit session update, and
 * once they are older than `MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS` on a pass that
 * writes the cookie back (`refreshMembershipClaims`, issue #12). Lifted from
 * inflect-compliance's `applyMembershipClaims` in `src/auth.ts` (see
 * docs/carve-manifest.md), cut to workspaces.
 */
import type { JWT } from 'next-auth/jwt';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { logger } from '@/lib/observability/logger';
import { claimsAreStale } from './claims-age';
import { SessionRevokedError } from './session-revoked';
import { MAX_JWT_MEMBERSHIPS, type MembershipClaim } from './workspace-gate';

export interface MembershipClaims {
    /**
     * The account's STORED address (`User.email`, issue #106 item 6): the session's `email` is this, never the
     * address the provider answered with at sign-in (a linked identity's provider may answer another, an Apple relay
     * address, or one changed at the provider since).
     */
    email: string;
    memberships: MembershipClaim[];
    membershipsTruncated: boolean;
    sessionVersion: number;
}

export async function readMembershipClaims(userId: string): Promise<MembershipClaims | null> {
    return runWithoutRls({ reason: 'auth-identity' }, async (db) => {
        const user = await db.user.findUnique({
            where: { id: userId },
            select: {
                email: true,
                sessionVersion: true,
                memberships: {
                    // A deleted workspace (5.H-a) is no membership to claim.
                    where: { workspace: { deletedAt: null } },
                    orderBy: { createdAt: 'asc' },
                    // One past the cap, so a capped list is a fact, not a guess.
                    take: MAX_JWT_MEMBERSHIPS + 1,
                    // collab-1: the alias a workspace provisioned before A-118 still answers to, so the edge admits an
                    // old link to it (src/lib/workspace/slug-alias.ts).
                    select: { role: true, workspace: { select: { id: true, slug: true, slugAlias: { select: { slug: true } } } } },
                },
            },
        });
        if (!user) return null;
        return {
            email: user.email,
            memberships: user.memberships.slice(0, MAX_JWT_MEMBERSHIPS).map((m) => ({
                slug: m.workspace.slug,
                ...(m.workspace.slugAlias ? { previousSlug: m.workspace.slugAlias.slug } : {}),
                workspaceId: m.workspace.id,
                role: m.role,
            })),
            membershipsTruncated: user.memberships.length > MAX_JWT_MEMBERSHIPS,
            sessionVersion: user.sessionVersion,
        };
    });
}

const nowInSeconds = () => Math.floor(Date.now() / 1000);

/**
 * Write the claims onto `token` at sign-in. A user that no longer exists gets none. The token's `email` becomes the
 * account's stored address, replacing the one NextAuth copied from the provider's profile (issue #106 item 6); with no
 * account it carries none.
 */
export async function applyMembershipClaims(token: JWT, userId: string, nowSeconds: number = nowInSeconds()): Promise<void> {
    const claims = await readMembershipClaims(userId);
    token.userId = userId;
    token.email = claims?.email ?? null;
    token.memberships = claims?.memberships ?? [];
    token.membershipsTruncated = claims?.membershipsTruncated ?? false;
    token.sessionVersion = claims?.sessionVersion ?? 0;
    token.claimsReadAt = nowSeconds;
}

/**
 * What a later pass did with the claims:
 *   fresh         younger than the age; nothing read.
 *   not-written   due, but this pass does not write the cookie back (a server read): nothing read, so a stale cookie
 *                 costs no query on every request. The next session-route pass reads them.
 *   refreshed     read again and written onto the token, with the read time.
 *   unavailable   the read failed: the claims and their read time stand, and the next pass tries again (as a
 *                 database blip lets `verifySession` through, it does not sign anybody out).
 */
export type ClaimsRefreshOutcome = 'fresh' | 'not-written' | 'refreshed' | 'unavailable';

/**
 * A later pass of an existing session (issue #12): re-read the claims when `force` (an explicit session update) or
 * when they are older than the age and the pass writes the cookie back. The rules of the sign-in read hold — the cap
 * and `membershipsTruncated`, deleted workspaces left out (`readMembershipClaims`) — and a refusal is THROWN, never a
 * flag: a user that no longer exists, or a `sessionVersion` above the token's (a revocation that landed after
 * `verifySession` read it), is `SessionRevokedError`. Never lowers the token's version, never adopts a higher one.
 */
export async function refreshMembershipClaims(
    token: JWT,
    options: { force: boolean; writesCookie: boolean; nowSeconds?: number },
    read: (userId: string) => Promise<MembershipClaims | null> = readMembershipClaims,
): Promise<ClaimsRefreshOutcome> {
    const userId = token.userId;
    if (!userId) throw new SessionRevokedError('session_missing');
    const now = options.nowSeconds ?? nowInSeconds();
    if (!options.force) {
        if (!claimsAreStale(token.claimsReadAt, now)) return 'fresh';
        if (!options.writesCookie) return 'not-written';
    }
    let claims: MembershipClaims | null;
    try {
        claims = await read(userId);
    } catch (err) {
        logger.warn('auth.membership_claims_unavailable', { component: 'auth', errorName: err instanceof Error ? err.name : 'unknown' });
        return 'unavailable';
    }
    if (!claims) throw new SessionRevokedError('session_missing');
    if (claims.sessionVersion > (token.sessionVersion ?? 0)) throw new SessionRevokedError('session_version_bumped');
    token.email = claims.email;
    token.memberships = claims.memberships;
    token.membershipsTruncated = claims.membershipsTruncated;
    token.claimsReadAt = now;
    return 'refreshed';
}
