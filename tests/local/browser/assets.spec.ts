import { expect, test, type Locator, type Page } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { signUp } from '../../e2e/helpers';
import { sha256Of } from '@/lib/tools/command';
import { crateGlb } from '../../helpers/asset-files';
import { expectNoAxeViolations } from '../../helpers/axe-page';
import { claiming } from '../../helpers/glb';

/**
 * The Assets page in a browser (Phase 14.1, D77), on the local edition's production build with the tool host beside it: a
 * GLB on this disk is named by its path, copied, checked in a worker, and approved, a share-alike licence asking its one
 * sentence first; one that claims too much is refused before it is opened. axe on each state; the files are added and the
 * decision is made by keyboard alone.
 */
let folder: string;
test.beforeEach(() => {
    folder = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'inkq-assets-')));
});
test.afterEach(() => rmSync(folder, { recursive: true, force: true }));

async function made(page: Page, url: string, data: unknown): Promise<string> {
    const res = await page.request.post(url, { data });
    expect([url, res.status()]).toEqual([url, 201]);
    const body = (await res.json()) as { book?: { id: string }; element?: { id: string } };
    return (body.book ?? body.element)!.id;
}
async function tabTo(page: Page, target: Locator): Promise<void> {
    for (let i = 0; i < 80; i++) {
        if (await target.evaluate((el) => el === document.activeElement)) return;
        await page.keyboard.press('Tab');
    }
    throw new Error('Tab never reached it');
}

test('name a file, see it checked, and approve it by keyboard once its licence was read', async ({ page }) => {
    test.setTimeout(180_000);
    const crate = path.join(folder, 'my crate.glb');
    writeFileSync(crate, crateGlb());
    const slug = await signUp(page);
    const main = page.getByRole('main');
    const novel = await made(page, `/api/w/${slug}/books`, { title: 'A Novel' });
    const game = await made(page, `/api/w/${slug}/books`, { title: 'The Drowned Tower', medium: 'GAME' });
    await made(page, `/api/w/${slug}/books/${game}/elements`, { kind: 'ASSET', name: 'Crate', fields: [{ key: 'asset_type', value: 'prop' }, { key: 'height_metres', value: 1 }, { key: 'triangle_limit', value: 100 }] });

    expect((await page.goto(`/w/${slug}/books/${novel}/assets`))?.status()).toBe(404);
    await page.goto(`/w/${slug}/books/${game}`);
    await main.locator('#book-assets').click();
    await expect(main.getByRole('heading', { level: 1, name: 'Assets' })).toBeVisible();
    await expect(main.locator('#assets-not-encrypted')).toContainText('not encrypted on disk');
    await expectNoAxeViolations(page, 'nothing planned');

    // What it is for, by keyboard.
    await tabTo(page, main.getByRole('button', { name: 'Start on its files: Crate' }));
    await page.keyboard.press('Enter');
    await expect(main.getByRole('heading', { level: 2, name: 'crate' })).toBeFocused();
    const nanite = main.getByRole('radio', { name: 'Unreal Engine, desktop, with Nanite' });
    await tabTo(page, main.getByRole('radiogroup', { name: 'Unreal Engine' }).getByRole('radio', { checked: true }));
    await page.keyboard.press('ArrowRight');
    await expect(nanite).toBeFocused();
    await page.keyboard.press('Space');
    await expect(nanite).toBeChecked();
    await tabTo(page, main.locator('#asset-plan-save'));
    await page.keyboard.press('Enter');
    await expect(main.locator('#asset-plan-save')).toBeDisabled();
    await expectNoAxeViolations(page, 'a plan, and no file');

    // The file, and where it came from.
    const add = main.getByRole('form', { name: 'Add files' });
    await tabTo(page, add.getByLabel('Where it is'));
    await page.keyboard.type(crate);
    await tabTo(page, add.getByRole('combobox', { name: 'Licence: Choose' }));
    await page.keyboard.press('Enter');
    await page.keyboard.type('ShareAlike 4.0');
    await expect(page.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(add.getByRole('combobox', { name: 'Licence: Creative Commons Attribution-ShareAlike 4.0' })).toBeVisible();
    await tabTo(page, add.getByLabel('Who made it'));
    await page.keyboard.type('A Maker');
    await tabTo(page, add.getByLabel('Address of the page you got it from'));
    await page.keyboard.type('https://models.example/crate');
    await tabTo(page, add.getByRole('button', { name: 'Add these files' }));
    await page.keyboard.press('Enter');

    const state = main.getByTestId('asset-version-state');
    await expect(state).toHaveText('Waiting for you', { timeout: 60_000 });
    const version = main.getByTestId('asset-version');
    await expect(version.getByTestId('engine-verdict-unreal')).toContainText('Ready');
    await expect(version.getByTestId('check-round_trip')).toContainText('Not checked');
    await expect(version).toContainText('engine-unreal/crate.glb');
    const kept = path.join(process.env.LOCAL_E2E_APP_DATA!, 'projects', game, 'blobs', 'sha256', sha256Of(crateGlb()).slice(0, 2), sha256Of(crateGlb()));
    expect(readFileSync(kept).equals(readFileSync(crate))).toBe(true);
    await expectNoAxeViolations(page, 'a version to decide');

    const decision = main.getByTestId('asset-decision');
    const box = decision.getByRole('checkbox', { name: /^If you change this asset and give the changed copy to anyone/ });
    const approve = decision.getByRole('button', { name: 'Approve' });
    await expect(box).not.toBeChecked();
    await expect(approve).toBeDisabled();
    await tabTo(page, box);
    await page.keyboard.press('Space');
    await tabTo(page, approve);
    await page.keyboard.press('Enter');
    await expect(state).toHaveText('Approved');
    await expectNoAxeViolations(page, 'approved');

    // Made ready for its engine (14.4): opened by keyboard, and with no Blender folder linked it says what is needed.
    const ready = main.getByTestId('asset-prepare');
    await tabTo(page, ready.getByRole('button', { name: 'Choose what to do' }));
    await page.keyboard.press('Enter');
    await expect(ready).toContainText('no Blender folder is linked');
    await expect(ready.getByRole('link', { name: 'Open the Engine page' })).toBeVisible();
    await expectNoAxeViolations(page, 'what making it ready needs');

    // One that claims two thousand million triangles in a few bytes: refused by its claims, and nothing of it is kept.
    const bomb = path.join(folder, 'bomb.glb');
    writeFileSync(bomb, claiming(2_000_000_000));
    await add.getByLabel('Where it is').fill(bomb);
    await add.getByRole('radio', { name: 'It is a changed copy of a version here' }).click();
    await add.getByRole('button', { name: 'Add these files' }).click();
    const ask = main.getByTestId('asset-ask');
    await expect(ask).toContainText('It claims more triangles than can be read here.', { timeout: 60_000 });
    await expect(add.getByLabel('Where it is')).toHaveValue(bomb);
    await expect(state).toHaveText('Approved');
    expect(existsSync(crate)).toBe(true);
    await expectNoAxeViolations(page, 'a file that was not taken in');
});
