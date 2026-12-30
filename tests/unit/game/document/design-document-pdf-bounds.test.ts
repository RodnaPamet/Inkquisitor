/**
 * THE DESIGN DOCUMENT'S PDF IS BOUNDED AS THE BIBLE'S IS (12.9; audit A-58, kept for a game): by the same two figures, the
 * characters laid out and the pages held, and refused with the bible's own `BiblePdfTooLarge`, which the exporter answers
 * `BIBLE_TOO_LARGE`. The bounds are lowered here, as `tests/unit/pdf/bible-pdf-slices.test.ts` lowers them, so the test
 * lays out a few pages and not a thousand.
 */
jest.mock('@/lib/bible/transfer-limits', () => ({ ...jest.requireActual('@/lib/bible/transfer-limits') }));

import { BiblePdfTooLarge } from '@/lib/bible/bible-pdf';
import { buildDesignDocument } from '@/lib/game/document/model';
import { designDocumentPdf } from '@/lib/game/document/pdf';
import type { GameSnapshot } from '@/lib/game/snapshot';
import { entry, EXAMPLE_GAME } from '../../../helpers/game-spec';
import { pdfText } from '../../../helpers/pdf-text';

type Limits = typeof import('@/lib/bible/transfer-limits');
const limits = jest.requireMock<Limits>('@/lib/bible/transfer-limits');
const real = { chars: limits.BIBLE_PDF_MAX_LAID_OUT_CHARS, pages: limits.BIBLE_PDF_MAX_PAGES };
afterEach(() => Object.assign(limits, { BIBLE_PDF_MAX_LAID_OUT_CHARS: real.chars, BIBLE_PDF_MAX_PAGES: real.pages }));

const META = { generatedAt: '2026-12-30' };

async function outcome(work: Promise<unknown>): Promise<unknown> {
    try {
        await work;
        return 'rendered';
    } catch (err) {
        return err;
    }
}

/** A game of `count` levels, each with a goal of `words` short words: many lines, so many pages. */
function tallGame(count: number, words: number): GameSnapshot {
    const goal = Array.from({ length: words }, (_, i) => `word${i}`).join(' ');
    return {
        ...EXAMPLE_GAME,
        entries: Array.from({ length: count }, (_, i) => entry({ id: `cklevl00000000000000${String(1000 + i)}`, kind: 'LEVEL', name: `Level ${i}`, fields: { goal } })),
        links: [],
    };
}

function pagesOf(pdf: Uint8Array): number {
    return (Buffer.from(pdf).toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length;
}

it('is refused at the page that passes the bound, by the bible PDF\'s own refusal, and made within it', async () => {
    const model = buildDesignDocument(tallGame(30, 400));
    const pdf = await designDocumentPdf(model, META);
    const pages = pagesOf(pdf);
    // A cover, a page a section, and more: the levels run over several pages.
    expect(pages).toBeGreaterThan(model.sections.length + 3);
    expect(pdfText(pdf)).toContain('Level 29');

    Object.assign(limits, { BIBLE_PDF_MAX_PAGES: pages - 1 });
    const err = await outcome(designDocumentPdf(model, META));
    expect(err).toBeInstanceOf(BiblePdfTooLarge);
    expect(err).toMatchObject({ what: 'pages', max: pages - 1 });

    Object.assign(limits, { BIBLE_PDF_MAX_PAGES: pages });
    expect(await outcome(designDocumentPdf(model, META))).toBe('rendered');
});

it('is refused at the character that passes the bound, and made within it', async () => {
    const model = buildDesignDocument(tallGame(3, 200));
    // Everything the document lays out: counted by making it once under a bound nothing reaches.
    const laidOut = pdfText(await designDocumentPdf(model, META)).replace(/\s+/g, '').length;
    expect(laidOut).toBeGreaterThan(3_000);

    Object.assign(limits, { BIBLE_PDF_MAX_LAID_OUT_CHARS: 2_000 });
    const err = await outcome(designDocumentPdf(model, META));
    expect(err).toBeInstanceOf(BiblePdfTooLarge);
    expect(err).toMatchObject({ what: 'characters', max: 2_000 });

    Object.assign(limits, { BIBLE_PDF_MAX_LAID_OUT_CHARS: real.chars });
    expect(await outcome(designDocumentPdf(model, META))).toBe('rendered');
});
