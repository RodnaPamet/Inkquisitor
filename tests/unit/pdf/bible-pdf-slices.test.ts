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
import { BIBLE_PDF_YIELD_CHARS, BiblePdfTooLarge, renderBiblePdf } from '@/lib/bible/bible-pdf';
import { createPdfDocument } from '@/lib/pdf/pdfKitFactory';
import { sampleBundle } from '../../helpers/bible-bundle-fixture';

type Limits = typeof import('@/lib/bible/transfer-limits');
const limits = jest.requireMock<Limits>('@/lib/bible/transfer-limits');
const opened = createPdfDocument as jest.MockedFunction<typeof createPdfDocument>;

const META = { workspaceName: 'Desk', generatedAt: '2026-12-22T10:00:00.000Z' };

// The verdicts are counts and bytes; the timeout only has to outlast a loaded machine laying a PDF out.
jest.setTimeout(120_000);

/** A bible of `count` CHARACTER entries with a summary of `chars` characters each (plain words, no run to break). */
function largeBundle(count: number, chars: number) {
    const base = sampleBundle();
    const template = base.elements.find((e) => e.kind === 'CHARACTER')!;
    const summary = 'word '.repeat(Math.ceil(chars / 5)).slice(0, chars);
    const elements = Array.from({ length: count }, (_, i) => ({ ...template, name: `Person ${i}`, slug: `person-${i}`, summary, fields: new Map(), relations: [] }));
    return { ...base, elements };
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
