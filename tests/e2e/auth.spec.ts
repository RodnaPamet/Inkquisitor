import { expect, test } from '@playwright/test';
import { newCredentials, signIn, signUp } from './helpers';

/**
 * Identity against the production build: sign up → land in the new, empty workspace → sign out → sign in → land back
 * in it. Sign-in is SOCIAL ONLY (owner decision 2026-12-10): the pages hold no password field, and the E2E servers,
 * which reach no provider, sign in through the loopback-only test sign-in. And the gates: a signed-out visitor is
 * sent to sign in, a member of one workspace cannot open another.
 */

test('sign up, land in the workspace, sign out, sign in again', async ({ page }) => {
    const creds = newCredentials('flow');
    const slug = await signUp(page, creds);

    // The empty workspace, inside the shell, naming the person and the workspace.
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1, name: 'Books' })).toBeVisible();
    await expect(main.getByText('No books yet.')).toBeVisible();
    const identity = page.getByTestId('sidebar-identity').first();
    await expect(identity).toContainText(creds.name);
    await expect(identity).toContainText(creds.workspaceName);
    await expect(identity).toContainText('Owner');

    // Sign out from the sidebar: back to sign-in, and the workspace is closed.
    await page.getByTestId('nav-logout').first().click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto(`/w/${slug}/books`);
    await expect(page).toHaveURL(/\/login\?callbackUrl=/);

    // Sign in from there: straight back to where the browser was going.
    await signIn(page, creds);
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/books$`));

    // And `/` sends a signed-in person to their workspace.
    await page.goto('/');
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/books$`));
});

test('there is no password anywhere: the sign-in and sign-up pages offer providers only, and the old routes are gone', async ({ page }) => {
    for (const path of ['/login', '/signup']) {
        await page.goto(path);
        await expect(page.locator('#sign-in-panel')).toBeVisible();
        await expect(page.locator('input[type="password"]')).toHaveCount(0);
        // The E2E server configures no provider, and says so rather than showing a dead button.
        await expect(page.locator('#sign-in-providers')).toHaveCount(0);
        await expect(page.locator('#sign-in-none')).toBeVisible();
        // The test sign-in is labelled as what it is.
        await expect(page.locator('#test-sign-in-form')).toContainText('anyone can sign in as any address');
    }
    for (const gone of ['/forgot-password', '/reset-password', '/verify-email']) {
        expect((await page.request.get(gone)).status()).toBe(404);
    }
    // Their paths now fall to NextAuth's own handler, which knows no such action: a 400, and nothing is made.
    for (const gone of ['/api/auth/register', '/api/auth/forgot-password', '/api/auth/reset-password']) {
        const res = await page.request.post(gone, { data: { email: 'gone-route@example.test', password: 'x', token: 'x' } });
        expect([gone, res.status()]).toEqual([gone, 400]);
    }
    expect((await page.request.post('/api/account/email-verification')).status()).toBe(404);
    // NextAuth knows no password provider.
    const providers = (await (await page.request.get('/api/auth/providers')).json()) as Record<string, unknown>;
    expect(Object.keys(providers)).toEqual(['test-sign-in']);
});

test('signing in again with one address is the same account, never a second one', async ({ page, browser }) => {
    const creds = newCredentials('twice');
    const slug = await signUp(page, creds);
    const other = await browser.newPage();
    await other.goto('/signup');
    await other.locator('#test-sign-in-email').fill(creds.email.toUpperCase());
    await other.locator('#test-sign-in-submit').click();
    await expect(other).toHaveURL(new RegExp(`/w/${slug}/books$`), { timeout: 20_000 });
    await other.close();
});

test('the test sign-in refuses what is not an address', async ({ page }) => {
    await page.goto('/login');
    await page.locator('#test-sign-in-email').fill('not-an-address');
    await page.locator('#test-sign-in-submit').click();
    await expect(page.locator('#sign-in-error')).toHaveText('That did not work. Give an email address.');
});

test("a member of one workspace cannot open another's", async ({ page, browser }) => {
    const theirs = await (async () => {
        const p = await browser.newPage();
        const slug = await signUp(p, newCredentials('owner'));
        await p.close();
        return slug;
    })();
    await signUp(page, newCredentials('intruder'));

    await page.goto(`/w/${theirs}/books`);
    await expect(page).toHaveURL(/\/no-workspace$/);
    await expect(page.getByRole('heading', { level: 1, name: 'No workspace here' })).toBeVisible();

    const api = await page.request.get(`/api/w/${theirs}/members`);
    expect(api.status()).toBe(403);
});

test('a signed-out visitor is sent to sign in, and the workspace API answers 401', async ({ page }) => {
    await page.goto('/w/somebody/books');
    await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fw%2Fsomebody%2Fbooks$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    // A provider's button appears only when that provider is configured; the E2E server configures none.
    await expect(page.locator('#sign-in-google')).toHaveCount(0);
    const api = await page.request.get('/api/w/somebody/members');
    expect(api.status()).toBe(401);
});

test('settings lists this session', async ({ page }) => {
    const slug = await signUp(page);
    await page.goto(`/w/${slug}/settings`);
    const sessions = page.locator('#settings-sessions');
    await expect(sessions.getByRole('heading', { name: 'Sessions' })).toBeVisible();
    await expect(sessions).toContainText('This browser');
});
