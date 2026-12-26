/**
 * Sign-up and sign-in resolve to an account here. SIGN-IN IS SOCIAL ONLY (owner decision 2026-12-10, D44): Google,
 * Microsoft or Apple. There is no email-and-password path: no sign-up form, no password sign-in, no reset.
 *
 *   resolveSocialSignIn   the `signIn` callback (src/auth.ts). REFUSES a sign-in whose provider does not vouch for
 *                         the address (`oauthEmailIsVerified`); answers the account already linked to this provider
 *                         identity; links the identity to the account that holds the same vouched address; or
 *                         provisions a new account with its workspace (D4: one workspace per author, as its OWNER).
 *   resolveTestSignIn     the TEST sign-in (`AUTH_TEST_SIGN_IN=1`, a loopback test server only:
 *                         src/lib/auth/social-providers.ts). The same resolution by address, with no provider and no
 *                         proof, so the suites and a local machine have a way in without a real provider.
 *
 * LINKING. Two provider identities are the same person only when both providers vouch for the SAME address (trimmed,
 * lower-cased): the second one is linked to the first one's account. Nothing else links an identity to an account.
 *
 * AN ACCOUNT FROM BEFORE (a password sign-up, when there was one). Its password hash was cleared by migration
 * 20261219160000 and the client no longer knows the column (#106 item 7). Such an account's address was never proved,
 * so the first vouched sign-in for it CLAIMS the account: every session is signed out (`sessionVersion`), the address
 * is marked verified, and ACCOUNT_CLAIMED is audited. An account whose address was
 * already proved is simply linked (ACCOUNT_LINKED).
 *
 * `provisionAccountWithWorkspace` is ONE transaction. As the owning role it creates the user (and the provider link)
 * and the workspace with its data key (`createWorkspaceWithDek`); then it switches the same transaction into the new
 * workspace's row-level security (`bindWorkspaceInTransaction`) and writes the OWNER membership and the audit rows
 * (USER_SIGNED_UP, WORKSPACE_CREATED, MEMBERSHIP_CREATED) as app_user, under the policies a running request is under.
 * Any failure rolls all of it back: there is never a user without a workspace, a workspace without an owner or a key,
 * or an unrecorded sign-up. `tests/integration/sign-up.test.ts` holds that.
 *
 * SIGN-UP THROTTLING (Phase 7.H-a): a NEW account is reserved against its client address's hour (five an hour,
 * `SIGN_UP_LIMIT`) before it is provisioned, and refused `SignUpThrottledError` past it; an existing account, a
 * linked provider, a claim and the test sign-in are never charged (`src/lib/security/sign-up-rate-limit.ts`).
 *
 * Every new account is sent the welcome email (the `account-email` job). Its address is proved by the provider, so
 * there is no confirmation step.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { appendAuditEntryWithin } from '@/lib/audit/audit-writer';
import { recordUserAuthEvent } from '@/lib/audit/user-auth-events';
import { runWithDbContext } from '@/lib/db/db-context';
import { bindWorkspaceInTransaction, runWithoutRls, type PrismaTx } from '@/lib/db/rls-middleware';
import { workspaceKeys } from '@/lib/db';
import { normaliseEmail, looksLikeEmail } from '@/lib/auth/email-address';
import { oauthEmailIsVerified, oauthEmailOf } from '@/lib/auth/oauth-email-trust';
import { SOCIAL_PROVIDER_IDS, TEST_SIGN_IN_PROVIDER_ID, type SocialProviderId } from '@/lib/auth/social-providers';
import { ConflictError, ForbiddenError, ValidationError } from '@/lib/errors/types';
import { requestClientKey, reserveSignUp } from '@/lib/security/sign-up-rate-limit';
import { cleanLine } from '@/lib/text-utils';
import { MembershipRepository } from '@/app-layer/repositories/membership.repository';
import { UserRepository } from '@/app-layer/repositories/user.repository';
import { createWorkspaceWithDek } from '@/app-layer/repositories/workspace.repository';
import { enqueueAccountEmail } from './account-email';

/** How an account was made (the audit row's `method`). */
export type SignUpMethod = SocialProviderId | typeof TEST_SIGN_IN_PROVIDER_ID;

export interface ProvisionedAccount {
    userId: string;
    workspaceId: string;
    workspaceSlug: string;
}

// ─── Slugs ──────────────────────────────────────────────────────────

const SLUG_MAX = 40;

/** A URL-safe slug from free text: lower-case ASCII letters, digits and single hyphens. */
export function slugify(text: string): string {
    const slug = text
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, SLUG_MAX)
        .replace(/-+$/g, '');
    return slug.length >= 2 ? slug : 'workspace';
}

function withSuffix(base: string): string {
    return `${base.slice(0, SLUG_MAX - 7)}-${randomBytes(3).toString('hex')}`;
}

/**
 * Every workspace's slug is this word and a random suffix (`workspace-3fa9c1`), NEVER the workspace's name (audit
 * A-118). The name is "<who>'s workspace", from the provider's display name or the address's local part, and a slug is
 * in every path: the request log's `route`, the span's `http.route`, Sentry's route tag and the return addresses handed
 * to Stripe. The name stays the workspace's display name, which no path carries.
 *
 * WORKSPACES FROM BEFORE A-118 (collab-1): their slug was `slugify(name)` (`ada-quill-s-workspace`). Migration
 * 20261226050000 renamed each to a neutral slug and kept the old one as its alias, which an old link still reaches
 * (src/lib/workspace/slug-alias.ts); and the database rewrites a name-derived slug any writer gives it (trigger
 * `workspace_slug_neutral`), so an older release during the roll, or after a rollback, provisions a neutral one too.
 */
export const PROVISIONED_SLUG_BASE = 'workspace';

function isUniqueViolation(err: unknown, field: string): boolean {
    if (typeof err !== 'object' || err === null || (err as { code?: unknown }).code !== 'P2002') return false;
    const target = (err as { meta?: { target?: unknown } }).meta?.target;
    if (Array.isArray(target)) return target.includes(field);
    if (typeof target === 'string') return target.includes(field);
    // Driver-adapter errors may not name the target; the caller decides by what it checked.
    return true;
}

// ─── The one provisioning path ──────────────────────────────────────

export interface ProvisionInput {
    email: string;
    name: string | null;
    /** When the address was proved: now, for a vouched sign-in. Null only for a fixture of an account from before. */
    emailVerified: Date | null;
    image?: string | null;
    workspaceName: string;
    /** A provider identity to link in the same transaction. */
    link?: { provider: SocialProviderId; providerAccountId: string };
    /** How the account was made (the audit row). */
    method: SignUpMethod;
    requestId?: string;
}

async function provisionOnce(input: ProvisionInput, slug: string, requestId: string): Promise<ProvisionedAccount> {
    return runWithoutRls({ reason: 'workspace-creation' }, (client) =>
        client.$transaction(async (tx) => {
            const user = await UserRepository.create(tx, {
                email: input.email,
                name: input.name,
                emailVerified: input.emailVerified,
                image: input.image ?? null,
            });
            if (input.link) {
                await UserRepository.linkAccount(tx, {
                    userId: user.id,
                    provider: input.link.provider,
                    providerAccountId: input.link.providerAccountId,
                    type: 'oauth',
                });
            }
            const { workspace, dek } = await createWorkspaceWithDek(tx, { name: input.workspaceName, slug });
            // The key travels in the database context, so the encryption
            // extension never looks it up: the workspace is not committed for
            // the key manager's own connection to read, and that lookup would
            // need a second connection while this transaction holds one. It is
            // also primed for the requests that follow; a rollback leaves a
            // cached key for an id that will never exist, which is harmless.
            workspaceKeys.prime(workspace.id, dek);

            await bindWorkspaceInTransaction(tx, { workspaceId: workspace.id, requestId });
            await runWithDbContext({ workspaceId: workspace.id, actorUserId: user.id, requestId, source: 'workspace', deks: { primary: dek, previous: null } }, async () => {
                const membership = await MembershipRepository.create(tx, { workspaceId: workspace.id, userId: user.id, role: 'OWNER' });
                await writeSignUpAudit(tx, {
                    workspaceId: workspace.id,
                    userId: user.id,
                    membershipId: membership.id,
                    method: input.method,
                    requestId,
                });
            });
            return { userId: user.id, workspaceId: workspace.id, workspaceSlug: workspace.slug };
        }),
    );
}

async function writeSignUpAudit(
    tx: PrismaTx,
    ids: { workspaceId: string; userId: string; membershipId: string; method: SignUpMethod; requestId: string },
): Promise<void> {
    const base = { workspaceId: ids.workspaceId, actorUserId: ids.userId, actorType: 'USER' as const, requestId: ids.requestId };
    await appendAuditEntryWithin(tx, { ...base, action: 'USER_SIGNED_UP', entityType: 'User', entityId: ids.userId, detailsJson: { method: ids.method } });
    await appendAuditEntryWithin(tx, { ...base, action: 'WORKSPACE_CREATED', entityType: 'Workspace', entityId: ids.workspaceId, detailsJson: {} });
    await appendAuditEntryWithin(tx, {
        ...base,
        action: 'MEMBERSHIP_CREATED',
        entityType: 'WorkspaceMembership',
        entityId: ids.membershipId,
        detailsJson: { userId: ids.userId, role: 'OWNER' },
    });
}

/**
 * Create a person, their workspace (with its data key) and their OWNER
 * membership, atomically. The slug is neutral (`PROVISIONED_SLUG_BASE` and a
 * random suffix, never the person's name); another suffix is drawn when one is
 * taken.
 */
export async function provisionAccountWithWorkspace(input: ProvisionInput): Promise<ProvisionedAccount> {
    const requestId = input.requestId ?? randomUUID();
    const base = PROVISIONED_SLUG_BASE;
    let slug = withSuffix(base);
    for (let attempt = 0; ; attempt++) {
        try {
            return await provisionOnce(input, slug, requestId);
        } catch (err) {
            if (isUniqueViolation(err, 'email')) {
                const taken = await runWithoutRls({ reason: 'auth-identity' }, (db) => UserRepository.findByEmail(db, input.email));
                if (taken) throw new ConflictError('An account with this email already exists.', { reason: 'EMAIL_ALREADY_REGISTERED' });
            }
            if (attempt < 3 && isUniqueViolation(err, 'slug')) {
                slug = withSuffix(base);
                continue;
            }
            throw err;
        }
    }
}

// ─── Social sign-in ─────────────────────────────────────────────────

/** A person's name as an account keeps it: one line, bounded. */
const NAME_MAX = 120;
/** RFC 5321's bound on an address. */
const EMAIL_MAX = 254;

function defaultWorkspaceName(name: string | null, email: string): string {
    const who = name || cleanLine(email.split('@')[0] ?? '') || 'My';
    return `${who}'s workspace`.slice(0, 80);
}

function cleanName(name: string | null | undefined): string | null {
    return (typeof name === 'string' && cleanLine(name).slice(0, NAME_MAX)) || null;
}

export interface SocialIdentity {
    provider: SocialProviderId;
    /** The provider's stable id for this person (`Account.providerAccountId`). */
    providerAccountId: string;
    /** The provider's ID-token claims: the address and what the provider says of it are read from here. */
    profile: Readonly<Record<string, unknown>> | null | undefined;
    name?: string | null;
    image?: string | null;
}

export type SignInOutcome = 'existing' | 'linked' | 'claimed' | 'created';

export interface SignInDeps {
    requestId?: string;
    /**
     * The client address the sign-up throttle charges a NEW account to (7.H-a). Defaults to the request's own
     * (`requestClientKey`: the rate-limit tiers' address, never a client-chosen value).
     */
    clientKey?: string;
    /** Reserve one new account for the client key, or throw `SignUpThrottledError`. Defaults to `reserveSignUp`. */
    reserveSignUp?: (clientKey: string) => Promise<void>;
    /** Queue the welcome email. Defaults to the `account-email` job; tests pass a recorder. */
    welcome?: (userId: string) => Promise<unknown>;
}

/** The provider did not vouch for the address (or sent none): the sign-in is refused, nothing linked or created. */
export class UnvouchedEmailError extends ForbiddenError {
    constructor(readonly provider: SocialProviderId) {
        super('The sign-in provider did not verify this email address.', { reason: 'EMAIL_NOT_VOUCHED', provider });
    }
}

/**
 * Resolve an account by an address SOMEBODY PROVED (a provider vouched, or the test sign-in on a loopback server):
 * link `link` to the account that holds it (claiming one whose address was never proved), or provision a new account
 * with its workspace.
 */
async function resolveByProvedEmail(
    input: { email: string; name: string | null; image: string | null; method: SignUpMethod; link: { provider: SocialProviderId; providerAccountId: string } | null },
    deps: SignInDeps,
): Promise<{ userId: string; outcome: SignInOutcome }> {
    const existing = await runWithoutRls({ reason: 'auth-identity' }, (db) => UserRepository.findByEmail(db, input.email));
    if (existing) {
        // An address nobody proved before now: whoever made the account under it may not be this person.
        const claim = existing.emailVerified === null;
        await runWithoutRls({ reason: 'auth-identity' }, (db) =>
            db.$transaction(async (tx) => {
                if (input.link) await UserRepository.linkAccount(tx, { userId: existing.id, provider: input.link.provider, providerAccountId: input.link.providerAccountId, type: 'oauth' });
                if (claim) {
                    await UserRepository.claimUnverified(tx, existing.id);
                    await UserRepository.revokeAllSessions(tx, existing.id, 'account-claimed');
                }
            }),
        );
        if (claim || input.link) {
            await recordUserAuthEvent({ userId: existing.id, action: claim ? 'ACCOUNT_CLAIMED' : 'ACCOUNT_LINKED', details: { provider: input.method }, requestId: deps.requestId });
        }
        return { userId: existing.id, outcome: claim ? 'claimed' : input.link ? 'linked' : 'existing' };
    }

    // SIGN-UP THROTTLING (7.H-a, roadmap 7.H item 4): a NEW account is reserved against the client address's hour
    // BEFORE anything is provisioned (`src/lib/security/sign-up-rate-limit.ts`). Only this path is charged: every
    // existing account was answered above. The TEST sign-in is never charged: it exists only on a loopback test
    // server, where the suites make many accounts from one address.
    if (input.method !== TEST_SIGN_IN_PROVIDER_ID) {
        const clientKey = deps.clientKey ?? (await requestClientKey());
        await (deps.reserveSignUp ?? ((key: string) => reserveSignUp(key)))(clientKey);
    }

    const created = await provisionAccountWithWorkspace({
        email: input.email,
        name: input.name,
        emailVerified: new Date(),
        image: input.image,
        workspaceName: defaultWorkspaceName(input.name, input.email),
        link: input.link ?? undefined,
        method: input.method,
        requestId: deps.requestId,
    });
    // Queued after the account is committed, never awaited into a failure: a sign-up does not fail because an email
    // could not be queued.
    await (deps.welcome ?? ((userId: string) => enqueueAccountEmail(userId, 'WELCOME')))(created.userId);
    return { userId: created.userId, outcome: 'created' };
}

/**
 * Resolve a Google, Microsoft or Apple sign-in to an account. Throws `UnvouchedEmailError` unless the provider
 * vouches for the address: an unvouched address is somebody else's until proved, and linking or creating on it would
 * hand that somebody's account to whoever typed it at the provider.
 */
export async function resolveSocialSignIn(identity: SocialIdentity, deps: SignInDeps = {}): Promise<{ userId: string; outcome: SignInOutcome }> {
    if (!(SOCIAL_PROVIDER_IDS as readonly string[]).includes(identity.provider) || !identity.providerAccountId) {
        throw new ForbiddenError('Unknown sign-in provider.');
    }
    // The provider identity already linked: the same person as before, whatever its address says today.
    const linked = await runWithoutRls({ reason: 'auth-identity' }, (db) => UserRepository.findByAccount(db, identity.provider, identity.providerAccountId));
    if (linked) return { userId: linked.userId, outcome: 'existing' };

    const raw = oauthEmailOf(identity.profile);
    if (!raw || !oauthEmailIsVerified(identity.provider, identity.profile)) throw new UnvouchedEmailError(identity.provider);
    const email = normaliseEmail(raw);
    if (!looksLikeEmail(email) || email.length > EMAIL_MAX) throw new UnvouchedEmailError(identity.provider);

    const proved = { email, name: cleanName(identity.name), image: identity.image ?? null, method: identity.provider, link: { provider: identity.provider, providerAccountId: identity.providerAccountId } };
    try {
        return await resolveByProvedEmail(proved, deps);
    } catch (err) {
        // Two first sign-ins of one identity at once: the loser finds the winner's link.
        const again = await runWithoutRls({ reason: 'auth-identity' }, (db) => UserRepository.findByAccount(db, identity.provider, identity.providerAccountId));
        if (again) return { userId: again.userId, outcome: 'existing' };
        // Two PROVIDERS' first sign-ins for one new address at once: the loser's account was made by the winner a
        // moment ago, so its own vouched identity is linked to it, as it would have been a moment later.
        if (err instanceof ConflictError && (err.details as { reason?: unknown } | undefined)?.reason === 'EMAIL_ALREADY_REGISTERED') return resolveByProvedEmail(proved, deps);
        throw err;
    }
}

/**
 * The TEST sign-in's resolution (a loopback test server only; the provider is registered only where
 * `testSignInEnabled` says so, and this is called only by it). Whoever names an address is that account: found by
 * the address, or provisioned with its workspace. It links no provider identity.
 */
export async function resolveTestSignIn(input: { email: string; name?: string | null }, deps: SignInDeps = {}): Promise<{ userId: string; email: string; name: string | null; outcome: SignInOutcome }> {
    const email = normaliseEmail(input.email);
    if (!looksLikeEmail(email) || email.length > EMAIL_MAX) throw new ValidationError('Give an email address.', { reason: 'EMAIL_INVALID' });
    const name = cleanName(input.name);
    try {
        const resolved = await resolveByProvedEmail({ email, name, image: null, method: TEST_SIGN_IN_PROVIDER_ID, link: null }, deps);
        return { ...resolved, email, name };
    } catch (err) {
        if (err instanceof ConflictError) {
            const existing = await runWithoutRls({ reason: 'auth-identity' }, (db) => UserRepository.findByEmail(db, email));
            if (existing) return { userId: existing.id, email, name, outcome: 'existing' };
        }
        throw err;
    }
}
