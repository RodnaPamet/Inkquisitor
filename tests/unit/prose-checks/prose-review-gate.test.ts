/**
 * The owner's decision B of 2026-12-03 (the D37 addendum): the prose-check usefulness review stays OFF in production
 * unless the operator sets `PROSE_REVIEW=on`, and is on outside production by default. `proseReviewEnabled` is the
 * one reading every gate asks (the page, its link on Settings, the three API calls through the usecases); the
 * production build with no override is driven end to end by tests/e2e/prose-review-gate.spec.ts.
 */
import { proseReviewEnabled } from '@/app-layer/usecases/prose-usefulness-review';

const saved = { NODE_ENV: process.env.NODE_ENV, PROSE_REVIEW: process.env.PROSE_REVIEW };
const set = (nodeEnv: string, review: string | undefined) => {
    (process.env as Record<string, string | undefined>).NODE_ENV = nodeEnv;
    if (review === undefined) delete process.env.PROSE_REVIEW;
    else process.env.PROSE_REVIEW = review;
};
afterEach(() => set(saved.NODE_ENV ?? 'test', saved.PROSE_REVIEW));

it('is off in production unless the operator sets it on', () => {
    set('production', undefined);
    expect(proseReviewEnabled()).toBe(false);
    set('production', 'off');
    expect(proseReviewEnabled()).toBe(false);
    set('production', 'on');
    expect(proseReviewEnabled()).toBe(true);
});

it('is on outside production unless set off', () => {
    for (const nodeEnv of ['development', 'test']) {
        set(nodeEnv, undefined);
        expect(proseReviewEnabled()).toBe(true);
        set(nodeEnv, 'off');
        expect(proseReviewEnabled()).toBe(false);
    }
});
