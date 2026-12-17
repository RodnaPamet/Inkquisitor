/**
 * A failed evaluation case's round detail (`roundDetailOf`): what the model's call came to, so a real-model run's
 * log says why a case failed without the artifact. A MALFORMED_OPTIONS drop names the option rule it broke.
 */
import { roundDetailOf } from '@/lib/interview/pack-evaluation';
import type { RoundMetrics, RoundOutput } from '@/lib/interview/round';

function roundWith(metrics: Partial<RoundMetrics>): RoundOutput {
    const base: Partial<RoundMetrics> = {
        generationCalls: 1,
        failures: {},
        unreadableOutputs: 0,
        candidates: 2,
        accepted: 1,
        declined: 0,
        malformed: 0,
        dropped: {},
        optionsProblems: {},
        duplicates: {},
        packFallbacks: 0,
        noQuestion: [],
        guardRuleIds: [],
    };
    return { questions: [], metrics: { ...base, ...metrics } } as unknown as RoundOutput;
}

describe('roundDetailOf', () => {
    it('names the option rule a MALFORMED_OPTIONS drop broke', () => {
        const detail = roundDetailOf(roundWith({ dropped: { MALFORMED_OPTIONS: 1 }, optionsProblems: { OPTIONS_ON_THIS_KIND: 1 } }));
        expect(detail).toBe('calls 1; candidates 2; accepted 1; dropped MALFORMED_OPTIONS=1; option rules OPTIONS_ON_THIS_KIND=1');
    });

    it('says nothing of option rules when none was broken', () => {
        expect(roundDetailOf(roundWith({}))).toBe('calls 1; candidates 2; accepted 1');
    });
});
