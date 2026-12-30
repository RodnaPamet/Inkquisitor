/**
 * Plans and billing (Phase 7.1, D43), rendered: the Billing page's plan, usage against it and the three plans with
 * Stripe's own prices; Upgrade offered only for the plans a checkout may start, and a refusal worded from its code;
 * self-hosted mode says every workspace has the top plan and offers nothing to buy; a gated control is never hidden
 * but names the plan that unlocks it (the export kinds), the See plans link only for a viewer who may open the page;
 * a plan refusal from the server is worded with that plan, never the server's sentence; axe.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { Toaster } from 'sonner';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/settings/billing',
    useSearchParams: () => new URLSearchParams(),
}));

import { BillingPanel } from '@/components/billing/BillingPanel';
import { ExportsPage } from '@/components/exports/ExportsPage';
import { UsageMeterNote } from '@/components/billing/UsageMeterNote';
import { CODE_SETUP_DEFAULTS } from '@/lib/interview/setup';
import { KeyboardShortcutProvider } from '@/lib/hooks/use-keyboard-shortcut';
import { PLAN_FEATURES, PLAN_TABLE, PLANS, planCeilingMicroUsd } from '@/lib/billing/plans';
import type { BillingPageView, UsageMeter } from '@/lib/billing/view';
import type { ExportsPageView } from '@/lib/export/api-client';
import { mockFetch } from '../helpers/bible-ui';

function usage(over: Partial<UsageMeter> = {}): UsageMeter {
    return {
        mode: 'SAAS',
        plan: 'FREE',
        period: '2026-12',
        questions: { used: 120, allowance: 150, remaining: 30 },
        deepSessions: 0,
        ai: { spentMicroUsd: 1_250_000, reservedMicroUsd: 0, ceilingMicroUsd: 2_000_000 },
        sessionMicroUsdPerToken: 15,
        canManageBilling: true,
        ...over,
    };
}

function billingView(over: Partial<BillingPageView> = {}): BillingPageView {
    const offers = PLANS.map((plan) => ({
        plan,
        books: PLAN_TABLE[plan].limits.BOOKS,
        questionsPerMonth: PLAN_TABLE[plan].limits.QUESTIONS_PER_MONTH,
        aiCapMicroUsd: planCeilingMicroUsd(plan),
        features: PLAN_FEATURES.filter((f) => PLAN_TABLE[plan].features.has(f)),
        price: plan === 'FREE' ? null : { unitAmount: plan === 'PRO' ? 1900 : 900, currency: 'usd', interval: 'month' },
    }));
    return { mode: 'SAAS', plan: 'FREE', status: 'NONE', currentPeriodEnd: null, cancelAtPeriodEnd: false, usage: usage(), books: 1, offers, checkoutPlans: ['AUTHOR', 'PRO'], canManage: false, writableBooks: null, ...over };
}

function mountBilling(view: BillingPageView, checkout: 'success' | 'cancelled' | null = null) {
    return render(
        <>
            <BillingPanel workspaceSlug="ada" initial={view} checkout={checkout} />
            <Toaster />
        </>,
    );
}

describe('BillingPanel', () => {
    it('shows the plan, the month against it and the plans with Stripe’s prices; Upgrade only where a checkout may start', async () => {
        const { container } = mountBilling(billingView());
        expect(screen.getByRole('heading', { name: 'Your plan: Free' })).toBeInTheDocument();
        expect(screen.getByTestId('billing-usage-questions')).toHaveTextContent('120 of 150 generated questions');
        expect(screen.getByTestId('billing-usage-ai')).toHaveTextContent('$1.25');
        expect(screen.getByTestId('billing-usage-ai')).toHaveTextContent('$2.00');
        expect(within(screen.getByTestId('billing-offer-PRO')).getByText('$19.00 a month')).toBeInTheDocument();
        expect(within(screen.getByTestId('billing-offer-FREE')).getByText('Current plan')).toBeInTheDocument();
        // The Free plan's exports, as the plan table has them (a game's Markdown design document among them, owner 2026-12-30).
        expect(within(screen.getByTestId('billing-offer-FREE')).getByText("Markdown exports of the manuscript, the bible and a game's design document")).toBeInTheDocument();
        expect(document.getElementById('billing-upgrade-AUTHOR')).not.toBeNull();
        expect(document.getElementById('billing-upgrade-PRO')).not.toBeNull();
        expect(document.getElementById('billing-manage')).toBeNull();
        expect(await axe(container)).toHaveNoViolations();
    });

    it('words a refused checkout from its code, never the server’s sentence', async () => {
        const { requests } = mockFetch({
            'POST /api/w/ada/billing/checkout': { status: 409, json: { error: { code: 'CONFLICT', message: 'server words', details: { reason: 'BILLING_NOT_CONFIGURED' } } } },
        });
        mountBilling(billingView());
        fireEvent.click(document.getElementById('billing-upgrade-PRO')!);
        expect(await screen.findByTestId('billing-error')).toHaveTextContent('Billing is not set up on this server.');
        expect(requests.find((r) => r.method === 'POST')!.body).toEqual({ plan: 'PRO' });
        expect(screen.queryByText('server words')).toBeNull();
    });

    it('a paid plan with a customer offers Manage billing and no second checkout', () => {
        mountBilling(billingView({ plan: 'PRO', status: 'ACTIVE', currentPeriodEnd: '2027-01-05T00:00:00.000Z', checkoutPlans: [], canManage: true, usage: usage({ plan: 'PRO', questions: { used: 900, allowance: null, remaining: null } }) }));
        expect(screen.getByRole('heading', { name: 'Your plan: Pro' })).toBeInTheDocument();
        expect(screen.getByText(/Active/)).toHaveTextContent('2027');
        expect(screen.getByTestId('billing-usage-questions')).toHaveTextContent('900 generated questions (no monthly limit)');
        expect(document.getElementById('billing-manage')).not.toBeNull();
        expect(document.getElementById('billing-upgrade-AUTHOR')).toBeNull();
    });

    it('self-hosted: every workspace has the top plan, and there is nothing to buy', () => {
        mountBilling(billingView({ mode: 'SELFHOSTED', plan: 'PRO', checkoutPlans: [], usage: usage({ mode: 'SELFHOSTED', plan: 'PRO', questions: { used: 3, allowance: null, remaining: null } }) }));
        expect(screen.getByTestId('billing-self-hosted')).toBeInTheDocument();
        expect(screen.getByTestId('billing-panel')).toHaveAttribute('data-plan', 'PRO');
        expect(document.querySelector('[id^="billing-upgrade-"]')).toBeNull();
    });

    it('#97: past the plan’s book limit it offers the choice of writable books, at most the limit, and saves it', async () => {
        const writableBooks = {
            allows: 1,
            current: 2,
            chosen: false,
            truncated: false,
            books: [
                { id: 'b_new', title: 'The Salt Roads', medium: 'BOOK' as const, writable: true },
                { id: 'b_old', title: 'The Weir', medium: 'BOOK' as const, writable: false },
            ],
        };
        const { requests } = mockFetch({
            'PUT /api/w/ada/billing/writable-books': { json: { writableBooks: { ...writableBooks, chosen: true, books: [{ id: 'b_old', title: 'The Weir', medium: 'BOOK' as const, writable: true }, { id: 'b_new', title: 'The Salt Roads', medium: 'BOOK' as const, writable: false }] } } },
        });
        const { container } = mountBilling(billingView({ books: 2, writableBooks }));
        const section = screen.getByTestId('billing-writable-books');
        expect(section).toHaveTextContent('Your Free plan keeps');
        expect(section).toHaveTextContent('writable, and this workspace has 2');
        expect(section).toHaveTextContent('Until you choose, the books you worked on most recently stay writable.');
        expect(await axe(container)).toHaveNoViolations();
        const save = document.getElementById('billing-writable-books-save')!;
        // Two chosen is past the limit: Save is off and the count says so.
        fireEvent.click(document.getElementById('writable-book-b_old')!);
        expect(section).toHaveTextContent('2 of 1 chosen');
        expect(save).toBeDisabled();
        fireEvent.click(document.getElementById('writable-book-b_new')!);
        expect(save).not.toBeDisabled();
        fireEvent.click(save);
        expect(await within(section).findByText('Saved. The books you chose are writable; the others are read-only.')).toBeInTheDocument();
        expect(requests.find((r) => r.method === 'PUT')!.body).toEqual({ bookIds: ['b_old'] });
        expect(section).toHaveTextContent('The writable books are the ones you chose.');
    });

    it('#97: within the plan there is nothing to choose', () => {
        mountBilling(billingView());
        expect(screen.queryByTestId('billing-writable-books')).toBeNull();
    });

    it('#98: an ending subscription is offered “Keep my subscription”, and keeping it asks the server', async () => {
        const { requests } = mockFetch({ 'POST /api/w/ada/billing/keep-subscription': { json: { cancelAtPeriodEnd: false } } });
        const { container } = mountBilling(
            billingView({ plan: 'AUTHOR', status: 'ACTIVE', currentPeriodEnd: '2027-01-05T00:00:00.000Z', cancelAtPeriodEnd: true, canManage: true, checkoutPlans: [] }),
        );
        const ending = screen.getByTestId('billing-ending');
        expect(ending).toHaveTextContent('will not renew');
        expect(await axe(container)).toHaveNoViolations();
        fireEvent.click(document.getElementById('billing-keep-subscription')!);
        expect(await screen.findByTestId('billing-kept')).toHaveTextContent('will renew as before');
        expect(requests.filter((r) => r.method === 'POST' && r.url.endsWith('/billing/keep-subscription'))).toHaveLength(1);
        expect(screen.queryByTestId('billing-ending')).toBeNull();
    });

    it('#98: a subscription that is not ending offers nothing to keep, and a refusal is worded from its code', async () => {
        const first = mountBilling(billingView({ plan: 'AUTHOR', status: 'ACTIVE', cancelAtPeriodEnd: false, canManage: true, checkoutPlans: [] }));
        expect(screen.queryByTestId('billing-ending')).toBeNull();
        first.unmount();
        mockFetch({ 'POST /api/w/ada/billing/keep-subscription': { status: 503, json: { error: { message: 'raw server sentence', details: { reason: 'STRIPE_UNAVAILABLE' } } } } });
        const view = billingView({ plan: 'AUTHOR', status: 'ACTIVE', cancelAtPeriodEnd: true, canManage: true, checkoutPlans: [] });
        mountBilling(view);
        fireEvent.click(document.getElementById('billing-keep-subscription')!);
        expect(await screen.findByRole('alert')).toHaveTextContent('Stripe could not be reached');
        expect(screen.getByTestId('billing-ending')).toBeInTheDocument();
    });

    it('says what happened after checkout without claiming the plan changed', () => {
        mountBilling(billingView(), 'success');
        expect(screen.getByTestId('billing-checkout-success')).toHaveTextContent('as soon as Stripe confirms');
        expect(screen.getByRole('heading', { name: 'Your plan: Free' })).toBeInTheDocument();
    });
});

const BOOK = { id: 'book_1', title: 'The Salt Roads', medium: 'BOOK' as const };
const EXPORTS_API = '/api/w/ada/books/book_1/exports';
const EXPORTS: ExportsPageView = {
    book: BOOK,
    exports: [],
    truncated: false,
    cover: null,
    coverMinimums: { asOf: '2026-12-04', recommended: { width: 1600, height: 2560 } },
    unknownKindExports: 0,
    holds: { words: 82_000, scenes: 40, elements: 12 },
    game: null,
};

function mountExports(planAccess: { plan: 'FREE' | 'AUTHOR' | 'PRO'; canManageBilling: boolean } | null) {
    return render(
        <KeyboardShortcutProvider>
            <ExportsPage workspaceSlug="ada" book={BOOK} initial={EXPORTS} planAccess={planAccess} />
            <Toaster />
        </KeyboardShortcutProvider>,
    );
}

describe('a gated control (D43 item 3: never hidden, names the plan that unlocks it)', () => {
    it('every export kind stays offered; one the Free plan does not include names the Author plan, with See plans for the OWNER', async () => {
        mockFetch({ [`GET ${EXPORTS_API}`]: { json: EXPORTS } });
        mountExports({ plan: 'FREE', canManageBilling: true });
        fireEvent.click(document.getElementById('exports-new')!);
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getAllByRole('radio').length).toBeGreaterThanOrEqual(6);
        const gate = within(dialog).getByTestId('plan-gate');
        expect(gate).toHaveTextContent('Needs the Author plan');
        expect(within(gate).getByRole('link', { name: 'See plans' })).toHaveAttribute('href', '/w/ada/settings/billing');
        fireEvent.click(within(dialog).getByRole('radio', { name: /^Manuscript \(Markdown\)/ }));
        expect(within(dialog).queryByTestId('plan-gate')).toBeNull();
        expect(await axe(dialog)).toHaveNoViolations();
    });

    it('a member who cannot open the Billing page is shown the plan without the link; a paid plan sees no gate', async () => {
        mockFetch({ [`GET ${EXPORTS_API}`]: { json: EXPORTS } });
        const { unmount } = mountExports({ plan: 'FREE', canManageBilling: false });
        fireEvent.click(document.getElementById('exports-new')!);
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByTestId('plan-gate')).toHaveTextContent('Needs the Author plan');
        expect(within(dialog).queryByRole('link', { name: 'See plans' })).toBeNull();
        unmount();
        mountExports({ plan: 'AUTHOR', canManageBilling: true });
        fireEvent.click(document.getElementById('exports-new')!);
        expect(within(await screen.findByRole('dialog')).queryByTestId('plan-gate')).toBeNull();
    });

    it('a plan refusal from the server is worded with the plan that unlocks it, never the server’s sentence', async () => {
        mockFetch({
            [`GET ${EXPORTS_API}`]: { json: EXPORTS },
            [`POST ${EXPORTS_API}`]: {
                status: 403,
                json: { error: { code: 'FORBIDDEN', message: 'server words', details: { reason: 'PLAN_FEATURE_REQUIRED', feature: 'EXPORTS_ALL', plan: 'FREE', unlockedBy: 'AUTHOR' } } },
            },
        });
        mountExports(null);
        fireEvent.click(document.getElementById('exports-new')!);
        const dialog = await screen.findByRole('dialog');
        fireEvent.click(within(dialog).getByRole('radio', { name: /^EPUB/ }));
        fireEvent.click(document.getElementById('exports-request-submit')!);
        expect(await screen.findByText("This export is part of the Author plan. Your Free plan exports the manuscript, the bible and a game's design document as Markdown.")).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByText('server words')).toBeNull());
    });
});

describe('the setup sheet’s meter (shown before a session starts)', () => {
    it('shows the month against the plan and what this session uses at most', () => {
        render(<UsageMeterNote usage={usage()} setup={{ ...CODE_SETUP_DEFAULTS, length: { mode: 'QUESTIONS', questions: 12 } }} />);
        expect(screen.getByTestId('usage-meter-questions')).toHaveTextContent('120 of 150 generated questions used');
        expect(screen.getByTestId('usage-meter-estimate')).toHaveTextContent('at most 12 questions');
        expect(screen.queryByTestId('usage-meter-over')).toBeNull();
    });

    it('says when the month cannot take the session, and when the usage could not be read', () => {
        const { unmount } = render(<UsageMeterNote usage={usage()} setup={{ ...CODE_SETUP_DEFAULTS, length: { mode: 'QUESTIONS', questions: 40 } }} />);
        expect(screen.getByTestId('usage-meter-over')).toHaveTextContent('more questions than your plan has left this month (30)');
        unmount();
        render(<UsageMeterNote usage={null} setup={CODE_SETUP_DEFAULTS} />);
        expect(screen.getByTestId('usage-meter')).toHaveTextContent("This month's usage could not be read.");
    });
});
