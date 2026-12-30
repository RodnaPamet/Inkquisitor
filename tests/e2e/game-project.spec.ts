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
 * "Does the money add up" (12.7): a price no run can pay, found with each reward paid once a round and gone with four; asked
 * for by keyboard, shown as a picture and as a table, and kept nowhere.
 */
test('see that no run can pay for a ship, pay each reward four times a round, and see that one can', async ({ page }) => {
    test.setTimeout(90_000);
    const slug = await signUp(page);
    const economy = page.getByTestId('economy');
    const post = async (path: string, data: object) => {
        const res = await page.request.post(`/api/w/${slug}/books${path}`, { data });
        expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
        return res.json();
    };
    const game = (await post('', { title: 'The Lamp Keeper', medium: 'GAME' })).book.id as string;
    const make = async (kind: string, name: string) => (await post(`/${game}/elements`, { kind, name })).element.id as string;
    const flow = async (fromElementId: string, type: string, toElementId: string, amount: number) => {
        const { id } = (await post(`/${game}/relations`, { fromElementId, toElementId, type })).relation as { id: string };
        const saved = await page.request.put(`/api/w/${slug}/books/${game}/relations/${id}/fields`, { data: { baseVersion: 1, fields: [{ key: 'amount', value: amount }] } });
        expect(saved.ok(), await saved.text()).toBe(true);
    };
    await make('CORE_LOOP', 'Light the lamp');
    const [coin, gull, ship] = [await make('RESOURCE', 'Coin'), await make('ENEMY', 'Gull'), await make('ITEM', 'Ship')];
    await flow(coin, 'earned_from', gull, 1);
    await flow(coin, 'pays_for', ship, 1_000);

    await page.goto(`/w/${slug}/books/${game}/structure`);
    const never = economy.getByRole('group', { name: 'No run can pay this price' });
    await expect(never.getByTestId('economy-finding')).toContainText('It costs 1,000, and no run ever held more than 300, of:');
    await expect(economy.getByTestId('economy-taken')).toContainText('pays it once a round');
    await expect(economy.getByTestId('economy-resources').getByRole('row', { name: /Coin/ })).toContainText('300');
    await expect(economy.getByTestId('economy-spread').locator('path')).toHaveCount(2);
    await expect(economy.locator('[data-check="PRICE_NEVER_PAID"]')).toContainText('Checked: 1 price. Found: 1.');

    // The box, by keyboard. Sent with Enter, and the place on the page is kept.
    const box = economy.getByLabel('Times a round a reward is paid');
    await box.focus();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('4');
    await page.keyboard.press('Enter');
    await expect(economy.getByText('Played again, with each reward paid 4 times a round.')).toBeVisible();
    await expect(box).toBeFocused();
    await expect(never).toHaveCount(0);
    await expect(economy.getByTestId('economy-taken')).toContainText('pays it 4 times a round');

    // The same figures as a table, opened by keyboard.
    await economy.getByText('The same figures as a table').focus();
    await page.keyboard.press('Enter');
    await expect(economy.getByTestId('economy-rounds').getByRole('row')).toHaveCount(32);

    // It was only for looking.
    await page.reload();
    await expect(box).toHaveValue('1');
    await expect(never).toBeVisible();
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
