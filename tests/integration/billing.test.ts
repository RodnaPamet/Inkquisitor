/**
 * PLANS, BILLING AND METERING against a real database (Phase 7.1, D43), through the product's own usecases and the
 * real Stripe SDK over a scripted fetch (`tests/helpers/fake-stripe.ts`; no test reaches Stripe):
 *
 *   - two workspaces on different plans: the book limit, the export, stress-test and panel gates, each refused 403 with
 *     its named code and the plan that unlocks it, and the paid workspace let through
 *   - the meter: a round asks no more than the month has left, the session then PAUSES (QUESTION_BUDGET, the plan's
 *     month), a new session is refused PLAN_LIMIT_EXCEEDED, and concurrent grants never pass the allowance
 *   - the webhook: a signed checkout applies the plan and its ceiling and is audited; a replay changes nothing; a bad
 *     signature is refused; a stale event about a replaced subscription changes nothing; an outage writes nothing
 *   - a mid-flight downgrade (owner decision 2026-12-05): each new round asks the plan again — the book still writable,
 *     the panel, a stress test's session's deep tier — and pauses the session naming what is missing; a round already
 *     claimed finishes and saves
 *   - a downgrade lowers the workspace's ceiling for the current month at once, the spend standing
 *   - app_user cannot write a plan; self-hosted mode is the top plan for everyone and has no webhook
 */
import { randomBytes } from 'node:crypto';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { AppError } from '@/lib/errors/types';
import { createBook, deleteBook, restoreBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { answerQuestion } from '@/app-layer/usecases/interview-answers';
import { closeRound, nextRound, startInterview } from '@/app-layer/usecases/interviews';
import { requestExport } from '@/app-layer/usecases/exports';
import { exportBiblePdf } from '@/app-layer/usecases/bible-export';
import { executeStressTest, getStressTest, getStressTestPage, startStressTest } from '@/app-layer/usecases/stress-tests';
import { getBillingPage, getPaymentNotice, getUsageMeter, openPortal, setWritableBooks, startCheckout } from '@/app-layer/usecases/billing';
import { handleStripeWebhook } from '@/app-layer/usecases/stripe-webhook';
import { questionAllowance } from '@/app-layer/usecases/entitlements';
import { workspaceCeilingMicroUsd } from '@/app-layer/usecases/workspace-ceiling';
import { modelBudgetState, resolveShareIn } from '@/app-layer/usecases/model-calls';
import { nightShareFor } from '@/app-layer/usecases/night-share';
import { backfillMonthlyShare, backfillShare } from '@/app-layer/usecases/bible-facts';
import { UsageRepository } from '@/app-layer/repositories/billing.repository';
import { periodStartOf } from '@/lib/ai/call-record';
import { PANEL_PERSONA_KEYS } from '@/lib/interview/vocabulary';
import type { InterviewView } from '@/app-layer/usecases/interview-state';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { stubQuestionEmbedder } from '../helpers/interview';
import { FakeStripe, signedEvent, subscriptionObject, TEST_BILLING_ENV, TEST_PRICE_AUTHOR, TEST_PRICE_PRO } from '../helpers/fake-stripe';
import { addMember, collaboratorScope, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';
import { permissionsFor } from '@/lib/permissions';
import { COLLABORATOR_KINDS } from '@/lib/collaboration/vocabulary';
import { MOUNTED, runStressTest, scriptedTester } from '../helpers/interrogation';
import { setFakeApiKey } from '../helpers/fake-anthropic';

afterAll(() => prisma.$disconnect());
jest.setTimeout(120_000);

const SAAS_KEYS = Object.keys(TEST_BILLING_ENV).filter((k) => k !== 'NODE_ENV') as Array<Exclude<keyof typeof TEST_BILLING_ENV, 'NODE_ENV'>>;

function saasMode(): void {
    for (const k of SAAS_KEYS) process.env[k] = TEST_BILLING_ENV[k];
}
function selfHosted(): void {
    for (const k of SAAS_KEYS) delete process.env[k];
}

async function refusal(p: Promise<unknown>): Promise<{ status: number; details: Record<string, unknown> }> {
    try {
        await p;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, details: (err.details ?? {}) as Record<string, unknown> };
        throw err;
    }
    throw new Error('expected a refusal');
}

/** A plan written as the billing usecases write it (outside row-level security; app_user may not). */
async function setPlan(workspaceId: string, plan: 'FREE' | 'AUTHOR' | 'PRO', ceilingMicroUsd: number | null = null): Promise<void> {
    await runWithoutRls({ reason: 'test' }, (db) =>
        db.billingAccount.upsert({
            where: { workspaceId },
            create: { workspaceId, plan, status: plan === 'FREE' ? 'NONE' : 'ACTIVE', aiCeilingMicroUsd: ceilingMicroUsd === null ? null : BigInt(ceilingMicroUsd) },
            update: { plan, aiCeilingMicroUsd: ceilingMicroUsd === null ? null : BigInt(ceilingMicroUsd) },
        }),
    );
}

async function setUsed(workspaceId: string, questions: number): Promise<void> {
    const periodStart = periodStartOf(new Date());
    await runWithoutRls({ reason: 'test' }, (db) =>
        db.usageMonth.upsert({ where: { workspaceId_periodStart: { workspaceId, periodStart } }, create: { workspaceId, periodStart, questionsGenerated: questions }, update: { questionsGenerated: questions } }),
    );
}

async function fresh(plan: 'FREE' | 'AUTHOR' | 'PRO' | null = null) {
    const ctx = workspaceCtx(await createAccount());
    if (plan) await setPlan(ctx.workspaceId, plan);
    return ctx;
}

function bodyFor(q: NonNullable<InterviewView['round']>['questions'][number], i: number) {
    return q.kind === 'CHOICE' || q.kind === 'EITHER_OR' ? { choice: q.options![0] } : q.kind === 'SCALE' ? { scale: 3 } : { text: `Answer ${i}: she keeps the tide table by lamplight.` };
}

async function answerAndClose(ctx: WorkspaceRequestContext, bookId: string, view: InterviewView): Promise<InterviewView> {
    let i = 0;
    for (const q of view.round!.questions) await answerQuestion(ctx, bookId, view.session.id, q.id, bodyFor(q, i++));
    return closeRound(ctx, bookId, view.session.id, String(view.round!.number), { skipUnanswered: true });
}

describe('SaaS mode: two workspaces on different plans', () => {
    beforeAll(saasMode);
    afterAll(selfHosted);

    it('the book limit: FREE holds one book (a restore counts too); PRO holds more', async () => {
        const free = await fresh();
        const first = await createBook(free, { title: 'One' });
        const refused = await refusal(createBook(free, { title: 'Two' }));
        expect(refused).toMatchObject({ status: 403, details: { reason: 'PLAN_LIMIT_EXCEEDED', limit: 'BOOKS', plan: 'FREE', allows: 1, current: 1, unlockedBy: 'AUTHOR' } });
        await deleteBook(free, first.id);
        const second = await createBook(free, { title: 'Two' });
        expect(await refusal(restoreBook(free, first.id))).toMatchObject({ status: 403, details: { reason: 'PLAN_LIMIT_EXCEEDED', limit: 'BOOKS' } });
        expect(second.id).toBeTruthy();

        const pro = await fresh('PRO');
        for (const t of ['A', 'B', 'C']) await createBook(pro, { title: t });
        expect(await prisma.book.count({ where: { workspaceId: pro.workspaceId } })).toBe(3);
    });

    it('the gates: exports, the bible PDF, the stress test and the panel name the plan that unlocks them', async () => {
        const free = await fresh();
        const book = await createBook(free, { title: 'Gated' });
        expect(await refusal(requestExport(free, book.id, { kind: 'EPUB' }, { enqueue: async () => undefined }))).toMatchObject({
            status: 403,
            details: { reason: 'PLAN_FEATURE_REQUIRED', feature: 'EXPORTS_ALL', plan: 'FREE', unlockedBy: 'AUTHOR' },
        });
        // The Markdown manuscript is every plan's: past the gate, the empty book is the refusal.
        expect(await refusal(requestExport(free, book.id, { kind: 'MANUSCRIPT_MARKDOWN' }, { enqueue: async () => undefined }))).toMatchObject({ status: 409, details: { reason: 'EMPTY_MANUSCRIPT' } });
        expect(await refusal(exportBiblePdf(free, book.id))).toMatchObject({ status: 403, details: { feature: 'EXPORTS_ALL' } });
        // A game's Markdown design document is every plan's too (owner, 2026-12-30): past the gate, the empty game is the
        // refusal. Its Word and PDF forms and the spec are a paid plan's.
        const freeGames = await fresh();
        const game = await createBook(freeGames, { title: 'Gated game', medium: 'GAME' });
        expect(await refusal(requestExport(freeGames, game.id, { kind: 'GDD_MARKDOWN' }, { enqueue: async () => undefined }))).toMatchObject({ status: 409, details: { reason: 'EMPTY_GAME' } });
        for (const kind of ['GDD_DOCX', 'GDD_PDF', 'GAME_SPEC_JSON']) {
            expect(await refusal(requestExport(freeGames, game.id, { kind }, { enqueue: async () => undefined }))).toMatchObject({ status: 403, details: { reason: 'PLAN_FEATURE_REQUIRED', feature: 'EXPORTS_ALL', plan: 'FREE', unlockedBy: 'AUTHOR' } });
        }
        expect(await refusal(startStressTest(free, book.id, { confirmWorstCaseMicroUsd: 1 }))).toMatchObject({ status: 403, details: { feature: 'STRESS_TEST', unlockedBy: 'PRO' } });
        const author = await fresh('AUTHOR');
        const authorBook = await createBook(author, { title: 'Author' });
        expect(await refusal(startStressTest(author, authorBook.id, { confirmWorstCaseMicroUsd: 1 }))).toMatchObject({ status: 403, details: { feature: 'STRESS_TEST', plan: 'AUTHOR', unlockedBy: 'PRO' } });
        await createElement(free, book.id, { kind: 'CHARACTER', name: 'Wren Holt' });
        expect(await refusal(startInterview(free, book.id, { scope: 'BOOK', personaKeys: [...PANEL_PERSONA_KEYS] }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder }))).toMatchObject({
            status: 403,
            details: { feature: 'PANEL', unlockedBy: 'PRO' },
        });
    });

    it('#99: a stress test confirmed on Pro and run after a downgrade stops by name, calling nothing and charging nothing', async () => {
        const ctx = await fresh('PRO');
        const book = await createBook(ctx, { title: 'Downgraded' });
        await createElement(ctx, book.id, { kind: 'CHARACTER', name: 'Wren Holt', summary: 'A lighthouse keeper who keeps the tide table.' });
        const undo = setFakeApiKey();
        try {
            const page = await getStressTestPage(ctx, book.id, { gate: MOUNTED });
            const queued: string[] = [];
            await startStressTest(ctx, book.id, { confirmWorstCaseMicroUsd: page.estimate!.worstMicroUsd }, { gate: MOUNTED, enqueue: async (p) => void queued.push(p.stressTestId) });
            await setPlan(ctx.workspaceId, 'AUTHOR');
            const seen: unknown[] = [];
            const r = await executeStressTest({ workspaceId: ctx.workspaceId, stressTestId: queued[0] }, { gate: MOUNTED, charge: () => undefined, tester: scriptedTester({ weakPoints: [] }, seen as never) });
            expect(r.outcome).toBe('PLAN_EXCLUDES_STRESS_TEST');
            expect(seen).toHaveLength(0);
            const row = await prisma.stressTest.findUniqueOrThrow({ where: { id: queued[0] } });
            expect(row).toMatchObject({ status: 'STOPPED', outcome: 'PLAN_EXCLUDES_STRESS_TEST' });
            expect(await prisma.aiCallLog.count({ where: { workspaceId: ctx.workspaceId } })).toBe(0);
            expect((await UsageRepository.month(prisma, ctx.workspaceId, periodStartOf(new Date()))).deepSessions).toBe(0);
        } finally {
            undo();
        }
        // On a plan that still includes it, the run is one deep session of the month.
        const kept = await fresh('PRO');
        const keptBook = await createBook(kept, { title: 'Kept' });
        await createElement(kept, keptBook.id, { kind: 'CHARACTER', name: 'Wren Holt', summary: 'A lighthouse keeper who keeps the tide table.' });
        expect((await runStressTest(kept, keptBook.id, { tester: scriptedTester({ weakPoints: [] }) })).outcome).not.toBe('PLAN_EXCLUDES_STRESS_TEST');
        expect((await UsageRepository.month(prisma, kept.workspaceId, periodStartOf(new Date()))).deepSessions).toBe(1);
    });

    it('the meter: a round asks what the month has left, the session pauses on the plan, a new one is refused; an upgrade resumes it', async () => {
        const ctx = await fresh();
        const bookId = (await createBook(ctx, { title: 'Metered' })).id;
        const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Wren Holt' })).id;
        await setUsed(ctx.workspaceId, 148);
        const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
        const view = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId, depth: 3, detail: 3, length: { mode: 'ROUNDS', rounds: 4 } }, deps);
        expect(view.round!.questions).toHaveLength(2);
        expect((await getUsageMeter(ctx)).questions).toEqual({ used: 150, allowance: 150, remaining: 0 });
        const after = await answerAndClose(ctx, bookId, view);
        expect(after.session).toMatchObject({ status: 'PAUSED', stopReason: 'QUESTION_BUDGET', stopDetail: { limit: 'PLAN_QUESTIONS', plan: 'FREE', allowance: 150, used: 150 } });
        // Asked again while still spent: nothing more is asked, nothing counted.
        const again = await nextRound(ctx, bookId, view.session.id, deps);
        expect(again.session).toMatchObject({ status: 'PAUSED', stopReason: 'QUESTION_BUDGET' });
        expect(await refusal(startInterview(ctx, bookId, { scope: 'ELEMENT', elementId }, deps))).toMatchObject({
            status: 403,
            details: { reason: 'PLAN_LIMIT_EXCEEDED', limit: 'QUESTIONS_PER_MONTH', plan: 'FREE', allows: 150, current: 150, unlockedBy: 'AUTHOR' },
        });
        // The plan moves (as the webhook moves it): the paused session resumes, and counts on.
        await setPlan(ctx.workspaceId, 'AUTHOR');
        const resumed = await nextRound(ctx, bookId, view.session.id, deps);
        expect(resumed.session.status).toBe('ACTIVE');
        expect(resumed.round!.questions.length).toBeGreaterThan(0);
        expect((await getUsageMeter(ctx)).questions.used).toBe(150 + resumed.round!.questions.length);
    });

    it('mid-flight downgrade: a round already claimed finishes; the next one pauses PLAN_PANEL, by name, writing nothing more; an upgrade resumes it', async () => {
        const ctx = await fresh('PRO');
        const bookId = (await createBook(ctx, { title: 'Panel' })).id;
        const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Wren Holt' })).id;
        const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
        const view = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId, depth: 3, detail: 3, personaKeys: [...PANEL_PERSONA_KEYS], length: { mode: 'ROUNDS', rounds: 6 } }, deps);
        const first = await answerAndClose(ctx, bookId, view);
        expect(first.session.status).toBe('ACTIVE');

        // The plan moves while round 2 is being worded (claimed on Pro): the round finishes and its questions are saved.
        const inner = fakeGenerator();
        let moved = false;
        const downgrading = {
            calls: inner.calls,
            unavailableReason: inner.unavailableReason,
            async generateCandidates(request: Parameters<typeof inner.generateCandidates>[0]) {
                if (!moved) {
                    moved = true;
                    await setPlan(ctx.workspaceId, 'AUTHOR');
                }
                return inner.generateCandidates(request);
            },
        };
        const second = await nextRound(ctx, bookId, view.session.id, { generator: downgrading, embedder: stubQuestionEmbedder });
        expect(moved).toBe(true);
        expect(second.session.status).toBe('ACTIVE');
        expect(second.round!.questions.length).toBeGreaterThan(0);

        // The next round asks the plan again: the panel is Pro's, so the session pauses, naming it.
        const closed = await answerAndClose(ctx, bookId, second);
        const HELD = { status: 'PAUSED', stopReason: 'QUESTION_BUDGET', stopDetail: { limit: 'PLAN_PANEL', plan: 'AUTHOR', unlockedBy: 'PRO' } };
        expect(closed.session).toMatchObject(HELD);
        const rounds = await prisma.interviewRound.count({ where: { sessionId: view.session.id } });
        const ended = await prisma.auditLog.count({ where: { workspaceId: ctx.workspaceId, action: 'INTERVIEW_ENDED' } });
        const again = await nextRound(ctx, bookId, view.session.id, deps);
        expect(again.session).toMatchObject(HELD);
        expect(await prisma.interviewRound.count({ where: { sessionId: view.session.id } })).toBe(rounds);
        expect(await prisma.auditLog.count({ where: { workspaceId: ctx.workspaceId, action: 'INTERVIEW_ENDED' } })).toBe(ended);

        await setPlan(ctx.workspaceId, 'PRO');
        const resumed = await nextRound(ctx, bookId, view.session.id, deps);
        expect(resumed.session.status).toBe('ACTIVE');
        expect(resumed.round!.questions.length).toBeGreaterThan(0);
    });

    it('mid-flight downgrade: a stress test’s session pauses PLAN_DEEP_TIER on a plan without the deep tier, and none starts there', async () => {
        const ctx = await fresh('PRO');
        const bookId = (await createBook(ctx, { title: 'Stressed' })).id;
        const wrenId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Wren Holt', summary: 'A lighthouse keeper who keeps the tide table.' })).id;
        const r = await runStressTest(ctx, bookId, {
            tester: scriptedTester((blocks: ReadonlyArray<{ label: string; text: string }>) => {
                const line = blocks.flatMap((b) => b.text.split('\n')).find((l) => l.includes('Wren Holt'))!;
                return { weakPoints: [{ kind: 'COSTLESS_PROTAGONIST', title: 'What Wren risks', questions: ['What does Wren stand to lose?'], cites: [/^([EFTP]\d+)\./.exec(line)![1]] }] };
            }),
        });
        const test = await getStressTest(ctx, bookId, r.id);
        expect(test.sessionElementIds).toEqual([wrenId]);
        const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
        const input = { scope: 'SELECTION', elementIds: test.sessionElementIds, relationIds: [], stressTestId: r.id, depth: 3, detail: 3, length: { mode: 'ROUNDS', rounds: 6 } };
        const view = await startInterview(ctx, bookId, input, deps);
        await setPlan(ctx.workspaceId, 'FREE');
        const closed = await answerAndClose(ctx, bookId, view);
        expect(closed.session).toMatchObject({ status: 'PAUSED', stopReason: 'QUESTION_BUDGET', stopDetail: { limit: 'PLAN_DEEP_TIER', plan: 'FREE', unlockedBy: 'AUTHOR' } });
        expect(await refusal(startInterview(ctx, bookId, input, deps))).toMatchObject({ status: 403, details: { reason: 'PLAN_FEATURE_REQUIRED', feature: 'DEEP_TIER', plan: 'FREE', unlockedBy: 'AUTHOR' } });
        // The Author plan has the deep tier: the session resumes.
        await setPlan(ctx.workspaceId, 'AUTHOR');
        const resumed = await nextRound(ctx, bookId, view.session.id, deps);
        expect(resumed.session.status).toBe('ACTIVE');
    });

    it('mid-flight downgrade: a book now read-only pauses its session BOOK_READ_ONLY instead of refusing the next round; made writable, it resumes', async () => {
        const ctx = await fresh('PRO');
        const bookId = (await createBook(ctx, { title: 'Held' })).id;
        const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Wren Holt' })).id;
        const other = await createBook(ctx, { title: 'Chosen' });
        const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };
        const view = await startInterview(ctx, bookId, { scope: 'ELEMENT', elementId, depth: 3, detail: 3, length: { mode: 'ROUNDS', rounds: 6 } }, deps);
        const first = await answerAndClose(ctx, bookId, view);
        expect(first.session.status).toBe('ACTIVE');
        await setPlan(ctx.workspaceId, 'FREE');
        await setWritableBooks(ctx, { bookIds: [other.id] });
        const rounds = await prisma.interviewRound.count({ where: { sessionId: view.session.id } });
        const held = await nextRound(ctx, bookId, view.session.id, deps);
        expect(held.session).toMatchObject({ status: 'PAUSED', stopReason: 'QUESTION_BUDGET', stopDetail: { limit: 'BOOK_READ_ONLY', plan: 'FREE', allows: 1, current: 2, unlockedBy: 'AUTHOR' } });
        expect(await prisma.interviewRound.count({ where: { sessionId: view.session.id } })).toBe(rounds);
        await setWritableBooks(ctx, { bookIds: [bookId] });
        const resumed = await nextRound(ctx, bookId, view.session.id, deps);
        expect(resumed.session.status).toBe('ACTIVE');
        expect(resumed.round!.questions.length).toBeGreaterThan(0);
    });

    it('a QUESTIONS session asking for more than the month has left is refused before anything is written', async () => {
        const ctx = await fresh();
        const bookId = (await createBook(ctx, { title: 'Too many' })).id;
        const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Wren Holt' })).id;
        await setUsed(ctx.workspaceId, 140);
        const before = await prisma.interviewSession.count({ where: { workspaceId: ctx.workspaceId } });
        expect(await refusal(startInterview(ctx, bookId, { scope: 'ELEMENT', elementId, length: { mode: 'QUESTIONS', questions: 20 } }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder }))).toMatchObject({
            status: 403,
            details: { reason: 'PLAN_LIMIT_EXCEEDED', limit: 'QUESTIONS_PER_MONTH' },
        });
        expect(await prisma.interviewSession.count({ where: { workspaceId: ctx.workspaceId } })).toBe(before);
    });

    it('concurrent grants never pass the allowance: the month row is the lock', async () => {
        const ctx = await fresh();
        await setUsed(ctx.workspaceId, 140);
        const periodStart = periodStartOf(new Date());
        const grants = await Promise.all(
            Array.from({ length: 8 }, () => runInWorkspaceContext(ctx, (db) => UsageRepository.reserveQuestions(db, ctx.workspaceId, periodStart, 150, 3))),
        );
        expect(grants.reduce((n, g) => n + g.granted, 0)).toBe(10);
        expect((await runInWorkspaceContext(ctx, (db) => questionAllowance(db, ctx.workspaceId))).used).toBe(150);
    });

    it('app_user reads its plan and writes none of it; a counter never goes down', async () => {
        const ctx = await fresh('AUTHOR');
        await expect(runInWorkspaceContext(ctx, (db) => db.billingAccount.update({ where: { workspaceId: ctx.workspaceId }, data: { plan: 'PRO' } }))).rejects.toThrow();
        expect((await prisma.billingAccount.findUnique({ where: { workspaceId: ctx.workspaceId } }))!.plan).toBe('AUTHOR');
        await setUsed(ctx.workspaceId, 5);
        await expect(
            runInWorkspaceContext(ctx, (db) => db.usageMonth.update({ where: { workspaceId_periodStart: { workspaceId: ctx.workspaceId, periodStart: periodStartOf(new Date()) } }, data: { questionsGenerated: 0 } })),
        ).rejects.toThrow(/USAGE_MONTH_MONOTONE/);
    });

    it('another workspace’s account is invisible', async () => {
        const a = await fresh('PRO');
        const b = await fresh();
        expect(await runInWorkspaceContext(b, (db) => db.billingAccount.findMany({ where: { workspaceId: a.workspaceId }, take: 1 }))).toEqual([]);
    });
});

describe('SaaS mode: checkout, the portal and the webhook', () => {
    beforeAll(saasMode);
    afterAll(selfHosted);

    async function checkedOut(fake: FakeStripe) {
        const ctx = await fresh();
        const deps = { gateway: () => fake.gateway() };
        const { url } = await startCheckout(ctx, { plan: 'PRO', baseUrl: 'https://app.test' }, deps);
        expect(url).toMatch(/^https:\/\/checkout\.stripe\.test\//);
        const account = await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } });
        expect(account).toMatchObject({ plan: 'FREE', status: 'NONE', stripeSubscriptionId: null });
        return { ctx, customer: account.stripeCustomerId!, deps };
    }

    const auditRows = (workspaceId: string) => prisma.auditLog.findMany({ where: { workspaceId, action: { startsWith: 'BILLING_' } }, orderBy: { createdAt: 'asc' }, take: 50 });

    it('a signed checkout applies the plan, its ceiling and the period; a replay changes nothing; a bad signature is refused', async () => {
        const fake = new FakeStripe();
        const { ctx, customer, deps } = await checkedOut(fake);
        const sub = `sub_${randomBytes(6).toString('hex')}`;
        fake.subscriptions.set(sub, subscriptionObject({ id: sub, customer, status: 'active', price: TEST_PRICE_PRO, periodEnd: 1_900_000_000 }));
        const evt = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'checkout.session.completed', object: { id: 'cs_1', object: 'checkout.session', customer, subscription: sub, client_reference_id: ctx.workspaceId } });
        expect(await handleStripeWebhook(evt.payload, evt.signature, deps)).toEqual({ outcome: 'APPLIED' });
        expect(await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).toMatchObject({
            plan: 'PRO',
            status: 'ACTIVE',
            stripeSubscriptionId: sub,
            aiCeilingMicroUsd: BigInt(100_000_000),
            currentPeriodEnd: new Date(1_900_000_000_000),
        });
        const rows = await auditRows(ctx.workspaceId);
        expect(rows.map((r) => r.action)).toEqual(['BILLING_CHECKOUT_STARTED', 'BILLING_PLAN_CHANGED']);
        expect(rows[1].detailsJson).toMatchObject({ fromPlan: 'FREE', toPlan: 'PRO', eventType: 'checkout.session.completed' });
        expect(JSON.stringify(rows.map((r) => r.detailsJson))).not.toMatch(/cus_|@/);

        // A replay: the event id is held, nothing moves, no row is written.
        expect(await handleStripeWebhook(evt.payload, evt.signature, deps)).toEqual({ outcome: 'REPLAY' });
        expect((await auditRows(ctx.workspaceId)).length).toBe(2);

        // A body that is not what was signed, or no signature.
        expect(await refusal(handleStripeWebhook(evt.payload.replace(sub, 'sub_forged'), evt.signature, deps))).toMatchObject({ status: 400, details: { reason: 'INVALID_SIGNATURE' } });
        expect(await refusal(handleStripeWebhook(evt.payload, null, deps))).toMatchObject({ status: 400, details: { reason: 'INVALID_SIGNATURE' } });

        // The portal now opens on the customer; a second checkout is refused (the plan changes in the portal).
        expect((await openPortal(ctx, { baseUrl: 'https://app.test' }, deps)).url).toMatch(/^https:\/\/billing\.stripe\.test\//);
        expect(await refusal(startCheckout(ctx, { plan: 'AUTHOR', baseUrl: 'https://app.test' }, deps))).toMatchObject({ status: 409, details: { reason: 'SUBSCRIPTION_ACTIVE' } });
    });

    it('one open Checkout session a workspace: a second checkout returns it, under the account’s lock; another plan replaces it; a completed one refuses', async () => {
        const fake = new FakeStripe();
        const ctx = await fresh();
        const deps = { gateway: () => fake.gateway() };
        const opened = () => fake.requests.filter((r) => r.method === 'POST' && r.path === '/v1/checkout/sessions').length;
        // Two at once, for a workspace with no customer yet: one session is opened, and both are sent to it.
        const [a, b] = await Promise.all([startCheckout(ctx, { plan: 'PRO', baseUrl: 'https://app.test' }, deps), startCheckout(ctx, { plan: 'PRO', baseUrl: 'https://app.test' }, deps)]);
        expect(opened()).toBe(1);
        expect(a.url).toBe(b.url);
        expect([a.reused, b.reused].sort()).toEqual([false, true]);
        const stored = await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } });
        const [sessionId] = [...fake.checkoutSessions.keys()];
        expect(stored).toMatchObject({ checkoutSessionId: sessionId, checkoutSessionPlan: 'PRO' });
        expect(stored.checkoutSessionExpiresAt!.getTime()).toBe((fake.checkoutSessions.get(sessionId)!.expires_at as number) * 1000);
        const started = await prisma.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, action: 'BILLING_CHECKOUT_STARTED' }, take: 5 });
        expect(started.map((r) => (r.detailsJson as { reused: boolean }).reused).sort()).toEqual([false, true]);

        // Asked again later: the same page, still nothing new at Stripe.
        expect(await startCheckout(ctx, { plan: 'PRO', baseUrl: 'https://app.test' }, deps)).toEqual({ url: a.url, reused: true });
        expect(opened()).toBe(1);

        // Another plan: the open session is expired first, so one stays open.
        const author = await startCheckout(ctx, { plan: 'AUTHOR', baseUrl: 'https://app.test' }, deps);
        expect(author.reused).toBe(false);
        expect(fake.checkoutSessions.get(sessionId)!.status).toBe('expired');
        expect([...fake.checkoutSessions.values()].filter((x) => x.status === 'open')).toHaveLength(1);
        const second = (await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).checkoutSessionId!;
        expect(second).not.toBe(sessionId);

        // A session near its expiry is not reused: a new one is opened, and the old one, still payable, is expired
        // first (A-11), so one stays open.
        await runWithoutRls({ reason: 'test' }, (db) => db.billingAccount.update({ where: { workspaceId: ctx.workspaceId }, data: { checkoutSessionExpiresAt: new Date(Date.now() + 60_000) } }));
        expect((await startCheckout(ctx, { plan: 'AUTHOR', baseUrl: 'https://app.test' }, deps)).reused).toBe(false);
        expect(opened()).toBe(3);
        expect(fake.checkoutSessions.get(second)!.status).toBe('expired');
        expect([...fake.checkoutSessions.values()].filter((x) => x.status === 'open')).toHaveLength(1);

        // A session near its expiry that completed meanwhile refuses, as any completed one does.
        const nearDone = (await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).checkoutSessionId!;
        await runWithoutRls({ reason: 'test' }, (db) => db.billingAccount.update({ where: { workspaceId: ctx.workspaceId }, data: { checkoutSessionExpiresAt: new Date(Date.now() + 60_000) } }));
        fake.checkoutSessions.set(nearDone, { ...fake.checkoutSessions.get(nearDone)!, status: 'complete', url: null });
        expect(await refusal(startCheckout(ctx, { plan: 'AUTHOR', baseUrl: 'https://app.test' }, deps))).toMatchObject({ status: 409, details: { reason: 'SUBSCRIPTION_ACTIVE' } });
        expect(opened()).toBe(3);
        // Once Stripe has expired it, a new one is opened.
        fake.checkoutSessions.set(nearDone, { ...fake.checkoutSessions.get(nearDone)!, status: 'expired' });
        expect((await startCheckout(ctx, { plan: 'AUTHOR', baseUrl: 'https://app.test' }, deps)).reused).toBe(false);
        expect(opened()).toBe(4);

        // A session that completed: its subscription is being set, so no other checkout is opened.
        const third = (await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).checkoutSessionId!;
        fake.checkoutSessions.set(third, { ...fake.checkoutSessions.get(third)!, status: 'complete', url: null });
        expect(await refusal(startCheckout(ctx, { plan: 'AUTHOR', baseUrl: 'https://app.test' }, deps))).toMatchObject({ status: 409, details: { reason: 'SUBSCRIPTION_ACTIVE' } });
        expect(opened()).toBe(4);

        // The webhook applies it and forgets the stored session.
        const customer = (await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).stripeCustomerId!;
        const sub = `sub_${randomBytes(6).toString('hex')}`;
        fake.subscriptions.set(sub, subscriptionObject({ id: sub, customer, status: 'active', price: TEST_PRICE_AUTHOR }));
        const done = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'checkout.session.completed', object: { id: third, customer, subscription: sub } });
        expect(await handleStripeWebhook(done.payload, done.signature, deps)).toEqual({ outcome: 'APPLIED' });
        expect(await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).toMatchObject({
            plan: 'AUTHOR',
            stripeSubscriptionId: sub,
            checkoutSessionId: null,
            checkoutSessionExpiresAt: null,
            checkoutSessionPlan: null,
        });
    });

    it('a second active subscription for one workspace: the webhook ends the newer one, keeps the older, and says so in codes', async () => {
        const fake = new FakeStripe();
        const { ctx, customer, deps } = await checkedOut(fake);
        const complete = (id: string) => signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'checkout.session.completed', object: { id: `cs_${randomBytes(4).toString('hex')}`, customer, subscription: id } });
        const held = `sub_${randomBytes(6).toString('hex')}`;
        fake.subscriptions.set(held, subscriptionObject({ id: held, customer, status: 'active', price: TEST_PRICE_PRO, created: 1_800_000_000 }));
        const first = complete(held);
        expect(await handleStripeWebhook(first.payload, first.signature, deps)).toEqual({ outcome: 'APPLIED' });

        // A newer one arrives (a second checkout paid all the same): it is ended at Stripe, and the account keeps the older.
        const newer = `sub_${randomBytes(6).toString('hex')}`;
        fake.subscriptions.set(newer, subscriptionObject({ id: newer, customer, status: 'active', price: TEST_PRICE_AUTHOR, created: 1_800_000_900 }));
        const second = complete(newer);
        // Stripe refusing the cancellation writes nothing and is answered 503, so Stripe sends the event again.
        let refuseCancel = true;
        fake.on((req) => {
            if (req.method !== 'DELETE' || !refuseCancel) return null;
            refuseCancel = false;
            return { status: 500, body: { error: { type: 'api_error', code: 'api_error' } } };
        });
        expect(await refusal(handleStripeWebhook(second.payload, second.signature, deps))).toMatchObject({ status: 503, details: { reason: 'STRIPE_UNAVAILABLE' } });
        expect((await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).stripeSubscriptionId).toBe(held);
        expect(await prisma.auditLog.count({ where: { workspaceId: ctx.workspaceId, action: 'BILLING_DUPLICATE_SUBSCRIPTION_CANCELLED' } })).toBe(0);

        expect(await handleStripeWebhook(second.payload, second.signature, deps)).toEqual({ outcome: 'DUPLICATE_CANCELLED' });
        expect(fake.cancelledSubscriptions).toEqual([newer]);
        expect(await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).toMatchObject({ plan: 'PRO', status: 'ACTIVE', stripeSubscriptionId: held });
        const rows = await prisma.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, action: 'BILLING_DUPLICATE_SUBSCRIPTION_CANCELLED' }, take: 5 });
        expect(rows).toHaveLength(1);
        expect(rows[0].detailsJson).toMatchObject({ reason: 'SECOND_ACTIVE_SUBSCRIPTION', cancelled: 'NEWER', which: 'INCOMING', eventType: 'checkout.session.completed' });
        expect(JSON.stringify(rows[0].detailsJson)).not.toMatch(/sub_|cus_|@/);
        // The ended one's own deletion event is about a subscription the account does not hold: nothing moves.
        const gone = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'customer.subscription.deleted', object: fake.subscriptions.get(newer)! });
        expect(await handleStripeWebhook(gone.payload, gone.signature, deps)).toEqual({ outcome: 'STALE_SUBSCRIPTION' });

        // When the one the account holds is the newer, it is that one that ends, and the account moves to the older.
        const older = `sub_${randomBytes(6).toString('hex')}`;
        fake.subscriptions.set(older, subscriptionObject({ id: older, customer, status: 'active', price: TEST_PRICE_AUTHOR, created: 1_700_000_000 }));
        const third = complete(older);
        expect(await handleStripeWebhook(third.payload, third.signature, deps)).toEqual({ outcome: 'DUPLICATE_CANCELLED' });
        expect(fake.cancelledSubscriptions).toEqual([newer, held]);
        expect(await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).toMatchObject({ plan: 'AUTHOR', stripeSubscriptionId: older });
        const last = await prisma.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, action: { in: ['BILLING_DUPLICATE_SUBSCRIPTION_CANCELLED', 'BILLING_PLAN_CHANGED'] } }, orderBy: { createdAt: 'desc' }, take: 2 });
        expect(last.map((r) => r.action).sort()).toEqual(['BILLING_DUPLICATE_SUBSCRIPTION_CANCELLED', 'BILLING_PLAN_CHANGED']);
        expect(last.find((r) => r.action === 'BILLING_DUPLICATE_SUBSCRIPTION_CANCELLED')!.detailsJson).toMatchObject({ which: 'HELD' });
    });

    it('A-9: a late or retried checkout whose subscription is not live never replaces the one the account holds', async () => {
        const fake = new FakeStripe();
        const { ctx, customer, deps } = await checkedOut(fake);
        const complete = (id: string) => signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'checkout.session.completed', object: { id: `cs_${randomBytes(4).toString('hex')}`, customer, subscription: id } });
        const held = `sub_${randomBytes(6).toString('hex')}`;
        fake.subscriptions.set(held, subscriptionObject({ id: held, customer, status: 'active', price: TEST_PRICE_PRO, periodEnd: 1_900_000_000, created: 1_800_000_000 }));
        const first = complete(held);
        expect(await handleStripeWebhook(first.payload, first.signature, deps)).toEqual({ outcome: 'APPLIED' });
        const kept = { plan: 'PRO', status: 'ACTIVE', stripeSubscriptionId: held, aiCeilingMicroUsd: BigInt(100_000_000), currentPeriodEnd: new Date(1_900_000_000_000), cancelAtPeriodEnd: false };
        const accountNow = () => prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } });
        expect(await accountNow()).toMatchObject(kept);

        // Delivered late: the checkout's subscription was cancelled since, never became live, went unpaid, or is gone.
        for (const status of ['canceled', 'incomplete', 'incomplete_expired', 'unpaid', null] as const) {
            const other = `sub_${randomBytes(6).toString('hex')}`;
            if (status) fake.subscriptions.set(other, subscriptionObject({ id: other, customer, status, price: TEST_PRICE_AUTHOR }));
            const late = complete(other);
            expect(await handleStripeWebhook(late.payload, late.signature, deps)).toEqual({ outcome: 'STALE_SUBSCRIPTION' });
            expect(await accountNow()).toMatchObject(kept);
        }

        // The webhook's own retry: a duplicate whose cancellation took effect at Stripe, but whose answer was lost, so
        // the transaction rolled back and Stripe sends the event again with the subscription it names now ended.
        const newer = `sub_${randomBytes(6).toString('hex')}`;
        fake.subscriptions.set(newer, subscriptionObject({ id: newer, customer, status: 'active', price: TEST_PRICE_AUTHOR, created: 1_800_000_900 }));
        let lose = true;
        fake.on((req) => {
            if (req.method !== 'DELETE' || req.path !== `/v1/subscriptions/${newer}` || !lose) return null;
            lose = false;
            fake.subscriptions.set(newer, { ...fake.subscriptions.get(newer)!, status: 'canceled' });
            return { status: 500, body: { error: { type: 'api_error', code: 'api_error' } } };
        });
        const dup = complete(newer);
        expect(await refusal(handleStripeWebhook(dup.payload, dup.signature, deps))).toMatchObject({ status: 503, details: { reason: 'STRIPE_UNAVAILABLE' } });
        expect(await accountNow()).toMatchObject(kept);
        expect(await handleStripeWebhook(dup.payload, dup.signature, deps)).toEqual({ outcome: 'STALE_SUBSCRIPTION' });
        expect(await accountNow()).toMatchObject(kept);
        // Only the first checkout changed anything.
        expect(await prisma.auditLog.count({ where: { workspaceId: ctx.workspaceId, action: { in: ['BILLING_PLAN_CHANGED', 'BILLING_STATUS_CHANGED'] } } })).toBe(1);

        // The subscription held still takes its own events.
        fake.subscriptions.set(held, subscriptionObject({ id: held, customer, status: 'active', price: TEST_PRICE_AUTHOR, periodEnd: 1_900_000_000, created: 1_800_000_000 }));
        const moved = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'customer.subscription.updated', object: fake.subscriptions.get(held)! });
        expect(await handleStripeWebhook(moved.payload, moved.signature, deps)).toEqual({ outcome: 'APPLIED' });
        expect(await accountNow()).toMatchObject({ plan: 'AUTHOR', status: 'ACTIVE', stripeSubscriptionId: held });
    });

    it('#97: a plan change forgets the OWNER’s choice of writable books (an upgrade makes every book writable; a downgrade starts from the most recently worked on)', async () => {
        const fake = new FakeStripe();
        const { ctx, customer, deps } = await checkedOut(fake);
        const sub = `sub_${randomBytes(6).toString('hex')}`;
        fake.subscriptions.set(sub, subscriptionObject({ id: sub, customer, status: 'active', price: TEST_PRICE_PRO }));
        const done = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'checkout.session.completed', object: { id: 'cs_97', customer, subscription: sub } });
        await handleStripeWebhook(done.payload, done.signature, deps);
        const a = await createBook(ctx, { title: 'A' });
        const b = await createBook(ctx, { title: 'B' });
        await createElement(ctx, b.id, { kind: 'CHARACTER', name: 'Worked on last' });
        // A choice an earlier downgrade left (written as the usecase writes it).
        await runInWorkspaceContext(ctx, (db) => db.bookWritableChoice.create({ data: { workspaceId: ctx.workspaceId, bookId: a.id } }));
        fake.subscriptions.delete(sub);
        const ended = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'customer.subscription.deleted', object: subscriptionObject({ id: sub, customer, status: 'canceled', price: TEST_PRICE_PRO }) });
        expect(await handleStripeWebhook(ended.payload, ended.signature, deps)).toEqual({ outcome: 'APPLIED' });
        expect(await prisma.bookWritableChoice.count({ where: { workspaceId: ctx.workspaceId } })).toBe(0);
        // FREE holds one: the book worked on last is the writable one.
        await createElement(ctx, b.id, { kind: 'SETTING', name: 'Still writable' });
        expect(await refusal(createElement(ctx, a.id, { kind: 'SETTING', name: 'Read-only' }))).toMatchObject({ status: 403, details: { reason: 'BOOK_READ_ONLY_ON_PLAN', plan: 'FREE' } });
    });

    it('a downgrade lowers the ceiling for the current month at once; the spend stands; an ended subscription is FREE', async () => {
        const fake = new FakeStripe();
        const { ctx, customer, deps } = await checkedOut(fake);
        const sub = `sub_${randomBytes(6).toString('hex')}`;
        fake.subscriptions.set(sub, subscriptionObject({ id: sub, customer, status: 'active', price: TEST_PRICE_PRO }));
        const done = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'checkout.session.completed', object: { id: 'cs_2', customer, subscription: sub } });
        await handleStripeWebhook(done.payload, done.signature, deps);
        // $30 spent this month: inside PRO's $100.
        const periodStart = periodStartOf(new Date());
        await runWithoutRls({ reason: 'test' }, (db) => db.aiSpendMonth.create({ data: { workspaceId: ctx.workspaceId, periodStart, spentMicroUsd: BigInt(30_000_000) } }));
        expect((await runInWorkspaceContext(ctx, (db) => modelBudgetState(db, ctx, 1_000))).workspaceCeilingReached).toBe(false);

        // Switched to AUTHOR in the portal: the ceiling is $25 now, and $30 spent is past it.
        fake.subscriptions.set(sub, subscriptionObject({ id: sub, customer, status: 'active', price: TEST_PRICE_AUTHOR }));
        const down = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'customer.subscription.updated', object: subscriptionObject({ id: sub, customer, status: 'active', price: TEST_PRICE_AUTHOR }) });
        expect(await handleStripeWebhook(down.payload, down.signature, deps)).toEqual({ outcome: 'APPLIED' });
        expect(await runInWorkspaceContext(ctx, (db) => workspaceCeilingMicroUsd(db, ctx.workspaceId))).toBe(25_000_000);
        expect((await runInWorkspaceContext(ctx, (db) => modelBudgetState(db, ctx, 1_000))).workspaceCeilingReached).toBe(true);
        expect((await prisma.aiSpendMonth.findFirstOrThrow({ where: { workspaceId: ctx.workspaceId, periodStart } })).spentMicroUsd).toBe(BigInt(30_000_000));
        // The night's share is a share of THIS ceiling: 10 % of $25.
        const share = await runInWorkspaceContext(ctx, (db) => resolveShareIn(db, ctx.workspaceId, nightShareFor(ctx, 'continuity', { claim: new Date(), nightKey: '2026-12-05' })));
        expect(share.capMicroUsd).toBe(2_500_000);
        expect(share.half?.capMicroUsd).toBe(1_250_000);

        // Ended (Stripe no longer holds it): FREE, $2, the subscription let go.
        fake.subscriptions.delete(sub);
        const gone = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'customer.subscription.deleted', object: subscriptionObject({ id: sub, customer, status: 'canceled', price: TEST_PRICE_AUTHOR }) });
        expect(await handleStripeWebhook(gone.payload, gone.signature, deps)).toEqual({ outcome: 'APPLIED' });
        expect(await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).toMatchObject({ plan: 'FREE', status: 'CANCELED', stripeSubscriptionId: null, aiCeilingMicroUsd: BigInt(2_000_000) });
        expect((await auditRows(ctx.workspaceId)).map((r) => (r.detailsJson as { toPlan?: string }).toPlan).filter(Boolean)).toEqual(['PRO', 'AUTHOR', 'FREE']);
    });

    it('two deliveries about one customer read Stripe one after the other: an earlier read never overwrites a later one', async () => {
        const fake = new FakeStripe();
        const { ctx, customer, deps } = await checkedOut(fake);
        const sub = `sub_${randomBytes(6).toString('hex')}`;
        fake.subscriptions.set(sub, subscriptionObject({ id: sub, customer, status: 'active', price: TEST_PRICE_AUTHOR }));
        const done = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'checkout.session.completed', object: { id: 'cs_r', customer, subscription: sub } });
        expect(await handleStripeWebhook(done.payload, done.signature, deps)).toEqual({ outcome: 'APPLIED' });

        // Delivery A reads the subscription (AUTHOR) and is slow to hear back; meanwhile the plan moves to PRO in Stripe
        // and delivery B reports it.
        const base = fake.gateway();
        let release!: () => void;
        const gate = new Promise<void>((r) => (release = r));
        let readA!: () => void;
        const aRead = new Promise<void>((r) => (readA = r));
        const slow = { ...base, retrieveSubscription: async (id: string) => { const answer = await base.retrieveSubscription(id); readA(); await gate; return answer; } };
        const updated = (id: string, price: string) => signedEvent({ id, type: 'customer.subscription.updated', object: subscriptionObject({ id: sub, customer, status: 'active', price }) });
        const eventA = updated(`evt_${randomBytes(6).toString('hex')}`, TEST_PRICE_AUTHOR);
        const a = handleStripeWebhook(eventA.payload, eventA.signature, { gateway: () => slow });
        await aRead;
        fake.subscriptions.set(sub, subscriptionObject({ id: sub, customer, status: 'active', price: TEST_PRICE_PRO }));
        const eventB = updated(`evt_${randomBytes(6).toString('hex')}`, TEST_PRICE_PRO);
        let bSettled = false;
        const b = handleStripeWebhook(eventB.payload, eventB.signature, deps).finally(() => (bSettled = true));
        // A is let go once B has finished, or once B waits on the account A holds.
        for (;;) {
            if (bSettled) break;
            const [waiting] = await prisma.$queryRaw<{ n: bigint }[]>`
                SELECT count(*)::bigint AS n FROM pg_locks l JOIN pg_stat_activity s ON s.pid = l.pid
                 WHERE NOT l.granted AND s.query LIKE '%BillingAccount%' AND s.datname = current_database()`;
            if (waiting.n > BigInt(0)) break;
        }
        release();
        await Promise.all([a, b]);
        expect((await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).plan).toBe('PRO');
    });

    it('stale, unknown and unreadable events change nothing, and an outage is retried by Stripe', async () => {
        const fake = new FakeStripe();
        const { ctx, customer, deps } = await checkedOut(fake);
        // About a subscription the account does not hold: stale.
        fake.subscriptions.set('sub_other', subscriptionObject({ id: 'sub_other', customer, status: 'active', price: TEST_PRICE_PRO }));
        const stale = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'customer.subscription.updated', object: subscriptionObject({ id: 'sub_other', customer, status: 'active', price: TEST_PRICE_PRO }) });
        expect(await handleStripeWebhook(stale.payload, stale.signature, deps)).toEqual({ outcome: 'STALE_SUBSCRIPTION' });
        // A customer no account holds.
        fake.subscriptions.set('sub_nobody', subscriptionObject({ id: 'sub_nobody', customer: 'cus_nobody', status: 'active', price: TEST_PRICE_PRO }));
        const unknown = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'checkout.session.completed', object: { id: 'cs_x', customer: 'cus_nobody', subscription: 'sub_nobody' } });
        expect(await handleStripeWebhook(unknown.payload, unknown.signature, deps)).toEqual({ outcome: 'UNKNOWN_CUSTOMER' });
        // A type this product does not act on.
        const other = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'customer.updated', object: { id: customer } });
        expect(await handleStripeWebhook(other.payload, other.signature, deps)).toEqual({ outcome: 'IGNORED_TYPE' });
        // An outage while reading the subscription: 503, nothing recorded, so the retry applies it.
        const sub = 'sub_' + randomBytes(6).toString('hex');
        fake.subscriptions.set(sub, subscriptionObject({ id: sub, customer, status: 'active', price: TEST_PRICE_AUTHOR }));
        const evt = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'checkout.session.completed', object: { id: 'cs_3', customer, subscription: sub } });
        fake.failWith = 503;
        expect(await refusal(handleStripeWebhook(evt.payload, evt.signature, deps))).toMatchObject({ status: 503, details: { reason: 'STRIPE_UNAVAILABLE' } });
        expect(await prisma.stripeEvent.count({ where: { id: JSON.parse(evt.payload).id } })).toBe(0);
        fake.failWith = null;
        expect(await handleStripeWebhook(evt.payload, evt.signature, deps)).toEqual({ outcome: 'APPLIED' });
        expect((await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).plan).toBe('AUTHOR');
    });

    /** A workspace on PRO through the webhook, as a real checkout leaves it. */
    async function onPro(fake: FakeStripe) {
        const out = await checkedOut(fake);
        const sub = `sub_${randomBytes(6).toString('hex')}`;
        fake.subscriptions.set(sub, subscriptionObject({ id: sub, customer: out.customer, status: 'active', price: TEST_PRICE_PRO }));
        const done = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'checkout.session.completed', object: { id: `cs_${randomBytes(4).toString('hex')}`, customer: out.customer, subscription: sub } });
        expect(await handleStripeWebhook(done.payload, done.signature, out.deps)).toEqual({ outcome: 'APPLIED' });
        return { ...out, sub };
    }

    /** Stripe moves the subscription to `status` and tells us with `type`. */
    async function stripeSays(fake: FakeStripe, deps: { gateway: () => ReturnType<FakeStripe['gateway']> }, input: { sub: string; customer: string; status: string; type: string }) {
        fake.subscriptions.set(input.sub, subscriptionObject({ id: input.sub, customer: input.customer, status: input.status, price: TEST_PRICE_PRO }));
        const object =
            input.type.startsWith('invoice.')
                ? { id: `in_${randomBytes(4).toString('hex')}`, object: 'invoice', customer: input.customer, parent: { subscription_details: { subscription: input.sub } } }
                : subscriptionObject({ id: input.sub, customer: input.customer, status: input.status, price: TEST_PRICE_PRO });
        const evt = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: input.type, object });
        return handleStripeWebhook(evt.payload, evt.signature, deps);
    }

    it('D48: a failed renewal keeps the paid plan while Stripe retries, and only the OWNER is told', async () => {
        const fake = new FakeStripe();
        const { ctx, customer, deps, sub } = await onPro(fake);
        expect(await getPaymentNotice(ctx)).toBeNull();
        expect(await stripeSays(fake, deps, { sub, customer, status: 'past_due', type: 'invoice.payment_failed' })).toEqual({ outcome: 'APPLIED' });
        expect(await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).toMatchObject({ plan: 'PRO', status: 'PAST_DUE', stripeSubscriptionId: sub, aiCeilingMicroUsd: BigInt(100_000_000) });
        // The plan's features still open: a second book on PRO.
        await createBook(ctx, { title: 'One' });
        await createBook(ctx, { title: 'Two' });
        // The OWNER is shown the banner; an EDITOR and a READER of the same workspace are not (and are not denied).
        expect(await getPaymentNotice(ctx)).toBe('PAST_DUE');
        for (const role of ['EDITOR', 'READER'] as const) {
            const member = await createBareUser();
            await addMember(ctx.workspaceId, member.id, role);
            expect(await getPaymentNotice(workspaceCtx({ userId: member.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, role))).toBeNull();
        }
        // A collaborator of every kind is never told either (D46: no plan or billing state to a collaborator).
        for (const kind of COLLABORATOR_KINDS) {
            const member = await createBareUser();
            const role = kind === 'CO_AUTHOR' ? 'EDITOR' : 'READER';
            await prisma.workspaceMembership.create({ data: { workspaceId: ctx.workspaceId, userId: member.id, role, collaboratorKind: kind } });
            const collab = { ...workspaceCtx({ userId: member.id, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, role), permissions: permissionsFor(role, kind), bookScope: collaboratorScope([]) };
            expect(await getPaymentNotice(collab)).toBeNull();
        }
        expect(await prisma.auditLog.count({ where: { workspaceId: ctx.workspaceId, action: 'AUTHZ_DENIED' } })).toBe(0);
        // Paid on a retry: active again, the banner goes.
        expect(await stripeSays(fake, deps, { sub, customer, status: 'active', type: 'invoice.paid' })).toEqual({ outcome: 'APPLIED' });
        expect(await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).toMatchObject({ plan: 'PRO', status: 'ACTIVE' });
        expect(await getPaymentNotice(ctx)).toBeNull();
    });

    it('D48: when Stripe gives up (unpaid) the workspace is FREE and books past the limit read-only; paying brings the plan back', async () => {
        const fake = new FakeStripe();
        const { ctx, customer, deps, sub } = await onPro(fake);
        const a = await createBook(ctx, { title: 'Older' });
        const b = await createBook(ctx, { title: 'Newer' });
        await createElement(ctx, b.id, { kind: 'CHARACTER', name: 'Worked on last' });
        expect(await stripeSays(fake, deps, { sub, customer, status: 'past_due', type: 'invoice.payment_failed' })).toEqual({ outcome: 'APPLIED' });
        expect(await stripeSays(fake, deps, { sub, customer, status: 'unpaid', type: 'customer.subscription.updated' })).toEqual({ outcome: 'APPLIED' });
        // FREE and its $2 ceiling; the subscription is KEPT, so its later payment is applied.
        expect(await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).toMatchObject({ plan: 'FREE', status: 'UNPAID', stripeSubscriptionId: sub, aiCeilingMicroUsd: BigInt(2_000_000) });
        expect(await getPaymentNotice(ctx)).toBe('UNPAID');
        // Nothing is deleted; the book worked on last stays writable, the other is read-only (#97).
        expect(await prisma.book.count({ where: { workspaceId: ctx.workspaceId, deletedAt: null } })).toBe(2);
        await createElement(ctx, b.id, { kind: 'SETTING', name: 'Still writable' });
        expect(await refusal(createElement(ctx, a.id, { kind: 'SETTING', name: 'Read-only' }))).toMatchObject({ status: 403, details: { reason: 'BOOK_READ_ONLY_ON_PLAN', plan: 'FREE' } });
        // A new checkout is refused: the card is updated in the portal, which pays the open invoice.
        expect(await refusal(startCheckout(ctx, { plan: 'AUTHOR', baseUrl: 'https://app.test' }, deps))).toMatchObject({ status: 409, details: { reason: 'SUBSCRIPTION_ACTIVE' } });
        expect((await openPortal(ctx, { baseUrl: 'https://app.test' }, deps)).url).toMatch(/^https:\/\/billing\.stripe\.test\//);
        // Paid: active again, PRO again, every book writable.
        expect(await stripeSays(fake, deps, { sub, customer, status: 'active', type: 'invoice.paid' })).toEqual({ outcome: 'APPLIED' });
        expect(await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).toMatchObject({ plan: 'PRO', status: 'ACTIVE', aiCeilingMicroUsd: BigInt(100_000_000) });
        await createElement(ctx, a.id, { kind: 'SETTING', name: 'Writable again' });
        expect(await getPaymentNotice(ctx)).toBeNull();
        // And when Stripe cancels it instead: FREE, CANCELED, the subscription let go, no banner.
        expect(await stripeSays(fake, deps, { sub, customer, status: 'unpaid', type: 'customer.subscription.updated' })).toEqual({ outcome: 'APPLIED' });
        fake.subscriptions.delete(sub);
        const gone = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'customer.subscription.deleted', object: subscriptionObject({ id: sub, customer, status: 'canceled', price: TEST_PRICE_PRO }) });
        expect(await handleStripeWebhook(gone.payload, gone.signature, deps)).toEqual({ outcome: 'APPLIED' });
        expect(await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).toMatchObject({ plan: 'FREE', status: 'CANCELED', stripeSubscriptionId: null });
        expect(await getPaymentNotice(ctx)).toBeNull();
    });

    it('D48: a refund is acknowledged and recorded, and changes nothing', async () => {
        const fake = new FakeStripe();
        const { ctx, customer, deps } = await onPro(fake);
        const before = await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } });
        const audits = await prisma.auditLog.count({ where: { workspaceId: ctx.workspaceId } });
        const requests = fake.requests.length;
        const evt = signedEvent({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'charge.refunded', object: { id: `ch_${randomBytes(4).toString('hex')}`, object: 'charge', customer, amount_refunded: 900, refunded: true } });
        expect(await handleStripeWebhook(evt.payload, evt.signature, deps)).toEqual({ outcome: 'IGNORED_TYPE' });
        // Recorded (a replay is a no-op), acted on by nothing: the account, the audit trail and Stripe untouched.
        expect(await prisma.stripeEvent.findUnique({ where: { id: JSON.parse(evt.payload).id } })).toMatchObject({ type: 'charge.refunded' });
        expect(await handleStripeWebhook(evt.payload, evt.signature, deps)).toEqual({ outcome: 'REPLAY' });
        expect(await prisma.billingAccount.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } })).toEqual(before);
        expect(await prisma.auditLog.count({ where: { workspaceId: ctx.workspaceId } })).toBe(audits);
        expect(fake.requests.length).toBe(requests);
    });

    it('7.H item 4: a SaaS workspace with no billing row is held to Free’s $2, and every share of the month is a share of that', async () => {
        const ctx = await fresh();
        expect(await prisma.billingAccount.count({ where: { workspaceId: ctx.workspaceId } })).toBe(0);
        expect(await runInWorkspaceContext(ctx, (db) => workspaceCeilingMicroUsd(db, ctx.workspaceId))).toBe(2_000_000);
        // $1.99 spent: a call whose worst case passes $2 is refused before it is sent.
        const periodStart = periodStartOf(new Date());
        await runWithoutRls({ reason: 'test' }, (db) => db.aiSpendMonth.create({ data: { workspaceId: ctx.workspaceId, periodStart, spentMicroUsd: BigInt(1_990_000) } }));
        expect((await runInWorkspaceContext(ctx, (db) => modelBudgetState(db, ctx, 5_000))).workspaceCeilingReached).toBe(false);
        expect((await runInWorkspaceContext(ctx, (db) => modelBudgetState(db, ctx, 20_000))).workspaceCeilingReached).toBe(true);
        // The night's share (and its halves) and the backfill's day and month are fractions of $2, never of D10's default.
        const night = await runInWorkspaceContext(ctx, (db) => resolveShareIn(db, ctx.workspaceId, nightShareFor(ctx, 'draft', { claim: new Date(), nightKey: '2026-12-11' })));
        expect(night.capMicroUsd).toBe(200_000);
        expect(night.half?.capMicroUsd).toBe(100_000);
        const day = await runInWorkspaceContext(ctx, (db) => resolveShareIn(db, ctx.workspaceId, backfillShare(new Date())));
        const month = await runInWorkspaceContext(ctx, (db) => resolveShareIn(db, ctx.workspaceId, backfillMonthlyShare(new Date())));
        expect([day.capMicroUsd, month.capMicroUsd]).toEqual([200_000, 1_000_000]);
    });

    it('the Billing page shows Stripe’s prices and offers checkout to the OWNER only', async () => {
        const fake = new FakeStripe();
        const ctx = await fresh();
        const page = await getBillingPage(ctx, { gateway: () => fake.gateway() });
        expect(page).toMatchObject({ mode: 'SAAS', plan: 'FREE', status: 'NONE', checkoutPlans: ['AUTHOR', 'PRO'], canManage: false, books: 0 });
        expect(page.offers.map((o) => [o.plan, o.price?.unitAmount ?? null])).toEqual([
            ['FREE', null],
            ['AUTHOR', 900],
            ['PRO', 1900],
        ]);
        expect(page.usage).toMatchObject({ questions: { used: 0, allowance: 150, remaining: 150 }, ai: { ceilingMicroUsd: 2_000_000 } });
        const reader = workspaceCtx({ userId: ctx.userId, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, 'READER');
        expect((await refusal(getBillingPage(reader, { gateway: () => fake.gateway() }))).status).toBe(403);
        expect((await refusal(startCheckout(reader, { plan: 'PRO', baseUrl: 'https://app.test' }, { gateway: () => fake.gateway() }))).status).toBe(403);
    });
});

describe('self-hosted mode (no STRIPE_SECRET_KEY)', () => {
    beforeAll(selfHosted);

    it('every workspace is on the top plan with the deployment’s ceiling; checkout and the webhook do not exist', async () => {
        const ctx = await fresh();
        for (const t of ['A', 'B']) await createBook(ctx, { title: t });
        const meter = await getUsageMeter(ctx);
        expect(meter).toMatchObject({ mode: 'SELFHOSTED', plan: 'PRO', questions: { allowance: null, remaining: null } });
        expect(meter.ai.ceilingMicroUsd).toBe(50_000_000);
        expect(await refusal(startCheckout(ctx, { plan: 'PRO', baseUrl: 'https://app.test' }))).toMatchObject({ status: 409, details: { reason: 'BILLING_NOT_CONFIGURED' } });
        expect((await refusal(handleStripeWebhook('{}', 't=1,v1=x'))).status).toBe(404);
    });
});
