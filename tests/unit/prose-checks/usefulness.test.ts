/**
 * Prose-check usefulness over public-domain novels (Phase 5.H-b, roadmap 5.H item 3, D36; the HELD-OUT pin since the
 * 5.H-b review).
 *
 *   - the CORPUS is what docs/prose-check-corpus.md says: eight books across genres, about 20,000 words each, nothing of
 *     Project Gutenberg's header, footer or name kept, under 2 MB;
 *   - the SAMPLE is the frozen 500 findings drawn from it under the rules before the retune: it was drawn from THIS
 *     corpus (its hash), every item reads in the corpus exactly as stored, the seeded, rule-stratified draw reproduces
 *     it, and every rule that fired had at least its minimum;
 *   - THE PIN IS ON THE HELD-OUT TEXT (tests/fixtures/prose-corpus/held-out/): the next ~12,000 words of each book,
 *     which neither the retune nor the rubric saw, every finding the CURRENT rules raise there labelled by hand by a
 *     reviewer independent of the retune, by the rubric's definition — never by the rubric's code, whose criteria
 *     were written beside the retune and largely restate it (so the main corpus's "after" figures are high by
 *     construction and pin nothing). Every rule held to the bar is at least `USEFULNESS_BAR` (70 %) useful there; the
 *     rules under it are exactly the OPT-IN rules (off until the author turns them on); the slip rules, whose true
 *     findings published prose cannot hold, are held to their false notes there and to their unit positives; and the
 *     rules that raise nothing there are named and still raise on a positive (rule 6: not assessed, never 100 %).
 *
 * No network and no model: the model judge runs in the Evals workflow only (`npm run packs:evaluate -- --prose-judge`).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CORPUS_BOOKS } from '@/lib/prose-checks/usefulness/books';
import { corpusFindings } from '@/lib/prose-checks/usefulness/corpus';
import { corpusHash, loadCorpusBooks, loadHeldOutBooks, readCorpus, CORPUS_DIR } from '@/lib/prose-checks/usefulness/load';
import { usefulnessByRule, USEFULNESS_BAR, type Overrule } from '@/lib/prose-checks/usefulness/report';
import { rubricLabel, type UsefulnessLabel } from '@/lib/prose-checks/usefulness/rubric';
import { OPT_IN_RULE_IDS, PROSE_RULE_IDS, type ProseRuleId } from '@/lib/prose-checks/vocabulary';
import { check, hits } from '../../helpers/prose-checks';
import { drawSample, MIN_PER_RULE, paragraphAround, SAMPLE_FORMAT, SAMPLE_SIZE, type UsefulnessSample } from '@/lib/prose-checks/usefulness/sample';

const ROOT = path.join(__dirname, '../../..');
const sample = JSON.parse(readFileSync(path.join(ROOT, 'src/lib/prose-checks/usefulness/sample.json'), 'utf8')) as UsefulnessSample;
const overrules = (JSON.parse(readFileSync(path.join(ROOT, 'tests/fixtures/prose-corpus/overrules.json'), 'utf8')) as { overrules: Overrule[] }).overrules;
const books = loadCorpusBooks(ROOT);
const sceneText = new Map(books.flatMap((b) => b.scenes.map((s) => [s.id, s.text] as const)));
const personOf = new Map(books.map((b) => [b.entry.id, b.sheet.person] as const));

/** The rules that raise nothing over the main corpus after the retune (each still held to its own near-miss tests). */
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
    it('keeps nothing of Project Gutenberg’s header, footer, licence or name, in either excerpt', () => {
        const heldOut = manifest.books.map((b) => readFileSync(path.join(ROOT, CORPUS_DIR, 'held-out', `${b.id}.txt`), 'utf8'));
        for (const t of [...Object.values(texts), ...heldOut]) expect(t).not.toMatch(/gutenberg|\*\*\* ?(start|end) of|end of (the )?project/i);
        expect([...Object.values(texts), ...heldOut].reduce((n, t) => n + Buffer.byteLength(t), 0)).toBeLessThan(2 * 1024 * 1024);
    });
    it('holds out text the main excerpt does not contain: no held-out paragraph is in the main one', () => {
        for (const b of manifest.books) {
            const main = new Set(texts[b.id].split(/\n\s*\n/).map((p) => p.trim()));
            const held = readFileSync(path.join(ROOT, CORPUS_DIR, 'held-out', `${b.id}.txt`), 'utf8').split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p.length > 40);
            expect(held.length).toBeGreaterThan(50);
            expect(held.filter((p) => main.has(p))).toEqual([]);
        }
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

describe('the main corpus, read for the record (circular: the rubric restates the retune)', () => {
    const current = corpusFindings(books);
    it('the rules that raise nothing over the main corpus are the ones named', () => {
        const rules = new Set(current.map((f) => f.ruleId));
        expect(PROSE_RULE_IDS.filter((r) => r !== 'repeated-words' && r !== 'dialogue-tag-punctuation' && !rules.has(r)).sort()).toEqual(NOT_ASSESSED_ON_CORPUS);
    });
    it('the retuned rules each raised fewer findings than before the retune (the sample was drawn before it)', () => {
        const now: Record<string, number> = {};
        for (const f of current) now[f.ruleId] = (now[f.ruleId] ?? 0) + 1;
        for (const r of ['filter-words', 'inclusive-language', 'intensifiers', 'overused-words', 'repeated-openers', 'wordy', 'cliches', 'tense-slip', 'person-slip', 'similar-names']) {
            expect(now[r] ?? 0).toBeLessThan(sample.raised[r]);
        }
    });
    it('the owner’s committed overrules each name a finding of the sample', () => {
        const keys = new Set(sample.items.map((i) => i.key));
        expect(overrules.filter((o) => !keys.has(o.key))).toEqual([]);
    });
});

// ─── The held-out pin ─────────────────────────────────────────────────

interface HeldOutLabel {
    key: string;
    label: UsefulnessLabel;
    why?: string;
}
const heldOutFile = JSON.parse(readFileSync(path.join(ROOT, CORPUS_DIR, 'held-out', 'labels.json'), 'utf8')) as { labels: HeldOutLabel[] };
const heldOutBooks = loadHeldOutBooks(ROOT);
const heldOutText = new Map(heldOutBooks.flatMap((b) => b.scenes.map((s) => [s.id, s.text] as const)));

/**
 * The SLIP rules: each catches an author's slip (a tense or a person the sheet does not keep, a doubled word). Edited,
 * published prose holds none, so on it every note they raise is a false one and a usefulness rate is no measure:
 * they are held instead to the false notes they raise over the held-out text (the ceilings below, each the count
 * read in the 5.H-b review, every one labelled), and to a positive each must still raise. Whether a slip rule with
 * false notes on published prose should stay on is the owner's decision (the 5.H-b note, "Open owner decisions").
 */
const SLIP_RULE_FALSE_NOTES: Readonly<Partial<Record<ProseRuleId, number>>> = {
    // Four first-person pronouns in a poem quoted at Alice's trial (verse set as a paragraph, no marks).
    'person-slip': 4,
    'tense-slip': 0,
    'repeated-words': 0,
};

describe('usefulness over the HELD-OUT text, labelled independently of the retune', () => {
    const current = corpusFindings(heldOutBooks);
    const labels = new Map(heldOutFile.labels.map((l) => [l.key, l] as const));
    const byRule = usefulnessByRule(
        current.filter((f) => labels.has(f.key)).map((f) => ({ key: f.key, ruleId: f.ruleId, label: labels.get(f.key)!.label, source: 'OWNER' as const, criterion: 'HELD_OUT' })),
    );

    it('every finding the current rules raise there has a label, and every label names one they raise', () => {
        const raised = new Set(current.map((f) => f.key));
        // A finding newly raised (a rule changed): read it in its paragraph and label it in held-out/labels.json.
        expect(current.filter((f) => !labels.has(f.key)).map((f) => f.key)).toEqual([]);
        // A label whose finding is no longer raised: remove it (the rule changed; its new findings are labelled anew).
        expect(heldOutFile.labels.filter((l) => !raised.has(l.key)).map((l) => l.key)).toEqual([]);
        // A note judged not useful says why.
        expect(heldOutFile.labels.filter((l) => l.label === 'NOT_USEFUL' && !(l.why && l.why.length > 5)).map((l) => l.key)).toEqual([]);
    });

    it(`every rule held to the bar is at least ${USEFULNESS_BAR * 100} % useful there; the ones under it are exactly the opt-in rules`, () => {
        const held = Object.entries(byRule).filter(([r]) => SLIP_RULE_FALSE_NOTES[r as ProseRuleId] === undefined);
        const under = held.filter(([, u]) => u.rate !== null && u.rate < USEFULNESS_BAR).map(([r]) => r).sort();
        // An opt-in rule (vocabulary.ts) is off until the author turns it on: the rules the evidence put under the bar.
        // A rule that falls under it is made opt-in or retuned; an opt-in rule that rises over it may be turned back on.
        expect(under).toEqual([...OPT_IN_RULE_IDS].sort());
    });

    it('the slip rules raise no more false notes there than recorded, and each is labelled not useful', () => {
        for (const [rule, ceiling] of Object.entries(SLIP_RULE_FALSE_NOTES)) {
            const raised = current.filter((f) => f.ruleId === rule);
            expect({ rule, raised: raised.length }).toEqual({ rule, raised: ceiling });
            expect(raised.filter((f) => labels.get(f.key)?.label !== 'NOT_USEFUL').map((f) => f.key)).toEqual([]);
        }
    });

    it('the rules that raise nothing there are named (not assessed, never 100 %), and each still raises on a positive', () => {
        const fired = new Set(current.map((f) => f.ruleId));
        const silent = PROSE_RULE_IDS.filter((r) => !fired.has(r));
        expect(silent).toEqual(['similar-names', 'tense-slip', 'dialogue-tag-punctuation', 'repeated-words']);
        for (const r of silent) expect(byRule[r]).toBeUndefined();
        // Their recall is unmeasured on real prose: a seeded positive is what holds each.
        const cast = [{ id: 'a', name: 'Mara' }, { id: 'b', name: 'Maya' }];
        expect(hits(check('Mara crossed the yard. Maya waited.', { characters: cast }), 'similar-names').length).toBeGreaterThan(0);
        expect(hits(check('<p>She walked to the door. She opens it.</p>', { sheet: { check_tense: 'past', check_person: 'third_limited' } }), 'tense-slip')).toEqual(['opens']);
        expect(hits(check('<p>“Yes”, she said.</p>', { sheet: { quote_marks: 'double', tag_punctuation: 'inside' } }), 'dialogue-tag-punctuation')).toEqual(['”,']);
        expect(hits(check('The the ferry waited.'), 'repeated-words').length).toBeGreaterThan(0);
        expect(hits(check('<p>She walked to the door. I opened it.</p>', { sheet: { check_person: 'third_limited' } }), 'person-slip')).toEqual(['I']);
    });

    it('the rubric in code is not the held-out evidence: where it disagrees with the independent labels is counted, not hidden', () => {
        // The rubric's criteria were written beside the retune; on the held-out text it calls every filter-word,
        // wordy-phrase and cliché note it sees useful far more often than an independent reading does.
        let disagree = 0;
        for (const f of current) {
            const p = paragraphAround(heldOutText.get(f.sceneId)!, f.start, f.end);
            const r = rubricLabel({ ruleId: f.ruleId, matched: f.matched, params: f.params, ...p, person: personOf.get(f.bookId) ?? null });
            if (r.label !== labels.get(f.key)?.label) disagree++;
        }
        expect(disagree).toBeGreaterThan(0);
        expect(byRule['filter-words']?.rate ?? 1).toBeLessThan(USEFULNESS_BAR);
    });
});
