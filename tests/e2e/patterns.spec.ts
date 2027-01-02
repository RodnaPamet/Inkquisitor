import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

/**
 * The patterns page (Phase 8.2, D65) on this suite's server, where PATTERNS is on (`playwright.config.ts`): it opens
 * from Settings, and with no catalogue committed yet it says none is mounted, as its API does (rule 6). Opening a
 * mounted pattern and reading its passages is the rendered test's (`tests/rendered/patterns-catalogue.test.tsx`) and
 * the usecase test's over the synthetic catalogue: the real catalogue is not committed until the owner has reviewed
 * both readings, and no test seam points this production build at a fixture.
 */
test('the patterns page opens from Settings and says no catalogue is mounted yet', async ({ page }) => {
    const slug = await signUp(page);
    await page.goto(`/w/${slug}/settings`);
    await page.locator('#settings-patterns').click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/patterns$`));
    await expect(page.getByRole('main').getByTestId('patterns-not-present')).toContainText('No story-pattern catalogue is mounted yet.');
    const api = await page.request.get(`/api/w/${slug}/patterns`);
    expect(api.status()).toBe(200);
    expect(await api.json()).toEqual({ state: 'NOT_PRESENT' });
});

/**
 * A book's story plans (Phase 8.3c): the tab opens from the book's board, a plan is made and opened, and with no
 * pattern it reads "not assessed" (rule 6), never satisfied; deleting it hides it at once behind the undo toast and
 * deletes it when the toast runs out. Adding a pattern needs a mounted catalogue, which no test server has (above):
 * the rendered test and the plan usecase's integration test cover it over the synthetic catalogue.
 */
test('a book’s story plans: make one, read it not assessed, delete it', async ({ page }) => {
    const slug = await signUp(page);
    const made = await page.request.post(`/api/w/${slug}/books`, { data: { title: 'The Salt Road' } });
    expect(made.status()).toBe(201);
    const { book } = (await made.json()) as { book: { id: string } };
    await page.goto(`/w/${slug}/books/${book.id}`);
    await page.locator('#book-patterns').click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/books/${book.id}/patterns$`));
    const main = page.getByRole('main');
    await expect(main.getByTestId('plans-none')).toHaveText('No plans yet.');
    await page.locator('#plan-create').click();
    await page.locator('#plan-create-title').fill('A descent');
    await page.locator('#plan-create-submit').click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/books/${book.id}/patterns/[^/]+$`));
    await expect(main.getByTestId('plan-verdict')).toHaveAttribute('data-verdict', 'NOT_ASSESSED');
    await expect(main.getByTestId('plan-no-patterns')).toBeVisible();
    await page.goto(`/w/${slug}/books/${book.id}/patterns`);
    await expect(main.getByRole('link', { name: 'A descent' })).toBeVisible();
    await main.getByRole('button', { name: 'Delete plan: A descent' }).click();
    await expect(main.getByRole('link', { name: 'A descent' })).toHaveCount(0);
    // The delete is sent when the toast runs out (about five seconds); the list read afterwards holds no plan.
    await expect
        .poll(async () => ((await (await page.request.get(`/api/w/${slug}/books/${book.id}/patterns/plans`)).json()) as { plans: unknown[] }).plans.length, { timeout: 15_000 })
        .toBe(0);
});
