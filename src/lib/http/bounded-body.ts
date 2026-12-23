/**
 * A request body as bytes, read to at most `max` bytes or refused 413
 * (`PAYLOAD_TOO_LARGE`, reason `BODY_TOO_LARGE`, naming `maxBytes`) without
 * being read in full (Phase 1.1's `readJsonBody`, made shared in Phase 1.3 for
 * the bundle upload, whose body is a zip rather than JSON):
 *
 *   - a `content-length` over the cap is refused before a byte is read;
 *   - a body sent without one (chunked), or lying in it, is read as a stream
 *     that is cancelled as soon as the bytes read pass the cap.
 *
 * `req.arrayBuffer()` / `req.text()` / `req.formData()` would buffer the whole
 * body first, so one request could hold the process for as long as it took to
 * arrive. A route never calls them: it calls `readJsonBody` (JSON) or this
 * (anything else).
 *
 * A body that ends before its declared length is refused 400 (`BAD_REQUEST`,
 * reason `BODY_INCOMPLETE`), never read as the shorter body it became: under
 * `next start` a route the proxy runs for reads the proxy's copy of its body,
 * which Next cuts at `experimental.proxyClientMaxBodySize` (3 MiB,
 * next.config.mjs; the upload routes are outside the proxy and read the request
 * itself, owner decision 10), and Node never ends a body of a declared length
 * early otherwise (a client that stops sending aborts the request).
 *
 * A caller that holds something shared while the body arrives (an upload's
 * admission, `src/lib/sources/upload-admission.ts`) names a `pace`: a body that
 * falls behind it, or has not ended by its `maxMs`, is refused 400
 * `UPLOAD_TOO_SLOW` there, the rest left unread, so a sender trickling a byte
 * every few seconds holds it for the grace, and one keeping the pace for at most
 * `maxMs`, never for Node's five-minute request timeout.
 */
import { DomainError, ValidationError } from '@/lib/errors/types';

export function bodyTooLarge(maxBytes: number): DomainError {
    return new DomainError('The request body is too large.', 'PAYLOAD_TOO_LARGE', 413, {
        reason: 'BODY_TOO_LARGE',
        maxBytes,
    });
}

/**
 * The body's bytes, refusing (and cancelling the stream) once they pass `max`. A body that declares its length (a
 * browser's always does) is read straight into one buffer of that length, each chunk let go as it is copied, so an
 * upload holds its bytes once while it arrives, never its chunks and their concatenation side by side. (The chunks are
 * let go as they are copied, but only the collector frees them, so an upload is counted twice until its read is done:
 * `UPLOAD_COPIES` in `src/lib/sources/upload-admission.ts`. No copy of Next's precedes it: the upload routes are outside
 * the proxy, owner decision 10.) A body without one, or one
 * that runs past what it declared, is gathered and joined at the end; one that falls short of it is refused
 * `BODY_INCOMPLETE`.
 */
/** The body ended before its declared length: cut short on its way (Next's proxy copy, past its limit). */
export function bodyIncomplete(declaredBytes: number): ValidationError {
    return new ValidationError('The request body was cut short.', { reason: 'BODY_INCOMPLETE', declaredBytes });
}

/**
 * The pace a body must arrive at (`readBoundedBytes`'s `pace`): after `graceMs`, the bytes read must keep up with
 * `minBytesPerSecond`, counted from when the read began, so `received ≥ minBytesPerSecond × (elapsed − graceMs)` at
 * every moment. Bytes sent early are credit for a later stall; a body that falls behind the line is refused there. And
 * with `maxMs`, the body must have ended by then however far ahead of the line it is: the longest it may be read for.
 */
export interface BodyPace {
    readonly graceMs: number;
    readonly minBytesPerSecond: number;
    readonly maxMs?: number;
}

/**
 * The body fell behind its pace (`BodyPace`): refused 400 `UPLOAD_TOO_SLOW`, the rest of it left unread. Never a 408,
 * which a browser may resend by itself on a reused connection: the same slow upload again.
 */
export function uploadTooSlow(minBytesPerSecond: number): ValidationError {
    return new ValidationError('The request body arrived too slowly.', { reason: 'UPLOAD_TOO_SLOW', minBytesPerSecond });
}

/** The next chunk, or the body's end, by `deadline` (a `Date.now()` time); past it, null. */
async function readBy(reader: ReadableStreamDefaultReader<Uint8Array>, deadline: number): Promise<ReadableStreamReadResult<Uint8Array> | null> {
    const wait = deadline - Date.now();
    if (wait <= 0) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), wait);
    });
    try {
        return await Promise.race([reader.read(), late]);
    } finally {
        clearTimeout(timer);
    }
}

export async function readBoundedBytes(req: Request, max: number, opts: { pace?: BodyPace } = {}): Promise<Uint8Array> {
    const declared = req.headers.get('content-length');
    let length: number | null = null;
    if (declared !== null) {
        const n = Number(declared);
        if (Number.isFinite(n) && n > max) throw bodyTooLarge(max);
        if (Number.isInteger(n) && n >= 0) length = n;
    }
    const body = req.body;
    if (!body) {
        if (length) throw bodyIncomplete(length);
        return new Uint8Array(0);
    }
    const reader = body.getReader();
    // The declared length's buffer, filled in place; past it (or with no length), the chunks to join.
    const filled = length !== null ? new Uint8Array(length) : null;
    let inPlace = 0;
    const chunks: Uint8Array[] = [];
    let total = 0;
    const pace = opts.pace;
    const began = Date.now();
    const ends = pace?.maxMs === undefined ? Infinity : began + pace.maxMs;
    try {
        for (;;) {
            // With a pace, the next byte is due when the bytes so far stop covering the time since the read began, and the
            // body's end by `maxMs` at the latest.
            const next = pace ? await readBy(reader, Math.min(ends, began + pace.graceMs + (total * 1000) / pace.minBytesPerSecond)) : await reader.read();
            // Left unread rather than cancelled: the read still waiting on it is let go with the lock (below), and the
            // refusal is answered on the connection as it stands. Cancelling a request's body that has a read waiting
            // waits on the socket itself, so it held the refusal (and the caller's admission) as long as the sender did.
            if (next === null) throw uploadTooSlow(pace?.minBytesPerSecond ?? 0);
            const { done, value } = next;
            if (done) break;
            total += value.byteLength;
            if (total > max) {
                await reader.cancel().catch(() => undefined);
                throw bodyTooLarge(max);
            }
            if (filled !== null && chunks.length === 0 && inPlace + value.byteLength <= filled.byteLength) {
                filled.set(value, inPlace);
                inPlace += value.byteLength;
            } else chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }
    if (length !== null && total < length) throw bodyIncomplete(length);
    if (chunks.length === 0) return filled === null ? new Uint8Array(0) : inPlace === filled.byteLength ? filled : filled.subarray(0, inPlace);
    const bytes = new Uint8Array(total);
    let offset = 0;
    if (filled !== null) {
        bytes.set(filled.subarray(0, inPlace), 0);
        offset = inPlace;
    }
    for (const c of chunks) {
        bytes.set(c, offset);
        offset += c.byteLength;
    }
    return bytes;
}
