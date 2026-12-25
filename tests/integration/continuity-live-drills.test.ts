/**
 * LIVE-CHECK DRILLS (reasoning roadmap I3.H, LIVE, I5.H; package KC2): what the nightly deep check does when the night
 * goes wrong around it, against a real PostgreSQL, the check run end to end. The checker is scripted; nothing reaches
 * a network. Every drill ends with a replay, and counts the calls, the charges and the proposals.
 *
 *   INTERRUPTED      right after the selection, after the charge, after the answer but before it is stored
 *   REVOKED          the acting member leaves in the middle of the night; the book is deleted, or becomes read-only
 *   CONSENT          the author turns the reading of the draft off in the middle of the night
 *   A GONE FACT      superseded while the call that names it is out
 *   A BAD SELECTION  the selector fails on one entry: the rest is checked, and the entry never holds the pass for ever
 *   A TINY BUDGET    several oversized entries, every call halved, the pass stopped in the middle and resumed
 */
import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { FactProposalRepository } from '@/app-layer/repositories/fact-layer.repository';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { createBook, deleteBook } from '@/app-layer/usecases/books';
import { getContinuityPage, saveContinuitySettings } from '@/app-layer/usecases/continuity';
import { executeContinuityCheck, type ContinuityCheckDeps } from '@/app-layer/usecases/continuity-check';
import { executeContinuityDispatch } from '@/app-layer/usecases/continuity-dispatch';
import { executeDraftRead } from '@/app-layer/usecases/draft-read';
import { executeDraftReadDispatch } from '@/app-layer/usecases/draft-read-dispatch';
import { createChapter, createScene } from '@/app-layer/usecases/manuscript';
import { saveSceneText } from '@/app-layer/usecases/manuscript-scenes';
import type { AuthorDataBlock } from '@/lib/ai/prompt';
import { CONTINUITY_CALL_COST_BUDGET_MICRO_USD } from '@/lib/continuity/prompt';
import { selectHistory } from '@/lib/continuity/history-select';
import { CONTINUITY_FACTS_PER_CALL_MIN, CONTINUITY_PAGE_FAILURES_MAX, CONTINUITY_PASS_SETTLE_MS } from '@/lib/continuity/vocabulary';
import type { FactExtractor } from '@/lib/sources/extractor';
import { nextTestNight, selectionExtractor, selectionSentences } from '../helpers/continuity';
import { fakeAnthropic, setFakeApiKey } from '../helpers/fake-anthropic';
import { TEST_BILLING_ENV } from '../helpers/fake-stripe';
import { cloneFact, extractPending } from '../helpers/facts';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(120_000);
afterAll(() => prisma.$disconnect());

const NAMES = ['Ada', 'Bo', 'Cy'] as const;
const MOUNTED = () => ({ mounted: true as const, recordKind: 'structural' as const });
type Pair = { first: number; second: number; kind: 'VALUE' | 'OTHER' };
const answer = (contradictions: Pair[] = []) => ({ ok: true as const, output: { contradictions }, tokensUsed: 1, costMicroUsd: 5, callIds: [] as string[] });
const ABORTED = { ok: false as const, failure: 'ABORTED' as const, errorCode: 'ABORTED', tokensUsed: 0, costMicroUsd: 0, callIds: [] as string[] };
const linesOf = (data: readonly AuthorDataBlock[], label: 'facts' | 'draft-facts') => (data.find((b) => b.label === label)?.text ?? '').split('\n').filter((l) => l.trim() !== '');
const db = <T>(fn: (p: typeof prisma) => Promise<T>) => runWithoutRls({ reason: 'test' }, (p) => fn(p as typeof prisma));

const PAGE: ContinuityCheckDeps = { callsPerNight: 2, factsPerCall: 4, nightlyCapMicroUsd: 1_000_000_000, gate: MOUNTED, charge: () => undefined, now: () => new Date(Date.now() + CONTINUITY_PASS_SETTLE_MS) };

/** One night of the workspace's one due book: the dispatcher, then its run (null: nothing was due). */
async function night(ctx: WorkspaceRequestContext, deps: ContinuityCheckDeps): Promise<{ runId: string; outcome: string | null } | null> {
    const queued: string[] = [];
    await executeContinuityDispatch({ enqueue: async (_n, p) => void queued.push((p as { runId: string }).runId), workspaceIds: [ctx.workspaceId], nightKey: nextTestNight() });
    if (queued.length === 0) return null;
    expect(queued).toHaveLength(1);
    return { runId: queued[0], outcome: (await job(ctx, queued[0], deps)).outcome };
}

/** The job itself, as a worker runs it (and as a queue would run it again). */
async function job(ctx: WorkspaceRequestContext, runId: string, deps: ContinuityCheckDeps) {
    const undo = setFakeApiKey();
    try {
        return await executeContinuityCheck({ workspaceId: ctx.workspaceId, runId }, { ...PAGE, ...deps });
    } finally {
        undo();
    }
}

/** A book of these characters, each with ten facts about their age (four a call: each oversized), in the pass's own order. */
async function entries(names: readonly string[], facts = 10): Promise<{ ctx: WorkspaceRequestContext; bookId: string; order: string[]; ids: Map<string, string> }> {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'A bad night' })).id;
    const ids = new Map<string, string>();
    for (const name of names) {
        const el = await createElement(ctx, bookId, { kind: 'CHARACTER', name, summary: `${selectionSentences(name).age}.` });
        ids.set(name, el.id);
        expect(await extractPending(ctx, bookId, selectionExtractor(name))).toEqual(['OK']);
        await cloneFact((await db((p) => p.storyFact.findFirstOrThrow({ where: { bookId, subjectElementId: el.id }, select: { id: true } }))).id, facts - 1);
    }
    return { ctx, bookId, ids, order: [...names].sort((a, b) => (ids.get(a)! < ids.get(b)! ? -1 : 1)) };
}

const nameIn = (lines: readonly string[]) => NAMES.find((n) => lines.some((l) => l.includes(selectionSentences(n).age)));
const proposals = (bookId: string) => db((p) => p.storyFactProposal.findMany({ where: { bookId }, orderBy: { createdAt: 'asc' }, select: { basis: true, status: true, checkRunId: true } }));
const runOf = (id: string) => db((p) => p.continuityRun.findUniqueOrThrow({ where: { id }, select: { status: true, outcome: true, callsMade: true, deepProposals: true, costMicroUsd: true, subjectsRemaining: true, metrics: true, finishedAt: true } }));
const refusals = async (id: string) => ((await runOf(id)).metrics as { refusals: Record<string, number> }).refusals;
const checkOf = (bookId: string) => db((p) => p.continuityCheck.findFirstOrThrow({ where: { bookId }, select: { passCursor: true, passTarget: true, passedOver: true, pageFailures: true } }));

describe('the night is interrupted, and the job runs again', () => {
    /** What the drill counts, and a checker that records the entries it was paid for and names one pair of each. */
    const counted = () => {
        const seen = { calls: [] as string[], charges: 0 };
        const controller = new AbortController();
        const deps: ContinuityCheckDeps = {
            callsPerNight: 1,
            signal: controller.signal,
            charge: () => void seen.charges++,
            checker: () => ({
                extract: async (r, signal) => {
                    if (signal?.aborted) return ABORTED;
                    seen.calls.push(nameIn(linesOf(r.data, 'facts'))!);
                    return answer([{ first: 1, second: 2, kind: 'OTHER' }]);
                },
            }),
        };
        return { seen, controller, deps };
    };

    async function replayed(ctx: WorkspaceRequestContext, bookId: string, interrupted: { runId: string }, expected: { calls: number; charges: number }) {
        // The same job delivered again does nothing: its run is finished.
        const { seen, deps } = counted();
        expect(await job(ctx, interrupted.runId, deps)).toEqual({ ran: false, outcome: null });
        expect(seen).toEqual({ calls: [], charges: 0 });
        // The next night resumes, checks the entry once and proposes its pair once.
        expect((await night(ctx, deps))!.outcome).toBe('OK');
        expect([seen.calls.length, seen.charges]).toEqual([expected.calls, expected.charges]);
        expect(await proposals(bookId)).toEqual([expect.objectContaining({ basis: 'DEEP', status: 'PENDING' })]);
        expect(await night(ctx, deps)).toBeNull();
    }

    it('right after the selection: nothing is charged, sent or moved', async () => {
        const { ctx, bookId } = await entries(['Ada']);
        const { seen, controller, deps } = counted();
        const first = await night(ctx, {
            ...deps,
            select: (input) => {
                const chosen = selectHistory(input);
                controller.abort();
                return chosen;
            },
        });
        expect(first!.outcome).toBe('ABORTED');
        expect(seen).toEqual({ calls: [], charges: 0 });
        expect(await runOf(first!.runId)).toMatchObject({ status: 'STOPPED', callsMade: 0, costMicroUsd: BigInt(0), subjectsRemaining: 1 });
        expect(await checkOf(bookId)).toMatchObject({ passCursor: null, passTarget: expect.any(Date) });
        await replayed(ctx, bookId, first!, { calls: 1, charges: 1 });
    });

    it('after the charge, before the call: the minute is spent, no answer is kept', async () => {
        const { ctx, bookId } = await entries(['Ada']);
        const { seen, controller, deps } = counted();
        const first = await night(ctx, { ...deps, charge: () => { seen.charges++; controller.abort(); } });
        expect(first!.outcome).toBe('ABORTED');
        expect(seen).toEqual({ calls: [], charges: 1 });
        expect(await proposals(bookId)).toEqual([]);
        expect(await checkOf(bookId)).toMatchObject({ passCursor: null });
        await replayed(ctx, bookId, first!, { calls: 1, charges: 1 });
    });

    it('after the answer, before it is stored: its cost is kept, the entry is asked again, and its pair is proposed once', async () => {
        const { ctx, bookId } = await entries(['Ada']);
        const { seen, deps } = counted();
        let broken = false;
        const first = await night(ctx, {
            ...deps,
            // The clock is read inside the transaction that stores the page, after the proposal was written in it.
            now: () => {
                if (seen.calls.length === 1 && !broken) {
                    broken = true;
                    throw new Error('the database went away');
                }
                return new Date(Date.now() + CONTINUITY_PASS_SETTLE_MS);
            },
        });
        expect(first!.outcome).toBe('INTERNAL');
        expect([seen.calls, seen.charges]).toEqual([['Ada'], 1]);
        expect(await runOf(first!.runId)).toMatchObject({ callsMade: 1, deepProposals: 0, costMicroUsd: BigInt(5) });
        expect(await proposals(bookId)).toEqual([]);
        expect(await checkOf(bookId)).toMatchObject({ passCursor: null });
        await replayed(ctx, bookId, first!, { calls: 1, charges: 1 });
    });
});

describe('who the night acts as, and on what, while it runs', () => {
    /** Runs `act` once the night is planned and before its first call (between them the job reads the pairs already proposed). */
    function oncePlanned(act: () => Promise<unknown>) {
        const real = FactProposalRepository.proposedAmong;
        let acted = false;
        return jest.spyOn(FactProposalRepository, 'proposedAmong').mockImplementation(async (...args) => {
            const found = await real(...args);
            if (!acted) {
                acted = true;
                await act();
            }
            return found;
        });
    }
    /** A night whose book is lost before its first call: nothing of it is charged or sent, and the pass keeps its place. */
    async function sendsNothing(ctx: WorkspaceRequestContext, bookId: string, act: () => Promise<unknown>, outcome: string) {
        const spy = oncePlanned(act);
        const seen = { calls: 0, charges: 0 };
        try {
            const r = await night(ctx, { charge: () => void seen.charges++, checker: () => ({ extract: async () => (seen.calls++, answer()) }) });
            expect(spy).toHaveBeenCalled();
            expect([r!.outcome, seen]).toEqual([outcome, { calls: 0, charges: 0 }]);
            expect(await runOf(r!.runId)).toMatchObject({ status: 'SKIPPED', callsMade: 0, costMicroUsd: BigInt(0) });
            expect(await checkOf(bookId)).toMatchObject({ passCursor: null, passTarget: expect.any(Date) });
        } finally {
            spy.mockRestore();
        }
    }

    it('the book is deleted once the night is planned: its facts are never sent', async () => {
        const { ctx, bookId } = await entries(['Ada']);
        await sendsNothing(ctx, bookId, () => deleteBook(ctx, bookId), 'BOOK_DELETED');
    });

    it('the acting member leaves: the night goes on as the member who stands, and everything is stored', async () => {
        const { ctx, bookId } = await entries(['Ada', 'Bo']);
        const other = await createBareUser();
        await addMember(ctx.workspaceId, other.id, 'OWNER');
        const actors: string[] = [];
        const r = await night(ctx, {
            checker: (as) => ({
                extract: async () => {
                    actors.push(as.userId!);
                    if (actors.length === 1) await db((p) => p.workspaceMembership.deleteMany({ where: { workspaceId: ctx.workspaceId, userId: ctx.userId } }));
                    return answer([{ first: 1, second: 2, kind: 'OTHER' }]);
                },
            }),
        });
        expect(r!.outcome).toBe('OK');
        expect(actors).toEqual([ctx.userId, other.id]);
        // Finished, not left RUNNING; both entries' findings kept; the audit names the member who stands.
        expect(await runOf(r!.runId)).toMatchObject({ status: 'DONE', callsMade: 2, deepProposals: 2, finishedAt: expect.any(Date) });
        expect(await proposals(bookId)).toHaveLength(2);
        const audit = await db((p) => p.auditLog.findMany({ where: { workspaceId: ctx.workspaceId, action: 'CONTINUITY_CHECKED' }, select: { actorUserId: true, entityId: true } }));
        expect(audit).toEqual([{ actorUserId: other.id, entityId: r!.runId }]);
    });

    it('the acting member leaves while the model answers: the call it paid for is still in the ledger, once', async () => {
        const { ctx } = await entries(['Ada']);
        const other = await createBareUser();
        await addMember(ctx.workspaceId, other.id, 'OWNER');
        // The deployment's own checker, over the fake provider: the member is gone before the answer arrives.
        const fake = fakeAnthropic([{ kind: 'text', text: JSON.stringify({ contradictions: [{ first: 1, second: 2, kind: 'OTHER' }] }), usage: { input_tokens: 3_000, output_tokens: 90 } }]);
        const fetch: typeof globalThis.fetch = async (...args) => {
            await db((p) => p.workspaceMembership.deleteMany({ where: { workspaceId: ctx.workspaceId, userId: ctx.userId } }));
            return fake.fetch(...args);
        };
        const r = await night(ctx, { fetch });
        expect(r!.outcome).toBe('OK');
        expect(fake.requests).toHaveLength(1);
        const calls = await db((p) => p.aiCallLog.findMany({ where: { workspaceId: ctx.workspaceId }, select: { outcome: true, inputTokens: true, costMicroUsd: true, requestedById: true } }));
        expect(calls).toEqual([expect.objectContaining({ outcome: 'OK', inputTokens: 3_000, requestedById: ctx.userId })]);
        expect(await runOf(r!.runId)).toMatchObject({ callsMade: 1, deepProposals: 1, costMicroUsd: calls[0].costMicroUsd });
        // Nothing is left held: the reservation was settled, not left to lapse.
        expect(await db((p) => p.aiSpendReservation.count({ where: { workspaceId: ctx.workspaceId } }))).toBe(0);
    });

    it('the book is deleted while a call is out: nothing is raised in it, no other call is made, and the pass keeps its place', async () => {
        const { ctx, bookId } = await entries(['Ada', 'Bo']);
        let calls = 0;
        const checker: ContinuityCheckDeps['checker'] = () => ({
            extract: async () => {
                calls++;
                await deleteBook(ctx, bookId);
                return answer([{ first: 1, second: 2, kind: 'OTHER' }]);
            },
        });
        const r = await night(ctx, { checker });
        expect([r!.outcome, calls]).toEqual(['BOOK_DELETED', 1]);
        expect(await runOf(r!.runId)).toMatchObject({ status: 'SKIPPED', costMicroUsd: BigInt(5), subjectsRemaining: 2 });
        expect(await proposals(bookId)).toEqual([]);
        expect(await checkOf(bookId)).toMatchObject({ passCursor: null, passTarget: expect.any(Date) });
    });

    describe('on a plan', () => {
        const KEYS = Object.keys(TEST_BILLING_ENV).filter((k) => k !== 'NODE_ENV') as Array<Exclude<keyof typeof TEST_BILLING_ENV, 'NODE_ENV'>>;
        beforeAll(() => KEYS.forEach((k) => (process.env[k] = TEST_BILLING_ENV[k])));
        afterAll(() => KEYS.forEach((k) => delete process.env[k]));

        /** A book two entries long, on a plan that keeps it writable until `plan('FREE')`. */
        async function planned() {
            const { ctx, bookId } = await entries(['Ada', 'Bo']);
            const plan = (name: 'AUTHOR' | 'FREE') =>
                db((p) => p.billingAccount.upsert({ where: { workspaceId: ctx.workspaceId }, create: { workspaceId: ctx.workspaceId, plan: name, status: name === 'FREE' ? 'NONE' : 'ACTIVE' }, update: { plan: name } }));
            await plan('AUTHOR');
            await createBook(ctx, { title: 'Worked on since' });
            return { ctx, bookId, plan };
        }

        it('the book becomes read-only once the night is planned: its facts are never sent', async () => {
            const { ctx, bookId, plan } = await planned();
            await sendsNothing(ctx, bookId, () => plan('FREE'), 'BOOK_READ_ONLY');
        });

        it('the book becomes read-only while a call is out: no other call is made', async () => {
            const { ctx, bookId, plan } = await planned();
            let calls = 0;
            const r = await night(ctx, { checker: () => ({ extract: async () => (calls++, await plan('FREE'), answer()) }) });
            expect([r!.outcome, calls]).toEqual(['BOOK_READ_ONLY', 1]);
            expect(await checkOf(bookId)).toMatchObject({ passCursor: null });
        });
    });
});

describe('the author turns the reading of the draft off while the night runs', () => {
    /** Every "<Name> throws …" sentence of the manuscript is a draft fact about that character. */
    async function draftSays(ctx: WorkspaceRequestContext, bookId: string, names: readonly string[]) {
        const chapterId = (await createChapter(ctx, bookId, { title: 'One' })).id;
        const sceneId = (await createScene(ctx, bookId, { chapterId, title: 'The well' })).id;
        await saveSceneText(ctx, bookId, sceneId, { html: `<p>${names.map((n) => `${selectionSentences(n).throws}.`).join(' ')}</p>`, baseRevision: 0 });
        const reader = (): FactExtractor => ({
            extract: async () => ({
                ok: true,
                output: { facts: names.map((n) => ({ subject: n, predicate: 'EVENT', object: '', statement: `${selectionSentences(n).throws}.`, quote: selectionSentences(n).throws, storyTimeFrom: '', storyTimeTo: '' })), threads: [] },
                tokensUsed: 1,
                costMicroUsd: 1,
                callIds: [],
            }),
        });
        const queued: string[] = [];
        await executeDraftReadDispatch({ enqueue: async (_n, p) => void queued.push((p as { runId: string }).runId), workspaceIds: [ctx.workspaceId], nightKey: nextTestNight() });
        const undo = setFakeApiKey();
        try {
            for (const runId of queued) expect((await executeDraftRead({ workspaceId: ctx.workspaceId, runId }, { reader, charge: () => undefined, gate: MOUNTED, nightlyCapMicroUsd: 1_000_000_000 })).outcome).toBe('OK');
        } finally {
            undo();
        }
    }

    it('nothing more of the draft is sent, nothing is raised from the answer that was out, and the bible is still checked', async () => {
        const { ctx, bookId, order } = await entries(['Ada', 'Bo'], 3);
        await draftSays(ctx, bookId, ['Ada', 'Bo']);
        await saveContinuitySettings(ctx, bookId, { deepReadsDraft: true });
        const calls: Array<{ name: string | undefined; draft: number }> = [];
        const r = await night(ctx, {
            checker: () => ({
                extract: async (q) => {
                    const [facts, draft] = [linesOf(q.data, 'facts'), linesOf(q.data, 'draft-facts')];
                    calls.push({ name: nameIn(facts), draft: draft.length });
                    if (calls.length === 1) await saveContinuitySettings(ctx, bookId, { deepReadsDraft: false });
                    return answer(draft.length > 0 ? [{ first: 1, second: facts.length + 1, kind: 'OTHER' }] : []);
                },
            }),
        });
        expect(r!.outcome).toBe('OK');
        expect(calls).toEqual([{ name: order[0], draft: 1 }, { name: order[1], draft: 0 }]);
        expect(await proposals(bookId)).toEqual([]);
        expect(await refusals(r!.runId)).toMatchObject({ DRAFT_READING_OFF: 1 });
    });

    it('an entry due only for what the draft says is not checked at all once it is off', async () => {
        const { ctx, bookId, order } = await entries(['Ada', 'Bo'], 3);
        expect((await night(ctx, { checker: () => ({ extract: async () => answer() }) }))!.outcome).toBe('OK');
        await draftSays(ctx, bookId, ['Ada', 'Bo']);
        await saveContinuitySettings(ctx, bookId, { deepReadsDraft: true });
        const seen: Array<string | undefined> = [];
        const r = await night(ctx, {
            checker: () => ({
                extract: async (q) => {
                    seen.push(nameIn(linesOf(q.data, 'facts')));
                    await saveContinuitySettings(ctx, bookId, { deepReadsDraft: false });
                    return answer();
                },
            }),
        });
        expect([r!.outcome, seen]).toEqual(['OK', [order[0]]]);
        expect(await checkOf(bookId)).toMatchObject({ passCursor: null, passTarget: null });
    });
});

describe('a fact named in the answer is gone by then', () => {
    it('superseded while the call was out: the pair is refused NOT_LIVE, and the other pair is kept', async () => {
        const { ctx, bookId } = await entries(['Ada'], 4);
        const r = await night(ctx, {
            checker: () => ({
                extract: async () => {
                    // The facts are shown newest first; the newest is line 1.
                    const [first] = await db((p) => p.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "StoryFact" WHERE "bookId" = ${bookId} ORDER BY "createdAt" DESC, "id" COLLATE "C" LIMIT 1`);
                    await db((p) => p.storyFact.update({ where: { id: first.id }, data: { supersededAt: new Date() } }));
                    return answer([{ first: 1, second: 2, kind: 'VALUE' }, { first: 2, second: 3, kind: 'VALUE' }]);
                },
            }),
        });
        expect(r!.outcome).toBe('OK');
        expect(await refusals(r!.runId)).toMatchObject({ NOT_LIVE: 1 });
        expect(await proposals(bookId)).toHaveLength(1);
    });
});

describe('the selector fails on one entry', () => {
    it('those before it are checked, it is tried for the nights a bad page is, then passed over, and the pass goes on', async () => {
        const { ctx, bookId, order, ids } = await entries(NAMES);
        const seen: Array<string | undefined> = [];
        const deps: ContinuityCheckDeps = {
            select: (input) => {
                if (input.facts.some((f) => f.statement.includes(order[1]))) throw new Error('a fault in the selector');
                return selectHistory(input);
            },
            checker: () => ({ extract: async (q) => (seen.push(nameIn(linesOf(q.data, 'facts'))), answer()) }),
        };
        const first = await night(ctx, deps);
        expect(first!.outcome).toBe('PAGED');
        expect((await runOf(first!.runId)).metrics).toMatchObject({ errorCode: 'SELECTION_FAILED' });
        expect(await runOf(first!.runId)).toMatchObject({ subjectsRemaining: 2 });
        for (let i = 0; i < CONTINUITY_PAGE_FAILURES_MAX; i++) expect((await night(ctx, deps))!.outcome).toBe('INTERNAL');
        const key = `CHARACTER:${ids.get(order[1])}`;
        expect(await checkOf(bookId)).toMatchObject({ passCursor: key, passedOver: [key], pageFailures: 0 });
        expect((await night(ctx, deps))!.outcome).toBe('OK');
        expect(seen).toEqual([order[0], order[2]]);
        expect((await getContinuityPage(ctx, bookId)).nightly).toMatchObject({ complete: false, passedOverOutstanding: 1, parkedSubjects: 1 });
    });
});

describe('a tiny budget, a long book and an interrupted pass', () => {
    it('every oversized entry is checked once, each call halved to fit, whatever night the pass was stopped in', async () => {
        const { ctx, bookId, order } = await entries(NAMES, 60);
        const controller = new AbortController();
        const seen: Array<{ name: string | undefined; facts: number }> = [];
        let charges = 0;
        const deps = (signal?: AbortSignal): ContinuityCheckDeps => ({
            callsPerNight: 2,
            factsPerCall: 40,
            signal,
            // One call may cost what a quarter of a full one does: forty facts are halved twice.
            worstCase: (blocks) => (linesOf(blocks, 'facts').length > CONTINUITY_FACTS_PER_CALL_MIN ? CONTINUITY_CALL_COST_BUDGET_MICRO_USD + 1 : 1),
            charge: () => {
                if (++charges === 2) controller.abort();
            },
            checker: () => ({
                extract: async (q, s) => {
                    if (s?.aborted) return ABORTED;
                    const lines = linesOf(q.data, 'facts');
                    seen.push({ name: nameIn(lines), facts: lines.length });
                    return answer([{ first: 1, second: 2, kind: 'OTHER' }]);
                },
            }),
        });
        expect((await night(ctx, deps(controller.signal)))!.outcome).toBe('ABORTED');
        expect(seen).toEqual([{ name: order[0], facts: CONTINUITY_FACTS_PER_CALL_MIN }]);
        expect((await getContinuityPage(ctx, bookId)).nightly).toMatchObject({ passUnderWay: true, complete: false });
        expect((await night(ctx, deps()))!.outcome).toBe('OK');
        expect(seen).toEqual(order.map((name) => ({ name, facts: CONTINUITY_FACTS_PER_CALL_MIN })));
        expect(charges).toBe(4);
        expect(await proposals(bookId)).toHaveLength(3);
        // Fifty new facts of each entry were in no call: said over the pass's nights, and never read as complete.
        expect((await getContinuityPage(ctx, bookId)).nightly).toMatchObject({ passUnderWay: false, newFactsUnchecked: 150, complete: false });
        expect(await night(ctx, deps())).toBeNull();
    });
});
