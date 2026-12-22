/**
 * The notification bell (#110): the unread count from the server ("99+" past the cap, nothing at zero), the list read
 * when it opens, each kind worded with its actor and book, and "Mark all read" sending one request and clearing the
 * rows. A count the server could not give is not shown as zero.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import type { NotificationView } from '@/lib/notifications/vocabulary';

let mockPathname = '/w/desk/books';
jest.mock('next/navigation', () => ({ usePathname: () => mockPathname }));

const ITEMS: NotificationView[] = [
    { id: 'n1', kind: 'COMMENT', createdAt: '2026-12-18T10:00:00.000Z', read: false, actorName: 'Mira', bookTitle: 'The Lamp', href: '/w/desk/books/b1/comments', count: null },
    { id: 'n2', kind: 'INVITE_ACCEPTED', createdAt: '2026-12-17T10:00:00.000Z', read: true, actorName: null, bookTitle: null, href: null, count: null },
    { id: 'n3', kind: 'BACKGROUND_REFUSED', createdAt: '2026-12-16T10:00:00.000Z', read: true, actorName: null, bookTitle: 'The Lamp', href: '/w/desk/books/b1/continuity', count: 3 },
];

let unread: { unread: number; capped: boolean } | null;
let listed: { notifications: NotificationView[]; truncated: boolean };
let fetchMock: jest.Mock;
beforeEach(() => {
    mockPathname = '/w/desk/books';
    unread = { unread: 1, capped: false };
    listed = { notifications: ITEMS, truncated: false };
    fetchMock = jest.fn(async (url: string, init?: { method?: string }) => {
        if (url.endsWith('/unread-count')) return unread ? { ok: true, status: 200, json: async () => unread } : { ok: false, status: 500, json: async () => ({}) };
        if (url.endsWith('/notifications/read')) {
            unread = { unread: 0, capped: false };
            return { ok: true, status: 200, json: async () => ({ marked: 1 }) };
        }
        if (url.endsWith('/notifications') && (init?.method ?? 'GET') === 'GET') return { ok: true, status: 200, json: async () => listed };
        throw new Error(`unexpected ${url}`);
    });
    global.fetch = fetchMock as unknown as typeof fetch;
});

const flush = () => act(async () => {
    await new Promise((r) => setTimeout(r, 0));
});

afterEach(() => jest.restoreAllMocks());

const countReads = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/unread-count')).length;

it('shows the unread count, and nothing for zero', async () => {
    const { unmount } = render(<NotificationBell workspaceSlug="desk" />);
    await flush();
    expect(screen.getByTestId('notifications-badge').textContent).toBe('1');
    expect(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeTruthy();
    unmount();
    unread = { unread: 0, capped: false };
    render(<NotificationBell workspaceSlug="desk" />);
    await flush();
    expect(screen.queryByTestId('notifications-badge')).toBeNull();
});

it('shows 99+ past the cap, and keeps nothing it could not read', async () => {
    unread = { unread: 99, capped: true };
    const { unmount } = render(<NotificationBell workspaceSlug="desk" />);
    await flush();
    expect(screen.getByTestId('notifications-badge').textContent).toBe('99+');
    unmount();
    unread = null;
    render(<NotificationBell workspaceSlug="desk" />);
    await flush();
    expect(screen.queryByTestId('notifications-badge')).toBeNull();
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeTruthy();
});

it('lists the notifications when opened, worded by kind, and marks them all read', async () => {
    render(<NotificationBell workspaceSlug="desk" />);
    await flush();
    fireEvent.click(screen.getByTestId('top-chrome-notifications'));
    await flush();
    const list = screen.getByTestId('notification-list');
    const rows = within(list).getAllByTestId('notification-row');
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain('Mira commented on The Lamp');
    expect(within(rows[0]).getByRole('link').getAttribute('href')).toBe('/w/desk/books/b1/comments');
    expect(rows[1].textContent).toContain('Someone accepted your invitation');
    expect(rows[1].textContent).toContain('no longer there');
    // #122: a skipped background check names its book and opens the book's Continuity page.
    expect(rows[2].textContent).toContain('A background check of The Lamp skipped');
    expect(within(rows[2]).getByRole('link').getAttribute('href')).toBe('/w/desk/books/b1/continuity');

    fireEvent.click(within(list).getByTestId('notifications-mark-all'));
    await flush();
    const posted = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/notifications/read'))!;
    expect(JSON.parse(String(posted[1].body))).toEqual({ all: true });
    expect(within(screen.getByTestId('notification-list')).getAllByTestId('notification-row').every((r) => r.getAttribute('data-read') === 'true')).toBe(true);
    expect(screen.queryByTestId('notifications-badge')).toBeNull();
});

it('keeps the count it showed when a later read fails, on opening and on a page change, never showing zero', async () => {
    unread = { unread: 5, capped: false };
    const { rerender } = render(<NotificationBell workspaceSlug="desk" />);
    await flush();
    expect(screen.getByTestId('notifications-badge').textContent).toBe('5');

    // Opening the bell asks again at once; the server cannot answer.
    unread = null;
    const asked = countReads();
    fireEvent.click(screen.getByTestId('top-chrome-notifications'));
    await flush();
    expect(countReads()).toBe(asked + 1);
    expect(screen.getByTestId('notifications-badge').textContent).toBe('5');
    expect(screen.getByTestId('top-chrome-notifications').getAttribute('aria-label')).toBe('Notifications, 5 unread');

    // A page change past the poll interval asks again; that read fails too.
    const later = Date.now() + 2 * 60_000;
    jest.spyOn(Date, 'now').mockReturnValue(later);
    mockPathname = '/w/desk/books/b1';
    rerender(<NotificationBell workspaceSlug="desk" />);
    await flush();
    expect(countReads()).toBe(asked + 2);
    expect(screen.getByTestId('notifications-badge').textContent).toBe('5');
});

it('offers "Mark all read" while the server counts unread notifications the list does not reach', async () => {
    // Ten unread past the newest listed, every listed one read: only "Mark all read" can clear the badge.
    unread = { unread: 10, capped: false };
    listed = { notifications: ITEMS.map((n) => ({ ...n, read: true })), truncated: true };
    render(<NotificationBell workspaceSlug="desk" />);
    await flush();
    expect(screen.getByTestId('notifications-badge').textContent).toBe('10');
    fireEvent.click(screen.getByTestId('top-chrome-notifications'));
    await flush();
    const list = screen.getByTestId('notification-list');
    expect(within(list).getAllByTestId('notification-row').every((r) => r.getAttribute('data-read') === 'true')).toBe(true);

    fireEvent.click(within(list).getByTestId('notifications-mark-all'));
    await flush();
    const posted = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/notifications/read'))!;
    expect(JSON.parse(String(posted[1].body))).toEqual({ all: true });
    expect(screen.queryByTestId('notifications-badge')).toBeNull();
    expect(within(screen.getByTestId('notification-list')).queryByTestId('notifications-mark-all')).toBeNull();
});
