/**
 * Admitting an upload before its route reads it (the A-40 review and its second and third rounds): one in flight a
 * workspace, `UPLOADS_IN_FLIGHT_MAX` a process and `UPLOAD_MEMORY_MAX_BYTES` charged (each upload at twice its declared
 * size: the buffer the route copies it into, and the chunks it arrived in, freed only when collected), and beside those a reserve
 * of places and memory only a small upload (at most `SMALL_UPLOAD_MAX_BYTES` declared) is charged against, each held to
 * the end of its read, so the web container's memory budget can count them and accounts sending slow uploads cannot hold
 * every author's reader. Past every bound open to it an upload is refused at once, its body unread by the route, with the
 * reader's own 429.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { RateLimitedError } from '@/lib/errors/types';
import { parseSource } from '@/lib/sources/parse';
import { _parseWorkerSlots, PARSE_WAITING_MAX, PARSE_WORKERS_MAX, TEXT_READS_MAX } from '@/lib/sources/parse-worker';
import {
    _forgetSlowUploads,
    _uploadBytesCharged,
    _uploadCharges,
    _uploadsInFlight,
    READER_BUSY_RETRY_AFTER_SECONDS,
    SMALL_UPLOAD_MAX_BYTES,
    SMALL_UPLOAD_RESERVE_BYTES,
    SMALL_UPLOADS_RESERVED,
    UPLOAD_COPIES,
    UPLOAD_MEMORY_IN_ALL_BYTES,
    UPLOAD_MEMORY_MAX_BYTES,
    UPLOAD_MIN_BYTES_PER_SECOND,
    UPLOAD_READ_GRACE_AFTER_SLOW_MS,
    UPLOAD_READ_GRACE_MS,
    UPLOAD_SLOW_MEMORY_MS,
    UPLOADS_IN_FLIGHT_MAX,
    UPLOADS_PER_WORKSPACE_MAX,
    withSourceUpload,
} from '@/lib/sources/upload-admission';
import { BRIEF_REFUSALS } from '@/lib/research/vocabulary';
import { MANUSCRIPT_REASONS } from '@/lib/manuscript/vocabulary';
import messages from '../../../messages/en.json';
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
        // Uploads above the reserve's size take the main places only.
        const mid = new Uint8Array(SMALL_UPLOAD_MAX_BYTES + 1);
        const running = Array.from({ length: UPLOADS_IN_FLIGHT_MAX }, (_, i) => withSourceUpload(upload(mid).req, `ws-${i}`, () => held.wait));
        try {
            await tick();
            expect(_uploadCharges().main.places).toBe(UPLOADS_IN_FLIGHT_MAX);
            expect(_uploadCharges().main.bytes).toBeLessThan(UPLOAD_MEMORY_MAX_BYTES);
            const past = upload(mid);
            expect(await refusalOf(withSourceUpload(past.req, 'ws-other', async () => 'read'))).toEqual(BUSY);
            expect(past.pulls()).toBe(0);
            // A small one is not held back by the main places: the reserve's are its own.
            expect(await withSourceUpload(upload(new TextEncoder().encode('# Notes')).req, 'ws-small', async (bytes) => bytes.byteLength)).toBe(7);
        } finally {
            held.open();
        }
        await Promise.all(running);
    });

    it('charges each upload twice its declared size (the bound, when it declares none), and refuses one whose charge would pass UPLOAD_MEMORY_MAX_BYTES, at once, unread', async () => {
        const held = gate();
        // Two uploads at the bound, declared, fill the memory: each is held twice (the route's buffer and the chunks it came in).
        const big = new Uint8Array(SOURCE_UPLOAD_MAX_BYTES);
        expect(2 * UPLOAD_COPIES * SOURCE_UPLOAD_MAX_BYTES).toBe(UPLOAD_MEMORY_MAX_BYTES);
        const running = [withSourceUpload(upload(big).req, 'ws-1', () => held.wait), withSourceUpload(upload(big).req, 'ws-2', () => held.wait)];
        try {
            await tick();
            expect(_uploadsInFlight()).toBe(2);
            expect(_uploadCharges().main.bytes).toBe(UPLOAD_MEMORY_MAX_BYTES);
            // A third above the reserve's size waits for memory, not for a place: refused, unread.
            expect(_uploadsInFlight()).toBeLessThan(UPLOADS_IN_FLIGHT_MAX);
            const mid = upload(new Uint8Array(SMALL_UPLOAD_MAX_BYTES + 1));
            expect(await refusalOf(withSourceUpload(mid.req, 'ws-3', async () => 'read'))).toEqual(BUSY);
            expect(mid.pulls()).toBe(0);
        } finally {
            held.open();
        }
        await Promise.all(running);
        // One that declares no length is charged at the bound, and never against the reserve: two of them fill it too.
        const undeclared = gate();
        const chunked = [withSourceUpload(upload(new Uint8Array([1]), null).req, 'ws-1', () => undeclared.wait), withSourceUpload(upload(new Uint8Array([2]), null).req, 'ws-2', () => undeclared.wait)];
        try {
            await tick();
            expect(_uploadCharges().main.bytes).toBe(2 * UPLOAD_COPIES * SOURCE_UPLOAD_MAX_BYTES);
            expect(await refusalOf(withSourceUpload(upload(new Uint8Array([3]), null).req, 'ws-3', async () => 'read'))).toEqual(BUSY);
            expect(_uploadCharges().reserve).toEqual({ places: 0, bytes: 0 });
        } finally {
            undeclared.open();
        }
        await Promise.all(chunked);
        // Small uploads leave room for one another: the reserve's places first, then the main ones.
        const smalls = gate();
        const count = SMALL_UPLOADS_RESERVED + UPLOADS_IN_FLIGHT_MAX;
        const many = Array.from({ length: count }, (_, i) => withSourceUpload(upload(new Uint8Array(1024)).req, `ws-${i}`, () => smalls.wait));
        try {
            await tick();
            expect([_uploadsInFlight(), _uploadBytesCharged()]).toEqual([count, count * UPLOAD_COPIES * 1024]);
            expect(_uploadCharges().reserve.places).toBe(SMALL_UPLOADS_RESERVED);
            expect(await refusalOf(withSourceUpload(upload(new Uint8Array(1024)).req, 'ws-past', async () => 'read'))).toEqual(BUSY);
        } finally {
            smalls.open();
        }
        await Promise.all(many);
    });

    it('keeps a reserve two 20 MiB uploads cannot take: a third workspace’s small Markdown is read while they hold the main charge, and the reserve refuses past its own bound', async () => {
        // The reserve holds as many small uploads as the text readers run, at the reserve's size, twice each.
        expect(SMALL_UPLOADS_RESERVED).toBe(TEXT_READS_MAX);
        expect(SMALL_UPLOAD_RESERVE_BYTES).toBe(SMALL_UPLOADS_RESERVED * UPLOAD_COPIES * SMALL_UPLOAD_MAX_BYTES);
        expect(UPLOAD_MEMORY_IN_ALL_BYTES).toBe(UPLOAD_MEMORY_MAX_BYTES + SMALL_UPLOAD_RESERVE_BYTES);
        const held = gate();
        const big = new Uint8Array(SOURCE_UPLOAD_MAX_BYTES);
        // Two accounts' slow uploads at the bound: the main charge is full.
        const running = [withSourceUpload(upload(big).req, 'ws-1', () => held.wait), withSourceUpload(upload(big).req, 'ws-2', () => held.wait)];
        const small = gate();
        const smalls: Array<Promise<unknown>> = [];
        try {
            await tick();
            expect(_uploadCharges().main).toEqual({ places: 2, bytes: UPLOAD_MEMORY_MAX_BYTES });
            // A third workspace's ten-byte Markdown manuscript is read now, against the reserve.
            const md = await withSourceUpload(upload(new TextEncoder().encode('# Book\n\nWren')).req, 'ws-3', (bytes) => parseSource(bytes, 'draft.md'));
            expect(md.format).toBe('MARKDOWN');
            expect(_uploadCharges().reserve).toEqual({ places: 0, bytes: 0 });
            // Small uploads at the reserve's size fill it: the main charge never took one of them.
            const atBound = new Uint8Array(SMALL_UPLOAD_MAX_BYTES);
            for (let i = 0; i < SMALL_UPLOADS_RESERVED; i++) smalls.push(withSourceUpload(upload(atBound).req, `ws-small-${i}`, () => small.wait));
            await tick();
            expect(_uploadCharges()).toEqual({ main: { places: 2, bytes: UPLOAD_MEMORY_MAX_BYTES }, reserve: { places: SMALL_UPLOADS_RESERVED, bytes: SMALL_UPLOAD_RESERVE_BYTES } });
            // Past its own bound the reserve refuses, at once and unread: the main charge has no room either.
            const past = upload(new TextEncoder().encode('# More'));
            expect(await refusalOf(withSourceUpload(past.req, 'ws-past', async () => 'read'))).toEqual(BUSY);
            expect(past.pulls()).toBe(0);
        } finally {
            small.open();
            held.open();
        }
        await Promise.all([...running, ...smalls]);
        // A reserve's place is given back: a small upload is read again once one settles.
        expect(await withSourceUpload(upload(new TextEncoder().encode('# Again')).req, 'ws-past', async (bytes) => bytes.byteLength)).toBe(7);
    });

    it('charges a small upload against the reserve FIRST, with the main places free, and against the main places only once the reserve is full (round 3 review)', async () => {
        // Main first would let small uploads take the main places the larger ones need: the starvation the reserve ends.
        const size = 1024;
        const held = gate();
        const running: Array<Promise<unknown>> = [withSourceUpload(upload(new Uint8Array(size)).req, 'ws-0', () => held.wait)];
        try {
            await tick();
            // Nothing else is held: the main places are all free, and still the reserve is charged.
            expect(_uploadCharges()).toEqual({ main: { places: 0, bytes: 0 }, reserve: { places: 1, bytes: UPLOAD_COPIES * size } });
            for (let i = 1; i < SMALL_UPLOADS_RESERVED; i++) running.push(withSourceUpload(upload(new Uint8Array(size)).req, `ws-${i}`, () => held.wait));
            await tick();
            expect(_uploadCharges()).toEqual({ main: { places: 0, bytes: 0 }, reserve: { places: SMALL_UPLOADS_RESERVED, bytes: SMALL_UPLOADS_RESERVED * UPLOAD_COPIES * size } });
            // The reserve full, the next small upload takes a main place.
            running.push(withSourceUpload(upload(new Uint8Array(size)).req, 'ws-next', () => held.wait));
            await tick();
            expect(_uploadCharges()).toEqual({ main: { places: 1, bytes: UPLOAD_COPIES * size }, reserve: { places: SMALL_UPLOADS_RESERVED, bytes: SMALL_UPLOADS_RESERVED * UPLOAD_COPIES * size } });
        } finally {
            held.open();
        }
        await Promise.all(running);
    });

    it('never charges the reserve with an upload above its size, however much room it has', async () => {
        const held = gate();
        const big = new Uint8Array(SOURCE_UPLOAD_MAX_BYTES);
        const running = [withSourceUpload(upload(big).req, 'ws-1', () => held.wait), withSourceUpload(upload(big).req, 'ws-2', () => held.wait)];
        try {
            await tick();
            // The reserve is empty and has the places and the bytes for it: one byte over its size, still refused.
            expect(_uploadCharges().reserve).toEqual({ places: 0, bytes: 0 });
            const justOver = upload(new Uint8Array(SMALL_UPLOAD_MAX_BYTES + 1));
            expect(await refusalOf(withSourceUpload(justOver.req, 'ws-3', async () => 'read'))).toEqual(BUSY);
            expect(justOver.pulls()).toBe(0);
            // At exactly its size, it is read.
            expect(await withSourceUpload(upload(new Uint8Array(SMALL_UPLOAD_MAX_BYTES)).req, 'ws-3', async (bytes) => bytes.byteLength)).toBe(SMALL_UPLOAD_MAX_BYTES);
        } finally {
            held.open();
        }
        await Promise.all(running);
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

describe('how long an admitted upload may hold its admission while its body arrives (the final review)', () => {
    beforeEach(() => jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] }));
    afterEach(async () => {
        // Whatever a failed case left trickling is refused before the counts are read.
        await jest.advanceTimersByTimeAsync(UPLOAD_READ_GRACE_MS + 60_000);
        jest.useRealTimers();
        _forgetSlowUploads();
        expect(_uploadsInFlight()).toBe(0);
        expect(_uploadBytesCharged()).toBe(0);
    });

    /** An upload declaring `declared` bytes whose sender sends one byte and then nothing (the review's probe). */
    function trickle(declared: number): Request {
        const body = new ReadableStream<Uint8Array>({
            start(c) {
                c.enqueue(new Uint8Array(1));
            },
        });
        return new Request('http://inkquisitor.test/upload', { method: 'POST', body, duplex: 'half', headers: { 'content-length': String(declared) } } as RequestInit);
    }

    async function refusalReason(p: Promise<unknown>): Promise<unknown> {
        try {
            await p;
        } catch (err) {
            return (err as { details?: { reason?: unknown } }).details?.reason ?? err;
        }
        return 'ADMITTED';
    }

    it('gives two trickling 20 MiB uploads their admission back once their grace is spent, refused UPLOAD_TOO_SLOW, and a third workspace is read', async () => {
        const MiB = 1024 * 1024;
        const a = refusalReason(withSourceUpload(trickle(20 * MiB), 'ws-trickle-1', async () => 'read'));
        const b = refusalReason(withSourceUpload(trickle(20 * MiB), 'ws-trickle-2', async () => 'read'));
        await tick();
        expect(_uploadCharges().main).toEqual({ places: 2, bytes: UPLOAD_MEMORY_MAX_BYTES });
        // While they are within their grace, a third workspace's 3 MiB upload is refused behind them.
        await jest.advanceTimersByTimeAsync(UPLOAD_READ_GRACE_MS - 1_000);
        expect(await refusalOf(withSourceUpload(upload(new Uint8Array(3 * MiB)).req, 'ws-victim', async () => 'read'))).toEqual(BUSY);
        // Past it (and the one byte's credit), both are cancelled and their charge given back at once.
        await jest.advanceTimersByTimeAsync(2_000);
        expect(_uploadCharges().main).toEqual({ places: 0, bytes: 0 });
        expect([await a, await b]).toEqual(['UPLOAD_TOO_SLOW', 'UPLOAD_TOO_SLOW']);
        expect(await withSourceUpload(upload(new Uint8Array(3 * MiB)).req, 'ws-victim', async (bytes) => bytes.byteLength)).toBe(3 * MiB);
    });

    it('gives a workspace refused too slow only the short grace on its next upload, so sending again does not buy the grace back', async () => {
        const first = refusalReason(withSourceUpload(trickle(1024 * 1024), 'ws-renew', async () => 'read'));
        await jest.advanceTimersByTimeAsync(UPLOAD_READ_GRACE_MS + 1_000);
        expect(await first).toBe('UPLOAD_TOO_SLOW');
        // Sent again at once: refused after the short grace, not the whole one.
        const again = refusalReason(withSourceUpload(trickle(1024 * 1024), 'ws-renew', async () => 'read'));
        await jest.advanceTimersByTimeAsync(UPLOAD_READ_GRACE_AFTER_SLOW_MS + 100);
        expect(_uploadsInFlight('ws-renew')).toBe(0);
        expect(await again).toBe('UPLOAD_TOO_SLOW');
        // Another workspace still has the whole grace.
        const other = refusalReason(withSourceUpload(trickle(1024 * 1024), 'ws-other', async () => 'read'));
        await jest.advanceTimersByTimeAsync(UPLOAD_READ_GRACE_AFTER_SLOW_MS + 100);
        expect(_uploadsInFlight('ws-other')).toBe(1);
        await jest.advanceTimersByTimeAsync(UPLOAD_READ_GRACE_MS);
        expect(await other).toBe('UPLOAD_TOO_SLOW');
        // Once the memory of it has passed, the slow workspace has the whole grace again.
        await jest.advanceTimersByTimeAsync(UPLOAD_SLOW_MEMORY_MS);
        const later = refusalReason(withSourceUpload(trickle(1024 * 1024), 'ws-renew', async () => 'read'));
        await jest.advanceTimersByTimeAsync(UPLOAD_READ_GRACE_AFTER_SLOW_MS + 100);
        expect(_uploadsInFlight('ws-renew')).toBe(1);
        await jest.advanceTimersByTimeAsync(UPLOAD_READ_GRACE_MS);
        expect(await later).toBe('UPLOAD_TOO_SLOW');
    });

    it('reads a slow upload that keeps the pace, past its grace: a 1 MiB file at the slowest pace admitted', async () => {
        const size = 1024 * 1024;
        let controller!: ReadableStreamDefaultController<Uint8Array>;
        const body = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
        const req = new Request('http://inkquisitor.test/upload', { method: 'POST', body, duplex: 'half', headers: { 'content-length': String(size) } } as RequestInit);
        const reading = withSourceUpload(req, 'ws-slow-but-steady', async (bytes) => bytes.byteLength);
        // Nothing for the whole grace, then exactly the pace, a second at a time.
        await jest.advanceTimersByTimeAsync(UPLOAD_READ_GRACE_MS - 500);
        for (let sent = 0; sent < size; sent += UPLOAD_MIN_BYTES_PER_SECOND) {
            controller.enqueue(new Uint8Array(Math.min(UPLOAD_MIN_BYTES_PER_SECOND, size - sent)));
            await jest.advanceTimersByTimeAsync(1_000);
        }
        controller.close();
        expect(await reading).toBe(size);
    });

    it('words the refusal on every page an upload is sent from', () => {
        const en = messages as unknown as Record<string, Record<string, Record<string, string>>>;
        expect([en.sources.reasons.UPLOAD_TOO_SLOW, en.research.errors.UPLOAD_TOO_SLOW, en.manuscript.reasons.UPLOAD_TOO_SLOW].every((t) => typeof t === 'string' && t.length > 0)).toBe(true);
        expect([(BRIEF_REFUSALS as readonly string[]).includes('UPLOAD_TOO_SLOW'), (MANUSCRIPT_REASONS as readonly string[]).includes('UPLOAD_TOO_SLOW')]).toEqual([true, true]);
    });
});
