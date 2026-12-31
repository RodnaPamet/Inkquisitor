/**
 * THE WIRING SEAM between the pattern dissection (8.1) and the model layer (2.1): the ONE dissection module that reaches
 * the model wrapper. `defaultDissector(ctx, domain)` is a `FactExtractor` over the workspace-bound `callStructured`
 * (`src/app-layer/usecases/model-calls.ts`): the domain's dissection prompt and output schema, one call a piece, each
 * reserved against the workspace's monthly ceiling before it is sent and recorded in its ledger. Calling the model
 * needs no permission of its own: the usecase that dissects asks its own first.
 *
 * 2.1's outcomes map to a piece's as 4.0's do (`extractOutcomeOf`, `src/lib/sources/model-seam.ts`, its table): the
 * kill switch, the ceiling, an unavailable model and an abort stop the run; the guard's refusal, a passage that repeats
 * the prompt, the model declining (2.1's MODEL_REFUSED, never retried), a timeout, a provider failure and an answer
 * that never fits the schema each pass over the piece (`callOutcomeOf` in `./run.ts`).
 *
 * Nothing that grades, replays or gates a dissection imports this module (`tests/guards/pattern-dissection-reach.test.ts`).
 */
import type { z } from 'zod';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { callStructured } from '@/app-layer/usecases/model-calls';
import type { StructuredCallDeps, StructuredCallInput, StructuredCallResult } from '@/lib/ai/call-structured';
import type { FactExtractor } from '@/lib/sources/extractor';
import { extractOutcomeOf } from '@/lib/sources/model-seam';
import type { PatternDomain } from '../vocabulary';
import { PATTERN_DISSECT_PROMPTS } from './prompt';
import { dissectOutputSchemaFor } from './schema';

/** One structured call with the workspace bound (the deployment's, or a test's over the fake Messages API). */
export type DissectCaller = (input: Omit<StructuredCallInput<z.ZodType>, 'requestedById'>) => Promise<StructuredCallResult<unknown>>;

/** A dissector over one structured caller: the domain's template and output schema, every failure named. */
export function dissectorOver(domain: PatternDomain, call: DissectCaller): FactExtractor {
    const template = PATTERN_DISSECT_PROMPTS[domain];
    const schema = dissectOutputSchemaFor(domain);
    return Object.freeze({
        async extract(request, signal) {
            try {
                const r = await call({ template, data: request.data, schema, bookId: request.bookId, signal });
                return { ok: true as const, output: r.value, tokensUsed: r.tokensUsed, costMicroUsd: r.costMicroUsd, callIds: [r.callId] };
            } catch (err) {
                return extractOutcomeOf(err);
            }
        },
    } satisfies FactExtractor);
}

/** The deployment's dissector, in the context's workspace, as its user. `deps` is the tests' fetch seam. */
export function defaultDissector(ctx: WorkspaceRequestContext, domain: PatternDomain, deps: Pick<StructuredCallDeps, 'fetch' | 'timeoutMs'> = {}): FactExtractor {
    return dissectorOver(domain, (input) => callStructured(ctx, input, deps));
}
