/**
 * A session paused by the plan says which limit paused it (Phase 7.1; owner decision 2026-12-05): its month of
 * questions, a book now read-only, the panel, the deep tier. Each is QUESTION_BUDGET with a `stopDetail.limit`, worded
 * from the catalogue on its own; the session's own question budget keeps its own words.
 */
import { renderHook } from '@testing-library/react';
import { useStopMessage } from '@/components/interview/messages';
import { PLAN_STOP_LIMITS } from '@/lib/interview/stop';
import en from '../../messages/en.json';

it('every plan limit is worded from its own catalogue entry, and none reads as the session’s own budget', () => {
    const { result } = renderHook(() => useStopMessage());
    const stop = en.interview.stop as Record<string, string>;
    const own = result.current('QUESTION_BUDGET', { questionsAsked: 3 });
    const seen = new Set<string>();
    for (const limit of PLAN_STOP_LIMITS) {
        const words = result.current('QUESTION_BUDGET', { limit, plan: 'FREE' });
        expect(words).toBe(stop[limit]);
        expect(words).toMatch(/^Paused:/);
        expect(words).not.toBe(own);
        seen.add(words);
    }
    expect(seen.size).toBe(PLAN_STOP_LIMITS.length);
});
