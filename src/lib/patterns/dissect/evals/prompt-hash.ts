/**
 * THE READING PROMPT'S CONTENT HASH, LIVE (Phase 8.1; D11, D67): what an evaluation record pins, recomputed from the
 * prompt as it stands (`promptContentHash`: the template's system text, which renders the vocabulary and the slot-kind
 * rule, its task, version and output budget, and the output schema exactly as 2.1 sends it).
 *
 * WHY IT IS A MODULE OF ITS OWN. The JSON form of the output schema is the SDK's (`jsonSchemaFor` in the SDK's one
 * file), and what gates a dissection must not load the SDK (`tests/guards/pattern-dissection-reach.test.ts`): so the
 * record check reads the committed pin (`PATTERN_DISSECT_PROMPT_PINS`, `./prompt-pin.ts`) and THIS module, which only
 * tests, the Evals runner and the record maker import, recomputes it. A unit test holds the pin equal to this hash, so
 * a changed prompt fails CI until the pin moves with it and a fresh record is made.
 */
import { combinedPromptHash, promptContentHash } from '@/lib/ai/prompt-hash';
import type { PatternDomain } from '../../vocabulary';
import { PATTERN_DISSECT_PROMPTS } from '../prompt';
import { dissectOutputSchemaFor } from '../schema';

/** The domain's reading prompt and its output schema, as a record pins them. */
export function patternDissectPromptHash(domain: PatternDomain = 'NARRATIVE'): string {
    return combinedPromptHash([promptContentHash(PATTERN_DISSECT_PROMPTS[domain], dissectOutputSchemaFor(domain))]);
}
