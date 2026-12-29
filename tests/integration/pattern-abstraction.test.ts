/**
 * ABSTRACTING A WORK'S PATTERNS, end to end against a real PostgreSQL (Phase 8.1, ABSTRACT; rules 3, 4, 6 and 9; D11,
 * D58, D88). The usecase with the deployment's OWN abstracter (`deps.abstracter` left out), so every call goes through
 * 2.1's `callStructured(ctx, …)` bound to the workspace's ledger, over the fake Messages API (no network):
 *
 *   one window abstracted, its call recorded in `AiCallLog` under the abstraction's purpose, the seed kept, and no
 *   figure's name in the request or the row (the names are what a label is checked against, never sent)
 *   a confirmed figure below the worst case refused 409 ESTIMATE_CHANGED with the new figure, nothing sent
 *   a month that cannot take the call stops the run WORKSPACE_CEILING before the window is sent
 *   a gate that does not mount refuses PATTERN_ABSTRACT_NOT_EVALUATED with no call made (D11)
 *   an EDITOR is refused by the key, and the refusal is audited AUTHZ_DENIED
 *   in SaaS mode a Free workspace is refused the deep tier the abstraction needs (D58), PLAN_FEATURE_REQUIRED
 */
import { prisma } from '@/lib/db';
import { abstractPatterns, estimatePatternAbstraction, type PatternAbstractionDeps, type PatternAbstractionRequest } from '@/app-layer/usecases/pattern-abstraction';
import { AppError } from '@/lib/errors/types';
import { caseInput, patternAbstractCases } from '@/lib/patterns/abstract/evals/eval-set';
import { PATTERN_ABSTRACT_PURPOSE } from '@/lib/patterns/abstract/limits';
import { fakeAnthropic, setFakeApiKey, type FakeAnthropic } from '../helpers/fake-anthropic';
import { TEST_BILLING_ENV } from '../helpers/fake-stripe';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

const SAAS_KEYS = Object.keys(TEST_BILLING_ENV).filter((k) => k !== 'NODE_ENV') as Array<Exclude<keyof typeof TEST_BILLING_ENV, 'NODE_ENV'>>;

let restoreKey: () => void;
beforeEach(() => {
    restoreKey = setFakeApiKey();
});
afterEach(() => {
    restoreKey();
    delete process.env.AI_MONTHLY_CEILING_USD_DEFAULT;
    for (const k of SAAS_KEYS) delete process.env[k];
});

const PA01 = patternAbstractCases.find((c) => c.id === 'pa-01')!;
const INPUT = caseInput(PA01);
const ANSWER = JSON.stringify(PA01.reference);

const MOUNTED = () => ({ mounted: true as const, recordKind: 'structural' as const });
const deps = (api: FakeAnthropic, over: Partial<PatternAbstractionDeps> = {}): PatternAbstractionDeps => ({ gate: MOUNTED, callDeps: { fetch: api.fetch }, ...over });

async function refusal(p: Promise<unknown>): Promise<{ status: number; details: Record<string, unknown> }> {
    try {
        await p;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, details: (err.details ?? {}) as Record<string, unknown> };
        throw err;
    }
    throw new Error('expected a refusal');
}

async function confirmedFor(ctx: ReturnType<typeof workspaceCtx>): Promise<PatternAbstractionRequest> {
    const estimate = await estimatePatternAbstraction(ctx, INPUT);
    expect(estimate.windows).toBe(1);
    return { ...INPUT, confirmWorstCaseMicroUsd: estimate.worst };
}

it('one window is abstracted through 2.1, its call recorded under the abstraction’s purpose, no figure named in it', async () => {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const api = fakeAnthropic([{ kind: 'text', text: ANSWER, usage: { input_tokens: 6_000, output_tokens: 900 } }]);

    const r = await abstractPatterns(ctx, await confirmedFor(ctx), deps(api));

    expect(r).toMatchObject({ outcome: 'COMPLETE' });
    expect(r.patterns).toHaveLength(1);
    expect(api.requests).toHaveLength(1);
    const sent = JSON.stringify(api.requests[0]);
    // The window was sent (its heading and its tagged lines), and no figure's name with it.
    expect(sent).toContain('Occurrences 1 to');
    const names = INPUT.figureNames.filter((n) => n.length >= 4);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(sent).not.toContain(name);

    const rows = await prisma.aiCallLog.findMany({ where: { workspaceId: owner.workspaceId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ requestedById: owner.userId, purpose: PATTERN_ABSTRACT_PURPOSE, promptId: PATTERN_ABSTRACT_PURPOSE, tier: 'DEEP', outcome: 'OK', inputTokens: 6_000, outputTokens: 900 });
    expect(r.callIds).toEqual([rows[0].id]);
    const stored = JSON.stringify(rows, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
    for (const name of names) expect(stored).not.toContain(name);
    expect(await prisma.aiSpendReservation.count({ where: { workspaceId: owner.workspaceId } })).toBe(0);
});

it('a confirmed figure below the worst case is 409 ESTIMATE_CHANGED with the new figure, and nothing is sent', async () => {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const api = fakeAnthropic([{ kind: 'text', text: ANSWER }]);
    const req = await confirmedFor(ctx);

    const low = await refusal(abstractPatterns(ctx, { ...req, confirmWorstCaseMicroUsd: req.confirmWorstCaseMicroUsd - 1 }, deps(api)));

    expect(low).toMatchObject({ status: 409, details: { reason: 'ESTIMATE_CHANGED', worstCaseMicroUsd: req.confirmWorstCaseMicroUsd } });
    expect(api.requests).toHaveLength(0);
    expect(await prisma.aiCallLog.count({ where: { workspaceId: owner.workspaceId } })).toBe(0);
});

it('a month that cannot take the window stops the run WORKSPACE_CEILING before it is sent', async () => {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const api = fakeAnthropic([{ kind: 'text', text: ANSWER }]);
    const req = await confirmedFor(ctx);
    process.env.AI_MONTHLY_CEILING_USD_DEFAULT = '0';

    const r = await abstractPatterns(ctx, req, deps(api));

    expect(r).toMatchObject({ outcome: 'NOTHING_SENT', reason: 'WORKSPACE_CEILING' });
    expect(r.patterns).toEqual([]);
    expect(api.requests).toHaveLength(0);
    expect(await prisma.aiCallLog.count({ where: { workspaceId: owner.workspaceId } })).toBe(0);
});

it('a gate that does not mount refuses PATTERN_ABSTRACT_NOT_EVALUATED with no call made (D11)', async () => {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const api = fakeAnthropic([{ kind: 'text', text: ANSWER }]);
    const gate = () => ({ mounted: false as const, reason: 'NO_PASSING_RECORD' as const, detail: 'no record' });

    expect(await refusal(abstractPatterns(ctx, await confirmedFor(ctx), deps(api, { gate })))).toMatchObject({ status: 503, details: { reason: 'PATTERN_ABSTRACT_NOT_EVALUATED', gate: 'NO_PASSING_RECORD' } });
    expect(api.requests).toHaveLength(0);
    expect(await prisma.aiCallLog.count({ where: { workspaceId: owner.workspaceId } })).toBe(0);
});

it('an EDITOR is refused by the key, the refusal audited AUTHZ_DENIED, and nothing is priced or sent', async () => {
    const owner = await createAccount();
    const editor = await createBareUser();
    await addMember(owner.workspaceId, editor.id, 'EDITOR');
    const ctx = workspaceCtx({ userId: editor.id, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, 'EDITOR');
    const api = fakeAnthropic([{ kind: 'text', text: ANSWER }]);
    const denied = () => prisma.auditLog.count({ where: { workspaceId: owner.workspaceId, action: 'AUTHZ_DENIED', actorUserId: editor.id } });

    expect(await refusal(abstractPatterns(ctx, { ...INPUT, confirmWorstCaseMicroUsd: 10 ** 9 }, deps(api)))).toMatchObject({ status: 403 });
    expect(await denied()).toBe(1);
    expect(await refusal(estimatePatternAbstraction(ctx, INPUT))).toMatchObject({ status: 403 });
    expect(await denied()).toBe(2);
    expect(api.requests).toHaveLength(0);
    expect(await prisma.aiCallLog.count({ where: { workspaceId: owner.workspaceId } })).toBe(0);
});

it('in SaaS mode a Free workspace is refused the deep tier the abstraction needs, naming the plan that unlocks it (D58)', async () => {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const api = fakeAnthropic([{ kind: 'text', text: ANSWER }]);
    for (const k of SAAS_KEYS) process.env[k] = TEST_BILLING_ENV[k];

    const wanted = { status: 403, details: { reason: 'PLAN_FEATURE_REQUIRED', feature: 'DEEP_TIER', plan: 'FREE', unlockedBy: 'AUTHOR' } };
    expect(await refusal(abstractPatterns(ctx, { ...INPUT, confirmWorstCaseMicroUsd: 10 ** 9 }, deps(api)))).toMatchObject(wanted);
    expect(await refusal(estimatePatternAbstraction(ctx, INPUT))).toMatchObject(wanted);
    expect(api.requests).toHaveLength(0);
    expect(await prisma.aiCallLog.count({ where: { workspaceId: owner.workspaceId } })).toBe(0);
});
