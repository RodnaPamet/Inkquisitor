/**
 * THE QUESTION DEDUPE REKEY (#43 item 1; owner decision 2026-12-18).
 *
 * A question's `dedupeKey` is keyed under its workspace's own subkey (`dedupe-key.ts`), and `dedupeKeyId` names the
 * key it was written under. A row written under the deployment-wide key of before (`dedupeKeyId` NULL), or under a key
 * a master-key rotation has since replaced, is STALE: this job keys it again, so the book's exact-repeat index compares
 * like with like and no stored hash is shared between workspaces.
 *
 *   DISCOVER   live workspaces in id order from a round-robin cursor (`QUESTION_REKEY_CURSOR`), under the closed
 *              `question-rekey-discovery` bypass, ids only.
 *   WORKSPACE  in its own context, isolated (`servedWorkspace`): its current key id, then at most
 *              `QUESTION_REKEY_ROWS_PER_WORKSPACE` stale questions and as many stale queued editor questions (an index
 *              probe on `(workspaceId, dedupeKeyId)`), the names their keys drop (elements, relations, scenes), and,
 *              book by book under the book's question lock (`lockBookQuestions`, the lock every repetition check
 *              holds), a conditional write of each row still stale. A second tick, or a concurrent one, writes nothing.
 *
 * The tokens are read from the stored text and the subject's name NOW, as a new question about the subject would be
 * keyed (`dedupeTokens`). Two subjects are keyed without a name: a pair (a round names none) and the BETWEEN slot's
 * beat not yet created (its name is the session's proposal's; its questions are matched only within their own
 * session). A workspace with nothing stale costs two index probes; the job does nothing once every row is current.
 *
 * It stores nothing new, sends nothing outside the deployment and writes no audit row: it changes no author-visible
 * fact, only the key an index is read by. Its log carries counts.
 */
import { EmbeddingBackfillRepository } from '@/app-layer/repositories/embedding-backfill.repository';
import { EditorQuestionRepository } from '@/app-layer/repositories/collaboration.repository';
import { InterviewSessionRepository, QuestionRepository } from '@/app-layer/repositories/interview.repository';
import { fromCursor, JobCursorRepository } from '@/app-layer/repositories/job-cursor.repository';
import { QuestionRekeyRepository, type RekeyEditorQuestionRow, type RekeyQuestionRow } from '@/app-layer/repositories/question-rekey.repository';
import { servedWorkspace } from '@/app-layer/jobs/workspace-isolation';
import { getRelationType } from '@/lib/bible/templates';
import type { BibleKind } from '@/lib/bible/kinds';
import { jobScope, runInWorkspaceContext, runWithoutRls } from '@/lib/db/rls-middleware';
import { dedupeTokens } from '@/lib/interview/dedupe';
import { questionDedupeKey, questionDedupeKeyId } from '@/lib/interview/dedupe-key';
import { relationSubjectName } from '@/lib/interview/subjects';
import { logger } from '@/lib/observability/logger';

/** Workspaces a tick looks at. */
export const QUESTION_REKEY_WORKSPACES_PER_TICK = 50;
/** Questions (and, apart, queued editor questions) a tick re-keys in one workspace. */
export const QUESTION_REKEY_ROWS_PER_WORKSPACE = 500;
/** Rows a tick re-keys across every workspace. */
export const QUESTION_REKEY_ROWS_PER_TICK = 5_000;
/** The round-robin cursor over workspaces. */
export const QUESTION_REKEY_CURSOR = 'question-dedupe-rekey:workspaces';

export interface QuestionRekeyDeps {
    workspaceIds?: readonly string[];
    cursorName?: string;
    workspacesPerTick?: number;
    rowsPerWorkspace?: number;
    rowsPerTick?: number;
}

export interface QuestionRekeyResult {
    workspaces: number;
    rekeyedRows: number;
    rekeyedEditorRows: number;
    /** Workspaces with more stale rows than a tick re-keys: the next tick goes on. */
    workspacesWithMore: number;
    workspacesSkipped: number;
}

/** The names a row's key drops, by subject. */
export interface SubjectNames {
    elements: ReadonlyMap<string, string>;
    relations: ReadonlyMap<string, string>;
    scenes: ReadonlyMap<string, string | null>;
}

/**
 * The name a question's tokens drop, as a round names its subject now: a scene's title (an untitled one as the round
 * names it), a relation's "A — label — B", an element's name; a pair and the slot's beat not yet created none.
 */
export function rekeySubjectName(row: Pick<RekeyQuestionRow, 'elementId' | 'relationId' | 'sceneId' | 'aboutPending' | 'pairElementId'>, names: SubjectNames): string {
    if (row.sceneId !== null) return names.scenes.get(row.sceneId) ?? 'Untitled scene';
    if (row.aboutPending || row.pairElementId !== null) return '';
    if (row.relationId !== null) return names.relations.get(row.relationId) ?? '';
    return names.elements.get(row.elementId) ?? '';
}

/** A row's tokens: its words, the subject's name dropped (`dedupeTokens` under one name). */
export function rekeyTokens(text: string, name: string): string[] {
    return dedupeTokens({ elementId: 'subject', text }, { elementNames: new Map([['subject', name]]) });
}

async function readNames(workspaceId: string, questions: readonly RekeyQuestionRow[], editor: readonly RekeyEditorQuestionRow[]): Promise<SubjectNames> {
    const elementIds = [...new Set([...questions.filter((q) => q.relationId === null && q.sceneId === null).map((q) => q.elementId), ...editor.map((q) => q.elementId)])];
    const relationIds = [...new Set(questions.flatMap((q) => (q.relationId !== null ? [q.relationId] : [])))];
    const sceneIds = [...new Set(questions.flatMap((q) => (q.sceneId !== null ? [q.sceneId] : [])))];
    return runInWorkspaceContext(jobScope(workspaceId), async (db) => {
        const elements = elementIds.length > 0 ? await QuestionRekeyRepository.elementNames(db, workspaceId, elementIds) : [];
        const relations = relationIds.length > 0 ? await QuestionRekeyRepository.relations(db, workspaceId, relationIds) : [];
        const scenes = sceneIds.length > 0 ? await QuestionRekeyRepository.sceneTitles(db, workspaceId, sceneIds) : [];
        return {
            elements: new Map(elements.map((e) => [e.id, e.name])),
            relations: new Map(
                relations.map((r) => [
                    r.id,
                    relationSubjectName({ fromName: r.from.name, toName: r.to.name, label: getRelationType(r.from.kind as BibleKind, r.type)?.label ?? r.type }),
                ]),
            ),
            scenes: new Map(scenes.map((s) => [s.id, s.title])),
        };
    });
}

async function serveWorkspace(workspaceId: string, rows: number): Promise<{ questions: number; editor: number; more: boolean }> {
    const keyId = questionDedupeKeyId(workspaceId);
    const { questions, editor } = await runInWorkspaceContext(jobScope(workspaceId), async (db) => ({
        questions: await QuestionRekeyRepository.staleQuestions(db, workspaceId, keyId, rows + 1),
        editor: await QuestionRekeyRepository.staleEditorQuestions(db, workspaceId, keyId, rows + 1),
    }));
    const more = questions.length > rows || editor.length > rows;
    const takeQuestions = questions.slice(0, rows);
    const takeEditor = editor.slice(0, rows);
    if (takeQuestions.length === 0 && takeEditor.length === 0) return { questions: 0, editor: 0, more: false };
    const names = await readNames(workspaceId, takeQuestions, takeEditor);
    const books = [...new Set([...takeQuestions.map((q) => q.bookId), ...takeEditor.map((q) => q.bookId)])].sort();
    let rekeyedQuestions = 0;
    let rekeyedEditor = 0;
    for (const bookId of books) {
        const counts = await runInWorkspaceContext(jobScope(workspaceId), async (db) => {
            await InterviewSessionRepository.lockBookQuestions(db, bookId);
            let q = 0;
            let e = 0;
            for (const row of takeQuestions.filter((r) => r.bookId === bookId)) {
                const key = questionDedupeKey(workspaceId, rekeyTokens(row.text, rekeySubjectName(row, names)));
                q += await QuestionRepository.rekey(db, workspaceId, row.id, keyId, key);
            }
            for (const row of takeEditor.filter((r) => r.bookId === bookId)) {
                const key = questionDedupeKey(workspaceId, rekeyTokens(row.text, names.elements.get(row.elementId) ?? ''));
                e += await EditorQuestionRepository.rekey(db, workspaceId, row.id, keyId, key);
            }
            return { q, e };
        });
        rekeyedQuestions += counts.q;
        rekeyedEditor += counts.e;
    }
    return { questions: rekeyedQuestions, editor: rekeyedEditor, more };
}

/** Run one tick (the job's body). */
export async function executeQuestionDedupeRekey(deps: QuestionRekeyDeps = {}): Promise<QuestionRekeyResult> {
    const result: QuestionRekeyResult = { workspaces: 0, rekeyedRows: 0, rekeyedEditorRows: 0, workspacesWithMore: 0, workspacesSkipped: 0 };
    const cursorName = deps.cursorName ?? QUESTION_REKEY_CURSOR;
    const found = await runWithoutRls({ reason: 'question-rekey-discovery' }, async (db) => {
        const take = deps.workspacesPerTick ?? QUESTION_REKEY_WORKSPACES_PER_TICK;
        return fromCursor(
            await JobCursorRepository.read(db, cursorName),
            take,
            (after, n) => EmbeddingBackfillRepository.liveWorkspaces(db, { take: n, after, workspaceIds: deps.workspaceIds }),
            (upTo, n) => EmbeddingBackfillRepository.liveWorkspaces(db, { take: n, upTo, workspaceIds: deps.workspaceIds }),
        );
    });
    result.workspaces = found.items.length;
    let room = deps.rowsPerTick ?? QUESTION_REKEY_ROWS_PER_TICK;
    let reached: string | null = null;
    for (const { workspaceId } of found.items) {
        if (room <= 0) break;
        reached = workspaceId;
        const rows = Math.min(room, deps.rowsPerWorkspace ?? QUESTION_REKEY_ROWS_PER_WORKSPACE);
        const served = await servedWorkspace('question-dedupe-rekey', { workspaceId }, () => serveWorkspace(workspaceId, rows));
        if (served === null) {
            result.workspacesSkipped++;
            continue;
        }
        room -= served.questions + served.editor;
        result.rekeyedRows += served.questions;
        result.rekeyedEditorRows += served.editor;
        if (served.more) result.workspacesWithMore++;
    }
    if (reached !== null) {
        const next = reached;
        await runWithoutRls({ reason: 'question-rekey-discovery' }, (db) => JobCursorRepository.save(db, cursorName, next));
    }
    if (result.rekeyedRows + result.rekeyedEditorRows > 0) {
        logger.info('interview.question_dedupe_rekeyed', {
            component: 'interview',
            workspaces: result.workspaces,
            rekeyedRows: result.rekeyedRows,
            rekeyedEditorRows: result.rekeyedEditorRows,
            workspacesWithMore: result.workspacesWithMore,
        });
    }
    return result;
}
