/**
 * "What happens between these?" GOES ON WITH ITS BEAT (Phase 3.H; decision
 * D25 as the owner amended it, 2026-11-20), against a real database.
 *
 *   later rounds      once a round has proposed the gap's beat, the next asks
 *                     about the beat's own remaining fields: still the beat not
 *                     yet created (`aboutPending`), never a field its proposal
 *                     holds (rule 5), never a challenge of one
 *   field proposals   reconcile proposes them as ADD-only FIELD proposals that
 *                     name the beat's proposal, with no element and no base
 *                     version, and no second beat for the gap
 *   acceptance        before the beat: 409 END_NOT_CREATED; after it: one
 *                     version of the created element naming the answers; a
 *                     rejected beat or a deleted element: 409 END_GONE; never
 *                     in bulk
 *   the end           the session finishes FRONTIER_EMPTY once nothing is left
 *   the database      the CHECK and the trigger hold the new shape
 */
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createElement, deleteElement, getElement, updateElementFields } from '@/app-layer/usecases/bible-elements';
import { moveElementInOrder } from '@/app-layer/usecases/bible-order';
import { answerQuestion, skipQuestion } from '@/app-layer/usecases/interview-answers';
import { fieldHoldsFor } from '@/app-layer/usecases/interview-generators';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { EnrichmentProposalRepository } from '@/app-layer/repositories/enrichment.repository';
import { InterviewSessionRepository } from '@/app-layer/repositories/interview.repository';
import { frontierOf, loadInterviewState } from '@/app-layer/usecases/interview-state';
import type { QuestionGenerator } from '@/lib/interview/generator';
import { refKey } from '@/lib/interview/frontier';
import { nextRound, startInterview } from '@/app-layer/usecases/interviews';
import { closeRoundAndReconcile } from '@/app-layer/usecases/enrichment-reconcile';
import { acceptProposal, bulkAcceptProposals, getSessionReview, rejectProposal } from '@/app-layer/usecases/enrichment-review';
import { PENDING_SUBJECT_ID } from '@/lib/interview/subjects';
import { ORDER_SCOPE_MAX } from '@/app-layer/usecases/bible-order';
import { AppError } from '@/lib/errors/types';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { stubQuestionEmbedder } from '../helpers/interview';
import { stubReconciler } from '../helpers/enrichment';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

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

type View = Awaited<ReturnType<typeof startInterview>>;

async function answerAndClose(ctx: WorkspaceRequestContext, bookId: string, view: View, words: string) {
    let i = 0;
    for (const q of view.round!.questions) {
        const body = q.kind === 'CHOICE' || q.kind === 'EITHER_OR' ? { choice: q.options![0] } : q.kind === 'SCALE' ? { scale: 3 } : { text: `${words} (${i++})` };
        await answerQuestion(ctx, bookId, view.session.id, q.id, body);
    }
    return closeRoundAndReconcile(ctx, bookId, view.session.id, String(view.round!.number), { skipUnanswered: true }, { reconciler: stubReconciler() });
}

/** Two adjacent beats of the opening act, a BETWEEN session on them, round 1 answered and reconciled: the gap's beat is proposed. */
async function beatProposed() {
    const ctx = workspaceCtx(await createAccount());
    const bookId = (await createBook(ctx, { title: 'The Salt Ledger' })).id;
    const first = await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'The ferry sinks', fields: [{ key: 'act', value: 'opening' }] });
    const second = await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'The trial at Saltmere', fields: [{ key: 'act', value: 'opening' }] });
    await moveElementInOrder(ctx, bookId, first.id, { baseVersion: 1, after: null, before: null });
    await moveElementInOrder(ctx, bookId, second.id, { baseVersion: 1, after: first.id, before: null });
    const view = await startInterview(ctx, bookId, { scope: 'BETWEEN', afterElementId: first.id, beforeElementId: second.id, depth: 3, detail: 3 }, deps);
    const round1Keys = view.round!.questions.flatMap((q) => q.targetsFieldKeys);
    await answerAndClose(ctx, bookId, view, 'The harbour master burns the ledger at the quay');
    const beat = await prisma.enrichmentProposal.findFirstOrThrow({ where: { sessionId: view.session.id, kind: 'NEW_ELEMENT', fillsSlot: true } });
    // What the beat's proposal holds, read as the review reads it (decrypted in the workspace's context).
    const held = (await getSessionReview(ctx, bookId, view.session.id)).newElements.find((n) => n.id === beat.id)!.fields.map((f) => f.field.key);
    return { ctx, bookId, first, second, sessionId: view.session.id, beat, held, round1Keys };
}

/** Round 2 of the session, answered and reconciled: the further-field proposals for the beat. */
async function followUp(at: Awaited<ReturnType<typeof beatProposed>>) {
    const round2 = await nextRound(at.ctx, at.bookId, at.sessionId, deps);
    await answerAndClose(at.ctx, at.bookId, round2, 'Smugglers seize the ferry office before dawn');
    const fields = await prisma.enrichmentProposal.findMany({ where: { sessionId: at.sessionId, kind: 'FIELD' }, include: { citations: true } });
    return { round2, fields };
}

describe('later rounds ask about the proposed beat', () => {
    it('round 2 asks the beat’s remaining fields: still the beat not yet created, nothing its proposal holds, no challenge', async () => {
        const at = await beatProposed();
        const held = at.held;
        expect(held.length).toBeGreaterThan(0);
        const round2 = await nextRound(at.ctx, at.bookId, at.sessionId, deps);
        expect(round2.session.status).not.toBe('COMPLETED');
        const questions = round2.round!.questions;
        expect(questions.length).toBeGreaterThan(0);
        expect(questions.every((q) => q.subjectId === PENDING_SUBJECT_ID && q.elementId === at.first.id)).toBe(true);
        const asked = questions.flatMap((q) => q.targetsFieldKeys);
        for (const key of held) expect(asked).not.toContain(key);
        expect(asked).not.toContain('act');
        expect(questions.every((q) => q.mode === 'FRONTIER')).toBe(true);
    });

    it('its answers become ADD field proposals naming the beat’s proposal, with no element, no base version and no second beat', async () => {
        const at = await beatProposed();
        const { round2, fields } = await followUp(at);
        expect(fields.length).toBeGreaterThan(0);
        for (const f of fields) {
            expect(f).toMatchObject({ elementId: null, targetProposalId: at.beat.id, baseVersion: null, operation: 'ADD', status: 'PENDING' });
            expect(round2.round!.questions.flatMap((q) => q.targetsFieldKeys)).toContain(f.fieldKey);
            expect(f.citations.length).toBeGreaterThan(0);
        }
        expect(await prisma.enrichmentProposal.count({ where: { sessionId: at.sessionId, kind: 'NEW_ELEMENT' } })).toBe(1);
        // The neighbours get no link of their own from a later round.
        expect(await prisma.enrichmentProposal.count({ where: { sessionId: at.sessionId, kind: 'NEW_RELATION', newFromProposalId: null, newToProposalId: null } })).toBe(0);
    });
});

describe('accepting a field of the beat', () => {
    it('waits for the beat (END_NOT_CREATED), then writes one version of the element it created, naming its answers', async () => {
        const at = await beatProposed();
        const { fields } = await followUp(at);
        const field = fields[0];

        const early = await refusal(acceptProposal(at.ctx, at.bookId, at.sessionId, field.id, { baseVersion: 0 }));
        expect(early).toMatchObject({ status: 409, details: { reason: 'END_NOT_CREATED', proposalId: at.beat.id } });
        // The review shows it against the beat, waiting.
        const before = (await getSessionReview(at.ctx, at.bookId, at.sessionId)).fields.find((f) => f.id === field.id)!;
        expect(before).toMatchObject({ elementId: null, slotBeat: { proposalId: at.beat.id, state: 'PENDING' }, bulkEligible: false });
        // Never in bulk, even once the beat exists.
        expect((await refusal(bulkAcceptProposals(at.ctx, at.bookId, at.sessionId, { items: [{ proposalId: field.id, baseVersion: 1 }] }))).details.reason).toBe('BULK_INELIGIBLE');

        const made = await acceptProposal(at.ctx, at.bookId, at.sessionId, at.beat.id, {});
        const elementId = made.elementId!;
        const view = (await getSessionReview(at.ctx, at.bookId, at.sessionId)).fields.find((f) => f.id === field.id)!;
        expect(view).toMatchObject({ elementId, slotBeat: { state: 'CREATED' }, currentValue: null });
        const base = (await getElement(at.ctx, at.bookId, elementId)).versionNumber;
        expect(view.currentVersion).toBe(base);
        expect((await refusal(bulkAcceptProposals(at.ctx, at.bookId, at.sessionId, { items: [{ proposalId: field.id, baseVersion: base }] }))).details.reason).toBe('BULK_INELIGIBLE');

        const decided = await acceptProposal(at.ctx, at.bookId, at.sessionId, field.id, { baseVersion: base });
        expect(decided).toMatchObject({ status: 'ACCEPTED', elementId, versionNumber: base + 1 });
        const stored = await prisma.bibleField.findFirst({ where: { elementId, key: field.fieldKey! } });
        expect(stored).not.toBeNull();
        const version = await prisma.bibleEntryVersion.findFirstOrThrow({ where: { elementId, versionNumber: base + 1 } });
        expect(version.source).toBe('INTERVIEW');
        expect([...version.sourceAnswerIds].sort()).toEqual(field.citations.map((c) => c.answerId).sort());
        const row = await prisma.enrichmentProposal.findUniqueOrThrow({ where: { id: field.id } });
        expect(row.versionId).toBe(version.id);
    });

    it('a rejected beat: its fields are refused END_GONE, and the review says so', async () => {
        const at = await beatProposed();
        const { fields } = await followUp(at);
        await rejectProposal(at.ctx, at.bookId, at.sessionId, at.beat.id);
        expect((await refusal(acceptProposal(at.ctx, at.bookId, at.sessionId, fields[0].id, { baseVersion: 0 }))).details.reason).toBe('END_GONE');
        expect((await getSessionReview(at.ctx, at.bookId, at.sessionId)).fields.find((f) => f.id === fields[0].id)).toMatchObject({ slotBeat: { state: 'GONE' } });
        // It can still be rejected.
        expect((await rejectProposal(at.ctx, at.bookId, at.sessionId, fields[0].id)).status).toBe('REJECTED');
    });

    it('an accepted beat whose element is deleted: its fields are refused END_GONE', async () => {
        const at = await beatProposed();
        const { fields } = await followUp(at);
        const made = await acceptProposal(at.ctx, at.bookId, at.sessionId, at.beat.id, {});
        await deleteElement(at.ctx, at.bookId, made.elementId!);
        expect((await refusal(acceptProposal(at.ctx, at.bookId, at.sessionId, fields[0].id, { baseVersion: 1 }))).details.reason).toBe('END_GONE');
        // The review reads it GONE too, as it reads a rejected beat's: its sentence says "rejected or deleted".
        expect((await getSessionReview(at.ctx, at.bookId, at.sessionId)).fields.find((f) => f.id === fields[0].id)).toMatchObject({ slotBeat: { state: 'GONE' } });
    });

    it('an element deleted while the acceptance waits for its lock is END_GONE too, never a 404', async () => {
        const at = await beatProposed();
        const { fields } = await followUp(at);
        const made = await acceptProposal(at.ctx, at.bookId, at.sessionId, at.beat.id, {});
        let accepting: Promise<unknown> | null = null;
        // A deletion holding the element's lock (as `deleteElement` does) while the acceptance has already read the beat.
        await prisma.$transaction(
            async (tx) => {
                await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bible-element:' + made.elementId}))`;
                accepting = acceptProposal(at.ctx, at.bookId, at.sessionId, fields[0].id, { baseVersion: 1 });
                accepting.catch(() => undefined);
                for (let i = 0; i < 400; i++) {
                    const [row] = await tx.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`;
                    if (Number(row.n) > 0) break;
                    await new Promise((r) => setTimeout(r, 25));
                }
                await tx.$executeRaw`DELETE FROM "BibleElement" WHERE "id" = ${made.elementId}`;
            },
            { timeout: 20_000 },
        );
        const refused = await refusal(accepting!);
        expect(refused).toMatchObject({ status: 409, details: { reason: 'END_GONE' } });
    });
});

describe('the review on a book whose beat order is past ORDER_SCOPE_MAX (#55 item 2)', () => {
    it('loads: only the slot is left unchecked, said, and the beat can still be accepted unplaced', async () => {
        const at = await beatProposed();
        // More placed beats than a whole-order read takes, all after the slot (so the slot itself still stands).
        await prisma.$executeRaw`
            INSERT INTO "BibleElement" ("id", "workspaceId", "bookId", "kind", "name", "slug", "orderRank", "updatedAt")
            SELECT ${at.bookId} || '-bulk-' || i, ${at.ctx.workspaceId}, ${at.bookId}, 'PLOT_BEAT', 'Bulk beat ' || i, 'bulk-beat-' || i, 'zz' || lpad(i::text, 6, '0') || 'z', now()
            FROM generate_series(1, ${ORDER_SCOPE_MAX + 1}) AS i`;

        const review = await getSessionReview(at.ctx, at.bookId, at.sessionId);
        const beat = review.newElements.find((n) => n.id === at.beat.id)!;
        expect(beat.slot).toMatchObject({ afterElementId: at.first.id, beforeElementId: at.second.id, changed: null, choices: [], unavailable: 'ORDER_SCOPE_TOO_LARGE' });
        // Accepting it as proposed still needs the whole order, and says so; unplaced, it is accepted.
        expect((await refusal(acceptProposal(at.ctx, at.bookId, at.sessionId, at.beat.id, {}))).details.reason).toBe('ORDER_SCOPE_TOO_LARGE');
        const made = await acceptProposal(at.ctx, at.bookId, at.sessionId, at.beat.id, { placement: { unplaced: true } });
        expect((await prisma.bibleElement.findUniqueOrThrow({ where: { id: made.elementId! } })).orderRank).toBeNull();
        // A decided beat is not checked against its slot: nothing is unavailable any more.
        expect((await getSessionReview(at.ctx, at.bookId, at.sessionId)).newElements.find((n) => n.id === at.beat.id)!.slot).toMatchObject({ unavailable: null });
    });

    it('a change found without the order is kept when only the places it could go are too many to list (#55 N3)', async () => {
        const at = await beatProposed();
        await prisma.$executeRaw`
            INSERT INTO "BibleElement" ("id", "workspaceId", "bookId", "kind", "name", "slug", "orderRank", "updatedAt")
            SELECT ${at.bookId} || '-bulk-' || i, ${at.ctx.workspaceId}, ${at.bookId}, 'PLOT_BEAT', 'Bulk beat ' || i, 'bulk-beat-' || i, 'zz' || lpad(i::text, 6, '0') || 'z', now()
            FROM generate_series(1, ${ORDER_SCOPE_MAX + 1}) AS i`;
        await prisma.$executeRaw`DELETE FROM "BibleElement" WHERE "id" = ${at.second.id}`;

        const beat = (await getSessionReview(at.ctx, at.bookId, at.sessionId)).newElements.find((n) => n.id === at.beat.id)!;
        expect(beat.slot).toMatchObject({ changed: 'NEIGHBOUR_GONE', choices: [], unavailable: 'ORDER_SCOPE_TOO_LARGE' });
    });

    it('below the bound the slot is checked as before', async () => {
        const at = await beatProposed();
        const beat = (await getSessionReview(at.ctx, at.bookId, at.sessionId)).newElements.find((n) => n.id === at.beat.id)!;
        expect(beat.slot).toMatchObject({ changed: null, unavailable: null });
    });
});

describe('a field the author clears on the accepted beat (#55 item 4)', () => {
    it('is asked again: once the beat’s element exists, the element as it stands wins over its proposal’s first fields', async () => {
        const at = await beatProposed();
        const made = await acceptProposal(at.ctx, at.bookId, at.sessionId, at.beat.id, {});
        const elementId = made.elementId!;
        const cleared = at.held.find((k) => k !== 'act')!;
        expect(await prisma.bibleField.count({ where: { elementId, key: cleared } })).toBe(1);
        const element = await getElement(at.ctx, at.bookId, elementId);
        await updateElementFields(at.ctx, at.bookId, elementId, { baseVersion: element.versionNumber, fields: [{ key: cleared, value: null }] });
        expect(await prisma.bibleField.count({ where: { elementId, key: cleared } })).toBe(0);

        const round2 = await nextRound(at.ctx, at.bookId, at.sessionId, deps);
        const asked = round2.round!.questions.flatMap((q) => q.targetsFieldKeys);
        expect(asked).toContain(cleared);
        // Every other field the element still holds stays answered (rule 5).
        for (const key of at.held.filter((k) => k !== cleared)) expect(asked).not.toContain(key);
    });

    /** The beat accepted, one of its fields cleared on its element, and round 2 asking it again. */
    async function reopened() {
        const at = await beatProposed();
        const made = await acceptProposal(at.ctx, at.bookId, at.sessionId, at.beat.id, {});
        const elementId = made.elementId!;
        const cleared = at.held.find((k) => k !== 'act')!;
        const element = await getElement(at.ctx, at.bookId, elementId);
        await updateElementFields(at.ctx, at.bookId, elementId, { baseVersion: element.versionNumber, fields: [{ key: cleared, value: null }] });
        const round2 = await nextRound(at.ctx, at.bookId, at.sessionId, deps);
        const asking = round2.round!.questions.filter((q) => q.targetsFieldKeys.includes(cleared));
        expect(asking.length).toBeGreaterThan(0);
        return { ...at, elementId, cleared, round2, asking };
    }

    /** Answer every question of a round but those asking `skip`, which are skipped; close and reconcile. */
    async function closeSkipping(at: Awaited<ReturnType<typeof reopened>>, view: View, skip: readonly string[]) {
        let i = 0;
        for (const q of view.round!.questions) {
            if (skip.includes(q.id)) await skipQuestion(at.ctx, at.bookId, at.sessionId, q.id);
            else {
                const body = q.kind === 'CHOICE' || q.kind === 'EITHER_OR' ? { choice: q.options![0] } : q.kind === 'SCALE' ? { scale: 3 } : { text: `The quay lamps fail one by one (${i++})` };
                await answerQuestion(at.ctx, at.bookId, at.sessionId, q.id, body);
            }
        }
        return closeRoundAndReconcile(at.ctx, at.bookId, at.sessionId, String(view.round!.number), { skipUnanswered: true }, { reconciler: stubReconciler() });
    }

    /** What the session asks next: nothing when the close ended it with nothing left to ask (FRONTIER_EMPTY). */
    const askedNext = async (at: Awaited<ReturnType<typeof reopened>>, closed: Awaited<ReturnType<typeof closeSkipping>>) => {
        if (closed.interview.session.status === 'COMPLETED') {
            expect(closed.interview.session.stopReason).toBe('FRONTIER_EMPTY');
            return [];
        }
        const view = await nextRound(at.ctx, at.bookId, at.sessionId, deps);
        // A stopped session answers with its last round, which is not a new one.
        return view.round && view.round.number > at.round2.round!.number ? view.round.questions.flatMap((q) => q.targetsFieldKeys) : [];
    };

    it('asked again and skipped: it is not asked a third time (a skip touches it, as any skip does)', async () => {
        const at = await reopened();
        const closed = await closeSkipping(at, at.round2, at.asking.map((q) => q.id));
        expect(await askedNext(at, closed)).not.toContain(at.cleared);
    });

    it('asked again and answered: its new proposal waits for the author, holds the field, and the field is not asked meanwhile', async () => {
        const at = await reopened();
        const closed = await closeSkipping(at, at.round2, []);
        const pending = await prisma.enrichmentProposal.findMany({ where: { sessionId: at.sessionId, kind: 'FIELD', fieldKey: at.cleared, status: 'PENDING' } });
        expect(pending).toHaveLength(1);
        expect(pending[0]).toMatchObject({ targetProposalId: at.beat.id, elementId: null });
        // The proposal itself holds the field (D30), whatever the session's answers say.
        const holds = await runInWorkspaceContext(at.ctx, (db) => fieldHoldsFor(db, at.ctx, at.bookId, { elementIds: [], relationIds: [], pairs: [], slotBeatProposalId: at.beat.id }));
        expect(holds.has(refKey({ elementId: PENDING_SUBJECT_ID, fieldKey: at.cleared }))).toBe(true);
        expect(await askedNext(at, closed)).not.toContain(at.cleared);
    });

    it('asked again, answered, and its proposal rejected: not asked again, as for any rejected field', async () => {
        const at = await reopened();
        const closed = await closeSkipping(at, at.round2, []);
        const pending = await prisma.enrichmentProposal.findFirstOrThrow({ where: { sessionId: at.sessionId, kind: 'FIELD', fieldKey: at.cleared, status: 'PENDING' } });
        await rejectProposal(at.ctx, at.bookId, at.sessionId, pending.id);
        const holds = await runInWorkspaceContext(at.ctx, (db) => fieldHoldsFor(db, at.ctx, at.bookId, { elementIds: [], relationIds: [], pairs: [], slotBeatProposalId: at.beat.id }));
        expect(holds.has(refKey({ elementId: PENDING_SUBJECT_ID, fieldKey: at.cleared }))).toBe(false);
        expect(await askedNext(at, closed)).not.toContain(at.cleared);
    });

    /**
     * A PENDING field proposal for `fieldKey`, naming `targetProposalId`, that cites `answerIds`: written as reconcile
     * writes one (`EnrichmentProposalRepository.create`, sealed in the workspace's context).
     */
    async function pendingFieldProposal(at: Awaited<ReturnType<typeof beatProposed>>, targetProposalId: string, fieldKey: string, answerIds: readonly string[]) {
        return runInWorkspaceContext(at.ctx, (db) =>
            EnrichmentProposalRepository.create(
                db,
                at.ctx.workspaceId,
                { bookId: at.bookId, sessionId: at.sessionId, roundId: at.beat.roundId, kind: 'FIELD', elementId: null, fieldKey, operation: 'ADD', proposedValue: JSON.stringify('The ferry bell rings twice'), baseVersion: null, newKind: null, newName: null, newSummary: null, flags: [], targetProposalId },
                answerIds,
            ),
        );
    }

    /** The fields a NEW round asks (`nextRound` answers a stopped session with its last round, which is not new). */
    const newlyAsked = (view: View, after: number) => (view.round && view.round.number > after ? view.round.questions.flatMap((q) => q.targetsFieldKeys) : []);

    /** The answers a proposal cites. */
    const citedBy = async (proposalId: string) => (await prisma.enrichmentCitation.findMany({ where: { proposalId } })).map((c) => c.answerId);

    /** The beat accepted and one of its fields cleared, its used-up answers (the beat's citations) touching it no more. */
    async function clearedOnly() {
        const at = await beatProposed();
        const made = await acceptProposal(at.ctx, at.bookId, at.sessionId, at.beat.id, {});
        const cleared = at.held.find((k) => k !== 'act')!;
        const element = await getElement(at.ctx, at.bookId, made.elementId!);
        await updateElementFields(at.ctx, at.bookId, made.elementId!, { baseVersion: element.versionNumber, fields: [{ key: cleared, value: null }] });
        return { ...at, cleared, usedUp: await citedBy(at.beat.id) };
    }

    it('the hold alone keeps it from being asked while its proposal waits, at planning (N-c)', async () => {
        const at = await clearedOnly();
        // A proposal for the cleared field citing only the USED-UP answers: no answer touches the field, the hold alone does.
        await pendingFieldProposal(at, at.beat.id, at.cleared, at.usedUp);
        const round2 = await nextRound(at.ctx, at.bookId, at.sessionId, deps);
        expect(newlyAsked(round2, 1)).not.toContain(at.cleared);
        // With nothing else left, the session waits on the author's decision (D30), it does not ask.
        if (newlyAsked(round2, 1).length === 0) expect(round2.session).toMatchObject({ status: 'PAUSED', stopReason: 'AWAITING_DECISIONS' });
    });

    it('the hold alone keeps it from being asked when its proposal arrives while the round is worded, at persist (N-c)', async () => {
        const at = await clearedOnly();
        const inner = fakeGenerator();
        let raised = false;
        // The proposal lands between the plan and the persist (another tab's reconcile, say).
        const generator: QuestionGenerator = {
            unavailableReason: () => null,
            async generateCandidates(request) {
                if (!raised) {
                    raised = true;
                    await pendingFieldProposal(at, at.beat.id, at.cleared, at.usedUp);
                }
                return inner.generateCandidates(request);
            },
        };
        const round2 = await nextRound(at.ctx, at.bookId, at.sessionId, { ...deps, generator });
        // It was planned (the generator was asked to word it), then dropped at persist.
        expect(inner.calls.some((c) => JSON.stringify(c).includes(at.cleared))).toBe(true);
        expect(newlyAsked(round2, 1)).not.toContain(at.cleared);
    });

    it('a rejected beat’s leftover field proposals hold nothing once another beat holds the slot (S-a)', async () => {
        const at = await beatProposed();
        // The field round 2 would ask first: open, and no answer of the session touches it.
        const askable = await runInWorkspaceContext(at.ctx, async (db) => {
            const session = (await InterviewSessionRepository.find(db, at.ctx.workspaceId, at.bookId, at.sessionId))!;
            return frontierOf(await loadInterviewState(db, at.ctx, session), session.depth).frontier.find((e) => e.elementId === PENDING_SUBJECT_ID)!.fieldKey;
        });
        // B1's leftover: a field proposal for it, still PENDING after B1 is rejected (it can never be accepted: END_GONE).
        await pendingFieldProposal(at, at.beat.id, askable, (await citedBy(at.beat.id)).slice(0, 1));
        await rejectProposal(at.ctx, at.bookId, at.sessionId, at.beat.id);
        // B2: another beat for the same slot, the slot's holder now.
        const b1Citations = await citedBy(at.beat.id);
        const b1Value = await runInWorkspaceContext(at.ctx, async (db) => (await db.enrichmentProposal.findUniqueOrThrow({ where: { id: at.beat.id }, select: { proposedValue: true } })).proposedValue);
        const b2 = await runInWorkspaceContext(at.ctx, (db) =>
            EnrichmentProposalRepository.create(
                db,
                at.ctx.workspaceId,
                { bookId: at.bookId, sessionId: at.sessionId, roundId: at.beat.roundId, kind: 'NEW_ELEMENT', elementId: null, fieldKey: null, operation: null, proposedValue: b1Value, baseVersion: null, newKind: 'PLOT_BEAT', newName: 'The quay goes dark', newSummary: null, flags: [], fillsSlot: true },
                b1Citations,
            ),
        );

        const holds = await runInWorkspaceContext(at.ctx, (db) => fieldHoldsFor(db, at.ctx, at.bookId, { elementIds: [], relationIds: [], pairs: [], slotBeatProposalId: b2.id }));
        expect(holds.has(refKey({ elementId: PENDING_SUBJECT_ID, fieldKey: askable }))).toBe(false);
        const round2 = await nextRound(at.ctx, at.bookId, at.sessionId, deps);
        expect(newlyAsked(round2, 1)).toContain(askable);
    });

    it('before the beat is accepted nothing changes: its proposal’s first fields are never asked', async () => {
        const at = await beatProposed();
        const round2 = await nextRound(at.ctx, at.bookId, at.sessionId, deps);
        const asked = round2.round!.questions.flatMap((q) => q.targetsFieldKeys);
        for (const key of at.held) expect(asked).not.toContain(key);
    });
});

describe('the session runs to its end', () => {
    it('round after round about the beat, it finishes FRONTIER_EMPTY; a field the accepted beat holds is not asked', async () => {
        const at = await beatProposed();
        // Accept the beat mid-session, and fill one more of its fields on the element itself.
        const made = await acceptProposal(at.ctx, at.bookId, at.sessionId, at.beat.id, {});
        const element = await getElement(at.ctx, at.bookId, made.elementId!);
        const held = new Set([...at.held, 'act']);
        const free = (await prisma.bibleField.findMany({ where: { elementId: element.id }, select: { key: true } })).map((f) => f.key);
        for (const k of free) held.add(k);
        let view = await nextRound(at.ctx, at.bookId, at.sessionId, deps);
        const asked: string[] = [];
        for (let i = 0; i < 12 && view.session.status !== 'COMPLETED'; i++) {
            const keys = view.round!.questions.flatMap((q) => q.targetsFieldKeys);
            for (const k of keys) expect(held.has(k)).toBe(false);
            expect(view.round!.questions.every((q) => q.subjectId === PENDING_SUBJECT_ID)).toBe(true);
            asked.push(...keys);
            const closed = await answerAndClose(at.ctx, at.bookId, view, 'The lamp at the quay goes dark');
            if (closed.interview.session.status === 'COMPLETED') {
                view = closed.interview;
                break;
            }
            view = await nextRound(at.ctx, at.bookId, at.sessionId, deps);
        }
        expect(asked.length).toBeGreaterThan(0);
        expect(view.session).toMatchObject({ status: 'COMPLETED', stopReason: 'FRONTIER_EMPTY' });
    });
});

describe('the database holds the shape', () => {
    it('a FIELD proposal names an element or a slot’s beat, never both; a beat field is ADD only and has no base; the target is its session’s beat', async () => {
        const at = await beatProposed();
        const { fields } = await followUp(at);
        const f = fields[0];
        const insert = (patch: Record<string, unknown>) =>
            prisma.enrichmentProposal.create({
                data: {
                    workspaceId: f.workspaceId,
                    bookId: f.bookId,
                    sessionId: f.sessionId,
                    roundId: f.roundId,
                    kind: 'FIELD',
                    fieldKey: f.fieldKey,
                    operation: 'ADD',
                    proposedValue: '"The lamp at the quay goes dark."',
                    targetProposalId: at.beat.id,
                    ...patch,
                },
            });
        await expect(insert({ operation: 'UPDATE' })).rejects.toThrow(/EnrichmentProposal_kind_shape/);
        await expect(insert({ baseVersion: 1 })).rejects.toThrow(/EnrichmentProposal_kind_shape/);
        await expect(insert({ elementId: at.first.id, baseVersion: 1 })).rejects.toThrow(/EnrichmentProposal_kind_shape/);
        // Another kind of proposal of the session (a link) is not a beat.
        const link = await prisma.enrichmentProposal.findFirst({ where: { sessionId: at.sessionId, kind: 'NEW_RELATION' } });
        expect(link).not.toBeNull();
        await expect(insert({ targetProposalId: link!.id })).rejects.toThrow(/ENRICHMENT_TARGET_NOT_SLOT_BEAT/);
    });
});
