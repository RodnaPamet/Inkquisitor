/**
 * THE AI-USE RECORD'S READS (Phase 7.4). Workspace-scoped: every query runs inside `runInWorkspaceContext` (the
 * `workspace_isolation` policy) and filters by `workspaceId` and the book. No authorization here (the usecase asks
 * `books.export` first), and nothing written.
 *
 * Every read is an AGGREGATE over the book's indexed rows (`[workspaceId, bookId]` on each table), so the number of
 * statements and the size of what comes back do not grow with the book: a group per (feature, tier, outcome), per
 * source, per kind, per material. No encrypted column is read.
 */
import { Prisma } from '@prisma/client';

type Db = Prisma.TransactionClient;

export interface DatedGroup {
    count: number;
    first: Date | null;
    last: Date | null;
}

export const AiUseRecordRepository = {
    /** The book's model calls, by feature, tier and outcome. */
    async calls(db: Db, workspaceId: string, bookId: string) {
        const rows = await db.aiCallLog.groupBy({
            by: ['purpose', 'tier', 'outcome'],
            where: { workspaceId, bookId },
            _count: { _all: true },
            _min: { startedAt: true },
            _max: { startedAt: true },
            _sum: { webSearchRequests: true, webFetchRequests: true },
        });
        return rows.map((r) => ({
            purpose: r.purpose,
            tier: r.tier as string,
            outcome: r.outcome as string,
            count: r._count._all,
            first: r._min.startedAt,
            last: r._max.startedAt,
            webSearches: r._sum.webSearchRequests ?? 0,
            webFetches: r._sum.webFetchRequests ?? 0,
        }));
    },

    /** The book's bible entry versions, by source. */
    async elementVersions(db: Db, workspaceId: string, bookId: string) {
        const rows = await db.bibleEntryVersion.groupBy({ by: ['source'], where: { workspaceId, bookId }, _count: { _all: true }, _min: { createdAt: true }, _max: { createdAt: true } });
        return rows.map((r) => ({ source: r.source as string, count: r._count._all, first: r._min.createdAt, last: r._max.createdAt }));
    },

    /** The book's relation versions, by source. */
    async relationVersions(db: Db, workspaceId: string, bookId: string) {
        const rows = await db.bibleRelationVersion.groupBy({ by: ['source'], where: { workspaceId, bookId }, _count: { _all: true }, _min: { createdAt: true }, _max: { createdAt: true } });
        return rows.map((r) => ({ source: r.source as string, count: r._count._all, first: r._min.createdAt, last: r._max.createdAt }));
    },

    /** The bible's live entries by kind, and how many of each kind carry at least one version of each source. */
    async kinds(db: Db, workspaceId: string, bookId: string) {
        const entries = await db.bibleElement.groupBy({ by: ['kind'], where: { workspaceId, bookId }, _count: { _all: true } });
        const withSource = await db.$queryRaw<Array<{ kind: string; source: string; elements: number }>>`
            SELECT e."kind"::text AS kind, v."source"::text AS source, COUNT(DISTINCT v."elementId")::int AS elements
            FROM "BibleEntryVersion" v
            JOIN "BibleElement" e ON e."id" = v."elementId" AND e."workspaceId" = v."workspaceId" AND e."bookId" = v."bookId"
            WHERE v."workspaceId" = ${workspaceId} AND v."bookId" = ${bookId}
            GROUP BY e."kind", v."source"`;
        return { entries: entries.map((r) => ({ kind: r.kind as string, entries: r._count._all })), withSource };
    },

    /** The book's live scenes, and every saved scene version by how it was made (a deleted scene's too, until its purge). */
    async manuscript(db: Db, workspaceId: string, bookId: string) {
        const liveScenes = await db.manuscriptScene.count({ where: { workspaceId, bookId, deletedAt: null } });
        const rows = await db.sceneVersion.groupBy({ by: ['source'], where: { workspaceId, bookId }, _count: { _all: true }, _min: { createdAt: true }, _max: { createdAt: true } });
        return { liveScenes, versions: rows.map((r) => ({ source: r.source as string, count: r._count._all, first: r._min.createdAt, last: r._max.createdAt })) };
    },

    /** The book's material versions by kind and origin, and each kind's newest version's origin and date. */
    async materials(db: Db, workspaceId: string, bookId: string) {
        const rows = await db.materialVersion.groupBy({ by: ['kind', 'origin'], where: { workspaceId, bookId }, _count: { _all: true }, _max: { versionNumber: true, createdAt: true } });
        return rows.map((r) => ({ kind: r.kind, origin: r.origin, count: r._count._all, newestVersion: r._max.versionNumber ?? 0, last: r._max.createdAt }));
    },
};
