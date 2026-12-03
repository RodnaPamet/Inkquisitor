/**
 * THE USEFULNESS SAMPLE (Phase 5.H-b, roadmap 5.H item 3, D36): 500 findings drawn from the corpus, STRATIFIED BY RULE
 * and SEEDED, so the same corpus and rules draw the same sample on every machine. Pure; client-safe types (the review
 * page reads the committed sample, never the engine).
 *
 * ALLOCATION. Every rule that fired gets at least `MIN_PER_RULE` items (all of them when it raised fewer), then its
 * share of the rest in proportion to how many findings it raised, then what is left over goes one at a time to the
 * rule with the most findings not yet drawn (ties by rule id). Within a rule the items are a seeded shuffle's first.
 *
 * THE SAMPLE IS FROZEN. It was drawn ONCE, under the rules as they stood before the retune
 * (`PROSE_RULES_VERSION` 1), and committed (`sample.json`): the retune is judged by which of those 500 the rules still
 * raise and how those were labelled, so retuning a rule never redraws the evidence that judged it. Every finding the
 * rules raised then is listed by key (`population`), so a finding the retuned rules raise that was not there before is
 * known as new and labelled on its own (`usefulness.test.ts`).
 *
 * Each item carries the paragraph it is in (cut to `PARAGRAPH_WINDOW` characters around it) and its place there: the
 * rubric labeller and the review page read that, and nothing else. The corpus is public domain; nothing here is author
 * text.
 */
import type { ProseRuleId } from '../vocabulary';

export const SAMPLE_FORMAT = 'inkquisitor-prose-usefulness-sample/1';
export const SAMPLE_SIZE = 500;
export const SAMPLE_SEED = 20_261_203;
/** Items a rule is given at least (all of its findings when it raised fewer). */
export const MIN_PER_RULE = 15;
/** Characters of a finding's paragraph kept around it. */
export const PARAGRAPH_WINDOW = 600;

/** What a sampled finding says, where (public-domain text). */
export interface SampleItem {
    /** `s001`… in sample order. */
    id: string;
    /** `<sceneId>:<ruleId>:<start>:<end>` (the corpus finding's key). */
    key: string;
    bookId: string;
    ruleId: ProseRuleId;
    /** The text the finding covers. */
    matched: string;
    params: Record<string, string | number>;
    /** The finding's paragraph (cut to `PARAGRAPH_WINDOW` around it) and its range within it. */
    paragraph: string;
    at: number;
    end: number;
}

export interface UsefulnessSample {
    format: typeof SAMPLE_FORMAT;
    /** The rules the sample was drawn under. */
    rulesVersion: number;
    seed: number;
    /** SHA-256 of the corpus texts and manifest, in book order (`corpusHash`). */
    corpusHash: string;
    /** Findings each rule raised over the corpus when the sample was drawn. */
    raised: Record<string, number>;
    /** Every finding's key, by rule, when the sample was drawn. */
    population: Record<string, string[]>;
    items: SampleItem[];
}

/** mulberry32: a small seeded generator (deterministic on every platform). */
export function seededRandom(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
}

/** A rule's own seed (so one rule's draw does not move when another's population does). */
function ruleSeed(seed: number, ruleId: string): number {
    let h = seed >>> 0;
    for (let i = 0; i < ruleId.length; i++) h = Math.imul(h ^ ruleId.charCodeAt(i), 0x01000193) >>> 0;
    return h;
}

/** How many items each rule gets (the header's rule). */
export function allocate(counts: Readonly<Record<string, number>>, size = SAMPLE_SIZE, minPerRule = MIN_PER_RULE): Record<string, number> {
    const rules = Object.keys(counts).filter((r) => counts[r] > 0).sort();
    const total = rules.reduce((n, r) => n + counts[r], 0);
    const quota: Record<string, number> = {};
    for (const r of rules) quota[r] = Math.min(counts[r], minPerRule);
    let left = Math.max(0, size - rules.reduce((n, r) => n + quota[r], 0));
    const room = rules.reduce((n, r) => n + (counts[r] - quota[r]), 0);
    if (room > 0 && left > 0) {
        const budget = left;
        for (const r of rules) {
            const extra = Math.min(counts[r] - quota[r], Math.floor((budget * (counts[r] - quota[r])) / room));
            quota[r] += extra;
            left -= extra;
        }
    }
    while (left > 0 && total > 0) {
        const r = [...rules].sort((a, b) => counts[b] - quota[b] - (counts[a] - quota[a]) || (a < b ? -1 : 1))[0];
        if (!r || counts[r] - quota[r] <= 0) break;
        quota[r]++;
        left--;
    }
    return quota;
}

/** The `take` keys of `keys` a seeded shuffle puts first, in their original order. */
export function seededPick(keys: readonly string[], take: number, seed: number): string[] {
    const order = keys.map((k, i) => ({ k, i, r: 0 }));
    const rnd = seededRandom(seed);
    for (const o of order) o.r = rnd();
    const chosen = new Set(order.sort((a, b) => a.r - b.r || a.i - b.i).slice(0, take).map((o) => o.k));
    return keys.filter((k) => chosen.has(k));
}

/** The keys to sample, by rule (stratified, seeded), from every finding's key by rule. */
export function drawSample(population: Readonly<Record<string, readonly string[]>>, size = SAMPLE_SIZE, seed = SAMPLE_SEED): Record<string, string[]> {
    const counts = Object.fromEntries(Object.entries(population).map(([r, keys]) => [r, keys.length]));
    const quota = allocate(counts, size);
    const out: Record<string, string[]> = {};
    for (const r of Object.keys(quota).sort()) out[r] = seededPick(population[r], quota[r], ruleSeed(seed, r));
    return out;
}

/** A finding's paragraph cut to `PARAGRAPH_WINDOW` characters around it, and its range in that cut. */
export function paragraphAround(text: string, start: number, end: number, window = PARAGRAPH_WINDOW): { paragraph: string; at: number; end: number } {
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    const lineEndAt = text.indexOf('\n', end);
    const lineEnd = lineEndAt === -1 ? text.length : lineEndAt;
    const room = Math.max(0, window - (end - start));
    const from = Math.max(lineStart, start - Math.floor(room / 2));
    const to = Math.min(lineEnd, end + Math.ceil(room / 2));
    return { paragraph: text.slice(from, to), at: start - from, end: end - from };
}
