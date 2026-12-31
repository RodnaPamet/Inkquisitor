/**
 * The owner's verdicts on a catalogue reading (Phase 8.2; D54, D111): the ONE write seam of `PatternCatalogueReview`.
 * A row is a work, an occurrence's content hash and key, and a verdict; a correction adds its code, its bindings and the
 * owner's rewritten gloss, which the usecase has sanitised and judged (`plainLine`, `judgeGlossOutsideACall`) and the
 * extension encrypts.
 */
import { Prisma } from '@prisma/client';
import type { CatalogueReviewWork, CatalogueVerdict } from '@/lib/patterns/catalogue/review';

type Db = Prisma.TransactionClient;

export interface CatalogueVerdictRow {
    readonly contentHash: string;
    readonly occurrenceKey: string;
    readonly verdict: CatalogueVerdict;
    readonly correctedMove: string | null;
    readonly correctedArgs: Readonly<Record<string, string>> | null;
    readonly correctedGloss: string | null;
}

const SELECT = { contentHash: true, occurrenceKey: true, verdict: true, correctedMove: true, correctedArgs: true, correctedGloss: true } as const;

function argsOf(value: Prisma.JsonValue | null): Readonly<Record<string, string>> | null {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(value)) if (typeof v === 'string') out[k] = v;
    return out;
}

export const PatternCatalogueReviewRepository = {
    /** The workspace's verdicts on one work (at most `take`: the reading's own bound on its occurrences). */
    async list(db: Db, workspaceId: string, work: CatalogueReviewWork, take: number): Promise<CatalogueVerdictRow[]> {
        const rows = await db.patternCatalogueReview.findMany({ where: { workspaceId, work }, select: SELECT, orderBy: [{ contentHash: 'asc' }], take });
        return rows.map((r) => ({ ...r, verdict: r.verdict as CatalogueVerdict, correctedArgs: argsOf(r.correctedArgs) }));
    },
    async set(
        db: Db,
        workspaceId: string,
        work: CatalogueReviewWork,
        v: { contentHash: string; occurrenceKey: string; verdict: CatalogueVerdict; correctedMove: string | null; correctedArgs: Readonly<Record<string, string>> | null; correctedGloss: string | null },
    ): Promise<void> {
        const data = {
            occurrenceKey: v.occurrenceKey,
            verdict: v.verdict,
            correctedMove: v.correctedMove,
            correctedArgs: v.correctedArgs === null ? Prisma.DbNull : (v.correctedArgs as Prisma.InputJsonValue),
            correctedGloss: v.correctedGloss,
        };
        await db.patternCatalogueReview.upsert({
            where: { workspaceId_work_contentHash: { workspaceId, work, contentHash: v.contentHash } },
            create: { workspaceId, work, contentHash: v.contentHash, ...data },
            update: data,
        });
    },
    async clear(db: Db, workspaceId: string, work: CatalogueReviewWork, contentHash: string): Promise<boolean> {
        return (await db.patternCatalogueReview.deleteMany({ where: { workspaceId, work, contentHash } })).count > 0;
    },
};
