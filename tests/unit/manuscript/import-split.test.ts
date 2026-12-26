/**
 * An import's split (Phase 5.1, D33): the outline the author sees, the plan proposed first, the plan's checks, the
 * split itself — and its cost, which is linear in the document (counted work, never a clock).
 */
import type { DocBlock } from '@/lib/sources/document';
import { defaultPlan, longHeadingsOf, outlineOf, planProblem, planProblems, planSummary, splitManuscript, type ImportOutline, type ImportPlan } from '@/lib/manuscript/import-split';
import { encodePlan } from '@/lib/manuscript/api-client';
import { IMPORT_HEADINGS_SHOWN, IMPORT_OVERRIDES_MAX, IMPORT_PLAN_HEADER_MAX, IMPORT_ROLES } from '@/lib/manuscript/vocabulary';
import { ImportPlanInput } from '@/app-layer/schemas/manuscript';

const h = (level: number, text: string): DocBlock => ({ kind: 'heading', level, text });
const p = (text: string): DocBlock => ({ kind: 'para', text });
const br: DocBlock = { kind: 'break', strength: 'scene' };

const BOOK: DocBlock[] = [
    p('A note before anything.'),
    h(1, 'Part One'),
    h(2, 'Chapter 1'),
    h(3, 'Arrival'),
    p('Wren came ashore at dawn.'),
    br,
    p('By noon the tide had turned.'),
    h(3, 'The quay'),
    p('The harbour master counted barrels.'),
    h(2, 'Chapter 2'),
    p('Rain all week.'),
    h(1, 'Part Two'),
    h(2, 'Chapter 3'),
    h(4, 'A letter'),
    p('Dear Wren, come home.'),
];

describe('the outline and the proposed plan', () => {
    it('lists every heading with its level and words, the levels used and the breaks', () => {
        const o = outlineOf(BOOK);
        expect(o.headings.map((x) => [x.index, x.level, x.text, x.sectionWords])).toEqual([
            [0, 1, 'Part One', 0],
            [1, 2, 'Chapter 1', 0],
            [2, 3, 'Arrival', 11],
            [3, 3, 'The quay', 5],
            [4, 2, 'Chapter 2', 3],
            [5, 1, 'Part Two', 0],
            [6, 2, 'Chapter 3', 0],
            [7, 4, 'A letter', 4],
        ]);
        expect(o.levels).toEqual([1, 2, 3, 4]);
        expect(o.sceneBreaks).toBe(1);
        expect(o.preambleWords).toBe(4);
    });

    it('proposes the outermost three levels as part, chapter, scene; two as chapter, scene; one as chapters', () => {
        expect(defaultPlan(outlineOf(BOOK)).levels).toEqual({ part: 1, chapter: 2, scene: 3 });
        expect(defaultPlan(outlineOf([h(2, 'A'), h(3, 'B')])).levels).toEqual({ part: null, chapter: 2, scene: 3 });
        expect(defaultPlan(outlineOf([h(1, 'A'), p('x')])).levels).toEqual({ part: null, chapter: 1, scene: null });
        expect(defaultPlan(outlineOf([p('only prose')])).levels).toEqual({ part: null, chapter: null, scene: null });
        expect(defaultPlan(outlineOf(BOOK)).sceneBreaks).toBe(true);
    });

    it('refuses a plan that does not fit the outline, by name', () => {
        const o = outlineOf(BOOK);
        const base = defaultPlan(o);
        expect(planProblem(base, o)).toBeNull();
        expect(planProblem({ ...base, levels: { part: 1, chapter: 1, scene: 3 } }, o)).toBe('LEVELS_NOT_DISTINCT');
        expect(planProblem({ ...base, levels: { part: null, chapter: 5, scene: null } }, o)).toBe('LEVEL_UNUSED');
        expect(planProblem({ ...base, overrides: [[99, 'scene']] }, o)).toBe('OVERRIDE_OUT_OF_RANGE');
        expect(planProblem({ ...base, overrides: [[1, 'scene'], [1, 'text']] }, o)).toBe('OVERRIDE_DUPLICATE');
    });

    it('names every problem at once, and a heading too long to be a title made one', () => {
        const o = outlineOf(BOOK);
        const base = defaultPlan(o);
        expect(planProblems({ ...base, levels: { part: 1, chapter: 1, scene: 9 }, overrides: [[99, 'scene']] }, o).problems).toEqual(['LEVELS_NOT_DISTINCT', 'LEVEL_UNUSED', 'OVERRIDE_OUT_OF_RANGE']);
        // The server marks a heading too long for a title: it is TEXT unless overridden (A-51), so the proposed plan
        // overrides nothing, an override saying so is harmless, and an override making it a title is refused.
        const marked: ImportOutline = { ...o, headings: o.headings.map((hd) => (hd.index === 1 ? { ...hd, titleTooLong: true } : hd)) };
        const proposed = defaultPlan(marked);
        expect(proposed.overrides).toEqual([]);
        expect(planProblems(proposed, marked)).toEqual({ problems: [], longHeadings: [] });
        expect(planProblems({ ...proposed, overrides: [[1, 'text']] }, marked)).toEqual({ problems: [], longHeadings: [] });
        expect(planProblems({ ...proposed, overrides: [[1, 'chapter']] }, marked)).toEqual({ problems: ['HEADING_TOO_LONG'], longHeadings: [1] });
    });
});

describe('every plan the preview can show fits the header it is confirmed in (A-51)', () => {
    /** A chapter heading, then `n` paragraphs styled as level-2 headings: each too long to be a title. */
    function longHeadingsBook(n: number): { blocks: DocBlock[]; outline: ImportOutline } {
        const blocks: DocBlock[] = [h(1, 'Chapter One')];
        for (let i = 0; i < n; i++) blocks.push(h(2, `A paragraph styled as a heading, number ${i}`), p('Words under it.'));
        const read = outlineOf(blocks);
        return { blocks, outline: { ...read, headings: read.headings.map((hd) => ({ ...hd, titleTooLong: hd.level === 2 })) } };
    }
    const token = 'x'.repeat(200);

    it('proposes no override for headings too long to be titles, however many: they are text by default', () => {
        const { blocks, outline } = longHeadingsBook(700);
        const plan = defaultPlan(outline);
        expect(plan.overrides).toEqual([]);
        expect(planProblems(plan, outline)).toEqual({ problems: [], longHeadings: [] });
        expect(encodePlan({ ...plan, token, issuedAt: Number.MAX_SAFE_INTEGER }).length).toBeLessThanOrEqual(IMPORT_PLAN_HEADER_MAX);
        // The split keeps each as text in the chapter's one scene, exactly as the browser's summary says.
        const r = splitManuscript(blocks, plan, longHeadingsOf(outline));
        expect(r.counts).toMatchObject({ chapters: 1, scenes: 1 });
        expect(r.parts[0].chapters[0].scenes[0].paragraphs).toHaveLength(1_400);
        const summary = planSummary(outline, plan);
        expect([summary.chapters, summary.scenes]).toEqual([r.counts.chapters, r.counts.scenes]);
    });

    it('the most overrides a plan may carry, at their longest, fit the header and its schema; one more is refused by name', () => {
        // Every heading the adjust step lists can be overridden.
        expect(IMPORT_OVERRIDES_MAX).toBeGreaterThanOrEqual(IMPORT_HEADINGS_SHOWN);
        const longestRole = [...IMPORT_ROLES].sort((a, b) => b.length - a.length)[0];
        const worst: ImportPlan = {
            levels: { part: null, chapter: null, scene: null },
            sceneBreaks: false,
            overrides: Array.from({ length: IMPORT_OVERRIDES_MAX }, (_, i) => [1_000_000 - i, longestRole] as const),
        };
        const encoded = encodePlan({ ...worst, token, issuedAt: Number.MAX_SAFE_INTEGER });
        expect(encoded.length).toBeLessThanOrEqual(IMPORT_PLAN_HEADER_MAX);
        expect(ImportPlanInput.safeParse({ ...worst, token, issuedAt: Number.MAX_SAFE_INTEGER }).success).toBe(true);
        const { outline } = longHeadingsBook(IMPORT_OVERRIDES_MAX + 1);
        const tooMany: ImportPlan = { ...defaultPlan(outline), overrides: outline.headings.slice(0, IMPORT_OVERRIDES_MAX + 1).map((hd) => [hd.index, 'text'] as const) };
        expect(planProblems(tooMany, outline).problems).toEqual(['TOO_MANY_OVERRIDES']);
    });
});

describe('the split', () => {
    it('makes parts, chapters and scenes at their headings, a break starting a scene, the preamble untitled', () => {
        const r = splitManuscript(BOOK, defaultPlan(outlineOf(BOOK)));
        const shape = r.parts.map((part) => [part.title, part.chapters.map((c) => [c.title, c.scenes.map((s) => [s.title, s.paragraphs])])]);
        expect(shape).toEqual([
            [null, [[null, [[null, ['A note before anything.']]]]]],
            [
                'Part One',
                [
                    [
                        'Chapter 1',
                        [
                            ['Arrival', ['Wren came ashore at dawn.']],
                            [null, ['By noon the tide had turned.']],
                            ['The quay', ['The harbour master counted barrels.']],
                        ],
                    ],
                    ['Chapter 2', [[null, ['Rain all week.']]]],
                ],
            ],
            ['Part Two', [['Chapter 3', [[null, ['A letter', 'Dear Wren, come home.']]]]]],
        ]);
        expect(r.counts).toEqual({ parts: 3, chapters: 4, scenes: 6, words: 29 });
    });

    it('lets the author override one heading: a scene heading as plain text joins the scene before', () => {
        const plan: ImportPlan = { ...defaultPlan(outlineOf(BOOK)), sceneBreaks: false, overrides: [[3, 'text']] };
        const chapter1 = splitManuscript(BOOK, plan).parts[1].chapters[0];
        expect(chapter1.scenes.map((s) => [s.title, s.paragraphs])).toEqual([['Arrival', ['Wren came ashore at dawn.', 'By noon the tide had turned.', 'The quay', 'The harbour master counted barrels.']]]);
    });

    it('agrees with the browser\'s summary of a plan where no break is placed', () => {
        const o = outlineOf(BOOK);
        const plan: ImportPlan = { ...defaultPlan(o), sceneBreaks: false };
        const s = planSummary(o, plan);
        const r = splitManuscript(BOOK, plan).counts;
        expect([s.parts, s.chapters, s.scenes]).toEqual([r.parts, r.chapters, r.scenes]);
    });

    it('is linear: a 150,000-word manuscript is one visit a block (counted, never timed)', () => {
        const blocks: DocBlock[] = [];
        const sentence = 'The tide came in over the stones and the gulls rose crying into the wind again.'; // 16 words
        for (let c = 1; c <= 60; c++) {
            blocks.push(h(1, `Chapter ${c}`));
            for (let s = 1; s <= 5; s++) {
                blocks.push(h(2, `Scene ${s}`));
                for (let k = 0; k < 32; k++) blocks.push(p(`${sentence} ${sentence}`));
            }
        }
        const o = outlineOf(blocks);
        expect(o.words).toBeGreaterThanOrEqual(150_000);
        const r = splitManuscript(blocks, defaultPlan(o));
        expect(r.work).toBe(blocks.length);
        expect(r.counts).toMatchObject({ parts: 1, chapters: 60, scenes: 300 });
        const half = splitManuscript(blocks.slice(0, blocks.length / 2), defaultPlan(o));
        expect(half.work * 2).toBe(r.work);
    });
});
