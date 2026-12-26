/**
 * Whether a stress test's citation rests on the SERIES library, for the readers kept from it (an editor collaborator,
 * a beta reader: D46 answer 12). Client-safe: no server import.
 *
 * A weak point's label and questions are the model's, written from a canon that, for a member's run, holds the series
 * facts and passages the book draws on, so a weak point citing one may restate its words. Whether a cited fact or
 * passage came from a library other than the book's own is therefore STORED on the citation when the weak point is
 * written (`series`, on every FACT and PASSAGE citation, true or false), never only read from the cited row at view
 * time: removing a series source deletes its facts and chunks, and a weak point read from the live row alone would then
 * show its words in full. The marker is decided first from the CANON THE MODEL WAS SHOWN (`StressInput.seriesRefs`),
 * read before the call, and only then from the row as it stands at persist: a series source removed, or a series fact
 * rejected, while the call runs leaves no row to read, and such a citation is KEPT, marked series, reading as gone
 * (`citationsForStorage`). The live row stays a second reading at view time (a stored marker only ever adds a
 * withholding), and it is the only one for a weak point written before the marker existed; such a weak point citing a
 * fact or passage that is gone cannot be told apart, so it is withheld as POSSIBLY series.
 *
 * The withholding goes by what a weak point CITES, never by its words (owner decision 13): a weak point citing only
 * rows of the book's own is shown in full, though its model-written words, held to the whole shown canon, may draw on
 * a series row, as an interview question worded from a series fact is. `validate.ts` keeps the series rows first when
 * it cuts a weak point's citations to the bound, so one the model cited is never dropped for a row of the book's own.
 */
import { CITATION_TYPES, type CitationType } from './vocabulary';

/** The citation types whose row may come from a source library, and so carry the stored marker. */
const SOURCE_CITATION_TYPES: ReadonlySet<CitationType> = new Set<CitationType>(['FACT', 'PASSAGE']);

/** The library a cited fact's or passage's source is in (NULL for a fact drawn from no source: a bible fact). */
export interface CitationLibrary {
    scope: 'BOOK' | 'SERIES';
    bookId: string | null;
}

/** A fact or passage whose source is in any library but the book's own (the series library). */
export function outsideTheBooksLibrary(library: CitationLibrary | null, bookId: string): boolean {
    return library !== null && (library.scope !== 'BOOK' || library.bookId !== bookId);
}

/**
 * A citation as stored on a weak point: `series` on a FACT or PASSAGE citation, absent on one written before it was.
 * A type, not an interface, so it is a JSON value Prisma takes as it is.
 */
export type StoredCitation = {
    type: CitationType;
    id: string;
    series?: boolean;
};

/** A weak point's stored citations, read back (a member that is not a known type and an id is dropped). */
export function storedCitationsOf(json: unknown): StoredCitation[] {
    if (!Array.isArray(json)) return [];
    return json.flatMap((c: unknown) => {
        if (typeof c !== 'object' || c === null) return [];
        const o = c as { type?: unknown; id?: unknown; series?: unknown };
        if (typeof o.type !== 'string' || !(CITATION_TYPES as readonly string[]).includes(o.type) || typeof o.id !== 'string') return [];
        const type = o.type as CitationType;
        return [SOURCE_CITATION_TYPES.has(type) && typeof o.series === 'boolean' ? { type, id: o.id, series: o.series } : { type, id: o.id }];
    });
}

/**
 * A citation to store. `shownAsSeries`: the canon the model was shown marked the row as the series library's (the
 * input's `seriesRefs`), which decides first. `library` is the cited fact's or passage's source library as it stands
 * when the weak point is written (null: a fact drawn from no source), or undefined when the row no longer stands: then
 * it is marked series, so a weak point whose provenance is unknown is withheld rather than shown.
 */
export function citationForStorage(c: { type: CitationType; id: string }, library: CitationLibrary | null | undefined, bookId: string, shownAsSeries = false): StoredCitation {
    if (!SOURCE_CITATION_TYPES.has(c.type)) return { type: c.type, id: c.id };
    return { type: c.type, id: c.id, series: shownAsSeries || library === undefined || outsideTheBooksLibrary(library, bookId) };
}

/**
 * The citations a weak point stores, in the order the model gave them, or null when none of them still stands (the
 * caller refuses it CITATION_GONE: a weak point rests on at least one standing row, rule 2). A citation whose row
 * stands is kept with its marker; one whose row is gone is dropped, unless the canon showed it as the series library's:
 * that one is kept, marked series, so the weak point is withheld from a reader kept from the series library (its row
 * reads as gone) rather than shown in full because the row went while the call ran.
 */
export function citationsForStorage(
    citations: ReadonlyArray<{ type: CitationType; id: string }>,
    standing: ReadonlyMap<string, CitationLibrary | null>,
    seriesRefs: ReadonlySet<string>,
    bookId: string,
): StoredCitation[] | null {
    const key = (c: { type: CitationType; id: string }) => `${c.type}:${c.id}`;
    if (!citations.some((c) => standing.has(key(c)))) return null;
    return citations.filter((c) => standing.has(key(c)) || seriesRefs.has(key(c))).map((c) => citationForStorage(c, standing.get(key(c)), bookId, seriesRefs.has(key(c))));
}

/**
 * Why a citation is withheld from a reader kept from the series library, or null:
 *   SERIES            the stored marker says it came from the series library, or the cited row, still there, does
 *   POSSIBLY_SERIES   written before the marker existed, and the cited fact or passage is gone: it cannot be told
 */
export type SeriesWithholding = 'SERIES' | 'POSSIBLY_SERIES' | null;

export function seriesWithholdingOf(c: StoredCitation, live: { present: boolean; outsideTheBooks: boolean }): SeriesWithholding {
    if (!SOURCE_CITATION_TYPES.has(c.type)) return null;
    if (c.series === true || (live.present && live.outsideTheBooks)) return 'SERIES';
    if (c.series === undefined && !live.present) return 'POSSIBLY_SERIES';
    return null;
}
