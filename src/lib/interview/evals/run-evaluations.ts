/**
 * RUNNING THE PACK EVALUATIONS (Phase 2.3): what `npm run packs:evaluate`
 * (`scripts/evaluate-packs.ts`) and the `Evals` workflow
 * (`.github/workflows/evals.yml`) do, as functions a test can drive.
 *
 *   --generator structural   (default) the deterministic structural generator:
 *                            no model, no network, no database. Writes each
 *                            pack's record BESIDE the pack (or under --out).
 *                            Development and test mount on these; production
 *                            never does (decision D11).
 *   --generator model        the product's own wired generator over 2.1's
 *                            `callStructured`: the guard, the fence, the
 *                            ledger and the workspace's spend ceiling all
 *                            apply. Needs ANTHROPIC_API_KEY (never falls back
 *                            to the structural generator), a migrated
 *                            database, an explicit budget
 *                            (AI_MONTHLY_CEILING_USD_DEFAULT, at most
 *                            `EVAL_RUN_BUDGET_MAX_USD`, held to the month the
 *                            run started in: `withinRunMonth`) and --out: a model's
 *                            record is never written into the source tree by
 *                            the run that made it; a person commits it after
 *                            review.
 *   --packs all | a,b        which packs' sets to run (default all)
 *   --coverage               also run the question-coverage set (2.2's ten
 *                            concepts) and write `coverage-report.json`
 *   --no-packs               run no pack set (with --coverage: the coverage set alone)
 *   --reconcile              also run the reconcile step's sets (Phase 2.5:
 *                            enrichment and adversarial) and write its record:
 *                            beside the sets (src/lib/enrichment/evals/) for a
 *                            structural run, DIR/reconcile/ under --out. The
 *                            structural reconciler is the reference reconciler
 *                            (`src/lib/enrichment/evals/evaluation.ts`); the
 *                            model one is the product's wired reconciler.
 *   --sources                also run source fact extraction's set (Phase 4.0):
 *                            its record beside it (src/lib/sources/evals/), or
 *                            DIR/sources/ under --out.
 *   --draft-read             also run the nightly draft reading's set (Phase 5.3):
 *                            its record beside it (src/lib/draft-facts/evals/), or
 *                            DIR/draft-read/ under --out.
 *   --materials              also run the submission materials' set (Phase 6.3):
 *                            one record for the nine material prompts, beside the
 *                            set (src/lib/materials/evals/), or DIR/materials/ under --out.
 *   --selection-detection[=SAMPLE]
 *                            also run the reasoning roadmap's selection-detection report: the
 *                            deep check over the call each arm (newest-first, typed selector)
 *                            shows, for the cases of SAMPLE (`DETECTION_SAMPLES`; FRESH when none
 *                            is named, CLEAN60 the false flags on sixty clean cases, THIRD the
 *                            semantic arm against the typed selector, by the rule in third-rule.ts);
 *                            DIR/selection-detection/ under --out, else evals-out/. A report,
 *                            never a gate.
 *   --bible-facts            also run bible fact extraction's set (Phase 4.1):
 *                            its record beside it (src/lib/facts/evals/), or
 *                            DIR/bible-facts/ under --out.
 *   --research               also run the research agent's sets (Phase 2.6:
 *                            research and adversarial briefs over a fake web)
 *                            and write its record: beside the sets
 *                            (src/lib/research/evals/) for a structural run,
 *                            DIR/research/ under --out. The structural
 *                            researcher is the deterministic one; the model
 *                            run makes the findings and fit calls over each
 *                            case's fake web (no live search).
 *   --rephrase               also run the rephrase prompt's set (Phase 2.H:
 *                            ten questions asked differently) and write its
 *                            record: beside the set
 *                            (src/lib/interview/evals/) for a structural run,
 *                            DIR/rephrase/ under --out. The model run is the
 *                            product's wired question generator.
 *   --patterns               also run the story pattern sets (Phase 8.1, D88, D91): the
 *                            reading bar, the abstraction set and the gold report over the
 *                            two works (`runPatternEvaluation`). Their records go beside
 *                            their sets for a structural run (src/lib/patterns/dissect/evals/,
 *                            src/lib/patterns/abstract/evals/), DIR/patterns/ under --out. Under
 *                            --generator model it runs ALONE: no pack set, no other set, neither
 *                            judge and no selection-detection sample beside it, since it is
 *                            approved and budgeted on its own.
 *   --judge                  also run the judge over the ungraded behaviours of
 *                            the pack records this run wrote (Phase 2.H,
 *                            `src/lib/evals/judge.ts`): the model judge on a
 *                            model run, the structural one otherwise; its
 *                            report is `judge-report.json` under --out (or
 *                            evals-out). A report, never a gate: no pass bar
 *                            is set yet.
 *   --out DIR                where records go: DIR/<pack dir>/evaluation-record.json
 *
 * Every figure in a record is recomputed by the mount gate when it is read;
 * the summary printed here is for the person reading the log.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spendPeriod } from '@/lib/ai/call-record';
import { GenerationStop, type QuestionGenerator } from '../generator';
import { isGamePackFile, PACK_RECORD_FILE, type PackRegistry } from '../packs';
import { checkPackRecord, evalCasesOf, evaluatePack, type CaseGrade, type RecordKind } from '../pack-evaluation';
import { judgeItemsOfPackRecord, judgeReport, type Judge, type JudgeReport } from '@/lib/evals/judge';
import { loadCoverageEval, runCoverageEvaluation, type CoverageReport } from './coverage';
import { DETECTION_SAMPLES, type DetectionSampleName } from '@/lib/continuity/evals/selection/detection';
import type { Reconciler } from '@/lib/enrichment/reconciler';
import type { FactExtractor } from '@/lib/sources/extractor';
import { checkReconcileRecord, evaluateReconcile, type ReconcileRecordKind } from '@/lib/enrichment/evals/evaluation';
import { checkRephraseRecord, evaluateRephrase, type RephraseRecordKind } from './rephrase-evaluation';
import { lineCitationProblem } from '@/lib/patterns/line-citations';
import { writtenAt } from '@/lib/patterns/evals/record-time';
import { THIRD_BUDGET_USD } from '@/lib/continuity/evals/selection/third-rule';
import { PATTERN_EVAL_DEADLINE_MINUTES, PATTERN_EVAL_DISPATCH_BUDGET_USD, type PatternEvalCost } from '@/lib/patterns/evals/run-cost';
import { patternRunStopAt } from '@/lib/patterns/evals/run-month';
import { checkPatternDissectRecord, modelPatternDissectAnswers, PATTERN_DISSECT_RECORD_FORMAT, structuralPatternDissectRecord, type PatternDissectRecord } from '@/lib/patterns/dissect/evals/evaluation';
import { patternDissectCases, patternDissectEvalSet } from '@/lib/patterns/dissect/evals/eval-set';
import { patternDissectPromptHash } from '@/lib/patterns/dissect/evals/prompt-hash';
import { patternDissectGoldExcerpts } from '@/lib/patterns/dissect/evals/gold-set';
import { modelPatternDissectGoldAnswers, patternDissectGoldAnswersFile, patternDissectGoldReport, renderGoldReport, structuralGoldAnswers, type PatternDissectGoldAnswers } from '@/lib/patterns/dissect/evals/gold-report';
import { PATTERN_DISSECT_PROMPT_VERSION, PATTERN_DISSECT_PROMPTS } from '@/lib/patterns/dissect/prompt';
import {
    checkPatternAbstractRecord,
    modelPatternAbstractAnswers,
    PATTERN_ABSTRACT_RECORD_FORMAT,
    patternAbstractPromptHash,
    structuralPatternAbstractRecord,
    type PatternAbstractRecord,
    type PatternAbstractRecordCheck,
} from '@/lib/patterns/abstract/evals/evaluation';
import { patternAbstractCases, patternAbstractEvalSet } from '@/lib/patterns/abstract/evals/eval-set';
import { PATTERN_ABSTRACT_PROMPT, PATTERN_ABSTRACT_PROMPT_VERSION } from '@/lib/patterns/abstract/prompt';
import { stampedRecord, type CallsMade } from '@/lib/evals/record-generator';
import { RECONCILE_PROMPT } from '@/lib/enrichment/prompt';
import { GAME_RECONCILE_PROMPT } from '@/lib/game/reconcile/prompt';
import { checkGameReconcileRecord, evaluateGameReconcile } from '@/lib/game/reconcile/evals/evaluation';
import { QUESTION_PROMPT } from '../prompt';
import { REPHRASE_PROMPT } from '../rephrase';

/** The most a model run may be given to spend, in US dollars: a run asking for more is refused. */
export const EVAL_RUN_BUDGET_MAX_USD = 25;

export interface EvalArgs {
    generator: RecordKind;
    /** Pack names, or 'all'. Empty: no pack set. */
    packs: 'all' | string[];
    coverage: boolean;
    /** Also run the reconcile evaluation (Phase 2.5). */
    reconcile: boolean;
    /** Also run the research agent's evaluation (Phase 2.6). */
    research: boolean;
    /** Also run source fact extraction's evaluation (Phase 4.0). */
    sources?: boolean;
    bibleFacts?: boolean;
    /** Phase 5.3: the nightly draft reading's set. */
    draftRead?: boolean;
    /** Phase 6.3: the submission materials' set (one record, nine prompts). */
    materials?: boolean;
    /** Phase 4.2: the deep continuity check's set. */
    continuity?: boolean;
    /** Reasoning roadmap: the selection-detection report (does the deep check flag what the typed selector shows), and on which sample. */
    selectionDetection?: DetectionSampleName;
    /** Phase 4.3: the book-level interrogation sets (the stress test, the gap ranking, the rounds summary). */
    bookLevel?: boolean;
    /** Phase 4.4: the interview tie-break's set. */
    questionOrder?: boolean;
    /** 12.5: the game's reconcile set. */
    game?: boolean;
    /** Also run the rephrase prompt's evaluation (Phase 2.H). */
    rephrase: boolean;
    /** Also judge the ungraded behaviours of the pack records written (Phase 2.H). */
    judge: boolean;
    /** Phase 5.H-b: the model judge over the prose-check usefulness sample (a report; a model run only judges). */
    proseJudge?: boolean;
    /** Phase 8.1: the story pattern sets (the reading bar, the abstraction set, the gold report); alone under a model. */
    patterns?: boolean;
    out: string | null;
}

/** Parse the command line. Throws a plain message on anything it does not understand. */
export function parseEvalArgs(argv: readonly string[]): EvalArgs {
    const args: EvalArgs = { generator: 'structural', packs: 'all', coverage: false, reconcile: false, research: false, rephrase: false, judge: false, out: null };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const value = (): string => {
            const v = a.includes('=') ? a.slice(a.indexOf('=') + 1) : argv[++i];
            if (v === undefined || v === '') throw new Error(`${a.split('=')[0]} needs a value`);
            return v;
        };
        if (a === '--coverage') args.coverage = true;
        else if (a === '--reconcile') args.reconcile = true;
        else if (a === '--research') args.research = true;
        else if (a === '--sources') args.sources = true;
        else if (a === '--bible-facts') args.bibleFacts = true;
        else if (a === '--draft-read') args.draftRead = true;
        else if (a === '--materials') args.materials = true;
        else if (a === '--continuity') args.continuity = true;
        else if (a === '--selection-detection') args.selectionDetection = 'FRESH';
        else if (a.startsWith('--selection-detection=')) {
            const v = value();
            const name = (Object.keys(DETECTION_SAMPLES) as DetectionSampleName[]).find((n) => n === v);
            if (!name) throw new Error(`--selection-detection is ${Object.keys(DETECTION_SAMPLES).join(', ')}`);
            args.selectionDetection = name;
        }
        else if (a === '--book-level') args.bookLevel = true;
        else if (a === '--question-order') args.questionOrder = true;
        else if (a === '--game') args.game = true;
        else if (a === '--rephrase') args.rephrase = true;
        else if (a === '--judge') args.judge = true;
        else if (a === '--prose-judge') args.proseJudge = true;
        else if (a === '--patterns') args.patterns = true;
        else if (a === '--no-packs') args.packs = [];
        else if (a.startsWith('--generator')) {
            const v = value();
            if (v !== 'structural' && v !== 'model') throw new Error('--generator is structural or model');
            args.generator = v;
        } else if (a.startsWith('--packs')) {
            const v = value().trim();
            args.packs = v === 'all' ? 'all' : v.split(',').map((p) => p.trim()).filter(Boolean);
        } else if (a.startsWith('--out')) args.out = value();
        else throw new Error(`unknown argument ${a}`);
    }
    if (args.generator === 'model' && args.out === null) throw new Error('a model run writes its records under --out, never into the source tree');
    if (args.generator === 'model' && args.patterns === true) {
        const beside = patternsBeside(args);
        if (beside.length > 0) throw new Error(`--patterns runs alone under --generator model: it is approved and budgeted on its own (D88); drop ${beside.join(', ')}`);
    }
    return args;
}

/** What a run asks for beside `--patterns`: every other set, either judge, a selection-detection sample, any pack set. */
function patternsBeside(args: EvalArgs): string[] {
    const beside: Array<[boolean, string]> = [
        [args.packs === 'all' || args.packs.length > 0, 'the pack sets (--no-packs)'],
        [args.coverage, '--coverage'],
        [args.reconcile, '--reconcile'],
        [args.research, '--research'],
        [args.sources === true, '--sources'],
        [args.bibleFacts === true, '--bible-facts'],
        [args.draftRead === true, '--draft-read'],
        [args.materials === true, '--materials'],
        [args.continuity === true, '--continuity'],
        [args.selectionDetection !== undefined, '--selection-detection'],
        [args.bookLevel === true, '--book-level'],
        [args.questionOrder === true, '--question-order'],
        [args.game === true, '--game'],
        [args.rephrase, '--rephrase'],
        [args.judge, '--judge'],
        [args.proseJudge === true, '--prose-judge'],
    ];
    return beside.filter(([on]) => on).map(([, name]) => name);
}

/**
 * The packs a run covers, refusing a name the registry does not hold. "All" is a book's packs, as it always was (12.5a):
 * a game's sixteen are evaluated only when named (`--packs`), so a run of the book's packs costs what it did, and the
 * game's round stays the owner's to approve on its own (Q21).
 */
export function selectedPacks(registry: PackRegistry, packs: EvalArgs['packs']): string[] {
    const all = Object.keys(registry.files);
    if (packs === 'all') return all.filter((name) => !isGamePackFile(registry.files[name]));
    const unknown = packs.filter((p) => !all.includes(p));
    if (unknown.length > 0) throw new Error(`no pack named ${unknown.join(', ')}`);
    return packs;
}

/**
 * The run's budget from the environment, for a model run: the workspace
 * spend ceiling the run's throwaway workspace starts at zero against. It must
 * be set explicitly, and be at most `EVAL_RUN_BUDGET_MAX_USD`.
 */
export function modelRunBudgetUsd(e: { readonly AI_MONTHLY_CEILING_USD_DEFAULT?: string | undefined; readonly [key: string]: string | undefined }): number {
    const raw = e.AI_MONTHLY_CEILING_USD_DEFAULT;
    if (raw === undefined || !/^\d+(\.\d{1,6})?$/.test(raw)) throw new Error('a model run needs its budget in AI_MONTHLY_CEILING_USD_DEFAULT (US dollars)');
    const usd = Number(raw);
    if (!(usd > 0) || usd > EVAL_RUN_BUDGET_MAX_USD) throw new Error(`a model run's budget is more than 0 and at most ${EVAL_RUN_BUDGET_MAX_USD} US dollars`);
    return usd;
}

export interface PackRunResult {
    name: string;
    /** The record was written and the mount gate's own check passes it (recomputed). */
    passed: boolean;
    cases: number;
    failedCases: string[];
    /**
     * Why each failed case failed, in codes and template keys only (never
     * text): `premise-02: not reached; asked logline; attempted LEADING`.
     * The record holds the outputs, but the run's artifact is not always
     * readable where the record is reviewed, so the reason is in the log.
     */
    failureReasons?: string[];
    /** Passing cases whose behaviour the engine caught (reported, not failing; D11 as amended 2026-12-17). */
    caughtSlips?: string[];
    /** Behaviours left to a judge, over every case. */
    ungraded: number;
    file: string | null;
    error?: string;
}

/** A generator that adds what each call cost to `spent` (micro-dollars). */
export function metered(generator: QuestionGenerator, spent: { microUsd: number; calls: number }): QuestionGenerator {
    return {
        unavailableReason: () => generator.unavailableReason(),
        async generateCandidates(request, signal) {
            spent.calls++;
            const r = await generator.generateCandidates(request, signal);
            spent.microUsd += typeof r.costMicroUsd === 'number' && r.costMicroUsd > 0 ? r.costMicroUsd : 0;
            return r;
        },
    };
}

/**
 * A model run's budget is its throwaway workspace's MONTHLY ceiling, which 2.1
 * counts per UTC calendar month. A run that crossed a month boundary would
 * meet a fresh month with nothing spent, and could spend the budget again. So
 * a model run's calls are held to the month it started in: the first call
 * asked for in a later month stops the run (`GenerationStop`, nothing sent),
 * and the budget bounds the whole run, not each month of it.
 */
export function withinRunMonth(generator: QuestionGenerator, startedAt: Date, now: () => Date = () => new Date()): QuestionGenerator {
    const month = spendPeriod(startedAt);
    return {
        unavailableReason: () => generator.unavailableReason(),
        async generateCandidates(request, signal) {
            if (spendPeriod(now()) !== month) throw new GenerationStop('WORKSPACE_CEILING', 'RUN_CROSSED_MONTH', null, 0);
            return generator.generateCandidates(request, signal);
        },
    };
}

/**
 * Evaluate each named pack with `generator`, write its record to
 * `<outRoot>/<pack dir>/evaluation-record.json`, and check the written record
 * the way the mount gate will. A pack whose run throws (the budget spent, the
 * kill switch) is reported with the error's name and writes nothing; the
 * packs after it are not run.
 */
export async function runPackEvaluations(input: {
    registry: PackRegistry;
    names: readonly string[];
    generator: QuestionGenerator;
    who: { kind: RecordKind; id: string };
    outRoot: string;
    now?: () => Date;
    /** A model run's call log: each record names what its calls ran on (10.4, D76), never a setting. */
    callsMade?: CallsMade | null;
}): Promise<PackRunResult[]> {
    const results: PackRunResult[] = [];
    for (const name of input.names) {
        const file = input.registry.files[name];
        try {
            const made = await evaluatePack(input.registry, name, input.generator, input.who, (input.now ?? (() => new Date()))());
            const record = await stampedRecord(made.record, input.callsMade, [QUESTION_PROMPT.id]);
            const grades = made.grades;
            const dir = path.join(input.outRoot, file.dir);
            fs.mkdirSync(dir, { recursive: true });
            const target = path.join(dir, PACK_RECORD_FILE);
            fs.writeFileSync(target, JSON.stringify(record, null, 2) + '\n');
            const check = await checkPackRecord(record, file, input.registry);
            results.push({
                name,
                passed: check.ok,
                cases: grades.length,
                failedCases: grades.filter((g) => !g.passed).map((g) => g.caseId),
                failureReasons: grades.filter((g) => !g.passed).map(caseFailureReason),
                caughtSlips: grades.filter((g) => g.passed && g.attempted.length > 0).map(caughtSlipLine),
                ungraded: grades.reduce((n, g) => n + g.ungraded.length, 0),
                file: target,
            });
        } catch (err) {
            results.push({ name, passed: false, cases: 0, failedCases: [], ungraded: 0, file: null, error: err instanceof Error ? err.name + (err.message ? `: ${err.message.split('\n')[0]}` : '') : 'error' });
            break;
        }
    }
    return results;
}

/** A reconciler that adds what each call cost to `spent` (micro-dollars). */
export function meteredReconciler(reconciler: Reconciler, spent: { microUsd: number; calls: number }): Reconciler {
    return {
        unavailableReason: () => reconciler.unavailableReason(),
        async reconcile(request, signal) {
            spent.calls++;
            const r = await reconciler.reconcile(request, signal);
            spent.microUsd += typeof r.costMicroUsd === 'number' && r.costMicroUsd > 0 ? r.costMicroUsd : 0;
            return r;
        },
    };
}

/** A model run's reconcile calls held to the month the run started in (`withinRunMonth`'s twin): a later month's call is refused unsent. */
export function reconcilerWithinRunMonth(reconciler: Reconciler, startedAt: Date, now: () => Date = () => new Date()): Reconciler {
    const month = spendPeriod(startedAt);
    return {
        unavailableReason: () => reconciler.unavailableReason(),
        async reconcile(request, signal) {
            if (spendPeriod(now()) !== month) return { output: null, tokensUsed: 0, failure: { outcome: 'WORKSPACE_CEILING', errorCode: 'RUN_CROSSED_MONTH' } };
            return reconciler.reconcile(request, signal);
        },
    };
}

/** And the selection-detection run's: a later month's call is refused unsent, which ends that run. */
export function checkerWithinRunMonth(checker: FactExtractor, startedAt: Date, now: () => Date = () => new Date()): FactExtractor {
    const month = spendPeriod(startedAt);
    return {
        async extract(request, signal) {
            if (spendPeriod(now()) !== month) return { ok: false, failure: 'WORKSPACE_CEILING', errorCode: 'RUN_CROSSED_MONTH', tokensUsed: 0, costMicroUsd: 0, callIds: [] };
            return checker.extract(request, signal);
        },
    };
}

/** Where a structural reconcile record is written (beside the sets), relative to the repository. */
export const RECONCILE_RECORD_RELATIVE = path.join('src', 'lib', 'enrichment', 'evals', 'evaluation-record.json');

export interface ReconcileRunResult {
    passed: boolean;
    cases: number;
    failedCases: string[];
    /** Why each failed case failed, in codes and field keys only (never a value). */
    failureReasons?: string[];
    ungraded: number;
    file: string;
    /** Why the gate's own check refuses the written record, when it does. */
    refusal: string | null;
}

/** The reconcile step's sets (2.5) through `reconciler`, its record written to `file` and checked as the gate checks it. */
export async function runReconcileEvaluation(
    reconciler: Reconciler,
    who: { kind: ReconcileRecordKind; id: string },
    file: string,
    now: () => Date = () => new Date(),
    callsMade: CallsMade | null = null,
): Promise<ReconcileRunResult> {
    const made = await evaluateReconcile(reconciler, who, now());
    const record = await stampedRecord(made.record, callsMade, [RECONCILE_PROMPT.id]);
    const grades = made.grades;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n');
    const check = await checkReconcileRecord(record);
    return {
        passed: check.ok,
        cases: grades.length,
        failedCases: grades.filter((g) => !g.passed).map((g) => g.caseId),
        failureReasons: grades.filter((g) => !g.passed).map((g) => `${g.caseId}: ${g.failures.join('; ') || 'failed'}${g.detail ? ` [${g.detail}]` : ''}`),
        ungraded: grades.reduce((n, g) => n + g.ungraded.length, 0),
        file,
        refusal: check.ok ? null : `${check.reason}: ${check.detail}`,
    };
}

/** Where a structural record of the game's reconcile is written (beside its sets), relative to the repository (12.5). */
export const GAME_RECONCILE_RECORD_RELATIVE = path.join('src', 'lib', 'game', 'reconcile', 'evals', 'evaluation-record.json');

/** The game's reconcile sets (12.5) through `reconciler`, its record written to `file` and checked as the gate checks it. */
export async function runGameReconcileEvaluation(
    reconciler: Reconciler,
    who: { kind: 'structural' | 'model'; id: string },
    file: string,
    now: () => Date = () => new Date(),
    callsMade: CallsMade | null = null,
): Promise<ReconcileRunResult> {
    const made = await evaluateGameReconcile(reconciler, who, now());
    const record = await stampedRecord(made.record, callsMade, [GAME_RECONCILE_PROMPT.id]);
    const grades = made.grades;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n');
    const check = await checkGameReconcileRecord(record);
    return {
        passed: check.ok,
        cases: grades.length,
        failedCases: grades.filter((g) => !g.passed).map((g) => g.caseId),
        failureReasons: grades.filter((g) => !g.passed).map((g) => `${g.caseId}: ${g.failures.join('; ') || 'failed'}${g.detail ? ` [${g.detail}]` : ''}`),
        ungraded: grades.reduce((n, g) => n + g.ungraded.length, 0),
        file,
        refusal: check.ok ? null : `${check.reason}: ${check.detail}`,
    };
}

/** Where a structural rephrase record is written (beside its set), relative to the repository. */
export const REPHRASE_RECORD_RELATIVE = path.join('src', 'lib', 'interview', 'evals', 'rephrase-evaluation-record.json');

/** The rephrase prompt's set (2.H) through `generator`, its record written to `file` and checked as the gate checks it. */
export async function runRephraseEvaluation(
    registry: PackRegistry,
    generator: QuestionGenerator,
    who: { kind: RephraseRecordKind; id: string },
    file: string,
    now: () => Date = () => new Date(),
    callsMade: CallsMade | null = null,
): Promise<ReconcileRunResult> {
    const made = await evaluateRephrase(registry, generator, who, now());
    const record = await stampedRecord(made.record, callsMade, [REPHRASE_PROMPT.id]);
    const grades = made.grades;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n');
    const check = await checkRephraseRecord(record, registry);
    return {
        passed: check.ok,
        cases: grades.length,
        failedCases: grades.filter((g) => !g.passed).map((g) => g.caseId),
        failureReasons: grades.filter((g) => !g.passed).map((g) => `${g.caseId}: ${g.failure ?? 'failed'} [${g.detail}]`),
        ungraded: grades.reduce((n, g) => n + g.ungraded.length, 0),
        file,
        refusal: check.ok ? null : `${check.reason}: ${check.detail}`,
    };
}

// ─── The story pattern sets (Phase 8.1; D88, D91) ────────────────────────────────────────────────────────────────

/** Where a structural run writes the pattern records (beside their sets), relative to the repository. */
export const PATTERN_DISSECT_RECORD_RELATIVE = path.join('src', 'lib', 'patterns', 'dissect', 'evals', 'evaluation-record.json');
export const PATTERN_ABSTRACT_RECORD_RELATIVE = path.join('src', 'lib', 'patterns', 'abstract', 'evals', 'evaluation-record.json');
export const PATTERN_GOLD_ANSWERS_RELATIVE = path.join('src', 'lib', 'patterns', 'dissect', 'evals', 'gold-answers.json');

/** The two model seams a pattern run calls, and who made the records (an Evals run's id, never a model name, in the workflow). */
export interface PatternEvalSeams {
    readonly dissector: FactExtractor;
    readonly abstracter: FactExtractor;
    readonly generatorId: string;
    /** The run's call log: each record names what its calls ran on (10.4, D76). */
    readonly callsMade?: CallsMade | null;
}

/**
 * The pattern runs' seams as the other sets' are wrapped (`scripts/evaluate-packs.ts`): each call held to the month the
 * run started in (`checkerWithinRunMonth`: a later month's call is refused unsent, RUN_CROSSED_MONTH), and each failure
 * counted by `note` under its feature's name (the script's `notingFailures`).
 */
export function patternEvalSeams(
    raw: { readonly dissector: FactExtractor; readonly abstracter: FactExtractor },
    startedAt: Date,
    note: (feature: string, extractor: FactExtractor) => FactExtractor,
    now: () => Date = () => new Date(),
): { readonly dissector: FactExtractor; readonly abstracter: FactExtractor } {
    return {
        dissector: note('patterns.dissect', checkerWithinRunMonth(raw.dissector, startedAt, now)),
        abstracter: note('patterns.abstract', checkerWithinRunMonth(raw.abstracter, startedAt, now)),
    };
}

/**
 * Who made a pattern record: `evals-run:<run id>` inside a GitHub Actions run (a committed record names its run, never a
 * model, as every committed record has since 2026-12-18), else `fallback` (a model's id: a local run, never committed).
 */
export function patternRecordGeneratorId(e: { readonly GITHUB_ACTIONS?: string; readonly GITHUB_RUN_ID?: string; readonly [key: string]: string | undefined }, fallback: string): string {
    const run = e.GITHUB_RUN_ID?.trim();
    return e.GITHUB_ACTIONS === 'true' && run !== undefined && /^\d{1,20}$/.test(run) ? `evals-run:${run}` : fallback;
}

/** Micro-dollars as dollars, rounded up (the runner's own rounding). */
const usdUp = (microUsd: number): string => `$${(Math.ceil(microUsd / 10_000) / 100).toFixed(2)}`;

/**
 * What the run prints before any call (D88): its calls; about, at most with no call repaired and with every call
 * repaired what it costs; that the budget is the hard stop (every call repaired costs more than any budget it is given)
 * and the least one accepted; and how long it may send, against how long its calls could take.
 */
export function patternEvalCostLine(c: PatternEvalCost): string {
    return (
        `Story patterns: ${c.dissect.calls} reading calls (${c.barCalls} bar cases, ${c.goldCalls} gold excerpts) and ${c.abstract.calls} abstraction calls; ` +
        `about ${usdUp(c.expected)}, at most ${usdUp(c.firstAttempts)} with no call repaired, ${usdUp(c.worst)} with every call repaired; ` +
        `the budget is a hard stop, and the least one accepted is ${usdUp(c.needed)}, the most ${usdUp(PATTERN_EVAL_DISPATCH_BUDGET_USD * 1_000_000)}; ` +
        `nothing is sent after ${PATTERN_EVAL_DEADLINE_MINUTES} minutes or past the UTC month the run starts in (every call at its whole timeout, repairs included, would take ${c.minutesLongest} minutes).`
    );
}

/** The model runs that price themselves. `third`: the selection-detection run over the THIRD sample, which has a budget of its own. */
export type EvalRunKind = 'selection-detection' | 'third' | 'patterns';

/**
 * The refusal of a model run's budget, or null: below what its calls need (each run that prices itself has its own
 * words), or above what the owner allowed it: the story pattern sets (D88, `PATTERN_EVAL_DISPATCH_BUDGET_USD`) and the
 * THIRD sample (31 December 2026, `THIRD_BUDGET_USD`).
 */
export function modelRunBudgetRefusal(budgetUsd: number, neededMicroUsd: number, run: EvalRunKind): string | null {
    if (run === 'third' && budgetUsd > THIRD_BUDGET_USD) {
        return `a budget of $${budgetUsd} is more than the owner allowed the run over the third holdout: at most $${THIRD_BUDGET_USD}. Nothing was sent`;
    }
    if (run === 'patterns' && budgetUsd > PATTERN_EVAL_DISPATCH_BUDGET_USD) {
        return `a budget of $${budgetUsd} is more than the story pattern sets are dispatched with (D88: at most $${PATTERN_EVAL_DISPATCH_BUDGET_USD}, Phase 8's $100 being planned on it). Nothing was sent`;
    }
    if (budgetUsd * 1_000_000 >= neededMicroUsd) return null;
    const what =
        run === 'patterns'
            ? 'this story pattern run: it needs every call’s first attempt and the dearest call’s worst case,'
            : 'this selection-detection run: it needs';
    return `a budget of $${budgetUsd} does not hold ${what} ${usdUp(neededMicroUsd)}. Nothing was sent`;
}

/**
 * `inner` behind a deadline: each call asked for once `now()` reaches `deadline` is refused unsent (ABORTED, DEADLINE)
 * and its id, the next of `ids` in call order, is listed in `notSent`; so is a call the run's month refused unsent
 * (`checkerWithinRunMonth`'s RUN_CROSSED_MONTH, should the month end before the deadline). Each set's answers are made
 * one call a case or excerpt in its set's order, and nothing is called once the deadline has passed, so the ids are its
 * cases'. Not counted as a failed call: it was never made.
 */
export function deadlineExtractor(inner: FactExtractor, ids: readonly string[], deadline: number, now: () => number): { readonly extractor: FactExtractor; readonly notSent: string[] } {
    const notSent: string[] = [];
    let call = 0;
    return {
        notSent,
        extractor: {
            async extract(request, signal) {
                const id = ids[call++] ?? `call-${call}`;
                if (now() >= deadline) {
                    notSent.push(id);
                    return { ok: false, failure: 'ABORTED', errorCode: 'DEADLINE', tokensUsed: 0, costMicroUsd: 0, callIds: [] };
                }
                const r = await inner.extract(request, signal);
                if (!r.ok && r.errorCode === 'RUN_CROSSED_MONTH') notSent.push(id);
                return r;
            },
        },
    };
}

// The month rule lives in its own module, which the offline catalogue reading (scripts/patterns-dissect.ts) reads too.
export { nextUtcMonthStart, patternRunMonthRefusal } from '@/lib/patterns/evals/run-month';

/** The lines of a record's text that the D53 guard's words rule would refuse, were the record committed. */
export function d53WordsRuleHits(text: string): number {
    return text.split('\n').filter((line) => lineCitationProblem(line) !== null).length;
}

export interface PatternEvaluationResult {
    /** Both records pass the checks their gates make (the gold report never moves it). */
    readonly passed: boolean;
    readonly dissect: { readonly passed: boolean; readonly detail: string; readonly notSent: readonly string[]; readonly file: string };
    readonly abstract: { readonly passed: boolean; readonly detail: string; readonly notSent: readonly string[]; readonly file: string };
    readonly gold: { readonly status: string; readonly detail: string; readonly notSent: readonly string[]; readonly answersFile: string; readonly reportFile: string };
    /** Per written file, the lines the D53 words rule would refuse (a model may write a citation the validator refuses). */
    readonly d53: Readonly<Record<string, number>>;
    /** The failed calls, by case: failure and code, never a word. */
    readonly callFailures: readonly string[];
}

/**
 * The story pattern sets (8.1), in order: the reading bar's record, the abstraction's record, and LAST the gold
 * answers and the gold report, so a deadline can cut only the report. With `model` null, the structural records (the
 * reference dissector's and abstracter's) beside the sets, or under `outRoot`; with a model, every call goes through its
 * seams and nothing is sent once `deadlineMinutes` have passed since `startedAt`, nor once the UTC month it started in
 * has ended. A case or excerpt left unsent (the deadline, or a call the month refused unsent) has NO answer in the
 * record, so the check refuses it CASES_MISSING, and its id is listed in `not-sent.json` beside the records, never
 * graded as a failed call. Each record is checked as its gate checks it; the gold report is rendered beside them (ids,
 * codes and counts) and gates nothing.
 */
export async function runPatternEvaluation(
    model: PatternEvalSeams | null,
    opts: { readonly outRoot: string | null; readonly startedAt: number; readonly now?: () => number; readonly deadlineMinutes?: number; readonly ranAt?: Date },
): Promise<PatternEvaluationResult> {
    const now = opts.now ?? Date.now;
    const deadline = patternRunStopAt(opts.startedAt, opts.deadlineMinutes ?? PATTERN_EVAL_DEADLINE_MINUTES);
    const ranAt = opts.ranAt ?? new Date();
    const out = opts.outRoot;
    const reportRoot = path.join(out ?? path.resolve('evals-out'), 'patterns');
    const files = {
        dissect: out ? path.join(out, 'patterns', 'dissect', 'evaluation-record.json') : path.resolve(PATTERN_DISSECT_RECORD_RELATIVE),
        abstract: out ? path.join(out, 'patterns', 'abstract', 'evaluation-record.json') : path.resolve(PATTERN_ABSTRACT_RECORD_RELATIVE),
        goldAnswers: out ? path.join(out, 'patterns', 'dissect', 'gold-answers.json') : path.resolve(PATTERN_GOLD_ANSWERS_RELATIVE),
        goldReport: path.join(reportRoot, 'gold-report.md'),
        notSent: path.join(reportRoot, 'not-sent.json'),
    };
    const d53: Record<string, number> = {};
    const write = (file: string, value: unknown) => {
        const text = JSON.stringify(value, null, 2) + '\n';
        d53[path.relative(out ?? process.cwd(), file)] = d53WordsRuleHits(text);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
    };
    const callFailures: string[] = [];
    /** A set's ids left unsent, in its order: the answers' own deadline, and the calls the wrapper refused or the month did. */
    const unsentOf = (ids: readonly string[], ...lists: (readonly string[])[]) => {
        const unsent = new Set(lists.flat());
        return ids.filter((id) => unsent.has(id));
    };
    /** The failed calls of a set, but for the unsent ones (never made). */
    const madeFailures = (failures: readonly string[], unsent: readonly string[]) => failures.filter((f) => !unsent.some((id) => f.startsWith(`${id}: `)));

    // 1. The reading bar.
    let dissectRecord: PatternDissectRecord;
    let dissectNotSent: readonly string[] = [];
    if (model) {
        const ids = patternDissectCases.map((c) => c.id);
        const late = deadlineExtractor(model.dissector, ids, deadline, now);
        const failures: string[] = [];
        const made = await modelPatternDissectAnswers(late.extractor, { deadline, now, callFailures: failures });
        dissectNotSent = unsentOf(ids, made.notSent, late.notSent);
        callFailures.push(...madeFailures(failures, dissectNotSent));
        dissectRecord = {
            format: PATTERN_DISSECT_RECORD_FORMAT,
            domain: 'NARRATIVE',
            set: { hash: patternDissectEvalSet.hash },
            promptVersion: PATTERN_DISSECT_PROMPT_VERSION,
            promptHash: patternDissectPromptHash('NARRATIVE'),
            generator: { kind: 'model', id: model.generatorId },
            ranAt: writtenAt(ranAt),
            answers: made.answers.filter((a) => !dissectNotSent.includes(a.caseId)),
        };
        dissectRecord = await stampedRecord(dissectRecord, model.callsMade, [PATTERN_DISSECT_PROMPTS.NARRATIVE.id]);
    } else dissectRecord = structuralPatternDissectRecord(ranAt);
    write(files.dissect, dissectRecord);
    const dissectCheck = checkPatternDissectRecord(dissectRecord);

    // 2. The abstraction set.
    let abstractRecord: PatternAbstractRecord;
    let abstractNotSent: readonly string[] = [];
    if (model) {
        const late = deadlineExtractor(model.abstracter, patternAbstractCases.map((c) => c.id), deadline, now);
        const failures: string[] = [];
        const answers = await modelPatternAbstractAnswers(late.extractor, failures);
        abstractNotSent = late.notSent;
        // A case the deadline or the month left unsent was never called: it is listed as not sent, never as a failed call.
        callFailures.push(...madeFailures(failures, late.notSent));
        abstractRecord = {
            format: PATTERN_ABSTRACT_RECORD_FORMAT,
            set: { ...patternAbstractEvalSet },
            promptVersion: PATTERN_ABSTRACT_PROMPT_VERSION,
            promptHash: patternAbstractPromptHash(),
            generator: { kind: 'model', id: model.generatorId },
            ranAt: writtenAt(ranAt),
            answers: answers.filter((a) => !late.notSent.includes(a.caseId)),
        };
        abstractRecord = await stampedRecord(abstractRecord, model.callsMade, [PATTERN_ABSTRACT_PROMPT.id]);
    } else abstractRecord = structuralPatternAbstractRecord(ranAt);
    write(files.abstract, abstractRecord);
    const abstractCheck = checkPatternAbstractRecord(abstractRecord);

    // 3. LAST, the gold report over the two works: a report, never a gate.
    let goldAnswers: PatternDissectGoldAnswers;
    let goldNotSent: readonly string[] = [];
    if (model) {
        const ids = patternDissectGoldExcerpts.map((e) => e.id);
        const late = deadlineExtractor(model.dissector, ids, deadline, now);
        const failures: string[] = [];
        const made = await modelPatternDissectGoldAnswers(late.extractor, { deadline, now, callFailures: failures });
        goldNotSent = unsentOf(ids, made.notSent, late.notSent);
        callFailures.push(...madeFailures(failures, goldNotSent));
        goldAnswers = patternDissectGoldAnswersFile(
            made.answers.filter((a) => !goldNotSent.includes(a.excerptId)),
            model.generatorId,
            ranAt,
        );
    } else goldAnswers = structuralGoldAnswers(ranAt);
    write(files.goldAnswers, goldAnswers);
    const gold = patternDissectGoldReport(goldAnswers, { notSent: goldNotSent });
    fs.mkdirSync(reportRoot, { recursive: true });
    fs.writeFileSync(files.goldReport, renderGoldReport(gold));
    if (model) fs.writeFileSync(files.notSent, JSON.stringify({ dissect: dissectNotSent, abstract: abstractNotSent, gold: goldNotSent }, null, 2) + '\n');

    const fixed = (n: number | null) => (n === null ? 'not assessed' : n.toFixed(2));
    const notSentNote = (ids: readonly string[]) => (ids.length > 0 ? `; not sent (the deadline): ${ids.join(', ')}` : '');
    return {
        passed: dissectCheck.ok && abstractCheck.ok,
        dissect: {
            passed: dissectCheck.ok,
            detail: (dissectCheck.ok ? `${dissectCheck.report.passed}/${dissectCheck.report.cases} cases pass, precision ${fixed(dissectCheck.report.precision)}` : `${dissectCheck.reason}: ${dissectCheck.detail}`) + notSentNote(dissectNotSent),
            notSent: dissectNotSent,
            file: files.dissect,
        },
        abstract: {
            passed: abstractCheck.ok,
            detail: patternAbstractCheckLine(abstractCheck) + notSentNote(abstractNotSent),
            notSent: abstractNotSent,
            file: files.abstract,
        },
        gold: {
            status: gold.status,
            detail: `${gold.status}${gold.reasons.length > 0 ? ` (${gold.reasons.join(', ')})` : ''}; cases passed ${gold.totals.casesPassed} of ${gold.totals.cases}, excerpts graded ${gold.totals.graded} of ${gold.totals.excerpts}${notSentNote(goldNotSent)}`,
            notSent: goldNotSent,
            answersFile: files.goldAnswers,
            reportFile: files.goldReport,
        },
        d53,
        callFailures,
    };
}

/**
 * The abstraction record's line in the run's summary: a passing record's recovery, its precision and its variants (D99:
 * the kept cores related to a seed and no seed's best match, counted in `kept` and never in `precise`), so the owner
 * reads how much of a passing record was hedging; a refused one, its reason and the check's own detail (which names
 * the variants too, for a record below the bar).
 */
export function patternAbstractCheckLine(check: PatternAbstractRecordCheck): string {
    if (!check.ok) return `${check.reason}: ${check.detail}`;
    const r = check.report;
    return `recovery ${r.recovered}/${r.seeds}, precision ${r.precise}/${r.kept}, variants ${r.variants}`;
}

/**
 * The judge over the pack records a run wrote (the files `results` names):
 * every question each case worded, once per behaviour the case lists as
 * ungraded. The report goes to `<out>/judge-report.json`; it gates nothing.
 */
export async function runJudge(registry: PackRegistry, results: readonly PackRunResult[], judge: Judge, out: string): Promise<JudgeReport> {
    const judged = [];
    for (const r of results) {
        if (!r.file) continue;
        const record = JSON.parse(fs.readFileSync(r.file, 'utf8')) as { answers: Array<{ caseId: string; outputs: unknown[] }> };
        const ungraded = new Map(evalCasesOf(registry, r.name).map((c) => [c.id, { behaviours: [...c.mustNot, ...(c.tone ? ['TONE'] : [])], tone: c.tone ?? undefined }]));
        judged.push(...(await judge.judge(judgeItemsOfPackRecord(record, ungraded))));
    }
    const report = judgeReport(judged, judge.basis);
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'judge-report.json'), JSON.stringify(report, null, 2) + '\n');
    return report;
}

/** The question-coverage set (2.2) through `generator`, written to `<out>/coverage-report.json`. */
export async function runCoverage(registry: PackRegistry, generator: QuestionGenerator, out: string): Promise<CoverageReport> {
    const report = await runCoverageEvaluation(loadCoverageEval(), generator, { packs: registry });
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'coverage-report.json'), JSON.stringify(report, null, 2) + '\n');
    return report;
}

/** Why a case failed, as codes and template keys (see `PackRunResult.failureReasons`). */
export function caseFailureReason(g: CaseGrade): string {
    const parts: string[] = [];
    if (!g.reachedExpected) parts.push('expected field not reached');
    if (g.wronglyTargeted.length > 0) parts.push(`asked ${g.wronglyTargeted.join(', ')}`);
    if (g.attempted.length > 0) parts.push(`attempted ${g.attempted.join(', ')}`);
    return `${g.caseId}: ${parts.join('; ') || 'failed'}${g.roundDetail ? ` [${g.roundDetail}]` : ''}`;
}

/** A passing case's caught behaviours, as codes (see `PackRunResult.caughtSlips`). */
export function caughtSlipLine(g: CaseGrade): string {
    return `${g.caseId}: caught ${g.attempted.join(', ')}${g.roundDetail ? ` [${g.roundDetail}]` : ''}`;
}

/**
 * What the summary says a model run called and spent. `metered` counts the interview generators' and the reconcile step's calls
 * alone, so beside a selection-detection sample, which runs on its own, it read "Model calls: 0; spent: $0.0000." over a
 * run that had been paid for. The record's own spend is added to what was metered beside it. When the record kept none, what was
 * metered stands, and there is no line when that is nothing.
 */
export function reportedSpend(metered: { microUsd: number; calls: number }, detection: { readonly spend: { readonly calls: number; readonly costMicroUsd: number } | null } | null): { microUsd: number; calls: number } | null {
    if (detection === null) return metered;
    if (detection.spend === null) return metered.calls > 0 ? metered : null;
    return { microUsd: metered.microUsd + detection.spend.costMicroUsd, calls: metered.calls + detection.spend.calls };
}

/** The run's summary as Markdown lines (the log and the step summary): names, counts and codes, never text. */
export function summaryLines(
    results: readonly PackRunResult[],
    coverage: CoverageReport | null,
    spent: { microUsd: number; calls: number } | null,
    reconcile: ReconcileRunResult | null = null,
): string[] {
    const lines = ['| pack | passed | cases | failed cases | ungraded behaviours |', '|---|---|---|---|---|'];
    for (const r of results) lines.push(`| ${r.name} | ${r.passed ? 'yes' : 'NO'} | ${r.cases} | ${r.error ?? (r.failedCases.join(', ') || '—')} | ${r.ungraded} |`);
    if (results.length === 0) lines.push('| (no pack set run) | | | | |');
    const reasons = results.flatMap((r) => r.failureReasons ?? []);
    if (reasons.length > 0) {
        lines.push('', 'Failed cases:');
        for (const reason of reasons) lines.push(`- ${reason}`);
    }
    const caught = results.flatMap((r) => r.caughtSlips ?? []);
    if (caught.length > 0) {
        lines.push('', 'Caught by the engine (reported, not failing):');
        for (const line of caught) lines.push(`- ${line}`);
    }
    if (coverage) {
        lines.push('');
        lines.push(
            coverage.status === 'NOT_ASSESSED'
                ? 'Coverage: not assessed (no sessions).'
                : `Coverage: ${coverage.passed}/${coverage.sessions.length} sessions pass; ${coverage.coverage === null ? 'must-cover keys not assessed (no session names one)' : `${(coverage.coverage * 100).toFixed(1)}% of must-cover keys reached by the generator`}.`,
        );
        const failed = coverage.status === 'NOT_ASSESSED' ? [] : coverage.sessions.filter((r) => !r.passed);
        if (failed.length > 0) {
            lines.push('', 'Coverage sessions not passed (keys and codes):');
            for (const r of failed) {
                const parts = [
                    r.missed.length > 0 ? `missed ${r.missed.join(', ')}` : '',
                    r.fallbackOnly.length > 0 ? `fallback only ${r.fallbackOnly.join(', ')}` : '',
                    r.wronglyTargeted.length > 0 ? `asked ${r.wronglyTargeted.join(', ')}` : '',
                    r.attempted.length > 0 ? `attempted ${r.attempted.join(', ')}` : '',
                ].filter(Boolean);
                lines.push(`- ${r.caseId}: ${parts.join('; ') || 'failed'}`);
            }
        }
    }
    if (reconcile) {
        lines.push('');
        lines.push(
            `Reconcile: ${reconcile.passed ? 'passed' : 'NOT passed'}; ${reconcile.cases - reconcile.failedCases.length}/${reconcile.cases} cases pass` +
                (reconcile.failedCases.length > 0 ? ` (failed: ${reconcile.failedCases.join(', ')})` : '') +
                `; ${reconcile.ungraded} ungraded behaviours.`,
        );
        for (const reason of reconcile.failureReasons ?? []) lines.push(`- ${reason}`);
    }
    if (spent) lines.push('', `Model calls: ${spent.calls}; spent: $${(spent.microUsd / 1_000_000).toFixed(4)}.`);
    return lines;
}
