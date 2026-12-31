/**
 * ANOTHER ORIGIN, AND A FALSE HOST, ON THE ROUTES OF PHASE 14 (Phase 14.H, item 1, H1). Every route that brings a file in,
 * checks, prepares or decides on an asset, saves or builds a layout, or starts, decides on or rolls back a run, refuses a
 * write a page of another origin sends, before it reads the session, the body or the database. In the local edition, the
 * only one where these routes are offered, a request naming another host than the server's own is refused too, the
 * preview's reads among them. The routes are found from the folders, so a new one is held as soon as it is written. (That
 * the preview's files cannot be embedded by another origin is the proxy's `Cross-Origin-Resource-Policy: same-origin`,
 * held in `SECURITY_HEADERS` by `tests/unit/security/security-headers.test.ts` and on the hosted build by
 * `tests/e2e/security-headers.spec.ts`; no test reads it on a built local server.)
 */
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { CROSS_ORIGIN_REFUSED, HOST_REFUSED } from '@/lib/security/same-origin';

const API = path.join(process.cwd(), 'src', 'app', 'api', 'w', '[workspaceSlug]');
const PHASE_14 = /(?:^|\/)(?:assets|layout|engine|tools)(?:\/|$)/;
const MUTATIONS = ['POST', 'PUT', 'PATCH', 'DELETE'] as const;

function routeFiles(at: string): string[] {
    return readdirSync(at, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? routeFiles(path.join(at, e.name)) : e.name === 'route.ts' ? [path.join(at, e.name)] : []));
}
const ROUTES = routeFiles(API).filter((f) => PHASE_14.test(path.relative(API, path.dirname(f)).split(path.sep).join('/'))).sort();
type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
const params = { params: Promise.resolve({ workspaceSlug: 'w', bookId: 'b', assetId: 'a', versionId: 'v', errandId: 'e', elementId: 'l', projectLinkId: 'p', runId: 'r', callId: 'c', connectionId: 'n', id: 'i', file: 'f' }) };
const reasonOf = async (res: Response) => ((await res.json()) as { error?: { details?: { reason?: string } } }).error?.details?.reason;

describe('the routes of Phase 14', () => {
    it('are found: assets, layouts, runs and tools', () => {
        const names = ROUTES.map((f) => path.relative(API, f));
        expect(names.length).toBeGreaterThan(30);
        for (const part of ['assets/errands/route.ts', 'decision/route.ts', 'layout/builds/route.ts', 'preview/[file]/route.ts', 'engine/runs/route.ts']) expect(names.some((n) => n.split(path.sep).join('/').includes(part))).toBe(true);
    });

    it.each(ROUTES.map((f) => [path.relative(API, f).split(path.sep).join('/'), f]))('%s refuses a write another origin sends', async (_name, file) => {
        const mod = (await import(file)) as Partial<Record<(typeof MUTATIONS)[number], Handler>>;
        for (const method of MUTATIONS) {
            const handler = mod[method];
            if (!handler) continue;
            for (const headers of [{ 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { origin: 'https://elsewhere.example' }] as Array<Record<string, string>>) {
                const res = await handler(new NextRequest('http://localhost/api/x', { method, headers: { ...headers, 'content-type': 'text/plain' }, body: '{}' }), params);
                expect([method, res.status, await reasonOf(res)]).toEqual([method, 403, CROSS_ORIGIN_REFUSED]);
            }
        }
    });

    describe('in the local edition', () => {
        const kept = process.env.INKQUISITOR_EDITION;
        beforeAll(() => void (process.env.INKQUISITOR_EDITION = 'local'));
        afterAll(() => (kept === undefined ? delete process.env.INKQUISITOR_EDITION : (process.env.INKQUISITOR_EDITION = kept)));

        it.each(ROUTES.map((f) => [path.relative(API, f).split(path.sep).join('/'), f]))('%s refuses every method that names another host', async (_name, file) => {
            const mod = (await import(file)) as Partial<Record<string, Handler>>;
            for (const method of ['GET', ...MUTATIONS]) {
                const handler = mod[method];
                if (!handler) continue;
                const res = await handler(new NextRequest('http://localhost/api/x', { method, headers: { host: 'rebound.example', 'sec-fetch-site': 'same-origin' }, ...(method === 'GET' ? {} : { body: '{}' }) }), params);
                expect([method, res.status, await reasonOf(res)]).toEqual([method, 403, HOST_REFUSED]);
            }
        });
    });
});
