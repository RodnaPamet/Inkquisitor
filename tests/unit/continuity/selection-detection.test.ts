/**
 * The model-level evaluation's harness (reasoning roadmap): the sample is pinned, the reference checker grades the
 * shown pairs as detected and nothing as a false alarm, an empty checker detects nothing, and a pair the arm's call
 * never showed is counted apart, never as a model miss. No model is called here; the real run is the Evals workflow.
 */
import {
    checkDetectionRecord,
    DETECTION_RECORD_FORMAT,
    detectionAnswers,
    detectionPromptHash,
    detectionRecord,
    detectionSample,
    detectionSampleDigest,
    gradeDetection,
    targetCall,
} from '@/lib/continuity/evals/selection/detection';
import { CONTINUITY_PROMPT_VERSION } from '@/lib/continuity/prompt';

describe('the selection-detection evaluation', () => {
    it('samples five positives of each kind, ten in-window and five clean cases, pinned by digest', () => {
        const sample = detectionSample();
        expect(sample).toHaveLength(45);
        expect(sample.filter((c) => c.family === 'POSITIVE')).toHaveLength(30);
        expect(sample.filter((c) => c.family === 'IN_WINDOW')).toHaveLength(10);
        expect(sample.filter((c) => c.family === 'CLEAN')).toHaveLength(5);
        expect(new Set(sample.map((c) => c.split))).toEqual(new Set(['holdout']));
        expect(detectionSampleDigest()).toBe(detectionSampleDigest(detectionSample()));
        expect(detectionSampleDigest()).toBe('sha256:9b390151cb4b9c0b0e5d7a4e9545d9412f601d0483a19fd0e5d38285b24063b3');
    });

    it('every case has a call showing its new target fact, in both arms, within the per-call bound', () => {
        for (const c of detectionSample()) {
            for (const arm of ['NEWEST_FIRST', 'TYPED'] as const) {
                const call = targetCall(c, arm);
                expect(call).not.toBeNull();
                expect(call!.length).toBeLessThanOrEqual(100);
            }
        }
    });

    it('the reference checker detects every shown pair and raises no false alarm', async () => {
        const arms = gradeDetection(await detectionAnswers('reference'));
        for (const a of arms) {
            expect(a.detected).toBe(a.shown);
            expect(a.falseAlarms).toBe(0);
            expect(a.refusals).toBe(0);
        }
        const typed = arms.find((a) => a.arm === 'TYPED')!;
        const newest = arms.find((a) => a.arm === 'NEWEST_FIRST')!;
        // The selector shows pairs newest-first does not (the set separates the arms), and both arms show the
        // in-window pairs (so detection can be compared where neither has a structural zero).
        expect(typed.shown).toBeGreaterThan(newest.shown);
        expect(newest.shown).toBeGreaterThanOrEqual(10);
        expect(typed.detectionRate).toBe(1);
    });

    it('an empty checker detects nothing; an unshown pair is not counted as a miss', () => {
        const sample = detectionSample();
        const empty = sample.flatMap((c) => (['NEWEST_FIRST', 'TYPED'] as const).map((arm) => ({ caseId: c.id, arm, output: { contradictions: [] } })));
        for (const a of gradeDetection(empty)) {
            expect(a.detected).toBe(0);
            expect(a.falseAlarms).toBe(0);
            expect(a.expected).toBe(40);
            if (a.shown === 0) expect(a.detectionRate).toBeNull();
            else expect(a.detectionRate).toBe(0);
        }
    });

    it('a proposed pair no case expects is a false alarm, on a clean case too', () => {
        const clean = detectionSample().find((c) => c.family === 'CLEAN')!;
        const answers = [{ caseId: clean.id, arm: 'TYPED' as const, output: { contradictions: [{ first: 1, second: 2, kind: 'OTHER' }] } }];
        const typed = gradeDetection(answers).find((a) => a.arm === 'TYPED')!;
        expect(typed.falseAlarms).toBe(1);
        expect(typed.falseAlarmCases).toEqual([clean.id]);
    });

    it('a record replays to the same grades, and a changed sample or prompt is refused', async () => {
        const record = await detectionRecord(null, null, new Date('2026-12-13T00:00:00Z'));
        expect(record.format).toBe(DETECTION_RECORD_FORMAT);
        expect(record.promptVersion).toBe(CONTINUITY_PROMPT_VERSION);
        expect(record.promptHash).toBe(detectionPromptHash());
        const check = checkDetectionRecord(record);
        expect(check.ok).toBe(true);
        expect(checkDetectionRecord({ ...record, sample: { hash: `sha256:${'0'.repeat(64)}` } })).toMatchObject({ ok: false, reason: 'SAMPLE_CHANGED' });
        expect(checkDetectionRecord({ ...record, promptVersion: 'x' })).toMatchObject({ ok: false, reason: 'PROMPT_CHANGED' });
    });
});
