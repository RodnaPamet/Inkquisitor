import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { signUp } from '../../e2e/helpers';
import { expectNoAxeViolations } from '../../helpers/axe-page';

/**
 * A level's Layout tab in a browser (Phase 14.3), on the local edition's production build: a level with no size is given the
 * offered one, a rule is written with the keyboard alone and worked out, a rule that cannot hold is said not to, and what is
 * not saved is asked about before a link leaves. Then it is asked to be built, in a folder on this disk: only once the author
 * says it is built without the rule that does not hold, and the stand-in the tool host has here answers that it builds none.
 * axe on each state. What Blender builds is `tests/blender/`'s, and the way there `tests/integration/level-builds.test.ts`'s.
 */
async function posted(page: Page, url: string, data: object): Promise<string> {
    const res = await page.request.post(url, { data });
    expect([res.status(), res.ok() ? '' : await res.text()]).toEqual([201, '']);
    const body = (await res.json()) as { book?: { id: string }; element?: { id: string } };
    return (body.book ?? body.element)!.id;
}
async function tabTo(page: Page, target: Locator): Promise<void> {
    for (let i = 0; i < 150; i++) {
        if (await target.evaluate((el) => el === document.activeElement)) return;
        await page.keyboard.press('Tab');
    }
    throw new Error('Tab never reached it');
}
/** Pick one from a chooser with keys alone. */
async function choose(page: Page, label: string, option: string): Promise<void> {
    await tabTo(page, page.getByRole('combobox', { name: new RegExp(`^${label}`) }));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('option', { name: option, exact: true })).toBeVisible();
    await page.keyboard.type(option);
    await expect(page.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('option')).toHaveCount(0);
}

let folder: string;
test.beforeEach(() => {
    folder = path.join(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'inkq-level-'))), 'Tower models');
    mkdirSync(folder);
});
test.afterEach(() => rmSync(path.dirname(folder), { recursive: true, force: true }));

test('a level is laid out, asked a rule by keyboard, and says what could not hold', async ({ page }) => {
    test.setTimeout(120_000);
    const slug = await signUp(page);
    const main = page.getByRole('main');
    const game = await posted(page, `/api/w/${slug}/books`, { title: 'The Drowned Tower', medium: 'GAME' });
    const api = `/api/w/${slug}/books/${game}`;
    const cellar = await posted(page, `${api}/elements`, { kind: 'LEVEL', name: 'The cellar' });
    const lampRoom = await posted(page, `${api}/elements`, { kind: 'LEVEL', name: 'The lamp room' });
    const mira = await posted(page, `${api}/elements`, { kind: 'CHARACTER', name: 'Mira Vale' });
    expect((await page.request.post(`${api}/relations`, { data: { fromElementId: cellar, type: 'leads_to', toElementId: lampRoom } })).status()).toBe(201);

    // A character has no layout.
    await page.goto(`/w/${slug}/books/${game}/elements/${mira}`);
    await expect(main.getByRole('tab', { name: 'History' })).toBeVisible();
    await expect(main.getByRole('tab', { name: 'Layout' })).toHaveCount(0);

    await page.goto(`/w/${slug}/books/${game}/elements/${cellar}`);
    await main.getByRole('tab', { name: 'Layout' }).click();
    await expect(main.getByTestId('layout-size')).toBeVisible();
    await expectNoAxeViolations(page, 'a level with no size');
    await main.getByRole('button', { name: 'Use 20 x 20 x 4 m' }).click();
    await main.getByRole('button', { name: 'Make a layout of this size' }).click();
    const badge = main.getByTestId('layout-badge');
    await expect(badge).toHaveText('Every rule that must hold holds');
    await expect(main.getByRole('img', { name: /^The level from above/ })).toBeVisible();
    await expect(main.getByTestId('layout-thing').filter({ hasText: 'Door: The lamp room' })).toBeVisible();
    await expectNoAxeViolations(page, 'a layout');

    // By keyboard alone: a rule, and the save that works it out.
    await choose(page, 'The first thing', 'Door: The lamp room');
    await choose(page, 'How it stands', 'is far from');
    await tabTo(page, main.getByLabel('Metres'));
    await page.keyboard.type('5');
    await choose(page, 'The second thing', 'Where play begins');
    await tabTo(page, main.getByRole('button', { name: 'Add the rule' }));
    await page.keyboard.press('Enter');
    const rules = main.getByTestId('layout-rule');
    await expect(rules).toHaveText(/^Door: The lamp room is at least 5 m from Where play begins, must/);
    await expect(badge).toHaveText('Changed, not worked out yet');
    await expectNoAxeViolations(page, 'changes that are not saved');

    // A link away asks, and staying keeps them.
    page.once('dialog', (d) => void d.dismiss());
    await page.getByRole('link', { name: 'The Drowned Tower', exact: true }).click();
    await expect(badge).toHaveText('Changed, not worked out yet');

    await main.locator('#layout-save').focus();
    await page.keyboard.press('Enter');
    await expect(badge).toHaveText('Every rule that must hold holds');
    await expect(rules).toContainText('Holds.');

    // One that cannot hold beside the first.
    await choose(page, 'The first thing', 'Door: The lamp room');
    await choose(page, 'How it stands', 'is near');
    await tabTo(page, main.getByLabel('Metres'));
    await page.keyboard.type('1');
    await choose(page, 'The second thing', 'Where play begins');
    await main.getByRole('button', { name: 'Add the rule' }).click();
    await main.locator('#layout-save').click();
    await expect(badge).toHaveText('Partly worked out');
    await expect(main.getByTestId('layout-unmet').getByRole('listitem')).toHaveCount(1);
    await expectNoAxeViolations(page, 'a rule that cannot hold');

    // It is there when the page is opened again.
    await page.reload();
    await main.getByRole('tab', { name: 'Layout' }).click();
    await expect(rules).toHaveCount(2);
    await expect(badge).toHaveText('Partly worked out');

    // Building it: a folder first, and then the author's word that it is built without what does not hold.
    const panel = main.getByTestId('layout-build');
    await expect(panel).toContainText('No Blender project folder is linked to this game yet.');
    expect((await page.request.post(`${api}/engine/projects`, { data: { tool: 'BLENDER', rootPath: folder } })).status()).toBe(201);
    await page.reload();
    await main.getByRole('tab', { name: 'Layout' }).click();
    await expect(panel).toContainText(folder);
    const plan = panel.getByRole('button', { name: 'Plan the build' });
    await expect(plan).toBeDisabled();
    await expect(panel.getByTestId('layout-build-anyway')).toContainText('This does not hold:');
    await tabTo(page, panel.getByRole('checkbox', { name: 'Build it anyway' }));
    await page.keyboard.press('Space');
    await expectNoAxeViolations(page, 'a level that may be built');
    await tabTo(page, plan);
    await page.keyboard.press('Enter');
    await expect(panel).toContainText('It was not built. The tool cannot do this.', { timeout: 30_000 });
});
