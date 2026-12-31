/**
 * THE STRESS TEST GATE (Phase 4.3, D29): decision D11 applied to the stress
 * test, as 4.2 applies it to the deep continuity check.
 *
 *   production   a stress test runs only on a REAL MODEL's evaluation record
 *                (`evals/evaluation-record.json`, made by the Evals workflow's
 *                `book_level` input and committed by a reviewed pull request).
 *                Until one is committed, starting one is refused 503
 *                STRESS_TEST_NOT_EVALUATED and a queued one stops NOT_EVALUATED.
 *   otherwise    a STRUCTURAL record (the reference tester's) counts.
 *
 * Which records count is the packs' own reading of D11 (`packRecordModeOf`,
 * through `deploymentPackRecordMode()`), so D13's loopback stub server accepts
 * the structural record.
 */
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import committedRecord from './evals/evaluation-record.json';
import { checkStressTestRecord } from './evals/evaluation';
import { RECORD_FOR_ANOTHER_MODEL, recordForAnotherModel, vouchedModelsNow, vouchKey } from '@/lib/evals/record-generator';
import { STRESS_TEST_PROMPT } from './prompt';

export type StressTestGateVerdict =
    | { mounted: true; recordKind: 'structural' | 'model' }
    | { mounted: false; reason: 'STRUCTURAL_RECORD_REFUSED' | 'NO_PASSING_RECORD' | typeof RECORD_FOR_ANOTHER_MODEL; detail: string };

const verdicts = new Map<string, StressTestGateVerdict>();

export function stressTestGateVerdict(record: unknown, mode: PackRecordMode): StressTestGateVerdict {
    const check = checkStressTestRecord(record);
    if (!check.ok) return { mounted: false, reason: 'NO_PASSING_RECORD', detail: `${check.reason}: ${check.detail}` };
    const kind = check.record.generator.kind;
    if (mode === 'model' && kind !== 'model') return { mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED', detail: 'production accepts only a real model’s evaluation record (D11)' };
    // D76 (10.4): a model's record vouches only for the provider and model each of the feature's tiers resolves to now.
    const another = recordForAnotherModel(check.record.generator, vouchedModelsNow([STRESS_TEST_PROMPT.tier]));
    if (another !== null) return { mounted: false, reason: RECORD_FOR_ANOTHER_MODEL, detail: another };
    return { mounted: true, recordKind: kind };
}

export function stressTestGate(mode: PackRecordMode, record: unknown = committedRecord): StressTestGateVerdict {
    if (record !== committedRecord) return stressTestGateVerdict(record, mode);
    // The verdict is kept under what it was judged against: the mode and the tiers as they resolve (D76).
    const key = `${mode}\u0000${vouchKey(vouchedModelsNow([STRESS_TEST_PROMPT.tier]))}`;
    let v = verdicts.get(key);
    if (!v) {
        v = stressTestGateVerdict(record, mode);
        verdicts.set(key, v);
    }
    return v;
}

/** The start-up line about a stress test that will not run, or null. Codes, never text. */
export function stressTestGateReport(mode: PackRecordMode): string | null {
    const v = stressTestGate(mode);
    if (v.mounted) return null;
    return `the stress test has no evaluation record this deployment accepts (${v.reason}): starting one is refused (STRESS_TEST_NOT_EVALUATED).`;
}
