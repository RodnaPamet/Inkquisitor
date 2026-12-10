/**
 * EDITOR QUESTIONS (Phase 7.3, decision D46): a collaborator holding `interview.ask` (a co-author or an editor) adds
 * their own question to an interview's queue, so a human editor can grill the author through the SAME flow.
 *
 * THE QUEUE (`EditorQuestion`): a question about one field of one element of the session's scope, worded by its writer
 * (plain text, one line, encrypted, never logged and never sent to a model), at most `EDITOR_QUEUE_MAX` waiting a
 * session, one of each wording (`dedupeKey`). Its writer, or anyone holding `bible.edit`, may withdraw it while queued.
 * A session that has ENDED takes none (409 INTERVIEW_ENDED: the author starts a new one).
 *
 * THE ROUND (`openEditorRound`): the author's next round, when the queue holds questions, is the queue's — asked
 * before anything the generators propose, with NO model call: each `Question` is origin GENERATOR, generator FRONTIER
 * and `editorAsked`, so "Ask me this differently" refuses it (QUESTION_NOT_REPHRASABLE: never re-worded by a model)
 * and the CHECK `Question_editor_asked_shape` holds its shape (one target, no recommendation, no challenge, no persona).
 * Each question passes the HARD REPETITION GATE (the book's question lock, then the book's exact repeats by key: a
 * repeat is settled REPEAT and not asked) and the plan's MONTHLY METER (`EDITOR_QUESTIONS_COUNT_AGAINST_PLAN`; an
 * owner question): what the month cannot take waits in the queue for the next round. The author answers it as any
 * question, and closing the round reconciles it as every answer is (rules 1 and 2 unchanged).
 *
 * A round's close does not END a session whose queue still waits (`editorQueueWaits`): its next round asks the queue.
 */
import { Prisma } from '@prisma/client';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission, denyPermission } from '@/app-layer/policies/permission.policy';
import { EditorQuestionRepository } from '@/app-layer/repositories/collaboration.repository';
import { InterviewRoundRepository, InterviewSessionRepository, QuestionRepository } from '@/app-layer/repositories/interview.repository';
import { UsageRepository } from '@/app-layer/repositories/billing.repository';
import { plainLine } from '@/lib/bible/text';
import { EDITOR_QUESTION_TEXT_MAX, EDITOR_QUESTIONS_PER_ROUND_MAX, EDITOR_QUEUE_MAX, isCollaboratorKind } from '@/lib/collaboration/vocabulary';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { dedupeTokens, questionDedupeKey } from '@/lib/interview/dedupe';
import { sanitiseQuestionForStorage } from '@/lib/interview/storage';
import { bookIsWritable, requireWritableBook } from './book-writability';
import { requireBook } from './bible-common';
import { questionAllowance } from './entitlements';
import { loadInterviewState, nextRoundNumber, requireSession, type InterviewState } from './interview-state';

export interface EditorQuestionView {
    id: string;
    elementId: string;
    fieldKey: string;
    text: string;
    status: string;
    /** The writer's display name (or null), and whether the viewer wrote it. */
    askedByName: string | null;
    mine: boolean;
    questionId: string | null;
    createdAt: string;
}

/** The prompt version an editor round records: no model worded it. */
export const EDITOR_ROUND_VERSION = 'editor-questions.1';

function assertNotEnded(session: { status: string; stopReason: string | null }): void {
    if (session.status === 'COMPLETED' || session.status === 'STOPPED') {
        throw new ConflictError('This interview has ended.', { reason: 'INTERVIEW_ENDED', status: session.status, stopReason: session.stopReason });
    }
}

/** The elements of the session's scope an editor question may name (an element itself, not a relation or a beat not yet created). */
function askableSubjects(state: InterviewState) {
    return new Map(state.elements.filter((e) => !e.relation && !e.pending && !e.scene).map((e) => [e.elementId, e] as const));
}

async function mayReadQueue(ctx: WorkspaceRequestContext): Promise<void> {
    // The author (bible.edit) reads the queue to know what is coming; a collaborator with `interview.ask` its own.
    if (ctx.permissions.bible.edit || ctx.permissions.interview.ask) return;
    await denyPermission(ctx, 'interview.ask');
}

function toView(ctx: WorkspaceRequestContext, r: { id: string; elementId: string; fieldKey: string; text: string; status: string; askedById: string | null; questionId: string | null; createdAt: Date; askedBy: { name: string | null } | null }): EditorQuestionView {
    return {
        id: r.id,
        elementId: r.elementId,
        fieldKey: r.fieldKey,
        text: r.text,
        status: r.status,
        askedByName: r.askedBy?.name ?? null,
        mine: r.askedById === ctx.userId,
        questionId: r.questionId,
        createdAt: r.createdAt.toISOString(),
    };
}

export async function listEditorQuestions(ctx: WorkspaceRequestContext, bookId: string, sessionId: string): Promise<{ questions: EditorQuestionView[]; truncated: boolean }> {
    await assertPermission(ctx, 'bible.view');
    await mayReadQueue(ctx);
    const max = EDITOR_QUEUE_MAX * 5;
    const rows = await runInWorkspaceContext(ctx, async (db) => {
        await requireBook(db, ctx, bookId);
        await requireSession(db, ctx, bookId, sessionId);
        return EditorQuestionRepository.listForSession(db, ctx.workspaceId, sessionId, max + 1);
    });
    return { questions: rows.slice(0, max).map((r) => toView(ctx, r)), truncated: rows.length > max };
}

export interface QueueEditorQuestionInput {
    elementId: string;
    fieldKey: string;
    text: string;
}

export async function queueEditorQuestion(ctx: WorkspaceRequestContext, bookId: string, sessionId: string, input: QueueEditorQuestionInput): Promise<EditorQuestionView> {
    await assertPermission(ctx, 'interview.ask');
    const text = plainLine(typeof input.text === 'string' ? input.text : '');
    if (text === '') throw new ValidationError('Write the question.', { reason: 'QUESTION_EMPTY' });
    if (text.length > EDITOR_QUESTION_TEXT_MAX) throw new ValidationError('That question is too long.', { reason: 'QUESTION_TOO_LONG', max: EDITOR_QUESTION_TEXT_MAX });
    return runInWorkspaceContext(ctx, async (db) => {
        // The writability seam first (the 7.1 review, #97): a read-only book, or the sample, takes no question.
        await requireWritableBook(db, ctx, bookId);
        await InterviewSessionRepository.lock(db, sessionId);
        const session = await requireSession(db, ctx, bookId, sessionId);
        assertNotEnded(session);
        const state = await loadInterviewState(db, ctx, session);
        const subject = askableSubjects(state).get(input.elementId);
        if (!subject) throw new ValidationError('Choose an element this interview asks about.', { reason: 'ELEMENT_NOT_IN_SCOPE' });
        if (!subject.fields.some((f) => f.key === input.fieldKey)) throw new ValidationError('Choose one of its fields.', { reason: 'FIELD_UNKNOWN' });
        if ((await EditorQuestionRepository.countQueued(db, ctx.workspaceId, sessionId)) >= EDITOR_QUEUE_MAX) {
            throw new ConflictError('The queue is full.', { reason: 'EDITOR_QUEUE_FULL', max: EDITOR_QUEUE_MAX });
        }
        const dedupeKey = questionDedupeKey(dedupeTokens({ elementId: subject.elementId, text }, { elementNames: new Map([[subject.elementId, subject.name]]) }));
        if (await EditorQuestionRepository.findQueuedByKey(db, ctx.workspaceId, sessionId, subject.elementId, dedupeKey)) {
            throw new ConflictError('That question is already queued.', { reason: 'EDITOR_QUESTION_DUPLICATE' });
        }
        const row = await EditorQuestionRepository.create(db, {
            workspaceId: ctx.workspaceId,
            bookId,
            sessionId,
            elementId: subject.elementId,
            fieldKey: input.fieldKey,
            text,
            dedupeKey,
            askedById: ctx.userId,
        });
        await logEvent(
            ctx,
            {
                action: 'EDITOR_QUESTION_QUEUED',
                entityType: 'EditorQuestion',
                entityId: row.id,
                details: { sessionId, elementId: subject.elementId, fieldKey: input.fieldKey, ...(isCollaboratorKind(ctx.collaboratorKind) ? { kind: ctx.collaboratorKind } : {}) },
            },
            { db },
        );
        return toView(ctx, row);
    });
}

export async function withdrawEditorQuestion(ctx: WorkspaceRequestContext, bookId: string, sessionId: string, id: string): Promise<{ id: string; status: string }> {
    await assertPermission(ctx, 'bible.view');
    await mayReadQueue(ctx);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableBook(db, ctx, bookId);
        await InterviewSessionRepository.lock(db, sessionId);
        await requireSession(db, ctx, bookId, sessionId);
        const row = await EditorQuestionRepository.find(db, ctx.workspaceId, sessionId, id);
        if (!row) throw new NotFoundError('Question not found.');
        // Its writer withdraws it; so may the author (bible.edit), whose interview it is.
        if (row.askedById !== ctx.userId && !ctx.permissions.bible.edit) return denyPermission(ctx, 'bible.edit');
        if (row.status !== 'QUEUED') throw new ConflictError('That question is no longer queued.', { reason: 'EDITOR_QUESTION_NOT_QUEUED', status: row.status });
        await EditorQuestionRepository.settle(db, ctx.workspaceId, id, 'WITHDRAWN', new Date());
        await logEvent(ctx, { action: 'EDITOR_QUESTION_WITHDRAWN', entityType: 'EditorQuestion', entityId: id, details: { sessionId } }, { db });
        return { id, status: 'WITHDRAWN' };
    });
}

/** Whether the session's queue holds a question still to ask (a round's close does not end such a session). */
export async function editorQueueWaits(db: PrismaTx, ctx: WorkspaceRequestContext, sessionId: string): Promise<boolean> {
    return (await EditorQuestionRepository.countQueued(db, ctx.workspaceId, sessionId)) > 0;
}

/**
 * The author's next round, when the queue holds questions (called by `startInterview`'s and `nextRound`'s claim, in
 * their transaction, under the session's lock, after the writability seam). Answers the opened round's number, or
 * null when there is nothing to ask from the queue (the generators' round is claimed as before).
 */
export async function openEditorRound(db: PrismaTx, ctx: WorkspaceRequestContext, session: Awaited<ReturnType<typeof requireSession>>): Promise<number | null> {
    if (session.status === 'COMPLETED' || session.status === 'STOPPED') return null;
    // A book read-only on the plan (or the sample) asks nothing new: the claim pauses the session as it does today.
    if (!(await bookIsWritable(db, ctx.workspaceId, session.bookId))) return null;
    const queued = await EditorQuestionRepository.listQueued(db, ctx.workspaceId, session.id, EDITOR_QUESTIONS_PER_ROUND_MAX);
    if (queued.length === 0) return null;
    const state = await loadInterviewState(db, ctx, session);
    // An open or generating round is the claim's to answer (ROUND_OPEN, ROUND_GENERATING): the queue waits.
    if (state.rounds.some((r) => r.status === 'OPEN' || r.status === 'GENERATING')) return null;
    const subjects = askableSubjects(state);
    const now = new Date();
    // THE HARD REPETITION GATE: under the book's question lock, a question the book already holds in these words is
    // not asked, and is settled REPEAT so the queue does not hold it for ever; an element gone from scope likewise.
    await InterviewSessionRepository.lockBookQuestions(db, session.bookId);
    const repeats = new Set(
        (await QuestionRepository.findExactRepeats(db, ctx.workspaceId, session.bookId, queued.map((q) => ({ elementId: q.elementId, dedupeKey: q.dedupeKey })))).map((r) => `${r.elementId}\u0000${r.dedupeKey}`),
    );
    const askable: typeof queued = [];
    for (const q of queued) {
        const subject = subjects.get(q.elementId);
        if (!subject || !subject.fields.some((f) => f.key === q.fieldKey) || repeats.has(`${q.elementId}\u0000${q.dedupeKey}`)) {
            await EditorQuestionRepository.settle(db, ctx.workspaceId, q.id, 'REPEAT', now);
            continue;
        }
        askable.push(q);
    }
    if (askable.length === 0) return null;
    // THE METER (Phase 7.1): the month takes what it can; the rest wait in the queue.
    const allowance = await questionAllowance(db, ctx.workspaceId);
    const meter = await UsageRepository.reserveQuestions(db, ctx.workspaceId, allowance.periodStart, allowance.allowance, askable.length);
    const asked = askable.slice(0, meter.granted);
    if (asked.length === 0) return null;
    const roundNumber = nextRoundNumber(state);
    const round = await InterviewRoundRepository.create(db, ctx.workspaceId, {
        sessionId: session.id,
        number: roundNumber,
        promptVersion: EDITOR_ROUND_VERSION,
        plan: { editor: true, questions: asked.map((q) => ({ editorQuestionId: q.id, elementId: q.elementId, fieldKey: q.fieldKey })) } as Prisma.InputJsonValue,
    });
    if (session.status !== 'ACTIVE') {
        await InterviewSessionRepository.update(db, ctx.workspaceId, session.id, { status: 'ACTIVE', stopReason: null, stopDetail: Prisma.DbNull, endedAt: null });
    }
    let position = 0;
    for (const q of asked) {
        position += 1;
        // Stored exactly as its writer wrote it; sanitised again as every stored question is.
        const stored = sanitiseQuestionForStorage({
            elementId: q.elementId,
            targetsFieldKeys: [q.fieldKey],
            mode: 'FRONTIER' as const,
            kind: 'OPEN' as const,
            text: q.text,
            options: null,
            scaleLabels: null,
            challengeQuote: null,
            recommendedAnswer: null,
            recommendationBasis: null,
            rationale: null,
            personaKey: null,
        });
        const created = await QuestionRepository.create(db, ctx.workspaceId, {
            bookId: session.bookId,
            sessionId: session.id,
            roundId: round.id,
            position,
            elementId: q.elementId,
            relationId: null,
            aboutPending: false,
            targetsFieldKeys: stored.targetsFieldKeys,
            mode: stored.mode,
            origin: 'GENERATOR',
            personaKey: null,
            kind: stored.kind,
            text: stored.text,
            options: null,
            scaleLabels: null,
            recommendedAnswer: null,
            recommendationBasis: Prisma.DbNull,
            rationale: null,
            challengeQuote: null,
            dependsOnQuestionIds: [],
            dedupeKey: q.dedupeKey,
            generator: 'FRONTIER',
            editorAsked: true,
        });
        await EditorQuestionRepository.markAsked(db, ctx.workspaceId, q.id, created.id, now);
    }
    await InterviewRoundRepository.update(db, ctx.workspaceId, round.id, { status: 'OPEN', openedAt: now, metrics: { editorQuestions: asked.length, planCut: askable.length - asked.length } });
    await logEvent(ctx, { action: 'EDITOR_QUESTIONS_ASKED', entityType: 'InterviewRound', entityId: round.id, details: { sessionId: session.id, roundNumber, questionCount: asked.length } }, { db });
    return roundNumber;
}
