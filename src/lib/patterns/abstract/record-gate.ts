/**
 * THE ABSTRACTION GATE (Phase 8.1, D11, D67, D91): decision D11 applied to the abstraction, as 4.1 applies it to bible
 * fact extraction.
 *
 *   production   a work is abstracted only on a REAL MODEL's evaluation record (`evals/evaluation-record.json`, made by
 *                the Evals workflow's `patterns` input and committed by a reviewed pull request). Until one is committed,
 *                the usecase refuses PATTERN_ABSTRACT_NOT_EVALUATED before anything is sent. No override.
 *   otherwise    a STRUCTURAL record (the reference abstracter's) counts.
 *
 * Which records count is the packs' own reading of D11 (`packRecordModeOf`, through `deploymentPackRecordMode()`), so
 * D13's loopback stub server accepts the structural record. The verdict replays every case through the product's own
 * steps under a whole-record budget (`evals/evaluation.ts`), cached per mode here and by the record's content for the
 * process there. This module imports `src/lib` only, and never the model seam.
 */
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import committedRecord from './evals/evaluation-record.json';
import { checkPatternAbstractRecord } from './evals/evaluation';
import { RECORD_FOR_ANOTHER_MODEL, recordForAnotherModel, vouchedModelsNow, vouchKey } from '@/lib/evals/record-generator';
import { PATTERN_ABSTRACT_PROMPT } from './prompt';

export type PatternAbstractGateVerdict =
    | { mounted: true; recordKind: 'structural' | 'model' }
    | { mounted: false; reason: 'STRUCTURAL_RECORD_REFUSED' | 'NO_PASSING_RECORD' | typeof RECORD_FOR_ANOTHER_MODEL; detail: string };

const verdicts = new Map<string, PatternAbstractGateVerdict>();

export function patternAbstractGateVerdict(record: unknown, mode: PackRecordMode): PatternAbstractGateVerdict {
    const check = checkPatternAbstractRecord(record);
    if (!check.ok) return { mounted: false, reason: 'NO_PASSING_RECORD', detail: `${check.reason}: ${check.detail}` };
    const kind = check.record.generator.kind;
    if (mode === 'model' && kind !== 'model') return { mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED', detail: 'production accepts only a real model’s evaluation record (D11)' };
    // D76 (10.4): a model's record vouches only for the provider and model each of the feature's tiers resolves to now.
    const another = recordForAnotherModel(check.record.generator, vouchedModelsNow([PATTERN_ABSTRACT_PROMPT.tier]));
    if (another !== null) return { mounted: false, reason: RECORD_FOR_ANOTHER_MODEL, detail: another };
    return { mounted: true, recordKind: kind };
}

export function patternAbstractGate(mode: PackRecordMode, record: unknown = committedRecord): PatternAbstractGateVerdict {
    if (record !== committedRecord) return patternAbstractGateVerdict(record, mode);
    // The verdict is kept under what it was judged against: the mode and the tiers as they resolve (D76).
    const key = `${mode}\u0000${vouchKey(vouchedModelsNow([PATTERN_ABSTRACT_PROMPT.tier]))}`;
    let v = verdicts.get(key);
    if (!v) {
        v = patternAbstractGateVerdict(record, mode);
        verdicts.set(key, v);
    }
    return v;
}

/** The start-up line about an abstraction that will not run, or null. Codes, never text. */
export function patternAbstractGateReport(mode: PackRecordMode): string | null {
    const v = patternAbstractGate(mode);
    if (v.mounted) return null;
    return `pattern abstraction has no evaluation record this deployment accepts (${v.reason}): no work is abstracted (PATTERN_ABSTRACT_NOT_EVALUATED).`;
}
