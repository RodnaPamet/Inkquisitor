/**
 * The copied-reference check (owner decision 2026-12-18): a model record is
 * refused STRUCTURAL_OUTPUT_AS_MODEL only when EVERY case holds the reference
 * answer. On a case with one right answer (a single correct ordering, an
 * adversarial case answered by keeping nothing) a correct model answer IS the
 * reference, so one match proves nothing about how the record was made.
 */
import { checkBibleFactsRecord, structuralBibleFactsRecord } from '@/lib/facts/evals/evaluation';
import { checkMaterialsRecord, structuralMaterialsRecord } from '@/lib/materials/evals/evaluation';
import { checkGapRankRecord, structuralGapRankRecord } from '@/lib/gap-hunt/evals/evaluation';
import { checkExtractionRecord, structuralExtractionRecord } from '@/lib/sources/evals/evaluation';
import { checkQuestionOrderRecord, structuralQuestionOrderRecord } from '@/lib/interview/question-order/evals/evaluation';
import { checkContinuityRecord, structuralContinuityRecord } from '@/lib/continuity/evals/evaluation';
import { checkCompactionRecord, structuralCompactionRecord } from '@/lib/interview/evals/compaction-evaluation';
import { checkDraftReadRecord, structuralDraftReadRecord } from '@/lib/draft-facts/evals/evaluation';

type Answer = { caseId: string } & Record<string, unknown>;
type AnyRecord = { generator: { kind: string; id: string }; answers: Answer[] };

const graders: Array<[string, () => unknown, (raw: unknown) => { ok: boolean; reason?: string }]> = [
    ['bible facts', structuralBibleFactsRecord, checkBibleFactsRecord],
    ['materials', structuralMaterialsRecord, checkMaterialsRecord],
    ['gap rank', structuralGapRankRecord, checkGapRankRecord],
    ['sources', structuralExtractionRecord, checkExtractionRecord],
    ['compaction', structuralCompactionRecord, checkCompactionRecord],
    ['draft read', structuralDraftReadRecord, checkDraftReadRecord],
];

/** Every answer but the first replaced by an empty object (what it answers is beside the point). */
function oneMatch(record: AnyRecord): AnyRecord {
    return {
        ...record,
        generator: { kind: 'model', id: 'a-model' },
        answers: record.answers.map((a, i) => (i === 0 ? a : Object.fromEntries(Object.entries(a).map(([k, v]) => [k, k === 'caseId' ? v : {}])) as Answer)),
    };
}

describe.each(graders)('%s', (_name, structural, check) => {
    it('refuses a model record that holds the reference answer in every case', () => {
        const record = structural() as AnyRecord;
        expect(check({ ...record, generator: { kind: 'model', id: 'a-model' } })).toMatchObject({ ok: false, reason: 'STRUCTURAL_OUTPUT_AS_MODEL' });
    });

    it('does not call a record copied because one case matches the reference', () => {
        const result = check(oneMatch(structural() as AnyRecord));
        expect(result.reason).not.toBe('STRUCTURAL_OUTPUT_AS_MODEL');
    });
});

/**
 * The sets whose answer carries no text (owner decision 2026-12-18): continuity's pairs and the tie-break's
 * ordering. A perfect model answers exactly as the reference does, so a model record holding the reference
 * answers passes; a structural record still has to be exactly the reference.
 */
describe.each([
    ['continuity', structuralContinuityRecord, checkContinuityRecord],
    ['question order', structuralQuestionOrderRecord, checkQuestionOrderRecord],
] as Array<[string, () => unknown, (raw: unknown) => { ok: boolean; reason?: string }]>)('%s (no text to copy)', (_name, structural, check) => {
    it('accepts a model record that answers every case as the reference does', () => {
        const record = structural() as AnyRecord;
        expect(check({ ...record, generator: { kind: 'model', id: 'a-model' } })).toMatchObject({ ok: true });
    });

    it('still refuses a structural record that is not the reference', () => {
        const record = structural() as AnyRecord;
        expect(check({ ...oneMatch(record), generator: record.generator })).toMatchObject({ ok: false, reason: 'STRUCTURAL_MISMATCH' });
    });
});
