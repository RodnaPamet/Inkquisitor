/**
 * ════════════════════════════════════════════════════════════════════
 *  THE WIRING SEAM between the materials (6.3) and the model layer (2.1)
 * ════════════════════════════════════════════════════════════════════
 *
 * `defaultMaterialDrafter(ctx, kind)` is 4.0's call contract (`FactExtractor`) over the workspace-bound
 * `callStructured` with that material's template and `MaterialOutputSchema`: one call, reserved against the
 * monthly ceiling before it is sent, its failure named (`extractOutcomeOf`).
 */
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { callStructured } from '@/app-layer/usecases/model-calls';
import type { StructuredCallDeps, StructuredCallInput, StructuredCallResult } from '@/lib/ai/call-structured';
import type { FactExtractor } from '@/lib/sources/extractor';
import { extractOutcomeOf } from '@/lib/sources/model-seam';
import { MATERIAL_PROMPTS } from './prompt';
import { MaterialOutputSchema } from './schema';
import type { MaterialKind } from './vocabulary';

export type MaterialDrafter = FactExtractor;

export type MaterialCaller = (input: Omit<StructuredCallInput<typeof MaterialOutputSchema>, 'requestedById'>) => Promise<StructuredCallResult<unknown>>;

export function materialDrafterOver(kind: MaterialKind, call: MaterialCaller): MaterialDrafter {
    return Object.freeze({
        async extract(request, signal) {
            try {
                const r = await call({ template: MATERIAL_PROMPTS[kind], data: request.data, schema: MaterialOutputSchema, bookId: request.bookId, signal });
                return { ok: true as const, output: r.value, tokensUsed: r.tokensUsed, costMicroUsd: r.costMicroUsd, callIds: [r.callId] };
            } catch (err) {
                return extractOutcomeOf(err);
            }
        },
    } satisfies MaterialDrafter);
}

export function defaultMaterialDrafter(ctx: WorkspaceRequestContext, kind: MaterialKind, deps: Pick<StructuredCallDeps, 'fetch' | 'timeoutMs'> = {}): MaterialDrafter {
    return materialDrafterOver(kind, (input) => callStructured(ctx, input, deps));
}
