/**
 * The prose checks' usefulness, measured over the public-domain corpus (Phase 5.H-b, roadmap 5.H item 3, D36).
 *
 *   npm run prose:usefulness
 *       the report: per rule, the findings the CURRENT rules raise over the corpus, the frozen sample's usefulness
 *       when it was drawn ("before") and now ("after": the sampled findings the rules still raise, plus every finding
 *       they raise that was not in the sample's population, each labelled by the rubric, the owner's committed
 *       overrules first). Writes nothing.
 *       Then the HELD-OUT table (the 5.H-b review, the figures the test pins): per rule, the findings the current rules
 *       raise over `held-out/`, which neither the retune nor the rubric saw, labelled by hand independently of both
 *       (`held-out/labels.json`), and how often the rubric in code agrees with those labels.
 *   npm run prose:usefulness -- --json <file>
 *       the same report as JSON.
 *   npm run prose:usefulness -- --write-sample [--force]
 *       draw the sample (500 findings, stratified by rule, seeded) and write `src/lib/prose-checks/usefulness/
 *       sample.json`. The sample is FROZEN: it was drawn once, under the rules before the retune, and is refused
 *       again unless --force (a new corpus, or a deliberate redraw the implementation note records).
 *
 * The model judge is not here: it runs in the Evals workflow only (`npm run packs:evaluate -- --prose-judge`).
 * Nothing here reads the network or a database.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { corpusFindings, type CorpusFinding } from '../src/lib/prose-checks/usefulness/corpus';
import { CORPUS_DIR, corpusHash, loadCorpusBooks, loadHeldOutBooks } from '../src/lib/prose-checks/usefulness/load';
import { labelFindings, usefulnessByRule, USEFULNESS_BAR, type Overrule } from '../src/lib/prose-checks/usefulness/report';
import { rubricLabel, type RubricInput, type UsefulnessLabel } from '../src/lib/prose-checks/usefulness/rubric';
import { drawSample, paragraphAround, SAMPLE_FORMAT, SAMPLE_SEED, SAMPLE_SIZE, type SampleItem, type UsefulnessSample } from '../src/lib/prose-checks/usefulness/sample';
import { PROSE_RULES_VERSION } from '../src/lib/prose-checks/vocabulary';

export const SAMPLE_FILE = 'src/lib/prose-checks/usefulness/sample.json';
export const OVERRULES_FILE = 'tests/fixtures/prose-corpus/overrules.json';

function out(line: string): void {
    process.stdout.write(line + '\n');
}

const args = process.argv.slice(2);
const books = loadCorpusBooks();
const sceneText = new Map(books.flatMap((b) => b.scenes.map((s) => [s.id, s.text] as const)));
const personOf = new Map(books.map((b) => [b.entry.id, b.sheet.person] as const));

function rubricInput(f: CorpusFinding): RubricInput & { key: string } {
    const p = paragraphAround(sceneText.get(f.sceneId)!, f.start, f.end);
    return { key: f.key, ruleId: f.ruleId, matched: f.matched, params: f.params, paragraph: p.paragraph, at: p.at, end: p.end, person: personOf.get(f.bookId) ?? null };
}

const current = corpusFindings(books);

if (args.includes('--write-sample')) {
    const population: Record<string, string[]> = {};
    for (const f of current) (population[f.ruleId] ??= []).push(f.key);
    const drawn = new Set(Object.values(drawSample(population, SAMPLE_SIZE, SAMPLE_SEED)).flat());
    const items: SampleItem[] = current
        .filter((f) => drawn.has(f.key))
        .map((f, i) => {
            const p = paragraphAround(sceneText.get(f.sceneId)!, f.start, f.end);
            return { id: `s${String(i + 1).padStart(3, '0')}`, key: f.key, bookId: f.bookId, ruleId: f.ruleId, matched: f.matched, params: f.params, paragraph: p.paragraph, at: p.at, end: p.end };
        });
    const sample: UsefulnessSample = {
        format: SAMPLE_FORMAT,
        rulesVersion: PROSE_RULES_VERSION,
        seed: SAMPLE_SEED,
        corpusHash: corpusHash(),
        raised: Object.fromEntries(Object.entries(population).map(([r, k]) => [r, k.length])),
        population,
        items,
    };
    // The frozen sample is refused atomically (flag 'wx': the open fails if the file exists), never by a separate
    // existence check first, which another writer could race.
    try {
        writeFileSync(SAMPLE_FILE, JSON.stringify(sample, null, 1) + '\n', { flag: args.includes('--force') ? 'w' : 'wx' });
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
        process.stderr.write(`prose:usefulness: ${SAMPLE_FILE} exists and is frozen (pass --force to redraw it, and say why in the implementation note)\n`);
        process.exit(2);
    }
    out(`prose:usefulness: drew ${items.length} findings of ${current.length} into ${SAMPLE_FILE}`);
    process.exit(0);
}

const sample = JSON.parse(readFileSync(SAMPLE_FILE, 'utf8')) as UsefulnessSample;
const overrules: Overrule[] = readOverrules();

function readOverrules(): Overrule[] {
    let raw: string;
    try {
        raw = readFileSync(OVERRULES_FILE, 'utf8');
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw err;
    }
    return (JSON.parse(raw) as { overrules: Overrule[] }).overrules;
}
const personOfItem = (i: SampleItem) => personOf.get(i.bookId) ?? null;
const before = usefulnessByRule(labelFindings(sample.items.map((i) => ({ ...i, person: personOfItem(i) })), overrules));
const raisedNow = new Set(current.map((f) => f.key));
const inPopulation = new Set(Object.values(sample.population).flat());
const stillRaised = sample.items.filter((i) => raisedNow.has(i.key)).map((i) => ({ ...i, person: personOfItem(i) }));
const added = current.filter((f) => !inPopulation.has(f.key)).length;
// "after": EVERY finding the current rules raise over the corpus, labelled (the rubric is total; the owner's overrules
// first) — so a rule the retune narrowed to findings the sample did not draw is still assessed; "after (sample)": the
// frozen sample's findings the rules still raise.
const after = usefulnessByRule(labelFindings(current.map(rubricInput), overrules));
const afterSample = usefulnessByRule(labelFindings(stillRaised, overrules));
const raisedCounts: Record<string, number> = {};
for (const f of current) raisedCounts[f.ruleId] = (raisedCounts[f.ruleId] ?? 0) + 1;

const rules = [...new Set([...Object.keys(sample.raised), ...Object.keys(raisedCounts)])].sort();
const pct = (r: { rate: number | null } | undefined) => (r?.rate === null || r === undefined ? 'not assessed' : `${(r.rate * 100).toFixed(1)}%`);
out(`prose:usefulness: sample of ${sample.items.length} (rules ${sample.rulesVersion}; now ${PROSE_RULES_VERSION}), bar ${USEFULNESS_BAR * 100}%, ${overrules.length} owner overrules, ${added} findings new since the sample`);
out('rule'.padEnd(26) + 'raised then'.padStart(12) + 'raised now'.padStart(11) + '  before: sample (n)'.padEnd(24) + '  after: all now (n)'.padEnd(24) + '  after: sample (n)');
for (const r of rules) {
    const b = before[r];
    const a = after[r];
    const s2 = afterSample[r];
    out(`${r.padEnd(26)}${String(sample.raised[r] ?? 0).padStart(12)}${String(raisedCounts[r] ?? 0).padStart(11)}  ${`${pct(b)} (${b?.labelled ?? 0})`.padEnd(22)}  ${`${pct(a)} (${a?.labelled ?? 0})`.padEnd(22)}  ${pct(s2)} (${s2?.labelled ?? 0})`);
}
// The held-out table: the independent labels (a finding with none is reported, never guessed), and the rubric's agreement.
const heldOutBooks = loadHeldOutBooks();
const heldOutText = new Map(heldOutBooks.flatMap((b) => b.scenes.map((s) => [s.id, s.text] as const)));
const heldOutLabels = new Map(
    (JSON.parse(readFileSync(path.join(CORPUS_DIR, 'held-out', 'labels.json'), 'utf8')) as { labels: Array<{ key: string; label: UsefulnessLabel }> }).labels.map((l) => [l.key, l.label] as const),
);
const heldOut = corpusFindings(heldOutBooks);
const unlabelled = heldOut.filter((f) => !heldOutLabels.has(f.key)).length;
const heldOutByRule = usefulnessByRule(
    heldOut.filter((f) => heldOutLabels.has(f.key)).map((f) => ({ key: f.key, ruleId: f.ruleId, label: heldOutLabels.get(f.key)!, source: 'OWNER' as const, criterion: 'HELD_OUT' })),
);
const agree: Record<string, { n: number; same: number }> = {};
for (const f of heldOut) {
    const label = heldOutLabels.get(f.key);
    if (!label) continue;
    const p = paragraphAround(heldOutText.get(f.sceneId)!, f.start, f.end);
    const r = rubricLabel({ ruleId: f.ruleId, matched: f.matched, params: f.params, ...p, person: personOf.get(f.bookId) ?? null });
    const a = (agree[f.ruleId] ??= { n: 0, same: 0 });
    a.n++;
    if (r.label === label) a.same++;
}
out('');
out(`held out: ${heldOut.length} findings over tests/fixtures/prose-corpus/held-out/, labelled independently of the retune and the rubric${unlabelled > 0 ? ` (${unlabelled} NOT LABELLED: label them in held-out/labels.json)` : ''}`);
out('rule'.padEnd(26) + 'raised'.padStart(8) + '  useful (n)'.padEnd(22) + '  rubric agrees');
for (const r of [...new Set(heldOut.map((f) => f.ruleId))].sort()) {
    const u = heldOutByRule[r];
    const a = agree[r];
    out(`${r.padEnd(26)}${String(heldOut.filter((f) => f.ruleId === r).length).padStart(8)}  ${`${pct(u)} (${u?.labelled ?? 0})`.padEnd(20)}  ${a ? `${((a.same / a.n) * 100).toFixed(1)}%` : '—'}`);
}
const jsonAt = args.indexOf('--json');
if (jsonAt >= 0 && args[jsonAt + 1]) {
    writeFileSync(
        path.resolve(args[jsonAt + 1]),
        JSON.stringify({ rulesVersion: PROSE_RULES_VERSION, sampleRulesVersion: sample.rulesVersion, bar: USEFULNESS_BAR, raisedThen: sample.raised, raisedNow: raisedCounts, before, after, afterSample, heldOut: heldOutByRule, rubricAgreement: agree }, null, 2) + '\n',
    );
}
