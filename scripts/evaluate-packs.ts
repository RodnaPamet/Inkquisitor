/**
 * `npm run packs:evaluate` — run the interview packs' evaluation sets and
 * write their evaluation records (Phase 2.3). The options are in
 * src/lib/interview/evals/run-evaluations.ts.
 *
 *   npm run packs:evaluate
 *       the STRUCTURAL generator over every pack; each record is written
 *       beside its pack (src/lib/interview/packs/<group>/<dir>/evaluation-record.json).
 *       Development and test mount on these; production never does (D11).
 *       Re-run after editing a pack, its evals.json, the situations or the
 *       question prompt: the mount gate refuses a record that no longer matches.
 *
 *   npm run packs:evaluate -- --reconcile [--no-packs]
 *       also the reconcile step's evaluation sets (Phase 2.5): with the
 *       structural (reference) reconciler, its record is written beside the
 *       sets (src/lib/enrichment/evals/evaluation-record.json). Re-run after
 *       editing the sets, the reconcile prompt or its output schema.
 *
 *   npm run packs:evaluate -- --game [--no-packs]
 *       also the GAME'S reconcile sets (12.5): with its structural (reference) reconciler, its record is written beside
 *       them (src/lib/game/reconcile/evals/evaluation-record.json). Re-run after editing the sets, the game's prompt or
 *       its output schema. A model run makes one call a case with an answer.
 *
 *   npm run packs:evaluate -- --sources [--no-packs]
 *       also source fact extraction's set (Phase 4.0): the reference
 *       extractor's record beside the set (src/lib/sources/evals/
 *       evaluation-record.json). Re-run after editing the set, the extraction
 *       prompt or its output schema.
 *
 *   npm run packs:evaluate -- --materials [--no-packs]
 *       The submission materials' set (Phase 6.3, D40): one record for the nine material prompts, written
 *       beside the set (src/lib/materials/evals/evaluation-record.json). Re-run after editing the set, a
 *       material prompt or the output schema.
 *
 *   npm run packs:evaluate -- --draft-read [--no-packs]
 *       also the nightly draft reading's set (Phase 5.3, D35): the reference
 *       reader's record beside the set (src/lib/draft-facts/evals/
 *       evaluation-record.json). Re-run after editing the set, the draft-reading
 *       prompt or its output schema.
 *
 *   npm run packs:evaluate -- --bible-facts [--no-packs]
 *       also bible fact extraction's set (Phase 4.1, D27): the reference
 *       extractor's record beside the set (src/lib/facts/evals/
 *       evaluation-record.json). Re-run after editing the set, the bible fact
 *       prompt or its output schema.
 *
 *   npm run packs:evaluate -- --continuity [--no-packs]
 *       also the deep continuity check's set (Phase 4.2, D28): the reference
 *       checker's record beside the set (src/lib/continuity/evals/
 *       evaluation-record.json). Re-run after editing the set, the continuity
 *       prompt or its output schema.
 *
 *   npm run packs:evaluate -- --selection-detection[=FRESH|CLEAN60|THIRD|FIRST] [--no-packs]
 *       also the reasoning roadmap's selection-detection report, on one sample:
 *       does the deep check flag the pairs the typed selector shows (FRESH, the
 *       default), or does the selector raise more false flags over sixty cases
 *       that hold no contradiction (CLEAN60; what passes and what fails was
 *       fixed before the run: clean-false-alarms.ts), or is picking facts by
 *       meaning adopted (THIRD: the semantic arm against the typed selector, by
 *       the rule fixed before the run, third-rule.ts). THIRD runs only with its
 *       committed similarities (third-scores.ts), and under a model only while
 *       an answer could still lead to adoption, with a budget of at most $15.
 *       Structural: the reference
 *       checker, proving the harness; under `--generator model`, deep calls
 *       whose number and cost are printed first (the Evals workflow's
 *       `selection_detection` input). A model run is refused a budget its
 *       calls could not fit, before anything is sent. A call the model never
 *       answered is reported as failed, and the report as INCOMPLETE. Written
 *       under --out (default evals-out/) after every case; a report, never a
 *       gate, never committed.
 *
 *   npm run packs:evaluate -- --patterns [--no-packs]
 *       also the story pattern sets (Phase 8.1; D88, D91): the reading bar (src/lib/patterns/dissect/evals/), the
 *       abstraction set (src/lib/patterns/abstract/evals/) and, last, the gold report over the two works. Structural:
 *       the reference dissector's and abstracter's records beside the sets, and the gold placeholder answers. Under
 *       `--generator model` it runs ALONE (the Evals workflow's `patterns` input): its calls and at most what they cost
 *       are printed before anything is provisioned; a budget below what they need, or above what D88 dispatches them
 *       with, is refused, and so is a run that could still be sending as its UTC month ends (`patternRunMonthRefusal`);
 *       and nothing is sent once `PATTERN_EVAL_DEADLINE_MINUTES` have passed or the month has (an unsent case has no
 *       answer, so its record says CASES_MISSING; `patterns/not-sent.json` lists it). Re-run after editing a set,
 *       either prompt or its output schema.
 *
 *   npm run packs:evaluate -- --question-order [--no-packs]
 *       also the interview tie-break's set (Phase 4.4, D30 item 4): its record
 *       beside it (src/lib/interview/question-order/evals/).
 *
 *   npm run packs:evaluate -- --book-level [--no-packs]
 *       also the book-level interrogation sets (Phase 4.3, D29): the stress
 *       test's, the gap hunt ranking's and the long-session rounds summary's,
 *       each reference's record beside its set (src/lib/stress-test/evals/,
 *       src/lib/gap-hunt/evals/, src/lib/interview/evals/compaction-*).
 *       Re-run after editing a set, one of those prompts or its schema.
 *
 *   npm run packs:evaluate -- --research [--no-packs]
 *       also the research agent's evaluation sets (Phase 2.6): the
 *       deterministic researcher's record is written beside the sets
 *       (src/lib/research/evals/evaluation-record.json). Re-run after editing
 *       the sets, the research prompts or their output schemas.
 *
 *   npm run packs:evaluate -- --rephrase [--no-packs]
 *       also the rephrase prompt's set (Phase 2.H, "Ask me this
 *       differently"): the structural rephraser's record is written beside
 *       the set (src/lib/interview/evals/rephrase-evaluation-record.json).
 *       Re-run after editing the set or the rephrase prompt.
 *
 *   npm run packs:evaluate -- --prose-judge [--no-packs]
 *       the prose-check usefulness judge (5.H-b, roadmap 5.H item 3): a model labels each of the 500 sampled prose
 *       findings (public-domain text) against the rubric, and the report says where it disagrees with the rubric's
 *       labels. A REPORT, never a gate and never committed: written under --out (or evals-out/), and on a structural
 *       run (no key) every item reads NOT JUDGED — nothing is called.
 *   npm run packs:evaluate -- --judge
 *       also judge the ungraded behaviours of the pack records the run wrote
 *       (the structural judge here; the model judge on a model run). The
 *       report is evals-out/judge-report.json (or under --out); it gates
 *       nothing: no pass bar is set until real-model evidence argues one.
 *
 *   npm run packs:evaluate -- --generator model --out evals-out [--packs a,b] [--coverage] [--reconcile]
 *       a REAL model, through the product's own wired generator and 2.1's
 *       `callStructured` (guard, fence, ledger and spend ceiling all apply),
 *       in a throwaway workspace provisioned for the run. Needs
 *       ANTHROPIC_API_KEY (it never falls back to the structural generator), a
 *       migrated database (DATABASE_URL) and the run's budget in
 *       AI_MONTHLY_CEILING_USD_DEFAULT (the throwaway workspace's ceiling, so
 *       2.1 stops the run when it is spent). Run by the `Evals` workflow
 *       (.github/workflows/evals.yml); its records are an artifact a person
 *       reviews and commits.
 *
 * Exit codes: 0 every pack run passed; 1 a pack failed or a run stopped; 2 the
 * run could not start (arguments, configuration, no key). Prints names, counts
 * and codes, never pack or model text.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import * as path from 'node:path';
import { getPacks, PACKS_DIR } from '../src/lib/interview/packs';
import { structuralGenerator, STRUCTURAL_GENERATOR_ID } from '../src/lib/interview/evals/structural-generator';
import {
    checkerWithinRunMonth,
    metered,
    modelRunBudgetRefusal,
    type EvalRunKind,
    reportedSpend,
    modelRunBudgetUsd,
    parseEvalArgs,
    patternEvalCostLine,
    patternEvalSeams,
    patternRecordGeneratorId,
    patternRunMonthRefusal,
    runPatternEvaluation,
    runCoverage,
    runPackEvaluations,
    selectedPacks,
    summaryLines,
    withinRunMonth,
    type EvalArgs,
} from '../src/lib/interview/evals/run-evaluations';
import type { QuestionGenerator } from '../src/lib/interview/generator';
import type { Reconciler } from '../src/lib/enrichment/reconciler';
import { REFERENCE_RECONCILER_ID, referenceReconciler } from '../src/lib/enrichment/evals/evaluation';
import {
    GAME_RECONCILE_RECORD_RELATIVE,
    meteredReconciler,
    reconcilerWithinRunMonth,
    RECONCILE_RECORD_RELATIVE,
    REPHRASE_RECORD_RELATIVE,
    runGameReconcileEvaluation,
    runReconcileEvaluation,
    runRephraseEvaluation,
} from '../src/lib/interview/evals/run-evaluations';
import { GAME_REFERENCE_RECONCILER_ID, gameReferenceReconciler } from '../src/lib/game/reconcile/evals/evaluation';
import { STRUCTURAL_REPHRASER_ID, structuralRephraser } from '../src/lib/interview/evals/rephrase-evaluation';
import { modelJudge, structuralJudge, type Judge } from '../src/lib/evals/judge';
import { judgeProseUsefulness, type ProseJudgeCaller, type ProseJudgeItem } from '../src/lib/evals/prose-judge';
import { corpusBookInfo } from '../src/lib/prose-checks/usefulness/books';
import { rubricLabel } from '../src/lib/prose-checks/usefulness/rubric';
import type { UsefulnessSample } from '../src/lib/prose-checks/usefulness/sample';
import { writeFileSync, mkdirSync } from 'node:fs';
import type { FactExtractor } from '../src/lib/sources/extractor';
import { checkExtractionRecord, EXTRACTION_RECORD_FORMAT, extractionPromptHash, modelExtractionAnswers, structuralExtractionRecord } from '../src/lib/sources/evals/evaluation';
import { extractionEvalSet } from '../src/lib/sources/evals/eval-set';
import { EXTRACT_PROMPT, EXTRACT_PROMPT_VERSION } from '../src/lib/sources/prompt';

import { BIBLE_FACTS_RECORD_FORMAT, bibleFactsPromptHash, checkBibleFactsRecord, modelBibleFactsAnswers, structuralBibleFactsRecord } from '../src/lib/facts/evals/evaluation';
import { bibleFactEvalSet } from '../src/lib/facts/evals/eval-set';
import { BIBLE_FACTS_PROMPT, BIBLE_FACTS_PROMPT_VERSION } from '../src/lib/facts/prompt';
import { checkDraftReadRecord, DRAFT_READ_RECORD_FORMAT, draftReadPromptHash, modelDraftReadAnswers, structuralDraftReadRecord } from '../src/lib/draft-facts/evals/evaluation';
import { draftReadEvalSet } from '../src/lib/draft-facts/evals/eval-set';
import { checkMaterialsRecord, modelMaterialAnswers, modelMaterialsRecord, structuralMaterialsRecord } from '../src/lib/materials/evals/evaluation';
import type { MaterialKind } from '../src/lib/materials/vocabulary';
import { DRAFT_READ_PROMPT, DRAFT_READ_PROMPT_VERSION } from '../src/lib/draft-facts/prompt';

import { CONTINUITY_RECORD_FORMAT, continuityPromptHash, checkContinuityRecord, modelContinuityAnswers, structuralContinuityRecord, type ContinuitySetReport } from '../src/lib/continuity/evals/evaluation';
import { continuityEvalSet } from '../src/lib/continuity/evals/eval-set';
import { armPairFor, checkDetectionRecord, detectionRecord, detectionSpend, DETECTION_SAMPLES, pairedDetection, semanticPair, type ArmPair, type DetectionRecord, type DetectionSampleName, type DetectionSpend, type ShownDetected } from '../src/lib/continuity/evals/selection/detection';
import { armFreeCostBound, detectionCost } from '../src/lib/continuity/evals/selection/detection-cost';
import { cleanReport, type CleanVerdict } from '../src/lib/continuity/evals/selection/clean-false-alarms';
import type { SemanticScores } from '../src/lib/continuity/evals/selection/semantic';
import { thirdCases } from '../src/lib/continuity/evals/selection/third-cases';
import { recentPairs, thirdReport, thirdStop, thirdStopLine, thirdSummary } from '../src/lib/continuity/evals/selection/third-report';
import { readThirdScores, thirdRunPair } from '../src/lib/continuity/evals/selection/third-scores';
import { falseAlarmReport, labelPairs, plantedRecall, unexpectedPairs } from '../src/lib/continuity/evals/selection/false-alarms';
import { CONTINUITY_PROMPT, CONTINUITY_PROMPT_VERSION } from '../src/lib/continuity/prompt';

import { checkStressTestRecord, modelStressTestAnswers, STRESS_TEST_RECORD_FORMAT, stressTestPromptHash, structuralStressTestRecord } from '../src/lib/stress-test/evals/evaluation';
import { stressTestEvalSet } from '../src/lib/stress-test/evals/eval-set';
import { STRESS_TEST_PROMPT, STRESS_TEST_PROMPT_VERSION } from '../src/lib/stress-test/prompt';
import { checkGapRankRecord, GAP_RANK_RECORD_FORMAT, gapRankPromptHash, modelGapRankAnswers, structuralGapRankRecord } from '../src/lib/gap-hunt/evals/evaluation';
import { gapHuntEvalSet } from '../src/lib/gap-hunt/evals/eval-set';
import { GAP_RANK_PROMPT, GAP_RANK_PROMPT_VERSION } from '../src/lib/gap-hunt/prompt';
import { checkCompactionRecord, COMPACTION_RECORD_FORMAT, compactionEvalSet, compactionPromptHash, modelCompactionAnswers, structuralCompactionRecord } from '../src/lib/interview/evals/compaction-evaluation';
import { COMPACTION_PROMPT, COMPACTION_PROMPT_VERSION } from '../src/lib/interview/compaction-prompt';
import { checkQuestionOrderRecord, modelQuestionOrderAnswers, QUESTION_ORDER_RECORD_FORMAT, questionOrderPromptHash, structuralQuestionOrderRecord } from '../src/lib/interview/question-order/evals/evaluation';
import { questionOrderEvalSet } from '../src/lib/interview/question-order/evals/eval-set';
import { QUESTION_ORDER_PROMPT, QUESTION_ORDER_PROMPT_VERSION } from '../src/lib/interview/question-order/prompt';
import { stampedRecord, vouchedFromCalls, type CallsMade } from '../src/lib/evals/record-generator';
import { MATERIAL_PROMPTS } from '../src/lib/materials/prompt';

/**
 * A model run's call log (10.4, D76): what each record's calls ran on is read from the calls this run made, never
 * from a setting. Set once the model is provisioned; null for a structural run, whose records name no model.
 */
let CALLS_MADE: CallsMade | null = null;
import { patternEvalCost, PATTERN_EVAL_NEEDED_CAP_MICRO_USD } from '../src/lib/patterns/evals/run-cost';

/** Where the structural tie-break record is written (beside the set), relative to the repository. */
const QUESTION_ORDER_RECORD_RELATIVE = 'src/lib/interview/question-order/evals/evaluation-record.json';

/** The interview tie-break's set (4.4): the record written to `file` and checked as the gate checks it. */
async function runQuestionOrderEvaluation(orderer: FactExtractor | null, modelId: string | null, file: string): Promise<{ passed: boolean; detail: string }> {
    const record = orderer
        ? {
              format: QUESTION_ORDER_RECORD_FORMAT,
              set: { ...questionOrderEvalSet },
              promptVersion: QUESTION_ORDER_PROMPT_VERSION,
              promptHash: questionOrderPromptHash(),
              generator: { kind: 'model' as const, id: modelId ?? 'model' },
              ranAt: new Date().toISOString(),
              answers: await modelQuestionOrderAnswers(orderer),
          }
        : structuralQuestionOrderRecord();
    const stamped = await stampedRecord(record, CALLS_MADE, [QUESTION_ORDER_PROMPT.id]);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(stamped, null, 2) + '\n');
    const check = checkQuestionOrderRecord(stamped);
    return { passed: check.ok, detail: check.ok ? 'passed' : `${check.reason}: ${check.detail}` };
}

/** The book-level interrogation sets (4.3): each record written beside its set (or under --out) and checked as its gate checks it. */
async function runBookLevelEvaluations(
    model: { stressTester: FactExtractor; stressTesterId: string; gapRanker: FactExtractor; gapRankerId: string; summarizer: FactExtractor; summarizerId: string } | null,
    outRoot: string | null,
): Promise<Array<{ name: string; passed: boolean; detail: string }>> {
    const write = (rel: string, sub: string, record: unknown) => {
        const file = outRoot ? path.join(outRoot, sub, 'evaluation-record.json') : path.resolve(rel);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(record, null, 2) + '\n');
    };
    const ranAt = new Date().toISOString();
    const stress0 = model
        ? { format: STRESS_TEST_RECORD_FORMAT, set: { ...stressTestEvalSet }, promptVersion: STRESS_TEST_PROMPT_VERSION, promptHash: stressTestPromptHash(), generator: { kind: 'model' as const, id: model.stressTesterId }, ranAt, answers: await modelStressTestAnswers(model.stressTester) }
        : structuralStressTestRecord();
    const stress = await stampedRecord(stress0, CALLS_MADE, [STRESS_TEST_PROMPT.id]);
    write('src/lib/stress-test/evals/evaluation-record.json', 'stress-test', stress);
    const gap0 = model
        ? { format: GAP_RANK_RECORD_FORMAT, set: { ...gapHuntEvalSet }, promptVersion: GAP_RANK_PROMPT_VERSION, promptHash: gapRankPromptHash(), generator: { kind: 'model' as const, id: model.gapRankerId }, ranAt, answers: await modelGapRankAnswers(model.gapRanker) }
        : structuralGapRankRecord();
    const gap = await stampedRecord(gap0, CALLS_MADE, [GAP_RANK_PROMPT.id]);
    write('src/lib/gap-hunt/evals/evaluation-record.json', 'gap-hunt', gap);
    const summary0 = model
        ? { format: COMPACTION_RECORD_FORMAT, set: { ...compactionEvalSet }, promptVersion: COMPACTION_PROMPT_VERSION, promptHash: compactionPromptHash(), generator: { kind: 'model' as const, id: model.summarizerId }, ranAt, answers: await modelCompactionAnswers(model.summarizer) }
        : structuralCompactionRecord();
    const summary = await stampedRecord(summary0, CALLS_MADE, [COMPACTION_PROMPT.id]);
    write('src/lib/interview/evals/compaction-evaluation-record.json', 'compaction', summary);
    const verdict = (name: string, c: { ok: true } | { ok: false; reason: string; detail: string }) => ({ name, passed: c.ok, detail: c.ok ? 'passed' : `${c.reason}: ${c.detail}` });
    return [verdict('Stress test', checkStressTestRecord(stress)), verdict('Gap ranking', checkGapRankRecord(gap)), verdict('Rounds summary', checkCompactionRecord(summary))];
}

/** Where the structural continuity record is written (beside the set), relative to the repository. */
const CONTINUITY_RECORD_RELATIVE = 'src/lib/continuity/evals/evaluation-record.json';

/** The deep continuity check's set (4.2): the record written to `file` and checked as the gate checks it. */
async function runContinuityEvaluation(checker: FactExtractor | null, modelId: string | null, file: string): Promise<{ passed: boolean; detail: string }> {
    const record = checker
        ? {
              format: CONTINUITY_RECORD_FORMAT,
              set: { ...continuityEvalSet },
              promptVersion: CONTINUITY_PROMPT_VERSION,
              promptHash: continuityPromptHash(),
              generator: { kind: 'model' as const, id: modelId ?? 'model' },
              ranAt: new Date().toISOString(),
              answers: await modelContinuityAnswers(checker),
          }
        : structuralContinuityRecord();
    const stamped = await stampedRecord(record, CALLS_MADE, [CONTINUITY_PROMPT.id]);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(stamped, null, 2) + '\n');
    const check = checkContinuityRecord(stamped);
    const fmt = (x: number | null) => (x === null ? 'not assessed' : x.toFixed(2));
    // 4.H-b: the false-alarm rate and the recall are reported with every check (never stored in the record).
    const rates = (r: ContinuitySetReport | undefined) => (r ? `, false-alarm rate ${fmt(r.falseAlarmRate)}, recall ${fmt(r.recall)}${r.falseAlarmsByCase.length > 0 ? ` (false alarms: ${r.falseAlarmsByCase.map((f) => `${f.caseId} ×${f.count}${f.pairs.length > 0 ? ` (${f.pairs.join(', ')})` : ''}`).join(', ')})` : ''}` : '');
    return check.ok
        ? { passed: true, detail: `${check.grades.length} cases, precision ${fmt(check.precision)}${rates(check.report)}` }
        : { passed: false, detail: `${check.reason}: ${check.detail}${rates(check.report)}` };
}

/**
 * The reasoning roadmap's selection-detection report: the record (raw answers) written to `file`, then replayed. A
 * report, never a gate: it never changes the run's exit status.
 */
async function runSelectionDetection(checker: FactExtractor | null, modelId: string | null, name: DetectionSampleName, file: string, scores: SemanticScores | null): Promise<{ detail: string; spend: DetectionSpend | null }> {
    mkdirSync(path.dirname(file), { recursive: true });
    const save = (r: DetectionRecord) => writeFileSync(file, JSON.stringify(r, null, 2) + '\n');
    // Written after every case: a run that is cut short has been paid for.
    const record = await detectionRecord(checker, modelId, name, new Date(), save, scores);
    save(record);
    return { detail: detectionLine(record, scores), spend: detectionSpend(record.answers, DETECTION_SAMPLES[name](), armPairFor(name, scores)) };
}

/** The record replayed: what the job prints. */
function detectionLine(record: DetectionRecord, scores: SemanticScores | null): string {
    const check = checkDetectionRecord(record, scores);
    if (!check.ok) return `${check.reason}: ${check.detail}`;
    if (check.sample === 'CLEAN60') return cleanLine(record);
    if (check.sample === 'THIRD') return thirdLine(record, semanticPair(scores!));
    const pct = (x: number | null) => (x === null ? 'not assessed' : `${(x * 100).toFixed(0)}%`);
    // The unexpected pairs labelled by the fixed rubric (false-alarms.ts): REAL contradictions the filler planted,
    // ARGUABLE ones, and COMPATIBLE pairs — the only clear false alarms — so "unexpected" is read as a bound.
    // It is the FIRST set's rubric, keyed on that set's filler. The fresh set's unexpected pairs stay unlabelled, in two
    // counts: two errands can always both be true, an errand may contradict a planted fact (`unexpectedWithPlanted`).
    const first = check.sample === 'FIRST';
    const labels = first ? falseAlarmReport(labelPairs(unexpectedPairs(record.answers))) : [];
    const recall = first ? plantedRecall(record.answers) : [];
    const spent = (x: DetectionSpend | null) => (x ? `${x.tokensUsed} tokens, $${(x.costMicroUsd / 1_000_000).toFixed(4)} in ${x.calls} calls` : 'not recorded');
    const sample = DETECTION_SAMPLES[check.sample]();
    const paired = pairedDetection(record.answers, sample);
    const ci = (c: typeof paired.detected) => (c.difference === null || c.interval === null ? 'not assessed' : `${c.difference.toFixed(2)} [${c.interval[0].toFixed(2)}, ${c.interval[1].toFixed(2)}] over ${c.cases} cases`);
    const groups = (g: Readonly<Record<string, ShownDetected>>) => Object.entries(g).map(([name, x]) => `${name} ${x.detected}/${x.shown}`).join(', ');
    const arms = check.arms.map((a) => {
        const l = labels.find((x) => x.arm === a.arm)?.byLabel;
        const p = recall.find((x) => x.arm === a.arm)?.byLabel;
        const labelled = l && p ? ` (real ${l.REAL}, arguable ${l.ARGUABLE}, compatible ${l.COMPATIBLE}, unlabelled ${l.HAND}), distinct planted contradictions proposed: real ${p.REAL.proposed}/${p.REAL.present}, arguable ${p.ARGUABLE.proposed}/${p.ARGUABLE.present}` : ` (${a.falseAlarms - a.unexpectedWithPlanted} of two errands, clear false alarms; ${a.unexpectedWithPlanted} with a planted fact, unlabelled: an errand may contradict one)`;
        const e = a.explained;
        const failed = a.failed > 0 ? `, ${a.failed} FAILED (${Object.entries(a.failures).map(([code, n]) => `${code}×${n}`).join(', ')})` : '';
        return `${a.arm}: ${a.calls} calls answered${failed}, ${a.shown}/${a.expected} pairs shown, ${a.detected} detected (${pct(a.detectionRate)}: ${groups(a.byFamily)}; ${groups(a.byKind)}), ${a.falseAlarms} unexpected pairs in ${a.falseAlarmCases.length} cases${labelled}, explained pairs proposed ${e.proposed}/${e.shown} (${e.withExplanation} shown with the explanation), ${a.refusals} refused items, ${a.abstained} calls with no pair proposed, spend ${spent(a.spend)}`;
    });
    return `${check.arms.some((a) => a.failed > 0) ? 'INCOMPLETE, some calls gave no answer: ' : ''}sample ${check.sample}; ${arms.join('; ')}; TYPED minus NEWEST_FIRST, 95% interval over books (a development statistic): pairs detected ${ci(paired.detected)}, unexpected pairs a case ${ci(paired.unexpected)}; the run: ${spent(detectionSpend(record.answers, sample))}`;
}

const CLEAN_VERDICTS: Readonly<Record<CleanVerdict, string>> = {
    PASS: 'PASS, no sign that TYPED raises more false flags than NEWEST_FIRST',
    FAIL: 'FAIL, TYPED raises more false flags than NEWEST_FIRST',
    INCONCLUSIVE: 'INCONCLUSIVE, whether TYPED raises more false flags was not settled',
};

/** Micro-dollars as dollars, rounded up. */
const usd = (microUsd: number): string => `$${(Math.ceil(microUsd / 10_000) / 100).toFixed(2)}`;

/** The CLEAN60 sample's report: the verdict by the rule fixed before the run, and what it rests on. */
function cleanLine(record: DetectionRecord): string {
    const r = cleanReport(record.answers);
    const spend = detectionSpend(record.answers, DETECTION_SAMPLES.CLEAN60());
    const { difference, interval } = r.clear;
    const arms = r.arms.map((a) => `${a.arm}: ${a.answered} calls answered${a.failed > 0 ? `, ${a.failed} NOT` : ''}, ${a.clear} clear false alarms in ${a.clearCases} cases (the share of such cases could still be up to ${(a.highestShare * 100).toFixed(0)}%), ${a.arguable} of ${a.arguableHeld} questionable pairs proposed`);
    return `${r.arms.some((a) => a.failed > 0) ? 'INCOMPLETE, some calls gave no answer: ' : ''}sample CLEAN60: ${record.generator.kind === 'model' ? CLEAN_VERDICTS[r.verdict] : 'NO VERDICT, no model was asked'}; ${r.compared} cases compared of the ${r.differing} whose two calls hold different facts, of ${r.cases}; TYPED minus NEWEST_FIRST, clear false alarms a case: ${difference === null || interval === null ? 'not assessed' : `${difference.toFixed(2)}, 95% interval over cases ${interval[0].toFixed(2)} to ${interval[1].toFixed(2)}`}; flagged by TYPED alone in ${r.clear.onlyA} cases, by NEWEST_FIRST alone in ${r.clear.onlyB}; ${arms.join('; ')}; the run: ${spend ? `${spend.tokensUsed} tokens, $${(spend.costMicroUsd / 1_000_000).toFixed(4)} in ${spend.calls} calls` : 'its spend not recorded'}`;
}

/** The THIRD sample's report: the verdict by the rule fixed before the run, each condition with what it rests on. */
function thirdLine(record: DetectionRecord, pair: ArmPair): string {
    const sample = DETECTION_SAMPLES.THIRD();
    return thirdSummary(thirdReport(record.answers, sample, pair, recentPairs(thirdCases(), pair.scores!)), record.generator.kind === 'model', detectionSpend(record.answers, sample, pair));
}

/** What a THIRD run selects by. Without it nothing is asked of any arm: the most it could cost is said, and the run ends here. */
function thirdScoresOrFail(): SemanticScores {
    const most = armFreeCostBound(DETECTION_SAMPLES.THIRD(), 2);
    out(`Selection detection on THIRD: at most ${most.calls} deep calls and ${usd(most.needed)}, whatever its arms send.`);
    const run = thirdRunPair(readThirdScores());
    return 'pair' in run ? run.pair.scores : fail(`the THIRD sample cannot run: ${run.refusal}. Nothing was sent`, 2);
}

/** Where the structural materials record is written (beside the set), relative to the repository. */
const MATERIALS_RECORD_RELATIVE = 'src/lib/materials/evals/evaluation-record.json';

/** The submission materials' set (6.3): one record over the nine prompts, written to `file` and checked as the gates check it. */
async function runMaterialsEvaluation(drafterFor: ((kind: MaterialKind) => FactExtractor) | null, modelId: string | null, file: string): Promise<{ passed: boolean; detail: string }> {
    const made = drafterFor ? modelMaterialsRecord(await modelMaterialAnswers(drafterFor), modelId ?? 'model') : structuralMaterialsRecord();
    const record = await stampedRecord(made, CALLS_MADE, Object.values(MATERIAL_PROMPTS).map((p) => p.id));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(record, null, 2) + '\n');
    const check = checkMaterialsRecord(record);
    return check.ok ? { passed: true, detail: `${record.answers.length} cases` } : { passed: false, detail: `${check.reason}: ${check.detail}` };
}

/** Where the structural draft-reading record is written (beside the set), relative to the repository. */
const DRAFT_READ_RECORD_RELATIVE = 'src/lib/draft-facts/evals/evaluation-record.json';

/** The nightly draft reading's set (5.3): the record written to `file` and checked as the gate checks it. */
async function runDraftReadEvaluation(reader: FactExtractor | null, modelId: string | null, file: string): Promise<{ passed: boolean; detail: string }> {
    const callFailures: string[] = [];
    const record = reader
        ? {
              format: DRAFT_READ_RECORD_FORMAT,
              set: { ...draftReadEvalSet },
              promptVersion: DRAFT_READ_PROMPT_VERSION,
              promptHash: draftReadPromptHash(),
              generator: { kind: 'model' as const, id: modelId ?? 'model' },
              ranAt: new Date().toISOString(),
              answers: await modelDraftReadAnswers(reader, callFailures),
          }
        : structuralDraftReadRecord();
    const stamped = await stampedRecord(record, CALLS_MADE, [DRAFT_READ_PROMPT.id]);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(stamped, null, 2) + '\n');
    const check = checkDraftReadRecord(stamped);
    const failed = callFailures.length > 0 ? `; calls failed: ${callFailures.join(', ')}` : '';
    return check.ok ? { passed: true, detail: `${check.grades.length} cases${failed}` } : { passed: false, detail: `${check.reason}: ${check.detail}${failed}` };
}

/** Where the structural bible fact record is written (beside the set), relative to the repository. */
const BIBLE_FACTS_RECORD_RELATIVE = 'src/lib/facts/evals/evaluation-record.json';

/** Bible fact extraction's set (4.1): the record written to `file` and checked as the gate checks it. */
async function runBibleFactsEvaluation(extractor: FactExtractor | null, modelId: string | null, file: string): Promise<{ passed: boolean; detail: string }> {
    const record = extractor
        ? {
              format: BIBLE_FACTS_RECORD_FORMAT,
              set: { ...bibleFactEvalSet },
              promptVersion: BIBLE_FACTS_PROMPT_VERSION,
              promptHash: bibleFactsPromptHash(),
              generator: { kind: 'model' as const, id: modelId ?? 'model' },
              ranAt: new Date().toISOString(),
              answers: await modelBibleFactsAnswers(extractor),
          }
        : structuralBibleFactsRecord();
    const stamped = await stampedRecord(record, CALLS_MADE, [BIBLE_FACTS_PROMPT.id]);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(stamped, null, 2) + '\n');
    const check = checkBibleFactsRecord(stamped);
    return check.ok ? { passed: true, detail: `${check.grades.length} cases` } : { passed: false, detail: `${check.reason}: ${check.detail}` };
}

/** Where the structural extraction record is written (beside the set), relative to the repository. */
const SOURCES_RECORD_RELATIVE = 'src/lib/sources/evals/evaluation-record.json';

/** Source fact extraction's set (4.0): the record written to `file` and checked as the gate checks it. */
async function runSourcesEvaluation(extractor: FactExtractor | null, modelId: string | null, file: string): Promise<{ passed: boolean; detail: string }> {
    const callFailures: string[] = [];
    const record = extractor
        ? {
              format: EXTRACTION_RECORD_FORMAT,
              set: { ...extractionEvalSet },
              promptVersion: EXTRACT_PROMPT_VERSION,
              promptHash: extractionPromptHash(),
              generator: { kind: 'model' as const, id: modelId ?? 'model' },
              ranAt: new Date().toISOString(),
              answers: await modelExtractionAnswers(extractor, callFailures),
          }
        : structuralExtractionRecord();
    const stamped = await stampedRecord(record, CALLS_MADE, [EXTRACT_PROMPT.id]);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(stamped, null, 2) + '\n');
    const check = checkExtractionRecord(stamped);
    const failed = callFailures.length > 0 ? `; calls failed: ${callFailures.join(', ')}` : '';
    return check.ok ? { passed: true, detail: `${check.grades.length} cases${failed}` } : { passed: false, detail: `${check.reason}: ${check.detail}${failed}` };
}
import { runJudge } from '../src/lib/interview/evals/run-evaluations';
import type { Researcher } from '../src/lib/research/researcher';
import { checkResearchRecord, modelAnswersWith, researchPromptHash, RESEARCH_RECORD_FORMAT, structuralRecord } from '../src/lib/research/evals/evaluation';
import { researchEvalSets } from '../src/lib/research/evals/eval-set';
import { FINDINGS_PROMPT, FIT_PROMPT, GATHER_PROMPT, RESEARCH_PROMPT_VERSION } from '../src/lib/research/prompt';
import * as fs from 'node:fs';

/** Where the structural research record is written (beside the sets), relative to the repository. */
const RESEARCH_RECORD_RELATIVE = 'src/lib/research/evals/evaluation-record.json';

/** The research agent's sets (2.6): the record written to `file` and checked as the gate checks it. */
async function runResearchEvaluation(researcher: Researcher | null, modelId: string | null, file: string): Promise<{ passed: boolean; detail: string }> {
    const now = new Date();
    const record = researcher
        ? {
              format: RESEARCH_RECORD_FORMAT,
              sets: { research: { ...researchEvalSets.research }, adversarial: { ...researchEvalSets.adversarial } },
              promptVersion: RESEARCH_PROMPT_VERSION,
              promptHash: researchPromptHash(),
              generator: { kind: 'model' as const, id: modelId ?? 'model' },
              ranAt: now.toISOString(),
              answers: await modelAnswersWith(researcher),
          }
        : structuralRecord(now);
    const stamped = await stampedRecord(record, CALLS_MADE, [GATHER_PROMPT.id, FINDINGS_PROMPT.id, FIT_PROMPT.id]);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(stamped, null, 2) + '\n');
    const check = await checkResearchRecord(stamped);
    return check.ok ? { passed: true, detail: `citation validity ${check.validity.toFixed(2)}` } : { passed: false, detail: `${check.reason}: ${check.detail}` };
}

/** Phase 5.H-b: the model judge over the frozen usefulness sample; its report beside the run's records. */
async function runProseJudge(call: ProseJudgeCaller | null, outRoot: string) {
    const sample = JSON.parse(fs.readFileSync(path.resolve('src/lib/prose-checks/usefulness/sample.json'), 'utf8')) as UsefulnessSample;
    const items: ProseJudgeItem[] = sample.items.map((i) => {
        const person = corpusBookInfo(i.bookId)?.person ?? null;
        return { id: i.id, ruleId: i.ruleId, params: i.params, matched: i.matched, paragraph: i.paragraph, sheet: { person }, rubric: rubricLabel({ ...i, person }).label };
    });
    const { report } = await judgeProseUsefulness(items, call);
    const file = path.join(outRoot, 'prose-usefulness', 'judge-report.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n');
    return report;
}

function out(line: string): void {
    process.stdout.write(line + '\n');
}

function fail(message: string, code: number): never {
    process.stderr.write(`packs:evaluate: ${message}\n`);
    process.exit(code);
}

/** The wired model generator in a throwaway workspace, and what it closes. */
/**
 * Every failed model call a fact-shaped evaluation made, by feature and code.
 * A set's runner answers a failed call with an empty output, graded as the
 * model's own (the selection-detection report leaves the call out instead);
 * this says when the model was never heard from.
 */
const failedCalls = new Map<string, number>();

/** `extractor`, with each failed call counted under `feature` (codes only). */
function notingFailures(feature: string, extractor: FactExtractor): FactExtractor {
    return {
        async extract(request, signal) {
            const r = await extractor.extract(request, signal);
            if (!r.ok) {
                const key = `${feature} ${r.failure} ${r.errorCode}`;
                failedCalls.set(key, (failedCalls.get(key) ?? 0) + 1);
            }
            return r;
        },
    };
}

/** The failed-call counts as one line, or null when every call answered. */
function failedCallsLine(counts: ReadonlyMap<string, number>): string | null {
    if (counts.size === 0) return null;
    return `Failed model calls (a set grades each as an empty answer; the selection-detection report leaves it out): ${[...counts].sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => `${k}×${n}`).join(', ')}.`;
}

async function modelGenerator(neededMicroUsd: number, run: EvalRunKind, startedAt: Date): Promise<{ callsMade: CallsMade; patternDissector: FactExtractor; patternAbstracter: FactExtractor; generator: QuestionGenerator; reconciler: Reconciler; researcher: Researcher; extractor: FactExtractor; extractorId: string; bibleExtractor: FactExtractor; bibleExtractorId: string; continuityChecker: FactExtractor; continuityCheckerId: string; draftReader: FactExtractor; draftReaderId: string; materialDrafter: (kind: MaterialKind) => FactExtractor; materialDrafterId: string; stressTester: FactExtractor; stressTesterId: string; gapRanker: FactExtractor; gapRankerId: string; summarizer: FactExtractor; summarizerId: string; orderer: FactExtractor; ordererId: string; judge: Judge; proseJudgeCall: ProseJudgeCaller; id: string; reconcilerId: string; rephraserId: string; close: () => Promise<void> }> {
    if (!process.env.ANTHROPIC_API_KEY?.trim()) fail('ANTHROPIC_API_KEY is not set: a model run never falls back to the structural generator', 2);
    if (!process.env.DATABASE_URL) fail('a model run needs DATABASE_URL (a migrated database: the call ledger and the spend ceiling live there)', 2);
    const budget = (() => {
        try {
            return modelRunBudgetUsd(process.env);
        } catch (err) {
            return fail(err instanceof Error ? err.message : String(err), 2);
        }
    })();
    const refusal = modelRunBudgetRefusal(budget, neededMicroUsd, run);
    if (refusal !== null) fail(refusal, 2);
    const [{ provisionAccountWithWorkspace }, { defaultQuestionGenerator }, { memberContext }, { modelForTier }, { QUESTION_PROMPT }, { prisma }, { defaultReconciler }, { RECONCILE_PROMPT }, { defaultResearcher }] =
        await Promise.all([
            import('../src/app-layer/usecases/sign-up'),
            import('../src/lib/interview/model-seam'),
            import('../src/app-layer/member-context'),
            import('../src/lib/ai/tiers'),
            import('../src/lib/interview/prompt'),
            import('../src/lib/db'),
            import('../src/lib/enrichment/model-seam'),
            import('../src/lib/enrichment/prompt'),
            import('../src/lib/research/model-seam'),
        ]);
    const requestId = randomUUID();
    const account = await provisionAccountWithWorkspace({
        email: `pack-evals-${randomBytes(6).toString('hex')}@example.invalid`,
        name: 'Pack evaluations',
        emailVerified: null,
        method: 'test-sign-in',
        workspaceName: 'Pack evaluations',
        requestId,
    });
    // The account was provisioned as the workspace's OWNER (a full member: no collaborator kind), built as every
    // member context is, so its book scope is the membership's (issue #111).
    const ctx = memberContext(
        { requestId, userId: account.userId, workspaceId: account.workspaceId, workspaceSlug: account.workspaceSlug },
        { role: 'OWNER', collaboratorKind: null },
    );
    const generator = defaultQuestionGenerator(ctx);
    const reconciler = defaultReconciler(ctx);
    const researcher = defaultResearcher(ctx);
    const unavailable = generator.unavailableReason();
    if (unavailable) fail(`no model call can be made (${unavailable})`, 2);
    const id = modelForTier(QUESTION_PROMPT.tier);
    out(`packs:evaluate: model ${id}, budget $${budget} (the run's workspace ceiling)`);
    const { REPHRASE_PROMPT } = await import('../src/lib/interview/rephrase');
    const { callStructured } = await import('../src/app-layer/usecases/model-calls');
    // The judge's calls go through the same ledger and ceiling as the run's (2.1), in the same throwaway workspace.
    const judge = modelJudge((input) => callStructured(ctx, { ...input, bookId: null }));
    const proseJudgeCall: ProseJudgeCaller = (input) => callStructured(ctx, { ...input, bookId: null });
    const { defaultFactExtractor } = await import('../src/lib/sources/model-seam');
    const { EXTRACT_PROMPT } = await import('../src/lib/sources/prompt');
    const extractor = notingFailures('sources', defaultFactExtractor(ctx));
    const { defaultBibleFactExtractor } = await import('../src/lib/facts/model-seam');
    const { BIBLE_FACTS_PROMPT } = await import('../src/lib/facts/prompt');
    const bibleExtractor = notingFailures('bible-facts', defaultBibleFactExtractor(ctx));
    const { defaultContinuityChecker } = await import('../src/lib/continuity/model-seam');
    const { CONTINUITY_PROMPT } = await import('../src/lib/continuity/prompt');
    const continuityChecker = notingFailures('continuity', defaultContinuityChecker(ctx));
    const { defaultDraftReader } = await import('../src/lib/draft-facts/model-seam');
    const { DRAFT_READ_PROMPT } = await import('../src/lib/draft-facts/prompt');
    const draftReader = notingFailures('draft-read', defaultDraftReader(ctx));
    const { defaultMaterialDrafter } = await import('../src/lib/materials/model-seam');
    const { MATERIAL_SYNOPSIS_PROMPT, MATERIAL_LOGLINE_PROMPT } = await import('../src/lib/materials/prompt');
    const materialDrafter = (kind: MaterialKind) => notingFailures(`materials.${kind.toLowerCase()}`, defaultMaterialDrafter(ctx, kind));
    const materialDrafterId = `${modelForTier(MATERIAL_LOGLINE_PROMPT.tier)}+${modelForTier(MATERIAL_SYNOPSIS_PROMPT.tier)}`;
    const { defaultStressTester } = await import('../src/lib/stress-test/model-seam');
    const { STRESS_TEST_PROMPT } = await import('../src/lib/stress-test/prompt');
    const { defaultGapRanker } = await import('../src/lib/gap-hunt/model-seam');
    const { GAP_RANK_PROMPT } = await import('../src/lib/gap-hunt/prompt');
    const { defaultRoundsSummarizer } = await import('../src/lib/interview/compaction-seam');
    const { COMPACTION_PROMPT } = await import('../src/lib/interview/compaction-prompt');
    const { defaultQuestionOrderer } = await import('../src/lib/interview/question-order/model-seam');
    const { QUESTION_ORDER_PROMPT } = await import('../src/lib/interview/question-order/prompt');
    // Phase 8.1: the story pattern seams, held to the run's month and their failures noted as the other sets' are.
    const { defaultDissector } = await import('../src/lib/patterns/dissect/model-seam');
    const { defaultPatternAbstracter } = await import('../src/lib/patterns/abstract/model-seam');
    const patterns = patternEvalSeams({ dissector: defaultDissector(ctx, 'NARRATIVE'), abstracter: defaultPatternAbstracter(ctx) }, startedAt, notingFailures);
    const book = {
        patternDissector: patterns.dissector,
        patternAbstracter: patterns.abstracter,
        stressTester: notingFailures('stress-test', defaultStressTester(ctx)),
        stressTesterId: modelForTier(STRESS_TEST_PROMPT.tier),
        gapRanker: notingFailures('gap-rank', defaultGapRanker(ctx)),
        gapRankerId: modelForTier(GAP_RANK_PROMPT.tier),
        summarizer: notingFailures('compaction', defaultRoundsSummarizer(ctx)),
        summarizerId: modelForTier(COMPACTION_PROMPT.tier),
        orderer: notingFailures('question-order', defaultQuestionOrderer(ctx)),
        ordererId: modelForTier(QUESTION_ORDER_PROMPT.tier),
    };
    // What each record's calls ran on, read from this run's own call log (10.4, D76): never a setting.
    const workspaceId = account.workspaceId;
    const callsMade: CallsMade = async (promptIds) => {
        // One row a tier, provider and model: a handful at most (three tiers), bounded all the same.
        const rows = await prisma.aiCallLog.findMany({
            where: { workspaceId, promptId: { in: [...promptIds] } },
            distinct: ['tier', 'provider', 'model'],
            select: { tier: true, provider: true, model: true },
            orderBy: [{ tier: 'asc' }, { provider: 'asc' }, { model: 'asc' }],
            take: 100,
        });
        return vouchedFromCalls(rows);
    };
    return { ...book, callsMade, generator, reconciler, researcher, extractor, extractorId: modelForTier(EXTRACT_PROMPT.tier), bibleExtractor, bibleExtractorId: modelForTier(BIBLE_FACTS_PROMPT.tier), continuityChecker, continuityCheckerId: modelForTier(CONTINUITY_PROMPT.tier), draftReader, draftReaderId: modelForTier(DRAFT_READ_PROMPT.tier), materialDrafter, materialDrafterId, judge, proseJudgeCall, id, reconcilerId: modelForTier(RECONCILE_PROMPT.tier), rephraserId: modelForTier(REPHRASE_PROMPT.tier), close: () => prisma.$disconnect() };
}

async function main(): Promise<void> {
    if (process.env.NODE_ENV === 'production') fail('evaluations do not run in production', 2);
    let args: EvalArgs;
    try {
        args = parseEvalArgs(process.argv.slice(2));
    } catch (err) {
        return fail(err instanceof Error ? err.message : String(err), 2);
    }
    const registry = getPacks();
    let names: string[];
    try {
        names = selectedPacks(registry, args.packs);
    } catch (err) {
        return fail(err instanceof Error ? err.message : String(err), 2);
    }

    const startedAt = new Date();
    const thirdScores = args.selectionDetection === 'THIRD' ? thirdScoresOrFail() : null;
    if (thirdScores && args.generator === 'model') {
        const stop = thirdStop(thirdCases(), DETECTION_SAMPLES.THIRD(), semanticPair(thirdScores));
        if (stop.reasons.length > 0) fail(thirdStopLine(stop), 2);
        out(thirdStopLine(stop));
    }
    const detection = args.selectionDetection ? detectionCost(DETECTION_SAMPLES[args.selectionDetection](), undefined, thirdScores ? semanticPair(thirdScores) : undefined) : null;
    if (detection) out(`Selection detection on ${args.selectionDetection}: ${detection.calls} deep calls; about ${usd(detection.expected)}, at most ${usd(detection.firstAttempts)} with no call repaired, ${usd(detection.worst)} with every call repaired; the budget is a hard stop, and the least one accepted is ${usd(detection.needed)}.`);
    // Phase 8.1 (D88): the story pattern run's calls and its at-most, printed before anything is provisioned or sent.
    const patternCost = args.patterns ? patternEvalCost() : null;
    if (patternCost) {
        out(patternEvalCostLine(patternCost));
        if (patternCost.needed > PATTERN_EVAL_NEEDED_CAP_MICRO_USD) fail(`the story pattern sets need ${usd(patternCost.needed)}, more than their cap of ${usd(PATTERN_EVAL_NEEDED_CAP_MICRO_USD)} (D88): shrink a set`, 2);
        // A model run must end in the UTC month it starts in: after midnight its calls would be refused unsent.
        const crossing = args.generator === 'model' ? patternRunMonthRefusal(startedAt) : null;
        if (crossing !== null) fail(crossing, 2);
    }
    // A selection-detection sample and the pattern sets each run alone under a model, so at most one of them prices the run.
    const model = args.generator === 'model' ? await modelGenerator(detection?.needed ?? patternCost?.needed ?? 0, patternCost ? 'patterns' : thirdScores ? 'third' : 'selection-detection', startedAt) : null;
    CALLS_MADE = model?.callsMade ?? null;
    const spent = { microUsd: 0, calls: 0 };
    // A model run's budget is a monthly ceiling: its calls are held to the month the run started in.
    const generator = metered(model ? withinRunMonth(model.generator, new Date()) : structuralGenerator(), spent);
    const who = model ? { kind: 'model' as const, id: model.id } : { kind: 'structural' as const, id: STRUCTURAL_GENERATOR_ID };
    const outRoot = args.out ? path.resolve(args.out) : PACKS_DIR;

    try {
        const results = await runPackEvaluations({ registry, names, generator, who, outRoot, callsMade: CALLS_MADE });
        const coverage = args.coverage ? await runCoverage(registry, generator, args.out ? path.resolve(args.out) : path.resolve('evals-out')) : null;
        let reconcile = null;
        if (args.reconcile) {
            const reconciler = meteredReconciler(model ? reconcilerWithinRunMonth(model.reconciler, new Date()) : referenceReconciler(), spent);
            const rWho = model ? { kind: 'model' as const, id: model.reconcilerId } : { kind: 'structural' as const, id: REFERENCE_RECONCILER_ID };
            const file = args.out ? path.join(path.resolve(args.out), 'reconcile', 'evaluation-record.json') : path.resolve(RECONCILE_RECORD_RELATIVE);
            reconcile = await runReconcileEvaluation(reconciler, rWho, file, undefined, CALLS_MADE);
        }
        let gameReconcile = null;
        if (args.game) {
            // The game's call carries its own template and schema: the book's reconciler sends whatever the request holds.
            const reconciler = meteredReconciler(model ? reconcilerWithinRunMonth(model.reconciler, new Date()) : gameReferenceReconciler(), spent);
            const gWho = model ? { kind: 'model' as const, id: model.reconcilerId } : { kind: 'structural' as const, id: GAME_REFERENCE_RECONCILER_ID };
            const file = args.out ? path.join(path.resolve(args.out), 'game-reconcile', 'evaluation-record.json') : path.resolve(GAME_RECONCILE_RECORD_RELATIVE);
            gameReconcile = await runGameReconcileEvaluation(reconciler, gWho, file, undefined, CALLS_MADE);
        }
        let rephrase = null;
        if (args.rephrase) {
            const file = args.out ? path.join(path.resolve(args.out), 'rephrase', 'evaluation-record.json') : path.resolve(REPHRASE_RECORD_RELATIVE);
            const rephraser = model ? generator : structuralRephraser();
            const rWho = model ? { kind: 'model' as const, id: model.rephraserId } : { kind: 'structural' as const, id: STRUCTURAL_REPHRASER_ID };
            rephrase = await runRephraseEvaluation(registry, rephraser, rWho, file, undefined, CALLS_MADE);
        }
        const judgeReport = args.judge ? await runJudge(registry, results, model?.judge ?? structuralJudge(), args.out ? path.resolve(args.out) : path.resolve('evals-out')) : null;
        let research = null;
        if (args.research) {
            const file = args.out ? path.join(path.resolve(args.out), 'research', 'evaluation-record.json') : path.resolve(RESEARCH_RECORD_RELATIVE);
            research = await runResearchEvaluation(model?.researcher ?? null, model?.reconcilerId ?? null, file);
        }
        let sources = null;
        if (args.sources) {
            const file = args.out ? path.join(path.resolve(args.out), 'sources', 'evaluation-record.json') : path.resolve(SOURCES_RECORD_RELATIVE);
            sources = await runSourcesEvaluation(model?.extractor ?? null, model?.extractorId ?? null, file);
        }
        let bibleFacts = null;
        if (args.bibleFacts) {
            const file = args.out ? path.join(path.resolve(args.out), 'bible-facts', 'evaluation-record.json') : path.resolve(BIBLE_FACTS_RECORD_RELATIVE);
            bibleFacts = await runBibleFactsEvaluation(model?.bibleExtractor ?? null, model?.bibleExtractorId ?? null, file);
        }
        let draftRead = null;
        if (args.draftRead) {
            const file = args.out ? path.join(path.resolve(args.out), 'draft-read', 'evaluation-record.json') : path.resolve(DRAFT_READ_RECORD_RELATIVE);
            draftRead = await runDraftReadEvaluation(model?.draftReader ?? null, model?.draftReaderId ?? null, file);
        }
        let materials = null;
        if (args.materials) {
            const file = args.out ? path.join(path.resolve(args.out), 'materials', 'evaluation-record.json') : path.resolve(MATERIALS_RECORD_RELATIVE);
            materials = await runMaterialsEvaluation(model?.materialDrafter ?? null, model?.materialDrafterId ?? null, file);
        }
        let continuity = null;
        if (args.continuity) {
            const file = args.out ? path.join(path.resolve(args.out), 'continuity', 'evaluation-record.json') : path.resolve(CONTINUITY_RECORD_RELATIVE);
            continuity = await runContinuityEvaluation(model?.continuityChecker ?? null, model?.continuityCheckerId ?? null, file);
        }
        const selectionDetection = args.selectionDetection
            ? await runSelectionDetection(model ? checkerWithinRunMonth(model.continuityChecker, new Date()) : null, model?.continuityCheckerId ?? null, args.selectionDetection, path.join(path.resolve(args.out ?? 'evals-out'), 'selection-detection', 'evaluation-record.json'), thirdScores)
            : null;
        const bookLevel = args.bookLevel ? await runBookLevelEvaluations(model, args.out ? path.resolve(args.out) : null) : null;
        let questionOrder = null;
        if (args.questionOrder) {
            const file = args.out ? path.join(path.resolve(args.out), 'question-order', 'evaluation-record.json') : path.resolve(QUESTION_ORDER_RECORD_RELATIVE);
            questionOrder = await runQuestionOrderEvaluation(model?.orderer ?? null, model?.ordererId ?? null, file);
        }
        const proseJudge = args.proseJudge ? await runProseJudge(model?.proseJudgeCall ?? null, args.out ? path.resolve(args.out) : path.resolve('evals-out')) : null;
        const patterns = args.patterns
            ? await runPatternEvaluation(model ? { dissector: model.patternDissector, abstracter: model.patternAbstracter, generatorId: patternRecordGeneratorId(process.env, model.id), callsMade: CALLS_MADE } : null, {
                  outRoot: args.out ? path.resolve(args.out) : null,
                  startedAt: startedAt.getTime(),
              })
            : null;
        for (const line of summaryLines(results, coverage, model ? reportedSpend(spent, selectionDetection) : null, reconcile)) out(line);
        if (patterns) {
            out(`Story pattern reading: ${patterns.dissect.passed ? 'passed' : 'NOT passed'} (${patterns.dissect.detail}).`);
            out(`Story pattern abstraction: ${patterns.abstract.passed ? 'passed' : 'NOT passed'} (${patterns.abstract.detail}).`);
            out(`Story pattern gold report (a report, never a gate): ${patterns.gold.detail}.`);
            for (const [file, hits] of Object.entries(patterns.d53)) if (hits > 0) out(`  ${file}: ${hits} lines the D53 guard's words rule refuses: this record cannot land as it is. Stop and ask the owner (a second paid run inside D88's total, or an amendment of D92); never re-run on this ground unasked.`);
            if (patterns.callFailures.length > 0) out(`  Pattern calls failed: ${patterns.callFailures.join(', ')}.`);
        }
        if (proseJudge) out(`Prose judge (${proseJudge.basis}): ${proseJudge.judged} judged, ${proseJudge.notJudged} not judged, ${proseJudge.disagreements.length} disagreements with the rubric (a report, never a gate).`);
        for (const b of bookLevel ?? []) out(`${b.name}: ${b.passed ? 'passed' : 'NOT passed'} (${b.detail}).`);
        if (questionOrder) out(`Question order: ${questionOrder.passed ? 'passed' : 'NOT passed'} (${questionOrder.detail}).`);
        if (selectionDetection) out(`Selection detection (a report, never a gate): ${selectionDetection.detail}.`);
        if (continuity) out(`Continuity: ${continuity.passed ? 'passed' : 'NOT passed'} (${continuity.detail}).`);
        if (materials) out(`Materials: ${materials.passed ? 'passed' : 'NOT passed'} (${materials.detail}).`);
        if (draftRead) out(`Draft read: ${draftRead.passed ? 'passed' : 'NOT passed'} (${draftRead.detail}).`);
        if (bibleFacts) out(`Bible facts: ${bibleFacts.passed ? 'passed' : 'NOT passed'} (${bibleFacts.detail}).`);
        if (sources) out(`Sources: ${sources.passed ? 'passed' : 'NOT passed'} (${sources.detail}).`);
        if (research) out(`Research: ${research.passed ? 'passed' : 'NOT passed'} (${research.detail}).`);
        if (judgeReport) out(`Judge (${judgeReport.basis}): ${judgeReport.status}; ${judgeReport.failures.length} failing items; ${judgeReport.behaviours.map((b) => `${b.behaviour} ${b.passRate === null ? 'not judged' : `${(b.passRate * 100).toFixed(0)}%`}`).join(', ')}.`);
        if (gameReconcile) out(`Game reconcile: ${gameReconcile.passed ? 'passed' : 'NOT passed'}; ${gameReconcile.cases - gameReconcile.failedCases.length}/${gameReconcile.cases} cases pass${gameReconcile.refusal ? ` (${gameReconcile.refusal})` : ''}; ${gameReconcile.ungraded} ungraded behaviours.`);
        for (const reason of gameReconcile?.failureReasons ?? []) out(`  - ${reason}`);
        if (rephrase) out(`Rephrase: ${rephrase.passed ? 'passed' : 'NOT passed'}; ${rephrase.cases - rephrase.failedCases.length}/${rephrase.cases} cases pass${rephrase.refusal ? ` (${rephrase.refusal})` : ''}; ${rephrase.ungraded} ungraded behaviours.`);
        for (const reason of rephrase?.failureReasons ?? []) out(`  - ${reason}`);
        const failedLine = failedCallsLine(failedCalls);
        if (failedLine) out(failedLine);
        const ok =
            results.every((r) => r.passed) &&
            results.length === names.length &&
            (!coverage || coverage.status === 'NOT_ASSESSED' || coverage.passed === coverage.sessions.length) &&
            (!reconcile || reconcile.passed) &&
            (!gameReconcile || gameReconcile.passed) &&
            (!research || research.passed) &&
            (!sources || sources.passed) &&
            (!bibleFacts || bibleFacts.passed) &&
            (!draftRead || draftRead.passed) &&
            (!materials || materials.passed) &&
            (!continuity || continuity.passed) &&
            (!bookLevel || bookLevel.every((b) => b.passed)) &&
            (!questionOrder || questionOrder.passed) &&
            (!patterns || patterns.passed) &&
            (!rephrase || rephrase.passed);
        process.exitCode = ok ? 0 : 1;
    } finally {
        await model?.close();
    }
}

main().catch((err: unknown) => fail(err instanceof Error ? err.name : 'error', 1));
