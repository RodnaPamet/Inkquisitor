/**
 * PATTERN PROPOSALS (Phase 8.4; D55): the structure a story plan proposes. Codes and ids only. Every read is bounded by
 * the plan's own bounds (at most `PATTERN_PROPOSALS_PENDING_MAX` pending; the decided ones a page of
 * `PATTERN_PROPOSALS_DECIDED_SHOWN` read one past it), filters by the workspace and the plan, and runs inside
 * `runInWorkspaceContext` (row-level security and the book scope are the second line).
 */
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { PATTERN_PROPOSALS_PENDING_MAX } from '@/lib/patterns/plans/bounds';
import type { PatternProposalKind } from '@/lib/patterns/plans/proposals';

/** The decided proposals a plan's list shows, newest first (one past it read, so a cut is seen). */
export const PATTERN_PROPOSALS_DECIDED_SHOWN = 100;

const SELECT = {
    id: true,
    bookId: true,
    planId: true,
    kind: true,
    targetKey: true,
    fingerprint: true,
    stepId: true,
    roleId: true,
    pin: true,
    beatFunction: true,
    act: true,
    slotAfterId: true,
    slotBeforeId: true,
    elementKind: true,
    relationType: true,
    fromElementId: true,
    toElementId: true,
    threadKind: true,
    status: true,
    decidedAt: true,
    createdEntityId: true,
    createdAt: true,
} as const;

export interface ProposalInsert {
    readonly kind: PatternProposalKind;
    readonly targetKey: string;
    readonly fingerprint: string;
    readonly stepId: string;
    readonly roleId?: string | null;
    readonly pin: string;
    readonly beatFunction?: string | null;
    readonly act?: string | null;
    readonly slotAfterId?: string | null;
    readonly slotBeforeId?: string | null;
    readonly elementKind?: string | null;
    readonly relationType?: string | null;
    readonly fromElementId?: string | null;
    readonly toElementId?: string | null;
    readonly threadKind?: string | null;
}

export const PatternProposalRepository = {
    /** The plan's pending proposals, oldest first (at most the bound, one past it read). */
    pending(db: PrismaTx, workspaceId: string, planId: string) {
        return db.patternProposal.findMany({ where: { workspaceId, planId, status: 'PENDING' }, select: SELECT, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: PATTERN_PROPOSALS_PENDING_MAX + 1 });
    },

    /** The plan's decided proposals, newest first, one past the page. */
    decided(db: PrismaTx, workspaceId: string, planId: string) {
        return db.patternProposal.findMany({
            where: { workspaceId, planId, status: { not: 'PENDING' } },
            select: SELECT,
            orderBy: [{ decidedAt: 'desc' }, { id: 'desc' }],
            take: PATTERN_PROPOSALS_DECIDED_SHOWN + 1,
        });
    },

    /** The decided proposals of the plan whose fingerprints are among `fingerprints` (a fingerprint names its kind and target). */
    decidedWith(db: PrismaTx, workspaceId: string, planId: string, fingerprints: readonly string[]) {
        if (fingerprints.length === 0) return Promise.resolve([]);
        return db.patternProposal.findMany({
            where: { workspaceId, planId, status: { not: 'PENDING' }, fingerprint: { in: [...fingerprints] } },
            select: { kind: true, targetKey: true, fingerprint: true, status: true },
            take: fingerprints.length * 8,
        });
    },

    find(db: PrismaTx, workspaceId: string, bookId: string, planId: string, id: string) {
        return db.patternProposal.findFirst({ where: { workspaceId, bookId, planId, id }, select: SELECT });
    },

    /** The proposal's row FOR UPDATE: a decision waits here for another, or finds it decided. */
    async lockRow(db: PrismaTx, workspaceId: string, id: string): Promise<void> {
        await db.$queryRaw`SELECT "id" FROM "PatternProposal" WHERE "workspaceId" = ${workspaceId} AND "id" = ${id} FOR UPDATE`;
    },

    insertMany(db: PrismaTx, workspaceId: string, bookId: string, planId: string, rows: readonly ProposalInsert[]) {
        if (rows.length === 0) return Promise.resolve({ count: 0 });
        return db.patternProposal.createMany({ data: rows.map((r) => ({ workspaceId, bookId, planId, ...r })) });
    },

    /** Pending proposals the plan no longer makes (their target changed or was met): never a decided one. */
    removePending(db: PrismaTx, workspaceId: string, planId: string, ids: readonly string[]) {
        if (ids.length === 0) return Promise.resolve({ count: 0 });
        return db.patternProposal.deleteMany({ where: { workspaceId, planId, status: 'PENDING', id: { in: [...ids] } } });
    },

    /** Decide it, once, from PENDING (0 when another decision came first). */
    async decide(db: PrismaTx, workspaceId: string, id: string, data: { status: 'ACCEPTED' | 'REJECTED'; decidedById: string | null; createdEntityId: string | null }): Promise<number> {
        const r = await db.patternProposal.updateMany({ where: { workspaceId, id, status: 'PENDING' }, data: { ...data, decidedAt: new Date() } });
        return r.count;
    },
};
