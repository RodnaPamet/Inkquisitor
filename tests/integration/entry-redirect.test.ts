/**
 * The entry redirects (issue #121) through the real proxy, the real session and a real database.
 *
 * Each request goes the way a browser's does: the proxy (its real `getToken` over a real session cookie) decides
 * whether to rewrite it to `GET /api/entry` and names the page in the header it forwards; the route asks the database
 * through the real `auth()` — next-auth's own `getServerSession`, whose `jwt` callback verifies the `UserSession` row —
 * and answers a bare 307. Only `next/headers` is stood in for, to hand next-auth the request it is answering.
 *
 * What is held: a JWT that names a membership the database no longer holds goes to /no-workspace; so does a
 * collaborator once its workspace's plan no longer has collaborators; a revoked session on a workspace root goes to
 * sign-in, and that page then renders — with a fixed Cookie header, so the round trip ends for a client that stores no
 * cookie; a request with no page named is an empty 404; a failed read hands the request to the page; and every
 * `Location` is a path on this site, whatever `callbackUrl` was crafted.
 */
const requestBox: { headers: Headers } = { headers: new Headers() };
jest.mock('next/headers', () => ({
    headers: async () => requestBox.headers,
    cookies: async () => {
        const all = (requestBox.headers.get('cookie') ?? '')
            .split(';')
            .map((part) => part.trim())
            .filter(Boolean)
            .map((part) => {
                const at = part.indexOf('=');
                return { name: part.slice(0, at), value: part.slice(at + 1) };
            });
        return { getAll: () => all, get: (name: string) => all.find((c) => c.name === name), has: (name: string) => all.some((c) => c.name === name) };
    },
}));

/** A database outage, as the route's two reads would see it. */
const outage = { on: false };
jest.mock('@/app-layer/context', () => {
    const actual = jest.requireActual('@/app-layer/context');
    const fail = async () => {
        const err = new Error('connect ECONNREFUSED');
        err.name = 'PrismaClientInitializationError';
        throw err;
    };
    return {
        ...actual,
        admitWorkspacePage: (...args: unknown[]) => (outage.on ? fail() : actual.admitWorkspacePage(...args)),
        firstWorkspaceSlug: (...args: unknown[]) => (outage.on ? fail() : actual.firstWorkspaceSlug(...args)),
    };
});

import type { JWT } from 'next-auth/jwt';
import { encode } from 'next-auth/jwt';
import type { Account, User } from 'next-auth';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { authOptions } from '@/auth';
import { authSecret } from '@/lib/auth/auth-secret';
import { proxy } from '@/proxy';
import { GET } from '@/app/api/entry/route';
import WorkspaceHome from '@/app/w/[workspaceSlug]/page';
import { currentGateClaims } from '@/lib/auth/current-session';
import { ENTRY_HEADER, ENTRY_MARKER_PARAM, ENTRY_MARKER_VALUE } from '@/lib/auth/entry-redirect';
import { revokeSessionBySessionId } from '@/lib/security/session-tracker';
import { TEST_BILLING_ENV } from '../helpers/fake-stripe';
import { addMember, createAccount, createBareUser, givePreA118Slug, neutraliseSlug, providerAccountFor } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

const SAAS_KEYS = Object.keys(TEST_BILLING_ENV).filter((k) => k !== 'NODE_ENV') as Array<Exclude<keyof typeof TEST_BILLING_ENV, 'NODE_ENV'>>;
function saasMode(): void {
    for (const k of SAAS_KEYS) process.env[k] = TEST_BILLING_ENV[k];
}
function selfHosted(): void {
    for (const k of SAAS_KEYS) delete process.env[k];
}
afterEach(() => {
    selfHosted();
    outage.on = false;
});

type JwtCallback = (params: { token: JWT; user?: User; account?: Account | null; trigger?: 'signIn' }) => Promise<JWT>;
const jwt = authOptions.callbacks!.jwt as unknown as JwtCallback;

/** A real sign-in (the `jwt` callback records the session row and reads the membership claims), as its cookie. */
async function signedInCookie(userId: string, email: string): Promise<{ cookie: string; token: JWT }> {
    const token = await jwt({
        token: { email, name: 'Entry Tester', sub: userId },
        user: { id: userId, email, name: 'Entry Tester' },
        account: await providerAccountFor(userId),
        trigger: 'signIn',
    });
    const value = await encode({ token, secret: authSecret() });
    return { cookie: `next-auth.session-token=${value}`, token };
}

function request(path: string, cookie: string | null, headers: Record<string, string> = {}): NextRequest {
    return new NextRequest(`http://localhost${path}`, {
        headers: { host: 'localhost', 'x-forwarded-for': '203.0.113.60', 'user-agent': 'jest', ...(cookie ? { cookie } : {}), ...headers },
    });
}

interface Hop {
    /** How the proxy answered: rewritten to the entry route, passed to the page, or refused at its gate. */
    proxy: 'rewritten' | 'page' | 'refused';
    status: number;
    location: string | null;
    body: string;
}

/** One request through the proxy and, when it rewrote, the entry route — as the server would answer it. */
async function hop(path: string, cookie: string | null): Promise<Hop> {
    const browser = request(path, cookie);
    const res = await proxy(browser);
    const rewrite = res.headers.get('x-middleware-rewrite');
    if (!rewrite) {
        const gateLocation = res.headers.get('location');
        if (res.status >= 300 && res.status < 400) {
            // The gate's own redirect: absolute, on this site's origin.
            const to = new URL(gateLocation!);
            expect(to.origin).toBe('http://localhost');
            return { proxy: 'refused', status: res.status, location: `${to.pathname}${to.search}`, body: '' };
        }
        return { proxy: 'page', status: res.status, location: null, body: '' };
    }
    expect(new URL(rewrite).pathname).toBe('/api/entry');
    // What the route receives: the ORIGINAL url, the browser's headers and the one the proxy named the page in.
    const named = res.headers.get(`x-middleware-request-${ENTRY_HEADER}`);
    expect(named).not.toBeNull();
    const forwarded = request(path, cookie, { [ENTRY_HEADER]: named! });
    requestBox.headers = forwarded.headers;
    const answer = await GET(forwarded, { params: Promise.resolve({}) } as never);
    return { proxy: 'rewritten', status: answer.status, location: answer.headers.get('location'), body: await answer.text() };
}

/** A redirect target as the browser would resolve it, refused unless it stays on this site. */
function onSite(location: string): string {
    expect(location.startsWith('/')).toBe(true);
    expect(location.startsWith('//') || location.startsWith('/\\')).toBe(false);
    const resolved = new URL(location, 'http://localhost');
    expect(resolved.origin).toBe('http://localhost');
    return `${resolved.pathname}${resolved.search}`;
}

/** Follow redirects as a client that stores no cookie would: the same Cookie header every time. At most `max` hops. */
async function follow(path: string, cookie: string | null, max = 6): Promise<string[]> {
    const visited: string[] = [path];
    let at = path;
    for (let i = 0; i < max; i += 1) {
        const h = await hop(at, cookie);
        if (h.proxy === 'page') return visited;
        expect(h.status).toBe(307);
        expect(h.body).toBe('');
        at = onSite(h.location!);
        visited.push(at);
    }
    throw new Error(`no page after ${max} hops: ${visited.join(' → ')}`);
}

const MARKER = `${ENTRY_MARKER_PARAM}=${ENTRY_MARKER_VALUE}`;

describe('a signed-in person', () => {
    it('is sent on with a bare 307 from /, /signup, /login and the workspace root', async () => {
        const owner = await createAccount();
        const { cookie } = await signedInCookie(owner.userId, owner.email);
        const ws = `/w/${owner.workspaceSlug}`;
        for (const [path, to] of [
            ['/', ws],
            ['/signup', ws],
            ['/login', ws],
            [`/login?callbackUrl=${encodeURIComponent(`${ws}/books`)}`, `${ws}/books`],
            [ws, `${ws}/welcome`],
        ] as const) {
            const h = await hop(path, cookie);
            expect([path, h.proxy, h.status, h.location, h.body]).toEqual([path, 'rewritten', 307, to, '']);
        }
    });

    it('whose JWT still claims a membership the database no longer holds goes to /no-workspace', async () => {
        const owner = await createAccount();
        const member = await createBareUser();
        const membership = await addMember(owner.workspaceId, member.id, 'EDITOR');
        const { cookie, token } = await signedInCookie(member.id, member.email);
        expect(token.memberships).toEqual(expect.arrayContaining([expect.objectContaining({ slug: owner.workspaceSlug })]));
        await prisma.workspaceMembership.delete({ where: { id: membership.id } });
        // The proxy reads only the JWT, which still says member: it lets the request through to the route.
        const h = await hop(`/w/${owner.workspaceSlug}`, cookie);
        expect([h.proxy, h.status, h.location, h.body]).toEqual(['rewritten', 307, '/no-workspace', '']);
    });

    it('who is a collaborator goes to /no-workspace once the plan no longer has collaborators', async () => {
        const owner = await createAccount();
        const editor = await createBareUser();
        await prisma.workspaceMembership.create({ data: { workspaceId: owner.workspaceId, userId: editor.id, role: 'READER', collaboratorKind: 'EDITOR' } });
        const { cookie } = await signedInCookie(editor.id, editor.email);
        const ws = `/w/${owner.workspaceSlug}`;
        // Self-hosted, every workspace is Pro: the collaborator is admitted.
        const admitted = await hop(ws, cookie);
        expect(admitted.status).toBe(307);
        expect(admitted.location!.startsWith(`${ws}/`)).toBe(true);
        // SaaS with no billing account is Free, which has no collaborators: the same JWT is refused.
        saasMode();
        const refused = await hop(ws, cookie);
        expect([refused.proxy, refused.status, refused.location, refused.body]).toEqual(['rewritten', 307, '/no-workspace', '']);
    });
});

describe('a session whose cookie was minted before its workspace was renamed (collab-1, A-118)', () => {
    it('is never sent to /no-workspace from /, /signup, /login or the old root: every hop is one its own gate admits, ending at the alias', async () => {
        const owner = await createAccount();
        const oldSlug = await givePreA118Slug(owner.workspaceId);
        // Signed in before the deploy: the cookie claims the old slug as the workspace's own, and nothing else.
        const { cookie, token } = await signedInCookie(owner.userId, owner.email);
        expect(token.memberships).toEqual([expect.objectContaining({ slug: oldSlug })]);
        expect(token.memberships![0]).not.toHaveProperty('previousSlug');
        const newSlug = await neutraliseSlug(owner.workspaceId);
        expect(newSlug).not.toBeNull();
        for (const path of ['/', '/signup', '/login', `/w/${oldSlug}`]) {
            const visited = await follow(path, cookie);
            expect([path, visited.includes('/no-workspace')]).toEqual([path, false]);
            // The page the browser lands on is the workspace's, at the alias its claim names; the layout there reads
            // the claims again and moves it to the new slug.
            expect([path, visited[visited.length - 1]]).toEqual([path, `/w/${oldSlug}/welcome`]);
        }
    });

    it('the workspace root\'s own backstop (a client navigation the proxy does not rewrite) reads the same cookie\'s claims and answers the same alias', async () => {
        const owner = await createAccount();
        const oldSlug = await givePreA118Slug(owner.workspaceId);
        const { cookie } = await signedInCookie(owner.userId, owner.email);
        await neutraliseSlug(owner.workspaceId);
        // The page reads the cookie through next/headers, as the `/`, `/signup` and `/login` backstops do.
        requestBox.headers = request(`/w/${oldSlug}`, cookie).headers;
        expect(await currentGateClaims()).toEqual({ memberships: [expect.objectContaining({ slug: oldSlug })], truncated: false });
        let digest = '';
        try {
            await WorkspaceHome({ params: Promise.resolve({ workspaceSlug: oldSlug }) });
        } catch (err) {
            digest = String((err as { digest?: unknown }).digest ?? '');
        }
        // `NEXT_REDIRECT;<type>;<url>;<status>;`
        expect(digest.split(';')[2]).toBe(`/w/${oldSlug}/welcome`);
    });

    it('once its claims are read again, the same hops go straight to the new slug', async () => {
        const owner = await createAccount();
        const oldSlug = await givePreA118Slug(owner.workspaceId);
        const newSlug = await neutraliseSlug(owner.workspaceId);
        // Signed in after the rename: the claim names the new slug and keeps the old one as its alias.
        const { cookie, token } = await signedInCookie(owner.userId, owner.email);
        expect(token.memberships).toEqual([expect.objectContaining({ slug: newSlug, previousSlug: oldSlug })]);
        for (const path of ['/', `/w/${oldSlug}`]) {
            const visited = await follow(path, cookie);
            expect([path, visited[visited.length - 1]]).toEqual([path, `/w/${newSlug}/welcome`]);
            expect([path, visited.includes('/no-workspace')]).toEqual([path, false]);
        }
    });
});

describe('a revoked session the cookie still names', () => {
    it('is sent from the workspace root to sign in, and that page renders, for a client that stores no cookie', async () => {
        const owner = await createAccount();
        const { cookie, token } = await signedInCookie(owner.userId, owner.email);
        await revokeSessionBySessionId(token.userSessionId!, 'user');
        const ws = `/w/${owner.workspaceSlug}`;
        const callback = encodeURIComponent(ws);
        const path = await follow(ws, cookie);
        expect(path).toEqual([ws, `/login?callbackUrl=${callback}`, `/login?callbackUrl=${callback}&${MARKER}`]);
        // The marked request is the page, every time: nothing sends it on again.
        expect(await hop(path[path.length - 1], cookie)).toMatchObject({ proxy: 'page', status: 200 });
    });

    it('renders /, /signup and /login after one hop with the marker', async () => {
        const owner = await createAccount();
        const { cookie, token } = await signedInCookie(owner.userId, owner.email);
        await revokeSessionBySessionId(token.userSessionId!, 'user');
        expect(await follow('/', cookie)).toEqual(['/', `/?${MARKER}`]);
        expect(await follow('/signup', cookie)).toEqual(['/signup', `/signup?${MARKER}`]);
        expect(await follow('/login?error=EmailNotVerified', cookie)).toEqual(['/login?error=EmailNotVerified', `/login?error=EmailNotVerified&${MARKER}`]);
    });

    it('a cookie that cannot be read at all is no session: the pages render without the route', async () => {
        const forged = 'next-auth.session-token=not-a-jwt';
        for (const path of ['/', '/login', '/signup']) expect(await follow(path, forged)).toEqual([path]);
    });
});

describe('the route', () => {
    it('names no page without the proxy’s header: an empty 404', async () => {
        const owner = await createAccount();
        const { cookie } = await signedInCookie(owner.userId, owner.email);
        const direct = request('/api/entry', cookie);
        requestBox.headers = direct.headers;
        const res = await GET(direct, { params: Promise.resolve({}) } as never);
        expect(res.status).toBe(404);
        expect(res.headers.get('location')).toBeNull();
        expect(await res.text()).toBe('');
        // A value the proxy would never write is no page either.
        const forged = request('/', cookie, { [ENTRY_HEADER]: 'workspace:../admin' });
        requestBox.headers = forged.headers;
        expect((await GET(forged, { params: Promise.resolve({}) } as never)).status).toBe(404);
    });

    it('keeps every Location on this site, whatever callbackUrl is crafted', async () => {
        const owner = await createAccount();
        const live = await signedInCookie(owner.userId, owner.email);
        const revoked = await signedInCookie(owner.userId, owner.email);
        await revokeSessionBySessionId(revoked.token.userSessionId!, 'user');
        const crafted = [
            '//evil.example',
            'https://evil.example/x',
            '/\\evil.example',
            '%2F%2Fevil.example',
            'javascript:alert(1)',
            '/%5Cevil.example',
            '\\\\evil.example',
            // Dot segments the URL parser resolves into a leading `//` (A-1): `Location: //evil.example/…` is another host.
            '/.//evil.example/phish',
            '/a/..//evil.example',
            '/%2e%2e//evil.example',
            '%2F.%2F%2Fevil.example',
        ];
        for (const value of crafted) {
            const path = `/login?callbackUrl=${encodeURIComponent(value)}`;
            // Signed in: the sanitised callback, or the first workspace.
            const signedIn = await hop(path, live.cookie);
            expect([value, signedIn.status]).toEqual([value, 307]);
            const to = onSite(signedIn.location!);
            expect([value, to.startsWith(`/w/${owner.workspaceSlug}`)]).toEqual([value, true]);
            // Revoked: the page itself, marked, the crafted value only in its query.
            const back = await hop(path, revoked.cookie);
            expect([value, back.status, new URL(onSite(back.location!), 'http://localhost').pathname]).toEqual([value, 307, '/login']);
        }
    });

    it('hands the request to the page when its read fails, and the marked page is not rewritten again', async () => {
        const owner = await createAccount();
        const { cookie } = await signedInCookie(owner.userId, owner.email);
        const ws = `/w/${owner.workspaceSlug}`;
        outage.on = true;
        expect(await follow('/', cookie)).toEqual(['/', `/?${MARKER}`]);
        expect(await follow(ws, cookie)).toEqual([ws, `${ws}?${MARKER}`]);
        expect(await follow('/login', cookie)).toEqual(['/login', `/login?${MARKER}`]);
    });
});
