/**
 * Word search on the book board (Phase 3.4): the query goes in a POST body,
 * results link to their elements, snippets are React text with `<mark>`
 * highlights (never HTML), a refusal is worded from its reason, and the box
 * and its results pass axe.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { BookSearch, HighlightedSnippet, SEARCH_DEBOUNCE_MS, sceneHref } from '@/components/search/BookSearch';
import type { BookSearchView } from '@/lib/search/vocabulary';
import { mockFetch, SLUG } from '../helpers/bible-ui';

const BOOK_ID = 'book_1';
const URL_ = `/api/w/${SLUG}/books/${BOOK_ID}/search`;

const RESULT: BookSearchView = {
    emptyQuery: false,
    hits: [
        {
            kind: 'element',
            elementId: 'el_1',
            sceneId: null,
            chapterTitle: null,
            elementKind: 'CHARACTER',
            name: 'Ilse',
            customLabel: null,
            matchedSourceCount: 4,
            matches: [
                {
                    source: 'summary',
                    fieldKey: null,
                    fieldLabel: null,
                    otherElementName: null,
                    snippet: { text: 'She ran <b>to</b> the light, running.', start: 0, cutBefore: false, cutAfter: true, highlights: [{ start: 4, end: 7 }, { start: 29, end: 36 }] },
                },
                { source: 'field', fieldKey: 'want', fieldLabel: 'Want', otherElementName: null, snippet: { text: 'to run', start: 0, cutBefore: false, cutAfter: false, highlights: [{ start: 3, end: 6 }] } },
                { source: 'relationNote', fieldKey: null, fieldLabel: null, otherElementName: 'Wenna', snippet: { text: 'runs with her', start: 0, cutBefore: false, cutAfter: false, highlights: [{ start: 0, end: 4 }] } },
            ],
        },
        {
            kind: 'scene',
            elementId: null,
            sceneId: 'sc_1',
            chapterTitle: 'The Harbour',
            elementKind: null,
            name: 'Low tide',
            customLabel: null,
            matchedSourceCount: 1,
            matches: [{ source: 'sceneText', fieldKey: null, fieldLabel: null, otherElementName: null, snippet: { text: 'and then she ran for the boats', start: 120, cutBefore: true, cutAfter: false, highlights: [{ start: 14, end: 17 }] } }],
        },
        { kind: 'book', elementId: null, sceneId: null, chapterTitle: null, elementKind: null, name: 'The Salt Roads', customLabel: null, matchedSourceCount: 1, matches: [{ source: 'logline', fieldKey: null, fieldLabel: null, otherElementName: null, snippet: { text: 'A run across a drowned country.', start: 0, cutBefore: false, cutAfter: false, highlights: [{ start: 2, end: 5 }] } }] },
    ],
    totalHits: 3,
    truncated: false,
    coverage: { elements: 2, searchedElements: 2, scenes: 1, searchedScenes: 1, complete: true, cut: null },
    language: 'en',
    analyzerVersion: 'test',
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function typeAndWait(text: string) {
    fireEvent.change(screen.getByLabelText('Search this book'), { target: { value: text } });
    await act(async () => {
        jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    });
}

it('searches as the author types, the query in a POST body, never the URL', async () => {
    const { requests } = mockFetch({ [`POST ${URL_}`]: { json: RESULT } });
    render(<BookSearch workspaceSlug={SLUG} bookId={BOOK_ID} kindLabels={{ CHARACTER: 'Character' }} />);
    await typeAndWait('run');
    await waitFor(() => expect(screen.getByTestId('book-search-status')).toHaveTextContent('3 results'));
    expect(requests).toEqual([{ method: 'POST', url: URL_, body: { q: 'run' } }]);
    expect(requests[0].url).not.toContain('run');
});

it('lists results with links, source labels and highlighted snippets as text', async () => {
    mockFetch({ [`POST ${URL_}`]: { json: RESULT } });
    const { container } = render(<BookSearch workspaceSlug={SLUG} bookId={BOOK_ID} kindLabels={{ CHARACTER: 'Character' }} />);
    await typeAndWait('run');
    const list = await screen.findByRole('list', { name: 'Search results' });
    const [ilse, scene, book] = within(list).getAllByTestId('book-search-hit');
    expect(within(ilse).getByRole('link', { name: 'Ilse' })).toHaveAttribute('href', `/w/${SLUG}/books/${BOOK_ID}/elements/el_1`);
    expect(ilse).toHaveTextContent('Character');
    expect(ilse).toHaveTextContent('Want');
    expect(ilse).toHaveTextContent('Note on the link to Wenna');
    expect(ilse).toHaveTextContent('1 more match in this entry');
    // Phase 5.H-a: a scene result opens the editor AT the match — offsets into the scene's text, never the query.
    const sceneLink = within(scene).getByRole('link', { name: 'Scene: Low tide' });
    expect(sceneLink).toHaveAttribute('href', `/w/${SLUG}/books/${BOOK_ID}/manuscript/scenes/sc_1?at=134&len=3`);
    expect(sceneLink.getAttribute('href')).not.toContain('run');
    expect(scene).toHaveTextContent('in The Harbour');
    expect(scene).toHaveTextContent('Scene text');
    expect(book).toHaveTextContent('The Salt Roads (this book)');
    expect(within(book).queryByRole('link')).toBeNull();
    const marks = Array.from(ilse.querySelectorAll('mark')).map((m) => m.textContent);
    expect(marks).toEqual(['ran', 'running', 'run', 'runs']);
    // Snippet text that looks like markup stays text: no element is made of it.
    expect(ilse.querySelector('b')).toBeNull();
    expect(ilse).toHaveTextContent('She ran <b>to</b> the light, running. …');
    jest.useRealTimers();
    expect(await axe(container)).toHaveNoViolations();
});

it('searches at once on Enter', async () => {
    const { requests } = mockFetch({ [`POST ${URL_}`]: { json: RESULT } });
    render(<BookSearch workspaceSlug={SLUG} bookId={BOOK_ID} kindLabels={{}} />);
    const input = screen.getByLabelText('Search this book');
    fireEvent.change(input, { target: { value: 'lamp' } });
    fireEvent.submit(input.closest('form')!);
    await waitFor(() => expect(requests).toHaveLength(1));
    await act(async () => {
        jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    });
    // The pending debounce was dropped: one request, not two.
    expect(requests).toHaveLength(1);
});

it('never shows an answer under newer text: a change aborts the request in flight', async () => {
    const pending: Array<(answer: { json: unknown }) => void> = [];
    const { requests } = mockFetch({ [`POST ${URL_}`]: () => new Promise((resolve) => pending.push(resolve)) });
    render(<BookSearch workspaceSlug={SLUG} bookId={BOOK_ID} kindLabels={{}} />);
    await typeAndWait('run');
    expect(requests).toHaveLength(1);
    // The author types on before "run" is answered; its answer arrives inside the debounce.
    fireEvent.change(screen.getByLabelText('Search this book'), { target: { value: 'rune' } });
    await act(async () => {
        pending[0]({ json: RESULT });
    });
    expect(screen.getByTestId('book-search-status')).not.toHaveTextContent('3 results');
    expect(screen.queryByRole('list', { name: 'Search results' })).toBeNull();
    // The newer text is searched and answered.
    await act(async () => {
        jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    });
    expect(requests.map((r) => r.body)).toEqual([{ q: 'run' }, { q: 'rune' }]);
    await act(async () => {
        pending[1]({ json: { ...RESULT, hits: [], totalHits: 0 } });
    });
    expect(screen.getByTestId('book-search-status')).toHaveTextContent('Nothing in this book matches.');
});

it('says when nothing matches, and words a refusal from its reason', async () => {
    let answer: { status?: number; json: unknown } = { json: { ...RESULT, hits: [], totalHits: 0 } };
    mockFetch({ [`POST ${URL_}`]: () => answer });
    render(<BookSearch workspaceSlug={SLUG} bookId={BOOK_ID} kindLabels={{}} />);
    await typeAndWait('zebra');
    await waitFor(() => expect(screen.getByTestId('book-search-status')).toHaveTextContent('Nothing in this book matches.'));
    answer = { status: 400, json: { error: { code: 'VALIDATION', message: 'The search has too many words.', details: { reason: 'QUERY_TOO_MANY_TERMS' } } } };
    await typeAndWait('a b c d e f g h i j k l m');
    await waitFor(() => expect(screen.getByTestId('book-search-status')).toHaveTextContent('That search has too many words. Use twelve or fewer.'));
});

it('says when the book was only partly searched, and when results were cut', async () => {
    mockFetch({ [`POST ${URL_}`]: { json: { ...RESULT, truncated: true, totalHits: 80, coverage: { elements: 2400, searchedElements: 2000, scenes: 0, searchedScenes: 0, complete: false, cut: 'ELEMENTS_CAP' } } } });
    render(<BookSearch workspaceSlug={SLUG} bookId={BOOK_ID} kindLabels={{}} />);
    await typeAndWait('run');
    await waitFor(() => expect(screen.getByTestId('book-search-partial')).toHaveTextContent('Only the first 2000 of 2400 entries, by name, were searched.'));
    expect(screen.getByText('Showing the best 3 of 80 results. Add a word to narrow the search.')).toBeInTheDocument();
});

it('says when the manuscript was only partly searched (Phase 5.H-a)', async () => {
    mockFetch({ [`POST ${URL_}`]: { json: { ...RESULT, coverage: { elements: 2, searchedElements: 2, scenes: 6000, searchedScenes: 5000, complete: false, cut: 'SCENES_CAP' } } } });
    render(<BookSearch workspaceSlug={SLUG} bookId={BOOK_ID} kindLabels={{}} />);
    await typeAndWait('run');
    await waitFor(() => expect(screen.getByTestId('book-search-partial')).toHaveTextContent('Only 5000 of 6000 scenes were searched'));
});

it('a scene result whose best match is its card opens the scene on its Card tab, labelled with the field (the D36 addendum, C)', async () => {
    const cardHit = {
        kind: 'scene' as const,
        elementId: null,
        sceneId: 'sc_2',
        chapterTitle: 'The Harbour',
        elementKind: null,
        name: 'The beacon',
        customLabel: null,
        matchedSourceCount: 2,
        matches: [
            { source: 'sceneCard' as const, fieldKey: 'goal', fieldLabel: null, otherElementName: null, snippet: { text: 'Relight the beacon', start: 0, cutBefore: false, cutAfter: false, highlights: [{ start: 11, end: 17 }] } },
            { source: 'sceneText' as const, fieldKey: null, fieldLabel: null, otherElementName: null, snippet: { text: 'the beacon', start: 40, cutBefore: true, cutAfter: false, highlights: [{ start: 4, end: 10 }] } },
        ],
    };
    expect(sceneHref(SLUG, BOOK_ID, cardHit)).toBe(`/w/${SLUG}/books/${BOOK_ID}/manuscript/scenes/sc_2?panel=card`);
    // Its text best: the editor at the match, as before.
    expect(sceneHref(SLUG, BOOK_ID, { ...cardHit, matches: [cardHit.matches[1], cardHit.matches[0]] })).toBe(`/w/${SLUG}/books/${BOOK_ID}/manuscript/scenes/sc_2?at=44&len=6`);
    mockFetch({ [`POST ${URL_}`]: { json: { ...RESULT, hits: [cardHit], totalHits: 1 } } });
    render(<BookSearch workspaceSlug={SLUG} bookId={BOOK_ID} kindLabels={{}} />);
    await typeAndWait('beacon');
    const hit = await screen.findByTestId('book-search-hit');
    expect(within(hit).getByRole('link', { name: 'Scene: The beacon' })).toHaveAttribute('href', `/w/${SLUG}/books/${BOOK_ID}/manuscript/scenes/sc_2?panel=card`);
    expect(hit).toHaveTextContent('Scene card: goal');
});

describe('HighlightedSnippet', () => {
    it('marks each range, clamps a range past the text, and ignores an overlapping one', () => {
        const { container } = render(<HighlightedSnippet snippet={{ text: 'abcdef', start: 10, cutBefore: true, cutAfter: false, highlights: [{ start: 4, end: 99 }, { start: 0, end: 2 }, { start: 1, end: 3 }] }} />);
        expect(Array.from(container.querySelectorAll('mark')).map((m) => m.textContent)).toEqual(['ab', 'c', 'ef']);
        expect(container).toHaveTextContent('… abcdef');
    });
});

it('says how many entries it did not search because their kind is one this version does not know (12.2)', async () => {
    mockFetch({ [`POST ${URL_}`]: { json: { ...RESULT, coverage: { ...RESULT.coverage, unknownKindEntries: 3, complete: false } } } });
    render(<BookSearch workspaceSlug={SLUG} bookId={BOOK_ID} kindLabels={{ CHARACTER: 'Character' }} />);
    await typeAndWait('run');
    expect(await screen.findByTestId('unknown-kinds')).toHaveTextContent('Entries of a kind this version does not know: 3');
    // The rest of the search is not cut, and says nothing of a cut.
    expect(screen.queryByTestId('book-search-partial')).toBeNull();
});
