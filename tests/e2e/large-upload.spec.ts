import { randomBytes } from 'node:crypto';
import http from 'node:http';
import { expect, test } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { UPLOAD_ROUTE_TEMPLATES, uploadPathOf } from './upload-paths';

/**
 * A large upload through the production build (the A-40 review's second round; owner decision 10). Under `next start`
 * Next copies the body of every non-GET request the proxy runs for before the proxy or the route runs, holding all of
 * it until it has arrived, and cuts it at `experimental.proxyClientMaxBodySize` (next.config.mjs): a source upload of
 * 15 MB, well inside its own 20 MB bound, once reached the reader cut at 10 MiB and was refused as a malformed archive.
 * The upload routes are now outside the proxy (src/proxy.ts), so Next copies nothing: a 15 MB upload reaches the reader
 * whole, and an upload route answers (here, refuses a request with no session) before its body has arrived. Requests
 * only (the test sign-in over HTTP, as the load harness signs in), no browser.
 */

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

/** A Word file of about `size` bytes: one paragraph, and a stored (uncompressed) media part of random bytes before it. */
function largeDocx(size: number): Buffer {
    return Buffer.from(
        zipSync({
            '[Content_Types].xml': strToU8(
                '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="bin" ContentType="application/octet-stream"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
            ),
            '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
            'word/media/padding.bin': [new Uint8Array(randomBytes(size)), { level: 0 }],
            // Last in the archive, as the central directory after it: a body cut anywhere before its end loses both.
            'word/document.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W}"><w:body><w:p><w:r><w:t>Wren never learned to swim.</w:t></w:r></w:p></w:body></w:document>`),
        }),
    );
}

test('a 15 MB source upload reaches the reader whole, not cut by a proxy copy', async ({ request }, testInfo) => {
    test.setTimeout(120_000);
    const origin = String(testInfo.project.use.baseURL);
    const email = `large-upload-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}@example.test`;
    const csrf = (await (await request.get('/api/auth/csrf')).json()) as { csrfToken: string };
    const signedIn = await request.post('/api/auth/callback/test-sign-in', {
        form: { csrfToken: csrf.csrfToken, email, name: 'Large Upload', callbackUrl: new URL('/', origin).toString(), json: 'true' },
    });
    expect(signedIn.ok()).toBe(true);
    const home = await request.get('/', { maxRedirects: 0 });
    const slug = /\/w\/([a-z0-9-]+)/.exec(home.headers()['location'] ?? '')?.[1];
    expect(slug).toBeTruthy();
    const book = (await (await request.post(`/api/w/${slug}/books`, { data: { title: 'The Long Draft' } })).json()) as { book: { id: string } };

    const file = largeDocx(15 * 1024 * 1024);
    expect(file.byteLength).toBeGreaterThan(15 * 1024 * 1024);
    const res = await request.post(`/api/w/${slug}/books/${book.book.id}/sources/upload`, {
        data: file,
        headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'x-source-filename': 'long-draft.docx' },
    });
    // Cut at 10 MiB, the archive lost its last part and its directory: 400 (SOURCE_ARCHIVE_REFUSED, BODY_INCOMPLETE since).
    expect([res.status(), res.status() === 201 ? null : await res.text()]).toEqual([201, null]);
    const { source } = (await res.json()) as { source: { filename: string; format: string; byteLength: number; chunkCount: number } };
    expect(source).toMatchObject({ filename: 'long-draft.docx', format: 'DOCX', byteLength: file.byteLength, chunkCount: 1 });
});

/**
 * Declare `size` bytes, send the first 64 KiB, and wait for the answer WITHOUT sending the rest: only a route that ran
 * before the body arrived can answer. Behind the proxy's copy no answer comes (Next waits for the whole body first),
 * so after `waitMs` the request is given up and the test fails, naming the path.
 */
function firstChunkThenAnswer(origin: string, path: string, size: number, waitMs: number): Promise<{ status: number; headers: http.IncomingHttpHeaders }> {
    const url = new URL(path, origin);
    return new Promise((resolve, reject) => {
        const req = http.request({ host: url.hostname, port: url.port, method: 'POST', path: url.pathname, headers: { 'content-type': 'application/octet-stream', 'content-length': String(size), connection: 'close' } }, (res) => {
            clearTimeout(timer);
            res.resume();
            resolve({ status: res.statusCode ?? 0, headers: res.headers });
            req.destroy();
        });
        req.on('error', () => undefined);
        const timer = setTimeout(() => {
            req.destroy();
            reject(new Error(`no answer from ${path} while its body was incomplete: Next held the request until its body arrived`));
        }, waitMs);
        req.write(Buffer.alloc(64 * 1024, 1));
    });
}

test('every upload route answers before its body has arrived: Next does not copy it first (owner decision 10)', async ({ baseURL }) => {
    test.setTimeout(120_000);
    const origin = String(baseURL);
    for (const template of UPLOAD_ROUTE_TEMPLATES) {
        const path = uploadPathOf(template, { workspaceSlug: 'workspace-3fa9c1' });
        // No session: the route's own check refuses it (the proxy, which used to, does not run for it).
        const answer = await firstChunkThenAnswer(origin, path, 15 * 1024 * 1024, 20_000);
        expect([path, answer.status, typeof answer.headers['x-request-id']]).toEqual([path, 401, 'string']);
    }
});
