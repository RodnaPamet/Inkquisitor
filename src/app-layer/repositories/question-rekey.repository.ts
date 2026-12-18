/**
 * The `question-dedupe-rekey` job's reads and writes (#43 item 1): the questions and queued editor questions whose
 * dedupe key was written under a key other than their workspace's current one, the names their keys depend on, and
 * where a row is stale (`staleWhere`); the conditional re-key of each row is in each table's own repository
 * (`QuestionRepository.rekey`, `EditorQuestionRepository.rekey`). Every call runs inside the workspace's own context (row-level security), and
 * every query filters by `workspaceId`.
 */
import type { PrismaTx } from '@/lib/db/rls-middleware';

type Db = PrismaTx;

/** A row the rekey reads: its words and the subject its key's name words come from. */
export interface RekeyQuestionRow {
    id: string;
    bookId: string;
    elementId: string;
    relationId: string | null;
    sceneId: string | null;
    aboutPending: boolean;
    pairElementId: string | null;
    text: string;
}

export interface RekeyEditorQuestionRow {
    id: string;
    bookId: string;
    elementId: string;
    text: string;
}

/** A row is stale when it names no key id or another one (the rekey's writes, in each table's own repository, ask it too). */
export function staleWhere(workspaceId: string, keyId: string) {
    return { workspaceId, OR: [{ dedupeKeyId: null }, { dedupeKeyId: { not: keyId } }] };
}

export const QuestionRekeyRepository = {
    staleQuestions(db: Db, workspaceId: string, keyId: string, take: number): Promise<RekeyQuestionRow[]> {
        return db.question.findMany({
            where: staleWhere(workspaceId, keyId),
            orderBy: { id: 'asc' },
            take,
            select: { id: true, bookId: true, elementId: true, relationId: true, sceneId: true, aboutPending: true, pairElementId: true, text: true },
        });
    },

    staleEditorQuestions(db: Db, workspaceId: string, keyId: string, take: number): Promise<RekeyEditorQuestionRow[]> {
        return db.editorQuestion.findMany({
            where: staleWhere(workspaceId, keyId),
            orderBy: { id: 'asc' },
            take,
            select: { id: true, bookId: true, elementId: true, text: true },
        });
    },

    elementNames(db: Db, workspaceId: string, ids: readonly string[]) {
        return db.bibleElement.findMany({ where: { workspaceId, id: { in: [...ids] } }, select: { id: true, name: true }, take: ids.length });
    },

    relations(db: Db, workspaceId: string, ids: readonly string[]) {
        return db.bibleRelation.findMany({
            where: { workspaceId, id: { in: [...ids] } },
            select: { id: true, type: true, from: { select: { kind: true, name: true } }, to: { select: { kind: true, name: true } } },
            take: ids.length,
        });
    },

    sceneTitles(db: Db, workspaceId: string, ids: readonly string[]) {
        return db.manuscriptScene.findMany({ where: { workspaceId, id: { in: [...ids] } }, select: { id: true, title: true }, take: ids.length });
    },
};
