/**
 * Admitting an upload before its route reads it (the A-40 review and its second round): one in flight a workspace,
 * `UPLOADS_IN_FLIGHT_MAX` a process and `UPLOAD_MEMORY_MAX_BYTES` charged in all (each upload at twice its declared size:
 * the body Next gathered before the route ran, and the buffer the route copies it into), each held to the end of its
 * read, so the web container's memory budget can count them and one account sending slow uploads cannot hold every
 * author's reader. Past any bound an upload is refused at once, its body unread by the route, with the reader's own 429.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { RateLimitedError } from '@/lib/errors/types';
import { parseSource } from '@/lib/sources/parse';
import { _parseWorkerSlots, PARSE_WAITING_MAX, PARSE_WORKERS_MAX } from '@/lib/sources/parse-worker';
import { _uploadBytesCharged, _uploadsInFlight, READER_BUSY_RETRY_AFTER_SECONDS, UPLOAD_COPIES, UPLOAD_MEMORY_MAX_BYTES, UPLOADS_IN_FLIGHT_MAX, UPLOADS_PER_WORKSPACE_MAX, withSourceUpload } from '@/lib/sources/upload-admission';
import { SOURCE_UPLOAD_MAX_BYTES } from '@/lib/sources/vocabulary';
import { makeDocx } from '../../helpers/source-files';
import { REPO_ROOT, repoRelativeFiles } from '../../helpers/repo-files';

/**
 * A request whose body counts how often it is pulled: a refused upload reads none of it. It declares its length, as a
 * browser's upload always does, unless `declared` says otherwise (`null`: none, chunked).
 */
function upload(bytes: Uint8Array, declared: number | null = bytes.byteLength): { req: Request; pulls: () => number } {
    let pulls = 0;
    // No high-water mark: nothing is pulled until a reader asks.
    const body = new ReadableStream<Uint8Array>(
        {
            pull(controller) {
                pulls++;
                controller.enqueue(bytes);
                controller.close();
            },
        },
        { highWaterMark: 0 },
    );
    const headers: Record<string, string> = declared === null ? {} : { 'content-length': String(declared) };
    const req = new Request('http://inkquisitor.test/upload', { method: 'POST', body, duplex: 'half', headers } as RequestInit);
    return { req, pulls: () => pulls };
}

function gate(): { wait: Promise<void>; open: () => void } {
    let open!: () => void;
    const wait = new Promise<void>((resolve) => (open = resolve));
    return { wait, open };
}

async function refusalOf(p: Promise<unknown>): Promise<unknown> {
    try {
        await p;
    } catch (err) {
        return err instanceof RateLimitedError ? err.details : err;
    }
    return 'ADMITTED';
}

const BUSY = { reason: 'SOURCE_READER_BUSY', retryAfterSeconds: READER_BUSY_RETRY_AFTER_SECONDS };
const tick = () => new Promise<void>((r) => setImmediate(r));

describe('admitting an upload (the A-40 review)', () => {
    afterEach(() => {
        expect(_uploadsInFlight()).toBe(0);
        expect(_uploadBytesCharged()).toBe(0);
    });

    it('holds one upload a workspace from before its route reads it to the end of its use; a second is refused at once, unread', async () => {
        expect(UPLOADS_PER_WORKSPACE_MAX).toBe(1);
        const held = gate();
        const first = upload(new Uint8Array([1, 2, 3]));
        const running = withSourceUpload(first.req, 'ws-a', async (bytes) => {
            await held.wait;
            return bytes.byteLength;
        });
        try {
            await tick();
            expect(_uploadsInFlight('ws-a')).toBe(1);
            expect(first.pulls()).toBeGreaterThan(0);
            const second = upload(new Uint8Array([4]));
            expect(await refusalOf(withSourceUpload(second.req, 'ws-a', async () => 'read'))).toEqual(BUSY);
            expect(second.pulls()).toBe(0);
            // Another workspace is not held back by it.
            expect(await withSourceUpload(upload(new Uint8Array([5, 6])).req, 'ws-b', async (bytes) => bytes.byteLength)).toBe(2);
        } finally {
            held.open();
        }
        expect(await running).toBe(3);
        // Let go once its use settled, a refusal included.
        await expect(withSourceUpload(upload(new Uint8Array([7])).req, 'ws-a', async () => Promise.reject(new Error('the usecase refused')))).rejects.toThrow('the usecase refused');
        expect(await withSourceUpload(upload(new Uint8Array([8])).req, 'ws-a', async () => 'again')).toBe('again');
    });

    it('holds at most UPLOADS_IN_FLIGHT_MAX in the process, every workspace together; past it one is refused at once, unread', async () => {
        const held = gate();
        const running = Array.from({ length: UPLOADS_IN_FLIGHT_MAX }, (_, i) => withSourceUpload(upload(new Uint8Array([i])).req, `ws-${i}`, () => held.wait));
        try {
            await tick();
            expect(_uploadsInFlight()).toBe(UPLOADS_IN_FLIGHT_MAX);
            const past = upload(new Uint8Array([9]));
            expect(await refusalOf(withSourceUpload(past.req, 'ws-other', async () => 'read'))).toEqual(BUSY);
            expect(past.pulls()).toBe(0);
        } finally {
            held.open();
        }
        await Promise.all(running);
    });

    it('charges each upload twice its declared size (the bound, when it declares none), and refuses one whose charge would pass UPLOAD_MEMORY_MAX_BYTES, at once, unread', async () => {
        const held = gate();
        // Two uploads at the bound, declared, fill the memory: each is held twice (Next's copy and the route's).
        const big = new Uint8Array(SOURCE_UPLOAD_MAX_BYTES);
        expect(2 * UPLOAD_COPIES * SOURCE_UPLOAD_MAX_BYTES).toBe(UPLOAD_MEMORY_MAX_BYTES);
        const running = [withSourceUpload(upload(big).req, 'ws-1', () => held.wait), withSourceUpload(upload(big).req, 'ws-2', () => held.wait)];
        try {
            await tick();
            expect(_uploadsInFlight()).toBe(2);
            expect(_uploadBytesCharged()).toBe(UPLOAD_MEMORY_MAX_BYTES);
            // A third, however small, waits for memory, not for a place: refused, unread.
            expect(_uploadsInFlight()).toBeLessThan(UPLOADS_IN_FLIGHT_MAX);
            const small = upload(new TextEncoder().encode('# Notes'));
            expect(await refusalOf(withSourceUpload(small.req, 'ws-3', async () => 'read'))).toEqual(BUSY);
            expect(small.pulls()).toBe(0);
        } finally {
            held.open();
        }
        await Promise.all(running);
        // One that declares no length is charged at the bound: two of them fill it too.
        const undeclared = gate();
        const chunked = [withSourceUpload(upload(new Uint8Array([1]), null).req, 'ws-1', () => undeclared.wait), withSourceUpload(upload(new Uint8Array([2]), null).req, 'ws-2', () => undeclared.wait)];
        try {
            await tick();
            expect(_uploadBytesCharged()).toBe(2 * UPLOAD_COPIES * SOURCE_UPLOAD_MAX_BYTES);
            expect(await refusalOf(withSourceUpload(upload(new Uint8Array([3])).req, 'ws-3', async () => 'read'))).toEqual(BUSY);
        } finally {
            undeclared.open();
        }
        await Promise.all(chunked);
        // Small uploads leave room for one another, up to UPLOADS_IN_FLIGHT_MAX.
        const smalls = gate();
        const many = Array.from({ length: UPLOADS_IN_FLIGHT_MAX }, (_, i) => withSourceUpload(upload(new Uint8Array(1024)).req, `ws-${i}`, () => smalls.wait));
        try {
            await tick();
            expect([_uploadsInFlight(), _uploadBytesCharged()]).toEqual([UPLOADS_IN_FLIGHT_MAX, UPLOADS_IN_FLIGHT_MAX * UPLOAD_COPIES * 1024]);
        } finally {
            smalls.open();
        }
        await Promise.all(many);
    });

    it('reads no more than an upload declared, so it never holds more than it was charged: a body running past its length is a 413', async () => {
        const err = await withSourceUpload(upload(new Uint8Array(64), 8).req, 'ws-a', async () => 'read').catch((e: unknown) => e);
        expect((err as { status?: number }).status).toBe(413);
    });

    it('a body past SOURCE_UPLOAD_MAX_BYTES is still a 413, and is let go', async () => {
        const req = new Request('http://inkquisitor.test/upload', { method: 'POST', body: new Uint8Array(8), headers: { 'content-length': String(SOURCE_UPLOAD_MAX_BYTES + 1) } });
        const err = await withSourceUpload(req, 'ws-a', async () => 'read').catch((e: unknown) => e);
        expect((err as { status?: number }).status).toBe(413);
    });

    it('leaves a text read a place while the worker’s queue is full: a second workspace’s Markdown is read while the first holds the reader and others its queue', async () => {
        // A place beyond the worker's pool, so a text read is never refused because slow reads fill it.
        expect(UPLOADS_IN_FLIGHT_MAX).toBeGreaterThan(PARSE_WORKERS_MAX + PARSE_WAITING_MAX);
        const docx = makeDocx([{ para: 'Wren never learned to swim.' }]);
        const release = gate();
        const readDocx = async () => {
            await release.wait;
            return { ok: true as const, html: '<p>Wren never learned to swim.</p>' };
        };
        // Workspace A's DOCX holds the reader; other workspaces' fill its queue.
        const slow = Array.from({ length: PARSE_WORKERS_MAX + PARSE_WAITING_MAX }, (_, i) =>
            withSourceUpload(upload(new Uint8Array(docx)).req, i === 0 ? 'ws-a' : `ws-queue-${i}`, (bytes) => parseSource(bytes, 'slow.docx', { readDocx })),
        );
        while (_parseWorkerSlots().waiting < PARSE_WAITING_MAX) await tick();
        try {
            // Workspace A's next upload is refused at once, whatever it is.
            expect(await refusalOf(withSourceUpload(upload(new TextEncoder().encode('# Notes')).req, 'ws-a', (bytes) => parseSource(bytes, 'notes.md')))).toEqual(BUSY);
            // Another workspace's Markdown manuscript is read now.
            const md = await withSourceUpload(upload(new TextEncoder().encode('# Book\n\nWren never learned to swim.')).req, 'ws-b', (bytes) => parseSource(bytes, 'draft.md'));
            expect(md.format).toBe('MARKDOWN');
            // A further DOCX is refused by the reader's own queue: the global bound behind the workspace's.
            expect(await refusalOf(withSourceUpload(upload(new Uint8Array(docx)).req, 'ws-c', (bytes) => parseSource(bytes, 'more.docx', { readDocx })))).toEqual(BUSY);
        } finally {
            release.open();
            await Promise.allSettled(slow);
        }
        expect(_parseWorkerSlots()).toEqual({ running: 0, waiting: 0 });
    });

    it('is the only way a route reads a file to be read: every route that hands an upload to a reader takes it through withSourceUpload', () => {
        const readers = /\b(?:uploadSource|attachResearchSource|previewManuscriptImport|confirmManuscriptImport)\(/;
        const routes = repoRelativeFiles().filter((f) => /^src\/app\/api\/.*\/route\.ts$/.test(f));
        const uploading = routes.filter((f) => readers.test(readFileSync(path.join(REPO_ROOT, f), 'utf8')));
        expect(uploading.length).toBeGreaterThanOrEqual(5);
        for (const f of uploading) {
            const src = readFileSync(path.join(REPO_ROOT, f), 'utf8');
            expect([f, /\bwithSourceUpload\(req,\s*ctx\.workspaceId,/.test(src), /\breadBoundedBytes\(|\breq\.(?:arrayBuffer|text|blob|formData|json)\(/.test(src)]).toEqual([f, true, false]);
        }
    });
});
