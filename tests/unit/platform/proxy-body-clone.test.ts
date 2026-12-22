/**
 * The proxy's copy of a request body (the A-40 review's second round). Under `next start`, Next 16 clones the body of
 * every non-GET request its proxy runs for (`getCloneableBody` in next/dist/server/body-streams.js, called by
 * `runMiddleware`), holds all of it until it has arrived, and hands the route that copy; past
 * `experimental.proxyClientMaxBodySize` it drops the rest, and the route reads a body CUT SHORT. Next's default is
 * 10 MiB, which cut every upload between 10 and 20 MiB.
 *
 * Held here: the configured limit stands past every bound a route reads a body to (by a margin larger than a socket
 * read) and within the edge's own limit; over a real socket, Next's own clone at that limit hands the route a 15 MiB
 * upload whole, while at Next's default the route refuses the cut body BODY_INCOMPLETE rather than reading the shorter
 * file it became; and the clone has gathered the whole body before the route runs (why an upload is charged twice).
 */
import { readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { APPLE_RELAY_BODY_MAX_BYTES } from '@/lib/auth/apple-form-post-relay';
import { AUTH_POST_BODY_MAX_BYTES } from '@/lib/auth/credential-post';
import { BUNDLE_UPLOAD_MAX_BYTES } from '@/lib/bible/transfer-limits';
import { COVER_MAX_BYTES } from '@/lib/export/options';
import { readBoundedBytes } from '@/lib/http/bounded-body';
import { JSON_BODY_MAX_BYTES } from '@/lib/http/json-body';
import { SOURCE_UPLOAD_MAX_BYTES } from '@/lib/sources/vocabulary';
import { STRIPE_WEBHOOK_MAX_BYTES } from '@/app-layer/usecases/stripe-webhook';
import { REPO_ROOT, repoRelativeFiles } from '../../helpers/repo-files';

// Next's own clone, as `runMiddleware` uses it (CommonJS, from the installed build).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getCloneableBody } = require('next/dist/server/body-streams') as {
    getCloneableBody: (readable: http.IncomingMessage, sizeLimit?: number) => { cloneBodyStream(): NodeJS.ReadableStream; finalize(): Promise<void> };
};

const MiB = 1024 * 1024;
const config = readFileSync(path.join(REPO_ROOT, 'next.config.mjs'), 'utf8');

/** The configured limit, read from next.config.mjs as written (`PROXY_CLIENT_MAX_BODY_BYTES = a * b * c;`). */
function configuredLimit(): number {
    const m = /^const PROXY_CLIENT_MAX_BODY_BYTES = ([\d\s*]+);$/m.exec(config);
    if (!m) throw new Error('next.config.mjs declares no PROXY_CLIENT_MAX_BODY_BYTES');
    return m[1].split('*').reduce((product, factor) => product * Number(factor.trim()), 1);
}

/** Every bound a route reads a body to, by the constant `readBoundedBytes` is handed (the upload admission's is the bound). */
const BOUNDS: Record<string, number> = {
    APPLE_RELAY_BODY_MAX_BYTES,
    AUTH_POST_BODY_MAX_BYTES,
    BUNDLE_UPLOAD_MAX_BYTES,
    COVER_MAX_BYTES,
    JSON_BODY_MAX_BYTES,
    SOURCE_UPLOAD_MAX_BYTES,
    STRIPE_WEBHOOK_MAX_BYTES,
};

/** Caddy's `request_body max_size` (deploy/caddy/Caddyfile), in bytes (Caddy reads MB as 10^6, MiB as 2^20). */
function caddyMaxBytes(): number {
    const m = /max_size\s+(\d+)\s*(MB|MiB)\b/.exec(readFileSync(path.join(REPO_ROOT, 'deploy/caddy/Caddyfile'), 'utf8'));
    if (!m) throw new Error('the Caddyfile states no request_body max_size');
    return Number(m[1]) * (m[2] === 'MiB' ? MiB : 1_000_000);
}

/**
 * A server that does what `next start` does for a proxied POST: clone the body (the proxy reads none of it), wait for
 * the clone to finish (`runMiddleware`'s `finally`), then let the route read the request with `readBoundedBytes`.
 */
async function withServer(sizeLimit: number | undefined, run: (port: number, events: string[]) => Promise<void>): Promise<void> {
    const events: string[] = [];
    const server = http.createServer((req, res) => {
        void (async () => {
            const clone = getCloneableBody(req, sizeLimit);
            clone.cloneBodyStream();
            await clone.finalize();
            events.push('route runs');
            const route = new Request('http://inkquisitor.test/upload', {
                method: 'POST',
                headers: { 'content-length': String(req.headers['content-length']) },
                body: req as unknown as ReadableStream<Uint8Array>,
                duplex: 'half',
            } as RequestInit);
            try {
                const bytes = await readBoundedBytes(route, SOURCE_UPLOAD_MAX_BYTES);
                res.end(JSON.stringify({ length: bytes.byteLength, last: bytes[bytes.byteLength - 1] }));
            } catch (err) {
                res.statusCode = (err as { status?: number }).status ?? 500;
                res.end(JSON.stringify({ reason: (err as { details?: { reason?: string } }).details?.reason ?? 'UNKNOWN' }));
            }
        })();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        await run((server.address() as AddressInfo).port, events);
    } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
}

/** POST `size` bytes (the last one 7) in 64 KiB writes, and the answer; `events` records when the last write was sent. */
function post(port: number, size: number, events: string[]): Promise<{ status: number; body: { length?: number; last?: number; reason?: string } }> {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/upload', headers: { 'content-length': String(size), connection: 'close' } }, (res) => {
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

describe('the proxy’s copy of a request body (the A-40 review’s second round)', () => {
    it('is configured past every bound a route reads a body to, by more than a socket read, and within the edge’s limit', () => {
        expect(config).toMatch(/experimental: \{\s*proxyClientMaxBodySize: PROXY_CLIENT_MAX_BODY_BYTES,\s*\}/);
        const limit = configuredLimit();
        // Every route's bound is one of the constants above: a new bound fails here until it is weighed against the limit.
        const named = new Set<string>();
        for (const file of repoRelativeFiles().filter((f) => f.startsWith('src/') && f.endsWith('.ts'))) {
            const src = readFileSync(path.join(REPO_ROOT, file), 'utf8');
            for (const m of src.matchAll(/\breadBoundedBytes\(\s*req\s*,\s*([^)]*)\)/g)) {
                const constants = m[1].match(/\b[A-Z][A-Z0-9_]+\b/g) ?? [];
                expect([file, m[1], constants.length > 0]).toEqual([file, m[1], true]);
                for (const c of constants) named.add(c);
            }
        }
        expect([...named].filter((c) => !(c in BOUNDS))).toEqual([]);
        const largest = Math.max(...Object.values(BOUNDS));
        expect(largest).toBe(20 * MiB);
        expect(limit).toBeGreaterThanOrEqual(largest + MiB);
        expect(limit).toBeLessThanOrEqual(caddyMaxBytes());
    });

    it('hands the route a 15 MiB upload whole at the configured limit; at Next’s default the cut body is refused BODY_INCOMPLETE, never read short', async () => {
        const size = 15 * MiB;
        await withServer(configuredLimit(), async (port, events) => {
            expect(await post(port, size, events)).toEqual({ status: 200, body: { length: size, last: 7 } });
        });
        // Next warns as it cuts (its own console line); held here so the suite's output stays its own.
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            await withServer(undefined, async (port, events) => {
                expect(await post(port, size, events)).toEqual({ status: 400, body: { reason: 'BODY_INCOMPLETE' } });
            });
            expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([expect.stringContaining('Request body exceeded 10MB')]);
        } finally {
            warn.mockRestore();
        }
    }, 60_000);

    it('has gathered the whole body before the route runs: an upload is in memory before it is admitted, and is charged twice', async () => {
        await withServer(configuredLimit(), async (port, events) => {
            await post(port, 4 * MiB, events);
            expect(events).toEqual(['client sent all', 'route runs']);
        });
    }, 60_000);
});
