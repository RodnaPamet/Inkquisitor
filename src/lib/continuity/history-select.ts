/**
 * HISTORY SELECTION FOR AN OVERSIZED SUBJECT (reasoning roadmap I1). Pure. THE LIVE PLAN of the nightly deep check
 * since the owner's decision of 2026-12-18: `continuity-check.ts` passes it to `planNight` as `selectOversized`, so
 * the call of a subject that does not go whole — more facts than one call holds, or halved by the per-call budget — is
 * chosen here rather than cut newest-first (the shadow mode, I3, was removed with it).
 *
 * When a subject holds more facts than one deep call carries, newest-first shows the newest `maxFacts` and never the
 * older fact a new one may contradict. This selector gives the call's places in this order:
 *
 *   1. THE NEW FACTS: those that arrived inside the pass (`changedSince` < arrival <= `changedThrough`), at most
 *      `NEW_FACT_SHARE` of a full call (and never the last `WITNESS_RESERVE` of a halved one). Past that, the ones with a
 *      witness go first, then the newest.
 *   2. THEIR WITNESSES, in the places left: round-robin over the new facts, each one's strongest witness before any
 *      one's second, at most `WITNESSES_PER_FACT_MAX` places for one new fact. A witness never takes a new fact's place.
 *   3. THE REST: the pass's other new facts, then older history, then what arrived after the pass's target (the next
 *      pass covers it). The older history is ordered BY MEANING when `similarity` is given (built 1 January 2027,
 *      the owner's rule being met: docs/reasoning/ROADMAP.md, "Search by meaning in the nightly check"): the facts
 *      closest to any of the pass's new ones first, ties to the newest, then the id. ALL OR NOTHING: with no scores, or
 *      one older fact without one, it is the newest first, for a fact nobody scored would sort last and look irrelevant
 *      for having been missed. And never at the cost of a fact: `selectHistoryWithin`.
 *
 * An older fact is a WITNESS of a new one when, all of:
 *
 *   • it arrived before it — an earlier pass's fact, or an earlier one of this pass (two facts of one import can
 *     contradict each other, and a first pass has nothing but new facts);
 *   • its predicate is RELATED to the new fact's (`PREDICATE_RELATION`, a named table, below);
 *   • the two statements share at least one PROPOSITION word: a content word (`contentTokens`, the engine's) that
 *     is not background for this subject — a word in more than `BACKGROUND_SHARE` of the subject's facts (its own
 *     name, chiefly) says nothing about which facts belong together (in a subject of a handful of facts every
 *     shared word is background by this rule: the selector is for subjects past one call, where it is not);
 *   • their story positions are not provably incomparable (two points in different orders, `story-clock.ts`);
 *   • the check may compare the two (`comparable`: never two draft facts) and the book holds no proposal for the pair
 *     yet (`exclude`: the answer would be dropped as already proposed).
 *
 * "Exact" is a claim about the join, not about relevance: the indexed join below returns exactly the pairs an
 * exhaustive enumeration over the same conditions returns (`enumerateWitnessPairs`, the test's oracle). Whether
 * the relation and the word test pick the RIGHT history is what the benchmark measures, and a paraphrased pair (no
 * shared word) is out of its reach by construction; only the rest of the call, ordered by meaning, can hold one.
 *
 * Witnesses are ranked by how rare their shared words are within the subject (rarer is stronger), then newest. The
 * call is written new fact, its witnesses, the next new fact …, then the rest. A budget halving SELECTS AGAIN at the
 * smaller size (`planNight`), so it never cuts a new fact in favour of an old one.
 */
import { contentTokens } from '@/lib/interview/text';
import type { FactPredicate } from '@/lib/sources/vocabulary';
import type { ClockFact, StoryClock } from './story-clock';

export interface SelectableFact extends ClockFact {
    readonly id: string;
    readonly predicate: string;
    readonly statement: string;
    /** When it reached the check (newer sorts first; the planner's `createdAt`). */
    readonly createdAt: number;
}

/** A word in more than this share of a subject's facts is background (the subject's name, a recurring place). */
export const BACKGROUND_SHARE = 0.2;
/**
 * At most this share of a FULL call goes to new facts first (50 of 100): past it, half and half is the split that puts
 * the most new facts beside a witness. A halved call keeps the same number of places for them, not half as many, less
 * the reserve below: a halving to 50 loses none of 45 new facts.
 */
export const NEW_FACT_SHARE = 0.5;
/**
 * And at least this share of ANY call is kept from the new facts, for witnesses. A call of nothing but new facts shows no
 * older fact at all, which is worse than the newest-first cut it replaced (`many-new.ts`: 21 of the 90 seeded holdout
 * pairs at 60 new facts and a halved call, where newest-first shows 30 and this shows 67).
 */
export const WITNESS_RESERVE = 0.1;
/** At most this many places for one new fact's witnesses, so one fact cannot take the whole call. */
export const WITNESSES_PER_FACT_MAX = 6;

/**
 * Which predicates can bear on each other (symmetric; every predicate is related to itself). Written for I1 from the
 * deep check's contradiction kinds (VALUE, WHEREABOUTS, KNOWLEDGE, TIMELINE): an EVENT can contradict what a subject
 * knows, can do, owns, where it is or what happened before; a BACKSTORY can contradict a place, an age or knowledge.
 * It is one engineer's reading of the predicates, never checked by anyone who edits fiction (docs/reasoning/ROADMAP.md,
 * "The predicate relation"). Widening it is a change measured by the selection benchmark.
 */
const RELATED_PAIRS: ReadonlyArray<readonly [FactPredicate, FactPredicate]> = [
    ['EVENT', 'KNOWLEDGE'],
    ['EVENT', 'ABILITY'],
    ['EVENT', 'POSSESSION'],
    ['EVENT', 'LOCATION'],
    ['EVENT', 'BACKSTORY'],
    ['EVENT', 'RELATIONSHIP'],
    ['EVENT', 'MEMBERSHIP'],
    ['BACKSTORY', 'LOCATION'],
    ['BACKSTORY', 'KNOWLEDGE'],
    ['BACKSTORY', 'AGE'],
    ['BACKSTORY', 'RELATIONSHIP'],
    ['OCCUPATION', 'MEMBERSHIP'],
];

export const PREDICATE_RELATION: ReadonlyMap<string, ReadonlySet<string>> = (() => {
    const m = new Map<string, Set<string>>();
    const add = (a: string, b: string) => {
        if (!m.has(a)) m.set(a, new Set([a]));
        m.get(a)!.add(b);
    };
    for (const [a, b] of RELATED_PAIRS) {
        add(a, b);
        add(b, a);
    }
    return m;
})();

export function predicatesRelated(a: string, b: string): boolean {
    return a === b || (PREDICATE_RELATION.get(a)?.has(b) ?? false);
}

const cmpId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const newestFirst = (a: SelectableFact, b: SelectableFact): number => b.createdAt - a.createdAt || cmpId(a.id, b.id);

/** Each fact's proposition words: content words minus the subject's background words. */
export function propositionWords(facts: readonly SelectableFact[]): Map<string, ReadonlySet<string>> {
    const raw = new Map(facts.map((f) => [f.id, new Set(contentTokens(f.statement))] as const));
    const df = new Map<string, number>();
    for (const words of raw.values()) for (const w of words) df.set(w, (df.get(w) ?? 0) + 1);
    const limit = Math.max(1, Math.floor(facts.length * BACKGROUND_SHARE));
    const out = new Map<string, ReadonlySet<string>>();
    for (const [id, words] of raw) out.set(id, new Set([...words].filter((w) => (df.get(w) ?? 0) <= limit)));
    return out;
}

function positionsComparable(a: SelectableFact, b: SelectableFact, clock: StoryClock | undefined): boolean {
    if (!clock) return true;
    const pa = clock.positionOf(a);
    const pb = clock.positionOf(b);
    return !(pa && pb && pa.kind !== pb.kind);
}

export interface WitnessPair {
    readonly newId: string;
    readonly oldId: string;
    /** The shared proposition words, sorted. */
    readonly words: readonly string[];
}

/** What the pass and the check allow a pair to be, beyond the relation and the shared word. */
export interface WitnessLimits {
    /** The pass's target: a fact that arrived after it is neither new to this pass nor a witness (the next pass covers it). */
    readonly changedThrough?: number;
    /** May the check compare these two facts at all? Absent: any two. */
    readonly comparable?: (a: SelectableFact, b: SelectableFact) => boolean;
}

const inPass = (f: SelectableFact, changedSince: number, limits: WitnessLimits): boolean => f.createdAt > changedSince && f.createdAt <= (limits.changedThrough ?? Number.POSITIVE_INFINITY);

/** May `o` be a witness of the new fact `n`: it arrived before it (never after the pass's target), and the two may be compared. */
function mayWitness(n: SelectableFact, o: SelectableFact, clock: StoryClock | undefined, limits: WitnessLimits): boolean {
    return newestFirst(n, o) < 0 && positionsComparable(n, o, clock) && (limits.comparable?.(n, o) ?? true);
}

/** THE ORACLE: every (new, older) pair meeting the conditions, by exhaustive enumeration. */
export function enumerateWitnessPairs(facts: readonly SelectableFact[], changedSince: number, clock?: StoryClock, limits: WitnessLimits = {}): WitnessPair[] {
    const words = propositionWords(facts);
    const out: WitnessPair[] = [];
    for (const n of facts) {
        if (!inPass(n, changedSince, limits)) continue;
        for (const o of facts) {
            if (!predicatesRelated(n.predicate, o.predicate) || !mayWitness(n, o, clock, limits)) continue;
            const shared = [...words.get(n.id)!].filter((w) => words.get(o.id)!.has(w)).sort();
            if (shared.length > 0) out.push({ newId: n.id, oldId: o.id, words: shared });
        }
    }
    return out.sort((a, b) => cmpId(a.newId, b.newId) || cmpId(a.oldId, b.oldId));
}

/** One subject's index (predicate → word → facts) and its probe: a new fact's witness pairs, one lookup per (related predicate, word). */
function witnessIndex(facts: readonly SelectableFact[], words: ReadonlyMap<string, ReadonlySet<string>>, clock: StoryClock | undefined, limits: WitnessLimits): (n: SelectableFact) => WitnessPair[] {
    const index = new Map<string, Map<string, SelectableFact[]>>();
    for (const o of facts) {
        if (o.createdAt > (limits.changedThrough ?? Number.POSITIVE_INFINITY)) continue;
        let byWord = index.get(o.predicate);
        if (!byWord) index.set(o.predicate, (byWord = new Map()));
        for (const w of words.get(o.id)!) {
            const list = byWord.get(w);
            if (list) list.push(o);
            else byWord.set(w, [o]);
        }
    }
    return (n) => {
        const hits = new Map<string, string[]>();
        for (const p of new Set([n.predicate, ...(PREDICATE_RELATION.get(n.predicate) ?? [])])) {
            const byWord = index.get(p);
            if (!byWord) continue;
            // A fact has one predicate, so each shared word reaches it once.
            for (const w of words.get(n.id)!) {
                for (const o of byWord.get(w) ?? []) {
                    const h = hits.get(o.id);
                    if (h) h.push(w);
                    else if (mayWitness(n, o, clock, limits)) hits.set(o.id, [w]);
                }
            }
        }
        return [...hits].map(([oldId, shared]) => ({ newId: n.id, oldId, words: shared.sort() }));
    };
}

/** THE JOIN: the oracle's pairs through the index. */
export function joinWitnessPairs(facts: readonly SelectableFact[], changedSince: number, clock?: StoryClock, limits: WitnessLimits = {}): WitnessPair[] {
    const probe = witnessIndex(facts, propositionWords(facts), clock, limits);
    return facts
        .filter((f) => inPass(f, changedSince, limits))
        .flatMap(probe)
        .sort((a, b) => cmpId(a.newId, b.newId) || cmpId(a.oldId, b.oldId));
}

export interface HistorySelection<F extends SelectableFact> {
    /** The call's facts, in the order the call shows them. */
    readonly facts: F[];
    /**
     * Every witness pair whose two facts the selection holds, in the order a bounded list keeps them: the pairs it placed,
     * then the others, each round-robin over the new facts (every one's strongest before any one's second).
     */
    readonly pairs: readonly WitnessPair[];
    /** The facts given a place as a new fact's witness (the rest of the call is new facts and filler). */
    readonly witnessIds: ReadonlySet<string>;
    /** Witness pairs found, over every new fact of the pass, whose two facts are not both in the selection. */
    readonly pairsOmitted: number;
    /** Facts of the subject not shown. */
    readonly omitted: number;
    /** Why the selection is what it is: NEW_FACTS_CUT when a fact new to the pass is not in it; NO_WITNESS when it holds new facts and older ones, and no earlier fact was related to a new one (all new, or nothing new: there is nothing to say). */
    readonly reasons: readonly ('NEW_FACTS_CUT' | 'NO_WITNESS')[];
    /**
     * How the older facts that are no new fact's witness were ordered: by meaning; by meaning with no place left for any
     * (NO_ROOM: the call is the typed one); newest first, because a closer choice is over the call's budget where the
     * typed one is not (OVER_BUDGET, `selectHistoryWithin`); or newest first, no scores being given for them all.
     */
    readonly rest: 'BY_MEANING' | 'NO_ROOM' | 'OVER_BUDGET' | 'NEWEST_FIRST';
}

export interface HistorySelectionInput<F extends SelectableFact> extends WitnessLimits {
    readonly facts: readonly F[];
    /** The places this call has (a halved call: fewer than a full one). */
    readonly maxFacts: number;
    /** A full call's places, which the new facts' share is taken of. Default `maxFacts`. */
    readonly fullCall?: number;
    readonly changedSince: number;
    readonly clock?: StoryClock;
    /** Pairs that already have a proposal, as `a|b` keys in both orders: never a witness pair (each fact may still be sent). */
    readonly exclude?: ReadonlySet<string>;
    /** Each older fact's closeness in meaning to the pass's new facts (`similarityScore`). Absent, or short of one older fact: newest first. */
    readonly similarity?: ReadonlyMap<string, number>;
}

/** Every list's first, then every list's second … */
function roundRobin<T>(lists: ReadonlyArray<readonly T[]>): T[] {
    const out: T[] = [];
    for (let i = 0, more = true; more; i++) {
        more = false;
        for (const l of lists) {
            if (i >= l.length) continue;
            out.push(l[i]);
            more = true;
        }
    }
    return out;
}

export function selectHistory<F extends SelectableFact>(input: HistorySelectionInput<F>): HistorySelection<F> {
    const { facts, maxFacts } = input;
    if (facts.length <= maxFacts) return { facts: [...facts].sort(newestFirst), pairs: [], witnessIds: new Set(), pairsOmitted: 0, omitted: 0, reasons: [], rest: 'NEWEST_FIRST' };
    const byId = new Map(facts.map((f) => [f.id, f] as const));
    const newest = [...facts].sort(newestFirst);
    const fresh = newest.filter((f) => inPass(f, input.changedSince, input));
    const freshIds = new Set(fresh.map((f) => f.id));
    const newCap = Math.max(1, Math.min(Math.floor((input.fullCall ?? maxFacts) * NEW_FACT_SHARE), maxFacts - Math.ceil(maxFacts * WITNESS_RESERVE)));

    // Rarity of a word within the subject: rarer shared words make a stronger witness.
    const words = propositionWords(facts);
    const df = new Map<string, number>();
    for (const ws of words.values()) for (const w of ws) df.set(w, (df.get(w) ?? 0) + 1);
    const strength = (p: WitnessPair) => p.words.reduce((s, w) => s + 1 / (df.get(w) ?? 1), 0);
    const probe = witnessIndex(facts, words, input.clock, input);
    const open = (p: WitnessPair) => !input.exclude?.has(`${p.newId}|${p.oldId}`);

    const strongestFirst = (list: readonly WitnessPair[]): WitnessPair[] => {
        const ranked = list.map((p) => ({ p, s: strength(p) }));
        return ranked.sort((a, b) => b.s - a.s || newestFirst(byId.get(a.p.oldId)!, byId.get(b.p.oldId)!)).map((x) => x.p);
    };

    // Every new fact's pairs, probed one fact at a time and kept only for the facts kept: a first pass over a subject of
    // thousands of facts finds far more pairs than one call can use.
    let related = 0;
    let found = 0;
    const perNew = new Map<string, WitnessPair[]>();
    const withWitness: F[] = [];
    const without: F[] = [];
    for (const n of fresh) {
        const all = probe(n);
        const list = all.filter(open);
        related += all.length;
        found += list.length;
        if (list.length === 0) without.push(n);
        else if (withWitness.length < newCap) {
            withWitness.push(n);
            perNew.set(n.id, strongestFirst(list));
        }
    }
    const kept = [...withWitness, ...without].slice(0, newCap).sort(newestFirst);

    // The places left, round-robin: each new fact's strongest witness not placed yet, then each one's second …
    const placed = new Set(kept.map((f) => f.id));
    const witnessesOf = new Map<string, string[]>(kept.map((n) => [n.id, []]));
    const next = new Map<string, number>();
    for (let round = 0; round < WITNESSES_PER_FACT_MAX && placed.size < maxFacts; round++) {
        for (const n of kept) {
            if (placed.size >= maxFacts) break;
            const list = perNew.get(n.id) ?? [];
            let i = next.get(n.id) ?? 0;
            // One already placed (another new fact, or another's witness) costs no place and uses up no turn.
            while (i < list.length && placed.has(list[i].oldId)) i++;
            if (i < list.length) {
                placed.add(list[i].oldId);
                witnessesOf.get(n.id)!.push(list[i].oldId);
                i++;
            }
            next.set(n.id, i);
        }
    }

    const out: F[] = [];
    const shown = new Set<string>();
    const push = (f: F) => {
        if (shown.has(f.id) || out.length >= maxFacts) return;
        shown.add(f.id);
        out.push(f);
    };
    for (const n of kept) {
        push(n);
        for (const id of witnessesOf.get(n.id)!) push(byId.get(id)!);
    }
    // Then the pass's other new facts, the older history, and last what the next pass covers.
    const older = newest.filter((f) => f.createdAt <= input.changedSince);
    const score = input.similarity;
    const byMeaning = score !== undefined && older.length > 0 && older.every((f) => (score.get(f.id) ?? -1) >= 0);
    if (byMeaning) older.sort((a, b) => score.get(b.id)! - score.get(a.id)! || newestFirst(a, b));
    for (const f of [...fresh, ...older, ...newest.filter((f) => f.createdAt > (input.changedThrough ?? Number.POSITIVE_INFINITY))]) push(f);

    const together = out.filter((f) => freshIds.has(f.id)).map((n) => (perNew.get(n.id) ?? strongestFirst(probe(n).filter(open))).filter((p) => shown.has(p.oldId)));
    const wasPlaced = (p: WitnessPair) => witnessesOf.get(p.newId)?.includes(p.oldId) ?? false;
    const pairs = [...roundRobin(together.map((l) => l.filter(wasPlaced))), ...roundRobin(together.map((l) => l.filter((p) => !wasPlaced(p))))];
    const reasons: Array<'NEW_FACTS_CUT' | 'NO_WITNESS'> = [];
    if (fresh.some((f) => !shown.has(f.id))) reasons.push('NEW_FACTS_CUT');
    if (related === 0 && out.some((f) => freshIds.has(f.id)) && out.some((f) => f.createdAt <= input.changedSince)) reasons.push('NO_WITNESS');
    const witnessIds = new Set([...witnessesOf.values()].flat());
    return { facts: out, pairs, witnessIds, pairsOmitted: found - pairs.length, omitted: facts.length - out.length, reasons, rest: !byMeaning ? 'NEWEST_FIRST' : older.some((f) => shown.has(f.id) && !witnessIds.has(f.id)) ? 'BY_MEANING' : 'NO_ROOM' };
}

/**
 * The selection for a call with a BUDGET: `selectHistory`'s, except that an order by meaning never costs the call a fact.
 * The closest facts may be longer sentences than the newest, and so be over the budget at a size where the typed choice
 * is inside it; the planner would then halve the call, and it would hold fewer facts than without the scores, new ones
 * among them. There the typed choice is made instead (`rest` OVER_BUDGET). Where both are over, the planner halves the
 * call as it always did and asks again at the smaller size; so at every size this one stops no later than the typed.
 */
export function selectHistoryWithin<F extends SelectableFact>(input: HistorySelectionInput<F>, fits: (facts: readonly F[]) => boolean, select: typeof selectHistory = selectHistory): HistorySelection<F> {
    const chosen = select(input);
    if (chosen.rest !== 'BY_MEANING' || fits(chosen.facts)) return chosen;
    const typed = select({ ...input, similarity: undefined });
    return fits(typed.facts) ? { ...typed, rest: 'OVER_BUDGET' } : chosen;
}
