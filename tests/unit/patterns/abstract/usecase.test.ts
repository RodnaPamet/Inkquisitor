/**
 * The abstraction's usecase (Phase 8.1, ABSTRACT; D11, D58): its refusals in the header's order, each before anything is
 * sent (the key, then the plan's deep tier, then the model's availability, then the gate, then the lines, then the
 * confirmed estimate), and the checks before each window (budget, kill switch, ceiling, model-call minute). The
 * database, the policy and the model wrapper are stand-ins; the run is the product's own.
 */
jest.mock('@/app-layer/policies/permission.policy', () => ({ assertPermission: jest.fn() }));
jest.mock('@/lib/db/rls-middleware', () => ({ runInWorkspaceContext: jest.fn((_ctx: unknown, fn: (db: unknown) => unknown) => fn({})) }));
jest.mock('@/app-layer/usecases/entitlements', () => ({ assertFeature: jest.fn() }));
jest.mock('@/app-layer/usecases/model-calls', () => ({
    modelUnavailableReason: jest.fn(() => null),
    modelBudgetState: jest.fn(async () => ({ killSwitch: false, workspaceCeilingReached: false })),
    callStructured: jest.fn(),
}));
jest.mock('@/app-layer/usecases/interview-packs', () => ({ deploymentPackRecordMode: () => 'structural' }));
jest.mock('@/app-layer/usecases/bible-facts', () => ({ waitForModelRate: jest.fn(async () => true), defaultSleep: jest.fn() }));

import { assertPermission } from '@/app-layer/policies/permission.policy';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertFeature } from '@/app-layer/usecases/entitlements';
import { waitForModelRate } from '@/app-layer/usecases/bible-facts';
import { modelBudgetState, modelUnavailableReason } from '@/app-layer/usecases/model-calls';
import { abstractPatterns, estimatePatternAbstraction } from '@/app-layer/usecases/pattern-abstraction';
import { AiUnavailableError } from '@/lib/ai/errors';
import { booksScope } from '@/lib/db/book-scope';
import { ConflictError, ForbiddenError, ServiceUnavailableError, ValidationError } from '@/lib/errors/types';
import { caseInput, patternAbstractCases } from '@/lib/patterns/abstract/evals/eval-set';
import { getPermissionsForRole } from '@/lib/permissions';
import type { ExtractResult, FactExtractor } from '@/lib/sources/extractor';

const ctx: WorkspaceRequestContext = {
    requestId: 'test-request',
    userId: 'user-1',
    workspaceId: 'workspace-1',
    workspaceSlug: 'workspace-abc123',
    role: 'OWNER',
    permissions: getPermissionsForRole('OWNER'),
    bookScope: booksScope([]),
};

const pa01 = patternAbstractCases.find((c) => c.id === 'pa-01')!;
const INPUT = caseInput(pa01);
const ok = (output: unknown): ExtractResult => ({ ok: true, output, tokensUsed: 10, costMicroUsd: 1, callIds: ['call-1'] });
function abstracter(output: unknown = pa01.reference): FactExtractor & { calls: number } {
    const a = {
        calls: 0,
        async extract() {
            a.calls++;
            return ok(output);
        },
    };
    return a;
}
const MOUNTED = () => ({ mounted: true as const, recordKind: 'structural' as const });

async function confirmed(): Promise<number> {
    return (await estimatePatternAbstraction(ctx, INPUT)).worst;
}

beforeEach(() => {
    jest.clearAllMocks();
});

describe('the refusals, each before anything is sent', () => {
    it('the key first, outside any transaction: nothing else is asked', async () => {
        jest.mocked(assertPermission).mockRejectedValueOnce(new ForbiddenError());
        const a = abstracter();
        await expect(abstractPatterns(ctx, { ...INPUT, confirmWorstCaseMicroUsd: 10 ** 9 }, { abstracter: a, gate: MOUNTED })).rejects.toBeInstanceOf(ForbiddenError);
        expect(assertPermission).toHaveBeenCalledWith(ctx, 'workspace.manage');
        expect(assertFeature).not.toHaveBeenCalled();
        expect(a.calls).toBe(0);
    });

    it('then the plan’s deep tier (D58)', async () => {
        jest.mocked(assertFeature).mockRejectedValueOnce(new ForbiddenError('plan', { reason: 'PLAN_FEATURE_REQUIRED' }));
        const a = abstracter();
        await expect(abstractPatterns(ctx, { ...INPUT, confirmWorstCaseMicroUsd: 10 ** 9 }, { abstracter: a, gate: MOUNTED })).rejects.toMatchObject({ details: { reason: 'PLAN_FEATURE_REQUIRED' } });
        expect(jest.mocked(assertFeature).mock.calls[0][2]).toBe('DEEP_TIER');
        expect(modelUnavailableReason).not.toHaveBeenCalled();
        expect(a.calls).toBe(0);
    });

    it('then whether any model call can be made', async () => {
        jest.mocked(modelUnavailableReason).mockReturnValueOnce('AI_DISABLED');
        const gate = jest.fn(MOUNTED);
        await expect(abstractPatterns(ctx, { ...INPUT, confirmWorstCaseMicroUsd: 10 ** 9 }, { abstracter: abstracter(), gate })).rejects.toBeInstanceOf(AiUnavailableError);
        expect(gate).not.toHaveBeenCalled();
    });

    it('then the evaluation record (D11)', async () => {
        const gate = () => ({ mounted: false as const, reason: 'STRUCTURAL_RECORD_REFUSED' as const, detail: '' });
        const a = abstracter();
        await expect(abstractPatterns(ctx, { ...INPUT, confirmWorstCaseMicroUsd: 10 ** 9 }, { abstracter: a, gate })).rejects.toMatchObject({ constructor: ServiceUnavailableError, details: { reason: 'PATTERN_ABSTRACT_NOT_EVALUATED', gate: 'STRUCTURAL_RECORD_REFUSED' } });
        expect(a.calls).toBe(0);
    });

    it('a work with nothing to abstract is NOT_ASSESSED, nothing sent (rule 6)', async () => {
        const a = abstracter();
        const r = await abstractPatterns(ctx, { dissection: { ...INPUT.dissection, occurrences: [] }, figureNames: INPUT.figureNames, confirmWorstCaseMicroUsd: 0 }, { abstracter: a, gate: MOUNTED });
        expect(r).toMatchObject({ outcome: 'NOT_ASSESSED', reason: 'EMPTY_WORK', patterns: [] });
        expect(a.calls).toBe(0);
    });

    it('a work that cannot be read is a 400 naming why', async () => {
        const bad = { ...INPUT.dissection, occurrences: [{ ...INPUT.dissection.occurrences[0], move: 'NO_SUCH_MOVE' }] };
        await expect(abstractPatterns(ctx, { dissection: bad, figureNames: [], confirmWorstCaseMicroUsd: 10 ** 9 }, { abstracter: abstracter(), gate: MOUNTED })).rejects.toMatchObject({
            constructor: ValidationError,
            details: { reason: 'DISSECTION_INVALID' },
        });
    });

    it('a confirmed figure below the worst case is 409 ESTIMATE_CHANGED with the new figure', async () => {
        const worst = await confirmed();
        const a = abstracter();
        const err = await abstractPatterns(ctx, { ...INPUT, confirmWorstCaseMicroUsd: worst - 1 }, { abstracter: a, gate: MOUNTED }).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(ConflictError);
        expect(err).toMatchObject({ details: { reason: 'ESTIMATE_CHANGED', worstCaseMicroUsd: worst } });
        expect(a.calls).toBe(0);
    });
});

describe('a run', () => {
    it('at the confirmed figure: every window answered, the seed kept', async () => {
        const a = abstracter();
        const r = await abstractPatterns(ctx, { ...INPUT, confirmWorstCaseMicroUsd: await confirmed() }, { abstracter: a, gate: MOUNTED });
        expect(r).toMatchObject({ outcome: 'COMPLETE', callIds: ['call-1'] });
        expect(r.patterns).toHaveLength(1);
        expect(waitForModelRate).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['the kill switch', { killSwitch: true, workspaceCeilingReached: false }, 'KILL_SWITCH'],
        ['the month’s ceiling', { killSwitch: false, workspaceCeilingReached: true }, 'WORKSPACE_CEILING'],
    ])('%s stops it before the window is sent', async (_what, state, stop) => {
        jest.mocked(modelBudgetState).mockResolvedValueOnce(state);
        const a = abstracter();
        const r = await abstractPatterns(ctx, { ...INPUT, confirmWorstCaseMicroUsd: await confirmed() }, { abstracter: a, gate: MOUNTED });
        expect(r).toMatchObject({ outcome: 'NOTHING_SENT', reason: stop });
        expect(a.calls).toBe(0);
    });

    it('the ceiling is asked with the window’s worst case reserved, never with nothing', async () => {
        const a = abstracter();
        const confirmedAt = await confirmed();
        await abstractPatterns(ctx, { ...INPUT, confirmWorstCaseMicroUsd: confirmedAt }, { abstracter: a, gate: MOUNTED });
        // One window: its worst case is the whole confirmed figure, and the ledger is asked whether that much fits.
        expect(modelBudgetState).toHaveBeenCalledTimes(1);
        expect(jest.mocked(modelBudgetState).mock.calls[0][2]).toBe(confirmedAt);
        expect(confirmedAt).toBeGreaterThan(0);
    });

    it('a model-call minute that does not free in time stops it MODEL_RATE_LIMITED', async () => {
        jest.mocked(waitForModelRate).mockResolvedValueOnce(false);
        const a = abstracter();
        const r = await abstractPatterns(ctx, { ...INPUT, confirmWorstCaseMicroUsd: await confirmed() }, { abstracter: a, gate: MOUNTED });
        expect(r).toMatchObject({ outcome: 'NOTHING_SENT', reason: 'MODEL_RATE_LIMITED' });
        expect(a.calls).toBe(0);
    });

    it('the estimate asks the same key and plan, and prices nothing for an empty work', async () => {
        const e = await estimatePatternAbstraction(ctx, { dissection: { ...INPUT.dissection, occurrences: [] }, figureNames: [] });
        expect(e).toMatchObject({ windows: 0, linesTotal: 0, worst: 0, needed: 0 });
        expect(assertPermission).toHaveBeenCalledWith(ctx, 'workspace.manage');
        expect(jest.mocked(assertFeature).mock.calls[0][2]).toBe('DEEP_TIER');
    });
});
