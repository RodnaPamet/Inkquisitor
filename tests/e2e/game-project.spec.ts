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

/**
 * "Does it hang together" (12.7): from the game's page, by keyboard, to a key that lies in the vault it opens; to the entry
 * that is changed; and back, where the page says otherwise. A book has no such page and no link to one.
 */
test('see that a key lies behind its own door, change where it is found, and see that nothing is found', async ({ page }) => {
    test.setTimeout(90_000);
    const slug = await signUp(page);
    const main = page.getByRole('main');
    const post = async (path: string, data: object) => {
        const res = await page.request.post(`/api/w/${slug}/books${path}`, { data });
        expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
        return res.json();
    };
    const novel = (await post('', { title: 'A Novel' })).book.id as string;
    const game = (await post('', { title: 'The Lamp Keeper', medium: 'GAME' })).book.id as string;
    const make = async (kind: string, name: string, fields: object[] = []) => (await post(`/${game}/elements`, { kind, name, fields })).element.id as string;
    const link = async (fromElementId: string, type: string, toElementId: string) => (await post(`/${game}/relations`, { fromElementId, toElementId, type })).relation.id as string;
    const quay = await make('LEVEL', 'The Quay', [{ key: 'flow_role', value: 'start' }]);
    const lamp = await make('LEVEL', 'The Lamp Room', [{ key: 'flow_role', value: 'ending' }]);
    const key = await make('ITEM', 'Brass Key');
    await link(quay, 'leads_to', lamp);
    await link(key, 'opens', lamp);
    await link(key, 'found_in', lamp);

    await page.goto(`/w/${slug}/books/${game}`);
    await main.locator('#book-structure').focus();
    await page.keyboard.press('Enter');
    await expect(main.getByRole('heading', { level: 1, name: 'Does it hang together' })).toBeVisible();
    const ring = main.getByRole('group', { name: 'What opens it may lie behind it' });
    await expect(ring.getByText('Possible', { exact: true })).toBeVisible();
    await expect(ring.getByRole('list', { name: 'How it goes round' }).getByRole('listitem')).toHaveText([
        'The way from The Quay (Level) to The Lamp Room (Level) needs Brass Key',
        'Brass Key (Item) is found in The Lamp Room',
        'The Lamp Room (Level) is reached by the way from The Quay to The Lamp Room',
    ]);
    await expect(main.locator('[data-check="UNREACHABLE"]')).toContainText('Checked: 2 levels. Found: 0.');
    await expect(main.locator('[data-check="QUEST_RING"]')).toContainText('Not assessed.');

    // Each name opens its entry.
    await ring.getByRole('link', { name: 'Brass Key (Item)' }).first().focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/books/${game}/elements/${key}$`));
    await link(key, 'found_in', quay);
    await page.goto(`/w/${slug}/books/${game}/structure`);
    await expect(main.getByText('These checks found nothing')).toBeVisible();

    expect((await page.goto(`/w/${slug}/books/${novel}/structure`))?.status()).toBe(404);
    await page.goto(`/w/${slug}/books/${novel}`);
    await expect(main.locator('#book-exports')).toBeVisible();
    await expect(main.locator('#book-structure')).toHaveCount(0);
});
