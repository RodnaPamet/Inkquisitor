/** @jest-environment node */
/**
 * The third holdout's committed similarities (`selection-semantic/third-scores.json`), and what the free comparison said
 * with them before anything was paid. A changed case, statement or arm turns one of these figures: then the paid run's
 * record no longer speaks about what the code does.
 */
import { runArm } from '@/lib/continuity/evals/selection/arms';
import { compareArms } from '@/lib/continuity/evals/selection/paired';
import { DETECTION_SAMPLES, semanticPair } from '@/lib/continuity/evals/selection/detection';
import { runSemanticArm } from '@/lib/continuity/evals/selection/semantic';
import { thirdCases, thirdCasesDigest } from '@/lib/continuity/evals/selection/third-cases';
import { thirdStop } from '@/lib/continuity/evals/selection/third-report';
import { readThirdScores, thirdRunPair } from '@/lib/continuity/evals/selection/third-scores';

const scores = readThirdScores()!;
const cases = thirdCases();

describe('the third holdout’s similarities', () => {
    it('were made for these cases with the production model, so the paid run may select by them', () => {
        expect(scores.casesDigest).toBe(thirdCasesDigest(cases));
        expect(thirdRunPair(scores)).toMatchObject({ pair: { arms: ['TYPED', 'SEMANTIC'] } });
        expect(scores.teiImage).toMatch(/@sha256:[0-9a-f]{64}$/);
    });

    it('show seven more older pairs than the live selector, and as many recent ones', () => {
        const typed = runArm('TYPED', cases);
        const semantic = runSemanticArm(cases, scores, 'THIRD');
        const figures = [typed, semantic].map((r) => ({ older: r.byFamily.POSITIVE.recovered, recent: r.byFamily.IN_WINDOW.recovered, displaced: r.displaced }));
        expect(figures).toEqual([{ older: 38, recent: 24, displaced: 3_319 }, { older: 45, recent: 24, displaced: 6_556 }]);
        const paired = compareArms(cases.filter((c) => c.family === 'POSITIVE'), semantic.perCase, typed.perCase, 'byBook');
        expect(paired).toMatchObject({ both: 38, onlyA: 7, onlyB: 0, neither: 15, interval: [0.05, 0.2] });
        expect(Object.fromEntries(Object.entries(semantic.byKind).map(([kind, k]) => [kind, k.recovered]))).toEqual({ SECRET: 10, LOCATION: 10, POSSESSION: 6, ABILITY: 7, TRAIT: 9, PARAPHRASE: 3 });
        const paid = new Set(DETECTION_SAMPLES.THIRD().map((c) => c.id));
        const inPaid = (r: typeof typed | typeof semantic, family: string) => r.perCase.filter((c) => paid.has(c.id) && c.family === family).reduce((n, c) => n + c.recovered, 0);
        expect([typed, semantic].map((r) => [inPaid(r, 'POSITIVE'), inPaid(r, 'IN_WINDOW')])).toEqual([[20, 6], [27, 6]]);
    });

    it('let the paid run be made', () => {
        expect(thirdStop(cases, DETECTION_SAMPLES.THIRD(), semanticPair(scores))).toEqual({ recent: { cases: 30, typed: 24, semantic: 24 }, differing: 42, paid: 42, reasons: [] });
    });
});
