/**
 * `readBoundedBytes` (src/lib/http/bounded-body.ts): a body's bytes to at most a cap, a 413 past it. A body that
 * declares its length is read straight into one buffer of that length, so an upload holds its bytes once while it
 * arrives, and the same bytes come back whatever the stream did: a declared length the body keeps, runs past, or no
 * length at all. A body that falls short of its declared length was cut on its way (Next's proxy copy cuts a body to a
 * path the proxy runs for at `experimental.proxyClientMaxBodySize`, next.config.mjs) and is refused BODY_INCOMPLETE,
 * never read as a shorter file.
 */
import { readBoundedBytes } from '@/lib/http/bounded-body';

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
