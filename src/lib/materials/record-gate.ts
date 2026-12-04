/**
 * THE MATERIALS GATE (Phase 6.3, D40): decision D11 applied per material. Production drafts a material only on
 * a REAL MODEL's evaluation record whose cases for THAT material pass; otherwise drafting it is refused 503
 * MATERIAL_NOT_EVALUATED naming the material (its interview, edits and versions are untouched). Development and
 * test (and D13's loopback stub server) accept the structural record.
 */
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import committedRecord from './evals/evaluation-record.json';
import { checkMaterialRecordFor } from './evals/evaluation';
import { MATERIAL_KINDS, type MaterialKind } from './vocabulary';

export type MaterialGateVerdict =
    | { mounted: true; recordKind: 'structural' | 'model' }
    | { mounted: false; reason: 'STRUCTURAL_RECORD_REFUSED' | 'NO_PASSING_RECORD'; detail: string };

const verdicts = new Map<string, MaterialGateVerdict>();

export function materialGateVerdict(record: unknown, kind: MaterialKind, mode: PackRecordMode): MaterialGateVerdict {
    const check = checkMaterialRecordFor(record, kind);
    if (!check.ok) return { mounted: false, reason: 'NO_PASSING_RECORD', detail: `${check.reason}: ${check.detail}` };
    const recordKind = check.record.generator.kind;
    if (mode === 'model' && recordKind !== 'model') return { mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED', detail: 'production accepts only a real model’s evaluation record (D11)' };
    return { mounted: true, recordKind };
}

export function materialGate(kind: MaterialKind, mode: PackRecordMode, record: unknown = committedRecord): MaterialGateVerdict {
    if (record !== committedRecord) return materialGateVerdict(record, kind, mode);
    const key = `${kind}:${mode}`;
    let v = verdicts.get(key);
    if (!v) {
        v = materialGateVerdict(record, kind, mode);
        verdicts.set(key, v);
    }
    return v;
}

/** The start-up report: the materials this deployment refuses to draft, or null when every one mounts. */
export function materialsGateReport(mode: PackRecordMode): string | null {
    const refused = MATERIAL_KINDS.filter((kind) => !materialGate(kind, mode).mounted);
    if (refused.length === 0) return null;
    return `the submission materials have no evaluation record this deployment accepts for ${refused.join(', ')}: drafting them is refused (MATERIAL_NOT_EVALUATED).`;
}
