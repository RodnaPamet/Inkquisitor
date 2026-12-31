/**
 * THE COMPACTION GATE (Phase 4.3, D29): decision D11 applied to the
 * rounds-summary call. Production compacts only on a REAL MODEL's evaluation
 * record (`evals/compaction-evaluation-record.json`); without one a long
 * session simply sends every round verbatim (the metric names
 * `NOT_EVALUATED`), as it does with compaction off. Development, test and D13's
 * loopback stub accept the structural record.
 */
import committedRecord from './evals/compaction-evaluation-record.json';
import { checkCompactionRecord } from './evals/compaction-evaluation';
import type { PackRecordMode } from './pack-records-config';
import { RECORD_FOR_ANOTHER_MODEL, recordForAnotherModel, vouchedModelsNow, vouchKey } from '@/lib/evals/record-generator';
import { COMPACTION_PROMPT } from './compaction-prompt';

export type CompactionGateVerdict = { mounted: true; recordKind: 'structural' | 'model' } | { mounted: false; reason: 'STRUCTURAL_RECORD_REFUSED' | 'NO_PASSING_RECORD' | typeof RECORD_FOR_ANOTHER_MODEL; detail: string };

const verdicts = new Map<string, CompactionGateVerdict>();

export function compactionGateVerdict(record: unknown, mode: PackRecordMode): CompactionGateVerdict {
    const check = checkCompactionRecord(record);
    if (!check.ok) return { mounted: false, reason: 'NO_PASSING_RECORD', detail: `${check.reason}: ${check.detail}` };
    if (mode === 'model' && check.record.generator.kind !== 'model') return { mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED', detail: 'production accepts only a real model’s evaluation record (D11)' };
    // D76 (10.4): a model's record vouches only for the provider and model each of the feature's tiers resolves to now.
    const another = recordForAnotherModel(check.record.generator, vouchedModelsNow([COMPACTION_PROMPT.tier]));
    if (another !== null) return { mounted: false, reason: RECORD_FOR_ANOTHER_MODEL, detail: another };
    return { mounted: true, recordKind: check.record.generator.kind };
}

export function compactionGate(mode: PackRecordMode, record: unknown = committedRecord): CompactionGateVerdict {
    if (record !== committedRecord) return compactionGateVerdict(record, mode);
    // The verdict is kept under what it was judged against: the mode and the tiers as they resolve (D76).
    const key = `${mode}\u0000${vouchKey(vouchedModelsNow([COMPACTION_PROMPT.tier]))}`;
    let v = verdicts.get(key);
    if (!v) {
        v = compactionGateVerdict(record, mode);
        verdicts.set(key, v);
    }
    return v;
}

/** The start-up line about a rounds summary that will not run, or null. Codes, never text. */
export function compactionGateReport(mode: PackRecordMode): string | null {
    const v = compactionGate(mode);
    if (v.mounted) return null;
    return `the rounds summary has no evaluation record this deployment accepts (${v.reason}): long sessions are sent uncompacted (NOT_EVALUATED).`;
}
