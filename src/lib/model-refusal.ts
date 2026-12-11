/**
 * CONTENT THE PROVIDER REFUSES IS SURFACED PLAINLY (Phase 7.H-a, roadmap 7.H item 4).
 *
 * When the model declines a request (the Messages API's `stop_reason: "refusal"`), 2.1's `callStructured` and the
 * server-tool loop end the call `AiProviderError` with the code `MODEL_REFUSED`. Each feature's seam keeps that code
 * beside its own failure (`PROVIDER_FAILURE`, `CALL_FAILED`, a chunk's failure), so it reaches what the feature stores
 * and shows; every surface that shows a model step's outcome to the author asks `isModelRefusal` of it and words it
 * with ONE sentence, the catalogue's `ai.modelRefused`: the model declined this content, and nothing was changed.
 * Never "the service failed": the provider was up, and the author's next move is to look at what they wrote, not to
 * wait. Nothing is stored for a refusal but codes; the one new stored value is the gap hunt's unranked reason.
 *
 * Client-safe: no imports. It lives outside `src/lib/ai/` because client components read it, and nothing under
 * `src/lib/ai/` may be reachable from a client (`tests/guards/client-reachable-modules-reach-no-model-layer.test.ts`).
 */

/** 2.1's error code for a request the model declined. */
export const MODEL_REFUSED = 'MODEL_REFUSED' as const;

/** Whether a stored or reported error code is the model declining the content. */
export function isModelRefusal(code: unknown): boolean {
    return code === MODEL_REFUSED;
}
