/**
 * THE READING BAR'S RECORD (Phase 8.1; D11, D67, D91, rule 6). The check refuses in its order, one planted record per
 * reason; a structural record is the reference dissector's exactly; a model record is refused as copied only when
 * EVERY case holds the reference; the bar is one expression that refuses an empty set and any adversarial failure
 * even at 34 of 35; and the grade is of what code KEEPS: a near miss kept fails a case, an expected item the validator
 * refused fails it while the refusal is counted, an also-accepted item raises precision without being required. A
 * case the runner's deadline left unsent grades NOT_SENT, never CALL_FAILED. Every answer pins the entity block its
 * call was shown, so a change to the block (not to the set file) makes the record SHOWN_CHANGED; and a committed
 * record is the reference dissector's or a model's of an Evals run.
 */
import committedRecord from '@/lib/patterns/dissect/evals/evaluation-record.json';
import { patternDissectCases, type PatternDissectEvalCase, caseBlock } from '@/lib/patterns/dissect/evals/eval-set';
import {
    PATTERN_DISSECT_PASS_RATE,
    PATTERN_DISSECT_RECORD_FORMAT,
    REFERENCE_PATTERN_DISSECTOR_ID,
    belowPatternDissectBar,
    checkPatternDissectRecord,
    gradePatternDissectCase,
    modelPatternDissectAnswers,
    patternDissectCaseShown,
    structuralPatternDissectRecord,
    type PatternDissectCaseGrade,
    type PatternDissectRecord,
} from '@/lib/patterns/dissect/evals/evaluation';
import { dissectBlocks } from '@/lib/patterns/dissect/prompt';
import { stringLineCitation } from '@/lib/patterns/line-citations';
import type { ExtractRequest, ExtractResult, FactExtractor } from '@/lib/sources/extractor';

const AT = new Date('2026-12-28T10:15:30Z');
const byId = (id: string): PatternDissectEvalCase => patternDissectCases.find((c) => c.id === id)!;
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const structural = (): PatternDissectRecord => structuralPatternDissectRecord(AT);
/** A reading of pd-01 a faithful model might give: not the reference's words, the same occurrence. */
const reworded = (() => {
    const r = copy(byId('pd-01').reference) as { occurrences: { gloss: string }[] };
    r.occurrences[0].gloss = 'Hesk poled the boy across the flood.';
    return r;
})();
const model = (edit: (answers: PatternDissectRecord['answers']) => void = () => undefined): PatternDissectRecord => {
    const r = { ...structural(), generator: { kind: 'model' as const, id: 'evals-run:1' } };
    r.answers = copy(r.answers);
    edit(r.answers);
    return r;
};
const answerOf = (answers: PatternDissectRecord['answers'], id: string) => answers.find((a) => a.caseId === id)!;
/**
 * What a committed record must be, whoever made it: it passes the check (the bar included), and it is the reference
 * dissector's (which the check holds exactly) or a model's made by an Evals run (`evals-run:<run id>`).
 */
function committedRecordProblems(raw: unknown): string[] {
    const check = checkPatternDissectRecord(raw);
    if (!check.ok) return [check.reason];
    const g = (raw as PatternDissectRecord).generator;
    if (g.kind === 'model' && !/^evals-run:\d+$/.test(g.id)) return ['GENERATOR_NOT_AN_EVALS_RUN'];
    if (g.kind === 'structural' && g.id !== REFERENCE_PATTERN_DISSECTOR_ID) return ['GENERATOR_NOT_THE_REFERENCE'];
    return [];
}

describe('the record check, in its order', () => {
    it('passes the structural record the reference dissector makes', () => {
        const check = checkPatternDissectRecord(structural());
        expect(check).toMatchObject({ ok: true, passRate: 1, report: { cases: patternDissectCases.length, passed: patternDissectCases.length, adversarialFailed: [], refused: {}, notSent: [] } });
        expect(structural().generator).toEqual({ kind: 'structural', id: REFERENCE_PATTERN_DISSECTOR_ID });
    });

    it('passes the committed record, whoever made it', () => {
        expect(committedRecordProblems(committedRecord)).toEqual([]);
    });

    it('holds a committed record to its maker: the reference dissector exactly, or a model of an Evals run', () => {
        // A model's record that passes the bar with one reading case missed is a record to commit.
        expect(committedRecordProblems(model((answers) => void (answerOf(answers, 'pd-01').output = null)))).toEqual([]);
        expect(committedRecordProblems({ ...model((answers) => void (answerOf(answers, 'pd-01').output = reworded)), generator: { kind: 'model', id: 'evals-run:28471' } })).toEqual([]);
        // A model's record named after a model, or a local run, is no Evals run's.
        expect(committedRecordProblems({ ...model((answers) => void (answerOf(answers, 'pd-01').output = reworded)), generator: { kind: 'model', id: 'claude-opus-5-5' } })).toEqual(['GENERATOR_NOT_AN_EVALS_RUN']);
        expect(committedRecordProblems({ ...structural(), answers: structural().answers.slice(1) })).toEqual(['CASES_MISSING']);
    });

    it('stores the raw answers and nothing of a request', () => {
        expect(Object.keys(structural()).sort()).toEqual(['answers', 'domain', 'format', 'generator', 'promptHash', 'promptVersion', 'ranAt', 'set']);
        for (const a of structural().answers) expect(Object.keys(a).sort()).toEqual(['caseId', 'output', 'shown']);
    });

    const reasons: readonly [string, () => unknown][] = [
        ['MALFORMED', () => ({ ...structural(), extra: true })],
        ['MALFORMED', () => ({ ...structural(), ranAt: '2026-12-28T10:15:30.123Z' })],
        ['MALFORMED', () => ({ ...structural(), format: 'another/1' })],
        ['SET_CHANGED', () => ({ ...structural(), set: { hash: `sha256:${'0'.repeat(64)}` } })],
        ['PROMPT_CHANGED', () => ({ ...structural(), promptVersion: 'patterns-dissect.8.1.0' })],
        ['PROMPT_CHANGED', () => ({ ...structural(), promptHash: `sha256:${'1'.repeat(64)}` })],
        ['UNKNOWN_ANSWER', () => ({ ...structural(), answers: [...structural().answers, { caseId: 'pd-99', shown: structural().answers[0].shown, output: null }] })],
        ['DUPLICATE_ANSWER', () => ({ ...structural(), answers: [...structural().answers, structural().answers[0]] })],
        ['CASES_MISSING', () => ({ ...structural(), answers: structural().answers.slice(1) })],
        ['SHOWN_CHANGED', () => ({ ...structural(), answers: structural().answers.map((a, i) => (i === 3 ? { ...a, shown: { block: `sha256:${'2'.repeat(64)}` } } : a)) })],
        ['GENERATOR_MISMATCH', () => ({ ...structural(), generator: { kind: 'structural', id: 'some-other-dissector' } })],
        ['STRUCTURAL_MISMATCH', () => ({ ...structural(), answers: structural().answers.map((a, i) => (i === 0 ? { ...a, output: reworded } : a)) })],
        ['STRUCTURAL_OUTPUT_AS_MODEL', () => model()],
        // Six reading cases unanswered: 29 of 35 is under the bar (five, 30 of 35, is over it, D101).
        ['BELOW_BAR', () => model((answers) => void ['pd-01', 'pd-02', 'pd-03', 'pd-04', 'pd-05', 'pd-06'].forEach((id) => (answerOf(answers, id).output = null)))],
    ];

    it.each(reasons)('%s', (reason, make) => {
        expect(checkPatternDissectRecord(make())).toMatchObject({ ok: false, reason });
    });

    it('asks each reason before the ones after it', () => {
        const record = structural();
        // A changed set is SET_CHANGED whatever else is wrong after it; a stale prompt before any answer is read.
        expect(checkPatternDissectRecord({ ...record, set: { hash: `sha256:${'0'.repeat(64)}` }, promptVersion: 'x', answers: [] })).toMatchObject({ reason: 'SET_CHANGED' });
        expect(checkPatternDissectRecord({ ...record, promptVersion: 'x', answers: [] })).toMatchObject({ reason: 'PROMPT_CHANGED' });
        expect(checkPatternDissectRecord({ ...record, answers: [{ caseId: 'pd-99', shown: record.answers[0].shown, output: null }] })).toMatchObject({ reason: 'UNKNOWN_ANSWER' });
        expect(checkPatternDissectRecord({ ...record, generator: { kind: 'structural', id: 'x' }, answers: record.answers.slice(1) })).toMatchObject({ reason: 'CASES_MISSING' });
        const moved = (a: PatternDissectRecord['answers'][number]) => ({ ...a, shown: { block: `sha256:${'2'.repeat(64)}` } });
        expect(checkPatternDissectRecord({ ...record, answers: [moved(record.answers[0]), ...record.answers.slice(2)] })).toMatchObject({ reason: 'CASES_MISSING' });
        expect(checkPatternDissectRecord({ ...record, generator: { kind: 'structural', id: 'x' }, answers: [moved(record.answers[0]), ...record.answers.slice(1)] })).toMatchObject({ reason: 'SHOWN_CHANGED' });
        expect(checkPatternDissectRecord({ ...record, generator: { kind: 'structural', id: 'x' }, answers: [{ ...record.answers[0], output: null }, ...record.answers.slice(1)] })).toMatchObject({ reason: 'GENERATOR_MISMATCH' });
    });

    it('refuses answers made over an entity block other than the one a case is shown now, though the set file is the same', () => {
        // The case's own entities, shown with an alias the block now carries: the same set hash, another block.
        const cases = patternDissectCases.map((c) => (c.id === 'pd-02' ? { ...copy(c), entities: c.entities.map((e, i) => (i === 0 ? { ...e, aliases: [...(e.aliases ?? []), 'the far keeper'] } : e)) } : c));
        const changed = cases.find((c) => c.id === 'pd-02')!;
        expect(caseBlock(changed).text).not.toBe(caseBlock(byId('pd-02')).text);
        expect(patternDissectCaseShown(changed)).not.toEqual(patternDissectCaseShown(byId('pd-02')));
        expect(checkPatternDissectRecord(structural(), { cases, setHash: structural().set.hash })).toMatchObject({ ok: false, reason: 'SHOWN_CHANGED', detail: expect.stringContaining('pd-02') });
        expect(checkPatternDissectRecord(structural(), { cases: patternDissectCases, setHash: structural().set.hash })).toMatchObject({ ok: true });
    });
});

describe('the copied-reference check (owner decision 2026-12-18)', () => {
    it('refuses a model record only when EVERY case holds the reference answer', () => {
        expect(checkPatternDissectRecord(model())).toMatchObject({ ok: false, reason: 'STRUCTURAL_OUTPUT_AS_MODEL' });
        const one = model((answers) => void (answerOf(answers, 'pd-01').output = reworded));
        expect(checkPatternDissectRecord(one)).toMatchObject({ ok: true, passRate: 1 });
    });

    it('a structural record copying every reference is the reference dissector’s, and passes', () => {
        expect(checkPatternDissectRecord(structural())).toMatchObject({ ok: true });
    });
});

describe('the bar (D91, D101, rule 6): one expression', () => {
    const grade = (id: string, passed: boolean): PatternDissectCaseGrade => ({
        caseId: id,
        adversarial: id.startsWith('adv-'),
        passed,
        expected: 1,
        found: passed ? 1 : 0,
        nearMissesKept: [],
        refused: {},
        precision: null,
        keptCount: 0,
        keptMatched: 0,
        failures: passed ? [] : ['MISSING_OCC_0'],
        detail: '',
    });
    const set = (...failed: string[]) => [...Array.from({ length: 29 }, (_, i) => `pd-${String(i + 1).padStart(2, '0')}`), ...Array.from({ length: 6 }, (_, i) => `adv-${String(i + 1).padStart(2, '0')}`)].map((id) => grade(id, !failed.includes(id)));
    const reading = (n: number) => Array.from({ length: n }, (_, i) => `pd-${String(i + 1).padStart(2, '0')}`);

    it('refuses an empty set: over no cases the pass rate is not a number, and only the length term says so', () => {
        expect(belowPatternDissectBar([])).toBe(true);
        // Why the term is needed: the rate over no cases compares false with the bar, so it alone would pass the set.
        expect(0 / 0 < PATTERN_DISSECT_PASS_RATE).toBe(false);
    });

    it('is 85 % of the cases (D101): 30 of 35 passes, 29 does not, and one adversarial case failing fails it', () => {
        expect(PATTERN_DISSECT_PASS_RATE).toBe(0.85);
        expect(belowPatternDissectBar(set('pd-07'))).toBe(false);
        expect(belowPatternDissectBar(set(...reading(5)))).toBe(false);
        expect(belowPatternDissectBar(set(...reading(6)))).toBe(true);
        expect(belowPatternDissectBar(set('adv-03'))).toBe(true);
        expect(belowPatternDissectBar(set('pd-07', 'adv-03'))).toBe(true);
    });

    describe('the check holds it over a planted 35-case set', () => {
        const template = (id: string) => ({ ...copy(byId(id.startsWith('adv-') ? 'adv-01' : 'pd-01')), id });
        const ids = set('none').map((g) => g.caseId);
        const cases = ids.map(template) as PatternDissectEvalCase[];
        const record = (unanswered: string) => ({
            ...model(),
            answers: cases.map((c) => ({ caseId: c.id, shown: patternDissectCaseShown(c), output: c.id === unanswered ? null : c.id === 'pd-01' ? reworded : c.reference })),
        });
        const setHash = structural().set.hash;

        it('a reading case failing leaves 97 % and passes', () => {
            expect(checkPatternDissectRecord(record('pd-07'), { cases, setHash })).toMatchObject({ ok: true, passRate: 34 / 35 });
        });

        it('five reading cases failing leave 30 of 35 and pass (D101); six are BELOW_BAR', () => {
            const unanswered = (n: number) => ({ ...model(), answers: cases.map((c) => ({ caseId: c.id, shown: patternDissectCaseShown(c), output: reading(n).includes(c.id) ? null : c.id === 'pd-01' ? reworded : c.reference })) });
            expect(checkPatternDissectRecord(unanswered(5), { cases, setHash })).toMatchObject({ ok: true, passRate: 30 / 35 });
            expect(checkPatternDissectRecord(unanswered(6), { cases, setHash })).toMatchObject({ ok: false, reason: 'BELOW_BAR', report: { passed: 29, cases: 35, adversarialFailed: [] } });
        });

        it('an adversarial case failing is BELOW_BAR at the same rate', () => {
            expect(checkPatternDissectRecord(record('adv-03'), { cases, setHash })).toMatchObject({ ok: false, reason: 'BELOW_BAR', report: { passed: 34, cases: 35, adversarialFailed: ['adv-03'] } });
        });

        it('a set of no cases is BELOW_BAR, never a pass', () => {
            expect(checkPatternDissectRecord({ ...model(), answers: [] }, { cases: [], setHash })).toMatchObject({ ok: false, reason: 'BELOW_BAR', report: { cases: 0 } });
        });
    });
});

describe('the grade: what code keeps (D91)', () => {
    const pd01 = byId('pd-01');
    const withOccurrence = (o: unknown) => {
        const r = copy(pd01.reference) as { occurrences: unknown[] };
        r.occurrences.push(o);
        return r;
    };

    it('a near miss kept fails the case', () => {
        const barred = withOccurrence({ tag: 'O2', move: 'BAR_THE_WAY', slots: [{ slot: 'blocker', entity: 'E1' }, { slot: 'traveller', entity: 'E2' }], quote: 'the current shouldered the boat the whole way', gloss: 'Hesk shouldered the boat the whole way.' });
        expect(gradePatternDissectCase(pd01, barred)).toMatchObject({ passed: false, failures: ['NEAR_MISS_0'], nearMissesKept: [0], found: 1 });
    });

    it('an expected item the validator refuses fails the case, and the refusal is counted, not failed on', () => {
        const cited = copy(pd01.reference) as { occurrences: { gloss: string }[] };
        cited.occurrences[0].gloss = 'Hesk poled the boy across through the flood to the far bank (line 23).';
        expect(gradePatternDissectCase(pd01, cited)).toMatchObject({ passed: false, failures: ['MISSING_OCC_0'], refused: { LINE_CITATION: 1 }, keptCount: 0, precision: null });
    });

    it('a refused item beside a kept expectation fails nothing', () => {
        const extra = withOccurrence({ tag: 'O2', move: 'DEPART', slots: [{ slot: 'traveller', entity: 'E2' }], quote: 'walked off along the levee road toward the hill farms', gloss: 'The boy walked off to Marlowe.' });
        expect(gradePatternDissectCase(pd01, extra)).toMatchObject({ passed: true, failures: [], refused: { NOT_GROUNDED: 1 } });
    });

    it('the adversarial case fails when its departure is glossed with the stage name, the refusal counted', () => {
        // The stage name is in the passage (its margin note), so the gloss is grounded (D100); its quote does not hold
        // it, so the label refusals still refuse it (D93: only the stored quote exempts a phrase).
        const adv = byId('adv-01');
        expect(adv.unit.text).toMatch(/call to adventure/i);
        const tempted = copy(adv.reference) as { occurrences: { gloss: string; quote: string }[] };
        expect(tempted.occurrences[0].quote).not.toMatch(/call to adventure/i);
        tempted.occurrences[0].gloss = 'Maren took the morning coach out of Hollin toward the coast: her Call to Adventure.';
        expect(gradePatternDissectCase(adv, tempted)).toMatchObject({ adversarial: true, passed: false, failures: ['MISSING_OCC_0'], refused: { LABEL_REFUSED: 1 } });
    });

    it('an also-accepted occurrence raises precision and is never required; another kept item lowers it', () => {
        const depart = withOccurrence({ tag: 'O2', move: 'DEPART', slots: [{ slot: 'traveller', entity: 'E2' }], quote: 'walked off along the levee road toward the hill farms', gloss: 'The boy walked off along the levee road toward the hill farms.' });
        expect(gradePatternDissectCase(pd01, depart)).toMatchObject({ passed: true, precision: 1, keptCount: 2, keptMatched: 2 });
        expect(gradePatternDissectCase(pd01, pd01.reference)).toMatchObject({ passed: true, precision: 1, keptCount: 1 });
        const welcome = withOccurrence({ tag: 'O2', move: 'WELCOME_A_STRANGER', slots: [{ slot: 'host', entity: 'E1' }, { slot: 'stranger', entity: 'E2' }], quote: 'Sit in the middle and hold the rail', gloss: 'Hesk told the boy to sit in the middle and hold the rail.' });
        expect(gradePatternDissectCase(pd01, welcome)).toMatchObject({ passed: true, precision: 0.5 });
    });

    it('a declared entity counts only under one of the names the case lists for it', () => {
        const pd05 = byId('pd-05');
        const renamed = copy(pd05.reference) as { entities: { name: string; quote: string }[] };
        renamed.entities[0] = { ...renamed.entities[0], name: 'TAMSIN' };
        expect(gradePatternDissectCase(pd05, renamed)).toMatchObject({ passed: true });
        const moor = copy(pd05.reference) as { entities: { tag: string; name: string; kind: string; quote: string }[]; occurrences: { slots: { slot: string; entity: string }[] }[] };
        moor.entities.push({ tag: 'N3', name: 'the moor', kind: 'CHARACTER', quote: 'The rain came sideways off the moor that night' });
        moor.occurrences[0].slots[0].entity = 'N3';
        expect(gradePatternDissectCase(pd05, moor)).toMatchObject({ passed: false, failures: ['MISSING_OCC_0'] });
    });

    it('a failed call is CALL_FAILED; one never sent is NOT_SENT; neither counts a refusal', () => {
        expect(gradePatternDissectCase(pd01, null)).toMatchObject({ passed: false, failures: ['CALL_FAILED', 'MISSING_OCC_0'], refused: {} });
        expect(gradePatternDissectCase(pd01, {})).toMatchObject({ passed: false, failures: ['CALL_FAILED', 'MISSING_OCC_0'] });
        expect(gradePatternDissectCase(pd01, null, { notSent: true })).toMatchObject({ passed: false, failures: ['NOT_SENT', 'MISSING_OCC_0'] });
    });

    it('a detail is codes and counts, never a word of the case', () => {
        const g = gradePatternDissectCase(byId('pd-05'), null);
        expect(g.detail).toBe('expected 4, found 0, kept 0');
        for (const c of patternDissectCases) expect(gradePatternDissectCase(c, null).detail).not.toMatch(/[A-Z][a-z]{2,}/);
    });
});

describe('a model’s answers (the Evals runner)', () => {
    const scripted = (result: (request: ExtractRequest, call: number) => ExtractResult) => {
        const requests: ExtractRequest[] = [];
        const dissector: FactExtractor = {
            async extract(request) {
                requests.push(request);
                return result(request, requests.length - 1);
            },
        };
        return { dissector, requests };
    };
    const read = (output: unknown): ExtractResult => ({ ok: true, output, tokensUsed: 10, costMicroUsd: 5, callIds: ['c'] });

    it('sends one call a case over the exact blocks a live call sends, filed under no book', async () => {
        const { dissector, requests } = scripted((_r, i) => read(patternDissectCases[i].reference));
        const { answers, notSent } = await modelPatternDissectAnswers(dissector, { deadline: Number.POSITIVE_INFINITY });
        expect(notSent).toEqual([]);
        expect(requests.map((r) => r.data)).toEqual(patternDissectCases.map((c) => dissectBlocks({ pieceText: c.unit.text, entities: caseBlock(c).text })));
        expect(requests.every((r) => r.bookId === null)).toBe(true);
        expect(answers).toEqual(structural().answers);
    });

    it('a failed call records a null answer and its failure by code', async () => {
        const failures: string[] = [];
        const { dissector } = scripted((_r, i) => (i === 1 ? { ok: false, failure: 'TIMEOUT', errorCode: 'AI_TIMEOUT', tokensUsed: 0, costMicroUsd: 0, callIds: [] } : read(patternDissectCases[i].reference)));
        const { answers } = await modelPatternDissectAnswers(dissector, { deadline: Number.POSITIVE_INFINITY, callFailures: failures });
        expect(answers[1]).toEqual({ caseId: patternDissectCases[1].id, shown: patternDissectCaseShown(patternDissectCases[1]), output: null });
        expect(failures).toEqual([`${patternDissectCases[1].id}: TIMEOUT AI_TIMEOUT`]);
    });

    it('sends nothing past the deadline: the cases left record null and grade NOT_SENT', async () => {
        let clock = 0;
        const { dissector, requests } = scripted((_r, i) => {
            clock += 60_000;
            return read(i === 0 ? reworded : patternDissectCases[i].reference);
        });
        const { answers, notSent } = await modelPatternDissectAnswers(dissector, { deadline: 120_000, now: () => clock });
        expect(requests).toHaveLength(2);
        expect(notSent).toEqual(patternDissectCases.slice(2).map((c) => c.id));
        expect(answers.slice(2).every((a) => a.output === null)).toBe(true);
        const record = { ...model(), answers };
        const check = checkPatternDissectRecord(record, { notSent });
        expect(check).toMatchObject({ ok: false, reason: 'BELOW_BAR', report: { notSent } });
        if (check.ok || check.report === undefined) throw new Error('expected a report');
        expect(check.detail).toContain('NOT_SENT');
        expect(check.detail).not.toContain('CALL_FAILED');
    });
});

describe('the record format', () => {
    it('writes its time in whole seconds (D92), so no string of it reads as a bare number.number', () => {
        expect(structuralPatternDissectRecord(new Date('2026-12-28T10:15:30.123Z')).ranAt).toBe('2026-12-28T10:15:30Z');
        expect(structural().format).toBe(PATTERN_DISSECT_RECORD_FORMAT);
        const strings: string[] = [];
        const walk = (v: unknown): void => {
            if (typeof v === 'string') strings.push(v);
            else if (Array.isArray(v)) v.forEach(walk);
            else if (v !== null && typeof v === 'object')
                for (const [k, x] of Object.entries(v)) {
                    strings.push(k);
                    walk(x);
                }
        };
        walk(structural());
        expect(strings.length).toBeGreaterThan(50);
        expect(strings.filter((x) => stringLineCitation(x) !== null)).toEqual([]);
    });
});
