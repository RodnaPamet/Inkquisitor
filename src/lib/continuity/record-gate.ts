/**
 * THE CONTINUITY GATE (Phase 4.2, D28): decision D11 applied to the nightly
 * deep check, as 4.1 applies it to bible fact extraction.
 *
 *   production   the deep step runs only on a REAL MODEL's evaluation record
 *                (`evals/evaluation-record.json`, made by the Evals workflow's
 *                `continuity` input and committed by a reviewed pull request).
 *                Until one is committed the night's rule sweep still runs and the
 *                deep step stops NOT_EVALUATED (resumable). No override.
 *   otherwise    a STRUCTURAL record (the reference checker's) counts.
 *
 * Which records count is the packs' own reading of D11 (`packRecordModeOf`,
 * through `deploymentPackRecordMode()`), so D13's loopback stub server accepts
 * the structural record.
 */
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import committedRecord from './evals/evaluation-record.json';
import { checkContinuityRecord } from './evals/evaluation';
import { RECORD_FOR_ANOTHER_MODEL, recordForAnotherModel, vouchedModelsNow, vouchKey } from '@/lib/evals/record-generator';
import { CONTINUITY_PROMPT } from './prompt';

export type ContinuityGateVerdict =
    | { mounted: true; recordKind: 'structural' | 'model' }
    | { mounted: false; reason: 'STRUCTURAL_RECORD_REFUSED' | 'NO_PASSING_RECORD' | typeof RECORD_FOR_ANOTHER_MODEL; detail: string };

const verdicts = new Map<string, ContinuityGateVerdict>();

export function continuityGateVerdict(record: unknown, mode: PackRecordMode): ContinuityGateVerdict {
    const check = checkContinuityRecord(record);
    if (!check.ok) return { mounted: false, reason: 'NO_PASSING_RECORD', detail: `${check.reason}: ${check.detail}` };
    const kind = check.record.generator.kind;
    if (mode === 'model' && kind !== 'model') return { mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED', detail: 'production accepts only a real model’s evaluation record (D11)' };
    // D76 (10.4): a model's record vouches only for the provider and model each of the feature's tiers resolves to now.
    const another = recordForAnotherModel(check.record.generator, vouchedModelsNow([CONTINUITY_PROMPT.tier]));
    if (another !== null) return { mounted: false, reason: RECORD_FOR_ANOTHER_MODEL, detail: another };
    return { mounted: true, recordKind: kind };
}

export function continuityGate(mode: PackRecordMode, record: unknown = committedRecord): ContinuityGateVerdict {
    if (record !== committedRecord) return continuityGateVerdict(record, mode);
    // The verdict is kept under what it was judged against: the mode and the tiers as they resolve (D76).
    const key = `${mode}\u0000${vouchKey(vouchedModelsNow([CONTINUITY_PROMPT.tier]))}`;
    let v = verdicts.get(key);
    if (!v) {
        v = continuityGateVerdict(record, mode);
        verdicts.set(key, v);
    }
    return v;
}

/** The start-up line about an extraction that will not run, or null. Codes, never text. */
export function continuityGateReport(mode: PackRecordMode): string | null {
    const v = continuityGate(mode);
    if (v.mounted) return null;
    return `the deep continuity check has no evaluation record this deployment accepts (${v.reason}): only its rules run (NOT_EVALUATED).`;
}
