/**
 * A game's assets against a real database (Phase 14.1): the usecases, and what the database holds whoever writes.
 */
jest.mock('@/app-layer/jobs/queue', () => ({ enqueue: async () => undefined }));
import raw from '@/lib/game/asset/licences.json';
import { claimAssetCheckInTx, createGameAsset, decideAssetVersion, getGameAsset, getGameAssetVersion, listGameAssets, registerAssetVersion, releaseLostAssetChecksInTx, settleAssetCheckInTx, updateGameAsset, type AssetDeps, type VersionView } from '@/app-layer/usecases/game-assets';
import { deleteElement, updateElementFields } from '@/app-layer/usecases/bible-elements';
import { createBook } from '@/app-layer/usecases/books';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { AppError } from '@/lib/errors/types';
import { licenceTable } from '@/lib/game/asset/licences';
import { NO_CONTENT } from '@/lib/game/asset/schema';
import { assetEntry, check, file, imported, makeAsset, readyCheck, readyVersion, seedAssetRows, sourceCheck } from '../helpers/game-assets';
import { runInLocalLane } from '../helpers/edition';
import { makeGame } from '../helpers/tool-runs';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

let ctx: WorkspaceRequestContext;
let game: string;
runInLocalLane();
beforeAll(async () => {
    ctx = workspaceCtx(await createAccount());
    game = await makeGame(ctx);
});
afterAll(() => prisma.$disconnect());

/** What a usecase refused with: its status and its details. */
async function refusal(work: Promise<unknown>): Promise<{ status: number } & Record<string, unknown>> {
    const err = await work.then(
        () => null,
        (e: unknown) => e,
    );
    if (!(err instanceof AppError)) throw err ?? new Error('it was not refused');
    return { status: err.status, ...(err.details as Record<string, unknown> | undefined) };
}
const approve = (assetId: string, v: Pick<VersionView, 'id' | 'sha256'>, { shareAlikeSeen, ...deps }: AssetDeps & { shareAlikeSeen?: boolean } = {}) =>
    decideAssetVersion(ctx, game, assetId, v.id, { decision: 'APPROVED', sha256: v.sha256, shareAlikeSeen }, deps);
const trailOf = async (id: string) => (await prisma.auditLog.findMany({ where: { entityId: id }, orderBy: { createdAt: 'asc' }, select: { action: true, detailsJson: true } }));

describe('an asset', () => {
    it('is made for an asset entry: its type is the entry’s, its key the entry’s name, and the next one of that name another', async () => {
        const entry = await assetEntry(ctx, game, 'Water wheel');
        const first = await createGameAsset(ctx, game, { elementId: entry });
        expect(first).toEqual({ id: expect.any(String), elementId: entry, key: 'water_wheel', assetType: 'building_piece', budgetClass: null, solid: false, targetProfiles: [], state: 'DRAFT', version: 1 });
        expect((await createGameAsset(ctx, game, { elementId: entry })).key).toBe('water_wheel_2');
        expect(await refusal(createGameAsset(ctx, game, { elementId: entry, key: 'water_wheel' }))).toEqual({ status: 409, reason: 'KEY_TAKEN' });
        expect(await trailOf(first.id)).toEqual([{ action: 'GAME_ASSET_CREATED', detailsJson: { bookId: game, assetType: 'building_piece', targetProfiles: [] } }]);
    });

    it('two at once of one name are two keys, or one is told', async () => {
        const entry = await assetEntry(ctx, game, 'Mooring post');
        const made = await Promise.allSettled([createGameAsset(ctx, game, { elementId: entry }), createGameAsset(ctx, game, { elementId: entry })]);
        const keys = made.flatMap((m) => (m.status === 'fulfilled' ? [m.value.key] : []));
        expect(new Set(keys).size).toBe(keys.length);
        for (const m of made) if (m.status === 'rejected') expect((m.reason as AppError).details).toEqual({ reason: 'KEY_TAKEN' });
        expect(keys).toContain('mooring_post');
    });

    it('is refused for another kind of entry, for one that says no type, and in a book', async () => {
        const typeless = (await prisma.bibleElement.create({ data: { workspaceId: ctx.workspaceId, bookId: game, kind: 'ASSET', name: 'Unsaid', slug: 'unsaid' } })).id;
        const level = (await prisma.bibleElement.create({ data: { workspaceId: ctx.workspaceId, bookId: game, kind: 'LEVEL', name: 'Weir', slug: 'weir' } })).id;
        expect(await refusal(createGameAsset(ctx, game, { elementId: typeless }))).toEqual({ status: 400, reason: 'ASSET_TYPE_MISSING' });
        expect((await refusal(createGameAsset(ctx, game, { elementId: level }))).status).toBe(404);
        const novel = (await createBook(ctx, { title: 'A novel' })).id;
        expect((await refusal(listGameAssets(ctx, novel))).status).toBe(404);
        expect((await refusal(createGameAsset(ctx, novel, { elementId: typeless }))).status).toBe(404);
        await expect(runInWorkspaceContext(ctx, (db) => db.gameAsset.create({ data: { workspaceId: ctx.workspaceId, bookId: game, elementId: level, key: 'weir', assetType: 'prop', targetProfiles: [] } }))).rejects.toThrow(/GAME_ASSET_ENTRY_KIND/);
    });

    it('changes over the version it was read at, and a settled one only once it is opened again', async () => {
        const asset = await makeAsset(ctx, game);
        const both = await updateGameAsset(ctx, game, asset.id, { baseVersion: 1, targetProfiles: ['unity-desktop-urp', 'unreal-desktop'] });
        expect(both).toMatchObject({ version: 2, targetProfiles: ['unity-desktop-urp', 'unreal-desktop'] });
        expect(await refusal(updateGameAsset(ctx, game, asset.id, { baseVersion: 1, budgetClass: null }))).toEqual({ status: 409, reason: 'VERSION_CONFLICT', currentVersion: 2, baseVersion: 1 });
        expect(await updateGameAsset(ctx, game, asset.id, { baseVersion: 2, state: 'DRAFT' })).toMatchObject({ version: 2 });
        await updateGameAsset(ctx, game, asset.id, { baseVersion: 2, state: 'LOCKED' });
        expect(await refusal(updateGameAsset(ctx, game, asset.id, { baseVersion: 3, budgetClass: null }))).toEqual({ status: 409, reason: 'ASSET_LOCKED' });
        expect(await refusal(updateGameAsset(ctx, game, asset.id, { baseVersion: 3, state: 'RETIRED', budgetClass: null }))).toEqual({ status: 409, reason: 'ASSET_LOCKED' });
        expect(await updateGameAsset(ctx, game, asset.id, { baseVersion: 3, state: 'DRAFT', budgetClass: null })).toMatchObject({ version: 4, state: 'DRAFT', budgetClass: null });
        await expect(updateGameAsset(ctx, game, asset.id, { baseVersion: 4, targetProfiles: ['unreal-desktop', 'unreal-desktop-nanite'] })).rejects.toThrow();
        // Put away, and taken out again, while its entry is there.
        await updateGameAsset(ctx, game, asset.id, { baseVersion: 4, state: 'RETIRED' });
        expect(await refusal(updateGameAsset(ctx, game, asset.id, { baseVersion: 5, budgetClass: 'prop.small' }))).toEqual({ status: 409, reason: 'ASSET_RETIRED' });
        expect(await updateGameAsset(ctx, game, asset.id, { baseVersion: 5, state: 'DRAFT' })).toMatchObject({ state: 'DRAFT' });
    });
});

describe('a version', () => {
    it('is numbered, holds what the entry asked for that day, and is out of date once the entry moves', async () => {
        const entry = await assetEntry(ctx, game, 'Sluice');
        const asset = await makeAsset(ctx, game, { elementId: entry });
        const first = await registerAssetVersion(ctx, game, asset.id, imported());
        expect(first).toMatchObject({ number: 1, state: 'REGISTERED', origin: 'IMPORTED', licence: { standing: 'ALLOWED', code: 'cc-by-4.0' }, checkSetVersion: null, decidedAt: null, outOfDate: false });
        expect(first.manifest).toMatchObject({ assetId: asset.id, key: 'sluice', bibleElementId: entry, version: 1, parentVersion: null, results: [], approval: null, author: 'Ana Petrova' });
        expect(JSON.stringify(first.manifest)).not.toContain('Where the player first meets');
        await updateElementFields(ctx, game, entry, { baseVersion: 1, fields: [{ key: 'height_metres', value: 12 }] });
        const now = await getGameAssetVersion(ctx, game, asset.id, first.id);
        expect([now.outOfDate, now.sha256]).toEqual([true, first.sha256]);
        const second = await registerAssetVersion(ctx, game, asset.id, imported());
        expect([second.number, second.outOfDate, second.manifest!.briefSha256 === first.manifest!.briefSha256]).toEqual([2, false, false]);
        const [stored] = await prisma.$queryRaw<Array<{ manifest: string }>>`SELECT "manifest" FROM "GameAssetVersion" WHERE "id" = ${first.id}`;
        expect(stored.manifest).toMatch(/^v2:/);
    });

    it('two at once are two numbers', async () => {
        const asset = await makeAsset(ctx, game);
        const two = await Promise.all([registerAssetVersion(ctx, game, asset.id, imported()), registerAssetVersion(ctx, game, asset.id, imported())]);
        expect(two.map((v) => v.number).sort()).toEqual([1, 2]);
    });

    it('takes nothing a caller may not say: a model’s work, a state, a hash of ours, or an edit under another licence', async () => {
        const asset = await makeAsset(ctx, game);
        for (const over of [{ origin: 'GENERATED' }, { state: 'APPROVED' }, { aiCallId: 'call_1' }, { version: 7 }, { origin: 'EDITED', parentVersion: 1, licence: 'own-work' }, { sourceUrl: 'http://models.example' }]) {
            await expect(registerAssetVersion(ctx, game, asset.id, imported(over))).rejects.toThrow();
        }
        expect((await getGameAsset(ctx, game, asset.id)).versions).toEqual([]);
        expect(await refusal(registerAssetVersion(ctx, game, asset.id, imported({ parentVersion: 9 })))).toEqual({ status: 400, reason: 'PARENT_UNKNOWN' });
        expect(await refusal(registerAssetVersion(ctx, game, asset.id, imported({ dependsOn: [{ assetId: asset.id, version: 1 }] })))).toEqual({ status: 400, reason: 'DEPENDENCY_UNKNOWN' });
    });

    it('names what it depends on by the hash it had', async () => {
        const [wheel, mill] = [await makeAsset(ctx, game), await makeAsset(ctx, game)];
        const part = await registerAssetVersion(ctx, game, wheel.id, imported());
        const whole = await registerAssetVersion(ctx, game, mill.id, imported({ dependsOn: [{ assetId: wheel.id, version: 1 }] }));
        expect(whole.manifest!.dependsOn).toEqual([{ assetId: wheel.id, version: 1, sha256: part.sha256 }]);
        const elsewhere = await makeGame(ctx);
        const other = await makeAsset(ctx, elsewhere);
        await registerAssetVersion(ctx, elsewhere, other.id, imported());
        expect(await refusal(registerAssetVersion(ctx, game, mill.id, imported({ dependsOn: [{ assetId: other.id, version: 1 }] })))).toEqual({ status: 400, reason: 'DEPENDENCY_UNKNOWN' });
    });

    it('is repaired five times in a row at most, and a repair that passed starts the count again', async () => {
        const asset = await makeAsset(ctx, game);
        const edited = (parentVersion: number) => registerAssetVersion(ctx, game, asset.id, { kind: 'STATIC_MESH', representations: [file('master')], recipe: null, origin: 'EDITED', parentVersion });
        const fail = (v: VersionView) => check(ctx, game, v.id, [sourceCheck({ verdict: 'FAIL', reason: 'BROKEN' })]);
        expect(await fail(await registerAssetVersion(ctx, game, asset.id, imported()))).toBe('CHECK_FAILED');
        for (let n = 1; n <= 5; n++) await fail(await edited(n));
        expect(await refusal(edited(6))).toEqual({ status: 409, reason: 'REPAIRS_SPENT', max: 5 });
        // Nor by going back to the first broken one: it is the asset's row, not a line of descent.
        expect(await refusal(edited(1))).toEqual({ status: 409, reason: 'REPAIRS_SPENT', max: 5 });
        // A person's own file is no repair.
        const fresh = await registerAssetVersion(ctx, game, asset.id, imported());
        await check(ctx, game, fresh.id, [sourceCheck()]);
        expect((await edited(7)).number).toBe(8);
    });
});

describe('the checks’ steps', () => {
    it('are one worker’s at a time, and one that was silent for too long writes nothing', async () => {
        const asset = await makeAsset(ctx, game);
        const { id } = await registerAssetVersion(ctx, game, asset.id, imported());
        const inDb = <T>(work: Parameters<typeof runInWorkspaceContext<T>>[1]) => runInWorkspaceContext(ctx, work);
        const claim = (await inDb((db) => claimAssetCheckInTx(db, ctx.workspaceId, game, id)))!;
        expect(claim).toMatchObject({ versionId: id, targetProfiles: ['unity-desktop-urp'], budgetClass: 'prop.medium' });
        expect(await inDb((db) => claimAssetCheckInTx(db, ctx.workspaceId, game, id))).toBeNull();
        expect(await inDb((db) => releaseLostAssetChecksInTx(db, ctx.workspaceId, claim.at))).toBe(0);
        // The host died: whoever comes next puts it back, and checks it again from the start.
        expect(await inDb((db) => releaseLostAssetChecksInTx(db, ctx.workspaceId, new Date(claim.at.getTime() + 1)))).toBe(1);
        expect((await getGameAssetVersion(ctx, game, asset.id, id)).state).toBe('REGISTERED');
        const found = { checkSetVersion: 1, content: NO_CONTENT, results: [sourceCheck()] };
        const again = (await inDb((db) => claimAssetCheckInTx(db, ctx.workspaceId, game, id)))!;
        expect(await inDb((db) => settleAssetCheckInTx(db, ctx.workspaceId, claim, found))).toBeNull();
        expect(await inDb((db) => settleAssetCheckInTx(db, ctx.workspaceId, again, found))).toBe('CHECKED');
        expect(await inDb((db) => settleAssetCheckInTx(db, ctx.workspaceId, again, found))).toBeNull();
        expect(await getGameAssetVersion(ctx, game, asset.id, id)).toMatchObject({ state: 'CHECKED', checkSetVersion: 1, manifest: { results: [{ check: 'opens' }] } });
    });
});

describe('the author’s decision', () => {
    it('approves the hash that was shown, with a role and a time in the file and never a name', async () => {
        const asset = await makeAsset(ctx, game);
        const v = await readyVersion(ctx, game, asset.id);
        expect(await refusal(approve(asset.id, { id: v.id, sha256: 'b'.repeat(64) }))).toEqual({ status: 409, reason: 'ASSET_CHANGED' });
        const done = await approve(asset.id, v);
        expect(done).toMatchObject({ state: 'APPROVED', sha256: v.sha256, engines: [{ engine: 'unity', ready: true }], manifest: { approval: { role: 'OWNER', at: done.decidedAt } } });
        const row = await prisma.gameAssetVersion.findUniqueOrThrow({ where: { id: v.id }, select: { decidedById: true, decidedSha256: true } });
        expect(row).toEqual({ decidedById: ctx.userId, decidedSha256: v.sha256 });
        expect(await refusal(approve(asset.id, v))).toEqual({ status: 409, reason: 'ASSET_NOT_CHECKED', state: 'APPROVED' });
        expect((await trailOf(v.id)).at(-1)).toEqual({ action: 'GAME_ASSET_VERSION_DECIDED', detailsJson: { bookId: game, assetId: asset.id, number: 1, decision: 'APPROVED', sha256: v.sha256 } });
    });

    it('a sound source with no collision shape is CHECKED, and cannot be approved; it can be sent back', async () => {
        const asset = await makeAsset(ctx, game);
        const v = await registerAssetVersion(ctx, game, asset.id, imported());
        expect(await refusal(approve(asset.id, v))).toEqual({ status: 409, reason: 'ASSET_NOT_CHECKED', state: 'REGISTERED' });
        expect(await check(ctx, game, v.id, [sourceCheck(), readyCheck('unity-desktop-urp', { verdict: 'FAIL', reason: 'NONE_FOUND', file: null })])).toBe('CHECKED');
        expect(await refusal(approve(asset.id, v))).toEqual({ status: 409, reason: 'NOT_ENGINE_READY', engines: [{ engine: 'unity', profile: 'unity-desktop-urp', reason: 'NO_FILE' }] });
        expect(await decideAssetVersion(ctx, game, asset.id, v.id, { decision: 'RETAKE', sha256: v.sha256 })).toMatchObject({ state: 'RETAKE', manifest: { approval: null } });
    });

    it('one approval covers both engines, and only when both are ready', async () => {
        const asset = await makeAsset(ctx, game, { targetProfiles: ['unity-desktop-urp', 'unreal-desktop'] });
        const one = await readyVersion(ctx, game, asset.id);
        expect(await refusal(approve(asset.id, one))).toEqual({ status: 409, reason: 'NOT_ENGINE_READY', engines: [{ engine: 'unreal', profile: 'unreal-desktop', reason: 'NO_FILE' }] });
        const two = await registerAssetVersion(ctx, game, asset.id, imported({ representations: [file('master'), file('engine-unity'), file('engine-unreal')] }));
        await check(ctx, game, two.id, [sourceCheck(), readyCheck('unity-desktop-urp'), readyCheck('unreal-desktop')]);
        expect(await approve(asset.id, two)).toMatchObject({ state: 'APPROVED', engines: [{ engine: 'unity', ready: true }, { engine: 'unreal', ready: true }] });
    });

    it('is for the limits and the engines the asset has now: others than it was checked by have judged nothing, and one that was taken away is not in the file', async () => {
        const asset = await makeAsset(ctx, game, { targetProfiles: ['unity-desktop-urp', 'unreal-desktop'] });
        const v = await readyVersion(ctx, game, asset.id);
        await updateGameAsset(ctx, game, asset.id, { baseVersion: 1, targetProfiles: ['unity-desktop-urp'], budgetClass: 'prop.small' });
        expect(await refusal(approve(asset.id, v))).toEqual({ status: 409, reason: 'NOT_ENGINE_READY', engines: [{ engine: 'unity', profile: 'unity-desktop-urp', reason: 'NOT_CHECKED' }] });
        await updateGameAsset(ctx, game, asset.id, { baseVersion: 2, budgetClass: 'prop.medium', solid: true });
        // Marked as one solid thing since: nobody asked yet whether its surface is closed.
        expect(await refusal(approve(asset.id, v))).toMatchObject({ reason: 'NOT_ENGINE_READY', engines: [{ reason: 'NOT_CHECKED' }] });
        expect((await trailOf(asset.id)).at(-1)?.detailsJson).toMatchObject({ solid: true });
        expect(await updateGameAsset(ctx, game, asset.id, { baseVersion: 3, solid: false })).toMatchObject({ solid: false, version: 4 });
        // Whoever reads the file reads an approval for Unity, and none for Unreal, which nobody could take.
        expect(await approve(asset.id, v)).toMatchObject({ state: 'APPROVED', sha256: v.sha256, manifest: { targetProfiles: ['unity-desktop-urp'], approval: { role: 'OWNER' } } });
        // Picked again afterwards, Unreal is not ready, approved or not.
        await updateGameAsset(ctx, game, asset.id, { baseVersion: 4, targetProfiles: ['unity-desktop-urp', 'unreal-desktop'] });
        expect((await getGameAsset(ctx, game, asset.id)).approved!.engines).toEqual([
            { engine: 'unity', profile: 'unity-desktop-urp', ready: true, reason: null },
            { engine: 'unreal', profile: 'unreal-desktop', ready: false, reason: 'NO_FILE' },
        ]);
    });

    it('is stopped by a licence that leaves the EU out, by one for no money, and by none, naming it', async () => {
        const row = raw.licences.find((l) => l.code === 'cc0-1.0')!;
        const licences = licenceTable({ ...raw, licences: [...raw.licences, { ...row, code: 'model-x', name: 'Model X Community License', spdxId: null, euAllowed: false }, { ...row, code: 'model-y', name: 'Model Y for Research', spdxId: null, commercialUse: false }] });
        const asset = await makeAsset(ctx, game);
        const ask = async (licence: string | null) => refusal(approve(asset.id, await readyVersion(ctx, game, asset.id, { licence }), { licences }));
        expect(await ask('model-x')).toEqual({ status: 409, reason: 'LICENCE_NOT_ALLOWED', licence: 'model-x', name: 'Model X Community License', because: 'NOT_IN_THE_EU' });
        expect(await ask('model-y')).toEqual({ status: 409, reason: 'LICENCE_NOT_ALLOWED', licence: 'model-y', name: 'Model Y for Research', because: 'NOT_COMMERCIAL' });
        expect(await ask('model-z')).toEqual({ status: 409, reason: 'LICENCE_UNKNOWN', licence: 'model-z' });
        expect(await ask(null)).toEqual({ status: 409, reason: 'LICENCE_UNKNOWN', licence: null });
        // The page is told the same before anybody asks.
        expect((await getGameAsset(ctx, game, asset.id, { licences })).versions.map((v) => v.licence.standing)).toEqual(['UNKNOWN', 'UNKNOWN', 'REFUSED', 'REFUSED']);
    });

    it('under a share-alike licence needs a yes to what it asks, and one that also takes no money stays refused', async () => {
        const row = raw.licences.find((l) => l.code === 'cc-by-sa-4.0')!;
        const licences = licenceTable({ ...raw, licences: [...raw.licences, { ...row, code: 'cc-by-nc-sa-4.0', name: 'Planted NC-SA', spdxId: null, commercialUse: false }] });
        const asset = await makeAsset(ctx, game);
        const version = await readyVersion(ctx, game, asset.id, { licence: 'cc-by-sa-4.0' });
        const no = { status: 409, reason: 'SHARE_ALIKE_NOT_SEEN', licence: 'cc-by-sa-4.0', name: 'Creative Commons Attribution-ShareAlike 4.0' };
        expect(await refusal(approve(asset.id, version))).toEqual(no);
        expect(await refusal(approve(asset.id, version, { shareAlikeSeen: false }))).toEqual(no);
        expect((await getGameAsset(ctx, game, asset.id)).newest).toMatchObject({ state: 'CHECKED', decidedAt: null });
        expect(await approve(asset.id, version, { shareAlikeSeen: true })).toMatchObject({ state: 'APPROVED' });
        expect((await trailOf(version.id)).at(-1)!.detailsJson).toMatchObject({ decision: 'APPROVED', shareAlike: 'SEEN' });

        // A yes is no key to a licence that is refused, and an approval under another licence is not marked with it.
        const nc = await readyVersion(ctx, game, asset.id, { licence: 'cc-by-nc-sa-4.0' });
        expect(await refusal(approve(asset.id, nc, { licences, shareAlikeSeen: true }))).toMatchObject({ reason: 'LICENCE_NOT_ALLOWED', because: 'NOT_COMMERCIAL' });
        const nd = await readyVersion(ctx, game, asset.id, { licence: 'cc-by-nd-4.0' });
        expect(await refusal(approve(asset.id, nd, { shareAlikeSeen: true }))).toMatchObject({ reason: 'LICENCE_UNKNOWN' });
    });

    it('is not carried to an edited file: that one starts again, under its parent’s licence', async () => {
        const asset = await makeAsset(ctx, game);
        const first = await readyVersion(ctx, game, asset.id);
        await approve(asset.id, first);
        const edited = await registerAssetVersion(ctx, game, asset.id, { kind: 'STATIC_MESH', representations: [file('master', 'mill2'), file('engine-unity', 'mill2')], recipe: null, origin: 'EDITED', parentVersion: 1 });
        expect(edited).toMatchObject({ state: 'REGISTERED', origin: 'EDITED', licence: { code: 'cc-by-4.0' }, manifest: { parentVersion: 1, approval: null, author: 'Ana Petrova', sourceUrl: 'https://models.example/old-mill', results: [] } });
        expect(await refusal(approve(asset.id, { id: edited.id, sha256: first.sha256 }))).toMatchObject({ reason: 'ASSET_NOT_CHECKED' });
        await check(ctx, game, edited.id, [sourceCheck(), readyCheck('unity-desktop-urp', { file: 'mill2/engine-unity.glb' })]);
        expect(await refusal(approve(asset.id, { id: edited.id, sha256: first.sha256 }))).toEqual({ status: 409, reason: 'ASSET_CHANGED' });
        // The first stays the approved one until the second is.
        expect((await getGameAsset(ctx, game, asset.id)).approved!.id).toBe(first.id);
        await approve(asset.id, edited);
        const now = await getGameAsset(ctx, game, asset.id);
        expect([now.approved!.id, now.versions.map((v) => v.state)]).toEqual([edited.id, ['APPROVED', 'SUPERSEDED']]);
        expect((await trailOf(edited.id)).at(-1)!.detailsJson).toMatchObject({ superseded: first.id });
    });

    it('two approvals of one asset at once leave one', async () => {
        const asset = await makeAsset(ctx, game);
        const [a, b] = [await readyVersion(ctx, game, asset.id), await readyVersion(ctx, game, asset.id)];
        await Promise.all([approve(asset.id, a), approve(asset.id, b)]);
        const states = (await getGameAsset(ctx, game, asset.id)).versions.map((v) => v.state);
        expect(states.sort()).toEqual(['APPROVED', 'SUPERSEDED']);
        // Two on the same version: one is told it was decided already.
        const c = await readyVersion(ctx, game, asset.id);
        const same = await Promise.allSettled([approve(asset.id, c), approve(asset.id, c)]);
        expect(same.map((s) => s.status).sort()).toEqual(['fulfilled', 'rejected']);
        // And the database holds it, whoever writes.
        const d = await readyVersion(ctx, game, asset.id);
        await expect(prisma.gameAssetVersion.update({ where: { id: d.id }, data: { state: 'APPROVED', decidedAt: new Date(), decidedSha256: d.sha256 } })).rejects.toThrow(/Unique constraint/);
    });
});

describe('who may', () => {
    it('nobody, where the tools are not offered: the same answer as for a page that does not exist', async () => {
        const kept = process.env.INKQUISITOR_EDITION;
        delete process.env.INKQUISITOR_EDITION;
        try {
            for (const work of [() => listGameAssets(ctx, game), () => createGameAsset(ctx, game, {}), () => getGameAsset(ctx, game, 'x')]) expect((await refusal(work())).status).toBe(404);
        } finally {
            process.env.INKQUISITOR_EDITION = kept;
        }
    });

    it('a reader reads and nobody but a full member who edits writes; another workspace finds nothing', async () => {
        const asset = await makeAsset(ctx, game);
        const v = await readyVersion(ctx, game, asset.id);
        const readerId = (await createBareUser()).id;
        await addMember(ctx.workspaceId, readerId, 'READER');
        const reader = workspaceCtx({ userId: readerId, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, 'READER');
        expect((await getGameAsset(reader, game, asset.id)).newest!.id).toBe(v.id);
        const writes = (who: WorkspaceRequestContext) => [
            () => createGameAsset(who, game, { elementId: asset.elementId }),
            () => updateGameAsset(who, game, asset.id, { baseVersion: 1, state: 'LOCKED' }),
            () => registerAssetVersion(who, game, asset.id, imported()),
            () => decideAssetVersion(who, game, asset.id, v.id, { decision: 'APPROVED', sha256: v.sha256 }),
        ];
        for (const write of writes(reader)) expect((await refusal(write())).status).toBe(403);
        const stranger = workspaceCtx(await createAccount());
        for (const work of [...writes(stranger), () => getGameAsset(stranger, game, asset.id), () => listGameAssets(stranger, game)]) expect((await refusal(work())).status).toBe(404);
        // An asset of another game of the author's own is not found through this one.
        const other = await makeGame(ctx);
        expect((await refusal(getGameAsset(ctx, other, asset.id))).status).toBe(404);
        expect((await refusal(decideAssetVersion(ctx, game, (await makeAsset(ctx, game)).id, v.id, { decision: 'REJECTED', sha256: v.sha256 }))).status).toBe(404);
    });
});

describe('when the bible entry goes', () => {
    it('the asset is put away and its versions stay, approved ones too; nothing new is made of it', async () => {
        const entry = await assetEntry(ctx, game, 'Lock keeper’s hut');
        const asset = await makeAsset(ctx, game, { elementId: entry });
        const v = await readyVersion(ctx, game, asset.id);
        await approve(asset.id, v);
        const w = await readyVersion(ctx, game, asset.id);
        await deleteElement(ctx, game, entry);
        const left = await getGameAsset(ctx, game, asset.id);
        expect(left.asset).toMatchObject({ elementId: null, state: 'RETIRED', version: 2 });
        expect([left.versions.length, left.approved!.id, left.approved!.outOfDate]).toEqual([2, v.id, null]);
        expect(await refusal(updateGameAsset(ctx, game, asset.id, { baseVersion: 2, state: 'DRAFT' }))).toEqual({ status: 409, reason: 'ASSET_RETIRED' });
        expect(await refusal(registerAssetVersion(ctx, game, asset.id, imported()))).toEqual({ status: 409, reason: 'ASSET_RETIRED' });
        expect(await refusal(approve(asset.id, w))).toEqual({ status: 409, reason: 'ASSET_RETIRED' });
        expect((await listGameAssets(ctx, game)).assets.find((a) => a.id === asset.id)!.versions).toEqual({ APPROVED: 1, CHECKED: 1 });
    });
});

describe('whoever writes', () => {
    let assetId: string;
    let v: VersionView;
    beforeAll(async () => {
        assetId = (await makeAsset(ctx, game)).id;
        v = await readyVersion(ctx, game, assetId);
    });
    const write = (data: Record<string, unknown>, id = v.id) => prisma.gameAssetVersion.update({ where: { id }, data });
    const now = new Date();

    it('what a version is made of does not change, and its state moves only as it may', async () => {
        for (const data of [{ licenceCode: 'own-work' }, { origin: 'LIBRARY' }, { number: 9 }, { recipeSha256: 'a'.repeat(64) }, { createdAt: now }]) await expect(write(data)).rejects.toThrow(/GAME_ASSET_VERSION_FIXED/);
        await expect(write({ state: 'REGISTERED', checkSetVersion: null })).rejects.toThrow(/GAME_ASSET_VERSION_STATE/);
        await expect(write({ state: 'SUPERSEDED', decidedAt: now, decidedSha256: 'a'.repeat(64) })).rejects.toThrow(/GAME_ASSET_VERSION_STATE/);
        await expect(prisma.gameAssetVersion.create({ data: { workspaceId: ctx.workspaceId, bookId: game, assetId, number: 77, manifest: 'x', origin: 'IMPORTED', state: 'CHECKED', checkSetVersion: 1 } })).rejects.toThrow(/GAME_ASSET_VERSION_STATE/);
    });

    it('an approval has its time, its hash and a licence', async () => {
        await expect(write({ state: 'APPROVED' })).rejects.toThrow(/GameAssetVersion_decision/);
        await expect(write({ state: 'APPROVED', decidedAt: now })).rejects.toThrow(/GameAssetVersion_decision/);
        const none = await readyVersion(ctx, game, assetId, { licence: null });
        await expect(write({ state: 'APPROVED', decidedAt: now, decidedSha256: 'a'.repeat(64) }, none.id)).rejects.toThrow(/GameAssetVersion_approved_has_licence/);
    });

    it('a decision is made once, and only its maker is cleared', async () => {
        const makerId = (await createBareUser()).id;
        await addMember(ctx.workspaceId, makerId, 'EDITOR');
        const maker = workspaceCtx({ userId: makerId, workspaceId: ctx.workspaceId, workspaceSlug: ctx.workspaceSlug }, 'EDITOR');
        const done = await decideAssetVersion(maker, game, assetId, v.id, { decision: 'APPROVED', sha256: v.sha256 });
        expect(done.manifest!.approval!.role).toBe('EDITOR');
        await expect(write({ decidedSha256: 'a'.repeat(64) })).rejects.toThrow(/GAME_ASSET_VERSION_DECIDED/);
        await expect(write({ decidedById: ctx.userId })).rejects.toThrow(/GAME_ASSET_VERSION_DECIDED/);
        await expect(write({ state: 'CHECKED', decidedAt: null, decidedSha256: null, decidedById: null })).rejects.toThrow(/GAME_ASSET_VERSION_/);
        await prisma.workspaceMembership.deleteMany({ where: { userId: makerId } });
        await prisma.user.delete({ where: { id: makerId } });
        expect(await prisma.gameAssetVersion.findUniqueOrThrow({ where: { id: v.id }, select: { state: true, decidedById: true } })).toEqual({ state: 'APPROVED', decidedById: null });
    });

    it('nobody deletes one but its game’s deletion, and a parent is of the same asset', async () => {
        await expect(runInWorkspaceContext(ctx, (db) => db.gameAssetVersion.deleteMany({ where: { id: v.id } }))).rejects.toThrow(/permission denied/);
        await expect(runInWorkspaceContext(ctx, (db) => db.gameAsset.deleteMany({ where: { id: assetId } }))).rejects.toThrow(/permission denied/);
        const other = await makeAsset(ctx, game);
        await expect(prisma.gameAssetVersion.create({ data: { workspaceId: ctx.workspaceId, bookId: game, assetId: other.id, number: 1, manifest: 'x', origin: 'EDITED', parentId: v.id } })).rejects.toThrow(/Foreign key constraint/);
        await expect(prisma.gameAssetVersion.create({ data: { workspaceId: ctx.workspaceId, bookId: game, assetId: other.id, number: 1, manifest: 'x', origin: 'EDITED' } })).rejects.toThrow(/GameAssetVersion_edited_has_parent/);
        await expect(prisma.gameAssetVersion.create({ data: { workspaceId: ctx.workspaceId, bookId: game, assetId: other.id, number: 1, manifest: 'x', origin: 'IMPORTED', aiCallId: 'call_1' } })).rejects.toThrow(/GameAssetVersion_call_of_generated/);
    });

    it('an asset with no entry is put away, a profile is known and one an engine, and a key is a key', async () => {
        const { assetId: row } = await seedAssetRows(ctx, game, 'whoever');
        const asset = (data: Record<string, unknown>) => prisma.gameAsset.update({ where: { id: row }, data });
        await expect(asset({ state: 'DRAFT' })).rejects.toThrow(/GameAsset_has_entry_or_is_retired/);
        for (const targetProfiles of [['web'], ['unreal-desktop', 'unreal-desktop-nanite'], ['unity-desktop-urp', 'unity-desktop-urp']]) await expect(asset({ targetProfiles })).rejects.toThrow(/GameAsset_target_profiles/);
        for (const key of ['Mill', '../mill', 'mill_', 'm'.repeat(49)]) await expect(asset({ key })).rejects.toThrow(/GameAsset_key_shape/);
    });
});
