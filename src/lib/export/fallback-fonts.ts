/**
 * FALLBACK FONTS (Phase 6.H-b, owner decision D42): the scripts a book's chosen font does not draw. EB Garamond and
 * Libre Baskerville are bundled for Latin and Latin Extended only (`fonts.ts`); a book that also holds Greek,
 * Cyrillic, Chinese, Japanese, Arabic, Hebrew or Devanagari gets Noto serif faces for those characters, EMBEDDED IN
 * THE EPUB AND THE PRINT PDF ONLY WHEN THE BOOK USES THEM, and only as a subset holding exactly the characters it uses.
 * The DOCX embeds nothing (D39: it names the manuscript font) and passes every script through as text.
 *
 * THE FILES are `assets/fonts/<folder>/*.woff2`, built once by `scripts/fonts/build-fallback-fonts.mjs` from Google
 * Fonts' variable files at a pinned commit (OFL 1.1, credited in NOTICE), and described by `fallback-fonts.json`:
 * each face's SHA-256 and the code points it covers. The exporter reads the manifest's coverage (it never parses a CJK
 * font to plan), then cuts each face it needs with harfbuzz (`subset-font`, its weight axis pinned at 400 and 700).
 *
 * THE PLAN (`planFonts`), from the book's text alone, deterministic:
 *   - a grapheme cluster every code point of which the book font draws stays with the book font;
 *   - any other cluster goes, whole, to the first family in the order below that draws ALL of it, so a base letter
 *     and its combining marks are never split across two fonts;
 *   - the order is Noto Serif, then the Han families, then Arabic, Hebrew and Devanagari. Han characters go to the
 *     Japanese face when the book holds any kana and to the Simplified Chinese one otherwise (a book's language is not
 *     recorded, and kana is the one signal a text carries), each falling back to the other;
 *   - a cluster no family draws whole is UNCOVERED: counted, never dropped from the text, and named on the export as
 *     a warning (`GLYPHS_NOT_COVERED`; a reader shows its own fallback or a box). Whitespace, controls and default
 *     ignorable code points (joiners, variation selectors) need no glyph and are never counted.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as fontkit from 'fontkit';
import subsetFont from 'subset-font';
import { z } from 'zod';
import raw from './fallback-fonts.json';
import { bookFontFaces, fontsDir, readFontFile } from './fonts';
import type { BookFont } from './options';

export const FALLBACK_FAMILY_IDS = ['NOTO_SERIF', 'NOTO_SERIF_SC', 'NOTO_SERIF_JP', 'NOTO_NASKH_ARABIC', 'NOTO_SERIF_HEBREW', 'NOTO_SERIF_DEVANAGARI'] as const;
export type FallbackFamilyId = (typeof FALLBACK_FAMILY_IDS)[number];
/** The weights a fallback face is cut at (the book's two: body and bold). */
export const FALLBACK_WEIGHTS = [400, 700] as const;

const RANGES = /^U\+[0-9A-F]{4,6}(-[0-9A-F]{4,6})?(,U\+[0-9A-F]{4,6}(-[0-9A-F]{4,6})?)*$/;
const manifestSchema = z.object({
    source: z.object({ repository: z.string().url(), commit: z.string().regex(/^[0-9a-f]{40}$/), licence: z.literal('OFL-1.1') }),
    families: z
        .array(
            z.object({
                id: z.enum(FALLBACK_FAMILY_IDS),
                name: z.string().regex(/^Noto [A-Za-z ]+$/),
                folder: z.string().regex(/^noto-[a-z-]+$/),
                faces: z
                    .array(
                        z.object({
                            style: z.enum(['normal', 'italic']),
                            file: z.string().regex(/^noto-[a-z-]+\.woff2$/),
                            sha256: z.string().regex(/^[0-9a-f]{64}$/),
                            coverage: z.string().regex(RANGES),
                        }),
                    )
                    .min(1),
            }),
        )
        .length(FALLBACK_FAMILY_IDS.length),
});

export interface FallbackFace {
    style: 'normal' | 'italic';
    file: string;
    sha256: string;
}

export interface FallbackFamily {
    id: FallbackFamilyId;
    name: string;
    folder: string;
    faces: FallbackFace[];
    /** What the family's upright face draws. */
    coverage: ReadonlySet<number>;
}

/** Ranges (`U+0041-005A,U+00E9`) as code points. */
export function parseRanges(ranges: string): number[] {
    const out: number[] = [];
    for (const part of ranges.split(',')) {
        const [from, to] = part.slice(2).split('-');
        const start = parseInt(from, 16);
        const end = to === undefined ? start : parseInt(to, 16);
        for (let cp = start; cp <= end; cp++) out.push(cp);
    }
    return out;
}

/** Code points as a CSS `unicode-range` value (sorted, merged). */
export function unicodeRange(codePoints: Iterable<number>): string {
    const sorted = [...new Set(codePoints)].sort((a, b) => a - b);
    const parts: string[] = [];
    for (let i = 0; i < sorted.length; ) {
        let j = i;
        while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
        const hex = (n: number) => n.toString(16).toUpperCase().padStart(4, '0');
        parts.push(i === j ? `U+${hex(sorted[i])}` : `U+${hex(sorted[i])}-${hex(sorted[j])}`);
        i = j + 1;
    }
    return parts.join(',');
}

let families: FallbackFamily[] | null = null;

/** The fallback families, in the manifest's order (parsed once; a malformed manifest throws at first use). */
export function fallbackFamilies(): FallbackFamily[] {
    if (!families) {
        const m = manifestSchema.parse(raw);
        families = m.families.map((f) => ({
            id: f.id,
            name: f.name,
            folder: f.folder,
            faces: f.faces.map((face) => ({ style: face.style, file: face.file, sha256: face.sha256 })),
            coverage: new Set(parseRanges(f.faces.find((face) => face.style === 'normal')?.coverage ?? f.faces[0].coverage)),
        }));
    }
    return families;
}

function family(id: FallbackFamilyId): FallbackFamily {
    return fallbackFamilies().find((f) => f.id === id)!;
}

const bookCoverage = new Map<BookFont, ReadonlySet<number>>();

/** What the book font's upright regular faces draw (its Latin and Latin Extended files, read once). */
export function bookFontCoverage(font: BookFont): ReadonlySet<number> {
    let set = bookCoverage.get(font);
    if (!set) {
        const cps = new Set<number>();
        for (const face of bookFontFaces(font).filter((f) => f.weight === 400 && f.style === 'normal')) {
            const parsed = fontkit.create(readFontFile(font, face.file));
            if (!('characterSet' in parsed)) throw new Error(`The book font ${face.file} is a collection, not one font.`);
            for (const cp of parsed.characterSet) cps.add(cp);
        }
        set = cps;
        bookCoverage.set(font, set);
    }
    return set;
}

/** Whether a code point needs a glyph at all (whitespace, controls and default-ignorable code points do not). */
export function needsGlyph(cp: number): boolean {
    return !/[\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}]/u.test(String.fromCodePoint(cp));
}

/** What an EPUB or a print interior embedded beside the book font: the families, and the clusters none draws. */
export interface EmbeddedFontsReport {
    fallbacks: FallbackFamilyId[];
    uncovered: number;
}

export interface FontPlan {
    font: BookFont;
    /** The fallback families the book needs, in the font stack's order, each with the code points it will draw. */
    families: Array<{ id: FallbackFamilyId; name: string; codePoints: number[] }>;
    /** Distinct grapheme clusters no embedded font draws (counted, never dropped). */
    uncovered: number;
}

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** Which fallback family draws each cluster of `text` the book font cannot (see the module's header). */
export function planFonts(text: string, font: BookFont): FontPlan {
    const book = bookFontCoverage(font);
    const han: FallbackFamilyId[] = KANA.test(text) ? ['NOTO_SERIF_JP', 'NOTO_SERIF_SC'] : ['NOTO_SERIF_SC', 'NOTO_SERIF_JP'];
    const order: FallbackFamilyId[] = ['NOTO_SERIF', ...han, 'NOTO_NASKH_ARABIC', 'NOTO_SERIF_HEBREW', 'NOTO_SERIF_DEVANAGARI'];
    const assigned = new Map<FallbackFamilyId, Set<number>>();
    const uncovered = new Set<string>();
    const seen = new Set<string>();
    for (const { segment } of segmenter.segment(text)) {
        if (seen.has(segment)) continue;
        seen.add(segment);
        const cps = [...segment].map((c) => c.codePointAt(0)!).filter(needsGlyph);
        if (cps.length === 0 || cps.every((cp) => book.has(cp))) continue;
        const id = order.find((candidate) => cps.every((cp) => family(candidate).coverage.has(cp)));
        if (!id) {
            uncovered.add(segment);
            continue;
        }
        const set = assigned.get(id) ?? new Set<number>();
        for (const cp of cps) set.add(cp);
        assigned.set(id, set);
    }
    return {
        font,
        families: order.filter((id) => assigned.has(id)).map((id) => ({ id, name: family(id).name, codePoints: [...assigned.get(id)!].sort((a, b) => a - b) })),
        uncovered: uncovered.size,
    };
}

/** The CSS font stack: the book font, then each fallback family the plan holds, then the generic serif. */
export function fontStack(bookFamily: string, plan: FontPlan): string {
    return [bookFamily, ...plan.families.map((f) => f.name)].map((name) => `"${name}"`).concat('serif').join(', ');
}

export interface EmbeddedFallbackFace {
    family: string;
    weight: 400 | 700;
    style: 'normal' | 'italic';
    /** The file's name in the EPUB's `fonts/` (deterministic for one plan). */
    file: string;
    bytes: Uint8Array;
    format: 'woff2' | 'truetype';
    unicodeRange: string;
}

const sources = new Map<string, Buffer>();

function readFallbackFile(f: FallbackFamily, face: FallbackFace): Buffer {
    if (!/^noto-[a-z-]+\.woff2$/.test(face.file) || !/^noto-[a-z-]+$/.test(f.folder)) throw new Error('readFallbackFile: not a bundled face');
    const file = path.join(fontsDir(), f.folder, face.file);
    let bytes = sources.get(file);
    if (!bytes) {
        bytes = fs.readFileSync(file);
        sources.set(file, bytes);
    }
    return bytes;
}

/**
 * Each face the plan needs, cut to the plan's code points at each weight (an italic face only where the family has
 * one; a reader slants the upright otherwise). WOFF2 for the EPUB; TrueType for the print interior, which Chromium
 * subsets again when it writes the PDF.
 */
export async function fallbackFaces(plan: FontPlan, format: 'woff2' | 'truetype'): Promise<EmbeddedFallbackFace[]> {
    const out: EmbeddedFallbackFace[] = [];
    for (const want of plan.families) {
        const f = family(want.id);
        const text = String.fromCodePoint(...want.codePoints);
        for (const face of f.faces) {
            const source = readFallbackFile(f, face);
            for (const weight of FALLBACK_WEIGHTS) {
                const bytes = await subsetFont(source, text, { targetFormat: format, variationAxes: { wght: weight } });
                out.push({
                    family: f.name,
                    weight,
                    style: face.style,
                    file: `fallback-${f.folder}-${weight}-${face.style}.${format === 'woff2' ? 'woff2' : 'ttf'}`,
                    bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
                    format,
                    unicodeRange: unicodeRange(want.codePoints),
                });
            }
        }
    }
    return out;
}

/** `@font-face` rules for the embedded fallback faces, each `src` given by `srcOf`. */
export function fallbackFontFaceCss(faces: readonly EmbeddedFallbackFace[], srcOf: (face: EmbeddedFallbackFace) => string): string {
    return faces
        .map((f) => `@font-face{font-family:"${f.family}";font-style:${f.style};font-weight:${f.weight};src:url("${srcOf(f)}") format("${f.format}");unicode-range:${f.unicodeRange};}`)
        .join('\n');
}
