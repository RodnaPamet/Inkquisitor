/**
 * The fresh holdout and the supplementary cases (reasoning roadmap, 2026-12-24): both sets are frozen by digest, the fresh
 * one shares no text with the first set, and its shape is what its header says. The arms' figures over them are pinned
 * further down, as read once after the digest was committed. Counted, never timed; no model.
 */
import { contentTokens } from '@/lib/interview/text';
import { allSelectionCases, type PositiveKind } from '@/lib/continuity/evals/selection/cases';
import { FRESH_ENTRY_SIZES, FRESH_NEW_COUNTS, FRESH_PAIRS, freshCases, freshCasesDigest } from '@/lib/continuity/evals/selection/fresh-cases';
import { supplementaryCases, supplementaryCasesDigest } from '@/lib/continuity/evals/selection/supplementary-cases';

/**
 * FRESH was committed before any arm was run on it. SUPPLEMENTARY holds scenarios, not a holdout: the arms were run on it
 * while it was written. A change to either is a new set, and its figures below then say nothing.
 */
const FRESH_DIGEST = 'c82ffbf7ee373a86c9ca258b09fb910292355d124bf10286900980dcb0cf4e1b';
const SUPPLEMENTARY_DIGEST = 'fe1bee9a16ace417b7ee101f663f1a78b83b8f1a8a129c6d47ed08248cc2bd13';

const fresh = freshCases();
const supplementary = supplementaryCases();

/** Words of grammar and quantity: sharing one says nothing about two sentences having a subject in common. */
const GRAMMAR = ['about', 'any', 'back', 'both', 'cannot', 'every', 'never', 'off', 'one', 'through', 'unable', 'without'];

describe('the fresh holdout', () => {
    it('is frozen: the generator reproduces the digest committed before any arm was run', () => {
        expect(freshCasesDigest(fresh)).toBe(FRESH_DIGEST);
    });

    it('shares no content word with the first set, in any statement', () => {
        const words = (cases: typeof fresh) => new Set(cases.flatMap((c) => c.facts.flatMap((f) => contentTokens(f.statement))));
        const first = words(allSelectionCases());
        expect([...words(fresh)].filter((w) => first.has(w)).sort()).toEqual(GRAMMAR);
    });

    it('holds sixty different pairs, ten a kind, and says how many of them share a word at all', () => {
        const texts = Object.values(FRESH_PAIRS).flat().map((p) => `${p.old[1]} / ${p.now[1]}`);
        expect(new Set(texts).size).toBe(60);
        const sharing = Object.fromEntries((Object.keys(FRESH_PAIRS) as PositiveKind[]).map((k) => [k, FRESH_PAIRS[k].filter((p) => contentTokens(p.now[1]).some((w) => contentTokens(p.old[1]).includes(w))).length]));
        // The ceiling of every arm that reads words: 42 of 60.
        expect(sharing).toEqual({ SECRET: 10, LOCATION: 10, POSSESSION: 10, ABILITY: 5, TRAIT: 7, PARAPHRASE: 0 });
    });

    it('has targets of 130 to 1,500 facts with 1 to 60 new ones, and the pair’s new fact is not always the newest', () => {
        const target = (c: (typeof fresh)[number]) => c.facts.filter((f) => f.subjectId === c.target);
        const news = fresh.map((c) => target(c).filter((f) => f.arrivedAt > c.coveredThrough).length);
        expect([...new Set(news)].sort((a, b) => a - b)).toEqual([...FRESH_NEW_COUNTS]);
        expect([...new Set(fresh.map((c, i) => target(c).length - news[i]))].sort((a, b) => a - b)).toEqual([...FRESH_ENTRY_SIZES]);
        const paired = fresh.filter((c) => c.expect.length === 1 && target(c).filter((f) => f.arrivedAt > c.coveredThrough).length > 1);
        const newest = paired.filter((c) => target(c).every((f) => f.arrivedAt <= c.facts.find((x) => x.id === c.expect[0].b)!.arrivedAt));
        expect(newest.length).toBeLessThan(paired.length / 4);
        // Inside the read, so no figure here is the read's.
        expect(Math.max(...fresh.map((c) => c.facts.length))).toBeLessThan(4_000);
    });

    it('puts the old fact outside newest-first’s call in a POSITIVE case and inside it in an IN_WINDOW one', () => {
        for (const c of fresh.filter((x) => x.family !== 'CLEAN')) {
            const window = new Set(c.facts.filter((f) => f.subjectId === c.target).sort((a, b) => b.arrivedAt - a.arrivedAt).slice(0, 100).map((f) => f.id));
            expect([c.id, window.has(c.expect[0].b), window.has(c.expect[0].a)]).toEqual([c.id, true, c.family === 'IN_WINDOW']);
        }
    });

    it('orders every POSSESSION pair: the thing is used after it was given up', () => {
        const pairs = fresh.filter((c) => c.kind === 'POSSESSION');
        expect(pairs).toHaveLength(10);
        for (const c of pairs) {
            const [a, b] = [c.expect[0].a, c.expect[0].b].map((id) => c.facts.find((f) => f.id === id)!.at!);
            expect([a.order, b.order]).toEqual(['plot beats', 'plot beats']);
            expect(a.position).toBeLessThan(b.position);
        }
    });
});

describe('the supplementary cases', () => {
    it('are frozen, apart from the first set', () => {
        expect(supplementaryCasesDigest(supplementary)).toBe(SUPPLEMENTARY_DIGEST);
    });

    it('rename a character between the two facts, negate the same sentence, and explain nine pairs that only look contradictory', () => {
        const text = (c: (typeof supplementary)[number], id: string) => c.facts.find((f) => f.id === id)!.statement;
        const renamed = supplementary.filter((c) => c.kind === 'RENAMED');
        expect(renamed).toHaveLength(6);
        for (const c of renamed) expect(text(c, c.expect[0].a).split(' ')[0]).not.toBe(text(c, c.expect[0].b).split(' ')[0]);
        const negated = supplementary.filter((c) => c.kind === 'NEGATED');
        expect(negated).toHaveLength(6);
        const explained = supplementary.filter((c) => c.family === 'EXPLAINED');
        expect(explained.map((c) => c.kind)).toEqual([...Array(3).fill('AUTHOR_RESOLUTION'), ...Array(3).fill('FLASHBACK'), ...Array(3).fill('EARLIER_SOURCE')]);
        for (const c of explained) expect([c.expect, c.explained!.length]).toEqual([[], 1]);
    });
});
