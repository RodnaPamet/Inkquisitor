/**
 * PAIRED OUTCOMES AND THEIR INTERVAL (reasoning roadmap, "Measure the whole cost"; review finding C6). Pure, seeded.
 *
 * Two arms replayed over the same cases are compared case by case: how many pairs both show, only one shows, neither
 * shows; and a 95% percentile bootstrap interval of the difference, resampling whole CLUSTERS with replacement. A
 * cluster is a book (`byBook`) or a text (`byText`): the first set repeats a pair of sentences under several names, and
 * two books with one text are not two observations.
 *
 * A DEVELOPMENT STATISTIC (C6): one author's generator made every case, so the interval says how much the figure depends
 * on WHICH of these cases were drawn, and nothing about real books. It holds no model's variation from run to run either.
 */
import { mulberry32, type SelectionCase } from './cases';

export const BOOTSTRAP_RESAMPLES = 10_000;
const BOOTSTRAP_SEED = 0x5eed;

/** One case under two arms: what each scored, out of how many. */
export interface PairedValue {
    readonly cluster: string;
    readonly a: number;
    readonly b: number;
    readonly of: number;
}

export interface PairedComparison {
    readonly cases: number;
    readonly clusters: number;
    /** Over cases: both arms scored, only the first, only the second, neither. */
    readonly both: number;
    readonly onlyA: number;
    readonly onlyB: number;
    readonly neither: number;
    /** (sum of a - sum of b) / sum of `of`, and its 95% interval. Null: nothing was to be scored. */
    readonly difference: number | null;
    readonly interval: readonly [number, number] | null;
}

export function pairedComparison(values: readonly PairedValue[], resamples = BOOTSTRAP_RESAMPLES, seed = BOOTSTRAP_SEED): PairedComparison {
    const scored = values.filter((v) => v.of > 0);
    const byCluster = new Map<string, { d: number; of: number }>();
    for (const v of scored) {
        const c = byCluster.get(v.cluster) ?? { d: 0, of: 0 };
        byCluster.set(v.cluster, { d: c.d + v.a - v.b, of: c.of + v.of });
    }
    const clusters = [...byCluster.values()];
    const count = (test: (v: PairedValue) => boolean) => scored.filter(test).length;
    const base = {
        cases: scored.length,
        clusters: clusters.length,
        both: count((v) => v.a > 0 && v.b > 0),
        onlyA: count((v) => v.a > 0 && v.b === 0),
        onlyB: count((v) => v.a === 0 && v.b > 0),
        neither: count((v) => v.a === 0 && v.b === 0),
    };
    if (clusters.length === 0) return { ...base, difference: null, interval: null };
    const ratio = (xs: ReadonlyArray<{ d: number; of: number }>) => xs.reduce((n, x) => n + x.d, 0) / xs.reduce((n, x) => n + x.of, 0);
    const r = mulberry32(seed);
    const draws = Array.from({ length: resamples }, () => ratio(clusters.map(() => clusters[Math.floor(r() * clusters.length)]))).sort((x, y) => x - y);
    const at = (q: number) => draws[Math.min(draws.length - 1, Math.floor(q * draws.length))];
    return { ...base, difference: ratio(clusters), interval: [at(0.025), at(0.975)] };
}

/** The text a case's expected pair is written from, its subjects' names removed; a case with no pair is its own. */
export function pairText(c: SelectionCase): string {
    if (c.expect.length === 0) return c.id;
    const by = new Map(c.facts.map((f) => [f.id, f.statement.replace(/^\S+ /, '')] as const));
    return c.expect.map((e) => `${by.get(e.a)} / ${by.get(e.b)}`).join(' | ');
}

/** Two arms' per-case scores over the same cases, clustered by book or by text. */
export function compareArms(
    cases: readonly SelectionCase[],
    a: ReadonlyArray<{ readonly id: string; readonly recovered: number }>,
    b: ReadonlyArray<{ readonly id: string; readonly recovered: number }>,
    cluster: 'byBook' | 'byText',
): PairedComparison {
    const of = (rows: typeof a) => new Map(rows.map((x) => [x.id, x.recovered] as const));
    const [ra, rb] = [of(a), of(b)];
    return pairedComparison(cases.map((c) => ({ cluster: cluster === 'byText' ? pairText(c) : c.id, a: ra.get(c.id)!, b: rb.get(c.id)!, of: c.expect.length })));
}
