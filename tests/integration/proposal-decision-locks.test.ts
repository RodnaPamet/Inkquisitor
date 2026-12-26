/**
 * AUDIT LAST FOR A PROPOSAL'S DECISION, against a real PostgreSQL. The audit
 * lock is held to commit, so a transaction that writes a row after its first
 * audit row can deadlock (40P01) with one that holds that row and waits to
 * append its own audit row. A rejection decides the proposal's row and then
 * audits; the acceptances below once audited first:
 *
 *   a new element (interview or research)   the create appended its audit row
 *                                           before the proposal was decided;
 *                                           now the row is taken first
 *   a new relation                          the same, through the relation's
 *                                           create; now its audit row waits
 *                                           until the proposal is decided
 *   a bulk acceptance across elements       the first element's audit row was
 *                                           written before the next element's
 *                                           proposals were decided; now every
 *                                           audit row comes after every row
 *
 * The interleaving is forced, never timed: the rejection decides the row and
 * then holds, the acceptance runs until it waits on that row (read from
 * pg_stat_activity), and only then does the rejection go on to its audit row.
 * Either order of the two is a decision: one wins, the other is a 409.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { answerQuestion } from '@/app-layer/usecases/interview-answers';
import { startInterview } from '@/app-layer/usecases/interviews';
import { closeRoundAndReconcile } from '@/app-layer/usecases/enrichment-reconcile';
import { acceptProposal, bulkAcceptProposals, getSessionReview, rejectProposal } from '@/app-layer/usecases/enrichment-review';
import { acceptResearchProposal, rejectResearchProposal } from '@/app-layer/usecases/research-review';
import { EnrichmentProposalRepository } from '@/app-layer/repositories/enrichment.repository';
import { ResearchProposalRepository } from '@/app-layer/repositories/research.repository';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { AppError } from '@/lib/errors/types';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { FRONTIER_ONLY, stubQuestionEmbedder } from '../helpers/interview';
import { scripted, seedReconciledRound, stubReconciler } from '../helpers/enrichment';
import { seedResearchRun } from '../helpers/research';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

async function book() {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const bookId = (await createBook(ctx, { title: 'The Salt Ledger' })).id;
    return { ctx, bookId };
}

/** Resolve once some backend of THIS database waits on another transaction's row (the server is shared). */
async function untilWaitingOnRow(): Promise<void> {
    for (let i = 0; i < 800; i++) {
        const [row] = await prisma.$queryRaw<Array<{ n: bigint }>>`
            SELECT count(*) AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock' AND wait_event IN ('transactionid', 'tuple')`;
        if (Number(row.n) > 0) return;
        await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('nothing waited on a row');
}

type Decide<D> = (db: Prisma.TransactionClient, workspaceId: string, proposalId: string, data: D) => Promise<boolean>;

/**
 * Reject `proposalId` and accept it (or a batch holding it) at once, in the order that deadlocked: the rejection
 * decides the row and holds; the acceptance runs until it waits on that row; then the rejection audits.
 */
async function rejectWhileAccepting<D extends { status: string }>(repo: { decide: Decide<D> }, proposalId: string, reject: () => Promise<unknown>, accept: () => Promise<unknown>) {
    const real: Decide<D> = repo.decide.bind(repo);
    let held!: () => void;
    const holding = new Promise<void>((r) => (held = r));
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    const spy = jest.spyOn(repo, 'decide').mockImplementation(async (db, workspaceId, id, data) => {
        const decided = await real(db, workspaceId, id, data);
        if (id === proposalId && data.status === 'REJECTED') {
            held();
            await released;
        }
        return decided;
    });
    try {
        const rejected = reject();
        await holding;
        const accepted = accept();
        await untilWaitingOnRow();
        release();
        const [r, a] = await Promise.allSettled([rejected, accepted]);
        return { r, a };
    } finally {
        spy.mockRestore();
    }
}

/** The acceptance lost to the rejection as a decision does: 409 PROPOSAL_DECIDED, never a deadlock. */
function expectDecidedFirst(outcome: { r: PromiseSettledResult<unknown>; a: PromiseSettledResult<unknown> }) {
    if (outcome.r.status === 'rejected') throw outcome.r.reason;
    expect(outcome.a.status).toBe('rejected');
    const err = (outcome.a as PromiseRejectedResult).reason as unknown;
    if (!(err instanceof AppError)) throw err;
    expect({ status: err.status, reason: (err.details as { reason?: unknown } | undefined)?.reason }).toEqual({ status: 409, reason: 'PROPOSAL_DECIDED' });
}

/** A SELECTION of two characters whose one round proposes `output` (the reconciler sees the round's answers). */
async function selectionProposing(ctx: WorkspaceRequestContext, bookId: string, output: (ids: { mara: string; tam: string; answerId: string }) => unknown) {
    const mara = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Mara Vell' })).id;
    const tam = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Tam Vell' })).id;
    const view = await startInterview(ctx, bookId, { scope: 'SELECTION', elementIds: [mara, tam], relationIds: [], depth: 2, detail: 3, generatorsOff: [...FRONTIER_ONLY] }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
    for (const q of view.round!.questions) {
        const body = q.kind === 'CHOICE' || q.kind === 'EITHER_OR' ? { choice: q.options![0] } : q.kind === 'SCALE' ? { scale: 3 } : { text: 'Mara Vell loves Tam Vell, and Ilse Varga keeps the ferry for them both.' };
        await answerQuestion(ctx, bookId, view.session.id, q.id, body);
    }
    const reconciler = scripted((facts) => output({ mara, tam, answerId: facts.answers.find((a) => typeof a.answer === 'string' && a.answer.includes('Mara Vell loves'))!.answerId }));
    const closed = await closeRoundAndReconcile(ctx, bookId, view.session.id, String(view.round!.number), { skipUnanswered: true }, { reconciler });
    expect(closed.reconcile).toMatchObject({ status: 'DONE', outcome: 'OK' });
    return { sessionId: view.session.id, mara, tam };
}

describe('a concurrent accept and reject of one proposal never deadlock (AUDIT LAST)', () => {
    it('a new element: the rejection wins and the acceptance is a 409, creating nothing', async () => {
        const { ctx, bookId } = await book();
        const { sessionId } = await selectionProposing(ctx, bookId, ({ answerId }) => ({ operations: [], newElements: [{ kind: 'CHARACTER', name: 'Ilse Varga', summary: null, fillsSlot: false, cites: [answerId] }], newRelations: [] }));
        const [proposal] = (await getSessionReview(ctx, bookId, sessionId)).newElements;
        expect(proposal).toBeDefined();
        const outcome = await rejectWhileAccepting(
            EnrichmentProposalRepository,
            proposal.id,
            () => rejectProposal(ctx, bookId, sessionId, proposal.id),
            () => acceptProposal(ctx, bookId, sessionId, proposal.id, {}),
        );
        expectDecidedFirst(outcome);
        expect((await prisma.enrichmentProposal.findUniqueOrThrow({ where: { id: proposal.id } })).status).toBe('REJECTED');
        expect(await prisma.bibleElement.count({ where: { bookId, name: 'Ilse Varga' } })).toBe(0);
    }, 60_000);

    it('a new relation: the rejection wins and the acceptance is a 409, creating nothing', async () => {
        const { ctx, bookId } = await book();
        const { sessionId } = await selectionProposing(ctx, bookId, ({ mara, tam, answerId }) => ({ operations: [], newElements: [], newRelations: [{ fromElementId: mara, toElementId: tam, type: 'related_to', note: null, fields: [], cites: [answerId] }] }));
        const [proposal] = (await getSessionReview(ctx, bookId, sessionId)).newRelations;
        expect(proposal).toMatchObject({ from: { exists: true }, to: { exists: true } });
        const outcome = await rejectWhileAccepting(
            EnrichmentProposalRepository,
            proposal.id,
            () => rejectProposal(ctx, bookId, sessionId, proposal.id),
            () => acceptProposal(ctx, bookId, sessionId, proposal.id, {}),
        );
        expectDecidedFirst(outcome);
        expect((await prisma.enrichmentProposal.findUniqueOrThrow({ where: { id: proposal.id } })).status).toBe('REJECTED');
        expect(await prisma.bibleRelation.count({ where: { bookId } })).toBe(0);
    }, 60_000);

    it('a bulk acceptance across two elements: the rejection wins and the batch is a 409, writing nothing', async () => {
        const { ctx, bookId } = await book();
        const mara = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Mara Vell' })).id;
        const tam = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Tam Vell' })).id;
        const view = await startInterview(ctx, bookId, { scope: 'SELECTION', elementIds: [mara, tam], relationIds: [], depth: 2, detail: 3, generatorsOff: [...FRONTIER_ONLY] }, { generator: fakeGenerator(), embedder: stubQuestionEmbedder });
        const sessionId = view.session.id;
        for (const q of view.round!.questions) {
            const body = q.kind === 'CHOICE' || q.kind === 'EITHER_OR' ? { choice: q.options![0] } : q.kind === 'SCALE' ? { scale: 3 } : { text: `The ${q.targetsFieldKeys[0].split('_').join(' ')} is plain and true.` };
            await answerQuestion(ctx, bookId, sessionId, q.id, body);
        }
        await closeRoundAndReconcile(ctx, bookId, sessionId, String(view.round!.number), { skipUnanswered: true }, { reconciler: stubReconciler() });
        const eligible = (await getSessionReview(ctx, bookId, sessionId)).fields.filter((f) => f.bulkEligible);
        const elements = [...new Set(eligible.map((f) => f.elementId!))].sort();
        expect(elements).toHaveLength(2);
        // The rejection takes a proposal of the element the batch reaches LAST (elements are taken in id order).
        const target = eligible.find((f) => f.elementId === elements[1])!;
        const versionsBefore = await prisma.bibleEntryVersion.count({ where: { bookId } });
        const outcome = await rejectWhileAccepting(
            EnrichmentProposalRepository,
            target.id,
            () => rejectProposal(ctx, bookId, sessionId, target.id),
            () => bulkAcceptProposals(ctx, bookId, sessionId, { items: eligible.map((f) => ({ proposalId: f.id, baseVersion: f.currentVersion })) }),
        );
        expectDecidedFirst(outcome);
        expect((await prisma.enrichmentProposal.findUniqueOrThrow({ where: { id: target.id } })).status).toBe('REJECTED');
        expect(await prisma.bibleEntryVersion.count({ where: { bookId } })).toBe(versionsBefore);
    }, 60_000);

    it('a research proposal’s new element: the rejection wins and the acceptance is a 409, creating nothing', async () => {
        const { ctx, bookId } = await book();
        const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Edda Hawkwood' })).id;
        const { runId } = await seedResearchRun(ctx, bookId, elementId);
        const findings = await prisma.researchFinding.findMany({ where: { runId }, select: { id: true }, take: 1 });
        expect(findings).toHaveLength(1);
        const proposal = await runInWorkspaceContext(ctx, (db) =>
            ResearchProposalRepository.create(db, ctx.workspaceId, {
                bookId,
                runId,
                operation: 'NEW_ELEMENT',
                elementId: null,
                fieldKey: null,
                proposedValue: null,
                baseVersion: null,
                newKind: 'RESEARCH',
                newName: 'Hooding hawks',
                newSummary: null,
                rationale: 'The finding describes a practice worth keeping.',
                flags: [],
                findingIds: findings.map((f) => f.id),
            }),
        );
        const outcome = await rejectWhileAccepting(
            ResearchProposalRepository,
            proposal.id,
            () => rejectResearchProposal(ctx, bookId, proposal.id),
            () => acceptResearchProposal(ctx, bookId, proposal.id, {}),
        );
        expectDecidedFirst(outcome);
        expect((await prisma.researchProposal.findUniqueOrThrow({ where: { id: proposal.id } })).status).toBe('REJECTED');
        expect(await prisma.bibleElement.count({ where: { bookId, name: 'Hooding hawks' } })).toBe(0);
    }, 60_000);
});

describe('the reverse order still decides once', () => {
    it('an acceptance that holds the row first wins, and the rejection is a 409', async () => {
        const { ctx, bookId } = await book();
        const elementId = (await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Brannoc Weir' })).id;
        const { sessionId } = await seedReconciledRound(ctx, bookId, elementId, { reconciler: scripted((f) => ({ operations: [], newElements: [{ kind: 'CHARACTER', name: 'Ilse Varga', summary: null, fillsSlot: false, cites: [f.answers.find((a) => a.status === 'ANSWERED')!.answerId] }], newRelations: [] })) }, () => 'Ilse Varga keeps the ferry.');
        const [proposal] = (await getSessionReview(ctx, bookId, sessionId)).newElements;
        const [accepted, rejected] = await Promise.allSettled([acceptProposal(ctx, bookId, sessionId, proposal.id, {}), rejectProposal(ctx, bookId, sessionId, proposal.id)]);
        // Whichever ran first decided it; the other is a 409, never a 500.
        const outcomes = [accepted, rejected].map((o) => (o.status === 'fulfilled' ? 'decided' : o.reason instanceof AppError ? `${o.reason.status}:${String((o.reason.details as { reason?: unknown } | undefined)?.reason)}` : o.reason));
        expect(outcomes.sort()).toEqual(['409:PROPOSAL_DECIDED', 'decided']);
    }, 60_000);
});
