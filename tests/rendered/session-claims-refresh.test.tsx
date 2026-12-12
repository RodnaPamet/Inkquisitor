/**
 * Issue #12 and the restore bug: a deleted workspace restored in a session started after its deletion must open. The
 * proxy's gate reads only the session's membership claims, so Restore asks NextAuth to read them again BEFORE it
 * navigates; and `SessionClaimsKeeper` reads the session route at most once an age while the app is open, or asks for
 * an update at once on the no-workspace page.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const push = jest.fn();
const refresh = jest.fn();
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push, replace: jest.fn(), back: jest.fn(), forward: jest.fn(), refresh, prefetch: jest.fn() }),
    usePathname: () => '/no-workspace',
}));

import { RestorableWorkspaces } from '@/components/settings/RestorableWorkspaces';
import { SessionClaimsKeeper } from '@/components/auth/SessionClaimsKeeper';
import { SESSION_TOUCH_KEY } from '@/lib/auth/session-refresh';
import { MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS } from '@/lib/auth/claims-age';

type Call = { url: string; method: string };
let calls: Call[];
const order: string[] = [];

function json(body: unknown, status = 200) {
    // jsdom has no `Response`: the little of one the callers read.
    return Promise.resolve({ ok: status >= 200 && status < 300, status, headers: new Headers({ 'content-type': 'application/json' }), json: async () => body, text: async () => JSON.stringify(body) });
}

beforeEach(() => {
    calls = [];
    order.length = 0;
    push.mockReset().mockImplementation((to: string) => order.push(`push ${to}`));
    refresh.mockReset();
    window.localStorage.clear();
    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        calls.push({ url, method });
        order.push(`${method} ${url}`);
        if (url.endsWith('/restore')) return json({ slug: 'salt-roads', offerToKeepSubscription: false });
        if (url === '/api/auth/csrf') return json({ csrfToken: 'csrf-1' });
        if (url === '/api/auth/session') return json({ user: { id: 'u' } });
        return json({}, 404);
    }) as unknown as typeof fetch;
});

const deleted = {
    workspaceId: 'ws-1',
    name: 'Salt Roads',
    restorableUntil: '2027-01-11T00:00:00.000Z',
    accountDeletionRequested: false,
    subscription: 'NONE',
    subscriptionEndsAt: null,
} as unknown as Parameters<typeof RestorableWorkspaces>[0]['workspaces'][number];

it('Restore reads the session claims again, THEN opens the workspace', async () => {
    render(<RestorableWorkspaces workspaces={[deleted]} />);
    fireEvent.click(screen.getByRole('button', { name: /Salt Roads/ }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/w/salt-roads/books'));
    expect(order).toEqual([
        'POST /api/account/deleted-workspaces/ws-1/restore',
        'GET /api/auth/csrf',
        'POST /api/auth/session',
        'push /w/salt-roads/books',
    ]);
    const update = (global.fetch as jest.Mock).mock.calls.find(([u, i]) => u === '/api/auth/session' && i?.method === 'POST');
    expect(JSON.parse(update[1].body)).toEqual({ csrfToken: 'csrf-1', data: {} });
});

it('a failed refresh still opens the workspace (the gate decides from the cookie there is)', async () => {
    (global.fetch as jest.Mock).mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/restore')) return json({ slug: 'salt-roads', offerToKeepSubscription: true });
        return Promise.reject(new TypeError('network'));
    });
    render(<RestorableWorkspaces workspaces={[deleted]} />);
    fireEvent.click(screen.getByRole('button', { name: /Salt Roads/ }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/w/salt-roads/settings/billing'));
});

describe('SessionClaimsKeeper', () => {
    afterEach(() => jest.useRealTimers());

    it('reads the session route on mount, then not again within an age, in any tab of this browser', async () => {
        const { unmount } = render(<SessionClaimsKeeper />);
        await waitFor(() => expect(calls).toEqual([{ url: '/api/auth/session', method: 'GET' }]));
        unmount();
        render(<SessionClaimsKeeper />);
        act(() => {
            window.dispatchEvent(new Event('focus'));
        });
        await Promise.resolve();
        expect(calls).toHaveLength(1);
        expect(Number(window.localStorage.getItem(SESSION_TOUCH_KEY))).toBeGreaterThan(0);
    });

    it('reads it again once an age has passed while the page stays open', async () => {
        jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
        render(<SessionClaimsKeeper />);
        await act(async () => {
            await Promise.resolve();
        });
        expect(calls).toHaveLength(1);
        await act(async () => {
            jest.advanceTimersByTime(MEMBERSHIP_CLAIMS_MAX_AGE_SECONDS * 1000);
            await Promise.resolve();
        });
        await act(async () => {
            await Promise.resolve();
        });
        expect(calls.filter((c) => c.url === '/api/auth/session')).toHaveLength(2);
    });

    it('refreshNow asks for an explicit update on mount (the no-workspace page)', async () => {
        render(<SessionClaimsKeeper refreshNow />);
        await waitFor(() => expect(calls).toEqual([
            { url: '/api/auth/csrf', method: 'GET' },
            { url: '/api/auth/session', method: 'POST' },
        ]));
    });
});
