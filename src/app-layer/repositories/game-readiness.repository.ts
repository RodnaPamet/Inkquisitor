/**
 * THE READS OF A GAME'S CHECKLIST AND ITS MILESTONES (12.9, D74). Workspace-scoped: every query runs inside
 * `runInWorkspaceContext` AND filters by `workspaceId` and the game. No authorization here (the usecase asks first).
 *
 * The checklist's reads are aggregates, or bounded and asked one past their bound, and their number does not grow with
 * the game. Nothing encrypted is read by them: ids, kinds, names, states and link types alone. The core-field reads are
 * the book checklist's own (`ReadinessRepository.coreFields`), asked with a game's kinds.
 */
import { Prisma, type BibleElementKind } from '@prisma/client';

type Db = Prisma.TransactionClient;

export const GameReadinessRepository = {
    /**
     * Entries of `kinds`, how many of them start a link of `type`, and the first `take` that start none (kind order, then
     * name). Two statements. The link is asked for by the entry it starts at, never by a join over the game's links.
     */
    async linked(db: Db, workspaceId: string, bookId: string, kinds: readonly string[], type: string, take: number): Promise<{ total: number; linked: number; first: Array<{ id: string; kind: string; name: string }> }> {
        const elements = Prisma.sql`
            WITH el AS (
                SELECT e."id", e."kind"::text AS "kind", e."name",
                       EXISTS (SELECT 1 FROM "BibleRelation" r WHERE r."workspaceId" = e."workspaceId" AND r."bookId" = e."bookId" AND r."fromElementId" = e."id" AND r."type" = ${type}) AS "linked"
                FROM "BibleElement" e
                WHERE e."workspaceId" = ${workspaceId} AND e."bookId" = ${bookId} AND e."kind"::text = ANY(${[...kinds]}::text[])
            )`;
        const [counts] = await db.$queryRaw<Array<{ total: number; linked: number }>>`
            ${elements}
            SELECT count(*)::int AS "total", count(*) FILTER (WHERE el."linked")::int AS "linked" FROM el`;
        const first = await db.$queryRaw<Array<{ id: string; kind: string; name: string }>>`
            ${elements}
            SELECT el."id", el."kind", el."name" FROM el WHERE NOT el."linked"
            ORDER BY array_position(${[...kinds]}::text[], el."kind"), lower(el."name"), el."id"
            LIMIT ${take}`;
        return { total: counts?.total ?? 0, linked: counts?.linked ?? 0, first };
    },

    /** The entries the slice item reads: id, kind, name and state, oldest first; `take` bounds it (ask one more to know of a cut). */
    sliceEntries(db: Db, workspaceId: string, bookId: string, kinds: readonly BibleElementKind[], take: number) {
        return db.bibleElement.findMany({
            where: { workspaceId, bookId, kind: { in: [...kinds] } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
            select: { id: true, kind: true, name: true, status: true },
        });
    },

    /** The links the slice item reads, by their ends; `take` bounds it. */
    sliceLinks(db: Db, workspaceId: string, bookId: string, types: readonly string[], take: number) {
        return db.bibleRelation.findMany({
            where: { workspaceId, bookId, type: { in: [...types] } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
            select: { type: true, fromElementId: true, toElementId: true },
        });
    },
};

const MILESTONE_SELECT = { id: true, bookId: true, stage: true, title: true, snapshotId: true, specSha256: true, specFormatVersion: true, createdAt: true, createdBy: { select: { name: true } } } satisfies Prisma.GameMilestoneSelect;
export type GameMilestoneRow = Prisma.GameMilestoneGetPayload<{ select: typeof MILESTONE_SELECT }>;

export const GameMilestoneRepository = {
    /** One marking, one deletion and one count of a game's milestones at a time. Held to commit. */
    async lock(db: Db, bookId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'game-milestones:' + bookId}))`;
    },

    count(db: Db, workspaceId: string, bookId: string): Promise<number> {
        return db.gameMilestone.count({ where: { workspaceId, bookId } });
    },

    /** The game's milestones, newest first (the title decrypted); `take` bounds it. */
    list(db: Db, workspaceId: string, bookId: string, take: number): Promise<GameMilestoneRow[]> {
        return db.gameMilestone.findMany({ where: { workspaceId, bookId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, select: MILESTONE_SELECT });
    },

    find(db: Db, workspaceId: string, bookId: string, id: string): Promise<GameMilestoneRow | null> {
        return db.gameMilestone.findFirst({ where: { workspaceId, bookId, id }, select: MILESTONE_SELECT });
    },

    /**
     * How large the version a milestone recorded is, as it lies stored (its envelope's bytes), asked BEFORE it is opened:
     * a large one is read under the process's one bible build. Null for no such milestone.
     */
    async recordedBytes(db: Db, workspaceId: string, bookId: string, id: string): Promise<number | null> {
        const rows = await db.$queryRaw<Array<{ bytes: number }>>`
            SELECT octet_length(s."payload")::int AS "bytes"
            FROM "GameMilestone" m
            JOIN "ExportSnapshot" s ON s."workspaceId" = m."workspaceId" AND s."id" = m."snapshotId"
            WHERE m."workspaceId" = ${workspaceId} AND m."bookId" = ${bookId} AND m."id" = ${id}`;
        return rows[0] ? Number(rows[0].bytes) : null;
    },

    /** `title` sanitised by the caller (`sanitiseMilestoneTitle`). */
    create(db: Db, workspaceId: string, input: { bookId: string; stage: string; title: string; snapshotId: string; specSha256: string; specFormatVersion: number; createdById: string }): Promise<GameMilestoneRow> {
        return db.gameMilestone.create({ data: { workspaceId, ...input }, select: MILESTONE_SELECT });
    },

    async delete(db: Db, workspaceId: string, bookId: string, id: string): Promise<boolean> {
        return (await db.gameMilestone.deleteMany({ where: { workspaceId, bookId, id } })).count === 1;
    },
};
