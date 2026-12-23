/**
 * `readBoundedBytes` (src/lib/http/bounded-body.ts): a body's bytes to at most a cap, a 413 past it. A body that
 * declares its length is read straight into one buffer of that length, so an upload holds its bytes once while it
 * arrives, and the same bytes come back whatever the stream did: a declared length the body keeps, runs past, or no
 * length at all. A body that falls short of its declared length was cut on its way (Next's proxy copy cuts a body to a
 * path the proxy runs for at `experimental.proxyClientMaxBodySize`, next.config.mjs) and is refused BODY_INCOMPLETE,
 * never read as a shorter file.
 */
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import { readBoundedBytes, type BodyPace } from '@/lib/http/bounded-body';

/** A body of the given chunks, pulled one at a time. */
function body(chunks: readonly Uint8Array[]): ReadableStream<Uint8Array> {
    let at = 0;
    return new ReadableStream<Uint8Array>(
        {
            pull(controller) {
                if (at >= chunks.length) controller.close();
                else controller.enqueue(chunks[at++]);
            },
        },
        { highWaterMark: 0 },
    );
}

function request(chunks: readonly Uint8Array[], length?: number): Request {
    return new Request('http://inkquisitor.test/upload', { method: 'POST', body: body(chunks), duplex: 'half', headers: length === undefined ? {} : { 'content-length': String(length) } } as RequestInit);
}

const bytes = (...xs: number[]) => new Uint8Array(xs);

describe('readBoundedBytes', () => {
    it('reads a body of its declared length into one buffer of that length, the chunks copied in as they arrive', async () => {
        const read = await readBoundedBytes(request([bytes(1, 2), bytes(3), bytes(4, 5, 6)], 6), 100);
        expect([...read]).toEqual([1, 2, 3, 4, 5, 6]);
        // One buffer of the declared length, holding nothing else (never a chunk's own buffer, never a join).
        expect([read.byteOffset, read.buffer.byteLength]).toEqual([0, 6]);
    });

    it('copies each chunk as it arrives and keeps none of them: a chunk changed after it was read changes nothing read', async () => {
        // Holding every chunk to join at the end was the upload twice over at its peak, the chunks beside their join.
        const first = bytes(1, 2, 3);
        let pulls = 0;
        const stream = new ReadableStream<Uint8Array>(
            {
                pull(controller) {
                    pulls++;
                    if (pulls === 1) controller.enqueue(first);
                    else if (pulls === 2) {
                        first.fill(9); // the reader has had this chunk: what it read must not move with it
                        controller.enqueue(bytes(4, 5));
                    } else controller.close();
                },
            },
            { highWaterMark: 0 },
        );
        // The stream itself, not through a Request, which may copy what it is given.
        const req = { headers: new Headers({ 'content-length': '5' }), body: stream } as unknown as Request;
        expect([...(await readBoundedBytes(req, 100))]).toEqual([1, 2, 3, 4, 5]);
    });

    it('gives back exactly what arrived when the body runs past what it declared, or declares nothing', async () => {
        expect([...(await readBoundedBytes(request([bytes(1, 2), bytes(3, 4), bytes(5)], 3), 100))]).toEqual([1, 2, 3, 4, 5]);
        expect([...(await readBoundedBytes(request([bytes(1), bytes(2, 3)]), 100))]).toEqual([1, 2, 3]);
        expect([...(await readBoundedBytes(request([], 0), 100))]).toEqual([]);
    });

    it('refuses a body that ends before its declared length (cut on its way), naming it BODY_INCOMPLETE: never the shorter file it became', async () => {
        const cut = await readBoundedBytes(request([bytes(1, 2), bytes(3)], 10), 100).catch((e: unknown) => e);
        expect(cut).toMatchObject({ status: 400, details: { reason: 'BODY_INCOMPLETE', declaredBytes: 10 } });
        // Declared, and no body at all.
        const none = { headers: new Headers({ 'content-length': '4' }), body: null } as unknown as Request;
        await expect(readBoundedBytes(none, 100)).rejects.toMatchObject({ status: 400, details: { reason: 'BODY_INCOMPLETE' } });
        // A body that keeps its declared length, an empty one included, is read.
        expect([...(await readBoundedBytes(request([bytes(1, 2), bytes(3)], 3), 100))]).toEqual([1, 2, 3]);
    });

    it('refuses a declared length past the cap before reading, and a body that runs past the cap as it reads', async () => {
        await expect(readBoundedBytes(request([bytes(1)], 101), 100)).rejects.toMatchObject({ status: 413 });
        await expect(readBoundedBytes(request([new Uint8Array(60), new Uint8Array(60)], 50), 100)).rejects.toMatchObject({ status: 413 });
        await expect(readBoundedBytes(request([new Uint8Array(60), new Uint8Array(60)]), 100)).rejects.toMatchObject({ status: 413 });
    });
});

describe('readBoundedBytes with a pace (the final review: an admitted upload must keep arriving)', () => {
    beforeEach(() => jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] }));
    afterEach(() => jest.useRealTimers());

    /** A body the test feeds by hand: `send` enqueues, `cancelled` says whether the reader cancelled it. */
    function fed(length: number): { req: Request; stream: ReadableStream<Uint8Array>; send: (n: number) => void; end: () => void; cancelled: () => boolean } {
        let controller!: ReadableStreamDefaultController<Uint8Array>;
        let cancelled = false;
        const stream = new ReadableStream<Uint8Array>({
            start(c) {
                controller = c;
            },
            cancel() {
                cancelled = true;
            },
        });
        const req = { headers: new Headers({ 'content-length': String(length) }), body: stream } as unknown as Request;
        return { req, stream, send: (n) => controller.enqueue(new Uint8Array(n)), end: () => controller.close(), cancelled: () => cancelled };
    }

    const PACE: BodyPace = { graceMs: 1_000, minBytesPerSecond: 100 };
    const settled = async <T>(p: Promise<T>): Promise<{ value?: T; error?: unknown } | 'PENDING'> => {
        let out: { value?: T; error?: unknown } | 'PENDING' = 'PENDING';
        p.then(
            (value) => (out = { value }),
            (error: unknown) => (out = { error }),
        );
        await new Promise<void>((r) => setImmediate(r));
        return out;
    };

    it('refuses a body that falls behind the pace once its grace is spent, UPLOAD_TOO_SLOW, never waiting for Node’s request timeout', async () => {
        const body = fed(1_000);
        const reading = readBoundedBytes(body.req, 10_000, { pace: PACE });
        body.send(1);
        // Within the grace and the one byte’s credit (10 ms at 100 a second): still reading.
        await jest.advanceTimersByTimeAsync(1_005);
        expect(await settled(reading)).toBe('PENDING');
        await jest.advanceTimersByTimeAsync(10);
        const out = await settled(reading);
        expect(out).toMatchObject({ error: { status: 400, details: { reason: 'UPLOAD_TOO_SLOW', minBytesPerSecond: 100 } } });
        // Let go, not cancelled: a request body's cancel waits on its socket, the refusal with it.
        expect([body.stream.locked, body.cancelled(), jest.getTimerCount()]).toEqual([false, false, 0]);
    });

    it('reads a body that keeps the pace whole, past its grace, and counts bytes sent early as credit for a later stall', async () => {
        const body = fed(600);
        const reading = readBoundedBytes(body.req, 10_000, { pace: PACE });
        // 500 bytes at once: five seconds of credit beyond the one-second grace.
        body.send(500);
        await jest.advanceTimersByTimeAsync(5_500);
        expect(await settled(reading)).toBe('PENDING');
        // Then the pace itself: 100 bytes in the next second, and the end.
        body.send(100);
        body.end();
        const out = await settled(reading);
        expect(out).not.toBe('PENDING');
        expect((out as { value?: Uint8Array }).value?.byteLength).toBe(600);
        expect(body.cancelled()).toBe(false);
        // No timer is left behind it.
        expect(jest.getTimerCount()).toBe(0);
    });

    it('refuses a body still arriving at its maxMs however far ahead of the line it is, UPLOAD_TOO_SLOW (the repair: a ceiling under Node’s request timeout)', async () => {
        const body = fed(2_000);
        const reading = readBoundedBytes(body.req, 10_000, { pace: { ...PACE, maxMs: 3_000 } });
        // A thousand bytes at once: ten seconds of credit on the line, past the ceiling.
        body.send(1_000);
        await jest.advanceTimersByTimeAsync(2_990);
        expect(await settled(reading)).toBe('PENDING');
        await jest.advanceTimersByTimeAsync(20);
        expect(await settled(reading)).toMatchObject({ error: { status: 400, details: { reason: 'UPLOAD_TOO_SLOW' } } });
        expect([body.stream.locked, body.cancelled(), jest.getTimerCount()]).toEqual([false, false, 0]);
        // One that ends before it, keeping the line, is read whole.
        const quick = fed(200);
        const read = readBoundedBytes(quick.req, 1_000, { pace: { ...PACE, maxMs: 3_000 } });
        await jest.advanceTimersByTimeAsync(900);
        quick.send(100);
        await jest.advanceTimersByTimeAsync(1_000);
        quick.send(100);
        quick.end();
        expect(((await settled(read)) as { value?: Uint8Array }).value?.byteLength).toBe(200);
    });

    it('without a pace waits on the body as long as it takes (the JSON and import reads are not admitted)', async () => {
        const body = fed(10);
        const reading = readBoundedBytes(body.req, 100);
        body.send(1);
        await jest.advanceTimersByTimeAsync(10 * 60_000);
        expect(await settled(reading)).toBe('PENDING');
        expect(jest.getTimerCount()).toBe(0);
        body.send(9);
        body.end();
        expect(((await settled(reading)) as { value?: Uint8Array }).value?.byteLength).toBe(10);
    });
});

describe('a slow body refused over a real socket (the final review)', () => {
    it('answers the refusal on the connection while the sender is still sending, the request read as Next reads it', async () => {
        // The request a route handler is given: a Request over the incoming message, as Next's adapter builds it.
        const answered: Array<{ status: number; reason: unknown }> = [];
        const server = http.createServer((incoming, res) => {
            const req = new Request(`http://localhost${incoming.url}`, { method: 'POST', body: incoming as unknown as ReadableStream, duplex: 'half', headers: { 'content-length': String(incoming.headers['content-length']) } } as RequestInit);
            readBoundedBytes(req, 1_000_000, { pace: { graceMs: 100, minBytesPerSecond: 1_000 } }).then(
                () => res.writeHead(201).end(),
                (err: { status?: number; details?: { reason?: unknown } }) => {
                    answered.push({ status: err.status ?? 500, reason: err.details?.reason });
                    res.writeHead(err.status ?? 500, { 'content-type': 'application/json' }).end(JSON.stringify({ reason: err.details?.reason }));
                },
            );
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as AddressInfo;
        const socket = net.connect(port, '127.0.0.1');
        try {
            const status = await new Promise<string>((resolve, reject) => {
                let got = '';
                socket.on('data', (d: Buffer) => {
                    got += d.toString('latin1');
                    if (got.includes('\r\n')) resolve(got.slice(0, got.indexOf('\r\n')));
                });
                socket.on('error', reject);
                socket.on('close', () => resolve(got));
                // A refusal held behind the sender is no answer: the sender here never sends again.
                setTimeout(() => resolve(`no answer: ${got}`), 10_000).unref();
                // A declared megabyte, one byte of it, and then nothing: the connection is kept open throughout.
                socket.write('POST /upload HTTP/1.1\r\nHost: localhost\r\nContent-Length: 1000000\r\nContent-Type: text/plain\r\n\r\nx');
            });
            expect(status).toBe('HTTP/1.1 400 Bad Request');
            expect(answered).toEqual([{ status: 400, reason: 'UPLOAD_TOO_SLOW' }]);
        } finally {
            socket.destroy();
            server.closeAllConnections();
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    }, 30_000);
});
