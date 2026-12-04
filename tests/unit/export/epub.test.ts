/**
 * The EPUB 3 (Phase 6.2, D39): `mimetype` first and stored, an EPUB 3 package with our own metadata (the recorded
 * time, the version's identifier), the chosen book font embedded (all eight faces), a cover image when there is one
 * and a typeset title page either way, the author's text escaped, nothing fetched, and the same bytes on a rebuild.
 */
import { manuscriptEpub } from '@/lib/export/epub';
import { readZip } from '@/lib/archive/zip';
import { makePayload, para, run } from '../../helpers/export-payload';

const AT = new Date('2026-12-01T10:00:00.000Z');
const ID = 'urn:uuid:7b0a1f3e-1d2c-4e5f-8a9b-0c1d2e3f4a5b';
const LIMITS = { maxEntries: 500, maxEntryBytes: 64 * 1024 * 1024, maxTotalBytes: 128 * 1024 * 1024, maxRatio: 10_000 };
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cf00000301010018dd8db00000000049454e44ae426082', 'hex');

const realFetch = global.fetch;
beforeAll(() => {
    global.fetch = (async (input: unknown) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.startsWith('file:')) return realFetch(url);
        throw new Error(`an EPUB build fetched ${url}`);
    }) as typeof fetch;
});
afterAll(() => {
    global.fetch = realFetch;
});

const text = (files: Map<string, Uint8Array>, name: string) => new TextDecoder().decode(files.get(name)!);

describe('manuscriptEpub', () => {
    it('is an OCF container with an EPUB 3 package, the recorded time and identifier, and the font embedded', async () => {
        const bytes = await manuscriptEpub(makePayload(), { font: 'LIBRE_BASKERVILLE', at: AT, identifier: ID, cover: null });
        // mimetype is the first entry, stored (method 0), and holds exactly the media type.
        expect(Buffer.from(bytes.subarray(0, 4)).toString('latin1')).toBe('PK\u0003\u0004');
        expect(Buffer.from(bytes).readUInt16LE(8)).toBe(0);
        expect(Buffer.from(bytes.subarray(30, 38)).toString('latin1')).toBe('mimetype');
        const files = readZip(bytes, LIMITS);
        expect(text(files, 'mimetype')).toBe('application/epub+zip');
        const opfPath = /full-path="([^"]+)"/.exec(text(files, 'META-INF/container.xml'))![1];
        const opf = text(files, opfPath);
        expect(opf).toMatch(/<package [^>]*version="3\.0"/);
        expect(opf).toContain(`<dc:identifier id="BookId">${ID}</dc:identifier>`);
        expect(opf).toContain('<meta property="dcterms:modified">2026-12-01T10:00:00Z</meta>');
        expect(opf).toContain('<dc:creator id="creator">Ada Lovelace</dc:creator>');
        const fonts = [...files.keys()].filter((k) => /\/fonts\/libre-baskerville-.*\.woff2$/.test(k));
        expect(fonts).toHaveLength(8);
        expect(opf).not.toContain('cover-image');
        const xhtml = [...files.entries()].filter(([k]) => k.endsWith('.xhtml')).map(([, v]) => new TextDecoder().decode(v)).join('\n');
        // No cover: the book still opens on a typeset title page.
        expect(xhtml).toContain('The Keeper of Tides');
        expect(xhtml).toContain('The lamp had not been lit for');
        expect(xhtml).not.toMatch(/<img\b/);
    });

    it('numbers the NCX table of contents from 1, in spine order, with the title page left out (EPUBCheck RSC-005)', async () => {
        const files = readZip(await manuscriptEpub(makePayload(), { font: 'EB_GARAMOND', at: AT, identifier: ID, cover: null }), LIMITS);
        const ncx = text(files, [...files.keys()].find((k) => k.endsWith('toc.ncx'))!);
        const orders = [...ncx.matchAll(/playOrder="(\d+)"/g)].map((m) => Number(m[1]));
        expect(orders.length).toBeGreaterThan(0);
        expect(orders).toEqual(orders.map((_, i) => i + 1));
        expect(ncx).not.toContain('title.xhtml');
        const srcs = [...ncx.matchAll(/<content src="([^"]+)"/g)].map((m) => m[1]);
        expect([...srcs].sort()).toEqual(srcs);
    });

    it('carries a cover as the package’s cover-image', async () => {
        const files = readZip(await manuscriptEpub(makePayload(), { font: 'EB_GARAMOND', at: AT, identifier: ID, cover: { bytes: PNG, mediaType: 'image/png' } }), LIMITS);
        const opfPath = /full-path="([^"]+)"/.exec(text(files, 'META-INF/container.xml'))![1];
        expect(text(files, opfPath)).toMatch(/href="cover\.png" media-type="image\/png" properties="cover-image"/);
        const cover = [...files.keys()].find((k) => k.endsWith('cover.png'))!;
        expect(Buffer.from(files.get(cover)!).equals(PNG)).toBe(true);
    });

    it('escapes the author’s text and is the same bytes on a rebuild', async () => {
        const payload = makePayload({
            title: 'A & B <i>',
            byline: '"Q" <x>',
            parts: [{ title: null, chapters: [{ title: '<script>t()</script>', scenes: [[para(run('<img src=x onerror=a()> & done'))]] }] }],
        });
        const a = await manuscriptEpub(payload, { font: 'EB_GARAMOND', at: AT, identifier: ID, cover: null });
        const b = await manuscriptEpub(payload, { font: 'EB_GARAMOND', at: AT, identifier: ID, cover: null });
        expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
        const files = readZip(a, LIMITS);
        const all = [...files.entries()].filter(([k]) => /\.(xhtml|opf|ncx)$/.test(k)).map(([, v]) => new TextDecoder().decode(v)).join('\n');
        expect(all).not.toContain('<script>');
        expect(all).not.toMatch(/<img\b/);
        expect(all).not.toContain('<x>');
        expect(all).toContain('&lt;img src=x onerror=a()&gt; &amp; done');
    });
    it('carries no character XML cannot hold, in the package, the tables of contents or a chapter (titles included)', async () => {
        // The sanitiser strips C0 controls, not U+FFFE / U+FFFF or a lone surrogate: a title may hold them.
        const bad = 'x\uFFFE\uFFFF\uD800\u0001y';
        const payload = makePayload({ title: `Book ${bad}`, byline: `By ${bad}`, parts: [{ title: `Part ${bad}`, chapters: [{ title: `Chapter ${bad}`, scenes: [[para(`Text ${bad}`)]] }] }] });
        const files = readZip(await manuscriptEpub(payload, { font: 'EB_GARAMOND', at: AT, identifier: ID, cover: null }), LIMITS);
        const xml = [...files.entries()].filter(([k]) => /\.(xhtml|opf|ncx)$/.test(k));
        expect(xml.length).toBeGreaterThan(3);
        for (const [name, bytes] of xml) {
            const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
            expect([name, /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/.test(text)]).toEqual([name, false]);
            expect([name, text.includes('Chapter xy') || !name.endsWith('.ncx')]).toEqual([name, true]);
        }
    });
});
