import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

/**
 * The owner's decision B of 2026-12-03 (the D37 addendum): the prose-check usefulness review is a quality tool for
 * the product's owner and stays OFF in production. This server is a production build started with no `PROSE_REVIEW`
 * (playwright.config.ts removes it from the environment the servers inherit), so even a workspace OWNER reaches
 * neither the page nor its API: each is a 404, and Settings offers no link to it.
 */
test('a production build with no override serves no prose-check review: page and API are 404s, Settings links none', async ({ page }) => {
    const slug = await signUp(page);
    const res = await page.goto(`/w/${slug}/settings/prose-review`);
    expect(res?.status()).toBe(404);
    expect((await page.request.get(`/api/w/${slug}/prose-usefulness`)).status()).toBe(404);
    expect((await page.request.put(`/api/w/${slug}/prose-usefulness`, { data: { key: 'hound#1:filter-words:0:3', label: 'USEFUL' } })).status()).toBe(404);
    expect((await page.request.get(`/api/w/${slug}/prose-usefulness/export`)).status()).toBe(404);
    await page.goto(`/w/${slug}/settings`);
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.locator(`a[href$="/settings/prose-review"]`)).toHaveCount(0);
});
