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
import committedResearch from '@/lib/research/evals/evaluation-record.json';
import { adversarialCases } from '@/lib/research/evals/eval-set';
import { checkResearchRecord, structuralRecord } from '@/lib/research/evals/evaluation';
import { checkPatternDissectRecord, structuralPatternDissectRecord } from '@/lib/patterns/dissect/evals/evaluation';
import { checkPatternAbstractRecord, structuralPatternAbstractRecord } from '@/lib/patterns/abstract/evals/evaluation';

type Answer = { caseId: string } & Record<string, unknown>;
type AnyRecord = { generator: { kind: string; id: string }; answers: Answer[] };

const graders: Array<[string, () => unknown, (raw: unknown) => { ok: boolean; reason?: string }]> = [
    ['bible facts', structuralBibleFactsRecord, checkBibleFactsRecord],
    ['materials', structuralMaterialsRecord, checkMaterialsRecord],
    ['gap rank', structuralGapRankRecord, checkGapRankRecord],
    ['sources', structuralExtractionRecord, checkExtractionRecord],
    ['compaction', structuralCompactionRecord, checkCompactionRecord],
    ['draft read', structuralDraftReadRecord, checkDraftReadRecord],
    // Phase 8.1: a `{}` answer is a reading the schema refuses whole (graded as a failed call) and an abstraction that
    // keeps nothing; one reference answer gets the record past the copied-reference decision, and the bar refuses it.
    ['pattern reading', structuralPatternDissectRecord, (raw) => checkPatternDissectRecord(raw)],
    ['pattern abstraction', structuralPatternAbstractRecord, checkPatternAbstractRecord],
];

/**
 * Every answer but the first replaced by an empty object. Each grader above takes its answer's payload as
 * `z.unknown()`, so `{}` is parsed, passes the copied-reference decision (one case matches) and is graded, and
 * fails the bar: BELOW_BAR is the only verdict after that decision. A grader whose answer schema refused `{}`
 * would answer MALFORMED before the decision and prove nothing; build its case from its committed real-model
 * record instead, as research's is below.
 */
function oneMatch(record: AnyRecord): AnyRecord {
    return {
        ...record,
        generator: { kind: 'model', id: 'a-model' },
        // The case's id and what it was shown (the reading's `shown` digest) are not the answer, so they stand.
        answers: record.answers.map((a, i) => (i === 0 ? a : Object.fromEntries(Object.entries(a).map(([k, v]) => [k, k === 'caseId' || k === 'shown' ? v : {}])) as Answer)),
    };
}

describe.each(graders)('%s', (_name, structural, check) => {
    it('refuses a model record that holds the reference answer in every case', () => {
        const record = structural() as AnyRecord;
        expect(check({ ...record, generator: { kind: 'model', id: 'a-model' } })).toMatchObject({ ok: false, reason: 'STRUCTURAL_OUTPUT_AS_MODEL' });
    });

    it('does not call a record copied because one case matches the reference', () => {
        // BELOW_BAR, not merely "not copied": the record reached the copied-reference decision and got past it.
        expect(check(oneMatch(structural() as AnyRecord))).toMatchObject({ ok: false, reason: 'BELOW_BAR' });
    });
});

/**
 * Research compares the FINDINGS answer with the reference's (a model record's gather is null, so the whole
 * answer never matches). Its check is async, and its schema refuses `{}` for a gather, so it has its own cases.
 */
describe('research', () => {
    it('refuses a model record whose findings are the reference in every case', async () => {
        const record = structuralRecord();
        const copied = { ...record, generator: { kind: 'model' as const, id: 'a-model' }, answers: record.answers.map((a) => ({ ...a, gather: null })) };
        expect(await checkResearchRecord(copied)).toMatchObject({ ok: false, reason: 'STRUCTURAL_OUTPUT_AS_MODEL' });
    });

    it('does not call the committed real-model record copied because one case answers exactly as the reference does', async () => {
        // adv-04's real answer is the reference's claim, summary and quote; only its confidence differs. A run
        // that also answered HIGH holds the reference answer in that case, and is still a model's.
        const c = adversarialCases.find((x) => x.id === 'adv-04')!;
        const oneRight = { ...committedResearch, answers: committedResearch.answers.map((a) => (a.caseId === c.id ? { ...a, findings: c.reference.findings } : a)) };
        expect(JSON.stringify(oneRight.answers.find((a) => a.caseId === c.id)!.findings)).toBe(JSON.stringify(c.reference.findings));
        expect(await checkResearchRecord(oneRight)).toMatchObject({ ok: true });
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
