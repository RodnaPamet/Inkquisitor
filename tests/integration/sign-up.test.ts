/**
 * A first sign-in creates a person, their workspace (with its data key) and their OWNER membership — and records it —
 * in ONE transaction: all of it or none of it. SIGN-IN IS SOCIAL ONLY (owner decision 2026-12-10): an address counts
 * only when its provider vouches for it, an unvouched sign-in is refused and never linked, and two providers are one
 * person only by the same vouched address.
 */
import type { JWT } from 'next-auth/jwt';
import type { Account, User } from 'next-auth';
import * as auditWriter from '@/lib/audit/audit-writer';
import { prisma } from '@/lib/db';
import { authOptions, signInOptions } from '@/auth';
import { resolveSocialSignIn, resolveTestSignIn, provisionAccountWithWorkspace, UnvouchedEmailError, type SocialIdentity } from '@/app-layer/usecases/sign-up';
import { unwrapDek } from '@/lib/security/workspace-keys';
import { SessionRevokedError } from '@/lib/auth/session-revoked';
import { recordNewSession } from '@/lib/security/session-tracker';
import Redis from 'ioredis';
import { RedisRunStore } from '@/lib/security/prose-check-rate-limit';
import { SignUpBudget, SignUpThrottledError, closeSignUpBudget, reserveSignUp } from '@/lib/security/sign-up-rate-limit';
import { closeRedisClient } from '@/lib/redis';
import { createAccount, uniqueEmail } from '../helpers/workspaces';
import { testRedisUrl } from '../helpers/test-redis';

const redisClients: Redis[] = [];
afterAll(async () => {
    for (const c of redisClients) await closeRedisClient(c);
    await closeSignUpBudget();
    await prisma.$disconnect();
});

const noMail = { welcome: async () => undefined };
const pid = (p: string) => `${p}-${Math.random().toString(36).slice(2)}`;

function everythingFor(email: string) {
    return prisma.user.findUnique({ where: { email }, include: { memberships: { include: { workspace: true } }, accounts: true } });
}

const google = (email: string, over: Partial<SocialIdentity> = {}): SocialIdentity => ({ provider: 'google', providerAccountId: pid('g'), profile: { email, email_verified: true }, ...over });
const microsoft = (email: string, over: Partial<SocialIdentity> = {}): SocialIdentity => ({ provider: 'azure-ad', providerAccountId: pid('ms'), profile: { email, xms_edov: true }, ...over });
const apple = (email: string, over: Partial<SocialIdentity> = {}): SocialIdentity => ({ provider: 'apple', providerAccountId: pid('ap'), profile: { email, email_verified: 'true' }, ...over });

describe('a first sign-in', () => {
    it('creates the user, the workspace with a data key, the OWNER membership, the provider link and three audit rows', async () => {
        const email = uniqueEmail('signup');
        const identity = google(`  ${email.toUpperCase()} `, { name: 'Ada Quill' });
        const res = await resolveSocialSignIn(identity, noMail);
        expect(res.outcome).toBe('created');

        const user = await everythingFor(email);
        expect(user).not.toBeNull();
        expect(user!.id).toBe(res.userId);
        expect(user!.email).toBe(email); // normalised: trimmed, lower-cased
        expect(user!.name).toBe('Ada Quill');
        expect(user!.emailVerified).not.toBeNull(); // the provider proved it
        expect(user!.accounts.map((a) => [a.provider, a.providerAccountId])).toEqual([['google', identity.providerAccountId]]);
        expect(user!.memberships).toHaveLength(1);
        const [membership] = user!.memberships;
        expect(membership.role).toBe('OWNER');
        expect(membership.workspace.name).toBe("Ada Quill's workspace");
        // The name is the workspace's display name only: its slug, which every path and log line carries, names nobody (A-118).
        expect(membership.workspace.slug).toMatch(/^workspace-[0-9a-f]{6}$/);

        // The data key is stored wrapped (a v1: envelope under the master KEK) and unwraps to 32 bytes.
        expect(membership.workspace.encryptedDek).toMatch(/^v1:/);
        expect(unwrapDek(membership.workspace.encryptedDek!)).toHaveLength(32);

        const audit = await prisma.auditLog.findMany({ where: { workspaceId: membership.workspace.id }, orderBy: { createdAt: 'asc' } });
        expect(audit.map((r) => r.action)).toEqual(['USER_SIGNED_UP', 'WORKSPACE_CREATED', 'MEMBERSHIP_CREATED']);
        expect(audit.every((r) => r.actorUserId === user!.id)).toBe(true);
        expect(audit[0].detailsJson).toMatchObject({ method: 'google' });
        // Ids and codes only: nothing the person typed.
        expect(JSON.stringify(audit.map((r) => r.detailsJson))).not.toMatch(/Ada|Quill|@/);

        // The second sign-in resolves through the link, whatever the provider says of the address that day.
        expect(await resolveSocialSignIn({ ...identity, profile: { email: 'someone-else@example.test', email_verified: false } }, noMail)).toEqual({ userId: user!.id, outcome: 'existing' });
        expect(await prisma.user.count({ where: { email } })).toBe(1);
    });

    it('is atomic: a failure on the last write leaves no user, workspace, membership or link behind', async () => {
        const email = uniqueEmail('atomic');
        const identity = microsoft(email);
        const spy = jest.spyOn(auditWriter, 'appendAuditEntryWithin');
        let calls = 0;
        spy.mockImplementation(async (...args) => {
            calls += 1;
            if (calls === 3) throw new Error('injected failure on the MEMBERSHIP_CREATED row');
            return jest.requireActual<typeof auditWriter>('@/lib/audit/audit-writer').appendAuditEntryWithin(...args);
        });
        try {
            await expect(resolveSocialSignIn(identity, noMail)).rejects.toThrow(/injected failure/);
        } finally {
            spy.mockRestore();
        }
        expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
        expect(await prisma.account.findUnique({ where: { provider_providerAccountId: { provider: 'azure-ad', providerAccountId: identity.providerAccountId } } })).toBeNull();
        expect(await prisma.workspace.findFirst({ where: { name: `${email.split('@')[0]}'s workspace` } })).toBeNull();
    });

    it('strips control characters from the name (#17: a raw NUL was a 500)', async () => {
        const email = uniqueEmail('nul');
        await resolveSocialSignIn(google(email, { name: 'Ada\u0000 Love\u0007lace\n' }), noMail);
        const user = await everythingFor(email);
        expect(user!.name).toBe('Ada Lovelace');
        expect(user!.memberships[0].workspace.name).toBe("Ada Lovelace's workspace");
        // A name of nothing but controls falls back to the address's local part.
        const other = uniqueEmail('nul2');
        await resolveSocialSignIn(google(other, { name: '\u0000' }), noMail);
        const second = await everythingFor(other);
        expect(second!.name).toBeNull();
        expect(second!.memberships[0].workspace.name).toBe(`${other.split('@')[0]}'s workspace`.slice(0, 80));
    });

    it('gives a second workspace with the same name its own slug', async () => {
        const name = `Same Name ${Date.now()}`;
        const first = await createAccount({ workspaceName: name });
        const second = await createAccount({ workspaceName: name });
        expect(second.workspaceSlug).not.toBe(first.workspaceSlug);
        for (const slug of [first.workspaceSlug, second.workspaceSlug]) expect(slug).toMatch(/^workspace-[0-9a-f]{6}$/);
    });

    it('never puts the person in the slug, whether it comes from their name or their address (A-118)', async () => {
        const local = `jane-doe-${Math.random().toString(36).slice(2, 8)}`;
        const fromName = await resolveSocialSignIn(google(uniqueEmail('slug'), { name: 'Jane Doe' }), noMail);
        const fromAddress = await resolveSocialSignIn(google(`${local}@example.test`, { name: '' }), noMail);
        for (const { userId } of [fromName, fromAddress]) {
            const membership = await prisma.workspaceMembership.findFirstOrThrow({ where: { userId }, select: { workspace: { select: { slug: true, name: true } } } });
            expect(membership.workspace.slug).toMatch(/^workspace-[0-9a-f]{6}$/);
            expect(membership.workspace.slug).not.toMatch(/jane|doe/);
        }
        // The display name still says whose workspace it is.
        const named = await prisma.workspaceMembership.findFirstOrThrow({ where: { userId: fromAddress.userId }, select: { workspace: { select: { name: true } } } });
        expect(named.workspace.name).toBe(`${local}'s workspace`);
    });
});

describe('an address counts only when its provider vouches for it', () => {
    it.each<[string, (email: string) => SocialIdentity]>([
        ['Google says email_verified false', (e) => google(e, { profile: { email: e, email_verified: false } })],
        ['Google says it as the string "true"', (e) => google(e, { profile: { email: e, email_verified: 'true' } })],
        ['Google says nothing', (e) => google(e, { profile: { email: e } })],
        ['Microsoft sends a plain email (settable by any directory admin on the common endpoint)', (e) => microsoft(e, { profile: { email: e } })],
        ['Microsoft says xms_edov false', (e) => microsoft(e, { profile: { email: e, xms_edov: false } })],
        ['Microsoft sends email_verified, which is not its claim', (e) => microsoft(e, { profile: { email: e, email_verified: true } })],
        ['Microsoft offers only a preferred_username', (e) => microsoft(e, { profile: { preferred_username: e, xms_edov: true } })],
        ['Apple says email_verified false', (e) => apple(e, { profile: { email: e, email_verified: 'false' } })],
        ['Apple says nothing', (e) => apple(e, { profile: { email: e } })],
        ['the provider sends no address', (e) => google(e, { profile: { email_verified: true } })],
        ['the provider sends no profile', (e) => google(e, { profile: null })],
        ['the address is not one', (e) => google(e, { profile: { email: 'not an address', email_verified: true } })],
    ])('refuses and creates nothing: %s', async (_name, make) => {
        const email = uniqueEmail('unvouched');
        const identity = make(email);
        await expect(resolveSocialSignIn(identity, noMail)).rejects.toBeInstanceOf(UnvouchedEmailError);
        expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
        expect(await prisma.account.findUnique({ where: { provider_providerAccountId: { provider: identity.provider, providerAccountId: identity.providerAccountId } } })).toBeNull();
    });

    it('an unvouched sign-in is NEVER linked to the account that holds the address', async () => {
        const email = uniqueEmail('victim');
        const victim = await resolveSocialSignIn(google(email), noMail);
        const attacker = microsoft(email, { profile: { email } }); // a directory admin set this address
        await expect(resolveSocialSignIn(attacker, noMail)).rejects.toBeInstanceOf(UnvouchedEmailError);
        expect(await prisma.account.findMany({ where: { userId: victim.userId }, select: { provider: true } })).toEqual([{ provider: 'google' }]);
        expect(await prisma.account.findUnique({ where: { provider_providerAccountId: { provider: 'azure-ad', providerAccountId: attacker.providerAccountId } } })).toBeNull();
    });

    it('Microsoft with xms_edov and Apple (a relay address too) are accepted', async () => {
        const ms = uniqueEmail('ms');
        expect((await resolveSocialSignIn(microsoft(ms, { profile: { email: ms, xms_edov: 'true' } }), noMail)).outcome).toBe('created');
        const relay = `${Math.random().toString(36).slice(2)}@privaterelay.appleid.com`;
        expect((await resolveSocialSignIn(apple(relay, { profile: { email: relay, email_verified: true, is_private_email: 'true' } }), noMail)).outcome).toBe('created');
        expect((await everythingFor(relay))!.emailVerified).not.toBeNull();
    });

    it('an unknown provider is refused', async () => {
        await expect(resolveSocialSignIn({ ...google(uniqueEmail()), provider: 'github' as never }, noMail)).rejects.toThrow(/Unknown sign-in provider/);
    });
});

describe('linking across providers', () => {
    it('LINKS a second provider only by the same vouched address: one account, two links, sessions kept', async () => {
        const email = uniqueEmail('link');
        const first = await resolveSocialSignIn(google(email), noMail);
        await recordNewSession({ userId: first.userId, headers: null });
        const before = await prisma.user.findUniqueOrThrow({ where: { id: first.userId } });

        const second = await resolveSocialSignIn(microsoft(email.toUpperCase()), noMail);
        expect(second).toEqual({ userId: first.userId, outcome: 'linked' });
        const third = await resolveSocialSignIn(apple(email), noMail);
        expect(third).toEqual({ userId: first.userId, outcome: 'linked' });

        const user = await everythingFor(email);
        expect(user!.accounts.map((a) => a.provider).sort()).toEqual(['apple', 'azure-ad', 'google']);
        expect(user!.memberships).toHaveLength(1);
        expect(user!.sessionVersion).toBe(before.sessionVersion);
        expect(await prisma.userSession.count({ where: { userId: first.userId, revokedAt: null } })).toBe(1);
        const audit = await prisma.auditLog.findMany({ where: { workspaceId: user!.memberships[0].workspaceId, action: 'ACCOUNT_LINKED' } });
        expect(audit.map((a) => (a.detailsJson as { provider: string }).provider).sort()).toEqual(['apple', 'azure-ad']);
    });

    it('a different address is a different account, never linked', async () => {
        const a = await resolveSocialSignIn(google(uniqueEmail('one')), noMail);
        const b = await resolveSocialSignIn(microsoft(uniqueEmail('two')), noMail);
        expect(b.userId).not.toBe(a.userId);
        expect(b.outcome).toBe('created');
    });

    it('CLAIMS an account from before whose address nobody proved: every session is signed out', async () => {
        const email = uniqueEmail('claim');
        // An account as a password sign-up left it, when there was one: an unproved address.
        await provisionAccountWithWorkspace({ email, name: null, emailVerified: null, workspaceName: 'Claimed', method: 'test-sign-in' });
        const before = await prisma.user.findUniqueOrThrow({ where: { email } });
        await recordNewSession({ userId: before.id, headers: null });

        const res = await resolveSocialSignIn(google(email), noMail);
        expect(res).toEqual({ userId: before.id, outcome: 'claimed' });
        const after = await prisma.user.findUniqueOrThrow({ where: { email } });
        expect(after.emailVerified).not.toBeNull();
        expect(after.sessionVersion).toBe(before.sessionVersion + 1);
        expect(await prisma.userSession.count({ where: { userId: before.id, revokedAt: null } })).toBe(0);
        expect(await prisma.auditLog.count({ where: { actorUserId: before.id, action: 'ACCOUNT_CLAIMED' } })).toBe(1);
    });

    it('two first sign-ins of one identity at once make one account', async () => {
        const email = uniqueEmail('race');
        const identity = google(email);
        const results = await Promise.all([resolveSocialSignIn(identity, noMail), resolveSocialSignIn(identity, noMail)]);
        expect(new Set(results.map((r) => r.userId)).size).toBe(1);
        expect(await prisma.user.count({ where: { email } })).toBe(1);
    });

    it('two PROVIDERS\' first sign-ins for one new address at once make one account with both links, and neither fails', async () => {
        for (let i = 0; i < 4; i++) {
            const email = uniqueEmail('two-providers');
            const results = await Promise.all([resolveSocialSignIn(google(email), noMail), resolveSocialSignIn(apple(email), noMail), resolveSocialSignIn(microsoft(email), noMail)]);
            expect(new Set(results.map((r) => r.userId)).size).toBe(1);
            const all = await everythingFor(email);
            expect(all!.accounts.map((a) => a.provider).sort()).toEqual(['apple', 'azure-ad', 'google']);
            expect(all!.memberships).toHaveLength(1);
        }
    });
});

describe('the NextAuth configuration', () => {
    type SignInCallback = (params: { user: User; account: Account | null; profile?: Record<string, unknown> }) => Promise<boolean | string>;
    type JwtCallback = (params: { token: JWT; user?: User; account?: Account | null; trigger?: 'signIn' | 'signUp' | 'update' }) => Promise<JWT>;
    const signIn = authOptions.callbacks!.signIn as unknown as SignInCallback;
    const jwt = authOptions.callbacks!.jwt as unknown as JwtCallback;
    const oauth = (provider: string, providerAccountId: string): Account => ({ provider, type: 'oauth', providerAccountId });

    it('registers no password provider: under Jest, where nothing is configured, no provider at all', () => {
        expect(authOptions.providers.map((p) => p.id)).toEqual([]);
        expect(signInOptions()).toEqual({ providers: [], testSignIn: false });
    });

    it('an unvouched sign-in is sent back to the sign-in page with a fixed code; a vouched one gets a session', async () => {
        const email = uniqueEmail('cb');
        const id = pid('ms');
        expect(await signIn({ user: { id, email }, account: oauth('azure-ad', id), profile: { email } })).toBe('/login?error=EmailNotVerified');
        expect(await prisma.user.findUnique({ where: { email } })).toBeNull();

        expect(await signIn({ user: { id, email }, account: oauth('azure-ad', id), profile: { email, xms_edov: true, name: 'Cal' } })).toBe(true);
        const user = await prisma.user.findUniqueOrThrow({ where: { email } });
        const token = await jwt({ token: { email, sub: id }, user: { id, email }, account: oauth('azure-ad', id), trigger: 'signIn' });
        expect(token.userId).toBe(user.id);
        expect(token.provider).toBe('azure-ad');
        expect(await prisma.userSession.count({ where: { userId: user.id, revokedAt: null } })).toBe(1);

        // "Sign out everywhere" still ends it: a bumped sessionVersion refuses the token on its next pass.
        await prisma.user.update({ where: { id: user.id }, data: { sessionVersion: { increment: 1 } } });
        await expect(jwt({ token: { ...token } })).rejects.toBeInstanceOf(SessionRevokedError);
    });

    it('a provider it does not know, a credentials sign-in and the test sign-in (not enabled here) are all refused', async () => {
        const account = await createAccount();
        const user = { id: account.userId, email: account.email };
        expect(await signIn({ user, account: oauth('github', 'x') })).toBe(false);
        expect(await signIn({ user, account: { provider: 'credentials', type: 'credentials', providerAccountId: account.userId } })).toBe(false);
        expect(await signIn({ user, account: { provider: 'test-sign-in', type: 'credentials', providerAccountId: account.userId } })).toBe(false);
        expect(await signIn({ user, account: null })).toBe(false);
        // And the jwt callback mints nothing for them, even handed a real user id.
        for (const provider of ['credentials', 'test-sign-in', 'github']) {
            await expect(jwt({ token: { sub: account.userId }, user, account: { provider, type: 'credentials', providerAccountId: account.userId }, trigger: 'signIn' })).rejects.toThrow(/resolved to no account/);
        }
        expect(await prisma.userSession.count({ where: { userId: account.userId } })).toBe(0);
    });
});

describe('the test sign-in (a loopback test server only)', () => {
    it('finds the account by address or provisions one, linking no provider', async () => {
        const email = uniqueEmail('test-in');
        const first = await resolveTestSignIn({ email: ` ${email.toUpperCase()} `, name: 'Tess' }, noMail);
        expect(first).toMatchObject({ email, name: 'Tess', outcome: 'created' });
        const again = await resolveTestSignIn({ email }, noMail);
        expect(again).toMatchObject({ userId: first.userId, outcome: 'existing' });
        const user = await everythingFor(email);
        expect(user!.accounts).toEqual([]);
        expect(user!.memberships.map((m) => m.role)).toEqual(['OWNER']);
        const audit = await prisma.auditLog.findMany({ where: { workspaceId: user!.memberships[0].workspaceId, action: 'USER_SIGNED_UP' } });
        expect(audit[0].detailsJson).toMatchObject({ method: 'test-sign-in' });
    });

    it('refuses what is not an address', async () => {
        await expect(resolveTestSignIn({ email: 'nope' }, noMail)).rejects.toMatchObject({ details: { reason: 'EMAIL_INVALID' } });
        await expect(resolveTestSignIn({ email: '' }, noMail)).rejects.toMatchObject({ details: { reason: 'EMAIL_INVALID' } });
    });
});

describe('sign-up throttling (7.H-a, roadmap 7.H item 4)', () => {
    /** A budget over the real Redis script, the hour held to `max` new accounts, never bypassed. */
    function sharedBudget(max: number): SignUpBudget {
        const c = new Redis(testRedisUrl(), { maxRetriesPerRequest: 1, connectionName: 'inkquisitor-test-sign-up-budget' });
        redisClients.push(c);
        return new SignUpBudget(new RedisRunStore(c, `inkq:test-sign-ups:${process.pid}:${Date.now()}:`), { maxAttempts: max, windowMs: 60 * 60_000 });
    }
    const throttled = (budget: SignUpBudget, clientKey: string) => ({ ...noMail, clientKey, reserveSignUp: (key: string) => reserveSignUp(key, { budget, bypass: () => false }) });

    it('refuses a NEW account past the address’s hour, before anything is written; another address has its own', async () => {
        const budget = sharedBudget(2);
        const deps = throttled(budget, '203.0.113.7');
        expect((await resolveSocialSignIn(google(uniqueEmail('t1')), deps)).outcome).toBe('created');
        expect((await resolveSocialSignIn(apple(uniqueEmail('t2')), deps)).outcome).toBe('created');

        const third = uniqueEmail('t3');
        const err = await resolveSocialSignIn(google(third), deps).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(SignUpThrottledError);
        expect((err as SignUpThrottledError).status).toBe(429);
        expect((err as SignUpThrottledError).details).toMatchObject({ reason: 'SIGN_UP_THROTTLED' });
        expect((err as SignUpThrottledError).retryAfterMs).toBeGreaterThan(0);
        expect(await everythingFor(third)).toBeNull();

        expect((await resolveSocialSignIn(google(uniqueEmail('t4')), throttled(budget, '198.51.100.9'))).outcome).toBe('created');
    });

    it('never charges or refuses an existing account: a return, a linked provider and a test sign-in by address all pass', async () => {
        const budget = sharedBudget(1);
        const deps = throttled(budget, '203.0.113.50');
        const email = uniqueEmail('known');
        const identity = google(email);
        expect((await resolveSocialSignIn(identity, deps)).outcome).toBe('created');
        // The hour is now spent for this address; everything below resolves an account that exists.
        for (let i = 0; i < 3; i++) expect((await resolveSocialSignIn(identity, deps)).outcome).toBe('existing');
        expect((await resolveSocialSignIn(microsoft(email), deps)).outcome).toBe('linked');
        expect((await resolveTestSignIn({ email }, deps)).outcome).toBe('existing');
        // A new one is still refused: the reservations above were never made.
        await expect(resolveSocialSignIn(google(uniqueEmail('new')), deps)).rejects.toBeInstanceOf(SignUpThrottledError);
    });

    it('the test sign-in is never charged: a sixth new test account in the hour is made while a sixth social one is refused', async () => {
        const budget = sharedBudget(5);
        const deps = throttled(budget, '203.0.113.90');
        for (let i = 0; i < 6; i++) expect((await resolveTestSignIn({ email: uniqueEmail(`test-${i}`) }, deps)).outcome).toBe('created');
        for (let i = 0; i < 5; i++) expect((await resolveSocialSignIn(google(uniqueEmail(`social-${i}`)), deps)).outcome).toBe('created');
        const sixth = uniqueEmail('social-5');
        await expect(resolveSocialSignIn(google(sixth), deps)).rejects.toBeInstanceOf(SignUpThrottledError);
        expect(await everythingFor(sixth)).toBeNull();
    });

    it('the sign-in callback sends a refused sign-up back to the sign-in page with its own code', async () => {
        const signIn = authOptions.callbacks!.signIn as unknown as (p: { user: User; account: Account | null; profile?: Record<string, unknown> }) => Promise<boolean | string>;
        const before = process.env.RATE_LIMIT_ENABLED;
        process.env.RATE_LIMIT_ENABLED = '1';
        await closeSignUpBudget();
        try {
            // Outside a request the client is the shared `unknown` bucket: five new accounts, then the refusal.
            const results: Array<boolean | string> = [];
            for (let i = 0; i < 6; i++) {
                const email = uniqueEmail(`cb-throttle-${i}`);
                const id = pid('g');
                results.push(await signIn({ user: { id, email }, account: { provider: 'google', type: 'oauth', providerAccountId: id }, profile: { email, email_verified: true } }));
            }
            expect(results).toEqual([true, true, true, true, true, '/login?error=SignUpThrottled']);
        } finally {
            if (before === undefined) delete process.env.RATE_LIMIT_ENABLED;
            else process.env.RATE_LIMIT_ENABLED = before;
            await closeSignUpBudget();
        }
    });
});
