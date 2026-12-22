/**
 * Interviews from the canvas against a real PostgreSQL (Phase 3.3, D24).
 *
 *   SELECTION ("Grill this")   the frontier holds the selected elements, the
 *                              relations selected and every relation between
 *                              two selected elements — and nothing else; an
 *                              empty selection is SCOPE_EMPTY, another book's
 *                              element a 404
 *   an edge alone              a session about one relation: its questions are
 *                              about the relation's fields, filed under its
 *                              declaring end with the relation named; a field
 *                              the relation already holds is not asked (rule 5)
 *   BETWEEN                    two neighbouring beats; the stub reconciler
 *                              proposes the beat between them and two causal
 *                              links; a link waits for its new end
 *                              (END_NOT_CREATED), the beat accepted is placed
 *                              between the two in story order, then the links
 *                              are created with a version naming their answers
 *   RELATION_FIELD             accepting writes the relation's next version
 *                              under its lock (VERSION_CONFLICT otherwise)
 *   cross-book                 a slot or selection naming another book's
 *                              element is refused before anything is written
 *   the bundle                 relation fields export and import back
 *   search                     a relation's field is found from both ends
 */
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createElement, deleteElement } from '@/app-layer/usecases/bible-elements';
import { addRelation, getRelation, saveRelationFields } from '@/app-layer/usecases/bible-relations';
import { moveElementInOrder } from '@/app-layer/usecases/bible-order';
import { answerQuestion } from '@/app-layer/usecases/interview-answers';
import { startInterview } from '@/app-layer/usecases/interviews';
import { loadInterviewPage } from '@/app-layer/usecases/interview-pages';
import { closeRoundAndReconcile } from '@/app-layer/usecases/enrichment-reconcile';
import { acceptProposal, getSessionReview, listPendingStructure, rejectProposal } from '@/app-layer/usecases/enrichment-review';
import { searchBook } from '@/app-layer/usecases/book-search';
import { exportBibleBundle } from '@/app-layer/usecases/bible-export';
import { importBibleBundle, type ImportDeps } from '@/app-layer/usecases/bible-import';
import type { ScanResult } from '@/lib/storage/av-scan';
import { compareRanks } from '@/lib/bible/story-order';
import { PENDING_SUBJECT_ID } from '@/lib/interview/subjects';
import { AppError } from '@/lib/errors/types';
import { ZodError } from 'zod';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { fakeGenerator } from '../helpers/fake-question-generator';
import { stubQuestionEmbedder } from '../helpers/interview';
import { scripted, seedReconciledRound, stubReconciler } from '../helpers/enrichment';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

async function refusal(p: Promise<unknown>): Promise<{ status: number; details: Record<string, unknown> }> {
    try {
        await p;
    } catch (err) {
        if (err instanceof AppError) return { status: err.status, details: (err.details ?? {}) as Record<string, unknown> };
        if (err instanceof ZodError) return { status: 400, details: {} };
        throw err;
    }
    throw new Error('expected a refusal');
}

const clean: ImportDeps = { scan: async (): Promise<ScanResult> => ({ status: 'CLEAN', engine: 'test', durationMs: 0 }) };

const deps = { generator: fakeGenerator(), embedder: stubQuestionEmbedder };

/** Resolve when some backend is waiting on an advisory lock. */
async function untilWaitingOnAdvisoryLock() {
    for (let i = 0; i < 400; i++) {
        const [row] = await prisma.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`;
        if (Number(row.n) > 0) return;
        await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('nothing waited on an advisory lock');
}

/** Resolve when some backend is waiting on another transaction (a row lock), not an advisory lock. */
async function untilWaitingOnTransaction() {
    for (let i = 0; i < 400; i++) {
        const [row] = await prisma.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM pg_locks WHERE locktype = 'transactionid' AND NOT granted`;
        if (Number(row.n) > 0) return;
        await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('nothing waited on a transaction');
}

async function book() {
    const owner = await createAccount();
    const ctx = workspaceCtx(owner);
    const bookId = (await createBook(ctx, { title: 'The Salt Ledger' })).id;
    return { owner, ctx, bookId };
}

/** Answer every question of a round in words, close it, reconcile it with `reconciler`. */
async function answerAndClose(ctx: WorkspaceRequestContext, bookId: string, view: Awaited<ReturnType<typeof startInterview>>, reconciler = stubReconciler(), words = (i: number) => `Answer ${i}: the tide turned when the lamp went out.`) {
    const sessionId = view.session.id;
    let i = 0;
    for (const q of view.round!.questions) {
        const body = q.kind === 'CHOICE' || q.kind === 'EITHER_OR' ? { choice: q.options![0] } : q.kind === 'SCALE' ? { scale: 3 } : { text: words(i++) };
        await answerQuestion(ctx, bookId, sessionId, q.id, body);
    }
    return closeRoundAndReconcile(ctx, bookId, sessionId, String(view.round!.number), { skipUnanswered: true }, { reconciler });
}

describe('SELECTION: "Grill this"', () => {
    it('asks only about the selected elements and the relations between them', async () => {
        const { ctx, bookId } = await book();
        const mara = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Mara Vell' });
        const tam = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Tam Vell' });
        const outsider = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Iver Holt' });
        const between = await addRelation(ctx, bookId, { fromElementId: mara.id, toElementId: tam.id, type: 'sibling_of' });
        const away = await addRelation(ctx, bookId, { fromElementId: mara.id, toElementId: outsider.id, type: 'opposes' });

        const view = await startInterview(ctx, bookId, { scope: 'SELECTION', elementIds: [mara.id, tam.id], relationIds: [], depth: 2, detail: 3 }, deps);
        const session = await prisma.interviewSession.findUniqueOrThrow({ where: { id: view.session.id } });
        expect(session.scope).toBe('SELECTION');
        expect([...session.scopeElementIds].sort()).toEqual([mara.id, tam.id].sort());
        // The relation between the two selected was added; the one to an unselected element was not.
        expect(session.scopeRelationIds).toEqual([between.id]);

        const subjects = new Set(view.round!.questions.map((q) => q.subjectId));
        expect(subjects.has(mara.id)).toBe(true);
        expect(subjects.has(tam.id)).toBe(true);
        expect(subjects.has(between.id)).toBe(true);
        expect(subjects.has(outsider.id)).toBe(false);
        expect(subjects.has(away.id)).toBe(false);
        // A relation's questions are filed under its declaring end, naming the relation.
        for (const q of view.round!.questions.filter((x) => x.relationId !== null)) {
            expect(q.relationId).toBe(between.id);
            expect(q.elementId).toBe(mara.id);
            expect(['history', 'wants', 'unspoken', 'change']).toContain(q.targetsFieldKeys[0]);
        }
    });

    it('names on its page the scope frozen at start, not a relation made between the selected elements since', async () => {
        const { ctx, bookId } = await book();
        const mara = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Mara Vell' });
        const tam = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Tam Vell' });
        const before = await addRelation(ctx, bookId, { fromElementId: mara.id, toElementId: tam.id, type: 'sibling_of' });
        const view = await startInterview(ctx, bookId, { scope: 'SELECTION', elementIds: [mara.id, tam.id], relationIds: [], depth: 2, detail: 3 }, deps);
        const later = await addRelation(ctx, bookId, { fromElementId: mara.id, toElementId: tam.id, type: 'mentor_of' });
        const page = await loadInterviewPage(ctx, bookId, view.session.id);
        const named = page.elements.map((e) => e.id);
        expect(named).toEqual(expect.arrayContaining([mara.id, tam.id, before.id]));
        expect(named).not.toContain(later.id);
        // The session itself never asks about it either.
        const session = await prisma.interviewSession.findUniqueOrThrow({ where: { id: view.session.id } });
        expect(session.scopeRelationIds).toEqual([before.id]);
    });

    it('refuses an empty selection and another book’s element, writing nothing', async () => {
        const { ctx, bookId } = await book();
        const otherBook = (await createBook(ctx, { title: 'Another' })).id;
        const foreign = await createElement(ctx, otherBook, { kind: 'CHARACTER', name: 'Elsewhere' });
        const before = await prisma.interviewSession.count({ where: { bookId } });
        expect((await refusal(startInterview(ctx, bookId, { scope: 'SELECTION', elementIds: [], relationIds: [], depth: 2, detail: 3 }, deps))).status).toBe(400);
        const cross = await refusal(startInterview(ctx, bookId, { scope: 'SELECTION', elementIds: [foreign.id], relationIds: [], depth: 2, detail: 3 }, deps));
        expect(cross.status).toBe(404);
        expect(await prisma.interviewSession.count({ where: { bookId } })).toBe(before);
    });
});

describe('an edge alone: "Question this relation"', () => {
    it('asks about the relation’s fields, never one it already holds, and its answer becomes a RELATION_FIELD change', async () => {
        const { ctx, bookId } = await book();
        const mara = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Mara Vell' });
        const guild = await createElement(ctx, bookId, { kind: 'FACTION', name: 'The Salt Guild' });
        const rel = await addRelation(ctx, bookId, { fromElementId: mara.id, toElementId: guild.id, type: 'member_of' });
        const v1 = await getRelation(ctx, bookId, rel.id);
        expect(v1.versionNumber).toBe(1);
        await saveRelationFields(ctx, bookId, rel.id, { baseVersion: 1, fields: [{ key: 'basis', value: 'She was born into it.' }] });

        const view = await startInterview(ctx, bookId, { scope: 'SELECTION', elementIds: [], relationIds: [rel.id], depth: 2, detail: 3 }, deps);
        // Phase 4.4: a code-worded follow-up on the field the relation holds is the ladder's; the frontier never asks it.
        const asked = view.round!.questions.filter((q) => q.origin !== 'GENERATOR').flatMap((q) => q.targetsFieldKeys);
        expect(view.round!.questions.every((q) => q.relationId === rel.id && q.subjectId === rel.id && q.elementId === mara.id)).toBe(true);
        expect(asked).not.toContain('basis'); // the relation already answers it (rule 5)
        expect(asked.length).toBeGreaterThan(0);

        const closed = await answerAndClose(ctx, bookId, view, stubReconciler(), () => 'She owes the guild three crossings a season.');
        expect(closed.reconcile).toMatchObject({ status: 'DONE', outcome: 'OK' });
        const review = await getSessionReview(ctx, bookId, view.session.id);
        expect(review.relationFields.length).toBeGreaterThan(0);
        const p = review.relationFields[0];
        expect(p.relation.from.id).toBe(mara.id);

        // A stale base version is a conflict; the current one writes the relation's next version, naming the answers.
        expect((await refusal(acceptProposal(ctx, bookId, view.session.id, p.id, { baseVersion: 1 }))).details.reason).toBe('VERSION_CONFLICT');
        const decision = await acceptProposal(ctx, bookId, view.session.id, p.id, { baseVersion: p.currentVersion });
        expect(decision.relationId).toBe(rel.id);
        const versions = await prisma.bibleRelationVersion.findMany({ where: { relationId: rel.id }, orderBy: { versionNumber: 'asc' } });
        expect(versions.map((v) => v.source)).toEqual(['MANUAL', 'MANUAL', 'INTERVIEW']);
        expect(versions[2].sourceAnswerIds.length).toBeGreaterThan(0);
        const after = await getRelation(ctx, bookId, rel.id);
        expect(after.fields.find((f) => f.field.key === p.fieldKey)?.value).toBe('She owes the guild three crossings a season.');

        // Word search finds the relation's field, from both of its ends.
        const found = await searchBook(ctx, bookId, { q: 'crossings season' });
        const names = found.hits.map((h) => h.name).sort();
        expect(names).toEqual(['Mara Vell', 'The Salt Guild']);
        expect(found.hits[0].matches[0]).toMatchObject({ source: 'relationField' });
    });
});

describe('a relation deleted while its fields are being saved', () => {
    it('is a 404, never a 500: the save waiting on the deletion meets the relation gone', async () => {
        const { ctx, bookId } = await book();
        const mara = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Mara Vell' });
        const guild = await createElement(ctx, bookId, { kind: 'FACTION', name: 'The Salt Guild' });
        const rel = await addRelation(ctx, bookId, { fromElementId: mara.id, toElementId: guild.id, type: 'member_of' });
        // A deletion (an end's, or the relation's own) takes no relation lock: it is under way, not yet committed,
        // when the save reads the relation and writes its field.
        let saving: Promise<unknown> | null = null;
        await prisma.$transaction(
            async (tx) => {
                await tx.bibleRelation.delete({ where: { id: rel.id } });
                saving = saveRelationFields(ctx, bookId, rel.id, { baseVersion: 1, fields: [{ key: 'basis', value: 'She was born into it.' }] });
                saving.catch(() => undefined);
                await untilWaitingOnTransaction();
            },
            { timeout: 20_000 },
        );
        const refused = await refusal(saving!);
        expect(refused.status).toBe(404);
        expect(await prisma.bibleRelationField.count({ where: { relationId: rel.id } })).toBe(0);
    });
});

describe('BETWEEN: "What happens between these?"', () => {
    async function twoBeats() {
        const b = await book();
        const first = await createElement(b.ctx, b.bookId, { kind: 'PLOT_BEAT', name: 'The ferry sinks', fields: [{ key: 'act', value: 'opening' }] });
        const second = await createElement(b.ctx, b.bookId, { kind: 'PLOT_BEAT', name: 'The trial at Saltmere', fields: [{ key: 'act', value: 'opening' }] });
        await moveElementInOrder(b.ctx, b.bookId, first.id, { baseVersion: 1, after: null, before: null });
        await moveElementInOrder(b.ctx, b.bookId, second.id, { baseVersion: 1, after: first.id, before: null });
        return { ...b, first, second };
    }

    it('proposes the beat between and its causal links; the links wait for it; accepted, it sits between the two', async () => {
        const { ctx, bookId, first, second } = await twoBeats();
        const view = await startInterview(ctx, bookId, { scope: 'BETWEEN', afterElementId: first.id, beforeElementId: second.id, depth: 2, detail: 3 }, deps);
        expect(view.round!.questions.length).toBeGreaterThan(0);
        expect(view.round!.questions.every((q) => q.subjectId === PENDING_SUBJECT_ID && q.elementId === first.id)).toBe(true);
        // The act is the slot's: never asked.
        expect(view.round!.questions.flatMap((q) => q.targetsFieldKeys)).not.toContain('act');

        const closed = await answerAndClose(ctx, bookId, view);
        expect(closed.reconcile).toMatchObject({ status: 'DONE', outcome: 'OK' });
        const pending = await listPendingStructure(ctx, bookId);
        const beat = pending.proposals.find((p) => p.kind === 'NEW_ELEMENT');
        const links = pending.proposals.filter((p) => p.kind === 'NEW_RELATION');
        expect(beat).toMatchObject({ kind: 'NEW_ELEMENT', newKind: 'PLOT_BEAT', slot: { afterElementId: first.id, beforeElementId: second.id, act: 'opening' } });
        expect(links).toHaveLength(2);
        // Nothing is created before acceptance.
        expect(await prisma.bibleElement.count({ where: { bookId } })).toBe(2);

        // A link to the beat not yet created waits for it.
        expect((await refusal(acceptProposal(ctx, bookId, view.session.id, links[0].id, {}))).details.reason).toBe('END_NOT_CREATED');

        const made = await acceptProposal(ctx, bookId, view.session.id, beat!.id, {});
        expect(made.placed).toBe(true);
        const beats = await prisma.bibleElement.findMany({ where: { bookId, kind: 'PLOT_BEAT' }, select: { id: true, orderRank: true } });
        const ordered = [...beats].sort((a, b) => compareRanks(a.orderRank!, b.orderRank!)).map((b) => b.id);
        expect(ordered).toEqual([first.id, made.elementId, second.id]);
        const actField = await prisma.bibleField.findFirst({ where: { elementId: made.elementId!, key: 'act' } });
        expect(actField).not.toBeNull();
        // Both of its versions — created, then placed — name the answers they came from (rule 1).
        const madeVersions = await prisma.bibleEntryVersion.findMany({ where: { elementId: made.elementId! }, orderBy: { versionNumber: 'asc' } });
        expect(madeVersions.map((v) => [v.source, v.movedInOrder])).toEqual([
            ['INTERVIEW', false],
            ['INTERVIEW', true],
        ]);
        expect(madeVersions.every((v) => v.sourceAnswerIds.length > 0)).toBe(true);

        for (const link of links) {
            const decided = await acceptProposal(ctx, bookId, view.session.id, link.id, {});
            const v = await prisma.bibleRelationVersion.findFirstOrThrow({ where: { relationId: decided.relationId! } });
            expect(v).toMatchObject({ versionNumber: 1, source: 'INTERVIEW' });
            expect(v.sourceAnswerIds.length).toBeGreaterThan(0);
        }
        const relations = await prisma.bibleRelation.findMany({ where: { bookId }, select: { fromElementId: true, toElementId: true, type: true } });
        expect(relations).toEqual(
            expect.arrayContaining([
                { fromElementId: first.id, toElementId: made.elementId, type: 'causes' },
                { fromElementId: made.elementId, toElementId: second.id, type: 'causes' },
            ]),
        );
        expect((await listPendingStructure(ctx, bookId)).proposals).toHaveLength(0);
    });

    it('a link whose new end can no longer be created says so: rejected, or its element deleted, it names no entry to accept first', async () => {
        const endOfLinks = async (ctx: WorkspaceRequestContext, bookId: string, sessionId: string) =>
            (await getSessionReview(ctx, bookId, sessionId)).newRelations.map((r) => (r.from.elementId === null || !r.from.exists ? r.from : r.to));

        // Rejected: the link's end names no proposal (its card reads "gone", not "accept it first"); accepting it is END_GONE.
        const a = await twoBeats();
        const rejected = await startInterview(a.ctx, a.bookId, { scope: 'BETWEEN', afterElementId: a.first.id, beforeElementId: a.second.id, depth: 2, detail: 3 }, deps);
        await answerAndClose(a.ctx, a.bookId, rejected);
        const pending = (await listPendingStructure(a.ctx, a.bookId)).proposals;
        const beat = pending.find((p) => p.kind === 'NEW_ELEMENT')!;
        const links = pending.filter((p) => p.kind === 'NEW_RELATION');
        expect(links).toHaveLength(2);
        expect(await endOfLinks(a.ctx, a.bookId, rejected.session.id)).toEqual([expect.objectContaining({ proposalId: beat.id, exists: false }), expect.objectContaining({ proposalId: beat.id, exists: false })]);
        await rejectProposal(a.ctx, a.bookId, rejected.session.id, beat.id);
        expect(await endOfLinks(a.ctx, a.bookId, rejected.session.id)).toEqual([expect.objectContaining({ proposalId: null, exists: false }), expect.objectContaining({ proposalId: null, exists: false })]);
        const shown = (await listPendingStructure(a.ctx, a.bookId)).proposals.filter((p) => p.kind === 'NEW_RELATION');
        expect(shown.map((p) => (p.kind === 'NEW_RELATION' ? [p.from.proposalId, p.to.proposalId] : []))).toEqual([
            [null, null],
            [null, null],
        ]);
        expect((await refusal(acceptProposal(a.ctx, a.bookId, rejected.session.id, links[0].id, {}))).details.reason).toBe('END_GONE');

        // Accepted, then its element deleted: the same.
        const b = await twoBeats();
        const deleted = await startInterview(b.ctx, b.bookId, { scope: 'BETWEEN', afterElementId: b.first.id, beforeElementId: b.second.id, depth: 2, detail: 3 }, deps);
        await answerAndClose(b.ctx, b.bookId, deleted);
        const beatB = (await listPendingStructure(b.ctx, b.bookId)).proposals.find((p) => p.kind === 'NEW_ELEMENT')!;
        const made = await acceptProposal(b.ctx, b.bookId, deleted.session.id, beatB.id, {});
        await deleteElement(b.ctx, b.bookId, made.elementId!);
        expect(await endOfLinks(b.ctx, b.bookId, deleted.session.id)).toEqual([expect.objectContaining({ elementId: null, proposalId: null, exists: false }), expect.objectContaining({ elementId: null, proposalId: null, exists: false })]);
    });

    it('accepting the slot’s beat takes the names lock before the order’s, as the bundle import does: the two never deadlock', async () => {
        const { ctx, bookId, first, second } = await twoBeats();
        const view = await startInterview(ctx, bookId, { scope: 'BETWEEN', afterElementId: first.id, beforeElementId: second.id, depth: 2, detail: 3 }, deps);
        await answerAndClose(ctx, bookId, view);
        const beat = (await listPendingStructure(ctx, bookId)).proposals.find((p) => p.kind === 'NEW_ELEMENT')!;
        expect(beat).toBeDefined();
        // An import's order (bible-import.ts): the book's names lock, then each story order's. Hold the names lock,
        // let the acceptance queue behind it, then ask for the plot board's order lock as the import would.
        let accepted: Promise<Awaited<ReturnType<typeof acceptProposal>>> | null = null;
        await prisma.$transaction(
            async (tx) => {
                await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bible-element-names:' + bookId}))`;
                accepted = acceptProposal(ctx, bookId, view.session.id, beat.id, {});
                accepted.catch(() => undefined);
                await untilWaitingOnAdvisoryLock();
                await tx.$executeRaw`SET LOCAL lock_timeout = '5s'`;
                // Had the acceptance taken the order's lock first, this would deadlock (40P01) with it.
                await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bible-order:' + bookId + ':PLOT_BEAT'}))`;
            },
            { timeout: 20_000 },
        );
        const made = await accepted!;
        expect(made.placed).toBe(true);
    });

    it('a link whose new end is deleted while the link is being accepted is 409 END_GONE, never a 500', async () => {
        const { ctx, bookId, first, second } = await twoBeats();
        const view = await startInterview(ctx, bookId, { scope: 'BETWEEN', afterElementId: first.id, beforeElementId: second.id, depth: 2, detail: 3 }, deps);
        await answerAndClose(ctx, bookId, view);
        const pending = await listPendingStructure(ctx, bookId);
        const beat = pending.proposals.find((p) => p.kind === 'NEW_ELEMENT')!;
        const link = pending.proposals.find((p) => p.kind === 'NEW_RELATION')!;
        const made = await acceptProposal(ctx, bookId, view.session.id, beat.id, {});
        // The beat's deletion is under way, not yet committed, when the link's acceptance reads its end and writes the relation.
        let accepting: Promise<unknown> | null = null;
        await prisma.$transaction(
            async (tx) => {
                await tx.bibleElement.delete({ where: { id: made.elementId! } });
                accepting = acceptProposal(ctx, bookId, view.session.id, link.id, {});
                accepting.catch(() => undefined);
                await untilWaitingOnTransaction();
            },
            { timeout: 20_000 },
        );
        const refused = await refusal(accepting!);
        expect(refused).toMatchObject({ status: 409, details: { reason: 'END_GONE' } });
        expect(await prisma.bibleRelation.count({ where: { bookId } })).toBe(0);
    });

    it('refuses a slot that is not one, and another book’s beat', async () => {
        const { ctx, bookId, first, second } = await twoBeats();
        const third = await createElement(ctx, bookId, { kind: 'PLOT_BEAT', name: 'A beat between', fields: [{ key: 'act', value: 'opening' }] });
        await moveElementInOrder(ctx, bookId, third.id, { baseVersion: 1, after: first.id, before: second.id });
        const start = (a: string, b: string) => startInterview(ctx, bookId, { scope: 'BETWEEN', afterElementId: a, beforeElementId: b, depth: 2, detail: 3 }, deps);
        expect((await refusal(start(first.id, second.id))).details).toMatchObject({ reason: 'SLOT_INVALID', problem: 'NOT_ADJACENT' });
        expect((await refusal(start(second.id, first.id))).details).toMatchObject({ reason: 'SLOT_INVALID', problem: 'NOT_IN_ORDER' });
        const otherBook = (await createBook(ctx, { title: 'Another' })).id;
        const foreign = await createElement(ctx, otherBook, { kind: 'PLOT_BEAT', name: 'Elsewhere' });
        expect((await refusal(start(first.id, foreign.id))).status).toBe(404);
    });
});

describe('a link between two new entries, one of them rejected', () => {
    it('is END_GONE whichever end is still to be accepted, and the end named first is the gone one', async () => {
        const { ctx, bookId } = await book();
        const brannoc = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Brannoc Weir', fields: [{ key: 'role', value: 'A ferry keeper in a marsh town.' }] });
        const words = 'Ilse Varga loves Oren Pell.';
        const reconciler = scripted((f) => {
            const a = f.answers.find((x) => x.status === 'ANSWERED')!;
            return {
                operations: [],
                newElements: [
                    { kind: 'CHARACTER', name: 'Ilse Varga', summary: null, fillsSlot: false, cites: [a.answerId] },
                    { kind: 'CHARACTER', name: 'Oren Pell', summary: null, fillsSlot: false, cites: [a.answerId] },
                ],
                newRelations: [{ fromElementId: 'new.1', toElementId: 'new.2', type: 'loves', note: words, fields: [], cites: [a.answerId] }],
            };
        });
        const { sessionId } = await seedReconciledRound(ctx, bookId, brannoc.id, { reconciler }, () => words);
        const review = await getSessionReview(ctx, bookId, sessionId);
        const ilse = review.newElements.find((e) => e.name === 'Ilse Varga')!;
        const oren = review.newElements.find((e) => e.name === 'Oren Pell')!;
        expect(review.newRelations).toHaveLength(1);
        const linkId = review.newRelations[0].id;
        // Both still to be accepted: the link waits for its first end.
        expect((await refusal(acceptProposal(ctx, bookId, sessionId, linkId, {}))).details).toMatchObject({ reason: 'END_NOT_CREATED', proposalId: ilse.id });

        // Its to-end rejected, its from-end still pending: the link can never be accepted, so it is END_GONE, not
        // "accept Ilse first" (accepting Ilse would only meet END_GONE).
        await rejectProposal(ctx, bookId, sessionId, oren.id);
        const after = (await getSessionReview(ctx, bookId, sessionId)).newRelations[0];
        expect(after.from).toMatchObject({ proposalId: ilse.id, exists: false });
        expect(after.to).toMatchObject({ proposalId: null, exists: false });
        expect((await refusal(acceptProposal(ctx, bookId, sessionId, linkId, {}))).details.reason).toBe('END_GONE');

        // Ilse accepted: still END_GONE, and nothing was created for the link.
        await acceptProposal(ctx, bookId, sessionId, ilse.id, {});
        expect((await refusal(acceptProposal(ctx, bookId, sessionId, linkId, {}))).details.reason).toBe('END_GONE');
        expect(await prisma.bibleRelation.count({ where: { bookId } })).toBe(0);
    });
});

describe('NEW_RELATION from a selection', () => {
    it('is refused when the model names an element outside the scope, and accepted when grounded and cited', async () => {
        const { ctx, bookId } = await book();
        const mara = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Mara Vell' });
        const tam = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Tam Vell' });
        const outsider = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Iver Holt' });
        const view = await startInterview(ctx, bookId, { scope: 'SELECTION', elementIds: [mara.id, tam.id], relationIds: [], depth: 2, detail: 3 }, deps);
        const words = 'Mara Vell taught Tam Vell to read the tides.';
        const reconciler = scripted((facts) => {
            const answer = facts.answers.find((a) => a.status === 'ANSWERED' && typeof a.answer === 'string')!;
            return {
                operations: [],
                newElements: [],
                newRelations: [
                    { fromElementId: mara.id, toElementId: outsider.id, type: 'mentor_of', note: words, fields: [], cites: [answer.answerId] },
                    { fromElementId: mara.id, toElementId: tam.id, type: 'mentor_of', note: words, fields: [], cites: [answer.answerId] },
                ],
            };
        });
        const closed = await answerAndClose(ctx, bookId, view, reconciler, () => words);
        expect(closed.reconcile!.proposed.NEW_RELATION).toBe(1);
        const review = await getSessionReview(ctx, bookId, view.session.id);
        expect(review.newRelations).toHaveLength(1);
        const decided = await acceptProposal(ctx, bookId, view.session.id, review.newRelations[0].id, {});
        const rel = await prisma.bibleRelation.findUniqueOrThrow({ where: { id: decided.relationId! } });
        expect(rel).toMatchObject({ fromElementId: mara.id, toElementId: tam.id, type: 'mentor_of' });
        // Accepting it twice is refused: it is decided.
        expect((await refusal(acceptProposal(ctx, bookId, view.session.id, review.newRelations[0].id, {}))).status).toBe(409);
    });
});

describe('the bundle carries relation fields', () => {
    it('exports them and imports them back into an empty book, byte for byte', async () => {
        const { ctx, bookId } = await book();
        const mara = await createElement(ctx, bookId, { kind: 'CHARACTER', name: 'Mara Vell' });
        const guild = await createElement(ctx, bookId, { kind: 'FACTION', name: 'The Salt Guild' });
        const rel = await addRelation(ctx, bookId, { fromElementId: mara.id, toElementId: guild.id, type: 'member_of' });
        await saveRelationFields(ctx, bookId, rel.id, { baseVersion: 1, fields: [{ key: 'terms', value: 'Three crossings a season.' }] });
        const first = await exportBibleBundle(ctx, bookId);
        const empty = (await createBook(ctx, { title: 'Empty' })).id;
        await importBibleBundle(ctx, empty, first.bytes, { bookDetails: 'apply' }, clean);
        const copied = await prisma.bibleRelation.findFirstOrThrow({ where: { bookId: empty } });
        expect((await getRelation(ctx, empty, copied.id)).fields.find((f) => f.field.key === 'terms')?.value).toBe('Three crossings a season.');
        const second = await exportBibleBundle(ctx, empty);
        expect(Buffer.from(second.bytes).equals(Buffer.from(first.bytes))).toBe(true);
        // A repeat import changes nothing and writes no relation version.
        const versions = await prisma.bibleRelationVersion.count({ where: { relationId: copied.id } });
        await importBibleBundle(ctx, empty, first.bytes, { bookDetails: 'apply' }, clean);
        expect(await prisma.bibleRelationVersion.count({ where: { relationId: copied.id } })).toBe(versions);
    });
});
