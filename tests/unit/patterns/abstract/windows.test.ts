/**
 * The abstraction's windows (Phase 8.1, ABSTRACT; rule 9): every line in a window or named as not sent, each window at
 * most 400 lines and overlapping the one before by half of it, windows halved and then context shed to fit the
 * enforced per-call budget, a window past the budget even bare named and never sent, at most 2N/50 + 1 windows, and the
 * same plan every time.
 */
import type { AuthorDataBlock } from '@/lib/ai/prompt';
import { buildAbstractLines, type AbstractLines } from '@/lib/patterns/abstract/lines';
import { ABSTRACT_LINES_MIN, ABSTRACT_LINES_PER_CALL } from '@/lib/patterns/abstract/limits';
import { CONTEXT_BLOCK_HEADING, CONTEXT_BLOCK_LABEL, OCCURRENCES_BLOCK_LABEL, planAbstractWindows, windowBlocks, type WindowPlan } from '@/lib/patterns/abstract/windows';
import { catalogueFixture, longWork } from '../../../helpers/pattern-queries';

function linesOf(n: number, seed = 1): AbstractLines {
    const r = buildAbstractLines({ dissection: longWork(n, seed), figureNames: [] });
    if (!r.ok) throw new Error(`refused: ${r.reason}`);
    return r.lines;
}

const lineCount = (blocks: readonly AuthorDataBlock[]) => blocks[0].text.split('\n').length - 1;
const contextCount = (blocks: readonly AuthorDataBlock[]) => (blocks[1] === undefined ? 0 : blocks[1].text.split('\n').length - 1);

/** Every line in a window or in a run named as not sent, and windows that overlap by half of the one before. */
function expectCoveredAndOverlapping(plan: WindowPlan) {
    const seen = new Array<boolean>(plan.linesTotal).fill(false);
    for (const w of plan.windows) for (let i = w.from; i < w.to; i++) seen[i] = true;
    const notSent = new Set<number>();
    for (const r of plan.notSent) for (let i = Number(r.from.slice(1)) - 1; i <= Number(r.to.slice(1)) - 1; i++) notSent.add(i);
    for (let i = 0; i < plan.linesTotal; i++) expect([i, seen[i] !== notSent.has(i)]).toEqual([i, true]);
    // Every window tried, sent or not, starts half of the one before on.
    const tried = [...plan.windows.map((w) => [w.from, w.to] as const), ...plan.overBudget.map((w) => [Number(w.from.slice(1)) - 1, Number(w.to.slice(1))] as const)].sort((x, y) => x[0] - y[0]);
    expect(tried[0]?.[0] ?? 0).toBe(0);
    for (let k = 1; k < tried.length; k++) expect(tried[k][0]).toBe(tried[k - 1][0] + Math.max(1, Math.floor((tried[k - 1][1] - tried[k - 1][0]) / 2)));
    if (tried.length > 0) expect(tried[tried.length - 1][1]).toBe(plan.linesTotal);
}

describe('a plan within the budget', () => {
    it('covers 1,000 lines in windows of 400, each overlapping the one before by half', () => {
        const plan = planAbstractWindows(linesOf(1000));
        expect(plan.notSent).toEqual([]);
        expect(plan.overBudget).toEqual([]);
        expect(plan.windows.map((w) => [w.from, w.to])).toEqual([
            [0, 400],
            [200, 600],
            [400, 800],
            [600, 1000],
        ]);
        for (const w of plan.windows) expect(lineCount(w.blocks)).toBe(w.to - w.from);
        expectCoveredAndOverlapping(plan);
    });

    it('sends a short work in one window, its heading saying which lines of how many', () => {
        const plan = planAbstractWindows(linesOf(30));
        expect(plan.windows).toHaveLength(1);
        expect(plan.windows[0].blocks[0]).toEqual(expect.objectContaining({ label: OCCURRENCES_BLOCK_LABEL }));
        expect(plan.windows[0].blocks[0].text.split('\n')[0]).toBe('Occurrences 1 to 30 of 30 in the work, in the order it tells them.');
    });

    it('is the same plan every time', () => {
        const lines = linesOf(900, 3);
        expect(JSON.stringify(planAbstractWindows(lines))).toBe(JSON.stringify(planAbstractWindows(lines)));
    });
});

describe('fitting the budget', () => {
    /** A worst case that grows with the lines and the context a window carries. */
    const priced = (perLine: number, perContext: number) => (blocks: readonly AuthorDataBlock[]) => lineCount(blocks) * perLine + contextCount(blocks) * perContext;

    it('halves a window until it fits', () => {
        const plan = planAbstractWindows(linesOf(1000), { worst: priced(10, 0), budgetMicroUsd: 1_000 });
        for (const w of plan.windows) expect(w.to - w.from).toBeLessThanOrEqual(100);
        expect(plan.windows[0].to - plan.windows[0].from).toBe(100);
        expect(plan.notSent).toEqual([]);
        expectCoveredAndOverlapping(plan);
    });

    it('sheds context at the smallest window, and counts what it cut', () => {
        const lines = linesOf(1000);
        const plan = planAbstractWindows(lines, { worst: priced(10, 100), budgetMicroUsd: ABSTRACT_LINES_MIN * 10 + 100 });
        expect(plan.notSent).toEqual([]);
        const shed = plan.windows.filter((w) => w.contextCut > 0);
        expect(shed.length).toBeGreaterThan(0);
        for (const w of plan.windows) {
            expect(w.to - w.from).toBe(Math.min(ABSTRACT_LINES_MIN, lines.occurrences.length - w.from));
            // The largest context that fits is one line: shed to it, never past it to none.
            expect(w.contextShown).toBe(Math.min(1, w.contextAvailable));
            expect(w.contextShown + w.contextCut).toBe(w.contextAvailable);
        }
    });

    it('names a window past the budget even with no context, and sends none of its lines', () => {
        const plan = planAbstractWindows(linesOf(120), { worst: () => 10_000_000 });
        expect(plan.windows).toEqual([]);
        expect(plan.overBudget.length).toBeGreaterThan(0);
        expect(plan.overBudget[0]).toEqual({ from: 'O1', to: `O${ABSTRACT_LINES_MIN}`, worstMicroUsd: 10_000_000 });
        expect(plan.notSent).toEqual([{ from: 'O1', to: 'O120', reason: 'CALL_OVER_BUDGET' }]);
    });

    it('names a run of lines no window could carry, between windows that were sent', () => {
        const lines = linesOf(400);
        // Every window holding line 151 costs too much; the rest are free.
        const plan = planAbstractWindows(lines, { worst: (blocks) => (blocks[0].text.includes('\nO151 ') ? 10_000_000 : 0) });
        // One run, holding line 151 and no wider than the smallest windows around it could leave.
        expect(plan.notSent).toHaveLength(1);
        const [first, last] = [Number(plan.notSent[0].from.slice(1)), Number(plan.notSent[0].to.slice(1))];
        expect(first <= 151 && 151 <= last && last - first < ABSTRACT_LINES_MIN).toBe(true);
        expect(plan.windows.length).toBeGreaterThan(1);
        expectCoveredAndOverlapping(plan);
    });

    it('makes at most 2N/50 + 1 windows however the budget falls', () => {
        for (const n of [1, 49, 50, 51, 399, 400, 401, 1000, 2500]) {
            const plan = planAbstractWindows(linesOf(n), { worst: priced(10, 0), budgetMicroUsd: 1 });
            expect(plan.windows.length + plan.overBudget.length).toBeLessThanOrEqual(Math.floor((2 * n) / 50) + 1);
            expectCoveredAndOverlapping(plan);
        }
        expect(ABSTRACT_LINES_PER_CALL / ABSTRACT_LINES_MIN).toBe(8);
    });
});

describe('a window’s context', () => {
    it('holds the frames over it, the ties at its occurrences or between its entities, and story pairs inside it', () => {
        // The long work's ties are all stated at an occurrence; add ones stated nowhere, between every pair of entities
        // one of which plays only outside the window.
        const work = longWork(400);
        const inWindow = new Set(work.occurrences.slice(100, 150).flatMap((o) => Object.values(o.args)));
        const outside = work.entities.map((e) => e.key).filter((k) => !inWindow.has(k));
        const inside = [...inWindow].sort();
        expect(outside.length).toBeGreaterThan(0);
        const ties = [
            ...work.ties,
            { key: 'z-in', tie: 'KIN', a: inside[0], b: inside[1] },
            { key: 'z-out', tie: 'KIN', a: inside[0], b: outside[0] },
        ];
        const built = buildAbstractLines({ dissection: { ...work, ties }, figureNames: [] });
        if (!built.ok) throw new Error('refused');
        const lines = built.lines;
        const { blocks, shown, available } = windowBlocks(lines, 100, 150, 1_000);
        expect(blocks[1].label).toBe(CONTEXT_BLOCK_LABEL);
        expect(blocks[1].text.split('\n')[0]).toBe(CONTEXT_BLOCK_HEADING);
        expect(shown).toBe(available);
        const tags = new Set(lines.occurrences.slice(100, 150).map((l) => l.tag));
        for (const text of blocks[1].text.split('\n').slice(1)) {
            const at = / at=(O\d+)/.exec(text)?.[1];
            if (at !== undefined) expect(tags.has(at)).toBe(true);
            const story = /^(O\d+) BEFORE (O\d+) IN STORY$/.exec(text);
            if (story !== null) expect(tags.has(story[1]) && tags.has(story[2])).toBe(true);
        }
        expect(blocks[1].text).toMatch(/\nFRAME /);
        // A tie stated nowhere is shown only when both its ends play in the window, and a frame only when its span meets it.
        const entities = new Set(lines.occurrences.slice(100, 150).flatMap((l) => [...l.text.matchAll(/=(E\d+)/g)].map((m) => m[1])));
        const stated = blocks[1].text.split('\n').filter((text) => /^[A-Z_]+ a=E\d+ b=E\d+$/.test(text));
        expect(stated).toEqual([`KIN a=${lines.entityTag.get(inside[0])} b=${lines.entityTag.get(inside[1])}`]);
        for (const text of stated) {
            const [, a, b] = /^[A-Z_]+ a=(E\d+) b=(E\d+)$/.exec(text)!;
            expect(entities.has(a) && entities.has(b)).toBe(true);
        }
        const first = lines.occurrences[100];
        const last = lines.occurrences[149];
        const meets = lines.context.filter(
            (c) =>
                c.kind === 'FRAME' &&
                c.span !== null &&
                (c.span[0][0] < last.unitIndex || (c.span[0][0] === last.unitIndex && c.span[0][1] <= last.offset)) &&
                (first.unitIndex < c.span[1][0] || (first.unitIndex === c.span[1][0] && first.offset <= c.span[1][1])),
        );
        expect(blocks[1].text.split('\n').filter((t) => t.startsWith('FRAME ')).length).toBe(meets.length);
        expect(meets.length).toBeLessThan(lines.context.filter((c) => c.kind === 'FRAME').length);
    });

    it('a frame is shown when its span meets the window’s at all: in part, around it, inside it, or at one point', () => {
        const at = (unit: string, offset: number) => ({ unit, offset });
        const frame = (key: string, opens: [string, number], closes: [string, number]) => ({ key, teller: 'teller', listeners: ['ear'], opens: at(...opens), closes: at(...closes) });
        const occ = (key: string, unit: string, offset: number) => ({ key, move: 'DEPART', at: at(unit, offset), args: { traveller: 'walker' } });
        const built = buildAbstractLines({
            dissection: {
                work: { own: true },
                workUnits: ['u1', 'u2', 'u3'],
                units: ['u1', 'u2', 'u3'].map((key) => ({ key, state: 'READ' as const })),
                entities: ['walker', 'teller', 'ear'].map((key) => ({ key, kind: 'CHARACTER' })),
                occurrences: [occ('o.1', 'u1', 10), occ('o.2', 'u1', 20), occ('o.3', 'u2', 10), occ('o.4', 'u2', 20), occ('o.5', 'u2', 30), occ('o.6', 'u3', 10), occ('o.7', 'u3', 20)],
                ties: [],
                // In the order they open. The window is o.3 to o.5, u2 at 10 to u2 at 30.
                frames: [
                    frame('before', ['u1', 1], ['u1', 30]),
                    frame('around', ['u1', 35], ['u3', 8]),
                    frame('into', ['u1', 40], ['u2', 15]),
                    frame('touches-first', ['u1', 45], ['u2', 10]),
                    frame('inside', ['u2', 17], ['u2', 22]),
                    frame('out-of', ['u2', 25], ['u3', 5]),
                    frame('touches-last', ['u2', 30], ['u2', 40]),
                    frame('after', ['u3', 15], ['u3', 30]),
                ],
                storyOrder: [],
            },
            figureNames: [],
        });
        if (!built.ok) throw new Error(`refused: ${built.reason} ${built.problems.join(', ')}`);
        const frames = built.lines.context.filter((c) => c.kind === 'FRAME').map((c) => c.text);
        expect(frames).toHaveLength(8);
        expect(built.lines.occurrences.slice(2, 5).map((l) => l.key)).toEqual(['o.3', 'o.4', 'o.5']);
        const { blocks } = windowBlocks(built.lines, 2, 5, 1_000);
        expect(blocks[1].text.split('\n').filter((t) => t.startsWith('FRAME '))).toEqual(frames.slice(1, 7));
    });

    it('sends no context block when there is nothing to say, and cuts the context at its limit', () => {
        const inferno = buildAbstractLines({ dissection: catalogueFixture('inferno'), figureNames: [] });
        if (!inferno.ok) throw new Error('refused');
        const one = windowBlocks(inferno.lines, 0, 1, 0);
        expect(one.blocks).toHaveLength(1);
        const all = windowBlocks(inferno.lines, 0, inferno.lines.occurrences.length, 1);
        expect(all.shown).toBe(1);
        expect(all.available).toBeGreaterThan(1);
    });
});
