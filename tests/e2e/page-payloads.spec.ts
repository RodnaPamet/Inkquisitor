/**
 * Page payloads (issues #120 and #121), on the production build.
 *
 * #121: a signed-in person's redirects from `/`, `/login`, `/signup` and a workspace's root are bare 307s from the
 * entry route, not a page that rendered its layout and then threw `redirect()` (whose body was that layout's data).
 * #120: a page carries only the catalogue paths its client components read, not the whole of `messages/en.json`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { signUp, signUpToWelcome } from './helpers';

/** A redirect with no rendered body: a 307 whose body is empty (a few bytes at most, never a document). */
const REDIRECT_BODY_MAX = 64;

/** The ceiling on a page's HTML, data included: the whole catalogue alone is about 260 KB. */
const PAGE_HTML_MAX = 160_000;

async function redirectOf(request: APIRequestContext, path: string): Promise<{ status: number; location: string; body: number }> {
    const res = await request.get(path, { maxRedirects: 0 });
    return { status: res.status(), location: res.headers()['location'] ?? '', body: (await res.body()).length };
}

const catalogue = JSON.parse(readFileSync(join(process.cwd(), 'messages/en.json'), 'utf8'));
/** A long sentence no workspace page reads (the privacy policy's), so its presence means the catalogue was sent whole. */
const legalSentence: string = (() => {
    const strings: string[] = [];
    const walk = (v: unknown) => {
        if (typeof v === 'string') strings.push(v);
        else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(catalogue.legal);
    return strings.filter((s) => !/[{<]/.test(s)).sort((a, b) => b.length - a.length)[0];
})();

test('a signed-in person’s entry redirects are bare 307s (#121)', async ({ page, baseURL }) => {
    // The router's own fetches of the entry pages (the sign-up's navigation to `/`) are never rewritten: one that was
    // followed the bare 307 as a fetch, and left the origin (measured: an https upgrade the server cannot answer).
    const strayed: string[] = [];
    page.on('request', (r) => {
        if (new URL(r.url()).origin !== new URL(baseURL ?? 'http://localhost').origin) strayed.push(r.url());
    });
    const slug = await signUpToWelcome(page);
    expect(strayed).toEqual([]);
    const home = await redirectOf(page.request, '/');
    expect(home).toEqual({ status: 307, location: `/w/${slug}`, body: expect.any(Number) });
    expect(home.body).toBeLessThanOrEqual(REDIRECT_BODY_MAX);

    const root = await redirectOf(page.request, `/w/${slug}`);
    expect([root.status, root.location]).toEqual([307, `/w/${slug}/welcome`]);
    expect(root.body).toBeLessThanOrEqual(REDIRECT_BODY_MAX);

    const login = await redirectOf(page.request, `/login?callbackUrl=${encodeURIComponent(`/w/${slug}/books`)}`);
    expect([login.status, login.location]).toEqual([307, `/w/${slug}/books`]);
    expect(login.body).toBeLessThanOrEqual(REDIRECT_BODY_MAX);

    const signup = await redirectOf(page.request, '/signup');
    expect([signup.status, signup.location]).toEqual([307, `/w/${slug}`]);
    expect(signup.body).toBeLessThanOrEqual(REDIRECT_BODY_MAX);

    // The redirect still carries the security headers, as every response does.
    const res = await page.request.get('/', { maxRedirects: 0 });
    expect(res.headers()['content-security-policy']).toMatch(/script-src 'self' 'nonce-/);
    expect(res.headers()['x-frame-options']).toBe('DENY');
});

test('a session the database no longer holds still sees the page, once (#121)', async ({ page, context }) => {
    await signUp(page);
    // Sign out on the server (the session row is revoked), keeping a copy of the cookie as a stale tab would.
    const stale = (await context.cookies()).filter((c) => c.name.includes('session-token'));
    await page.goto('/signout');
    await page.locator('#signout-submit').click();
    await expect(page).toHaveURL(/\/login/, { timeout: 20_000 });
    await context.addCookies(stale);
    const first = await page.request.get('/login', { maxRedirects: 0 });
    expect(first.status()).toBe(307);
    expect(first.headers()['location']).toBe('/login?entry=page');
    // The marked address is the page, with the same stale cookie: nothing a client stores ends the round trip.
    const second = await page.request.get('/login?entry=page', { maxRedirects: 0 });
    expect(second.status()).toBe(200);
    await page.goto('/login');
    await expect(page).toHaveURL(/\/login\?entry=page$/);
    await expect(page.locator('#test-sign-in-email')).toBeVisible();
});

test('a page carries only the catalogue paths its client components read (#120)', async ({ page }) => {
    expect(legalSentence.length).toBeGreaterThan(80);
    const slug = await signUp(page);
    const books = await page.request.get(`/w/${slug}/books`);
    expect(books.status()).toBe(200);
    const html = await books.text();
    expect(html.length).toBeLessThan(PAGE_HTML_MAX);
    expect(html).not.toContain(JSON.stringify(legalSentence).slice(1, -1));
    // And the page still renders its own words, so nothing it reads was left out.
    await page.goto(`/w/${slug}/books`);
    await expect(page.getByRole('main')).not.toContainText(/bible\.[a-z]+\.[a-zA-Z]+/);
});
