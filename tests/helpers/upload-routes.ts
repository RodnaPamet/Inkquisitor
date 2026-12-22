/**
 * The routes that read a LARGE body, found by what they call (owner decision 10), and Next's own reading of the proxy's
 * matcher and next.config.mjs's header sources. Shared by tests/unit/platform/proxy-matcher.test.ts (the partition)
 * and tests/unit/platform/proxy-body-clone.test.ts (what the proxy's copy holds).
 *
 * A route reads a large body when it calls `withSourceUpload` (a file to be read), hands `readBoundedBytes` a bound
 * above `JSON_BODY_MAX_BYTES`, or reads multipart (`formData`). Those routes are outside the proxy, because Next copies
 * the body of every non-GET request the proxy runs for before the proxy or the route runs (next.config.mjs). The
 * concept-note import reads JSON within 2 MiB and is outside too, because the owner's decision names it.
 *
 * The bounds are read off the call (`readBoundedBytes(req, CONST)`): a constant not in `BODY_BOUNDS` fails the suites
 * until it is weighed against the limit. A route that reads its body any other way (`req.json()`, `req.arrayBuffer()`,
 * `req.body`, …) fails too: its bound would be unknown.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { APPLE_RELAY_BODY_MAX_BYTES } from '@/lib/auth/apple-form-post-relay';
import { AUTH_POST_BODY_MAX_BYTES } from '@/lib/auth/credential-post';
import { BUNDLE_UPLOAD_MAX_BYTES } from '@/lib/bible/transfer-limits';
import { COVER_MAX_BYTES } from '@/lib/export/options';
import { JSON_BODY_MAX_BYTES } from '@/lib/http/json-body';
import { SOURCE_UPLOAD_MAX_BYTES } from '@/lib/sources/vocabulary';
import { STRIPE_WEBHOOK_MAX_BYTES } from '@/app-layer/usecases/stripe-webhook';
import { routeHandlerFiles } from './api-routes';
import { REPO_ROOT } from './repo-files';

/** Every bound a route reads a body to, by the constant it is handed under (the upload admission's is the bound). */
export const BODY_BOUNDS: Readonly<Record<string, number>> = {
    APPLE_RELAY_BODY_MAX_BYTES,
    AUTH_POST_BODY_MAX_BYTES,
    BUNDLE_UPLOAD_MAX_BYTES,
    COVER_MAX_BYTES,
    JSON_BODY_MAX_BYTES,
    SOURCE_UPLOAD_MAX_BYTES,
    STRIPE_WEBHOOK_MAX_BYTES,
};

/** Routes outside the proxy by the owner's naming rather than their bound, each with why. */
export const OWNER_NAMED_UPLOAD_ROUTES: Readonly<Record<string, string>> = {
    'src/app/api/w/[workspaceSlug]/books/[bookId]/import/concept-note/route.ts':
        'Owner decision 10 names the concept-note import among the upload routes: an uploaded .txt or .md read as text and sent as JSON (at most JSON_BODY_MAX_BYTES).',
};

export interface RouteBodyReads {
    file: string;
    /** The bounds, by constant, the route reads a body to. */
    bounds: string[];
    /** Whether it reads a file to be read (`withSourceUpload`) or a multipart body. */
    upload: boolean;
    /** Body reads that name no bound: `req.json()`, `req.body`, … (a failure). */
    unbounded: string[];
}

/** `source` with comments removed (so a comment naming a reader is not a read). */
function codeOf(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** What a route file reads its body with. */
export function bodyReadsOf(file: string): RouteBodyReads {
    const code = codeOf(readFileSync(path.join(REPO_ROOT, file), 'utf8'));
    const bounds: string[] = [];
    for (const m of code.matchAll(/\breadBoundedBytes\(\s*\w+\s*,\s*([^)]*)\)/g)) bounds.push(...(m[1].match(/\b[A-Z][A-Z0-9_]+\b/g) ?? [`<${m[1].trim()}>`]));
    if (/\breadJsonBody\(/.test(code)) bounds.push('JSON_BODY_MAX_BYTES');
    const sourceUpload = /\bwithSourceUpload\(/.test(code);
    if (sourceUpload) bounds.push('SOURCE_UPLOAD_MAX_BYTES');
    const multipart = /\.formData\s*\(/.test(code);
    const unbounded = [...code.matchAll(/\b(?:req|request)\s*\.\s*(?:arrayBuffer|text|blob|json|formData|bytes)\s*\(|\b(?:req|request)\s*\.\s*body\b/g)].map((m) => m[0]);
    return { file, bounds: [...new Set(bounds)], upload: sourceUpload || multipart, unbounded };
}

/** Whether the route reads a body larger than a JSON body, or is named by the owner: outside the proxy. */
export function readsLargeBody(reads: RouteBodyReads): boolean {
    return reads.upload || reads.bounds.some((b) => (BODY_BOUNDS[b] ?? Infinity) > JSON_BODY_MAX_BYTES) || reads.file in OWNER_NAMED_UPLOAD_ROUTES;
}

/** Every App Router route file under src/app, with what it reads. */
export function appRouteBodyReads(): RouteBodyReads[] {
    return routeHandlerFiles()
        .filter((f) => /^src\/app\/.*\/route\.ts$/.test(f))
        .map(bodyReadsOf);
}

/** The upload routes: every route file that reads a large body (or that the owner named). */
export function uploadRouteFiles(): string[] {
    return appRouteBodyReads().filter(readsLargeBody).map((r) => r.file);
}

/** `src/app/api/w/[workspaceSlug]/x/route.ts` → `/api/w/[workspaceSlug]/x` (route groups dropped). */
export function urlTemplateOf(file: string): string {
    const segments = file.replace(/^src\/app\//, '').replace(/\/route\.ts$/, '').split('/');
    return '/' + segments.filter((s) => !/^\(.*\)$/.test(s)).join('/');
}

/** A realistic path for a template: a provisioned workspace slug, cuid-shaped ids, a two-segment catch-all. */
export function samplePathOf(template: string): string {
    return template
        .split('/')
        .map((s) => {
            if (s === '[workspaceSlug]') return 'workspace-3fa9c1';
            if (/^\[\[?\.\.\./.test(s)) return 'callback/google';
            if (/^\[.+\]$/.test(s)) return 'cm4zq0k3t0000x8y2v7w1abcd';
            return s;
        })
        .join('/');
}

// ─── Next's own reading ──────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getMiddlewareMatchers } = require('next/dist/build/analysis/get-page-static-info') as {
    getMiddlewareMatchers: (matcher: unknown, nextConfig: unknown) => unknown;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getMiddlewareRouteMatcher } = require('next/dist/shared/lib/router/utils/middleware-route-matcher') as {
    getMiddlewareRouteMatcher: (matchers: unknown) => (pathname: string, req: unknown, query: unknown) => boolean;
};
// The server's own header route builder (case-insensitive unless `experimental.caseSensitiveRoutes`), not the build's.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildCustomRoute } = require('next/dist/server/lib/router-utils/filesystem') as {
    buildCustomRoute: (type: 'header', item: { source: string; headers: unknown[] }, basePath: string, caseSensitive?: boolean) => { match: (pathname: string) => unknown };
};

/**
 * The pathname Next matches a request by: the request target parsed as a URL (`parseUrl`, which resolves `.` and `..`
 * segments, `%2e` spellings included).
 */
export function nextPathname(rawPath: string): string {
    return new URL(rawPath, 'http://n').pathname;
}

/**
 * Whether Next answers `rawPath` with a redirect before the proxy or a header source runs (resolve-routes.js): a raw
 * `//` or `\` (308 to the path without it), or a pathname ending in `/` (its own trailing-slash 308, a redirect route
 * that runs before the proxy and returns no header route's headers). The same for every path, and outside the partition.
 */
export function redirectedBeforeEither(rawPath: string): boolean {
    if (/\\|\/\//.test(rawPath)) return true;
    const pathname = nextPathname(rawPath);
    return pathname !== '/' && pathname.endsWith('/');
}

/** Whether Next runs the proxy for `rawPath`: the matcher against the pathname OR its decoded form (resolve-routes.js). */
export function proxyRunsFor(matcher: readonly string[]): (rawPath: string) => boolean {
    const match = getMiddlewareRouteMatcher(getMiddlewareMatchers(matcher, {}));
    return (rawPath) => {
        if (redirectedBeforeEither(rawPath)) return false;
        const pathname = nextPathname(rawPath);
        let decoded = pathname;
        try {
            decoded = decodeURIComponent(pathname);
        } catch {
            /* Next matches the undecoded path alone */
        }
        return match(pathname, {}, {}) || match(decoded, {}, {});
    };
}

export interface ConfiguredHeaders {
    source: string;
    headers: Array<{ key: string; value: string }>;
}

export interface NextConfigReading {
    headers: ConfiguredHeaders[];
    proxyClientMaxBodySize: number | undefined;
}

/** next.config.mjs as Next loads it (an ESM file Jest cannot import): its `headers()` and its body limit. */
export function readNextConfig(nodeEnv: 'production' | 'test' = 'test'): NextConfigReading {
    const script =
        "const c = (await import('./next.config.mjs')).default; process.stdout.write(JSON.stringify({ headers: await c.headers(), proxyClientMaxBodySize: c.experimental?.proxyClientMaxBodySize }));";
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: REPO_ROOT, env: { ...process.env, NODE_ENV: nodeEnv }, encoding: 'utf8' });
    if (run.status !== 0) throw new Error(`next.config.mjs did not load: ${run.stderr}`);
    return JSON.parse(run.stdout) as NextConfigReading;
}

/** Which header sources apply to `rawPath`, as Next's server matches them (against the parsed pathname, any case). */
export function headerSourcesFor(headers: readonly ConfiguredHeaders[]): (rawPath: string) => string[] {
    const routes = headers.map((h) => ({ source: h.source, match: buildCustomRoute('header', { source: h.source, headers: [] }, '', undefined).match }));
    return (rawPath) => {
        if (redirectedBeforeEither(rawPath)) return [];
        const pathname = nextPathname(rawPath);
        return routes.filter((r) => r.match(pathname) !== false).map((r) => r.source);
    };
}
