/**
 * Whether a stress test's citation is withheld from a reader kept from the series library (D46 answer 12): the marker
 * stored when the weak point is written, the live row as a second reading, and a weak point written before the marker
 * existed whose cited fact or passage is gone (`src/lib/stress-test/citation-series.ts`).
 */
import { citationForStorage, outsideTheBooksLibrary, seriesWithholdingOf, storedCitationsOf } from '@/lib/stress-test/citation-series';

const BOOK = 'book-1';
const OWN = { scope: 'BOOK' as const, bookId: BOOK };
const SERIES = { scope: 'SERIES' as const, bookId: null };
const OTHER_BOOK = { scope: 'BOOK' as const, bookId: 'book-2' };

describe('the marker stored on a citation', () => {
    it('a fact or passage of the series library, or of another book\'s library, is series; the book\'s own and a bible fact are not', () => {
        expect(citationForStorage({ type: 'FACT', id: 'f1' }, SERIES, BOOK)).toEqual({ type: 'FACT', id: 'f1', series: true });
        expect(citationForStorage({ type: 'PASSAGE', id: 'p1' }, SERIES, BOOK)).toEqual({ type: 'PASSAGE', id: 'p1', series: true });
        expect(citationForStorage({ type: 'PASSAGE', id: 'p2' }, OTHER_BOOK, BOOK)).toEqual({ type: 'PASSAGE', id: 'p2', series: true });
        // Every FACT and PASSAGE citation carries it, false included: an absent marker means "written before it existed".
        expect(citationForStorage({ type: 'FACT', id: 'f2' }, OWN, BOOK)).toEqual({ type: 'FACT', id: 'f2', series: false });
        expect(citationForStorage({ type: 'FACT', id: 'f3' }, null, BOOK)).toEqual({ type: 'FACT', id: 'f3', series: false });
    });

    it('a row whose library was not read is marked series (withheld rather than shown)', () => {
        expect(citationForStorage({ type: 'FACT', id: 'f1' }, undefined, BOOK)).toEqual({ type: 'FACT', id: 'f1', series: true });
    });

    it('an element and a thread carry none: neither can come from a source library', () => {
        expect(citationForStorage({ type: 'ELEMENT', id: 'e1' }, undefined, BOOK)).toEqual({ type: 'ELEMENT', id: 'e1' });
        expect(citationForStorage({ type: 'THREAD', id: 't1' }, SERIES, BOOK)).toEqual({ type: 'THREAD', id: 't1' });
    });

    it('is read back as stored, and a citation written before it existed reads without one', () => {
        const stored = [
            { type: 'FACT', id: 'f1', series: true },
            { type: 'PASSAGE', id: 'p1', series: false },
            { type: 'FACT', id: 'f2' },
            { type: 'ELEMENT', id: 'e1', series: true },
            { type: 'SCENE', id: 's1' },
            { type: 'FACT', id: 7 },
            null,
        ];
        expect(storedCitationsOf(stored)).toEqual([
            { type: 'FACT', id: 'f1', series: true },
            { type: 'PASSAGE', id: 'p1', series: false },
            { type: 'FACT', id: 'f2' },
            { type: 'ELEMENT', id: 'e1' },
        ]);
        expect(storedCitationsOf({ type: 'FACT', id: 'f1' })).toEqual([]);
    });

    it('a library other than the book\'s own is outside it', () => {
        expect(outsideTheBooksLibrary(SERIES, BOOK)).toBe(true);
        expect(outsideTheBooksLibrary(OTHER_BOOK, BOOK)).toBe(true);
        expect(outsideTheBooksLibrary(OWN, BOOK)).toBe(false);
        expect(outsideTheBooksLibrary(null, BOOK)).toBe(false);
    });
});

describe('what a reader kept from the series library is withheld', () => {
    const present = { present: true, outsideTheBooks: false };
    const presentSeries = { present: true, outsideTheBooks: true };
    const gone = { present: false, outsideTheBooks: false };

    it('a citation marked series is withheld whether its row stands or is gone', () => {
        for (const live of [present, presentSeries, gone]) expect(seriesWithholdingOf({ type: 'FACT', id: 'f1', series: true }, live)).toBe('SERIES');
    });

    it('a citation marked not series is withheld only if its row, still there, says otherwise', () => {
        expect(seriesWithholdingOf({ type: 'PASSAGE', id: 'p1', series: false }, present)).toBeNull();
        expect(seriesWithholdingOf({ type: 'PASSAGE', id: 'p1', series: false }, gone)).toBeNull();
        expect(seriesWithholdingOf({ type: 'PASSAGE', id: 'p1', series: false }, presentSeries)).toBe('SERIES');
    });

    it('a citation written before the marker existed: read from its row while it stands, possibly series once it is gone', () => {
        expect(seriesWithholdingOf({ type: 'FACT', id: 'f1' }, present)).toBeNull();
        expect(seriesWithholdingOf({ type: 'FACT', id: 'f1' }, presentSeries)).toBe('SERIES');
        expect(seriesWithholdingOf({ type: 'FACT', id: 'f1' }, gone)).toBe('POSSIBLY_SERIES');
        expect(seriesWithholdingOf({ type: 'PASSAGE', id: 'p1' }, gone)).toBe('POSSIBLY_SERIES');
    });

    it('an element or a thread is never withheld, gone or not', () => {
        for (const live of [present, gone]) {
            expect(seriesWithholdingOf({ type: 'ELEMENT', id: 'e1' }, live)).toBeNull();
            expect(seriesWithholdingOf({ type: 'THREAD', id: 't1' }, live)).toBeNull();
        }
    });
});
