/**
 * APPLE'S FORM POST, RELAYED SAME-ORIGIN (issue #106 items 4 and 5).
 *
 * Apple answers a sign-in with `response_mode=form_post`: a cross-site POST from appleid.apple.com to
 * `/api/auth/callback/apple`. A browser sends a SameSite=Lax cookie on a cross-site top-level GET, never on a
 * cross-site POST, so on that request NextAuth sees neither its PKCE verifier nor its callback-URL cookie. 7.2 answered
 * the first by making the PKCE cookie SameSite=None — and, because NextAuth 4 has ONE cookie table for every provider
 * (`options.cookies`, read by `checks.pkce` for whichever provider is signing in), for Google's and Microsoft's flows
 * too. The second went unanswered, so an Apple sign-in always landed on `/`.
 *
 * NextAuth 4 cannot scope a cookie's options to one provider (`core/lib/oauth/checks.js` reads
 * `options.cookies.pkceCodeVerifier` whatever the provider; `core/init.js` merges `authOptions.cookies` over
 * `defaultCookies` once). So instead of widening any cookie, the cross-site POST is RELAYED: this module answers it
 * with a page that re-posts the same allow-listed fields to the same callback from our own origin. That second POST is
 * same-origin, so every Lax cookie rides it — the PKCE verifier, and the callback URL the sign-in page set (validated
 * then by NextAuth's `redirect` callback, as for every other provider). EVERY auth cookie stays NextAuth's default,
 * SameSite=Lax, for every provider, Apple included.
 *
 * What the relay is not: a security boundary. It echoes only the fields Apple sends (`APPLE_RELAY_FIELDS`), HTML-escaped,
 * back to the browser that posted them; it reads no cookie and writes none. A forged cross-site POST relayed into a
 * victim's browser reaches NextAuth exactly as a SameSite=None cookie let it before: the code is exchanged with the
 * victim's PKCE verifier, which a code issued to anybody else's challenge fails (and no verifier fails outright).
 *
 * WHEN IT RELAYS: a POST to the Apple callback whose form is urlencoded, not marked as relayed
 * (`?relayed=1`, which only our page adds), and not already same-origin (`Sec-Fetch-Site`). The marker is what ends
 * the loop in a browser that sends no `Sec-Fetch-Site`; a forged marker only skips the relay, and the request then
 * fails NextAuth's PKCE check for want of the cookie, as it does today.
 *
 * Nothing here is logged: the fields carry a one-time code, an ID token and, on a first sign-in, Apple's `user`
 * (a name and an address).
 */

/** The provider whose callback is a cross-site form POST. */
export const APPLE_PROVIDER_ID = 'apple';
/** Where the relay posts back to: NextAuth's callback for Apple, on this origin. */
export const APPLE_CALLBACK_PATH = '/api/auth/callback/apple';
/** The query marker our relay page adds, so a relayed POST is never relayed again. */
export const APPLE_RELAY_MARKER = 'relayed';
/** The fields Apple's form POST carries (https://developer.apple.com, "Incorporating Sign in with Apple into other platforms"). */
export const APPLE_RELAY_FIELDS = ['code', 'state', 'id_token', 'user', 'error'] as const;
/** Apple's POST is a code, an ID token (about 1 KB) and a small JSON object: anything larger is not Apple's. */
export const APPLE_RELAY_BODY_MAX_BYTES = 16 * 1024;

const FORM_URLENCODED = 'application/x-www-form-urlencoded';
/** The shape `generateNonce` (src/lib/security/csp.ts) produces: only base64 ever reaches the script's attribute. */
const NONCE_SHAPE = /^[A-Za-z0-9+/]{16,64}={0,2}$/;

interface RelayRequest {
    method: string;
    /** NextAuth's catch-all segments (`['callback', 'apple']`). */
    segments: readonly string[] | undefined;
    searchParams: URLSearchParams;
    headers: Headers;
}

/** Whether this request is Apple's cross-site form POST, to be relayed same-origin rather than handed to NextAuth. */
export function needsAppleFormPostRelay(req: RelayRequest): boolean {
    if (req.method !== 'POST') return false;
    const [action, provider, ...rest] = req.segments ?? [];
    if (action !== 'callback' || provider !== APPLE_PROVIDER_ID || rest.length > 0) return false;
    if (req.searchParams.has(APPLE_RELAY_MARKER)) return false;
    if (req.headers.get('sec-fetch-site') === 'same-origin') return false;
    const type = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    return type === FORM_URLENCODED;
}

/**
 * The allow-listed fields of Apple's form, in a fixed order; anything else is dropped. A field sent twice keeps its LAST
 * value, as NextAuth does when it reads a form (`Object.fromEntries(new URLSearchParams(body))` in
 * `next-auth/next/utils.js`), so the relay never hands NextAuth a value NextAuth itself would not have read.
 */
export function appleRelayFields(body: string): Array<[string, string]> {
    const form = new URLSearchParams(body);
    const out: Array<[string, string]> = [];
    for (const name of APPLE_RELAY_FIELDS) {
        const values = form.getAll(name);
        if (values.length > 0) out.push([name, values[values.length - 1]]);
    }
    return out;
}

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

export interface AppleRelayText {
    /** The page's title (shown for the moment before the form posts). */
    title: string;
    /** The visible button that submits the form when the script does not (no scripts, a blocked script). */
    continueLabel: string;
}

/**
 * The relay page: a form posting `fields` to Apple's callback on this origin, submitted at once by a script that carries
 * the request's CSP nonce. Its button is ALWAYS rendered and visible, never inside `<noscript>`: with scripts on but the
 * script blocked (a nonce that does not match, an extension), a `<noscript>` button stays hidden and the person is left
 * on a blank page mid-sign-in. No nonce of the right shape: no script, and the button is the way on.
 */
export function appleRelayPage(fields: ReadonlyArray<readonly [string, string]>, nonce: string | null, text: AppleRelayText): string {
    const inputs = fields.map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`).join('');
    const action = `${APPLE_CALLBACK_PATH}?${APPLE_RELAY_MARKER}=1`;
    const script = nonce !== null && NONCE_SHAPE.test(nonce) ? `<script nonce="${nonce}">document.getElementById('apple-relay').submit();</script>` : '';
    return (
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex">' +
        `<title>${escapeHtml(text.title)}</title></head><body>` +
        `<form id="apple-relay" method="post" action="${escapeHtml(action)}">${inputs}` +
        `<button type="submit">${escapeHtml(text.continueLabel)}</button></form>` +
        `${script}</body></html>`
    );
}

/**
 * The relay's response: the page, never cached, never indexed. It sets no `Referrer-Policy` of its own: the proxy
 * stamps the deployment's (`SECURITY_HEADERS`, strict-origin-when-cross-origin) over any a route sets, and the page's
 * URL is the bare callback path, which carries nothing. So the relayed POST carries this origin's `Origin` and
 * `Referer`, as any same-origin form POST does (tests/e2e/apple-form-post-relay.spec.ts).
 */
export function appleRelayResponse(fields: ReadonlyArray<readonly [string, string]>, nonce: string | null, text: AppleRelayText): Response {
    return new Response(appleRelayPage(fields, nonce, text), {
        status: 200,
        headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex',
        },
    });
}
