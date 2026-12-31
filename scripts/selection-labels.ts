/**
 * `npm run continuity:labels` — the pairs two people label, and what their answers say (reasoning roadmap). Reads and
 * writes files only: no model, no database, no network. The design is in
 * src/lib/continuity/evals/selection/labelling.ts.
 *
 *   npm run continuity:labels -- make            write the blank sheets, and the key
 *   npm run continuity:labels -- check           are the committed ones what `make` writes? (exit 1: no)
 *   npm run continuity:labels -- score --a <file> --b <file> [--settled <file>] [--out <file>]
 *       two filled sheets: how far the readers agree (Cohen's kappa, and over how many pairs), the pairs to settle (written
 *       to --out as a sheet of its own, both answers shown and one column blank), and, with that sheet filled and given as
 *       --settled, the settled answers beside the coded rubric's
 *   npm run continuity:labels -- kinds --sheet <file>
 *       the fiction editor's filled sheet: which of the selector's twelve pairs of kinds hold, and which do not
 *   npm run continuity:labels -- third-make --record <file> --out <folder>
 *       for the run over the third holdout (`third-labels.ts`): the pairs with a planted fact, as a sheet that does not say
 *       which arm raised one (pairs.csv), and the rubric (rubric.txt), for ONE person who has not read the run's report or
 *       its record. What is printed here says no more than the sheet does
 *   npm run continuity:labels -- third-apply --record <file> --sheet <file>
 *       that sheet filled, every row: the run's report and verdict with the labels counted
 *
 * WHERE THINGS ARE. The sheets and their instructions are in docs/reasoning/labelling/, to be sent out one file to a
 * person. THE KEY IS NOT THERE: it says which pairs were planted and what the rubric calls each, and a reader who opened
 * it would no longer be a second opinion. It is in tests/fixtures/selection-detection/labelling-key.json.
 *
 * A filled sheet may come back from any spreadsheet: rows in another order, a semicolon between cells, capitals. A row
 * that cannot be used is named, and nothing is scored until every one is right.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { checkDetectionRecord, DETECTION_ARMS, DETECTION_SAMPLES, DetectionRecordSchema, detectionSpend, semanticPair } from '../src/lib/continuity/evals/selection/detection';
import { agreementOf, compareWithRubric, kindsKey, kindsSheet, LABEL_ANSWERS, labelKey, readerSheet, readSheet, RUBRIC_OF, settledAnswers, toCsv, type AnswerCounts, type FilledSheet } from '../src/lib/continuity/evals/selection/labelling';
import { thirdCases } from '../src/lib/continuity/evals/selection/third-cases';
import { plantedFlags, readThirdLabels, THIRD_LABEL_RUBRIC, thirdLabelRows, thirdLabelSheet } from '../src/lib/continuity/evals/selection/third-labels';
import { recentPairs, thirdReport, thirdSummary } from '../src/lib/continuity/evals/selection/third-report';
import { readThirdScores } from '../src/lib/continuity/evals/selection/third-scores';

const ROOT = path.resolve(__dirname, '..');
const RECORD = 'tests/fixtures/selection-detection/run-50140881012.json';
const KEY = 'tests/fixtures/selection-detection/labelling-key.json';
const SHEETS = 'docs/reasoning/labelling';

const out = (line: string) => process.stdout.write(`${line}\n`);
function fail(message: string, code = 1): never {
    process.stderr.write(`continuity:labels: ${message}\n`);
    process.exit(code);
}

const oneALine = (xs: readonly unknown[]) => `[\n${xs.map((x) => JSON.stringify(x)).join(',\n')}\n]`;

/** Every file `make` writes, by its path in the repository. */
function files(): Record<string, string> {
    const record = DetectionRecordSchema.parse(JSON.parse(readFileSync(path.join(ROOT, RECORD), 'utf8')));
    const pairs = labelKey(record.answers);
    return {
        [`${SHEETS}/pairs-reader-a.csv`]: readerSheet(pairs, 'A'),
        [`${SHEETS}/pairs-reader-b.csv`]: readerSheet(pairs, 'B'),
        [`${SHEETS}/kinds-of-note.csv`]: kindsSheet(),
        [KEY]: `{\n"readersMustNotOpenThis": true,\n"record": ${JSON.stringify(RECORD)},\n"pairs": ${oneALine(pairs)},\n"kinds": ${oneALine(kindsKey())}\n}\n`,
    };
}

function filled(file: string, ids: readonly string[]): FilledSheet {
    const sheet = readSheet(readFileSync(file, 'utf8'), ids);
    if (sheet.problems.length > 0) fail(`${file} cannot be used yet:\n${sheet.problems.map((p) => `  ${p}`).join('\n')}`);
    if (sheet.blank.length > 0) out(`${file}: ${sheet.blank.length} rows without an answer (${sheet.blank.slice(0, 10).join(', ')}${sheet.blank.length > 10 ? ', …' : ''}). They are left out.`);
    return sheet;
}

const counts = (c: AnswerCounts) => LABEL_ANSWERS.map((x) => `${x} ${c[x]}`).join(', ');

function score(args: Readonly<Record<string, string>>): void {
    const { a: fileA, b: fileB } = args;
    if (!fileA || !fileB) fail('score needs --a and --b', 2);
    const key = labelKey(DetectionRecordSchema.parse(JSON.parse(readFileSync(path.join(ROOT, RECORD), 'utf8'))).answers);
    const ids = key.map((p) => p.id);
    const [a, b] = [filled(fileA, ids).answers, filled(fileB, ids).answers];
    const agreement = agreementOf(a, b);
    out(`Both readers answered ${agreement.pairs} of ${ids.length} pairs and gave the same answer to ${agreement.agreed}.`);
    out(`Cohen's kappa: ${agreement.kappa === null ? 'not defined (no pair, or one same answer throughout)' : agreement.kappa.toFixed(2)}, over ${agreement.pairs} pairs.`);
    for (const x of LABEL_ANSWERS) out(`  A said ${x}; B said ${counts(agreement.table[x])}`);
    const settledFile = args.settled ? readSheet(readFileSync(args.settled, 'utf8'), agreement.disagreements) : null;
    if (settledFile && settledFile.problems.length > 0) fail(`${args.settled} cannot be used yet:\n${settledFile.problems.map((p) => `  ${p}`).join('\n')}`);
    const settled = settledAnswers(a, b, settledFile?.answers ?? new Map());
    out(`To settle between them: ${agreement.disagreements.length}${settledFile ? `, of which ${settledFile.answers.size} settled` : ''}${agreement.disagreements.length > 0 ? ` (${agreement.disagreements.join(', ')})` : ''}.`);
    if (args.out) {
        const byId = new Map(key.map((p) => [p.id, p.notes] as const));
        writeFileSync(args.out, toCsv([['number', 'first note', 'second note', 'reader A', 'reader B', 'answer', 'comment'], ...agreement.disagreements.map((id) => [id, ...byId.get(id)!, a.get(id)!, b.get(id)!, '', ''])]));
        out(`Written to ${args.out}: talk each one through, fill in "answer", and give it back as --settled.`);
    }
    const r = compareWithRubric(key, settled.answers);
    out(`Beside the coded rubric, ${settled.answers.size} settled pairs${settled.unsettled.length > 0 ? ` (${settled.unsettled.length} not settled, or answered by one reader alone)` : ''}:`);
    for (const [label, c] of Object.entries(r.byRubric)) out(`  the rubric says ${label}: ${counts(c)}`);
    out(`  the same as the rubric (${LABEL_ANSWERS.map((x) => `${x} for ${RUBRIC_OF[x]}`).join(', ')}): ${r.matching} of ${r.settled}`);
    out(`  planted contradictions, meant to be no: ${counts(r.planted)}`);
    for (const arm of DETECTION_ARMS) out(`  ${arm}, every unexpected pair it raised: ${counts(r.byArm[arm])}, unsettled ${r.byArm[arm].unsettled}. A yes is a clear false alarm`);
}

function kinds(file: string | undefined): void {
    if (!file) fail('kinds needs --sheet', 2);
    const key = kindsKey();
    const { answers, added } = filled(file, key.map((k) => k.id));
    for (const x of LABEL_ANSWERS) out(`${x}: ${key.filter((k) => answers.get(k.id) === x).map((k) => k.kinds.join(' and ')).join('; ') || 'none'}`);
    out(`missing, in the editor's words: ${added.join('; ') || 'none'}`);
}

/** A THIRD record, replayed with the committed similarities, and the pairs of it a person labels. */
function thirdRun(file: string | undefined) {
    if (!file) return fail('needs --record', 2);
    const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    const scores = readThirdScores(ROOT);
    const check = checkDetectionRecord(raw, scores);
    if (!check.ok) return fail(`${file} cannot be read: ${check.reason}, ${check.detail}`);
    if (check.sample !== 'THIRD' || !scores) return fail(`${file} is a record of the ${check.sample} sample, not of THIRD`);
    const { answers, generator } = DetectionRecordSchema.parse(raw);
    const [sample, pair] = [DETECTION_SAMPLES.THIRD(), semanticPair(scores)];
    return { answers, generator, sample, pair, rows: thirdLabelRows(plantedFlags(answers, sample, pair)) };
}

function thirdMake(record: string | undefined, folder: string | undefined): void {
    if (!folder) fail('third-make needs --out', 2);
    const { rows } = thirdRun(record);
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'pairs.csv'), thirdLabelSheet(rows));
    writeFileSync(path.join(folder, 'rubric.txt'), THIRD_LABEL_RUBRIC);
    out(`${rows.length} pairs written to ${path.join(folder, 'pairs.csv')}, with the rubric beside it. Give both to one person who has not read the run's report, and nothing else.`);
}

function thirdApply(record: string | undefined, sheet: string | undefined): void {
    if (!sheet) fail('third-apply needs --sheet', 2);
    const { answers, generator, sample, pair, rows } = thirdRun(record);
    const read = readThirdLabels(readFileSync(sheet, 'utf8'), rows);
    if ('problems' in read) fail(`${sheet} cannot be used yet:\n${read.problems.map((p) => `  ${p}`).join('\n')}`);
    out(thirdSummary(thirdReport(answers, sample, pair, recentPairs(thirdCases(), pair.scores), read.labels), generator.kind === 'model', detectionSpend(answers, sample, pair)));
}

function main(): void {
    const [command, ...rest] = process.argv.slice(2);
    const args: Record<string, string> = {};
    for (let i = 0; i < rest.length; i += 2) {
        if (!/^--(a|b|settled|out|sheet|record)$/.test(rest[i]) || rest[i + 1] === undefined) fail(`cannot read ${rest[i]}`, 2);
        args[rest[i].slice(2)] = rest[i + 1];
    }
    if (command === 'make') {
        for (const [file, text] of Object.entries(files())) {
            mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true });
            writeFileSync(path.join(ROOT, file), text);
            out(`written: ${file}`);
        }
    } else if (command === 'check') {
        const stale = Object.entries(files()).filter(([file, text]) => readFileSync(path.join(ROOT, file), 'utf8') !== text).map(([file]) => file);
        if (stale.length > 0) fail(`not what \`make\` writes: ${stale.join(', ')}`);
        out('The sheets and the key are what `make` writes.');
    } else if (command === 'score') score(args);
    else if (command === 'kinds') kinds(args.sheet);
    else if (command === 'third-make') thirdMake(args.record, args.out);
    else if (command === 'third-apply') thirdApply(args.record, args.sheet);
    else fail('make, check, score, kinds, third-make or third-apply', 2);
}

main();
