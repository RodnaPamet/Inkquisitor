/**
 * THE READING PROMPT'S PIN IS CURRENT (Phase 8.1; D11, D67). The record check compares a record's prompt hash with a
 * committed pin rather than computing one, so that what gates a dissection loads no SDK; this test holds the pin equal
 * to the live hash (the prompt's text, which renders the vocabulary and the slot-kind rule, and its output schema), so
 * a changed prompt fails here until the pin moves and the evaluation is run again; and it shows the check reads the pin.
 */
import { PATTERN_DOMAINS } from '@/lib/patterns/vocabulary';
import { PATTERN_DISSECT_PROMPT_PINS } from '@/lib/patterns/dissect/evals/prompt-pin';
import { patternDissectPromptHash } from '@/lib/patterns/dissect/evals/prompt-hash';
import committedRecord from '@/lib/patterns/dissect/evals/evaluation-record.json';

describe('the prompt pin', () => {
    it.each(PATTERN_DOMAINS)('is the live content hash of the %s reading prompt (set the pin to it, then re-run the evaluation)', (domain) => {
        expect(PATTERN_DISSECT_PROMPT_PINS[domain]).toBe(patternDissectPromptHash(domain));
    });

    it('is what the committed record names', () => {
        expect((committedRecord as { promptHash: string }).promptHash).toBe(patternDissectPromptHash('NARRATIVE'));
    });

    it('is what the record check reads: a moved pin refuses a record made under the old one', () => {
        jest.isolateModules(() => {
            jest.doMock('@/lib/patterns/dissect/evals/prompt-pin', () => ({ PATTERN_DISSECT_PROMPT_PINS: { NARRATIVE: `sha256:${'2'.repeat(64)}` } }));
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const { checkPatternDissectRecord } = require('@/lib/patterns/dissect/evals/evaluation') as typeof import('@/lib/patterns/dissect/evals/evaluation');
            expect(checkPatternDissectRecord(committedRecord)).toMatchObject({ ok: false, reason: 'PROMPT_CHANGED' });
        });
    });
});
