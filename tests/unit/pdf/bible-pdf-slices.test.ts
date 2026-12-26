/**
 * The bible PDF is laid out in slices that give the event loop back (audit A-58). The web process renders it inside
 * a request, and PDFKit's layout is synchronous: laid out in one go, a large bible held the process's only event
 * loop for seconds, every workspace's requests with it. The slices are COUNTED (turns of the event loop that ran
 * while the layout was under way), never timed, and slicing changes no byte of the file.
 */
// The bound on what a render lays out, lowered by a test: the renderer reads it at call time.
jest.mock('@/lib/bible/transfer-limits', () => ({ ...jest.requireActual('@/lib/bible/transfer-limits') }));
// The document, counted: a bible refused before its layout never opens one.
jest.mock('@/lib/pdf/pdfKitFactory', () => {
    const actual = jest.requireActual('@/lib/pdf/pdfKitFactory');
    return { ...actual, createPdfDocument: jest.fn(actual.createPdfDocument) };
});

import { createHash } from 'node:crypto';
import { BIBLE_PDF_LINE_HEIGHT_EM, BIBLE_PDF_PAGE_TEXT_HEIGHT, BIBLE_PDF_YIELD_CHARS, BIBLE_PDF_YIELD_PAGES, BiblePdfTooLarge, laidOutAtLeast, renderBiblePdf } from '@/lib/bible/bible-pdf';
import { relationLinesBySlug, sortElements, type BibleBundle } from '@/lib/bible/bundle-format';
import { PDF_FONT } from '@/lib/pdf/fonts';
import { createPdfDocument } from '@/lib/pdf/pdfKitFactory';
import { sampleBundle } from '../../helpers/bible-bundle-fixture';

type Limits = typeof import('@/lib/bible/transfer-limits');
const limits = jest.requireMock<Limits>('@/lib/bible/transfer-limits');
const opened = createPdfDocument as jest.MockedFunction<typeof createPdfDocument>;

const META = { workspaceName: 'Desk', generatedAt: '2026-12-22T10:00:00.000Z' };

// The verdicts are counts and bytes; the timeout only has to outlast a loaded machine laying a PDF out.
jest.setTimeout(120_000);

/** A bible of `count` CHARACTER entries with a summary of `chars` characters each (plain words, no run to break). */
function largeBundle(count: number, chars: number, summary = 'word '.repeat(Math.ceil(chars / 5)).slice(0, chars)) {
    const base = sampleBundle();
    const template = base.elements.find((e) => e.kind === 'CHARACTER')!;
    const elements = Array.from({ length: count }, (_, i) => ({ ...template, name: `Person ${i}`, slug: `person-${i}`, summary, fields: new Map(), relations: [] }));
    return { ...base, elements };
}

/** A bible of `count` CHARACTER entries whose summaries are `lines` lines of one character each: few characters, many lines. */
function shortLinesBundle(count: number, lines: number) {
    return largeBundle(count, 0, 'a\n'.repeat(lines).trimEnd());
}

/** The pages a PDFKit file holds (each page object's dictionary, as PDFKit writes it). */
function pagesOf(pdf: Buffer): number {
    return pdf.toString('latin1').match(/\/Type \/Page\n/g)?.length ?? 0;
}

/** The pages the precheck counts for `bundle` before anything is laid out (no bound to stop it short). */
function pagesAtLeastOf(bundle: BibleBundle): number {
    const elements = sortElements(bundle.elements);
    return laidOutAtLeast(elements, relationLinesBySlug(elements), { chars: Number.POSITIVE_INFINITY, pages: Number.POSITIVE_INFINITY }).pages;
}

/** Run `work`, counting the event loop's turns that ran before it settled. */
async function turnsDuring<T>(work: () => Promise<T>): Promise<{ result: T; turns: number }> {
    let turns = 0;
    let running = true;
    const tick = () => {
        if (!running) return;
        turns++;
        setImmediate(tick);
    };
    setImmediate(tick);
    const result = await work();
    running = false;
    return { result, turns };
}

it('gives the event loop a turn for every slice of characters it lays out', async () => {
    const count = 12;
    const chars = BIBLE_PDF_YIELD_CHARS;
    const { turns } = await turnsDuring(() => renderBiblePdf(largeBundle(count, chars), META));
    // A summary of a slice's characters ends a slice: one turn at least per element. Laid out in one go, none ran.
    expect(turns).toBeGreaterThanOrEqual(count);
});

it('is deterministic across concurrent renders: two interleaved renders of one bible write the same bytes', async () => {
    const bundle = largeBundle(2, BIBLE_PDF_YIELD_CHARS * 2);
    const [a, b] = await Promise.all([renderBiblePdf(bundle, META), renderBiblePdf(bundle, META)]);
    expect(Buffer.compare(a, b)).toBe(0);
});

/**
 * The bytes the renderer wrote BEFORE it was sliced (audit A-58) or bounded (its second round), pinned: the digests
 * were taken from the renderer at commit 3a251bef (synchronous, unbounded) over these two bibles, so slicing and the
 * bound are held to change no byte of a PDF within it. A change to the PDF's layout, fonts or PDFKit moves them, and
 * is then a change to re-pin on purpose.
 */
it('lays out the same bytes as the renderer before slicing and bounding', async () => {
    const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    const base = sampleBundle();
    const mara = base.elements.find((e) => e.slug === 'mara-vell')!;
    const large = {
        ...base,
        elements: [
            ...base.elements,
            ...Array.from({ length: 3 }, (_, i) => ({ ...mara, name: `Person ${i}`, slug: `person-${i}`, summary: 'word '.repeat(8_000).slice(0, 40_000), relations: [{ type: 'sibling_of', to: 'mara-vell', note: 'Twins.' }] })),
        ],
    };
    expect(sha(await renderBiblePdf(base, META))).toBe('ce5ae1ef65e797da54672c8e9df612f0fc76d3066841dab1d092f914c176e7b5');
    expect(sha(await renderBiblePdf(large, META))).toBe('bd9b119a91113807cb206e9335cbcf97c13264dc276b21c43b7b3c0610f0c9b2');
});

describe('a bounded number of characters laid out (audit A-58, second round)', () => {
    const real = limits.BIBLE_PDF_MAX_LAID_OUT_CHARS;
    afterEach(() => Object.assign(limits, { BIBLE_PDF_MAX_LAID_OUT_CHARS: real }));
    beforeEach(() => opened.mockClear());

    async function refusal(work: Promise<unknown>): Promise<unknown> {
        try {
            await work;
            return 'rendered';
        } catch (err) {
            return err;
        }
    }

    it('refuses before opening a document a bible whose relation lines alone pass the bound (the other end’s name, stored once)', async () => {
        // 40 elements with long names, each related to every other: few stored bytes, many printed ones.
        const base = sampleBundle();
        const theme = base.elements.find((e) => e.kind === 'CHARACTER')!;
        const name = (i: number) => `Person ${i} ${'x'.repeat(150)}`;
        const elements = Array.from({ length: 40 }, (_, i) => ({
            ...theme,
            name: name(i),
            slug: `person-${i}`,
            summary: null,
            fields: new Map(),
            relations: Array.from({ length: 40 }, (_, j) => j).filter((j) => j > i).map((j) => ({ type: 'related_to', to: `person-${j}`, note: null })),
        }));
        Object.assign(limits, { BIBLE_PDF_MAX_LAID_OUT_CHARS: 100_000 });
        const err = await refusal(renderBiblePdf({ ...base, elements }, META));
        expect(err).toBeInstanceOf(BiblePdfTooLarge);
        expect((err as BiblePdfTooLarge).max).toBe(100_000);
        expect(opened).not.toHaveBeenCalled();
    });

    it('refuses at the character that passes the bound when its fields take it there, and renders a bible within it', async () => {
        const base = sampleBundle();
        const mara = base.elements.find((e) => e.slug === 'mara-vell')!;
        const voice = `<p>${'word '.repeat(4_000)}</p>`;
        const wordy = { ...base, elements: base.elements.map((e) => (e === mara ? { ...e, fields: new Map([['speaking_voice', voice]]) } : e)) };
        Object.assign(limits, { BIBLE_PDF_MAX_LAID_OUT_CHARS: 10_000 });
        const err = await refusal(renderBiblePdf(wordy, META));
        expect(err).toBeInstanceOf(BiblePdfTooLarge);
        // The fields are not counted before the layout: the document was opened, and dropped unfinished.
        expect(opened).toHaveBeenCalledTimes(1);
        Object.assign(limits, { BIBLE_PDF_MAX_LAID_OUT_CHARS: 30_000 });
        expect(await refusal(renderBiblePdf(wordy, META))).toBe('rendered');
    });
});

describe('a bounded number of pages held (audit A-58, third round): the heap follows pages, not characters', () => {
    const real = { chars: limits.BIBLE_PDF_MAX_LAID_OUT_CHARS, pages: limits.BIBLE_PDF_MAX_PAGES };
    afterEach(() => Object.assign(limits, { BIBLE_PDF_MAX_LAID_OUT_CHARS: real.chars, BIBLE_PDF_MAX_PAGES: real.pages }));
    beforeEach(() => opened.mockClear());

    async function refusal(work: Promise<unknown>): Promise<unknown> {
        try {
            await work;
            return 'rendered';
        } catch (err) {
            return err;
        }
    }

    it('refuses, before opening a document, a bible of few characters on many short lines', async () => {
        // 40 summaries of 2,495 one-character lines: about 200,000 characters, a twentieth of the character bound,
        // and some 2,200 pages, which PDFKit would hold until the end (about 100 KB of heap each).
        const bundle = shortLinesBundle(40, 2_495);
        const chars = bundle.elements.reduce((n, e) => n + (e.summary?.length ?? 0), 0);
        expect(chars).toBeLessThan(limits.BIBLE_PDF_MAX_LAID_OUT_CHARS / 10);
        const err = await refusal(renderBiblePdf(bundle, META));
        expect(err).toBeInstanceOf(BiblePdfTooLarge);
        expect(err).toMatchObject({ what: 'pages', max: limits.BIBLE_PDF_MAX_PAGES });
        expect(opened).not.toHaveBeenCalled();
    });

    it('refuses at the page that passes the bound when the layout takes it there, and renders a bible within it', async () => {
        // 2,800 short lines: the precheck counts each at its height alone, the layout spaces them two points apart, so
        // the pages they make are more than the precheck's and a bound between the two is passed in the layout.
        const bundle = shortLinesBundle(2, 1_400);
        const pages = pagesOf(await renderBiblePdf(bundle, META));
        const atLeast = pagesAtLeastOf(bundle);
        expect(atLeast).toBeLessThan(pages - 1);
        opened.mockClear();
        Object.assign(limits, { BIBLE_PDF_MAX_PAGES: pages - 1 });
        const err = await refusal(renderBiblePdf(bundle, META));
        expect(err).toBeInstanceOf(BiblePdfTooLarge);
        expect(err).toMatchObject({ what: 'pages', max: pages - 1 });
        expect(opened).toHaveBeenCalledTimes(1);
        Object.assign(limits, { BIBLE_PDF_MAX_PAGES: pages });
        expect(await refusal(renderBiblePdf(bundle, META))).toBe('rendered');
    });

    it('refuses before opening a document a bible of many short entries: every line counted at its own size, each kind on pages of its own', async () => {
        // 1,400 entries holding a name and nothing else: some 110 pages, which counted as 68 lines a page at the
        // smallest size (two lines an entry) were 42, so the precheck let them through to a layout it would refuse.
        const bundle = largeBundle(1_400, 0, '');
        for (const e of bundle.elements) Object.assign(e, { summary: null });
        const atLeast = pagesAtLeastOf(bundle);
        expect(atLeast).toBeGreaterThan(Math.ceil((2 * bundle.elements.length) / 68));
        Object.assign(limits, { BIBLE_PDF_MAX_PAGES: atLeast - 1 });
        const err = await refusal(renderBiblePdf(bundle, META));
        expect(err).toMatchObject({ what: 'pages', max: atLeast - 1 });
        expect(opened).not.toHaveBeenCalled();
        // And the pages counted are pages the render makes: it is laid out within them, never refused.
        Object.assign(limits, { BIBLE_PDF_MAX_PAGES: atLeast });
        expect(await refusal(renderBiblePdf(bundle, META))).toMatchObject({ what: 'pages', max: atLeast });
        expect(opened).toHaveBeenCalledTimes(1);
    });

    it('never counts more pages before the layout than the layout makes, whatever the lines are made of', async () => {
        const base = sampleBundle();
        const kinds: Array<BibleBundle['elements'][number]['kind']> = ['CHARACTER', 'SETTING', 'THEME', 'FACTION', 'CUSTOM'];
        const mixed = (count: number, summary: (i: number) => string | null) => ({
            ...base,
            elements: Array.from({ length: count }, (_, i) => ({
                ...base.elements[0],
                kind: kinds[i % kinds.length],
                customLabel: kinds[i % kinds.length] === 'CUSTOM' ? 'Thing' : null,
                name: `Entry ${i}${i % 7 === 0 ? ' with a name long enough to wrap onto a second line of the page, and then some more words to be sure' : ''}`,
                slug: `entry-${i}`,
                summary: summary(i),
                fields: new Map(),
                relations: i % 3 === 0 && i + 1 < count ? [{ type: 'related_to', to: `entry-${i + 1}`, note: i % 2 === 0 ? 'Old\nfriends.' : null, fields: new Map() }] : [],
            })),
        });
        const shapes = [
            shortLinesBundle(3, 400),
            largeBundle(3, 0, 'a\n\n'.repeat(300).trimEnd()),
            largeBundle(2, 0, 'a\n'.repeat(500)),
            largeBundle(2, 0, '\n'.repeat(300) + 'a'),
            largeBundle(4, 9_000),
            largeBundle(300, 0, ''),
            mixed(400, (i) => (i % 4 === 0 ? null : i % 4 === 1 ? 'One line.' : i % 4 === 2 ? 'a\n'.repeat(30).trimEnd() : 'word '.repeat(200))),
            mixed(120, (i) => 'x\n'.repeat(i % 50) + 'end'),
            { ...base, elements: [...base.elements, ...shortLinesBundle(2, 300).elements] },
        ];
        for (const bundle of shapes) {
            const pages = pagesOf(await renderBiblePdf(bundle, META));
            const atLeast = pagesAtLeastOf(bundle);
            expect(atLeast).toBeLessThanOrEqual(pages);
        }
    });

    it('never refuses a bible its bound holds: rendered at exactly its own pages, refused one page under them', async () => {
        const base = sampleBundle();
        const shapes = [
            shortLinesBundle(3, 400),
            largeBundle(3, 0, 'a\n\n'.repeat(300).trimEnd()),
            largeBundle(4, 9_000),
            { ...base, elements: [...base.elements, ...shortLinesBundle(2, 300).elements] },
        ];
        for (const bundle of shapes) {
            const pages = pagesOf(await renderBiblePdf(bundle, META));
            expect(pages).toBeGreaterThan(5);
            Object.assign(limits, { BIBLE_PDF_MAX_PAGES: pages });
            expect(await refusal(renderBiblePdf(bundle, META))).toBe('rendered');
            Object.assign(limits, { BIBLE_PDF_MAX_PAGES: pages - 1 });
            expect(await refusal(renderBiblePdf(bundle, META))).toMatchObject({ what: 'pages', max: pages - 1 });
            Object.assign(limits, { BIBLE_PDF_MAX_PAGES: real.pages });
        }
    });

    it('counts a line at no more than its height in the font and a page at no less than its text’s height, so the precheck never counts too many pages', () => {
        const doc = createPdfDocument({ workspaceName: 'Desk', reportTitle: 'T', reportSubtitle: 'S', generatedAt: META.generatedAt });
        for (const font of [PDF_FONT.regular, PDF_FONT.bold]) {
            for (const size of [8, 9, 10, 14, 18]) {
                doc.font(font).fontSize(size);
                expect(doc.currentLineHeight(true)).toBeGreaterThanOrEqual(size * BIBLE_PDF_LINE_HEIGHT_EM);
            }
        }
        expect(doc.page.maxY() - doc.page.margins.top).toBeLessThanOrEqual(BIBLE_PDF_PAGE_TEXT_HEIGHT);
    });

    it('gives the event loop a turn for every slice of pages, however few characters they hold', async () => {
        // Ten summaries of 2,495 one-character lines: about 54 pages each and 50,000 characters in all, so slices of
        // characters alone would give the event loop two turns.
        const count = 10;
        const bundle = shortLinesBundle(count, 2_495);
        expect(bundle.elements.reduce((n, e) => n + (e.summary?.length ?? 0), 0) / BIBLE_PDF_YIELD_CHARS).toBeLessThan(3);
        const { result, turns } = await turnsDuring(() => renderBiblePdf(bundle, META));
        expect(pagesOf(result) / BIBLE_PDF_YIELD_PAGES).toBeGreaterThan(count);
        expect(turns).toBeGreaterThanOrEqual(count);
    });
});
