import { expect, test } from '@playwright/test';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { signUp } from '../../e2e/helpers';
import { expectNoAxeViolations } from '../../helpers/axe-page';

/**
 * The Tools page in a browser (Phase 13.4, D77), on the local edition's production build with the tool host beside it: it is
 * reached from Settings, the host really looks round this computer, and a program the author names is started once to
 * say its version, found, turned off, and found missing after its file is gone. The program is a small one of ours.
 */
let folder: string;
test.beforeEach(() => {
    folder = path.join(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'inkq-tools-'))), 'My tools');
    mkdirSync(folder);
});
test.afterEach(() => rmSync(path.dirname(folder), { recursive: true, force: true }));

test('look round, choose a program, turn it off, and see it gone', async ({ page }) => {
    test.setTimeout(120_000);
    const program = path.join(folder, 'blender');
    writeFileSync(program, '#!/bin/sh\necho "Blender 9.8.7"\n');
    chmodSync(program, 0o755);
    const slug = await signUp(page);
    const main = page.getByRole('main');
    await page.goto(`/w/${slug}/settings`);
    await main.locator('#settings-tools').click();
    await expect(main.getByRole('heading', { level: 1, name: 'Tools' })).toBeVisible();
    const state = main.locator('#tools-look-state');
    await expect(state).toHaveText(/^Last looked/, { timeout: 60_000 });
    await expect(main.getByText(/Found does not mean licensed/)).toBeVisible();
    await expectNoAxeViolations(page, 'after the first look');

    // By keyboard: the dialog, the path, and Enter.
    const blender = main.getByTestId('tool-BLENDER');
    await blender.getByRole('button', { name: 'Choose it myself: Blender' }).focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expectNoAxeViolations(page, 'choosing a program');
    await dialog.getByLabel('Path of the program').focus();
    await page.keyboard.type(program);
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    const row = blender.getByTestId('tool-program').filter({ hasText: program });
    await expect(row.getByText('9.8.7', { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(row.getByText('You chose it')).toBeVisible();
    await expect(row.getByText('Found', { exact: true })).toBeVisible();
    await expectNoAxeViolations(page, 'a program that was found');

    await row.getByRole('button', { name: 'Turn off Blender 9.8.7' }).click();
    await expect(row.getByText('Turned off by you')).toBeVisible();
    await row.getByRole('button', { name: 'Turn on again: Blender 9.8.7' }).click();
    await expect(row.getByText('Turned off by you')).toHaveCount(0);
    await expect(state).toHaveText(/^Last looked/, { timeout: 60_000 });

    rmSync(program);
    await main.getByRole('button', { name: 'Look again' }).click();
    await expect(row.getByText('Not found', { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(row.getByText('There is no such file there now.')).toBeVisible();
    await expectNoAxeViolations(page, 'a program that is gone');
});
