/**
 * The fallback fonts (6.H-b, D42): the manifest says what each bundled Noto face draws, and the plan is decided from
 * it alone — so the manifest must be the truth about the files (recomputed here from the fonts themselves), and the
 * plan must send each cluster, whole, to the first family that draws it, Han by the kana rule, counting the rest.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as fontkit from 'fontkit';
import { fallbackFaces, fallbackFamilies, fontStack, parseRanges, planFonts, unicodeRange } from '@/lib/export/fallback-fonts';
import raw from '@/lib/export/fallback-fonts.json';

const DIR = path.resolve(__dirname, '../../../assets/fonts');

describe('the fallback-font manifest', () => {
    it('names every bundled face by its SHA-256, and its coverage is what the font draws (recomputed)', () => {
        for (const fam of raw.families) {
            for (const face of fam.faces) {
                const bytes = fs.readFileSync(path.join(DIR, fam.folder, face.file));
                expect([face.file, createHash('sha256').update(bytes).digest('hex'), bytes.length]).toEqual([face.file, face.sha256, face.bytes]);
                const font = fontkit.create(bytes);
                if (!('characterSet' in font)) throw new Error('a collection');
                expect([face.file, unicodeRange(font.characterSet)]).toEqual([face.file, face.coverage]);
            }
        }
    }, 60_000);

    it('parses ranges back to the code points they name', () => {
        expect(parseRanges('U+0041-0043,U+00E9')).toEqual([0x41, 0x42, 0x43, 0xe9]);
        expect(unicodeRange([0xe9, 0x41, 0x42, 0x43, 0x42])).toBe('U+0041-0043,U+00E9');
    });
});

describe('planFonts', () => {
    it('plans nothing for a Latin book, and the stack is the book font alone', () => {
        const plan = planFonts('A plain English sentence — with “curly quotes”, an é and a ß.', 'EB_GARAMOND');
        expect(plan.families).toEqual([]);
        expect(plan.uncovered).toBe(0);
        expect(fontStack('EB Garamond', plan)).toBe('"EB Garamond", serif');
    });

    it('sends Greek and Cyrillic to Noto Serif and each script to its own family, in the stack order', () => {
        const plan = planFonts('Ἀθῆναι Москва 北京 שלום سلام नमस्ते', 'EB_GARAMOND');
        expect(plan.families.map((f) => f.id)).toEqual(['NOTO_SERIF', 'NOTO_SERIF_SC', 'NOTO_NASKH_ARABIC', 'NOTO_SERIF_HEBREW', 'NOTO_SERIF_DEVANAGARI']);
        expect(plan.uncovered).toBe(0);
        expect(fontStack('EB Garamond', plan)).toBe('"EB Garamond", "Noto Serif", "Noto Serif SC", "Noto Naskh Arabic", "Noto Serif Hebrew", "Noto Serif Devanagari", serif');
    });

    it('sends Han to the Japanese face when the book holds kana, and to the Chinese one otherwise', () => {
        expect(planFonts('東京の空', 'EB_GARAMOND').families.map((f) => f.id)).toEqual(['NOTO_SERIF_JP']);
        expect(planFonts('东京的天空', 'EB_GARAMOND').families.map((f) => f.id)).toEqual(['NOTO_SERIF_SC']);
    });

    it('keeps a base letter with its combining marks in one font, and counts a cluster nothing draws once', () => {
        // q + combining dot below + combining asterisk below: the book font draws q and the dot, not the asterisk,
        // so the whole cluster goes to Noto Serif (which draws all three), never q in one font and its marks in another.
        const plan = planFonts('q\u0323\u0359 q\u0323\u0359 \u{1F98A} \u{1F98A} \u{1F642}', 'EB_GARAMOND');
        const serif = plan.families.find((f) => f.id === 'NOTO_SERIF');
        expect(serif?.codePoints).toEqual([0x71, 0x323, 0x359]);
        expect(plan.uncovered).toBe(2);
    });

    it('needs no glyph for joiners, variation selectors and whitespace', () => {
        expect(planFonts('a\u200db\ufe0f\u00a0c\t', 'EB_GARAMOND')).toEqual({ font: 'EB_GARAMOND', families: [], uncovered: 0 });
    });
});

describe('fallbackFaces', () => {
    it('cuts each face to exactly the planned characters, at 400 and 700', async () => {
        const plan = planFonts('Ἀθῆναι', 'LIBRE_BASKERVILLE');
        const faces = await fallbackFaces(plan, 'woff2');
        expect(faces.map((f) => `${f.family}/${f.weight}/${f.style}`)).toEqual(['Noto Serif/400/normal', 'Noto Serif/700/normal', 'Noto Serif/400/italic', 'Noto Serif/700/italic']);
        for (const f of faces) {
            const font = fontkit.create(Buffer.from(f.bytes));
            if (!('characterSet' in font)) throw new Error('a collection');
            const drawn = font.characterSet.filter((cp) => cp > 0x20 && cp !== 0xffff);
            expect(drawn.sort((a, b) => a - b)).toEqual(plan.families[0].codePoints);
            expect(f.unicodeRange).toBe(unicodeRange(plan.families[0].codePoints));
        }
        expect(fallbackFamilies()).toHaveLength(6);
    });
});
