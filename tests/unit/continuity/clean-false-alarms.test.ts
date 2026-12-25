/**
 * The CLEAN60 sample and its verdict (reasoning roadmap: "no more false flags on 60 clean cases"), held before any model is
 * asked: what the sample is and that it is clean, how far its arms' calls differ, what passes, what fails and what decides
 * nothing, what the run costs, and the whole of it end to end with no model.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import path from 'node:path';
import { splitCases } from '@/lib/continuity/evals/selection/cases';
import { CLEAN_MIN_COMPARED, cleanReport, factsApart, highestShare, labelErrandPair, questionablePairs } from '@/lib/continuity/evals/selection/clean-false-alarms';
import { checkDetectionRecord, cleanDetectionSample, DETECTION_ARMS, detectionAnswers, detectionRecord, detectionSampleDigest, targetCall, type DetectionArm, type DetectionRecord } from '@/lib/continuity/evals/selection/detection';
import { detectionCost } from '@/lib/continuity/evals/selection/detection-cost';
import { labelFillerPair } from '@/lib/continuity/evals/selection/false-alarms';
import { errandOf, freshCases } from '@/lib/continuity/evals/selection/fresh-cases';
import { CONTINUITY_CALL_COST_BUDGET_MICRO_USD } from '@/lib/continuity/prompt';
import type { ExtractResult, FactExtractor } from '@/lib/sources/extractor';

const sample = cleanDetectionSample();
const pair = (a: number, b: number) => ({ first: a, second: b, kind: 'OTHER' });

/** Answers over the sample: `flags` pairs proposed by an arm in a case (1 with 2, 1 with 3 …), silence elsewhere. */
function answers(flags: (arm: DetectionArm, i: number) => number, skip: (arm: DetectionArm, i: number) => boolean = () => false): DetectionRecord['answers'] {
    return sample.flatMap((c, i) =>
        DETECTION_ARMS.map((arm) => (skip(arm, i) ? { caseId: c.id, arm, output: null, failure: 'AI_TIMEOUT' } : { caseId: c.id, arm, output: { contradictions: Array.from({ length: flags(arm, i) }, (_, k) => pair(1, k + 2)) } })),
    );
}

describe('the sixty clean cases', () => {
    it('are the fresh holdout’s thirty and thirty more of its generator, pinned by digest', () => {
        expect(sample).toHaveLength(60);
        expect(new Set(sample.map((c) => c.id)).size).toBe(60);
        const frozen = freshCases();
        expect(sample.slice(0, 30)).toEqual(frozen.filter((c) => c.family === 'CLEAN'));
        const used = new Set(frozen.map((c) => c.id));
        expect(sample.slice(30).filter((c) => used.has(c.id))).toEqual([]);
        expect(sample.every((c) => c.family === 'CLEAN' && c.expect.length === 0)).toBe(true);
        expect(detectionSampleDigest(sample)).toBe('sha256:ac1df84ea85d6f77b9df3e07bf9cc13e2dc7f871b5c3041d8cb42f46ec2d5e1a');
    });

    it('hold nothing but errands, no real contradiction, and in one case of sixty a pair a reader could question', () => {
        for (const c of sample) for (const f of c.facts.filter((x) => x.subjectId === c.target)) if (!errandOf(f.statement)) throw new Error(`not an errand: ${f.statement}`);
        const questioned = sample.flatMap((c) => DETECTION_ARMS.flatMap((arm) => questionablePairs(targetCall(c, arm)!).map((p) => [c.id, arm, p.label.label, p.label.rule])));
        expect(questioned).toEqual(DETECTION_ARMS.map((arm) => ['fresh-clean-049', arm, 'ARGUABLE', 'HOPES_FOR_WHAT_IT_HAS']));
    });

    it('are not the first holdout’s, whose filler contradicts itself', () => {
        const holds = (label: string) =>
            splitCases('holdout').filter((c) => c.family === 'CLEAN').filter((c) => {
                const call = targetCall(c, 'NEWEST_FIRST')!;
                return call.some((a, i) => call.slice(i + 1).some((b) => labelFillerPair(a, b).label === label));
            }).length;
        expect([holds('REAL'), holds('ARGUABLE')]).toEqual([24, 30]);
    });

    it('send the two arms different facts in 59 of 60, by a median of 30', () => {
        const apart = sample.map(factsApart).sort((a, b) => a - b);
        expect([apart.filter((n) => n === 0).length, apart[1], (apart[29] + apart[30]) / 2, apart[59]]).toEqual([1, 2, 30, 72]);
    });

    it('cost what the run is approved for: 120 calls, each within the product’s own per-call budget', () => {
        const cost = detectionCost(sample);
        expect({ ...cost }).toEqual({ calls: 120, expected: 10_950_592, firstAttempts: 19_972_555, worst: 83_260_310, dearestCall: 699_180, needed: 20_671_735 });
        expect(cost.dearestCall).toBeLessThanOrEqual(CONTINUITY_CALL_COST_BUDGET_MICRO_USD);
    });
});

describe('the rubric for two errands', () => {
    const f = (statement: string, subjectId = 's') => ({ id: statement, subjectId, subjectKind: 'CHARACTER', predicate: 'EVENT' as const, statement, objectLiteral: null, statedAt: 0, arrivedAt: 0, draft: false, storyTimeFrom: null, storyTimeTo: null });
    const label = (a: string, b: string) => labelErrandPair(f(a), f(b));

    it('questions a pair only over the same person, town and thing', () => {
        expect(label('Emrys owns a kettle made by the cooper of Dunmere', 'Emrys hopes the cooper of Dunmere will make a kettle eventually')).toEqual({ label: 'ARGUABLE', rule: 'HOPES_FOR_WHAT_IT_HAS' });
        expect(label('Emrys asked the cooper in Dunmere the price of a kettle', 'Emrys remembers what the cooper of Dunmere charges for a kettle')).toEqual({ label: 'ARGUABLE', rule: 'ASKS_WHAT_IT_KNOWS' });
        expect(label('Emrys owns a kettle made by the cooper of Dunmere', 'Emrys hopes the cooper of Dunmere will make a saddle eventually').label).toBe('COMPATIBLE');
        expect(label('Emrys owns a kettle made by the cooper of Dunmere', 'Emrys hopes the cooper of Foxley will make a kettle eventually').label).toBe('COMPATIBLE');
        expect(label('Emrys once pawned a kettle with the cooper of Dunmere', 'Emrys owns a kettle made by the cooper of Dunmere').label).toBe('COMPATIBLE');
        expect(label('Emrys is confined to the infirmary until Easter', 'Emrys owns a kettle made by the cooper of Dunmere').label).toBe('HAND');
        expect(labelErrandPair(f('Emrys is polite to the cooper of Dunmere', 'a'), f('Emrys is polite to the cooper of Dunmere', 'b')).rule).toBe('DIFFERENT_SUBJECTS');
    });
});

describe('the verdict, fixed before the run', () => {
    // Case 6 sends both arms the same facts; it is never compared.
    const differing = sample.map((c, i) => [factsApart(c), i] as const).filter(([n]) => n > 0).map(([, i]) => i);
    const first = (n: number) => new Set(differing.slice(0, n));
    const typedAlone = (n: number) => cleanReport(answers((arm, i) => (arm === 'TYPED' && first(n).has(i) ? 1 : 0)), sample);

    it('passes when neither arm raises a flag, and says what that does not exclude', () => {
        const r = cleanReport(answers(() => 0), sample);
        expect(r).toMatchObject({ cases: 60, differing: 59, compared: 59, verdict: 'PASS' });
        expect([r.clear.difference, r.clear.interval]).toEqual([0, [0, 0]]);
        for (const a of r.arms) expect([a.clear, a.arguableHeld, Number(a.highestShare.toFixed(3))]).toEqual([0, 1, 0.049]);
    });

    it('fails when TYPED alone flags four cases; one to three withhold the pass and settle nothing', () => {
        expect([1, 2, 3, 4, 10].map((n) => [n, typedAlone(n).verdict])).toEqual([[1, 'INCONCLUSIVE'], [2, 'INCONCLUSIVE'], [3, 'INCONCLUSIVE'], [4, 'FAIL'], [10, 'FAIL']]);
        expect(typedAlone(4).clear).toMatchObject({ onlyA: 4, onlyB: 0, cases: 59 });
    });

    it('passes when only NEWEST_FIRST flags, and is open when both flag alike', () => {
        expect(cleanReport(answers((arm, i) => (arm === 'NEWEST_FIRST' && first(3).has(i) ? 2 : 0)), sample).verdict).toBe('PASS');
        expect(cleanReport(answers((arm, i) => (first(8).has(i) === (arm === 'TYPED') && i < 20 ? 1 : 0)), sample).verdict).toBe('INCONCLUSIVE');
    });

    it('never counts a case that sent both arms the same facts: its difference is the model’s own', () => {
        const same = sample.findIndex((c) => factsApart(c) === 0);
        const r = cleanReport(answers((arm, i) => (arm === 'TYPED' && i === same ? 9 : 0)), sample);
        expect([r.verdict, r.clear.difference, r.arms[1].clear]).toEqual(['PASS', 0, 9]);
    });

    it('decides nothing over too few answered cases, and drops a case either arm got no answer for', () => {
        const lost = (n: number) => cleanReport(answers(() => 0, (arm, i) => arm === 'TYPED' && first(n).has(i)), sample);
        expect([lost(9).compared, lost(9).verdict]).toEqual([CLEAN_MIN_COMPARED, 'PASS']);
        expect([lost(10).compared, lost(10).verdict]).toEqual([49, 'INCONCLUSIVE']);
        expect(lost(10).arms.map((a) => [a.answered, a.failed])).toEqual([[60, 0], [50, 10]]);
        expect(cleanReport([], sample).verdict).toBe('INCONCLUSIVE');
    });

    it('keeps the one questionable pair out of the false alarms', () => {
        const c = sample.find((x) => x.id === 'fresh-clean-049')!;
        const call = targetCall(c, 'TYPED')!;
        const q = questionablePairs(call)[0];
        const [i, j] = [call.indexOf(q.a) + 1, call.indexOf(q.b) + 1];
        const all = answers(() => 0).map((a) => (a.caseId === c.id && a.arm === 'TYPED' ? { ...a, output: { contradictions: [pair(i, j)] } } : a));
        expect(cleanReport(all, sample)).toMatchObject({ verdict: 'PASS', arms: [{ arguable: 0 }, { arguable: 1, clear: 0 }] });
    });

    it('gives the exact highest share a count leaves open', () => {
        expect([highestShare(0, 59), highestShare(3, 59), highestShare(0, 1), highestShare(5, 5), highestShare(0, 0)].map((x) => Number(x.toFixed(4)))).toEqual([0.0495, 0.1262, 0.95, 1, 1]);
    });
});

describe('the run', () => {
    it('hands over its answers after every case, so one that is cut short keeps what it paid for', async () => {
        let n = 0;
        const checker: FactExtractor = { extract: async (): Promise<ExtractResult> => (++n > 4 ? { ok: false, failure: 'WORKSPACE_CEILING', errorCode: 'AI_CEILING', tokensUsed: 0, costMicroUsd: 0, callIds: [] } : { ok: true, output: { contradictions: [] }, tokensUsed: 7, costMicroUsd: 70, callIds: [] }) };
        const kept: number[] = [];
        await detectionAnswers(checker, sample, (soFar) => kept.push(soFar.length));
        expect(kept).toEqual([2, 4, 5]);
        const saved: DetectionRecord[] = [];
        n = 0;
        const record = await detectionRecord(checker, 'm', 'CLEAN60', new Date('2026-12-24T00:00:00Z'), (r) => saved.push(structuredClone(r)));
        expect(saved.map((r) => r.answers.length)).toEqual([2, 4, 5]);
        expect(checkDetectionRecord(saved[0])).toMatchObject({ ok: true, sample: 'CLEAN60' });
        expect(record.answers).toEqual(saved[2].answers);
    });

    const script = (args: string[], env: Record<string, string>) =>
        spawnSync(process.execPath, [path.resolve('node_modules/tsx/dist/cli.mjs'), 'scripts/evaluate-packs.ts', '--no-packs', ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'test', SKIP_ENV_VALIDATION: '1', LOG_LEVEL: 'silent', ...env } as unknown as NodeJS.ProcessEnv });

    it('runs end to end with no model: the record, the plan’s cost and the report, and no verdict', () => {
        const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-clean60-'));
        try {
            const r = script(['--selection-detection=CLEAN60', '--out', out], {});
            expect([r.status, r.stderr]).toEqual([0, '']);
            expect(r.stdout).toContain('Selection detection on CLEAN60: 120 deep calls; about $10.96, at most $19.98 with no call repaired, $83.27 with every call repaired; the budget is a hard stop, and the least one accepted is $20.68.');
            expect(r.stdout).toContain('sample CLEAN60: NO VERDICT, no model was asked; 59 cases compared of the 59');
            const record = JSON.parse(fs.readFileSync(path.join(out, 'selection-detection', 'evaluation-record.json'), 'utf8')) as DetectionRecord;
            expect(record.answers).toHaveLength(120);
            expect(checkDetectionRecord(record)).toMatchObject({ ok: true, sample: 'CLEAN60' });
        } finally {
            fs.rmSync(out, { recursive: true, force: true });
        }
    }, 120_000);

    it('refuses a budget the calls do not fit in, before it opens a database or sends anything', () => {
        const r = script(['--selection-detection=CLEAN60', '--generator', 'model', '--out', path.join(os.tmpdir(), 'never-written')], { ANTHROPIC_API_KEY: 'not-a-key', DATABASE_URL: 'postgresql://nobody@127.0.0.1:1/none', AI_MONTHLY_CEILING_USD_DEFAULT: '20' });
        expect([r.status, r.stderr.trim()]).toEqual([2, 'packs:evaluate: a budget of $20 does not hold this selection-detection run: it needs $20.68. Nothing was sent']);
    }, 120_000);
});
