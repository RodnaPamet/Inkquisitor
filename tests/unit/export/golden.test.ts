/**
 * The DOCX and EPUB goldens (6.H-b, D42): ten synthetic manuscripts — Greek and Cyrillic, Chinese, Japanese, Arabic
 * and Hebrew, Devanagari, a chapter with a scene past 100,000 characters, many parts and chapters, quotation and
 * punctuation edges with an empty-titled scene, emoji and combining marks, hostile markup — built through the
 * exporter's own writers from what the write paths store, and compared, entry by entry, with the committed goldens in
 * tests/fixtures/export-golden/goldens/. A difference fails with the golden's lines beside the new ones; after an
 * intended change, `npm run export:goldens` rewrites them for review. Beside the comparison, the properties the
 * goldens exist to hold are asserted directly, so a regenerated golden cannot quietly accept their loss. (The PDF
 * goldens and EPUBCheck are tests/integration/export-golden.test.ts, which needs the tools.)
 */
import * as fs from 'node:fs';
import * as fontkit from 'fontkit';
import { readZip } from '@/lib/archive/zip';
import { buildGoldens, fixtureIds, fixturePayload, goldenPath, readableXml, readFixture, type BuiltGoldens } from '../../helpers/export-golden';

const LIMITS = { maxEntries: 2_000, maxEntryBytes: 256 * 1024 * 1024, maxTotalBytes: 512 * 1024 * 1024, maxRatio: 100_000 };
const IDS = fixtureIds();
const built = new Map<string, BuiltGoldens>();
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

const realFetch = global.fetch;
beforeAll(async () => {
    // An EPUB build reads its fonts from file: URLs and fetches nothing else.
    global.fetch = (async (input: unknown) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.startsWith('file:')) return realFetch(url);
        throw new Error(`an EPUB build fetched ${url}`);
    }) as typeof fetch;
    for (const id of IDS) built.set(id, await buildGoldens(readFixture(id)));
}, 180_000);
afterAll(() => {
    global.fetch = realFetch;
});

const epub = (id: string) => readZip(built.get(id)!.epubBytes, LIMITS);
const docx = (id: string) => readZip(built.get(id)!.docxBytes, LIMITS);
/** Every chapter and part document of an EPUB, as one text. */
function sections(id: string): string {
    const files = epub(id);
    return [...files.keys()]
        .filter((n) => /section-\d+\.xhtml$/.test(n))
        .map((n) => readableXml(decode(files.get(n)!)))
        .join('\n');
}
/** Every text part of a file (XML, XHTML, CSS, the OPF and NCX). */
function textParts(files: Map<string, Uint8Array>): string {
    return [...files.entries()]
        .filter(([n]) => /\.(xml|xhtml|opf|ncx|css|rels)$/.test(n))
        .map(([, b]) => decode(b))
        .join('\n');
}
const documentXml = (id: string) => decode(docx(id).get('word/document.xml')!);

describe('the export goldens', () => {
    it('are ten manuscripts, each with a DOCX, an EPUB and a PDF golden', () => {
        expect(IDS).toEqual([
            'cjk-chinese',
            'cjk-japanese',
            'devanagari',
            'emoji-combining',
            'greek-cyrillic',
            'hostile-markup',
            'latin-punctuation-edges',
            'many-sections',
            'rtl-arabic-hebrew',
            'very-long-chapter',
        ]);
        for (const id of IDS) for (const kind of ['docx', 'epub', 'pdf'] as const) expect([id, kind, fs.existsSync(goldenPath(id, kind))]).toEqual([id, kind, true]);
    });

    it.each(IDS)('%s: the DOCX matches its golden', (id) => {
        expect(built.get(id)!.docx).toBe(fs.readFileSync(goldenPath(id, 'docx'), 'utf8'));
    });

    it.each(IDS)('%s: the EPUB matches its golden', (id) => {
        expect(built.get(id)!.epub).toBe(fs.readFileSync(goldenPath(id, 'epub'), 'utf8'));
    });
});

describe('what the goldens hold', () => {
    it('the very long chapter carries a scene past 100,000 characters, whole, into both files', () => {
        const m = fixturePayload(readFixture('very-long-chapter'));
        const long = m.parts[0].chapters[0].scenes[1].blocks.map((b) => b.runs.map((r) => r.text).join('')).join(' ');
        expect(long.length).toBeGreaterThan(100_000);
        const first = m.parts[0].chapters[0].scenes[1].blocks[0].runs[0].text;
        const last = m.parts[0].chapters[0].scenes[1].blocks.at(-1)!.runs.at(-1)!.text;
        for (const whole of [sections('very-long-chapter'), documentXml('very-long-chapter')]) {
            expect(whole).toContain(first);
            expect(whole).toContain(last);
        }
    });

    it('many parts, chapters and scenes: every part and chapter is a document and in the navigation', () => {
        const m = fixturePayload(readFixture('many-sections'));
        const chapters = m.parts.flatMap((p) => p.chapters);
        expect(m.parts).toHaveLength(5);
        expect(chapters).toHaveLength(40);
        expect(m.scenes).toBe(160);
        const files = epub('many-sections');
        expect([...files.keys()].filter((n) => /section-\d+\.xhtml$/.test(n))).toHaveLength(m.parts.length + chapters.length);
        const nav = decode(files.get('OEBPS/toc.xhtml')!);
        expect([...nav.matchAll(/<a href="section-/g)]).toHaveLength(m.parts.length + chapters.length);
        // An untitled chapter keeps its number; the untitled third part its ordinal.
        expect(nav).toContain('Chapter 4');
        expect(nav).toContain('Part 3');
    });

    it('hostile markup: no script, handler, frame, object, SVG, MathML, link or image survives; entities and footnote-like input are text', () => {
        for (const files of [epub('hostile-markup'), docx('hostile-markup')]) {
            const all = textParts(files);
            for (const banned of [/<script/i, /\bon(error|click|load)=/i, /<iframe/i, /<object/i, /<embed/i, /<svg/i, /<math/i, /<img/i, /<style>body/i, /javascript:/i, /evil\.example/i, /<aside/i, /<sup\b/i, /epub:type="footnote"/, /<w:footnoteReference/, /<w:drawing/]) {
                expect([banned.source, banned.test(all)]).toEqual([banned.source, false]);
            }
            // The navigation's own links aside, no link survives from the author's text.
            expect(/<a[\s>]|<w:hyperlink/.test([sections('hostile-markup'), documentXml('hostile-markup')].join(''))).toBe(false);
            // No image of any kind is carried: scenes hold none (owner decision 2026-12-05), and this book has no cover.
            expect([...files.keys()].filter((n) => /\.(png|jpe?g|gif|svg|webp)$/i.test(n) || n.startsWith('word/media/'))).toEqual([]);
        }
        const body = sections('hostile-markup');
        expect(body).toContain('&lt;script&gt;alert(8)&lt;/script&gt;');
        expect(body).toContain('A footnote mark1');
        expect(body).toContain('A Markdown footnote[^1]');
        expect(body).toContain('[^1]: This is not a footnote here.');
        expect(body).toContain('The footnote&apos;s own text.');
        // The forged title was reduced to text before it was stored.
        expect(decode(epub('hostile-markup').get('OEBPS/content.opf')!)).not.toMatch(/<script|<img/);
    });

    it('punctuation edges: every mark kept, noncharacters and controls dropped, an empty-titled scene and an untitled chapter handled', () => {
        const body = sections('latin-punctuation-edges');
        for (const kept of ['“Come in,”', '‘unbearable’', '«Bonsoir»', '„Guten Abend“', '‚Ja‘', '‹Oui›', 'one… two…', '1–2 and 3—4', '10 km', '10 km', 'extra­ordinary', 'ÀÉÎÕÜ', 'ﬁfty']) expect([kept, body.includes(kept)]).toEqual([kept, true]);
        for (const files of [epub('latin-punctuation-edges'), docx('latin-punctuation-edges')]) {
            const all = textParts(files);
            expect(all).not.toMatch(/[\uFFFE\uFFFF\u000B]/);
        }
        expect(decode(epub('latin-punctuation-edges').get('OEBPS/toc.xhtml')!)).toContain('Chapter 2');
    });

    it('right to left: Arabic and Hebrew paragraphs and headings carry dir="rtl"; a paragraph that opens in Latin does not; the DOCX marks them bidirectional', () => {
        const body = sections('rtl-arabic-hebrew');
        expect(body).toMatch(/<p[^>]* dir="rtl">كانت الشمس/);
        expect(body).toMatch(/<p[^>]* dir="rtl">הגשר הישן/);
        expect(body).toMatch(/<h2 dir="rtl">الفصل الأول/);
        expect(body).toMatch(/<h1 dir="rtl">חלק שני/);
        expect(body).toMatch(/<p(?! dir)[^>]*>The harbour master/);
        expect(body).toMatch(/<p[^>]* dir="rtl">في عام 2024/);
        const xml = documentXml('rtl-arabic-hebrew');
        const arabic = xml.slice(xml.lastIndexOf('<w:p>', xml.indexOf('كانت الشمس')), xml.indexOf('كانت الشمس'));
        expect(arabic).toContain('<w:bidi/>');
        expect(arabic).toContain('<w:rtl/>');
        const latin = xml.slice(xml.lastIndexOf('<w:p>', xml.indexOf('The harbour master')), xml.indexOf('The harbour master'));
        expect(latin).not.toContain('<w:bidi/>');
    });

    it('fallback fonts: embedded only when the book needs them, cut to the characters it uses, and named in the stylesheet', () => {
        expect(built.get('many-sections')!.fonts).toEqual({ fallbacks: [], uncovered: 0 });
        expect([...epub('many-sections').keys()].filter((n) => n.includes('fallback-'))).toEqual([]);
        const expected: Record<string, string[]> = {
            'greek-cyrillic': ['NOTO_SERIF'],
            'cjk-chinese': ['NOTO_SERIF_SC'],
            'cjk-japanese': ['NOTO_SERIF', 'NOTO_SERIF_JP'],
            'rtl-arabic-hebrew': ['NOTO_NASKH_ARABIC', 'NOTO_SERIF_HEBREW'],
            devanagari: ['NOTO_SERIF_DEVANAGARI'],
        };
        for (const [id, fallbacks] of Object.entries(expected)) expect([id, built.get(id)!.fonts.fallbacks]).toEqual([id, fallbacks]);
        // The Chinese face holds the book's Han characters and nothing like the whole font.
        const files = epub('cjk-chinese');
        const face = files.get('OEBPS/fonts/fallback-noto-serif-sc-400-normal.woff2')!;
        const parsed = fontkit.create(Buffer.from(face));
        if (!('characterSet' in parsed)) throw new Error('a collection');
        const book = [...files.entries()].filter(([n]) => n.endsWith('.xhtml')).map(([, b]) => readableXml(decode(b))).join('');
        expect(parsed.characterSet.length).toBeLessThan(300);
        for (const cp of parsed.characterSet) if (cp > 0x2000 && cp !== 0xffff) expect([cp.toString(16), book.includes(String.fromCodePoint(cp))]).toEqual([cp.toString(16), true]);
        expect(decode(files.get('OEBPS/style.css')!)).toMatch(/font-family: ?"EB Garamond", "Noto Serif SC", serif/);
        expect(decode(files.get('OEBPS/content.opf')!)).toContain('fonts/fallback-noto-serif-sc-700-normal.woff2');
    });

    it('characters no bundled font draws are counted, never dropped: the emoji stay in the text', () => {
        expect(built.get('emoji-combining')!.fonts.uncovered).toBeGreaterThan(0);
        const body = sections('emoji-combining');
        for (const emoji of ['👋', '👍🏽', '👨‍👩‍👧‍👦', '🇻🇳', '1️⃣']) expect([emoji, body.includes(emoji)]).toEqual([emoji, true]);
        // A base letter and its marks stay together, in one font.
        expect(body).toContain('Café');
        expect(body).toContain('á̀̂̃̄̆̇̈');
        expect(documentXml('emoji-combining')).toContain('👨‍👩‍👧‍👦');
        // The rare ideograph outside the bundled Chinese subset is the Chinese book's one uncovered character.
        expect(built.get('cjk-chinese')!.fonts.uncovered).toBe(1);
        expect(sections('cjk-chinese')).toContain('𠀀');
    });

    it('the DOCX names its manuscript font and embeds none, and carries every script as text', () => {
        for (const id of IDS) {
            const files = docx(id);
            expect([id, [...files.keys()].filter((n) => /fonts?\//i.test(n) || /\.(ttf|otf|woff2?|odttf)$/i.test(n))]).toEqual([id, []]);
        }
        expect(decode(docx('greek-cyrillic').get('word/styles.xml')!)).toContain('Garamond');
        for (const [id, sample] of [
            ['greek-cyrillic', 'Ἐν ἀρχῇ ἦν ὁ λόγος'],
            ['cjk-chinese', '清晨的雾从山谷里慢慢升起'],
            ['cjk-japanese', '潮の音が聞こえた'],
            ['devanagari', 'क्षत्रिय, ज्ञान, श्रद्धा'],
            ['rtl-arabic-hebrew', 'בְּרֵאשִׁית בָּרָא'],
        ] as const)
            expect([id, documentXml(id).includes(sample)]).toEqual([id, true]);
    });
});
