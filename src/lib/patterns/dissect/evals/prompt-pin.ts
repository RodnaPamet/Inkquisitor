/**
 * THE READING PROMPT'S PINNED CONTENT HASH (Phase 8.1; D11, D67). The record check compares a record's prompt hash
 * with this pin, not with a hash it computes, because computing one reads the output schema's JSON form through the
 * SDK's one file, which nothing that gates a dissection may load (`./prompt-hash.ts` says why). The pin is held equal to
 * the live hash by `tests/unit/patterns/dissect/evals/prompt-pin.test.ts`: a change to the prompt, its vocabulary, the
 * slot-kind rule it renders or its output schema fails that test until the pin is set to the new hash, and then every
 * record pinned to the old one is PROMPT_CHANGED until the evaluation is run again.
 *
 * Plain data: client-safe.
 */
import type { PatternDomain } from '../../vocabulary';

/** Each domain's reading prompt, as `patternDissectPromptHash(domain)` hashes it now. */
export const PATTERN_DISSECT_PROMPT_PINS: { readonly [D in PatternDomain]: string } = {
    NARRATIVE: 'sha256:03c926c3e98e9443a1d81432649be2e862603428ac28a4f34ee91f1bf388c69d',
};
