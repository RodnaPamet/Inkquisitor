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
 *   small uploads   beside those, a RESERVE no larger upload can take (the third round): an upload declaring at most
 *                   `SMALL_UPLOAD_MAX_BYTES` (a Markdown or text manuscript, a research note) is admitted against
 *                   `SMALL_UPLOADS_RESERVED` places and `SMALL_UPLOAD_RESERVE_BYTES` of their own first, and against the
 *                   main bounds only when the reserve is full. Before it, two accounts each re-sending a slow 20 MiB
 *                   upload held the whole 80 MiB, and every other upload in the process was refused behind them, a
 *                   ten-byte Markdown import included; four accounts sending slow uploads of a few MiB did the same with
 *                   the four places
 *
 * Past every bound open to it, the upload is refused at once, unread by the route: a 429 `SOURCE_READER_BUSY` with
 * `Retry-After`, as the reader's own queue refuses. The readers' pools are behind this (`parse-worker.ts`): one PDF, DOCX
 * or EPUB read at a time with `PARSE_WAITING_MAX` waiting, and plain text and Markdown reads in a small pool of their
 * own, so a text read finds a place while the worker's queue is full, and a small one finds an admission while larger
 * uploads hold the memory. Per process, like the stream slots: the web tier is one process a container.
 *
 * WHAT COMES BEFORE THIS (owner decision 10). Every route that calls this is outside the proxy's matcher (src/proxy.ts),
 * so Next does NOT gather the body before the route runs: under `next start` it copies the body of every non-GET request
 * its proxy runs for, holding all of it until it has arrived (next.config.mjs), and before decision 10 it did so for
 * these routes too, so an upload was in memory before it was admitted and a refused one held it until its request
 * ended. Now an upload is admitted before its first byte is read, and a refused one is never read: Node discards the
 * rest of its body as it arrives. tests/unit/platform/proxy-body-clone.test.ts and tests/e2e/large-upload.spec.ts hold
 * it.
 */
import { bodyTooLarge, readBoundedBytes } from '@/lib/http/bounded-body';
import { RateLimitedError } from '@/lib/errors/types';
import { TEXT_READS_MAX } from './parse-worker';
import { SOURCE_UPLOAD_MAX_BYTES } from './vocabulary';

/** Uploads one workspace may have in flight at once. */
export const UPLOADS_PER_WORKSPACE_MAX = 1;
/**
 * Uploads in flight in the process at once against the main bounds, every workspace's together: the worker's pool (one
 * running, two waiting, `parse-worker.ts`) and one more. The small-upload reserve's places are beside these.
 */
export const UPLOADS_IN_FLIGHT_MAX = 4;
/**
 * How many copies of an upload's bytes the web process holds while the upload is read in: the one buffer
 * `readBoundedBytes` copies the body into, and the chunks it arrived in. Each chunk is let go as it is copied, but only
 * the collector frees it, so both are counted until the read is done. (Next's proxy copy, which this once counted, no
 * longer precedes an upload: the upload routes are outside the proxy, owner decision 10.)
 */
export const UPLOAD_COPIES = 2;
/**
 * The memory the uploads charged against the main bounds may hold at once: two uploads at `SOURCE_UPLOAD_MAX_BYTES`, each
 * held `UPLOAD_COPIES` times (80 MiB), or more smaller ones up to `UPLOADS_IN_FLIGHT_MAX`. The reserve's is beside it
 * (`UPLOAD_MEMORY_IN_ALL_BYTES` is the two together, what the memory budget counts).
 */
export const UPLOAD_MEMORY_MAX_BYTES = 2 * UPLOAD_COPIES * SOURCE_UPLOAD_MAX_BYTES;
/**
 * The largest upload the small-upload reserve admits, by its declared size: a 150,000-word Markdown manuscript is about
 * 0.9 MB, and a research note's text is at most 1 MiB (`TEXT_SOURCE_UPLOAD_MAX_BYTES`). An upload that declares no size
 * is charged at the bound and is never small.
 */
export const SMALL_UPLOAD_MAX_BYTES = 2 * 1024 * 1024;
/** Small uploads the reserve holds at once: as many as the text readers' own pool runs (`TEXT_READS_MAX`). */
export const SMALL_UPLOADS_RESERVED = TEXT_READS_MAX;
/**
 * The reserve's memory: `SMALL_UPLOADS_RESERVED` uploads at `SMALL_UPLOAD_MAX_BYTES`, each held `UPLOAD_COPIES` times
 * (8 MiB), which no upload above `SMALL_UPLOAD_MAX_BYTES` is ever charged against.
 */
export const SMALL_UPLOAD_RESERVE_BYTES = SMALL_UPLOADS_RESERVED * UPLOAD_COPIES * SMALL_UPLOAD_MAX_BYTES;
/** Everything the uploads in flight may hold at once, the main charge and the reserve together: what the memory budget counts. */
export const UPLOAD_MEMORY_IN_ALL_BYTES = UPLOAD_MEMORY_MAX_BYTES + SMALL_UPLOAD_RESERVE_BYTES;
/** What a `SOURCE_READER_BUSY` 429 tells the client to wait, in seconds (`Retry-After`): about one read's worth. */
export const READER_BUSY_RETRY_AFTER_SECONDS = 10;

/** The reader is busy: a 429 with `Retry-After`, never a 400. */
export function sourceReaderBusy(): RateLimitedError {
    return new RateLimitedError('The file reader is busy. Try again in a moment.', { reason: 'SOURCE_READER_BUSY', retryAfterSeconds: READER_BUSY_RETRY_AFTER_SECONDS });
}

/** Places and bytes an upload is charged against: the main bounds, or the small-upload reserve. */
class UploadCharge {
    places = 0;
    bytes = 0;

    constructor(
        private readonly maxPlaces: number,
        private readonly maxBytes: number,
    ) {}

    admits(charge: number): boolean {
        return this.places < this.maxPlaces && this.bytes + charge <= this.maxBytes;
    }

    take(charge: number): void {
        this.places++;
        this.bytes += charge;
    }

    give(charge: number): void {
        this.places--;
        this.bytes -= charge;
    }
}

const main = new UploadCharge(UPLOADS_IN_FLIGHT_MAX, UPLOAD_MEMORY_MAX_BYTES);
const reserve = new UploadCharge(SMALL_UPLOADS_RESERVED, SMALL_UPLOAD_RESERVE_BYTES);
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
 * until `handle` settles. An upload declaring at most `SMALL_UPLOAD_MAX_BYTES` is charged against the small-upload
 * reserve while it has room, and against the main bounds otherwise; every other upload against the main bounds alone.
 * Refused at once, the body unread, with a 429 `SOURCE_READER_BUSY` when the workspace already has an upload in flight,
 * or when no charge open to it has a place and room for it (`UPLOADS_IN_FLIGHT_MAX` and `UPLOAD_MEMORY_MAX_BYTES`, and
 * for a small upload the reserve's `SMALL_UPLOADS_RESERVED` and `SMALL_UPLOAD_RESERVE_BYTES`).
 */
export async function withSourceUpload<T>(req: Request, workspaceId: string, handle: (bytes: Uint8Array) => Promise<T>): Promise<T> {
    const size = declaredSize(req);
    const charge = UPLOAD_COPIES * (size ?? SOURCE_UPLOAD_MAX_BYTES);
    const mine = perWorkspace.get(workspaceId) ?? 0;
    if (mine >= UPLOADS_PER_WORKSPACE_MAX) throw sourceReaderBusy();
    const small = size !== null && size <= SMALL_UPLOAD_MAX_BYTES;
    const against = small && reserve.admits(charge) ? reserve : main.admits(charge) ? main : null;
    if (against === null) throw sourceReaderBusy();
    perWorkspace.set(workspaceId, mine + 1);
    against.take(charge);
    try {
        return await handle(await readBoundedBytes(req, size ?? SOURCE_UPLOAD_MAX_BYTES));
    } finally {
        against.give(charge);
        const left = (perWorkspace.get(workspaceId) ?? 1) - 1;
        if (left > 0) perWorkspace.set(workspaceId, left);
        else perWorkspace.delete(workspaceId);
    }
}

/** @internal test-only: the uploads in flight, in all (the main bounds and the reserve) and for one workspace. */
export function _uploadsInFlight(workspaceId?: string): number {
    return workspaceId === undefined ? main.places + reserve.places : (perWorkspace.get(workspaceId) ?? 0);
}

/** @internal test-only: the bytes the uploads in flight are charged, in all (the main bounds and the reserve). */
export function _uploadBytesCharged(): number {
    return main.bytes + reserve.bytes;
}

/** @internal test-only: the places and bytes held against each charge. */
export function _uploadCharges(): { main: { places: number; bytes: number }; reserve: { places: number; bytes: number } } {
    return { main: { places: main.places, bytes: main.bytes }, reserve: { places: reserve.places, bytes: reserve.bytes } };
}
