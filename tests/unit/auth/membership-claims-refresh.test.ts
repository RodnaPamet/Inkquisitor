/**
 * Issue #12: the session's membership claims are read again once they are older than
 * MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS — through the REAL `jwt` callback, its database reads stubbed. Fresh claims cost no
 * read; stale ones are read on a pass that writes the cookie back (NextAuth's route) and on no other; an explicit update
 * reads at once; the read keeps the sign-in rules (deleted workspaces left out, the cap and `membershipsTruncated`); a
 * user gone or a bumped `sessionVersion` THROWS; a failed read leaves the claims standing.
 */
import type { JWT } from 'next-auth/jwt';

const findUnique = jest.fn();
jest.mock('@/lib/db/rls-middleware', () => ({
    runWithoutRls: (_opts: unknown, cb: (db: unknown) => unknown) => cb({ user: { findUnique }, account: { findUnique: jest.fn() } }),
}));
const verifySession = jest.fn();
jest.mock('@/lib/security/session-tracker', () => ({
    SESSION_MAX_AGE_SECONDS: 30 * 24 * 60 * 60,
    recordNewSession: jest.fn(),
    revokeSessionBySessionId: jest.fn(),
    verifySession: (...args: unknown[]) => verifySession(...args),
}));
jest.mock('@/lib/audit/user-auth-events', () => ({ recordUserAuthEvent: jest.fn() }));
jest.mock('@/app-layer/usecases/sign-up', () => ({
    resolveSocialSignIn: jest.fn(),
    resolveTestSignIn: jest.fn(),
    UnvouchedEmailError: class extends Error {},
}));

import { authOptions } from '@/auth';
import { CLAIMS_CLOCK_SKEW_TOLERANCE_SECONDS, MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS, claimsAreStale } from '@/lib/auth/claims-age';
import { passWritesSessionCookie, runWritingSessionCookie } from '@/lib/auth/claims-refresh';
import { refreshMembershipClaims } from '@/lib/auth/membership-claims';
import { SessionRevokedError } from '@/lib/auth/session-revoked';
import { MAX_JWT_MEMBERSHIPS } from '@/lib/auth/workspace-gate';

type JwtCallback = (params: { token: JWT; trigger?: 'update' }) => Promise<JWT>;
const jwt = authOptions.callbacks!.jwt as unknown as JwtCallback;

const now = () => Math.floor(Date.now() / 1000);
const membership = (slug: string) => ({ role: 'OWNER', workspace: { id: `ws-${slug}`, slug } });

function tokenReadAt(readAt: number | undefined): JWT {
    return {
        userId: 'user-1',
        userSessionId: 's'.repeat(32),
        sessionVersion: 0,
        email: 'stored@example.com',
        memberships: [{ slug: 'old', workspaceId: 'ws-old', role: 'OWNER' }],
        membershipsTruncated: false,
        claimsReadAt: readAt,
    };
}

const stale = () => now() - MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS - 1;
const fresh = () => now() - 10;

beforeEach(() => {
    findUnique.mockReset();
    findUnique.mockResolvedValue({ email: 'stored@example.com', sessionVersion: 0, memberships: [membership('new')] });
    verifySession.mockReset();
    verifySession.mockResolvedValue({ status: 'active', userId: 'user-1', sessionVersion: 0 });
});

describe('the jwt callback re-reads membership claims by age (#12)', () => {
    it('fresh claims cost no read, on the session route or anywhere else', async () => {
        const token = tokenReadAt(fresh());
        await runWritingSessionCookie(() => jwt({ token }));
        await jwt({ token });
        expect(findUnique).not.toHaveBeenCalled();
        expect(token.memberships).toEqual([{ slug: 'old', workspaceId: 'ws-old', role: 'OWNER' }]);
    });

    it('stale claims are read again on the pass that writes the cookie back, with the read time stored', async () => {
        const token = tokenReadAt(stale());
        const before = now();
        await runWritingSessionCookie(() => jwt({ token }));
        expect(findUnique).toHaveBeenCalledTimes(1);
        expect(token.memberships).toEqual([{ slug: 'new', workspaceId: 'ws-new', role: 'OWNER' }]);
        expect(token.claimsReadAt).toBeGreaterThanOrEqual(before);
        // The address is read with them: the account's stored one (issue #106 item 6).
        expect(findUnique.mock.calls[0][0].select).toMatchObject({ email: true });
        // Now fresh: the next pass reads nothing.
        await runWritingSessionCookie(() => jwt({ token }));
        expect(findUnique).toHaveBeenCalledTimes(1);
    });

    it('stale claims are NOT read on a server read, whose cookie is never written: no query on every request', async () => {
        const token = tokenReadAt(stale());
        for (let i = 0; i < 5; i += 1) await jwt({ token });
        expect(findUnique).not.toHaveBeenCalled();
        expect(token.memberships).toEqual([{ slug: 'old', workspaceId: 'ws-old', role: 'OWNER' }]);
    });

    it('a token from before #12 (no read time) is stale', async () => {
        const token = tokenReadAt(undefined);
        await runWritingSessionCookie(() => jwt({ token }));
        expect(findUnique).toHaveBeenCalledTimes(1);
        expect(typeof token.claimsReadAt).toBe('number');
    });

    it('an explicit update reads at once, fresh or not', async () => {
        const token = tokenReadAt(fresh());
        await jwt({ token, trigger: 'update' });
        expect(findUnique).toHaveBeenCalledTimes(1);
        expect(token.memberships?.map((m) => m.slug)).toEqual(['new']);
    });

    it('the read leaves deleted workspaces out and keeps the cap and the truncated flag', async () => {
        findUnique.mockResolvedValue({
            sessionVersion: 0,
            memberships: Array.from({ length: MAX_JWT_MEMBERSHIPS + 1 }, (_, i) => membership(`w${i}`)),
        });
        const token = tokenReadAt(stale());
        await runWritingSessionCookie(() => jwt({ token }));
        const args = findUnique.mock.calls[0][0] as { select: { memberships: { where: unknown; take: number } } };
        expect(args.select.memberships.where).toEqual({ workspace: { deletedAt: null } });
        expect(args.select.memberships.take).toBe(MAX_JWT_MEMBERSHIPS + 1);
        expect(token.memberships).toHaveLength(MAX_JWT_MEMBERSHIPS);
        expect(token.membershipsTruncated).toBe(true);
    });

    it('a removed membership drops from the claims', async () => {
        findUnique.mockResolvedValue({ sessionVersion: 0, memberships: [] });
        const token = tokenReadAt(stale());
        await runWritingSessionCookie(() => jwt({ token }));
        expect(token.memberships).toEqual([]);
    });

    it('a user gone, or a version bumped after verifySession read it, THROWS — never a flag', async () => {
        findUnique.mockResolvedValue(null);
        await expect(runWritingSessionCookie(() => jwt({ token: tokenReadAt(stale()) }))).rejects.toMatchObject({ reason: 'session_missing' });
        findUnique.mockResolvedValue({ sessionVersion: 1, memberships: [] });
        await expect(runWritingSessionCookie(() => jwt({ token: tokenReadAt(stale()) }))).rejects.toBeInstanceOf(SessionRevokedError);
        await expect(jwt({ token: tokenReadAt(fresh()), trigger: 'update' })).rejects.toMatchObject({ reason: 'session_version_bumped' });
    });

    it('a revoked session still throws before any claims are read', async () => {
        verifySession.mockResolvedValue({ status: 'revoked' });
        await expect(runWritingSessionCookie(() => jwt({ token: tokenReadAt(stale()) }))).rejects.toMatchObject({ reason: 'session_revoked' });
        expect(findUnique).not.toHaveBeenCalled();
    });

    it('a failed read leaves the claims and their read time standing, and the next pass tries again', async () => {
        findUnique.mockRejectedValueOnce(new Error('connection refused'));
        const readAt = stale();
        const token = tokenReadAt(readAt);
        await runWritingSessionCookie(() => jwt({ token }));
        expect(token.memberships?.map((m) => m.slug)).toEqual(['old']);
        expect(token.claimsReadAt).toBe(readAt);
        await runWritingSessionCookie(() => jwt({ token }));
        expect(token.memberships?.map((m) => m.slug)).toEqual(['new']);
    });
});

describe('the pieces', () => {
    it('claimsAreStale: by age; no read time is stale', () => {
        const t = 1_000_000;
        expect(claimsAreStale(t - MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS + 1, t)).toBe(false);
        expect(claimsAreStale(t - MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS, t)).toBe(true);
        expect(claimsAreStale(undefined, t)).toBe(true);
        expect(claimsAreStale(Number.NaN, t)).toBe(true);
    });

    it('claimsAreStale: a read time a little in the future is clock skew (fresh); further ahead is stale', () => {
        const t = 1_000_000;
        expect(CLAIMS_CLOCK_SKEW_TOLERANCE_SECONDS).toBe(60);
        expect(claimsAreStale(t + 1, t)).toBe(false);
        expect(claimsAreStale(t + CLAIMS_CLOCK_SKEW_TOLERANCE_SECONDS, t)).toBe(false);
        expect(claimsAreStale(t + CLAIMS_CLOCK_SKEW_TOLERANCE_SECONDS + 1, t)).toBe(true);
        expect(claimsAreStale(t + 3600, t)).toBe(true);
    });

    it('a web process whose clock is behind the token reads nothing on the session route', async () => {
        const token = tokenReadAt(now() + 30);
        await runWritingSessionCookie(() => jwt({ token }));
        expect(findUnique).not.toHaveBeenCalled();
    });

    it('passWritesSessionCookie is true only inside runWritingSessionCookie, across awaits', async () => {
        expect(passWritesSessionCookie()).toBe(false);
        await runWritingSessionCookie(async () => {
            await Promise.resolve();
            expect(passWritesSessionCookie()).toBe(true);
        });
        expect(passWritesSessionCookie()).toBe(false);
    });

    it('refreshMembershipClaims takes its reader and never adopts the stored version', async () => {
        const token = tokenReadAt(stale());
        const read = jest.fn().mockResolvedValue({ email: 'changed@example.com', memberships: [], membershipsTruncated: false, sessionVersion: 0 });
        await expect(refreshMembershipClaims(token, { force: false, writesCookie: true, nowSeconds: now() }, read)).resolves.toBe('refreshed');
        // A refresh carries the account's stored address onto the token (issue #106 item 6).
        expect(token.email).toBe('changed@example.com');
        expect(read).toHaveBeenCalledWith('user-1');
        await expect(refreshMembershipClaims(token, { force: false, writesCookie: true }, read)).resolves.toBe('fresh');
        await expect(refreshMembershipClaims(tokenReadAt(stale()), { force: false, writesCookie: false }, read)).resolves.toBe('not-written');
        expect(read).toHaveBeenCalledTimes(1);
    });
});
