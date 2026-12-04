/**
 * The smallest cover image each ebook store takes (Phase 6.2, decision D39: "check its dimensions against store
 * minimums kept in a dated data file"). DATA, not code: when a store changes its rules, this file and its date change
 * and nothing else. An EPUB is marked STORE-READY only with a cover that meets every row (and an EPUBCheck pass).
 *
 * The figures are each store's published MINIMUM for an ebook cover, in pixels, as read on `COVER_MINIMUMS_AS_OF`.
 * They are not the recommended sizes (which are larger: 1600 × 2560 is the common recommendation); the exports page
 * shows both.
 */

export const COVER_MINIMUMS_AS_OF = '2026-12-04';

export interface StoreCoverMinimum {
    /** A stable code for the store (shown through the message catalogue). */
    store: 'KINDLE' | 'APPLE_BOOKS' | 'KOBO' | 'GOOGLE_PLAY';
    minWidth: number;
    minHeight: number;
    /** The shortest side may not be below this many pixels (Apple Books states its minimum this way). */
    minShortSide: number;
}

export const STORE_COVER_MINIMUMS: readonly StoreCoverMinimum[] = Object.freeze([
    { store: 'KINDLE', minWidth: 625, minHeight: 1000, minShortSide: 625 },
    { store: 'APPLE_BOOKS', minWidth: 1400, minHeight: 1400, minShortSide: 1400 },
    { store: 'KOBO', minWidth: 1400, minHeight: 1400, minShortSide: 1400 },
    { store: 'GOOGLE_PLAY', minWidth: 640, minHeight: 640, minShortSide: 640 },
]);

/** The size most stores recommend (shown on the page; not a gate). */
export const RECOMMENDED_COVER = { width: 1600, height: 2560 } as const;

/** The stores whose minimum an image of `width` × `height` pixels does NOT meet (empty: it meets every one). */
export function storesBelowMinimum(width: number, height: number): StoreCoverMinimum['store'][] {
    return STORE_COVER_MINIMUMS.filter((m) => width < m.minWidth || height < m.minHeight || Math.min(width, height) < m.minShortSide).map((m) => m.store);
}
