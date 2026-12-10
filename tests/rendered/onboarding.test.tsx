/**
 * Onboarding and the account-email pages (Phase 7.2, D44), rendered.
 *
 *   the welcome form: one box, a genre, an audience, one button that makes the book and goes STRAIGHT to the premise
 *   session's address; refusals worded from their codes; a reader gets no form; the sample book offered only with room
 *   the tour: three steps, each marked by its own action, gone when all are seen or it is hidden
 *   the email settings: opt-in boxes saved at once and put back on failure
 *   forgot / reset / verify / unsubscribe: a link's token read from the URL fragment and sent only in a POST body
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

import { ForgotPasswordForm } from '@/components/auth/ForgotPasswordForm';
import { ResetPasswordForm } from '@/components/auth/ResetPasswordForm';
import { VerifyEmail } from '@/components/auth/VerifyEmail';
import { Unsubscribe } from '@/components/email/Unsubscribe';
import { OnboardingTour } from '@/components/onboarding/OnboardingTour';
import { WelcomeForm } from '@/components/onboarding/WelcomeForm';
import { EmailSettingsPanel } from '@/components/settings/EmailSettingsPanel';
import type { OnboardingView } from '@/app-layer/usecases/onboarding';
import { setupFromQuery } from '@/lib/interview/setup';
import { mockFetch } from '../helpers/bible-ui';

const VIEW: OnboardingView = { bookId: null, premiseElementId: null, skipped: false, bookCount: 0, sampleBookId: null, canAddBook: true, tour: { seen: [], dismissed: false } };
const TOKEN = 'ab'.repeat(32);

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
        const parsed = setupFromQuery(Object.fromEntries(new URLSearchParams(href.split('?')[1])));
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

    it('follows ALREADY_STARTED to the session that exists', async () => {
        mockFetch({
            'POST /api/w/ada/onboarding': { status: 409, json: { error: { code: 'CONFLICT', message: 'x', details: { reason: 'ALREADY_STARTED', bookId: 'book_1', premiseElementId: 'el_1' } } } },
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

        render(<WelcomeForm workspaceSlug="ada" view={{ ...VIEW, canAddBook: false }} canEdit />);
        expect(screen.queryByRole('button', { name: 'Add the sample book' })).not.toBeInTheDocument();
        expect(screen.getByTestId('welcome-sample-no-room')).toBeInTheDocument();
    });

    it('links back to the session once a book was started, and to the sample book once it exists', () => {
        render(<WelcomeForm workspaceSlug="ada" view={{ ...VIEW, bookId: 'book_1', premiseElementId: 'el_1', bookCount: 2, sampleBookId: 'book_s' }} canEdit />);
        expect(screen.queryByLabelText(/Your concept/)).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Go to my first session' })).toHaveAttribute('href', expect.stringContaining('/w/ada/books/book_1/interviews/new?'));
        expect(screen.getByRole('link', { name: 'Open the sample book' })).toHaveAttribute('href', '/w/ada/books/book_s');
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
});

describe('email settings', () => {
    const account = { email: 'ada@example.test', verified: false, emailsOn: true };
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

    it('offers the confirmation link again only for an unconfirmed address on a deployment that sends email', async () => {
        const { requests } = mockFetch({ 'POST /api/account/email-verification': { status: 202, json: { queued: true, verified: false } } });
        const { unmount } = render(<EmailSettingsPanel account={account} initialPreferences={preferences} />);
        expect(screen.getByTestId('email-verified-badge')).toHaveTextContent('Not confirmed yet');
        await userEvent.setup().click(screen.getByRole('button', { name: 'Send the confirmation link again' }));
        await waitFor(() => expect(screen.getByTestId('email-notice')).toBeInTheDocument());
        expect(requests).toHaveLength(1);
        unmount();

        const verified = render(<EmailSettingsPanel account={{ ...account, verified: true }} initialPreferences={preferences} />);
        expect(screen.getByTestId('email-verified-badge')).toHaveTextContent('Confirmed');
        expect(screen.queryByRole('button', { name: 'Send the confirmation link again' })).not.toBeInTheDocument();
        verified.unmount();

        render(<EmailSettingsPanel account={{ ...account, emailsOn: false }} initialPreferences={preferences} />);
        expect(screen.queryByRole('button', { name: 'Send the confirmation link again' })).not.toBeInTheDocument();
        expect(screen.getByTestId('emails-off')).toBeInTheDocument();
    });
});

describe('forgot and reset password', () => {
    it('says the same thing whatever the address, and only after the request', async () => {
        const { requests } = mockFetch({ 'POST /api/auth/forgot-password': { status: 202, json: { accepted: true } } });
        render(<ForgotPasswordForm />);
        const user = userEvent.setup();
        await user.type(screen.getByLabelText(/Email/), 'ada@example.test');
        await user.click(screen.getByRole('button', { name: 'Send the link' }));
        expect(await screen.findByTestId('forgot-sent')).toHaveTextContent('If an account with a password uses that address');
        expect(requests).toEqual([{ method: 'POST', url: '/api/auth/forgot-password', body: { email: 'ada@example.test' } }]);
    });

    it('reads the token from the fragment, clears it from the address bar and sends it only in the body', async () => {
        window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);
        const { requests } = mockFetch({ 'POST /api/auth/reset-password': { json: { reset: true } } });
        render(<ResetPasswordForm />);
        const input = await screen.findByLabelText(/New password/);
        expect(window.location.hash).toBe('');
        const user = userEvent.setup();
        await user.type(input, 'quill-and-parchment-nine');
        await user.click(screen.getByRole('button', { name: 'Set the password' }));
        await waitFor(() => expect(replace).toHaveBeenCalledWith('/login?reset=1'));
        expect(requests).toEqual([{ method: 'POST', url: '/api/auth/reset-password', body: { token: TOKEN, password: 'quill-and-parchment-nine' } }]); // pragma: allowlist secret (a test input, not a credential)
    });

    it('words a dead link from its code and offers a new one; with no token it asks for the link', async () => {
        window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);
        mockFetch({ 'POST /api/auth/reset-password': { status: 400, json: { error: { code: 'VALIDATION_ERROR', message: 'x', details: { reason: 'TOKEN_EXPIRED' } } } } });
        const { unmount } = render(<ResetPasswordForm />);
        const user = userEvent.setup();
        await user.type(await screen.findByLabelText(/New password/), 'quill-and-parchment-nine');
        await user.click(screen.getByRole('button', { name: 'Set the password' }));
        expect(await screen.findByText(/This link has expired/)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Ask for a new link' })).toHaveAttribute('href', '/forgot-password');
        expect(replace).not.toHaveBeenCalled();
        unmount();

        window.history.replaceState(null, '', '/reset-password');
        render(<ResetPasswordForm />);
        expect(await screen.findByTestId('reset-missing')).toBeInTheDocument();
    });
});

describe('verify email and unsubscribe', () => {
    it('confirms with the fragment token; signed out, it keeps the token for after the sign-in', async () => {
        window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`);
        const first = mockFetch({ 'POST /api/account/email-verification/confirm': { status: 401, json: { error: { code: 'UNAUTHENTICATED', message: 'x' } } } });
        const signedOut = render(<VerifyEmail />);
        expect(await screen.findByTestId('verify-sign-in')).toBeInTheDocument();
        expect(first.requests[0].body).toEqual({ token: TOKEN });
        expect(window.location.hash).toBe('');
        expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login?callbackUrl=%2Fverify-email');
        signedOut.unmount();

        // Back from the sign-in, with no fragment: the kept token is sent, then forgotten.
        const second = mockFetch({ 'POST /api/account/email-verification/confirm': { json: { verified: true } } });
        render(<VerifyEmail />);
        expect(await screen.findByTestId('verify-done')).toBeInTheDocument();
        expect(second.requests[0].body).toEqual({ token: TOKEN });
        expect(window.sessionStorage.length).toBe(0);
    });

    it('words a refusal from its code', async () => {
        window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`);
        mockFetch({ 'POST /api/account/email-verification/confirm': { status: 400, json: { error: { code: 'VALIDATION_ERROR', message: 'x', details: { reason: 'OTHER_ACCOUNT' } } } } });
        render(<VerifyEmail />);
        expect(await screen.findByTestId('verify-error')).toHaveTextContent('belongs to a different account');
    });

    it('unsubscribes on opening the link, and the same page turns it back on', async () => {
        window.history.replaceState(null, '', '/unsubscribe#t=signed.token');
        let subscribed = false;
        const { requests } = mockFetch({ 'POST /api/email/unsubscribe': () => ({ json: { category: 'WEEKLY_PROGRESS', subscribed } }) });
        render(<Unsubscribe />);
        expect(await screen.findByTestId('unsubscribe-done')).toHaveTextContent('You will no longer get this email: Weekly progress.');
        expect(requests[0]).toEqual({ method: 'POST', url: '/api/email/unsubscribe', body: { token: 'signed.token', subscribed: false } });
        subscribed = true;
        await userEvent.setup().click(screen.getByRole('button', { name: 'Turn it back on' }));
        await waitFor(() => expect(screen.getByTestId('unsubscribe-done')).toHaveAttribute('data-subscribed', 'true'));
        expect(requests[1].body).toEqual({ token: 'signed.token', subscribed: true });
    });

    it('says a link without a valid token does not work', async () => {
        const { requests } = mockFetch({});
        render(<Unsubscribe />);
        expect(await screen.findByTestId('unsubscribe-invalid')).toBeInTheDocument();
        expect(requests).toEqual([]);
    });
});
