/**
 * The library gate's port test (reasoning roadmap; docs/reasoning/DECISION.md): inflect-compliance's `reach`, copied
 * unchanged, states Inkquisitor's witness join. Measured against `joinWitnessPairs` (itself held to the exhaustive
 * enumeration) on the 200 seeded books and on every oversized subject of the first set of the selection benchmark (186 cases):
 *
 *   - the (new, older) pair set is identical, and reach's `support` is the number of shared words;
 *   - a cut read is reported (`truncated`) and never adds a pair (no false-complete answer);
 *   - the CONTRACT GAP: reach keeps one witness per node, so a pair's word list survives only as its first word and
 *     its count. `selectHistory` ranks by each word's rarity, so reach cannot feed it as it stands.
 *
 * Counted, never timed.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { joinWitnessPairs, type SelectableFact } from '@/lib/continuity/history-select';
import { reachWitnessPairs } from '@/lib/continuity/reach-witness';
import { storyClock } from '@/lib/continuity/story-clock';
import { CONTINUITY_FACTS_PER_CALL_MAX } from '@/lib/continuity/vocabulary';
import { allSelectionCases } from '@/lib/continuity/evals/selection/cases';

function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// The same seeded books as history-select.test.ts.
const PREDICATES = ['EVENT', 'KNOWLEDGE', 'LOCATION', 'TRAIT', 'POSSESSION', 'ABILITY', 'BACKSTORY', 'AGE', 'WANT'];
const WORDS = ['vault', 'code', 'river', 'lantern', 'mill', 'oath', 'horse', 'sword', 'harbour', 'letter', 'Mira', 'Mira', 'Mira'];

function randomBook(seed: number, n: number): SelectableFact[] {
    const r = mulberry32(seed);
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
    return Array.from({ length: n }, (_, i) => ({
        id: `f${String(i).padStart(3, '0')}`,
        predicate: pick(PREDICATES),
        statement: `${pick(WORDS)} ${pick(WORDS)} ${pick(WORDS)}`,
        createdAt: i,
        storyTimeFrom: null,
        storyTimeTo: null,
    }));
}

interface Comparison {
    pairs: number;
    wordsInJoin: number;
    wordsInWitness: number;
    pairsOfSeveralWords: number;
    newFacts: number;
    reads: number;
}

/** Compare reach's pairs with the join's on one population; fail on any difference. */
async function compare(facts: readonly SelectableFact[], since: number, clock?: ReturnType<typeof storyClock>): Promise<Comparison> {
    const joined = joinWitnessPairs(facts, since, clock);
    const reached = await reachWitnessPairs(facts, since, { clock });
    expect(reached.truncated).toBe(false);
    expect(reached.pairs.map((p) => `${p.newId}>${p.oldId}`)).toEqual(joined.map((p) => `${p.newId}>${p.oldId}`));
    reached.pairs.forEach((p, i) => {
        expect(p.support).toBe(joined[i].words.length);
        // Deterministic witness: the first key in edge id order, i.e. the alphabetically first shared word.
        expect(p.witnessWord).toBe(joined[i].words[0]);
    });
    const newFacts = facts.filter((f) => f.createdAt > since).length;
    // At most two reads (keys, older) per new fact: one reach call each.
    expect(reached.reads).toBeLessThanOrEqual(2 * newFacts);
    return {
        pairs: joined.length,
        wordsInJoin: joined.reduce((n, p) => n + p.words.length, 0),
        wordsInWitness: reached.pairs.length,
        pairsOfSeveralWords: joined.filter((p) => p.words.length > 1).length,
        newFacts,
        reads: reached.reads,
    };
}

describe('the witness join stated as reach (the port test)', () => {
    it('the copy of reach is byte-identical to inflect-compliance a3772a3 below its provenance header', () => {
        const text = fs.readFileSync(path.resolve(__dirname, '../../../src/lib/reasoning/reach.ts'), 'utf8');
        const body = text.split('\n').slice(5).join('\n');
        expect(createHash('sha256').update(body).digest('hex')).toBe('aafea270256d5ffcf07d6f5e341f3265c3a3bd560a378853147fedeb50f8725e');
    });

    it('returns the join’s pairs and support on the 200 seeded books', async () => {
        let pairs = 0;
        for (let seed = 1; seed <= 200; seed++) {
            const book = randomBook(seed, 3 + (seed % 37));
            pairs += (await compare(book, Math.floor(book.length * 0.7))).pairs;
        }
        expect(pairs).toBeGreaterThan(200);
    });

    it('excludes incomparable story positions exactly as the join does', async () => {
        const clock = storyClock([
            { id: 'beat', kind: 'PLOT_BEAT', name: 'The Fall', orderRank: 'a0' },
            { id: 'event', kind: 'TIMELINE_EVENT', name: 'The Flood', orderRank: 'a0' },
        ]);
        const facts: SelectableFact[] = [
            ...Array.from({ length: 10 }, (_, i): SelectableFact => ({ id: `w${i}`, predicate: 'WANT', statement: `Mira wants rest ${i}`, createdAt: 2, storyTimeFrom: null, storyTimeTo: null })),
            { id: 'old', predicate: 'KNOWLEDGE', statement: 'Mira does not know the vault code', createdAt: 1, storyTimeFrom: 'The Fall', storyTimeTo: null },
            { id: 'new', predicate: 'EVENT', statement: 'Mira used the vault code', createdAt: 9, storyTimeFrom: 'The Flood', storyTimeTo: null },
        ];
        // Without the clock the pair exists (and reach finds it, support 2); with it, neither returns it.
        expect((await compare(facts, 5)).pairs).toBe(1);
        expect((await compare(facts, 5, clock)).pairs).toBe(0);
    });

    it('returns the join’s pairs and support on every oversized subject of the 186 benchmark cases, to the published totals', async () => {
        const totals = { subjects: 0, facts: 0, pairs: 0, wordsInJoin: 0, wordsInWitness: 0, pairsOfSeveralWords: 0, newFacts: 0, reads: 0 };
        for (const c of allSelectionCases()) {
            const bySubject = new Map<string, SelectableFact[]>();
            for (const f of c.facts) {
                const list = bySubject.get(f.subjectId) ?? [];
                list.push({ id: f.id, predicate: f.predicate, statement: f.statement, createdAt: f.arrivedAt, storyTimeFrom: f.storyTimeFrom, storyTimeTo: f.storyTimeTo });
                bySubject.set(f.subjectId, list);
            }
            for (const facts of bySubject.values()) {
                if (facts.length <= CONTINUITY_FACTS_PER_CALL_MAX) continue;
                const r = await compare(facts, c.coveredThrough);
                totals.subjects++;
                totals.facts += facts.length;
                totals.pairsOfSeveralWords += r.pairsOfSeveralWords;
                totals.pairs += r.pairs;
                totals.wordsInJoin += r.wordsInJoin;
                totals.wordsInWitness += r.wordsInWitness;
                totals.newFacts += r.newFacts;
                totals.reads += r.reads;
            }
        }
        // The figures docs/reasoning/DECISION.md publishes: a change here is a change there. THE GAP: reach keeps one word a
        // pair, the join every shared word.
        expect(allSelectionCases()).toHaveLength(186);
        expect(totals).toEqual({ subjects: 202, facts: 38_558, pairs: 657, wordsInJoin: 781, wordsInWitness: 657, pairsOfSeveralWords: 111, newFacts: 182, reads: 364 });
    });

    it('a cut read says so and never adds a pair (a lower bound, never a false-complete answer)', async () => {
        let cuts = 0;
        for (let seed = 1; seed <= 200; seed++) {
            const book = randomBook(seed, 3 + (seed % 37));
            const since = Math.floor(book.length * 0.7);
            const full = new Set(joinWitnessPairs(book, since).map((p) => `${p.newId}>${p.oldId}`));
            const cut = await reachWitnessPairs(book, since, { cap: 3 });
            const got = cut.pairs.map((p) => `${p.newId}>${p.oldId}`);
            for (const k of got) expect(full.has(k)).toBe(true);
            if (got.length < full.size) expect(cut.truncated).toBe(true);
            if (cut.truncated) cuts++;
        }
        // The cap binds somewhere, or the property was never exercised.
        expect(cuts).toBeGreaterThan(0);
    });
});
