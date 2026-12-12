/**
 * The security headers' two copies, and the cross-origin isolation they buy
 * (the first DAST finding, ZAP 90004 "Cross-Origin-Embedder-Policy Header
 * Missing or Invalid", 2026-12-12).
 *
 * `SECURITY_HEADERS` (src/lib/security/csp.ts) is what the proxy stamps;
 * next.config.mjs repeats it for the static assets, which the proxy never
 * sees. A static asset that lost COEP would be a worker script a cross-origin
 * isolated page may not start, so the copies are compared here as well as on
 * real responses (tests/e2e/security-headers.spec.ts).
 *
 * `require-corp` is safe only while nothing a page embeds is cross-origin: a
 * cross-origin `<img>`, font, script, stylesheet, media, worker or frame would
 * need `Cross-Origin-Resource-Policy: cross-origin` from its server. The
 * policy is what keeps them out, so the policy is read: a new origin in an
 * embedding directive fails here, and the change that adds it decides COEP
 * again.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { HSTS_HEADER, SECURITY_HEADERS, STATIC_ASSET_CSP, buildCspHeader } from '@/lib/security/csp';
import { REPO_ROOT } from '../../helpers/repo-files';

/** next.config.mjs's STATIC_ASSET_HEADERS, read as literals (Jest cannot load the ESM file). */
function staticAssetHeaders(): Map<string, string> {
    const config = fs.readFileSync(path.join(REPO_ROOT, 'next.config.mjs'), 'utf8');
    const block = /const STATIC_ASSET_HEADERS = \[([\s\S]*?)\n\];/.exec(config)?.[1] ?? '';
    return new Map([...block.matchAll(/\{ key: '([^']+)', value: (?:'([^']*)'|"([^"]*)") \}/g)].map((m) => [m[1], m[2] ?? m[3]]));
}

it('next.config.mjs repeats SECURITY_HEADERS exactly, beside the static policy and HSTS', () => {
    const copy = staticAssetHeaders();
    expect(copy.size).toBeGreaterThan(0);
    expect(Object.fromEntries(copy)).toEqual({
        'Content-Security-Policy': STATIC_ASSET_CSP,
        ...SECURITY_HEADERS,
        [HSTS_HEADER.name]: HSTS_HEADER.value,
    });
});

it('every page is cross-origin isolated: COOP same-origin with COEP require-corp', () => {
    expect(SECURITY_HEADERS['Cross-Origin-Opener-Policy']).toBe('same-origin');
    expect(SECURITY_HEADERS['Cross-Origin-Embedder-Policy']).toBe('require-corp');
    expect(SECURITY_HEADERS['Cross-Origin-Resource-Policy']).toBe('same-origin');
});

describe.each([false, true])('the policy embeds nothing cross-origin (development: %s)', (isDev) => {
    const parsed = new Map(
        buildCspHeader('AAAAAAAAAAAAAAAAAAAAAA==', isDev)
            .split(';')
            .map((d) => d.trim().split(/\s+/))
            .map(([name, ...values]) => [name, values] as const),
    );
    // Every directive that governs an embedded (no-cors) resource; frames and child contexts fall back to default-src.
    const EMBEDDING = ['default-src', 'script-src', 'style-src', 'img-src', 'font-src', 'media-src', 'worker-src', 'object-src', 'frame-src', 'child-src'];
    const SAME_ORIGIN_SOURCE = /^(?:'self'|'none'|'unsafe-inline'|'unsafe-eval'|'strict-dynamic'|'nonce-[A-Za-z0-9+/=]+'|data:|blob:)$/;

    it.each(EMBEDDING)('%s admits no other origin', (directive) => {
        const values = parsed.get(directive) ?? [];
        expect([directive, values.filter((v) => !SAME_ORIGIN_SOURCE.test(v))]).toEqual([directive, []]);
    });

    it('frames fall back to default-src, which is self alone', () => {
        expect([parsed.has('frame-src'), parsed.has('child-src'), parsed.get('default-src')]).toEqual([false, false, ["'self'"]]);
    });
});
