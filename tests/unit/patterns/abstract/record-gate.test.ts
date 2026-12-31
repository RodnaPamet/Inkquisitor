/**
 * The abstraction gate (Phase 8.1, ABSTRACT; D11): production mounts only a real model's passing record; elsewhere the
 * structural one counts; the start-up line names the refusal by code; the committed record's verdict is cached per mode.
 */
import committed from '@/lib/patterns/abstract/evals/evaluation-record.json';
import { structuralPatternAbstractRecord } from '@/lib/patterns/abstract/evals/evaluation';
import { patternAbstractGate, patternAbstractGateReport, patternAbstractGateVerdict } from '@/lib/patterns/abstract/record-gate';

const isModel = (committed as { generator: { kind: string } }).generator.kind === 'model';

describe('the abstraction gate', () => {
    it('mounts the committed record wherever structural records count', () => {
        expect(patternAbstractGate('structural')).toMatchObject({ mounted: true });
        expect(patternAbstractGateReport('structural')).toBeNull();
    });

    it('in production, mounts it only when it is a real model’s; the start-up line names the code, never text', () => {
        const report = patternAbstractGateReport('model');
        if (isModel) expect(report).toBeNull();
        else {
            expect(patternAbstractGate('model')).toMatchObject({ mounted: false, reason: 'STRUCTURAL_RECORD_REFUSED' });
            expect(report).toMatch(/\(STRUCTURAL_RECORD_REFUSED\).*PATTERN_ABSTRACT_NOT_EVALUATED/);
        }
    });

    it('a record that does not pass is NO_PASSING_RECORD in every mode, naming the check’s reason', () => {
        const broken = { ...structuralPatternAbstractRecord(), answers: [] };
        for (const mode of ['structural', 'model'] as const) expect(patternAbstractGateVerdict(broken, mode)).toMatchObject({ mounted: false, reason: 'NO_PASSING_RECORD', detail: expect.stringMatching(/^CASES_MISSING:/) });
    });

    it('the committed record’s verdict is cached per mode; any other record is judged as given', () => {
        expect(patternAbstractGate('structural')).toBe(patternAbstractGate('structural'));
        expect(patternAbstractGate('structural', { nope: true })).toMatchObject({ mounted: false, reason: 'NO_PASSING_RECORD' });
    });
});
