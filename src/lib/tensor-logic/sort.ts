/**
 * THE ENGINE'S ONE SORT (Phase 8.0, BOUNDS: `evaluateYielding` gives the event loop back every TL_YIELD_EVERY_WORK
 * work units, so no step between two chances to do so may be long).
 *
 * The first n elements of an array of numbers are sorted by a comparator in RUNS of at most SORT_RUN (TL_SORT_RUN)
 * elements, each by the native sort, then merged pass by pass through a scratch array of the same length (needed only
 * when n passes SORT_RUN). Every pass places each element once, and each placement is one work unit, told to the
 * meter's `tick`, which answers whether the event loop is to be given back now: a sort of n elements costs n for its
 * runs and n more for each merge pass, of which there are ⌈log₂⌈n ÷ SORT_RUN⌉⌉. So the longest step between two
 * chances to yield is one run's native sort. With `identity`, each run is first filled with its own indices (an index
 * permutation sorted by what it points at), in the same pass.
 *
 * The merge is stable and each run's sort is the native (stable) sort, so a comparator that is a total order gives one
 * answer whatever SORT_RUN is. The engine, loading and the closure's walk all sort through it.
 */
import { TL_SORT_RUN } from './constants';

/** Elements one native sort takes at a time: the longest uninterrupted step a sort makes. */
export const SORT_RUN = TL_SORT_RUN;

/**
 * Bytes a typed-array sort with a comparator holds while it runs, an element: V8 copies the elements into two work
 * arrays of one tagged slot (8 bytes) each. Every sort holds it for its run's elements before the run.
 */
export const SORT_NATIVE_BYTES_PER_ROW = 16;

export type NumberArray = Int32Array | number[];

export interface SortMeter {
    /** `n` elements placed (work units); true when the event loop is to be given back now. */
    tick(n: number): boolean;
    /** Runs one run's native sort of `length` elements (an evaluator counts its working memory around it). */
    native?(length: number, run: () => void): void;
}

function sortRun(a: NumberArray, lo: number, hi: number, cmp: (x: number, y: number) => number): void {
    if (a instanceof Int32Array) {
        a.subarray(lo, hi).sort(cmp);
        return;
    }
    const run = a.slice(lo, hi).sort(cmp);
    for (let i = 0; i < run.length; i++) a[lo + i] = run[i];
}

/**
 * Sort the first `n` elements of `a` by `cmp`, as above; the result is in `a` or in `scratch` (which, of at least `n`
 * elements, is required past SORT_RUN), and the array holding it is returned.
 */
export function* sortSteps(
    a: NumberArray,
    n: number,
    cmp: (x: number, y: number) => number,
    scratch: NumberArray | null,
    meter: SortMeter,
    options: { readonly identity?: boolean } = {},
): Generator<void, NumberArray> {
    for (let lo = 0; lo < n; lo += SORT_RUN) {
        const hi = Math.min(n, lo + SORT_RUN);
        if (options.identity) for (let i = lo; i < hi; i++) a[i] = i;
        if (meter.native) meter.native(hi - lo, () => sortRun(a, lo, hi, cmp));
        else sortRun(a, lo, hi, cmp);
        if (meter.tick(hi - lo)) yield;
    }
    if (n <= SORT_RUN) return a;
    if (scratch === null || scratch.length < n) throw new Error('tensor-logic: a sort past SORT_RUN needs its scratch');
    let src: NumberArray = a;
    let dst: NumberArray = scratch;
    for (let width = SORT_RUN; width < n; width *= 2) {
        for (let lo = 0; lo < n; lo += 2 * width) {
            const mid = Math.min(n, lo + width);
            const hi = Math.min(n, lo + 2 * width);
            let i = lo;
            let j = mid;
            for (let k = lo; k < hi; k++) {
                // Stable: on a tie the left run's element is placed first.
                if (i < mid && (j >= hi || cmp(src[i], src[j]) <= 0)) dst[k] = src[i++];
                else dst[k] = src[j++];
                if (meter.tick(1)) yield;
            }
        }
        const t = src;
        src = dst;
        dst = t;
    }
    return src;
}
