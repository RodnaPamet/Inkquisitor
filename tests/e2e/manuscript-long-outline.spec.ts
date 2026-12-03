import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

/**
 * A long manuscript's outline (Phase 5.H-b, roadmap 5.H item 1): past 150 scenes the outline is ONE windowed list.
 * In a real browser it must stay usable without a mouse: axe (WCAG 2.1 A and AA) finds nothing in it, and Tab walks
 * from the first scene down past the rows the first screen rendered — each focused control scrolled into view and the
 * window following — to a scene that was not in the page when it opened.
 */
test('a 160-scene outline is a windowed list that axe passes and the keyboard walks beyond its first screen', async ({ page }) => {
    test.setTimeout(120_000);
    const slug = await signUp(page);
    const main = page.getByRole('main');
    const book = ((await (await page.request.post(`/api/w/${slug}/books`, { data: { title: 'The Long Road' } })).json()) as { book: { id: string } }).book;
    const lines: string[] = [];
    for (let s = 1; s <= 160; s++) {
        if ((s - 1) % 10 === 0) lines.push(`# Chapter ${(s - 1) / 10 + 1}`, '');
        lines.push(`## Scene ${s}`, '', `The tide turned for the ${s}th time.`, '');
    }
    await page.goto(`/w/${slug}/books/${book.id}/manuscript`);
    await main.locator('#manuscript-import').click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#manuscript-import-file').setInputFiles({ name: 'long.md', mimeType: 'text/markdown', buffer: Buffer.from(lines.join('\n')) });
    await dialog.locator('#manuscript-import-read').click();
    await expect(dialog.getByTestId('manuscript-import-summary')).toContainText('160 scenes');
    await dialog.locator('#manuscript-import-confirm').click();
    await expect(dialog).toBeHidden();

    const list = main.getByTestId('manuscript-outline-virtual');
    await expect(list).toBeVisible();
    // A screenful, never every row.
    expect(await list.getByTestId('manuscript-scene').count()).toBeLessThan(40);
    await expect(list.getByRole('link', { name: 'Scene 30', exact: true })).toHaveCount(0);

    const { violations } = await new AxeBuilder({ page }).include('[data-testid="manuscript-outline-virtual"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);

    // The keyboard: from the first scene's link, Tab walks down the list; the window follows the focus.
    await list.getByRole('link', { name: 'Scene 1', exact: true }).focus();
    let reached = false;
    for (let i = 0; i < 400 && !reached; i++) {
        await page.keyboard.press('Tab');
        reached = await page.evaluate(() => document.activeElement?.textContent === 'Scene 30');
    }
    expect(reached).toBe(true);
    await expect(list.getByRole('link', { name: 'Scene 30', exact: true })).toBeInViewport();
});
