/**
 * Whether a stress test's citation is withheld from a reader kept from the series library (D46 answer 12): the marker
 * stored when the weak point is written, the live row as a second reading, and a weak point written before the marker
 * existed whose cited fact or passage is gone (`src/lib/stress-test/citation-series.ts`).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { citationForStorage, citationsForStorage, outsideTheBooksLibrary, seriesWithholdingOf, storedCitationsOf } from '@/lib/stress-test/citation-series';
import { WEAK_POINT_FLAGS } from '@/lib/stress-test/vocabulary';
import { REPO_ROOT, repoRelativeFiles } from '../../helpers/repo-files';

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

    it('the canon the model was shown decides first: a row it showed as the series library\'s is series, whatever stands now', () => {
        expect(citationForStorage({ type: 'FACT', id: 'f1' }, OWN, BOOK, true)).toEqual({ type: 'FACT', id: 'f1', series: true });
        expect(citationForStorage({ type: 'PASSAGE', id: 'p1' }, null, BOOK, true)).toEqual({ type: 'PASSAGE', id: 'p1', series: true });
        expect(citationForStorage({ type: 'ELEMENT', id: 'e1' }, null, BOOK, true)).toEqual({ type: 'ELEMENT', id: 'e1' });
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

describe('the citations a weak point stores', () => {
    const cites = [
        { type: 'FACT' as const, id: 'f-series' },
        { type: 'PASSAGE' as const, id: 'p-own' },
        { type: 'ELEMENT' as const, id: 'e1' },
        { type: 'FACT' as const, id: 'f-own' },
    ];

    it('keeps a series row gone while the call ran, marked series, and drops a gone row of the book\'s own', () => {
        // The series source was removed during the call (its fact gone), and the book's own fact was rejected.
        const standing = new Map([['PASSAGE:p-own', OWN], ['ELEMENT:e1', null]] as const);
        expect(citationsForStorage(cites, standing, new Set(['FACT:f-series']), BOOK)).toEqual([
            { type: 'FACT', id: 'f-series', series: true },
            { type: 'PASSAGE', id: 'p-own', series: false },
            { type: 'ELEMENT', id: 'e1' },
        ]);
    });

    it('marks a standing row series from the shown canon even when its library reads as the book\'s own', () => {
        const standing = new Map([['FACT:f-series', OWN], ['ELEMENT:e1', null]] as const);
        expect(citationsForStorage(cites.slice(0, 1), standing, new Set(['FACT:f-series']), BOOK)).toEqual([{ type: 'FACT', id: 'f-series', series: true }]);
        expect(citationsForStorage([cites[0], cites[2]], standing, new Set(['FACT:f-series']), BOOK)).toEqual([{ type: 'FACT', id: 'f-series', series: true }, { type: 'ELEMENT', id: 'e1' }]);
    });

    it('is null (CITATION_GONE) when nothing it cites still stands, a kept series row included', () => {
        expect(citationsForStorage([cites[0]], new Map(), new Set(['FACT:f-series']), BOOK)).toBeNull();
        expect(citationsForStorage(cites, new Map(), new Set(), BOOK)).toBeNull();
    });
});

it('the newest definition of the weak point flags CHECK names exactly WEAK_POINT_FLAGS (SERIES_TEXT included)', () => {
    const defining = repoRelativeFiles()
        .filter((f) => /^prisma\/migrations\/[^/]+\/migration\.sql$/.test(f))
        .sort()
        .filter((f) => /ADD CONSTRAINT "StressWeakPoint_flags_known"/.test(fs.readFileSync(path.join(REPO_ROOT, f), 'utf8')));
    expect(defining.length).toBeGreaterThan(1);
    const sql = fs.readFileSync(path.join(REPO_ROOT, defining[defining.length - 1]), 'utf8');
    const list = /"StressWeakPoint_flags_known"\s+CHECK \("flags" <@ ARRAY\[([^\]]+)\]/.exec(sql);
    expect(list![1].split(',').map((x) => x.trim().replace(/'/g, ''))).toEqual([...WEAK_POINT_FLAGS]);
});
