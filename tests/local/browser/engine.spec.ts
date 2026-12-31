import { expect, test, type Locator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { signUp } from '../../e2e/helpers';
import { expectNoAxeViolations } from '../../helpers/axe-page';

/**
 * The Engine page in a browser (Phase 13.2, D77), on the local edition's production build with the tool host beside it:
 * a folder on this disk is linked, a trial run is started, its one file and its build are approved, and both are read
 * back; then the author goes back to the copy from before it (13.3). Then what the author allowed is in the folder. axe on each state, and the decision by keyboard alone.
 */
let folder: string;
test.beforeEach(() => {
    folder = path.join(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'inkq-engine-'))), 'The Tower');
    mkdirSync(folder);
});
test.afterEach(() => rmSync(path.dirname(folder), { recursive: true, force: true }));

async function make(page: Page, slug: string, title: string, medium: 'GAME' | 'BOOK'): Promise<string> {
    const res = await page.request.post(`/api/w/${slug}/books`, { data: { title, medium } });
    expect(res.status()).toBe(201);
    return ((await res.json()) as { book: { id: string } }).book.id;
}
async function tabTo(page: Page, target: Locator): Promise<void> {
    for (let i = 0; i < 80; i++) {
        if (await target.evaluate((el) => el === document.activeElement)) return;
        await page.keyboard.press('Tab');
    }
    throw new Error('Tab never reached it');
}

test('link a folder, approve a plan by keyboard, and see it done once it was read back', async ({ page }) => {
    test.setTimeout(180_000);
    const slug = await signUp(page);
    const main = page.getByRole('main');
    const novel = await make(page, slug, 'A Novel', 'BOOK');
    const game = await make(page, slug, 'The Drowned Tower', 'GAME');
    const mira = await page.request.post(`/api/w/${slug}/books/${game}/elements`, { data: { kind: 'CHARACTER', name: 'Mira Vale' } });
    expect([mira.status(), mira.ok() ? '' : await mira.text()]).toEqual([201, '']);

    expect((await page.goto(`/w/${slug}/books/${novel}/engine`))?.status()).toBe(404);
    await page.goto(`/w/${slug}/books/${novel}`);
    await expect(main.locator('#book-exports')).toBeVisible();
    await expect(main.locator('#book-engine')).toHaveCount(0);
    await page.goto(`/w/${slug}/books/${game}`);
    await main.locator('#book-engine').click();
    await expect(main.getByRole('heading', { level: 1, name: 'Engine' })).toBeVisible();
    await expectNoAxeViolations(page, 'nothing linked');

    await main.locator('#engine-path').fill(`${folder}/`);
    await main.locator('#engine-link').click();
    const project = main.getByTestId('engine-project');
    await expect(project).toContainText(folder);
    await expect(project.getByText('Linked', { exact: true })).toBeVisible({ timeout: 20_000 });
    expect(readdirSync(path.join(folder, '.inkquisitor')).sort()).toEqual(['.gitignore', 'local', 'project.json']);
    expect(readFileSync(path.join(folder, '.inkquisitor/project.json'), 'utf8')).not.toContain('Tower');

    await project.getByRole('button', { name: 'Start a trial run' }).click();
    const status = main.getByTestId('engine-run-status');
    await expect(status).toHaveText('Waiting for you', { timeout: 20_000 });
    // The one file it writes: a copy of the project is kept first, and its size is part of the question.
    const file = main.getByTestId('engine-call-2');
    await expect(file).toContainText('A copy of the project is kept first');
    await expectNoAxeViolations(page, 'a change to decide');
    await file.getByRole('button', { name: 'Approve' }).click();
    await expect(file.getByTestId('engine-call-status')).toHaveText('Done, and read back', { timeout: 20_000 });
    expect(existsSync(path.join(folder, 'inkquisitor-trial.txt'))).toBe(true);
    const plan = main.getByTestId('engine-call-3');
    await expect(plan).toContainText('Building runs code that is already in your project');
    await expectNoAxeViolations(page, 'a plan to decide');

    // From the run's own heading, by Tab: the refusal comes first.
    const approve = plan.getByRole('button', { name: 'Approve' });
    await tabTo(page, plan.getByRole('button', { name: 'Refuse' }));
    await page.keyboard.press('Tab');
    await expect(approve).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(status).toHaveText('Done', { timeout: 20_000 });
    await expect(plan.getByTestId('engine-call-status')).toHaveText('Done, and read back');
    await expectNoAxeViolations(page, 'a run that is done');

    // The way back: what it would do is shown, a file changed since is asked about, and nothing moves until the yes.
    writeFileSync(path.join(folder, 'inkquisitor-trial.txt'), 'my own words');
    const copy = main.getByTestId('engine-copy').filter({ hasText: 'Before step 2' });
    await copy.getByRole('button', { name: 'See what going back would do' }).click();
    const choice = copy.getByRole('radiogroup', { name: 'inkquisitor-trial.txt' });
    await expect(choice).toBeVisible({ timeout: 20_000 });
    await expectNoAxeViolations(page, 'what going back would do');
    const go = copy.getByRole('button', { name: 'Go back to this copy' });
    await expect(go).toBeDisabled();
    expect(readFileSync(path.join(folder, 'inkquisitor-trial.txt'), 'utf8')).toBe('my own words');
    await tabTo(page, choice.getByRole('radio').first());
    const away = choice.getByRole('radio', { name: 'Take it away' });
    await page.keyboard.press('ArrowRight');
    // The group moves the focus a moment after the key.
    await expect(away).toBeFocused();
    await page.keyboard.press('Space');
    await expect(away).toBeChecked();
    await tabTo(page, go);
    await page.keyboard.press('Enter');
    await expect(copy.getByText('The project is as this copy has it.')).toBeVisible({ timeout: 20_000 });
    expect(existsSync(path.join(folder, 'inkquisitor-trial.txt'))).toBe(false);
    await expectNoAxeViolations(page, 'gone back');

    // The two permissions, one after the other, and what they put there.
    await project.getByRole('checkbox', { name: 'The files that name things' }).click();
    await expect.poll(() => existsSync(path.join(folder, '.inkquisitor/spec')), { timeout: 20_000 }).toBe(true);
    await project.getByRole('checkbox', { name: 'The bible, a file for each entry' }).click();
    await project.getByRole('button', { name: 'Write the bible now' }).click();
    await expect(project.getByText(/^Written \d/)).toBeVisible({ timeout: 20_000 });
    expect(readFileSync(path.join(folder, '.inkquisitor/bible/character/mira-vale.md'), 'utf8')).toContain('Mira Vale');

    await project.getByRole('button', { name: 'Let go' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('None of your files is touched');
    await expectNoAxeViolations(page, 'the question before letting go');
    await dialog.getByRole('button', { name: 'Let go' }).click();
    await expect(main.getByText('No folder is linked yet.')).toBeVisible();
    expect(existsSync(path.join(folder, '.inkquisitor/project.json'))).toBe(true);
});

test('what Git says of the project waits for the author’s word (13.6)', async ({ page }) => {
    test.setTimeout(90_000);
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Author', '-c', 'user.email=author@example.com', ...args], { cwd: folder });
    writeFileSync(path.join(folder, 'level.txt'), 'one');
    git('init', '-q', '-b', 'main');
    git('add', '.');
    git('commit', '-q', '-m', 'one');
    writeFileSync(path.join(folder, 'level.txt'), 'two');
    const index = readFileSync(path.join(folder, '.git/index'));

    const slug = await signUp(page);
    const main = page.getByRole('main');
    const game = await make(page, slug, 'The Drowned Tower', 'GAME');
    await page.goto(`/w/${slug}/books/${game}/engine`);
    await main.locator('#engine-path').fill(folder);
    await main.locator('#engine-link').click();
    const said = main.getByTestId('engine-version-control');
    await expect(said).toContainText('Git', { timeout: 20_000 });
    await expect(said).not.toContainText('branch main');
    await expectNoAxeViolations(page, 'the question about the project’s files');

    await said.getByRole('checkbox', { name: 'I trust the files of this project' }).click();
    await expect(said).toContainText('Git, branch main, 1 file changed since your last commit', { timeout: 60_000 });
    await expect(said).toContainText('Locks are not checked.');
    await said.getByText('Show 1 of 1').first().click();
    await expect(said).toContainText('level.txt');
    await expectNoAxeViolations(page, 'what Git says');
    expect(readFileSync(path.join(folder, '.git/index')).equals(index)).toBe(true);

    // The yes named a mark. It is there while a copy leans on that commit, the page says so, and a no takes it away.
    const marks = () => git('for-each-ref', 'refs/inkquisitor/pin').toString().split('\n').filter(Boolean).length;
    git('checkout', '-q', '--', '.');
    expect(marks()).toBe(0);
    await main.getByRole('button', { name: 'Start a trial run' }).click();
    const file = main.getByTestId('engine-call-2');
    await file.getByRole('button', { name: 'Approve' }).click({ timeout: 20_000 });
    await expect(file.getByTestId('engine-call-status')).toHaveText('Done, and read back', { timeout: 20_000 });
    await expect(main.getByTestId('engine-copy')).toContainText('Git keeps them for this copy');
    expect(marks()).toBe(1);
    await main.getByTestId('engine-call-3').getByRole('button', { name: 'Refuse' }).click({ timeout: 20_000 });
    const trust = said.getByRole('checkbox', { name: 'I trust the files of this project' });
    await expect(trust).toBeEnabled({ timeout: 20_000 });
    await trust.click();
    await expect.poll(marks, { timeout: 20_000 }).toBe(0);
});
