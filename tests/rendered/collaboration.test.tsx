/**
 * Collaboration and sharing (Phase 7.3, D46), rendered: the shared page reads its token from the fragment, POSTs it
 * (never in a URL), draws author text as text (markup stays visible characters), and words a refusal from its reason;
 * the comments panel gives a reader the threads and nothing to press, lets a writer start a thread and reply, and
 * offers resolve only to a viewer who may; axe.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1',
    useSearchParams: () => new URLSearchParams(),
}));

import { SharedBook } from '@/components/collaboration/SharedBook';
import { CommentsPanel } from '@/components/collaboration/CommentsPanel';
import type { SharedView, ThreadView } from '@/lib/collaboration/api-client';
import { mockFetch } from '../helpers/bible-ui';

const TOKEN = 'T'.repeat(43);

function setHash(hash: string) {
    window.history.replaceState(null, '', `/share${hash}`);
}

const BIBLE: SharedView = {
    subject: 'BIBLE',
    title: 'The Salt Roads',
    expiresAt: '2026-12-17T10:00:00.000Z',
    truncated: false,
    elements: [
        { kind: 'CHARACTER', kindLabel: 'Characters', name: 'Wren <b>Ashdown</b>', summary: 'Keeps the lock at Harrow Weir.', fields: [{ label: 'Want', text: 'To <i>leave</i>' }] },
        { kind: 'SETTING', kindLabel: 'Settings', name: 'Harrow Weir', summary: null, fields: [] },
    ],
};

describe('the shared page', () => {
    afterEach(() => setHash(''));

    it('posts the fragment token in a body and draws the bible as text', async () => {
        setHash(`#t=${TOKEN}`);
        const { requests } = mockFetch({ 'POST /api/share': { json: BIBLE } });
        const { container } = render(<SharedBook />);
        await screen.findByTestId('shared-view');
        expect(requests).toEqual([{ method: 'POST', url: '/api/share', body: { token: TOKEN } }]);
        // Author text is never markup: the tags are characters on the page.
        expect(screen.getByText('Wren <b>Ashdown</b>')).toBeInTheDocument();
        expect(screen.getByText('To <i>leave</i>')).toBeInTheDocument();
        expect(container.querySelector('b, i')).toBeNull();
        expect(screen.getAllByTestId('shared-element')).toHaveLength(2);
        expect(screen.getByRole('heading', { name: 'Characters' })).toBeInTheDocument();
        expect(await axe(container)).toHaveNoViolations();
    });

    it('without a token asks for the whole link and sends nothing', async () => {
        setHash('');
        const { requests } = mockFetch({});
        render(<SharedBook />);
        expect(await screen.findByRole('alert')).toHaveTextContent('This page needs the full link you were given.');
        expect(requests).toEqual([]);
    });

    it.each([
        ['SHARE_EXPIRED', 'This link has expired.'],
        ['SHARE_REVOKED', 'This link was withdrawn by its author.'],
        ['SHARE_NOT_FOUND', 'This link does not open anything.'],
        ['SOMETHING_ELSE', 'Something went wrong. Try again.'],
    ])('words %s from its reason, never the server sentence', async (reason, words) => {
        setHash(`#t=${TOKEN}`);
        mockFetch({ 'POST /api/share': { status: 410, json: { error: { code: 'GONE', message: 'server words', details: { reason } } } } });
        render(<SharedBook />);
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent(words);
        expect(alert).not.toHaveTextContent('server words');
    });
});

const SUBJECT = { type: 'ELEMENT' as const, id: 'el_1' };
const COMMENTS_URL = '/api/w/ada/books/book_1/comments?type=ELEMENT&id=el_1';

function thread(over: Partial<ThreadView> = {}): ThreadView {
    return {
        id: 'th_1',
        subject: SUBJECT,
        resolved: false,
        createdAt: '2026-12-09T10:00:00.000Z',
        lastActivityAt: '2026-12-09T10:00:00.000Z',
        commentCount: 2,
        truncated: false,
        comments: [
            { id: 'c1', body: 'Is she <older>?', authorName: 'Ed Itor', mine: false, edited: false, createdAt: '2026-12-09T10:00:00.000Z' },
            { id: 'c2', body: 'She is.', authorName: 'Ada', mine: true, edited: true, createdAt: '2026-12-09T11:00:00.000Z' },
        ],
        ...over,
    };
}

describe('the comments panel', () => {
    it('a reader reads the threads and is offered nothing to press', async () => {
        const { container } = render(
            <CommentsPanel workspaceSlug="ada" bookId="book_1" subject={SUBJECT} canWrite={false} canResolve={false} initial={{ threads: [thread()], truncated: false }} />,
        );
        expect(screen.getByText('Is she <older>?')).toBeInTheDocument();
        expect(screen.getByText('Ed Itor')).toBeInTheDocument();
        expect(screen.getByText('You')).toBeInTheDocument();
        expect(screen.queryByRole('button')).toBeNull();
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(await axe(container)).toHaveNoViolations();
    });

    it('a writer starts a thread; the panel reads the threads again', async () => {
        const { requests } = mockFetch({
            [`GET ${COMMENTS_URL}`]: { json: { threads: [thread()], truncated: false } },
            [`POST ${COMMENTS_URL}`]: { json: { thread: thread() } },
        });
        render(
            <>
                <CommentsPanel workspaceSlug="ada" bookId="book_1" subject={SUBJECT} canWrite canResolve={false} />
                <Toaster />
            </>,
        );
        await screen.findByText('Is she <older>?');
        fireEvent.change(screen.getByLabelText('Start a thread'), { target: { value: 'Check her age.' } });
        fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
        await waitFor(() => expect(requests.filter((r) => r.method === 'GET')).toHaveLength(2));
        expect(requests.find((r) => r.method === 'POST')).toEqual({ method: 'POST', url: COMMENTS_URL, body: { subject: SUBJECT, body: 'Check her age.' } });
        // Only one's own comment is editable.
        expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(1);
        expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();
    });

    it('resolve is offered to a viewer who may, and a refusal is worded from its reason', async () => {
        mockFetch({
            'PATCH /api/w/ada/books/book_1/comments/threads/th_1': { status: 403, json: { error: { code: 'FORBIDDEN', message: 'nope', details: { reason: 'BOOK_READ_ONLY_ON_PLAN' } } } },
        });
        render(
            <>
                <CommentsPanel workspaceSlug="ada" bookId="book_1" subject={SUBJECT} canWrite canResolve initial={{ threads: [thread()], truncated: false }} />
                <Toaster />
            </>,
        );
        fireEvent.click(screen.getByRole('button', { name: 'Resolve' }));
        expect(await screen.findByText('This book is read-only on your plan.')).toBeInTheDocument();
    });

    it('a resolved thread says so and offers reopen', () => {
        render(<CommentsPanel workspaceSlug="ada" bookId="book_1" subject={SUBJECT} canWrite canResolve initial={{ threads: [thread({ resolved: true })], truncated: true }} />);
        expect(screen.getByText('Resolved')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Reopen' })).toBeInTheDocument();
        expect(screen.getByText('Only the newest are shown.')).toBeInTheDocument();
    });
});
