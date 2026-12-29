/**
 * "ENTRIES OF A KIND THIS VERSION DOES NOT KNOW: N" (12.2, D74): the one line a page shows when its reader left entries
 * out, on the board, the entry's own page and the relations panel; nothing at all when nothing was left out. Search, the
 * exports, continuity, facts, the interrogation page and a share link show it in their own suites.
 */
import { BOOK_AREA_LABELS } from '../helpers/book-area-labels';
import { render, screen } from '@testing-library/react';
import { axe } from 'jest-axe';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/w/ada/books/book_1',
    useSearchParams: () => new URLSearchParams(),
}));

import { BookBoard } from '@/components/bible/BookBoard';
import { ElementPage } from '@/components/bible/ElementPage';
import { UnknownElement } from '@/components/bible/UnknownElement';
import { UnknownKindsNotice } from '@/components/bible/UnknownKindsNotice';
import { kindSummaries } from '@/lib/bible/ui-model';
import { API, boardOf, BOOK, elementView, mockFetch, pageProps, searchAnswer, SLUG } from '../helpers/bible-ui';

const LINE = 'Entries of a kind this version does not know: 2';

it('draws nothing over none, and never a negative', () => {
    const { container, rerender } = render(<UnknownKindsNotice count={0} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<UnknownKindsNotice count={2} />);
    expect(screen.getByTestId('unknown-kinds')).toHaveTextContent(LINE);
});

it('the board counts the entries it left out, beside the kinds it knows', async () => {
    const book = {
        ...BOOK, logline: null, penName: null, medium: 'GAME' as const, genre: null, audience: null, targetLength: null, stage: 'PLANNING' as const, version: 1, sample: false,
        createdAt: '2026-11-19T10:00:00.000Z', updatedAt: '2026-11-19T10:00:00.000Z',
    };
    const props = { areaLabels: BOOK_AREA_LABELS, workspaceSlug: SLUG, book, kinds: kindSummaries('GAME'), board: boardOf([]), canEdit: true };
    const { container, rerender } = render(<BookBoard {...props} unknownKindEntries={2} />);
    expect(screen.getByTestId('unknown-kinds')).toHaveTextContent(LINE);
    expect(container.querySelector('[data-kind="UI_SCREEN"]')).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
    rerender(<BookBoard {...props} unknownKindEntries={0} />);
    expect(screen.queryByTestId('unknown-kinds')).toBeNull();
});

it('an entry of an unknown kind has a page with the way back and the line, and no field', () => {
    render(<UnknownElement workspaceSlug={SLUG} book={BOOK} title="Entry" booksLabel="Books" />);
    expect(screen.getByTestId('unknown-kinds')).toHaveTextContent('Entries of a kind this version does not know: 1');
    expect(screen.getByRole('link', { name: BOOK.title })).toHaveAttribute('href', `/w/${SLUG}/books/${BOOK.id}`);
    expect(screen.queryAllByRole('textbox')).toEqual([]);
});

it('the relations panel counts the links whose other end it cannot name', () => {
    mockFetch({ [`POST ${API}/elements/page`]: searchAnswer });
    render(<ElementPage {...pageProps({ element: elementView({ unknownKindEntries: 2 }) })} />);
    expect(screen.getByTestId('relations-panel')).toHaveTextContent(LINE);
});
