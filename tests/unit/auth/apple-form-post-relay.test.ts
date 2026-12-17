/**
 * Issue #106 items 4 and 5: Apple's cross-site form POST is RELAYED same-origin, so every auth cookie stays
 * SameSite=Lax and the relayed POST carries the PKCE verifier and the callback URL to NextAuth. The decision, the
 * allow-list, the page (escaping, the nonce, the marker that ends the loop) and the route's dispatch.
 */
import { parseDocument, DomUtils } from 'htmlparser2';
import { NextRequest } from 'next/server';

const nextAuthHandler = jest.fn(async () => new Response('next-auth', { status: 200 }));
jest.mock('next-auth', () => ({ __esModule: true, default: () => nextAuthHandler }));
jest.mock('@/auth', () => ({ authOptions: {} }));
jest.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => `t:${key}` }));

import {
    APPLE_CALLBACK_PATH,
    APPLE_RELAY_BODY_MAX_BYTES,
    APPLE_RELAY_MARKER,
    appleRelayFields,
    appleRelayPage,
    needsAppleFormPostRelay,
} from '@/lib/auth/apple-form-post-relay';
import { CSP_NONCE_HEADER } from '@/lib/security/csp';
import { POST } from '@/app/api/auth/[...nextauth]/route';

const FORM = 'application/x-www-form-urlencoded';
const NONCE = 'AAAAAAAAAAAAAAAAAAAAAA==';
const TEXT = { title: 'Signing in', continueLabel: 'Continue' };

function relayRequest(over: { method?: string; segments?: string[]; query?: string; headers?: Record<string, string> } = {}) {
    return {
        method: over.method ?? 'POST',
        segments: over.segments ?? ['callback', 'apple'],
        searchParams: new URLSearchParams(over.query ?? ''),
        headers: new Headers({ 'content-type': FORM, 'sec-fetch-site': 'cross-site', ...over.headers }),
    };
}

describe('when the relay answers', () => {
    it("relays Apple's cross-site form POST, and a POST from a browser that names no fetch site", () => {
        expect(needsAppleFormPostRelay(relayRequest())).toBe(true);
        expect(needsAppleFormPostRelay(relayRequest({ headers: { 'content-type': `${FORM}; charset=UTF-8` } }))).toBe(true);
        const bare = relayRequest();
        bare.headers.delete('sec-fetch-site');
        expect(needsAppleFormPostRelay(bare)).toBe(true);
    });

    it('never relays the relayed POST (the marker ends the loop), a same-origin POST, a GET, another provider or another body', () => {
        expect(needsAppleFormPostRelay(relayRequest({ query: `${APPLE_RELAY_MARKER}=1` }))).toBe(false);
        // In a browser that names no fetch site, the marker alone ends the loop.
        const bare = relayRequest({ query: `${APPLE_RELAY_MARKER}=1` });
        bare.headers.delete('sec-fetch-site');
        expect(needsAppleFormPostRelay(bare)).toBe(false);
        expect(needsAppleFormPostRelay(relayRequest({ headers: { 'sec-fetch-site': 'same-origin' } }))).toBe(false);
        expect(needsAppleFormPostRelay(relayRequest({ method: 'GET' }))).toBe(false);
        expect(needsAppleFormPostRelay(relayRequest({ segments: ['callback', 'google'] }))).toBe(false);
        expect(needsAppleFormPostRelay(relayRequest({ segments: ['signin', 'apple'] }))).toBe(false);
        expect(needsAppleFormPostRelay(relayRequest({ segments: ['callback', 'apple', 'x'] }))).toBe(false);
        expect(needsAppleFormPostRelay(relayRequest({ headers: { 'content-type': 'application/json' } }))).toBe(false);
        expect(needsAppleFormPostRelay(relayRequest({ headers: { 'content-type': 'multipart/form-data; boundary=x' } }))).toBe(false);
    });
});

describe('the relay page', () => {
    /** The form the page holds, read back by an HTML parser: its action, its fields as a browser would post them. */
    function formOf(html: string) {
        const doc = parseDocument(html, { decodeEntities: true });
        const form = DomUtils.findOne((e) => e.name === 'form', doc.children, true)!;
        const inputs = DomUtils.findAll((e) => e.name === 'input', form.children);
        const scripts = DomUtils.findAll((e) => e.name === 'script', doc.children);
        const buttons = DomUtils.findAll((e) => e.name === 'button', doc.children);
        /** The element names above a node, nearest first. */
        const ancestors = (node: { parent: unknown }) => {
            const names: string[] = [];
            for (let p = node.parent as { name?: string; parent: unknown } | null; p; p = p.parent as typeof p) if (p.name) names.push(p.name);
            return names;
        };
        return {
            buttons: buttons.map((b) => ({ type: b.attribs.type, label: DomUtils.textContent(b), attribs: Object.keys(b.attribs), ancestors: ancestors(b) })),
            action: form.attribs.action,
            method: form.attribs.method,
            fields: inputs.map((i) => [i.attribs.name, i.attribs.value]),
            scripts: scripts.map((s) => ({ nonce: s.attribs.nonce, text: DomUtils.textContent(s) })),
        };
    }

    it("posts exactly Apple's fields, unchanged, back to Apple's callback on this origin, marked as relayed", () => {
        const user = JSON.stringify({ name: { firstName: 'Ada', lastName: "O'Neil" }, email: 'a"b@example.com' });
        const fields = appleRelayFields(new URLSearchParams({ code: 'c.0de', id_token: 'h.p.s', user, state: 's1', callbackUrl: 'https://evil.example', extra: 'x' }).toString());
        expect(fields).toEqual([['code', 'c.0de'], ['state', 's1'], ['id_token', 'h.p.s'], ['user', user]]);
        const form = formOf(appleRelayPage(fields, NONCE, TEXT));
        expect(form).toMatchObject({ action: `${APPLE_CALLBACK_PATH}?${APPLE_RELAY_MARKER}=1`, method: 'post' });
        expect(form.fields).toEqual(fields);
        expect(form.scripts).toEqual([{ nonce: NONCE, text: "document.getElementById('apple-relay').submit();" }]);
    });

    it('a value cannot break out of its attribute, and only a nonce of the right shape reaches the script', () => {
        const hostile = '"><script>alert(1)</script><input name="code" value="';
        const html = appleRelayPage([['code', hostile]], NONCE, { title: '</title><script>x</script>', continueLabel: '<b>go</b>' });
        expect(html).not.toContain('<script>alert');
        expect(html).not.toContain('<script>x');
        const form = formOf(html);
        expect(form.fields).toEqual([['code', hostile]]);
        expect(form.scripts).toHaveLength(1);
        expect(formOf(html).buttons.map((b) => b.label)).toEqual(['<b>go</b>']);
        // A nonce that is not base64 is dropped: no script, and the button is the way on.
        for (const bad of ['"><script>', 'abc', '', null]) {
            const form = formOf(appleRelayPage([['code', 'c']], bad, TEXT));
            expect(form.scripts).toEqual([]);
            expect(form.buttons.map((b) => b.label)).toEqual(['Continue']);
        }
    });

    it('the continue button is always visible: never in <noscript>, never hidden, inside the form it submits', () => {
        // With scripts ON but this script blocked (a nonce that does not match, an extension), a <noscript> button would
        // stay hidden and the person would be left on a blank page mid-sign-in.
        for (const nonce of [NONCE, null]) {
            const html = appleRelayPage([['code', 'c']], nonce, TEXT);
            expect(html).not.toContain('noscript');
            const { buttons } = formOf(html);
            expect(buttons).toEqual([{ type: 'submit', label: 'Continue', attribs: ['type'], ancestors: ['form', 'body', 'html'] }]);
        }
    });

    it('a duplicated field posts its LAST value, as NextAuth reads it', () => {
        const body = 'code=one&code=two&error=user_cancelled_authorize&state=s1&state=s2';
        expect(appleRelayFields(body)).toEqual([['code', 'two'], ['state', 's2'], ['error', 'user_cancelled_authorize']]);
        // NextAuth's own reading of a form body (next-auth/next/utils.js getBody), for each field the relay keeps.
        const nextAuthReads = Object.fromEntries(new URLSearchParams(body));
        for (const [name, value] of appleRelayFields(body)) expect(value).toBe(nextAuthReads[name]);
    });
});

describe('the auth route', () => {
    const ctx = { params: Promise.resolve({ nextauth: ['callback', 'apple'] }) };
    const post = (url: string, headers: Record<string, string>, body = 'code=c1&id_token=t1&state=s') =>
        POST(new NextRequest(url, { method: 'POST', headers: { 'content-type': FORM, ...headers }, body }), ctx);

    beforeEach(() => nextAuthHandler.mockClear());

    it("answers Apple's cross-site POST with the relay page and never hands it to NextAuth", async () => {
        const res = await post(`http://localhost${APPLE_CALLBACK_PATH}`, { 'sec-fetch-site': 'cross-site', [CSP_NONCE_HEADER]: NONCE });
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
        expect(res.headers.get('cache-control')).toBe('no-store');
        // The relay writes no cookie: it reads none and sets none.
        expect(res.headers.get('set-cookie')).toBeNull();
        const html = await res.text();
        expect(html).toContain(`action="${APPLE_CALLBACK_PATH}?${APPLE_RELAY_MARKER}=1"`);
        expect(html).toContain('<input type="hidden" name="code" value="c1">');
        expect(html).toContain(`<script nonce="${NONCE}">`);
        expect(html).toContain('t:continue');
        expect(nextAuthHandler).not.toHaveBeenCalled();
    });

    it('hands the relayed, same-origin POST to NextAuth', async () => {
        const res = await post(`http://localhost${APPLE_CALLBACK_PATH}?${APPLE_RELAY_MARKER}=1`, { 'sec-fetch-site': 'same-origin' });
        expect(await res.text()).toBe('next-auth');
        expect(nextAuthHandler).toHaveBeenCalledTimes(1);
    });

    it('refuses a body larger than any Apple sends, unread', async () => {
        const res = await post(`http://localhost${APPLE_CALLBACK_PATH}`, { 'sec-fetch-site': 'cross-site', 'content-length': String(APPLE_RELAY_BODY_MAX_BYTES + 1) }, 'x'.repeat(APPLE_RELAY_BODY_MAX_BYTES + 1));
        expect(res.status).toBe(413);
        expect(nextAuthHandler).not.toHaveBeenCalled();
    });
});
