/**
 * The deep continuity check's selection benchmark (reasoning roadmap I0; docs/reasoning/ROADMAP.md).
 *
 *   npm run continuity:selection
 *       the pipeline (read cap → rule sweep → planNight, night after night) over the development set, the boundary
 *       cases and the modelled book shapes, the arms, and the arms at 1 to 150 new facts on one subject. Writes
 *       nothing; no model, no database, no network.
 *   npm run continuity:selection -- --holdout
 *       also the holdout set. Run it once per frozen candidate set (the roadmap's fair-comparison rule).
 *   npm run continuity:selection -- --json <file>
 *       the same report as JSON.
 */
import { writeFileSync } from 'node:fs';
import { boundaryCases, selectionCasesDigest, splitCases } from '../src/lib/continuity/evals/selection/cases';
import { ARM_NAMES, runArm } from '../src/lib/continuity/evals/selection/arms';
import { MANY_NEW_COUNTS, manyNewRow, withOneHalving } from '../src/lib/continuity/evals/selection/many-new';
import { scoreCase, summarise } from '../src/lib/continuity/evals/selection/benchmark';
import { replayPass, SHIPPED_LIMITS } from '../src/lib/continuity/evals/selection/pipeline';
import { REPORTED_SHAPES, shapePrevalence } from '../src/lib/continuity/evals/selection/prevalence';

function out(line: string): void {
    process.stdout.write(line + '\n');
}

const args = process.argv.slice(2);
const withHoldout = args.includes('--holdout');
const jsonAt = args.indexOf('--json');

const report = {
    casesDigest: selectionCasesDigest(),
    baseline: {
        dev: summarise(splitCases('dev').map((c) => scoreCase(c))),
        ...(withHoldout ? { holdout: summarise(splitCases('holdout').map((c) => scoreCase(c))) } : {}),
        boundary: boundaryCases().map((c) => ({ id: c.id, boundary: c.boundary, expectCause: c.expectCause, score: scoreCase(c) })),
    },
    arms: Object.fromEntries(
        (withHoldout ? (['dev', 'holdout'] as const) : (['dev'] as const)).map((split) => [
            split,
            ARM_NAMES.map((a) => ({ ...runArm(a, splitCases(split)), perCase: undefined })),
        ]),
    ),
    /** Many new facts on one subject (2026-12-24), in a whole call and in one the budget halves. */
    manyNew: (withHoldout ? (['dev', 'holdout'] as const) : (['dev'] as const)).flatMap((split) =>
        [false, true].flatMap((halved) => {
            const cases = halved ? splitCases(split).map((c) => withOneHalving(c, SHIPPED_LIMITS.maxFacts)) : splitCases(split);
            return MANY_NEW_COUNTS.flatMap((k) => (['NEWEST_FIRST', 'TYPED'] as const).map((arm) => ({ split, halved, ...manyNewRow(arm, k, cases) })));
        }),
    ),
    /** The 2026-12-13 fact-loss fix: the boundary cases under the order shipped before it and under today's. */
    readModes: (['SHIPPED_V1', 'NEWEST_FIRST'] as const).map((mode) => ({
        mode,
        boundary: boundaryCases().map((c) => ({ id: c.id, score: scoreCase(c, replayPass(c, { mode }), SHIPPED_LIMITS, mode) })),
    })),
    prevalence: REPORTED_SHAPES.map(shapePrevalence),
};

if (jsonAt >= 0) {
    writeFileSync(args[jsonAt + 1], JSON.stringify(report, null, 2) + '\n');
} else {
    out(`cases digest ${report.casesDigest}`);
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
