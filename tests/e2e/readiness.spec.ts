import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

/**
 * Readiness end to end (Phase 6.1, D38), on the production build: a seeded book's Readiness page, opened from the
 * book board, shows each stage with what is missing; the author follows a missing item's link to the page that closes
 * it, closes it there (a promise dropped on purpose, its reason given), comes back and sees the item DONE — read again
 * from the rows, nothing cached. The book details form closes the logline item in place, and choosing a publishing
 * path leaves one final checklist where both stood.
 */
test('open readiness, follow a missing item to where it is closed, close it, and see it done', async ({ page }) => {
    test.setTimeout(120_000);
    const slug = await signUp(page);
    const api = page.request;
    const books = `/api/w/${slug}/books`;
    const bookId = ((await (await api.post(books, { data: { title: 'The Lamp Room', genre: 'Fantasy', audience: 'Adult' } })).json()) as { book: { id: string } }).book.id;
    expect((await api.post(`${books}/${bookId}/threads`, { data: { kind: 'PROMISE', title: 'The second lamp' } })).status()).toBe(201);
    const chapter = ((await (await api.post(`${books}/${bookId}/manuscript/chapters`, { data: { title: 'Chapter one' } })).json()) as { id: string }).id;
    await api.post(`${books}/${bookId}/manuscript/scenes`, { data: { chapterId: chapter, title: 'The stair' } });

    const main = page.getByRole('main');
    await page.goto(`/w/${slug}/books/${bookId}`);
    await main.locator('#book-readiness').click();
    await expect(main.getByRole('heading', { level: 1, name: 'Readiness' })).toBeVisible();
    const item = (id: string, scope = main) => scope.locator(`[data-testid="readiness-item"][data-item="${id}"]`);

    // Every item named in words (a dot in a message key is nesting to next-intl, so a flat key would show its path).
    await expect(item('concept.premise')).toContainText('Core fields of the premise');
    await expect(item('revision.threads')).toContainText('Every promise and clue paid off or dropped on purpose');
    // Rule 6 in words: an item over nothing says so, and why.
    await expect(item('concept.premise')).toHaveAttribute('data-status', 'NOT_ASSESSED');
    await expect(item('concept.premise')).toContainText('The book has no premise entry yet.');
    // The real catalogue's wording (plurals included) for what is missing.
    await expect(item('draft.scenes_pov_outcome')).toContainText('Scene 1: The stair — no point of view, no outcome on its card');

    // The promise is open: follow its link to the Continuity page and drop it on purpose there.
    await expect(item('revision.threads')).toHaveAttribute('data-status', 'MISSING');
    await item('revision.threads').getByTestId('readiness-missing-link').filter({ hasText: 'The second lamp' }).click();
    await expect(main.getByRole('heading', { level: 1, name: 'Continuity' })).toBeVisible();
    await expect(page).toHaveURL(/\/continuity#continuity-threads$/);
    await main.getByTestId('continuity-thread').filter({ hasText: 'The second lamp' }).getByTestId('thread-state-DROPPED').click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#thread-drop-reason').fill('Cut with the second subplot.');
    await dialog.locator('#thread-drop-submit').click();
    await expect(main.getByTestId('thread-drop-reason')).toContainText('Dropped on purpose: Cut with the second subplot.');

    await page.goto(`/w/${slug}/books/${bookId}/readiness`);
    await expect(item('revision.threads')).toHaveAttribute('data-status', 'DONE');
    await expect(item('revision.threads')).toContainText('1 of 1');

    // The logline, closed in place through the details form; the page reads readiness again.
    await expect(item('concept.logline')).toHaveAttribute('data-status', 'MISSING');
    await main.locator('#readiness-logline').fill('A keeper must relight the lamp before the ferry comes in.');
    await main.locator('#readiness-details-save').click();
    await expect(item('concept.logline')).toHaveAttribute('data-status', 'DONE');

    // Both final checklists side by side until a path is chosen; then the chosen one alone.
    await expect(main.getByTestId('readiness-submission-TRADITIONAL')).toBeVisible();
    await expect(main.getByTestId('readiness-submission-SELF_PUBLISHING')).toBeVisible();
    await main.getByRole('radio', { name: 'Self-publishing' }).click();
    await expect(main.getByTestId('readiness-submission-TRADITIONAL')).toHaveCount(0);
    await page.reload();
    await expect(main.getByTestId('readiness-path')).toContainText('Self-publishing');
    await expect(main.getByTestId('readiness-submission-SELF_PUBLISHING')).toBeVisible();
});
