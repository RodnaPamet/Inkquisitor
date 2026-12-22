/**
 * One budget for a listing's comments (the audit's A-7): `commentShares` divides it over the listing's threads, so a page
 * of long threads reads no more than the budget, a short thread is shown whole, and every thread with a comment keeps
 * at least one.
 */
import { commentShares } from '@/lib/collaboration/comment-shares';
import { COMMENTS_PER_LISTING_MAX, COMMENTS_PER_THREAD_MAX, THREADS_PER_BOOK_LIST_MAX, THREADS_PER_SUBJECT_MAX } from '@/lib/collaboration/vocabulary';

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

describe('commentShares', () => {
    it('gives every thread all it wants (up to the per-thread cap) while they fit', () => {
        expect(commentShares([3, 1, 200], 200, 1000)).toEqual([3, 1, 200]);
        expect(commentShares([450, 2], 200, 1000)).toEqual([200, 2]);
        expect(commentShares([], 200, 1000)).toEqual([]);
    });

    it('past the budget, an equal share for the long threads, short ones whole, the rest to the first long ones', () => {
        // 99 full threads and a quiet one: the quiet one keeps its 3, the full ones 10 each and the 7 left over go to
        // the first seven in listing order.
        const counts = [...Array.from({ length: 99 }, () => 200), 3];
        const shares = commentShares(counts, 200, 1000);
        expect(sum(shares)).toBe(1000);
        expect(shares[99]).toBe(3);
        expect(shares.slice(0, 7)).toEqual(Array(7).fill(11));
        expect(shares.slice(7, 99)).toEqual(Array(92).fill(10));
    });

    it('never passes the budget nor a thread’s count, and gives each thread with a comment one while the budget allows', () => {
        let seed = 7;
        const next = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31);
        for (let round = 0; round < 500; round++) {
            const threads = 1 + (next() % 100);
            const counts = Array.from({ length: threads }, () => next() % 400);
            const budget = threads + (next() % 2000);
            const shares = commentShares(counts, 200, budget);
            expect(sum(shares)).toBeLessThanOrEqual(budget);
            shares.forEach((s, i) => {
                expect(s).toBeLessThanOrEqual(Math.min(counts[i], 200));
                if (counts[i] > 0) expect(s).toBeGreaterThanOrEqual(1);
            });
            // Nothing is left unspent while a thread still wants more.
            if (sum(shares) < budget) shares.forEach((s, i) => expect(s).toBe(Math.min(counts[i], 200)));
        }
    });

    it('the listing budget leaves every listed thread room to be seen, and is above one thread’s cap', () => {
        expect(COMMENTS_PER_LISTING_MAX).toBeGreaterThanOrEqual(5 * THREADS_PER_BOOK_LIST_MAX);
        expect(COMMENTS_PER_LISTING_MAX).toBeGreaterThanOrEqual(THREADS_PER_SUBJECT_MAX);
        expect(COMMENTS_PER_LISTING_MAX).toBeGreaterThanOrEqual(COMMENTS_PER_THREAD_MAX);
    });
});
