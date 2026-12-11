/**
 * CONTENT THE PROVIDER REFUSES IS SURFACED PLAINLY (Phase 7.H-a, roadmap 7.H item 4). Every surface that shows a model
 * step's outcome words 2.1's MODEL_REFUSED as the model declining the content, with nothing changed — never the generic
 * "the service failed" or a code. The review page and the research page have their own cases beside their suites
 * (`enrichment-review.test.tsx`, `research-page.test.tsx`); the hooks the other surfaces share are held here.
 */
import { renderHook } from '@testing-library/react';
import { modelRefusedIn, useInterviewErrorMessage, useStopMessage } from '@/components/interview/messages';
import { useMaterialReasonText } from '@/components/materials/MaterialCard';
import { BibleApiError } from '@/lib/bible/api-client';
import { isModelRefusal, MODEL_REFUSED } from '@/lib/model-refusal';
import en from '../../messages/en.json';

const DECLINED = en.ai.modelRefused;

it('the one sentence says the model declined and nothing changed', () => {
    expect(DECLINED).toMatch(/declined/);
    expect(DECLINED).toMatch(/nothing was changed/);
    expect(isModelRefusal(MODEL_REFUSED)).toBe(true);
    expect(isModelRefusal('PROVIDER_HTTP_ERROR')).toBe(false);
    expect(isModelRefusal(undefined)).toBe(false);
});

it('an interview round left empty because the model declined says so; any other provider failure keeps its own words', () => {
    const { result } = renderHook(() => useStopMessage());
    expect(result.current('PROVIDER_FAILURE', { roundNumber: 2, failures: { PROVIDER: 1 }, modelRefused: 1 })).toBe(DECLINED);
    expect(result.current('PROVIDER_FAILURE', { roundNumber: 2, failures: { PROVIDER: 1 } })).toBe(en.interview.stop.PROVIDER_FAILURE);
    expect(modelRefusedIn({ modelRefused: 0 })).toBe(false);
    expect(modelRefusedIn(null)).toBe(false);
});

it('"Ask me this differently" declined by the model says so', () => {
    const { result } = renderHook(() => useInterviewErrorMessage());
    expect(result.current('MODEL_REFUSED', 409)).toBe(DECLINED);
    expect(result.current('NO_REPHRASE', 409)).not.toBe(DECLINED);
});

it('a material draft declined by the model says so', () => {
    const { result } = renderHook(() => useMaterialReasonText());
    // The materials reason (held worded by tests/unit/materials/questions.test.ts) is the one sentence.
    expect(en.materials.reasons.MODEL_REFUSED).toBe(en.ai.modelRefused);
    expect(result.current(new BibleApiError(409, 'MODEL_REFUSED', undefined))).toBe(DECLINED);
    expect(result.current(new BibleApiError(503, 'DRAFT_FAILED', undefined))).toBe(en.materials.reasons.DRAFT_FAILED);
});

it('the gap hunt and the source library word a refusal from the catalogue, not a code', () => {
    expect(en.interrogation.gaps.unranked.MODEL_REFUSED).toMatch(/declined/);
    expect(en.sources.modelRefused).toMatch(/declined to read/);
});
