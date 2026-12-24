/**
 * THE WITNESS JOIN THROUGH `reach` (reasoning roadmap, the library gate's port test). Not on any production path.
 *
 * `joinWitnessPairs` (`history-select.ts`) finds, for each new fact, the facts that arrived before it with a related
 * predicate that share a proposition word. This states the same join as inflect-compliance's `reach` contract, copied unchanged to
 * `src/lib/reasoning/reach.ts`, to measure whether one shared operation could serve both codebases:
 *
 *   one `reach` call per new fact, two layers:
 *     keys    new fact → `predicate|word`  for each predicate related to the fact's and each of its proposition words
 *     older   `predicate|word` → older fact  that has that predicate and that word, at a comparable story position
 *
 * An older fact has ONE predicate, so each shared word gives exactly one key into it, and reach's `support` (distinct
 * edges from the last frontier into a node) is the number of shared words. What reach keeps is ONE witness per node:
 * the first key to reach it, so a pair's word list is reduced to its first word and its count. `selectHistory` ranks
 * a pair by the rarity of each of its words, which needs the list: that is the contract gap the port test records.
 *
 * Every read honours reach's contract: edges leaving the frontier only, in id order, at most `limit` of them.
 */
import { reach, type ReachEdge } from '@/lib/reasoning/reach';
import type { StoryClock } from './story-clock';
import { PREDICATE_RELATION, propositionWords, type SelectableFact } from './history-select';

export interface ReachWitnessPair {
    readonly newId: string;
    readonly oldId: string;
    /** Distinct shared proposition words (reach's `support`). */
    readonly support: number;
    /** The one word reach's witness carries (the first key, in edge id order, to reach the older fact). */
    readonly witnessWord: string;
}

export interface ReachWitnessResult {
    readonly pairs: readonly ReachWitnessPair[];
    /** TRUE when any per-fact `reach` call was cut: `pairs` is then a lower bound. */
    readonly truncated: boolean;
    /** Layer reads issued across every call. Counted, never timed. */
    readonly reads: number;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** Did `o` reach the check before `n`? (`history-select.ts`'s newest-first order.) */
const arrivedBefore = (o: SelectableFact, n: SelectableFact): boolean => o.createdAt < n.createdAt || (o.createdAt === n.createdAt && o.id > n.id);
const byEdgeId = (a: ReachEdge, b: ReachEdge): number => cmp(a.id, b.id);

function comparable(a: SelectableFact, b: SelectableFact, clock: StoryClock | undefined): boolean {
    if (!clock) return true;
    const pa = clock.positionOf(a);
    const pb = clock.positionOf(b);
    return !(pa && pb && pa.kind !== pb.kind);
}

/** The edge id of a key node; the key itself is `predicate|word`. */
const keyEdge = (key: string) => `k:${key}`;

/** Large enough never to cut the benchmark's subjects; a caller measuring a cut passes its own. */
export const REACH_WITNESS_DEFAULT_CAP = 1_000_000;

export async function reachWitnessPairs(
    facts: readonly SelectableFact[],
    changedSince: number,
    opts: { clock?: StoryClock; cap?: number } = {},
): Promise<ReachWitnessResult> {
    const cap = opts.cap ?? REACH_WITNESS_DEFAULT_CAP;
    const words = propositionWords(facts);
    const byId = new Map(facts.map((f) => [f.id, f] as const));
    // key → facts carrying it (the same index `joinWitnessPairs` probes).
    const index = new Map<string, SelectableFact[]>();
    for (const o of facts) {
        for (const w of words.get(o.id)!) {
            const key = `${o.predicate}|${w}`;
            const list = index.get(key);
            if (list) list.push(o);
            else index.set(key, [o]);
        }
    }

    const pairs: ReachWitnessPair[] = [];
    let truncated = false;
    let reads = 0;
    const fresh = facts.filter((f) => f.createdAt > changedSince).sort((a, b) => cmp(a.id, b.id));
    for (const n of fresh) {
        const result = await reach(
            [n.id],
            [
                {
                    name: 'keys',
                    read: (frontier, limit) => {
                        const out: ReachEdge[] = [];
                        for (const id of frontier) {
                            const f = byId.get(id);
                            if (!f) continue;
                            const related = new Set([f.predicate, ...(PREDICATE_RELATION.get(f.predicate) ?? [])]);
                            for (const p of related) for (const w of words.get(id)!) out.push({ id: keyEdge(`${p}|${w}`), from: id, to: `${p}|${w}` });
                        }
                        return out.sort(byEdgeId).slice(0, limit);
                    },
                },
                {
                    name: 'older',
                    read: (frontier, limit) => {
                        const out: ReachEdge[] = [];
                        for (const key of frontier) {
                            for (const o of index.get(key) ?? []) {
                                if (!arrivedBefore(o, n) || !comparable(n, o, opts.clock)) continue;
                                out.push({ id: `${key}>${o.id}`, from: key, to: o.id });
                            }
                        }
                        return out.sort(byEdgeId).slice(0, limit);
                    },
                },
            ],
            cap,
        );
        if (result.status !== 'REACHED') continue; // one source, never empty
        reads += result.reads;
        truncated ||= result.truncated;
        for (const [oldId, node] of result.reached) {
            const key = node.witness.edges[0].slice(2);
            pairs.push({ newId: n.id, oldId, support: node.support, witnessWord: key.slice(key.indexOf('|') + 1) });
        }
    }
    pairs.sort((a, b) => cmp(a.newId, b.newId) || cmp(a.oldId, b.oldId));
    return { pairs, truncated, reads };
}
