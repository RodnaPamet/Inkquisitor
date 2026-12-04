/**
 * The print trim sizes a print-ready PDF interior is built at (Phase 6.2, decision D39: "5x8, 5.25x8, 5.5x8.5 and 6x9
 * in, and A5, kept in a data file"). DATA, not code: a size is added here and nowhere else — the export options, the
 * exports page and the interior's `@page` rule all read this list.
 *
 * Margins follow the common print-on-demand guidance for a novel interior of up to a few hundred pages: at least
 * 0.5 in on the outside, top and bottom, and a wider INSIDE (gutter) margin that grows with the page count, because
 * a thicker spine swallows more of the inner edge. The interior uses `@page :left` / `:right` so the gutter is always
 * on the binding side.
 *
 * Checked against the print-on-demand services' published trim lists on 2026-12-04 (`TRIM_SIZES_AS_OF`).
 */

export const TRIM_SIZES_AS_OF = '2026-12-04';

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

export const TRIM_SIZE_IDS = ['5x8', '5.25x8', '5.5x8.5', '6x9', 'A5'] as const;
export type TrimSizeId = (typeof TRIM_SIZE_IDS)[number];

const IN = 25.4;

export const TRIM_SIZES: Readonly<Record<TrimSizeId, TrimSize>> = Object.freeze({
    '5x8': { id: '5x8', widthMm: 5 * IN, heightMm: 8 * IN, marginMm: 15, fontPt: 10.5 },
    '5.25x8': { id: '5.25x8', widthMm: 5.25 * IN, heightMm: 8 * IN, marginMm: 15, fontPt: 10.5 },
    '5.5x8.5': { id: '5.5x8.5', widthMm: 5.5 * IN, heightMm: 8.5 * IN, marginMm: 16, fontPt: 11 },
    '6x9': { id: '6x9', widthMm: 6 * IN, heightMm: 9 * IN, marginMm: 18, fontPt: 11.5 },
    A5: { id: 'A5', widthMm: 148, heightMm: 210, marginMm: 16, fontPt: 11 },
});

/** The default size: the most common trade-paperback novel trim. */
export const DEFAULT_TRIM_SIZE: TrimSizeId = '5.5x8.5';

/**
 * The inside (gutter) margin in millimetres for a book of `pages` pages: the common print-on-demand table (0.375 in up
 * to 150 pages, 0.5 in to 300, 0.625 in to 500, 0.75 in to 700, 0.875 in beyond), never less than the outside margin.
 * The interior is laid out once with the gutter for its estimated page count.
 */
export function gutterMm(size: TrimSize, pages: number): number {
    const inches = pages <= 150 ? 0.375 : pages <= 300 ? 0.5 : pages <= 500 ? 0.625 : pages <= 700 ? 0.75 : 0.875;
    return Math.max(size.marginMm, Math.round(inches * IN * 10) / 10);
}

/** Millimetres as a CSS length, to a tenth (so the `@page` rule names the exact size). */
export function mm(value: number): string {
    return `${Math.round(value * 10) / 10}mm`;
}

/** The trim size in PDF points (1/72 in), as the PDF's MediaBox records it. */
export function trimSizePoints(size: TrimSize): { width: number; height: number } {
    return { width: (size.widthMm / IN) * 72, height: (size.heightMm / IN) * 72 };
}
