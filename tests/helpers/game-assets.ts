/**
 * Assets for the suites (Phase 14.1): a version's input, its checks, and one row of each table for the suites that ask about
 * every table. What an asset may do is `game-assets.test.ts`'s.
 */
import { randomUUID } from 'node:crypto';
import { claimAssetCheckInTx, createGameAsset, registerAssetVersion, settleAssetCheckInTx, type AssetView, type VersionView } from '@/app-layer/usecases/game-assets';
import { getAssetPreviews } from '@/app-layer/usecases/asset-previews';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { GameAssetRepository } from '@/app-layer/repositories/game-asset.repository';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { makePreview } from '@/lib/game/asset/preview';
import { keepPreview } from '@/lib/game/asset/preview-keep';
import { NO_CONTENT, type AssetManifest, type CheckResult } from '@/lib/game/asset/schema';
import { assetAskForStorage, assetManifestForStorage } from '@/lib/game/asset/storage';
import { ENGINE_ROLES, TARGET_PROFILES, type TargetProfile } from '@/lib/game/asset/vocabulary';
import { markerModelGlb } from '@/lib/game/marker-model';
import { OUR_FRAME } from '@/lib/game/transform';
import { appDataRoot } from '@/lib/tools/app-data';
import { sha256Of } from '@/lib/tools/command';

const passed = { verdict: 'PASS', reason: null, found: null, allowed: null, unit: null, about: null, file: null } as const;
/** What must hold of any file. */
export const sourceCheck = (over: Partial<CheckResult> = {}): CheckResult => ({ check: 'opens', stage: 'SOURCE', blocks: true, profile: null, ...passed, ...over });
/** What must hold before one engine takes it, of that engine's file as `file` names it. */
export const readyCheck = (profile: TargetProfile, over: Partial<CheckResult> = {}): CheckResult => ({ check: 'collision', stage: 'READY', blocks: true, profile, ...passed, file: `mill/${ENGINE_ROLES[TARGET_PROFILES[profile]]}.glb`, ...over });

export const file = (role: AssetManifest['representations'][number]['role'], tag = 'mill'): AssetManifest['representations'][number] => ({ role, format: 'glb', sha256: sha256Of(`${tag}:${role}`), bytes: 5_796, path: `${tag}/${role}.glb` });

export function manifestOf(over: Partial<AssetManifest> = {}): AssetManifest {
    return {
        format: 'inkquisitor-asset',
        formatVersion: 1,
        assetId: 'casset0000000000000000001',
        key: 'old_mill',
        kind: 'STATIC_MESH',
        bibleElementId: 'celement00000000000000001',
        bibleVersionId: 'cversion00000000000000001',
        briefSha256: sha256Of('brief'),
        targetProfiles: ['unity-desktop-urp'],
        budgetClass: 'prop.medium',
        solid: false,
        version: 1,
        parentVersion: null,
        frame: OUR_FRAME,
        metresPerUnit: 1,
        representations: [file('master')],
        ...NO_CONTENT,
        dependsOn: [],
        recipe: null,
        prepared: null,
        origin: 'IMPORTED',
        licence: 'cc-by-4.0',
        author: 'Ana Petrova',
        sourceUrl: 'https://models.example/old-mill',
        sourceSha256: sha256Of('download'),
        obtainedAt: '2026-12-29',
        checkSetVersion: null,
        results: [],
        approval: null,
        ...over,
    };
}

/** What a caller says of a file somebody made. */
export const imported = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    kind: 'STATIC_MESH',
    representations: [file('master')],
    recipe: null,
    origin: 'IMPORTED',
    licence: 'cc-by-4.0',
    author: 'Ana Petrova',
    sourceUrl: 'https://models.example/old-mill',
    sourceSha256: sha256Of('download'),
    obtainedAt: '2026-12-29',
    ...over,
});

/** An ASSET entry with what an asset needs of it. */
export const assetEntry = async (ctx: WorkspaceRequestContext, bookId: string, name = 'Old mill', fields: Record<string, unknown> = {}): Promise<string> =>
    (await createElement(ctx, bookId, { kind: 'ASSET', name, fields: Object.entries({ purpose: 'Where the player first meets the river.', asset_type: 'building_piece', height_metres: 9, triangle_limit: 20_000, ...fields }).map(([key, value]) => ({ key, value })) })).id;

export const makeAsset = async (ctx: WorkspaceRequestContext, bookId: string, over: { targetProfiles?: TargetProfile[]; elementId?: string } = {}): Promise<AssetView> =>
    createGameAsset(ctx, bookId, { elementId: over.elementId ?? (await assetEntry(ctx, bookId)), budgetClass: 'prop.medium', targetProfiles: over.targetProfiles ?? ['unity-desktop-urp'] });

/** The marker model kept as what is shown of a version's first file (14.5), in the suite's own storage root. Answers the name it opens by. */
export async function seedPreview(ctx: WorkspaceRequestContext, bookId: string, versionId: string): Promise<string> {
    const [shown] = await getAssetPreviews(ctx, bookId, versionId);
    await keepPreview(appDataRoot()!, bookId, shown!.sha256, (folder) => makePreview(markerModelGlb(), shown!.sha256, folder), new AbortController().signal);
    const [kept] = await getAssetPreviews(ctx, bookId, versionId);
    if (kept?.preview !== 'READY') throw new Error('the preview was not kept');
    return kept.list.open;
}

/** The checks a job would make: claimed and settled with these results. */
export async function check(ctx: WorkspaceRequestContext, bookId: string, versionId: string, results: readonly CheckResult[]): Promise<'CHECKED' | 'CHECK_FAILED'> {
    return runInWorkspaceContext(ctx, async (db) => {
        const claim = await claimAssetCheckInTx(db, ctx.workspaceId, bookId, versionId);
        const state = claim && (await settleAssetCheckInTx(db, ctx.workspaceId, claim, { checkSetVersion: 1, content: NO_CONTENT, results }));
        if (!state) throw new Error('the version was not waiting to be checked');
        return state;
    });
}

/** A version an author could approve for Unity. */
export async function readyVersion(ctx: WorkspaceRequestContext, bookId: string, assetId: string, over: Record<string, unknown> = {}, tag = 'mill'): Promise<VersionView> {
    const version = await registerAssetVersion(ctx, bookId, assetId, imported({ representations: [file('master', tag), file('engine-unity', tag)], ...over }));
    await check(ctx, bookId, version.id, [sourceCheck(), readyCheck('unity-desktop-urp', { file: `${tag}/engine-unity.glb` })]);
    return version;
}

/** One row of each table, for any book: an asset whose entry is gone, which is the one kind that needs no entry. */
export async function seedAssetRows(ctx: WorkspaceRequestContext, bookId: string, tag: string): Promise<{ assetId: string; versionId: string }> {
    const { workspaceId } = ctx;
    return runInWorkspaceContext(ctx, async (db) => {
        const asset = await db.gameAsset.create({ data: { workspaceId, bookId, key: `mill_${randomUUID().slice(0, 8)}`, assetType: 'prop', targetProfiles: [], state: 'RETIRED' } });
        // What was asked to be added, by where it is on this computer.
        const ask = assetAskForStorage({ files: [{ role: 'master', path: `/files/${tag}/mill.glb` }], origin: 'IMPORTED', licence: null, author: `Ana of ${tag}`, sourceUrl: null, obtainedAt: '2026-12-29', parentVersion: null });
        await GameAssetRepository.askFor(db, workspaceId, asset.id, { ask, askedById: ctx.userId, askedAt: new Date() });
        const manifest = assetManifestForStorage(manifestOf({ assetId: asset.id, author: `Ana of ${tag}`, targetProfiles: [] }));
        const version = await db.gameAssetVersion.create({ data: { workspaceId, bookId, assetId: asset.id, number: 1, manifest, origin: 'IMPORTED', licenceCode: 'cc-by-4.0' } });
        return { assetId: asset.id, versionId: version.id };
    });
}
