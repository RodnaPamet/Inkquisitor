import { expect, test, type BrowserContext, type Page, type Request } from '@playwright/test';

/**
 * Issue #106 items 4 and 5, in a real browser against the production build: Apple answers a sign-in with a cross-site
 * form POST, which carries no SameSite=Lax cookie. The auth route answers it with a page that re-posts the same fields
 * from this origin, and THAT POST carries the Lax cookies (NextAuth's PKCE verifier and callback URL, here a probe
 * cookie of the same kind), so no auth cookie needs SameSite=None. The page's script runs under the strict CSP only
 * because it carries this request's nonce: a relay the policy blocked would never post.
 *
 * "Apple" is a page Playwright serves at an origin of its own; nothing leaves the machine. Apple is not configured on
 * this server, so NextAuth refuses the relayed POST itself — what is asserted is what reached it, and with what.
 */
const CALLBACK = '/api/auth/callback/apple';
const user = JSON.stringify({ name: { firstName: 'Ada', lastName: 'O"Neil' }, email: 'ada@example.com' });

/** The Lax probe cookie, the POSTs to Apple's callback as they leave the browser, and "Apple" ready to post. */
async function arrange(page: Page, context: BrowserContext, baseURL: string | undefined) {
    const app = new URL(baseURL!).origin;
    await context.addCookies([{ name: 'relay-probe', value: 'lax-cookie', url: app, httpOnly: true, sameSite: 'Lax' }]);
    const posts: Request[] = [];
    page.on('request', (r) => {
        if (r.method() === 'POST' && new URL(r.url()).pathname === CALLBACK) posts.push(r);
    });
    await page.route('http://apple.test/**', (route) =>
        route.fulfill({
            contentType: 'text/html',
            body:
                `<form id="f" method="post" action="${app}/api/auth/callback/apple">` +
                `<input type="hidden" name="code" value="c.0de"><input type="hidden" name="id_token" value="h.p.s">` +
                `<input type="hidden" name="user" value='${user}'><input type="hidden" name="smuggled" value="x"></form>` +
                `<script>document.getElementById('f').submit()</script>`,
        }),
    );
    return { app, posts };
}

/**
 * The relayed POST: marked, carrying the Lax cookie and this origin's `Origin` (so an Origin check on mutations reads it
 * as same-origin), with Apple's fields unchanged and anything else dropped.
 */
async function expectRelayed(relayed: Request, app: string) {
    const relayedHeaders = await relayed.allHeaders();
    expect(new URL(relayed.url()).search).toBe('?relayed=1');
    expect(relayedHeaders.cookie).toContain('relay-probe=lax-cookie');
    expect(relayedHeaders.origin).toBe(app);
    const fields = new URLSearchParams(relayed.postData() ?? '');
    expect([...fields.entries()]).toEqual([
        ['code', 'c.0de'],
        ['id_token', 'h.p.s'],
        ['user', user],
    ]);
}

test("Apple's cross-site form POST is relayed same-origin, and the relayed POST carries the Lax cookies", async ({ page, context, baseURL }) => {
    const { app, posts } = await arrange(page, context, baseURL);
    await page.goto('http://apple.test/authorize');
    await expect.poll(() => posts.length, { timeout: 15_000 }).toBe(2);

    const [crossSite, relayed] = posts;
    // The cross-site POST carries no Lax cookie: why the relay exists.
    expect(new URL(crossSite.url()).search).toBe('');
    const crossHeaders = await crossSite.allHeaders();
    expect(crossHeaders.cookie ?? '').not.toContain('relay-probe');
    await expectRelayed(relayed, app);
});

test('with the relay script blocked, the page is not blank: its button continues the sign-in', async ({ page, context, baseURL }) => {
    const { app, posts } = await arrange(page, context, baseURL);
    // Every document records the CSP violations it sees (an init script runs whatever the page's policy says).
    await page.addInitScript(() => {
        const seen: string[] = [];
        (window as unknown as { cspViolations: string[] }).cspViolations = seen;
        document.addEventListener('securitypolicyviolation', (e) => seen.push(e.effectiveDirective));
    });
    // The relay page as served, with its script's nonce no longer the request's: the strict CSP now blocks the script,
    // as a mismatched nonce or an extension would.
    await page.route(`${app}${CALLBACK}`, async (route) => {
        const response = await route.fetch();
        const html = await response.text();
        expect(response.headers()['content-security-policy']).toMatch(/script-src[^;]*'nonce-/);
        expect(html).toMatch(/<script nonce="[^"]+">/);
        await route.fulfill({ response, body: html.replace(/<script nonce="[^"]+">/, '<script nonce="not-this-requests-nonce">') });
    });
    await page.goto('http://apple.test/authorize');

    const button = page.getByRole('button', { name: 'Continue signing in' });
    await expect(button).toBeVisible();
    // The policy refused the script (`script-src-elem` per the CSP spec; an engine that does not split it says `script-src`).
    await expect
        .poll(() => page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations.some((d) => d.startsWith('script-src'))))
        .toBe(true);
    // The script never ran: only Apple's own POST has left.
    expect(posts).toHaveLength(1);

    await button.click();
    await expect.poll(() => posts.length, { timeout: 15_000 }).toBe(2);
    await expectRelayed(posts[1], app);
});
