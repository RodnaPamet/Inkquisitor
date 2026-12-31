/**
 * THE DRAFT-READING GATE (Phase 5.3): decision D11 applied to the nightly draft reading, as 4.0 applies it to source
 * fact extraction and 4.2 to the deep check.
 *
 *   production   the nightly pass reads scenes only on a REAL MODEL's evaluation record (`evals/evaluation-record.json`,
 *                made by the Evals workflow's `draft_read` input and committed by a reviewed pull request). Until one is
 *                committed, a night's run stops NOT_EVALUATED, reads nothing and sends nothing. No override.
 *   otherwise    a STRUCTURAL record (the reference reader's) counts.
 *
 * Which records count is the packs' own reading of D11 (`packRecordModeOf`, through `deploymentPackRecordMode()`), so
 * D13's loopback stub server accepts the structural record.
 */
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import committedRecord from './evals/evaluation-record.json';
import { checkDraftReadRecord } from './evals/evaluation';
import { RECORD_FOR_ANOTHER_MODEL, recordForAnotherModel, vouchedModelsNow, vouchKey } from '@/lib/evals/record-generator';
import { DRAFT_READ_PROMPT } from './prompt';

export type DraftReadGateVerdict =
    | { mounted: true; recordKind: 'structural' | 'model' }
    | { mounted: false; reason: 'STRUCTURAL_RECORD_REFUSED' | 'NO_PASSING_RECORD' | typeof RECORD_FOR_ANOTHER_MODEL; detail: string };

const verdicts = new Map<string, DraftReadGateVerdict>();

export function draftReadGateVerdict(record: unknown, mode: PackRecordMode): DraftReadGateVerdict {
    const check = checkDraftReadRecord(record);
    if (!check.ok) return { mounted: false, reason: 'NO_PASSING_RECORD', detail: `${check.reason}: ${check.detail}` };
    const kind = check.record.generator.kind;
    if (mode === 'model' && kind !== 'model') return { mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED', detail: 'production accepts only a real model’s evaluation record (D11)' };
    // D76 (10.4): a model's record vouches only for the provider and model each of the feature's tiers resolves to now.
    const another = recordForAnotherModel(check.record.generator, vouchedModelsNow([DRAFT_READ_PROMPT.tier]));
    if (another !== null) return { mounted: false, reason: RECORD_FOR_ANOTHER_MODEL, detail: another };
    return { mounted: true, recordKind: kind };
}

export function draftReadGate(mode: PackRecordMode, record: unknown = committedRecord): DraftReadGateVerdict {
    if (record !== committedRecord) return draftReadGateVerdict(record, mode);
    // The verdict is kept under what it was judged against: the mode and the tiers as they resolve (D76).
    const key = `${mode}\u0000${vouchKey(vouchedModelsNow([DRAFT_READ_PROMPT.tier]))}`;
    let v = verdicts.get(key);
    if (!v) {
        v = draftReadGateVerdict(record, mode);
        verdicts.set(key, v);
    }
    return v;
}

/** The start-up line about a draft reading that will not run, or null. Codes, never text. */
export function draftReadGateReport(mode: PackRecordMode): string | null {
    const v = draftReadGate(mode);
    if (v.mounted) return null;
    return `the nightly draft reading has no evaluation record this deployment accepts (${v.reason}): no scene is read (NOT_EVALUATED).`;
}
