/**
 * The deep continuity check's selection benchmark (reasoning roadmap I0; docs/reasoning/ROADMAP.md).
 *
 *   npm run continuity:selection
 *       the pipeline (read cap → rule sweep → planNight, night after night) over the development set, the boundary
 *       cases and the modelled book shapes; the arms, paired case by case with a 95% interval; the semantic arm against
 *       its fixture; the arms at 1 to 150 new facts on one subject; the supplementary scenarios; and what planning
 *       costs, counted and timed. Writes nothing; no model, no database, no network.
 *   npm run continuity:selection -- --holdout
 *       also the first holdout, already used three times (the arms, the detection sample, the semantic arm).
 *   npm run continuity:selection -- --fresh
 *       also the fresh holdout. A changed arm needs another one (the roadmap's fair-comparison rule).
 *   npm run continuity:selection -- --fresh --scores <file>
 *       also the semantic arm on it, from similarities `npm run continuity:embeddings -- … --fresh --out <file>` made;
 *       a file made for another set, or before a case changed, is refused.
 *   npm run continuity:selection -- --third --scores <file>
 *       every arm on the third holdout, once, and whether the paid run may follow (the pre-check of `third-rule.ts`).
 *       Refused without its similarities: the set is unseen until then, and a look at the other arms alone would use it.
 *   npm run continuity:selection -- --json <file>
 *       the same report as JSON.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { boundaryCases, selectionCasesDigest, splitCases } from '../src/lib/continuity/evals/selection/cases';
import { ARM_NAMES, ARM_SELECTORS, runArms, type ArmName, type ArmResult } from '../src/lib/continuity/evals/selection/arms';
import { freshCases, freshCasesDigest } from '../src/lib/continuity/evals/selection/fresh-cases';
import { MANY_NEW_COUNTS, manyNewRow, withOneHalving } from '../src/lib/continuity/evals/selection/many-new';
import { compareArms, type PairedComparison } from '../src/lib/continuity/evals/selection/paired';
import { halvingLength, REAL_COSTING } from '../src/lib/continuity/evals/selection/real-cost';
import { thirdCases } from '../src/lib/continuity/evals/selection/third-cases';
import { recentPairs } from '../src/lib/continuity/evals/selection/third-report';
import { thirdPreCheck } from '../src/lib/continuity/evals/selection/third-rule';
import { thirdRunPair } from '../src/lib/continuity/evals/selection/third-scores';
import { runSemanticArm, semanticWork, type ScoreSet, type SemanticScores } from '../src/lib/continuity/evals/selection/semantic';
import { supplementaryCases, supplementaryCasesDigest } from '../src/lib/continuity/evals/selection/supplementary-cases';
import { planWork, timePlans } from '../src/lib/continuity/evals/selection/work';
import { scoreCase, summarise } from '../src/lib/continuity/evals/selection/benchmark';
import { replayPass, SHIPPED_LIMITS } from '../src/lib/continuity/evals/selection/pipeline';
import { REPORTED_SHAPES, shapePrevalence } from '../src/lib/continuity/evals/selection/prevalence';

function out(line: string): void {
    process.stdout.write(line + '\n');
}

const args = process.argv.slice(2);
const withHoldout = args.includes('--holdout');
const jsonAt = args.indexOf('--json');
const splits = withHoldout ? (['dev', 'holdout'] as const) : (['dev'] as const);
const withFresh = args.includes('--fresh');
const scoresAt = args.indexOf('--scores');
const withThird = args.includes('--third');
if ((scoresAt >= 0 && (withFresh === withThird || !args[scoresAt + 1])) || (withThird && scoresAt < 0)) {
    out('usage: --scores <file> goes with --fresh or with --third, whose similarities it holds; --third is refused without it');
    process.exit(2);
}
const readScores = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as SemanticScores;
const scores = readScores('tests/fixtures/selection-semantic/scores.json');
/** Judged before any arm is run on the third holdout. */
const thirdScores = (() => {
    if (!withThird) return null;
    const run = thirdRunPair(readScores(args[scoresAt + 1]));
    if ('pair' in run) return run.pair.scores;
    out(`continuity-selection: nothing was run on the third holdout (${run.refusal})`);
    return process.exit(2);
})();

/** Every arm over one set, and TYPED against each of the others, over the POSITIVE cases, by book and by text. */
function armsOver(cases: ReturnType<typeof splitCases>) {
    const results = runArms(ARM_NAMES, cases);
    const typed = results.find((r) => r.arm === 'TYPED')!;
    const positive = cases.filter((c) => c.family === 'POSITIVE');
    return {
        results,
        paired: results.filter((r) => r !== typed).map((r) => ({ against: r.arm, byBook: compareArms(positive, typed.perCase, r.perCase, 'byBook'), byText: compareArms(positive, typed.perCase, r.perCase, 'byText') })),
    };
}

/** I2.3: the semantic arm against every simpler one, and what each extra pair costs. */
function semanticOver(cases: ReturnType<typeof splitCases>, similarities: SemanticScores, set: ScoreSet, others: ReturnType<typeof armsOver>['results']) {
    const positive = cases.filter((c) => c.family === 'POSITIVE');
    const { perCase, ...semantic } = runSemanticArm(cases, similarities, set);
    const work = semanticWork(cases);
    return {
        vectors: `${similarities.model} at ${similarities.revision}`,
        semantic,
        work,
        against: others.map((o) => {
            const paired = compareArms(positive, perCase, o.perCase, 'byBook');
            const extra = paired.onlyA - paired.onlyB;
            const displaced = semantic.displaced - o.displaced;
            return { arm: o.arm, paired, displaced, perExtraPair: extra > 0 ? { displaced: displaced / extra, vectorsRead: work.vectorsRead / extra } : null };
        }),
    };
}

/** A pass night by night, at the production price and budget unless the case brings its own units. */
function nights(id: string, arm: ArmName) {
    const c = [...supplementaryCases(), ...boundaryCases()].find((x) => x.id === id)!;
    const replay = replayPass(c, { selectOversized: ARM_SELECTORS[arm], ...(c.budget === null ? { costing: REAL_COSTING } : {}) });
    return { id, arm, units: c.budget === null ? 'µUSD' : 'benchmark units', budget: c.budget ?? REAL_COSTING.budget, nightly: replay.nightly };
}

const over = Object.fromEntries(splits.map((split) => [split, armsOver(splitCases(split))]));
if (withFresh) over.fresh = armsOver(freshCases());
if (thirdScores) over.third = armsOver(thirdCases());
const supplementary = supplementaryCases();
/** Without its case by case scores, which the JSON does not need. */
const plain = (r: ArmResult): Omit<ArmResult, 'perCase'> & { perCase?: undefined } => ({ ...r, perCase: undefined });

const report = {
    casesDigest: selectionCasesDigest(),
    baseline: {
        dev: summarise(splitCases('dev').map((c) => scoreCase(c))),
        ...(withHoldout ? { holdout: summarise(splitCases('holdout').map((c) => scoreCase(c))) } : {}),
        boundary: boundaryCases().map((c) => ({ id: c.id, boundary: c.boundary, expectCause: c.expectCause, score: scoreCase(c) })),
    },
    freshDigest: freshCasesDigest(freshCases()),
    supplementaryDigest: supplementaryCasesDigest(supplementary),
    arms: Object.fromEntries(Object.entries(over).map(([name, x]) => [name, x.results.map(plain)])),
    paired: Object.fromEntries(Object.entries(over).map(([name, x]) => [name, x.paired])),
    semantic: Object.fromEntries([
        ...splits.map((split) => [split, semanticOver(splitCases(split), scores, 'FIRST', over[split].results)] as const),
        ...(withFresh && scoresAt >= 0 ? [['fresh', semanticOver(freshCases(), readScores(args[scoresAt + 1]), 'FRESH', over.fresh.results)] as const] : []),
        ...(thirdScores ? [['third', semanticOver(thirdCases(), thirdScores, 'THIRD', over.third.results)] as const] : []),
    ]),
    /** The third holdout's recent pairs, and whether the rule still allows the paid run. */
    third: thirdScores && (() => {
        const recent = recentPairs(thirdCases(), thirdScores);
        return { recent, preCheck: thirdPreCheck(recent) };
    })(),
    supplementary: runArms(ARM_NAMES, supplementary).map((r) => ({
        ...plain(r),
        explained: r.perCase.reduce((n, c) => n + c.explainedShown, 0),
        withExplanation: r.perCase.reduce((n, c) => n + c.explanationsShown, 0),
    })),
    nights: (['s-three-nights', 's-over-budget', 'b-101'] as const).flatMap((id) => (['NEWEST_FIRST', 'TYPED'] as const).map((arm) => nights(id, arm))),
    /** A full call is halved, at the production price, when its statements are about this long. */
    halvingLength: halvingLength(SHIPPED_LIMITS.maxFacts),
    work: [1, 60, 4_000].flatMap((fresh) => (['NEWEST_FIRST', 'TYPED'] as const).map((plan) => ({ plan, facts: 4_000, fresh, ...planWork(plan, 4_000, fresh) }))),
    timing: ARM_NAMES.map((arm) => timePlans(arm, splitCases('dev'))),
    /** Many new facts on one subject (2026-12-24), in a whole call and in one the budget halves. */
    manyNew: splits.flatMap((split) =>
        [false, true].flatMap((halved) => {
            const cases = halved ? splitCases(split).map((c) => withOneHalving(c, SHIPPED_LIMITS.maxFacts)) : splitCases(split);
            return MANY_NEW_COUNTS.flatMap((k) => (['NEWEST_FIRST', 'TYPED'] as const).map((arm) => ({ split, halved, ...manyNewRow(arm, k, cases) })));
        }),
    ),
    /** The 2026-12-13 fact-loss fix: the boundary cases and a source fact confirmed late, under each read order. */
    readModes: (['SHIPPED_V1', 'BY_CREATION', 'NEWEST_FIRST'] as const).map((mode) => ({
        mode,
        boundary: [...boundaryCases(), ...supplementary.filter((c) => c.id === 's-late-source')].map((c) => ({ id: c.id, score: scoreCase(c, replayPass(c, { mode }), SHIPPED_LIMITS, mode) })),
    })),
    prevalence: REPORTED_SHAPES.map(shapePrevalence),
};

if (jsonAt >= 0) {
    writeFileSync(args[jsonAt + 1], JSON.stringify(report, null, 2) + '\n');
} else {
    out(`cases digest ${report.casesDigest}\nfresh digest ${report.freshDigest}\nsupplementary digest ${report.supplementaryDigest}`);
    for (const [name, s] of Object.entries(report.baseline).filter(([k]) => k !== 'boundary')) {
        const sum = s as ReturnType<typeof summarise>;
        out(`\nbaseline · ${name}: ${sum.recovered}/${sum.expected} pairs recovered over ${sum.cases} cases, ${sum.factsSent} facts sent`);
        for (const [fam, f] of Object.entries(sum.byFamily)) out(`  ${fam.padEnd(10)} ${f.recovered}/${f.expected} pairs (${f.cases} cases)`);
        for (const [k, f] of Object.entries(sum.byKind)) out(`  kind ${k.padEnd(11)} ${f.recovered}/${f.expected}`);
        out(`  causes ${JSON.stringify(sum.causes)}`);
    }
    out('\nboundary cases');
    for (const b of report.baseline.boundary) out(`  ${b.id.padEnd(13)} recovered ${b.score.recovered}/${b.score.expected}  causes ${b.score.causes.join(',') || '-'}  expected ${b.expectCause ?? '-'}  · ${b.boundary}`);
    for (const [split, arms] of Object.entries(report.arms)) {
        out(`\narms · ${split} (POSITIVE recovered / IN_WINDOW kept / target facts displaced from the newest window)`);
        for (const a of arms) out(`  ${a.arm.padEnd(15)} ${a.byFamily.POSITIVE.recovered}/${a.byFamily.POSITIVE.expected}  ${a.byFamily.IN_WINDOW.recovered}/${a.byFamily.IN_WINDOW.expected}  displaced ${a.displaced}  by kind ${Object.entries(a.byKind).map(([k, v]) => `${k} ${v.recovered}/${v.expected}`).join(', ')}`);
    }
    const ci = (c: PairedComparison) => `${c.onlyA} gained, ${c.onlyB} lost of ${c.cases}: ${c.difference!.toFixed(2)} [${c.interval![0].toFixed(2)}, ${c.interval![1].toFixed(2)}]`;
    out('\nTYPED against each arm, POSITIVE pairs, 95% bootstrap interval (a development statistic: one generator made every case)');
    for (const [name, rows] of Object.entries(report.paired)) for (const p of rows) out(`  ${name.padEnd(8)} ${p.against.padEnd(15)} by book ${ci(p.byBook)}  · by text (${p.byText.clusters}) [${p.byText.interval![0].toFixed(2)}, ${p.byText.interval![1].toFixed(2)}]`);
    out('\nsemantic arm (benchmark only) against each simpler arm, POSITIVE pairs');
    for (const [name, x] of Object.entries(report.semantic)) {
        out(`  ${name}: ${x.semantic.byFamily.POSITIVE.recovered}/${x.semantic.byFamily.POSITIVE.expected}, in-window kept ${x.semantic.byFamily.IN_WINDOW.recovered}/${x.semantic.byFamily.IN_WINDOW.expected}, displaced ${x.semantic.displaced} (${x.vectors}); ${x.work.entries} entries: ${x.work.vectorsRead} stored vectors read (or as many embeddings, in ${x.work.requests} requests), ${x.work.comparisons} comparisons`);
        for (const a of x.against) out(`    over ${a.arm.padEnd(15)} ${ci(a.paired)}  · ${a.displaced} more facts displaced${a.perExtraPair ? `, ${a.perExtraPair.displaced.toFixed(0)} an extra pair` : ''}`);
    }
    if (report.third) {
        const { recent, preCheck } = report.third;
        out(`\nthird holdout, recent pairs shown of ${recent.cases}: TYPED ${recent.typed}, SEMANTIC ${recent.semantic}. ${preCheck === 'PAY' ? 'The rule is not broken: the paid run may be made' : 'The rule is broken on recent pairs already: STOP, nothing is paid'}`);
    }
    out('\nsupplementary scenarios: pairs shown by kind · apparent contradictions shown / shown with their explanation');
    for (const r of report.supplementary) out(`  ${r.arm.padEnd(15)} ${r.recovered}/${r.expected}  ${Object.entries(r.byKind).filter(([, v]) => v.expected > 0).map(([k, v]) => `${k} ${v.recovered}/${v.expected}`).join(', ')}  · ${r.explained}/${r.withExplanation}`);
    out(`\nnight by night (cursor before → after; facts and worst case of each call); a full call is halved when its statements reach ${report.halvingLength} characters`);
    for (const n of report.nights) {
        out(`  ${n.id} ${n.arm} (budget ${n.budget} ${n.units})`);
        n.nightly.forEach((x, i) => out(`    ${i + 1}: ${x.cursorBefore ?? 'start'} → ${x.cursor ?? 'start'}  ${x.calls.map((c) => `${c.facts} facts ${Math.round(c.worstCase)}`).join(', ') || 'no call'}  cut ${x.cut}${x.blocked ? `  passed over ${x.blocked}` : ''}`));
    }
    out('\nplanning one entry of 4,000 facts, counted: arrival reads · statement reads · pairs judged');
    for (const w of report.work) out(`  ${String(w.fresh).padStart(5)} new  ${w.plan.padEnd(13)} ${w.arrivalReads} · ${w.statementReads} · ${w.pairsJudged}`);
    out('\nplanning the development set, timed on this machine (reported, never a gate): median · p95 · heap left');
    for (const t of report.timing) out(`  ${t.arm.padEnd(15)} ${t.medianMs.toFixed(1)} ms · ${t.p95Ms.toFixed(1)} ms · ${t.heapMiB.toFixed(1)} MiB`);
    out('\nmany new facts on one subject: new facts sent / of · targets that lost one · seeded pairs shown');
    for (const r of report.manyNew) out(`  ${r.split.padEnd(8)} ${(r.halved ? 'halved' : 'whole').padEnd(7)} ${String(r.k).padStart(3)} new  ${r.arm.padEnd(13)} ${r.newFactsSent}/${r.newFacts}  losing ${r.casesLosing}  pairs ${r.pairsShown}/${r.pairs}`);
    out('\nread order (boundary cases): causes · new facts lost (unread / uncompared / unshown)');
    for (const m of report.readModes) {
        for (const b of m.boundary) out(`  ${m.mode.padEnd(12)} ${b.id.padEnd(13)} ${b.score.causes.join(',') || '-'} · ${b.score.newFactsLost.unread}/${b.score.newFactsLost.uncompared}/${b.score.newFactsLost.unshown}`);
    }
    out('\nprevalence (modelled shapes: Zipf over subjects, 20 facts a subject on average)');
    out('  facts  subjects zipf  largest  >100  outside-window  read-cut  rule-hidden');
    for (const p of report.prevalence) out(`  ${String(p.totalFacts).padStart(5)}  ${String(p.subjects).padStart(8)} ${p.zipf.toFixed(1)}  ${String(p.largestSubject).padStart(7)}  ${String(p.oversizedSubjects).padStart(4)}  ${String(p.factsOutsideWindow).padStart(14)}  ${String(p.readCutFacts).padStart(8)}  ${String(p.ruleHiddenFacts).padStart(11)}`);
}
