import { factCaseDetail } from '@/lib/sources/evals/case-detail';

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
