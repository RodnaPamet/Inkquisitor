/**
 * A game's assets and their versions (Phase 14.1). Every query filters by workspace and by book (the RLS policies hold both
 * again); every list is bounded. A version's manifest is encrypted by the extension, and its writers make it fit to store
 * first (`assetManifestForStorage`, `encrypted-field-sanitiser-coverage`); a list never reads it.
 *
 * A state is changed only from the state it may be changed from, in the statement itself: each such method answers whether
 * it did. LOCK ORDER: the asset's own lock after every lock of the bible, and before the audit trail's.
 */
import type { Prisma } from '@prisma/client';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import type { AssetDecision, AssetState, VersionState } from '@/lib/game/asset/states';
import type { AssetOrigin, AssetType, TargetProfile } from '@/lib/game/asset/vocabulary';

type Db = PrismaTx;

const ASSET_SELECT = { id: true, bookId: true, elementId: true, key: true, assetType: true, budgetClass: true, targetProfiles: true, state: true, version: true, createdAt: true, updatedAt: true } as const;
export type GameAssetRow = Prisma.GameAssetGetPayload<{ select: typeof ASSET_SELECT }>;

export const GameAssetRepository = {
    /** Everything that numbers, approves or changes one asset waits here. */
    async lock(db: Db, assetId: string): Promise<void> {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'game-asset:' + assetId}))`;
    },
    /** The database's clock: a decision's time is one of its. */
    async now(db: Db): Promise<Date> {
        const [{ now }] = await db.$queryRaw<Array<{ now: Date }>>`SELECT now() AS "now"`;
        return now;
    },
    async find(db: Db, workspaceId: string, bookId: string, id: string): Promise<GameAssetRow | null> {
        return db.gameAsset.findFirst({ where: { workspaceId, bookId, id }, select: ASSET_SELECT });
    },
    /** Oldest first, so the list does not move under the reader; `take` rows. */
    async list(db: Db, workspaceId: string, bookId: string, take: number): Promise<GameAssetRow[]> {
        return db.gameAsset.findMany({ where: { workspaceId, bookId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take, select: ASSET_SELECT });
    },
    /** Which of these keys the game holds already. */
    async takenKeys(db: Db, workspaceId: string, bookId: string, keys: readonly string[]): Promise<Set<string>> {
        const rows = await db.gameAsset.findMany({ where: { workspaceId, bookId, key: { in: [...keys] } }, take: keys.length, select: { key: true } });
        return new Set(rows.map((r) => r.key));
    },
    async create(db: Db, workspaceId: string, data: { bookId: string; elementId: string; key: string; assetType: AssetType; budgetClass: string | null; targetProfiles: readonly TargetProfile[] }): Promise<GameAssetRow> {
        return db.gameAsset.create({ data: { workspaceId, bookId: data.bookId, elementId: data.elementId, key: data.key, assetType: data.assetType, budgetClass: data.budgetClass, targetProfiles: [...data.targetProfiles] }, select: ASSET_SELECT });
    },
    /** False when it is no longer at `baseVersion`. */
    async update(db: Db, workspaceId: string, id: string, baseVersion: number, data: { state: AssetState; budgetClass: string | null; targetProfiles: readonly TargetProfile[] }): Promise<boolean> {
        const { count } = await db.gameAsset.updateMany({ where: { workspaceId, id, version: baseVersion }, data: { state: data.state, budgetClass: data.budgetClass, targetProfiles: [...data.targetProfiles], version: baseVersion + 1 } });
        return count === 1;
    },
};

const VERSION_SELECT = { id: true, bookId: true, assetId: true, number: true, parentId: true, recipeSha256: true, origin: true, licenceCode: true, aiCallId: true, state: true, checkSetVersion: true, decidedById: true, decidedAt: true, decidedSha256: true, createdAt: true, updatedAt: true } as const;
const VERSION_WITH_MANIFEST = { ...VERSION_SELECT, manifest: true } as const;
export type GameAssetVersionMeta = Prisma.GameAssetVersionGetPayload<{ select: typeof VERSION_SELECT }>;
export type GameAssetVersionRow = Prisma.GameAssetVersionGetPayload<{ select: typeof VERSION_WITH_MANIFEST }>;

export const GameAssetVersionRepository = {
    /** An asset's versions, newest first, without their manifests; `take` rows. */
    async list(db: Db, workspaceId: string, assetId: string, take: number): Promise<GameAssetVersionMeta[]> {
        return db.gameAssetVersion.findMany({ where: { workspaceId, assetId }, orderBy: { number: 'desc' }, take, select: VERSION_SELECT });
    },
    /** How many versions of each asset are in each state. */
    async countStates(db: Db, workspaceId: string, assetIds: readonly string[], states: number): Promise<Array<{ assetId: string; state: string; count: number }>> {
        if (assetIds.length === 0) return [];
        const rows = await db.gameAssetVersion.groupBy({ by: ['assetId', 'state'], where: { workspaceId, assetId: { in: [...assetIds] } }, _count: { _all: true }, orderBy: [{ assetId: 'asc' }, { state: 'asc' }], take: assetIds.length * states });
        return rows.map((r) => ({ assetId: r.assetId, state: r.state, count: r._count._all }));
    },
    async lastNumber(db: Db, workspaceId: string, assetId: string): Promise<number> {
        const row = await db.gameAssetVersion.findFirst({ where: { workspaceId, assetId }, orderBy: { number: 'desc' }, select: { number: true } });
        return row?.number ?? 0;
    },
    async find(db: Db, workspaceId: string, bookId: string, id: string): Promise<GameAssetVersionRow | null> {
        return db.gameAssetVersion.findFirst({ where: { workspaceId, bookId, id }, select: VERSION_WITH_MANIFEST });
    },
    async findByNumber(db: Db, workspaceId: string, bookId: string, assetId: string, number: number): Promise<GameAssetVersionRow | null> {
        return db.gameAssetVersion.findFirst({ where: { workspaceId, bookId, assetId, number }, select: VERSION_WITH_MANIFEST });
    },
    async findApproved(db: Db, workspaceId: string, assetId: string): Promise<GameAssetVersionRow | null> {
        return db.gameAssetVersion.findFirst({ where: { workspaceId, assetId, state: 'APPROVED' }, select: VERSION_WITH_MANIFEST });
    },
    /** The states of a version, its parent, that one's parent…, at most `take` of them. */
    async lineage(db: Db, workspaceId: string, assetId: string, from: string, take: number): Promise<VersionState[]> {
        const states: VersionState[] = [];
        for (let id: string | null = from; id !== null && states.length < take; ) {
            const row: { state: string; parentId: string | null } | null = await db.gameAssetVersion.findFirst({ where: { workspaceId, assetId, id }, select: { state: true, parentId: true } });
            if (!row) break;
            states.push(row.state as VersionState);
            id = row.parentId;
        }
        return states;
    },
    async create(
        db: Db,
        workspaceId: string,
        data: { bookId: string; assetId: string; number: number; parentId: string | null; manifest: string; recipeSha256: string | null; origin: AssetOrigin; licenceCode: string | null },
    ): Promise<GameAssetVersionRow> {
        return db.gameAssetVersion.create({
            data: { workspaceId, bookId: data.bookId, assetId: data.assetId, number: data.number, parentId: data.parentId, manifest: data.manifest, recipeSha256: data.recipeSha256, origin: data.origin, licenceCode: data.licenceCode },
            select: VERSION_WITH_MANIFEST,
        });
    },

    // ─── The checks' moves (code alone) ────────────────────────────

    /** REGISTERED → CHECKING. `at` is this worker's claim: what it writes later names it. */
    async claimCheck(db: Db, workspaceId: string, id: string, at: Date): Promise<boolean> {
        const { count } = await db.gameAssetVersion.updateMany({ where: { workspaceId, id, state: 'REGISTERED' }, data: { state: 'CHECKING', updatedAt: at } });
        return count === 1;
    },
    /** CHECKING → CHECKED or CHECK_FAILED, with what was found; only while the version is still this worker's. */
    async settleCheck(db: Db, workspaceId: string, id: string, claim: Date, data: { state: Extract<VersionState, 'CHECKED' | 'CHECK_FAILED'>; checkSetVersion: number; manifest: string }): Promise<boolean> {
        const { count } = await db.gameAssetVersion.updateMany({ where: { workspaceId, id, state: 'CHECKING', updatedAt: claim }, data: { state: data.state, checkSetVersion: data.checkSetVersion, manifest: data.manifest } });
        return count === 1;
    },
    /** CHECKING → REGISTERED for every version whose worker has said nothing since `silentSince`: it is checked again from the start. */
    async releaseLostChecks(db: Db, workspaceId: string, silentSince: Date): Promise<number> {
        const { count } = await db.gameAssetVersion.updateMany({ where: { workspaceId, state: 'CHECKING', updatedAt: { lt: silentSince } }, data: { state: 'REGISTERED' } });
        return count;
    },

    // ─── A person's decision ───────────────────────────────────────

    /** APPROVED → SUPERSEDED, for whichever version of the asset is approved. Answers its id. */
    async supersedeApproved(db: Db, workspaceId: string, assetId: string): Promise<string | null> {
        const former = await db.gameAssetVersion.findFirst({ where: { workspaceId, assetId, state: 'APPROVED' }, select: { id: true } });
        if (!former) return null;
        await db.gameAssetVersion.updateMany({ where: { workspaceId, id: former.id, state: 'APPROVED' }, data: { state: 'SUPERSEDED' } });
        return former.id;
    },
    /** CHECKED → the decision, with who, when, and the hash they were shown. */
    async decide(db: Db, workspaceId: string, id: string, data: { state: AssetDecision; manifest: string; decidedById: string; decidedAt: Date; decidedSha256: string }): Promise<boolean> {
        const { count } = await db.gameAssetVersion.updateMany({ where: { workspaceId, id, state: 'CHECKED' }, data: { state: data.state, manifest: data.manifest, decidedById: data.decidedById, decidedAt: data.decidedAt, decidedSha256: data.decidedSha256 } });
        return count === 1;
    },
};
