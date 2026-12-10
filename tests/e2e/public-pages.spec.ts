import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * The public pages (Phase 7.4): privacy, terms, sub-processors and how the AI is used. Each opens signed out, carries
 * its draft marker while counsel has not reviewed it, and has no WCAG 2.1 AA violation; the sign-in page and the
 * landing page link to all four; the privacy page states the provider's retention as this server is configured (this
 * suite's server sends nothing to a model: AI_DISABLED).
 */

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const PAGES = [
    { path: '/privacy', id: 'legal-privacy', title: 'Privacy policy' },
    { path: '/terms', id: 'legal-terms', title: 'Terms of service' },
    { path: '/sub-processors', id: 'legal-subProcessors', title: 'Sub-processors' },
    { path: '/ai-use', id: 'legal-aiUse', title: 'How Inkquisitor uses AI' },
] as const;

async function settled(page: Page) {
    await page.evaluate(() =>
        Promise.all(
            document
                .getAnimations()
                .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
                .map((a) => a.finished.catch(() => undefined)),
        ),
    );
}

for (const p of PAGES) {
    test(`${p.path} opens signed out, says it is a draft, and passes axe`, async ({ page }) => {
        const res = await page.goto(p.path);
        expect(res?.status()).toBe(200);
        expect(page.url()).toMatch(new RegExp(`${p.path}$`));
        await expect(page.locator(`#${p.id}`)).toBeVisible();
        await expect(page.locator(`#${p.id}`).getByRole('heading', { level: 1 })).toHaveText(p.title);
        await expect(page.locator('#legal-draft-marker')).toBeVisible();
        await settled(page);
        const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
        expect(violations.map((v) => `${p.path}: ${v.id} — ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    });
}

test('the privacy page states the retention this server is configured for', async ({ page }) => {
    await page.goto('/privacy');
    await expect(page.getByTestId('retention-statement')).toHaveAttribute('data-statement', 'NONE_SENT');
});

test('the sub-processors page lists the model provider and the payment provider', async ({ page }) => {
    await page.goto('/sub-processors');
    const table = page.locator('#sub-processors-table');
    await expect(table.getByRole('rowheader', { name: 'Anthropic, PBC' })).toBeVisible();
    await expect(table.getByRole('rowheader', { name: 'Stripe Payments Europe, Ltd.' })).toBeVisible();
});

test('the sign-in and landing pages link to every public page', async ({ page }) => {
    for (const from of ['/login', '/']) {
        await page.goto(from);
        await expect(page.locator('#footer-privacy')).toHaveAttribute('href', '/privacy');
        await expect(page.locator('#footer-terms')).toHaveAttribute('href', '/terms');
        await expect(page.locator('#footer-subProcessors')).toHaveAttribute('href', '/sub-processors');
        await expect(page.locator('#footer-aiUse')).toHaveAttribute('href', '/ai-use');
    }
    await page.goto('/login');
    await page.locator('#sign-in-terms').click();
    await expect(page.locator('#legal-terms')).toBeVisible();
});
