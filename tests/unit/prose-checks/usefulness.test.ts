/**
 * Prose-check usefulness over public-domain novels (Phase 5.H-b, roadmap 5.H item 3, D36).
 *
 *   - the CORPUS is what docs/prose-check-corpus.md says: eight books across genres, about 20,000 words each, nothing of
 *     Project Gutenberg's header, footer or name kept, under 2 MB;
 *   - the SAMPLE is the frozen 500 findings drawn from it under the rules before the retune: it was drawn from THIS
 *     corpus (its hash), every item reads in the corpus exactly as stored, the seeded, rule-stratified draw reproduces
 *     it, and every rule that fired had at least its minimum;
 *   - every rule the CURRENT rules raise over the corpus is at least `USEFULNESS_BAR` (70 %) useful by the labels
 *     available — the owner's committed overrules (tests/fixtures/prose-corpus/overrules.json) first, else the rubric
 *     in code — and the rules that raise nothing over the corpus are named, so one that starts (or stops) firing is
 *     noticed rather than averaged away (rule 6: a rule with no finding is not assessed, never 100 %).
 *
 * No network and no model: the model judge runs in the Evals workflow only (`npm run packs:evaluate -- --prose-judge`).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CORPUS_BOOKS } from '@/lib/prose-checks/usefulness/books';
import { corpusFindings } from '@/lib/prose-checks/usefulness/corpus';
import { corpusHash, loadCorpusBooks, readCorpus } from '@/lib/prose-checks/usefulness/load';
import { labelFindings, usefulnessByRule, USEFULNESS_BAR, type Overrule } from '@/lib/prose-checks/usefulness/report';
import { drawSample, MIN_PER_RULE, paragraphAround, SAMPLE_FORMAT, SAMPLE_SIZE, type UsefulnessSample } from '@/lib/prose-checks/usefulness/sample';

const ROOT = path.join(__dirname, '../../..');
const sample = JSON.parse(readFileSync(path.join(ROOT, 'src/lib/prose-checks/usefulness/sample.json'), 'utf8')) as UsefulnessSample;
const overrules = (JSON.parse(readFileSync(path.join(ROOT, 'tests/fixtures/prose-corpus/overrules.json'), 'utf8')) as { overrules: Overrule[] }).overrules;
const books = loadCorpusBooks(ROOT);
const sceneText = new Map(books.flatMap((b) => b.scenes.map((s) => [s.id, s.text] as const)));
const personOf = new Map(books.map((b) => [b.entry.id, b.sheet.person] as const));

/** The rules that raise nothing over the corpus after the retune (each still held to its own near-miss tests). */
const NOT_ASSESSED_ON_CORPUS = ['person-slip', 'similar-names', 'tense-slip'];

describe('the corpus', () => {
    const { manifest, texts } = readCorpus(ROOT);
    it('holds eight public-domain novels across genres, about 20,000 words each, under 2 MB', () => {
        expect(manifest.books).toHaveLength(8);
        expect(new Set(manifest.books.map((b) => b.genre)).size).toBe(8);
        for (const b of manifest.books) {
            expect(b.published).toBeLessThan(1927);
            const words = texts[b.id].split(/\s+/).filter(Boolean).length;
            expect(words).toBeGreaterThanOrEqual(19_000);
            expect(words).toBeLessThanOrEqual(21_000);
        }
        expect(Object.values(texts).reduce((n, t) => n + Buffer.byteLength(t), 0)).toBeLessThan(2 * 1024 * 1024);
    });
    it('is named for the review page as the manifest names it (the page reads no corpus file)', () => {
        expect(CORPUS_BOOKS.map((b) => ({ ...b }))).toEqual(
            manifest.books.map((b) => ({ id: b.id, title: b.title, author: b.author, published: b.published, genre: b.genre, person: String(b.sheet.check_person) })),
        );
    });
    it('keeps nothing of Project Gutenberg’s header, footer, licence or name', () => {
        for (const t of Object.values(texts)) expect(t).not.toMatch(/gutenberg|\*\*\* ?(start|end) of/i);
    });
});

describe('the frozen sample', () => {
    it('was drawn from this corpus, under the rules before the retune, 500 findings', () => {
        expect(sample.format).toBe(SAMPLE_FORMAT);
        expect(sample.rulesVersion).toBe(1);
        expect(sample.corpusHash).toBe(corpusHash(ROOT));
        expect(sample.items).toHaveLength(SAMPLE_SIZE);
    });
    it('reads in the corpus exactly as stored', () => {
        for (const item of sample.items) {
            const [sceneId, , start, end] = item.key.split(':');
            const text = sceneText.get(sceneId)!;
            expect(text.slice(Number(start), Number(end))).toBe(item.matched);
            expect(item.paragraph.slice(item.at, item.end)).toBe(item.matched);
            expect(paragraphAround(text, Number(start), Number(end)).paragraph).toBe(item.paragraph);
        }
    });
    it('is the seeded, rule-stratified draw of its population, every rule given its minimum', () => {
        const drawn = drawSample(sample.population);
        expect(Object.values(drawn).flat().sort()).toEqual(sample.items.map((i) => i.key).sort());
        for (const [rule, keys] of Object.entries(sample.population)) {
            expect(sample.raised[rule]).toBe(keys.length);
            expect(sample.items.filter((i) => i.ruleId === rule).length).toBeGreaterThanOrEqual(Math.min(MIN_PER_RULE, keys.length));
        }
    });
});

describe('usefulness of the current rules over the corpus', () => {
    const current = corpusFindings(books);
    const labelled = labelFindings(
        current.map((f) => ({ key: f.key, ruleId: f.ruleId, matched: f.matched, params: f.params, ...paragraphAround(sceneText.get(f.sceneId)!, f.start, f.end), person: personOf.get(f.bookId) ?? null })),
        overrules,
    );
    const byRule = usefulnessByRule(labelled);

    it(`every rule that raises a finding is at least ${USEFULNESS_BAR * 100} % useful`, () => {
        const under = Object.entries(byRule).filter(([, r]) => r.rate !== null && r.rate < USEFULNESS_BAR);
        expect(under).toEqual([]);
    });
    it('the rules that raise nothing over the corpus are the ones named (not assessed, never 100 %)', () => {
        const rules = new Set(current.map((f) => f.ruleId));
        const silent = ['banned-words', 'cliches', 'dialogue-tag-punctuation', 'filter-words', 'inclusive-language', 'intensifiers', 'overused-words', 'person-slip', 'repeated-openers', 'similar-names', 'spelling-variant', 'tense-slip', 'wordy'].filter((r) => !rules.has(r as never));
        expect(silent).toEqual(NOT_ASSESSED_ON_CORPUS);
        for (const r of NOT_ASSESSED_ON_CORPUS) expect(byRule[r]).toBeUndefined();
    });
    it('the retuned rules each raised fewer findings than before the retune (the sample was drawn before it)', () => {
        const now: Record<string, number> = {};
        for (const f of current) now[f.ruleId] = (now[f.ruleId] ?? 0) + 1;
        for (const r of ['filter-words', 'inclusive-language', 'intensifiers', 'overused-words', 'repeated-openers', 'wordy', 'cliches', 'tense-slip', 'person-slip', 'similar-names']) {
            expect(now[r] ?? 0).toBeLessThan(sample.raised[r]);
        }
    });
});
