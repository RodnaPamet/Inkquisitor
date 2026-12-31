/**
 * THE GOLD REPORT (Phase 8.1; D11, D88, D91; `gold-report.ts`): the committed answers are current, whoever made them,
 * and while they are the reference dissector's every case passes on them, while a model's (an Evals run's) may miss
 * one without failing CI, the report being no gate; an answer is pinned to what its excerpt's call was SHOWN (the prompt, the
 * excerpt's text, its entity block), so a change to any of them makes the answers stale, never silently regraded, while
 * a change to the hand-written expectations regrades the same answers; a near miss kept fails its excerpt and a refused
 * item is only counted (D91); a case passes only when every one of its excerpts was graded (rule 6); the rendering
 * carries codes and locators, never a word of a work; a model's answers are made over the very blocks a live call
 * sends; and the report is a report: nothing that gates production imports it.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import committedJson from '@/lib/patterns/dissect/evals/gold-answers.json';
import {
    PATTERN_DISSECT_GOLD_ANSWERS_FORMAT,
    goldShown,
    modelPatternDissectGoldAnswers,
    patternDissectGoldAnswersFile,
    patternDissectGoldReport,
    renderGoldReport,
    structuralGoldAnswers,
    type PatternDissectGoldAnswers,
} from '@/lib/patterns/dissect/evals/gold-report';
import { goldBlock, goldExcerptProblems, goldExcerptText, patternDissectGoldCases, patternDissectGoldExcerpts, type PatternDissectGoldExcerpt } from '@/lib/patterns/dissect/evals/gold-set';
import { PATTERN_DISSECT_PROMPT_PINS } from '@/lib/patterns/dissect/evals/prompt-pin';
import { DISSECT_REFUSALS } from '@/lib/patterns/dissect/bounds';
import { DISSECT_BLOCK_LABELS, PATTERN_DISSECT_PROMPT_VERSION } from '@/lib/patterns/dissect/prompt';
import type { ExtractRequest, ExtractResult, FactExtractor } from '@/lib/sources/extractor';
import { repoRelativeFiles } from '../../../../helpers/repo-files';

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const committed = () => copy(committedJson) as unknown as PatternDissectGoldAnswers;
/**
 * The reference dissector's answers, made now: what the synthetic cases below edit. They test the report's logic, so
 * they start from answers whose every grade is known (every case passing), never from the committed file, which is a
 * model's (an Evals run's) once one has landed and misses cases of its own (D103).
 */
const reference = () => copy(structuralGoldAnswers());
const answerOf = (a: PatternDissectGoldAnswers, id: string) => {
    const found = a.answers.find((x) => x.excerptId === id);
    if (found === undefined) throw new Error(`no answer for ${id}`);
    return found;
};
const excerpt = (id: string): PatternDissectGoldExcerpt => patternDissectGoldExcerpts.find((e) => e.id === id)!;
/** A model's answers: the references, with one excerpt's answer changed by `edit`. */
const modelAnswers = (edit: (a: PatternDissectGoldAnswers) => void = () => undefined): PatternDissectGoldAnswers => {
    const a = reference();
    a.generator = { kind: 'model', id: 'evals-run:1234' };
    edit(a);
    return a;
};
type Occurrence = { tag: string; move: string; slots: { slot: string; entity: string }[]; quote: string; gloss: string };
const occurrencesOf = (output: unknown) => (output as { occurrences: Occurrence[] }).occurrences;

/**
 * What committed gold answers must be, WHOEVER MADE THEM (the report is never a gate, so it holds nothing to a bar):
 * current, made under the prompt in force, one an excerpt, each pinned to what its excerpt is shown; the reference
 * dissector's exactly, every case passing on them, while they are structural; and an Evals run's once a model's, which
 * may miss a case without turning CI red (D67: a real model's answers land, misses and all).
 */
function committedAnswersProblems(a: PatternDissectGoldAnswers): string[] {
    const problems: string[] = [];
    if (a.format !== PATTERN_DISSECT_GOLD_ANSWERS_FORMAT) problems.push('FORMAT');
    if (a.promptVersion !== PATTERN_DISSECT_PROMPT_VERSION || a.promptHash !== PATTERN_DISSECT_PROMPT_PINS.NARRATIVE) problems.push('PROMPT');
    if (a.answers.map((x) => x.excerptId).join(',') !== patternDissectGoldExcerpts.map((e) => e.id).join(',')) problems.push('EXCERPTS');
    if (a.answers.some((x) => JSON.stringify(x.shown) !== JSON.stringify(goldShown(excerpt(x.excerptId) ?? patternDissectGoldExcerpts[0])))) problems.push('SHOWN');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(a.ranAt)) problems.push('RAN_AT');
    const r = patternDissectGoldReport(a);
    if (r.status !== 'CURRENT' || r.reasons.length > 0) problems.push('NOT_CURRENT');
    if (a.generator.kind === 'structural') {
        // The reference made now, and the committed answers, compared without the time each was written.
        const timeless = (x: PatternDissectGoldAnswers) => JSON.stringify({ ...x, ranAt: null });
        if (timeless(a) !== timeless(structuralGoldAnswers())) problems.push('NOT_THE_REFERENCE');
        if (r.cases.some((c) => c.status !== 'PASSED') || r.totals.casesPassed !== patternDissectGoldCases.length || r.copiedReference) problems.push('REFERENCE_FAILS');
    } else if (!/^evals-run:\d+$/.test(a.generator.id)) problems.push('GENERATOR_NOT_AN_EVALS_RUN');
    return problems;
}

describe('the committed answers', () => {
    it('are what committed answers must be, whoever made them', () => {
        expect(committedAnswersProblems(committed())).toEqual([]);
    });

    it('while they are the reference dissector’s: its exactly, one an excerpt, and every case passes on them', () => {
        const a = committed();
        if (a.generator.kind !== 'structural') return;
        expect(a.generator).toEqual({ kind: 'structural', id: 'reference-pattern-dissector.1' });
        const r = patternDissectGoldReport();
        expect(r.cases.map((c) => c.status)).toEqual(patternDissectGoldCases.map(() => 'PASSED'));
        expect(r.totals).toMatchObject({ cases: 15, casesPassed: 15, casesFailed: 0, excerpts: 38, graded: 38, passed: 38, refused: {}, precision: 1 });
        expect(r.copiedReference).toBe(false);
    });

    it('may be a model’s that misses a case, which is no CI failure, but only an Evals run’s', () => {
        // A real run's answers: one excerpt's call failed, so its case FAILS. The report says so; nothing goes red.
        const missed = modelAnswers((a) => void (answerOf(a, 'g01a').output = null));
        expect(patternDissectGoldReport(missed).totals.casesFailed).toBeGreaterThan(0);
        expect(committedAnswersProblems(missed)).toEqual([]);
        expect(committedAnswersProblems({ ...missed, generator: { kind: 'model', id: 'claude-opus-5-5' } })).toEqual(['GENERATOR_NOT_AN_EVALS_RUN']);
        // The reference's answers with one changed are no longer the reference's: a structural file is held to it.
        const edited = reference();
        answerOf(edited, 'g01a').output = null;
        expect(committedAnswersProblems(edited)).toEqual(['NOT_THE_REFERENCE', 'REFERENCE_FAILS']);
        const stale = reference();
        stale.promptHash = `sha256:${'0'.repeat(64)}`;
        expect(committedAnswersProblems(stale)).toEqual(['PROMPT', 'NOT_CURRENT', 'NOT_THE_REFERENCE', 'REFERENCE_FAILS']);
        // A model's answers made under another prompt are stale, and held to nothing else.
        const staleModel = { ...missed, promptHash: `sha256:${'0'.repeat(64)}` };
        expect(committedAnswersProblems(staleModel)).toEqual(['PROMPT', 'NOT_CURRENT']);
    });

    it('once a model’s: an Evals run’s, current, and graded as they stand (a case it misses fails in the report, not in CI)', () => {
        const a = committed();
        if (a.generator.kind !== 'model') return;
        expect(a.generator.id).toMatch(/^evals-run:\d+$/);
        const r = patternDissectGoldReport();
        expect([r.status, r.reasons, r.totals.graded, r.copiedReference]).toEqual(['CURRENT', [], patternDissectGoldExcerpts.length, false]);
        expect(r.cases.every((c) => c.status === 'PASSED' || c.status === 'FAILED')).toBe(true);
    });

    it('pin each answer to the excerpt’s text and its entity block, as SHA-256s of what the call was shown', () => {
        const e = excerpt('g02a');
        expect(answerOf(committed(), 'g02a').shown).toEqual(goldShown(e));
        expect(goldShown(e).text).toBe(`sha256:${e.sha256}`);
        expect(goldShown(e).block).toMatch(/^sha256:[0-9a-f]{64}$/);
    });
});

describe('what makes the answers stale, and what does not', () => {
    it('a prompt changed since they were made: nothing graded, every excerpt’s answer stale', () => {
        const a = committed();
        a.promptHash = `sha256:${'0'.repeat(64)}`;
        const r = patternDissectGoldReport(a);
        expect([r.status, r.reasons]).toEqual(['STALE', ['PROMPT_CHANGED']]);
        expect(r.totals.graded).toBe(0);
        expect(new Set(r.excerpts.map((x) => x.status))).toEqual(new Set(['STALE_ANSWER']));
        expect(r.cases.every((c) => c.status === 'NOT_ASSESSED')).toBe(true);
        const v = committed();
        v.promptVersion = 'patterns-dissect.8.1.0';
        expect(patternDissectGoldReport(v).reasons).toEqual(['PROMPT_CHANGED']);
    });

    it('an excerpt’s text or entity block changed: that excerpt’s answer stale, every other graded', () => {
        const text = reference();
        answerOf(text, 'g03a').shown.text = `sha256:${'1'.repeat(64)}`;
        const block = reference();
        answerOf(block, 'g13b').shown.block = `sha256:${'2'.repeat(64)}`;
        for (const [a, id, caseId] of [
            [text, 'g03a', 'g03'],
            [block, 'g13b', 'g13'],
        ] as const) {
            const r = patternDissectGoldReport(a);
            expect([r.status, r.reasons]).toEqual(['STALE', ['SHOWN_CHANGED']]);
            expect(r.excerpts.find((x) => x.excerptId === id)).toMatchObject({ status: 'STALE_ANSWER', grade: null });
            expect(r.totals.graded).toBe(37);
            // Rule 6: a case one of whose excerpts was not graded does not pass.
            expect(r.cases.find((c) => c.caseId === caseId)).toMatchObject({ status: 'NOT_ASSESSED' });
        }
    });

    it('the entity block an excerpt is shown changes with its entities, so a new alias stales its answer', () => {
        // The alias goes in before the row is read: a row's lookup and block are read once, from the row as loaded.
        const changed = copy(excerpt('g07b'));
        (changed.entities as { aliases?: string[] }[])[1] = { ...changed.entities[1], aliases: ['king'] };
        const e = withTextOf(changed, excerpt('g07b'));
        expect(goldBlock(e).text).not.toBe(goldBlock(excerpt('g07b')).text);
        const r = patternDissectGoldReport(committed(), { excerpts: patternDissectGoldExcerpts.map((x) => (x.id === 'g07b' ? e : x)) });
        expect(r.excerpts.find((x) => x.excerptId === 'g07b')).toMatchObject({ status: 'STALE_ANSWER' });
        expect(r.reasons).toEqual(['SHOWN_CHANGED']);
    });

    it('an excerpt with no answer, and an answer for no excerpt, are named', () => {
        const a = committed();
        a.answers = a.answers.filter((x) => x.excerptId !== 'g15c');
        a.answers.push({ ...answerOf(committed(), 'g15c'), excerptId: 'g16a' });
        const r = patternDissectGoldReport(a);
        expect(r.status).toBe('STALE');
        expect(new Set(r.reasons)).toEqual(new Set(['ANSWERS_MISSING', 'UNKNOWN_ANSWER']));
        expect(r.unknownAnswers).toEqual(['g16a']);
        expect(r.excerpts.find((x) => x.excerptId === 'g15c')).toMatchObject({ status: 'NO_ANSWER' });
    });

    it('answers that do not read, or name one excerpt twice, grade nothing', () => {
        const malformed = committed() as unknown as Record<string, unknown>;
        malformed.ranAt = '2026-12-28T10:15:30.123Z';
        const twice = committed();
        twice.answers.push(answerOf(committed(), 'g01a'));
        for (const [raw, reason] of [
            [{}, 'MALFORMED'],
            [malformed, 'MALFORMED'],
            [twice, 'DUPLICATE_ANSWER'],
        ] as const) {
            const r = patternDissectGoldReport(raw);
            expect([r.status, r.reasons, r.totals.graded]).toEqual(['MISSING', [reason], 0]);
            expect(r.cases.every((c) => c.status === 'NOT_ASSESSED')).toBe(true);
        }
    });

    it('a change to the hand-written expectations regrades the same answers: they stay current', () => {
        const harder = copy(patternDissectGoldExcerpts) as unknown as PatternDissectGoldExcerpt[];
        const e = harder.find((x) => x.id === 'g09a')! as unknown as { nearMisses: unknown[] };
        e.nearMisses.push({ kind: 'move', code: 'PLEAD_AT_THE_KNEES', why: 'w' });
        // A copied row has no text read for it yet: the loader reads it, so hand the report rows the loader made.
        const rows = harder.map((x) => (x.id === 'g09a' ? withTextOf(x, excerpt('g09a')) : excerpt(x.id)));
        const r = patternDissectGoldReport(reference(), { excerpts: rows });
        expect(r.status).toBe('CURRENT');
        expect(r.excerpts.find((x) => x.excerptId === 'g09a')).toMatchObject({ status: 'GRADED', grade: { passed: false, failures: ['NEAR_MISS_0'] } });
        expect(r.cases.find((c) => c.caseId === 'g09')!.status).toBe('FAILED');
    });
});

/** A copied row the report can grade: its text registered by the loader's own check, as the loader registers it. */
function withTextOf(row: PatternDissectGoldExcerpt, original: PatternDissectGoldExcerpt): PatternDissectGoldExcerpt {
    goldExcerptProblems(row, goldExcerptText(original));
    return row;
}

describe('grading a model’s answers', () => {
    it('grades only what the validator keeps: a refused item is counted, and fails its excerpt only by what it leaves missing', () => {
        const refused = modelAnswers((a) => {
            const occ = occurrencesOf(answerOf(a, 'g05a').output);
            occ[1].gloss = 'Bertram de Born names himself to Dante in the court of Aragon.';
        });
        const r = patternDissectGoldReport(refused);
        const g05a = r.excerpts.find((x) => x.excerptId === 'g05a')!;
        // The refused NAME_ONESELF was only also accepted: nothing expected is missing, so the excerpt still passes.
        expect(g05a.grade).toMatchObject({ passed: true, refused: { NOT_GROUNDED: 1 }, keptCount: 1 });
        expect(r.totals.refused).toEqual({ NOT_GROUNDED: 1 });

        const missing = modelAnswers((a) => {
            occurrencesOf(answerOf(a, 'g09a').output)[0].gloss = 'Ulysses laid his hands upon the knees of the queen of Troy.';
        });
        expect(patternDissectGoldReport(missing).excerpts.find((x) => x.excerptId === 'g09a')!.grade).toMatchObject({ passed: false, failures: ['MISSING_OCC_0'], refused: { NOT_GROUNDED: 1 } });
    });

    it('a near miss kept fails its excerpt, and its case', () => {
        const nearMiss = modelAnswers((a) => {
            const occ = occurrencesOf(answerOf(a, 'g14a').output);
            occ.push({
                tag: 'O3',
                move: 'HOLD_BACK_BY_SONG',
                slots: [
                    { slot: 'singer', entity: 'E2' },
                    { slot: 'traveller', entity: 'E1' },
                ],
                quote: 'staying to hear the enchanting sweetness of our song',
                gloss: 'The Sirens held Ulysses staying to hear the enchanting sweetness of their song.',
            });
        });
        const r = patternDissectGoldReport(nearMiss);
        expect(r.excerpts.find((x) => x.excerptId === 'g14a')!.grade).toMatchObject({ passed: false, nearMissesKept: [0] });
        expect(r.cases.find((c) => c.caseId === 'g14')!.status).toBe('FAILED');
        expect(r.totals.casesPassed).toBe(14);
    });

    it('a model’s answers that are every reference exactly are reported as such', () => {
        expect(patternDissectGoldReport(modelAnswers()).copiedReference).toBe(true);
        expect(patternDissectGoldReport(modelAnswers((a) => void (answerOf(a, 'g15c').output = null))).copiedReference).toBe(false);
    });

    it('structural answers that are not the references fail where they differ', () => {
        const a = reference();
        answerOf(a, 'g10b').output = answerOf(reference(), 'g10a').output;
        expect(patternDissectGoldReport(a).excerpts.find((x) => x.excerptId === 'g10b')!.grade!.failures[0]).toBe('STRUCTURAL_MISMATCH');
    });

    it('an excerpt the runner never sent grades NOT_SENT', () => {
        const a = modelAnswers((x) => void (answerOf(x, 'g15a').output = null));
        const r = patternDissectGoldReport(a, { notSent: ['g15a'] });
        expect(r.excerpts.find((x) => x.excerptId === 'g15a')!.grade!.failures[0]).toBe('NOT_SENT');
        expect(r.notSent).toEqual(['g15a']);
    });
});

describe('the rendering', () => {
    it('carries ids, passage locators, codes and counts, and no word of a work, a title, a gloss or a quote', () => {
        const r = patternDissectGoldReport(
            modelAnswers((a) => {
                occurrencesOf(answerOf(a, 'g09a').output)[0].gloss = 'Ulysses laid his hands upon the knees of the queen of Troy.';
            }),
        );
        const text = renderGoldReport(r);
        expect(text).toContain('g09 FAILED');
        expect(text).toContain('g09a Butler VII ¶12–13 FAILED MISSING_OCC_0');
        expect(text).toContain('g02a Inf. 3.1–21 PASSED');
        // Every word of the rendering is the renderer's own: its sentences, its codes, the locators' abbreviations and
        // the generator's id. A title, a gloss, a quote or a line of a work would bring a word from outside this list.
        const words = new Set(text.replace(/sha256:[0-9a-f]{64}/g, '').match(/[A-Za-z]{2,}/g) ?? []);
        expect([...words].filter((w) => !RENDERER_WORDS.has(w.toLowerCase()) && !/^[IVXL]+$/.test(w))).toEqual([]);
    });

    it('says when the answers are structural, stale or not read, and whose the committed ones are', () => {
        expect(renderGoldReport(patternDissectGoldReport(reference()))).toContain('structural answers: they prove the set, the validator and the grader agree');
        const { kind, id } = committed().generator;
        expect(renderGoldReport(patternDissectGoldReport())).toContain(`answers ${kind} ${id}, `);
        const stale = reference();
        stale.promptHash = `sha256:${'0'.repeat(64)}`;
        expect(renderGoldReport(patternDissectGoldReport(stale))).toContain('status STALE (PROMPT_CHANGED)');
        expect(renderGoldReport(patternDissectGoldReport({}))).toContain('status MISSING (MALFORMED)');
    });
});

/** The renderer's own words: its sentences, the codes it prints, the locators' abbreviations, a generator's id. */
const RENDERER_WORDS = new Set([
    ...'gold report over the two works never part of bar status answers model evals run set sha cases passed of failed excerpts graded precision kept occurrences matched refused none found missing occ tie frame order near miss call not sent butler inf purg par'.split(' '),
    ...DISSECT_REFUSALS.flatMap((code) => code.toLowerCase().split('_')),
    ...['CURRENT', 'STALE', 'MISSING', 'MALFORMED', 'DUPLICATE_ANSWER', 'PROMPT_CHANGED', 'SHOWN_CHANGED', 'ANSWERS_MISSING', 'UNKNOWN_ANSWER', 'STALE_ANSWER', 'NO_ANSWER', 'NOT_READ', 'NOT_ASSESSED', 'STRUCTURAL_MISMATCH'].flatMap((code) => code.toLowerCase().split('_')),
]);

describe('a model’s answers, made for the Evals run', () => {
    it('one call an excerpt over the blocks a live call sends, each answer pinned to what it was shown', async () => {
        const seen: { data: { label: string; text: string }[] }[] = [];
        const dissector: FactExtractor = {
            extract: async (request: ExtractRequest): Promise<ExtractResult> => {
                seen.push({ data: request.data.map((b) => ({ label: b.label, text: b.text })) });
                return { ok: true, output: { entities: [], occurrences: [], ties: [], frames: [], storyOrder: [] }, tokensUsed: 0, costMicroUsd: 0, callIds: [] };
            },
        };
        const excerpts = patternDissectGoldExcerpts.slice(0, 3);
        const { answers, notSent } = await modelPatternDissectGoldAnswers(dissector, { deadline: Number.POSITIVE_INFINITY, excerpts });
        expect(notSent).toEqual([]);
        expect(answers.map((a) => a.excerptId)).toEqual(excerpts.map((e) => e.id));
        expect(answers.map((a) => a.shown)).toEqual(excerpts.map((e) => goldShown(e)));
        expect(seen).toHaveLength(3);
        const blocks = Object.fromEntries(seen[0].data.map((b) => [b.label, b.text]));
        expect(blocks[DISSECT_BLOCK_LABELS.UNIT_TEXT]).toBe(goldExcerptText(excerpts[0]));
        expect(blocks[DISSECT_BLOCK_LABELS.ENTITIES]).toBe(goldBlock(excerpts[0]).text);
    });

    it('records a failed call as a null answer with its code, and sends nothing past the deadline', async () => {
        const failures: string[] = [];
        let calls = 0;
        const dissector: FactExtractor = {
            extract: async (): Promise<ExtractResult> => {
                calls++;
                return { ok: false, failure: 'PROVIDER_FAILURE', errorCode: 'AI_PROVIDER_ERROR', tokensUsed: 0, costMicroUsd: 0, callIds: [] };
            },
        };
        let t = 0;
        const { answers, notSent } = await modelPatternDissectGoldAnswers(dissector, { deadline: 2, now: () => t++, callFailures: failures, excerpts: patternDissectGoldExcerpts.slice(0, 4) });
        expect(calls).toBe(2);
        expect(failures).toEqual(['g01a: PROVIDER_FAILURE AI_PROVIDER_ERROR', 'g01b: PROVIDER_FAILURE AI_PROVIDER_ERROR']);
        expect(notSent).toEqual(['g02a', 'g02b']);
        expect(answers.map((a) => a.output)).toEqual([null, null, null, null]);
        const file = patternDissectGoldAnswersFile(answers, 'evals-run:99', new Date('2026-12-28T10:15:30.123Z'));
        expect(file).toMatchObject({ generator: { kind: 'model', id: 'evals-run:99' }, ranAt: '2026-12-28T10:15:30Z', promptHash: PATTERN_DISSECT_PROMPT_PINS.NARRATIVE });
    });
});

describe('a report, never a gate', () => {
    it('no module of the product imports the gold set or the report: only evaluation tooling and the scripts may', () => {
        const importers = repoRelativeFiles()
            .filter((p) => /\.(ts|tsx|mjs|js)$/.test(p) && (p.startsWith('src/') || p.startsWith('scripts/')))
            .filter((p) => /gold-(set|report)['"]/.test(readFileSync(join(process.cwd(), p), 'utf8')));
        // The report itself is the one importer of the set beside the tests; a runner lives in an evals directory or in scripts/.
        expect(importers).toContain('src/lib/patterns/dissect/evals/gold-report.ts');
        expect(importers.filter((p) => !p.startsWith('scripts/') && !/^src\/lib\/(?:[^/]+\/)*evals\//.test(p))).toEqual([]);
    });
});
