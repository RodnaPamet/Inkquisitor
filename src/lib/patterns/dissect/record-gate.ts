/**
 * THE READING GATE (Phase 8.1; D11, D54, D67, D91): decision D11 applied to the dissection, as 4.1 applies it to bible
 * fact extraction.
 *
 *   production   a work is read only on a REAL MODEL's evaluation record (`evals/evaluation-record.json`, made by the
 *                Evals workflow's `patterns` input and committed by a reviewed pull request). Until one is committed the
 *                usecase refuses PATTERN_DISSECT_NOT_EVALUATED before anything is sent. No override.
 *   otherwise    a STRUCTURAL record (the reference dissector's) counts.
 *
 * Which records count is the packs' own reading of D11 (`packRecordModeOf`, through `deploymentPackRecordMode()`), so
 * D13's loopback stub server accepts the structural record. A MOUNTED verdict carries the record's pin (D54: its format
 * and the SHA-256 of its canonical JSON), which the usecase writes into every candidate it assembles, so 8.2's review
 * reads which record a dissection was made under. The usecase reaches the gate through `PatternDissectionDeps.gate`
 * (`(domain) => patternDissectGate(mode, domain)`), never by importing it.
 *
 * The verdict replays every case (`evals/evaluation.ts`); it is cached per domain and mode for the committed record.
 * This module and everything it loads stay inside the record gate's inputs, load no SDK and price nothing
 * (`tests/guards/pattern-dissection-reach.test.ts`).
 */
import { createHash } from 'node:crypto';
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import type { PackRecordMode } from '@/lib/interview/pack-records-config';
import type { PatternDomain } from '../vocabulary';
import type { CandidateRecordPin } from './assemble';
import committedRecord from './evals/evaluation-record.json';
import { checkPatternDissectRecord, PATTERN_DISSECT_RECORD_FORMAT } from './evals/evaluation';
import { RECORD_FOR_ANOTHER_MODEL, recordForAnotherModel, vouchedModelsNow, vouchKey } from '@/lib/evals/record-generator';
import { PATTERN_DISSECT_PROMPTS } from './prompt';

export type PatternDissectGateVerdict =
    | { readonly mounted: true; readonly recordKind: 'structural' | 'model'; readonly record: CandidateRecordPin }
    | { readonly mounted: false; readonly reason: 'STRUCTURAL_RECORD_REFUSED' | 'NO_PASSING_RECORD' | typeof RECORD_FOR_ANOTHER_MODEL; readonly detail: string };

/** Each domain's committed record. A `Record` over the domains, so a domain added in 8.7 does not compile until it has one. */
export const PATTERN_DISSECT_RECORDS: { readonly [D in PatternDomain]: unknown } = { NARRATIVE: committedRecord };

/** A record's pin (D54): its format and the SHA-256 of its canonical JSON. */
export function patternDissectRecordPin(record: unknown): CandidateRecordPin {
    return { format: PATTERN_DISSECT_RECORD_FORMAT, hash: `sha256:${createHash('sha256').update(canonicalJsonStringify(record)).digest('hex')}` };
}

/** One record's verdict in a mode: refused when it does not pass its check, or when production is handed a structural record. */
export function patternDissectGateVerdict(record: unknown, mode: PackRecordMode, domain: PatternDomain = 'NARRATIVE'): PatternDissectGateVerdict {
    const check = checkPatternDissectRecord(record);
    if (!check.ok) return { mounted: false, reason: 'NO_PASSING_RECORD', detail: `${check.reason}: ${check.detail}` };
    const kind = check.record.generator.kind;
    if (mode === 'model' && kind !== 'model') return { mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED', detail: 'production accepts only a real model’s evaluation record (D11)' };
    // D76 (10.4): a model's record vouches only for the provider and model each of the feature's tiers resolves to now.
    const another = recordForAnotherModel(check.record.generator, vouchedModelsNow([PATTERN_DISSECT_PROMPTS[domain].tier]));
    if (another !== null) return { mounted: false, reason: RECORD_FOR_ANOTHER_MODEL, detail: another };
    return { mounted: true, recordKind: kind, record: patternDissectRecordPin(record) };
}

const verdicts = new Map<string, PatternDissectGateVerdict>();

/**
 * The gate for a domain in a mode (the mode first, as every caller holds it). With no record given it judges the
 * domain's committed record, once a process per domain and mode; a record given is judged afresh.
 */
export function patternDissectGate(mode: PackRecordMode, domain: PatternDomain = 'NARRATIVE', record?: unknown): PatternDissectGateVerdict {
    if (record !== undefined) return patternDissectGateVerdict(record, mode, domain);
    const key = `${domain}\u0000${mode}\u0000${vouchKey(vouchedModelsNow([PATTERN_DISSECT_PROMPTS[domain].tier]))}`;
    let v = verdicts.get(key);
    if (v === undefined) {
        v = patternDissectGateVerdict(PATTERN_DISSECT_RECORDS[domain], mode, domain);
        verdicts.set(key, v);
    }
    return v;
}

/** The start-up line about a reading that will not run, or null. Codes, never text. */
export function patternDissectGateReport(mode: PackRecordMode): string | null {
    const v = patternDissectGate(mode);
    if (v.mounted) return null;
    return `story-pattern reading has no evaluation record this deployment accepts (${v.reason}): the dissection refuses PATTERN_DISSECT_NOT_EVALUATED.`;
}
