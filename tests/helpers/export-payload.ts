/**
 * A manuscript payload (6.2) built in code, for the export writers' unit tests and the load test: parts, chapters and
 * scenes of styled blocks, without a database.
 */
import { MANUSCRIPT_PAYLOAD_VERSION, type ManuscriptPayload } from '@/lib/export/book-model';
import type { SceneBlock, SceneRun } from '@/lib/manuscript/scene-blocks';

export function run(text: string, marks: Partial<Omit<SceneRun, 'text'>> = {}): SceneRun {
    return { text, bold: false, italic: false, underline: false, strike: false, ...marks };
}

export function para(...runs: Array<string | SceneRun>): SceneBlock {
    return { kind: 'paragraph', runs: runs.map((r) => (typeof r === 'string' ? run(r) : r)) };
}

export interface PayloadShape {
    title?: string;
    byline?: string | null;
    /** Each part: its title (null for untitled) and its chapters, each a list of scenes, each a list of blocks. */
    parts?: Array<{ title: string | null; chapters: Array<{ title: string | null; scenes: SceneBlock[][] }> }>;
}

function countWords(parts: NonNullable<PayloadShape['parts']>): { words: number; scenes: number } {
    let words = 0;
    let scenes = 0;
    for (const p of parts)
        for (const c of p.chapters)
            for (const s of c.scenes) {
                scenes++;
                for (const b of s) for (const r of b.runs) words += r.text.split(/\s+/).filter(Boolean).length;
            }
    return { words, scenes };
}

export function makePayload(shape: PayloadShape = {}): ManuscriptPayload {
    const parts = shape.parts ?? [
        {
            title: null,
            chapters: [
                { title: 'The Lighthouse', scenes: [[para('The lamp had not been lit for ', run('nine', { italic: true }), ' years.')], [para('Morning came grey off the water.')]] },
                { title: null, scenes: [[para('She climbed the stair.'), { kind: 'quote', runs: [run('Keep the light.')] }]] },
            ],
        },
    ];
    const { words, scenes } = countWords(parts);
    return {
        v: MANUSCRIPT_PAYLOAD_VERSION,
        bookTitle: shape.title ?? 'The Keeper of Tides',
        byline: shape.byline === undefined ? 'Ada Lovelace' : shape.byline,
        singleDefaultPart: parts.length === 1 && parts[0].title === null,
        parts: parts.map((p) => ({ title: p.title, chapters: p.chapters.map((c) => ({ title: c.title, scenes: c.scenes.map((blocks) => ({ title: null, blocks })) })) })),
        words,
        scenes,
    };
}

/** A payload of about `words` words (`chapters` chapters of three scenes, 100-word paragraphs), for load tests. */
export function largePayload(words: number, chapters = 60): ManuscriptPayload {
    const perScene = Math.ceil(words / (chapters * 3));
    const sentence = 'The tide came in over the stones and the keeper watched it rise against the old grey wall of the harbour ';
    const words100 = Array.from({ length: 5 }, () => sentence.trim()).join(' ');
    const scene = (): SceneBlock[] => {
        const blocks: SceneBlock[] = [];
        for (let n = 0; n < perScene; n += 100) blocks.push(para(words100.split(' ').slice(0, Math.min(100, perScene - n)).join(' ')));
        return blocks;
    };
    return makePayload({
        title: 'A Long Book',
        parts: [{ title: null, chapters: Array.from({ length: chapters }, (_, i) => ({ title: `Chapter ${i + 1}`, scenes: [scene(), scene(), scene()] })) }],
    });
}
