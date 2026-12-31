/**
 * PHASE 14 AT ITS BOUNDS (Phase 14.H, item 10). Work and statements are counted; only peak memory is measured.
 *
 *   - A game with 500 assets, each with an approved version: the Assets page reads the same number of statements as a game
 *     with 10 (its list is cut at `ASSETS_PER_GAME_LISTED_MAX` and says so), and the credits read a page of 100 versions in
 *     a statement, so their count grows by one a hundred, and every approved asset is in the file.
 *   - A model of 5,000,000 triangles, the bound: its claims are read from its JSON alone (bytes counted), and it is measured
 *     by the checks' own worker in a process of its own, whose peak memory is held under the worker's own bound. One
 *     triangle-row past the bound is refused before anything opens it.
 *   - A layout at every bound at once is `tests/unit/game/layout/solve.test.ts` ("at every bound at once"), by its steps.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { exportAssetCredits } from '@/app-layer/usecases/asset-credits';
import { getAssetsPage } from '@/app-layer/usecases/asset-page';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { prisma } from '@/lib/db';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { PREFILTER_BOUNDS } from '@/lib/game/asset/check-limits';
import { CHECK_WORKER } from '@/lib/game/asset/checks/run';
import { prefilterGlb } from '@/lib/game/asset/prefilter';
import { assetManifestForStorage } from '@/lib/game/asset/storage';
import { ASSETS_PER_GAME_LISTED_MAX } from '@/lib/game/asset/vocabulary';
import { runInLocalLane } from '../helpers/edition';
import { manifestOf } from '../helpers/game-assets';
import { counted, groundGlb } from '../helpers/glb';
import { countStatements } from '../helpers/statement-count';
import { makeGame } from '../helpers/tool-runs';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

jest.setTimeout(300_000);
runInLocalLane();
let ctx: WorkspaceRequestContext;
beforeAll(async () => {
    ctx = workspaceCtx(await createAccount());
});
afterAll(() => prisma.$disconnect());

/** A game with `n` assets, each with one approved version: the rows as the usecases leave them, written in one go. */
async function gameWith(n: number): Promise<string> {
    const game = await makeGame(ctx, `Assets ${n}`);
    const { workspaceId } = ctx;
    await runInWorkspaceContext(ctx, async (db) => {
        for (let i = 0; i < n; i++) {
            const key = `thing_${String(i).padStart(4, '0')}`;
            const asset = await db.gameAsset.create({ data: { workspaceId, bookId: game, key, assetType: 'prop', targetProfiles: [], state: 'RETIRED' } });
            await db.gameAssetVersion.create({ data: { workspaceId, bookId: game, assetId: asset.id, number: 1, manifest: assetManifestForStorage(manifestOf({ assetId: asset.id, key, targetProfiles: [] })), origin: 'IMPORTED', licenceCode: 'cc-by-4.0' } });
        }
    });
    // each move the states allow, for every version at once (the trigger holds every row to it)
    await prisma.$executeRaw`UPDATE "GameAssetVersion" SET "state" = 'CHECKING' WHERE "bookId" = ${game}`;
    await prisma.$executeRaw`UPDATE "GameAssetVersion" SET "state" = 'CHECKED', "checkSetVersion" = 1 WHERE "bookId" = ${game}`;
    await prisma.$executeRaw`UPDATE "GameAssetVersion" SET "state" = 'APPROVED', "decidedAt" = now(), "decidedSha256" = ${'a'.repeat(64)} WHERE "bookId" = ${game}`;
    return game;
}

describe('a game with 500 assets', () => {
    it('the Assets page reads as many statements as one with 10; the credits one a hundred more, and name every approved asset', async () => {
        const [small, large] = [await gameWith(10), await gameWith(500)];
        const page = async (game: string) => countStatements(() => getAssetsPage(ctx, game));
        const [a, b] = [await page(small), await page(large)];
        expect(b.count).toBe(a.count);
        expect([a.result.list.assets.length, a.result.list.truncated]).toEqual([10, false]);
        expect([b.result.list.assets.length, b.result.list.truncated]).toEqual([ASSETS_PER_GAME_LISTED_MAX, true]);

        const credits = async (game: string) => countStatements(() => exportAssetCredits(ctx, game));
        const [c, d] = [await credits(small), await credits(large)];
        // a page of 100 versions is one read in a transaction of its own (its opening, its settings, the read, its close):
        // 1 page for 10, 6 for 500 (the last finds the end), so the count is the same for every page and grows by pages alone
        const perPage = (d.count - c.count) / 5;
        expect(Number.isInteger(perPage) && perPage > 0 && perPage <= 8).toBe(true);
        const text = d.result.bytes.toString('utf8');
        for (let i = 0; i < 500; i++) expect(text).toContain(`### thing\\_${String(i).padStart(4, '0')}`);
        expect(text).not.toMatch(/left out/i);
    });
});

describe('a model of 5,000,000 triangles', () => {
    let folder: string;
    beforeAll(() => (folder = mkdtempSync(path.join(tmpdir(), 'ink-scale-'))));
    afterAll(() => rmSync(folder, { recursive: true, force: true }));

    it('is read from its claims alone, and measured within the worker’s own memory bound', () => {
        // 1,581 × 1,581 squares of two triangles: 4,999,122, the most a square ground can have under the bound
        const model = groundGlb(1_581);
        const read = counted(model);
        const claims = prefilterGlb(read, PREFILTER_BOUNDS);
        expect(claims).toMatchObject({ ok: true, facts: { triangles: 4_999_122 } });
        expect(read.bytesRead()).toBeLessThan(64 * 1024);

        const file = path.join(folder, 'ground.glb');
        writeFileSync(file, model);
        const said = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', path.join(__dirname, '../helpers/measure-peak.ts'), file], { encoding: 'utf8', maxBuffer: 1024 * 1024 })) as { ok: boolean; triangles: number; peakMiB: number };
        expect([said.ok, said.triangles]).toEqual([true, 4_999_122]);
        expect(said.peakMiB).toBeLessThan(CHECK_WORKER.memoryMb);
    });

    it('one row of squares more is refused before anything opens it', () => {
        const read = counted(groundGlb(1_582));
        expect(prefilterGlb(read, PREFILTER_BOUNDS)).toMatchObject({ ok: false, reason: 'TOO_MANY_TRIANGLES' });
        expect(read.bytesRead()).toBeLessThan(64 * 1024);
    });
});
