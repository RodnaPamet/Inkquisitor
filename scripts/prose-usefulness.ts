/**
 * The prose checks' usefulness, measured over the public-domain corpus (Phase 5.H-b, roadmap 5.H item 3, D36).
 *
 *   npm run prose:usefulness
 *       the report: per rule, the findings the CURRENT rules raise over the corpus, the frozen sample's usefulness
 *       when it was drawn ("before") and now ("after": the sampled findings the rules still raise, plus every finding
 *       they raise that was not in the sample's population, each labelled by the rubric, the owner's committed
 *       overrules first). Writes nothing.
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
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { corpusFindings, type CorpusFinding } from '../src/lib/prose-checks/usefulness/corpus';
import { corpusHash, loadCorpusBooks } from '../src/lib/prose-checks/usefulness/load';
import { labelFindings, usefulnessByRule, USEFULNESS_BAR, type Overrule } from '../src/lib/prose-checks/usefulness/report';
import type { RubricInput } from '../src/lib/prose-checks/usefulness/rubric';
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
    if (existsSync(SAMPLE_FILE) && !args.includes('--force')) {
        process.stderr.write(`prose:usefulness: ${SAMPLE_FILE} exists and is frozen (pass --force to redraw it, and say why in the implementation note)\n`);
        process.exit(2);
    }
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
    writeFileSync(SAMPLE_FILE, JSON.stringify(sample, null, 1) + '\n');
    out(`prose:usefulness: drew ${items.length} findings of ${current.length} into ${SAMPLE_FILE}`);
    process.exit(0);
}

const sample = JSON.parse(readFileSync(SAMPLE_FILE, 'utf8')) as UsefulnessSample;
const overrules: Overrule[] = existsSync(OVERRULES_FILE) ? (JSON.parse(readFileSync(OVERRULES_FILE, 'utf8')) as { overrules: Overrule[] }).overrules : [];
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
const jsonAt = args.indexOf('--json');
if (jsonAt >= 0 && args[jsonAt + 1]) {
    writeFileSync(path.resolve(args[jsonAt + 1]), JSON.stringify({ rulesVersion: PROSE_RULES_VERSION, sampleRulesVersion: sample.rulesVersion, bar: USEFULNESS_BAR, raisedThen: sample.raised, raisedNow: raisedCounts, before, after, afterSample }, null, 2) + '\n');
}
