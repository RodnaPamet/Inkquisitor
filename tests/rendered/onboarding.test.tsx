/**
 * Onboarding and the account-email pages (Phase 7.2, D44), rendered.
 *
 *   the welcome form: one box, a genre, an audience, one button that makes the book and goes STRAIGHT to the premise
 *   session's address; refusals worded from their codes; a reader gets no form; the sample book offered only with room
 *   the tour: three steps, each marked by its own action, gone when all are seen or it is hidden
 *   the email settings: opt-in boxes saved at once and put back on failure
 *   unsubscribe: the link's token read from the URL fragment and sent only in a POST body
 *   the sign-in panel: provider buttons only (no password field), only those configured, and a plain message with none
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';

const push = jest.fn();
const replace = jest.fn();
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push, replace, refresh: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/welcome',
    useSearchParams: () => new URLSearchParams(),
}));

const signInMock = jest.fn();
jest.mock('next-auth/react', () => ({ signIn: (...args: unknown[]) => signInMock(...args) }));

import { SignInPanel } from '@/components/auth/SignInPanel';
import { Unsubscribe } from '@/components/email/Unsubscribe';
import { OnboardingTour } from '@/components/onboarding/OnboardingTour';
import { WelcomeForm } from '@/components/onboarding/WelcomeForm';
import { EmailSettingsPanel } from '@/components/settings/EmailSettingsPanel';
import type { OnboardingView } from '@/app-layer/usecases/onboarding';
import { setupFromQuery } from '@/lib/interview/setup';
import { mockFetch } from '../helpers/bible-ui';

const VIEW: OnboardingView = { bookId: null, premiseElementId: null, premiseSessionId: null, skipped: false, bookCount: 0, sampleBookId: null, tour: { seen: [], dismissed: false } };

beforeEach(() => {
    push.mockReset();
    replace.mockReset();
    window.history.replaceState(null, '', '/');
    window.sessionStorage.clear();
});

describe('the welcome form', () => {
    it('sends the concept, genre and audience in one request and goes straight to the premise session', async () => {
        const { requests } = mockFetch({ 'POST /api/w/ada/onboarding': { status: 201, json: { bookId: 'book_9', premiseElementId: 'el_9' } } });
        render(<WelcomeForm workspaceSlug="ada" view={VIEW} canEdit />);
        const user = userEvent.setup();
        await user.type(screen.getByLabelText(/Your concept/), 'A keeper trades memories to the tide.');
        await user.click(screen.getByLabelText('Fantasy'));
        await user.click(screen.getByLabelText('Adult'));
        await user.click(screen.getByRole('button', { name: 'Ask me the first five questions' }));

        await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
        expect(requests).toEqual([{ method: 'POST', url: '/api/w/ada/onboarding', body: { concept: 'A keeper trades memories to the tide.', genre: 'fantasy', audience: 'adult' } }]);
        const href = String(push.mock.calls[0][0]);
        expect(href.startsWith('/w/ada/books/book_9/interviews/new?')).toBe(true);
        // The address is the ordinary setup query: five questions about the premise entry, recommendations offered.
        const parsed = setupFromQuery(Object.fromEntries(new URLSearchParams(href.split('?')[1])), 'BOOK');
        expect(parsed?.target).toEqual({ scope: 'ELEMENT', elementId: 'el_9' });
        expect(parsed?.setup.length).toEqual({ mode: 'QUESTIONS', questions: 5 });
        expect(parsed?.setup.offerRecommended).toBe(true);
        // The concept is never in an address.
        expect(href).not.toContain('keeper');
    });

    it('asks nothing of the server for an empty box, and words a refusal from its code', async () => {
        const { requests } = mockFetch({
            'POST /api/w/ada/onboarding': { status: 403, json: { error: { code: 'FORBIDDEN', message: 'server words', details: { reason: 'PLAN_LIMIT_EXCEEDED' } } } },
        });
        render(<WelcomeForm workspaceSlug="ada" view={VIEW} canEdit />);
        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: 'Ask me the first five questions' }));
        expect(await screen.findByText('Write something about your book first.')).toBeInTheDocument();
        expect(requests).toEqual([]);

        await user.type(screen.getByLabelText(/Your concept/), 'An idea.');
        await user.click(screen.getByRole('button', { name: 'Ask me the first five questions' }));
        expect(await screen.findByText(/Your plan's books are all in use/)).toBeInTheDocument();
        expect(screen.queryByText('server words')).not.toBeInTheDocument();
        expect(push).not.toHaveBeenCalled();
    });

    it('follows ALREADY_STARTED to the session that exists, never starting another (A-83)', async () => {
        mockFetch({
            'POST /api/w/ada/onboarding': {
                status: 409,
                json: { error: { code: 'CONFLICT', message: 'x', details: { reason: 'ALREADY_STARTED', bookId: 'book_1', premiseElementId: 'el_1', premiseSessionId: 'sess_1' } } },
            },
        });
        render(<WelcomeForm workspaceSlug="ada" view={VIEW} canEdit />);
        const user = userEvent.setup();
        await user.type(screen.getByLabelText(/Your concept/), 'An idea.');
        await user.click(screen.getByRole('button', { name: 'Ask me the first five questions' }));
        await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
        expect(String(push.mock.calls[0][0])).toBe('/w/ada/books/book_1/interviews/sess_1');
    });

    it('starts the premise session when ALREADY_STARTED names a book whose session was never started', async () => {
        mockFetch({
            'POST /api/w/ada/onboarding': {
                status: 409,
                json: { error: { code: 'CONFLICT', message: 'x', details: { reason: 'ALREADY_STARTED', bookId: 'book_1', premiseElementId: 'el_1', premiseSessionId: null } } },
            },
        });
        render(<WelcomeForm workspaceSlug="ada" view={VIEW} canEdit />);
        const user = userEvent.setup();
        await user.type(screen.getByLabelText(/Your concept/), 'An idea.');
        await user.click(screen.getByRole('button', { name: 'Ask me the first five questions' }));
        await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
        expect(String(push.mock.calls[0][0])).toContain('/w/ada/books/book_1/interviews/new?');
    });

    it('skips to the books list, and adds the sample book only where the plan has room', async () => {
        const { requests } = mockFetch({
            'POST /api/w/ada/onboarding/skip': { json: { skipped: true } },
            'POST /api/w/ada/onboarding/sample-book': { status: 201, json: { bookId: 'book_s' } },
        });
        const { unmount } = render(<WelcomeForm workspaceSlug="ada" view={VIEW} canEdit />);
        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: 'Add the sample book' }));
        await waitFor(() => expect(push).toHaveBeenCalledWith('/w/ada/books/book_s'));
        unmount();

        const skipping = render(<WelcomeForm workspaceSlug="ada" view={VIEW} canEdit />);
        await user.click(screen.getByRole('button', { name: 'Skip for now' }));
        await waitFor(() => expect(push).toHaveBeenCalledWith('/w/ada/books'));
        expect(requests.map((r) => r.url)).toEqual(['/api/w/ada/onboarding/sample-book', '/api/w/ada/onboarding/skip']);
        skipping.unmount();

    });

    it('links back to the session once a book was started, and to the sample book once it exists', () => {
        const { unmount } = render(<WelcomeForm workspaceSlug="ada" view={{ ...VIEW, bookId: 'book_1', premiseElementId: 'el_1', premiseSessionId: 'sess_1', bookCount: 2, sampleBookId: 'book_s' }} canEdit />);
        expect(screen.queryByLabelText(/Your concept/)).not.toBeInTheDocument();
        // The session that exists, reopened with its answers (A-83): never the page that starts another.
        expect(screen.getByRole('link', { name: 'Go to my first session' })).toHaveAttribute('href', '/w/ada/books/book_1/interviews/sess_1');
        expect(screen.getByRole('link', { name: 'Open the sample book' })).toHaveAttribute('href', '/w/ada/books/book_s');
        unmount();
        // A book whose premise session was never started: the link starts it.
        render(<WelcomeForm workspaceSlug="ada" view={{ ...VIEW, bookId: 'book_1', premiseElementId: 'el_1' }} canEdit />);
        expect(screen.getByRole('link', { name: 'Go to my first session' })).toHaveAttribute('href', expect.stringContaining('/w/ada/books/book_1/interviews/new?'));
    });

    it('gives a reader no form', () => {
        render(<WelcomeForm workspaceSlug="ada" view={VIEW} canEdit={false} />);
        expect(screen.queryByLabelText(/Your concept/)).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Add the sample book' })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Go to books' })).toHaveAttribute('href', '/w/ada/books');
    });

    it('has no accessibility violations', async () => {
        const { container } = render(<WelcomeForm workspaceSlug="ada" view={VIEW} canEdit />);
        expect(await axe(container)).toHaveNoViolations();
    });
});

describe('the guided tour', () => {
    const initial = { tour: { seen: [] as Array<'BIBLE' | 'CANVAS' | 'GRILL_NEXT'>, dismissed: false }, topic: { kindLabel: 'Premise', fieldLabel: 'Stakes' } };

    it('shows three steps, names the topic by its labels, and marks each step by its own action', async () => {
        const { requests } = mockFetch({ 'POST /api/w/ada/onboarding/tour': { json: { tour: { seen: [], dismissed: false } } } });
        const { container } = render(<OnboardingTour workspaceSlug="ada" bookId="book_1" initial={initial} />);
        expect(screen.getByTestId('tour-progress')).toHaveTextContent('0 of 3 seen');
        expect(screen.getByTestId('tour-topic')).toHaveTextContent('Premise: Stakes');
        expect(screen.getByRole('link', { name: 'Open the relationship map' })).toHaveAttribute('href', '/w/ada/books/book_1/maps/relationship');
        expect(screen.getByRole('link', { name: 'See what to grill next' })).toHaveAttribute('href', '/w/ada/books/book_1/interrogate');
        expect(await axe(container)).toHaveNoViolations();

        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: 'Got it' }));
        expect(screen.getByTestId('tour-progress')).toHaveTextContent('1 of 3 seen');
        expect(screen.getByTestId('tour-step-BIBLE')).toHaveAttribute('data-seen', 'true');
        // jsdom does not navigate: the links' own handlers still run.
        const stay = (e: Event) => e.preventDefault();
        document.addEventListener('click', stay);
        fireEvent.click(screen.getByRole('link', { name: 'Open the relationship map' }));
        fireEvent.click(screen.getByRole('link', { name: 'See what to grill next' }));
        // Every step seen: the tour is gone.
        await waitFor(() => expect(screen.queryByTestId('onboarding-tour')).not.toBeInTheDocument());
        document.removeEventListener('click', stay);
        expect(requests.map((r) => r.body)).toEqual([{ seen: 'BIBLE' }, { seen: 'CANVAS' }, { seen: 'GRILL_NEXT' }]);
    });

    it('hides for good when dismissed, and is not rendered for a tour already seen or hidden', async () => {
        const { requests } = mockFetch({ 'POST /api/w/ada/onboarding/tour': { json: { tour: { seen: [], dismissed: true } } } });
        const { unmount } = render(<OnboardingTour workspaceSlug="ada" bookId="book_1" initial={initial} />);
        await userEvent.setup().click(screen.getByRole('button', { name: 'Hide the tour' }));
        expect(screen.queryByTestId('onboarding-tour')).not.toBeInTheDocument();
        expect(requests.map((r) => r.body)).toEqual([{ dismiss: true }]);
        unmount();
        render(<OnboardingTour workspaceSlug="ada" bookId="book_1" initial={{ ...initial, tour: { seen: ['BIBLE', 'CANVAS', 'GRILL_NEXT'], dismissed: false } }} />);
        expect(screen.queryByTestId('onboarding-tour')).not.toBeInTheDocument();
    });

    it('names no topic when nothing is open', () => {
        mockFetch({});
        render(<OnboardingTour workspaceSlug="ada" bookId="book_1" initial={{ ...initial, topic: null }} />);
        expect(screen.queryByTestId('tour-topic')).not.toBeInTheDocument();
    });

    it('on the sample book’s board, says the book is read-only; on any other board, says nothing of it', () => {
        mockFetch({});
        const { unmount } = render(<OnboardingTour workspaceSlug="ada" bookId="book_1" initial={initial} sample />);
        expect(screen.getByTestId('tour-sample-note')).toHaveTextContent('nothing in it can be changed');
        unmount();
        render(<OnboardingTour workspaceSlug="ada" bookId="book_1" initial={initial} />);
        expect(screen.queryByTestId('tour-sample-note')).not.toBeInTheDocument();
    });
});

describe('email settings', () => {
    const account = { email: 'ada@example.test', emailsOn: true };
    const preferences = [
        { category: 'SESSION_REMINDER' as const, subscribed: false, isDefault: true },
        { category: 'WEEKLY_PROGRESS' as const, subscribed: false, isDefault: true },
    ];

    it('starts with both lifecycle emails off, saves a choice at once and puts it back when the save fails', async () => {
        let fail = false;
        const { requests } = mockFetch({
            'PUT /api/account/email-preferences': () =>
                fail
                    ? { status: 500, json: { error: { code: 'INTERNAL' } } }
                    : { json: { preferences: [{ category: 'SESSION_REMINDER', subscribed: true, isDefault: false }, preferences[1]] } },
        });
        const { container } = render(<EmailSettingsPanel account={account} initialPreferences={preferences} />);
        const reminder = screen.getByRole('checkbox', { name: 'Session reminders' });
        const weekly = screen.getByRole('checkbox', { name: 'Weekly progress' });
        expect(reminder).not.toBeChecked();
        expect(weekly).not.toBeChecked();
        expect(await axe(container)).toHaveNoViolations();

        const user = userEvent.setup();
        await user.click(reminder);
        await waitFor(() => expect(screen.getByTestId('email-notice')).toHaveTextContent('Saved'));
        expect(reminder).toBeChecked();
        expect(requests[0]).toMatchObject({ method: 'PUT', body: { category: 'SESSION_REMINDER', subscribed: true } });

        fail = true;
        await user.click(weekly);
        await waitFor(() => expect(screen.getByTestId('email-notice')).toHaveTextContent('could not be saved'));
        expect(weekly).not.toBeChecked();
    });

    it('shows the address with nothing to confirm (the sign-in provider proved it), and says when email is off', () => {
        mockFetch({});
        const { unmount } = render(<EmailSettingsPanel account={account} initialPreferences={preferences} />);
        expect(screen.getByTestId('email-address')).toHaveTextContent('ada@example.test');
        expect(screen.queryByTestId('email-verified-badge')).not.toBeInTheDocument();
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
        expect(screen.queryByTestId('emails-off')).not.toBeInTheDocument();
        unmount();
        render(<EmailSettingsPanel account={{ ...account, emailsOn: false }} initialPreferences={preferences} />);
        expect(screen.getByTestId('emails-off')).toBeInTheDocument();
    });
});

describe('the sign-in panel (sign-in is social only)', () => {
    beforeEach(() => {
        signInMock.mockReset();
        signInMock.mockResolvedValue(undefined);
    });

    it('offers a button for each configured provider, in order, and no password field or form', async () => {
        const { container } = render(<SignInPanel mode="login" providers={['google', 'azure-ad', 'apple']} testSignIn={false} callbackUrl="/w/ada/books" initialError={null} />);
        expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Continue with Google', 'Continue with Microsoft', 'Continue with Apple']);
        expect(container.querySelector('input')).toBeNull();
        expect(container.querySelector('form')).toBeNull();
        expect(screen.queryByText(/password/i)).toHaveTextContent('There is no password to remember.');
        expect(await axe(container)).toHaveNoViolations();

        await userEvent.setup().click(screen.getByRole('button', { name: 'Continue with Microsoft' }));
        expect(signInMock).toHaveBeenCalledWith('azure-ad', { callbackUrl: '/w/ada/books' });
    });

    it('shows only the providers that are configured', () => {
        render(<SignInPanel mode="signup" providers={['apple']} testSignIn={false} callbackUrl="/" initialError={null} />);
        expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Continue with Apple']);
        expect(screen.getByText(/Your first sign-in creates your account/)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    });

    it('with no provider configured it says so plainly, and offers no dead button', () => {
        render(<SignInPanel mode="login" providers={[]} testSignIn={false} callbackUrl="/" initialError={null} />);
        expect(screen.getByRole('status')).toHaveTextContent('Sign-in is not set up on this server yet.');
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });

    it('words an unvouched address and any other failure from their codes', () => {
        const { unmount } = render(<SignInPanel mode="login" providers={['google']} testSignIn={false} callbackUrl="/" initialError="EmailNotVerified" />);
        expect(screen.getByText('Your sign-in provider has not verified that email address, so it cannot be used to sign in.')).toBeInTheDocument();
        unmount();
        render(<SignInPanel mode="login" providers={['google']} testSignIn={false} callbackUrl="/" initialError="OAuthCallback" />);
        expect(screen.getByText('Something went wrong. Try again.')).toBeInTheDocument();
    });

    it('the test sign-in form appears only when the server says so, labelled as what it is, and names an address', async () => {
        signInMock.mockResolvedValue({ ok: true, error: null });
        render(<SignInPanel mode="signup" providers={[]} testSignIn callbackUrl="/" initialError={null} />);
        expect(screen.getByText(/anyone can sign in as any address, with no proof/)).toBeInTheDocument();
        const user = userEvent.setup();
        await user.type(screen.getByLabelText(/Email/), 'ada@example.test');
        await user.type(screen.getByLabelText(/Your name/), 'Ada');
        await user.click(screen.getByRole('button', { name: 'Sign in (test)' }));
        expect(signInMock).toHaveBeenCalledWith('test-sign-in', { email: 'ada@example.test', name: 'Ada', redirect: false, callbackUrl: '/' });
        await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
    });
});

describe('unsubscribe', () => {
    it('unsubscribes on opening the link, and sends the person to Settings to turn it back on (#106 item 3)', async () => {
        window.history.replaceState(null, '', '/unsubscribe#t=signed.token');
        const { requests } = mockFetch({ 'POST /api/email/unsubscribe': () => ({ json: { category: 'WEEKLY_PROGRESS', subscribed: false } }) });
        render(<Unsubscribe />);
        expect(await screen.findByTestId('unsubscribe-done')).toHaveTextContent('You will no longer get this email: Weekly progress.');
        expect(screen.getByTestId('unsubscribe-done')).toHaveTextContent('To turn it back on, sign in and open Settings → Email.');
        expect(requests).toEqual([{ method: 'POST', url: '/api/email/unsubscribe', body: { token: 'signed.token' } }]);
        // No undo on the page: the link only ever turns an email off.
        expect(screen.queryByRole('button')).toBeNull();
        expect(screen.getByRole('link', { name: 'Open Inkquisitor' })).toHaveAttribute('href', '/');
    });

    it('says an expired link has expired, not that it is broken', async () => {
        window.history.replaceState(null, '', '/unsubscribe#t=signed.token');
        mockFetch({ 'POST /api/email/unsubscribe': { status: 400, json: { error: { message: 'x', details: { reason: 'TOKEN_EXPIRED' } } } } });
        render(<Unsubscribe />);
        expect(await screen.findByTestId('unsubscribe-expired')).toHaveTextContent('This link has expired');
    });

    it('says a link without a valid token does not work', async () => {
        const { requests } = mockFetch({});
        render(<Unsubscribe />);
        expect(await screen.findByTestId('unsubscribe-invalid')).toBeInTheDocument();
        expect(requests).toEqual([]);
    });
});
