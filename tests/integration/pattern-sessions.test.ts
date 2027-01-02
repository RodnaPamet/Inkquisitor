/**
 * A story plan's interviews against the real database (Phase 8.4b; D55, D59):
 *
 *   PLAN      a SELECTION of the elements the plan binds and the beats that realize its steps; the PATTERNS generator
 *             words, by code, what a role needs of its element (the role-fields table) and what a beat still lacks,
 *             only where the frontier asks (rule 5); a plan with nothing bound or realized is SCOPE_EMPTY
 *   STEP      a BETWEEN session over the plan's own slot for one unrealized step: between the beats of its neighbour
 *             steps, or after the last placed beat when none is realized; a taken or skipped step, or a book with no
 *             placed beat, is refused by name; the beat accepted from it realizes the step
 *   the pause a plan's feature lost between rounds pauses the session PLAN_PATTERNS, by name; the upgrade resumes it
 *   the rows  a plan's deletion sets the session's plan and step to NULL; the CHECKs hold the session's shape
 */
import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { AppError } from '@/lib/errors/types';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { moveElementInOrder } from '@/app-layer/usecases/bible-order';
import { answerQuestion } from '@/app-layer/usecases/interview-answers';
import { closeRound, nextRound, startInterview } from '@/app-layer/usecases/interviews';
import { closeRoundAndReconcile } from '@/app-layer/usecases/enrichment-reconcile';
import { acceptProposal, listPendingStructure } from '@/app-layer/usecases/enrichment-review';
import { addPattern, bindRole, createPlan, deletePlan, getPlan, setStep } from '@/app-layer/usecases/recombination-plans';
import type { InterviewView } from '@/app-layer/usecases/interview-state';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { stubQuestionEmbedder } from '../helpers/interview';
import { stubReconciler } from '../helpers/enrichment';
import { proposalPlanDeps } from '../helpers/pattern-proposals';
import { TEST_BILLING_ENV } from '../helpers/fake-stripe';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());
jest.setTimeout(120_000);

const planDeps = proposalPlanDeps();
const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };

async function refusal(p: Promise<unknown>): Promise<{ status: number; details: Record<string, unknown> }> {
    try {
        await p;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, details: (err.details ?? {}) as Record<string, unknown> };
        throw err;
    }
    throw new Error('expected a refusal');
}

/** A book with a guide (her role written), a ward and three placed beats. */
async function harbour(ctx: WorkspaceRequestContext) {
    const bookId = (await createBook(ctx, { title: 'The harbour' })).id;
    const vera = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Vera', fields: [{ key: 'role', value: 'The lamp-keeper who knows the channel.' }] })).id;
    const ivo = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ivo' })).id;
    const b1 = (await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'Setting out', fields: [{ key: 'act', value: 'opening' }] })).id;
    const b2 = (await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'The fog', fields: [{ key: 'act', value: 'escalation' }] })).id;
    const b3 = (await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'Coming home', fields: [{ key: 'act', value: 'crisis' }] })).id;
    await moveElementInOrder(ctx, bookId, b1, { baseVersion: 1, after: null, before: null });
    await moveElementInOrder(ctx, bookId, b2, { baseVersion: 1, after: b1, before: null });
    await moveElementInOrder(ctx, bookId, b3, { baseVersion: 1, after: b2, before: null });
    return { bookId, vera, ivo, b1, b2, b3 };
}

/** The warned-ward plan over the book: roles bound and the outer steps realized unless asked otherwise. */
async function warnedPlan(ctx: WorkspaceRequestContext, b: Awaited<ReturnType<typeof harbour>>, opts: { bind?: boolean; realize?: boolean } = {}) {
    const plan = await createPlan(ctx, b.bookId, { title: 'Warned' });
    let { version } = await addPattern(ctx, b.bookId, plan.id, { expectedVersion: plan.version, patternKey: 'FixtureWarnedWard' }, planDeps);
    if (opts.bind !== false) {
        ({ version } = await bindRole(ctx, b.bookId, plan.id, { expectedVersion: version, roleKey: 'p1:guide', elementId: b.vera }));
        ({ version } = await bindRole(ctx, b.bookId, plan.id, { expectedVersion: version, roleKey: 'p1:ward', elementId: b.ivo }));
    }
    if (opts.realize !== false) {
        ({ version } = await setStep(ctx, b.bookId, plan.id, { expectedVersion: version, stepKey: 'p1:led', beatId: b.b1 }));
        ({ version } = await setStep(ctx, b.bookId, plan.id, { expectedVersion: version, stepKey: 'p1:back', beatId: b.b3 }));
    }
    const steps = await prisma.recombinationStep.findMany({ where: { planId: plan.id }, select: { id: true, stepKey: true }, take: 10 });
    return { planId: plan.id, version, stepId: (key: string) => steps.find((s) => s.stepKey === key)!.id };
}

function bodyFor(q: NonNullable<InterviewView['round']>['questions'][number], i: number) {
    return q.kind === 'CHOICE' || q.kind === 'EITHER_OR' ? { choice: q.options![0] } : q.kind === 'SCALE' ? { scale: 3 } : { text: `Answer ${i}: the warning came with the tide.` };
}

async function answerAll(ctx: WorkspaceRequestContext, bookId: string, view: InterviewView) {
    let i = 0;
    for (const q of view.round!.questions) await answerQuestion(ctx, bookId, view.session.id, q.id, bodyFor(q, i++));
}

describe('a PLAN session: what the plan needs of its roles and beats', () => {
    it('asks about the bound elements and the realized beats, in the plan\'s words, only where the frontier asks', async () => {
        const ctx = workspaceCtx(await createAccount());
        const b = await harbour(ctx);
        const { planId } = await warnedPlan(ctx, b);
        const view = await startInterview(ctx, b.bookId, { scope: 'SELECTION', recombinationPlanId: planId, depth: 3, detail: 3, length: { mode: 'ROUNDS', rounds: 3 } }, deps);
        expect(view.session).toMatchObject({ scope: 'SELECTION', recombinationPlanId: planId, patternStepId: null });
        const scope = await prisma.interviewSession.findUniqueOrThrow({ where: { id: view.session.id }, select: { scopeElementIds: true, slotFromPlan: true } });
        expect([...scope.scopeElementIds].sort()).toEqual([b.vera, b.ivo, b.b1, b.b3].sort());
        expect(scope.slotFromPlan).toBe(false);

        const planQuestions = view.round!.questions.filter((q) => q.generator === 'PATTERNS');
        expect(planQuestions.length).toBeGreaterThan(0);
        for (const q of planQuestions) {
            expect(q.kind).toBe('OPEN');
            expect(q.text).toMatch(/story plan/);
            expect(q.targetsFieldKeys).toHaveLength(1);
        }
        // A role's question is of the fields the table names for its kind; Vera's stored role is never asked (rule 5).
        const onVera = planQuestions.filter((q) => q.elementId === b.vera).map((q) => q.targetsFieldKeys[0]);
        expect(onVera.every((k) => ['want', 'need'].includes(k))).toBe(true);
        // (The ladder may deepen a written field; no question asks for it as though it were empty.)
        expect(view.round!.questions.some((q) => q.elementId === b.vera && q.targetsFieldKeys.includes('role') && (q.generator === 'PATTERNS' || q.generator === 'FRONTIER'))).toBe(false);
        // Nothing of the pattern's wording reaches a stored question.
        const stored = await prisma.question.findMany({ where: { sessionId: view.session.id }, select: { generator: true }, take: 100 });
        expect(stored.filter((q) => q.generator === 'PATTERNS')).toHaveLength(planQuestions.length);
    });

    it('is refused SCOPE_EMPTY with nothing bound or realized, and a plan of another book is not found', async () => {
        const ctx = workspaceCtx(await createAccount());
        const b = await harbour(ctx);
        const { planId } = await warnedPlan(ctx, b, { bind: false, realize: false });
        expect(await refusal(startInterview(ctx, b.bookId, { scope: 'SELECTION', recombinationPlanId: planId, depth: 3, detail: 3 }, deps))).toMatchObject({ status: 400, details: { reason: 'SCOPE_EMPTY' } });
        const other = (await createBook(ctx, { title: 'Elsewhere' })).id;
        expect((await refusal(startInterview(ctx, other, { scope: 'SELECTION', recombinationPlanId: planId, depth: 3, detail: 3 }, deps))).status).toBe(404);
        // A plan session names no elements of its own: its scope is the plan's.
        await expect(startInterview(ctx, b.bookId, { scope: 'SELECTION', recombinationPlanId: planId, elementIds: [b.vera], depth: 3, detail: 3 }, deps)).rejects.toBeTruthy();
    });
});

describe('a STEP session: the beat a plan step still needs', () => {
    it('sits between the beats of its neighbour steps, and the beat accepted from it realizes the step', async () => {
        const ctx = workspaceCtx(await createAccount());
        const b = await harbour(ctx);
        const { planId, stepId } = await warnedPlan(ctx, b);
        const view = await startInterview(ctx, b.bookId, { scope: 'BETWEEN', patternStepId: stepId('p1:warned'), depth: 2, detail: 3 }, deps);
        expect(view.session).toMatchObject({ scope: 'BETWEEN', patternStepId: stepId('p1:warned') });
        const row = await prisma.interviewSession.findUniqueOrThrow({ where: { id: view.session.id }, select: { slotAfterElementId: true, slotBeforeElementId: true, slotFromPlan: true, slotAct: true } });
        expect(row).toEqual({ slotAfterElementId: b.b1, slotBeforeElementId: b.b3, slotFromPlan: true, slotAct: 'opening' });
        expect(view.round!.questions.length).toBeGreaterThan(0);

        await answerAll(ctx, b.bookId, view);
        const closed = await closeRoundAndReconcile(ctx, b.bookId, view.session.id, String(view.round!.number), { skipUnanswered: true }, { reconciler: stubReconciler() });
        expect(closed.reconcile).toMatchObject({ status: 'DONE', outcome: 'OK' });
        const beat = (await listPendingStructure(ctx, b.bookId)).proposals.find((p) => p.kind === 'NEW_ELEMENT')!;
        expect(beat).toBeTruthy();
        const made = await acceptProposal(ctx, b.bookId, view.session.id, beat.id, {});
        expect(made.placed).toBe(true);
        const plan = await getPlan(ctx, b.bookId, planId, planDeps);
        expect(plan.steps.find((s) => s.key === 'p1:warned')!.beat?.id).toBe(made.elementId);
        const audit = await prisma.auditLog.findFirstOrThrow({ where: { workspaceId: ctx.workspaceId, entityId: beat.id }, orderBy: { createdAt: 'desc' }, select: { detailsJson: true } });
        expect(audit.detailsJson).toMatchObject({ patternStepId: stepId('p1:warned'), stepRealized: true });

        // Taken now: a second session for it is refused by name.
        expect(await refusal(startInterview(ctx, b.bookId, { scope: 'BETWEEN', patternStepId: stepId('p1:warned'), depth: 2, detail: 3 }, deps))).toMatchObject({ status: 409, details: { reason: 'STEP_TAKEN' } });
    });

    it('with no neighbour step realized, goes after the last placed beat, a slot with one end', async () => {
        const ctx = workspaceCtx(await createAccount());
        const b = await harbour(ctx);
        const { stepId } = await warnedPlan(ctx, b, { realize: false });
        const view = await startInterview(ctx, b.bookId, { scope: 'BETWEEN', patternStepId: stepId('p1:warned'), depth: 2, detail: 3 }, deps);
        const row = await prisma.interviewSession.findUniqueOrThrow({ where: { id: view.session.id }, select: { slotAfterElementId: true, slotBeforeElementId: true, slotFromPlan: true } });
        expect(row).toEqual({ slotAfterElementId: b.b3, slotBeforeElementId: null, slotFromPlan: true });
        expect(view.session.slot).toMatchObject({ afterElementId: b.b3, beforeElementId: null });
        expect(view.round!.questions.length).toBeGreaterThan(0);
        expect(view.round!.questions.every((q) => q.elementId === b.b3)).toBe(true);
    });

    it('refuses a book with no placed beat, a skipped step and a step that is not found', async () => {
        const ctx = workspaceCtx(await createAccount());
        const bookId = (await createBook(ctx, { title: 'Empty order' })).id;
        const vera = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Vera' })).id;
        const ivo = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Ivo' })).id;
        const plan = await createPlan(ctx, bookId, { title: 'Bare' });
        let { version } = await addPattern(ctx, bookId, plan.id, { expectedVersion: plan.version, patternKey: 'FixtureWarnedWard' }, planDeps);
        ({ version } = await bindRole(ctx, bookId, plan.id, { expectedVersion: version, roleKey: 'p1:guide', elementId: vera }));
        ({ version } = await bindRole(ctx, bookId, plan.id, { expectedVersion: version, roleKey: 'p1:ward', elementId: ivo }));
        const steps = await prisma.recombinationStep.findMany({ where: { planId: plan.id }, select: { id: true, stepKey: true }, take: 10 });
        const warned = steps.find((s) => s.stepKey === 'p1:warned')!.id;
        expect(await refusal(startInterview(ctx, bookId, { scope: 'BETWEEN', patternStepId: warned, depth: 2, detail: 3 }, deps))).toMatchObject({ status: 409, details: { reason: 'STEP_SLOT_EMPTY' } });
        await setStep(ctx, bookId, plan.id, { expectedVersion: version, stepKey: 'p1:warned', beatId: null, skipped: true });
        expect(await refusal(startInterview(ctx, bookId, { scope: 'BETWEEN', patternStepId: warned, depth: 2, detail: 3 }, deps))).toMatchObject({ status: 409, details: { reason: 'STEP_SKIPPED' } });
        expect((await refusal(startInterview(ctx, bookId, { scope: 'BETWEEN', patternStepId: 'c00000000000000000000000', depth: 2, detail: 3 }, deps))).status).toBe(404);
    });
});

describe('the rows', () => {
    it('a plan\'s deletion sets the session\'s plan and step to NULL, and the session stays', async () => {
        const ctx = workspaceCtx(await createAccount());
        const b = await harbour(ctx);
        const { planId, stepId } = await warnedPlan(ctx, b);
        const planView = await startInterview(ctx, b.bookId, { scope: 'SELECTION', recombinationPlanId: planId, depth: 2, detail: 3 }, deps);
        const stepView = await startInterview(ctx, b.bookId, { scope: 'BETWEEN', patternStepId: stepId('p1:warned'), depth: 2, detail: 3 }, deps);
        const { version } = await getPlan(ctx, b.bookId, planId, planDeps);
        await deletePlan(ctx, b.bookId, planId, version);
        const rows = await prisma.interviewSession.findMany({ where: { id: { in: [planView.session.id, stepView.session.id] } }, select: { id: true, recombinationPlanId: true, patternStepId: true, slotFromPlan: true }, take: 2 });
        expect(rows.find((r) => r.id === planView.session.id)).toMatchObject({ recombinationPlanId: null, patternStepId: null });
        expect(rows.find((r) => r.id === stepView.session.id)).toMatchObject({ recombinationPlanId: null, patternStepId: null, slotFromPlan: true });
    });

    it('the CHECKs hold a plan to a SELECTION, a step to a plan slot, and a slot of one end to a plan', async () => {
        const ctx = workspaceCtx(await createAccount());
        const b = await harbour(ctx);
        const { planId, stepId } = await warnedPlan(ctx, b);
        const selection = await startInterview(ctx, b.bookId, { scope: 'SELECTION', recombinationPlanId: planId, depth: 2, detail: 3 }, deps);
        const between = await startInterview(ctx, b.bookId, { scope: 'BETWEEN', patternStepId: stepId('p1:warned'), depth: 2, detail: 3 }, deps);
        const write = (id: string, data: Record<string, unknown>) => runWithoutRls({ reason: 'test' }, (db) => db.interviewSession.update({ where: { id }, data }));
        await expect(write(selection.session.id, { patternStepId: stepId('p1:warned') })).rejects.toThrow(/InterviewSession_pattern_shape|check constraint/);
        await expect(write(between.session.id, { slotFromPlan: false })).rejects.toThrow(/check constraint|InterviewSession_(pattern|slot)_shape/);
        await expect(write(between.session.id, { slotBeforeElementId: null, slotAfterElementId: null })).rejects.toThrow(/InterviewSession_slot_shape|check constraint/);
        await expect(write(selection.session.id, { slotFromPlan: true })).rejects.toThrow(/InterviewSession_slot_shape|check constraint/);
    });
});

const SAAS_KEYS = Object.keys(TEST_BILLING_ENV).filter((k) => k !== 'NODE_ENV') as Array<Exclude<keyof typeof TEST_BILLING_ENV, 'NODE_ENV'>>;

async function setPlan(workspaceId: string, plan: 'FREE' | 'AUTHOR' | 'PRO'): Promise<void> {
    await runWithoutRls({ reason: 'test' }, (db) =>
        db.billingAccount.upsert({ where: { workspaceId }, create: { workspaceId, plan, status: plan === 'FREE' ? 'NONE' : 'ACTIVE' }, update: { plan } }),
    );
}

describe('the pause: a plan\'s feature lost between rounds (SaaS mode)', () => {
    beforeAll(() => {
        for (const k of SAAS_KEYS) process.env[k] = TEST_BILLING_ENV[k];
    });
    afterAll(() => {
        for (const k of SAAS_KEYS) delete process.env[k];
    });

    it('pauses the next round PLAN_PATTERNS, by name, writing nothing more; the upgrade resumes it', async () => {
        const ctx = workspaceCtx(await createAccount());
        await setPlan(ctx.workspaceId, 'AUTHOR');
        const b = await harbour(ctx);
        const { planId } = await warnedPlan(ctx, b);
        const view = await startInterview(ctx, b.bookId, { scope: 'SELECTION', recombinationPlanId: planId, depth: 3, detail: 3, length: { mode: 'ROUNDS', rounds: 6 } }, deps);
        await setPlan(ctx.workspaceId, 'FREE');
        await answerAll(ctx, b.bookId, view);
        const closed = await closeRound(ctx, b.bookId, view.session.id, String(view.round!.number), { skipUnanswered: true });
        const HELD = { status: 'PAUSED', stopReason: 'QUESTION_BUDGET', stopDetail: { limit: 'PLAN_PATTERNS', plan: 'FREE', unlockedBy: 'AUTHOR' } };
        expect(closed.session).toMatchObject(HELD);
        const rounds = await prisma.interviewRound.count({ where: { sessionId: view.session.id } });
        expect((await nextRound(ctx, b.bookId, view.session.id, deps)).session).toMatchObject(HELD);
        expect(await prisma.interviewRound.count({ where: { sessionId: view.session.id } })).toBe(rounds);

        await setPlan(ctx.workspaceId, 'AUTHOR');
        const resumed = await nextRound(ctx, b.bookId, view.session.id, deps);
        expect(resumed.session.status).toBe('ACTIVE');
        expect(resumed.round!.questions.length).toBeGreaterThan(0);
    });
});
