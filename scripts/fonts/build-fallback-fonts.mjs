#!/usr/bin/env node
/**
 * BUILD THE FALLBACK FONTS (Phase 6.H-b, owner decision D42): the Noto serif families an EPUB or print PDF embeds,
 * as a subset, for the characters a book uses that its chosen book font (EB Garamond or Libre Baskerville, Latin and
 * Latin Extended only) does not cover. Run by hand, never by CI or the image build:
 *
 *   NODE_USE_ENV_PROXY=1 node scripts/fonts/build-fallback-fonts.mjs
 *
 * SOURCES are Google Fonts' variable TrueType files at ONE pinned commit of github.com/google/fonts (OFL 1.1, no
 * Reserved Font Name), each verified against its SHA-256 before it is read; a mismatch stops the build and writes
 * nothing. Each is reduced with subset-font (harfbuzz's hb-subset) into ONE variable WOFF2 under
 * assets/fonts/<folder>/, its weight axis kept (the exporter pins 400 and 700 per book) and any width axis pinned to
 * 100:
 *
 *   Noto Serif (+ Italic)       everything it draws: Latin, Greek, Cyrillic, symbols
 *   Noto Serif SC               Han characters of GB 2312 and Big5 (simplified and traditional Chinese in the SC
 *                               designs), and every non-Han, non-Hangul character it draws (kana, punctuation)
 *   Noto Serif JP               Han characters of JIS X 0208, and every non-Han character it draws
 *   Noto Naskh Arabic, Noto Serif Hebrew, Noto Serif Devanagari   everything they draw
 *
 * The CJK reduction keeps the repository and the image to about ten megabytes instead of nearly forty; a character
 * outside it is counted and named on the export as not covered (src/lib/export/fallback-fonts.ts), never dropped
 * silently. The character sets are read through Node's own (ICU) decoders for GBK, Big5 and EUC-JP over the rows
 * that hold each standard's ideographs.
 *
 * It writes each WOFF2 with its OFL.txt, and src/lib/export/fallback-fonts.json: the source URL, commit and SHA-256,
 * the output's SHA-256 and the code points it covers as ranges (what the exporter reads; tests/unit/export/fonts.test.ts
 * recomputes the coverage from each file and pins every SHA-256). The output is deterministic for one subset-font
 * (harfbuzz) version: running it again writes the same bytes.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fontkit from 'fontkit';
import subsetFont from 'subset-font';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const COMMIT = '4662aa00aa3cbe69de11428b65ead922c2ab9683';
const RAW = `https://raw.githubusercontent.com/google/fonts/${COMMIT}/ofl`;

/** id | family name | folder | [style, source file, its SHA-256, output file] | coverage rule | pinned axes | OFL source dir | OFL SHA-256 */
const FAMILIES = [
    {
        id: 'NOTO_SERIF',
        name: 'Noto Serif',
        folder: 'noto-serif',
        ofl: ['notoserif', 'cee9892f9f0cc8fe882c9e9537ee6a89621d86ee7ceaf70b02e2b2b1c25c061a'],
        faces: [
            { style: 'normal', source: 'notoserif/NotoSerif[wdth,wght].ttf', sha256: '4d8e6761424656867019081a1a01336f3cb086982682698714054fc33f782713', file: 'noto-serif.woff2' },
            { style: 'italic', source: 'notoserif/NotoSerif-Italic[wdth,wght].ttf', sha256: 'e87acbc6c0efd0d9a20d6a8cbbda2b266c14be3a3a6f5af8ec9d7b2460570ad1', file: 'noto-serif-italic.woff2' },
        ],
        keep: 'all',
        pin: { wdth: 100 },
    },
    {
        id: 'NOTO_SERIF_SC',
        name: 'Noto Serif SC',
        folder: 'noto-serif-sc',
        ofl: ['notoserifsc', '5e0da210fb04058a8c0087985d2d456b931c2579811a49655721d3cf0c36b6d6'],
        faces: [{ style: 'normal', source: 'notoserifsc/NotoSerifSC[wght].ttf', sha256: '050080d9255a86808f2945bffac582b31ef32bc36411ce29563b4961670c66f9', file: 'noto-serif-sc.woff2' }],
        keep: 'han:gb2312+big5',
        pin: {},
    },
    {
        id: 'NOTO_SERIF_JP',
        name: 'Noto Serif JP',
        folder: 'noto-serif-jp',
        ofl: ['notoserifjp', '5e0da210fb04058a8c0087985d2d456b931c2579811a49655721d3cf0c36b6d6'],
        faces: [{ style: 'normal', source: 'notoserifjp/NotoSerifJP[wght].ttf', sha256: '2fd527ba12b6a44ec30d796d633360da0aeba6c5d4af1304ce12bb4dc15a7dfc', file: 'noto-serif-jp.woff2' }],
        keep: 'han:jis0208',
        pin: {},
    },
    {
        id: 'NOTO_NASKH_ARABIC',
        name: 'Noto Naskh Arabic',
        folder: 'noto-naskh-arabic',
        ofl: ['notonaskharabic', 'a7a5a25eb188bf1cd96982030d53e23c33485c69b1044a562254226857ee13af'],
        faces: [{ style: 'normal', source: 'notonaskharabic/NotoNaskhArabic[wght].ttf', sha256: '67b5a525a661b607971fbd3f96a81b89d3a768e74534fca84f18ac97e6fab72f', file: 'noto-naskh-arabic.woff2' }],
        keep: 'all',
        pin: {},
    },
    {
        id: 'NOTO_SERIF_HEBREW',
        name: 'Noto Serif Hebrew',
        folder: 'noto-serif-hebrew',
        ofl: ['notoserifhebrew', '9b9fe028b5ba74d231659a1bbaf0ed09b11e759d1ca6a070999e16d151616b47'],
        faces: [{ style: 'normal', source: 'notoserifhebrew/NotoSerifHebrew[wdth,wght].ttf', sha256: '93caef921360788dc3b0e32136bb26f16bc57717ec482d48fc7fd43820617165', file: 'noto-serif-hebrew.woff2' }],
        keep: 'all',
        pin: { wdth: 100 },
    },
    {
        id: 'NOTO_SERIF_DEVANAGARI',
        name: 'Noto Serif Devanagari',
        folder: 'noto-serif-devanagari',
        ofl: ['notoserifdevanagari', 'a216f6f8d85c7228093e0ee5e258d9d377e6671f68acb4db1930b29583d0f331'],
        faces: [{ style: 'normal', source: 'notoserifdevanagari/NotoSerifDevanagari[wdth,wght].ttf', sha256: '1191e07bfeb062d80e252eb85b0eafdfbda1e350707a2a60628668e8f677dbbb', file: 'noto-serif-devanagari.woff2' }],
        keep: 'all',
        pin: { wdth: 100 },
    },
];

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const isHan = (cp) => /\p{Script=Han}/u.test(String.fromCodePoint(cp));
const isHangul = (cp) => /\p{Script=Hangul}/u.test(String.fromCodePoint(cp));

/** Every character a two-byte encoding maps the given lead and trail bytes to (ICU's decoders; Han only is kept). */
function decodedHan(encoding, leads, trails) {
    const decoder = new TextDecoder(encoding, { fatal: true });
    const out = new Set();
    for (const lead of leads) {
        for (const trail of trails) {
            let text;
            try {
                text = decoder.decode(new Uint8Array([lead, trail]));
            } catch {
                continue;
            }
            for (const ch of text) if (isHan(ch.codePointAt(0))) out.add(ch.codePointAt(0));
        }
    }
    return out;
}

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const HAN_SETS = {
    /** GB 2312's two levels of hanzi: rows 0xB0–0xF7 (read through the GBK decoder, which agrees with GB 2312 there). */
    gb2312: () => decodedHan('gbk', range(0xb0, 0xf7), range(0xa1, 0xfe)),
    /** Big5's frequent and less frequent hanzi: rows 0xA4–0xF9 (trail bytes 0x40–0x7E and 0xA1–0xFE). */
    big5: () => decodedHan('big5', range(0xa4, 0xf9), [...range(0x40, 0x7e), ...range(0xa1, 0xfe)]),
    /** JIS X 0208's two levels of kanji: EUC-JP rows 0xB0–0xF4. */
    jis0208: () => decodedHan('euc-jp', range(0xb0, 0xf4), range(0xa1, 0xfe)),
};

/** Code points as `U+XXXX` or `U+XXXX-YYYY` ranges, comma-joined (sorted, merged). */
export function toRanges(cps) {
    const sorted = [...new Set(cps)].sort((a, b) => a - b);
    const parts = [];
    for (let i = 0; i < sorted.length; ) {
        let j = i;
        while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
        const hex = (n) => n.toString(16).toUpperCase().padStart(4, '0');
        parts.push(i === j ? `U+${hex(sorted[i])}` : `U+${hex(sorted[i])}-${hex(sorted[j])}`);
        i = j + 1;
    }
    return parts.join(',');
}

async function fetchVerified(url, want) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`fetch ${url}: HTTP ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    const got = sha256(bytes);
    if (got !== want) throw new Error(`checksum mismatch for ${url}: ${got}`);
    return bytes;
}

async function main() {
    const sets = {};
    const manifest = { generatedBy: 'scripts/fonts/build-fallback-fonts.mjs', source: { repository: 'https://github.com/google/fonts', commit: COMMIT, licence: 'OFL-1.1' }, families: [] };
    const writes = [];
    for (const family of FAMILIES) {
        const oflBytes = await fetchVerified(`${RAW}/${family.ofl[0]}/OFL.txt`, family.ofl[1]);
        const faces = [];
        for (const face of family.faces) {
            const url = `${RAW}/${face.source.replaceAll('[', '%5B').replaceAll(']', '%5D')}`;
            const source = await fetchVerified(url, face.sha256);
            const font = fontkit.create(source);
            let keep = font.characterSet;
            if (family.keep.startsWith('han:')) {
                const allowed = new Set();
                for (const name of family.keep.slice(4).split('+')) {
                    sets[name] ??= HAN_SETS[name]();
                    for (const cp of sets[name]) allowed.add(cp);
                }
                keep = keep.filter((cp) => (isHan(cp) ? allowed.has(cp) : !isHangul(cp)));
            }
            const out = await subsetFont(source, String.fromCodePoint(...keep), { targetFormat: 'woff2', variationAxes: family.pin });
            const covered = fontkit.create(out).characterSet;
            faces.push({ style: face.style, file: face.file, source: { url, sha256: face.sha256 }, sha256: sha256(out), bytes: out.length, coverage: toRanges(covered) });
            writes.push([path.join(ROOT, 'assets', 'fonts', family.folder, face.file), out]);
            process.stdout.write(`${family.name} ${face.style}: ${covered.length} characters, ${out.length} bytes\n`);
        }
        writes.push([path.join(ROOT, 'assets', 'fonts', family.folder, 'OFL.txt'), oflBytes]);
        manifest.families.push({ id: family.id, name: family.name, folder: family.folder, axes: { wght: [400, 700] }, faces });
    }
    for (const [name, size] of Object.entries(sets)) process.stdout.write(`${name}: ${size.size} ideographs\n`);
    // Nothing is written until every source verified and every subset was made.
    for (const [file, bytes] of writes) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, bytes);
    }
    fs.writeFileSync(path.join(ROOT, 'src', 'lib', 'export', 'fallback-fonts.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

main().catch((err) => {
    process.stderr.write(`build-fallback-fonts: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
});
