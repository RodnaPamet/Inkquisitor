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
