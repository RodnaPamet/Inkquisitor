import { expect, test } from '@playwright/test';
import { signUp } from './helpers';
import { STUB_BASE_URL } from './stub-server';

/**
 * Submission and launch materials end to end (Phase 6.3, D40), on the production build with the STUBBED MODEL (D13):
 *
 *   - the blurb: answer its two questions, draft it after confirming the "at most", read the draft LABELLED "a draft
 *     from your answers" with each sentence's source, edit one sentence (it becomes the author's own words) and see
 *     the new version;
 *   - the logline is not asked for when the book holds one (rule 5);
 *   - the author bio: answered and drafted under Settings, then shown on the book's Materials page.
 */
test.use({ baseURL: STUB_BASE_URL });

test('a blurb drafted from the answers, edited by sentence, and the workspace bio reused on the book', async ({ page }) => {
    test.setTimeout(120_000);
    const slug = await signUp(page);
    const created = await page.request.post(`/api/w/${slug}/books`, { data: { title: 'The Weir', logline: 'A lock keeper must choose between her village and her brother.' } });
    expect(created.ok()).toBe(true);
    const bookId = ((await created.json()) as { book: { id: string } }).book.id;
    const main = page.getByRole('main');

    await page.goto(`/w/${slug}/books/${bookId}`);
    await main.locator('#book-materials').click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/books/${bookId}/materials$`));

    // Rule 5: the book's logline answers the logline's question, so it is not asked.
    const logline = main.locator('#material-logline');
    await expect(logline.getByTestId('material-answered-by-book')).toBeVisible();
    await expect(logline.locator('#material-logline-core')).toHaveCount(0);

    // The blurb's interview.
    const blurb = main.locator('#material-blurb');
    await expect(blurb).toHaveAttribute('data-status', 'INTERVIEW');
    await blurb.locator('#material-blurb-hook').fill('Will the weir hold through the flood night?');
    await blurb.locator('#material-blurb-tension').fill('Wren must open the sluices and drown her brother’s farm. Nobody else knows how.');
    await blurb.locator('#material-blurb-save-answers').click();
    await expect(blurb).toHaveAttribute('data-status', 'READY', { timeout: 15_000 });

    // Nothing is drafted until the "at most" is confirmed.
    await expect(blurb.locator('#material-blurb-draft')).toContainText('at most');
    await blurb.locator('#material-blurb-draft').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('at most');
    await dialog.locator('[data-modal-confirm]').click();
    await expect(blurb).toHaveAttribute('data-status', 'DRAFTED', { timeout: 30_000 });

    const draft = blurb.getByTestId('material-draft');
    await expect(draft.getByTestId('material-draft-label')).toHaveText('A draft from your answers');
    const items = draft.getByTestId('material-item');
    await expect(items).toHaveCount(2);
    await expect(items.first()).toContainText('Will the weir hold through the flood night?');
    await expect(items.first().getByTestId('material-item-sources')).toContainText('Your answer to');

    // An edited sentence is the author's own and cites nothing.
    await blurb.locator('#material-blurb-edit').click();
    await blurb.getByTestId('material-edit-item').first().getByRole('textbox').fill('Can one keeper hold back a whole river?');
    await blurb.locator('#material-blurb-save-edit').click();
    await expect(draft).toHaveAttribute('data-version', '2', { timeout: 15_000 });
    const first = blurb.getByTestId('material-item').first();
    await expect(first).toHaveAttribute('data-author', 'true');
    await expect(first.getByTestId('material-item-own')).toBeVisible();
    await expect(first.getByTestId('material-item-sources')).toHaveCount(0);
    await expect(blurb.getByTestId('material-item').nth(1).getByTestId('material-item-sources')).toBeVisible();

    // The author bio, once for the workspace.
    await expect(main.getByTestId('material-bio')).toContainText('No author bio yet.');
    await page.goto(`/w/${slug}/settings`);
    await main.locator('#settings-author-bio').click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/settings/author-bio$`));
    const bio = main.locator('#material-author-bio');
    await bio.locator('#material-author-bio-credentials').fill('Maren Holt worked for twenty years as a river engineer.');
    await bio.locator('#material-author-bio-save-answers').click();
    await expect(bio).toHaveAttribute('data-status', 'READY', { timeout: 15_000 });
    await bio.locator('#material-author-bio-draft').click();
    await page.getByRole('dialog').locator('[data-modal-confirm]').click();
    await expect(bio).toHaveAttribute('data-status', 'DRAFTED', { timeout: 30_000 });

    // Reused: the book's Materials page shows it.
    await page.goto(`/w/${slug}/books/${bookId}/materials`);
    const shown = main.getByTestId('material-bio');
    await expect(shown.getByTestId('material-draft-label')).toBeVisible();
    await expect(shown).toContainText('river engineer');
});
