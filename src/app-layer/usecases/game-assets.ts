/**
 * A GAME'S ASSETS (Phase 14.1, D77, D85, D87): the plan of each, its versions, and the author's decision on one.
 *
 *   createGameAsset        an asset for one ASSET entry of the bible, with its key and what it is for
 *   updateGameAsset        its budget, its engines, whether it is solid, and its state, over the version it was read at
 *   listGameAssets, getGameAsset, getGameAssetVersion   what stands, with every verdict worked out as it is read
 *   registerAssetVersion   a new set of files, by their hashes; never a change to an old one
 *   claimAssetCheckInTx, settleAssetCheckInTx, releaseLostAssetChecksInTx   the checks' steps, for the job that makes them
 *   decideAssetVersion     APPROVED, RETAKE or REJECTED: a person, for the hash they were shown
 *
 * READING is `bible.view`; everything else is `game.run`, which only full members who edit hold: an approval lets a file
 * into an engine. While the tools are not offered here, all of it is the 404 of a page that does not exist.
 *
 * WHAT IS DECIDED IS DECIDED BY CODE HERE AND BY THE DATABASE: `decisionRefusal` says why not, in words a page can show, and
 * the triggers of the migration hold the same moves whoever writes. No tool, no job and no model calls `decideAssetVersion`.
 *
 * LOCK ORDER: the writability seam, the asset's own lock, then its rows, then the trail. The trail holds ids, codes, hashes
 * of files and counts: never a key, a maker's name or an address.
 */
import type { AuditEventPayload } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { BibleVersionRepository } from '@/app-layer/repositories/bible.repository';
import { GameAssetRepository, GameAssetVersionRepository, type GameAssetAskRow, type GameAssetRow, type GameAssetVersionMeta, type GameAssetVersionRow } from '@/app-layer/repositories/game-asset.repository';
import { AssetDecisionInput, AssetVersionInput, GameAssetChange, GameAssetInput } from '@/app-layer/schemas/assets';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { runInWorkspaceContext, type PrismaTx } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import type { AskReason, AskState, AssetAsk } from '@/lib/game/asset/ask';
import { BRIEF_FIELDS, briefSha256, recipeSha256, versionSha256, type AssetBrief } from '@/lib/game/asset/hash';
import { LICENCES, type LicenceStanding, type LicenceTable } from '@/lib/game/asset/licences';
import { assetKeyCandidates } from '@/lib/game/asset/names';
import { ASSET_FORMAT, ASSET_FORMAT_VERSION, NO_CONTENT, type AssetContent, type AssetManifest, type CheckResult } from '@/lib/game/asset/schema';
import { checkOutcome, decisionRefusal, engineVerdicts, isOutOfDate, REPAIRS_IN_A_ROW_MAX, repairsSpent, VERSION_STATES, type AssetPlan, type AssetRefusal, type AssetState, type EngineVerdict, type VersionState } from '@/lib/game/asset/states';
import { assetManifestForStorage, cleanAuthor, storedAsk, storedManifest } from '@/lib/game/asset/storage';
import { ASSET_TYPES, ASSETS_PER_GAME_LISTED_MAX, VERSIONS_PER_ASSET_LISTED_MAX, type AssetOrigin, type AssetType, type TargetProfile } from '@/lib/game/asset/vocabulary';
import { OUR_FRAME, OUR_METRES_PER_UNIT } from '@/lib/game/transform';
import { assertToolsOffered, writeTrail } from './agent-run-common';
import { isUniqueViolation, readFieldValues, requireElement, requireGame } from './bible-common';
import { requireWritableGame } from './book-writability';

const REFUSAL_WORDS: Readonly<Record<AssetRefusal, string>> = {
    ASSET_NOT_CHECKED: 'This version is not waiting for a decision.',
    ASSET_CHANGED: 'This is not the version that was shown.',
    LICENCE_UNKNOWN: 'Nothing is known here about the licence of this version.',
    LICENCE_NOT_ALLOWED: 'The licence of this version does not allow it.',
    SHARE_ALIKE_NOT_SEEN: 'Its licence asks something of a changed copy, and nobody said yes to that.',
    NOT_ENGINE_READY: 'An engine this asset is for cannot take this version.',
    ASSET_RETIRED: 'This asset was put away.',
    ASSET_LOCKED: 'This asset is settled. Open it again to change it.',
    REPAIRS_SPENT: 'Too many repairs in a row have failed.',
};
export const refusal = (reason: AssetRefusal, details: Record<string, unknown> = {}): ConflictError => new ConflictError(REFUSAL_WORDS[reason], { ...details, reason });

// ─── What a reader is handed ───────────────────────────────────────

export interface AssetView {
    readonly id: string;
    /** Null once the bible entry was deleted. */
    readonly elementId: string | null;
    readonly key: string;
    readonly assetType: AssetType;
    readonly budgetClass: string | null;
    readonly targetProfiles: readonly TargetProfile[];
    /** The author said it is one solid thing. */
    readonly solid: boolean;
    readonly state: AssetState;
    readonly version: number;
}
export interface AssetListItem extends AssetView {
    /** How many of its versions are in each state; a state with none is left out. */
    readonly versions: Readonly<Partial<Record<VersionState, number>>>;
}
export interface VersionMetaView {
    readonly id: string;
    readonly number: number;
    readonly origin: AssetOrigin;
    readonly licence: LicenceStanding;
    readonly state: VersionState;
    readonly checkSetVersion: number | null;
    readonly decidedAt: string | null;
    readonly createdAt: string;
}
export interface VersionView extends VersionMetaView {
    /** What a decision names. */
    readonly sha256: string | null;
    /** Null when this version of the application cannot read it. */
    readonly manifest: AssetManifest | null;
    /** One for each engine the asset is for; none when none was picked. */
    readonly engines: readonly EngineVerdict[];
    /** The bible entry was saved since; null when the entry is gone, or the file cannot be read. */
    readonly outOfDate: boolean | null;
}
/** What the author asked to add, while it is not a version. */
export interface AskView {
    readonly state: AskState;
    readonly reason: AskReason | null;
    /** Which of the files is to blame, from 0. */
    readonly file: number | null;
    /** As they were typed, for whoever may add files; null for everybody else, and for one that cannot be read. */
    readonly asked: AssetAsk | null;
}
export interface AssetDetail {
    readonly asset: AssetView;
    readonly ask: AskView | null;
    /** Newest first. */
    readonly versions: readonly VersionMetaView[];
    readonly truncated: boolean;
    readonly newest: VersionView | null;
    readonly approved: VersionView | null;
}

const assetView = (a: GameAssetRow): AssetView => ({
    id: a.id,
    elementId: a.elementId,
    key: a.key,
    assetType: a.assetType as AssetType,
    budgetClass: a.budgetClass,
    targetProfiles: a.targetProfiles as TargetProfile[],
    solid: a.solid,
    state: a.state as AssetState,
    version: a.version,
});
const planOf = (a: GameAssetRow): AssetPlan => ({ targetProfiles: a.targetProfiles as TargetProfile[], budgetClass: a.budgetClass, solid: a.solid });
const metaView = (v: GameAssetVersionMeta, licences: LicenceTable): VersionMetaView => ({
    id: v.id,
    number: v.number,
    origin: v.origin as AssetOrigin,
    licence: licences.standing(v.licenceCode),
    state: v.state as VersionState,
    checkSetVersion: v.checkSetVersion,
    decidedAt: v.decidedAt?.toISOString() ?? null,
    createdAt: v.createdAt.toISOString(),
});
function versionView(v: GameAssetVersionRow, asset: GameAssetRow, newestEntryVersion: string | null, licences: LicenceTable): VersionView {
    const manifest = storedManifest(v.manifest);
    return {
        ...metaView(v, licences),
        sha256: manifest && versionSha256(manifest),
        manifest,
        engines: manifest ? engineVerdicts(planOf(asset), manifest) : [],
        outOfDate: manifest && isOutOfDate(manifest, newestEntryVersion),
    };
}
const askView = (a: GameAssetAskRow, mayAsk: boolean): AskView => ({ state: a.askState as AskState, reason: a.askReason as AskReason | null, file: a.askFile, asked: mayAsk && a.ask ? storedAsk(a.ask) : null });
const entryVersionNow = async (db: PrismaTx, workspaceId: string, asset: GameAssetRow): Promise<string | null> => (asset.elementId ? BibleVersionRepository.latestId(db, workspaceId, asset.elementId) : null);

export async function requireAsset(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, assetId: string): Promise<GameAssetRow> {
    const asset = await GameAssetRepository.find(db, ctx.workspaceId, bookId, assetId);
    if (!asset) throw new NotFoundError('Asset not found.');
    return asset;
}

/** What a test may plant a row in. In service it is the committed file. */
export interface AssetDeps {
    readonly licences?: LicenceTable;
}

// ─── Reading ───────────────────────────────────────────────────────

export async function listGameAssets(ctx: WorkspaceRequestContext, bookId: string): Promise<{ assets: AssetListItem[]; truncated: boolean }> {
    assertToolsOffered();
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        const rows = await GameAssetRepository.list(db, ctx.workspaceId, bookId, ASSETS_PER_GAME_LISTED_MAX + 1);
        const shown = rows.slice(0, ASSETS_PER_GAME_LISTED_MAX);
        const counts = await GameAssetVersionRepository.countStates(db, ctx.workspaceId, shown.map((a) => a.id), VERSION_STATES.length);
        const of = new Map<string, Partial<Record<VersionState, number>>>();
        for (const c of counts) of.set(c.assetId, { ...of.get(c.assetId), [c.state]: c.count });
        return { assets: shown.map((a) => ({ ...assetView(a), versions: of.get(a.id) ?? {} })), truncated: rows.length > shown.length };
    });
}

export async function getGameAsset(ctx: WorkspaceRequestContext, bookId: string, assetId: string, { licences = LICENCES }: AssetDeps = {}): Promise<AssetDetail> {
    assertToolsOffered();
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        const asset = await requireAsset(db, ctx, bookId, assetId);
        const rows = await GameAssetVersionRepository.list(db, ctx.workspaceId, assetId, VERSIONS_PER_ASSET_LISTED_MAX + 1);
        const shown = rows.slice(0, VERSIONS_PER_ASSET_LISTED_MAX);
        const entryVersion = await entryVersionNow(db, ctx.workspaceId, asset);
        const newest = shown[0] ? await GameAssetVersionRepository.find(db, ctx.workspaceId, bookId, shown[0].id) : null;
        const approved = newest?.state === 'APPROVED' ? newest : await GameAssetVersionRepository.findApproved(db, ctx.workspaceId, assetId);
        const view = (v: GameAssetVersionRow | null): VersionView | null => v && versionView(v, asset, entryVersion, licences);
        const ask = await GameAssetRepository.findAsk(db, ctx.workspaceId, assetId);
        return { asset: assetView(asset), ask: ask && askView(ask, ctx.permissions.game.run), versions: shown.map((v) => metaView(v, licences)), truncated: rows.length > shown.length, newest: view(newest), approved: view(approved) };
    });
}

export async function getGameAssetVersion(ctx: WorkspaceRequestContext, bookId: string, assetId: string, versionId: string, { licences = LICENCES }: AssetDeps = {}): Promise<VersionView> {
    assertToolsOffered();
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireGame(db, ctx, bookId);
        const asset = await requireAsset(db, ctx, bookId, assetId);
        const version = await requireVersion(db, ctx, asset, versionId);
        return versionView(version, asset, await entryVersionNow(db, ctx.workspaceId, asset), licences);
    });
}

async function requireVersion(db: PrismaTx, ctx: WorkspaceRequestContext, asset: GameAssetRow, versionId: string): Promise<GameAssetVersionRow> {
    const version = await GameAssetVersionRepository.find(db, ctx.workspaceId, asset.bookId, versionId);
    if (!version || version.assetId !== asset.id) throw new NotFoundError('Version not found.');
    return version;
}

// ─── The plan ──────────────────────────────────────────────────────

/** How many keys are tried for a name before the author has to say one. */
const KEYS_TRIED = 50;

/** What an entry asks for in figures and choices. Its type is one of ours by the template. */
async function briefOf(db: PrismaTx, workspaceId: string, elementId: string | null): Promise<AssetBrief> {
    const values = elementId ? await readFieldValues(db, { workspaceId }, elementId) : new Map<string, unknown>();
    const plain = (key: string): string | number | null => {
        const value = values.get(key);
        return typeof value === 'string' || typeof value === 'number' ? value : null;
    };
    return Object.fromEntries(BRIEF_FIELDS.map((key) => [key, plain(key)])) as Record<(typeof BRIEF_FIELDS)[number], string | number | null>;
}

export async function createGameAsset(ctx: WorkspaceRequestContext, bookId: string, input: unknown): Promise<AssetView> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const said = GameAssetInput.parse(input);
    try {
        return await runInWorkspaceContext(ctx, async (db) => {
            await requireWritableGame(db, ctx, bookId);
            const entry = await requireElement(db, ctx, bookId, said.elementId);
            if (entry.kind !== 'ASSET') throw new NotFoundError('Element not found.');
            const { asset_type } = await briefOf(db, ctx.workspaceId, entry.id);
            const assetType = ASSET_TYPES.find((t) => t === asset_type);
            if (!assetType) throw new ValidationError('The entry does not say what type of asset it is.', { reason: 'ASSET_TYPE_MISSING' });
            const keys = said.key ? [said.key] : assetKeyCandidates(entry.slug, KEYS_TRIED);
            const taken = await GameAssetRepository.takenKeys(db, ctx.workspaceId, bookId, keys);
            const key = keys.find((k) => !taken.has(k));
            if (!key) throw new ConflictError('Another asset of this game has that key.', { reason: 'KEY_TAKEN' });
            const asset = await GameAssetRepository.create(db, ctx.workspaceId, { bookId, elementId: entry.id, key, assetType, budgetClass: said.budgetClass ?? null, targetProfiles: said.targetProfiles ?? [] });
            await writeTrail(db, ctx, [{ action: 'GAME_ASSET_CREATED', entityType: 'GameAsset', entityId: asset.id, details: { bookId, assetType, targetProfiles: [...asset.targetProfiles] } }]);
            return assetView(asset);
        });
    } catch (err) {
        // Two at once on one key: the index holds it.
        if (isUniqueViolation(err)) throw new ConflictError('Another asset of this game has that key.', { reason: 'KEY_TAKEN' });
        throw err;
    }
}

/**
 * Its budget, its engines, whether it is one solid thing, its state. A LOCKED asset changes only once it was opened again, which one request may do with
 * the change. One whose entry was deleted stays put away. The engines and the budget may change under a checked or approved
 * version: what it is ready for is worked out on every read, never carried over, and a file the new limits have not judged is
 * "not checked" until it is registered again.
 */
export async function updateGameAsset(ctx: WorkspaceRequestContext, bookId: string, assetId: string, input: unknown): Promise<AssetView> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const said = GameAssetChange.parse(input);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableGame(db, ctx, bookId);
        await GameAssetRepository.lock(db, assetId);
        const asset = await requireAsset(db, ctx, bookId, assetId);
        if (asset.version !== said.baseVersion) throw new ConflictError('This asset was changed by someone else since.', { reason: 'VERSION_CONFLICT', currentVersion: asset.version, baseVersion: said.baseVersion });
        const next = { state: said.state ?? (asset.state as AssetState), budgetClass: said.budgetClass === undefined ? asset.budgetClass : said.budgetClass, targetProfiles: said.targetProfiles ?? (asset.targetProfiles as TargetProfile[]), solid: said.solid ?? asset.solid };
        const planChanged = next.budgetClass !== asset.budgetClass || next.solid !== asset.solid || next.targetProfiles.join() !== asset.targetProfiles.join();
        if (!planChanged && next.state === asset.state) return assetView(asset);
        if (asset.state === 'RETIRED' && (asset.elementId === null || next.state === 'RETIRED')) throw refusal('ASSET_RETIRED');
        if (asset.state === 'LOCKED' && planChanged && next.state !== 'DRAFT') throw refusal('ASSET_LOCKED');
        // The entry's deletion does not wait for the asset's lock, and it moves the version: then there is nothing left to change.
        if (!(await GameAssetRepository.update(db, ctx.workspaceId, assetId, asset.version, next))) throw refusal('ASSET_RETIRED');
        await writeTrail(db, ctx, [{ action: 'GAME_ASSET_CHANGED', entityType: 'GameAsset', entityId: assetId, details: { bookId, state: next.state, targetProfiles: [...next.targetProfiles], budgetChanged: next.budgetClass !== asset.budgetClass, solid: next.solid } }]);
        return assetView({ ...asset, ...next, targetProfiles: [...next.targetProfiles], version: asset.version + 1 });
    });
}

// ─── A new version ─────────────────────────────────────────────────

/**
 * The files are in place and hashed already: this is the record of them. Its number, what the entry asked for that day and
 * the recipe's hash are worked out here. An EDITED version keeps where its parent came from, and never its parent's approval:
 * it starts at REGISTERED like any other.
 */
export async function registerAssetVersionInTx(db: PrismaTx, ctx: WorkspaceRequestContext, bookId: string, assetId: string, said: AssetVersionInput): Promise<{ version: GameAssetVersionRow; asset: GameAssetRow; trail: AuditEventPayload[] }> {
    await GameAssetRepository.lock(db, assetId);
    const asset = await requireAsset(db, ctx, bookId, assetId);
    if (asset.state === 'RETIRED' || asset.elementId === null) throw refusal('ASSET_RETIRED');
    const bibleVersionId = await BibleVersionRepository.latestId(db, ctx.workspaceId, asset.elementId);
    if (!bibleVersionId) throw new Error('an entry of the bible has no version');

    const parent = said.parentVersion ? await GameAssetVersionRepository.findByNumber(db, ctx.workspaceId, bookId, assetId, said.parentVersion) : null;
    if (said.parentVersion && !parent) throw new ValidationError('There is no such version to have made it from.', { reason: 'PARENT_UNKNOWN' });
    if (parent?.state === 'CHECK_FAILED' && repairsSpent(await GameAssetVersionRepository.newestMade(db, ctx.workspaceId, assetId, REPAIRS_IN_A_ROW_MAX))) throw refusal('REPAIRS_SPENT', { max: REPAIRS_IN_A_ROW_MAX });

    const cameFrom = said.origin === 'EDITED' ? storedManifest(parent!.manifest) : said;
    if (!cameFrom) throw new ValidationError('The version it was made from cannot be read.', { reason: 'PARENT_UNKNOWN' });
    const { licence, sourceUrl, sourceSha256, obtainedAt } = cameFrom;

    const dependsOn: AssetManifest['dependsOn'] = [];
    for (const d of said.dependsOn ?? []) {
        const on = d.assetId === assetId ? null : await GameAssetVersionRepository.findByNumber(db, ctx.workspaceId, bookId, d.assetId, d.version);
        const manifest = on && storedManifest(on.manifest);
        if (!manifest) throw new ValidationError('It depends on a version that is not in this game.', { reason: 'DEPENDENCY_UNKNOWN' });
        dependsOn.push({ assetId: d.assetId, version: d.version, sha256: versionSha256(manifest) });
    }

    const number = (await GameAssetVersionRepository.lastNumber(db, ctx.workspaceId, assetId)) + 1;
    const recipe = said.recipe && { ...said.recipe, sha256: recipeSha256(said.recipe) };
    const manifest: AssetManifest = {
        format: ASSET_FORMAT,
        formatVersion: ASSET_FORMAT_VERSION,
        assetId,
        key: asset.key,
        kind: said.kind,
        bibleElementId: asset.elementId,
        bibleVersionId,
        briefSha256: briefSha256(await briefOf(db, ctx.workspaceId, asset.elementId)),
        targetProfiles: asset.targetProfiles as TargetProfile[],
        budgetClass: asset.budgetClass,
        solid: asset.solid,
        version: number,
        parentVersion: parent?.number ?? null,
        frame: OUR_FRAME,
        metresPerUnit: OUR_METRES_PER_UNIT,
        representations: said.representations,
        ...NO_CONTENT,
        dependsOn,
        recipe,
        prepared: (said.origin === 'EDITED' && said.prepared) || null,
        origin: said.origin,
        licence,
        author: cleanAuthor(cameFrom.author),
        sourceUrl,
        sourceSha256,
        obtainedAt,
        checkSetVersion: null,
        results: [],
        approval: null,
    };
    const version = await GameAssetVersionRepository.create(db, ctx.workspaceId, { bookId, assetId, number, parentId: parent?.id ?? null, manifest: assetManifestForStorage(manifest), recipeSha256: recipe?.sha256 ?? null, origin: said.origin, licenceCode: licence });
    return { version, asset, trail: [{ action: 'GAME_ASSET_VERSION_REGISTERED', entityType: 'GameAssetVersion', entityId: version.id, details: { bookId, assetId, number, origin: said.origin, files: said.representations.length } }] };
}

export async function registerAssetVersion(ctx: WorkspaceRequestContext, bookId: string, assetId: string, input: unknown, { licences = LICENCES }: AssetDeps = {}): Promise<VersionView> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const said = AssetVersionInput.parse(input);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableGame(db, ctx, bookId);
        const { version, asset, trail } = await registerAssetVersionInTx(db, ctx, bookId, assetId, said);
        await writeTrail(db, ctx, trail);
        return versionView(version, asset, await entryVersionNow(db, ctx.workspaceId, asset), licences);
    });
}

// ─── The checks' steps, for the job that makes them ────────────────

export interface AssetCheckClaim {
    readonly versionId: string;
    readonly at: Date;
    readonly manifest: AssetManifest;
    /** What the READY checks judge by: the asset's own, as they are now. */
    readonly targetProfiles: readonly TargetProfile[];
    readonly budgetClass: string | null;
    readonly solid: boolean;
    readonly assetType: AssetType;
    /** What the entry asks for now, in figures; nothing where it was deleted. */
    readonly brief: AssetBrief;
}

/** Take a version to check. Null when it is not waiting for it: checked already, taken by another, or gone. */
export async function claimAssetCheckInTx(db: PrismaTx, workspaceId: string, bookId: string, versionId: string): Promise<AssetCheckClaim | null> {
    const at = await GameAssetRepository.now(db);
    if (!(await GameAssetVersionRepository.claimCheck(db, workspaceId, versionId, at))) return null;
    const version = await GameAssetVersionRepository.find(db, workspaceId, bookId, versionId);
    const asset = version && (await GameAssetRepository.find(db, workspaceId, bookId, version.assetId));
    const manifest = version && storedManifest(version.manifest);
    // Thrown, so that the claim goes back with the transaction.
    if (!asset || !manifest) throw new Error('an asset version that was claimed cannot be read');
    return { versionId, at, manifest, targetProfiles: asset.targetProfiles as TargetProfile[], budgetClass: asset.budgetClass, solid: asset.solid, assetType: asset.assetType as AssetType, brief: await briefOf(db, workspaceId, asset.elementId) };
}

/**
 * What the checks found becomes the version's state (`checkOutcome`). Null when the version is no longer this worker's: it
 * was silent for too long and somebody else has it, and nothing is written over what they do.
 */
export async function settleAssetCheckInTx(
    db: PrismaTx,
    workspaceId: string,
    claim: AssetCheckClaim,
    found: { checkSetVersion: number; content: AssetContent; results: readonly CheckResult[] },
): Promise<Extract<VersionState, 'CHECKED' | 'CHECK_FAILED'> | null> {
    const state = checkOutcome(found.results);
    const manifest = assetManifestForStorage({ ...claim.manifest, ...found.content, targetProfiles: [...claim.targetProfiles], budgetClass: claim.budgetClass, solid: claim.solid, checkSetVersion: found.checkSetVersion, results: [...found.results] });
    return (await GameAssetVersionRepository.settleCheck(db, workspaceId, claim.versionId, claim.at, { state, checkSetVersion: found.checkSetVersion, manifest })) ? state : null;
}

/** Give a version back unchecked: the host is going down. */
export const giveBackAssetCheckInTx = (db: PrismaTx, workspaceId: string, claim: AssetCheckClaim): Promise<boolean> => GameAssetVersionRepository.giveBackCheck(db, workspaceId, claim.versionId, claim.at);

/** Whatever was being checked by a worker that has said nothing since then waits to be checked again. */
export const releaseLostAssetChecksInTx = (db: PrismaTx, workspaceId: string, silentSince: Date): Promise<number> => GameAssetVersionRepository.releaseLostChecks(db, workspaceId, silentSince);

// ─── The author's decision ─────────────────────────────────────────

/**
 * A person decides, on the version they were shown and no other. An approval takes the place of the one before it, in the
 * same transaction and under the asset's lock: two at once leave one, and the database holds that by an index.
 */
export async function decideAssetVersion(ctx: WorkspaceRequestContext, bookId: string, assetId: string, versionId: string, input: unknown, { licences = LICENCES }: AssetDeps = {}): Promise<VersionView> {
    assertToolsOffered();
    await assertPermission(ctx, 'game.run');
    const said = AssetDecisionInput.parse(input);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableGame(db, ctx, bookId);
        await GameAssetRepository.lock(db, assetId);
        const asset = await requireAsset(db, ctx, bookId, assetId);
        const version = await requireVersion(db, ctx, asset, versionId);
        if (asset.state === 'RETIRED') throw refusal('ASSET_RETIRED');
        const manifest = storedManifest(version.manifest);
        if (!manifest) throw refusal('ASSET_CHANGED');
        const sha256 = versionSha256(manifest);
        const licence = licences.standing(version.licenceCode);
        const no = decisionRefusal({ decision: said.decision, shownSha256: said.sha256, versionSha256: sha256, state: version.state as VersionState, plan: planOf(asset), manifest, licence, shareAlikeSeen: said.shareAlikeSeen === true });
        if (no) throw refusal(no.reason, no.details);

        const at = await GameAssetRepository.now(db);
        const approval = said.decision === 'APPROVED' ? { role: ctx.role === 'OWNER' ? ('OWNER' as const) : ('EDITOR' as const), at: at.toISOString() } : null;
        // The file names the engines it was approved for: those of the asset now, not of the day it was checked.
        const decided: AssetManifest = approval ? { ...manifest, targetProfiles: asset.targetProfiles as TargetProfile[], approval } : manifest;
        const superseded = said.decision === 'APPROVED' ? await GameAssetVersionRepository.supersedeApproved(db, ctx.workspaceId, assetId) : null;
        if (!(await GameAssetVersionRepository.decide(db, ctx.workspaceId, versionId, { state: said.decision, manifest: assetManifestForStorage(decided), decidedById: ctx.userId, decidedAt: at, decidedSha256: sha256 }))) throw refusal('ASSET_NOT_CHECKED');
        await writeTrail(db, ctx, [{ action: 'GAME_ASSET_VERSION_DECIDED', entityType: 'GameAssetVersion', entityId: versionId, details: { bookId, assetId, number: version.number, decision: said.decision, sha256, ...(superseded ? { superseded } : {}), ...(approval && licence.standing === 'ALLOWED' && licence.shareAlike ? { shareAlike: 'SEEN' } : {}) } }]);
        const now = await requireVersion(db, ctx, asset, versionId);
        return versionView(now, asset, await entryVersionNow(db, ctx.workspaceId, asset), licences);
    });
}
