/**
 * A job acting for a requester asks whether the requester's book scope still reaches the row's book (issue #111, the
 * review's SF3). A co-author queues work on a book it was granted; the owner then moves its grant to another book. The
 * job, when it runs, finds a requester who may no longer act on that book and refuses with its existing code
 * (REQUESTER_NOT_PERMITTED, AUTHOR_NOT_PERMITTED, NO_ACTOR), recorded under the job's own scope — never a claim
 * attempted in the requester's context, which cannot see the row once the database holds the scope (deploy 2: the
 * claim's UPDATE is hidden and the row is left QUEUED, re-queued until its attempts are spent).
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { memberContext } from '@/app-layer/member-context';
import { createInvite, redeemInvite, setCollaboratorBooks } from '@/app-layer/usecases/invites';
import { getElement, updateElement } from '@/app-layer/usecases/bible-elements';
import { requestExport } from '@/app-layer/usecases/exports';
import { executeExportBuild } from '@/app-layer/usecases/export-build';
import { createResearchBrief, dispatchResearchRun } from '@/app-layer/usecases/research-briefs';
import { executeResearchRun } from '@/app-layer/usecases/research-run';
import { dispatchIngestion, uploadSource } from '@/app-layer/usecases/source-library';
import { executeSourceIngest } from '@/app-layer/usecases/source-ingest';
import { getStressTestPage, startStressTest, executeStressTest } from '@/app-layer/usecases/stress-tests';
import { executeBibleFactExtraction } from '@/app-layer/usecases/bible-facts';
import { FactExtractionRepository } from '@/app-layer/repositories/fact-layer.repository';
import { seedBible, type SeededBible } from '../helpers/bible';
import { withTempStorageRoot } from '../helpers/exports';
import { MOUNTED_GATE } from '../helpers/research';
import { CLEAN_SCAN } from '../helpers/sources';
import { MOUNTED } from '../helpers/interrogation';
import { ANY_DUE } from '../helpers/facts';
import { setFakeApiKey } from '../helpers/fake-anthropic';
import { createAccount, uniqueEmail, workspaceCtx } from '../helpers/workspaces';

let owner: WorkspaceRequestContext;
let granted: SeededBible;
let other: SeededBible;
let co: WorkspaceRequestContext;
let membershipId: string;
let undoKey: () => void;
let undoStorage: () => void;

beforeAll(async () => {
    undoStorage = withTempStorageRoot('ink-job-requester-scope-');
    undoKey = setFakeApiKey();
    owner = workspaceCtx(await createAccount());
    granted = await seedBible(owner, 'granted');
    other = await seedBible(owner, 'other');
    const email = uniqueEmail('moved-co-author');
    const account = await createAccount({ email });
    const { link } = await createInvite(owner, { email, kind: 'CO_AUTHOR', bookIds: [granted.bookId] }, { send: async () => ({ delivered: true }) });
    await redeemInvite({ requestId: randomUUID(), userId: account.userId }, link.split('#t=')[1]);
    const m = await prisma.workspaceMembership.findFirstOrThrow({
        where: { workspaceId: owner.workspaceId, userId: account.userId },
        select: { id: true, role: true, collaboratorKind: true, bookGrants: { select: { bookId: true } } },
    });
    membershipId = m.id;
    co = memberContext({ requestId: randomUUID(), userId: account.userId, workspaceId: owner.workspaceId, workspaceSlug: owner.workspaceSlug }, m);
});

afterAll(async () => {
    undoKey();
    undoStorage();
    await prisma.$disconnect();
});

/** Queue the work as the co-author on its granted book, then move the grant away, then run the job. */
async function queuedThenMoved<T>(queue: () => Promise<T>): Promise<T> {
    await setCollaboratorBooks(owner, membershipId, [granted.bookId]);
    const queued = await queue();
    await setCollaboratorBooks(owner, membershipId, [other.bookId]);
    return queued;
}

it('an export the co-author asked for fails REQUESTER_NOT_PERMITTED, recorded', async () => {
    const jobs: Array<{ workspaceId: string; exportId: string }> = [];
    const requested = await queuedThenMoved(() => requestExport(co, granted.bookId, { kind: 'BIBLE_MARKDOWN' }, { enqueue: async (p) => void jobs.push(p) }));
    expect(await executeExportBuild(jobs[0])).toMatchObject({ ran: true, status: 'FAILED', failureReason: 'REQUESTER_NOT_PERMITTED' });
    expect(await prisma.export.findUniqueOrThrow({ where: { id: requested.id }, select: { status: true, failureReason: true } })).toEqual({ status: 'FAILED', failureReason: 'REQUESTER_NOT_PERMITTED' });
});

it('a research run the co-author dispatched ends REQUESTER_NOT_PERMITTED, recorded', async () => {
    const { runId } = await queuedThenMoved(async () => {
        const brief = await createResearchBrief(co, granted.bookId, { question: 'How were salt roads tolled?', purpose: 'Methods.', scopeElementIds: [granted.characterId], depth: 'QUICK' });
        return dispatchResearchRun(co, granted.bookId, brief.id, { gate: MOUNTED_GATE, enqueue: async () => undefined });
    });
    expect(await executeResearchRun({ workspaceId: owner.workspaceId, runId }, { gate: MOUNTED_GATE })).toEqual({ ran: true, outcome: 'REQUESTER_NOT_PERMITTED' });
    expect(await prisma.researchRun.findUniqueOrThrow({ where: { id: runId }, select: { outcome: true } })).toEqual({ outcome: 'REQUESTER_NOT_PERMITTED' });
});

it("an ingestion into the book's library stops REQUESTER_NOT_PERMITTED, recorded", async () => {
    const source = await queuedThenMoved(async () => {
        const s = await uploadSource(co, { kind: 'book', bookId: granted.bookId }, { bytes: new TextEncoder().encode(`Mara wants the salt road reopened ${randomUUID()}.`), filename: 'notes.txt' }, { scan: CLEAN_SCAN });
        await dispatchIngestion(co, s.id, { confirmWorstCaseMicroUsd: s.worstCaseMicroUsd }, { enqueue: async () => undefined });
        return s;
    });
    const extractor = jest.fn();
    expect((await executeSourceIngest({ workspaceId: owner.workspaceId, sourceId: source.id }, { extractor: extractor as never })).outcome).toBe('REQUESTER_NOT_PERMITTED');
    expect(extractor).not.toHaveBeenCalled();
    expect(await prisma.source.findUniqueOrThrow({ where: { id: source.id }, select: { outcome: true } })).toEqual({ outcome: 'REQUESTER_NOT_PERMITTED' });
});

it('a stress test the co-author confirmed ends NO_ACTOR, recorded', async () => {
    const queued: Array<{ workspaceId: string; stressTestId: string }> = [];
    const view = await queuedThenMoved(async () => {
        const page = await getStressTestPage(co, granted.bookId, { gate: MOUNTED });
        return startStressTest(co, granted.bookId, { confirmWorstCaseMicroUsd: page.estimate!.worstMicroUsd }, { gate: MOUNTED, enqueue: async (p) => void queued.push(p) });
    });
    const tester = jest.fn();
    expect(await executeStressTest(queued[0], { gate: MOUNTED, charge: () => undefined, tester: tester as never })).toEqual({ ran: true, outcome: 'NO_ACTOR' });
    expect(tester).not.toHaveBeenCalled();
    expect(await prisma.stressTest.findUniqueOrThrow({ where: { id: view.id }, select: { outcome: true } })).toEqual({ outcome: 'NO_ACTOR' });
});

it("a fact extraction of the co-author's save ends AUTHOR_NOT_PERMITTED, recorded", async () => {
    const extractionId = await queuedThenMoved(async () => {
        const { versionNumber } = await getElement(co, granted.bookId, granted.characterId);
        await updateElement(co, granted.bookId, granted.characterId, { summary: `Mara keeps the weir ${randomUUID()}.`, baseVersion: versionNumber });
        const version = await prisma.bibleEntryVersion.findFirstOrThrow({ where: { elementId: granted.characterId, authorId: co.userId }, orderBy: { versionNumber: 'desc' }, select: { id: true } });
        const row = await prisma.bibleFactExtraction.findFirstOrThrow({ where: { bibleVersionId: version.id }, select: { id: true } });
        expect(await runInWorkspaceContext(owner, (db) => FactExtractionRepository.markQueued(db, owner.workspaceId, row.id, new Date(), ANY_DUE))).toBe(true);
        return row.id;
    });
    const extractor = jest.fn();
    const r = await executeBibleFactExtraction({ workspaceId: owner.workspaceId, extractionId }, { extractor: extractor as never, charge: () => undefined, gate: () => ({ mounted: true, recordKind: 'structural' }) });
    expect(r.outcome).toBe('AUTHOR_NOT_PERMITTED');
    expect(extractor).not.toHaveBeenCalled();
    expect(await prisma.bibleFactExtraction.findUniqueOrThrow({ where: { id: extractionId }, select: { outcome: true } })).toEqual({ outcome: 'AUTHOR_NOT_PERMITTED' });
});

it('the same co-author, still granted the book, is the one the job acts as (the check refuses only the moved grant)', async () => {
    const jobs: Array<{ workspaceId: string; exportId: string }> = [];
    await setCollaboratorBooks(owner, membershipId, [granted.bookId]);
    await requestExport(co, granted.bookId, { kind: 'BIBLE_MARKDOWN' }, { enqueue: async (p) => void jobs.push(p) });
    const r = await executeExportBuild(jobs[0]);
    expect(r).toMatchObject({ ran: true });
    expect(r.failureReason).not.toBe('REQUESTER_NOT_PERMITTED');
});
