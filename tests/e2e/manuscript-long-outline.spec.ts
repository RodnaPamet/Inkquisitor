import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signUp } from './helpers';

/**
 * A long manuscript's outline (Phase 5.H-b, roadmap 5.H item 1): past 150 scenes the outline is ONE windowed list.
 * In a real browser it must stay usable without a mouse: axe (WCAG 2.1 A and AA) finds nothing in it, and Tab walks
 * from the first scene down past the rows the first screen rendered — each focused control scrolled into view and the
 * window following — to a scene that was not in the page when it opened.
 */

/** A new account's book with a 160-scene manuscript imported; its outline (the windowed list) is on screen. */
async function longOutline(page: Page): Promise<Locator> {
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
    return list;
}

/**
 * From the first scene's link, Tab down the list until Scene 30's link holds focus. Every press is checked: focus must
 * stay inside the list on the way (issue #112: it used to leave the list from the window's last rendered row when the
 * window had not caught up yet, cross the rest of the page and never come back to Scene 30).
 */
async function tabToScene30(page: Page, list: Locator): Promise<void> {
    await list.getByRole('link', { name: 'Scene 1', exact: true }).focus();
    let reached = false;
    const left: string[] = [];
    for (let i = 0; i < 400 && !reached && left.length === 0; i++) {
        await page.keyboard.press('Tab');
        const at = await page.evaluate(() => {
            const el = document.activeElement;
            return { text: el?.textContent ?? '', label: el?.getAttribute('aria-label') ?? el?.tagName ?? '', inList: !!el?.closest('[data-testid="manuscript-outline-virtual"]') };
        });
        if (!at.inList) left.push(`press ${i + 1}: ${at.label || at.text}`);
        reached = at.inList && at.text === 'Scene 30';
    }
    expect(left).toEqual([]);
    expect(reached).toBe(true);
    await expect(list.getByRole('link', { name: 'Scene 30', exact: true })).toBeInViewport();
}

test('a 160-scene outline is a windowed list that axe passes and the keyboard walks beyond its first screen', async ({ page }) => {
    test.setTimeout(120_000);
    const list = await longOutline(page);

    const { violations } = await new AxeBuilder({ page }).include('[data-testid="manuscript-outline-virtual"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);

    // The keyboard: from the first scene's link, Tab walks down the list; the window follows the focus.
    await tabToScene30(page, list);
});

/**
 * Issue #112, held deterministically. A browser tells the windowed list it scrolled with its next rendering frame, so
 * on a busy machine the next Tab can arrive first. Here every scroll event of the outline reaches the list a whole
 * second late (captured on the way down and dispatched again), far longer than the walk takes between presses: the
 * window must follow the FOCUS, not the scroll. Before the fix this walk left the list at the first screen's last row
 * every time; the walk above only lost that race on a slow runner.
 */
test('the outline keeps keyboard focus inside the list even when the scroll reaches it late', async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
        window.addEventListener(
            'scroll',
            (event) => {
                const target = event.target;
                if (!event.isTrusted || !(target instanceof Element) || !target.closest('[data-testid="manuscript-outline-virtual"]')) return;
                event.stopImmediatePropagation();
                setTimeout(() => target.dispatchEvent(new Event('scroll')), 1_000);
            },
            true,
        );
    });
    const list = await longOutline(page);
    await tabToScene30(page, list);
});
