/**
 * The book's prose-check settings card (5.2; the 5.H-b review): an OPT-IN rule reads off until the author ticks it,
 * and ticking it sends it in `rulesOn` (an ordinary rule is unticked into `rulesOff`); a PART SHEET (the D37 addendum
 * A) lists the book's parts, a part another sheet covers is named and cannot be ticked, and a 409 STYLE_PART_TAKEN is
 * worded from its reason.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ProseCheckSettings } from '@/components/manuscript/ProseCheckSettings';
import type { ProseCheckSettingsView } from '@/lib/prose-checks/vocabulary';
import { API, BOOK, mockFetch, SLUG } from '../helpers/bible-ui';

const SETTINGS = `${API}/manuscript/prose-checks/settings`;

function view(over: Partial<ProseCheckSettingsView> = {}): ProseCheckSettingsView {
    return {
        alexEnabled: false,
        rulesOff: [],
        rulesOn: [],
        dismissals: 0,
        styleSheet: { elementId: 'w', name: 'House style' },
        partSheets: [
            { elementId: 'letters', name: 'The letters', partIds: ['p1'], deletedParts: 0 },
            { elementId: 'diary', name: 'The diary', partIds: [], deletedParts: 1 },
        ],
        parts: [
            { id: 'p1', title: 'Part one' },
            { id: 'p2', title: null },
        ],
        similarNames: [],
        similarNamesCut: false,
        ...over,
    };
}

it('an opt-in rule reads off until ticked, and ticking it sends it in rulesOn', async () => {
    const { requests } = mockFetch({ [`GET ${SETTINGS}`]: { json: view() }, [`PUT ${SETTINGS}`]: { json: view({ rulesOn: ['filter-words'] }) } });
    render(<ProseCheckSettings workspaceSlug={SLUG} bookId={BOOK.id} canEdit />);
    const filter = await screen.findByRole('checkbox', { name: /filter/i });
    expect(filter).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /intensifier/i })).toBeChecked();
    fireEvent.click(filter);
    await waitFor(() => expect(requests.some((r) => r.method === 'PUT')).toBe(true));
    expect(requests.find((r) => r.method === 'PUT')?.body).toEqual({ alexEnabled: false, rulesOff: [], rulesOn: ['filter-words'] });
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /filter/i })).toBeChecked());
});

it('a part sheet lists the parts; a part another sheet covers is named and cannot be ticked; a refusal is worded', async () => {
    const PARTS = `${API}/manuscript/prose-checks/style-sheets/diary/parts`;
    const { requests } = mockFetch({
        [`GET ${SETTINGS}`]: { json: view() },
        [`PUT ${PARTS}`]: { status: 409, json: { error: { code: 'CONFLICT', message: 'x', details: { reason: 'STYLE_PART_TAKEN', partIds: ['p2'] } } } },
    });
    render(<ProseCheckSettings workspaceSlug={SLUG} bookId={BOOK.id} canEdit />);
    const sheets = await screen.findAllByTestId('prose-part-sheet');
    expect(sheets).toHaveLength(2);
    const diary = sheets[1];
    expect(within(diary).getByRole('checkbox', { name: /Part one/ })).toBeDisabled();
    expect(within(diary).getByText('Covered by The letters')).toBeInTheDocument();
    expect(within(diary).getByText(/deleted part keeps this sheet/)).toBeInTheDocument();
    fireEvent.click(within(diary).getByRole('checkbox', { name: /Part 2/ }));
    await waitFor(() => expect(screen.getByTestId('prose-part-sheets-error')).toHaveTextContent('Another style sheet already covers that part'));
    expect(requests.find((r) => r.method === 'PUT')).toMatchObject({ url: PARTS, body: { partIds: ['p2'] } });
});
