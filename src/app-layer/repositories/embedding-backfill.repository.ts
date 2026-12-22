/**
 * The embedding backfill's reads and its one write (7.4, D41, issue #89): which rows of a workspace are vector
 * sources, page by page in id order, and the text of the two kinds the backfill embeds itself. The vector store
 * itself is read and written only through `getVectorRepository()`; this module names no vector table.
 *
 * THE POPULATION OF EACH SOURCE MODEL IS THE ONE ITS ORDINARY PATH EMBEDS, and no wider:
 *
 *   Question       every question (embedded as it is asked, `question-embeddings.ts`)
 *   SourceChunk    every chunk of every source (embedded by its ingestion, `source-ingest.ts`)
 *   BibleElement   elements of LIVE, non-sample books (the outbox trigger; the sample book takes no AI work, D44)
 *   StoryFact      every fact but a draft fact (SCENE_TEXT is never canon, D35)
 *   Answer         ANSWERED answers (the trigger's WHEN)
 *
 * The last three are embedded by the minutely dispatcher from an `EmbeddingTask` (`fact-layer-dispatch.ts`), so the
 * backfill gives each missing one a task (`queueTasks`) rather than a second way to build their text.
 */
import type { Prisma, PrismaClient } from '@prisma/client';
import type { PrismaTx } from '@/lib/db/rls-middleware';

type Db = PrismaTx;

/** Every vector source model, in the order the backfill walks them. */
export const BACKFILL_SOURCE_MODELS = ['Question', 'SourceChunk', 'BibleElement', 'StoryFact', 'Answer'] as const;
export type BackfillSourceModel = (typeof BACKFILL_SOURCE_MODELS)[number];
/** The models whose vectors the minutely dispatcher writes from a task. */
export const TASK_EMBEDDED_MODELS: ReadonlySet<BackfillSourceModel> = new Set(['BibleElement', 'StoryFact', 'Answer']);

const after = (afterId: string | null) => (afterId ? { id: { gt: afterId } } : {});

export const EmbeddingBackfillRepository = {
    /** Up to `take` ids of the model's population in the workspace, after `afterId`, in id order. */
    async pageIds(db: Db, workspaceId: string, model: BackfillSourceModel, afterId: string | null, take: number): Promise<string[]> {
        const args = { orderBy: { id: 'asc' as const }, select: { id: true } };
        let rows: Array<{ id: string }>;
        switch (model) {
            case 'Question':
                rows = await db.question.findMany({ where: { workspaceId, ...after(afterId) }, ...args, take });
                break;
            case 'SourceChunk':
                rows = await db.sourceChunk.findMany({ where: { workspaceId, ...after(afterId) }, ...args, take });
                break;
            case 'BibleElement':
                rows = await db.bibleElement.findMany({ where: { workspaceId, ...after(afterId), book: { deletedAt: null, sample: false } }, ...args, take });
                break;
            case 'StoryFact':
                rows = await db.storyFact.findMany({ where: { workspaceId, ...after(afterId), sourceKind: { not: 'SCENE_TEXT' } } satisfies Prisma.StoryFactWhereInput, ...args, take });
                break;
            case 'Answer':
                rows = await db.answer.findMany({ where: { workspaceId, ...after(afterId), status: 'ANSWERED' }, ...args, take });
                break;
        }
        return rows.map((r) => r.id);
    },

    /** The questions' text and book (decrypted here, under RLS). */
    async questions(db: Db, workspaceId: string, ids: readonly string[]) {
        if (ids.length === 0) return [];
        return db.question.findMany({ where: { workspaceId, id: { in: [...ids] } }, take: ids.length, select: { id: true, bookId: true, text: true } });
    },

    /** The chunks' text and the book their library belongs to (a series library's is null). */
    async chunks(db: Db, workspaceId: string, ids: readonly string[]) {
        if (ids.length === 0) return [];
        return db.sourceChunk.findMany({
            where: { workspaceId, id: { in: [...ids] } },
            take: ids.length,
            select: { id: true, text: true, source: { select: { library: { select: { bookId: true } } } } },
        });
    },

    /** DISCOVERY (outside RLS, ids only): live workspaces in id order, after or up to a cursor, at most `take`. */
    async liveWorkspaces(db: PrismaClient, data: { take: number; after?: string; upTo?: string; workspaceIds?: readonly string[] }): Promise<Array<{ workspaceId: string }>> {
        const bound = data.upTo !== undefined ? { lte: data.upTo } : data.after !== undefined ? { gt: data.after } : undefined;
        const rows = await db.workspace.findMany({
            where: { deletedAt: null, ...(bound || data.workspaceIds ? { id: { ...(bound ?? {}), ...(data.workspaceIds ? { in: [...data.workspaceIds] } : {}) } } : {}) },
            orderBy: { id: 'asc' },
            take: data.take,
            select: { id: true },
        });
        return rows.map((r) => ({ workspaceId: r.id }));
    },

    /**
     * A RESTORED book's elements, each given an embedding task (7.4 review): while the book was deleted its elements
     * were outside the backfill's population (above), so a model switch in that window left them with no vector under
     * the current revision. One statement, every element of the book (bounded by the book itself); one already waiting
     * is bumped as the outbox trigger bumps it. Never for the sample book, which takes no AI work (D44). Returns the
     * tasks written.
     */
    async queueRestoredBookElements(db: Db, workspaceId: string, bookId: string): Promise<number> {
        return db.$executeRaw`
            INSERT INTO "EmbeddingTask" ("id", "workspaceId", "sourceModel", "sourceId")
            SELECT gen_random_uuid()::text, e."workspaceId", 'BibleElement', e."id"
              FROM "BibleElement" e JOIN "Book" b ON b."id" = e."bookId"
             WHERE e."workspaceId" = ${workspaceId} AND e."bookId" = ${bookId} AND b."deletedAt" IS NULL AND b."sample" = false
            ON CONFLICT ("workspaceId", "sourceModel", "sourceId") DO UPDATE SET "generation" = "EmbeddingTask"."generation" + 1`;
    },

    /**
     * The workspace's books whose elements are outside the BibleElement population (deleted, or the sample book), at
     * most `take` ids (audit A-69). Their elements' vectors of a retired revision are rebuilt at a restore
     * (`queueRestoredBookElements`), never by the backfill, so a retirement may delete them.
     */
    async booksOutsideElementPopulation(db: Db, workspaceId: string, take: number): Promise<string[]> {
        const rows = await db.book.findMany({ where: { workspaceId, OR: [{ deletedAt: { not: null } }, { sample: true }] }, orderBy: { id: 'asc' }, select: { id: true }, take });
        return rows.map((r) => r.id);
    },

    /** Give each row an embedding task (one already waiting is left as it is). Returns how many were added. */
    async queueTasks(db: Db, workspaceId: string, model: BackfillSourceModel, ids: readonly string[]): Promise<number> {
        if (ids.length === 0 || !TASK_EMBEDDED_MODELS.has(model)) return 0;
        const r = await db.embeddingTask.createMany({ data: ids.map((sourceId) => ({ workspaceId, sourceModel: model, sourceId })), skipDuplicates: true });
        return r.count;
    },
};
