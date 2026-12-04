/**
 * The manuscript DOCX in standard manuscript format (Phase 6.2, D39): our own template on the docx library — a title
 * page (byline and approximate words top left/right, title and byline centred), a running header (SURNAME / TITLE /
 * page), double spacing, 12 pt in the chosen font NAMED in the file and NOT embedded, a centred `#` between scenes,
 * each chapter on a new page — and the same bytes every time for one payload.
 */
import { manuscriptDocxSmf, headerTitle, SCENE_BREAK } from '@/lib/export/manuscript-docx';
import { readZip } from '@/lib/archive/zip';
import { makePayload, para, run } from '../../helpers/export-payload';

const AT = new Date('2026-12-01T10:00:00.000Z');
const LIMITS = { maxEntries: 200, maxEntryBytes: 64 * 1024 * 1024, maxTotalBytes: 128 * 1024 * 1024, maxRatio: 10_000 };

async function unpack(bytes: Uint8Array): Promise<Map<string, string>> {
    const files = readZip(bytes, LIMITS);
    return new Map([...files].map(([k, v]) => [k, new TextDecoder().decode(v)]));
}

/** The visible text of a document part, paragraph by paragraph. */
function paragraphs(xml: string): string[] {
    return [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((m) => [...m[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((t) => t[1]).join(''));
}

describe('manuscriptDocxSmf', () => {
    it('names the chosen font at 12 pt, double spaced, and embeds no font', async () => {
        for (const [font, name] of [
            ['TIMES_NEW_ROMAN', 'Times New Roman'],
            ['COURIER_NEW', 'Courier New'],
            ['GARAMOND', 'Garamond'],
        ] as const) {
            const files = await unpack(await manuscriptDocxSmf(makePayload(), { font, at: AT }));
            const styles = files.get('word/styles.xml')!;
            expect(styles).toContain(`w:ascii="${name}"`);
            expect(styles).toMatch(/<w:sz w:val="24"\/>/);
            expect(styles).toMatch(/<w:spacing w:line="480"/);
            expect([...files.keys()].some((k) => /^(?:word\/fonts\/.*|.*\.(?:odttf|ttf|otf|woff2?))$/i.test(k))).toBe(false);
            expect(files.get('word/settings.xml') ?? '').not.toMatch(/embedTrueTypeFonts/);
        }
    });

    it('opens with a title page and runs the header SURNAME / TITLE / page over the text', async () => {
        const files = await unpack(await manuscriptDocxSmf(makePayload({ title: 'The Keeper of the Northern Tides', byline: 'Ada King Lovelace' }), { font: 'TIMES_NEW_ROMAN', at: AT }));
        const doc = paragraphs(files.get('word/document.xml')!);
        expect(doc[0]).toBe('Ada King Lovelaceabout 100 words');
        expect(doc).toContain('The Keeper of the Northern Tides');
        expect(doc).toContain('by Ada King Lovelace');
        const header = [...files.entries()].filter(([k]) => /^word\/header\d*\.xml$/.test(k)).map(([, v]) => v).join('');
        expect(paragraphs(header).join('')).toBe('Lovelace / THE KEEPER OF THE / ');
        expect(header).toMatch(/PAGE/);
        expect(headerTitle('a  b c d e')).toBe('A B C D');
    });

    it('puts a centred # between scenes (never before the first or after the last), chapters on new pages, END at the close', async () => {
        const files = await unpack(await manuscriptDocxSmf(makePayload(), { font: 'TIMES_NEW_ROMAN', at: AT }));
        const xml = files.get('word/document.xml')!;
        const text = paragraphs(xml).filter((p) => p !== '');
        const from = text.indexOf('The Lighthouse');
        expect(text.slice(from)).toEqual([
            'The Lighthouse',
            'The lamp had not been lit for nine years.',
            SCENE_BREAK,
            'Morning came grey off the water.',
            'Chapter 2',
            'She climbed the stair.',
            'Keep the light.',
            'END',
        ]);
        expect((xml.match(/<w:pageBreakBefore\/>/g) ?? []).length).toBe(1);
        // The italic run keeps its italic.
        expect(xml).toMatch(/<w:i\/>[\s\S]{0,200}?<w:t(?: [^>]*)?>nine<\/w:t>/);
    });

    it('is the same bytes for one payload and options (a rebuild is the same file)', async () => {
        const a = await manuscriptDocxSmf(makePayload(), { font: 'GARAMOND', at: AT });
        const b = await manuscriptDocxSmf(makePayload(), { font: 'GARAMOND', at: AT });
        expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
        const core = (await unpack(a)).get('docProps/core.xml')!;
        expect(core).toContain('2026-12-01T10:00:00Z');
    });

    it('carries markup and control characters in the author’s text as text, never as XML', async () => {
        const payload = makePayload({
            title: 'A <w:t>Title</w:t> & "more"',
            parts: [{ title: null, chapters: [{ title: '</w:t><w:p>', scenes: [[para(run('x\u0001y <script>alert(1)</script> & z'))]] }] }],
        });
        const files = await unpack(await manuscriptDocxSmf(payload, { font: 'TIMES_NEW_ROMAN', at: AT }));
        const xml = files.get('word/document.xml')!;
        expect(xml).not.toContain('<script>');
        expect(xml).not.toContain('\u0001');
        const text = paragraphs(xml);
        expect(text).toContain('xy <script>alert(1)</script> & z'.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
        expect(text).toContain('&lt;/w:t&gt;&lt;w:p&gt;');
    });
});
