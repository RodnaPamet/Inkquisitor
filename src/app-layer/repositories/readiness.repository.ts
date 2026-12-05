/**
 * THE READINESS READS (Phase 6.1, D38). Workspace-scoped: every query runs inside `runInWorkspaceContext` (the
 * `workspace_isolation` policy) AND filters by `workspaceId` and the book. No authorization here (the usecase asks
 * first), and nothing written.
 *
 * Every read is an AGGREGATE or bounded by the book's own bounds (a manuscript's scenes, at most
 * `SCENES_PER_MANUSCRIPT_MAX`), and the number of statements does not grow with the book (`readiness-load.test.ts`
 * counts them). Encrypted columns are only ever tested for presence (`IS NOT NULL`) or sized (`octet_length`) in SQL:
 * the few texts the page shows are read through the Prisma client, which decrypts them (`titlesOf*`,
 * `scenesTextFor`). Ranks are compared in code (`compareRanks`), never ordered by a collation.
 */
import { Prisma } from '@prisma/client';
import type { PublishingPath } from '@/lib/readiness/vocabulary';

type Db = Prisma.TransactionClient;

export interface SceneFactRow {
    id: string;
    chapterId: string;
    partId: string;
    partRank: string;
    chapterRank: string;
    sceneRank: string;
    revision: number;
    wordCount: number;
    hasPov: boolean;
    hasOutcome: boolean;
    textBytes: number;
    checkRevision: number | null;
    checkTextKey: string | null;
    checkRulesVersion: number | null;
    checkConfigKey: string | null;
    /** The check is one batch of a cut scene with more after it (6.H-a, #83). */
    checkMore: boolean;
}

export interface CoreFieldRows {
    byKind: Array<{ kind: string; elements: number; filled: number }>;
    incomplete: Array<{ id: string; kind: string; name: string; filled: number }>;
    incompleteCount: number;
}

export const ReadinessRepository = {
    /** The book's columns the Concept items read; the logline only as present or not (never decrypted here). */
    async book(db: Db, workspaceId: string, bookId: string): Promise<{ hasLogline: boolean; genre: string | null; audience: string | null; publishingPath: PublishingPath | null } | null> {
        const [row] = await db.$queryRaw<Array<{ hasLogline: boolean; genre: string | null; audience: string | null; publishingPath: PublishingPath | null }>>`
            SELECT ("logline" IS NOT NULL) AS "hasLogline", "genre", "audience", "publishingPath"::text AS "publishingPath"
            FROM "Book" WHERE "workspaceId" = ${workspaceId} AND "id" = ${bookId} AND "deletedAt" IS NULL`;
        return row ?? null;
    },

    /**
     * Required fields of the book's elements of `kinds`, filled of total — `required` the template's required keys of
     * each kind — and the first `take` elements that miss any, in `kinds` order then by name. Two statements; a field is
     * filled when it has a row (an empty field has none). Nothing decrypted: names are not encrypted.
     */
    async coreFields(db: Db, workspaceId: string, bookId: string, required: ReadonlyArray<{ kind: string; key: string }>, take: number): Promise<CoreFieldRows> {
        const kinds = [...new Set(required.map((r) => r.kind))];
        const reqKinds = required.map((r) => r.kind);
        const reqKeys = required.map((r) => r.key);
        const elements = Prisma.sql`
            WITH req AS (SELECT * FROM unnest(${reqKinds}::text[], ${reqKeys}::text[]) AS r("kind", "key")),
            reqn AS (SELECT "kind", count(*)::int AS "n" FROM req GROUP BY "kind"),
            el AS (
                SELECT e."id", e."kind"::text AS "kind", e."name",
                       (SELECT count(*)::int FROM "BibleField" fi JOIN req ON req."kind" = e."kind"::text AND req."key" = fi."key"
                        WHERE fi."workspaceId" = e."workspaceId" AND fi."elementId" = e."id") AS "filled"
                FROM "BibleElement" e
                WHERE e."workspaceId" = ${workspaceId} AND e."bookId" = ${bookId} AND e."kind"::text = ANY(${kinds}::text[])
            )`;
        const byKind = await db.$queryRaw<Array<{ kind: string; elements: number; filled: number; incomplete: number }>>`
            ${elements}
            SELECT el."kind", count(*)::int AS "elements", COALESCE(sum(el."filled"), 0)::int AS "filled",
                   count(*) FILTER (WHERE el."filled" < reqn."n")::int AS "incomplete"
            FROM el JOIN reqn ON reqn."kind" = el."kind" GROUP BY el."kind"`;
        const incomplete = await db.$queryRaw<Array<{ id: string; kind: string; name: string; filled: number }>>`
            ${elements}
            SELECT el."id", el."kind", el."name", el."filled"
            FROM el JOIN reqn ON reqn."kind" = el."kind"
            WHERE el."filled" < reqn."n"
            ORDER BY array_position(${kinds}::text[], el."kind"), lower(el."name"), el."id"
            LIMIT ${take}`;
        return {
            byKind: byKind.map((r) => ({ kind: r.kind, elements: r.elements, filled: r.filled })),
            incomplete,
            incompleteCount: byKind.reduce((n, r) => n + r.incomplete, 0),
        };
    },

    /** The book's plot beats: how many, how many not placed in the story order, and the first `take` unplaced by name. */
    async beats(db: Db, workspaceId: string, bookId: string, take: number): Promise<{ total: number; unplaced: number; first: Array<{ id: string; name: string }> }> {
        const [counts] = await db.$queryRaw<Array<{ total: number; unplaced: number }>>`
            SELECT count(*)::int AS "total", count(*) FILTER (WHERE "orderRank" IS NULL)::int AS "unplaced"
            FROM "BibleElement" WHERE "workspaceId" = ${workspaceId} AND "bookId" = ${bookId} AND "kind" = 'PLOT_BEAT'`;
        const first = await db.bibleElement.findMany({
            where: { workspaceId, bookId, kind: 'PLOT_BEAT', orderRank: null },
            orderBy: [{ name: 'asc' }, { id: 'asc' }],
            take,
            select: { id: true, name: true },
        });
        return { total: counts?.total ?? 0, unplaced: counts?.unplaced ?? 0, first };
    },

    /**
     * Every LIVE scene of the book with what the Draft and Revision items read — POV and card outcome present, words,
     * its revision and its prose check's keys — and its place (part, chapter, scene ranks; compared in code). One
     * statement, at most the manuscript's own bound of rows; no text decrypted (the text is only sized).
     */
    async sceneFacts(db: Db, workspaceId: string, bookId: string, take: number): Promise<SceneFactRow[]> {
        return db.$queryRaw<SceneFactRow[]>`
            SELECT s."id", s."chapterId", c."partId", p."rank" AS "partRank", c."rank" AS "chapterRank", s."rank" AS "sceneRank",
                   s."revision", s."wordCount", (s."povElementId" IS NOT NULL) AS "hasPov", (sc."outcome" IS NOT NULL) AS "hasOutcome",
                   octet_length(s."text")::int AS "textBytes",
                   pc."revision" AS "checkRevision", pc."textKey" AS "checkTextKey", pc."rulesVersion" AS "checkRulesVersion", pc."configKey" AS "checkConfigKey",
                   (pc."nextFrom" IS NOT NULL) AS "checkMore"
            FROM "ManuscriptScene" s
            JOIN "ManuscriptChapter" c ON c."workspaceId" = s."workspaceId" AND c."bookId" = s."bookId" AND c."id" = s."chapterId"
            JOIN "ManuscriptPart" p ON p."workspaceId" = c."workspaceId" AND p."bookId" = c."bookId" AND p."id" = c."partId"
            LEFT JOIN "SceneCard" sc ON sc."workspaceId" = s."workspaceId" AND sc."bookId" = s."bookId" AND sc."sceneId" = s."id"
            LEFT JOIN "SceneProseCheck" pc ON pc."workspaceId" = s."workspaceId" AND pc."bookId" = s."bookId" AND pc."sceneId" = s."id"
            WHERE s."workspaceId" = ${workspaceId} AND s."bookId" = ${bookId} AND s."deletedAt" IS NULL
            LIMIT ${take}`;
    },

    /** The live manuscript's words, summed in the database. */
    async words(db: Db, workspaceId: string, bookId: string): Promise<number> {
        const r = await db.manuscriptScene.aggregate({ where: { workspaceId, bookId, deletedAt: null }, _sum: { wordCount: true } });
        return r._sum.wordCount ?? 0;
    },

    /** Some scenes' stored text, decrypted (a details-only save since a check: its text compared by key). One statement, ids possibly none. */
    scenesTextFor(db: Db, workspaceId: string, bookId: string, ids: readonly string[]) {
        return db.manuscriptScene.findMany({ where: { workspaceId, bookId, deletedAt: null, id: { in: [...ids] } }, select: { id: true, text: true }, take: Math.max(ids.length, 1) });
    },

    /** Some scenes' titles, decrypted (only the scenes a list shows). One statement, ids possibly none. */
    sceneTitlesFor(db: Db, workspaceId: string, bookId: string, ids: readonly string[]) {
        return db.manuscriptScene.findMany({ where: { workspaceId, bookId, id: { in: [...ids] } }, select: { id: true, title: true }, take: Math.max(ids.length, 1) });
    },

    /**
     * Prose notes standing on each scene's check: findings whose rule is `shownRules` (on for the book) and whose
     * (rule, sentence) the book has not dismissed. Grouped per scene in the database; nothing decrypted.
     */
    async proseNotesByScene(db: Db, workspaceId: string, bookId: string, shownRules: readonly string[]): Promise<Map<string, number>> {
        const rows = await db.$queryRaw<Array<{ sceneId: string; n: number }>>`
            SELECT c."sceneId", count(*)::int AS "n"
            FROM "SceneProseCheck" c
            JOIN "ProseFinding" f ON f."workspaceId" = c."workspaceId" AND f."checkId" = c."id"
            WHERE c."workspaceId" = ${workspaceId} AND c."bookId" = ${bookId} AND f."ruleId" = ANY(${[...shownRules]}::text[])
              AND NOT EXISTS (
                  SELECT 1 FROM "ProseDismissal" d
                  WHERE d."workspaceId" = c."workspaceId" AND d."bookId" = c."bookId" AND d."ruleId" = f."ruleId" AND d."sentenceKey" = f."sentenceKey")
            GROUP BY c."sceneId"`;
        return new Map(rows.map((r) => [r.sceneId, r.n] as const));
    },

    /**
     * Promises and clues: how many, how many HANDLED — paid off (PAID_OFF, REVEALED) or dropped ON PURPOSE (DROPPED
     * with a reason, D38) — and the first `take` not handled, oldest first, their titles decrypted.
     */
    async threads(db: Db, workspaceId: string, bookId: string, take: number) {
        const [counts] = await db.$queryRaw<Array<{ total: number; handled: number }>>`
            SELECT count(*)::int AS "total",
                   count(*) FILTER (WHERE "state" IN ('PAID_OFF', 'REVEALED') OR ("state" = 'DROPPED' AND "dropReason" IS NOT NULL))::int AS "handled"
            FROM "StoryThread"
            WHERE "workspaceId" = ${workspaceId} AND "bookId" = ${bookId} AND "kind" IN ('PROMISE', 'CLUE')`;
        const first = await db.storyThread.findMany({
            where: { workspaceId, bookId, kind: { in: ['PROMISE', 'CLUE'] }, OR: [{ state: 'OPEN' }, { state: 'DROPPED', dropReason: null }] },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
            select: { id: true, kind: true, title: true, state: true },
        });
        return { total: counts?.total ?? 0, handled: counts?.handled ?? 0, first };
    },

    /**
     * Propagation debt: the elements whose versions name interview answers (what a change can make stale), the OPEN
     * flags still standing (their entry not saved since, a reorder aside: `standingStaleFlags`' reading, in SQL), and the
     * first `take` of them, newest first, with both elements' names.
     */
    async stale(db: Db, workspaceId: string, bookId: string, take: number) {
        const [counts] = await db.$queryRaw<Array<{ population: number; standing: number }>>`
            SELECT
              (SELECT count(*)::int FROM "BibleElement" e
               WHERE e."workspaceId" = ${workspaceId} AND e."bookId" = ${bookId}
                 AND EXISTS (SELECT 1 FROM "BibleEntryVersion" v WHERE v."elementId" = e."id" AND cardinality(v."sourceAnswerIds") > 0)) AS "population",
              (SELECT count(*)::int FROM "StaleFlag" f
               WHERE f."workspaceId" = ${workspaceId} AND f."bookId" = ${bookId} AND f."status" = 'OPEN'
                 AND NOT EXISTS (SELECT 1 FROM "BibleEntryVersion" v WHERE v."elementId" = f."elementId" AND v."versionNumber" > f."downstreamVersionNumber" AND NOT v."movedInOrder")) AS "standing"`;
        const first = await db.$queryRaw<Array<{ id: string; elementId: string; elementName: string | null; upstreamName: string | null }>>`
            SELECT f."id", f."elementId", e."name" AS "elementName", u."name" AS "upstreamName"
            FROM "StaleFlag" f
            LEFT JOIN "BibleElement" e ON e."workspaceId" = f."workspaceId" AND e."id" = f."elementId"
            LEFT JOIN "BibleElement" u ON u."workspaceId" = f."workspaceId" AND u."id" = f."upstreamElementId"
            WHERE f."workspaceId" = ${workspaceId} AND f."bookId" = ${bookId} AND f."status" = 'OPEN'
              AND NOT EXISTS (SELECT 1 FROM "BibleEntryVersion" v WHERE v."elementId" = f."elementId" AND v."versionNumber" > f."downstreamVersionNumber" AND NOT v."movedInOrder")
            ORDER BY f."raisedAt" DESC, f."id"
            LIMIT ${take}`;
        return { population: counts?.population ?? 0, standing: counts?.standing ?? 0, first };
    },

    /**
     * Phase 6.H-a (#91): the ids of each material question's LATEST answer revision of a book (a cleared answer is a
     * revision too), and of the workspace's author bio. Ids only, no text: a material version citing any other answer
     * id was drafted from an answer since revised. Bounded by the question catalogue.
     */
    async latestMaterialAnswerIds(db: Db, workspaceId: string, bookId: string, take: number): Promise<string[]> {
        const rows = await db.$queryRaw<Array<{ id: string }>>`
            SELECT DISTINCT ON ("kind", "questionKey") "id" FROM "MaterialAnswer"
            WHERE "workspaceId" = ${workspaceId} AND "bookId" = ${bookId}
            ORDER BY "kind", "questionKey", "revision" DESC
            LIMIT ${take}`;
        return rows.map((r) => r.id);
    },

    async latestBioAnswerIds(db: Db, workspaceId: string, take: number): Promise<string[]> {
        const rows = await db.$queryRaw<Array<{ id: string }>>`
            SELECT DISTINCT ON ("questionKey") "id" FROM "AuthorBioAnswer"
            WHERE "workspaceId" = ${workspaceId}
            ORDER BY "questionKey", "revision" DESC
            LIMIT ${take}`;
        return rows.map((r) => r.id);
    },

    /** Of `ids`, the book's facts still live (not invalidated): a material citing another fact is out of date. */
    async liveFactIds(db: Db, workspaceId: string, bookId: string, ids: readonly string[]): Promise<string[]> {
        if (ids.length === 0) return [];
        const rows = await db.storyFact.findMany({ where: { workspaceId, bookId, id: { in: [...ids] }, supersededAt: null }, select: { id: true }, take: ids.length });
        return rows.map((r) => r.id);
    },
};
