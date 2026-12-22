/**
 * WHO MAY SEND A FILE TO BE READ, AND HOW MANY AT ONCE (the A-40 review and its second round). A source upload, a
 * research attachment and a manuscript import are read in the web process, and an upload holds its bytes (up to
 * `SOURCE_UPLOAD_MAX_BYTES`) until the end of its read: while it is virus-scanned, while it waits for a reader and while
 * it is read. Nothing bounded those before the reader's own slot, so the web container's memory budget could not count
 * them (src/lib/launch/web-memory-budget.ts).
 *
 * So every such upload is ADMITTED before its route reads its body (`withSourceUpload`, the only way a route reads one:
 * tests/unit/sources/upload-admission.test.ts holds every route to it), and holds its admission until its usecase is
 * done:
 *
 *   per workspace   at most `UPLOADS_PER_WORKSPACE_MAX` (one) at once, as the stream slots share a workspace: one
 *                   account sending slow uploads holds at most one place, never every author's (the review's probe: a
 *                   Markdown import refused behind five DOCX reads one account held)
 *   per process     at most `UPLOADS_IN_FLIGHT_MAX` at once, and at most `UPLOAD_MEMORY_MAX_BYTES` charged in all: each
 *                   upload is charged `UPLOAD_COPIES` times its declared size (the bound, when it declares none), which
 *                   is what the memory budget counts
 *
 * Past any of them, the upload is refused at once, unread by the route: a 429 `SOURCE_READER_BUSY` with `Retry-After`,
 * as the reader's own queue refuses. The readers' pools are behind this (`parse-worker.ts`): one PDF, DOCX or EPUB read
 * at a time with `PARSE_WAITING_MAX` waiting, and plain text and Markdown reads in a small pool of their own, so a text
 * read finds a place while the worker's queue is full (unless two uploads at the bound already hold the memory).
 * Per process, like the stream slots: the web tier is one process a container.
 *
 * WHAT THIS DOES NOT BOUND (the second round). Under `next start` Next has already gathered the body before the route
 * runs: it copies the body of every request its proxy runs for that is not a GET or a HEAD, whether or not anything
 * reads it, up to `experimental.proxyClientMaxBodySize` (next.config.mjs), and waits for all of it to arrive before the
 * proxy's answer is used. So an upload is admitted after its bytes are in memory, not before them; a refused one holds
 * them until its request ends and the collector frees them; and how many bodies may be arriving at once is bounded only
 * by connections, each at most that limit. This admission bounds what the READERS hold; the arrivals are named in the
 * memory budget's header as the residual they are.
 */
import { bodyTooLarge, readBoundedBytes } from '@/lib/http/bounded-body';
import { RateLimitedError } from '@/lib/errors/types';
import { SOURCE_UPLOAD_MAX_BYTES } from './vocabulary';

/** Uploads one workspace may have in flight at once. */
export const UPLOADS_PER_WORKSPACE_MAX = 1;
/**
 * Uploads in flight in the process at once, every workspace's together: the worker's pool (one running, two waiting,
 * `parse-worker.ts`) and one more, so a plain text or Markdown read is never refused because slow reads fill the queue.
 */
export const UPLOADS_IN_FLIGHT_MAX = 4;
/**
 * How many copies of an upload's bytes the web process holds while the upload is read in: the body Next gathered before
 * the route ran (its proxy copy), and the one buffer `readBoundedBytes` copies it into. The first is let go chunk by
 * chunk as the copy proceeds, but only the collector frees it, so both are counted until the read is done.
 */
export const UPLOAD_COPIES = 2;
/**
 * The memory every upload in flight may hold at once, in all: two uploads at `SOURCE_UPLOAD_MAX_BYTES`, each held
 * `UPLOAD_COPIES` times (80 MiB), or more smaller ones up to `UPLOADS_IN_FLIGHT_MAX`. What the memory budget counts.
 */
export const UPLOAD_MEMORY_MAX_BYTES = 2 * UPLOAD_COPIES * SOURCE_UPLOAD_MAX_BYTES;
/** What a `SOURCE_READER_BUSY` 429 tells the client to wait, in seconds (`Retry-After`): about one read's worth. */
export const READER_BUSY_RETRY_AFTER_SECONDS = 10;

/** The reader is busy: a 429 with `Retry-After`, never a 400. */
export function sourceReaderBusy(): RateLimitedError {
    return new RateLimitedError('The file reader is busy. Try again in a moment.', { reason: 'SOURCE_READER_BUSY', retryAfterSeconds: READER_BUSY_RETRY_AFTER_SECONDS });
}

let inFlight = 0;
let chargedBytes = 0;
const perWorkspace = new Map<string, number>();

/**
 * The size an upload is charged at: its declared length (a browser always declares one), or the bound when it declares
 * none. A declared length past the bound is the 413 `readBoundedBytes` would answer, before anything is charged.
 */
function declaredSize(req: Request): number | null {
    const declared = req.headers.get('content-length');
    if (declared === null) return null;
    const n = Number(declared);
    if (Number.isFinite(n) && n > SOURCE_UPLOAD_MAX_BYTES) throw bodyTooLarge(SOURCE_UPLOAD_MAX_BYTES);
    return Number.isInteger(n) && n >= 0 ? n : null;
}

/**
 * Admit an upload for `workspaceId`, read its body (at most its declared length, and at most `SOURCE_UPLOAD_MAX_BYTES`:
 * a 413 past either, so it never holds more than it was charged), and hand the bytes to `handle`, holding the admission
 * until `handle` settles. Refused at once, the body unread, with a 429 `SOURCE_READER_BUSY` when the workspace already
 * has an upload in flight, the process has `UPLOADS_IN_FLIGHT_MAX`, or its charge would pass `UPLOAD_MEMORY_MAX_BYTES`.
 */
export async function withSourceUpload<T>(req: Request, workspaceId: string, handle: (bytes: Uint8Array) => Promise<T>): Promise<T> {
    const size = declaredSize(req);
    const charge = UPLOAD_COPIES * (size ?? SOURCE_UPLOAD_MAX_BYTES);
    const mine = perWorkspace.get(workspaceId) ?? 0;
    if (mine >= UPLOADS_PER_WORKSPACE_MAX || inFlight >= UPLOADS_IN_FLIGHT_MAX || chargedBytes + charge > UPLOAD_MEMORY_MAX_BYTES) throw sourceReaderBusy();
    perWorkspace.set(workspaceId, mine + 1);
    inFlight++;
    chargedBytes += charge;
    try {
        return await handle(await readBoundedBytes(req, size ?? SOURCE_UPLOAD_MAX_BYTES));
    } finally {
        inFlight--;
        chargedBytes -= charge;
        const left = (perWorkspace.get(workspaceId) ?? 1) - 1;
        if (left > 0) perWorkspace.set(workspaceId, left);
        else perWorkspace.delete(workspaceId);
    }
}

/** @internal test-only: the uploads in flight, in all and for one workspace. */
export function _uploadsInFlight(workspaceId?: string): number {
    return workspaceId === undefined ? inFlight : (perWorkspace.get(workspaceId) ?? 0);
}

/** @internal test-only: the bytes the uploads in flight are charged, in all. */
export function _uploadBytesCharged(): number {
    return chargedBytes;
}
