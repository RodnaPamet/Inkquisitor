/**
 * HISTORY SELECTION FOR AN OVERSIZED SUBJECT (reasoning roadmap I1). Pure. THE LIVE PLAN of the nightly deep check
 * since the owner's decision of 2026-12-18: `continuity-check.ts` passes it to `planNight` as `selectOversized`, so
 * an oversized subject's call is chosen here rather than cut newest-first (the shadow mode, I3, was removed with it).
 *
 * When a subject holds more facts than one deep call carries, newest-first shows the newest `maxFacts` and never the
 * older fact a new one may contradict. This selector keeps the NEW facts (arrived after `changedSince`), then for
 * each the older facts that could bear on it — WITNESSES — then fills the rest of the call newest-first.
 *
 * An older fact is a witness of a new one when, all of:
 *
 *   • its predicate is RELATED to the new fact's (`PREDICATE_RELATION`, a reviewed table, below);
 *   • the two statements share at least one PROPOSITION word: a content word (`contentTokens`, the engine's) that
 *     is not background for this subject — a word in more than `BACKGROUND_SHARE` of the subject's facts (its own
 *     name, chiefly) says nothing about which facts belong together (in a subject of a handful of facts every
 *     shared word is background by this rule: the selector is for subjects past one call, where it is not);
 *   • their story positions are not provably incomparable (two points in different orders, `story-clock.ts`).
 *
 * "Exact" is a claim about the join, not about relevance: the indexed join below returns exactly the pairs an
 * exhaustive enumeration over the same three conditions returns (`enumerateWitnessPairs`, the test's oracle). Whether
 * the relation and the word test pick the RIGHT history is what the benchmark measures, and a paraphrased pair (no
 * shared word) is out of its reach by construction.
 *
 * Witnesses are ranked by how rare their shared words are within the subject (rarer is stronger), then newest. The
 * output is ordered so a budget halving (`facts.slice(0, half)`) keeps the new facts and their strongest witnesses
 * together: new fact, its witnesses, the next new fact … then filler.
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
/** At most this share of the call goes to the new facts themselves; witnesses and filler take the rest. */
export const NEW_FACT_SHARE = 0.5;
/** At most this many witnesses for one new fact, so one fact cannot take the whole call. */
export const WITNESSES_PER_FACT_MAX = 6;

/**
 * Which predicates can bear on each other (symmetric; every predicate is related to itself). Written for I1 from the
 * deep check's contradiction kinds (VALUE, WHEREABOUTS, KNOWLEDGE, TIMELINE): an EVENT can contradict what a subject
 * knows, can do, owns, where it is or what happened before; a BACKSTORY can contradict a place, an age or knowledge.
 * Widening it is a reviewed change, measured by the selection benchmark.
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

function comparable(a: SelectableFact, b: SelectableFact, clock: StoryClock | undefined): boolean {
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

/** THE ORACLE: every (new, older) pair meeting the three conditions, by exhaustive enumeration. */
export function enumerateWitnessPairs(facts: readonly SelectableFact[], changedSince: number, clock?: StoryClock): WitnessPair[] {
    const words = propositionWords(facts);
    const out: WitnessPair[] = [];
    for (const n of facts) {
        if (n.createdAt <= changedSince) continue;
        for (const o of facts) {
            if (o.id === n.id || o.createdAt > changedSince) continue;
            if (!predicatesRelated(n.predicate, o.predicate) || !comparable(n, o, clock)) continue;
            const shared = [...words.get(n.id)!].filter((w) => words.get(o.id)!.has(w)).sort();
            if (shared.length > 0) out.push({ newId: n.id, oldId: o.id, words: shared });
        }
    }
    return out.sort((a, b) => cmpId(a.newId, b.newId) || cmpId(a.oldId, b.oldId));
}

/** THE JOIN: the same pairs through an index (predicate → word → older facts), one probe per (related predicate, word). */
export function joinWitnessPairs(facts: readonly SelectableFact[], changedSince: number, clock?: StoryClock): WitnessPair[] {
    const words = propositionWords(facts);
    const index = new Map<string, Map<string, SelectableFact[]>>();
    for (const o of facts) {
        if (o.createdAt > changedSince) continue;
        let byWord = index.get(o.predicate);
        if (!byWord) index.set(o.predicate, (byWord = new Map()));
        for (const w of words.get(o.id)!) {
            const list = byWord.get(w);
            if (list) list.push(o);
            else byWord.set(w, [o]);
        }
    }
    const out: WitnessPair[] = [];
    for (const n of facts) {
        if (n.createdAt <= changedSince) continue;
        const hits = new Map<string, { fact: SelectableFact; words: Set<string> }>();
        const related = [n.predicate, ...(PREDICATE_RELATION.get(n.predicate) ?? [])];
        for (const p of new Set(related)) {
            const byWord = index.get(p);
            if (!byWord) continue;
            for (const w of words.get(n.id)!) {
                for (const o of byWord.get(w) ?? []) {
                    if (o.id === n.id || !comparable(n, o, clock)) continue;
                    const h = hits.get(o.id);
                    if (h) h.words.add(w);
                    else hits.set(o.id, { fact: o, words: new Set([w]) });
                }
            }
        }
        for (const [oldId, h] of hits) out.push({ newId: n.id, oldId, words: [...h.words].sort() });
    }
    return out.sort((a, b) => cmpId(a.newId, b.newId) || cmpId(a.oldId, b.oldId));
}

export interface HistorySelection<F extends SelectableFact> {
    /** The call's facts, in keep order (a halving keeps the front). */
    readonly facts: F[];
    /** The witness pairs the selection holds together. */
    readonly pairs: readonly WitnessPair[];
    /** Witness pairs found but not shown (no room). */
    readonly pairsOmitted: number;
    /** Facts of the subject not shown. */
    readonly omitted: number;
    /** Why the selection is what it is: NEW_FACTS_CUT when new facts alone pass their share; NO_WITNESS when none had one. */
    readonly reasons: readonly ('NEW_FACTS_CUT' | 'NO_WITNESS')[];
}

export function selectHistory<F extends SelectableFact>(input: { facts: readonly F[]; maxFacts: number; changedSince: number; clock?: StoryClock }): HistorySelection<F> {
    const { facts, maxFacts } = input;
    if (facts.length <= maxFacts) return { facts: [...facts].sort(newestFirst), pairs: [], pairsOmitted: 0, omitted: 0, reasons: [] };
    const byId = new Map(facts.map((f) => [f.id, f] as const));
    const reasons: Array<'NEW_FACTS_CUT' | 'NO_WITNESS'> = [];
    const fresh = facts.filter((f) => f.createdAt > input.changedSince).sort(newestFirst);
    const newCap = Math.max(1, Math.floor(maxFacts * NEW_FACT_SHARE));
    if (fresh.length > newCap) reasons.push('NEW_FACTS_CUT');
    const kept = fresh.slice(0, newCap);
    const keptIds = new Set(kept.map((f) => f.id));

    // Rarity of a word within the subject: rarer shared words make a stronger witness.
    const words = propositionWords(facts);
    const df = new Map<string, number>();
    for (const ws of words.values()) for (const w of ws) df.set(w, (df.get(w) ?? 0) + 1);
    const strength = (p: WitnessPair) => p.words.reduce((s, w) => s + 1 / (df.get(w) ?? 1), 0);
    const all = joinWitnessPairs(facts, input.changedSince, input.clock).filter((p) => keptIds.has(p.newId));
    if (all.length === 0) reasons.push('NO_WITNESS');
    const perNew = new Map<string, WitnessPair[]>();
    for (const p of all) {
        const list = perNew.get(p.newId);
        if (list) list.push(p);
        else perNew.set(p.newId, [p]);
    }
    for (const list of perNew.values()) list.sort((a, b) => strength(b) - strength(a) || newestFirst(byId.get(a.oldId)!, byId.get(b.oldId)!));

    const out: F[] = [];
    const shown = new Set<string>();
    const pairs: WitnessPair[] = [];
    const push = (f: F) => {
        if (shown.has(f.id) || out.length >= maxFacts) return false;
        shown.add(f.id);
        out.push(f);
        return true;
    };
    // New fact, then its witnesses (strongest first, capped), so a halving keeps them together.
    for (const n of kept) {
        if (!push(n) && !shown.has(n.id)) break;
        for (const p of (perNew.get(n.id) ?? []).slice(0, WITNESSES_PER_FACT_MAX)) {
            if (out.length >= maxFacts) break;
            if (shown.has(p.oldId) || push(byId.get(p.oldId)!)) pairs.push(p);
        }
    }
    // Then the newest of the rest.
    for (const f of [...facts].sort(newestFirst)) {
        if (out.length >= maxFacts) break;
        push(f);
    }
    return { facts: out, pairs, pairsOmitted: all.length - pairs.length, omitted: facts.length - out.length, reasons };
}
