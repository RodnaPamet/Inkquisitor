/**
 * The routes that read a LARGE body, found by what they call (owner decision 10), and Next's own reading of the proxy's
 * matcher and next.config.mjs's header sources. Shared by tests/unit/platform/proxy-matcher.test.ts (the partition)
 * and tests/unit/platform/proxy-body-clone.test.ts (what the proxy's copy holds).
 *
 * A route reads a large body when it calls `withSourceUpload` (a file to be read), hands `readBoundedBytes` a bound
 * above `JSON_BODY_MAX_BYTES`, or parses multipart (`formData`, on a body `readBoundedBytes` has already read). Those
 * routes are outside the proxy, because Next copies the body of every non-GET request the proxy runs for before the
 * proxy or the route runs (next.config.mjs). The concept-note import reads JSON within 2 MiB and is outside too,
 * because the owner's decision names it.
 *
 * That finds every such route because a request's body is read by `readBoundedBytes` ALONE: every other read of an
 * incoming request's body under src/ — `req.formData()`, `r.arrayBuffer()`, `req.body`, a destructured or element
 * member, in a route or in any helper, whatever the request is called — is refused by the TypeScript checker
 * (tests/guards/incoming-request-body-reads.test.ts, tests/helpers/incoming-body-reads.ts), not by this file's
 * reading of route sources. What this file does with the reader's calls: each `readBoundedBytes` call anywhere under
 * src/ is found in the syntax tree (`bodyReaderSites`), its bound must be ONE named constant that `BODY_BOUNDS`
 * weighs, and a bound past a JSON body's may be read only by an upload route or the upload admission
 * (`largeBodyReadProblems`); `withSourceUpload` may be called only from a route file, which it makes an upload route.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { APPLE_RELAY_BODY_MAX_BYTES } from '@/lib/auth/apple-form-post-relay';
import { AUTH_POST_BODY_MAX_BYTES } from '@/lib/auth/credential-post';
import { BUNDLE_UPLOAD_MAX_BYTES } from '@/lib/bible/transfer-limits';
import { COVER_MAX_BYTES } from '@/lib/export/options';
import { JSON_BODY_MAX_BYTES } from '@/lib/http/json-body';
import { SOURCE_UPLOAD_MAX_BYTES } from '@/lib/sources/vocabulary';
import { STRIPE_WEBHOOK_MAX_BYTES } from '@/app-layer/usecases/stripe-webhook';
import { routeHandlerFiles } from './api-routes';
import { REPO_ROOT, repoRelativeFiles } from './repo-files';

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
    /** Whether it reads a file to be read (`withSourceUpload`) or parses a multipart body. */
    upload: boolean;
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
    // A multipart body parsed in the route (on bytes `readBoundedBytes` read: the request's own `formData()` is refused
    // by tests/guards/incoming-request-body-reads.test.ts, wherever it is).
    const multipart = /\.formData\s*\(/.test(code);
    return { file, bounds: [...new Set(bounds)], upload: sourceUpload || multipart };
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

/**
 * `src/app/api/w/[workspaceSlug]/x/route.ts` → `/api/w/[workspaceSlug]/x`, and a page's file likewise (route groups
 * dropped; the root page is `/`).
 */
export function urlTemplateOf(file: string): string {
    const segments = file
        .replace(/^src\/app\/?/, '')
        .replace(/(?:^|\/)(?:route\.ts|page\.tsx)$/, '')
        .split('/')
        .filter((s) => s !== '' && !/^\(.*\)$/.test(s));
    return '/' + segments.join('/');
}

/** Every App Router template a request can be routed to: each route handler's and each page's. */
export function appTemplates(): string[] {
    const files = repoRelativeFiles().filter((f) => /^src\/app\/(?:.*\/)?(?:route\.ts|page\.tsx)$/.test(f));
    return [...new Set(files.map(urlTemplateOf))].sort();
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

// ─── Where a large body may be read ──────────────────────────────────────────

/**
 * The one file besides an upload route that may read a body past a JSON body's bound: the upload admission, whose
 * callers are found by `withSourceUpload` (and so are upload routes, outside the proxy).
 */
export const UPLOAD_ADMISSION_FILE = 'src/lib/sources/upload-admission.ts';

/** The body readers whose callers decide whether a route is an upload route, each in the file that defines it. */
const BODY_READERS: Readonly<Record<string, string>> = {
    readBoundedBytes: 'src/lib/http/bounded-body.ts',
    withSourceUpload: UPLOAD_ADMISSION_FILE,
};

export interface BodyReaderSite {
    file: string;
    line: number;
    reader: string;
    /** What the site is: an import, the definition, a call, or anything else (a use the scan cannot follow). */
    kind: 'import' | 'definition' | 'call' | 'other';
    /** For a `readBoundedBytes` call: the bound constants its second argument names. */
    bounds: string[];
    /**
     * For a `readBoundedBytes` call: whether its bound is exactly one named constant (`readBoundedBytes(req, X)`).
     * An expression (`X * 10`, `Math.max(X, n)`) would be weighed as the constant it names. True for any other site.
     */
    oneConstant: boolean;
}

/** Every reference to a body reader in a source file under src/, read from the syntax tree (comments are not code). */
export function bodyReaderSites(): BodyReaderSite[] {
    const sites: BodyReaderSite[] = [];
    for (const file of repoRelativeFiles().filter((f) => f.startsWith('src/') && /\.(?:ts|tsx|mts|cts)$/.test(f))) {
        const text = readFileSync(path.join(REPO_ROOT, file), 'utf8');
        if (!Object.keys(BODY_READERS).some((r) => text.includes(r))) continue;
        const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
        const visit = (node: ts.Node): void => {
            if (ts.isIdentifier(node) && node.text in BODY_READERS) {
                const reader = node.text;
                const parent = node.parent;
                const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
                let kind: BodyReaderSite['kind'] = 'other';
                let bounds: string[] = [];
                let oneConstant = true;
                if (ts.isImportSpecifier(parent) && parent.propertyName === undefined && parent.name === node && !parent.isTypeOnly) kind = 'import';
                else if (ts.isFunctionDeclaration(parent) && parent.name === node && file === BODY_READERS[reader]) kind = 'definition';
                else if (ts.isCallExpression(parent) && parent.expression === node) {
                    kind = 'call';
                    if (reader === 'readBoundedBytes') {
                        const bound = parent.arguments[1];
                        bounds = bound ? [...new Set(bound.getText(sf).match(/\b[A-Z][A-Z0-9_]+\b/g) ?? [])] : [];
                        oneConstant = bound !== undefined && ts.isIdentifier(bound) && /^[A-Z][A-Z0-9_]+$/.test(bound.text);
                    }
                }
                sites.push({ file, line, reader, kind, bounds, oneConstant });
            }
            ts.forEachChild(node, visit);
        };
        visit(sf);
    }
    return sites;
}

/**
 * The body-reader sites that would read a large body behind the proxy, or that the scan cannot follow, each named: a
 * `readBoundedBytes` call to a bound past a JSON body's anywhere but an upload route or the upload admission, a
 * `withSourceUpload` call anywhere but a route file (which it makes an upload route), a bound no constant names, one
 * that is an expression rather than one named constant (but in the upload admission, whose callers are all upload
 * routes and whose bound is the declared length it admitted, at most `SOURCE_UPLOAD_MAX_BYTES`), one that
 * `BODY_BOUNDS` does not weigh, and any use that is not an import, the definition or a direct call (an alias, a
 * re-export, the reader passed as a value: a helper reading for a route the scan would not see).
 */
export function largeBodyReadProblems(sites: readonly BodyReaderSite[] = bodyReaderSites(), uploadFiles: readonly string[] = uploadRouteFiles()): string[] {
    const problems: string[] = [];
    for (const site of sites) {
        const at = `${site.file}:${site.line} ${site.reader}`;
        if (site.kind === 'other') problems.push(`${at}: a use the scan cannot follow (alias, re-export or value)`);
        if (site.kind !== 'call') continue;
        if (site.reader === 'withSourceUpload' && !/^src\/app\/(?:.*\/)?route\.ts$/.test(site.file)) problems.push(`${at}: called outside a route file`);
        if (site.reader !== 'readBoundedBytes') continue;
        if (site.bounds.length === 0) problems.push(`${at}: a bound no constant names`);
        else if (!site.oneConstant && site.file !== UPLOAD_ADMISSION_FILE) problems.push(`${at}: a bound that is not one named constant (it would be weighed as ${site.bounds.join(', ')})`);
        for (const b of site.bounds.filter((x) => !(x in BODY_BOUNDS))) problems.push(`${at}: ${b} is not weighed in BODY_BOUNDS`);
        const large = site.bounds.some((b) => (BODY_BOUNDS[b] ?? Infinity) > JSON_BODY_MAX_BYTES);
        if (large && site.file !== UPLOAD_ADMISSION_FILE && !uploadFiles.includes(site.file)) problems.push(`${at}: a bound past a JSON body's outside an upload route and the upload admission`);
    }
    return problems;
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

// App Router's own route ordering and matching (filesystem.js: `sortDynamicRoutes`, `buildFilesystemDynamicRoute`).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getSortedRoutes, isDynamicRoute } = require('next/dist/shared/lib/router/utils') as {
    getSortedRoutes: (routes: string[]) => string[];
    isDynamicRoute: (route: string) => boolean;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getNamedRouteRegex } = require('next/dist/shared/lib/router/utils/route-regex') as {
    getNamedRouteRegex: (route: string, options: { prefixRouteKeys: boolean; includePrefix: boolean; includeSuffix: boolean }) => unknown;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getRouteMatcher } = require('next/dist/shared/lib/router/utils/route-matcher') as {
    getRouteMatcher: (regex: unknown) => (pathname: string) => false | Record<string, unknown>;
};

/**
 * The template App Router serves `rawPath` by, or null for none, as `next start` resolves it (resolve-routes.js's
 * `checkTrue`): a template equal to the pathname (or its decoded form) first, then the dynamic templates in Next's own
 * order (static segments before dynamic ones, `getSortedRoutes`), the first whose regex matches. Every segment matches
 * only in its own case.
 */
export function appRouteResolver(templates: readonly string[]): (rawPath: string) => string | null {
    const exact = new Set(templates);
    const dynamic = getSortedRoutes(templates.filter((t) => isDynamicRoute(t))).map((page) => ({
        page,
        match: getRouteMatcher(getNamedRouteRegex(page, { prefixRouteKeys: true, includePrefix: true, includeSuffix: true })),
    }));
    return (rawPath) => {
        const pathname = nextPathname(rawPath);
        let decoded = pathname;
        try {
            decoded = decodeURIComponent(pathname);
        } catch {
            /* matched undecoded alone */
        }
        if (exact.has(pathname)) return pathname;
        if (exact.has(decoded)) return decoded;
        for (const route of dynamic) if (route.match(pathname) !== false) return route.page;
        return null;
    };
}

/** One dynamic segment of a path the proxy skips: the matcher's (and next.config.mjs's) `[0-9A-Za-z-]+`. */
export const SKIPPED_SEGMENT = /^[0-9A-Za-z-]+$/;

type TemplateSegment = { kind: 'literal'; value: string } | { kind: 'dynamic' } | { kind: 'catch-all'; optional: boolean };

function segmentsOf(template: string): TemplateSegment[] {
    return template
        .split('/')
        .filter(Boolean)
        .map((s): TemplateSegment => {
            if (/^\[\[\.\.\..+\]\]$/.test(s)) return { kind: 'catch-all', optional: true };
            if (/^\[\.\.\..+\]$/.test(s)) return { kind: 'catch-all', optional: false };
            if (/^\[.+\]$/.test(s)) return { kind: 'dynamic' };
            return { kind: 'literal', value: s };
        });
}

/**
 * A path the proxy skips for `upload` (an upload route's template: each literal segment as written, each dynamic one
 * `[0-9A-Za-z-]+`) that `other` (any template) also matches, or null when no path matches both. Every path in the
 * upload route's set matches its own regex, so one that App Router serves by another template is served by a template
 * whose set meets the upload route's; this is that meeting's witness, and resolving it says which of the two wins.
 */
export function sharedPathOf(upload: string, other: string): string | null {
    const u = segmentsOf(upload);
    const o = segmentsOf(other);
    if (u.some((s) => s.kind === 'catch-all')) throw new Error(`an upload route is a catch-all: ${upload}`);
    const sample = 'cm4zq0k3t0000x8y2v7w1abcd';
    const witness: string[] = [];
    for (let i = 0; i < u.length; i++) {
        const os = o[i];
        const us = u[i];
        if (os === undefined) return null;
        if (os.kind === 'catch-all') {
            // The rest of the upload route's path is the catch-all's: its own literals, a sample for each dynamic one.
            for (const rest of u.slice(i)) witness.push(rest.kind === 'literal' ? rest.value : sample);
            return '/' + witness.join('/');
        }
        if (us.kind === 'literal' && os.kind === 'literal') {
            if (us.value !== os.value) return null;
            witness.push(us.value);
        } else if (us.kind === 'literal') witness.push(us.value);
        else if (os.kind === 'literal') {
            if (!SKIPPED_SEGMENT.test(os.value)) return null;
            witness.push(os.value);
        } else witness.push(sample);
    }
    // The other template is longer: only an optional catch-all right after the shared part matches the same path.
    if (o.length > u.length && !(o.length === u.length + 1 && o[u.length].kind === 'catch-all' && (o[u.length] as { optional: boolean }).optional)) return null;
    return '/' + witness.join('/');
}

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
    /** `experimental.caseSensitiveRoutes`: whether the header sources match only in their own case. */
    caseSensitiveRoutes: boolean;
}

/** next.config.mjs as Next loads it (an ESM file Jest cannot import): its `headers()`, its body limit and its case rule. */
export function readNextConfig(nodeEnv: 'production' | 'test' = 'test'): NextConfigReading {
    const script =
        "const c = (await import('./next.config.mjs')).default; process.stdout.write(JSON.stringify({ headers: await c.headers(), proxyClientMaxBodySize: c.experimental?.proxyClientMaxBodySize, caseSensitiveRoutes: c.experimental?.caseSensitiveRoutes === true }));";
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: REPO_ROOT, env: { ...process.env, NODE_ENV: nodeEnv }, encoding: 'utf8' });
    if (run.status !== 0) throw new Error(`next.config.mjs did not load: ${run.stderr}`);
    return JSON.parse(run.stdout) as NextConfigReading;
}

/**
 * Which header sources apply to `rawPath`, as Next's server matches them: against the parsed pathname, in any case
 * unless the configuration's `caseSensitiveRoutes` says otherwise (`filesystem.js` passes it to `buildCustomRoute`).
 */
export function headerSourcesFor(configured: Pick<NextConfigReading, 'headers' | 'caseSensitiveRoutes'>): (rawPath: string) => string[] {
    const routes = configured.headers.map((h) => ({ source: h.source, match: buildCustomRoute('header', { source: h.source, headers: [] }, '', configured.caseSensitiveRoutes).match }));
    return (rawPath) => {
        if (redirectedBeforeEither(rawPath)) return [];
        const pathname = nextPathname(rawPath);
        return routes.filter((r) => r.match(pathname) !== false).map((r) => r.source);
    };
}
