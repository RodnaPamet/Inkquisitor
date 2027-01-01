/**
 * A game's assets and their versions (Phase 14.1). Every query filters by workspace and by book (the RLS policies hold both
 * again); every list is bounded. A version's manifest is encrypted by the extension, and its writers make it fit to store
 * first (`assetManifestForStorage`, `encrypted-field-sanitiser-coverage`); a list never reads it.
 *
 * A state is changed only from the state it may be changed from, in the statement itself: each such method answers whether
 * it did. LOCK ORDER: the asset's own lock after every lock of the bible, and before the audit trail's.
 */
import type { Prisma, PrismaClient } from '@prisma/client';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import type { AskReason, AskState } from '@/lib/game/asset/ask';
import type { AssetDecision, AssetState, Made, VersionState } from '@/lib/game/asset/states';
import type { AssetOrigin, AssetType, TargetProfile } from '@/lib/game/asset/vocabulary';

type Db = PrismaTx;

const ASSET_SELECT = { id: true, bookId: true, elementId: true, key: true, assetType: true, budgetClass: true, targetProfiles: true, solid: true, state: true, version: true, createdAt: true, updatedAt: true } as const;
export type GameAssetRow = Prisma.GameAssetGetPayload<{ select: typeof ASSET_SELECT }>;
const ASK_SELECT = { id: true, bookId: true, key: true, ask: true, askState: true, askReason: true, askFile: true, askedById: true } as const;
export type GameAssetAskRow = Prisma.GameAssetGetPayload<{ select: typeof ASK_SELECT }>;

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
    async update(db: Db, workspaceId: string, id: string, baseVersion: number, data: { state: AssetState; budgetClass: string | null; targetProfiles: readonly TargetProfile[]; solid: boolean }): Promise<boolean> {
        const { count } = await db.gameAsset.updateMany({ where: { workspaceId, id, version: baseVersion }, data: { state: data.state, budgetClass: data.budgetClass, targetProfiles: [...data.targetProfiles], solid: data.solid, version: baseVersion + 1 } });
        return count === 1;
    },

    // ─── Files the author asked to add ─────────────────────────────

    async findAsk(db: Db, workspaceId: string, id: string): Promise<GameAssetAskRow | null> {
        return db.gameAsset.findFirst({ where: { workspaceId, id, askState: { not: null } }, select: ASK_SELECT });
    },
    /** In the place of whatever was asked before, unless the host is reading that. */
    async askFor(db: Db, workspaceId: string, id: string, data: { ask: string; askedById: string; askedAt: Date }): Promise<boolean> {
        const { count } = await db.gameAsset.updateMany({ where: { workspaceId, id, OR: [{ askState: null }, { askState: { not: 'READING' } }] }, data: { askState: 'WAITING', ask: data.ask, askedById: data.askedById, askedAt: data.askedAt, askReason: null, askFile: null } });
        return count === 1;
    },
    /** WAITING → READING. */
    async claimAsk(db: Db, workspaceId: string, id: string): Promise<boolean> {
        const { count } = await db.gameAsset.updateMany({ where: { workspaceId, id, askState: 'WAITING' }, data: { askState: 'READING' } });
        return count === 1;
    },
    /** The files are a version now. */
    async clearAsk(db: Db, workspaceId: string, id: string): Promise<void> {
        await db.gameAsset.updateMany({ where: { workspaceId, id, askState: 'READING' }, data: { askState: null, ask: null, askedById: null, askedAt: null } });
    },
    async refuseAsk(db: Db, workspaceId: string, id: string, from: AskState, data: { reason: AskReason; file: number | null }): Promise<boolean> {
        const { count } = await db.gameAsset.updateMany({ where: { workspaceId, id, askState: from }, data: { askState: 'REFUSED', askReason: data.reason, askFile: data.file } });
        return count === 1;
    },
    /** What a host that died was reading, in this workspace. */
    async refuseLostAsks(db: Db, workspaceId: string): Promise<number> {
        const { count } = await db.gameAsset.updateMany({ where: { workspaceId, askState: 'READING' }, data: { askState: 'REFUSED', askReason: 'HOST_STOPPED', askFile: null } });
        return count;
    },
    /** Workspaces in which a host was reading or checking an asset's files, for the tool host as it starts (outside row-level security: ids only). */
    async workspacesWithHeldAssets(db: PrismaClient, take: number): Promise<string[]> {
        const asks = await db.gameAsset.groupBy({ by: ['workspaceId'], where: { askState: 'READING' }, orderBy: { workspaceId: 'asc' }, take });
        const checks = await db.gameAssetVersion.groupBy({ by: ['workspaceId'], where: { state: 'CHECKING' }, orderBy: { workspaceId: 'asc' }, take });
        return [...new Set([...asks, ...checks].map((r) => r.workspaceId))];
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
    /**
     * A game's versions with their manifests, in the order of their ids, after `after`; `take` of them. For what has to read
     * every file of a game: which bytes are here already, and the credits (14.6). `state` narrows it to one.
     */
    async pageOfBook(db: Db, workspaceId: string, bookId: string, after: string | null, take: number, state?: VersionState): Promise<GameAssetVersionRow[]> {
        return db.gameAssetVersion.findMany({ where: { workspaceId, bookId, ...(after === null ? {} : { id: { gt: after } }), ...(state ? { state } : {}) }, orderBy: { id: 'asc' }, take, select: VERSION_WITH_MANIFEST });
    },
    /**
     * A game's versions that are NOT approved now but that a receipt says went into a project and were not taken back
     * there, in the order of their ids, after `after`; `take` of them. For the credits (owner, 2026-12-31).
     */
    async pageInProjectsOnly(db: Db, workspaceId: string, bookId: string, after: string | null, take: number): Promise<GameAssetVersionRow[]> {
        return db.gameAssetVersion.findMany({
            where: { workspaceId, bookId, state: { not: 'APPROVED' }, receipts: { some: { rolledBackAt: null } }, ...(after === null ? {} : { id: { gt: after } }) },
            orderBy: { id: 'asc' },
            take,
            select: VERSION_WITH_MANIFEST,
        });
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
    /** The asset's newest versions by their states and their parents', newest first; `take` of them. */
    async newestMade(db: Db, workspaceId: string, assetId: string, take: number): Promise<Made[]> {
        const rows = await db.gameAssetVersion.findMany({ where: { workspaceId, assetId }, orderBy: { number: 'desc' }, take, select: { state: true, parent: { select: { state: true } } } });
        return rows.map((r) => ({ state: r.state as VersionState, parent: (r.parent?.state ?? null) as VersionState | null }));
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
    /** CHECKING → REGISTERED, by the worker that has it. */
    async giveBackCheck(db: Db, workspaceId: string, id: string, claim: Date): Promise<boolean> {
        const { count } = await db.gameAssetVersion.updateMany({ where: { workspaceId, id, state: 'CHECKING', updatedAt: claim }, data: { state: 'REGISTERED' } });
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
