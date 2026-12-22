/**
 * How many comments each thread of ONE listing shows (the audit's A-7; pure, client-safe). A listing reads at most
 * `budget` comments across all its threads, so a page of long threads costs the same as one short page however much they
 * hold. Each thread wants `min(count, perThread)`; while every want fits, every thread gets it (shown whole). Past the
 * budget, the largest equal share that fits is given to every thread that wants at least that much (a short thread keeps
 * all of its comments), and what is left over goes one each to the longest threads in listing order (newest activity
 * first). The shares never sum past the budget, and every thread that holds a comment gets at least one while the budget
 * is at least the listing's thread count.
 */
export function commentShares(counts: readonly number[], perThread: number, budget: number): number[] {
    const want = counts.map((n) => Math.max(0, Math.min(Number.isFinite(n) ? Math.floor(n) : 0, perThread)));
    const capped = (q: number) => want.reduce((sum, w) => sum + Math.min(w, q), 0);
    if (capped(perThread) <= budget) return want;
    // The largest q with Σ min(want, q) ≤ budget; the sum only grows with q.
    let lo = 0;
    let hi = perThread;
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (capped(mid) <= budget) lo = mid;
        else hi = mid - 1;
    }
    const shares = want.map((w) => Math.min(w, lo));
    let left = budget - shares.reduce((sum, s) => sum + s, 0);
    // Fewer are left than threads wanting more (else lo + 1 would have fitted): one each, in listing order.
    for (let i = 0; i < shares.length && left > 0; i++) {
        if (want[i] > shares[i]) {
            shares[i] += 1;
            left -= 1;
        }
    }
    return shares;
}
