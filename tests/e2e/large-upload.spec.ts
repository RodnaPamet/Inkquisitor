import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

/**
 * A file past Next's default proxy body limit reaches its route whole, through the production build (the A-40
 * review's second round). Under `next start` the route reads the proxy's copy of a request body, which Next cuts at
 * `experimental.proxyClientMaxBodySize` (next.config.mjs; 10 MiB by default): a source upload of 15 MB, well inside
 * its own 20 MB bound, used to reach the reader cut at 10 MiB and be refused as a malformed archive. Requests only (the
 * test sign-in over HTTP, as the load harness signs in), no browser.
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

test('a 15 MB source upload reaches the reader whole, not cut at Next’s default proxy body limit', async ({ request }, testInfo) => {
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
    const res = await request.post(`/api/w/${slug}/books/${book.book.id}/sources`, {
        data: file,
        headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'x-source-filename': 'long-draft.docx' },
    });
    // Cut at 10 MiB, the archive lost its last part and its directory: 400 (SOURCE_ARCHIVE_REFUSED, BODY_INCOMPLETE since).
    expect([res.status(), res.status() === 201 ? null : await res.text()]).toEqual([201, null]);
    const { source } = (await res.json()) as { source: { filename: string; format: string; byteLength: number; chunkCount: number } };
    expect(source).toMatchObject({ filename: 'long-draft.docx', format: 'DOCX', byteLength: file.byteLength, chunkCount: 1 });
});
