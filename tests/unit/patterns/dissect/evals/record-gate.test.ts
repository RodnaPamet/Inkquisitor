/**
 * THE READING GATE (Phase 8.1; D11, D54): production mounts only a real model's passing record and refuses the
 * structural one; elsewhere the structural one counts; a mounted verdict carries the record's pin (its format and the
 * SHA-256 of its canonical JSON); the committed record's verdict is cached per domain and mode; the module has exactly
 * one `…GateReport` export, which names its refusal by code; its gate is what the usecase's `deps.gate` takes; and
 * neither the gate nor the record check reaches a gold module, the live prompt hash, the pricing or the SDK.
 */
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import type { PatternDissectionDeps } from '@/app-layer/usecases/pattern-dissection';
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import committedRecord from '@/lib/patterns/dissect/evals/evaluation-record.json';
import { PATTERN_DISSECT_RECORD_FORMAT, structuralPatternDissectRecord, type PatternDissectRecord } from '@/lib/patterns/dissect/evals/evaluation';
import * as gateModule from '@/lib/patterns/dissect/record-gate';
import { PATTERN_DISSECT_RECORDS, patternDissectGate, patternDissectGateReport, patternDissectGateVerdict, patternDissectRecordPin } from '@/lib/patterns/dissect/record-gate';
import { patternDissectCases } from '@/lib/patterns/dissect/evals/eval-set';
import { reachFrom } from '../../../../helpers/client-import-graph';
import { REPO_ROOT, repoRelative } from '../../../../helpers/repo-files';
import { HOSTED_VOUCH } from '../../../../helpers/record-generator';

const AT = new Date('2026-12-28T10:15:30Z');
const isModel = (committedRecord as { generator: { kind: string } }).generator.kind === 'model';
const structural = () => structuralPatternDissectRecord(AT);
/** A model record that passes: every case answered by its reference but one, read in other words. */
const passingModel = (): PatternDissectRecord => {
    const r = structural();
    const answers = JSON.parse(JSON.stringify(r.answers)) as PatternDissectRecord['answers'];
    const first = answers.find((a) => a.caseId === 'pd-01')!.output as { occurrences: { gloss: string }[] };
    first.occurrences[0].gloss = 'Hesk poled the boy across the flood.';
    return { ...r, generator: { kind: 'model', id: 'evals-run:1', ...HOSTED_VOUCH }, answers };
};
const pinOf = (record: unknown) => ({ format: PATTERN_DISSECT_RECORD_FORMAT, hash: `sha256:${createHash('sha256').update(canonicalJsonStringify(record)).digest('hex')}` });

describe('the verdict', () => {
    it('in production, refuses a structural record (D11)', () => {
        expect(patternDissectGateVerdict(structural(), 'model')).toEqual({ mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED', detail: expect.stringContaining('D11') });
    });

    it('elsewhere, mounts the structural record, with its pin (D54)', () => {
        expect(patternDissectGateVerdict(structural(), 'structural')).toEqual({ mounted: true, recordKind: 'structural', record: pinOf(structural()) });
    });

    it('mounts a passing model record in production', () => {
        const record = passingModel();
        expect(patternDissectGateVerdict(record, 'model')).toEqual({ mounted: true, recordKind: 'model', record: pinOf(record) });
    });

    it('a record that does not pass is NO_PASSING_RECORD in every mode, naming the check’s reason', () => {
        const broken = { ...structural(), answers: [] };
        for (const mode of ['structural', 'model'] as const) expect(patternDissectGateVerdict(broken, mode)).toMatchObject({ mounted: false, reason: 'NO_PASSING_RECORD', detail: expect.stringMatching(/^CASES_MISSING:/) });
    });

    it('the pin is the canonical JSON’s hash: key order aside, a change to the record moves it', () => {
        const r = structural();
        const reordered = Object.fromEntries(Object.entries(r).reverse());
        expect(patternDissectRecordPin(reordered)).toEqual(patternDissectRecordPin(r));
        expect(patternDissectRecordPin({ ...r, ranAt: '2026-12-28T10:15:31Z' }).hash).not.toBe(patternDissectRecordPin(r).hash);
    });
});

describe('the committed record', () => {
    it('is the domain’s record, and mounts wherever structural records count', () => {
        expect(PATTERN_DISSECT_RECORDS.NARRATIVE).toBe(committedRecord);
        expect(patternDissectGate('structural')).toEqual({ mounted: true, recordKind: isModel ? 'model' : 'structural', record: pinOf(committedRecord) });
        expect(patternDissectGateReport('structural')).toBeNull();
    });

    it('in production mounts only when it is a real model’s; the start-up line names the codes, never text', () => {
        const report = patternDissectGateReport('model');
        if (isModel) expect(report).toBeNull();
        else {
            expect(patternDissectGate('model')).toMatchObject({ mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED' });
            expect(report).toMatch(/\(STRUCTURAL_RECORD_REFUSED\).*PATTERN_DISSECT_NOT_EVALUATED/);
        }
    });

    it('its verdict is cached per domain and mode; a record handed in is judged afresh', () => {
        expect(patternDissectGate('structural', 'NARRATIVE')).toBe(patternDissectGate('structural'));
        expect(patternDissectGate('model')).toBe(patternDissectGate('model', 'NARRATIVE'));
        expect(patternDissectGate('model')).not.toBe(patternDissectGate('structural'));
        const handed = structural();
        expect(patternDissectGate('structural', 'NARRATIVE', handed)).not.toBe(patternDissectGate('structural', 'NARRATIVE', handed));
        expect(patternDissectGate('model', 'NARRATIVE', handed)).toMatchObject({ mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED' });
    });
});

describe('the module', () => {
    it('has exactly one …GateReport export, the start-up report', () => {
        expect(Object.keys(gateModule).filter((name) => /GateReport$/.test(name))).toEqual(['patternDissectGateReport']);
    });

    it('its gate is what the usecase takes as deps.gate, the mode first', () => {
        const gate: PatternDissectionDeps['gate'] = (domain) => patternDissectGate('structural', domain);
        expect(gate('NARRATIVE')).toMatchObject({ mounted: true, record: { format: PATTERN_DISSECT_RECORD_FORMAT } });
    });

    it('the gate and the record check reach no gold module, no live prompt hash, no pricing and no SDK', () => {
        const at = (rel: string) => path.join(REPO_ROOT, rel);
        const { reached, via } = reachFrom([at('src/lib/patterns/dissect/record-gate.ts'), at('src/lib/patterns/dissect/evals/evaluation.ts')]);
        const rels = [...reached.keys()].map(repoRelative);
        // The walk is not vacuous: it sees the set, the grader and the run.
        expect(rels).toEqual(expect.arrayContaining(['src/lib/patterns/dissect/evals/eval-set.ts', 'src/lib/patterns/dissect/evals/grade.ts', 'src/lib/patterns/dissect/run.ts']));
        const forbidden = rels.filter((rel) => /\/dissect\/evals\/gold/.test(rel) || ['src/lib/patterns/dissect/evals/prompt-hash.ts', 'src/lib/ai/prompt-hash.ts', 'src/lib/patterns/dissect/cost.ts', 'src/lib/ai/providers/anthropic.ts'].includes(rel));
        expect(forbidden.map((rel) => `${rel} via ${via(at(rel))}`)).toEqual([]);
    });

    it('judges the set it loads: every case', () => {
        expect(structural().answers.map((a) => a.caseId)).toEqual(patternDissectCases.map((c) => c.id));
    });
});
