import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

/** A fresh, unique account per call: specs run in parallel against one database. */
export function newCredentials(label = 'e2e') {
    const id = `${Date.now().toString(36)}${randomUUID().slice(0, 8)}`;
    const name = `Writer ${id}`;
    return {
        name,
        email: `${label}-${id}@example.test`,
        // A new account's workspace is named after the person (sign-in is social only: there is no form to name it in).
        workspaceName: `${name}'s workspace`,
    };
}

export type Credentials = ReturnType<typeof newCredentials>;

/**
 * Sign-in is social only (owner decision 2026-12-10), and the specs reach no provider: the E2E servers run the TEST
 * sign-in (`AUTH_TEST_SIGN_IN=1`, loopback only), whose form names an address. The first sign-in makes the account.
 */
async function testSignIn(page: Page, path: '/signup' | '/login', creds: Pick<Credentials, 'email'> & { name?: string }): Promise<void> {
    await page.goto(path);
    await page.locator('#test-sign-in-email').fill(creds.email);
    if (creds.name) await page.locator('#test-sign-in-name').fill(creds.name);
    await page.locator('#test-sign-in-submit').click();
}

/** Sign up and wait to land in the new workspace. Returns its slug. */
export async function signUp(page: Page, creds: Credentials = newCredentials()): Promise<string> {
    // Since 7.2 a new workspace opens on the welcome page (D44). Specs that are not about onboarding skip it, as an
    // author may, and start from the books list as before; `signUpToWelcome` stays on it.
    const slug = await signUpToWelcome(page, creds);
    await expect((await page.request.post(`/api/w/${slug}/onboarding/skip`)).status()).toBe(200);
    await page.goto(`/w/${slug}/books`);
    await expect(page).toHaveURL(/\/w\/[a-z0-9-]+\/books$/);
    return slug;
}

/** Sign up and stay on the welcome page the new workspace opens on. Returns its slug. */
export async function signUpToWelcome(page: Page, creds: Credentials = newCredentials()): Promise<string> {
    await testSignIn(page, '/signup', creds);
    // The account, the workspace's data key and the sign-in: slower than the 5 s default when two workers and two
    // servers share the machine.
    await expect(page).toHaveURL(/\/w\/[a-z0-9-]+\/welcome$/, { timeout: 20_000 });
    return new URL(page.url()).pathname.split('/')[2];
}

/** Sign in as an account that exists (from `/login`, so a `callbackUrl` the page was given is kept when already there). */
export async function signIn(page: Page, creds: Pick<Credentials, 'email'>): Promise<void> {
    if (!new URL(page.url(), 'http://x').pathname.startsWith('/login')) await page.goto('/login');
    await page.locator('#test-sign-in-email').fill(creds.email);
    await page.locator('#test-sign-in-submit').click();
}
