/**
 * The proxy's matcher and next.config.mjs's `headers()` PARTITION every path (Phase 0.H review; owner decision 10):
 * each path is stamped by exactly one of them. A path neither covers answers with no policy and no security headers;
 * a path both cover answers with two conflicting policies.
 *
 * Both are read with Next's OWN code — the proxy's matcher through `getMiddlewareMatchers` +
 * `getMiddlewareRouteMatcher` (what the build writes to the middleware manifest and the server runs, against the
 * pathname OR its decoded form, as resolve-routes.js asks), the headers through the server's own `buildCustomRoute`,
 * which matches without regard to case, over next.config.mjs as Next loads it (`headers()` is called) — so what is
 * tested is what Next does with the strings, not a reading of them. tests/e2e/security-headers.spec.ts asks the same
 * paths of the production server.
 *
 * The matcher used to be `/((?!_next/static|_next/image).*)`, a bare prefix: `/_next/imagefoo`, `/_next/image_`,
 * `/_next/static-x` and `/_next/staticx/a` skipped the proxy and matched no header source, so the 404 page answered
 * them with no policy at all.
 *
 * Since owner decision 10 the routes that read a large body are outside the proxy too, so that Next never copies their
 * bodies before they run. They are FOUND by what they call (tests/helpers/upload-routes.ts), never listed here: a new
 * route that reads a large body fails this suite until the matcher and the header sources both name it, and a path
 * they name that serves anything but such a route fails it too.
 */
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn(async () => null) }));

import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { config } from '@/proxy';
import { HSTS_HEADER, SECURITY_HEADERS, STATIC_ASSET_CSP, UPLOAD_ROUTE_CSP } from '@/lib/security/csp';
import { exportsOf, routeHandlerFiles } from '../../helpers/api-routes';
import { REPO_ROOT } from '../../helpers/repo-files';
import { UPLOAD_ROUTE_TEMPLATES } from '../../e2e/upload-paths';
import {
    appRouteBodyReads,
    BODY_BOUNDS,
    headerSourcesFor,
    OWNER_NAMED_UPLOAD_ROUTES,
    proxyRunsFor,
    readNextConfig,
    readsLargeBody,
    redirectedBeforeEither,
    samplePathOf,
    uploadRouteFiles,
    urlTemplateOf,
} from '../../helpers/upload-routes';

const proxyRuns = proxyRunsFor(config.matcher);
const configured = readNextConfig();
const headerSources = headerSourcesFor(configured.headers);
const headersApply = (p: string) => headerSources(p).length > 0;

const STATIC_SOURCES = ['/_next/static/:path+', '/_next/image'];
const uploads = uploadRouteFiles();
const uploadSamples = uploads.map((f) => samplePathOf(urlTemplateOf(f)));

/** The paths the review found (they reached neither), the assets, and their near neighbours. */
const DOCUMENT_PATHS = [
    '/_next/imagefoo',
    '/_next/image_',
    '/_next/static-x',
    '/_next/staticx/a',
    '/_next/static',
    '/_next/image/x',
    '/_next/images',
    '/_next',
    '/',
    '/login',
    '/api/health',
    '/api/w/a/members',
    '/no/such/page',
    '/x/_next/static/a.js',
];
const STATIC_PATHS = ['/_next/static/chunks/main.js', '/_next/static/css/a.css', '/_next/static/x', '/_next/image'];

/** Answered by Next's own redirect before either runs (a 308 with neither's headers), for every path alike. */
const REDIRECTED_PATHS = ['/_next/', '/login/', '//login', '/api/w/a/members/', '/\\login'];

type Expected = 'skips the proxy' | 'runs the proxy' | 'is redirected first';

/**
 * Spellings of an upload path a client could send, and what Next must do with each: only the canonical spelling, in
 * any case and with its dot segments resolved, skips the proxy.
 */
function spellingsOf(sample: string): Array<[string, Expected]> {
    const segments = sample.split('/').filter(Boolean);
    const literalIndexes = segments.map((s, i) => [s, i] as const).filter(([s]) => !/^(?:workspace-3fa9c1|cm4zq0k3t0000x8y2v7w1abcd)$/.test(s)).map(([, i]) => i);
    const withSegment = (i: number, value: string) => '/' + segments.map((s, j) => (j === i ? value : s)).join('/');
    const last = segments.length - 1;
    const parent = sample.slice(0, sample.lastIndexOf('/'));
    const encodeFirstLetter = (s: string) => `%${s.charCodeAt(0).toString(16).toUpperCase()}${s.slice(1)}`;
    return [
        [sample, 'skips the proxy'],
        [sample.toUpperCase(), 'skips the proxy'],
        ...literalIndexes.map((i): [string, Expected] => [withSegment(i, segments[i].toUpperCase()), 'skips the proxy']),
        ...literalIndexes.map((i): [string, Expected] => [withSegment(i, segments[i][0].toUpperCase() + segments[i].slice(1)), 'skips the proxy']),
        // Dot segments are resolved before matching: these ARE the canonical path.
        [`${parent}/x/../${segments[last]}`, 'skips the proxy'],
        [`${parent}/./${segments[last]}`, 'skips the proxy'],
        [`${parent}/x/%2e%2e/${segments[last]}`, 'skips the proxy'],
        // Encoded, so Next may still route it by its decoded path: the proxy runs.
        [withSegment(last, encodeFirstLetter(segments[last])), 'runs the proxy'],
        [withSegment(1, encodeFirstLetter(segments[1])), 'runs the proxy'],
        [withSegment(2, 'workspace%2D3fa9c1'), 'runs the proxy'],
        // A segment shape no id or slug has, a suffix, a prefix, a segment more: the proxy runs.
        [withSegment(2, 'workspace_3fa9c1'), 'runs the proxy'],
        [withSegment(2, 'workspace~3fa9c1'), 'runs the proxy'],
        [`${sample}/x`, 'runs the proxy'],
        [`${sample}.json`, 'runs the proxy'],
        [`${sample}.rsc`, 'runs the proxy'],
        [`/_next/data/build-id${sample}`, 'runs the proxy'],
        [`/x${sample}`, 'runs the proxy'],
        // A trailing slash or a doubled one: Next's redirect answers first, as for every path.
        [`${sample}/`, 'is redirected first'],
        [sample.replace('/api/', '/api//'), 'is redirected first'],
    ];
}

describe('the proxy’s matcher and next.config.mjs’s headers partition every path', () => {
    it('read both static header sources and one per upload route out of next.config.mjs, as Next loads it', () => {
        expect(configured.headers.map((h) => h.source).filter((s) => STATIC_SOURCES.includes(s))).toEqual(STATIC_SOURCES);
        // One source per upload route, each matching that route's path and no other upload route's.
        const uploadSources = configured.headers.map((h) => h.source).filter((s) => !STATIC_SOURCES.includes(s));
        expect(uploadSources).toHaveLength(uploads.length);
        for (const sample of uploadSamples) expect([sample, headerSources(sample).length]).toEqual([sample, 1]);
    });

    it.each(DOCUMENT_PATHS)('%s is the proxy’s, and no header source claims it', (pathname) => {
        expect([pathname, proxyRuns(pathname), headersApply(pathname)]).toEqual([pathname, true, false]);
    });

    it.each(STATIC_PATHS)('%s is a static asset: next.config.mjs stamps it, the proxy skips it', (pathname) => {
        expect([pathname, proxyRuns(pathname), headersApply(pathname)]).toEqual([pathname, false, true]);
    });

    it('every route but the upload routes is the proxy’s, and no header source claims it', () => {
        const others = routeHandlerFiles().filter((f) => /^src\/app\/.*\/route\.ts$/.test(f) && !uploads.includes(f));
        expect(others.length).toBeGreaterThan(50);
        const wrong = others.map((f) => samplePathOf(urlTemplateOf(f))).filter((p) => !proxyRuns(p) || headersApply(p));
        expect(wrong).toEqual([]);
    });

    it('every upload route is skipped by the proxy and stamped by next.config.mjs, in every spelling that reaches it, and no other spelling is', () => {
        expect(uploads.length).toBeGreaterThanOrEqual(8);
        const answered = (p: string): Expected => (redirectedBeforeEither(p) ? 'is redirected first' : proxyRuns(p) ? 'runs the proxy' : 'skips the proxy');
        const wrong: Array<[string, string]> = [];
        for (const sample of uploadSamples) {
            for (const [spelling, expected] of spellingsOf(sample)) {
                if (answered(spelling) !== expected) wrong.push([spelling, `${answered(spelling)}, but ${expected === 'skips the proxy' ? 'should skip it' : expected === 'runs the proxy' ? 'should run it' : 'should be redirected'}`]);
                if (!redirectedBeforeEither(spelling) && headersApply(spelling) === proxyRuns(spelling)) wrong.push([spelling, 'is stamped by both or by neither']);
            }
        }
        expect(wrong).toEqual([]);
    });

    it.each(REDIRECTED_PATHS)('%s is answered by Next’s own redirect before either runs (for every path alike: not this partition’s)', (pathname) => {
        expect([pathname, redirectedBeforeEither(pathname), proxyRuns(pathname), headersApply(pathname)]).toEqual([pathname, true, false, false]);
    });

    it('every probed path that is not redirected is stamped by exactly one of the two', () => {
        const probed = [...DOCUMENT_PATHS, ...STATIC_PATHS, ...uploadSamples.flatMap((s) => spellingsOf(s).map(([p]) => p))].filter((p) => !redirectedBeforeEither(p));
        expect(probed.length).toBeGreaterThan(200);
        expect(probed.filter((p) => proxyRuns(p) === headersApply(p))).toEqual([]);
    });
});

describe('the upload routes (owner decision 10)', () => {
    it('are found by what they call: every route reading a body past a JSON body’s bound, a file to be read or a multipart body, and the concept-note import', () => {
        const reads = appRouteBodyReads();
        // Every body read names its bound, and every bound is weighed (tests/helpers/upload-routes.ts).
        expect(reads.filter((r) => r.unbounded.length > 0).map((r) => [r.file, r.unbounded])).toEqual([]);
        expect(reads.flatMap((r) => r.bounds.filter((b) => !(b in BODY_BOUNDS)).map((b) => [r.file, b]))).toEqual([]);
        for (const file of Object.keys(OWNER_NAMED_UPLOAD_ROUTES)) expect(reads.map((r) => r.file)).toContain(file);
        // The E2E specs ask each upload route (tests/e2e/upload-paths.ts): their list is this one.
        expect(uploads.map(urlTemplateOf).sort()).toEqual([...UPLOAD_ROUTE_TEMPLATES].sort());
        expect(reads.filter((r) => !readsLargeBody(r) && r.bounds.some((b) => BODY_BOUNDS[b] > BODY_BOUNDS.JSON_BODY_MAX_BYTES))).toEqual([]);
    });

    it.each(uploads)('%s keeps every check the proxy no longer makes, and serves no read the read tier would no longer count', (file) => {
        const source = readFileSync(path.join(REPO_ROOT, file), 'utf8');
        const { handlers, others, unreadable } = exportsOf(source, file);
        expect([others, unreadable]).toEqual([[], []]);
        // Mutations only: the proxy charged nothing at the edge for them (the mutation tier is the route's).
        expect(handlers.map((h) => h.method).filter((m) => !['POST', 'PUT', 'PATCH', 'DELETE'].includes(m))).toEqual([]);
        for (const h of handlers) {
            const init = h.init?.getText() ?? '';
            // The membership in the database and the permission (getWorkspaceCtx), the cross-origin check and the
            // mutation tier (withApiErrorHandling with no option that turns either off).
            expect([h.method, /^withApiErrorHandling\(\s*requirePermission(?:<[^>]*>)?\(\s*'[a-z]+\.[a-zA-Z]+'/.test(init)]).toEqual([h.method, true]);
            expect([h.method, /\bcrossOrigin\s*:|\brateLimit\s*:/.test(init)]).toEqual([h.method, false]);
        }
    });

    it('answer with every security header, the upload routes’ own policy and, in production, HSTS; the static assets with theirs', () => {
        const prod = readNextConfig('production');
        const expected = (csp: string) => ({ 'Content-Security-Policy': csp, ...SECURITY_HEADERS, [HSTS_HEADER.name]: HSTS_HEADER.value });
        for (const h of prod.headers) {
            const csp = STATIC_SOURCES.includes(h.source) ? STATIC_ASSET_CSP : UPLOAD_ROUTE_CSP;
            expect([h.source, Object.fromEntries(h.headers.map((x) => [x.key, x.value]))]).toEqual([h.source, expected(csp)]);
        }
    });
});
