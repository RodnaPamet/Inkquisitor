/**
 * The proxy's copy of a request body (the A-40 review's second round; owner decision 10). Under `next start`, Next 16
 * attaches a cloneable body to every request (`getCloneableBody` in next/dist/server/body-streams.js), and clones it for
 * every non-GET request its proxy runs for (`runMiddleware`'s `cloneBodyStream`), holds all of it until it has arrived
 * (`finalize`, in a `finally`), and hands the route that copy; past `experimental.proxyClientMaxBodySize` it drops the
 * rest, and the route reads a body CUT SHORT.
 *
 * Held here, over a real socket with Next's own clone, deciding whether to clone with the proxy's REAL matcher:
 *
 *   - the routes that read a large body (found by what they call, tests/helpers/upload-routes.ts, every other read of a
 *     request's body being refused by tests/guards/incoming-request-body-reads.test.ts) are outside the
 *     proxy, and are NOT copied: such a route runs as soon as the request's head has arrived, so it admits an upload,
 *     or refuses it, before the body has arrived, and an upload of 15 MiB reaches it whole;
 *   - every route the proxy runs for reads at most a JSON body (2 MiB), and the configured limit stands past that by
 *     more than a socket read and within the edge's own limit: a JSON body at its bound reaches its route whole, and a
 *     larger one is cut and refused BODY_INCOMPLETE, never read short;
 *   - a proxied route still runs only once the whole body has arrived.
 */
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn(async () => null) }));

import { readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { config as proxyConfig } from '@/proxy';
import { readBoundedBytes } from '@/lib/http/bounded-body';
import { JSON_BODY_MAX_BYTES } from '@/lib/http/json-body';
import { SOURCE_UPLOAD_MAX_BYTES } from '@/lib/sources/vocabulary';
import { REPO_ROOT } from '../../helpers/repo-files';
import {
    appRouteBodyReads,
    BODY_BOUNDS,
    bodyReaderSites,
    largeBodyReadProblems,
    proxyRunsFor,
    readNextConfig,
    readsLargeBody,
    samplePathOf,
    urlTemplateOf,
    type BodyReaderSite,
} from '../../helpers/upload-routes';

// Next's own clone, as `runMiddleware` uses it (CommonJS, from the installed build).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getCloneableBody } = require('next/dist/server/body-streams') as {
    getCloneableBody: (readable: http.IncomingMessage, sizeLimit?: number) => { cloneBodyStream(): NodeJS.ReadableStream; finalize(): Promise<void> };
};

const MiB = 1024 * 1024;
const proxyRuns = proxyRunsFor(proxyConfig.matcher);
const configuredLimit = readNextConfig().proxyClientMaxBodySize;

/** An upload route's path (a source upload) and a path the proxy runs for (an element save). */
const UPLOAD_PATH = samplePathOf('/api/w/[workspaceSlug]/books/[bookId]/sources/upload');
const PROXIED_PATH = samplePathOf('/api/w/[workspaceSlug]/books/[bookId]/elements');

/** Caddy's `request_body max_size` (deploy/caddy/Caddyfile), in bytes (Caddy reads MB as 10^6, MiB as 2^20). */
function caddyMaxBytes(): number {
    const m = /max_size\s+(\d+)\s*(MB|MiB)\b/.exec(readFileSync(path.join(REPO_ROOT, 'deploy/caddy/Caddyfile'), 'utf8'));
    if (!m) throw new Error('the Caddyfile states no request_body max_size');
    return Number(m[1]) * (m[2] === 'MiB' ? MiB : 1_000_000);
}

type Route = (req: http.IncomingMessage, res: http.ServerResponse, events: string[]) => Promise<void>;

/** A route that reads its body with `readBoundedBytes` to `bound`, and answers its length and last byte. */
const reading =
    (bound: number): Route =>
    async (req, res) => {
        const route = new Request('http://inkquisitor.test/upload', {
            method: 'POST',
            headers: { 'content-length': String(req.headers['content-length']) },
            body: req as unknown as ReadableStream<Uint8Array>,
            duplex: 'half',
        } as RequestInit);
        try {
            const bytes = await readBoundedBytes(route, bound);
            res.end(JSON.stringify({ length: bytes.byteLength, last: bytes[bytes.byteLength - 1] }));
        } catch (err) {
            res.statusCode = (err as { status?: number }).status ?? 500;
            res.end(JSON.stringify({ reason: (err as { details?: { reason?: string } }).details?.reason ?? 'UNKNOWN' }));
        }
    };

/** A route that refuses at once, reading nothing (a request with no session, or one the upload admission turns away). */
const refusing: Route = async (_req, res, events) => {
    events.push('route refuses');
    res.statusCode = 401;
    res.end(JSON.stringify({ reason: 'UNAUTHORIZED' }));
};

/**
 * A server that does what `next start` does for a POST: attach the cloneable body; when the proxy's matcher runs for
 * the path, clone it (the proxy reads none of it) and wait for the clone to finish (`runMiddleware`'s `finally`); then
 * let the route run.
 */
async function withServer(sizeLimit: number | undefined, route: Route, run: (port: number, events: string[]) => Promise<void>): Promise<void> {
    const events: string[] = [];
    const server = http.createServer((req, res) => {
        void (async () => {
            try {
                const clone = getCloneableBody(req, sizeLimit);
                if (proxyRuns(req.url ?? '/')) {
                    events.push('proxy copies the body');
                    clone.cloneBodyStream();
                    await clone.finalize();
                }
                events.push('route runs');
                await route(req, res, events);
            } catch {
                res.destroy();
            }
        })();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        await run((server.address() as AddressInfo).port, events);
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
}

/** POST `size` bytes (the last one 7) to `urlPath` in 64 KiB writes, and the answer; `events` records when the last write was sent. */
function post(port: number, urlPath: string, size: number, events: string[]): Promise<{ status: number; body: { length?: number; last?: number; reason?: string } }> {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: urlPath, headers: { 'content-length': String(size), connection: 'close' } }, (res) => {
            const parts: Buffer[] = [];
            res.on('data', (c: Buffer) => parts.push(c));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(parts).toString('utf8')) }));
        });
        req.on('error', reject);
        const chunk = 64 * 1024;
        let sent = 0;
        const write = () => {
            while (sent < size) {
                const n = Math.min(chunk, size - sent);
                const piece = Buffer.alloc(n, 1);
                sent += n;
                if (sent === size) piece[n - 1] = 7;
                if (!req.write(piece)) return void req.once('drain', write);
            }
            events.push('client sent all');
            req.end();
        };
        write();
    });
}

/**
 * Declare `size` bytes, send the first 64 KiB, and wait for the answer WITHOUT sending the rest: an answer can only come
 * from a route that ran before the body arrived. A route behind the proxy's copy never answers (the copy waits for the
 * rest), so after `waitMs` the request is given up and the test fails, naming it.
 */
function postFirstChunkAndAwaitAnswer(port: number, urlPath: string, size: number, waitMs: number): Promise<{ status: number; sentBeforeAnswer: number }> {
    return new Promise((resolve, reject) => {
        const first = 64 * 1024;
        const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: urlPath, headers: { 'content-length': String(size), connection: 'close' } }, (res) => {
            clearTimeout(timer);
            res.resume();
            resolve({ status: res.statusCode ?? 0, sentBeforeAnswer: first });
            req.destroy();
        });
        req.on('error', () => undefined);
        const timer = setTimeout(() => {
            req.destroy();
            reject(new Error(`no answer from ${urlPath} while its body was incomplete: the route did not run before the body arrived`));
        }, waitMs);
        req.write(Buffer.alloc(first, 1));
    });
}

describe('the proxy’s copy of a request body (the A-40 review’s second round; owner decision 10)', () => {
    it('is configured past every bound a route the proxy runs for reads, by more than a socket read, and within the edge’s limit; every larger bound is an upload route’s, outside the proxy', () => {
        expect(typeof configuredLimit).toBe('number');
        const limit = configuredLimit as number;
        // Every bound handed to readBoundedBytes anywhere is weighed (tests/helpers/upload-routes.ts names it), and a
        // bound past a JSON body's is read only by an upload route or the upload admission (the review of owner
        // decision 10: a helper reading an upload for a route behind the proxy would have its body copied and cut).
        // Every OTHER read of a request's body, anywhere under src/, is refused by the TypeScript checker in
        // tests/guards/incoming-request-body-reads.test.ts, so these calls are every read there is.
        const sites = bodyReaderSites();
        expect(sites.filter((s) => s.kind === 'call' && s.reader === 'readBoundedBytes').length).toBeGreaterThanOrEqual(6);
        expect(largeBodyReadProblems(sites)).toEqual([]);

        const reads = appRouteBodyReads();
        const proxied = reads.filter((r) => proxyRuns(samplePathOf(urlTemplateOf(r.file))));
        const outside = reads.filter((r) => !proxyRuns(samplePathOf(urlTemplateOf(r.file))));
        // The routes the proxy does not run for are exactly the upload routes.
        expect(outside.map((r) => r.file)).toEqual(reads.filter(readsLargeBody).map((r) => r.file));
        const largestProxied = Math.max(...proxied.flatMap((r) => r.bounds.map((b) => BODY_BOUNDS[b])));
        expect(largestProxied).toBe(JSON_BODY_MAX_BYTES);
        expect(limit).toBeGreaterThanOrEqual(largestProxied + MiB);
        expect(limit).toBeLessThanOrEqual(caddyMaxBytes());
        // Below every upload's bound: had an upload route stayed behind the proxy, its uploads would be cut.
        expect(limit).toBeLessThan(SOURCE_UPLOAD_MAX_BYTES);
    });

    it('refuses a large-body read anywhere but an upload route or the upload admission, and a use it cannot follow', () => {
        const site = (file: string, reader: string, kind: BodyReaderSite['kind'], bounds: string[] = [], oneConstant = true): BodyReaderSite => ({ file, line: 1, reader, kind, bounds, oneConstant });
        const route = 'src/app/api/w/[workspaceSlug]/books/[bookId]/archive/route.ts';
        const upload = 'src/app/api/w/[workspaceSlug]/books/[bookId]/import/bundle/route.ts';
        // A helper reading an upload for a route that calls only the helper (the reviewer's `readArchive(req)`).
        expect(largeBodyReadProblems([site('src/lib/bible/read-archive.ts', 'readBoundedBytes', 'call', ['SOURCE_UPLOAD_MAX_BYTES'])], [upload])).toEqual([
            "src/lib/bible/read-archive.ts:1 readBoundedBytes: a bound past a JSON body's outside an upload route and the upload admission",
        ]);
        // The admission called from a helper, so the route calling the helper is not found as an upload route.
        expect(largeBodyReadProblems([site('src/lib/bible/read-archive.ts', 'withSourceUpload', 'call')], [upload])).toEqual(['src/lib/bible/read-archive.ts:1 withSourceUpload: called outside a route file']);
        // An alias, a re-export or the reader handed on as a value.
        expect(largeBodyReadProblems([site(route, 'readBoundedBytes', 'other')], [upload])).toEqual([`${route}:1 readBoundedBytes: a use the scan cannot follow (alias, re-export or value)`]);
        // A bound no constant names, or one nobody weighed.
        expect(largeBodyReadProblems([site(upload, 'readBoundedBytes', 'call', [])], [upload])).toEqual([`${upload}:1 readBoundedBytes: a bound no constant names`]);
        expect(largeBodyReadProblems([site(route, 'readBoundedBytes', 'call', ['ARCHIVE_MAX_BYTES'])], [upload])).toEqual([
            `${route}:1 readBoundedBytes: ARCHIVE_MAX_BYTES is not weighed in BODY_BOUNDS`,
            // Unweighed is read as unbounded: past a JSON body's, so a route behind the proxy may not read it.
            `${route}:1 readBoundedBytes: a bound past a JSON body's outside an upload route and the upload admission`,
        ]);
        // A bound that is an expression of a constant (`JSON_BODY_MAX_BYTES * 10`), weighed as the constant alone.
        expect(largeBodyReadProblems([site(route, 'readBoundedBytes', 'call', ['JSON_BODY_MAX_BYTES'], false)], [upload])).toEqual([
            `${route}:1 readBoundedBytes: a bound that is not one named constant (it would be weighed as JSON_BODY_MAX_BYTES)`,
        ]);
        // What is allowed: an upload route's own large read, the admission's, a JSON read anywhere, a route's admission call.
        expect(
            largeBodyReadProblems(
                [
                    site(upload, 'readBoundedBytes', 'call', ['BUNDLE_UPLOAD_MAX_BYTES']),
                    // The admission's `size ?? SOURCE_UPLOAD_MAX_BYTES`: its callers are upload routes, its size the length it admitted.
                    site('src/lib/sources/upload-admission.ts', 'readBoundedBytes', 'call', ['SOURCE_UPLOAD_MAX_BYTES'], false),
                    site('src/lib/http/json-body.ts', 'readBoundedBytes', 'call', ['JSON_BODY_MAX_BYTES']),
                    site('src/app/api/w/[workspaceSlug]/series/sources/upload/route.ts', 'withSourceUpload', 'call'),
                    site(route, 'readBoundedBytes', 'import'),
                ],
                [upload],
            ),
        ).toEqual([]);
    });

    it('does not copy an upload route’s body: the route runs, and can refuse, before the body has arrived', async () => {
        expect(proxyRuns(UPLOAD_PATH)).toBe(false);
        await withServer(configuredLimit, refusing, async (port, events) => {
            expect(await postFirstChunkAndAwaitAnswer(port, UPLOAD_PATH, 15 * MiB, 10_000)).toEqual({ status: 401, sentBeforeAnswer: 64 * 1024 });
            expect(events).toEqual(['route runs', 'route refuses']);
        });
    }, 30_000);

    it('hands an upload route a 15 MiB upload whole; behind the proxy the same body is cut at the limit and refused BODY_INCOMPLETE, never read short', async () => {
        const size = 15 * MiB;
        await withServer(configuredLimit, reading(SOURCE_UPLOAD_MAX_BYTES), async (port, events) => {
            expect(await post(port, UPLOAD_PATH, size, events)).toEqual({ status: 200, body: { length: size, last: 7 } });
            expect(events).not.toContain('proxy copies the body');
        });
        // Next warns as it cuts (its own console line); held here so the suite's output stays its own.
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            await withServer(configuredLimit, reading(SOURCE_UPLOAD_MAX_BYTES), async (port, events) => {
                expect(await post(port, PROXIED_PATH, size, events)).toEqual({ status: 400, body: { reason: 'BODY_INCOMPLETE' } });
            });
            expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([expect.stringContaining('Request body exceeded 3MB')]);
        } finally {
            warn.mockRestore();
        }
    }, 60_000);

    it('hands a route the proxy runs for a JSON body at its bound whole, gathered before the route runs', async () => {
        await withServer(configuredLimit, reading(JSON_BODY_MAX_BYTES), async (port, events) => {
            expect(await post(port, PROXIED_PATH, JSON_BODY_MAX_BYTES, events)).toEqual({ status: 200, body: { length: JSON_BODY_MAX_BYTES, last: 7 } });
            // Whenever the copy began, the route ran only once the client had sent the whole body.
            expect(events.filter((e) => e !== 'proxy copies the body')).toEqual(['client sent all', 'route runs']);
            expect(events).toContain('proxy copies the body');
        });
    }, 60_000);
});
