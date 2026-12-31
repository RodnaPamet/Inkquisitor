/**
 * ════════════════════════════════════════════════════════════════════
 *  THE WIRING SEAM between the abstraction (8.1) and the model layer (2.1)
 * ════════════════════════════════════════════════════════════════════
 *
 * `defaultPatternAbstracter(ctx)` is 4.0's call contract (`FactExtractor`: one structured call, its cost and its failure
 * named) over the workspace-bound `callStructured` with PATTERN_ABSTRACT_PROMPT and `PatternAbstractCallSchema` (each
 * rule that fails its own schema read as one malformed item, never the whole answer failing, `schema.ts`): one
 * deep call a window, reserved against the monthly ceiling (and any share the caller names) before it is sent. 2.1's
 * outcomes map exactly as they do for a chunk (`extractOutcomeOf`, the table in `src/lib/sources/model-seam.ts`):
 * KILL_SWITCH, WORKSPACE_CEILING and AI_UNAVAILABLE stop the run, the rest are the window's own failure.
 *
 * Calling the model needs no permission of its own: the abstraction's usecase asks for its key and the plan's feature
 * first. Only this file and the usecase reach `callStructured` (`tests/guards/pattern-abstraction-reach.test.ts`); the
 * evaluation and the record gate never import it, and no route, page or job reaches it before 8.5b.
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { callStructured, type NightlyShare } from '@/app-layer/usecases/model-calls';
import type { StructuredCallDeps, StructuredCallInput, StructuredCallResult } from '@/lib/ai/call-structured';
import type { FactExtractor } from '@/lib/sources/extractor';
import { extractOutcomeOf } from '@/lib/sources/model-seam';
import { PATTERN_ABSTRACT_PROMPT } from './prompt';
import { PatternAbstractCallSchema } from './schema';

/** An abstraction call is one structured call: the same contract as 4.0's extractor. */
export type PatternAbstracter = FactExtractor;

export type PatternAbstractCaller = (input: Omit<StructuredCallInput<typeof PatternAbstractCallSchema>, 'requestedById'>) => Promise<StructuredCallResult<unknown>>;

/** The abstracter over a structured call: the evaluation's model runner and the injection suite pass their own. */
export function patternAbstracterOver(call: PatternAbstractCaller): PatternAbstracter {
    return Object.freeze({
        async extract(request, signal) {
            try {
                const r = await call({ template: PATTERN_ABSTRACT_PROMPT, data: request.data, schema: PatternAbstractCallSchema, bookId: request.bookId, signal });
                return { ok: true as const, output: r.value, tokensUsed: r.tokensUsed, costMicroUsd: r.costMicroUsd, callIds: [r.callId] };
            } catch (err) {
                return extractOutcomeOf(err);
            }
        },
    } satisfies PatternAbstracter);
}

/**
 * The deployment's abstracter, in the context's workspace, as its user. `deps` is the tests' fetch seam; `share` a
 * fraction of the month's ceiling the calls are also held to (8.5b's), resolved under the ledger's spend lock.
 */
export function defaultPatternAbstracter(
    ctx: WorkspaceRequestContext,
    deps: Pick<StructuredCallDeps, 'fetch' | 'timeoutMs'> = {},
    options: { readonly share?: NightlyShare | readonly NightlyShare[] } = {},
): PatternAbstracter {
    return patternAbstracterOver((input) => callStructured(ctx, input, deps, options.share === undefined ? {} : { share: options.share }));
}
