/**
 * The element page's relations panel, its delete, and the read-only page a
 * reader gets (Phase 1.2).
 *
 *   - the picker offers only relation types valid for the element's kind,
 *     then only the book's elements of a kind that type allows;
 *   - a relation another kind declares is sent from the other element;
 *   - removing a relation and deleting the element follow the undo toast:
 *     nothing is sent until the window closes, and Undo sends nothing;
 *   - a READER gets values as text and no edit, create, restore, relate or
 *     delete affordance.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Toaster } from 'sonner';

const push = jest.fn();
const refresh = jest.fn();
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push, refresh, replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1/elements/el_1',
    useSearchParams: () => new URLSearchParams(),
}));

import { ElementPage } from '@/components/bible/ElementPage';
import type { RelationView } from '@/app-layer/usecases/bible-elements';
import { API, elementView, mockFetch, pageProps, searchAnswer, versionMeta } from '../helpers/bible-ui';

beforeAll(() => {
    Document.prototype.elementFromPoint = () => null;
});
beforeEach(() => {
    push.mockClear();
    refresh.mockClear();
});

const EL = `${API}/elements/el_1`;
/** The relation picker's server search (Phase 1.H): the element list's page, POSTed (never a query string: audit A-117). */
const SEARCH = { [`POST ${API}/elements/page`]: searchAnswer };
const notSearch = (r: { url: string }) => r.url !== `${API}/elements/page`;
const MEMBER_OF: RelationView = {
    id: 'rel_1',
    direction: 'outgoing',
    type: 'member_of',
    label: 'member of',
    other: { id: 'el_guild', kind: 'FACTION', name: 'The Tidewardens', slug: 'the-tidewardens' },
    note: null,
};

function mount(props = pageProps()) {
    return render(
        <>
            <ElementPage {...props} />
            <Toaster />
        </>,
    );
}

const panel = () => screen.getByTestId('relations-panel');

async function pick(user: ReturnType<typeof userEvent.setup>, triggerId: string, option: string) {
    await user.click(document.getElementById(triggerId)!);
    await user.click(await screen.findByRole('option', { name: new RegExp(`^${option}`) }));
}

describe('relations', () => {
    it('shows each relation from this end, linking to the other element', () => {
        mockFetch({});
        mount(pageProps({ element: elementView({ relations: [MEMBER_OF] }) }));
        const row = panel().querySelector('[data-relation-id="rel_1"]') as HTMLElement;
        expect(row).toHaveTextContent('member of The Tidewardens (Faction)');
        expect(within(row).getByRole('link', { name: 'The Tidewardens' })).toHaveAttribute('href', '/w/ada/books/book_1/elements/el_guild');
    });

    it('offers only the relation types valid for this kind, then searches the book for elements of a kind the type allows', async () => {
        const { requests } = mockFetch({ ...SEARCH });
        const user = userEvent.setup();
        mount();
        await user.click(document.getElementById('relation-type')!);
        const types = (await screen.findAllByRole('option')).map((o) => o.textContent);
        // CHARACTER's own types, the inverse of one CHARACTER declares towards itself, and the built-in one.
        expect(types).toEqual(expect.arrayContaining(['member of', 'mentor of', 'mentored by', 'related to']));
        // A type between two other kinds (a SETTING's, between settings) is not offered, from either end.
        expect(types).not.toContain('part of');
        expect(types).not.toContain('contains');

        await user.click(screen.getByRole('option', { name: 'member of' }));
        await user.click(document.getElementById('relation-other')!);
        const others = (await screen.findAllByRole('option')).map((o) => o.textContent);
        expect(others).toEqual(['The TidewardensFaction']);
        // The candidates came from the server, asked for the kinds the type reaches (#18).
        const search = requests.filter((r) => !notSearch(r)).at(-1)!;
        expect(search.body).toMatchObject({ kinds: ['FACTION'] });
    });

    it('searches as the author types, never offering this element itself', async () => {
        const { requests } = mockFetch({ ...SEARCH });
        const user = userEvent.setup();
        mount();
        await pick(user, 'relation-type', 'related to');
        await user.click(document.getElementById('relation-other')!);
        // Every kind is reachable by `related to`; Mara (this element) is never a candidate.
        await waitFor(() => expect(screen.getAllByRole('option').map((o) => o.textContent?.replace(/(Character|Faction|Setting)$/, ''))).toEqual(['Jon', 'The Harbour', 'The Tidewardens']));
        await user.keyboard('har');
        await waitFor(() => expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['The HarbourSetting']));
        const asked = requests.filter((r) => !notSearch(r));
        expect(asked.at(-1)!.body).toMatchObject({ q: 'har' });
        // What the author typed went in the body of a POST, never in an address.
        for (const r of asked) expect([r.method, r.url]).toEqual(['POST', `${API}/elements/page`]);
    });

    it('tells apart two relation types that read the same from this end, by the kinds each reaches', async () => {
        mockFetch({});
        const user = userEvent.setup();
        // A PLOT "carries" a theme (its own type) and "carries" a premise (the inverse of the premise's).
        mount(pageProps({ element: elementView({ kind: 'PLOT' }) }));
        await user.click(document.getElementById('relation-type')!);
        const carries = (await screen.findAllByRole('option')).filter((o) => o.textContent?.startsWith('carries'));
        expect(carries.map((o) => o.textContent).sort()).toEqual(['carriesPremise', 'carriesTheme']);
        // A label no other type shares is shown alone.
        expect(screen.getByRole('option', { name: 'related to' })).toBeInTheDocument();
    });

    it('adds an outgoing relation from this element, then re-reads the element', async () => {
        const { requests } = mockFetch({
            ...SEARCH,
            [`POST ${API}/relations`]: { status: 201, json: { relation: { id: 'rel_2' } } },
            [`GET ${EL}`]: { json: { element: elementView({ relations: [MEMBER_OF] }) } },
        });
        const user = userEvent.setup();
        mount();
        await pick(user, 'relation-type', 'member of');
        await pick(user, 'relation-other', 'The Tidewardens');
        await user.click(screen.getByRole('button', { name: 'Link' }));
        await waitFor(() => expect(panel()).toHaveTextContent('member of The Tidewardens'));
        expect(requests.filter(notSearch).map((r) => [r.method, r.url, r.body])).toEqual([
            ['POST', `${API}/relations`, { fromElementId: 'el_1', toElementId: 'el_guild', type: 'member_of' }],
            ['GET', EL, undefined],
        ]);
    });

    it('an add whose re-read fails is still an add (#20): it re-reads again, and never reports the add as failed', async () => {
        let reads = 0;
        const { requests } = mockFetch({
            ...SEARCH,
            [`POST ${API}/relations`]: { status: 201, json: { relation: { id: 'rel_2' } } },
            [`GET ${EL}`]: () => (++reads === 1 ? { status: 500, json: {} } : { json: { element: elementView({ relations: [MEMBER_OF] }) } }),
        });
        const user = userEvent.setup();
        mount();
        await pick(user, 'relation-type', 'member of');
        await pick(user, 'relation-other', 'The Tidewardens');
        await user.click(screen.getByRole('button', { name: 'Link' }));
        await waitFor(() => expect(panel()).toHaveTextContent('member of The Tidewardens'));
        expect(requests.filter((r) => r.method === 'POST' && notSearch(r))).toHaveLength(1);
        expect(reads).toBe(2);
        expect(within(panel()).queryByRole('alert')).toBeNull();
    });

    it('when the re-read fails twice, says the list may be stale rather than that the add failed', async () => {
        mockFetch({
            ...SEARCH,
            [`POST ${API}/relations`]: { status: 201, json: { relation: { id: 'rel_2' } } },
            [`GET ${EL}`]: { status: 500, json: {} },
        });
        const user = userEvent.setup();
        mount();
        await pick(user, 'relation-type', 'member of');
        await pick(user, 'relation-other', 'The Tidewardens');
        await user.click(screen.getByRole('button', { name: 'Link' }));
        expect(await within(panel()).findByText('The relation was added, but the list could not be refreshed. Reload the page to see it.')).toBeInTheDocument();
        expect(within(panel()).queryByRole('alert')).toBeNull();
    });

    it('sends a relation another kind declares from the other element', async () => {
        const { requests } = mockFetch({
            ...SEARCH,
            [`POST ${API}/relations`]: { status: 201, json: { relation: { id: 'rel_3' } } },
            [`GET ${EL}`]: { json: { element: elementView() } },
        });
        const user = userEvent.setup();
        mount();
        await pick(user, 'relation-type', 'mentored by');
        await pick(user, 'relation-other', 'Jon');
        await user.click(screen.getByRole('button', { name: 'Link' }));
        await waitFor(() => expect(requests.filter(notSearch)[0]?.body).toEqual({ fromElementId: 'el_jon', toElementId: 'el_1', type: 'mentor_of' }));
    });

    it('words a refusal from its reason', async () => {
        mockFetch({ ...SEARCH, [`POST ${API}/relations`]: { status: 409, json: { error: { code: 'CONFLICT', message: 'x', details: { reason: 'RELATION_EXISTS' } } } } });
        const user = userEvent.setup();
        mount();
        await pick(user, 'relation-type', 'member of');
        await pick(user, 'relation-other', 'The Tidewardens');
        await user.click(screen.getByRole('button', { name: 'Link' }));
        expect(await within(panel()).findByRole('alert')).toHaveTextContent('These two entries are already related that way.');
    });
});

describe('undo-toast removals', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('removing a relation hides it at once and sends DELETE only when the window closes', async () => {
        const { requests } = mockFetch({
            [`DELETE ${API}/relations/rel_1`]: { json: { id: 'rel_1' } },
            [`GET ${EL}`]: { json: { element: elementView() } },
        });
        mount(pageProps({ element: elementView({ relations: [MEMBER_OF] }) }));
        fireEvent.click(within(panel()).getByRole('button', { name: 'Remove "member of The Tidewardens"' }));
        expect(panel().querySelector('[data-relation-id="rel_1"]')).toBeNull();
        expect(requests).toHaveLength(0);
        await act(async () => {
            jest.advanceTimersByTime(6000);
        });
        expect(requests[0]).toMatchObject({ method: 'DELETE', url: `${API}/relations/rel_1` });
    });

    it('a removal whose re-read fails keeps the row hidden and leaves no rejection unhandled', async () => {
        const unhandled: unknown[] = [];
        const onUnhandled = (reason: unknown) => unhandled.push(reason);
        process.on('unhandledRejection', onUnhandled);
        try {
            mockFetch({ [`DELETE ${API}/relations/rel_1`]: { json: { id: 'rel_1' } }, [`GET ${EL}`]: { status: 500, json: {} } });
            mount(pageProps({ element: elementView({ relations: [MEMBER_OF] }) }));
            fireEvent.click(within(panel()).getByRole('button', { name: 'Remove "member of The Tidewardens"' }));
            await act(async () => {
                jest.advanceTimersByTime(6000);
            });
            jest.useRealTimers();
            await new Promise((r) => setTimeout(r, 20));
            // The relation is gone on the server: it is not shown again.
            expect(panel().querySelector('[data-relation-id="rel_1"]')).toBeNull();
            expect(unhandled).toEqual([]);
        } finally {
            process.off('unhandledRejection', onUnhandled);
        }
    });

    it('deleting the element pauses editing, sends nothing on Undo, and deletes then leaves after the window', async () => {
        const { requests } = mockFetch({ [`DELETE ${EL}`]: { json: { id: 'el_1' } } });
        mount();
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
        expect(screen.getByText(/will be deleted when the undo window closes/)).toBeInTheDocument();
        expect(screen.queryByTestId('field-input-role')).toBeNull();
        fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
        await act(async () => {
            jest.advanceTimersByTime(6000);
        });
        expect(requests).toHaveLength(0);
        expect(screen.getByTestId('field-input-role')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
        await act(async () => {
            jest.advanceTimersByTime(4000);
        });
        expect(requests).toHaveLength(0);
        await act(async () => {
            jest.advanceTimersByTime(2000);
        });
        expect(requests).toEqual([{ method: 'DELETE', url: EL, body: undefined }]);
        expect(push).toHaveBeenCalledWith('/w/ada/books/book_1');
    });
    it('a delete whose window closes after the author has left deletes, but leaves them where they are', async () => {
        const { requests } = mockFetch({ [`DELETE ${EL}`]: { json: { id: 'el_1' } } });
        const view = mount();
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
        // The author follows a link elsewhere during the undo window.
        view.unmount();
        await act(async () => {
            jest.advanceTimersByTime(6000);
        });
        expect(requests).toEqual([{ method: 'DELETE', url: EL, body: undefined }]);
        expect(push).not.toHaveBeenCalled();
        // The page they are on is re-read, so it no longer shows the entry.
        expect(refresh).toHaveBeenCalled();
    });
});

describe('a reader', () => {
    const readerProps = () =>
        pageProps({
            canEdit: false,
            element: elementView({ values: { role: 'Ferrywoman', prominence: 'major', wound: '<p>Lost the boat</p>' }, relations: [MEMBER_OF] }),
        });

    it('sees every value as text, and no control that edits', () => {
        mockFetch({});
        mount(readerProps());
        expect(screen.queryAllByRole('textbox')).toHaveLength(0);
        expect(screen.queryByRole('combobox')).toBeNull();
        expect(screen.queryByTestId('save-status')).toBeNull();
        const fields = screen.getByTestId('element-fields');
        expect(fields).toHaveTextContent('Ferrywoman');
        expect(fields).toHaveTextContent('Major presence');
        expect(fields).toHaveTextContent('Lost the boat');
        expect(fields).not.toHaveTextContent('<p>');
    });

    it('gets no delete, relate or remove affordance', () => {
        mockFetch({});
        mount(readerProps());
        expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
        expect(screen.queryByTestId('relation-picker')).toBeNull();
        // A reader may open a relation to read its fields (Phase 3.3), and nothing else.
        expect(within(panel()).queryAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Open "member of The Tidewardens"']);
        expect(panel()).toHaveTextContent('member of The Tidewardens');
    });

    it('can read the history but restore nothing', async () => {
        mockFetch({ [`GET ${EL}/versions?take=50`]: { json: { versions: [versionMeta(3), versionMeta(2), versionMeta(1)] } } });
        mount(readerProps());
        fireEvent.click(screen.getByRole('tab', { name: 'History' }));
        const history = await screen.findByTestId('history-panel');
        expect(within(history).getAllByRole('listitem')).toHaveLength(3);
        expect(within(history).queryByRole('button', { name: /Restore/ })).toBeNull();
    });
});

describe('an editor in a book read-only on the plan (owner decision 2026-12-05)', () => {
    const readOnlyBookProps = () =>
        pageProps({
            canEdit: false,
            canDelete: true,
            element: elementView({ values: { role: 'Ferrywoman' }, relations: [MEMBER_OF] }),
        });

    it('may delete the element and remove a relation to make room, and change nothing else', () => {
        mockFetch({});
        mount(readOnlyBookProps());
        expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
        expect(within(panel()).getByRole('button', { name: 'Remove "member of The Tidewardens"' })).toBeInTheDocument();
        expect(screen.queryAllByRole('textbox')).toHaveLength(0);
        expect(screen.queryByTestId('relation-picker')).toBeNull();
        expect(screen.queryByTestId('enrich')).toBeNull();
    });
});
