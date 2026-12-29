import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

/**
 * A game project in a browser (12.1, D74), on the server Playwright starts with `GAME=on`: the author chooses "A game"
 * in the dialog, the project says it is one wherever its title is listed, its script takes the manuscript's place, and
 * the pages a game does not have are the 404 a missing page is, while a book beside it has them all.
 */
test('make a game, find it marked as one, and find none of the pages a game does not have', async ({ page }) => {
    test.setTimeout(90_000);
    const slug = await signUp(page);
    const main = page.getByRole('main');
    const novel = ((await (await page.request.post(`/api/w/${slug}/books`, { data: { title: 'A Novel' } })).json()) as { book: { id: string } }).book;

    await page.goto(`/w/${slug}/books`);
    await main.locator('#create-book').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: /^A game/ }).click();
    await dialog.locator('#create-book-title').fill('The Lamp Keeper');
    await dialog.locator('#create-book-submit').click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/books/(?!${novel.id})[a-z0-9]+$`));
    const game = page.url().split('/').pop()!;

    // Its home: the badge, the script, and no way to the two pages it has not got.
    await expect(main.getByText('Game', { exact: true })).toBeVisible();
    await expect(main.getByRole('link', { name: 'Script' })).toBeVisible();
    await expect(main.locator('#book-readiness, #book-materials')).toHaveCount(0);

    // Its board (12.4): its own kinds, then the story's.
    await expect(main.getByRole('heading', { level: 2, name: 'The game', exact: true })).toBeVisible();
    await expect(main.getByRole('heading', { level: 2, name: 'The story', exact: true })).toBeVisible();
    await expect(main.getByTestId('board-group-game').getByRole('heading', { level: 3 })).toHaveCount(11);
    await expect(main.getByTestId('board-group-story').getByRole('heading', { level: 3 })).not.toHaveCount(0);
    for (const area of ['readiness', 'materials']) {
        expect([area, (await page.goto(`/w/${slug}/books/${game}/${area}`))?.status()]).toEqual([area, 404]);
        expect([area, (await page.goto(`/w/${slug}/books/${novel.id}/${area}`))?.status()]).toEqual([area, 200]);
    }

    // Working on an engine project is the desktop application's (13.2): here there is no page and no link to one.
    expect((await page.goto(`/w/${slug}/books/${game}/engine`))?.status()).toBe(404);
    expect((await page.goto(`/w/${slug}/settings/tools`))?.status()).toBe(404);
    await page.goto(`/w/${slug}/settings`);
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(main.locator('#settings-tools')).toHaveCount(0);
    await page.goto(`/w/${slug}/books/${game}`);
    await expect(main.locator('#book-exports')).toBeVisible();
    await expect(main.locator('#book-engine')).toHaveCount(0);

    await page.goto(`/w/${slug}/books/${game}/manuscript`);
    await expect(main.getByRole('heading', { level: 1, name: 'Script' })).toBeVisible();
    await expect(main.locator('#manuscript-import')).toHaveCount(0);

    // Its exports: the script's two, the bible's two and the spec's two (12.4), and no cover. A book has no spec.
    const kinds = dialog.getByRole('radiogroup').first().getByRole('radio');
    await page.goto(`/w/${slug}/books/${game}/exports`);
    await main.locator('#exports-new').click();
    await expect(kinds).toHaveCount(6);
    for (const kind of ['MANUSCRIPT_DOCX', 'MANUSCRIPT_MARKDOWN', 'BIBLE_MARKDOWN', 'BIBLE_PDF', 'GAME_SPEC_JSON', 'GAME_SPEC_MARKDOWN']) await expect(dialog.locator(`#export-kind-${kind}`)).toBeVisible();
    await expect(page.locator('#exports-cover')).toHaveCount(0);
    await page.goto(`/w/${slug}/books/${novel.id}/exports`);
    await main.locator('#exports-new').click();
    await expect(kinds).toHaveCount(6);
    await expect(dialog.locator('[id^="export-kind-GAME_SPEC"]')).toHaveCount(0);

    // In the list, one badge: the game's.
    await page.goto(`/w/${slug}/books`);
    await expect(main.getByRole('row', { name: /The Lamp Keeper/ })).toContainText('Game');
    await expect(main.getByRole('row', { name: /A Novel/ })).not.toContainText('Game');
});
