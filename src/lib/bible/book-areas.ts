/**
 * The book board's links to the book's other pages, named by those pages' own
 * titles (issue #120).
 *
 * The board used to read each title with `useTranslations('<page>')`, which made
 * the board's client tree need each page's WHOLE namespace (research, sources,
 * continuity, interrogation, readiness, exports, materials: about 60 KB of
 * catalogue in every board's HTML) for one string apiece. The server page now
 * reads the titles (`bookAreaLabels`, below) and hands them down as plain text,
 * so the catalogue has one source for each title and the board's provider
 * carries none of those namespaces. Client-safe: types and key paths only.
 */
export const BOOK_AREA_LABEL_KEYS = {
    readiness: 'readiness.title',
    materials: 'materials.title',
    exports: 'exports.title',
    research: 'research.title',
    sources: 'sources.title',
    facts: 'sources.facts.title',
    continuity: 'continuity.title',
    interrogate: 'interrogation.title',
} as const;

export type BookAreaLabels = { readonly [K in keyof typeof BOOK_AREA_LABEL_KEYS]: string };
