/**
 * The read tier keys a workspace only once the session's claim itself names it (audit A-78), never by a capped claim's
 * deferral. Before, the slug in the path,
 * whatever its length or shape, went into the key of a store with no size bound, ahead of the gate: an unauthenticated
 * caller varying it grew the web process's heap without limit, and got a fresh 120-request budget with every slug.
 */
const tokenBox: { token: Record<string, unknown> | null } = { token: null };
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn(async () => tokenBox.token) }));

import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';
import { _clearApiReadRateLimitMemory } from '@/lib/rate-limit/apiReadRateLimit';
import { classifyEdgeRequest, WORKSPACE_SLUG_SHAPE, workspaceSlugOf } from '@/lib/rate-limit/edge-tier';
import { MemoryWindowStore } from '@/lib/rate-limit/window-store';
import { API_READ_LIMIT } from '@/lib/security/rate-limit';
import { slugify } from '@/app-layer/usecases/sign-up';

const MEMBER = { userId: 'user_1', memberships: [{ slug: 'ada', workspaceId: 'ws_1', role: 'OWNER' }], membershipsTruncated: false };

function req(path: string) {
    return new NextRequest(`http://localhost${path}`, { method: 'GET', headers: { 'x-forwarded-for': '203.0.113.60', 'user-agent': 'jest' } });
}

beforeEach(() => {
    process.env.RATE_LIMIT_ENABLED = '1';
    tokenBox.token = null;
    _clearApiReadRateLimitMemory();
});
afterEach(() => {
    delete process.env.RATE_LIMIT_ENABLED;
});

describe('a slug is a workspace only in a workspace slug’s shape', () => {
    it('a 40-character slug is one; a longer one, or one of another shape, names no workspace', () => {
        const forty = 'a'.repeat(40);
        expect(workspaceSlugOf(['api', 'w', forty])).toBe(forty);
        expect(workspaceSlugOf(['api', 'w', 'a'.repeat(41)])).toBeNull();
        expect(workspaceSlugOf(['api', 'w', 'x'.repeat(15_000)])).toBeNull();
        expect(workspaceSlugOf(['api', 'w', 'has space'])).toBeNull();
        expect(workspaceSlugOf(['api', 'w', 'wren%00'])).toBeNull();
        expect(classifyEdgeRequest('GET', `/api/w/${'z'.repeat(9_000)}/x`)).toMatchObject({ kind: 'read', workspaceSlug: null });
    });

    it('every slug sign-up can make has that shape', () => {
        for (const text of ['Ada Lovelace', 'x'.repeat(120), 'Ünïcödé – Name', '!!', 'Les Misérables, Volume 1'.repeat(3)]) {
            expect(WORKSPACE_SLUG_SHAPE.test(slugify(text))).toBe(true);
            expect(WORKSPACE_SLUG_SHAPE.test(`${slugify(text).slice(0, 33)}-0a1b2c`)).toBe(true);
        }
    });
});

describe('a slug the session does not claim is charged to the address’s one bucket', () => {
    it('with no session, varying the slug buys no fresh budget: the address is limited all the same', async () => {
        for (let i = 0; i < API_READ_LIMIT.maxAttempts; i++) {
            expect((await proxy(req(`/api/w/probe-${i}/members`))).status).toBe(401);
        }
        expect((await proxy(req('/api/w/probe-fresh/members'))).status).toBe(429);
    });

    it('a member probing other workspaces spends the no-workspace budget, never their own workspace’s', async () => {
        tokenBox.token = MEMBER;
        for (let i = 0; i < API_READ_LIMIT.maxAttempts; i++) {
            expect((await proxy(req(`/api/w/other-${i}/members`))).status).toBe(403);
        }
        expect((await proxy(req('/api/w/other-fresh/members'))).status).toBe(429);
        // Their own workspace keeps its whole budget.
        expect((await proxy(req('/api/w/ada/members'))).status).toBe(200);
    });

    it('a session over the membership cap is admitted to any slug by the gate, but only a slug its claim names gets a budget of its own', async () => {
        // A capped claim (membershipsTruncated) defers a slug it does not list to the server's check, so the gate
        // admits every well-formed slug; varying it must not buy a fresh 120-a-minute budget each time.
        tokenBox.token = { ...MEMBER, membershipsTruncated: true };
        for (let i = 0; i < API_READ_LIMIT.maxAttempts; i++) {
            expect((await proxy(req(`/api/w/unlisted-${i}/members`))).status).toBe(200);
        }
        expect((await proxy(req('/api/w/unlisted-fresh/members'))).status).toBe(429);
        // The workspace the claim does name keeps its own budget.
        expect((await proxy(req('/api/w/ada/members'))).status).toBe(200);
    });
});

describe('a workspace\'s alias from before A-118 (collab-1)', () => {
    const RENAMED = { ...MEMBER, memberships: [{ slug: 'workspace-3fa9c1', previousSlug: 'ada-quill-s-workspace', workspaceId: 'ws_1', role: 'OWNER' }] };

    it('is admitted by the gate and charged to the workspace\'s own budget, never the no-workspace one', async () => {
        tokenBox.token = RENAMED;
        for (let i = 0; i < API_READ_LIMIT.maxAttempts; i++) {
            expect((await proxy(req(`/api/w/other-${i}/members`))).status).toBe(403);
        }
        expect((await proxy(req('/api/w/other-fresh/members'))).status).toBe(429);
        // The no-workspace bucket is spent; the alias and the new slug still reach the workspace's own.
        expect((await proxy(req('/api/w/ada-quill-s-workspace/members'))).status).toBe(200);
        expect((await proxy(req('/api/w/workspace-3fa9c1/members'))).status).toBe(200);
    });

    it('spends the ONE budget its new slug spends: spent at the new slug, the alias is limited too', async () => {
        tokenBox.token = RENAMED;
        for (let i = 0; i < API_READ_LIMIT.maxAttempts; i++) {
            expect((await proxy(req('/api/w/workspace-3fa9c1/members'))).status).toBe(200);
        }
        expect((await proxy(req('/api/w/ada-quill-s-workspace/members'))).status).toBe(429);
    });

    it('and the other way round: spent at the alias, the new slug is limited', async () => {
        tokenBox.token = RENAMED;
        for (let i = 0; i < API_READ_LIMIT.maxAttempts; i++) {
            expect((await proxy(req('/api/w/ada-quill-s-workspace/members'))).status).toBe(200);
        }
        expect((await proxy(req('/api/w/workspace-3fa9c1/members'))).status).toBe(429);
    });

    it('is ONE budget across cookies: spent at the old slug by a cookie from before the rename, a fresh cookie is limited at both slugs', async () => {
        // The cookie minted before the rename claims the old slug as the workspace's OWN slug; the fresh one claims it
        // as the alias. One member at one address holding both must not get a budget from each.
        const STALE = { ...MEMBER, memberships: [{ slug: 'ada-quill-s-workspace', workspaceId: 'ws_1', role: 'OWNER' }] };
        tokenBox.token = STALE;
        for (let i = 0; i < API_READ_LIMIT.maxAttempts; i++) {
            expect((await proxy(req('/api/w/ada-quill-s-workspace/members'))).status).toBe(200);
        }
        tokenBox.token = RENAMED;
        expect((await proxy(req('/api/w/ada-quill-s-workspace/members'))).status).toBe(429);
        expect((await proxy(req('/api/w/workspace-3fa9c1/members'))).status).toBe(429);
    });

    it('and spent by the fresh cookie, the cookie from before the rename is limited at the old slug', async () => {
        tokenBox.token = RENAMED;
        for (let i = 0; i < API_READ_LIMIT.maxAttempts; i++) {
            expect((await proxy(req('/api/w/workspace-3fa9c1/members'))).status).toBe(200);
        }
        tokenBox.token = { ...MEMBER, memberships: [{ slug: 'ada-quill-s-workspace', workspaceId: 'ws_1', role: 'OWNER' }] };
        expect((await proxy(req('/api/w/ada-quill-s-workspace/members'))).status).toBe(429);
    });
});

describe('the budget is the claim’s workspace id', () => {
    it('two claims of one workspace id share a budget; another id has its own', async () => {
        tokenBox.token = { ...MEMBER, memberships: [{ slug: 'ada', workspaceId: 'ws_1', role: 'OWNER' }, { slug: 'wren', workspaceId: 'ws_2', role: 'EDITOR' }] };
        for (let i = 0; i < API_READ_LIMIT.maxAttempts; i++) {
            expect((await proxy(req('/api/w/ada/members'))).status).toBe(200);
        }
        expect((await proxy(req('/api/w/ada/members'))).status).toBe(429);
        expect((await proxy(req('/api/w/wren/members'))).status).toBe(200);
    });

    it('a claim with no workspace id keys no budget of its own: its reads spend the address’s one bucket', async () => {
        tokenBox.token = { ...MEMBER, memberships: [{ slug: 'ada', role: 'OWNER' }] };
        for (let i = 0; i < API_READ_LIMIT.maxAttempts; i++) {
            expect((await proxy(req('/api/books'))).status).toBe(200);
        }
        expect((await proxy(req('/api/w/ada/members'))).status).toBe(429);
    });

    it('the classification keys no budget: only the proxy, which read the claim, names one', () => {
        expect(classifyEdgeRequest('GET', '/api/w/ada/members')).toEqual({ kind: 'read', workspaceSlug: 'ada', budgetWorkspaceId: null, path: '/api/w/ada/members' });
    });
});

describe('the memory store holds at most its bound of windows', () => {
    it('a new key past the bound gives up the window made longest ago, and a window made again moves to the end', () => {
        let now = 0;
        const store = new MemoryWindowStore(() => now, 3);
        const policy = { limit: 1, windowMs: 1_000 };
        store.check('a', policy);
        store.check('b', policy);
        store.check('c', policy);
        expect(store.check('a', policy).ok).toBe(false); // a is still in its window
        now = 1_500; // every window has ended, but the sweep interval has not passed
        expect(store.check('a', policy).ok).toBe(true); // a's window made again: now the newest
        store.check('d', policy);
        expect(store.size).toBe(3);
        // b was the oldest window, so it went; a was kept.
        expect(store.check('a', policy).ok).toBe(false);
        for (let i = 0; i < 1_000; i++) store.check(`flood-${i}`, policy);
        expect(store.size).toBe(3);
    });
});
