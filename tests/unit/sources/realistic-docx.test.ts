/**
 * The DOCX reader reads a LONG WORD MANUSCRIPT as Word writes one (the A-40 review), through the real worker at its
 * real bounds: 150,000 words at THREE words a run (owner decision 4, 2026-12-22), every run with its properties, an rsid
 * and spelling marks between them (13.6 MiB of document.xml). A bound sized on light markup (15 words a run) refused
 * this, and every manuscript of that length whose runs were short, through the source upload and the manuscript import
 * alike; so did the 576 MB heap and memory a first review fix chose. Measured through this worker (the entries handed
 * over, no archive): it reads at 512 MB of heap and 640 of memory, and is refused at 576 / 576 and at 512 / 600, so a
 * bound lowered below what it needs fails here.
 */
import { readZipPaced } from '@/lib/archive/zip';
import { DOCX_TEXT_LIMITS, readDocxHtml } from '@/lib/sources/docx-text';
import { parseSource, SOURCE_ZIP_LIMITS } from '@/lib/sources/parse';
import { makeWordManuscriptDocx } from '../../helpers/source-files';

// Mammoth may load only inside the worker (its own module graph, outside Jest's registry): loading it on this thread fails the suite.
jest.mock('mammoth', () => {
    throw new Error('mammoth was loaded on the request’s thread');
});

const WORDS = 150_000;
const WORDS_PER_RUN = 3;

function wordsIn(blocks: ReadonlyArray<{ kind: string; text?: string }>): number {
    return blocks.reduce((n, b) => n + (b.kind === 'para' && b.text ? b.text.split(/\s+/).filter(Boolean).length : 0), 0);
}

describe('a long Word manuscript (the A-40 review; owner decision 4)', () => {
    it('keeps the owner’s floor: never below the base’s 512 MB heap and 768 MB of memory', () => {
        expect(DOCX_TEXT_LIMITS.heapMb).toBeGreaterThanOrEqual(512);
        expect(DOCX_TEXT_LIMITS.memoryMb).toBeGreaterThanOrEqual(768);
    });

    it('reads 150,000 words at three words a run through readDocxHtml at DOCX_TEXT_LIMITS', async () => {
        const entries = await readZipPaced(makeWordManuscriptDocx(WORDS, WORDS_PER_RUN), SOURCE_ZIP_LIMITS);
        const result = await readDocxHtml(entries, DOCX_TEXT_LIMITS, { transfer: true });
        expect(result.ok).toBe(true);
    }, 180_000);

    it('and through the whole upload path, to every word and every chapter', async () => {
        const docx = makeWordManuscriptDocx(WORDS, WORDS_PER_RUN);
        const chapters = new TextDecoder().decode((await readZipPaced(docx, SOURCE_ZIP_LIMITS)).get('word/document.xml')).split('<w:pStyle w:val="Heading1"/>').length - 1;
        expect(chapters).toBeGreaterThan(0);
        const parsed = await parseSource(docx, 'manuscript.docx');
        expect(parsed.format).toBe('DOCX');
        expect(wordsIn(parsed.blocks)).toBe(WORDS);
        expect(parsed.blocks.filter((b) => b.kind === 'heading')).toHaveLength(chapters);
    }, 180_000);
});
