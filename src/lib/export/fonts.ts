/**
 * The two bundled book fonts (Phase 6.2, decision D39): EB Garamond and Libre Baskerville, both under the SIL Open
 * Font License 1.1 (`assets/fonts/<family>/OFL.txt`, credited in NOTICE). They are EMBEDDED in the EPUB and the print
 * PDF — unmodified WOFF2 files from the Fontsource builds (Latin and Latin Extended subsets, regular, italic, bold and
 * bold italic). The OFL allows bundling and embedding with any software; it forbids selling the fonts by themselves,
 * which embedding in a book is not.
 *
 * Server-only: the files are read from `EXPORT_FONTS_DIR` (default `assets/fonts` under the working directory, which
 * the exporter image copies), once per process.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { env } from '@/env';
import type { BookFont } from './options';

export interface FontFace {
    family: string;
    weight: 400 | 700;
    style: 'normal' | 'italic';
    /** The file's name under the family's folder (and in the EPUB's `fonts/`). */
    file: string;
    unicodeRange: string;
}

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT =
    'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';

const FAMILY: Readonly<Record<BookFont, { name: string; folder: string }>> = {
    EB_GARAMOND: { name: 'EB Garamond', folder: 'eb-garamond' },
    LIBRE_BASKERVILLE: { name: 'Libre Baskerville', folder: 'libre-baskerville' },
};

export function fontFamilyName(font: BookFont): string {
    return FAMILY[font].name;
}

/** Every face of a family, in a fixed order (so the files and the CSS are the same on every build). */
export function bookFontFaces(font: BookFont): FontFace[] {
    const { name, folder } = FAMILY[font];
    const faces: FontFace[] = [];
    for (const [subset, range] of [['latin', LATIN], ['latin-ext', LATIN_EXT]] as const) {
        for (const weight of [400, 700] as const) {
            for (const style of ['normal', 'italic'] as const) {
                faces.push({ family: name, weight, style, file: `${folder}-${subset}-${weight}-${style}.woff2`, unicodeRange: range });
            }
        }
    }
    return faces;
}

export function fontsDir(): string {
    return path.resolve(env.EXPORT_FONTS_DIR ?? path.join(process.cwd(), 'assets', 'fonts'));
}

/** The absolute path of a face's file (`file` is a face's `file`, never anything a request carried). */
export function fontFilePath(font: BookFont, file: string): string {
    if (!/^[a-z-]+-latin(-ext)?-(400|700)-(normal|italic)\.woff2$/.test(file)) throw new Error('fontFilePath: not a bundled face');
    return path.join(fontsDir(), FAMILY[font].folder, file);
}

const cache = new Map<string, Buffer>();

/** A face's bytes (read once per process). */
export function readFontFile(font: BookFont, faceFile: string): Buffer {
    const file = fontFilePath(font, faceFile);
    let bytes = cache.get(file);
    if (!bytes) {
        bytes = fs.readFileSync(file);
        cache.set(file, bytes);
    }
    return bytes;
}

/** `@font-face` rules for a family, each `src` given by `srcOf` (a relative URL in the EPUB, a data: URI in the PDF). */
export function fontFaceCss(font: BookFont, srcOf: (face: FontFace) => string): string {
    return bookFontFaces(font)
        .map((f) => `@font-face{font-family:"${f.family}";font-style:${f.style};font-weight:${f.weight};src:url("${srcOf(f)}") format("woff2");unicode-range:${f.unicodeRange};}`)
        .join('\n');
}
