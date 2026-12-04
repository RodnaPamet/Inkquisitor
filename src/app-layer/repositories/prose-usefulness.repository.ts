/**
 * The owner's overrules of the prose-check usefulness rubric (Phase 5.H-b, roadmap 5.H item 3): the ONE write seam of
 * `ProseUsefulnessReview`. A row is a corpus finding's key and a label — public-domain coordinates, never text.
 */
import type { Prisma } from '@prisma/client';

type Db = Prisma.TransactionClient;

export const ProseUsefulnessRepository = {
    /** The workspace's overrules (at most `take`: the sample's size bounds them). */
    async list(db: Db, workspaceId: string, take: number) {
        return db.proseUsefulnessReview.findMany({ where: { workspaceId }, select: { sampleKey: true, label: true }, orderBy: [{ sampleKey: 'asc' }], take });
    },
    async set(db: Db, workspaceId: string, sampleKey: string, label: 'USEFUL' | 'NOT_USEFUL') {
        await db.proseUsefulnessReview.upsert({
            where: { workspaceId_sampleKey: { workspaceId, sampleKey } },
            create: { workspaceId, sampleKey, label },
            update: { label },
        });
    },
    async clear(db: Db, workspaceId: string, sampleKey: string): Promise<boolean> {
        return (await db.proseUsefulnessReview.deleteMany({ where: { workspaceId, sampleKey } })).count > 0;
    },
};
