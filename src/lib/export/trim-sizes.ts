/**
 * The print trim sizes a print-ready PDF interior is built at (Phase 6.2, decision D39: "5x8, 5.25x8, 5.5x8.5 and 6x9
 * in, and A5, kept in a data file"). The DATA is `trim-sizes.json`: a size is added there (and its id to `TRIM_SIZE_IDS`)
 * and nowhere else — the export options, the exports page and the interior's `@page` rule all read this list.
 *
 * Margins follow the common print-on-demand guidance for a novel interior of up to a few hundred pages: at least
 * 0.5 in on the outside, top and bottom, and a wider INSIDE (gutter) margin that grows with the page count, because
 * a thicker spine swallows more of the inner edge. The interior uses `@page :left` / `:right` so the gutter is always
 * on the binding side.
 *
 * Checked against the print-on-demand services' published trim lists on the file's `asOf` (`TRIM_SIZES_AS_OF`).
 */

import { z } from 'zod';
import raw from './trim-sizes.json';

export const TRIM_SIZE_IDS = ['5x8', '5.25x8', '5.5x8.5', '6x9', 'A5'] as const;
export type TrimSizeId = (typeof TRIM_SIZE_IDS)[number];

export interface TrimSize {
    /** The option's code (stored in an export's options). */
    id: TrimSizeId;
    /** Width and height in millimetres (the unit `@page size` is written in, so inches and A5 are exact alike). */
    widthMm: number;
    heightMm: number;
    /** Outside, top and bottom margin in millimetres. */
    marginMm: number;
    /** Text size in points for this page. */
    fontPt: number;
}

const sizeSchema = z
    .object({
        id: z.enum(TRIM_SIZE_IDS),
        widthMm: z.number().positive().max(400),
        heightMm: z.number().positive().max(400),
        marginMm: z.number().positive().max(40),
        fontPt: z.number().min(8).max(16),
    })
    .strict();

/** The file, parsed when this module loads: a malformed one, a missing or repeated size, fails at once. */
const fileSchema = z
    .object({
        $comment: z.string(),
        asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        default: z.enum(TRIM_SIZE_IDS),
        sizes: z.array(sizeSchema),
    })
    .strict()
    .refine((f) => f.sizes.length === TRIM_SIZE_IDS.length && TRIM_SIZE_IDS.every((id) => f.sizes.filter((s) => s.id === id).length === 1), 'every trim size exactly once');

const file = fileSchema.parse(raw);

export const TRIM_SIZES_AS_OF: string = file.asOf;

export const TRIM_SIZES: Readonly<Record<TrimSizeId, TrimSize>> = Object.freeze(
    Object.fromEntries(file.sizes.map((s) => [s.id, Object.freeze({ id: s.id, widthMm: s.widthMm, heightMm: s.heightMm, marginMm: s.marginMm, fontPt: s.fontPt })])) as Record<TrimSizeId, TrimSize>,
);

/** The default size: the most common trade-paperback novel trim. */
export const DEFAULT_TRIM_SIZE: TrimSizeId = file.default;

/**
 * The inside (gutter) margin in millimetres for a book of `pages` pages: the common print-on-demand table (0.375 in up
 * to 150 pages, 0.5 in to 300, 0.625 in to 500, 0.75 in to 700, 0.875 in beyond), never less than the outside margin.
 * The interior is laid out once with the gutter for its estimated page count.
 */
export function gutterMm(size: TrimSize, pages: number): number {
    const inches = pages <= 150 ? 0.375 : pages <= 300 ? 0.5 : pages <= 500 ? 0.625 : pages <= 700 ? 0.75 : 0.875;
    return Math.max(size.marginMm, Math.round(inches * 25.4 * 10) / 10);
}

/** Millimetres as a CSS length, to a tenth (so the `@page` rule names the exact size). */
export function mm(value: number): string {
    return `${Math.round(value * 10) / 10}mm`;
}

/** The trim size in PDF points (1/72 in), as the PDF's MediaBox records it. */
export function trimSizePoints(size: TrimSize): { width: number; height: number } {
    return { width: (size.widthMm / 25.4) * 72, height: (size.heightMm / 25.4) * 72 };
}
