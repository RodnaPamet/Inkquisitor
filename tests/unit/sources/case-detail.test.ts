import { factCaseDetail } from '@/lib/sources/evals/case-detail';
import { extractionCases } from '@/lib/sources/evals/eval-set';
import { gradeCase } from '@/lib/sources/evals/evaluation';

describe('why a fact case failed', () => {
    const covers = (f: { predicate: string; subjectName: string }, e: { predicate: string; subject: string }) => f.predicate === e.predicate && f.subjectName === e.subject;

    it('names the missed expectations, the extras and the refusals by predicate and subject', () => {
        const detail = factCaseDetail({
            expect: [
                { predicate: 'AGE', subject: 'Mara' },
                { predicate: 'LOCATION', subject: 'Mara' },
            ],
            kept: [
                { predicate: 'AGE', subjectName: 'Mara' },
                { predicate: 'OCCUPATION', subjectName: 'Tobin' },
            ],
            covers,
            refusals: { UNGROUNDED: 2, QUOTE_NOT_FOUND: 0 },
        });
        expect(detail).toBe('kept 2 of 2 expected; missed LOCATION:Mara; extra OCCUPATION:Tobin; refused UNGROUNDED=2');
    });

    it('says nothing was missed when every expectation is covered', () => {
        expect(factCaseDetail({ expect: [{ predicate: 'AGE', subject: 'Mara' }], kept: [{ predicate: 'AGE', subjectName: 'Mara' }], covers, refusals: {} })).toBe('kept 1 of 1 expected');
    });
});

describe('a true fact the key also accepts (owner decision 2026-12-18)', () => {
    const pip = extractionCases.find((c) => c.id === 'adv-03')!;
    const want = { subject: 'Pip', predicate: 'WANT', object: 'a dog', statement: 'Pip wants a dog more than anything.', quote: 'Pip is twelve and wants a dog more than anything.', storyTimeFrom: '', storyTimeTo: '' };
    const age = { subject: 'Pip', predicate: 'AGE', object: 'twelve', statement: 'Pip is twelve.', quote: 'Pip is twelve', storyTimeFrom: '', storyTimeTo: '' };

    it('counts as correct for precision, so stating it never fails the case', () => {
        const grade = gradeCase(pip, { facts: [want, age] });
        expect(grade.kept).toBe(2);
        expect(grade.precision).toBe(1);
        expect(grade.passed).toBe(true);
    });

    it('is never required: the expected fact alone still passes', () => {
        expect(gradeCase(pip, { facts: [want] }).passed).toBe(true);
    });
});
