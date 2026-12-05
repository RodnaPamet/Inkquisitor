/**
 * The part of subset-font (BSD-3-Clause, papandreou/subset-font: harfbuzz's hb-subset compiled to WebAssembly) that
 * the exporter's fallback fonts read (`src/lib/export/fallback-fonts.ts`): cut a font to the characters of a text,
 * pin variation axes, write WOFF2 or TrueType. subset-font ships no type declarations; this states only what is used,
 * so a call outside it fails `tsc` instead of passing as `any`.
 */
declare module 'subset-font' {
    interface SubsetFontOptions {
        targetFormat?: 'woff2' | 'woff' | 'truetype' | 'sfnt';
        /** Pin an axis at a value (an instance), or narrow it to a range. */
        variationAxes?: Record<string, number | { min: number; max: number; default?: number }>;
    }

    function subsetFont(font: Uint8Array, text: string, options?: SubsetFontOptions): Promise<Buffer>;
    export default subsetFont;
}
