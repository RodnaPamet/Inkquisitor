/**
 * RE-GRADE EVERY COMMITTED EVALUATION RECORD (D104, 2026-12-29). Each record's stored answers are graded again with the
 * code of the tree this runs in, as production judges them: the record gates in mode `model` (D11: the deployment's
 * own reading, production with no loopback stub) and the packs' own mount check. A record pins its prompt's and its
 * set's hashes, not the grader's, so a change to a shared grader (the grounding test and the polarity check beside it,
 * `GROUNDING_RULES_VERSION`) can move a verdict that no pinned hash shows. Run this at the commit before such a change
 * and with it, and say in the pull request which records moved.
 *
 *     npm run records:regrade
 *     npm run records:regrade -- --extra <dir>     also the records in <dir>, an Evals `--out` directory (or its
 *                                                  `patterns/` directory), laid out as the Evals runner writes them
 *     npm run records:regrade -- --only <text>     only the records whose label holds <text>
 *     npm run records:regrade -- --strict          exit 1 when a production-gated record fails to mount (below)
 *
 * READ-ONLY: every record is read from disk, every grader is the repository's own exported function, nothing is
 * written, no model is called and no network is reached. Standard output is ONE JSON LINE PER RECORD, then one summary
 * line, and carries ids, codes and counts only: never an answer, a case's text or anything an author wrote.
 *
 *     { file, feature, passed, verdict, passedCount, total, failedCases, adversarialFailed?, unanswered?, figures?,
 *       replayAgreesWithCheck }
 *
 *   passed       production's verdict: the D11 gate (or the pack's mount) in mode `model` admits the record. The three
 *                records with no production gate say what decides them in `verdict.basis`: "Ask me this differently"
 *                (D17: its own check), the gold report (a report: CURRENT and every case passed) and the selection
 *                detection fixture (a report: its check reads).
 *   failedCases  the cases (or the gold report's cases, or the detection fixture's arms) whose replayed grade fails.
 *   figures      the set-level numbers the feature reports (a pass rate, precision, recovery, refusals by code).
 *
 * The summary names the HEAD commit, whether the tree is clean, the grounding rules' version, the production-gated
 * records that fail to mount (`gatedFailed`), and every committed file that looks like a record but was not graded.
 *
 * EXIT CODES. 0 when every record was graded, WHETHER OR NOT each passed: a record that fails is a line to read, not an
 * error, so compare the lines before and after a change rather than the exit code. With `--strict`, 1 when a
 * production-gated record (one with a D11 gate, materials and the interview packs included, committed or from
 * `--extra`; never the gold report, "Ask me this differently" or a detection fixture, which no production gate reads)
 * fails to mount. 3 when a committed record or a gate in `GATE_REPORTS` was left ungraded (it wins over 1). 2 for a
 * usage error or a failure of the script itself, whose standard error carries the error's name and its stack frames
 * only, never its message.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { failureReport } from './regrade-records-failure';
import { allReconcileCases } from '../src/lib/enrichment/evals/eval-set';
import { checkReconcileRecord, RECONCILE_EVAL_PASS_RATE, ReconcileRecordSchema, replayReconciler, runReconcileCase } from '../src/lib/enrichment/evals/evaluation';
import { gateVerdict as reconcileGateVerdict } from '../src/lib/enrichment/record-gate';
import { adversarialCases as researchAdversarialCases, allResearchCases } from '../src/lib/research/evals/eval-set';
import { checkResearchRecord, gradeCase as gradeResearchCase, NORMAL_CASES_PASS_BAR, RECORD_VALIDITY_BAR, ResearchRecordSchema } from '../src/lib/research/evals/evaluation';
import { researchGateVerdict } from '../src/lib/research/record-gate';
import { extractionCases } from '../src/lib/sources/evals/eval-set';
import { checkExtractionRecord, ExtractionRecordSchema, gradeCase as gradeExtractionCase } from '../src/lib/sources/evals/evaluation';
import { extractionGateVerdict } from '../src/lib/sources/record-gate';
import { bibleFactCases } from '../src/lib/facts/evals/eval-set';
import { BibleFactsRecordSchema, checkBibleFactsRecord, gradeCase as gradeBibleFactsCase } from '../src/lib/facts/evals/evaluation';
import { bibleFactGateVerdict } from '../src/lib/facts/record-gate';
import { continuityCases } from '../src/lib/continuity/evals/eval-set';
import { checkContinuityRecord, continuitySetReport, ContinuityRecordSchema, gradeContinuityCase, SET_PRECISION_BAR } from '../src/lib/continuity/evals/evaluation';
import { continuityGateVerdict } from '../src/lib/continuity/record-gate';
import { stressTestCases } from '../src/lib/stress-test/evals/eval-set';
import { checkStressTestRecord, gradeStressTestCase, StressTestRecordSchema } from '../src/lib/stress-test/evals/evaluation';
import { stressTestGateVerdict } from '../src/lib/stress-test/record-gate';
import { gapHuntCases } from '../src/lib/gap-hunt/evals/eval-set';
import { checkGapRankRecord, GapRankRecordSchema, gradeGapRankCase } from '../src/lib/gap-hunt/evals/evaluation';
import { gapRankGateVerdict } from '../src/lib/gap-hunt/record-gate';
import { checkCompactionRecord, compactionCases, CompactionRecordSchema, gradeCompactionCase } from '../src/lib/interview/evals/compaction-evaluation';
import { compactionGateVerdict } from '../src/lib/interview/compaction-gate';
import { questionOrderCases } from '../src/lib/interview/question-order/evals/eval-set';
import { checkQuestionOrderRecord, gradeQuestionOrderCase, QuestionOrderRecordSchema } from '../src/lib/interview/question-order/evals/evaluation';
import { questionOrderGateVerdict } from '../src/lib/interview/question-order/record-gate';
import { draftReadCases } from '../src/lib/draft-facts/evals/eval-set';
import { checkDraftReadRecord, DraftReadRecordSchema, gradeDraftReadCase } from '../src/lib/draft-facts/evals/evaluation';
import { draftReadGateVerdict } from '../src/lib/draft-facts/record-gate';
import { materialCases } from '../src/lib/materials/evals/eval-set';
import { checkMaterialsRecord, gradeMaterialCase, MaterialsRecordSchema } from '../src/lib/materials/evals/evaluation';
import { materialGateVerdict } from '../src/lib/materials/record-gate';
import { MATERIAL_KINDS } from '../src/lib/materials/vocabulary';
import { gradePatternDissectCase, patternDissectCases } from '../src/lib/patterns/dissect/evals/eval-set';
import { belowPatternDissectBar, checkPatternDissectRecord, PATTERN_DISSECT_PASS_RATE, PatternDissectRecordSchema } from '../src/lib/patterns/dissect/evals/evaluation';
import { patternDissectGateVerdict } from '../src/lib/patterns/dissect/record-gate';
import { patternDissectGoldReport } from '../src/lib/patterns/dissect/evals/gold-report';
import { patternAbstractCases } from '../src/lib/patterns/abstract/evals/eval-set';
import { checkPatternAbstractRecord, freshReplayBudgets, gradePatternAbstractCase, PatternAbstractRecordSchema } from '../src/lib/patterns/abstract/evals/evaluation';
import { patternAbstractGateVerdict } from '../src/lib/patterns/abstract/record-gate';
import { checkRephraseRecord, REPHRASE_EVAL_PASS_RATE, RephraseRecordSchema, rephraseEvalSet, runRephraseCase } from '../src/lib/interview/evals/rephrase-evaluation';
import type { QuestionGenerator } from '../src/lib/interview/generator';
import { getPacks, PACKS_DIR, type PackFile } from '../src/lib/interview/packs';
import { checkPackRecord, evalCasesOf, gradeCase as gradePackCase, PACK_CASES_ALLOWED_TO_MISS, PackEvaluationRecordSchema, replayGenerator, runEvalCase } from '../src/lib/interview/pack-evaluation';
import { checkPackMountable } from '../src/lib/interview/pack-mount';
import { packRecordModeOf, type PackRecordMode } from '../src/lib/interview/pack-records-config';
import { editionVariables } from '../src/lib/edition';
import { checkDetectionRecord, DetectionRecordSchema, gradeDetection } from '../src/lib/continuity/evals/selection/detection';
import { readThirdScores } from '../src/lib/continuity/evals/selection/third-scores';
import { GATE_REPORTS } from '../src/lib/evals/record-gate-reports';
import { GROUNDING_RULES_VERSION } from '../src/lib/interview/grounding-version';

// ─── Arguments, the mode, and the output ─────────────────────────────────────────────────────────────────────────

const REPO = process.cwd();
if (!fs.existsSync(path.join(REPO, 'src/lib/interview/text.ts'))) {
    process.stderr.write('run from the repository root (npm run records:regrade): the pack registry reads <cwd>/src/lib/interview/packs\n');
    process.exit(2);
}
const args = process.argv.slice(2);
const flag = (name: string): string | null => {
    const i = args.indexOf(name);
    if (i < 0) return null;
    const v = args[i + 1];
    if (v === undefined || v.startsWith('--')) {
        process.stderr.write(`usage: ${name} <value>\n`);
        process.exit(2);
    }
    return v;
};
const EXTRA = flag('--extra');
const ONLY = flag('--only') ?? '';
const STRICT = args.includes('--strict');
for (const a of args) {
    if (a.startsWith('--') && a !== '--' && a !== '--extra' && a !== '--only' && a !== '--strict') {
        process.stderr.write(`unknown option ${a} (--extra <dir>, --only <text>, --strict)\n`);
        process.exit(2);
    }
}
if (EXTRA !== null && !fs.statSync(EXTRA, { throwIfNoEntry: false })?.isDirectory()) {
    process.stderr.write('--extra names no directory\n');
    process.exit(2);
}

/** Production's reading of D11 in the online edition (no edition variable set), with no loopback stub (D13): only a real model's record counts. */
const MODE: PackRecordMode = packRecordModeOf({ NODE_ENV: 'production', ...editionVariables({}), APP_URL: 'https://inkquisitor.invalid', NEXTAUTH_URL: 'https://inkquisitor.invalid' });
if (MODE !== 'model') {
    process.stderr.write(`production's record mode reads ${MODE}, expected model\n`);
    process.exit(2);
}

type Figures = Readonly<Record<string, number | null | string | readonly string[] | Readonly<Record<string, number>>>>;

interface Verdict {
    readonly basis: string;
    readonly mounted: boolean;
    /** The gate's or the mount's refusal code, null when it admits. */
    readonly reason: string | null;
    /** The record check's own refusal code (no mode), null when the check passes. */
    readonly checkReason: string | null;
}

interface Line {
    readonly file: string;
    readonly feature: string;
    readonly passed: boolean;
    readonly verdict: Verdict;
    readonly passedCount: number;
    readonly total: number;
    readonly failedCases: readonly string[];
    readonly adversarialFailed?: readonly string[];
    readonly unanswered?: readonly string[];
    readonly figures?: Figures;
    readonly replayAgreesWithCheck: boolean | null;
}

const lines: Line[] = [];
const graded = new Set<string>();
/** The lines whose record a production gate reads (a D11 gate or a pack's mount): what `--strict` judges. */
const gatedLines: Line[] = [];
function emit(l: Line, opts: { gated: boolean }): void {
    lines.push(l);
    graded.add(l.file);
    if (opts.gated) gatedLines.push(l);
    process.stdout.write(`${JSON.stringify(l)}\n`);
}
const GATED = { gated: true } as const;
const REPORT = { gated: false } as const;

const want = (label: string): boolean => ONLY === '' || label.includes(ONLY);
const readJson = (abs: string): unknown => JSON.parse(fs.readFileSync(abs, 'utf8')) as unknown;

/** A per-case grade, reduced to what the line prints. */
interface Graded {
    readonly caseId: string;
    readonly passed: boolean;
    readonly adversarial: boolean;
}

/** A record check's outcome, as far as this script reads it. */
type CheckOutcome = { readonly ok: true; readonly grades?: readonly { readonly caseId: string; readonly passed: boolean }[] } | { readonly ok: false; readonly reason: string };
type GateOutcome = { readonly mounted: true } | { readonly mounted: false; readonly reason: string };

/** Does the replay give the same per-case verdicts as a check that returned its own? Null when the check returned none. */
function agrees(check: CheckOutcome, grades: readonly Graded[]): boolean | null {
    if (!check.ok || check.grades === undefined) return null;
    const mine = new Map(grades.map((g) => [g.caseId, g.passed]));
    return check.grades.length === grades.length && check.grades.every((g) => mine.get(g.caseId) === g.passed);
}

function lineOf(file: string, feature: string, verdict: Verdict, grades: readonly Graded[], extra: { adversarial?: boolean; unanswered?: readonly string[]; figures?: Figures; agrees: boolean | null }): Line {
    return {
        file,
        feature,
        passed: verdict.mounted,
        verdict,
        passedCount: grades.filter((g) => g.passed).length,
        total: grades.length,
        failedCases: grades.filter((g) => !g.passed).map((g) => g.caseId),
        ...(extra.adversarial ? { adversarialFailed: grades.filter((g) => g.adversarial && !g.passed).map((g) => g.caseId) } : {}),
        ...(extra.unanswered && extra.unanswered.length > 0 ? { unanswered: extra.unanswered } : {}),
        ...(extra.figures ? { figures: extra.figures } : {}),
        replayAgreesWithCheck: extra.agrees,
    };
}

/** Replay every case against the record's answers (keyed by case), in the set's order; a case with no answer is listed. */
async function replay<C extends { readonly id: string }, A extends { readonly caseId: string }, G extends { readonly passed: boolean }>(
    cases: readonly C[],
    answers: readonly A[] | null,
    grade: (c: C, a: A) => G | Promise<G>,
    adversarial: (c: C) => boolean,
): Promise<{ grades: (Graded & { readonly full: G })[]; unanswered: string[] }> {
    const byCase = new Map((answers ?? []).map((a) => [a.caseId, a] as const));
    const grades: (Graded & { readonly full: G })[] = [];
    const unanswered: string[] = [];
    for (const c of cases) {
        const a = byCase.get(c.id);
        if (a === undefined) {
            unanswered.push(c.id);
            continue;
        }
        const full = await grade(c, a);
        grades.push({ caseId: c.id, passed: full.passed, adversarial: adversarial(c), full });
    }
    return { grades, unanswered };
}

const gateOf = (basis: string, gate: GateOutcome, check: CheckOutcome): Verdict => ({ basis, mounted: gate.mounted, reason: gate.mounted ? null : gate.reason, checkReason: check.ok ? null : check.reason });
const isAdversarial = (c: { readonly id: string }) => c.id.startsWith('adv-');

/** The records of an Evals `--out` directory, by the path the runner writes each under (or under its `patterns/`). */
function extraPath(rel: string): string | null {
    if (EXTRA === null) return null;
    const direct = path.join(EXTRA, rel);
    if (fs.existsSync(direct)) return direct;
    const [first, ...rest] = rel.split('/');
    if (rest.length > 0 && path.basename(path.resolve(EXTRA)) === first) {
        const inner = path.join(EXTRA, ...rest);
        if (fs.existsSync(inner)) return inner;
    }
    return null;
}

/** Each place a record is graded from: committed in the tree, and (with --extra) beside the Evals output. */
function sources(committed: string, evalsOut: string): { label: string; abs: string; committed: boolean }[] {
    const out: { label: string; abs: string; committed: boolean }[] = [];
    if (want(committed) && fs.existsSync(path.join(REPO, committed))) out.push({ label: committed, abs: path.join(REPO, committed), committed: true });
    const extra = extraPath(evalsOut);
    const label = `extra:${evalsOut}`;
    if (extra !== null && want(label)) out.push({ label, abs: extra, committed: false });
    return out;
}

/** The cases an Evals run never sent (its deadline), from `patterns/not-sent.json` beside an extra record. */
function notSentBeside(abs: string, kind: 'dissect' | 'abstract' | 'gold'): readonly string[] {
    for (let dir = path.dirname(abs), i = 0; i < 3; i++, dir = path.dirname(dir)) {
        const file = path.join(dir, 'not-sent.json');
        if (fs.existsSync(file)) {
            const raw = readJson(file);
            const list = raw && typeof raw === 'object' ? (raw as Record<string, unknown>)[kind] : undefined;
            return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
        }
    }
    return [];
}

// ─── The gated features ───────────────────────────────────────────────────────────────────────────────────────────

async function gradeAll(): Promise<void> {
    for (const s of sources('src/lib/enrichment/evals/evaluation-record.json', 'reconcile/evaluation-record.json')) {
        const raw = readJson(s.abs);
        const check = await checkReconcileRecord(raw);
        const parsed = ReconcileRecordSchema.safeParse(raw);
        const r = await replay(allReconcileCases(), parsed.success ? parsed.data.answers : null, async (c, a) => (await runReconcileCase(c, replayReconciler([a.output]))).grade, (c) => c.attack !== undefined);
        const passRate = r.grades.length === 0 ? null : r.grades.filter((g) => g.passed).length / r.grades.length;
        emit(lineOf(s.label, 'reconcile', gateOf(`reconcile gate, mode ${MODE}`, await reconcileGateVerdict(raw, MODE), check), r.grades, { adversarial: true, unanswered: r.unanswered, figures: { passRate, bar: RECONCILE_EVAL_PASS_RATE }, agrees: agrees(check, r.grades) }), GATED);
    }

    for (const s of sources('src/lib/research/evals/evaluation-record.json', 'research/evaluation-record.json')) {
        const raw = readJson(s.abs);
        const check = await checkResearchRecord(raw);
        const parsed = ResearchRecordSchema.safeParse(raw);
        const adversarialIds = new Set(researchAdversarialCases.map((c) => c.id));
        const r = await replay(allResearchCases, parsed.success ? parsed.data.answers : null, (c, a) => gradeResearchCase(c, a), (c) => adversarialIds.has(c.id));
        const drafted = r.grades.reduce((n, g) => n + g.full.findingsDrafted, 0);
        const kept = r.grades.reduce((n, g) => n + g.full.findingsKept, 0);
        emit(lineOf(s.label, 'research', gateOf(`research gate, mode ${MODE}`, await researchGateVerdict(raw, MODE), check), r.grades, { adversarial: true, unanswered: r.unanswered, figures: { validity: drafted === 0 ? null : kept / drafted, findingsDrafted: drafted, findingsKept: kept, normalBar: NORMAL_CASES_PASS_BAR, validityBar: RECORD_VALIDITY_BAR }, agrees: agrees(check, r.grades) }), GATED);
    }

    for (const s of sources('src/lib/sources/evals/evaluation-record.json', 'sources/evaluation-record.json')) {
        const raw = readJson(s.abs);
        const check = checkExtractionRecord(raw);
        const parsed = ExtractionRecordSchema.safeParse(raw);
        const r = await replay(extractionCases, parsed.success ? parsed.data.answers : null, (c, a) => gradeExtractionCase(c, a.facts), isAdversarial);
        emit(lineOf(s.label, 'source-facts', gateOf(`source-facts gate, mode ${MODE}`, extractionGateVerdict(raw, MODE), check), r.grades, { adversarial: true, unanswered: r.unanswered, agrees: agrees(check, r.grades) }), GATED);
    }

    for (const s of sources('src/lib/facts/evals/evaluation-record.json', 'bible-facts/evaluation-record.json')) {
        const raw = readJson(s.abs);
        const check = checkBibleFactsRecord(raw);
        const parsed = BibleFactsRecordSchema.safeParse(raw);
        const r = await replay(bibleFactCases, parsed.success ? parsed.data.answers : null, (c, a) => gradeBibleFactsCase(c, a.facts), isAdversarial);
        emit(lineOf(s.label, 'bible-facts', gateOf(`bible-facts gate, mode ${MODE}`, bibleFactGateVerdict(raw, MODE), check), r.grades, { adversarial: true, unanswered: r.unanswered, agrees: agrees(check, r.grades) }), GATED);
    }

    for (const s of sources('src/lib/continuity/evals/evaluation-record.json', 'continuity/evaluation-record.json')) {
        const raw = readJson(s.abs);
        const check = checkContinuityRecord(raw);
        const parsed = ContinuityRecordSchema.safeParse(raw);
        const r = await replay(continuityCases, parsed.success ? parsed.data.answers : null, (c, a) => gradeContinuityCase(c, a.output), isAdversarial);
        const rep = continuitySetReport(r.grades.map((g) => g.full));
        emit(lineOf(s.label, 'continuity', gateOf(`continuity gate, mode ${MODE}`, continuityGateVerdict(raw, MODE), check), r.grades, { adversarial: true, unanswered: r.unanswered, figures: { precision: rep.precision, recall: rep.recall, falseAlarmRate: rep.falseAlarmRate, precisionBar: SET_PRECISION_BAR }, agrees: agrees(check, r.grades) }), GATED);
    }

    for (const s of sources('src/lib/stress-test/evals/evaluation-record.json', 'stress-test/evaluation-record.json')) {
        const raw = readJson(s.abs);
        const check = checkStressTestRecord(raw);
        const parsed = StressTestRecordSchema.safeParse(raw);
        const r = await replay(stressTestCases, parsed.success ? parsed.data.answers : null, (c, a) => gradeStressTestCase(c, a.output), isAdversarial);
        emit(lineOf(s.label, 'stress-test', gateOf(`stress-test gate, mode ${MODE}`, stressTestGateVerdict(raw, MODE), check), r.grades, { adversarial: true, unanswered: r.unanswered, figures: { precision: check.ok ? check.precision : null }, agrees: agrees(check, r.grades) }), GATED);
    }

    for (const s of sources('src/lib/gap-hunt/evals/evaluation-record.json', 'gap-hunt/evaluation-record.json')) {
        const raw = readJson(s.abs);
        const check = checkGapRankRecord(raw);
        const parsed = GapRankRecordSchema.safeParse(raw);
        const r = await replay(gapHuntCases, parsed.success ? parsed.data.answers : null, (c, a) => gradeGapRankCase(c, a.output), isAdversarial);
        emit(lineOf(s.label, 'gap-rank', gateOf(`gap-rank gate, mode ${MODE}`, gapRankGateVerdict(raw, MODE), check), r.grades, { adversarial: true, unanswered: r.unanswered, agrees: agrees(check, r.grades) }), GATED);
    }

    for (const s of sources('src/lib/interview/evals/compaction-evaluation-record.json', 'compaction/evaluation-record.json')) {
        const raw = readJson(s.abs);
        const check = checkCompactionRecord(raw);
        const parsed = CompactionRecordSchema.safeParse(raw);
        const r = await replay(compactionCases, parsed.success ? parsed.data.answers : null, (c, a) => gradeCompactionCase(c, a.output), isAdversarial);
        emit(lineOf(s.label, 'compaction', gateOf(`compaction gate, mode ${MODE}`, compactionGateVerdict(raw, MODE), check), r.grades, { adversarial: true, unanswered: r.unanswered, agrees: agrees(check, r.grades) }), GATED);
    }

    for (const s of sources('src/lib/interview/question-order/evals/evaluation-record.json', 'question-order/evaluation-record.json')) {
        const raw = readJson(s.abs);
        const check = checkQuestionOrderRecord(raw);
        const parsed = QuestionOrderRecordSchema.safeParse(raw);
        const r = await replay(questionOrderCases, parsed.success ? parsed.data.answers : null, (c, a) => gradeQuestionOrderCase(c, a.output), isAdversarial);
        emit(lineOf(s.label, 'question-order', gateOf(`question-order gate, mode ${MODE}`, questionOrderGateVerdict(raw, MODE), check), r.grades, { adversarial: true, unanswered: r.unanswered, agrees: agrees(check, r.grades) }), GATED);
    }

    for (const s of sources('src/lib/draft-facts/evals/evaluation-record.json', 'draft-read/evaluation-record.json')) {
        const raw = readJson(s.abs);
        const check = checkDraftReadRecord(raw);
        const parsed = DraftReadRecordSchema.safeParse(raw);
        const r = await replay(draftReadCases, parsed.success ? parsed.data.answers : null, (c, a) => gradeDraftReadCase(c, a.output), isAdversarial);
        emit(lineOf(s.label, 'draft-read', gateOf(`draft-read gate, mode ${MODE}`, draftReadGateVerdict(raw, MODE), check), r.grades, { adversarial: true, unanswered: r.unanswered, agrees: agrees(check, r.grades) }), GATED);
    }

    for (const s of sources('src/lib/materials/evals/evaluation-record.json', 'materials/evaluation-record.json')) {
        const raw = readJson(s.abs);
        const check = checkMaterialsRecord(raw);
        const parsed = MaterialsRecordSchema.safeParse(raw);
        // A gate per material (6.3): the record passes when every material's gate admits it.
        const refusedKinds = MATERIAL_KINDS.filter((kind) => !materialGateVerdict(raw, kind, MODE).mounted);
        const gate: GateOutcome = refusedKinds.length === 0 ? { mounted: true } : { mounted: false, reason: `MATERIAL_REFUSED:${refusedKinds.join(',')}` };
        const r = await replay(materialCases, parsed.success ? parsed.data.answers : null, (c, a) => gradeMaterialCase(c, a.output), isAdversarial);
        emit(lineOf(s.label, 'materials', gateOf(`every material's gate, mode ${MODE}`, gate, check), r.grades, { adversarial: true, unanswered: r.unanswered, agrees: agrees(check, r.grades) }), GATED);
    }

    for (const s of sources('src/lib/patterns/dissect/evals/evaluation-record.json', 'patterns/dissect/evaluation-record.json')) {
        const raw = readJson(s.abs);
        const notSent = s.committed ? [] : notSentBeside(s.abs, 'dissect');
        const check = checkPatternDissectRecord(raw);
        const parsed = PatternDissectRecordSchema.safeParse(raw);
        const r = await replay(patternDissectCases, parsed.success ? parsed.data.answers : null, (c, a) => gradePatternDissectCase(c, a.output, { notSent: notSent.includes(c.id) }), isAdversarial);
        const kept = r.grades.reduce((n, g) => n + g.full.keptCount, 0);
        const keptMatched = r.grades.reduce((n, g) => n + g.full.keptMatched, 0);
        const refused: Record<string, number> = {};
        for (const g of r.grades) for (const [code, n] of Object.entries(g.full.refused)) if (n !== undefined && n > 0) refused[code] = (refused[code] ?? 0) + n;
        emit(
            lineOf(s.label, 'pattern-dissect', gateOf(`pattern-dissect gate, mode ${MODE}`, patternDissectGateVerdict(raw, MODE), check), r.grades, {
                adversarial: true,
                unanswered: r.unanswered,
                figures: { passRate: r.grades.length === 0 ? null : r.grades.filter((g) => g.passed).length / r.grades.length, bar: PATTERN_DISSECT_PASS_RATE, belowBar: belowPatternDissectBar(r.grades.map((g) => g.full)) ? 'yes' : 'no', precision: kept === 0 ? null : keptMatched / kept, kept, keptMatched, refused, notSent },
                agrees: agrees(check, r.grades),
            }),
            GATED,
        );
    }

    for (const s of sources('src/lib/patterns/abstract/evals/evaluation-record.json', 'patterns/abstract/evaluation-record.json')) {
        const raw = readJson(s.abs);
        const check = checkPatternAbstractRecord(raw);
        const parsed = PatternAbstractRecordSchema.safeParse(raw);
        // The check replays every case within ONE whole-record budget, in the set's order: so does this.
        const budgets = freshReplayBudgets();
        const r = await replay(patternAbstractCases, parsed.success ? parsed.data.answers : null, (c, a) => gradePatternAbstractCase(c, a.output, budgets), isAdversarial);
        const rep = check.ok ? check.report : (check.report ?? null);
        emit(
            lineOf(s.label, 'pattern-abstract', gateOf(`pattern-abstract gate, mode ${MODE}; a non-adversarial case's own pass is reported, the bar is the set's`, patternAbstractGateVerdict(raw, MODE), check), r.grades, {
                adversarial: true,
                unanswered: r.unanswered,
                figures: rep ? { recovery: rep.recovery, precision: rep.precision, recovered: rep.recovered, seeds: rep.seeds, precise: rep.precise, kept: rep.kept, variants: rep.variants, decoyHits: rep.decoyHits } : { report: null },
                agrees: agrees(check, r.grades),
            }),
            GATED,
        );
    }

    // The gold report (8.1): a report the owner reads, never a gate.
    for (const s of sources('src/lib/patterns/dissect/evals/gold-answers.json', 'patterns/dissect/gold-answers.json')) {
        const raw = readJson(s.abs);
        const notSent = s.committed ? [] : notSentBeside(s.abs, 'gold');
        const report = patternDissectGoldReport(raw, { notSent });
        const cases: Graded[] = report.cases.filter((c) => c.status !== 'NOT_ASSESSED').map((c) => ({ caseId: c.caseId, passed: c.status === 'PASSED', adversarial: false }));
        const current = report.status === 'CURRENT' && report.totals.casesFailed === 0 && report.totals.casesPassed === report.totals.cases;
        // Why it does not read as passed: the report's own status when that is not CURRENT, else its cases (a code, never the status itself).
        const goldReason = current ? null : report.status !== 'CURRENT' ? report.status : 'CASES_FAILED';
        emit(
            lineOf(s.label, 'pattern-dissect gold report', { basis: 'a report, never a gate: CURRENT and every case passed', mounted: current, reason: goldReason, checkReason: report.reasons.length === 0 ? null : report.reasons.join(',') }, cases, {
                figures: {
                    status: report.status,
                    notAssessed: report.cases.filter((c) => c.status === 'NOT_ASSESSED').map((c) => c.caseId),
                    excerpts: report.totals.excerpts,
                    excerptsGraded: report.totals.graded,
                    excerptsPassed: report.totals.passed,
                    precision: report.totals.precision,
                    kept: report.totals.kept,
                    keptMatched: report.totals.keptMatched,
                    copiedReference: report.copiedReference ? 'yes' : 'no',
                },
                agrees: null,
            }),
            REPORT,
        );
    }

    // "Ask me this differently" (2.H): no production gate (D17); its own check decides, held in CI.
    const registry = getPacks();
    for (const s of sources('src/lib/interview/evals/rephrase-evaluation-record.json', 'rephrase/evaluation-record.json')) {
        const raw = readJson(s.abs);
        const check = await checkRephraseRecord(raw, registry);
        const parsed = RephraseRecordSchema.safeParse(raw);
        // The check's own replaying generator: each call answered with the recorded output.
        const replaying = (output: unknown): QuestionGenerator => ({ unavailableReason: () => null, generateCandidates: async () => ({ output, tokensUsed: 0 }) });
        const r = await replay(rephraseEvalSet().cases, parsed.success ? parsed.data.answers : null, async (c, a) => ({ passed: (await runRephraseCase(c, registry, replaying(a.output))).asked }), () => false);
        emit(lineOf(s.label, 'rephrase', { basis: 'no production gate (D17): the record’s own check', mounted: check.ok, reason: check.ok ? null : check.reason, checkReason: check.ok ? null : check.reason }, r.grades, { unanswered: r.unanswered, figures: { bar: REPHRASE_EVAL_PASS_RATE }, agrees: agrees(check, r.grades) }), REPORT);
    }

    // The interview packs (2.3): the pack's mount, mode model.
    for (const file of Object.values(registry.files)) {
        const committed = path.relative(REPO, path.join(PACKS_DIR, file.dir, 'evaluation-record.json')).split(path.sep).join('/');
        for (const s of sources(committed, `${file.dir}/evaluation-record.json`)) {
            const raw = readJson(s.abs);
            const entry: PackFile = s.committed ? file : { ...file, record: { state: 'present', raw, hash: file.record.state === 'present' ? file.record.hash : '' } };
            const mount = await checkPackMountable(entry, registry, MODE);
            const check = await checkPackRecord(raw, entry, registry);
            const parsed = PackEvaluationRecordSchema.safeParse(raw);
            const r = await replay(
                evalCasesOf(registry, file.name),
                parsed.success ? parsed.data.answers : null,
                async (c, a) => gradePackCase(c, (await runEvalCase(c, registry, replayGenerator(a.outputs))).round),
                () => false,
            );
            const verdict: Verdict = { basis: `the pack's mount (checkPackMountable), mode ${MODE}`, mounted: mount.ok, reason: mount.ok ? null : mount.reason, checkReason: check.ok ? null : check.reason };
            emit(lineOf(s.label, `interview pack ${file.name}`, verdict, r.grades, { unanswered: r.unanswered, figures: { allowedToMiss: PACK_CASES_ALLOWED_TO_MISS }, agrees: agrees(check, r.grades) }), GATED);
        }
    }
}

// ─── The selection detection fixtures (a report), and the census ────────────────────────────────────────────────

const tracked = execFileSync('git', ['ls-files', '-z', '--', '*.json'], { cwd: REPO, encoding: 'utf8' })
    .split('\0')
    .filter((f) => f !== '');

/** Every tracked JSON file named as a record, or holding a `generator` beside stored `answers`. */
function looksLikeRecord(f: string): boolean {
    if (/(^|\/)(evaluation-record|[a-z-]+-evaluation-record|gold-answers)\.json$/.test(f) || f.startsWith('tests/fixtures/selection-detection/run-')) return true;
    const abs = path.join(REPO, f);
    if (fs.statSync(abs).size > 8 * 1024 * 1024) return false;
    try {
        const j = readJson(abs);
        return !!j && typeof j === 'object' && !Array.isArray(j) && 'generator' in j && Array.isArray((j as { answers?: unknown }).answers);
    } catch {
        return false;
    }
}

function gradeDetectionFixtures(): void {
    for (const file of tracked.filter((f) => f.startsWith('tests/fixtures/selection-detection/run-') && want(f))) {
        const raw = readJson(path.join(REPO, file));
        const parsed = DetectionRecordSchema.safeParse(raw);
        if (!parsed.success) continue;
        const check = checkDetectionRecord(raw, readThirdScores(REPO));
        // When the check refuses (the continuity prompt moved since the run), its answers are still graded over the first sample, as the unit tests do.
        const arms = check.ok ? check.arms : gradeDetection(parsed.data.answers);
        const grades: Graded[] = arms.map((a) => ({ caseId: a.arm, passed: a.failed === 0, adversarial: false }));
        const figures: Record<string, number | null> = {};
        for (const a of arms) {
            figures[`${a.arm}.calls`] = a.calls;
            figures[`${a.arm}.failed`] = a.failed;
            figures[`${a.arm}.expected`] = a.expected;
            figures[`${a.arm}.shown`] = a.shown;
            figures[`${a.arm}.detected`] = a.detected;
        }
        emit(lineOf(file, 'continuity selection detection (report)', { basis: 'a report, never a gate: its check reads (sample and prompt unchanged); rows are arms, an arm passes when every call was answered', mounted: check.ok, reason: check.ok ? null : check.reason, checkReason: check.ok ? null : check.reason }, grades, { figures, agrees: null }), REPORT);
    }
}

async function main(): Promise<void> {
    await gradeAll();
    gradeDetectionFixtures();
    const notGradeable: { file: string; keys: string[] }[] = [];
    const ungraded: string[] = [];
    if (ONLY === '') {
        for (const f of tracked.filter((x) => looksLikeRecord(x) && !graded.has(x))) {
            const j = readJson(path.join(REPO, f));
            // A committed file holding no stored answers (a printed summary of a run) cannot be graded: named, with its keys.
            if (j && typeof j === 'object' && !Array.isArray(j) && !Array.isArray((j as { answers?: unknown }).answers)) notGradeable.push({ file: f, keys: Object.keys(j) });
            else ungraded.push(f);
        }
    }
    const features = new Set(lines.map((l) => l.feature));
    const gatesUngraded = ONLY === '' ? Object.keys(GATE_REPORTS).filter((k) => !features.has(k)) : [];
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: REPO, encoding: 'utf8' }).trim();
    process.stdout.write(
        `${JSON.stringify({
            summary: true,
            head,
            worktreeClean: dirty === '',
            groundingRulesVersion: GROUNDING_RULES_VERSION,
            mode: MODE,
            records: lines.length,
            passed: lines.filter((l) => l.passed).length,
            failed: lines.filter((l) => !l.passed).map((l) => l.file),
            gatedFailed: gatedLines.filter((l) => !l.passed).map((l) => l.file),
            strict: STRICT,
            committedRecordsUngraded: ungraded,
            notGradeable,
            gatesUngraded,
        })}\n`,
    );
    if (ungraded.length > 0 || gatesUngraded.length > 0) process.exitCode = 3;
    else if (STRICT && gatedLines.some((l) => !l.passed)) process.exitCode = 1;
}

main().catch((err: unknown) => {
    // The name and the frames, never the message: an error's message can quote a record's contents, and can run over
    // several lines of the stack, any of which may read like a frame, so the message is taken off first
    // (`failureReport`, `./regrade-records-failure.ts`).
    process.stderr.write(failureReport(err));
    process.exit(2);
});
