/**
 * WHAT A READER IS TOLD ABOUT A PAIR OF FACTS (reasoning roadmap I4.1, KC2): when in the story each holds, whether
 * their times let anybody say they clash, and why the deep check read the two side by side. Pure, and computed from the
 * two facts AS THEY STAND NOW each time the page is read: the shared words are author text, so they are never stored
 * (the explanation's rows hold ids and codes only) and never logged.
 */
import { contentTokens } from '@/lib/interview/text';
import { storyClock, textTimesOverlap, NO_ORDER, type ClockFact, type OrderedElement, type StoryClock } from './story-clock';
import { CLOCK_ELEMENTS_MAX } from './vocabulary';

/** Where a fact stands in a story order: the beat or event it hangs on, and that one's place in its own order. */
export interface StoryPlace {
    elementId: string;
    elementName: string;
    order: 'PLOT_BEAT' | 'TIMELINE_EVENT';
    position: number;
}

/** When a fact holds, as the check read it: the time it states, and its place in a story order (null: neither known). */
export interface FactMoment {
    storyTimeFrom: string | null;
    storyTimeTo: string | null;
    at: StoryPlace | null;
}

/**
 * Why a pair's times cannot settle whether it clashes: neither fact says when it holds (NO_TIME), one does not
 * (ONE_TIME), or both do and nothing puts them in one order (NOT_COMPARABLE). Null: their times decide it.
 */
export type TimeDoubt = 'NO_TIME' | 'ONE_TIME' | 'NOT_COMPARABLE';

/** Why the deep check paired two facts: what each says about its subject, and the words both statements use. */
export interface PairWhy {
    predicates: [string, string];
    words: string[];
}

/** The most shared words one pair names. */
export const PAIR_WORDS_MAX = 5;

export interface StoryMoments {
    readonly clock: StoryClock;
    momentOf(fact: ClockFact): FactMoment;
}

/** The book's story orders, read once a page. Past `CLOCK_ELEMENTS_MAX` the check itself knows no order, so nor does the page. */
export function storyMoments(rows: ReadonlyArray<Omit<OrderedElement, 'orderRank'> & { readonly orderRank: string | null }>): StoryMoments {
    const known = rows.length <= CLOCK_ELEMENTS_MAX;
    const placed = known ? rows.flatMap((e) => (e.orderRank === null ? [] : [{ ...e, orderRank: e.orderRank }])) : [];
    const clock = known ? storyClock(placed) : NO_ORDER;
    const places = new Map<string, StoryPlace>();
    const seen = new Map<string, number>();
    for (const e of placed) {
        const position = (seen.get(e.kind) ?? 0) + 1;
        seen.set(e.kind, position);
        if (e.kind === 'PLOT_BEAT' || e.kind === 'TIMELINE_EVENT') places.set(e.id, { elementId: e.id, elementName: e.name, order: e.kind, position });
    }
    return {
        clock,
        momentOf: (fact) => {
            const p = clock.positionOf(fact);
            return { storyTimeFrom: fact.storyTimeFrom, storyTimeTo: fact.storyTimeTo, at: p ? (places.get(p.elementId) ?? null) : null };
        },
    };
}

const stated = (f: ClockFact) => [f.storyTimeFrom, f.storyTimeTo].some((t) => t !== null && t.trim() !== '');

export function timeDoubtOf(a: ClockFact, b: ClockFact, clock: StoryClock = NO_ORDER): TimeDoubt | null {
    const [pa, pb] = [clock.positionOf(a), clock.positionOf(b)];
    const [ta, tb] = [pa !== null || stated(a), pb !== null || stated(b)];
    if (!ta && !tb) return 'NO_TIME';
    if (!ta || !tb) return 'ONE_TIME';
    if (pa && pb && pa.kind === pb.kind) return null;
    return stated(a) && stated(b) && textTimesOverlap(a, b) ? null : 'NOT_COMPARABLE';
}

/** What the two statements share, in the first one's own spelling: content words of both, the subject's name left out. */
export function pairWhy(a: { predicate: string; statement: string; subjectName: string }, b: { predicate: string; statement: string }): PairWhy {
    const name = new Set(contentTokens(a.subjectName));
    const other = new Set(contentTokens(b.statement));
    const words = new Map<string, string>();
    for (const word of a.statement.normalize('NFKC').match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? []) {
        for (const token of contentTokens(word)) if (other.has(token) && !name.has(token) && !words.has(token)) words.set(token, word);
    }
    return { predicates: [a.predicate, b.predicate], words: [...words.values()].slice(0, PAIR_WORDS_MAX) };
}
