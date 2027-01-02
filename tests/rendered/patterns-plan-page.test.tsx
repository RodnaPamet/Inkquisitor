/**
 * A story plan's page (Phase 8.3c; D55, D63, D64), rendered from a synthetic view: each pin's state in words, Re-pin
 * offered only on a changed pattern and Remove only on the last; gaps and conflicts worded from their codes, each
 * linking to the row it names (a role or step on the page, an entry's own page); a refusal of the version lock said
 * with Reload and never sent again; any other refusal worded from its code, never the server's sentence; a reader sees
 * the plan and no control; a book's plan list hides a deleted plan at once behind the undo toast; axe.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { toast } from 'sonner';
import { BookPatternsPage } from '@/components/patterns/plans/BookPatternsPage';
import { PlanPage } from '@/components/patterns/plans/PlanPage';
import type { BookPatternsView, PlanPageView } from '@/app-layer/usecases/recombination-plan-page';

const refresh = jest.fn();
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh, replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ws/books/b1/patterns/p1',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('sonner', () => {
    const t = Object.assign(jest.fn(), { error: jest.fn(), success: jest.fn(), custom: jest.fn(() => 'toast'), dismiss: jest.fn() });
    return { toast: t, Toaster: () => null };
});

const BOOK = { id: 'b1', title: 'The Salt Road' };

function view(over: Partial<PlanPageView> = {}): PlanPageView {
    return {
        id: 'p1',
        bookId: 'b1',
        title: 'A descent',
        notes: null,
        version: 7,
        verdict: 'INCOMPLETE',
        truncated: false,
        unreviewed: [],
        patterns: [
            { position: 1, key: 'FixtureGuide', label: 'a guide offered', operator: null, pin: { state: 'CHANGED' } },
            { position: 2, key: 'FixtureReturn', label: 'the return home', operator: 'CHAIN', pin: { state: 'CURRENT' } },
        ],
        roles: [
            { key: 'p1:guide', anchor: 'plan-role-p1-guide', label: 'the one who leads', kinds: ['CHARACTER'], kindLabels: ['Character'], element: null, elementLost: true },
            { key: 'p1:traveller', anchor: 'plan-role-p1-traveller', label: 'the traveller', kinds: ['CHARACTER'], kindLabels: ['Character'], element: { id: 'e1', name: 'Mira' }, elementLost: false },
        ],
        steps: [{ key: 'p1:offer', anchor: 'plan-step-p1-offer', position: 1, label: 'the offer to lead', move: 'OFFER_GUIDANCE', beat: null, beatLost: false, skipped: false }],
        gaps: [
            { code: 'ROLE_UNBOUND', words: { role: 'the one who leads' }, lost: true, links: [{ to: 'ROLE', anchor: 'plan-role-p1-guide', label: 'the one who leads' }] },
            { code: 'ROLE_FIELDS_EMPTY', words: { role: 'the traveller', fields: 'Want' }, lost: false, links: [{ to: 'ELEMENT', id: 'e1', label: 'Mira' }] },
        ],
        conflicts: [{ code: 'OUT_OF_ORDER', words: { a: 'the offer to lead', b: 'the descent', order: 'STORY' }, lost: false, links: [{ to: 'STEP', anchor: 'plan-step-p1-offer', label: 'the offer to lead' }] }],
        constraints: [
            { key: 'k1', kind: 'BEFORE', words: { a: 'the offer to lead', b: 'the descent' }, order: 'TELLING', result: { state: 'NOT_ASSESSED', reason: 'NO_LINKED_SCENES' } },
            { key: 'k2', kind: 'DISTINCT', words: { a: 'the traveller', b: 'the one who leads' }, order: null, result: { state: 'HOLDS' } },
        ],
        access: { canChange: true, canDelete: true, featureMissing: false },
        catalogue: [{ name: 'FixtureGuide', label: 'a guide offered', roles: [{ key: 'guide', label: 'the one who leads' }] }],
        ...over,
    };
}

function answer(status: number, body: unknown) {
    return { ok: status < 400, status, json: async () => body } as Response;
}

beforeEach(() => {
    refresh.mockClear();
    (toast.error as jest.Mock).mockClear();
    global.fetch = jest.fn(async () => answer(200, { elements: [], nextCursor: null })) as never;
});

describe('the plan page', () => {
    it('words each pin, offers Re-pin only on a changed pattern and Remove only on the last', () => {
        render(<PlanPage workspaceSlug="ws" book={BOOK} view={view()} canManageBilling={false} />);
        const rows = screen.getAllByTestId('plan-pattern');
        expect(rows[0]).toHaveAttribute('data-pin', 'CHANGED');
        expect(within(rows[0]).getByText('The pattern changed since you added it.')).toBeInTheDocument();
        expect(within(rows[0]).getByTestId('plan-repin')).toBeInTheDocument();
        expect(within(rows[0]).queryByTestId('plan-remove-pattern')).toBeNull();
        expect(within(rows[1]).queryByTestId('plan-repin')).toBeNull();
        expect(within(rows[1]).getByTestId('plan-remove-pattern')).toBeInTheDocument();
        expect(within(rows[1]).getByText(/then/)).toBeInTheDocument();
    });

    it('says a pin is not assessed, never changed, when no catalogue mounts', () => {
        const v = view({ patterns: [{ position: 1, key: 'FixtureGuide', label: null, operator: null, pin: { state: 'NOT_ASSESSED', reason: 'CATALOGUE_NOT_MOUNTABLE' } }], catalogue: null });
        render(<PlanPage workspaceSlug="ws" book={BOOK} view={v} canManageBilling={false} />);
        const row = screen.getByTestId('plan-pattern');
        expect(within(row).getByText('Not assessed: the catalogue cannot be used right now.')).toBeInTheDocument();
        expect(within(row).queryByTestId('plan-repin')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Pattern' })).toBeNull();
        expect(screen.getByText('The catalogue is not mounted here, so no pattern can be added.')).toBeInTheDocument();
    });

    it('words gaps and conflicts from their codes, each linking to the row it names', () => {
        render(<PlanPage workspaceSlug="ws" book={BOOK} view={view()} canManageBilling={false} />);
        const gaps = screen.getByTestId('plan-gaps');
        expect(within(gaps).getByText('“the one who leads” is not bound to an entry.')).toBeInTheDocument();
        expect(within(gaps).getByText('Its entry was deleted.')).toBeInTheDocument();
        expect(within(gaps).getByRole('link', { name: 'the one who leads' })).toHaveAttribute('href', '#plan-role-p1-guide');
        expect(within(gaps).getByRole('link', { name: 'Mira' })).toHaveAttribute('href', '/w/ws/books/b1/elements/e1');
        const conflicts = screen.getByTestId('plan-conflicts');
        expect(within(conflicts).getByText('“the offer to lead” should happen before “the descent” in the story, but its beat comes after.')).toBeInTheDocument();
        expect(within(conflicts).getByRole('link', { name: 'the offer to lead' })).toHaveAttribute('href', '#plan-step-p1-offer');
        // the rows the links name are on the page
        expect(document.getElementById('plan-role-p1-guide')).not.toBeNull();
        expect(document.getElementById('plan-step-p1-offer')).not.toBeNull();
        // and the constraints say how each stands, never a bare pass
        const constraints = screen.getAllByTestId('plan-constraint');
        expect(constraints[0]).toHaveAttribute('data-state', 'NOT_ASSESSED');
        expect(within(constraints[0]).getByText('Not assessed: link scenes to the beats to check the telling order.')).toBeInTheDocument();
    });

    it('says a refusal of the version lock, with Reload, and sends nothing again', async () => {
        const fetchMock = jest.fn(async () => answer(409, { error: { details: { reason: 'VERSION_CONFLICT', currentVersion: 8, expectedVersion: 7 } } }));
        global.fetch = fetchMock as never;
        render(<PlanPage workspaceSlug="ws" book={BOOK} view={view()} canManageBilling={false} />);
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Unbind' }));
        });
        await waitFor(() => expect(screen.getByTestId('plan-conflict')).toBeInTheDocument());
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(JSON.parse(String(init.body))).toEqual({ expectedVersion: 7, roleKey: 'p1:traveller', elementId: null });
        // While the conflict stands nothing more is offered.
        expect(screen.queryByRole('button', { name: 'Unbind' })).toBeNull();
        expect(refresh).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('words any other refusal from its code, never the server’s sentence', async () => {
        global.fetch = jest.fn(async () => answer(409, { error: { message: 'server words', details: { reason: 'NO_PATTERN' } } })) as never;
        render(<PlanPage workspaceSlug="ws" book={BOOK} view={view()} canManageBilling={false} />);
        await act(async () => {
            fireEvent.click(screen.getByTestId('plan-remove-pattern'));
        });
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('This plan has no pattern to remove.'));
        expect(screen.queryByTestId('plan-conflict')).toBeNull();
    });

    it('offers a reader nothing to change', () => {
        render(<PlanPage workspaceSlug="ws" book={BOOK} view={view({ access: { canChange: false, canDelete: false, featureMissing: false } })} canManageBilling={false} />);
        expect(screen.queryAllByRole('button')).toHaveLength(0);
        expect(within(screen.getByTestId('plan-roles')).getByRole('link', { name: 'Mira' })).toBeInTheDocument();
    });

    it('names a plan with no pattern not assessed, and lists nothing as missing', () => {
        render(<PlanPage workspaceSlug="ws" book={BOOK} view={view({ verdict: 'NOT_ASSESSED', patterns: [], roles: [], steps: [], gaps: [], conflicts: [], constraints: [] })} canManageBilling={false} />);
        expect(screen.getByTestId('plan-verdict')).toHaveAttribute('data-verdict', 'NOT_ASSESSED');
        expect(screen.getByText('Not assessed: the plan has no pattern yet.')).toBeInTheDocument();
        expect(screen.queryByText('Nothing is missing from what the check read.')).toBeNull();
    });

    it('has no axe violations', async () => {
        const { container } = render(<PlanPage workspaceSlug="ws" book={BOOK} view={view()} canManageBilling={false} />);
        expect(await axe(container)).toHaveNoViolations();
    });
});

describe('a book’s plan list', () => {
    const LIST: BookPatternsView = {
        plans: [
            { id: 'p1', title: 'A descent', version: 3, createdAt: '2027-01-01T00:00:00.000Z' },
            { id: 'p2', title: 'A return', version: 1, createdAt: '2027-01-02T00:00:00.000Z' },
        ],
        truncated: false,
        access: { canChange: true, canDelete: true, featureMissing: false },
        room: true,
    };

    it('lists the plans as links and hides a deleted one at once, behind the undo toast', () => {
        render(<BookPatternsPage workspaceSlug="ws" book={BOOK} view={LIST} canManageBilling={false} />);
        expect(screen.getByRole('link', { name: 'A descent' })).toHaveAttribute('href', '/w/ws/books/b1/patterns/p1');
        fireEvent.click(screen.getByRole('button', { name: 'Delete plan: A descent' }));
        expect(screen.queryByRole('link', { name: 'A descent' })).toBeNull();
        expect(screen.getByRole('link', { name: 'A return' })).toBeInTheDocument();
        // nothing is deleted until the toast runs out
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('offers a reader no control', () => {
        render(<BookPatternsPage workspaceSlug="ws" book={BOOK} view={{ ...LIST, access: { canChange: false, canDelete: false, featureMissing: false } }} canManageBilling={false} />);
        expect(screen.queryAllByRole('button')).toHaveLength(0);
        expect(screen.getByTestId('plans-read-only')).toBeInTheDocument();
    });

    it('says when there is no plan', () => {
        render(<BookPatternsPage workspaceSlug="ws" book={BOOK} view={{ ...LIST, plans: [] }} canManageBilling={false} />);
        expect(screen.getByTestId('plans-none')).toHaveTextContent('No plans yet.');
    });
});

describe('“Use in a new book” on a catalogue pattern', () => {
    it('says what was made when a later step fails, and links to it', async () => {
        const calls: string[] = [];
        global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
            calls.push(`${init?.method ?? 'GET'} ${url}`);
            if (url === '/api/w/ws/books') return answer(201, { book: { id: 'nb' } });
            if (url === '/api/w/ws/books/nb/patterns/plans') return answer(201, { plan: { id: 'np', version: 1 } });
            return answer(409, { error: { details: { reason: 'CATALOGUE_NOT_MOUNTABLE' } } });
        }) as never;
        const { UseInBook } = await import('@/components/patterns/plans/UseInBook');
        render(<UseInBook workspaceSlug="ws" pattern={{ name: 'FixtureGuide', label: 'a guide offered' }} plannable={{ books: [], canPlan: true, canCreateBook: true }} />);
        expect(screen.queryByTestId('pattern-use-in-book')).toBeNull();
        fireEvent.click(screen.getByTestId('pattern-use-in-new-book'));
        fireEvent.change(screen.getByLabelText(/Title of the new book/), { target: { value: 'Salt' } });
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Make the plan' }));
        });
        const made = await screen.findByTestId('pattern-use-made');
        expect(made).toHaveTextContent('The plan was made, but the pattern could not be added: The story-pattern catalogue cannot be used right now.');
        expect(within(made).getByRole('link', { name: 'Open the plan' })).toHaveAttribute('href', '/w/ws/books/nb/patterns/np');
        expect(calls).toEqual(['POST /api/w/ws/books', 'POST /api/w/ws/books/nb/patterns/plans', 'POST /api/w/ws/books/nb/patterns/plans/np/patterns']);
    });

    it('offers nothing to a viewer who may not plan', async () => {
        const { UseInBook } = await import('@/components/patterns/plans/UseInBook');
        const { container } = render(<UseInBook workspaceSlug="ws" pattern={{ name: 'FixtureGuide', label: 'a guide offered' }} plannable={{ books: [{ id: 'b1', title: 'x' }], canPlan: false, canCreateBook: true }} />);
        expect(container).toBeEmptyDOMElement();
    });
});
