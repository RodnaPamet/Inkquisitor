/**
 * HOW TWO PATTERNS STAND TO EACH OTHER (Phase 8.1, ABSTRACT): the relation the evaluation grades a kept pattern by
 * against a seeded one and a decoy (D91), from a homomorphism each way. Outside the engine, as `query.ts` says.
 *
 *   a → b found, b → a found      RECOVERED      a and b hold in the same works: the same pattern
 *   a → b found, b → a none       MORE_GENERAL   a holds wherever b holds, and somewhere b does not
 *   a → b none,  b → a found      MORE_SPECIFIC  b holds wherever a holds, and somewhere a does not
 *   a → b none,  b → a none       UNRELATED
 *   any search UNDECIDED          UNDECIDED      never read as any of the others
 *
 * A homomorphism a → b means b ⊆ a (`homomorphism.ts`). The relation is as good as the search: sound, and incomplete
 * only towards UNRELATED or UNDECIDED.
 *
 * Client-safe: pure functions over plain data.
 */
import { findHomomorphism, type SearchOptions } from './homomorphism';
import type { PatternQuery } from './query';

export type ContainmentOutcome = 'RECOVERED' | 'MORE_GENERAL' | 'MORE_SPECIFIC' | 'UNRELATED' | 'UNDECIDED';

/** The outcome, and the nodes both searches spent (the record replay counts them against its budget). */
export function containmentOf(a: PatternQuery, b: PatternQuery, opts: SearchOptions = {}): { readonly outcome: ContainmentOutcome; readonly nodes: number } {
    const ab = findHomomorphism(a, b, opts);
    const ba = findHomomorphism(b, a, opts);
    const nodes = ab.nodes + ba.nodes;
    if (ab.status === 'UNDECIDED' || ba.status === 'UNDECIDED') return { outcome: 'UNDECIDED', nodes };
    if (ab.status === 'FOUND') return { outcome: ba.status === 'FOUND' ? 'RECOVERED' : 'MORE_GENERAL', nodes };
    return { outcome: ba.status === 'FOUND' ? 'MORE_SPECIFIC' : 'UNRELATED', nodes };
}

/** How `a` stands to `b`: MORE_GENERAL means a holds wherever b holds. */
export function comparePatterns(a: PatternQuery, b: PatternQuery, opts: SearchOptions = {}): ContainmentOutcome {
    return containmentOf(a, b, opts).outcome;
}
