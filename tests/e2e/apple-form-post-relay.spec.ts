import { expect, test, type Request } from '@playwright/test';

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
test("Apple's cross-site form POST is relayed same-origin, and the relayed POST carries the Lax cookies", async ({ page, context, baseURL }) => {
    const app = new URL(baseURL!).origin;
    await context.addCookies([{ name: 'relay-probe', value: 'lax-cookie', url: app, httpOnly: true, sameSite: 'Lax' }]);

    const posts: Request[] = [];
    page.on('request', (r) => {
        if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/auth/callback/apple') posts.push(r);
    });
    const user = JSON.stringify({ name: { firstName: 'Ada', lastName: 'O"Neil' }, email: 'ada@example.com' });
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
    await page.goto('http://apple.test/authorize');
    await expect.poll(() => posts.length, { timeout: 15_000 }).toBe(2);

    const [crossSite, relayed] = posts;
    // The cross-site POST carries no Lax cookie: why the relay exists.
    expect(new URL(crossSite.url()).search).toBe('');
    const crossHeaders = await crossSite.allHeaders();
    expect(crossHeaders.cookie ?? '').not.toContain('relay-probe');

    const relayedHeaders = await relayed.allHeaders();
    expect(new URL(relayed.url()).search).toBe('?relayed=1');
    expect(relayedHeaders.cookie).toContain('relay-probe=lax-cookie');
    // Apple's fields, unchanged; anything else dropped.
    const fields = new URLSearchParams(relayed.postData() ?? '');
    expect([...fields.entries()]).toEqual([
        ['code', 'c.0de'],
        ['id_token', 'h.p.s'],
        ['user', user],
    ]);
});
