import createNextIntlPlugin from 'next-intl/plugin';

/**
 * Next.js configuration.
 *
 * Plain JavaScript (not next.config.ts) so the runtime image, which prunes
 * dev dependencies, can load it without TypeScript.
 *
 * Security headers (Phase 0.H). The proxy (src/proxy.ts) stamps the
 * content-security policy, with a per-request nonce, and the headers in
 * `SECURITY_HEADERS` (src/lib/security/csp.ts) on every response except the
 * static assets and the upload routes, which it does not run for. `headers()`
 * below gives those the same set with a policy of their own
 * (`STATIC_ASSET_CSP`, `UPLOAD_ROUTE_CSP`). The
 * list is repeated rather than imported because this file is loaded at run
 * time from an image that carries no TypeScript source;
 * tests/e2e/security-headers.spec.ts checks both copies on real responses.
 *
 * `serverExternalPackages` (Phase 0.4, the list inflect-compliance carries):
 * packages Node loads at run time rather than webpack bundling them, because
 * they use worker_threads, dynamic `require` or optional native modules that
 * do not survive bundling. BullMQ `require`s the optional
 * `@valkey/valkey-glide` inside a try/catch, which Node tolerates and webpack
 * refuses. PDFKit (Phase 1.3) and fontkit (#24), which embeds the PDF's font,
 * are loaded as published.
 *
 * `next build` runs with `--webpack` (see package.json), not Next 16's default
 * Turbopack, matching inflect-compliance: the strict CSP that Phase 0.H adds
 * needs the bundler runtime to put the nonce on every dynamically loaded
 * chunk, which webpack does and Turbopack does not.
 *
 * next-intl (Phase 0.2) is wired through its plugin, which aliases the
 * request config at src/i18n.ts. The locale lives in a cookie, not the URL,
 * so there is no i18n routing.
 *
 * THE LAYOUT WORKER IS ONE CHUNK (Phase 3.H). The story map lays itself out
 * in a Web Worker (`src/lib/canvas/auto-layout-worker.ts`, named
 * `LAYOUT_WORKER_CHUNK` by its constructor), and a worker's script runs under
 * the policy its OWN response carries — the static assets' `default-src
 * 'none'` above — so it may load no other script. Next's client chunking
 * splits modules a worker shares with the page (dagre, which the main thread
 * keeps as the fallback) into a chunk the worker would `importScripts`; the
 * worker's chunk is therefore left out of that splitting, whole.
 * `scripts/check-build.js` fails a build where it is not.
 *
 * THE PROXY'S COPY OF A REQUEST BODY (the A-40 review's second round; owner decision 10). Under `next start`, Next 16
 * clones the body of every request the proxy runs for that is not a GET or a HEAD, before the proxy runs and whether or
 * not anything reads it, and holds the whole body until it has arrived: the route reads that copy. Past
 * `experimental.proxyClientMaxBodySize` it drops the rest and the route gets a body CUT SHORT. So the routes that read
 * a LARGE body (a source upload, a research attachment, a manuscript import and its preview, a bible bundle or concept
 * note import, an export cover) are outside the proxy's matcher (src/proxy.ts): Next never copies their bodies, the
 * route admits an upload before its first byte is read, and a refused one is never gathered. `headers()` below gives
 * those paths the security headers with a policy of their own (`UPLOAD_ROUTE_HEADERS`), as it does the static assets.
 * Every other route's body is JSON within `JSON_BODY_MAX_BYTES` (2 MiB) or smaller, so the limit is that and a margin
 * (`PROXY_CLIENT_MAX_BODY_BYTES`), which is also the most any arriving body to a proxied path holds before its route
 * runs: a body past a route's own bound is still refused by that route, and a body cut short is refused by
 * `readBoundedBytes` (BODY_INCOMPLETE), never read as a shorter body.
 * tests/unit/platform/proxy-body-clone.test.ts holds both halves and runs Next's own clone over a real socket;
 * tests/unit/platform/proxy-matcher.test.ts holds the partition, with the upload routes found by what they call.
 */

/**
 * The most of a request body Next's proxy clone holds: the largest body a route the proxy runs for accepts (2 MiB, a
 * JSON body: `JSON_BODY_MAX_BYTES`; the upload routes are outside the proxy) and one MiB past it, more than one socket
 * read, so a body longer than a route's bound always reaches the route longer than that bound (a 413), never cut to
 * within it. Next's own default is 10 MiB; this is lower so a body arriving at any proxied path holds at most this.
 */
const PROXY_CLIENT_MAX_BODY_BYTES = 3 * 1024 * 1024;

/** The static assets' headers; `headers()` below. */
const STATIC_ASSET_HEADERS = [
    { key: 'Content-Security-Policy', value: "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
    // A worker started by a cross-origin isolated page must carry COEP itself (the layout worker is a static chunk).
    { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
    // HSTS here is fixed when the build is made, and one build serves both editions (10.3), so these paths carry it in
    // the local edition too, where the proxy leaves it out. Harmless there: a browser ignores the header on a response
    // that did not come over https (RFC 6797, section 8.1), and http://localhost never does.
    ...(process.env.NODE_ENV === 'production'
        ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]
        : []),
];

/**
 * The upload routes' headers (owner decision 10): the static assets' list with a policy of the upload routes' own,
 * `UPLOAD_ROUTE_CSP` in src/lib/security/csp.ts (a JSON answer loads nothing). The rest of the list is the proxy's
 * `SECURITY_HEADERS` and, in production, HSTS, as on every other response.
 */
const UPLOAD_ROUTE_HEADERS = [
    { key: 'Content-Security-Policy', value: "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" },
    ...STATIC_ASSET_HEADERS.filter((h) => h.key !== 'Content-Security-Policy'),
];

/**
 * One dynamic segment of an upload route's path: a workspace slug or a record id. Letters, digits and hyphens only, so
 * a path matched here has one spelling: no `%`, `.`, `_` or `\` (src/proxy.ts excludes exactly the same paths). The
 * literal segments match only in their own case (`experimental.caseSensitiveRoutes` below), as the proxy's matcher
 * and App Router's routes do: a case variant is the proxy's.
 */
const UPLOAD_SEGMENT = '[0-9A-Za-z-]+';

/**
 * The routes that read a large body, which the proxy does not run for (src/proxy.ts's matcher excludes exactly these).
 * tests/unit/platform/proxy-matcher.test.ts finds them by what they call and fails when a route reading a large body is
 * missing here or a path here serves anything else; a body read any other way than `readBoundedBytes` (`req.formData()`,
 * `r.arrayBuffer()`, in a route or a helper) is refused by tests/guards/incoming-request-body-reads.test.ts.
 */
const UPLOAD_ROUTE_SOURCES = [
    `/api/w/:workspaceSlug(${UPLOAD_SEGMENT})/books/:bookId(${UPLOAD_SEGMENT})/sources/upload`,
    `/api/w/:workspaceSlug(${UPLOAD_SEGMENT})/series/sources/upload`,
    `/api/w/:workspaceSlug(${UPLOAD_SEGMENT})/books/:bookId(${UPLOAD_SEGMENT})/manuscript/import`,
    `/api/w/:workspaceSlug(${UPLOAD_SEGMENT})/books/:bookId(${UPLOAD_SEGMENT})/manuscript/import/preview`,
    `/api/w/:workspaceSlug(${UPLOAD_SEGMENT})/books/:bookId(${UPLOAD_SEGMENT})/research/briefs/:briefId(${UPLOAD_SEGMENT})/sources`,
    `/api/w/:workspaceSlug(${UPLOAD_SEGMENT})/books/:bookId(${UPLOAD_SEGMENT})/import/bundle`,
    `/api/w/:workspaceSlug(${UPLOAD_SEGMENT})/books/:bookId(${UPLOAD_SEGMENT})/import/concept-note`,
    `/api/w/:workspaceSlug(${UPLOAD_SEGMENT})/books/:bookId(${UPLOAD_SEGMENT})/exports/cover`,
];

/**
 * THE TYPE CHECK'S HEAP. `next build` type-checks the whole project by starting `tsc --project` as a child process
 * (next/dist/lib/typescript/runTypeScriptCli.js), which takes the build process's environment, NODE_OPTIONS with it.
 * With Node's default heap (about 4 GB on CI's 16 GB runner) that check ran out of memory once the project passed
 * about 4.5 GB of types (2026-12-30, owner decision: one bigger heap, here, for every build: CI's Build and E2E, the
 * Local workflow and both images). Nothing is checked less, and the Typecheck gate is unchanged. A heap the caller
 * already set is kept (an operator's choice), and only `next build` is touched: `next dev` and `next start` read this
 * file too. Next's own build workers drop the heap option (their `isolatedMemory`), as before.
 */
export const BUILD_TYPE_CHECK_HEAP_MB = 8192;

/** The `NODE_OPTIONS` this process should hold, from its argv and the `NODE_OPTIONS` it was started with. */
export function buildNodeOptions(argv, nodeOptions) {
    const current = nodeOptions ?? '';
    const isNextBuild = argv[2] === 'build' && /(^|[\\/])next(\.js)?$/.test(argv[1] ?? '');
    if (!isNextBuild || /--max[-_]old[-_]space[-_]size/.test(current)) return current;
    return `${current} --max-old-space-size=${BUILD_TYPE_CHECK_HEAP_MB}`.trim();
}

process.env.NODE_OPTIONS = buildNodeOptions(process.argv, process.env.NODE_OPTIONS);
if (process.env.NODE_OPTIONS === '') delete process.env.NODE_OPTIONS;

/** The layout worker's chunk name: its constructor's `name` (src/lib/canvas/auto-layout-worker-factory.ts). */
const LAYOUT_WORKER_CHUNK = 'story-map-layout';

/** @type {import('next').NextConfig} */
const nextConfig = {
    poweredByHeader: false,
    experimental: {
        proxyClientMaxBodySize: PROXY_CLIENT_MAX_BODY_BYTES,
        // `headers()` sources match with regard to case, as the proxy's matcher and the app's routes do (the review of
        // owner decision 10). Without it every source matches any case, so an upload path's exclusion had to skip
        // every case variant too, and `…/exports/Cover`, which App Router serves by the GET of `exports/[exportId]`,
        // ran outside the proxy's read tier and gate. Next reads it only for custom routes (headers, redirects and
        // rewrites); this file declares headers alone, so nothing else moves.
        caseSensitiveRoutes: true,
    },
    webpack(config, { isServer }) {
        const split = config.optimization?.splitChunks;
        if (!isServer && split && typeof split === 'object') {
            const chunks = split.chunks;
            const before = (chunk) => (typeof chunks === 'function' ? chunks(chunk) : chunks === 'all' ? true : chunks === 'initial' ? chunk.canBeInitial() : !chunk.canBeInitial());
            split.chunks = (chunk) => chunk.name !== LAYOUT_WORKER_CHUNK && before(chunk);
        }
        return config;
    },
    async headers() {
        return [
            // Exactly the paths src/proxy.ts's matcher skips: something INSIDE
            // /_next/static/ (`:path+`, not `:path*`, so /_next/static itself
            // is the proxy's), and the optimiser's own path.
            { source: '/_next/static/:path+', headers: STATIC_ASSET_HEADERS },
            { source: '/_next/image', headers: STATIC_ASSET_HEADERS },
            // Exactly the upload routes the matcher skips (owner decision 10).
            ...UPLOAD_ROUTE_SOURCES.map((source) => ({ source, headers: UPLOAD_ROUTE_HEADERS })),
        ];
    },
    reactStrictMode: true,
    serverExternalPackages: [
        'pino',
        'pino-pretty',
        'thread-stream',
        '@opentelemetry/api',
        '@opentelemetry/resources',
        '@opentelemetry/sdk-trace',
        '@opentelemetry/sdk-metrics',
        '@opentelemetry/exporter-trace-otlp-http',
        '@opentelemetry/exporter-metrics-otlp-http',
        '@opentelemetry/semantic-conventions',
        '@sentry/nextjs',
        '@sentry/node',
        '@aws-sdk/client-s3',
        '@aws-sdk/s3-request-presigner',
        'bullmq',
        'ioredis',
        'nodemailer',
        // Phase 1.3: PDFKit, loaded from node_modules as published. Since #24
        // it embeds Noto Sans (read from <cwd>/fonts/noto-sans, which the
        // image copies) through fontkit, which src/lib/pdf/fonts.ts also
        // reads to know what the font covers: external too, so both use the
        // one copy in node_modules.
        'pdfkit',
        'fontkit',
        // Phase 5.H-a: the full export's AES zip writer, loaded as published (its
        // Web Worker and wasm assets are never bundled: it runs with workers off).
        '@zip.js/zip.js',
    ],
};

const withNextIntl = createNextIntlPlugin('./src/i18n.ts');

export default withNextIntl(nextConfig);
