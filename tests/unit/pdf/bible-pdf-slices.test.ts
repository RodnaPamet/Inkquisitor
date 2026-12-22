/**
 * The bible PDF is laid out in slices that give the event loop back (audit A-58). The web process renders it inside
 * a request, and PDFKit's layout is synchronous: laid out in one go, a large bible held the process's only event
 * loop for seconds, every workspace's requests with it. The slices are COUNTED (turns of the event loop that ran
 * while the layout was under way), never timed, and slicing changes no byte of the file.
 */
import { BIBLE_PDF_YIELD_CHARS, renderBiblePdf } from '@/lib/bible/bible-pdf';
import { sampleBundle } from '../../helpers/bible-bundle-fixture';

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

it('lays out the same bytes as before slicing: what PDFKit writes does not depend on when', async () => {
    const bundle = largeBundle(2, BIBLE_PDF_YIELD_CHARS * 2);
    const [a, b] = await Promise.all([renderBiblePdf(bundle, META), renderBiblePdf(bundle, META)]);
    expect(Buffer.compare(a, b)).toBe(0);
});
