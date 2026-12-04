/**
 * The smallest cover image each ebook store takes (Phase 6.2, decision D39: "check its dimensions against store
 * minimums kept in a dated data file"). The DATA is `store-cover-minimums.json`: when a store changes its rules, that
 * file and its date change and nothing else. An EPUB is marked STORE-READY only with a cover that meets every row (and
 * an EPUBCheck pass).
 *
 * The figures are each store's published MINIMUM for an ebook cover, in pixels, as read on `COVER_MINIMUMS_AS_OF`.
 * They are not the recommended sizes (which are larger: 1600 × 2560 is the common recommendation); the exports page
 * shows both.
 */
import { z } from 'zod';
import raw from './store-cover-minimums.json';

export const COVER_STORES = ['KINDLE', 'APPLE_BOOKS', 'KOBO', 'GOOGLE_PLAY'] as const;

export interface StoreCoverMinimum {
    /** A stable code for the store (shown through the message catalogue). */
    store: (typeof COVER_STORES)[number];
    minWidth: number;
    minHeight: number;
    /** The shortest side may not be below this many pixels (Apple Books states its minimum this way). */
    minShortSide: number;
}

const px = z.number().int().positive().max(20_000);
const fileSchema = z
    .object({
        $comment: z.string(),
        asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        recommended: z.object({ width: px, height: px }).strict(),
        stores: z.array(z.object({ store: z.enum(COVER_STORES), minWidth: px, minHeight: px, minShortSide: px }).strict()),
    })
    .strict()
    .refine((f) => f.stores.length === COVER_STORES.length && COVER_STORES.every((s) => f.stores.filter((r) => r.store === s).length === 1), 'every store exactly once');

/** The file, parsed when this module loads: a malformed one fails at once. */
const file = fileSchema.parse(raw);

export const COVER_MINIMUMS_AS_OF: string = file.asOf;

export const STORE_COVER_MINIMUMS: readonly StoreCoverMinimum[] = Object.freeze(file.stores.map((r) => Object.freeze({ ...r })));

/** The size most stores recommend (shown on the page; not a gate). */
export const RECOMMENDED_COVER: { readonly width: number; readonly height: number } = Object.freeze({ ...file.recommended });

/** The stores whose minimum an image of `width` × `height` pixels does NOT meet (empty: it meets every one). */
export function storesBelowMinimum(width: number, height: number): StoreCoverMinimum['store'][] {
    return STORE_COVER_MINIMUMS.filter((m) => width < m.minWidth || height < m.minHeight || Math.min(width, height) < m.minShortSide).map((m) => m.store);
}
