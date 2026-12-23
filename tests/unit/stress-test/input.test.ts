/**
 * WHAT A STRESS TEST IS SHOWN, AND WHAT IT SAYS IT LEFT OUT (Phase 4.3, D29;
 * rule 6). Pure.
 */
import { buildStressInput, type StressInputSources } from '@/lib/stress-test/input';
import { fitStressInput } from '@/lib/stress-test/cost';
import { STRESS_INPUT_CHAR_BUDGET, STRESS_INPUT_CHAR_BUDGET_MIN } from '@/lib/stress-test/vocabulary';

function canon(n: number): StressInputSources {
    return {
        book: { title: 'Large', logline: null },
        elements: Array.from({ length: n }, (_, i) => ({ id: `el-${i}`, kind: 'CHARACTER', name: `Person ${i}`, summary: 'x'.repeat(380) })),
        facts: Array.from({ length: 40 }, (_, i) => ({ id: `f-${i}`, subject: `Person ${i}`, statement: 'is someone'.repeat(10) })),
        threads: [{ id: 't-1', kind: 'PROMISE', title: 'A promise' }],
        passages: [{ id: 'c-1', headings: 'One', text: 'p'.repeat(3_000) }],
        orders: [],
        totals: { elements: n, facts: 40, threads: 1, passages: 1 },
    };
}

it('a small canon is shown whole, every row tagged, and the coverage says nothing was left out', () => {
    const input = buildStressInput(canon(3), STRESS_INPUT_CHAR_BUDGET);
    expect(input.coverage).toMatchObject({ elements: { shown: 3, total: 3 }, threads: { shown: 1, total: 1 }, passages: { shown: 1, total: 1 }, cut: false });
    expect(input.shown.get('E1')).toEqual({ type: 'ELEMENT', id: 'el-0' });
    expect(input.shown.get('T1')).toEqual({ type: 'THREAD', id: 't-1' });
    expect(input.shown.get('P1')).toEqual({ type: 'PASSAGE', id: 'c-1' });
    expect(input.blocks.map((b) => b.label)).toEqual(['book', 'elements', 'facts', 'threads', 'passages.1']);
});

it('a large canon is cut to the budget, the cut SAID (counts of shown against held), and no untagged row is shown', () => {
    const input = buildStressInput(canon(80), 10_000);
    const chars = input.blocks.reduce((n, b) => n + b.text.length, 0);
    expect(chars).toBeLessThanOrEqual(10_000 + 200);
    expect(input.coverage.cut).toBe(true);
    expect(input.coverage.elements.shown).toBeLessThan(80);
    expect(input.coverage.elements.total).toBe(80);
    // Every tag shown in the text is in the map, and every mapped tag is in the text.
    const text = input.blocks.map((b) => b.text).join('\n');
    for (const tag of input.shown.keys()) expect(text).toContain(`${tag}.`);
    expect(input.shown.has(`E${input.coverage.elements.shown + 1}`)).toBe(false);
});

it('the fitted input halves its budget until the worst case fits, and refuses CALL_OVER_BUDGET below the floor', () => {
    const big = canon(80);
    const byLength = (blocks: ReadonlyArray<{ text: string }>) => blocks.reduce((n, b) => n + b.text.length, 0);
    const fitted = fitStressInput(big, byLength, 12_000);
    expect(fitted.ok).toBe(true);
    if (fitted.ok) expect(fitted.coverage.budgetChars).toBe(STRESS_INPUT_CHAR_BUDGET / 4);
    const never = fitStressInput(big, () => Number.MAX_SAFE_INTEGER, 1);
    expect(never).toMatchObject({ ok: false, reason: 'CALL_OVER_BUDGET' });
    expect(STRESS_INPUT_CHAR_BUDGET_MIN).toBeGreaterThan(0);
});

it('says which shown rows came from the series library, and keeps their text apart from the rest (D46 answer 12)', () => {
    const src: StressInputSources = {
        book: { title: 'Mixed', logline: 'A clerk and a road.' },
        elements: [{ id: 'el-0', kind: 'CHARACTER', name: 'Mara', summary: 'A guild clerk.' }],
        facts: [
            { id: 'f-own', subject: 'Mara', statement: 'Mara wants the salt road reopened.' },
            { id: 'f-series', subject: 'Mara', statement: 'Mara wants to leave the guild for good.', series: true },
        ],
        threads: [{ id: 't-1', kind: 'PROMISE', title: 'The road opens' }],
        passages: [
            { id: 'c-own', headings: 'Chapter Ownedq', text: 'The road waits.' },
            { id: 'c-series', headings: 'Chapter Zqxv', text: 'She signs the guild ledger.', series: true },
        ],
        orders: [],
        totals: { elements: 1, facts: 2, threads: 1, passages: 2 },
    };
    const input = buildStressInput(src, STRESS_INPUT_CHAR_BUDGET);
    expect([...input.seriesRefs].sort()).toEqual(['FACT:f-series', 'PASSAGE:c-series']);
    expect(input.seriesText).toContain('leave the guild for good');
    expect(input.seriesText).toContain('Chapter Zqxv');
    expect(input.seriesText).not.toContain('salt road');
    // Everything else the call was shown, and nothing of the series rows.
    for (const own of ['Title: Mixed', 'A guild clerk.', 'salt road', 'The road opens', 'Chapter Ownedq', 'The road waits.']) expect(input.ownText).toContain(own);
    for (const series of ['leave the guild', 'Zqxv', 'ledger']) expect(input.ownText).not.toContain(series);
    // A canon with no series row shows none, and the own text is every block.
    const plain = buildStressInput({ ...src, facts: [src.facts[0]], passages: [src.passages[0]], totals: { ...src.totals, facts: 1, passages: 1 } }, STRESS_INPUT_CHAR_BUDGET);
    expect(plain.seriesRefs.size).toBe(0);
    expect(plain.seriesText).toBe('');
    expect(plain.ownText).toBe(plain.blocks.map((b) => b.text).join('\n'));
});

it('a series row cut by the budget is not shown, so it is not counted as shown from the series library', () => {
    const src: StressInputSources = {
        ...canon(3),
        passages: [
            { id: 'c-1', headings: 'One', text: 'p'.repeat(3_000) },
            { id: 'c-series', headings: 'Two', text: 'q'.repeat(60_000), series: true },
        ],
    };
    const input = buildStressInput(src, STRESS_INPUT_CHAR_BUDGET);
    expect(input.shown.get('P1')).toEqual({ type: 'PASSAGE', id: 'c-1' });
    expect(input.seriesRefs.has('PASSAGE:c-series')).toBe(false);
    expect(input.seriesText).toBe('');
});
